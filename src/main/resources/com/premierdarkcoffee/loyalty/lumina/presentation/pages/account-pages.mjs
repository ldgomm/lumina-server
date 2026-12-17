import { transferCoverage, transferUpdates } from '../../billing/transfer-updates.mjs';
import { identityLabel } from '../../access/identity.mjs';
import { button, card, displayAmount, esc, form, hidden, input, label, passwordField as password, timestamp } from './components.mjs';
import { billingDate, isBillingDate } from './billing-account-pages.mjs';
import { icon } from './icons.mjs';

export { publicPage } from './access-pages.mjs';

const mark=(name,tint='blue')=>`<span class="me-icon me-${tint}" aria-hidden="true">${icon(name)}</span>`;
const next=`<span class="me-next" aria-hidden="true">${icon('chevron')}</span>`;
const cancel='<button type="button" data-me-cancel hidden>Cancelar</button>';
const entry=(symbol,tint,title,caption,tail='')=>`${mark(symbol,tint)}<span class="me-copy"><b>${esc(title)}</b>${caption?`<small>${esc(caption)}</small>`:''}</span>${tail}`;
const jump=(url,symbol,tint,title,detail='')=>`<a class="me-row" href="${esc(url)}">${entry(symbol,tint,title,detail,next)}</a>`;
const settings=(symbol,tint,title,caption,content,expanded=false,tag='')=>`<details class="me-edit" name="profile-edit"${expanded?' open':''}>
  <summary class="me-row">${entry(symbol,tint,title,caption,tag+next)}</summary>${content}</details>`;
const timeText=end=>end?'Vence el '+timestamp(end)+' (Ecuador)':'Sesión actual activa';
function balancePreview(account,unavailable) {
  // Reuse the account already verified by statusAccount. Absence of data is not a zero balance.
  const s=account?.summary;
  const valid=s&&Number.isSafeInteger(s.balanceMinor)&&s.balanceMinor>=0;
  const state=!valid?unavailable?'Saldo no disponible':'Consultar saldo':
    s.overdueMinor>0?'Hay cargos vencidos':s.pendingMinor>0&&s.pendingMinor===s.balanceMinor?'Transferencia en revisión':
    s.balanceMinor===0?'Sin pagos pendientes':isBillingDate(s.nextDueOn)?
      (s.invoiceCount>1?'Primer vencimiento el ':'Vence el ')+billingDate(s.nextDueOn):'Ver cargos pendientes';
  return `<a class="me-balance" href="/billing"><span>${icon('wallet')}${valid?'Saldo pendiente':'Saldo y pagos'}</span>
    ${valid?`<strong>${esc(displayAmount(s.balanceMinor,account.business?.currency))}</strong>`:''}
    <small>${esc(state)}</small>${icon('arrow')}</a>`;
}
function accountActivity(account){
  const s=account?.summary;
  if(!s||!Number.isSafeInteger(s.balanceMinor)||s.balanceMinor<0)return '';
  const coverage=transferCoverage(s.balanceMinor,s.pendingMinor);
  const issue=transferUpdates(account).find(t=>t.state==='DECLINED'||t.state==='REVERSED');
  if(!issue&&!s.balanceMinor&&!account.paymentCount)return '';
  const money=n=>displayAmount(n,account.business?.currency);
  const amount=coverage?money(coverage.available):'Ver cargos';
  const payments=Number.isSafeInteger(account.paymentCount)&&account.paymentCount>0?
    account.paymentCount+(account.paymentCount===1?' registro':' registros'):'Ver historial';
  const tile=(path,symbol,tint,title,text)=>`<a href="${esc(path)}">
    ${mark(symbol,tint)}<span><small>${esc(title)}</small><b>${esc(text)}</b></span>${next}</a>`;
  return `<nav class="me-activity" aria-label="Movimientos del negocio">
    ${tile('/billing?view=charges#mis-cargos','receipt','blue',coverage?'Por informar':'Cargos del negocio',amount)}
    ${issue?tile(issue.path,'clock','amber',issue.state==='REVERSED'?'Pago revertido':'Revisar transferencia',issue.action):
      tile('/billing/transfers','clock','purple',coverage?.pending?'En revisión':'Transferencias',coverage?.pending?money(coverage.pending):'Ver avisos')}
    ${tile('/billing?view=payments','check','green','Pagos y comprobantes',payments)}
    </nav>`;
}
function appearanceSettings(){
  const radio=(name,value,text,sample='')=>`<label><input type="radio" name="me-${name}" value="${value}"><span>${sample}${text}</span></label>`;
  return `<section class="me-group me-display" data-me-display hidden>
    <h2>Apariencia</h2>
    <div class="me-samples" role="radiogroup" aria-label="Tema de color">
    ${[['light','Claro'],['dark','Oscuro'],['system','Sistema']].map(([key,title])=>
      radio('palette',key,title,`<i class="me-sample sample-${key}" aria-hidden="true"><i></i>${icon('check')}</i>`)).join('')}</div>
    <fieldset class="me-finishes"><legend>Material</legend><div>${[['glass','Cristal'],['tinted','Teñido'],['solid','Sólido']].map(([key,title])=>radio('finish',key,title)).join('')}</div></fieldset>
    <small data-me-solid hidden>Tu dispositivo tiene activada la reducción de transparencias.</small>
  </section>`;
}
function contact(actor,values,error) {
  const phone=actor.contact_phone;
  if(actor.kind==='COLLABORATOR')return `<div class="me-row">${entry('phone','green',phone||'Tu teléfono está pendiente.','Para cambiarlo, contacta al dueño del negocio.')}</div>`;
  const fields=hidden('revision',actor.revision)+
    input('phone','Teléfono personal','tel',`required maxlength="30" autocomplete="tel" placeholder="099 123 4567" data-identity="contact" data-saved-phone="${esc(phone??'')}"`,values.phone??phone??'')+
    `<p>${actor.document?'Tu acceso sigue siendo con cédula y contraseña.':'Tu teléfono no cambia tu forma de ingresar.'}</p>
    <div class="me-actions">${button('Guardar teléfono')}${cancel}</div>`;
  const help=error?`<p class="me-error" role="alert">${esc(error)}</p>`:'';
  return settings('phone','green',phone?'Cambiar teléfono':'Añadir teléfono',phone||'Para que puedan contactarte',
    form('/account/contact',actor,help+fields,'me-form'),Boolean(error));
}
function security(actor,error) {
  const fields=password('current','Contraseña actual','required maxlength="128" autocomplete="current-password"')+
    password('password','Nueva contraseña')+password('confirmation','Repite la nueva contraseña')+
    `<p>Usa al menos 12 caracteres. Al cambiarla se cierran tus otras sesiones.</p>
    <div class="me-actions">${button('Guardar contraseña')}${cancel}</div>`;
  const help=error?`<p class="me-error" role="alert">${esc(error)}</p>`:'';
  return settings('lock','purple','Cambiar contraseña','Seguridad de acceso',form('/account/password',actor,help+fields,'me-form'),Boolean(error));
}
function sessionPanel(actor,others,expiry){
  const text=others===0?'No tienes otras sesiones abiertas.':others===1?'Tienes otra sesión abierta.':'Tienes '+others+' sesiones más abiertas.';
  const detail=`<div class="me-session"><b>Sesión actual activa</b><p>${esc(timeText(expiry))}</p>${others?
    form('/account/sessions/close',actor,'<p>Este navegador seguirá conectado.</p>'+button('Cerrar las otras sesiones','secondary')):''}</div>`;
  return settings('devices','sky','Sesiones',text,detail,false,`<span class="me-total">${others+1}</span>`);
}
function workspaceLinks(actor,blocked,hasActivity){
  if(actor.kind==='AGENCY')return `<h2>Administración</h2>
    ${jump('/account/provider','content','blue','Datos del proveedor','Identificación legal de Lúmina')}
    ${jump('/teams','clients','purple','Equipos y roles')}`;
  if(actor.kind==='COLLABORATOR'||blocked)return `<h2>Mi espacio</h2>${jump('/services','plans','blue',blocked?'Estado de mis servicios':'Mis servicios')}
    ${jump('/help','help','sky','Centro de ayuda')}`;
  return `<h2>Mi negocio</h2>
    ${jump('/plans?view=agreements','plans','blue','Servicios contratados')}
    ${jump('/services','home','sky','Mis servicios')}
    ${hasActivity?'':jump('/billing?view=payments','receipt','green','Pagos y comprobantes')}
    ${jump('/team','clients','purple','Equipos y roles')}`;
}
export function accountPage(actor,{otherSessions=0,expiry,error='',notice='',contactValues={},contactError='',walletRead,blocked=false}={}) {
  const workspace=actor.kind==='AGENCY'?'Lúmina Digital':actor.company_name||'Mi negocio';
  const words=actor.name.trim().split(/\s+/u);
  const initials=[words[0],words.length>1?words.at(-1):''].map(w=>Array.from(w)[0]||'').join('').toLocaleUpperCase('es');
  const owner=actor.kind==='OWNER';
  const activity=owner&&!blocked?accountActivity(walletRead?.account):'';
  return `<div class="me-hub">
    ${notice?`<p class="me-success" role="status">${icon('check')}${esc(notice)}</p>`:''}
    <section class="me-profile" aria-label="Tu perfil">
      <div class="me-person"><span class="me-avatar" aria-hidden="true">${esc(initials)}</span>
      <div><small>TU PERFIL</small><h2>${esc(actor.name)}</h2>
      <p><span>${esc(label(actor.kind))}</span>${esc(workspace)}</p></div></div>
      ${owner?balancePreview(walletRead?.account,walletRead?.unavailable):`<span class="me-online">${icon('shield')} Sesión actual activa</span>`}
    </section>
    ${activity}
    ${actor.document?'':`<div id="account-identity" class="me-identity">${identityMigrationPage(actor)}</div>`}
    <div class="me-columns">
      <div class="me-stack">
        <section class="me-group" id="account-contact"><h2>Datos personales</h2>
          <div class="me-row">${entry('id','blue','Identificación',identityLabel(actor))}</div>
          ${contact(actor,contactValues,contactError)}
        </section>
        <section class="me-group"><h2>Acceso y seguridad</h2>
          ${security(actor,error)}${sessionPanel(actor,otherSessions,expiry)}
          ${form('/logout',actor,`<button type="submit" class="me-row me-leave">${entry('exit','red','Cerrar sesión','Solo en este navegador')}</button>`,'me-signout')}
        </section>
      </div>
      <div class="me-stack"><section class="me-group"><h2>Lúmina en tu dispositivo</h2>
        ${jump('/install','devices','blue','Instalar Lúmina','Abrir desde el inicio de tu dispositivo')}
        ${blocked?'':jump('/notifications','bell','blue','Centro de avisos','Novedades y avisos del dispositivo')}</section>${appearanceSettings()}<section class="me-group">${workspaceLinks(actor,blocked,Boolean(activity))}</section></div>
    </div>
  </div>`;
}

export function identityMigrationPage(actor,values={},error='') {
 if(actor.kind==='COLLABORATOR')return card('Tu cédula está pendiente','<p>Solicita al dueño que registre tu cédula y teléfono en Equipo y permisos. Conservas tu cuenta y las tareas asignadas.</p>');
 return card('Ingresa con tu cédula',`${error?`<p class="feedback-error" role="alert">${esc(error)}</p>`:''}<p>Añade tu cédula a esta misma cuenta. Conservas tu contraseña, permisos y servicios. Después ingresarás con tu cédula.</p>${form('/account/identity',actor,`${input('document','Tu cédula','text','required inputmode="numeric" pattern="[0-9]{10}" maxlength="10" data-identity="document"',values.document||'')}${actor.kind==='OWNER'?`<div class="fields two">${input('ruc','RUC del negocio','text','required inputmode="numeric" maxlength="13" data-identity="ruc"',values.ruc||actor.ruc||'')}${input('phone','WhatsApp del negocio','tel','required autocomplete="tel" maxlength="25" data-identity="phone"',values.phone||actor.phone||'')}</div>`:''}${password('current','Contraseña actual','required maxlength="128" autocomplete="current-password"','identity-current')}${button('Guardar y continuar')}`)}`);
}
