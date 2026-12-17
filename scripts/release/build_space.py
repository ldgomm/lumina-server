"""Recover space on the build filesystem while the production deployment holds its lock."""

import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import stat
import subprocess

SOURCE = Path(__file__).resolve().parents[2]
APT = Path("/var/cache/apt/archives")
DOCKER = ("docker", "--host=unix:///var/run/docker.sock")
ENV = {
    "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    "LANG": "C",
    "LC_ALL": "C",
    "HOME": "/root",
}


class Invalid(Exception):
    pass


def need(ok, code):
    if not ok:
        raise Invalid(code)


def canonical(path):
    need(path.is_absolute() and path.resolve() == path, "RUTA_INESPERADA")
    return path


def readsmall(path, limit=256 * 1024):
    canonical(path)
    need(path.is_file() and path.stat().st_size <= limit, "ARCHIVO_INESPERADO")
    with path.open("rb") as stream:
        data = stream.read(limit + 1)
    need(len(data) <= limit, "ARCHIVO_INESPERADO")
    return data


def run(cmd, timeout=45):
    return subprocess.run(
        cmd,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        env=ENV,
        text=True,
        errors="replace",
        timeout=timeout,
    )


def free():
    return shutil.disk_usage(SOURCE.parent).free


def same_disk(path):
    try:
        return (
            path.is_absolute()
            and path.resolve(strict=True) == path
            and path.stat().st_dev == SOURCE.parent.stat().st_dev
        )
    except (OSError, ValueError, RuntimeError):
        return False


@contextlib.contextmanager
def tool_lock(path, *, apt=False):
    # Debian takes a POSIX lock on this inode. A missing apt lock may be created but never unlinked.
    fd = os.open(canonical(path), os.O_RDWR | os.O_NOFOLLOW | (os.O_CREAT if apt else 0), 0o640)
    try:
        need(stat.S_ISREG(os.fstat(fd).st_mode), "BLOQUEO_INESPERADO")
        fcntl.lockf(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def delete_cache_files(folder, pattern, required):
    if not same_disk(folder):
        return
    fd = os.open(folder, os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY)
    try:
        device = os.fstat(fd).st_dev
        items = []
        for name in os.listdir(fd):
            if not pattern.fullmatch(name):
                continue
            try:
                m = os.stat(name, dir_fd=fd, follow_symlinks=False)
            except FileNotFoundError:
                continue
            if stat.S_ISREG(m.st_mode) and m.st_nlink == 1 and m.st_dev == device:
                items.append((m.st_mtime_ns, name, m.st_ino))
        for _, name, ino in sorted(items):
            if free() >= required:
                break
            try:
                m = os.stat(name, dir_fd=fd, follow_symlinks=False)
                if (
                    m.st_ino == ino
                    and stat.S_ISREG(m.st_mode)
                    and m.st_nlink == 1
                    and m.st_dev == device
                ):
                    os.unlink(name, dir_fd=fd)
            except FileNotFoundError:
                pass
    finally:
        os.close(fd)


def apt_archives(required):
    if not same_disk(APT):
        return
    cfg = run(["apt-config", "shell", "ARCHIVES", "Dir::Cache::archives/d"])
    parts = shlex.split(cfg.stdout.strip().removesuffix(";")) if cfg.returncode == 0 else []
    if len(parts) != 1 or not parts[0].startswith("ARCHIVES=") or Path(parts[0][9:]) != APT:
        return
    with tool_lock(APT / "lock", apt=True):
        delete_cache_files(APT, re.compile(r"[^/]+\.deb"), required)


def local_docker():
    d = run([*DOCKER, "info", "--format", "{{.DockerRootDir}}"])
    return d.returncode == 0 and same_disk(Path(d.stdout.strip()))


def gradle_busy():
    for p in Path("/proc").glob("[0-9]*/cmdline"):
        try:
            with p.open("rb") as f:
                args = f.read(32768).split(b"\0")
        except (FileNotFoundError, ProcessLookupError):
            continue
        except OSError:
            return True
        if any(
            x.startswith((b"org.gradle.", b"worker.org.gradle.", b"org.jetbrains.kotlin.daemon."))
            for x in args
        ):
            return True
    return False


def gradle_cache(required):
    cache = SOURCE / ".local-staging/gradle/caches"
    if not same_disk(cache) or gradle_busy():
        return
    for folder in sorted(cache.iterdir()):
        if free() >= required:
            return
        if not same_disk(folder) or not folder.is_dir():
            continue
        if folder.name == "build-cache-1":
            path, lock, pattern = (
                folder,
                "build-cache-1.lock",
                re.compile(r"[0-9a-f]{32}(?:[0-9a-f]{32})?"),
            )
        elif re.fullmatch(r"\d+(?:\.\d+){1,3}", folder.name):
            path = folder / "generated-gradle-jars"
            lock = "generated-gradle-jars.lock"
            pattern = re.compile("gradle-api-" + re.escape(folder.name) + r"\.jar")
        else:
            continue
        if same_disk(path) and (path / lock).is_file():
            try:
                with tool_lock(path / lock):
                    delete_cache_files(path, pattern, required)
            except (FileNotFoundError, BlockingIOError):
                pass


def transforms(required):
    cache = SOURCE / ".local-staging/gradle/caches"
    if not same_disk(cache) or gradle_busy() or not shutil.rmtree.avoids_symlink_attacks:
        return
    # A bind mount can have the same st_dev. Reject any mounted subtree as well.
    mounts = [
        Path(re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), row.split()[4]))
        for row in Path("/proc/self/mountinfo").read_text().splitlines()
    ]
    for version in sorted(cache.iterdir()):
        folder = version / "transforms"
        if not re.fullmatch(r"\d+(?:\.\d+){1,3}", version.name) or not same_disk(folder):
            continue
        keys = []
        for key in folder.iterdir():
            if re.fullmatch("[0-9a-f]{32}", key.name) and same_disk(key) and key.is_dir():
                keys.append((key.stat().st_mtime_ns, key))
        for _, key in sorted(keys):
            if free() >= required or gradle_busy():
                return
            if any(m == key or m.is_relative_to(key) for m in mounts):
                continue
            if {p.name for p in key.iterdir()} != {"metadata.bin", "results.bin", "transformed"}:
                continue
            if (
                not all(
                    (key / n).is_file() and not (key / n).is_symlink()
                    for n in ("metadata.bin", "results.bin")
                )
                or not (key / "transformed").is_dir()
            ):
                continue
            device = key.stat().st_dev

            def disposable(p):
                s = p.lstat()
                return s.st_dev == device and (
                    stat.S_ISDIR(s.st_mode) or (stat.S_ISREG(s.st_mode) and s.st_nlink == 1)
                )

            if not all(disposable(p) for p in key.rglob("*")):
                continue
            fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            try:
                shutil.rmtree(key.name, dir_fd=fd)
            finally:
                os.close(fd)


def deploy_evidence():
    current = canonical(SOURCE / ".local-staging/deploy")
    if not current.is_dir():
        return ()
    # Only the production checkout used the former root. Never read this location
    # for a developer checkout. The previous releases stored the same receipts here.
    legacy = Path("/root/lumina-deploy")
    if SOURCE == Path("/opt/lumina/source") and same_disk(legacy) and legacy.is_dir():
        info = legacy.stat()
        if info.st_uid == 0 and not info.st_mode & 0o022:
            return current, legacy
    return (current,)


def retired_builds(protected):
    """Identify old, successful staging runs. A name alone never proves ownership."""
    if len(protected) != 2 or not all(re.fullmatch("[0-9a-f]{40}", sha) for sha in protected):
        return []
    retired, runs, repeated, commits, duplicates = [], set(), set(), set(), set()
    for root in deploy_evidence():
        complete = []
        for path in root.iterdir():
            if not re.fullmatch("[0-9a-f]{40}", path.name) or path.is_symlink() or not path.is_dir():
                continue
            if path.name in commits:
                duplicates.add(path.name)
            commits.add(path.name)
            try:
                receipt = json.loads(readsmall(path / "staging-run.json"))
                run_id = receipt["run_id"]
                if not re.fullmatch("[0-9a-f]{24}", run_id):
                    continue
                if run_id in runs:
                    repeated.add(run_id)
                runs.add(run_id)
                if path.name in protected or receipt["commit"] != path.name or receipt["source"] != str(SOURCE):
                    continue
                stamp = path / "deployment.json"
                state = json.loads(readsmall(stamp))
                if state["state"] == "HTTPS_PASS":
                    complete.append((stamp.stat().st_mtime_ns, path, run_id, state.get("receipt")))
            except (KeyError, OSError, Invalid, ValueError, TypeError):
                continue
        # Preserve the two most recent successful historical runs in each location.
        retired.extend(sorted(complete, reverse=True)[2:][::-1])
    return [row for row in retired if row[2] not in repeated and row[1].name not in duplicates]


def test_project(run_id):
    return "lumina-check-" + hashlib.sha256((str(SOURCE) + "\0" + run_id).encode()).hexdigest()[:24]


def retired_fingerprint(path, record, project):
    try:
        result = Path(record)
        if result.parent.parent != path / "tests" or result.name != "RESULTADO.json":
            return None
        doc = json.loads(readsmall(result, 8 * 1024 * 1024))
        staging = doc["staging"]
        sha = staging["source_sha"]
        if (doc["core_status"] == "CORE_TESTS_PASS" and doc["auto_commit"]["hash"] == path.name
                and doc["auto_commit"]["status"] == "VERIFIED" and staging["compose_project"] == project
                and staging["status"] == "LOCAL_STAGING_PASS" and staging["http_checks"] == "PASS"
                and re.fullmatch("[0-9a-f]{64}", sha)):
            return sha
    except (KeyError, OSError, Invalid, ValueError, TypeError):
        pass
    return None


def image_of_test(tag, fingerprint):
    # Query only the fields we need. Never capture container environment values.
    fmt = ('{{.Id}}|{{json .RepoTags}}|{{index .Config.Labels "com.loyalty.source-sha"}}'
           '|{{index .Config.Labels "org.opencontainers.image.title"}}')
    check = run([*DOCKER, "image", "inspect", "--format", fmt, tag])
    parts = check.stdout.strip().split("|")
    if (check.returncode or len(parts) != 4 or not re.fullmatch("sha256:[0-9a-f]{64}", parts[0])
            or parts[2:] != [fingerprint, "Loyalty local staging"] or json.loads(parts[1]) != [tag]):
        return None
    return parts[0]


def test_references(oid):
    result = run([*DOCKER, "container", "ls", "--all", "--quiet", "--no-trunc", "--filter", "ancestor=" + oid])
    return result.stdout.split() if not result.returncode else None


def idle_test_server(cid, oid, tag, project, fingerprint):
    fmt = ('{{.Id}}|{{.State.Status}}|{{.Image}}|{{.Config.Image}}|{{.HostConfig.ReadonlyRootfs}}'
           '|{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.service"}}'
           '|{{index .Config.Labels "com.docker.compose.project.working_dir"}}|{{index .Config.Labels "com.loyalty.source-sha"}}'
           '|{{range .Mounts}}{{.Type}}:{{.Destination}},{{end}}')
    info = run([*DOCKER, "container", "inspect", "--format", fmt, cid])
    fields = info.stdout.strip().split("|")
    return (not info.returncode and len(fields) == 10
            and fields[:9] == [cid, "exited", oid, tag, "true", project, "loyalty-server", str(SOURCE), fingerprint]
            and fields[9] in ("", "tmpfs:/tmp,"))


def retired_servers(required, protected, prune=None):
    """stop_own_staging leaves stateless, read-only application containers referencing old images."""
    if not local_docker():
        return
    unpinned = False
    for _, path, run_id, record in retired_builds(protected):
        if free() >= required or any((SOURCE / p).exists() for p in (
                ".loyalty-checkpoint.lock", ".loyalty-staging.lock", ".loyalty-wallet.lock")):
            return
        project = test_project(run_id)
        fingerprint = retired_fingerprint(path, record, project)
        if not fingerprint:
            continue
        tag = "loyalty-server:" + project
        try:
            oid = image_of_test(tag, fingerprint)
            if not oid:
                continue
            refs = test_references(oid)
            if refs is None or len(refs) > 1:
                continue
            active = run([*DOCKER, "container", "ls", "--quiet", "--filter", "label=com.docker.compose.project=" + project])
            if active.returncode or active.stdout.strip():
                continue
            if refs:
                cid = refs[0]
                if not re.fullmatch("[0-9a-f]{64}", cid) or not idle_test_server(cid, oid, tag, project, fingerprint):
                    continue
                if image_of_test(tag, fingerprint) != oid or free() >= required:
                    continue
                # No stop, force, volumes, database containers, or project-wide removal.
                if run([*DOCKER, "container", "rm", cid], 60).returncode:
                    continue
            if test_references(oid) != [] or image_of_test(tag, fingerprint) != oid:
                continue
            if free() >= required:
                return
            if not run([*DOCKER, "image", "rm", "--no-prune", tag], 120).returncode:
                unpinned = True
                print("PRUEBA_RETIRADA=" + path.name[:12] + " · LIBRES_BYTES=" + str(free()), flush=True)
        except (ValueError, OSError, subprocess.TimeoutExpired):
            continue

    # Once their last image tag is gone, BuildKit can reclaim formerly shared layers.
    if unpinned and prune is not None and free() < required:
        print("LIBERACION_AUTOMATICA=CACHE_DE_PRUEBAS_RETIRADAS", flush=True)
        prune(SOURCE.parent, required, age=None)


def old_test_images(required, protected):
    if not local_docker():
        return
    for _, folder, run_id, _ in retired_builds(protected):
        # Legacy runs require the full checkpoint fingerprint and server validation.
        if folder.parent != SOURCE / ".local-staging/deploy":
            continue
        if free() >= required:
            return
        project = test_project(run_id)
        tag = "loyalty-server:" + project
        fmt = '{{.Id}}|{{json .RepoTags}}|{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.service"}}'
        check = run([*DOCKER, "image", "inspect", "--format", fmt, tag])
        if check.returncode:
            continue
        parts = check.stdout.strip().split("|")
        if (
            len(parts) != 4
            or not re.fullmatch(r"sha256:[0-9a-f]{64}", parts[0])
            or parts[2:] != [project, "loyalty-server"]
        ):
            continue
        if json.loads(parts[1]) != [tag]:
            continue
        refs = run([*DOCKER, "container", "ls", "--all", "--quiet", "--filter", "ancestor=" + parts[0]])
        if refs.returncode or refs.stdout.strip():
            continue
        # Remove this one tag only. Never pass -f; never let Docker traverse parent images.
        again = run([*DOCKER, "image", "inspect", "--format", "{{.Id}}", tag])
        if not again.returncode and again.stdout.strip() == parts[0] and free() < required:
            run([*DOCKER, "image", "rm", "--no-prune", tag], 120)


def recover(required, protected, prune):
    """Try progressively broader disposable caches and stop at the first sufficient measurement."""
    actions = (
        ("PAQUETES_APT_DESCARGADOS", apt_archives),
        ("CACHE_DOCKER_1H", lambda n: prune(SOURCE.parent, n, age="1h")),
        ("CACHE_LOCAL_GRADLE", gradle_cache),
        ("CACHE_DOCKER_SIN_USO", lambda n: prune(SOURCE.parent, n, age=None)),
        ("TRANSFORMACIONES_GRADLE", transforms),
        ("IMAGENES_DE_PRUEBAS_RETIRADAS", lambda n: old_test_images(n, protected)),
        ("SERVIDORES_DE_PRUEBA_INACTIVOS", lambda n: retired_servers(n, protected, prune)),
    )
    for label, cleanup in actions:
        before = free()
        if before >= required:
            return before
        print("LIBERACION_AUTOMATICA=" + label, flush=True)
        try:
            cleanup(required)
        except (Invalid, subprocess.TimeoutExpired, ValueError, OSError) as exc:
            print("LIBERACION_OMITIDA=" + label + " · " + type(exc).__name__, flush=True)
        after = free()
        print(
            "LIBERACION_BYTES=" + str(max(0, after - before)) + " · LIBRES_BYTES=" + str(after),
            flush=True,
        )
        if after >= required:
            return after
    return free()
