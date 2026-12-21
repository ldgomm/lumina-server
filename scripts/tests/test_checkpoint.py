import base64
import importlib.util
from pathlib import Path
import tempfile
import sys
import unittest
from unittest.mock import Mock, patch

spec = importlib.util.spec_from_file_location('checkpoint', Path(__file__).resolve().parents[1]/'checkpoint.py')
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)


class TemporaryPostgresTests(unittest.TestCase):
    cid = 'c' * 64
    volume = 'd' * 64

    def setUp(self):
        self.db = c.TemporaryPostgres(Path('/tmp/Proyecto Lúmina'))
        self.description = '|'.join([self.cid, '/' + self.db.name, 'postgres:16', 'true', self.db.owner,
                                    'volume:' + self.volume + ':/var/lib/postgresql/data,'])

    def result(self, text='', code=0):
        return Mock(stdout=text, returncode=code)

    def test_normal_stop_targets_the_verified_id_and_checks_anonymous_volume_retirement(self):
        command = self.db.command()
        self.assertIn('--rm', command)
        self.assertIn(self.db.label + '=' + self.db.owner, command)
        self.assertNotIn('--volume', command)
        self.assertNotEqual(self.db.owner, c.TemporaryPostgres(Path('/tmp/Proyecto Lúmina')).owner)
        responses = [self.result(self.description), self.result(self.description), self.result(),
                     self.result(self.volume), self.result()]
        with patch.object(c.subprocess, 'run', side_effect=responses) as docker, patch.object(c.time, 'sleep'):
            self.assertTrue(self.db.identify())
            self.assertTrue(self.db.stop())
        calls = [item.args[0] for item in docker.call_args_list]
        self.assertEqual(calls[0][-1], self.db.name)
        self.assertEqual(calls[1][-1], self.cid)
        self.assertEqual(calls[2], ['docker', 'stop', '--time', '12', self.cid])
        self.assertEqual(calls[3:], [['docker', 'volume', 'ls', '-q', '--filter', 'name=^' + self.volume + '$']] * 2)

    def test_wrong_owner_image_name_or_mount_never_controls_a_container(self):
        for original, alternate in [(self.db.name, 'loyalty-staging'), (self.db.owner, 'e' * 64),
                                    ('postgres:16', 'other'), ('true', 'false'), ('volume:', 'bind:'),
                                    (self.volume, 'loyalty-staging-data'), ('data,', 'data,volume:other:/more,')]:
            with self.subTest(change=original), patch.object(c.subprocess, 'run',
                    return_value=self.result(self.description.replace(original, alternate))) as docker:
                self.assertFalse(self.db.stop())
                self.assertEqual(docker.call_count, 1)
                self.assertEqual(docker.call_args.args[0][1:3], ['container', 'inspect'])

    def test_changed_id_or_volume_and_failed_inspection_are_rejected_before_stop(self):
        with patch.object(c.subprocess, 'run', return_value=self.result(self.description)):
            self.assertTrue(self.db.identify())
        for result in [self.result(self.description.replace(self.cid, 'a' * 64)),
                       self.result(self.description.replace(self.volume, 'f' * 64)),
                       self.result(self.description, 1), self.result('')]:
            with patch.object(c.subprocess, 'run', return_value=result) as docker:
                self.assertFalse(self.db.stop())
                docker.assert_called_once()

    def test_incomplete_cleanup_is_reported_without_removing_volumes_or_other_resources(self):
        for responses in [[self.result(self.description), self.result('', 1)],
                          [self.result(self.description), self.result()] + [self.result(self.volume)] * 4]:
            with patch.object(c.subprocess, 'run', side_effect=responses) as docker, patch.object(c.time, 'sleep'):
                self.assertFalse(self.db.stop())
            self.assertTrue(all('rm' not in call.args[0] and 'prune' not in call.args[0]
                                for call in docker.call_args_list))


class CheckpointTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='loyalty-workflow-test-')
        self.root = Path(self.temp.name)
        self.project = self.root/'project'
        self.project.mkdir()
        self.evidence = self.root/'evidence'
        self.evidence.mkdir()
        self.write('src/main/kotlin/App.kt', 'fun main() { println("hello") }\n')
        self.write('.gitignore', '.env\n.kotlin/\n')
        self.g('init')
        self.g('config', 'user.name', 'Checkpoint Test')
        self.g('config', 'user.email', 'checkpoint-test@example.invalid')
        self.g('config', 'commit.gpgsign', 'false')
        self.g('config', 'core.hooksPath', str(self.root/'empty-hooks'))

    def tearDown(self):
        self.temp.cleanup()

    def write(self, name, value):
        p = self.project/name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(value)
        return p

    def g(self, *args, check=True):
        return c.git(self.project, *args, check=check)

    def checkpoint(self, run_id='test-run', tested=None, validation=None):
        return c.create_checkpoint(self.project, tested or c.snapshot(self.project), self.evidence, run_id, validation or {'status':'CORE_TESTS_PASS','tests':c.TOTAL_TESTS,'staging':'LOCAL_STAGING_PASS'})

    def test_postgres_timeout_preserves_partial_progress_and_redacts_console(self):
        command = [sys.executable, '-c', "import time; print('> Task :postgresTest', flush=True); "
                   "print('ExampleTest > reads() PASSED', flush=True); print('private-value', flush=True); time.sleep(60)"]
        check = c.run_logged(self.project, self.evidence, 'postgres', command, 1, None,
                             lambda value: value.replace('private-value', '[REDACTED]'), postgres=True)
        self.assertTrue(check['timed_out'])
        self.assertEqual(124, check['exit_code'])
        self.assertEqual(':postgresTest', check['last_gradle_task'])
        self.assertEqual(1, check['test_events'])
        self.assertIn('PRUEBAS_TERMINADAS=1', (self.evidence/'progress.log').read_text())
        self.assertNotIn('private-value', (self.evidence/'postgres.log').read_text())
        self.assertIn('[REDACTED]', (self.evidence/'postgres.log').read_text())

    def test_child_exit_124_is_distinguished_from_the_checkpoint_deadline(self):
        check = c.run_logged(self.project, self.evidence, 'postgres',
                             [sys.executable, '-c', 'raise SystemExit(124)'], 10, None, str, postgres=True)
        self.assertEqual(124, check['exit_code'])
        self.assertFalse(check['timed_out'])
        self.assertEqual(0, check['test_events'])

    def test_initial_commit_preserves_staged_secret_without_including_it(self):
        self.write('.env', 'PRIVATE_VALUE=only-local\n')
        self.g('add', '-f', '.env')
        self.write('.kotlin/cache.salive', 'cache')
        result = self.checkpoint()
        self.assertEqual(result['hash'], self.g('rev-parse','HEAD').stdout.decode().strip())
        self.assertNotEqual(0, self.g('cat-file','-e','HEAD:.env',check=False).returncode)
        self.assertIn('.env', self.g('diff','--cached','--name-only').stdout.decode())
        self.assertNotIn('.kotlin', self.g('ls-tree','-r','--name-only','HEAD').stdout.decode())
        self.assertEqual(b'', self.g('diff','--name-only','--','src').stdout)

    def test_repeated_pass_creates_a_checkpoint_without_rewriting_history(self):
        first = self.checkpoint('first')
        second = self.checkpoint('second')
        self.assertNotEqual(first['hash'], second['hash'])
        self.assertEqual(first['hash'], second['parent'])
        self.assertEqual(first['tree'], second['tree'])

    def test_partial_or_failed_validation_never_commits(self):
        for result in ({'status':'UNIT_PASS','tests':23},{'status':'CORE_TESTS_PASS','tests':c.TOTAL_TESTS-1},{'status':'FAIL','tests':c.TOTAL_TESTS},{'status':'CORE_TESTS_PASS','tests':c.TOTAL_TESTS,'staging':'LOCAL_STAGING_FAILED'}):
            with self.assertRaises(RuntimeError):
                self.checkpoint(validation=result)
        self.assertNotEqual(0, self.g('rev-parse','--verify','HEAD',check=False).returncode)

    def test_edits_after_validation_are_not_committed(self):
        tested = c.snapshot(self.project)
        self.write('src/main/kotlin/App.kt', 'fun main() { println("different") }\n')
        with self.assertRaises(RuntimeError):
            self.checkpoint(tested=tested)
        self.assertNotEqual(0, self.g('rev-parse','--verify','HEAD',check=False).returncode)

    def test_staging_outside_scope_survives_existing_repo_commit(self):
        self.write('private-notes.txt','original\n')
        self.g('add','private-notes.txt')
        self.g('commit','-m','Existing unrelated history')
        self.write('private-notes.txt','staged change\n')
        self.g('add','private-notes.txt')
        staged = self.g('rev-parse',':private-notes.txt').stdout
        self.checkpoint()
        self.assertEqual(staged, self.g('rev-parse',':private-notes.txt').stdout)
        self.assertEqual(b'original\n',self.g('show','HEAD:private-notes.txt').stdout)

    def test_nested_project_commit_only_changes_project_scope(self):
        outer = self.project
        self.write('outer-notes.txt','outside\n')
        self.g('add','outer-notes.txt')
        self.g('commit','-m','Outer')
        self.project = outer/'apps'/'loyalty'
        self.project.mkdir(parents=True)
        self.write('src/main/kotlin/App.kt','fun main() = Unit\n')
        self.write('.gitignore','.env\n')
        result = self.checkpoint()
        names = c.git(outer,'diff-tree','--no-commit-id','--name-only','-r',result['hash']).stdout.decode().splitlines()
        self.assertTrue(names)
        self.assertTrue(all(n.startswith('apps/loyalty/') for n in names),names)
        self.assertEqual(b'',self.g('diff','--name-only').stdout)

    def test_existing_git_index_lock_is_preserved(self):
        path = self.project/'.git/index.lock'
        path.write_text('another process')
        with self.assertRaises(FileExistsError):
            self.checkpoint()
        self.assertEqual('another process',path.read_text())

    def test_detached_head_is_not_changed(self):
        self.checkpoint()
        self.g('checkout','--detach','HEAD')
        head = self.g('rev-parse','HEAD').stdout
        with self.assertRaises(RuntimeError):
            self.checkpoint('detached')
        self.assertEqual(head,self.g('rev-parse','HEAD').stdout)

    def test_kotlin_fragment_accepts_reformat_and_keeps_other_text(self):
        source='// keep me\nval checksum = Security\n    .hash(\n        sql,\n    )\n// keep this too\n'
        changed=c.replace_kotlin_fragment(source,'Security.hash(sql)','SqlFingerprint.checksum(sql)')
        self.assertEqual('// keep me\nval checksum = SqlFingerprint.checksum(sql)\n// keep this too\n',changed)
        self.assertEqual(changed,c.replace_kotlin_fragment(changed,'Security.hash(sql)','SqlFingerprint.checksum(sql)'))
        self.assertEqual('first(); newer()',c.replace_kotlin_fragment('first()\nsecond()','first(); second()','first(); newer()'))

    def test_verification_preserves_the_published_commit_and_index(self):
        head=self.checkpoint()['hash'];tested=c.snapshot(self.project)
        index=(self.project/'.git/index').read_bytes()
        result=c.verify_existing_commit(self.project,tested,head)
        self.assertEqual(result,{'status':'VERIFIED','hash':head,'pushed':None})
        self.assertEqual(head,self.g('rev-parse','HEAD').stdout.decode().strip())
        self.assertEqual(index,(self.project/'.git/index').read_bytes())

    def test_verification_accepts_a_clean_detached_revision(self):
        head=self.checkpoint()['hash'];self.g('checkout','--detach',head)
        self.assertEqual(c.verify_existing_commit(self.project,c.snapshot(self.project),head)['hash'],head)
        self.assertNotEqual(self.g('symbolic-ref','--quiet','HEAD',check=False).returncode,0)

    def test_verification_rejects_wrong_revision_and_untracked_changes(self):
        head=self.checkpoint()['hash'];tested=c.snapshot(self.project)
        with self.assertRaises(RuntimeError):c.verify_existing_commit(self.project,tested,'0'*40)
        self.write('untracked.txt','concurrent change')
        with self.assertRaises(RuntimeError):c.verify_existing_commit(self.project,tested,head)
        self.assertEqual(head,self.g('rev-parse','HEAD').stdout.decode().strip())

    def test_verification_rejects_edits_after_the_tested_snapshot(self):
        self.checkpoint();tested=c.snapshot(self.project)
        self.write('src/main/kotlin/App.kt','fun changed() = Unit\n')
        with self.assertRaises(RuntimeError):c.verify_existing_commit(self.project,tested,self.g('rev-parse','HEAD').stdout.decode().strip())
        changed=self.checkpoint()['hash']
        with self.assertRaisesRegex(RuntimeError,'TESTED_SOURCE_CHANGED'):c.verify_existing_commit(self.project,tested,changed)

    def test_verification_never_initialises_a_missing_repository(self):
        empty=self.root/'empty';empty.mkdir()
        with self.assertRaises(RuntimeError):c.verify_existing_commit(empty,{},'0'*40)
        self.assertFalse((empty/'.git').exists())

    def test_patch_repetition_does_not_duplicate_a_nested_original_fragment(self):
        before='db.migrate();val f=fixture();earn(f)'
        after='db.migrate(); updateLegacy(); db.migrate();val f=fixture();earn(f)'
        self.assertEqual(after,c.replace_kotlin_fragment(before,before,after))
        self.assertEqual(after,c.replace_kotlin_fragment(after,before,after))

    def test_real_kotlin_change_and_new_comments_are_not_overwritten(self):
        with self.assertRaises(RuntimeError):
            c.replace_kotlin_fragment('val x = Security.hash(other)','Security.hash(sql)','SqlFingerprint.checksum(sql)')
        with self.assertRaises(RuntimeError):
            c.replace_kotlin_fragment('Security.hash(/* important */ sql)','Security.hash(sql)','SqlFingerprint.checksum(sql)')

    def test_update_preflight_prevents_partial_write(self):
        self.write('src/main/kotlin/Database.kt','fun changed() = Unit\n')
        updates={
            'docs/new.md':{'mode':'new','content':base64.b64encode(b'new').decode()},
            'src/main/kotlin/Database.kt':{'mode':'kotlin_patch','edits':[{'before':'Security.hash(sql)','after':'SqlFingerprint.checksum(sql)'}]},
        }
        with self.assertRaises(RuntimeError):
            c.apply_updates(self.project,updates,self.evidence)
        self.assertFalse((self.project/'docs/new.md').exists())

    def test_unrelated_reformat_and_editorconfig_are_preserved(self):
        original='fun main() {\n    println("hello")\n}\n'
        self.write('src/main/kotlin/App.kt',original)
        self.write('.editorconfig','root = true\n[*]\nindent_size = 2\n')
        updates={'.editorconfig':{'mode':'create_if_missing','content':base64.b64encode(b'indent_size = 4').decode()}}
        self.assertEqual([],c.apply_updates(self.project,updates,self.evidence))
        self.assertEqual(original,(self.project/'src/main/kotlin/App.kt').read_text())
        self.assertIn('indent_size = 2',(self.project/'.editorconfig').read_text())

    def test_sensitive_files_and_private_key_contents_are_blocked(self):
        for name in ('.env','.env.local','.env.wallet','.env','.local-staging/access.html','.local-staging/logs/output.log','src/card.pkpass','src/passes.pkpasses','src/certificate.pfx','.local-demo.json','src/key.pem','src/service-account.json','.kotlin/sessions/a.salive','docs/production.json','src/continuity.json','src/agency.sqlite','src/wallet.dump','src/live.db'):
            self.assertFalse(c.allowed(name),name)
        self.assertTrue(c.allowed('.env.example'))
        self.write('src/config.txt','-----BEGIN '+'PRIVATE KEY-----\ndata\n')
        with self.assertRaises(RuntimeError):
            c.snapshot(self.project)

    def test_local_checkpoint_rejects_production_environment_and_releases(self):
        c.require_development_checkout(self.project,{})
        for env in ({'LUMINA_PROFILE':'production'},{'LOYALTY_PROFILE':'production'},{'PRODUCTION_IDENTITY_PATH':'/private/seal.json'}):
            with self.assertRaises(RuntimeError):c.require_development_checkout(self.project,env)
        self.write('release.json','{}')
        with self.assertRaises(RuntimeError):c.require_development_checkout(self.project,{})
        self.assertEqual('{}',(self.project/'release.json').read_text())

    def test_local_checkpoint_rejects_private_production_config_without_modifying_it(self):
        for value in ('LOYALTY_PROFILE=production\n','export LUMINA_PROFILE="production"\n','PRODUCTION_IDENTITY_PATH=/private/seal.json\n'):
            self.write('.env.wallet',value)
            with self.assertRaises(RuntimeError):c.require_development_checkout(self.project,{})
            self.assertEqual(value,(self.project/'.env.wallet').read_text())

    def test_symlinked_source_is_not_silently_omitted(self):
        external=self.root/'external'
        external.mkdir()
        (self.project/'src/linked').symlink_to(external,target_is_directory=True)
        with self.assertRaises(RuntimeError):
            c.snapshot(self.project)


if __name__ == '__main__':
    unittest.main()
