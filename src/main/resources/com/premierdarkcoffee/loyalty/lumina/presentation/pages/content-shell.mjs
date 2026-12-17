import { contentViews } from '../../content/workspace.mjs';
import { can } from '../../access/accounts.mjs';
import { businessNotice,esc,localLink,page,pathFor } from './components.mjs';
import { icon } from './icons.mjs';

const marks={overview:'home',requests:'content',production:'social',reviews:'check',corrections:'conversation',deliveries:'plans',publications:'web',metrics:'metrics',calendar:'calendar'};
export function contentShell({actor,company,path='',title,description='',body,contentView='overview',notice='',cash=false}) {
  const url=pathFor(actor,company);
  const tabs=`<div class="module-tabs"><nav class="module-track" aria-label="Módulo de contenido">
    ${Object.entries(contentViews).map(([key,name])=>`<a href="${esc(url('/content',{view:key}))}"${key===contentView?' aria-current="page"':''}>${icon(marks[key])}<span>${esc(name)}</span></a>`).join('')}
  </nav></div>`;
  const context=actor.businessBlocked?businessNotice(actor,company):actor.readOnlyCompany?
    `<aside class="consultation-notice" role="note"><strong>Estás consultando como agencia. Solo lectura.</strong><p>Las solicitudes y aprobaciones pertenecen al negocio. Desde aquí solo puedes consultar su información.</p>${localLink('/agency/content?company='+company.id,'Ir al trabajo de Lúmina →')}</aside>`:
    actor.kind==='AGENCY'?'<aside class="consultation-notice" role="note"><strong>Trabajo de Lúmina</strong><p>Registra producción, entregas y resultados a nombre de la agencia. El negocio realiza sus propias solicitudes y aprobaciones.</p></aside>':'';
  const titleAction=can(actor,'SOCIAL','REQUEST')&&!['requests','corrections'].includes(contentView)
    ?localLink(url('/requests/new',{area:'SOCIAL'}),'Solicitar contenido','btn'):'';
  const sectionAssets='<link rel="stylesheet" href="/assets/content.css">'+(contentView==='corrections'?
    '<link rel="stylesheet" href="/assets/corrections.css"><script defer src="/assets/corrections.js"></script>':'');
  return page({actor,company,path,cash,title,description,titleAction,section:'content',sectionAssets,sectionNav:tabs,
    body:context+(notice?`<p class="notice" role="status">${esc(notice)}</p>`:'')+body});
}
