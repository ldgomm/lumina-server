"""Fictional data and simulated process boundaries. Live deployment is a separate gate."""
import base64
import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import production as p

class ProductionTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix='lumina-prod-test-');self.addCleanup(self.temp.cleanup)
        # macOS can expose the system temporary directory through /var → /private/var.
        self.root = Path(self.temp.name).resolve(strict=True)
        self.data = self.root/'agency'
        self.data.mkdir(mode=0o700)
        with sqlite3.connect(self.data/'agency.sqlite') as db:
            db.executescript((p.SQL_ROOT/'lumina/infrastructure/schema.sql').read_text())
            for migration in sorted((p.SQL_ROOT/'lumina/infrastructure/migrations').glob('*.sql')):
                db.executescript(migration.read_text())
            db.execute("PRAGMA user_version=12")
            db.execute("INSERT INTO accounts(id,kind,email,password,name,active) VALUES('a','AGENCY','agency@example.test','fictional','Agencia',1)")
        (self.data/'agency.sqlite').chmod(0o600);p.write_private(self.data/'agency.key',bytes([6])*32)
        self.n={k:'fictional-'+k for k in p.NATIVE_NAMES}
        self.n.update(DATABASE_URL='jdbc:postgresql://127.0.0.1:5432/lumina',DATABASE_USER='lumina',DATABASE_PASSWORD='fictional-db',IDENTITY_PEPPER='P'*48,PLATFORM_ADMIN_TOKEN='T'*48,WALLET_DATA_KEY=base64.b64encode(bytes([7])*32).decode(),PUBLIC_BASE_URL='https://wallet.example.com',APPLE_PASS_TYPE_ID='pass.com.example.lumina',APPLE_TEAM_ID='ABCDEFGHIJ',GOOGLE_WALLET_ISSUER_ID='123456',APPLE_WALLET_ENABLED='true',GOOGLE_WALLET_ENABLED='true',APPLE_P12_PASSWORD='fictional-p12')
        for key in p.MATERIAL:
            path=self.root/key;p.write_private(path,json.dumps({'type':'service_account','client_email':'test@example.test','private_key':'fictional'}) if key=='GOOGLE_WALLET_SERVICE_ACCOUNT_PATH' else 'fictional');self.n[key]=str(path)
        for name in ['backups','releases','runtime','identity']:(self.root/name).mkdir(mode=0o700)
        self.c={'native':self.n,'portal':{'LUMINA_ORIGIN':'https://portal.example.com','LUMINA_DATA_DIR':str(self.data),'LUMINA_LOYALTY_ADMIN_TOKEN':'T'*48},'identity_file':str(self.root/'identity/continuity.json'),'backup_dir':str(self.root/'backups'),'release_root':str(self.root/'releases'),'runtime_dir':str(self.root/'runtime')}
        self.config=self.root/'production.json';p.save_json(self.config,self.c);self.c['_path']=str(self.config)
    def pg(self,c,sql):
        if 'json_build_object' in sql:return json.dumps({'name':'lumina','created':'123','versions':list(range(1,18))})
        if 'fingerprint' in sql:return p.digest(bytes([7])*32)
        return '0'
    def sealed(self):
        with patch.object(p,'pg',self.pg):return p.seal(self.c)
    def candidate(self):
        d=self.root/'releases/candidate';d.mkdir();p.write_private(d/'app','candidate')
        files={'app':p.digest('candidate')};m={'files':files,'sha':p.digest(json.dumps(files,sort_keys=True,separators=(',',':')))};p.save_json(d/'release.json',m)
        return d,m
    def verified(self,seal):
        d=self.root/'backups/b';d.mkdir(mode=0o700);p.write_private(d/'wallet.dump','fictional')
        p.write_private(d/'agency.sqlite',(self.data/'agency.sqlite').read_bytes());m={'seal_sha':p.digest(json.dumps(seal,sort_keys=True)),'files':{'wallet.dump':p.digest('fictional'),'agency.sqlite':p.digest((d/'agency.sqlite').read_bytes())}};p.save_json(d/'backup.json',m)
        p.save_json(d/'verified.json',{'status':'RESTORE_PASS','checked':time.time(),'seal_sha':p.digest(json.dumps(seal,sort_keys=True)),'backup_manifest':p.digest((d/'backup.json').read_bytes())});return d
    def test_portal_price_and_courtesy_migrations_are_rehearsed_and_can_be_retried(self):
        path=self.data/'agency.sqlite'
        name='lumina/infrastructure/extensions/commercial-prices.sql'
        self.assertIn(name,p.MEMBERSHIP_SQL)
        self.assertNotIn('commercial-prices',p.pg_calendar_script())
        self.assertIn('infrastructure/persistence/extensions/purchase-description.sql',p.MEMBERSHIP_SQL)
        self.assertIn('ADD COLUMN description VARCHAR(160)',p.pg_calendar_script())
        self.assertNotIn('purchase-description',p.PORTAL_EXTENSIONS)
        for _ in range(2):
            p.apply_portal_calendar(path)
            with sqlite3.connect(path) as db:
                self.assertIn('quoted_other_minor',[row[1] for row in db.execute('PRAGMA table_info(package_order_lines)')])
                self.assertIn('source_plan_id',[row[1] for row in db.execute('PRAGMA table_info(package_order_lines)')])
                self.assertIn('after_trial',[row[1] for row in db.execute('PRAGMA table_info(package_orders)')])
                self.assertIn('lumina/infrastructure/extensions/wallet-after-trial.sql',p.MEMBERSHIP_SQL)
                pauses='lumina/infrastructure/extensions/service-pauses.sql'
                self.assertIn(pauses,p.MEMBERSHIP_SQL)
                self.assertEqual(db.execute("SELECT checksum FROM lumina_extensions WHERE name='service-pauses'").fetchone(),(p.file_digest(p.SQL_ROOT/pauses),))
                self.assertEqual(db.execute('SELECT COUNT(*) FROM latest_service_pauses').fetchone(),(0,))
                links='lumina/infrastructure/extensions/assistant-reply-links.sql'
                self.assertIn(links,p.MEMBERSHIP_SQL)
                self.assertNotIn('assistant-reply-links',p.PG_EXTENSIONS)
                self.assertEqual(db.execute("SELECT checksum FROM lumina_extensions WHERE name='assistant-reply-links'").fetchone(),(p.file_digest(p.SQL_ROOT/links),))
                self.assertEqual(db.execute('SELECT COUNT(*) FROM assistant_reply_links').fetchone(),(0,))
                media='lumina/infrastructure/extensions/assistant-media.sql'
                self.assertIn(media,p.MEMBERSHIP_SQL)
                self.assertNotIn('assistant-media',p.PG_EXTENSIONS)
                self.assertEqual(db.execute("SELECT checksum FROM lumina_extensions WHERE name='assistant-media'").fetchone(),(p.file_digest(p.SQL_ROOT/media),))
                self.assertEqual(db.execute('SELECT COUNT(*) FROM assistant_media_options').fetchone(),(0,))
                self.assertEqual(db.execute('SELECT COUNT(*) FROM assistant_media_inputs').fetchone(),(0,))
                waiting='lumina/infrastructure/extensions/assistant-waiting-media.sql'
                self.assertIn(waiting,p.MEMBERSHIP_SQL)
                self.assertNotIn('assistant-waiting-media',p.PG_EXTENSIONS)
                self.assertEqual(db.execute("SELECT checksum FROM lumina_extensions WHERE name='assistant-waiting-media'").fetchone(),(p.file_digest(p.SQL_ROOT/waiting),))
                self.assertEqual(db.execute('SELECT COUNT(*) FROM assistant_waiting_media').fetchone(),(0,))
                details='lumina/infrastructure/extensions/agenda-details.sql'
                self.assertIn(details,p.MEMBERSHIP_SQL)
                self.assertNotIn('agenda-details',p.PG_EXTENSIONS)
                self.assertEqual(db.execute("SELECT checksum FROM lumina_extensions WHERE name='agenda-details'").fetchone(),(p.file_digest(p.SQL_ROOT/details),))
                db.execute('SELECT detail,share_detail FROM agenda_bookings LIMIT 0')
                memory='lumina/infrastructure/extensions/assistant-memory.sql'
                self.assertIn(memory,p.MEMBERSHIP_SQL)
                self.assertNotIn('assistant-memory',p.PG_EXTENSIONS)
                self.assertEqual(db.execute("SELECT checksum FROM lumina_extensions WHERE name='assistant-memory'").fetchone(),(p.file_digest(p.SQL_ROOT/memory),))
                self.assertEqual(db.execute('SELECT count(*) FROM assistant_memories').fetchone(),(0,))
                db.execute('SELECT message_key,attempt,issue FROM assistant_ai_calls LIMIT 0')
                terra='lumina/infrastructure/extensions/assistant-terra.sql'
                self.assertIn(terra,p.MEMBERSHIP_SQL)
                self.assertNotIn('assistant-terra',p.PG_EXTENSIONS)
                self.assertEqual(db.execute("SELECT checksum FROM lumina_extensions WHERE name='assistant-terra'").fetchone(),(p.file_digest(p.SQL_ROOT/terra),))
                self.assertEqual(db.execute('SELECT COUNT(*) FROM assistant_terra_terms').fetchone(),(0,))
                db.execute('SELECT rate_percent FROM assistant_ai_calls LIMIT 0')
                spend='lumina/infrastructure/extensions/assistant-spend.sql'
                self.assertIn(spend,p.MEMBERSHIP_SQL)
                self.assertNotIn('assistant-spend',p.PG_EXTENSIONS)
                self.assertEqual(db.execute("SELECT checksum FROM lumina_extensions WHERE name='assistant-spend'").fetchone(),(p.file_digest(p.SQL_ROOT/spend),))
                for table in ('assistant_spend_controls','assistant_spend_stops','assistant_ai_calls','assistant_metered_channels'):
                    self.assertEqual(db.execute('SELECT COUNT(*) FROM '+table).fetchone(),(0,))
                db.execute('SELECT renew_required,refresh_expires FROM agenda_google LIMIT 0')
                usage='lumina/infrastructure/extensions/assistant-usage.sql'
                self.assertIn(usage,p.MEMBERSHIP_SQL)
                self.assertNotIn('assistant-usage',p.PG_EXTENSIONS)
                self.assertEqual(db.execute("SELECT checksum FROM lumina_extensions WHERE name='assistant-usage'").fetchone(),(p.file_digest(p.SQL_ROOT/usage),))
                for table in ['assistant_channel_terms','assistant_reply_usage','assistant_web_usage']:
                    self.assertEqual(db.execute('SELECT count(*) FROM '+table).fetchone(),(0,))
                    columns={row[1] for row in db.execute('PRAGMA table_info('+table+')')}
                    self.assertTrue({'rate_minor','amount_minor','invoice_id','body','peer'}.isdisjoint(columns))
                published='lumina/infrastructure/extensions/wallet-published-offers.sql'
                self.assertIn(published,p.MEMBERSHIP_SQL)
                self.assertEqual(db.execute("SELECT checksum FROM lumina_extensions WHERE name='wallet-published-offers'").fetchone(),(p.file_digest(p.SQL_ROOT/published),))
                db.execute('SELECT name,source_plan_id FROM wallet_schedule_offers LIMIT 1').fetchall()
                saved=db.execute("SELECT checksum FROM lumina_extensions WHERE name='commercial-prices'").fetchone()
                self.assertEqual(saved,(p.file_digest(p.SQL_ROOT/name),))
                courtesy='lumina/infrastructure/extensions/courtesy-video.sql'
                self.assertIn(courtesy,p.MEMBERSHIP_SQL)
                self.assertNotIn('courtesy-video',p.pg_calendar_script())
                self.assertEqual(db.execute("SELECT checksum FROM lumina_extensions WHERE name='courtesy-video'").fetchone(),(p.file_digest(p.SQL_ROOT/courtesy),))
                self.assertEqual(db.execute('SELECT count(*) FROM courtesy_deliveries').fetchone(),(0,))
                self.assertEqual(db.execute('SELECT count(*) FROM courtesy_display').fetchone(),(0,))
                reviews='lumina/infrastructure/extensions/piece-reviews.sql'
                self.assertIn(reviews,p.MEMBERSHIP_SQL)
                self.assertNotIn('piece-reviews',p.pg_calendar_script())
                self.assertEqual(db.execute("SELECT checksum FROM lumina_extensions WHERE name='piece-reviews'").fetchone(),(p.file_digest(p.SQL_ROOT/reviews),))
                self.assertEqual(db.execute('SELECT count(*) FROM piece_reviews').fetchone(),(0,))
                moments='lumina/infrastructure/extensions/video-comment-moments.sql'
                self.assertIn(moments,p.MEMBERSHIP_SQL)
                self.assertNotIn('video-comment-moments',p.pg_calendar_script())
                self.assertEqual(db.execute("SELECT checksum FROM lumina_extensions WHERE name='video-comment-moments'").fetchone(),(p.file_digest(p.SQL_ROOT/moments),))
                self.assertEqual(db.execute('SELECT count(*) FROM video_comment_moments').fetchone(),(0,))
                resolved='lumina/infrastructure/extensions/correction-moments.sql'
                self.assertIn(resolved,p.MEMBERSHIP_SQL)
                self.assertNotIn('correction-moments',p.pg_calendar_script())
                self.assertEqual(db.execute("SELECT checksum FROM lumina_extensions WHERE name='correction-moments'").fetchone(),(p.file_digest(p.SQL_ROOT/resolved),))
                db.execute('SELECT resolved_seconds FROM piece_corrections LIMIT 1').fetchall()

    def test_config_requires_explicit_private_data_and_origins(self):
        # Model the installed source separately from the fictional production data.
        with patch.object(p,'ROOT',self.root/'source'):
            self.assertEqual(p.load_config(self.config)['native'],self.n)
        with patch.object(p,'ROOT',self.root),self.assertRaisesRegex(p.Blocked,'PRODUCTION_PATH_INSIDE_SOURCE'):
            p.load_config(self.config)
    def test_public_config_is_rejected(self):
        self.config.chmod(0o644)
        with self.assertRaises(p.Blocked):p.load_config(self.config)
    def test_symlink_material_rejected(self):
        a=self.root/'link';a.symlink_to(self.data/'agency.key')
        with self.assertRaises(p.Blocked):p.private(a)
    def test_temporary_urls_rejected(self):
        for u in ['https://bad_host.example.com','https://-bad.example.com','https://wallet.example.com.','http://wallet.example.com','https://one.trycloudflare.com','https://127.0.0.1','https://x.ngrok-free.app','https://user@wallet.example.com','https://wallet.example.com/a','https://wallet.example.com?x=1']:
            self.assertFalse(p.stable_origin(u))
    def test_seal_is_explicit_and_never_overwritten(self):
        s=self.sealed();self.assertEqual(s['format'],1)
        with patch.object(p,'pg',self.pg),self.assertRaises(p.Blocked):p.seal(self.c)
    def test_seal_does_not_contain_raw_secrets(self):
        self.sealed();text=Path(self.c['identity_file']).read_text()
        for k in ('IDENTITY_PEPPER','PLATFORM_ADMIN_TOKEN','WALLET_DATA_KEY'):self.assertNotIn(self.n[k],text)
    def test_all_native_identities_are_pinned(self):
        self.sealed()
        for k in p.NATIVE_NAMES:
            c={**self.c,'native':{**self.n,k:'changed'}}
            with patch.object(p,'pg',self.pg),self.assertRaises(Exception):p.check(c)
    def test_missing_database_is_not_created(self):
        (self.data/'agency.sqlite').unlink()
        with self.assertRaises(p.Blocked):p.load_config(self.config)
        self.assertFalse((self.data/'agency.sqlite').exists())
    def test_release_rehearses_original_sql_seal_plus_known_extensions(self):
        from release.package_update import verify_schema_sources
        verify_schema_sources()
        with patch.object(p, 'pg', self.pg):
            sealed = p.observe(self.c)
        # Older installations sealed only the initial portal and Wallet schemas.
        for name in p.MEMBERSHIP_SQL:
            del sealed['sql'][name]
        self.assertEqual(len(sealed['sql']), 29)
        p.save_json(self.c['identity_file'], sealed, exclusive=True)
        with patch.object(p, 'pg', self.pg):
            self.assertEqual(p.check(self.c), sealed)

    def test_release_refuses_unknown_sql_and_missing_or_modified_schema_before_packaging(self):
        from release.package_update import verify_schema_sources
        inventory = p.sql_hashes()
        candidates = [
            {**inventory, 'reports/unexpected.sql': p.digest('SELECT 1')},
            {**inventory, 'lumina/infrastructure/schema.sql': p.digest('changed')},
            {name: sha for name, sha in inventory.items() if name != p.PG_CALENDAR},
            {name: sha for name, sha in inventory.items() if name != 'lumina/infrastructure/schema.sql'},
        ]
        for candidate in candidates:
            with patch.object(p, 'sql_hashes', return_value=candidate), self.assertRaisesRegex(ValueError,'inventario SQL'):
                verify_schema_sources()

    def test_schema_change_blocks_deployment(self):
        self.sealed()
        with patch.object(p,'pg',self.pg),patch.object(p,'sql_hashes',return_value={'new.sql':'different'}),self.assertRaises(p.Blocked):p.check(self.c)
    def test_previous_portal_schema_requires_planned_migration_without_creating_a_seal(self):
        with sqlite3.connect(self.data/'agency.sqlite') as db:db.execute('PRAGMA user_version=8')
        with patch.object(p,'pg',self.pg),self.assertRaisesRegex(p.Blocked,'PORTAL_MIGRATION_REQUIRED'):p.seal(self.c)
        self.assertFalse(Path(self.c['identity_file']).exists())
        with sqlite3.connect(self.data/'agency.sqlite') as db:self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0],8)
    def test_new_certificate_with_same_identifiers_is_allowed(self):
        self.sealed();p.write_private(self.n['APPLE_P12_PATH'],'renewed certificate')
        with patch.object(p,'pg',self.pg):p.check(self.c)
    def test_existing_key_mismatch_prevents_first_seal(self):
        with patch.object(p,'pg',lambda c,sql:'wrong' if 'fingerprint' in sql else self.pg(c,sql)),self.assertRaises(p.Blocked):p.seal(self.c)
    def test_existing_pass_type_mismatch_prevents_first_seal(self):
        with patch.object(p,'pg',lambda c,sql:'1' if 'FROM wallet_passes' in sql else self.pg(c,sql)),self.assertRaises(p.Blocked):p.seal(self.c)
    def test_staging_database_cannot_be_production(self):
        self.c['native']['DATABASE_URL']='jdbc:postgresql://127.0.0.1/loyalty_staging'
        with self.assertRaises(p.Blocked):p.pg_env(self.c)
    def test_credentials_are_environment_not_psql_arguments(self):
        calls=[]
        with patch.object(p,'run',lambda argv,env=None,**kw:(calls.append((argv,env)) or b'0')):p.pg(self.c,'SELECT 1')
        self.assertNotIn(self.n['DATABASE_PASSWORD'],' '.join(calls[0][0]));self.assertEqual(calls[0][1]['PGPASSWORD'],self.n['DATABASE_PASSWORD'])
    def test_candidate_tampering_is_rejected(self):
        d,m=self.candidate();self.assertEqual(p.release_manifest(d)['sha'],m['sha']);p.write_private(d/'app','changed')
        with self.assertRaises(p.Blocked):p.release_manifest(d)
    def test_incomplete_wallet_readiness_is_rejected(self):
        with patch.object(p,'http_json',return_value={'status':'UP','wallet':{'apple':True,'google':False},'release':'s'}),self.assertRaises(p.Blocked):p.ready(self.c,'blue','s')
    def test_wrong_release_is_rejected(self):
        with patch.object(p,'http_json',return_value={'status':'UP','wallet':{'apple':True,'google':True},'release':'old'}),self.assertRaises(p.Blocked):p.ready(self.c,'blue','new')
    def test_gateway_reuses_exact_wallet_allowlist_and_loopback_only(self):
        g=p.gateway(self.c,'green','a'*64)
        self.assertIn('listen 127.0.0.1:8101;',g);self.assertIn('127.0.0.1:9201',g);self.assertIn('127.0.0.1:9299',g);self.assertIn('if ($allowed = 0) { return 404; }',g);self.assertNotIn('0.0.0.0',g);self.assertNotIn('/api/platform',g)
    def test_switch_failure_before_ready_preserves_active_configuration(self):
        s=self.sealed();d,m=self.candidate();b=self.verified(s);runtime=Path(self.c['runtime_dir']);p.write_private(runtime/'nginx.conf','active');p.save_json(runtime/'active.json',{'slot':'blue'})
        with patch.object(p,'check',return_value=s),patch.object(p,'ready',side_effect=p.Blocked('NOT_READY')),patch.object(p,'run') as run,self.assertRaises(p.Blocked):p.switch(self.c,d,'green',b)
        self.assertEqual((runtime/'nginx.conf').read_text(),'active');run.assert_not_called()
    def test_reload_failure_restores_previous_routing_without_stopping_services(self):
        s=self.sealed();d,m=self.candidate();b=self.verified(s);runtime=Path(self.c['runtime_dir']);p.write_private(runtime/'nginx.conf','active');p.save_json(runtime/'active.json',{'slot':'blue'});calls=[]
        def run(argv,**kw):
            calls.append(argv)
            if '-s' in argv and sum('-s' in v for v in calls)==1:raise p.Blocked('RELOAD_FAILED')
            return b''
        with patch.object(p,'check',return_value=s),patch.object(p,'ready'),patch.object(p,'run',run),self.assertRaises(p.Blocked):p.switch(self.c,d,'green',b)
        self.assertEqual((runtime/'nginx.conf').read_text(),'active');self.assertFalse(any('stop' in a or 'down' in a for a in calls));self.assertEqual(len([a for a in calls if '-s' in a]),2)
    def test_cannot_replace_active_slot(self):
        s=self.sealed();d,m=self.candidate();b=self.verified(s);p.save_json(Path(self.c['runtime_dir'])/'active.json',{'slot':'blue'})
        with patch.object(p,'check',return_value=s),self.assertRaises(p.Blocked):p.switch(self.c,d,'blue',b)
    def test_restore_evidence_must_be_recent(self):
        s=self.sealed();d,m=self.candidate();b=self.verified(s);v=json.loads((b/'verified.json').read_text());v['checked']=time.time()-90000;p.save_json(b/'verified.json',v)
        with patch.object(p,'check',return_value=s),self.assertRaises(p.Blocked):p.switch(self.c,d,'green',b)
    def test_changed_backup_cannot_authorize_deployment(self):
        s=self.sealed();d,m=self.candidate();b=self.verified(s);p.write_private(b/'wallet.dump','corrupt')
        with patch.object(p,'check',return_value=s),self.assertRaises(p.Blocked):p.switch(self.c,d,'green',b)
    def test_backup_uses_online_sqlite_backup_and_pg_dump(self):
        s=self.sealed();calls=[]
        def run(argv,*args,**kw):
            calls.append(argv)
            if argv[0]=='pg_dump':p.write_private(Path(argv[-1]),b'fictional dump')
            return b''
        with patch.object(p,'check',return_value=s),patch.object(p,'run',run):result=p.backup(self.c)
        d=Path(result['backup']);self.assertEqual(result['restore_test'],'PENDING');self.assertEqual((d/'agency.key').read_bytes(),(self.data/'agency.key').read_bytes());self.assertEqual((d/'wallet.dump').stat().st_mode&0o777,0o600)
        with sqlite3.connect(d/'agency.sqlite') as db:self.assertEqual(db.execute('SELECT id FROM accounts').fetchone()[0],'a')
        self.assertEqual(calls[0][0],'pg_dump');self.assertNotIn('restore',calls[0])
    def test_restore_runs_only_in_fresh_isolated_container(self):
        s=self.sealed();b=self.verified(s);calls=[]
        def run(argv,*args,**kw):
            calls.append(argv)
            if 'SELECT count(*) FROM comeback_migrations' in argv:return b'17\n'
            if any('lumina_business_registrations' in a for a in argv):return b'[]\n'
            if 'SELECT 1' in argv:return b'1\n'
            if 'pg_restore' in argv:self.assertEqual(kw['stdin'].read(),b'fictional')
            return b'a'*64+b'\n'
        with patch.object(p,'check',return_value=s),patch.object(p,'run',run):result=p.verify_backup(self.c,b)
        self.assertEqual(result['status'],'RESTORE_PASS');first=calls[0];self.assertIn('--network',first);self.assertIn('none',first);self.assertIn('--tmpfs',first);self.assertNotIn('-p',first);self.assertNotIn('-v',first)
        self.assertTrue(all('loyalty-staging' not in ' '.join(a) for a in calls));self.assertEqual(calls[-1][:3],['docker','rm','-f'])
        self.assertFalse(any('cp' in cmd for cmd in calls))
        for cmd in calls[1:-1]:
            self.assertIn('a'*64,cmd)
            self.assertEqual(cmd[cmd.index('-h')+1],'127.0.0.1')
            self.assertEqual(cmd[cmd.index('-d')+1],'postgres')
        self.assertEqual(calls[-1][-1],'a'*64)

    def restore_fixture(self):
        seal = self.sealed()
        folder = self.verified(seal)
        (folder/'verified.json').unlink()
        self.started, self.deleted, self.archive_inputs, self.probes = [], [], [], 0
        self.failures = {}
        self.cleanup_error = False

        def process(argv, **options):
            self.assertEqual(argv[0], 'docker')
            def result(stdout=b'', stderr=b'', rc=0):
                return subprocess.CompletedProcess(argv,rc,stdout,stderr)
            if argv[1]=='run':
                self.assertEqual(argv[argv.index('--network')+1],'none')
                self.assertIn('--tmpfs',argv)
                self.assertIn('listen_addresses=127.0.0.1',argv)
                self.assertFalse(set(argv)&{'-p','-v','--mount'})
                cid = format(len(self.started)+1,'064x')
                self.started.append(cid)
                return result(cid.encode()+b'\n')
            self.assertIn(self.started[-1],argv)
            if argv[1]=='rm':
                self.assertEqual(argv,['docker','rm','-f',self.started[-1]])
                self.assertFalse((folder/'verified.json').exists())
                if self.cleanup_error:return result(stderr=b'cleanup failed',rc=1)
                self.deleted.append(argv[-1])
                return result()
            self.assertEqual(argv[1],'exec')
            self.assertIn('127.0.0.1',argv)
            self.assertNotIn('pg_isready',argv)
            if 'SELECT 1' in argv:
                step='ready';self.probes+=1
            elif 'pg_restore' in argv:
                self.assertEqual(argv[2],'-i')
                self.assertIn('--exit-on-error',argv)
                self.assertNotIn('wallet.dump',' '.join(argv))
                self.archive_inputs.append(options['stdin'].read())
                step='archive'
            elif 'SELECT count(*) FROM comeback_migrations' in argv:step='schema'
            elif any('lumina_business_registrations' in v for v in argv):step='links'
            else:
                self.assertIn(b'pg_advisory_xact_lock',options['input'])
                step='extensions'
            if self.failures.get(step):
                error=self.failures[step].pop(0)
                return result(stderr=error+b' row: DO_NOT_LOG',rc=1)
            return result({'ready':b'1\n','schema':b'17\n','links':b'[]\n'}.get(step,b''))

        def verify():
            with patch.object(p,'check',return_value=seal),patch.object(p.subprocess,'run',side_effect=process),patch.object(p.time,'sleep'):
                return p.verify_backup(self.c,folder)
        return folder,verify

    def test_temporary_server_is_not_accepted_and_dump_is_streamed(self):
        folder,verify=self.restore_fixture()
        self.failures['ready']=[b'Connection refused', b'the database system is starting up']
        self.assertEqual(verify()['status'],'RESTORE_PASS')
        self.assertEqual(self.probes,3)
        self.assertEqual(self.archive_inputs,[b'fictional'])
        self.assertEqual(self.deleted,self.started)
        self.assertTrue((folder/'verified.json').is_file())

    def test_restore_interruption_uses_a_new_container_and_new_stream(self):
        _,verify=self.restore_fixture()
        self.failures['archive']=[b'server closed the connection unexpectedly']
        self.assertEqual(verify()['status'],'RESTORE_PASS')
        self.assertEqual(len(set(self.started)),2)
        self.assertEqual(self.deleted,self.started)
        self.assertEqual(self.archive_inputs,[b'fictional', b'fictional'])

    def test_restore_interruption_stops_after_second_failure(self):
        folder,verify=self.restore_fixture()
        self.failures['archive']=[b'connection to server was lost']*3
        with self.assertRaisesRegex(p.Blocked,'^RESTORE_PG_RESTORE_CONNECTION_EXIT=1$'):verify()
        self.assertEqual(len(self.started),2)
        self.assertEqual(self.deleted,self.started)
        self.assertFalse((folder/'verified.json').exists())

    def test_restore_readiness_has_a_deadline(self):
        folder,verify=self.restore_fixture()
        self.failures['ready']=[b'connection refused']*200
        with self.assertRaisesRegex(p.Blocked,'^RESTORE_READY_TIMEOUT$'):verify()
        self.assertLessEqual(self.probes,180)
        self.assertEqual(self.deleted,self.started)
        self.assertEqual(self.archive_inputs,[])
        self.assertFalse((folder/'verified.json').exists())

    def test_restore_rejects_incompatible_archives_without_retry_or_leaking_stderr(self):
        folder,verify=self.restore_fixture()
        self.failures['archive']=[b'pg_restore: unsupported version (1.16) in file header']
        with self.assertRaisesRegex(p.Blocked,'^RESTORE_PG_RESTORE_ARCHIVE_VERSION_EXIT=1$'):verify()
        self.assertEqual(len(self.started),1)
        self.assertEqual(self.deleted,self.started)
        self.assertFalse((folder/'verified.json').exists())

    def test_restore_reports_the_actual_failed_query(self):
        folder,verify=self.restore_fixture()
        self.failures['links']=[b'relation does not exist']
        with self.assertRaisesRegex(p.Blocked,'^RESTORE_REGISTRATIONS_SCHEMA_EXIT=1$'):verify()
        self.assertEqual(len(self.started),1)
        self.assertFalse((folder/'verified.json').exists())

    def test_restore_disk_failure_does_not_destroy_or_retry_the_backup(self):
        folder,verify=self.restore_fixture()
        self.failures['extensions']=[b'No space left on device']
        with self.assertRaisesRegex(p.Blocked,'^RESTORE_EXTENSIONS_DISK_FULL_EXIT=1$'):verify()
        self.assertEqual(len(self.started),1)
        self.assertEqual(self.deleted,self.started)
        self.assertEqual((folder/'wallet.dump').read_bytes(),b'fictional')
        self.assertFalse((folder/'verified.json').exists())

    def test_cleanup_cannot_mask_a_restore_failure_or_start_another_container(self):
        folder,verify=self.restore_fixture()
        self.cleanup_error=True
        self.failures['archive']=[b'connection to server was lost']
        with self.assertRaisesRegex(p.Blocked,'^RESTORE_PG_RESTORE_CONNECTION_EXIT=1$'):verify()
        self.assertEqual(len(self.started),1)
        self.assertFalse((folder/'verified.json').exists())

    def test_cleanup_required_before_backup_receipt(self):
        folder,verify=self.restore_fixture()
        self.cleanup_error=True
        with self.assertRaisesRegex(p.Blocked,'^RESTORE_CLEANUP_FAILED_EXIT=1$'):verify()
        self.assertFalse((folder/'verified.json').exists())

    def test_verify_refuses_backup_changed_during_rehearsal(self):
        folder,verify=self.restore_fixture()
        with patch.object(p,'apply_portal_calendar',side_effect=lambda _:p.write_private(folder/'wallet.dump',b'changed')):
            with self.assertRaisesRegex(p.Blocked,'^BACKUP_CORRUPT$'):verify()
        self.assertEqual(self.deleted,self.started)
        self.assertFalse((folder/'verified.json').exists())

    def test_prepare_gateway_refuses_existing_configuration(self):
        s=self.sealed();d,m=self.candidate();p.write_private(Path(self.c['runtime_dir'])/'nginx.conf','live')
        with patch.object(p,'check',return_value=s),patch.object(p,'run') as run,self.assertRaises(p.Blocked):p.prepare_gateway(self.c,d,'green')
        run.assert_not_called()
    def test_prepare_gateway_checks_candidate_before_creating_routes(self):
        s=self.sealed();d,m=self.candidate()
        with patch.object(p,'check',return_value=s),patch.object(p,'ready',side_effect=p.Blocked('NOT_READY')),self.assertRaises(p.Blocked):p.prepare_gateway(self.c,d,'green')
        self.assertFalse((Path(self.c['runtime_dir'])/'nginx.conf').exists())
    def test_package_requires_complete_matching_checkpoint(self):
        report=self.root/'receipt.json';p.save_json(report,{'core_status':'FAIL'})
        with self.assertRaises(p.Blocked):p.package(self.c,report)

    def test_publication_advances_from_verified_active_only_and_keeps_the_number_on_retry(self):
        old='a'*40;new='b'*40
        first=p.publication(self.c,old,{})
        d,m=self.candidate()
        m['commit']=old
        p.save_json(d/'publication.json',first)
        m['files']['publication.json']=p.digest((d/'publication.json').read_bytes())
        m['sha']=p.digest(json.dumps(m['files'],sort_keys=True,separators=(',',':')))
        p.save_json(d/'release.json',m)
        p.save_json(self.root/'runtime'/'active.json',{'release':str(d),'sha':m['sha']})
        files={'portal/assistant/catalog.mjs':'abc','portal/agenda/chat.mjs':'def'}
        self.assertEqual(p.publication(self.c,old,files),first)
        expected={'version':'12.1.1','areas':['assistant','bookings']}
        self.assertEqual(p.publication(self.c,new,files),expected)
        self.assertEqual(p.publication(self.c,'c'*40,files),expected)
        p.save_json(d/'publication.json',{'version':'999.0.0'})
        with self.assertRaises(p.Blocked):p.publication(self.c,new,files)

    def test_packaged_portal_loads_shared_business_categories_without_source_checkout(self):
        import checkpoint
        import shutil
        import subprocess
        source=self.root/'source';sql=source/'src/main/resources/com/premierdarkcoffee/loyalty'
        shutil.copytree(p.SQL_ROOT/'lumina',sql/'lumina')
        (sql/'businesses').mkdir()
        shutil.copy2(p.SQL_ROOT/'businesses/business-categories.json',sql/'businesses/business-categories.json')
        (source/'build/install/loyalty/bin').mkdir(parents=True)
        (source/'build/install/loyalty/bin/loyalty').write_text('# fictional distribution\n')
        (source/'scripts').mkdir()
        for name in ('production.py','content_backup.py','wallet_local.py','wallet_config.py','staging.py','checkpoint.py'):
            shutil.copy2(p.ROOT/'scripts'/name,source/'scripts'/name)
        (source/'.env').write_text('PRIVATE_TEST_MARKER=not-for-release\n')
        commit='a'*40;manifest={'source':'checked'}
        receipt=self.root/'complete.json'
        p.save_json(receipt,{'core_status':'CORE_TESTS_PASS','auto_commit':{'status':'VERIFIED','hash':commit},'tested_manifest':manifest})
        # Real child process, with the caller in an unrelated directory.
        wrapper=source/'gradlew'
        wrapper.write_text('#!'+sys.executable+'\nimport os\nfrom pathlib import Path\n'
            'assert Path.cwd()==Path(__file__).parent, "WRONG_BUILD_DIRECTORY"\n'
            'assert "DATABASE_PASSWORD" not in os.environ, "PRODUCTION_ENV_LEAK"\n'
            'print("BUILD_DIRECTORY_PASS")\n')
        wrapper.chmod(0o700)
        real_run=p.run
        def run(argv,**kwargs):
            if argv[0]=='git':return commit.encode()
            self.assertEqual(argv[0],str(source/'gradlew'));return real_run(argv,**kwargs)
        with patch.dict(os.environ,{'DATABASE_PASSWORD':'fictional-secret'}),patch.object(p,'ROOT',source),patch.object(p,'SQL_ROOT',sql),patch.object(p,'run',run),patch.object(checkpoint,'snapshot',return_value={}),patch.object(checkpoint,'manifest',return_value=manifest):
            result=p.package(self.c,receipt)
        log=Path(self.c['runtime_dir'])/'package-build.log'
        self.assertIn('BUILD_DIRECTORY_PASS',log.read_text())
        self.assertEqual(log.stat().st_mode&0o777,0o600)
        self.assertNotIn('fictional-secret',log.read_text())
        release=Path(result['release'])
        shutil.rmtree(source)
        checked=p.release_manifest(release)
        self.assertIn('businesses/business-categories.json',checked['files'])
        self.assertNotIn('.env',checked['files'])
        loaded=subprocess.run(['node','--input-type=module','-e',"const m=await import(process.argv[1]);console.log(m.businessCategory('CAFE'));",(release/'portal/businesses/categories.mjs').as_uri()],capture_output=True,text=True,timeout=15)
        self.assertEqual(loaded.returncode,0,loaded.stderr)
        self.assertEqual(loaded.stdout,'CAFE\n')
        # Run from the standalone candidate after removing its source checkout.
        # An inherited PYTHONPATH must not hide missing packaged dependencies.
        environment = {k: v for k, v in os.environ.items() if k not in ('PYTHONPATH', 'PYTHONHOME')}
        command = subprocess.run([sys.executable, str(release/'scripts/production.py'), '--help'],
                                 cwd=self.root, env=environment, capture_output=True, text=True, timeout=15)
        self.assertEqual(command.returncode, 0, command.stderr)
        self.assertIn('verify-backup', command.stdout)
        self.assertIn('scripts/content_backup.py', checked['files'])
        gateway = subprocess.run([sys.executable, '-c',
            "import sys; sys.path.insert(0, sys.argv[1]); import production; "
            "print(production.gateway({'runtime_dir':'/var/lib/lumina/runtime'},'blue','a'*64))",
            str(release/'scripts')], cwd=self.root, env=environment, capture_output=True, text=True, timeout=15)
        self.assertEqual(gateway.returncode, 0, gateway.stderr)
        self.assertIn('listen 127.0.0.1:8101;', gateway.stdout)

    def test_failed_build_keeps_stderr_in_a_private_log(self):
        log=self.root/'failed-build.log'
        with self.assertRaisesRegex(p.Blocked,'COMMAND_FAILED:.*:EXIT=7'):
            p.run([sys.executable,'-c','import sys;print("BUILD_BEGAN");print("EXACT_COMPILER_ERROR",file=sys.stderr);sys.exit(7)'],cwd=self.root,log_path=log)
        self.assertIn('EXACT_COMPILER_ERROR',log.read_text())
        self.assertIn('BUILD_BEGAN',log.read_text())
        self.assertEqual(log.stat().st_mode&0o777,0o600)

    def test_timed_out_build_keeps_partial_output(self):
        log=self.root/'timed-out-build.log'
        with self.assertRaisesRegex(p.Blocked,'COMMAND_TIMEOUT'):
            p.run([sys.executable,'-u','-c','import time;print("STARTED");time.sleep(10)'],timeout=.2,log_path=log)
        self.assertIn('STARTED',log.read_text())
        self.assertIn('COMMAND_TIMEOUT',log.read_text())

if __name__=='__main__':unittest.main()
