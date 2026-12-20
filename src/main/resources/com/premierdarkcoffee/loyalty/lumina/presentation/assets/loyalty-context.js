'use strict';
const takeWalletOpening=(() => {
  const original=window.fetch.bind(window);
  const csrf=document.querySelector('meta[name="lumina-csrf"]').content;
  const prefix=document.querySelector('meta[name=lumina-management]')?'/management-api':'/wallet-api';
  const company=document.querySelector('meta[name="lumina-wallet-company"]')?.content;
  window.fetch=(input,options={})=>{
    const originalUrl=input instanceof Request?input.url:String(input);
    const url=new URL(originalUrl,location.href);
    if(url.origin!==location.origin)return original(input,options);
    if(url.pathname.startsWith('/api/')) {
      const headers=new Headers(input instanceof Request?input.headers:undefined);
      new Headers(options.headers).forEach((value,key)=>headers.set(key,value));
      headers.delete('Authorization');headers.set('X-Lumina-CSRF',csrf);if(company)headers.set('X-Lumina-Company',company);
      return original(prefix+url.pathname+url.search,{...options,headers,credentials:'same-origin'});
    }
    return original(input,options);
  };

  // Only this document's initial overview. Use the normal authenticated proxy while
  // the promotion editor and other deferred scripts download. Never reuse a result
  // on refresh, in another tab, after navigation or after an unusually slow load.
  if(prefix!=='/wallet-api'||!csrf||!company||
      document.querySelector('meta[name="lumina-wallet-owner"]')?.content!=='yes'||
      document.querySelector('meta[name="lumina-wallet-section"]')?.content!=='overview')return null;
  const controller=new AbortController();
  const started=performance.now();
  let opening=window.fetch('/api/staff/dashboard',{method:'GET',cache:'no-store',redirect:'error',signal:controller.signal})
    .then(async response=>response.ok?{data:await response.json()}:{status:response.status})
    .catch(()=>({status:0}));
  const clear=()=>{opening=null;controller.abort();};
  window.addEventListener('pagehide',clear,{once:true});
  const deadline=setTimeout(clear,5000);
  return ()=>{
    clearTimeout(deadline);
    if(performance.now()-started>5000)clear();
    const request=opening;
    opening=null;
    return request;
  };
})();
