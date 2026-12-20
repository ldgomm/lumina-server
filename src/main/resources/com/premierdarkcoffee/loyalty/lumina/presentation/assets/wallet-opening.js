'use strict';
// The only request allowed here is the same read the owner would make on
// opening Wallet. The regular launcher can run first on a slow connection.
(() => {
  const loader=document.currentScript;
  if(!loader?.hasAttribute('data-wallet-opening')||loader.dataset.taken!==undefined)return;
  const meta=name=>document.querySelector('meta[name="lumina-'+name+'"]')?.content;
  const section=meta('wallet-section'),company=meta('wallet-company'),csrf=meta('csrf');
  if(meta('management')||meta('wallet-owner')!=='yes'||!company||!section||!csrf)return;
  const allowed=JSON.parse(meta('wallet-sections')||'[]');
  if(!Array.isArray(allowed)||!allowed.includes(section))return;
  const controller=new AbortController(),started=performance.now();
  let opening=fetch('/wallet-api/api/staff/dashboard',{
    method:'GET',headers:{'X-Lumina-CSRF':csrf,'X-Lumina-Company':company},
    credentials:'same-origin',cache:'no-store',redirect:'error',priority:'high',signal:controller.signal
  }).then(async response=>response.ok?{data:await response.json()}:{status:response.status})
    .catch(()=>({status:0}));
  const clear=()=>{opening=null;controller.abort();};
  window.addEventListener('pagehide',clear,{once:true});
  const deadline=setTimeout(clear,5000);
  loader.takeOpening=()=>{
    clearTimeout(deadline);
    if(performance.now()-started>5000)clear();
    const request=opening;
    opening=null;
    return request;
  };
})();
