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
        for recovered_by in range(8):
            with self.subTest(recovered_by=recovered_by), contextlib.ExitStack() as ctx:
                order = []
                ctx.enter_context(
                    patch.object(
                        cap, "free", side_effect=lambda: 100 if len(order) >= recovered_by else 90
                    )
                )
                for name in ("apt_archives", "gradle_cache", "transforms", "old_test_images", "retired_servers"):
                    ctx.enter_context(
                        patch.object(cap, name, side_effect=lambda *args, step=name: order.append(step))
                    )

                def prune(target, required, *, age):
                    self.assertEqual((target, required), (self.root.parent, 100))
                    order.append(age)

                self.assertEqual(cap.recover(100, (), prune), 100)
                self.assertEqual(
                    order,
                    ["apt_archives", "1h", "gradle_cache", None, "transforms", "old_test_images", "retired_servers"][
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
        dirs = [base / (k * 32) for k in "abcd"]
        for key in dirs:
            (key / "transformed").mkdir(parents=True)
            (key / "metadata.bin").touch()
            (key / "results.bin").touch()
        (dirs[1] / "extra").touch()
        (dirs[2] / "transformed/alias").symlink_to(dirs[1] / "extra")
        # Use an isolated mount table on every host, including macOS. A bind mount
        # can share the device id of the cache and must still be preserved.
        mountinfo = self.root / "mountinfo"
        mounted = str(dirs[3] / "transformed").replace(" ", r"\040")
        mountinfo.write_text(f"27 1 8:1 / {mounted} rw - ext4 /dev/test rw\n")
        def fixture_path(*args):
            return mountinfo if args == ("/proc/self/mountinfo",) else Path(*args)
        with patch.object(cap, "gradle_busy", return_value=False), patch.object(
            cap, "free", return_value=0
        ), patch.object(cap, "Path", side_effect=fixture_path):
            cap.transforms(100)
        self.assertFalse(dirs[0].exists())
        self.assertTrue(dirs[1].is_dir())
        self.assertTrue(dirs[2].is_dir())
        self.assertTrue((dirs[3] / "transformed").is_dir())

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

    def completed_projects(self):
        root = self.root / ".local-staging/deploy"
        for i, key in enumerate("abcdef"):
            sha = key * 40
            folder = root / sha
            report = folder / "tests/result/RESULTADO.json"
            report.parent.mkdir(parents=True)
            report.write_text(json.dumps({"core_status": "CORE_TESTS_PASS",
                "auto_commit": {"hash": sha, "status": "VERIFIED"},
                "staging": {"compose_project": cap.test_project(key*24), "source_sha": key * 64, "status": "LOCAL_STAGING_PASS", "http_checks": "PASS"}}))
            (folder/"deployment.json").write_text(json.dumps({"state": "HTTPS_PASS", "receipt": str(report)}))
            os.utime(folder/"deployment.json", (100 + i, 100 + i))
            (folder/"staging-run.json").write_text(json.dumps({"commit": sha, "source": str(self.root), "run_id": key*24}))
        return root

    def simulate(self, variant="valid", reclaimed=310000000, prune=None):
        commands = []
        unused = set()
        tags = {"loyalty-server:" + cap.test_project(i*24): i for i in "abcdef"}

        def docker(args, *unused_args):
            self.assertEqual(tuple(args[:len(cap.DOCKER)]), cap.DOCKER)
            cmd = args[len(cap.DOCKER):]
            out = ""
            if cmd[:2] == ["image", "inspect"]:
                tag = cmd[-1]
                k = tags[tag]
                self.assertIn(k, "cd")
                out = "|".join(["sha256:"+k*64, json.dumps([tag] if variant != "alias" else [tag,"keep"]),
                                ("b" if variant == "wrong-build" else k)*64, "Loyalty local staging"])
            elif cmd[:2] == ["container", "ls"]:
                if cmd[-1].startswith("ancestor="):
                    k = cmd[-1][-1]
                    if k not in unused:
                        out = k*64 + (("\n"+"a"*64) if variant=="shared" else "")
                elif variant == "live-project":
                    out = "active"
            elif cmd[:2] == ["container", "inspect"]:
                k = cmd[-1][0]
                project = cap.test_project(k*24)
                out = "|".join([k*64,"running" if variant=="running" else "exited","sha256:"+k*64,
                    "loyalty-server:"+project,"false" if variant=="writable" else "true", project,
                    "loyalty-db" if variant=="db" else "loyalty-server",
                    "/elsewhere" if variant=="other" else str(self.root),k*64,
                    "volume:/data," if variant=="volume" else "tmpfs:/tmp,"])
            elif cmd[:2] == ["container", "rm"]:
                self.assertEqual(len(cmd), 3)
                commands.append(("app",cmd[-1]))
                if variant=="race":
                    return Mock(returncode=1,stdout="")
                unused.add(cmd[-1][0])
            else:
                self.assertEqual(cmd[:3], ["image", "rm", "--no-prune"])
                self.assertIn(tags[cmd[-1]], unused)
                commands.append(("image",tags[cmd[-1]]))
            return Mock(returncode=0,stdout=out)

        def free():
            return 7208386560 + reclaimed * sum(kind=="image" for kind, _ in commands)

        with patch.object(cap,"local_docker",return_value=True), patch.object(cap,"free",side_effect=free), \
                patch.object(cap,"run",side_effect=docker):
            cap.retired_servers(7516192768, ["a"*40,"b"*40], prune)
        return commands

    def test_space_shortfall_stops_after_first_sufficient_historical_build(self):
        self.completed_projects()
        self.assertEqual(self.simulate(), [("app","c"*64),("image","c")])

    def test_only_unused_build_cache_is_revisited_after_unpinning(self):
        root=self.completed_projects()
        sweep=Mock()
        self.simulate("running",0,sweep)
        self.simulate(prune=sweep)
        sweep.assert_not_called()
        self.simulate(reclaimed=0,prune=sweep)
        sweep.assert_called_once_with(self.root.parent,7516192768,age=None)
        for key in "cd":
            report=root/(key*40)/"tests/result/RESULTADO.json"
            data=json.loads(report.read_text())
            if key=="c":
                data["auto_commit"]["status"]="FAILED"
            else:
                data["staging"]["compose_project"]="other"
            report.write_text(json.dumps(data))
        self.assertEqual(self.simulate(),[])

    def test_no_active_ambiguous_mounted_or_foreign_project_is_touched(self):
        self.completed_projects()
        for variant in ["running","other","db","volume","writable","wrong-build","shared","alias","live-project"]:
            with self.subTest(variant=variant):
                self.assertEqual(self.simulate(variant), [])
        self.assertEqual([c[0] for c in self.simulate("race")],["app","app"])

    def test_checkpoint_lock_failed_receipt_and_duplicate_run_are_protected(self):
        root=self.completed_projects()
        lock=self.root/".loyalty-checkpoint.lock"
        lock.touch()
        self.assertEqual(self.simulate(), [])
        lock.unlink()
        (root/("c"*40)/"tests/result/RESULTADO.json").write_text("{}")
        receipt=root/("d"*40)/"staging-run.json"
        receipt.write_text(json.dumps(dict(json.loads(receipt.read_text()),run_id="a"*24)))
        self.assertEqual(self.simulate(), [])

    def legacy_evidence(self):
        current = self.completed_projects()
        legacy = self.root.parent / "legacy"
        current.rename(legacy)
        current.mkdir()
        for folder in legacy.iterdir():
            stamp = folder / "deployment.json"
            data = json.loads(stamp.read_text())
            data["receipt"] = str(folder / "tests/result/RESULTADO.json")
            stamp.write_text(json.dumps(data))
            i = "abcdef".index(folder.name[0])
            os.utime(stamp, (100+i, 100+i))
        self.enterContext(patch.object(cap, "deploy_evidence", return_value=(current, legacy)))
        return current, legacy

    def test_nonproduction_checkout_never_opens_historic_deploy_root(self):
        current = self.completed_projects()
        with patch.object(cap, "same_disk", side_effect=AssertionError("foreign path")):
            self.assertEqual(cap.deploy_evidence(), (current,))

    def test_historical_builds_require_full_evidence_and_keep_the_last_two(self):
        current, legacy = self.legacy_evidence()
        with patch.object(cap, "local_docker", return_value=True), patch.object(cap, "free", return_value=0), \
                patch.object(cap, "run", side_effect=AssertionError("legacy image without fingerprint")):
            cap.old_test_images(100, ["a"*40, "b"*40])
        self.assertEqual(self.simulate(), [("app","c"*64), ("image","c")])
        for variant in ["running","other","db","volume","writable","wrong-build","shared","alias","live-project"]:
            with self.subTest(variant=variant):
                self.assertEqual(self.simulate(variant), [])
        (legacy / ("c"*40) / "tests/result/RESULTADO.json").write_text("{}")
        (legacy / ("d"*40) / "deployment.json").write_text(json.dumps({"state":"HTTPS_PASS",
            "receipt": str(current / ("d"*40) / "tests/result/RESULTADO.json")}))
        os.utime(legacy / ("d"*40) / "deployment.json", (103,103))
        self.assertEqual(self.simulate(), [])

    def test_duplicate_commit_or_run_across_locations_is_never_disposable(self):
        current, legacy = self.legacy_evidence()
        # A different run for the same revision, and a repeated run ID in another revision.
        (current / ("c"*40)).mkdir()
        clone = current / ("9"*40)
        clone.mkdir()
        (clone / "staging-run.json").write_text(json.dumps({
            "source": str(self.root), "run_id": "d"*24, "commit": clone.name,
        }))
        self.assertEqual(cap.retired_builds(["a"*40, "b"*40]), [])
        self.assertEqual(self.simulate(), [])
