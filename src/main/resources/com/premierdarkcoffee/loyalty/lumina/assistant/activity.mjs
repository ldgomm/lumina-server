import { createHmac } from 'node:crypto';
import { equal } from '../access/security.mjs';
import { requireThat } from '../shared/domain.mjs';

// A watch is only a comparison with a rendered, private inbox. Access is
// evaluated by the normal route on *every* read, before computing an answer.
export function activityQuery(req) {
  const match=/^(check|read) ([\w-]{43})\.([\w-]{43})\.([\w-]{43})$/.exec(req.headers['x-lumina-activity']);
  requireThat(req.method==='GET' && req.headers.accept==='application/json' && match,
    'Vuelve a abrir tus conversaciones.',400);
  return {check:match[1]==='check',scope:match[2],list:match[3],chat:match[4]};
}

export function activityVersion(key,actor,source,list,chat,query) {
  const digest=(kind,...data)=>createHmac('sha256',key)
    .update(JSON.stringify(['lumina.conversations.v1',kind,...data])).digest('base64url');
  // Even if the other account can see the same business, never transfer a
  // draft between sessions, receivers, filters, or individual conversations.
  const scope=digest('scope',actor.id,actor.session_id,actor.revision,actor.company_id,actor.kind,source);
  requireThat(!query||equal(scope,query.scope),'La conversación cambió de contexto. Ábrela de nuevo.',409);
  const a=digest('list',scope,list), b=digest('chat',scope,chat);
  return {stamp:[scope,a,b].join('.'),changed:{list:a!==query?.list,chat:b!==query?.chat}};
}
