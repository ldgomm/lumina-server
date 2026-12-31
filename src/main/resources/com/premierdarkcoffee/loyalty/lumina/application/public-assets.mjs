import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { portalVersion,releaseBase } from '../shared/domain.mjs';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

// Precompress static files once, keeping the faster setting for Wallet
// assets that are produced on the first authenticated request.
function variants(body,type,quality) {
  const version=createHash('sha256').update(body).digest('hex').slice(0,20);
  const asset={body,type,version,tag:'W/"'+version+'"'};
  if(type.startsWith('text/') && body.length>=512){
    asset.br=brotliCompressSync(body,{params:{[constants.BROTLI_PARAM_QUALITY]:quality}});
    asset.gzip=gzipSync(body);
  }
  return asset;
}

// Only the fixed public files registered by the portal are eligible. Build once
// per process, never from an authenticated page or an upstream Wallet response.
export function loadAssets(files) {
  const read=name=>readFileSync(new URL('../presentation/assets/'+name,import.meta.url));
  const loaded=Object.create(null),loading=new Set();
  function load(path){
    if(loaded[path])return loaded[path];
    if(loading.has(path))throw new Error('Importación circular de recursos públicos en '+path);
    loading.add(path);
    const [file,type]=files[path];
    let body=Array.isArray(file)?Buffer.from(file.map(name=>read(name).toString('utf8')).join('\n')):read(file);
    if(!path.startsWith('/assets/')){
      if(path==='/sw.js')body=Buffer.from(body.toString('utf8').replace(releaseBase,portalVersion));
      loading.delete(path);
      return loaded[path]={body,type};
    }
    // Pin static imports before hashing their parent. A change in a child
    // module then invalidates every cached entry point that depends on it.
    if(type.startsWith('text/javascript')){
      body=Buffer.from(body.toString('utf8').replace(/^(import\s+[^;\n]+?\s+from\s+['"]\.\/)([a-z0-9.-]+\.mjs)(['"])/gm,
        (line,prefix,name,quote)=>{
          const target='/assets/'+name;
          if(!Object.hasOwn(files,target))throw new Error('Módulo público sin registrar en '+path);
          return prefix+name+'?v='+load(target).version+quote;
        }));
    }
    loading.delete(path);
    return loaded[path]=variants(body,type,8);
  }
  for(const path of Object.keys(files))load(path);
  return loaded;
}

// Keep the same startup files for every workspace. While an owner is
// waiting for an account check the browser can fetch their immutable copies.
// Only these public files go in 103, never a document, a private asset or a
// value derived from the request. The normal HTML still links all of them.
export function workspaceHints(assets) {
  const files=['appearance.js','portal-base.css','practical.css','portal-workspace.css',
    'appearance.css','appearance-dark.css','liquid-glass.css','workspace-surfaces.css','liquid-workspace.css'];
  const link=files.map(name=>{
    const path='/assets/'+name;
    return '<'+path+'?v='+assets[path].version+'>; rel=preload; as='+(name.endsWith('.js')?'script':'style');
  });
  return {link};
}

// A new release only invalidates the files that actually changed. Keep the
// canonical, unversioned URLs available to old tabs and deployment checks.
export function versionedPage(html,assets) {
  return html.replace(/(<(?:link|script)\b[^>]*?\s(?:href|src)=")(\/assets\/[a-z0-9.-]+\.(?:css|m?js))"/gi,
    (tag,opening,path)=>assets[path]?.version?opening+path+'?v='+assets[path].version+'"':tag);
}

function encoding(header='') {
  const weights=new Map();
  for(const token of header.toLowerCase().split(',')){
    const match=/^\s*(br|gzip|identity|\*)\s*(?:;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/.exec(token);
    if(match)weights.set(match[1],Number(match[2]??1));
  }
  const br=weights.get('br')??weights.get('*')??0;
  const gzip=weights.get('gzip')??weights.get('*')??0;
  if(!Math.max(br,gzip) || (weights.get('identity')??0)>Math.max(br,gzip))return '';
  return br>=gzip?'br':'gzip';
}

export function serveAsset(req,res,asset,search) {
  const {version,type}=asset;
  const pinned=version && search==='?v='+version;
  const cache=pinned?'public, max-age=31536000, immutable':
    !search && type.startsWith('image/')?'public, max-age=3600':'public, no-cache';
  return writeAsset(req,res,asset,cache,'Accept-Encoding');
}

// Solely the fixed, account-independent scripts and styles returned by the
// native server. Every request still authenticates, obtains the current bytes
// and rechecks access before it can use even a 304. Keep at most one set of
// encodings per allowed filename, scoped to this portal instance.
export function walletAssetResponder(files) {
  const encodings=new Map();
  return (req,res,name,body)=>{
    if(!Object.hasOwn(files,name)||!/^text\/(?:javascript|css);/.test(files[name])||!Buffer.isBuffer(body)){
      throw new Error('Recurso de Wallet inválido.');
    }
    let asset=encodings.get(name);
    if(!asset?.body.equals(body)){
      asset=variants(body,files[name],5);
      encodings.set(name,asset);
    }
    return writeAsset(req,res,asset,'private, no-cache, must-revalidate','Cookie, Accept-Encoding');
  };
}

function writeAsset(req,res,asset,cache,vary) {
  let {body,type,version,tag}=asset;
  if(version){
    res.setHeader('Cache-Control',cache);
    res.setHeader('ETag',tag);
    res.setHeader('Vary',vary);
    if(asset.br){
      const format=encoding(req.headers['accept-encoding']);
      if(format){
        res.setHeader('Content-Encoding',format);
        body=asset[format];
      }
    }
    if(req.headers['if-none-match']?.split(',').some(v=>['*',tag,tag.slice(2)].includes(v.trim()))){
      res.writeHead(304);
      return res.end();
    }
  }
  res.writeHead(200,{'Content-Type':type,'Content-Length':body.length});
  res.end(body);
}
