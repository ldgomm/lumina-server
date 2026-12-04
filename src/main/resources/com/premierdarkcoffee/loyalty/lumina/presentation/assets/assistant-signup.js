(() => {
  const form=document.querySelector('#assistant-signup');
  if (!form) return;
  const button=document.querySelector('#open-meta'),status=document.querySelector('#meta-status');
  const confirmation=document.querySelector('#confirm-line'),phoneHint=form.elements.phone_hint;
  let launched=false,submitted=false,assets=null,code=null;
  const tell=message=>{status.textContent=message;};
  function finish(confirmNumber=false) {
    if (!launched || submitted || !assets?.waba_id || !code) return;
    if (!assets.phone_number_id) {
      confirmation.hidden=false;phoneHint.disabled=false;phoneHint.required=true;
      tell('Meta autorizó tu cuenta. Confirma qué número de esa cuenta quieres conectar.');
      if (!confirmNumber) {phoneHint.focus();return;}
      if (!phoneHint.reportValidity()) return;
    }
    submitted=true;
    form.elements.code.value=code;
    form.elements.waba.value=assets.waba_id;
    form.elements.phone_id.value=assets.phone_number_id || '';
    form.requestSubmit();
  }
  document.querySelector('#use-line').addEventListener('click',()=>finish(true));
  form.addEventListener('submit',event=>{
    if (!submitted) {event.preventDefault();if (!confirmation.hidden) finish(true);}
  });
  window.addEventListener('message',event=>{
    let host;
    try { const u=new URL(event.origin); if (u.protocol!=='https:') return; host=u.hostname; } catch { return; }
    if (!(host==='facebook.com'||host.endsWith('.facebook.com')) || !launched) return;
    let message;
    try { message=typeof event.data==='string'?JSON.parse(event.data):event.data; } catch { return; }
    if (message?.type!=='WA_EMBEDDED_SIGNUP') return;
    if (['FINISH','FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'].includes(message.event)) {
      assets=message.data;
      tell('Completa la autorización en Meta para vincular el número.');
      finish();
    } else if (['CANCEL','ERROR','FINISH_ONLY_WABA'].includes(message.event)) {
      launched=false;button.disabled=false;tell('La vinculación quedó pendiente. Puedes volver a elegir tu número.');
    }
  });
  window.fbAsyncInit=()=>{
    window.FB.init({appId:form.dataset.appId,version:form.dataset.version,autoLogAppEvents:false,xfbml:false});
    button.disabled=false;tell('');
  };
  button.addEventListener('click',()=>{
    launched=true;submitted=false;button.disabled=true;assets=null;code=null;
    confirmation.hidden=true;phoneHint.disabled=true;phoneHint.required=false;phoneHint.value='';
    tell('Sigue los pasos en la ventana de Meta.');
    window.FB.login(result=>{
      code=result?.authResponse?.code;
      if (code) {finish();return;}
      launched=false;button.disabled=false;tell('Meta no devolvió la autorización. Puedes intentarlo de nuevo.');
    },{config_id:form.dataset.configId,response_type:'code',override_default_response_type:true,
      extras:{setup:{},featureType:'whatsapp_business_app_onboarding',sessionInfoVersion:'3'}});
  });
  const sdk=document.createElement('script');
  sdk.src='https://connect.facebook.net/es_LA/sdk.js';sdk.async=true;sdk.crossOrigin='anonymous';
  sdk.onerror=()=>tell('No se pudo cargar Meta. Recarga esta página para volver a intentarlo.');
  document.head.appendChild(sdk);
})();
