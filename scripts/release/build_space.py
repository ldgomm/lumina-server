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


# The immutable release is installed outside the checkout. These are copies Gradle
# recreates in build/install on installDist, never the JARs used by a running slot.
def build_idle():
    return not gradle_busy() and not any((SOURCE / name).exists() for name in (
        ".loyalty-checkpoint.lock", ".loyalty-staging.lock", ".loyalty-wallet.lock"))


def build_dir(path):
    if not same_disk(path) or not path.is_dir() or path.stat().st_uid != os.geteuid():
        return False
    for line in Path("/proc/self/mountinfo").read_text().splitlines():
        mounted = Path(re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), line.split()[4]))
        if mounted == path or mounted.is_relative_to(path):
            return False
    return True


def regular_copy(path):
    info = path.lstat()
    return (stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == os.geteuid()
            and not info.st_mode & 0o022 and same_disk(path))


def file_hash(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(256 * 1024), b""):
            digest.update(chunk)
    return digest.digest()


def duplicate_libraries(required):
    copies = SOURCE / "build/install/loyalty/lib"
    original = SOURCE / ".local-staging/gradle/caches/modules-2/files-2.1"
    if not build_idle() or not build_dir(copies) or not build_dir(original):
        return
    found = {}
    for entry in original.glob("*/*/*/*/*.jar"):
        if re.fullmatch("[0-9a-f]{40}", entry.parent.name) and regular_copy(entry):
            found.setdefault(entry.name, []).append(entry)
    for jar in sorted(copies.glob("*.jar")):
        if free() >= required or not build_idle():
            return
        if jar.name not in found or not regular_copy(jar):
            continue
        info = jar.lstat()
        digest = file_hash(jar)
        if any(regular_copy(p) and p.stat().st_size == info.st_size and file_hash(p) == digest for p in found[jar.name]):
            if regular_copy(jar) and jar.lstat().st_ino == info.st_ino and free() < required:
                jar.unlink()


# The unpacked hash binds each relative path and its SHA-256, in lexical order.
# Keep a changed distribution (including any local init scripts), even on a full disk.
GRADLE_DIST = "gradle-9.5.1"
GRADLE_URL = "https://services.gradle.org/distributions/" + GRADLE_DIST + "-bin.zip"
GRADLE_ZIP_SHA = "bafc141b619ad6350fd975fc903156dd5c151998cc8b058e8c1044ab5f7b031f"
GRADLE_TREE_SHA = "4d7f0c030a4d9dd3b8c33a55129e948b695ecc8173a2d2e1b2286a96eccd965f"


def distribution_fingerprint(folder):
    fingerprint = hashlib.sha256()
    for path in sorted(folder.rglob("*"), key=lambda p: p.relative_to(folder).as_posix()):
        if stat.S_ISDIR(path.lstat().st_mode):
            continue
        if not regular_copy(path):
            return None
        fingerprint.update(path.relative_to(folder).as_posix().encode("utf-8") + b"\0")
        fingerprint.update(file_hash(path))
    return fingerprint.hexdigest()


def available(url):
    return run(["curl", "-q", "--fail", "--head", "--silent", "--location", "--proto", "=https",
                "--proto-redir", "=https", "--max-time", "15", "--output", "/dev/null", url]).returncode == 0


def gradle_distribution(required):
    if not build_idle() or not shutil.rmtree.avoids_symlink_attacks:
        return
    wrapper = SOURCE / "gradle/wrapper/gradle-wrapper.properties"
    folder = SOURCE / ".local-staging/gradle/wrapper/dists" / (GRADLE_DIST + "-bin")
    if not build_dir(folder):
        return
    settings = readsmall(wrapper).decode("utf-8").replace(r"\:", ":").splitlines()
    if ([s for s in settings if s.startswith("distributionUrl")] != ["distributionUrl=" + GRADLE_URL] or
            [s for s in settings if s.startswith("distributionSha256Sum")] != ["distributionSha256Sum=" + GRADLE_ZIP_SHA]):
        return
    keys = list(folder.iterdir())
    if len(keys) != 1 or not re.fullmatch("[0-9a-z]{20,25}", keys[0].name) or not build_dir(keys[0]):
        return
    key = keys[0]
    marker = key / (GRADLE_DIST + "-bin.zip.ok")
    lock = key / (GRADLE_DIST + "-bin.zip.lck")
    dist = key / GRADLE_DIST
    if (set(key.iterdir()) != {lock, marker, dist} or not build_dir(dist)
            or not regular_copy(marker) or not regular_copy(lock) or marker.stat().st_size):
        return
    # Never evict the wrapper when offline. The wrapper itself checks the pinned ZIP
    # before installation. No redirects outside HTTPS, cookies, or curl configuration.
    if not available(GRADLE_URL):
        return
    with tool_lock(lock):
        if not build_idle() or free() >= required or distribution_fingerprint(dist) != GRADLE_TREE_SHA:
            return
        if not build_idle() or free() >= required:
            return
        fd = os.open(key, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            os.unlink(marker.name, dir_fd=fd)
            shutil.rmtree(dist.name, dir_fd=fd)
        finally:
            os.close(fd)


# Two reproducible public tools only. The Gradle artifact directory is the
# repository's SHA-1 key. A separate SHA-256 pins the actual bytes we may evict.
KOTLIN_VERSION = "2.4.20"
KOTLIN_TOOLS = (
    ("kotlin-compiler-embeddable", "", "23b042894dcabe39edd0f8bd30b7be0f25fe9933",
     "cf97161430683fb9af96dc6a7017ffae1fe8737b80d12eee11f2fe3e76f8ded8",
     "https://repo.maven.apache.org/maven2/"),
    ("kotlin-gradle-plugin", "-gradle813", "96795a83dccfa62e6f7ad209b2a10c1ed9db0ce7",
     "e9b18ac15c81b55d6d336356f9197aa1fb9f9371e0e76fbd2b06871cb5cf46b2",
     "https://plugins.gradle.org/m2/"),
)


def kotlin_tools(required):
    cache = SOURCE / ".local-staging/gradle/caches/modules-2"
    lock = cache / "modules-2.lock"
    if not build_idle() or not build_dir(cache) or not lock.exists() or not regular_copy(lock):
        return
    if ('kotlin = "' + KOTLIN_VERSION + '"') not in readsmall(
            SOURCE / "gradle/libs.versions.toml").decode("utf-8").splitlines():
        return
    for artifact, variant, key, expected, repository in KOTLIN_TOOLS:
        if free() >= required or not build_idle():
            return
        name = artifact + "-" + KOTLIN_VERSION + variant + ".jar"
        jar = cache / "files-2.1/org.jetbrains.kotlin" / artifact / KOTLIN_VERSION / key / name
        if not jar.exists() or not regular_copy(jar):
            continue
        url = repository + "org/jetbrains/kotlin/" + artifact + "/" + KOTLIN_VERSION + "/" + name
        if not available(url):
            continue
        with tool_lock(lock):
            if not build_idle() or not build_dir(cache) or not regular_copy(jar):
                continue
            info = jar.stat()
            if file_hash(jar).hex() != expected or free() >= required or not build_idle():
                continue
            if regular_copy(jar) and jar.lstat().st_ino == info.st_ino:
                jar.unlink()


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
        ("COPIAS_COMPILACION_GRADLE", duplicate_libraries),
        ("DISTRIBUCION_GRADLE_VERIFICADA", gradle_distribution),
        ("HERRAMIENTAS_KOTLIN_VERIFICADAS", kotlin_tools),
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
