# Gestión automática de despliegues de Lúmina
"""Installed on the VPS only after the first release passes production HTTPS checks."""
import argparse
from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

SOURCE=Path('/opt/lumina/source')
STATE=Path('/var/lib/lumina/runtime')
RELEASES=Path('/opt/lumina/releases')
STAMP=STATE/'ultimo-main.json'
INSTALL_DIR=Path('/usr/local/lib/lumina-deploy')
UNITS=Path('/etc/systemd/system')
SERVICE='lumina-seguir-main'
MARK='# Gestión automática de despliegues de Lúmina'
ENV={'PATH':'/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin','HOME':'/root','LANG':'C.UTF-8',
     'GIT_TERMINAL_PROMPT':'0','GIT_ASKPASS':'/usr/bin/false','GCM_INTERACTIVE':'Never','SSH_ASKPASS_REQUIRE':'never','GIT_SSH_COMMAND':'ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o UpdateHostKeys=no','PYTHONDONTWRITEBYTECODE':'1'}
ORIGINS={'https://github.com/ldgomm/lumina-server','git@github.com:ldgomm/lumina-server','ssh://git@github.com/ldgomm/lumina-server'}
UNIT=MARK+'''
[Unit]
Description=Publicar en Lúmina los cambios confirmados de main
After=network-online.target
Wants=network-online.target
[Service]
Type=oneshot
WorkingDirectory=/opt/lumina/source
ExecStart=/usr/bin/python3 -I -B /usr/local/lib/lumina-deploy/follow_main.py
UMask=0077
StandardInput=null
TimeoutStartSec=infinity
'''
TIMER=MARK+'''
[Unit]
Description=Comprobar nuevas versiones de Lúmina en GitHub
[Timer]
OnBootSec=2min
OnUnitInactiveSec=5min
AccuracySec=15s
Unit=lumina-seguir-main.service
[Install]
WantedBy=timers.target
'''

def require(ok,message):
    if not ok: raise ValueError(message)

def path_ok(path):
    require(path.is_absolute() and path.resolve()==path,'RUTA_INESPERADA')

def command(args, *, timeout=60):
    return subprocess.run(args,env=ENV,stdin=subprocess.DEVNULL,text=True,capture_output=True,timeout=timeout,check=True).stdout.strip()

def git(*args):
    return command(['git','--no-replace-objects','-c','core.hooksPath=/dev/null','-C',str(SOURCE),*args])

def atomic(path,content,mode):
    path_ok(path)
    with tempfile.NamedTemporaryFile(mode='w',encoding='utf-8',dir=path.parent,delete=False) as stream:
        tmp=Path(stream.name)
        try:
            os.fchmod(stream.fileno(),mode);stream.write(content);stream.flush();os.fsync(stream.fileno())
            os.replace(tmp,path)
        finally:tmp.unlink(missing_ok=True)

@contextmanager
def lock(name):
    path=STATE/name;path_ok(path)
    fd=os.open(path,os.O_RDWR|os.O_CREAT|os.O_NOFOLLOW,0o600)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        yield
    finally:os.close(fd)

def active_commit():
    path=STATE/'active.json';path_ok(path)
    live=json.loads(path.read_text());release=Path(live['release']);path_ok(release)
    require(release.parent==RELEASES,'RELEASE_LOCATION_INVALID')
    path=release/'release.json';path_ok(path);manifest=json.loads(path.read_text())
    content=json.dumps(manifest['files'],separators=(',',':'),sort_keys=True).encode()
    require(live['sha']==manifest['sha']==hashlib.sha256(content).hexdigest(),'ACTIVE_RELEASE_CHANGED')
    require(re.fullmatch(r'[0-9a-f]{40}',manifest['commit']),'ACTIVE_COMMIT_INVALID')
    return manifest['commit']

def install():
    for path in (INSTALL_DIR,UNITS):path_ok(path)
    INSTALL_DIR.mkdir(mode=0o755,exist_ok=True)
    files={INSTALL_DIR/'follow_main.py':Path(__file__).read_text(),UNITS/(SERVICE+'.service'):UNIT,UNITS/(SERVICE+'.timer'):TIMER}
    for file in files:
        path_ok(file)
        if file.exists():
            require(file.is_file() and file.read_text().splitlines()[:1]==[MARK],'UNIT_OR_FILE_NAME_OCCUPIED')
    # Reconcile the timer even if an earlier systemctl command failed after writing its unit.
    for file,content in files.items():
        if not file.exists() or file.read_text()!=content:atomic(file,content,0o644)
    command(['systemctl','daemon-reload'])
    command(['systemctl','enable','--now',SERVICE+'.timer'])
    require(command(['systemctl','is-active',SERVICE+'.timer'])=='active','AUTOMATICO_TIMER_INACTIVO')
    print('AUTODESPLIEGUE=ACTIVO · main · cada 5 minutos',flush=True)

def remember(sha,state):
    atomic(STAMP,json.dumps({'commit':sha,'estado':state},sort_keys=True)+'\n',0o600)

def select_candidate():
    # The caller already holds both the publication and deploy locks.
    require(git('remote','get-url','--all','origin').removesuffix('.git') in ORIGINS,'ORIGEN_NO_AUTORIZADO')
    require(not git('status','--porcelain'),'CHECKOUT_CON_CAMBIOS')
    git('fetch','--no-tags','origin','refs/heads/main')
    candidate=git('rev-parse','--verify','FETCH_HEAD^{commit}')
    require(re.fullmatch(r'[0-9a-f]{40}',candidate),'REVISION_INVALIDA')
    live=active_commit()
    if candidate==live:return None
    path_ok(STAMP)
    if STAMP.exists() and json.loads(STAMP.read_text()).get('commit')==candidate:return None
    head=git('rev-parse','HEAD')
    git('merge-base','--is-ancestor',live,candidate)
    git('merge-base','--is-ancestor',head,candidate)
    # Recheck after fetch and before mutating refs. Never reset a dirty or divergent checkout.
    require(not git('status','--porcelain'),'CHECKOUT_CON_CAMBIOS')
    if head!=candidate:git('merge','--ff-only',candidate)
    require(git('rev-parse','HEAD')==candidate and not git('status','--porcelain'),'COMMIT_NO_COINCIDE')
    return candidate

def tick():
    try:
        with lock('publicacion.lock'):
            with lock('startup.lock'):
                # systemd-run can have accepted a manual launch just before it takes the deploy lock.
                busy=command(['systemctl','list-units','--no-legend','--plain','--no-pager','--state=activating,active,deactivating','lumina-recuperar-*.service'])
                if busy:return 0
                sha=select_candidate()
                if not sha:return 0
                remember(sha,'INICIADO')
            print('DESPLIEGUE_AUTOMATICO='+sha,flush=True)
            result=subprocess.run(['/usr/bin/python3','-B',str(SOURCE/'scripts/deploy.py'),'--commit',sha],stdin=subprocess.DEVNULL,env=ENV,cwd=SOURCE)
            if result.returncode:
                remember(sha,'BLOQUEADO')
                print('AUTODESPLIEGUE=PENDIENTE · LOG='+str(SOURCE/'.local-staging/deploy'/sha/'deploy.log'),flush=True)
                return 1
            require(active_commit()==sha,'COMMIT_ACTIVO_NO_COINCIDE')
            remember(sha,'VERIFICADO')
            # deploy.py has already reconciled the timer after the HTTPS gates.
            print('AUTODESPLIEGUE=VERSION_ACTIVA · '+sha,flush=True)
            return 0
    except BlockingIOError:
        print('AUTODESPLIEGUE=OTRA_OPERACION',flush=True)
        return 0

def main():
    cli=argparse.ArgumentParser(description=__doc__);cli.add_argument('--instalar',action='store_true');args=cli.parse_args()
    require(os.geteuid()==0 and sys.platform=='linux','SE_REQUIERE_VPS')
    for path in (SOURCE,STATE,RELEASES):path_ok(path)
    if args.instalar:
        require(Path(__file__).resolve()==SOURCE/'scripts/release/follow_main.py','SOLO_DESDE_CHECKOUT_VERIFICADO')
        require(not git('status','--porcelain') and git('rev-parse','HEAD')==active_commit(),'SOLO_INSTALAR_VERSION_ACTIVA')
        install();return 0
    return tick()

if __name__=='__main__':
    try:sys.exit(main())
    except subprocess.CalledProcessError as error:
        print('AUTODESPLIEGUE=ERROR · '+Path(error.cmd[0]).name+' · '+str(error.returncode),file=sys.stderr);sys.exit(1)
    except (OSError,ValueError,KeyError,subprocess.TimeoutExpired) as error:
        print('AUTODESPLIEGUE=ERROR · '+str(error),file=sys.stderr);sys.exit(1)
