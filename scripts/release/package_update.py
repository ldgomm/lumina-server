"""Build a portable Lúmina release from a committed and reviewed release branch."""
import argparse
import ast
import base64
import hashlib
import os
from pathlib import Path
import re
import subprocess
import tempfile
import sys
import textwrap

HERE=Path(__file__).resolve().parent
SOURCE=HERE.parents[1]
sys.path.insert(0, str(SOURCE/'scripts'))
ASSETS=SOURCE/'src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/assets'
CUSTOMER=ASSETS.parents[2]/'presentation/customer-wallet'
REGISTRATION=CUSTOMER.parent/'loyalty'
CUSTOMER_FILES={**{'/app/'+name:CUSTOMER/name for name in (
    'manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png','wallet.css','wallet.js',
    'install.js','offline.js','offline.css','join.css','join.js')},
    '/app':CUSTOMER/'app.html','/app/install':CUSTOMER/'app.html','/app/add':CUSTOMER/'app.html',
    '/app/offline':CUSTOMER/'offline.html','/wallet-sw.js':CUSTOMER/'wallet-sw.js',
    '/join/lumina-verificacion':REGISTRATION/'index.html',
    **{'/'+name:REGISTRATION/name for name in (
        'app.js','style.css','promotion-editor.js','engagement.js','jsqr.js','wallet-ui.js')}}
FILES=('inbox.css','legal.css','portada.css','access.css','lumina-2.css','appearance.css','appearance-dark.css','appearance.js','liquid-glass.css','workspace-surfaces.css',
       'workspace-4.css','account-center.css','billing-workspace.js','payments.css','finance.css','finance.js','service-center.css','business-home.css','studio.css','studio.js','corrections.css','corrections.js','liquid-workspace.css','liquid-workspace.js','service-rates.css','service-rates.js','requests.js','wallet-status.js','workspace-tasks.mjs','quick-tasks.mjs','task-search.mjs',
       'crystal-pearl.webp','crystal-night.webp','lumina-prism.webp',
       'lumina-180.png','lumina-192.png','lumina-512.png','lumina-app.js','alerts.css','browser-alerts.css','browser-alerts.js','install.css','offline.css',
       'manifest.webmanifest','sw.js','offline.html',
       'service-tabs.css','service-tabs.js','loyalty-launch.js','cashier.js','lumina.js')

# The production seal includes all original SQL resources. New additive extensions
# are checked separately by production.check and the backup restoration rehearsal.
# This is the public 5.1.6 source digest, never a copy of a private identity file.
def verify_schema_sources():
    import production
    files = production.sql_hashes()
    extensions = set(production.MEMBERSHIP_SQL)
    original = sorted((path, sha) for path, sha in files.items() if path not in extensions)
    fingerprint = production.digest('\n'.join(path + ' ' + sha for path, sha in original))
    if not extensions.issubset(files) or fingerprint != 'd728f0e58362575ed3b2a9d0038e693854d57789907d0227511f18768191e00e':
        raise ValueError('El inventario SQL cambió. Revisa las migraciones y las extensiones antes de publicar.')


def git(*args):
    return subprocess.check_output(['git','--no-replace-objects','-C',str(SOURCE),*args],text=True).strip()

def build(destination,ssh_target):
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9@.:-]*',ssh_target):raise ValueError('Destino SSH inválido.')
    if git('status','--porcelain'): raise ValueError('La revisión del lanzamiento debe estar limpia.')
    verify_schema_sources()
    template=(HERE/'actualizador.sh.in').read_text()
    base=ast.literal_eval(re.search(r'^PREREQUISITE = (.+)$',template,re.M)[1])
    branch=git('branch','--show-current')
    if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_./-]*',branch) or branch=='main':
        raise ValueError('Prepara una rama de lanzamiento propia.')
    oid=git('rev-parse','HEAD');previous=git('rev-parse','HEAD^')
    maintainer=git('show','-s','--format=%an%n%ae%n%cn%n%ce',base)
    if git('show','-s','--format=%an%n%ae%n%cn%n%ce',oid)!=maintainer:
        raise ValueError('La identidad del lanzamiento no coincide con la del mantenedor.')
    git('merge-base','--is-ancestor',base,oid)
    # Exercise the same strict TAP check as FULL_CHECKPOINT before distributing a bundle.
    print('Verificando las pruebas del portal antes de preparar la actualización…',flush=True)
    subprocess.run([sys.executable,'-B',str(SOURCE/'scripts/test_lumina.py')],cwd=SOURCE,check=True)
    if git('status','--porcelain') or git('rev-parse','HEAD')!=oid or git('branch','--show-current')!=branch:
        raise ValueError('La revisión cambió durante las pruebas. Vuelve a preparar la actualización.')
    rows=[line.split() for line in git('rev-list','--parents',base+'..'+oid).splitlines()]
    tree=ast.parse((SOURCE/'scripts/checkpoint.py').read_text())
    suites=next(ast.literal_eval(node.value) for node in tree.body if isinstance(node,ast.Assign)
                and isinstance(node.targets[0],ast.Name) and node.targets[0].id=='SUITES')
    postgres_total=sum(suites['postgresTest'].values())
    assets={name:hashlib.sha256((ASSETS/name).read_bytes()).hexdigest() for name in FILES}
    customer={path:(file.suffix[1:],hashlib.sha256(file.read_bytes()).hexdigest()) for path,file in CUSTOMER_FILES.items()}
    version=re.search(r"export const portalVersion = '(\d+\.\d+\.\d+)';",(ASSETS.parents[1]/'shared/domain.mjs').read_text())[1]
    with tempfile.TemporaryDirectory() as tmp:
        b=Path(tmp)/'lumina.bundle'
        git('bundle','create',str(b),'refs/heads/'+branch,'^'+base)
        if git('bundle','list-heads',str(b))!=oid+' refs/heads/'+branch:raise ValueError('Bundle inesperado.')
        payload=b.read_bytes()
    values={'SSH_TARGET':ssh_target,'VERSION':version,'VERSION_ID':version.replace('.','_'),'BRANCH':branch,'RELEASE':oid,'COMMIT':oid,
            'POSTGRES_TOTAL':str(postgres_total),'BASELINE':previous,'DIGEST':hashlib.sha256(payload).hexdigest(),'ANCESTRY':repr({c:p for c,*p in rows}),
            'ASSETS':repr(assets),'CUSTOMER_ASSETS':repr(customer),'BUNDLE':'\n'+'\n'.join(textwrap.wrap(base64.b64encode(payload).decode(),104))+'\n'}
    output=re.sub(r'@([A-Z_]+)@',lambda m:values[m[1]],template)
    code=output.split('\n# LUMINA_PYTHON_BEGIN\n',1)[1].rsplit('\nLUMINA_PYTHON_END',1)[0]
    compile(code,'actualizador','exec')
    remote=next(x.value.value for x in ast.parse(code).body if isinstance(x,ast.Assign) and x.targets[0].id=='REMOTE')
    compile(remote,'despliegue remoto','exec')
    destination.write_text(output);destination.chmod(0o755)
    subprocess.run(['bash','-n',str(destination)],check=True)
    print('ACTUALIZADOR='+str(destination)+' COMMIT='+oid)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('salida',type=Path)
    parser.add_argument('--ssh-target',default=os.environ.get('LUMINA_SSH_TARGET','root@lumina.premierdarkcoffee.com'))
    args=parser.parse_args()
    build(args.salida.resolve(),args.ssh_target)
