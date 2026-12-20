import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomCode } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/access/security.mjs';
import { uuid } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/shared/domain.mjs';
import { cashierAssets } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/wallet/bridge.mjs';
import { close, listen } from './helpers.mjs';

export async function fakeLoyalty(t,webFolder = null,configuration = {}) {
  const business = {id:uuid(),name:'Café Loyalty · Demo',slug:'negocio-conectado',timezone:'America/Guayaquil',currency:'USD'};
  const other = {id:uuid(),name:'Otro Loyalty',slug:'otro-loyalty',timezone:'America/Guayaquil',currency:'USD'};
  const branch = {id:uuid(),name:'Sucursal Centro',code:'CENTRO'};
  const secondBranch = {id:uuid(),name:'Sucursal Norte',code:'NORTE'};
  const foreignBranch = {id:uuid(),name:'Otra sucursal',code:'OTRA'};
  const branches = new Map([[business.id,[branch,secondBranch]],[other.id,[foreignBranch]]]);
  const businesses=new Map([[business.id,business],[other.id,other]]),registrations=new Map();
  let dropRegistration=false,unavailable=false,allUnavailable=false,beforeRequest=null;
  const staff = new Map();
  const tokens = new Map();
  const calls = [];
  let dropNextCreate = false;
  const issue = person => {
    if (person.token) tokens.delete(person.token);
    person.token = randomCode();
    tokens.set(person.token,person);
    return person.token;
  };
  const createOwner = company => {
    const person = {id:uuid(),role:'OWNER',branchId:null,name:'Dueño',contact:'',permissions:{purchases:true,rewards:true},
      version:1,state:'ACTIVE',company,requestId:null,token:null};
    staff.set(person.id,person);
    return issue(person);
  };
  const ownerToken = createOwner(business);
  const foreignToken = createOwner(other);
  const platformToken=configuration.platformToken||randomCode();
  const health=({id,name,timezone})=>({
    business:{id,name,timezone},asOf:'2026-09-02T18:00:00Z',offset:0,recentRequests:[],configuration:{apple:true,google:true},
    summary:{total:1,attention:0,pending:1,accepted:0,unissued:0},
    items:[{name:'Cliente de prueba',provider:'APPLE',state:'PENDING',lastAcceptedAt:null}],hasMore:false
  });
  const json = (res,status,data) => {
    res.writeHead(status,{'Content-Type':'application/json'});
    res.end(JSON.stringify(data));
  };
  const fail = (res,status,code) => json(res,status,{code,message:code});
  const server = createServer(async (req,res)=>{
    const path = new URL(req.url,'http://127.0.0.1').pathname;
    if(beforeRequest)await beforeRequest({path,method:req.method,role:tokens.get((req.headers.authorization||'').replace(/^Bearer /,''))?.role});
    if(allUnavailable)return fail(res,503,'UNAVAILABLE');
    const asset = path.slice(1);
    if (webFolder && configuration.enrollmentPreview) {
      const slug = [...businesses.values()].find(item=>path==='/join/'+item.slug || path==='/api/public/'+item.slug);
      if (slug && req.method==='GET') {
        if (path.startsWith('/api/public/')) return json(res,200,{business:{name:slug.name,currency:'USD'},programs:[]});
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
        return res.end(readFileSync(join(webFolder,'index.html')));
      }
      const themes = new Set(['appearance.css','appearance-dark.css','workspace-surfaces.css','appearance.js']);
      const file = path.slice('/assets/'.length);
      if (req.method==='GET' && path.startsWith('/assets/') && themes.has(file)) {
        res.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8'});
        return res.end(readFileSync(join(configuration.enrollmentPreview,file)));
      }
      if (req.method==='POST' && path.startsWith('/api/public/')) return fail(res,422,'Esta vista previa no registra datos personales.');
    }
    if(req.method==='GET' && /^\/api\/public\/[a-z0-9-]+\/qr$/.test(path)){
      const slug=path.split('/')[3];if(![...businesses.values()].some(b=>b.slug===slug))return fail(res,404,'NOT_FOUND');
      res.writeHead(200,{'Content-Type':'image/png'});return res.end('fixture QR '+slug);
    }
    if (req.method==='GET' && webFolder && Object.hasOwn(cashierAssets,asset)) {
      res.writeHead(200,{'Content-Type':cashierAssets[asset]});
      return res.end(readFileSync(join(webFolder,asset)));
    }
    if(req.headers.authorization==='Bearer '+platformToken && path.startsWith('/api/platform/')) {
      calls.push({path,method:req.method,role:'PLATFORM'});
      if(path==='/api/platform/lumina/browser-push'){
        let raw='';for await(const chunk of req)raw+=chunk;
        const result=configuration.browserPush?await configuration.browserPush(raw?JSON.parse(raw):undefined):{publicKey:null};
        return json(res,200,result);
      }
      if(configuration.collections && path==='/api/platform/wallet-collections' && req.method==='GET'){
        const tenants=new URL(req.url,'http://127.0.0.1').searchParams.getAll('tenant');
        return json(res,200,{rows:await configuration.collections(tenants)});
      }
      const transferScope=path.match(/^\/api\/platform\/tenants\/([^/]+)\/transfers(\/.*)?$/);
      if(transferScope && configuration.transfers){
        let raw='';for await(const chunk of req)raw+=chunk;
        const answer=await configuration.transfers({tenant:transferScope[1],path:transferScope[2]||'',url:new URL(req.url,'http://127.0.0.1'),method:req.method,body:raw?JSON.parse(raw):null,key:req.headers['idempotency-key']});
        return json(res,answer.status||200,answer.body);
      }
      if(configuration.outlook&&path.endsWith('/wallet-outlook')&&req.method==='GET')return json(res,200,configuration.outlook(path.split('/').at(-2),new URL(req.url,'http://127.0.0.1').searchParams.get('cut')));
      if(configuration.firstPurchases&&path==='/api/platform/wallet-first-purchases'&&req.method==='POST'){
        let body='';for await(const chunk of req)body+=chunk;
        return json(res,200,{rows:configuration.firstPurchases(JSON.parse(body).tenants)});
      }
      if(configuration.administration&&/^\/api\/platform\/tenants\/[^/]+\/(access|account|payments|charges|wallet-charges)(\/|$)/.test(path)){
        let raw='';for await(const chunk of req)raw+=chunk;
        const answer=await configuration.administration({path,url:new URL(req.url,'http://127.0.0.1'),method:req.method,payload:raw?JSON.parse(raw):null,key:req.headers['idempotency-key']});
        if(answer.drop)return res.destroy();return json(res,answer.status||200,answer.body);
      }

      const statusRead=path.match(/^\/api\/platform\/tenants\/([^/]+)\/account$/);
      if(statusRead&&req.method==='GET'){
        const business=businesses.get(statusRead[1]);
        if(!business||unavailable)return fail(res,503,'UNAVAILABLE');
        const result=configuration.account?await configuration.account(business,new URL(req.url,'http://127.0.0.1')):
          {branchCount:branches.get(business.id)?.length||1,membership:null,summary:{balanceMinor:0,overdueMinor:0,invoiceCount:0},invoices:[]};
        return json(res,200,{business,...result});
      }
      if(path==='/api/platform/lumina/businesses'&&req.method==='POST'){
        let body='';for await(const chunk of req)body+=chunk;const data=JSON.parse(body);
        if(unavailable)return fail(res,503,'UNAVAILABLE');
        let entry=registrations.get(data.companyId);const replayed=Boolean(entry);
        if(!entry){
          entry={id:uuid(),name:data.name,slug:'lumina-'+data.companyId.replaceAll('-',''),currency:'USD',timezone:'America/Guayaquil'};
          businesses.set(entry.id,entry);registrations.set(data.companyId,entry);
          branches.set(entry.id,[{id:uuid(),name:'Principal',code:'PRINCIPAL'}]);
        }
        if(dropRegistration){dropRegistration=false;return res.destroy();}
        return json(res,201,{companyId:data.companyId,business:entry,replayed});
      }
      const calendar=path.match(/^\/api\/platform\/tenants\/([^/]+)\/wallet-calendar$/);
      if(calendar && req.method==='PUT'){
        if (unavailable) return fail(res,503,'UNAVAILABLE');
        let raw=''; for await (const chunk of req)raw+=chunk;
        const data=JSON.parse(raw);
        if(registrations.get(data.companyId)?.id!==calendar[1])return fail(res,403,'BUSINESS_MISMATCH');
        return json(res,200,{revision:data.revision});
      }
      if(path==='/api/platform/wallet/status')return json(res,200,{configuration:{apple:'CONFIGURED_DEVICE_TEST_REQUIRED',google:'CONFIGURED_DEVICE_TEST_REQUIRED'},passes:1});
      if(path==='/api/platform/overview')return json(res,200,{businesses:[{...business,clients:1,branches:2,state:'ACTIVE'}],summary:{businesses:1}});
      if(path==='/api/platform/tenants')return json(res,200,{items:[business,other]});
      const read=path.match(/^\/api\/platform\/tenants\/([^/]+)\/(profile|wallet-health|metrics)$/);
      if(read&&req.method==='GET') {
        const company=businesses.get(read[1]);if(!company)return fail(res,404,'NOT_FOUND');
        return json(res,200,read[2]==='wallet-health'?health(company):read[2]==='profile'?{business:company}:{businessId:company.id,totalClients:0});
      }
      const match=path.match(/^\/api\/platform\/tenants\/([^/]+)\/(branches|credentials|team)(?:\/([^/]+)(?:\/actions)?)?$/);
      if(match) {
        const company=businesses.get(match[1]);if(!company)return fail(res,404,'NOT_FOUND');
        if(match[2]==='branches')return json(res,200,{business:company,branches:branches.get(company.id)});
        if(req.method==='GET'&&match[2]==='team')return json(res,200,{users:[...staff.values()].filter(u=>u.company.id===company.id).map(({token,company,requestId,...row})=>row),branches:branches.get(company.id)});
        let body='';for await(const chunk of req)body+=chunk;const data=JSON.parse(body);
        if(match[2]==='credentials') {
          const prior=[...staff.values()].find(u=>u.company.id===company.id&&u.requestId===data.requestId);
          if(prior)return json(res,201,{id:prior.id,replayed:true,credentialIssued:false});
          if(!['OWNER','CASHIER'].includes(data.role))return fail(res,400,'INVALID_ROLE');
          if(data.role==='CASHIER'&&!branches.get(company.id).some(b=>b.id===data.branchId))return fail(res,422,'BAD_GRANT');
          const entry={id:uuid(),role:data.role,name:data.name,branchId:data.role==='CASHIER'?data.branchId:null,contact:'',permissions:data.role==='CASHIER'?data.permissions:{purchases:true,rewards:true},version:1,state:'ACTIVE',company,requestId:data.requestId};
          staff.set(entry.id,entry);const token=issue(entry);
          if(dropNextCreate){dropNextCreate=false;return res.destroy();}
          return json(res,201,{id:entry.id,token,version:1,credentialIssued:true});
        }
        const target=staff.get(match[3]);if(!target||target.company.id!==company.id)return fail(res,404,'NOT_FOUND');
        if(req.method==='PUT') {
          if(target.version!==data.expectedVersion)return fail(res,409,'VERSION_CONFLICT');
          if(data.role!=='CASHIER'||!branches.get(company.id).some(b=>b.id===data.branchId))return fail(res,403,'SCOPE');
          target.branchId=data.branchId;target.permissions=data.permissions;
          return json(res,200,{id:target.id,version:++target.version});
        }
        if(data.action==='DEACTIVATE'){
          if(target.version!==data.expectedVersion||data.confirmed!==true)return fail(res,409,'VERSION_CONFLICT');
          target.state='INACTIVE';tokens.delete(target.token);
          return json(res,200,{id:target.id,version:++target.version,credentialIssued:false});
        }
        if(target.version!==data.expectedVersion||!['ACTIVE','INACTIVE'].includes(target.state)||!['ROTATE','REACTIVATE'].includes(data.action))return fail(res,409,'VERSION_CONFLICT');
        target.state='ACTIVE';return json(res,200,{id:target.id,token:issue(target),version:++target.version,credentialIssued:true});
      }
      return json(res,200,{items:[]});
    }
    const p = tokens.get((req.headers.authorization || '').replace(/^Bearer /,''));
    calls.push({path,method:req.method,role:p?.role || null,actorId:p?.id || null,key:req.headers['idempotency-key']||null});
    if (!p || p.state!=='ACTIVE') return fail(res,401,'UNAUTHORIZED');
    if(configuration.transfers && /^\/api\/staff\/transfers(?:\/|$)/.test(path) && p.role==='OWNER'){
      let raw='';for await(const chunk of req)raw+=chunk;
      const answer=await configuration.transfers({tenant:p.company.id,path:path.slice('/api/staff/transfers'.length),url:new URL(req.url,'http://127.0.0.1'),method:req.method,body:raw?JSON.parse(raw):null,key:req.headers['idempotency-key']});
      return json(res,answer.status||200,answer.body);
    }
    if(path.startsWith('/api/staff/lumina-subscription')&&configuration.subscription){
      let raw='';for await(const chunk of req)raw+=chunk;
      const answer=await configuration.subscription({path,method:req.method,payload:raw?JSON.parse(raw):null,company:p.company,staff:p,key:req.headers['idempotency-key']});
      return json(res,answer.status||200,answer.body);
    }
    if(req.method==='GET'&&/^\/api\/staff\/payments\/[^/]+$/.test(path)&&configuration.receipt&&p.role==='OWNER'){const result=await configuration.receipt(p.company,path.split('/').at(-1));return json(res,result.status||200,result.body);}
    const charge=path.match(/^\/api\/staff\/wallet-charges\/([^/]+)\/payments$/);
    if(charge && req.method==='GET' && configuration.chargePayments && p.role==='OWNER'){
      const result=await configuration.chargePayments(p.company.id,charge[1],new URL(req.url,'http://127.0.0.1').searchParams.get('before'));
      return json(res,result.status||200,result.body);
    }
    if(path==='/api/staff/lumina-subscription'&&req.method==='GET'&&p.role==='OWNER')return json(res,200,{accepted:false,legacy:false,recurring:false,endsOn:null,nextChargeOn:null,branches:branches.get(p.company.id)});
    if(path==='/api/staff/account'&&configuration.account&&p.role==='OWNER')return json(res,200,await configuration.account(p.company,new URL(req.url,'http://127.0.0.1')));
    if(req.method==='GET'&&path==='/api/staff/account'&&p.role==='OWNER')return json(res,200,{branchCount:branches.get(p.company.id)?.length||1,membership:null,summary:{balanceMinor:0,overdueMinor:0,invoiceCount:0},invoices:[],payments:[],paymentCount:0,offset:0,today:'2026-11-13'});
    const b = branches.get(p.company.id);
    if (path==='/api/staff/branch-directory' && p.role==='OWNER') {
      if (req.method==='GET') return json(res,200,{business:p.company,items:b,total:b.length,branchOffer:configuration.branchOffer?.(p.company)??null});
      if (req.method==='POST') {
        let raw=''; for await(const chunk of req)raw+=chunk;
        const input=JSON.parse(raw),saved={id:uuid(),name:input.name,code:input.code};
        b.push(saved);
        return json(res,201,saved);
      }
    }
    if (req.method==='GET' && path==='/api/staff/dashboard') return json(res,200,{
      business:p.company,enrollmentUrl:origin+'/join/'+p.company.slug,role:p.role,branchId:p.branchId,permissions:p.permissions,
      branches:p.branchId ? b.filter(item=>item.id===p.branchId) : b,programs:configuration.programs||[],rewards:configuration.rewards||[],
    });
    if (req.method==='GET' && p.role==='OWNER'){
      if(path==='/api/staff/return-radar' && configuration.radar)return json(res,200,configuration.radar);
      if(path==='/api/staff/customer-events' && configuration.events)return json(res,200,{events:configuration.events});
      if(path==='/api/staff/birthday-settings' && configuration.birthdays)return json(res,200,configuration.birthdays);
    }
    if (req.method==='GET' && path==='/api/staff/customer-activity' && p.role==='OWNER' && configuration.customerActivity) {
      const days=Number(new URL(req.url,'http://127.0.0.1').searchParams.get('days') || 30);
      return json(res,200,configuration.customerActivity(days));
    }
    if (req.method==='GET' && path==='/api/staff/promotion-absences' && p.role==='OWNER')return json(res,200,{items:[],total:0,offset:0,hasMore:false});
    if (req.method==='GET' && path==='/api/staff/promotion-performance' && p.role==='OWNER')return json(res,200,{settings:{revision:0},programs:[]});
    if (req.method==='GET' && path==='/api/staff/metrics' && p.role==='OWNER')return json(res,200,{days:30,fromDate:'2026-10-13',throughDate:'2026-11-11',totalClients:5,newClients:2,activeClients:3,repeatClients:1,purchases:7,redemptions:1,salesMinor:10500,branches:[],daily:[],topRewards:[]});
    if (req.method==='GET' && path==='/api/staff/wallet-health' && p.role==='OWNER')return json(res,200,health(p.company));
    if (req.method==='GET' && path==='/api/staff/wallet-design' && p.role==='OWNER')return json(res,200,{version:1,company:p.company.id,design:configuration.design});
    if (req.method==='GET' && path==='/api/staff/team' && p.role==='OWNER') return json(res,200,{
      users:[...staff.values()].filter(u=>u.company.id===p.company.id).map(({token,company,requestId,...row})=>row),
      currentUserId:p.id,branches:b,
    });
    if (req.method==='GET' && path==='/api/staff/access') return json(res,200,{canOperate:true});
    if (req.method==='GET' && path==='/api/staff/member-suggestions') return json(res,200,{items:[]});
    if (!['POST','PUT'].includes(req.method)) return fail(res,404,'NOT_FOUND');
    let body = '';
    for await (const chunk of req) body += chunk;
    const data = JSON.parse(body);
    if (req.method==='PUT' && path==='/api/staff/promotion-estimates' && p.role==='OWNER')return json(res,200,{revision:data.expectedRevision+1});
    if (path==='/api/staff/promotion-setups' && p.role==='OWNER')return json(res,200,{programId:uuid(),rewardId:uuid(),company:p.company.id});
    if (/^\/api\/staff\/rewards\/[a-f0-9-]{36}\/impact$/.test(path) && req.method==='POST' && p.role==='OWNER')
      return json(res,200,{impact:'review-'+data.cost,eligibleCustomers:2,redemptions:'3',atRisk:1,reserved:0});
    if (path==='/api/staff/wallet/restore' && p.role==='OWNER')return json(res,200,{path:'/join/'+p.company.slug+'?restore=ficticio',qrData:'RklDVElDSU8='});
    if (path==='/api/staff/wallet-design' && p.role==='OWNER')return json(res,200,{version:data.version,company:p.company.id});
    if (path==='/api/staff/credentials' && p.role==='OWNER') {
      const prior = [...staff.values()].find(u=>u.company.id===p.company.id && u.requestId===data.requestId);
      if (prior) return json(res,201,{id:prior.id,credentialIssued:false,replayed:true});
      if (data.role!=='CASHIER' || !b.some(branch=>branch.id===data.branchId) ||
        !(data.permissions?.purchases || data.permissions?.rewards)) return fail(res,422,'BAD_GRANT');
      const entry = {id:uuid(),name:data.name,contact:'',role:data.role,branchId:data.branchId,permissions:data.permissions,
        version:1,state:'ACTIVE',company:p.company,requestId:data.requestId};
      staff.set(entry.id,entry);
      const token = issue(entry);
      if (dropNextCreate) { dropNextCreate = false; return res.destroy(); }
      return json(res,201,{id:entry.id,token,version:1,credentialIssued:true});
    }
    if (path.startsWith('/api/staff/team/') && p.role==='OWNER') {
      const target = staff.get(path.split('/')[4]);
      if (target?.company.id!==p.company.id) return fail(res,404,'NOT_FOUND');
      if (data.expectedVersion!==target.version) return fail(res,409,'VERSION_CONFLICT');
      if (req.method==='PUT') {
        if (data.role!=='CASHIER' || !b.some(branch=>branch.id===data.branchId)) return fail(res,403,'SCOPE');
        target.branchId = data.branchId;
        target.permissions = data.permissions;
        return json(res,200,{id:target.id,version:++target.version});
      }
      if (data.confirmed!==true) return fail(res,400,'CONFIRMATION_REQUIRED');
      if (data.action==='DEACTIVATE') {
        target.state = 'INACTIVE';
        tokens.delete(target.token);
        return json(res,200,{id:target.id,version:++target.version,credentialIssued:false});
      }
      if (data.action==='ROTATE' || data.action==='REACTIVATE') {
        target.state = 'ACTIVE';
        return json(res,200,{id:target.id,version:++target.version,token:issue(target),credentialIssued:true});
      }
    }
    if(req.method==='POST'&&p.role==='OWNER'&&/^\/api\/staff\/activity\/[0-9a-f-]{36}\/correction(?:\/preview)?$/.test(path))return json(res,200,{review:'fixture',canSave:true});
    if (path==='/api/staff/members/lookup') return json(res,200,configuration.member||{member:{id:uuid(),name:'Cliente de prueba',cardCode:'ficticio',revision:0},balances:[],rewards:[]});
    if (path==='/api/staff/purchases/quote' && data.branchId===p.branchId && p.permissions.purchases) return json(res,200,{amountMinor:data.amountMinor??data.items?.reduce((s,i)=>s+i.unitPriceMinor*i.quantity,0),grossMinor:data.amountMinor,description:data.description??null,discountMinor:0,earned:[]});
    if (path==='/api/staff/purchases' && data.branchId===p.branchId && p.permissions.purchases) {
      return json(res,200,{purchaseId:uuid(),earned:[],description:data.description??null,recordedAt:new Date().toISOString(),amountMinor:data.amountMinor});
    }
    if (path==='/api/staff/counter-redemptions' && data.branchId===p.branchId && p.permissions.rewards) {
      return json(res,200,{redemptionId:uuid(),name:'Premio de prueba',receipt:uuid(),replayed:false,walletReward:configuration.redemptionWalletReward});
    }
    return fail(res,403,'FORBIDDEN');
  });
  const origin = await listen(server);
  t.after(()=>close(server));
  return {origin,ownerToken,foreignToken,platformToken,branch,secondBranch,foreignBranch,staff,calls,business,businesses,branches,registrations,
    unavailable:value=>{allUnavailable=value;},beforeRequest:handler=>{beforeRequest=handler;},
    loseRegistrationResponse:()=>{dropRegistration=true;},registrationUnavailable:value=>{unavailable=value;},
    loseCreateResponse:()=>{dropNextCreate = true;}};
}
