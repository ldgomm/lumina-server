"""Exercise fast-forward selection with local Git repos. No real VPS, systemd, or cache mutation."""
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import Mock,patch

spec=importlib.util.spec_from_file_location('follow_main',Path(__file__).resolve().parents[1]/'release/follow_main.py')
f=importlib.util.module_from_spec(spec);spec.loader.exec_module(f)

class FollowerTest(unittest.TestCase):
 def repo(self,*args,cwd):
  return subprocess.run(['git','-C',str(cwd),*args],capture_output=True,text=True,check=True).stdout.strip()
 def setUp(self):
  tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup);self.root=Path(tmp.name).resolve()
  self.remote=self.root/'publicado';self.remote.mkdir();g=lambda *a:self.repo(*a,cwd=self.remote)
  g('init','-b','main');g('config','user.email','test@example.test');g('config','user.name','Prueba')
  g('commit','--allow-empty','-m','base');self.base=g('rev-parse','HEAD')
  self.source=self.root/'vps';g('clone',str(self.remote),str(self.source))
  g('commit','--allow-empty','-m','nuevo');self.new=g('rev-parse','HEAD')
  self.receipt=self.root/'intento.json'
  original=f.git
  def git(*args):
   if args==('remote','get-url','--all','origin'):return 'https://github.com/ldgomm/lumina-server.git'
   return original(*args)
  for key,value in [('SOURCE',self.source),('STATE',self.root),('STAMP',self.receipt),('active_commit',lambda:self.base),('git',git)]:
   mock=patch.object(f,key,value);mock.start();self.addCleanup(mock.stop)
 def test_only_fast_forwards_and_skips_active_or_already_attempted_commit(self):
  self.assertEqual(f.select_candidate(),self.new);self.assertEqual(self.repo('rev-parse','HEAD',cwd=self.source),self.new)
  f.remember(self.new,'BLOQUEADO');self.assertIsNone(f.select_candidate())
  self.receipt.unlink()
  with patch.object(f,'active_commit',return_value=self.new):self.assertIsNone(f.select_candidate())
 def test_dirty_divergent_and_foreign_origin_never_replace_checkout(self):
  path=self.source/'cambio';path.write_text('conservar')
  with self.assertRaisesRegex(ValueError,'CHECKOUT_CON_CAMBIOS'):f.select_candidate()
  self.assertEqual(path.read_text(),'conservar');self.assertEqual(self.repo('rev-parse','HEAD',cwd=self.source),self.base)
  with patch.object(f,'git',return_value='https://github.com/otro/proyecto.git'),self.assertRaisesRegex(ValueError,'ORIGEN_NO_AUTORIZADO'):f.select_candidate()
  path.unlink();self.repo('-c','user.name=Prueba','-c','user.email=test@example.test','commit','--allow-empty','-m','diverge',cwd=self.source)
  head=self.repo('rev-parse','HEAD',cwd=self.source)
  with self.assertRaises(subprocess.CalledProcessError):f.select_candidate()
  self.assertEqual(self.repo('rev-parse','HEAD',cwd=self.source),head)
 def test_another_deployment_prevents_fetch_and_prune(self):
  with f.lock('startup.lock'),patch.object(f,'select_candidate') as choose,patch.object(f,'command') as cmd:
   self.assertEqual(f.tick(),0);choose.assert_not_called();cmd.assert_not_called()
  with patch.object(f,'select_candidate') as choose, patch.object(f,'command',return_value='lumina-recuperar-test.service active'):
   self.assertEqual(f.tick(),0);choose.assert_not_called()
 def test_failure_recorded_and_not_relaunched(self):
  select=f.select_candidate
  with patch.object(f,'command',return_value=''),patch.object(f,'select_candidate',return_value=self.new),patch.object(f.subprocess,'run',return_value=Mock(returncode=1)) as deploy:
   self.assertEqual(f.tick(),1)
   a,k=deploy.call_args;self.assertEqual(a[0][-2:],['--commit',self.new]);self.assertEqual(k['stdin'],subprocess.DEVNULL)
  self.assertEqual(json.loads(self.receipt.read_text()),{'commit':self.new,'estado':'BLOQUEADO'})
  self.assertIsNone(select())
 def test_install_idempotent_and_preserves_existing_service_file(self):
  units=self.root/'units';units.mkdir();program=self.root/'program'
  def systemctl(args):return 'active' if 'is-active' in args else ''
  with patch.object(f,'INSTALL_DIR',program),patch.object(f,'UNITS',units),patch.object(f,'command',side_effect=systemctl) as cmd:
   f.install();unit=units/(f.SERVICE+'.service');inode=unit.stat().st_ino
   f.install();self.assertEqual(unit.stat().st_ino,inode)
   self.assertTrue(any('enable' in c.args[0] for c in cmd.call_args_list))
   unit.write_text('configuración de otro servicio\n')
   with self.assertRaisesRegex(ValueError,'UNIT_OR_FILE_NAME_OCCUPIED'):f.install()
   self.assertEqual(unit.read_text(),'configuración de otro servicio\n')
