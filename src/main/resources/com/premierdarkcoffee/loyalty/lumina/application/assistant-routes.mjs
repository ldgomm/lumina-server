import { createHmac } from 'node:crypto';
import { can, limit, requireOwner } from '../access/accounts.mjs';
import { equal } from '../access/security.mjs';
import { ingest, proposeReply, teamAction, threadFor } from '../assistant/messages.mjs';
import { checkRevision, completeConnection, disconnectPhone, linkPhone, ownerCheck, profileFor, saveProfile, setReplies } from '../assistant/profile.mjs';
import { requireOperating } from '../businesses/control.mjs';
import { assistantPage, conversationPage, signupPage } from '../presentation/pages/assistant-page.mjs';
import { readBytes, send } from '../presentation/pages/http.mjs';
import { inactiveServicePage } from '../presentation/pages/welcome-pages.mjs';
import { integer, Problem, requireThat, text } from '../shared/domain.mjs';

export async function assistantWebhook({db,platform,queue,req,res,target}) {
  requireThat(platform.secret && platform.verifyToken,'La conexión con WhatsApp está pendiente.',503);
  if (req.method === 'GET') {
    requireThat(target.searchParams.get('hub.mode') === 'subscribe' && equal(target.searchParams.get('hub.verify_token'),platform.verifyToken),'Verificación de WhatsApp inválida.',403);
    const challenge = target.searchParams.get('hub.challenge');
    requireThat(challenge?.length && challenge.length <= 512,'Desafío inválido.');
    return send(res,200,challenge,'text/plain; charset=utf-8');
  }
  requireThat(req.method === 'POST','Método no permitido.',405);
  requireThat(req.headers['content-type']?.split(';')[0] === 'application/json','Se requiere JSON.',415);
  const signature = req.headers['x-hub-signature-256'];
  requireThat(typeof signature === 'string' && /^sha256=[a-f0-9]{64}$/.test(signature),'Firma de Meta inválida.',403);
  const raw = await readBytes(req,4*1024*1024);
  requireThat(equal(signature,'sha256='+createHmac('sha256',platform.secret).update(raw).digest('hex')),'Firma de Meta inválida.',403);
  let body;
  try { body=JSON.parse(raw.toString('utf8')); } catch { throw new Problem('Mensaje de Meta inválido.'); }
  ingest(db,body);
  send(res,200,'OK','text/plain; charset=utf-8');
  queue.wake();
}

export async function assistantRoutes({db,key,platform,queue,getActor,actor,method,path,query,data,res,render,redirect}) {
  requireThat(actor.kind !== 'AGENCY' && actor.company_id && !query.has('company'),'Abre esta área desde la cuenta de tu negocio.',403);
  requireOperating(db,actor.company_id);
  const p = profileFor(db,actor.company_id);
  if (!p && method === 'GET' && path === '/assistant' && actor.kind === 'OWNER')
    return render({title:'Lúmina IA',body:inactiveServicePage(actor,'AI')},409);
  requireThat(p,'Activa Lúmina IA desde Mis servicios.',409);
  if (actor.kind !== 'OWNER') requireThat(p.enabled_since !== null && can(actor,'AI'),'No tienes acceso a las conversaciones de este negocio.',403);
  const current = () => ownerCheck(db,getActor,actor);
  const context = {db,key,platform,current};
  const pageNo = integer(query.get('page') || '0','página',{max:100000});
  const view = (preview=null) => {
    const threads = db.all('SELECT id,peer,last_in FROM assistant_threads WHERE company_id=? AND phone_id=? AND human=1 AND last_in>0 ORDER BY last_in DESC,id DESC LIMIT 31 OFFSET ?',p.company_id,p.phone_id,pageNo*30);
    const notices = {profile:'Información guardada.',linked:'Número autorizado. Completa la conexión de WhatsApp.',connected:'Conexión confirmada. Ya puedes activar las respuestas.',replies:'Estado de las respuestas actualizado.',disconnected:'Número desvinculado.'};
    const saved = query.get('saved');
    return render(assistantPage({actor,profile:p,platform,threads:threads.slice(0,30),pageNo,more:threads.length>30,preview,notice:Object.hasOwn(notices,saved)?notices[saved]:''}));
  };
  if (method === 'GET' && path === '/assistant') return view();
  const threadPath = /^\/assistant\/threads\/(\d+)$/.exec(path);
  if (method === 'GET' && threadPath) {
    const thread = threadFor(db,p,threadPath[1]);
    const messages = db.all('SELECT source,body,state,response,received FROM assistant_messages WHERE thread_id=? ORDER BY seq DESC LIMIT 40',thread.id).reverse();
    return render(conversationPage(actor,p,thread,messages,can(actor,'AI','EDIT')));
  }
  if (method === 'POST' && path === '/assistant/thread') {
    requireThat(can(actor,'AI','EDIT'),'Necesitas permiso para responder conversaciones.',403);
    teamAction(db,p,data);
    queue.wake();
    return redirect('/assistant/threads/'+encodeURIComponent(data.thread));
  }
  requireOwner(actor);
  if (method === 'GET' && path === '/assistant/connect') {
    requireThat(platform.signup,'Lúmina debe habilitar la conexión con Meta.',503);
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' https://connect.facebook.net; style-src 'self'; img-src 'self' data: https://*.facebook.com; connect-src 'self' https://*.facebook.com https://connect.facebook.net; frame-src https://*.facebook.com; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
    return send(res,200,signupPage(actor,p,platform.signup));
  }
  requireThat(method === 'POST','Página no encontrada.',404);
  switch (path) {
    case '/assistant/profile':
      saveProfile(db,actor,data);return redirect('/assistant?saved=profile');
    case '/assistant/link':
      limit(db,'assistant-meta:'+actor.id,15);
      await linkPhone(context,data);return redirect('/assistant?saved=linked');
    case '/assistant/complete':
      await completeConnection(context,data);return redirect('/assistant?saved=connected');
    case '/assistant/disconnect':
      disconnectPhone(db,actor,data);return redirect('/assistant?saved=disconnected');
    case '/assistant/replies':
      setReplies(db,actor,data,platform);return redirect('/assistant?saved=replies');
    case '/assistant/preview': {
      checkRevision(p,data.revision);
      requireThat(p.offering,'Guarda la información del negocio antes de probar la respuesta.',409);
      const question=text(data.question,'pregunta',1,1000);
      limit(db,'assistant-preview:'+actor.id,25);
      const result=await proposeReply(platform,p,[],question);
      current();checkRevision(profileFor(db,actor.company_id),data.revision);
      return view({question,...result});
    }
    default: throw new Problem('Acción de Lúmina IA no encontrada.',404);
  }
}
