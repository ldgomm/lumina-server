"""Synthetic VPS only. No host configuration, Docker, external calls or real services."""
import contextlib
import fcntl
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, Mock
import zipfile

base = Path(__file__).resolve().parents[1]
def module(relative):
    spec = importlib.util.spec_from_file_location('fixture_' + Path(relative).stem, base / relative)
    obj = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(obj)
    return obj

space = module('release/build_space.py')
deploy = module('deploy.py')
MIB = 1024**2
limit = 7 * 1024**3
gap = 452 * MIB


def dump(path, obj):
    path.write_text(json.dumps(obj))


class HistoryTest(unittest.TestCase):
    def setUp(self):
        t = self.enterContext(tempfile.TemporaryDirectory())
        self.root = Path(t).resolve()
        self.source = self.root / 'source'
        self.deploy = self.source / '.local-staging/deploy'
        self.proc = self.root / 'proc'
        self.active = self.root / 'state'
        self.slots = self.root / 'slots'
        self.releases = self.root / 'releases'
        for d in [self.deploy, self.proc / 'self', self.active, self.slots, self.releases]:
            d.mkdir(mode=0o700, parents=True)
        self.mounts = self.proc / 'self/mountinfo'
        self.mounts.write_text("100 1 8:1 / / rw - ext4 /dev/fake rw\n")
        self.lock = self.active / 'release.lock'
        self.lock.touch()
        self.captured = self.enterContext(contextlib.redirect_stdout(io.StringIO()))
        self.protect = ('a' * 40, 'b' * 40)
        for key, value in [('SOURCE', self.source), ('PROC_ROOT', self.proc), ('HISTORY_ROOT', self.active),
                           ('SLOTS_ROOT', self.slots), ('gradle_busy', lambda: False), ('free', lambda: limit - gap)]:
            self.enterContext(patch.object(space, key, value))
        self.run_dirs = {}
        self.jars = {}
        self.archives = {}
        self.orig = {}
        for idx, ident in enumerate('abcdef'):
            self.record(ident, idx)
        self.live('a', 'f')

    def live(self, active, previous):
        a, b = [str(self.jars[i].parents[2]) for i in (active, previous)]
        dump(self.active / 'active.json', {'slot':'blue', 'release':a, 'previous':{'release':b}})
        (self.slots / 'blue.env').write_text('RELEASE=' + a + '\n')
        (self.slots / 'green.env').write_text('RELEASE=' + b + '\n')

    def record(self, ident, idx):
        commit = ident * 40
        receipt = self.deploy / commit
        run = receipt / 'tests' / ('loyalty_v075_resultado_20261215T143522010101Z_' + ident * 6)
        self.run_dirs[ident] = run
        (run / 'after/src').mkdir(parents=True)
        (run / 'after/src/a.kt').write_bytes(b'original source')
        manifest = {'src/a.kt': {'sha256':hashlib.sha256(b'original source').hexdigest(), 'mode':'100644'}}
        dump(run / 'current_manifest.json', manifest)
        dump(run / 'RESULTADO.json', {
            'core_status':'CORE_TESTS_PASS', 'project':str(self.source), 'tested_manifest':manifest,
            'auto_commit':{'hash':commit, 'status':'VERIFIED'}, 'staging':{
                'compose_project':space.test_project(ident * 24), 'source_sha':ident * 64,
                'status':'LOCAL_STAGING_PASS', 'http_checks':'PASS'}})
        archive = run.parent / (run.name + '.zip')
        self.archives[ident] = archive
        with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as z:
            for path in run.rglob('*'):
                if path.is_file():
                    z.write(path, path.relative_to(run.parent).as_posix())
        self.orig[ident] = archive.read_bytes()
        dump(receipt / 'staging-run.json', {'commit':commit, 'source':str(self.source), 'run_id':ident * 24})
        release = self.releases / (commit + '-1234abcd')
        jar = release / 'wallet/lib/example-1.2.3.jar'
        jar.parent.mkdir(parents=True)
        self.jars[ident] = jar
        jar.write_bytes(b'PK\x03\x04' + bytes(range(256)) * 1024)
        jar.chmod(0o600)
        files = {'wallet/lib/'+jar.name:hashlib.sha256(jar.read_bytes()).hexdigest()}
        sha = hashlib.sha256(json.dumps(files, sort_keys=True, separators=(',',':')).encode()).hexdigest()
        dump(release / 'release.json', {'format':1,'commit':commit,'files':files,'sha':sha})
        stamp = {'sha':sha,'release':str(release)}
        dump(receipt / 'candidate.json',stamp)
        stamp.update(state='HTTPS_PASS',receipt=str(run / 'RESULTADO.json'))
        dump(receipt / 'deployment.json',stamp)
        os.utime(receipt / 'deployment.json', (500+idx,500+idx))

    def after(self, k):
        return self.run_dirs[k] / 'after'

    def test_archived_source_reclaimed_and_archive_receipts_and_protected_builds_survive(self):
        with patch.object(space,'free',side_effect=lambda: limit if not self.after('c').exists() else limit-gap):
            space.archived_snapshots(limit, self.protect)
        for k, path in self.archives.items():
            self.assertEqual(self.after(k).exists(), k != 'c')
            self.assertEqual(path.read_bytes(),self.orig[k])
            self.assertTrue((self.run_dirs[k] / 'RESULTADO.json').exists())
        with zipfile.ZipFile(self.archives['c']) as z:
            self.assertEqual(z.read(self.run_dirs['c'].name+'/after/src/a.kt'), b'original source')
        space.archived_snapshots(limit,self.protect)
        self.assertFalse(self.after('d').exists())
        for k in 'abef':
            self.assertTrue(self.after(k).exists())

    def test_tampering_corruption_and_unrelated_files_keep_expanded_copy(self):
        f = self.after('d') / 'src/a.kt'
        f.write_bytes(b'original sourcE')
        self.archives['c'].write_bytes(b'damaged')
        space.archived_snapshots(limit,self.protect)
        self.assertTrue(self.after('c').exists())
        self.assertTrue(self.after('d').exists())
        self.archives['c'].write_bytes(self.orig['c'])
        f.write_bytes(b'original source')
        (self.after('c')/'unknown').write_text('keep')
        (self.after('d')/'other').symlink_to(self.after('a'))
        space.archived_snapshots(limit,self.protect)
        self.assertTrue(self.after('c').exists() and self.after('d').exists())

    def test_wrong_project_failed_deployment_and_build_in_use_are_skipped(self):
        with patch.object(space,'gradle_busy',return_value=True):
            space.archived_snapshots(limit,self.protect)
        for k in 'cd':
            self.assertTrue(self.after(k).exists())
        dump(self.deploy/('c'*40)/'deployment.json',{'state':'PREPARED'})
        path = self.run_dirs['d'] / 'RESULTADO.json'
        dump(path,dict(json.loads(path.read_text()),project='/another'))
        space.archived_snapshots(limit,self.protect)
        space.historical_duplicates(limit,self.protect)
        self.assertTrue(all(self.after(k).exists() and jar.stat().st_nlink == 1 for k,jar in self.jars.items()))

    def test_452_mib_shortfall_rechecked_through_real_preflight(self):
        # Simulate the disk accounting. Files, SHA-256 checks, ZIP and link are real.
        size = lambda: limit-gap + (10*MIB if not self.after('c').exists() else 0) + (
                         9*MIB if not self.after('d').exists() else 0) + (
                         433*MIB if self.jars['c'].samefile(self.jars['d']) else 0)
        self.assertEqual(size(), 6716*MIB)
        before = {k:(j.read_bytes(),j.stat().st_ino) for k,j in self.jars.items()}
        with contextlib.ExitStack() as stack:
            stack.enter_context(patch.object(space, 'free', side_effect=size))
            for name in ['apt_archives','gradle_cache','transforms','duplicate_libraries','gradle_distribution',
                         'kotlin_tools','old_test_images','retired_servers']:
                stack.enter_context(patch.object(space,name))
            stack.enter_context(patch.object(deploy,'SOURCE',Path('/opt/lumina/source')))
            stack.enter_context(patch.object(deploy.shutil,'disk_usage',side_effect=lambda p: Mock(free=size())))
            stack.enter_context(patch.object(deploy,'prune_old_build_cache'))
            recover = stack.enter_context(patch.object(deploy,'recover_build_space',
                       side_effect=lambda n,p:space.recover(n,p,lambda *a,**kw:None)))
            deploy.check_build_space(auto=True,protected=self.protect)
            self.assertEqual(size(),limit)
            deploy.check_build_space(auto=True,protected=self.protect)
            self.assertEqual(recover.call_count,1)
        self.assertIn('CACHE_RECUPERADA_BYTES='+str(gap),self.captured.getvalue())
        for k,j in self.jars.items():
            self.assertEqual(j.read_bytes(),before[k][0])
            self.assertEqual(j.stat().st_nlink,2 if k in 'cd' else 1)
            if k not in 'cd':
                self.assertEqual(j.stat().st_ino,before[k][1])

    def test_in_use_slots_processes_external_links_modified_libraries_and_mounts_preserved(self):
        c = self.jars['c']
        d = self.jars['d']
        original = d.read_bytes()
        self.live('a','c')
        space.historical_duplicates(limit,self.protect)
        self.assertFalse(c.samefile(d))
        self.live('a','f')
        (self.proc / '88/fd').mkdir(parents=True)
        (self.proc / '88/maps').write_bytes(b'')
        (self.proc / '88/cmdline').write_bytes(b'java\x00')
        (self.proc / '88/fd/7').symlink_to(c)
        space.historical_duplicates(limit,self.protect)
        self.assertFalse(c.samefile(d))
        (self.proc / '88/fd/7').unlink()
        d.write_bytes(original[:-3] + b'xyz')
        space.historical_duplicates(limit,self.protect)
        self.assertFalse(c.samefile(d))
        d.write_bytes(original)
        os.link(c,self.root/'unrelated')
        space.historical_duplicates(limit,self.protect)
        self.assertFalse(c.samefile(d))
        (self.root/'unrelated').unlink()
        self.mounts.write_text('100 1 8:1 / ' + str(d.parent).replace(' ',r'\040') + ' rw - ext4 /dev/fake rw\n')
        space.historical_duplicates(limit,self.protect)
        self.assertFalse(c.samefile(d))

    def test_release_lock_and_atomic_failure_leave_both_paths_intact(self):
        c = self.jars['c']
        d = self.jars['d']
        with self.lock.open() as f:
            fcntl.flock(f,fcntl.LOCK_EX | fcntl.LOCK_NB)
            with self.assertRaises(BlockingIOError):
                space.historical_duplicates(limit,self.protect)
        self.assertFalse(c.samefile(d))
        with patch.object(space.os,'replace',side_effect=OSError('no space')) as replace:
            space.historical_duplicates(limit,self.protect)
            self.assertEqual(replace.call_count,1)
        self.assertEqual(list(d.parent.iterdir()),[d])
        self.assertEqual(c.read_bytes(),d.read_bytes())
        self.assertFalse(c.samefile(d))

    def test_still_missing_one_byte_must_block(self):
        with patch.object(deploy,'SOURCE',Path('/opt/lumina/source')), patch.object(
                deploy.shutil,'disk_usage',return_value=Mock(free=limit-gap)), patch.object(
                deploy,'prune_old_build_cache'), patch.object(deploy,'recover_build_space',return_value=limit-1):
            with self.assertRaisesRegex(deploy.Blocked,'BUILD_DISK_SPACE_REQUIRED'):
                deploy.check_build_space(auto=True,protected=self.protect)
        self.assertIn('BUILD_SPACE_MISSING_BYTES=1', self.captured.getvalue())

    def test_delayed_buildkit_bytes_are_remeasured_without_repeating_cleanup(self):
        with contextlib.ExitStack() as stack:
            stack.enter_context(patch.object(space,'SOURCE',Path('/opt/lumina/source')))
            for name in ('apt_archives','gradle_cache','transforms','duplicate_libraries','archived_snapshots',
                         'gradle_distribution','kotlin_tools','old_test_images','retired_servers','historical_duplicates'):
                stack.enter_context(patch.object(space,name))
            wait = stack.enter_context(patch.object(space.time,'sleep'))
            stack.enter_context(patch.object(space,'free',side_effect=lambda:limit if wait.called else limit-gap))
            prune=Mock()
            self.assertEqual(space.recover(limit,self.protect,prune),limit)
            wait.assert_called_once_with(1)
            self.assertEqual(prune.call_count,2)
