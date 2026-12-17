"""Deployment ordering and continuity checks using isolated fixtures only."""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

spec=importlib.util.spec_from_file_location('deploy',Path(__file__).resolve().parents[1]/'deploy.py')
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)

class DeploymentTests(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name).resolve();self.addCleanup(self.temp.cleanup)
 def test_mapped_loopback_is_private(self):
  with patch.object(r,'run',return_value='LISTEN 0 4096 [::ffff:127.0.0.1]:9101 *:*\nLISTEN 0 511 127.0.0.1:8100 0.0.0.0:*'):
   r.listeners()
 def test_wildcard_exposure_is_rejected(self):
  for host in ('0.0.0.0','[::]','[::ffff:0.0.0.0]','142.93.83.35','*'):
   with self.subTest(host=host),patch.object(r,'run',return_value=f'LISTEN 0 4096 {host}:9101 *:*'):
    with self.assertRaises(r.Blocked):r.listeners()

 def test_public_legal_gate_requires_the_document_at_each_exact_url(self):
  portal='lumina.premierdarkcoffee.com'
  wallet='wallet.premierdarkcoffee.com'
  config={'portal':{'LUMINA_ORIGIN':'https://'+portal},'native':{'PUBLIC_BASE_URL':'https://'+wallet}}
  sha='a'*64
  for failure in (None,'login','redirect','wrong-document','wrong-wallet','open-api','portal-manifest'):
   with self.subTest(failure=failure):
    requested=[]
    def connection(host, **options):
     conn=Mock()
     def get(method, path):
      requested.append((host,path))
      status=200
      if host==portal and path=='/health/ready': body=json.dumps({'status':'UP','release':sha})
      elif host==wallet and path=='/health/public': body=json.dumps({'probe':sha[:32]})
      elif host==wallet and path in ('/app','/app/install','/app/add'):
       body='login' if failure=='wrong-wallet' else '/app/manifest.webmanifest /app/wallet.js'
      elif host==wallet and path=='/app/manifest.webmanifest':
       body=json.dumps({'id':'/app','display':'standalone','start_url':'/home' if failure=='portal-manifest' else '/app'})
      elif host==wallet and path=='/wallet-sw.js': body='/app/offline'
      elif host==wallet and path=='/api/pocket':
       body='{}'
       status=200 if failure=='open-api' else 403
      elif host==portal and path in ('/privacy','/terms','/deletion'):
       slug=path[1:]
       body='<link rel="canonical" href="https://'+host+path+'"><main data-legal-document="'+slug+'">'
       if path=='/deletion' and failure:
        if failure=='redirect': status=303
        elif failure=='login': body='<title>Iniciar sesión</title>'
        else: body=body.replace('data-legal-document="deletion"', 'data-legal-document="terms"')
      else:
       status=404 if (host==wallet and path!='/style.css') or (host==portal and path=='/setup') else 200
       body=''
      conn.getresponse.return_value=Mock(status=status)
      conn.getresponse.return_value.read.return_value=body.encode()
     conn.request.side_effect=get
     return conn
    with patch.object(r.http.client,'HTTPSConnection',side_effect=connection),patch.object(r.ssl,'create_default_context'),patch.object(r,'listeners'):
     if failure:
      with self.assertRaises(r.Blocked): r.public_checks(Mock(),config,sha)
     else: r.public_checks(Mock(),config,sha)
    if failure not in ('wrong-wallet','open-api','portal-manifest'):
     for path in ('/privacy','/terms','/deletion'): self.assertIn((portal,path),requested)
    if failure is None:
     for path in ('/app','/app/install','/app/add','/app/manifest.webmanifest','/wallet-sw.js','/api/pocket'):
      self.assertIn((wallet,path),requested)

 def test_build_space_uses_exact_available_bytes_and_reports_the_shortfall(self):
  limit=7*1024**3
  for available in (limit-1,limit,limit+1):
   with self.subTest(available=available),patch.object(r.shutil,'disk_usage',return_value=Mock(free=available)) as usage,contextlib.redirect_stdout(io.StringIO()) as log:
    if available<limit:
     with self.assertRaisesRegex(r.Blocked,'BUILD_DISK_SPACE_REQUIRED'):r.check_build_space()
     self.assertEqual(log.getvalue().splitlines(),['BUILD_SPACE_REQUIRED_BYTES='+str(limit),'BUILD_SPACE_FREE_BYTES='+str(available),'BUILD_SPACE_MISSING_BYTES=1'])
    else:
     r.check_build_space();self.assertEqual(log.getvalue(),'')
    usage.assert_called_once_with('/opt/lumina')

 def test_preflight_auto_cleanup_handles_recovered_or_exhausted_cache_once(self):
  limit=r.BUILD_SPACE_REQUIRED
  for before,after,allowed,prod,cleans in [(limit,limit,True,True,False),(limit-8,limit+3,True,True,True),(limit-8,limit-3,True,True,True),(limit-8,limit-8,False,True,False),(limit-8,limit-8,True,False,False)]:
   with self.subTest(before=before,after=after,allowed=allowed,prod=prod),patch.object(r,'SOURCE',Path('/opt/lumina/source') if prod else self.root),patch.object(r.shutil,'disk_usage',side_effect=[Mock(free=before),Mock(free=after)]),patch.object(r,'prune_old_build_cache') as prune,patch.object(r,'recover_build_space',return_value=after) as extra,contextlib.redirect_stdout(io.StringIO()) as log:
    if after>=limit:r.check_build_space(auto=allowed)
    else:
     with self.assertRaisesRegex(r.Blocked,'BUILD_DISK_SPACE_REQUIRED'):r.check_build_space(auto=allowed)
     self.assertIn('BUILD_SPACE_MISSING_BYTES='+str(limit-after),log.getvalue())
    self.assertEqual(prune.call_count,int(cleans))
    self.assertEqual(extra.call_count,int(cleans and after<limit))

 def test_builder_cleanup_uses_local_cache_older_than_one_day(self):
  for buildx,unsupported,expected in [(True,False,['buildx']),(True,True,['buildx','builder']),(False,False,['builder'])]:
   prunes=[]
   def execute(args,**kw):
    self.assertEqual(args[:2],['docker','--host=unix:///var/run/docker.sock'])
    self.assertIs(kw['stdin'],subprocess.DEVNULL)
    self.assertEqual(kw['env']['BUILDX_BUILDER'],'default')
    if 'info' in args:return Mock(returncode=0,stdout=str(self.root))
    if 'inspect' in args:return Mock(returncode=int(not buildx),stdout='docker')
    if '--help' in args:return Mock(returncode=0,stdout='--min-free-space')
    self.assertIn(args[2],('buildx','builder'));self.assertEqual(args[3],'prune')
    self.assertEqual(args[args.index('--filter')+1],'until=24h');self.assertIn('--force',args)
    if args[2]=='buildx':self.assertEqual(args[args.index('--min-free-space')+1],'100')
    prunes.append(args[2]);bad=unsupported and args[2]=='buildx'
    return Mock(returncode=int(bad),stdout='',stderr='unknown flag' if bad else '')
   with self.subTest(buildx=buildx,unsupported=unsupported),patch.object(r.shutil,'disk_usage',return_value=Mock(free=4)),patch.object(r.subprocess,'run',side_effect=execute),contextlib.redirect_stdout(io.StringIO()):
    r.prune_old_build_cache(self.root,100)
    self.assertEqual(prunes,expected)

 def test_cache_rechecks_disk_and_avoids_a_different_filesystem(self):
  for foreign,enough in [(False,True),(True,False)]:
   cmds=[]
   def execute(args,**kw):
    cmds.append(args)
    if 'info' in args:return Mock(returncode=0,stdout='/proc' if foreign else str(self.root))
    if 'inspect' in args:return Mock(returncode=1,stdout='')
    self.fail('No cache should be pruned')
   with self.subTest(foreign=foreign),patch.object(r.shutil,'disk_usage',side_effect=[Mock(free=1),Mock(free=100 if enough else 1)]),patch.object(r.subprocess,'run',side_effect=execute),contextlib.redirect_stdout(io.StringIO()):
    r.prune_old_build_cache(self.root,100)
    self.assertTrue(cmds);self.assertFalse(any('prune' in c for c in cmds))
 def test_drain_precedes_switch(self):
  p=Mock();events=[]
  with patch.object(r,'run',side_effect=lambda args,**kw:events.append(args)),patch.object(r,'active_unit',return_value=False):
   r.slot_change(p,{}, {'slot':'blue','sha':'old'}, {'release':'/fake','sha':'new'},'green','/backup',switch=lambda:events.append('switch'))
  self.assertEqual(events,[['systemctl','stop','lumina-portal@blue'],'switch'])
  p.ready.assert_called_once();p.switch.assert_not_called()
 def test_failed_promotion_resumes_previous_process_without_data_rollback(self):
  (self.root/'active.json').write_text(json.dumps({'slot':'blue','sha':'old'}));events=[]
  with patch.object(r,'STATE',self.root),patch.object(r,'run',side_effect=lambda args,**kw:events.append(args)),patch.object(r,'active_unit',return_value=False):
   with self.assertRaises(r.Blocked):r.slot_change(Mock(),{}, {'slot':'blue','sha':'old'}, {'release':'/fake','sha':'new'},'green','/backup',switch=lambda:(_ for _ in ()).throw(r.Blocked('FAIL')))
  self.assertEqual(events,[['systemctl','stop','lumina-portal@blue'],['systemctl','stop','lumina-portal@green'],['systemctl','start','lumina-portal@blue']])
 def test_successful_promotion_is_not_rolled_back_on_later_error(self):
  (self.root/'active.json').write_text(json.dumps({'slot':'green','sha':'new'}));events=[]
  with patch.object(r,'STATE',self.root),patch.object(r,'run',side_effect=lambda args,**kw:events.append(args)),patch.object(r,'active_unit',return_value=False):
   with self.assertRaises(r.Blocked):r.slot_change(Mock(),{}, {'slot':'blue','sha':'old'}, {'release':'/fake','sha':'new'},'green','/backup',switch=lambda:(_ for _ in ()).throw(r.Blocked('AFTER_SWITCH')))
  self.assertEqual(events,[['systemctl','stop','lumina-portal@blue']])
 def test_unhealthy_candidate_never_stops_previous(self):
  p=Mock();p.ready.side_effect=r.Blocked('NOT_READY')
  with patch.object(r,'run') as run:
   with self.assertRaises(r.Blocked):r.slot_change(p,{}, {'slot':'blue','sha':'old'}, {'release':'/fake','sha':'new'},'green','/backup')
   run.assert_not_called()
 def test_candidate_portal_background_work_starts_only_after_old_portal_stops(self):
  p=Mock();events=[]
  with patch.object(r,'run',side_effect=lambda args,**kw:events.append(args)),patch.object(r,'active_unit',return_value=False):
   r.slot_change(p,{}, {'slot':'blue','sha':'old'}, {'release':'/fake','sha':'new'},'green','/backup',switch=lambda:events.append('switch'),start_candidate=lambda:events.append('start candidate'))
  self.assertEqual(events,[['systemctl','stop','lumina-portal@blue'],'start candidate','switch'])
  p.ready.assert_called_once()
 def test_failed_candidate_start_resumes_previous_process(self):
  (self.root/'active.json').write_text(json.dumps({'slot':'blue','sha':'old'}));events=[]
  with patch.object(r,'STATE',self.root),patch.object(r,'run',side_effect=lambda args,**kw:events.append(args)),patch.object(r,'active_unit',return_value=False):
   with self.assertRaises(r.Blocked):r.slot_change(Mock(),{}, {'slot':'blue','sha':'old'}, {'release':'/fake','sha':'new'},'green','/backup',start_candidate=lambda:(_ for _ in ()).throw(r.Blocked('START_FAILED')))
  self.assertEqual(events,[['systemctl','stop','lumina-portal@blue'],['systemctl','stop','lumina-portal@green'],['systemctl','start','lumina-portal@blue']])
 def test_staging_cleanup_never_stops_another_checkout(self):
  responses=['container1',json.dumps([{'Config':{'Labels':{'com.docker.compose.project.working_dir':'/another/project'}}}])]
  with patch.object(r,'run',side_effect=responses) as run:
   with self.assertRaises(r.Blocked):r.stop_own_staging('a'*24)
   self.assertEqual(run.call_count,2)
 def test_staging_cleanup_only_stops_verified_worktree_containers(self):
  project=r.staging_module().project_name(r.WORK,'a'*24)
  responses=['container1',json.dumps([{'Config':{'Labels':{'com.docker.compose.project':project,'com.docker.compose.project.working_dir':str(r.WORK)}}}]),'']
  with patch.object(r,'run',side_effect=responses) as run:
   r.stop_own_staging('a'*24);self.assertEqual(run.call_args.args[0],['docker','stop','container1'])
   self.assertIn('label=com.docker.compose.project='+project,run.call_args_list[0].args[0])

 def test_cleanup_verifies_all_owners_before_stopping_any_container(self):
  project=r.staging_module().project_name(r.WORK,'b'*24)
  def details(directory):return json.dumps([{'Config':{'Labels':{'com.docker.compose.project':project,'com.docker.compose.project.working_dir':directory}}}])
  with patch.object(r,'run',side_effect=['one two',details(str(r.WORK)),details('/foreign')]) as run:
   with self.assertRaisesRegex(r.Blocked,'STAGING_OWNER_CONFLICT'):r.stop_own_staging('b'*24)
  self.assertFalse(any(call.args[0][:2]==['docker','stop'] for call in run.call_args_list))

 def test_staging_run_is_private_idempotent_and_never_reassigned_to_another_revision(self):
  with patch.object(r,'EVIDENCE',self.root),patch.object(r,'WORK',self.root/'source'):
   run_id=r.prepare_staging('a'*40)
   self.assertEqual(run_id,r.prepare_staging('a'*40))
   self.assertEqual(len(run_id),24)
   path=self.root/'staging-run.json';raw=path.read_bytes()
   self.assertEqual(path.stat().st_mode&0o777,0o600)
   with self.assertRaisesRegex(r.Blocked,'STAGING_RUN_CONFLICT'):r.prepare_staging('b'*40)
   self.assertEqual(path.read_bytes(),raw)
   value=json.loads(raw);value['source']='/other/source';path.write_text(json.dumps(value))
   with self.assertRaisesRegex(r.Blocked,'STAGING_RUN_CONFLICT'):r.prepare_staging('a'*40)

 def test_staging_context_refuses_symlinks_and_cleanup_without_a_run_id(self):
  target=self.root/'original';target.write_text('private')
  (self.root/'staging-run.json').symlink_to(target)
  with patch.object(r,'EVIDENCE',self.root),patch.object(r,'run') as run:
   with self.assertRaisesRegex(r.Blocked,'SYMLINK'):r.prepare_staging('a'*40)
   with self.assertRaisesRegex(r.Blocked,'STAGING_RUN_REQUIRED'):r.stop_own_staging('')
   run.assert_not_called()
  self.assertEqual(target.read_text(),'private')

 def test_inactive_slot_can_be_reused_without_stopping_the_active_slot(self):
  old={'slot':'blue','sha':'old'};(self.root/'active.json').write_text(json.dumps(old))
  path=self.root/'green.env';path.write_text('RELEASE=/old\n');events=[]
  account=Mock(pw_uid=os.getuid(),pw_gid=os.getgid())
  with patch.object(r,'STATE',self.root),patch.object(r,'EVIDENCE',self.root),patch.object(r,'run',side_effect=lambda args,**kw:events.append(args)),patch.object(r,'active_unit',return_value=False):
   r.configure_slot('green',path,'RELEASE=/new\n',account,old)
  self.assertEqual(path.read_text(),'RELEASE=/new\n')
  self.assertEqual((self.root/'green-previous.env').read_text(),'RELEASE=/old\n')
  self.assertEqual(events,[['systemctl','stop','lumina-portal@green'],['systemctl','stop','lumina-wallet@green']])
  self.assertEqual(path.stat().st_mode&0o777,0o600)

 def test_active_or_concurrently_changed_slot_is_never_overwritten(self):
  old={'slot':'blue','sha':'old'};(self.root/'active.json').write_text(json.dumps(old))
  path=self.root/'blue.env';path.write_text('RELEASE=/old\n')
  with patch.object(r,'STATE',self.root),patch.object(r,'run') as command:
   with self.assertRaisesRegex(r.Blocked,'ACTIVE_SLOT_FORBIDDEN'):r.configure_slot('blue',path,'bad',Mock(),old)
   (self.root/'active.json').write_text(json.dumps({'slot':'green','sha':'concurrent'}))
   with self.assertRaisesRegex(r.Blocked,'ACTIVE_RELEASE_CHANGED'):r.configure_slot('green',path,'bad',Mock(),old)
   command.assert_not_called()
  self.assertEqual(path.read_text(),'RELEASE=/old\n')

 def test_command_failure_keeps_exact_error_privately(self):
  with patch.object(r,'EVIDENCE',self.root),patch.object(r,'STEP','BUILD'),contextlib.redirect_stdout(io.StringIO()):
   with self.assertRaisesRegex(r.Blocked,'COMMAND_FAILED_.*_EXIT_8'):
    r.run([sys.executable,'-c','import sys;print("ORIGINAL_ERROR",file=sys.stderr);sys.exit(8)'])
  log=self.root/'build-command.log'
  self.assertIn('ORIGINAL_ERROR',log.read_text());self.assertEqual(log.stat().st_mode&0o777,0o600)

 def test_cli_does_not_disclose_private_exception_content(self):
  console=io.StringIO()
  with patch.object(r,'EVIDENCE',self.root),patch.object(r.os,'geteuid',return_value=0),patch.object(sys,'argv',['deploy.py','--commit','a'*40]),patch.object(r,'main',side_effect=ValueError('private test value')),contextlib.redirect_stdout(console):
   self.assertEqual(r.cli(),1)
  self.assertNotIn('private test value',console.getvalue())
  self.assertIn('CAUSE=ValueError',console.getvalue())
  self.assertEqual(len(console.getvalue().splitlines()),1)
  self.assertIn('private test value',(self.root/('a'*40)/'deploy.log').read_text())
  self.assertNotIn('BUILD_LOG=',(self.root/('a'*40)/'deploy.log').read_text())

 def test_package_log_is_advertised_only_for_an_actual_packaging_failure(self):
  (self.root/'package-build.log').write_text('actual failed build')
  for stage in ('FULL_CHECKPOINT','IMMUTABLE_CANDIDATE'):
   evidence=self.root/stage;evidence.mkdir()
   with patch.object(r,'STATE',self.root),patch.object(r,'STEP',stage),patch.object(r,'EVIDENCE',evidence),patch.object(r.os,'geteuid',return_value=0),patch.object(sys,'argv',['deploy.py','--commit','a'*40]),patch.object(r,'main',side_effect=r.Blocked('FAILED')),contextlib.redirect_stdout(io.StringIO()):
    self.assertEqual(r.cli(),1)
   log=(evidence/('a'*40)/'deploy.log').read_text()
   self.assertEqual('BUILD_LOG=' in log,stage=='IMMUTABLE_CANDIDATE')

 def test_checkpoint_executes_existing_revision_mode_in_project_directory(self):
  scripts=self.root/'scripts';scripts.mkdir()
  (scripts/'checkpoint.py').write_text('import os,sys,json\nprint(json.dumps({"cwd":os.getcwd(),"args":sys.argv[1:]}))\n')
  with patch.object(r,'WORK',self.root),patch.object(r,'EVIDENCE',self.root):
   self.assertEqual(r.execute_checkpoint(os.environ.copy(),self.root/'evidence',timeout=10,staging_run='c'*24),0)
  value=json.loads((self.root/'checkpoint.log').read_text())
  self.assertEqual(value['cwd'],str(self.root));self.assertIn('--verify-only',value['args'])
  self.assertIn('--announce-run',value['args'])
  self.assertEqual(value['args'][-2:],['--staging-run','c'*24])

 def test_checkpoint_deadline_stops_the_process_and_preserves_its_output(self):
  scripts=self.root/'scripts';scripts.mkdir()
  (scripts/'checkpoint.py').write_text('import time\nprint("PARTIAL_CHECKPOINT",flush=True)\ntime.sleep(30)\n')
  with patch.object(r,'WORK',self.root),patch.object(r,'EVIDENCE',self.root):
   with self.assertRaises(subprocess.TimeoutExpired):r.execute_checkpoint(os.environ.copy(),self.root/'evidence',timeout=.3)
  self.assertIn('PARTIAL_CHECKPOINT',(self.root/'checkpoint.log').read_text())

 def test_full_checkpoint_failure_cannot_build_backup_or_switch_production(self):
  source=self.root/'source';source.mkdir();state=self.root/'runtime';state.mkdir()
  evidence=self.root/'evidence';evidence.mkdir()
  (state/'active.json').write_text(json.dumps({'slot':'blue','sha':'old','release':'/opt/lumina/releases/old'}))
  production=Mock();production.release_manifest.return_value={'sha':'old','commit':'b'*40}
  spec=importlib.util.spec_from_file_location('checkpoint',Path(r.__file__).with_name('checkpoint.py'))
  checkpoint=importlib.util.module_from_spec(spec);spec.loader.exec_module(checkpoint)
  original_safe=r.safe
  def safe(path):
   return self.root/'cache' if str(path)=='/var/cache/lumina-gradle-v074' else original_safe(path)
  def failed_checkpoint(env,output,staging_run):
   self.assertNotIn('LUMINA_STAGING_RUN',env)
   self.assertEqual(len(staging_run),24)
   folder=output/'failed';folder.mkdir(exist_ok=True);(folder/'logs').mkdir(exist_ok=True)
   (folder/'logs/attempt_1_local_staging.log').write_text('precise failure')
   (folder/'RESULTADO.json').write_text(json.dumps({'status':'STAGING_FAILED_NO_COMMIT','staging_error':'Exact staging cause','staging':failure,'checks':{'attempt_1_local_staging':{'exit_code':1}}}));return 1
  with contextlib.ExitStack() as stack:
   stack.enter_context(patch.dict(sys.modules,{'checkpoint':checkpoint}))
   for name,value in {'SOURCE':source,'WORK':source,'STATE':state,'CONFIG':self.root/'production.json','EVIDENCE':evidence,'safe':safe}.items():stack.enter_context(patch.object(r,name,value))
   stack.enter_context(patch.object(r.os,'geteuid',return_value=0));stack.enter_context(patch.object(r.sys,'platform','linux'))
   stack.enter_context(patch.object(r,'git',side_effect=lambda *args,**kw:'a'*40 if args[0]=='rev-parse' else ''))
   command=stack.enter_context(patch.object(r,'run',side_effect=lambda args,**kw:'v24.0.0' if args[0]=='node' else ''))
   stack.enter_context(patch.object(r,'load_production',return_value=production))
   stack.enter_context(patch.object(r.shutil,'which',return_value='/fixture'))
   stack.enter_context(patch.object(r.shutil,'disk_usage',return_value=Mock(free=8*1024**3)))
   stack.enter_context(patch.object(r,'require_release_ancestor'))
   stack.enter_context(patch.object(r,'execute_checkpoint',side_effect=failed_checkpoint))
   failure={}
   output=io.StringIO();stack.enter_context(contextlib.redirect_stdout(output))
   with self.assertRaisesRegex(r.Blocked,'FULL_CHECKPOINT_FAILED_STAGING_FAILED'):r.main('a'*40)
   self.assertIn('STAGING_ERROR=Exact staging cause',output.getvalue())
   self.assertIn('FAILED_CHECK_LOG='+str(evidence/'tests/failed/logs/attempt_1_local_staging.log'),output.getvalue())
   self.assertLess(output.getvalue().index('STEP=STAGING_NETWORKS'),output.getvalue().index('STEP=FULL_CHECKPOINT'))
   failure={'cause':'DOCKER_ADDRESS_POOLS_EXHAUSTED'}
   with patch.object(r,'finish_staging',side_effect=r.Blocked('STAGING_NETWORK_REMOVAL_FAILED')),contextlib.redirect_stderr(io.StringIO()):
    with self.assertRaisesRegex(r.Blocked,'FULL_CHECKPOINT_FAILED_STAGING_DOCKER_ADDRESS_POOLS_EXHAUSTED'):
     r.main('a'*40)
  production.backup.assert_not_called();production.package.assert_not_called();production.switch.assert_not_called()
  self.assertFalse(any(call.args[0][0]=='systemctl' for call in command.call_args_list))
  self.assertFalse(any('label=com.docker.compose.project=loyalty-staging' in call.args[0] for call in command.call_args_list))

if __name__=='__main__':unittest.main()
