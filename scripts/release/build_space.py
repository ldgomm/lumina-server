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


def old_test_images(required, protected):
    # Only the exact, isolated and completed test project derived by staging.project_name().
    # Do not remove an image associated with *any* container, including stopped containers.
    if not local_docker():
        return
    deploy = canonical(SOURCE / ".local-staging/deploy")
    if len(protected) != 2 or not all(re.fullmatch("[0-9a-f]{40}", sha) for sha in protected):
        return
    complete = []
    for path in deploy.iterdir():
        if (
            not re.fullmatch("[0-9a-f]{40}", path.name)
            or path.name in protected
            or path.is_symlink()
            or not path.is_dir()
        ):
            continue
        try:
            receipt = json.loads(readsmall(path / "staging-run.json"))
            state = json.loads(readsmall(path / "deployment.json"))
            if (
                state.get("state") == "HTTPS_PASS"
                and receipt.get("commit") == path.name
                and receipt.get("source") == str(SOURCE)
                and re.fullmatch("[0-9a-f]{24}", receipt.get("run_id", ""))
            ):
                complete.append(((path / "deployment.json").stat().st_mtime_ns, receipt["run_id"]))
        except (KeyError, OSError, Invalid, ValueError, TypeError):
            continue
    # Keep the two most recently successful historical checkouts in addition to the live and candidate.
    for _, run_id in sorted(complete, reverse=True)[2:][::-1]:
        if free() >= required:
            return
        project = (
            "lumina-check-" + hashlib.sha256((str(SOURCE) + "\0" + run_id).encode()).hexdigest()[:24]
        )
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
