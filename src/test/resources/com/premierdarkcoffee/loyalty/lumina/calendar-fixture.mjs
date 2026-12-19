import {createHash} from 'node:crypto';
export function provider(){
  const events=new Map(),calls=[];
  const g={calls,events,failure:false,drop:false};
  g.transport=async (url,opt)=>{
    const u=new URL(url),path=u.pathname,method=opt.method||'GET';
    calls.push({url,method});
    if(u.hostname==='oauth2.googleapis.com'){
      if(g.failure)return Response.json({},{status:503});
      if(opt.body.get('code'))g.challenge=createHash('sha256').update(opt.body.get('code_verifier')).digest('base64url');
      return Response.json({access_token:'fictional',refresh_token:'fictional-refresh'});
    }
    if(path.endsWith('/calendars'))return Response.json({id:'test@example.test'});
    if(path.endsWith('/events')&&method==='GET'){
      if(!u.searchParams.get('pageToken'))return Response.json({items:[],nextPageToken:'page2'});
      return Response.json({items:[...events.values()]});
    }
    const id=path.split('/').at(-1);
    if(method==='DELETE'){events.delete(id);return new Response(null,{status:204});}
    if(method==='GET')return Response.json(events.get(id)||{},{status:events.has(id)?200:404});
    const e=JSON.parse(opt.body);e.id=e.id||id;e.etag='"1"';
    if(events.has(e.id)&&method==='POST')return Response.json({},{status:409});
    events.set(e.id,e);
    if(g.drop){g.drop=false;throw Error('after write');}
    return Response.json(e);
  };
  return g;
}
