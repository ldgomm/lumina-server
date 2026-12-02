"""Regression cases for the Docker address pool and isolated deployment ownership."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import Mock, patch

spec = importlib.util.spec_from_file_location('network_deployment', Path(__file__).resolve().parents[1]/'deploy.py')
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)


class DockerFixture:
    def __init__(self):
        self.networks = {}
        self.running = set()
        self.references = {}
        self.removed = []
        self.race = ''

    def create(self, project, digit, **overrides):
        network_id = digit * 64
        self.networks[network_id] = dict({
            'Id': network_id, 'Name': project+'_default', 'Driver': 'bridge', 'Scope': 'local',
            'Labels': {'com.docker.compose.project': project, 'com.docker.compose.network': 'default'},
            'Containers': {},
        }, **overrides)
        return network_id

    def command(self, args, **kwargs):
        if args[:3] == ['docker','network','ls']:
            assert '--no-trunc' in args and 'label=com.docker.compose.network=default' in args
            return '\n'.join(nid+' '+network['Name'] for nid,network in self.networks.items())
        if args[:3] == ['docker','ps','-q']:
            return 'running-id' if args[-1].split('=')[-1] in self.running else ''
        if args[:3] == ['docker','ps','-a']:
            name=args[args.index('--filter')+1].removeprefix('network=')
            return '\n'.join(self.references.get(name,[]))
        raise AssertionError(args)

    def network_command(self, args, **kwargs):
        network_id = args[-1]
        assert len(args)==4 and args[:2]==['docker','network']
        network=self.networks[network_id]
        if args[2]=='inspect':
            if self.race=='gone-before-inspection':
                del self.networks[network_id]
                return subprocess.CompletedProcess(args,1,'','Error: network not found')
            return subprocess.CompletedProcess(args,0,json.dumps([network]),'')
        assert args[2]=='rm' and network['Containers'] in ({},None)
        if self.race=='new-endpoint':
            return subprocess.CompletedProcess(args,1,'','network has active endpoints')
        if self.race=='gone-before-removal':
            del self.networks[network_id]
            return subprocess.CompletedProcess(args,1,'','No such network')
        if self.race=='permission':
            return subprocess.CompletedProcess(args,1,'','permission denied')
        del self.networks[network_id]
        self.removed.append(network_id)
        return subprocess.CompletedProcess(args,0,network_id,'')


class StagingNetworkTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name).resolve()
        self.source=self.root/'checkout';self.source.mkdir()
        self.current='c'*24;self.old='a'*24
        self.index=self.source/'.local-staging'/'deploy';self.legacy=self.root/'previous-location'
        self.current_receipt=self.index/('c'*40)
        self.stack=contextlib.ExitStack();self.addCleanup(self.stack.close)
        for name,value in [('WORK',self.source),('EVIDENCE',self.current_receipt),('LEGACY_EVIDENCE',self.legacy)]:
            self.stack.enter_context(patch.object(deploy,name,value))
        self.staging=deploy.staging_module()
        self.project=self.staging.project_name(self.source,self.old)
        self.current_project=self.staging.project_name(self.source,self.current)
        self.docker=DockerFixture()
        self.stack.enter_context(patch.object(deploy,'run',side_effect=self.docker.command))
        self.stack.enter_context(patch.object(deploy.subprocess,'run',side_effect=self.docker.network_command))
        self.stack.enter_context(contextlib.redirect_stdout(io.StringIO()))

    def record(self,root,commit,run,**overrides):
        path=root/commit/'staging-run.json';path.parent.mkdir(parents=True,exist_ok=True)
        data={'commit':commit,'source':str(self.source),'run_id':run}
        path.write_text(json.dumps({**data,**overrides}));return path

    def test_only_own_receipts_count_across_both_locations(self):
        self.record(self.index,'c'*40,self.current)
        self.record(self.index,'a'*40,self.old)
        self.record(self.legacy,'b'*40,'b'*24)
        self.record(self.legacy,'d'*40,'d'*24,source='/other/checkout')
        self.record(self.index,'not-a-commit','e'*24)
        wrong=self.record(self.index,'1'*40,'1'*24)
        wrong.write_text(wrong.read_text().replace('1'*40,'0'*40))
        self.record(self.index,'2'*40,'anything')
        invalid=self.record(self.index,'3'*40,'3'*24);invalid.write_text('{')
        symlink=self.index/('4'*40);symlink.symlink_to(self.legacy/('b'*40),target_is_directory=True)
        self.assertEqual(deploy.recorded_staging_projects(self.current),{self.project,self.staging.project_name(self.source,'b'*24)})
        (self.source/'.loyalty-checkpoint.lock').mkdir()
        self.assertEqual(deploy.recorded_staging_projects(self.current),set())

    def test_exhausted_pool_recovers_one_network_and_releases_the_new_one_on_completion(self):
        self.record(self.legacy,'a'*40,self.old)
        production=self.docker.create('customer-portal','f')
        old=self.docker.create(self.project,'a',Containers=None)
        other=self.staging.project_name(self.source,'b'*24)
        self.record(self.index,'b'*40,'b'*24)
        untouched=self.docker.create(other,'b')
        self.docker.references[self.project+'_default']=['exited|'+self.project+'|'+str(self.source)]
        def allocate():
            if len(self.docker.networks)>=3:
                raise RuntimeError('all predefined address pools have been fully subnetted')
            return self.docker.create(self.current_project,'c')
        with self.assertRaisesRegex(RuntimeError,'fully subnetted'):
            allocate()
        self.assertEqual(deploy.release_staging_networks(deploy.recorded_staging_projects(self.current),limit=1),1)
        latest=allocate()
        deploy.finish_staging(self.current);deploy.finish_staging(self.current)
        self.assertEqual(self.docker.removed,[old,latest])
        self.assertEqual(set(self.docker.networks),{production,untouched})
        self.assertEqual(self.docker.references[self.project+'_default'],['exited|'+self.project+'|'+str(self.source)])

    def test_busy_foreign_and_inconsistent_networks_are_preserved(self):
        tests=[{'Containers':{'someone':{}}},{'Containers':'unknown'},{'Driver':'overlay'},{'Scope':'swarm'},
               {'Ingress':True},{'ConfigOnly':True},{'Id':'0'*64},{'Name':'bridge'},
               {'Labels':{'com.docker.compose.project':'other','com.docker.compose.network':'default'}},
               {'Labels':{'com.docker.compose.project':self.project,'com.docker.compose.network':'custom'}}]
        for change in tests:
            with self.subTest(change=change):
                self.docker.create(self.project,'a',**change)
                self.assertEqual(deploy.release_staging_networks({self.project}),0)
        nid=self.docker.create(self.project,'a')
        for ref in ['exited|foreign|'+str(self.source),'created|'+self.project+'|/elsewhere','paused|'+self.project+'|'+str(self.source)]:
            self.docker.references[self.project+'_default']=[ref]
            self.assertEqual(deploy.release_staging_networks({self.project}),0)
        self.docker.references.clear();self.docker.running.add(self.project)
        self.assertEqual(deploy.release_staging_networks({self.project}),0)
        self.assertIn(nid,self.docker.networks);self.assertFalse(self.docker.removed)

    def test_daemon_rechecks_endpoints_and_handle_disappeared_networks_idempotently(self):
        for race in ('gone-before-inspection','new-endpoint','gone-before-removal'):
            with self.subTest(race=race):
                self.docker.create(self.project,'a');self.docker.race=race
                self.assertEqual(deploy.release_staging_networks({self.project}),0)
                self.assertFalse(self.docker.removed)
        self.docker.create(self.project,'a');self.docker.race='permission'
        with self.assertRaisesRegex(deploy.Blocked,'STAGING_NETWORK_REMOVAL_FAILED'):
            deploy.release_staging_networks({self.project})

    def test_pool_error_is_distinguished_from_other_build_failures(self):
        runner=self.staging.Runner(self.source,values={})
        runner.logs=self.root/'logs';runner.logs.mkdir(exist_ok=True)
        for message,cause in [('Image Built\nfailed to create network: all predefined address pools have been fully subnetted','DOCKER_ADDRESS_POOLS_EXHAUSTED'),('no space left on device',None)]:
            runner.report.pop('cause',None)
            result=subprocess.CompletedProcess(['docker'],1,(message+'\n').encode())
            with patch.object(self.staging.subprocess,'run',return_value=result),self.assertRaises(RuntimeError):
                runner.run('docker_build_start',['docker','compose','up'],30)
            self.assertEqual(runner.report.get('cause'),cause)

    def test_retry_recreates_only_stopped_containers_in_the_same_checkout(self):
        runner=Mock(root=self.source)
        with patch.dict(self.staging.os.environ,{self.staging.RUN_VARIABLE:''}):
            self.assertEqual(self.staging.checkpoint_recreate_args(runner),[]);runner.run.assert_not_called()
        with patch.dict(self.staging.os.environ,{self.staging.RUN_VARIABLE:self.current}):
            for members,expected in [('',[]),('running|'+str(self.source),[]),
                                     ('created|'+str(self.source)+'\nexited|'+str(self.source),['--force-recreate'])]:
                runner.run.return_value=(0,members)
                self.assertEqual(self.staging.checkpoint_recreate_args(runner),expected)
                self.assertIn('label=com.docker.compose.project='+self.current_project,runner.run.call_args.args[1])
            runner.run.return_value=(0,'exited|/shared')
            with self.assertRaisesRegex(RuntimeError,'otra carpeta'):
                self.staging.checkpoint_recreate_args(runner)
