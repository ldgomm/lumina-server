import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, chmod, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { agency, colleague, documentFor, owner, portal, listen, close } from './helpers.mjs';
import { createFileStore, maximumFileBytes } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/content/file-store.mjs';
import { Readable } from 'node:stream';
import { createPortal } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/application/app.mjs';
import { uuid } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/shared/domain.mjs';
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB9sAAAAASUVORK5CYII=','base64');
const selected=(path,id)=>'/agency'+path+'?company='+id;
async function setup(t){
 const dir=await mkdtemp(join(tmpdir(),'lumina-files-'));await chmod(dir,0o700);t.after(()=>rm(dir,{recursive:true,force:true}));
 const key=Buffer.alloc(32,17),store=createFileStore(join(dir,'uploads')),w=await portal(t,undefined,{}, {fileStore:store,key}),admin=await agency(w),business=await owner(w,'Entregas privadas','uploads');
 await admin.post(selected('/businesses/verify',business.id));
 const res=await business.client.post('/requests',{type:'CONTENT',channel:'SOCIAL',service:'VIDEO',quantity:'1',title:'Video de la cocina',brief:'Preparación del plato.',phone:'0991234567'});
 await admin.post(selected(res.location+'/state',business.id),{status:'APPROVED'});
 await admin.post(selected(res.location+'/pieces',business.id),{title:'Video principal'});
 const piece=w.db.get('SELECT * FROM pieces WHERE request_id=?',res.location.split('/').at(-1));
 const revision=()=>String(w.db.get('SELECT revision FROM pieces WHERE id=?',piece.id).revision),path=res.location+'/pieces/'+piece.id;
 const upload=async({actor=admin,values={},bytes=image,name='cocina.png',target=selected(path+'/upload',business.id),extra=false}={})=>{
   const form=new FormData();for(const [key,value] of Object.entries({_csrf:actor.csrf,revision:revision(),label:'Video de la cocina',asset:'',request_key:uuid(),...values}))form.append(key,value);
   form.append('file',new Blob([bytes]),name);if(extra)form.append('label','duplicado');
   const response=await fetch(w.origin+target,{method:'POST',headers:{Cookie:actor.cookie,Origin:w.origin},body:form,redirect:'manual'});
   return {status:response.status,body:await response.text(),location:response.headers.get('location')};
 };
 return {...w,...business,dir,admin,key,requestPath:res.location,piece,path,revision,upload};
}
const files=w=>w.db.all('SELECT * FROM content_files ORDER BY version,id');
const filePath=(w,f)=>w.requestPath+'/files/'+f.id;

test('upload is private, hashed, downloadable, and supports a single byte range',async t=>{
 const w=await setup(t),r=await w.upload();assert.equal(r.status,303,r.body);const f=files(w)[0];assert.equal(f.media_type,'image/png');assert.equal(f.byte_size,image.length);assert.equal(f.sha256,createHash('sha256').update(image).digest('hex'));assert.deepEqual(await readFile(join(w.dir,'uploads',f.id)),image);
 const anonymous=await fetch(w.origin+filePath(w,f),{redirect:'manual'});assert.equal(anonymous.status,303);
 const response=await fetch(w.origin+filePath(w,f),{headers:{Cookie:w.client.cookie,Range:'bytes=0-7'}});assert.equal(response.status,206);assert.equal(response.headers.get('content-range'),'bytes 0-7/'+image.length);assert.deepEqual(Buffer.from(await response.arrayBuffer()),image.subarray(0,8));assert.match(response.headers.get('cache-control'),/no-store/);
 const full=await fetch(w.origin+filePath(w,f)+'?download=1',{headers:{Cookie:w.client.cookie}});assert.equal(full.status,200);assert.match(full.headers.get('content-disposition'),/^attachment/);await full.arrayBuffer();
 const invalid=await w.client.get(filePath(w,f),{headers:{Range:'bytes=999999-'}});assert.equal(invalid.status,416);
});
test('files cannot be read or uploaded across businesses, by owners, or from agency consultation',async t=>{
 const w=await setup(t);await w.upload();const f=files(w)[0],other=await owner(w,'Otro negocio','files-other');
 assert.equal((await other.client.get(filePath(w,f))).status,404);
 const card=(await w.client.get('/content?view=production')).body;
 assert.match(card,/data-piece-preview="image\/png"/);
 assert.ok(card.includes('href="'+filePath(w,f)+'"'));
 const agencyView=await w.admin.get('/agency/content?company='+w.id+'&view=production');
 assert.ok(agencyView.body.includes('href="/agency'+filePath(w,f)+'?company='+w.id+'"'));
 assert.ok(!(await other.client.get('/content?view=production')).body.includes(f.id));
 assert.equal((await w.upload({actor:w.client,target:w.path+'/upload'})).status,403);
 assert.equal((await w.upload({target:w.path+'/upload?company='+w.id})).status,403);
 assert.equal((await w.upload({target:selected(w.path+'/upload',other.id)})).status,404);
 assert.equal(files(w).length,1);
});
test('csrf, unsupported signatures and duplicate fields leave no stored files',async t=>{
 const w=await setup(t);
 for(const input of [{values:{_csrf:'incorrect'}},{bytes:Buffer.from('<html>malicious</html>'),name:'image.png'},{extra:true}])assert.ok([400,403].includes((await w.upload(input)).status));
 assert.equal(files(w).length,0);assert.deepEqual(await readdir(join(w.dir,'uploads')),[]);
});
test('retry of the same upload is idempotent and changed payload is rejected',async t=>{
 const w=await setup(t),key=uuid(),old=w.revision(),data={request_key:key,revision:old};
 assert.equal((await w.upload({values:data})).status,303);const history=w.db.all('SELECT * FROM audit');
 assert.equal((await w.upload({values:data})).status,303);assert.equal(files(w).length,1);assert.deepEqual(w.db.all('SELECT * FROM audit'),history);
 assert.equal((await w.upload({values:{...data,label:'Different'}})).status,409);assert.equal((await readdir(join(w.dir,'uploads'))).length,1);
});
test('new versions preserve old files and invalidate stale approval forms',async t=>{
 const w=await setup(t);await w.upload();const first=files(w)[0];
 await w.admin.post(selected(w.path+'/edit',w.id),{status:'REVIEW',revision:w.revision()});const stale=w.revision();
 assert.equal((await w.upload({values:{asset:first.asset_id}})).status,303);assert.deepEqual(files(w).map(f=>f.version),[1,2]);
 assert.equal((await w.client.post(w.path+'/review',{status:'APPROVED',revision:stale})).status,409);
 assert.equal((await w.client.post(w.path+'/review',{status:'APPROVED',revision:w.revision()})).status,303);
 assert.equal((await w.upload({values:{asset:first.asset_id}})).status,303);assert.equal(w.db.get('SELECT status FROM pieces WHERE id=?',w.piece.id).status,'REVIEW');
 const page=await w.client.get(w.requestPath);assert.match(page.body,/Versión 3/);assert.match(page.body,/Versiones anteriores \(2\)/);assert.equal((await w.client.get(filePath(w,first))).status,200);
});
test('stale upload, unrelated asset and closed delivery do not change files',async t=>{
 const w=await setup(t);await w.upload();const before=w.db.all('SELECT * FROM audit');
 assert.equal((await w.upload({values:{revision:'-1'}})).status,409);assert.equal((await w.upload({values:{asset:uuid()}})).status,404);assert.deepEqual(w.db.all('SELECT * FROM audit'),before);
 await w.admin.post(selected(w.path+'/edit',w.id),{status:'REVIEW',revision:w.revision()});await w.client.post(w.path+'/review',{status:'APPROVED',revision:w.revision()});await w.admin.post(selected(w.path+'/edit',w.id),{status:'DELIVERED',revision:w.revision(),recorded:'2026-06-01T11:00'});
 assert.equal((await w.upload()).status,409);assert.equal(files(w).length,1);
});
test('comments refer to the exact version, escape text and reject replay with changes',async t=>{
 const w=await setup(t);await w.upload();const f=files(w)[0],key=uuid(),comment={request_key:key,file:f.id,comment:'<script>Comentario de prueba</script>'};
 assert.equal((await w.client.post(w.path+'/comment',comment)).status,303);assert.equal((await w.client.post(w.path+'/comment',comment)).status,303);
 assert.equal((await w.client.post(w.path+'/comment',{...comment,comment:'Cambió'})).status,409);assert.equal(w.db.get('SELECT count(*) n FROM piece_comments').n,1);
 const page=await w.client.get(w.requestPath);assert.match(page.body,/&lt;script&gt;Comentario/);assert.doesNotMatch(page.body,/<script>Comentario/);assert.match(page.body,/versión 1/);
});
test('read-only collaborators cannot comment and revoked permissions affect the open session',async t=>{
 const w=await setup(t);await w.upload();const f=files(w)[0],person=await colleague(w,w.client,{name:'Editor de negocio',document:documentFor('file-reviewer'),'SOCIAL.VIEW':'yes','SOCIAL.APPROVE':'yes'});
 assert.equal((await person.session.get(filePath(w,f))).status,200);assert.equal((await person.session.post(w.path+'/comment',{request_key:uuid(),comment:'Cambiar el cierre.'})).status,303);
 await w.client.post('/team/'+person.id+'/permissions',{revision:String(w.db.get('SELECT revision FROM accounts WHERE id=?',person.id).revision),'SOCIAL.VIEW':'yes'});
 assert.equal((await person.session.post(w.path+'/comment',{request_key:uuid(),comment:'No autorizado.'})).status,403);
 await w.client.post('/team/'+person.id+'/permissions',{revision:String(w.db.get('SELECT revision FROM accounts WHERE id=?',person.id).revision)});
 assert.equal((await person.session.get(filePath(w,f))).status,404);
});
test('comment targets cannot reference another piece or business and agency remains read-only in consultation',async t=>{
 const w=await setup(t);assert.equal((await w.client.post(w.path+'/comment',{request_key:uuid(),comment:'Comentario',file:uuid()})).status,404);
 assert.equal((await w.admin.post(w.path+'/comment?company='+w.id,{request_key:uuid(),comment:'Consulta'})).status,403);
 assert.equal((await w.admin.post(selected(w.path+'/comment',w.id),{request_key:uuid(),comment:'Archivo listo para revisar.'})).status,303);
});
test('PDFs download instead of embedding and videos have inline playback with metadata-only loading',async t=>{
 const w=await setup(t);assert.equal((await w.upload({bytes:Buffer.from('%PDF-1.7\nfixture'),name:'brief.pdf'})).status,303);const f=files(w)[0];const response=await w.client.get(filePath(w,f));assert.match(response.headers.get('content-disposition'),/^attachment/);
 const video=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(32)]);assert.equal((await w.upload({bytes:video,name:'video.mp4'})).status,303);const page=await w.client.get(w.requestPath);assert.match(page.body,/<video controls playsinline preload="metadata"/);assert.match(page.headers.get('content-security-policy'),/media-src 'self' blob:/);
});
test('symbolic links and truncated private files are never served',async t=>{
 const w=await setup(t);await w.upload();const f=files(w)[0],path=join(w.dir,'uploads',f.id);await rm(path);await symlink('/etc/passwd',path);assert.equal((await w.client.get(filePath(w,f))).status,503);
});
test('content, comments, permissions and session visibility survive a persistent snapshot and restart',async t=>{
 const {openDatabase}=await import('../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/infrastructure/database.mjs');
 const w=await setup(t);await w.upload();const file=files(w)[0];
 await w.client.post(w.path+'/comment',{request_key:uuid(),file:file.id,comment:'Esta es la versión aprobada para revisar.'});
 const path=join(w.dir,'agency.sqlite');w.db.run('VACUUM INTO ?',path);
 const db=openDatabase(path),server=createPortal({db,key:w.key,loyaltyUrl:'http://127.0.0.1:65533',fileStore:createFileStore(join(w.dir,'uploads'))});
 const origin=await listen(server);try{
   assert.equal(db.get('PRAGMA user_version').user_version,12);assert.deepEqual(db.all('PRAGMA foreign_key_check'),[]);
   assert.deepEqual(db.all('SELECT * FROM content_files'),files(w));assert.equal(db.get('SELECT count(*) n FROM piece_comments').n,1);
   const response=await fetch(origin+filePath(w,file),{headers:{Cookie:w.client.cookie}});assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),image);
   const detail=await fetch(origin+w.requestPath,{headers:{Cookie:w.client.cookie}});assert.match(await detail.text(),/Esta es la versión aprobada/);
 }finally{await close(server);db.close();}
});
test('fragmented multipart boundaries preserve file bytes and truncated uploads are removed',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'lumina-parser-'));t.after(()=>rm(dir,{recursive:true,force:true}));const store=createFileStore(dir),boundary='SafeBoundary';
 const data=Buffer.concat([image,Buffer.from('\r\n--'+boundary+'XXinside')]);
 const body=Buffer.concat([Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="file"; filename="photo.png"\r\n\r\n'),data,Buffer.from('\r\n--'+boundary+'--\r\n')]);
 const request=bytes=>{const stream=Readable.from([...bytes].map(b=>Buffer.from([b])));stream.headers={'content-type':'multipart/form-data; boundary='+boundary};return stream;};
 const upload=await store.receive(request(body));await upload.commit();assert.deepEqual(await readFile(join(dir,upload.id)),data);await upload.remove();
 await assert.rejects(store.receive(request(body.subarray(0,-10))));assert.deepEqual(await readdir(dir),[]);
});
test('size limits reject declared and streamed oversized files without leaving temporary data',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'lumina-limit-'));t.after(()=>rm(dir,{recursive:true,force:true}));const store=createFileStore(dir),boundary='SizeBoundary';
 const oversized=Readable.from([]);oversized.headers={'content-type':'multipart/form-data; boundary='+boundary,'content-length':String(maximumFileBytes+65537)};
 await assert.rejects(store.receive(oversized),error=>error.status===413);
 const request=Readable.from((async function*(){yield Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="file"; filename="too-big.mp4"\r\n\r\n');for(let i=0;i<=100;i++)yield Buffer.alloc(1024*1024);})());
 request.headers={'content-type':'multipart/form-data; boundary='+boundary};await assert.rejects(store.receive(request),error=>error.status===413);assert.deepEqual(await readdir(dir),[]);
});
test('content cards count one asset per version family, not each revision',async t=>{
 const {contentData}=await import('../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/content/workspace.mjs');
 const w=await setup(t);await w.upload();await w.upload({values:{asset:files(w)[0].asset_id}});
 const actor={...w.db.get("SELECT * FROM accounts WHERE company_id=? AND kind='OWNER'",w.id),grants:[]};
 const data=contentData(w.db,actor,w.db.get('SELECT * FROM companies WHERE id=?',w.id),new URLSearchParams({view:'production'}));assert.equal(data.rows[0].evidence_count,1);
});

test('el comentario abre el segundo exacto de su versión y conserva el momento al reintentar',async t=>{
 const w=await setup(t);
 const video=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(20)]);
 assert.equal((await w.upload({name:'cocina.mp4',bytes:video})).status,303);
 const first=files(w)[0];
 const key=uuid(),data={request_key:key,file:first.id,seconds:'12',correction:'yes',comment:'Cambia el precio que aparece aquí.'};
 for(let attempt=0;attempt<2;attempt++)assert.equal((await w.client.post(w.path+'/comment',data)).status,303);
 assert.equal((await w.client.post(w.path+'/comment',{...data,seconds:'13'})).status,409);
 assert.equal((await w.upload({name:'cocina.mp4',bytes:video,values:{asset:first.asset_id}})).status,303);
 const detail=(await w.admin.get(selected(w.requestPath,w.id))).body;
 assert.ok(detail.includes('data-jump-file="'+first.id+'" data-seconds="12">Ver 00:12</a>'));
 assert.ok(detail.includes('controls playsinline preload="none" id="video-'+first.id+'"'));
 assert.ok(detail.includes('?company='+w.id+'#t=12'));
 assert.equal((await w.upload()).status,303);
 const photo=files(w).find(f=>f.media_type.startsWith('image/'));
 const second=files(w).find(f=>f.asset_id===first.asset_id&&f.version===2);
 const comment=w.db.get('SELECT id FROM piece_comments WHERE request_key=?',key).id;
 const resolve=selected(w.path+'/resolve',w.id),answer=file=>({comment_id:comment,file});
 assert.equal((await w.client.post(w.path+'/resolve',answer(second.id))).status,403);
 for(const wrong of [first.id,photo.id])assert.equal((await w.admin.post(resolve,answer(wrong))).status,400);
 for(let i=0;i<2;i++)assert.equal((await w.admin.post(resolve,answer(second.id))).status,303);
 assert.equal(w.db.get('SELECT resolved_file FROM piece_corrections WHERE comment_id=?',comment).resolved_file,second.id);
 assert.match((await w.client.get(w.requestPath)).body,/Resuelta/);
 for(const [file,seconds] of [[first.id,'-1'],[first.id,'abc'],[photo.id,'12'],['','0']])assert.equal((await w.client.post(w.path+'/comment',{...data,request_key:uuid(),file,seconds})).status,400);
 assert.equal((await w.client.post(w.path+'/comment',{...data,request_key:uuid(),seconds:'0'})).status,303);
 assert.equal(w.db.get('SELECT count(*) n FROM video_comment_moments').n,2);
 const legacy={file:first.id,request_key:uuid(),comment:'Revisar el último plano.'};
 assert.equal((await w.client.post(w.path+'/comment',legacy)).status,303);
 const prior=w.db.get('SELECT id FROM piece_comments WHERE request_key=?',legacy.request_key);
 assert.equal((await w.client.post(w.path+'/track',{comment_id:prior.id})).status,403);
 for(let i=0;i<2;i++)assert.equal((await w.admin.post(selected(w.path+'/track',w.id),{comment_id:prior.id})).status,303);
 assert.equal((await w.client.post(w.path+'/comment',legacy)).status,303);
 assert.equal((await w.admin.post(resolve,{comment_id:prior.id,file:second.id})).status,303);
});

test('producción encuentra cada corrección y el negocio revisa el momento indicado en la versión corregida',async t=>{
 const w=await setup(t),video=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(20)]);
 const addVideo=async asset=>assert.equal((await w.upload({name:'producto.mp4',bytes:video,values:{asset}})).status,303);
 await addVideo('');const first=files(w)[0];
 await w.admin.post(selected(w.path+'/edit',w.id),{revision:w.revision(),status:'REVIEW'});
 const correction={file:first.id,request_key:uuid(),correction:'yes',comment:'Cambiar el precio del cierre.',seconds:'12'};
 const posted=await w.client.post(w.path+'/comment',correction);
 const {id}=w.db.get('SELECT id FROM piece_comments WHERE request_key=?',correction.request_key);
 const jump=path=>{const url=new URL(path,'http://localhost');url.searchParams.set('comment',id);url.searchParams.sort();return url.pathname+url.search+'#comment-'+id;};
 assert.equal(posted.status,303);assert.equal(posted.location,jump(w.requestPath));
 assert.equal((await w.client.post(w.path+'/comment',correction)).location,posted.location);
 const editor=selected(w.requestPath,w.id);
 const next=html=>html.match(/<section class="delivery-next">([\s\S]*?)<\/section>/)?.[1]||'';
 const pending=(await w.admin.get(editor)).body;
 assert.match(next(pending),/corrección pendiente/);assert.ok(next(pending).includes('href="#comment-'+id+'"'));
 assert.ok(pending.includes('id="comment-'+id+'"'));assert.match(next((await w.client.get(w.requestPath)).body),/Ver seguimiento/);
 await addVideo(first.asset_id);const fixed=files(w).find(f=>f.version===2);
 await addVideo(first.asset_id);const latest=files(w).find(f=>f.version===3);
 const resolve=selected(w.path+'/resolve',w.id),choice={comment_id:id,file:fixed.id,moment:'00:09'};
 const invalid=await w.admin.post(resolve,{...choice,moment:'0:67'});assert.equal(invalid.status,400);
 assert.match(invalid.body,/value="0:67"/);assert.ok(invalid.body.includes('value="'+fixed.id+'" selected'));
 assert.equal(w.db.get('SELECT resolved_file FROM piece_corrections WHERE comment_id=?',id).resolved_file,null);
 assert.equal((await w.client.post(w.path+'/resolve',choice)).status,403);
 for(const moment of ['00:09','9']){const result=await w.admin.post(resolve,{...choice,moment});assert.equal(result.status,303);assert.equal(result.location,jump(editor));}
 assert.equal((await w.admin.post(resolve,{...choice,moment:'11'})).status,409);
 assert.equal((await w.admin.post(resolve,{...choice,file:latest.id})).status,409);
 const ownerPage=(await w.client.get(w.requestPath)).body;
 assert.match(next(ownerPage),/Revisar entrega/);
 assert.ok(ownerPage.includes(filePath(w,first)+'#t=12'));assert.ok(ownerPage.includes(filePath(w,fixed)+'#t=9'));
 assert.ok(!ownerPage.includes(filePath(w,latest)+'#t=9'));assert.ok(!ownerPage.includes('name="moment"'));
 assert.match(ownerPage,/Ver corrección en 00:09/);assert.doesNotMatch(next((await w.admin.get(editor)).body),/corrección pendiente/);
 const secondKey=uuid();await w.client.post(w.path+'/comment',{...correction,request_key:secondKey,seconds:'0'});
 const secondComment=w.db.get('SELECT id FROM piece_comments WHERE request_key=?',secondKey).id;
 const photo=await w.upload({values:{asset:first.asset_id}});assert.equal(photo.status,303);
 const image=files(w).find(f=>f.version===4);
 assert.equal((await w.admin.post(resolve,{comment_id:secondComment,file:image.id,moment:'00:00'})).status,400);
 assert.equal((await w.admin.post(resolve,{comment_id:secondComment,file:latest.id,moment:'0'})).status,303);
 assert.ok((await w.client.get(w.requestPath)).body.includes(filePath(w,latest)+'#t=0'));
 w.db.transaction(()=>{
   const reference=w.db.get('SELECT * FROM piece_comments WHERE id=?',id);
   for(let i=0;i<101;i++)w.db.run('INSERT INTO piece_comments VALUES(?,?,?,?,?,?,?,?,?)',
     uuid(),w.id,w.piece.id,null,reference.actor_id,reference.actor_name,'Nota posterior',uuid(),'2050-01-01T00:00:00Z');
 });
 assert.ok(!(await w.client.get(w.requestPath)).body.includes('id="comment-'+id+'"'));
 assert.ok((await w.client.get(posted.location)).body.includes('id="comment-'+id+'"'));
 const other=await w.client.post('/requests',{type:'CONTENT',channel:'SOCIAL',service:'VIDEO',quantity:'1',title:'Otro video del negocio'});
 await w.admin.post(selected(other.location+'/state',w.id),{status:'APPROVED'});
 await w.admin.post(selected(other.location+'/pieces',w.id),{title:'Otro entregable'});
 assert.ok(!(await w.client.get(other.location+'?comment='+id)).body.includes('id="comment-'+id+'"'));
 const outsider=await owner(w,'Segundo negocio','otro-video');
 assert.equal((await outsider.client.get(posted.location)).status,404);
});

test('el estudio abre el archivo autorizado desde Mi negocio y Contenido sin mezclar solicitudes',async t=>{
 const w=await setup(t),foreign=await owner(w,'Otro estudio','standalone-review');
 assert.equal((await w.upload({values:{label:'Imagen "dos" <detalle>'}})).status,303);
 const file=files(w)[0],fragment='#studio-'+file.id;
 for(const path of ['/home','/content?view=production']){
   assert.ok((await w.client.get(path)).body.includes(w.requestPath+fragment));
   assert.ok(!(await foreign.client.get(path)).body.includes(file.id));
 }
 const user=(await w.client.get(w.requestPath)).body;
 assert.ok(user.includes('id="studio-'+file.id+'"'));
 assert.match(user,/src="\/assets\/studio\.js\?v=[a-f0-9]{20}"/);
 assert.match(user,/data-name="Imagen &quot;dos&quot; &lt;detalle&gt;"/);
 assert.ok(user.includes('data-source="'+filePath(w,file)+'"'));
 assert.ok(!user.includes('data-rs-pair'));
 const agencyPath=selected(w.requestPath,w.id);
 assert.ok((await w.admin.get(agencyPath)).body.includes('data-source="'+selected(filePath(w,file),w.id)+'"'));
 assert.equal((await foreign.client.get(filePath(w,file))).status,404);
});

test('la comparación distingue versiones del mismo archivo de dos fotos diferentes',async t=>{
 const w=await setup(t);
 assert.equal((await w.upload()).status,303);
 const original=files(w)[0];
 assert.equal((await w.upload({values:{label:'Otra toma'}})).status,303);
 assert.doesNotMatch((await w.client.get(w.requestPath)).body,/data-rs-pair/);
 assert.equal((await w.upload({values:{asset:original.asset_id}})).status,303);
 const home=(await w.client.get(w.requestPath)).body;
 assert.equal((home.match(/data-rs-pair/g)||[]).length,1);
 assert.equal((home.match(/data-rs-open/g)||[]).length,2);
 assert.equal((home.match(/data-rs-id=/g)||[]).length,3);
 const latest=files(w).find(f=>f.version===2);
 const section=home.split('id="studio-'+latest.id+'"')[1].split('</section>')[0];
 assert.ok(section.indexOf('data-number="2"')<section.indexOf('data-number="1"'));
 assert.ok(section.includes('data-rs-id="'+original.id+'"'));
 assert.doesNotMatch(section,/Otra toma/);
});

test('las entregas PDF siguen siendo descargas y no ofrecen un visor multimedia',async t=>{
 const w=await setup(t);
 assert.equal((await w.upload({name:'manual.pdf',bytes:Buffer.from('%PDF-1.7\nmanual')})).status,303);
 const file=files(w)[0],detail=(await w.client.get(w.requestPath)).body;
 assert.doesNotMatch(detail,/data-rs-open|data-rs-id=|data-rs-pair/);
 assert.ok(detail.includes(filePath(w,file)+'?download=1'));
 for(const path of ['/home','/content?view=production'])assert.ok(!(await w.client.get(path)).body.includes('#studio-'+file.id));
});

test('los marcadores conservan el segundo cero, la revisión original y la corrección',async t=>{
 const w=await setup(t),video=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(24)]);
 const add=asset=>w.upload({name:'clip.mp4',bytes:video,values:{asset}});
 assert.equal((await add('')).status,303);
 const source=files(w)[0];
 const post=await w.client.post(w.path+'/comment',{request_key:uuid(),file:source.id,seconds:'0',comment:'Cambia el primer plano.',correction:'yes'});
 assert.equal(post.status,303);
 const comment=w.db.get('SELECT id FROM piece_comments WHERE file_id=?',source.id);
 const pending=(await w.client.get('/content?view=production')).body;
 assert.match(pending,/1 corrección pendiente/);
 assert.match(pending,/1 comentario/);
 assert.equal((await add(source.asset_id)).status,303);
 const fixed=files(w).find(f=>f.version===2);
 assert.equal((await w.admin.post(selected(w.path+'/resolve',w.id),{file:fixed.id,comment_id:comment.id,moment:'00:03'})).status,303);
 const row=(await w.client.get(w.requestPath)).body.split('id="comment-'+comment.id+'"')[1].split('>')[0];
 assert.ok(row.includes('data-at="0"')&&row.includes('data-fix-at="3"'));
 assert.ok(row.includes('data-file="'+source.id+'"')&&row.includes('data-fixed="'+fixed.id+'"'));
 assert.match(row,/data-rs-comment="done"/);
 assert.doesNotMatch((await w.client.get('/content?view=production')).body,/1 corrección pendiente/);
});

test('el estudio conserva el modo consulta y respeta permisos revocados',async t=>{
 const w=await setup(t);
 assert.equal((await w.upload()).status,303);
 const file=files(w)[0],member=await colleague(w,w.client,{name:'Solo lectura',document:documentFor('review-read'),'SOCIAL.VIEW':'yes'});
 for (const [client,path] of [[member.session,w.requestPath],[w.admin,w.requestPath+'?company='+w.id]]){
   const page=await client.get(path);
   assert.match(page.body,/data-rs-open/);
   assert.doesNotMatch(page.body,/data-moment-form|Aprobar entrega/);
 }
 assert.equal((await member.session.post(w.path+'/comment',{request_key:uuid(),file:file.id,comment:'Intento sin permiso.'})).status,403);
 await w.client.post('/team/'+member.id+'/permissions',{revision:String(w.db.get('SELECT revision FROM accounts WHERE id=?',member.id).revision)});
 assert.ok(!(await member.session.get('/home')).body.includes(file.id));
 assert.equal((await member.session.get(filePath(w,file))).status,404);
});

const inbox='/content?view=corrections';
const movie=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(20)]);
async function changeRequest(w,fields={}) {
  const request_key=uuid();
  const posted=await w.client.post(w.path+'/comment',{correction:'yes',comment:'Corregir la iluminación',request_key,...fields});
  assert.equal(posted.status,303);
  return w.db.get('SELECT id FROM piece_comments WHERE request_key=?',request_key).id;
}
async function queueBody(client,path=inbox) {
  const result=await client.get(path);
  assert.equal(result.status,200,result.body.slice(-500));
  // The separate promotion form echoes the full incoming URL in its return_to field.
  return result.body.split('data-rc-board')[1].split(/<details class="journey-info"|<\/main>/)[0];
}
const queueLink=(html,cls='rc-primary')=>html.match(new RegExp('<a class="[^"]*'+cls+'" href="([^"]+)"'))[1].replaceAll('&amp;','&');

test('bandeja: una nueva versión propone un cambio y solo un vínculo explícito lo resuelve',async t=>{
  const w=await setup(t);
  const upload=asset=>w.upload({name:'prueba.mp4',bytes:movie,values:{asset}});
  await upload('');
  const source=files(w)[0];
  await w.admin.post(selected(w.path+'/edit',w.id),{status:'REVIEW',revision:w.revision()});
  const id=await changeRequest(w,{file:source.id,seconds:'0'});
  await upload(''); // Another file in the same piece is never a candidate.
  const pending=await queueBody(w.client);
  assert.match(pending,/Pendientes <b>1<\/b>/);
  assert.match(pending,/Por verificar <b>0<\/b>/);
  assert.ok(pending.includes(filePath(w,source)+'#t=0'));
  assert.match((await w.client.get('/home')).body,/1 corrección sin resolver/);
  await upload(source.asset_id);
  const v2=files(w).find(f=>f.version===2);
  await upload(source.asset_id);
  const v3=files(w).find(f=>f.version===3);
  const ready=await queueBody(w.client,inbox+'&filter=ready');
  assert.ok(ready.includes(v3.id)&&!ready.includes(v2.id));
  assert.match(ready,/Por verificar <b>1<\/b>/);
  assert.doesNotMatch(ready,/Verificar cambio/);
  assert.match((await w.client.get('/content')).body,/1 corrección sin resolver/);
  const choice={comment_id:id,file:v2.id,moment:'0'};
  assert.equal((await w.client.post(w.path+'/resolve',choice)).status,403);
  assert.equal((await w.admin.post(w.path+'/resolve?company='+w.id,choice)).status,403);
  assert.equal((await w.admin.post(selected(w.path+'/resolve',w.id),choice)).status,303);
  const done=await queueBody(w.client,inbox+'&filter=done');
  assert.match(done,/Resueltas <b>1<\/b>/);
  assert.match(done,/Comparar cambio/);
  assert.ok(done.includes(filePath(w,v2)+'#t=0')&&!done.includes(v3.id));
  assert.doesNotMatch((await w.client.get('/home')).body,/corrección sin resolver/);
  assert.equal(w.db.get('SELECT status FROM pieces WHERE id=?',w.piece.id).status,'REVIEW');
  assert.equal((await w.client.post(w.path+'/review',{status:'APPROVED',revision:w.revision()})).status,303);
});

test('bandeja: aísla negocios, limita las plataformas y retira las entregas canceladas o en pausa',async t=>{
  const w=await setup(t);
  await w.upload();
  const file=files(w)[0],id=await changeRequest(w,{file:file.id,comment:'Reservado para el equipo'});
  const other=await owner(w,'Otro cliente','correction-other');
  const member=await colleague(w,w.client,{name:'Editor',document:documentFor('queue-editor'),'INSTAGRAM.VIEW':'yes'});
  const hidden=html=>{assert.doesNotMatch(html,/Reservado para el equipo/);assert.ok(!html.includes(id)&&!html.includes(file.id));assert.match(html,/Todas <b>0<\/b>/);};
  hidden(await queueBody(other.client,inbox+'&company='+w.id+'&item='+id));
  hidden(await queueBody(w.admin,'/agency'+inbox+'&company='+other.id));
  assert.ok((await queueBody(member.session)).includes(id));
  w.db.run('INSERT INTO request_platforms VALUES(?,?,?)',w.id,w.piece.request_id,'TIKTOK');
  hidden(await queueBody(member.session));
  assert.doesNotMatch((await member.session.get('/home')).body,/corrección sin resolver/);
  w.db.run('DELETE FROM grants WHERE account_id=?',member.id);
  assert.equal((await member.session.get(inbox)).status,403);
  assert.ok((await queueBody(w.admin,'/agency'+inbox)).includes(id));
  w.db.run("UPDATE pieces SET status='CANCELLED' WHERE id=?",w.piece.id);
  hidden(await queueBody(w.admin,'/agency'+inbox));
  w.db.run("UPDATE pieces SET status='PRODUCTION' WHERE id=?",w.piece.id);
  w.db.run("INSERT INTO business_controls(company_id,state,reason,revision,updated_at) VALUES(?,'PAUSED','Pausa',1,?)",w.id,new Date().toISOString());
  hidden(await queueBody(w.admin,'/agency'+inbox));
  assert.ok(w.db.get('SELECT 1 FROM piece_corrections WHERE comment_id=?',id));
});

test('bandeja: búsqueda sin acentos, texto escapado y paginación estable sin duplicados',async t=>{
  const w=await setup(t);
  const id=await changeRequest(w,{comment:'Iluminación <img src=x onerror=alert(1)>'});
  const original=w.db.get('SELECT * FROM piece_comments WHERE id=?',id);
  for(let i=1;i<23;i++){
    const key=uuid();
    w.db.run('INSERT INTO piece_comments VALUES(?,?,?,?,?,?,?,?,?)',key,w.id,w.piece.id,null,original.actor_id,
      original.actor_name,'Iluminación '+i,uuid(),original.created_at);
    w.db.run('INSERT INTO piece_corrections(comment_id) VALUES(?)',key);
  }
  await w.client.post(w.path+'/comment',{comment:'Una nota que no se solicitó corregir',request_key:uuid()});
  const path=inbox+'&filter=pending&q=iluminacion';
  const first=await queueBody(w.client,path),second=await queueBody(w.client,path+'&page=99');
  const ids=html=>[...html.matchAll(/data-rc-row="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids(first).length,20);
  assert.equal(ids(second).length,3);
  assert.equal(new Set([...ids(first),...ids(second)]).size,23);
  assert.match(first,/Pendientes <b>23<\/b>/);
  assert.match(first,/q=iluminacion&amp;page=1/);
  assert.match(first+second,/&lt;img src=x/);
  assert.doesNotMatch(first+second,/<img src=x|Una nota que/);
  for(const q of ['privadas','principal',original.actor_name])assert.match(await queueBody(w.client,inbox+'&q='+encodeURIComponent(q)),/Todas <b>23<\/b>/);
  assert.match(await queueBody(w.client,inbox+'&q=imposible'),/Sin coincidencias/);
  for(const args of ['filter=constructor','filter=open','page=-1','q='+'x'.repeat(101)])assert.equal((await w.client.get(inbox+'&'+args)).status,400);
});

test('bandeja: acceso global y consulta del negocio mantienen el ámbito, la búsqueda y el comentario tras verificar',async t=>{
  const w=await setup(t);
  await w.upload();
  const first=files(w)[0],id=await changeRequest(w,{file:first.id});
  const query=inbox+'&filter=all&q=iluminacion&item='+id;
  const pending=await queueBody(w.admin,'/agency'+query);
  const target=new URL(queueLink(pending),w.origin);
  assert.equal(target.pathname,'/agency'+w.requestPath);
  assert.equal(target.searchParams.get('company'),w.id);
  assert.equal(target.hash,'#comment-'+id);
  const upload=await w.upload({values:{asset:first.asset_id},target:'/agency'+w.path+'/upload'+target.search});
  assert.equal(upload.status,303);
  const fixed=files(w)[1];
  const verify=await w.admin.get(upload.location);
  assert.match(verify.body,/correction-form/);
  assert.ok(verify.body.includes('data-proposal="'+fixed.id+'"'));
  const consult=await queueBody(w.admin,query+'&company='+w.id);
  const detail=await w.admin.get(queueLink(consult));
  assert.doesNotMatch(consult,/Verificar cambio/);
  assert.doesNotMatch(detail.body,/correction-form|data-file-upload/);
  assert.ok(queueLink(detail.body,'rs-queue-link').includes('company='+w.id));
  assert.match(await queueBody(w.admin,'/agency'+query),/Verificar cambio/);
  const path='/agency'+w.path+'/resolve'+target.search+'&returnTo=https://example.org';
  const invalid=await w.admin.post(path,{file:first.id,comment_id:id});
  assert.equal(invalid.status,400);
  assert.ok(queueLink(invalid.body,'rs-queue-link').includes('q=iluminacion'));
  assert.ok(invalid.body.includes('/resolve?via=corrections'));
  const result=await w.admin.post(path,{file:fixed.id,comment_id:id});
  assert.equal(result.status,303);
  assert.ok(!result.location.includes('example.org'));
  const restored=await w.admin.get(result.location);
  const back=new URL(queueLink(restored.body,'rs-queue-link'),w.origin);
  assert.equal(back.pathname,'/agency/content');
  assert.equal(back.searchParams.has('company'),false);
  assert.equal(back.searchParams.get('q'),'iluminacion');
  assert.equal(back.searchParams.get('item'),id);
  assert.equal(back.hash,'#rc-focus');
  assert.match(await queueBody(w.admin,back.pathname+back.search),/Resueltas <b>1<\/b>/);
});

test('bandeja: el enlace recupera una corrección anterior a las 100 notas sin abrir un destino ajeno',async t=>{
  const w=await setup(t);
  await w.upload();const first=files(w)[0];
  const id=await changeRequest(w,{file:first.id});
  await w.upload({values:{asset:first.asset_id}});
  await w.admin.post(selected(w.path+'/resolve',w.id),{file:files(w)[1].id,comment_id:id});
  const source=w.db.get('SELECT * FROM piece_comments WHERE id=?',id);
  w.db.transaction(()=>{
    for(let i=0;i<101;i++)w.db.run('INSERT INTO piece_comments VALUES(?,?,?,?,?,?,?,?,?)',
      uuid(),w.id,w.piece.id,null,source.actor_id,source.actor_name,'Otra nota',uuid(),'2050-03-01T00:00:00Z');
  });
  const link=queueLink(await queueBody(w.client,inbox+'&filter=done'));
  const html=(await w.client.get(link.replace('#','&scope=global&company='+uuid()+'&redirect=//example.org#'))).body;
  assert.ok(html.includes('id="comment-'+id+'"'));
  const back=queueLink(html,'rs-queue-link');
  assert.ok(back.startsWith('/content?')&&back.includes('filter=done'));
  assert.doesNotMatch(back,/scope|company|example.org/);
  const invalid=await w.client.get(w.requestPath+'?via=corrections&comment='+uuid());
  assert.doesNotMatch(invalid.body,/rs-queue-link/);
});

test('bandeja: las observaciones generales y los PDF ofrecen una ruta sin visor y no crean avisos al consultar',async t=>{
  const w=await setup(t);
  const id=await changeRequest(w);
  const general=await queueBody(w.client);
  assert.match(general,/Sobre toda la entrega/);
  assert.match(general,/Ver comentario/);
  assert.doesNotMatch(general,/rc-media/);
  assert.equal((await w.upload({name:'prueba.pdf',bytes:Buffer.from('%PDF-1.4\n%%EOF')})).status,303);
  const before=w.db.all('SELECT * FROM audit');
  const body=await queueBody(w.admin,'/agency'+inbox+'&filter=ready');
  assert.ok(body.includes(id));
  assert.match(body,/Ver comentario/);
  assert.doesNotMatch(body,/rc-media|Abrir en estudio/);
  assert.equal((await w.admin.get(queueLink(body))).status,200);
  assert.deepEqual(w.db.all('SELECT * FROM audit'),before);
});
