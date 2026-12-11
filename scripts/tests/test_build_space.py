"""Recovery works with disposable fixtures on the build volume."""

import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

spec = importlib.util.spec_from_file_location(
    "build_space", Path(__file__).resolve().parents[1] / "release" / "build_space.py"
)
cap = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cap)


class BuildSpaceTests(unittest.TestCase):
    def setUp(self):
        temp = self.enterContext(tempfile.TemporaryDirectory())
        self.root = Path(temp) / "source"
        self.root.mkdir()
        self.enterContext(patch.object(cap, "SOURCE", self.root))
        self.enterContext(contextlib.redirect_stdout(io.StringIO()))

    def test_measures_again_after_each_step_and_stops_when_sufficient(self):
        for recovered_by in range(7):
            with self.subTest(recovered_by=recovered_by), contextlib.ExitStack() as ctx:
                order = []
                ctx.enter_context(
                    patch.object(
                        cap, "free", side_effect=lambda: 100 if len(order) >= recovered_by else 90
                    )
                )
                for name in ("apt_archives", "gradle_cache", "transforms", "old_test_images"):
                    ctx.enter_context(
                        patch.object(cap, name, side_effect=lambda *args, step=name: order.append(step))
                    )

                def prune(target, required, *, age):
                    self.assertEqual((target, required), (self.root.parent, 100))
                    order.append(age)

                self.assertEqual(cap.recover(100, (), prune), 100)
                self.assertEqual(
                    order,
                    ["apt_archives", "1h", "gradle_cache", None, "transforms", "old_test_images"][
                        :recovered_by
                    ],
                )

    def test_only_downloaded_regular_packages_can_be_removed(self):
        apt = self.root / "apt"
        apt.mkdir()
        real = apt / "old.deb"
        real.write_bytes(b"package")
        held = apt / "linked.deb"
        held.write_bytes(b"held")
        os.link(held, self.root / "second-name")
        backup = self.root / "wallet.dump"
        backup.write_bytes(b"backup")
        (apt / "fake.deb").symlink_to(backup)
        (apt / "partial").mkdir()
        (apt / "partial/unfetched.deb").touch()
        available = Mock(returncode=0, stdout="ARCHIVES='" + str(apt) + "/'\n")
        with patch.object(cap, "APT", apt), patch.object(
            cap, "run", return_value=available
        ), patch.object(cap, "free", return_value=0):
            cap.apt_archives(100)
        self.assertFalse(real.exists())
        for path in (held, backup, apt / "fake.deb", apt / "partial/unfetched.deb", apt / "lock"):
            self.assertTrue(path.exists())

    def test_active_gradle_process_and_busy_apt_lock_are_preserved(self):
        cache = self.root / ".local-staging/gradle/caches/build-cache-1"
        cache.mkdir(parents=True)
        (cache / "build-cache-1.lock").touch()
        artifact = cache / ("a" * 32)
        artifact.touch()
        with patch.object(cap, "gradle_busy", return_value=True):
            cap.gradle_cache(100)
        self.assertTrue(artifact.exists())
        apt = self.root / "apt"
        apt.mkdir()
        (apt / "old.deb").touch()
        with patch.object(cap, "APT", apt), patch.object(
            cap, "run", return_value=Mock(returncode=0, stdout="ARCHIVES=" + str(apt))
        ), patch.object(cap, "tool_lock", side_effect=BlockingIOError):
            with self.assertRaises(BlockingIOError):
                cap.apt_archives(100)
        self.assertTrue((apt / "old.deb").exists())

    def test_transforms_keep_foreign_files_and_symlinks(self):
        base = self.root / ".local-staging/gradle/caches/9.5.1/transforms"
        dirs = [base / (k * 32) for k in "abc"]
        for key in dirs:
            (key / "transformed").mkdir(parents=True)
            (key / "metadata.bin").touch()
            (key / "results.bin").touch()
        (dirs[1] / "extra").touch()
        (dirs[2] / "transformed/alias").symlink_to(dirs[1] / "extra")
        with patch.object(cap, "gradle_busy", return_value=False), patch.object(
            cap, "free", return_value=0
        ):
            cap.transforms(100)
        self.assertFalse(dirs[0].exists())
        self.assertTrue(dirs[1].is_dir())
        self.assertTrue(dirs[2].is_dir())

    def test_retired_test_images_require_exclusive_tag_and_no_containers(self):
        receipts = self.root / ".local-staging/deploy"
        refs = ["a" * 40, "b" * 40]
        for i, letter in enumerate("abcdef"):
            path = receipts / (letter * 40)
            path.mkdir(parents=True)
            (path / "deployment.json").write_text(json.dumps({"state": "HTTPS_PASS"}))
            os.utime(path / "deployment.json", (100 + i, 100 + i))
            (path / "staging-run.json").write_text(
                json.dumps({"source": str(self.root), "commit": path.name, "run_id": letter * 24})
            )
        for is_used, extra_tag in ((True, False), (False, True), (False, False)):
            with self.subTest(is_used=is_used, extra_tag=extra_tag):
                removed = []

                def docker(args, *unused):
                    cmd = args[len(cap.DOCKER) :]
                    oid = "sha256:" + "d" * 64
                    result = ""
                    if cmd[:2] == ["image", "inspect"]:
                        tag = cmd[-1]
                        project = tag.split(":")[1]
                        result = oid
                        if "RepoTags" in cmd[3]:
                            tags = [tag, "production"] if extra_tag else [tag]
                            result = "|".join([oid, json.dumps(tags), project, "loyalty-server"])
                    elif cmd[:2] == ["container", "ls"]:
                        self.assertIn("--all", cmd)
                        result = "running-or-stopped" if is_used else ""
                    else:
                        self.assertEqual(cmd[:3], ["image", "rm", "--no-prune"])
                        removed.append(cmd[-1])
                    return Mock(returncode=0, stdout=result)

                with patch.object(cap, "free", return_value=0), patch.object(
                    cap, "local_docker", return_value=True
                ), patch.object(cap, "run", side_effect=docker):
                    cap.old_test_images(100, refs)
                self.assertEqual(len(removed), 0 if is_used or extra_tag else 2)
