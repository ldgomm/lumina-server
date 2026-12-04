(() => {
  const form=document.querySelector('#assistant-signup');
  if (!form) return;
  const button=document.querySelector('#open-meta'),status=document.querySelector('#meta-status');
  let launched=false,submitted=false,assets=null,code=null;
  const tell=message=>{status.textContent=message;};
  function finish() {
    if (!launched || submitted || !assets?.waba_id || !assets?.phone_number_id || !code) return;
    submitted=true;
    form.elements.code.value=code;
    form.elements.waba.value=assets.waba_id;
    form.elements.phone_id.value=assets.phone_number_id;
    form.requestSubmit();
  }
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
    tell('Sigue los pasos en la ventana de Meta.');
    window.FB.login(result=>{
      code=result?.authResponse?.code;
      if (code) {finish();return;}
      launched=false;button.disabled=false;tell('Meta no devolvió la autorización. Puedes intentarlo de nuevo.');
    },{config_id:form.dataset.configId,response_type:'code',override_default_response_type:true,
      extras:{setup:{},featureType:'whatsapp_business_app_onboarding'}});
  });
  const sdk=document.createElement('script');
  sdk.src='https://connect.facebook.net/es_LA/sdk.js';sdk.async=true;sdk.crossOrigin='anonymous';
  sdk.onerror=()=>tell('No se pudo cargar Meta. Recarga esta página para volver a intentarlo.');
  document.head.appendChild(sdk);
})();
