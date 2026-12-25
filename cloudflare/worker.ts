import {handlePlayerAPI} from '../lib/player-api';
interface Env { ASSETS:{fetch:(r:Request)=>Promise<Response>}; PLAYER_ACCESS_KEY?:string; PUBLIC_SITE?:string; PUBLIC_RELAY_HOSTS?:string; }
interface Context { waitUntil(promise:Promise<unknown>):void; }
const SITE='映流';
const SOURCES:Record<string,string>={yeguodj:'野果短剧',huangguo:'黄果短剧'};
const escapeHTML=(text:string)=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
async function passwordMatches(request:Request,key:string){
  let password='';try{const auth=request.headers.get('authorization')||'';if(auth.startsWith('Basic '))password=atob(auth.slice(6)).split(':').slice(1).join(':');}catch{}
  const enc=new TextEncoder();const a=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(password)));const b=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(key)));
  let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];
  return !diff;
}
// True when an anonymous relay request targets one of the allowed source hosts.
async function relayAllowed(request:Request,hosts:string){
  try{
    if(request.method!=='POST'||Number(request.headers.get('content-length')||0)>128*1024)return false;
    const target=new URL(String((JSON.parse(await request.clone().text()) as {url?:string}).url||'')).hostname.toLowerCase();
    return hosts.split(',').map(host=>host.trim().toLowerCase()).filter(Boolean).some(host=>target===host||target.endsWith('.'+host));
  }catch{return false;}
}
// The page is one static file. Fill in the share metadata per URL so a link
// to a drama shows that drama's name when it is pasted into a chat app.
async function sharePage(response:Response,url:URL,indexable:boolean){
  let title=`${SITE} - 热门短剧免费在线观看`;
  let description=`${SITE}短剧播放器：野果短剧、黄果短剧热门剧集免费在线观看，打开即看，全集连播，支持搜索、分类和断点续看，手机电脑都流畅。`;
  const clean=(value:string|null)=>(value||'').replace(/[\u0000-\u001f]/g,'').trim().slice(0,60);
  // Canonical addresses keep only the parameters that select content.
  const keep=new URLSearchParams();
  if(url.pathname.startsWith('/watch/')){
    const name=clean(url.searchParams.get('n'));
    if(name){keep.set('n',name);title=`《${name}》全集免费在线观看 - ${SITE}短剧`;description=`在${SITE}免费在线观看短剧《${name}》全集，高清流畅，自动连播，支持断点续看。`;}
    const ext=url.searchParams.get('x');if(ext)keep.set('x',ext);
  }else{
    const source=SOURCES[url.searchParams.get('s')||'']||'';const term=clean(url.searchParams.get('q'));
    for(const key of ['s','c','q']){const value=url.searchParams.get(key);if(value)keep.set(key,value);}
    if(term){title=`“${term}”短剧搜索结果 - ${SITE}短剧`;description=`在${SITE}搜索“${term}”相关短剧，全集免费在线观看。`;}
    else if(source){title=`${SITE} - ${source}热门短剧在线观看`;description=`${SITE}短剧：${source}热门短剧免费在线观看，打开即看，全集连播，支持搜索、分类和断点续看。`;}
  }
  const query=keep.toString();
  const canonical=url.origin+url.pathname+(query?'?'+query:'');
  const html=(await response.text()).replaceAll('__TITLE__',escapeHTML(title)).replaceAll('__DESCRIPTION__',escapeHTML(description)).replaceAll('__URL__',escapeHTML(canonical)).replaceAll('__ORIGIN__',escapeHTML(url.origin));
  const headers=new Headers(response.headers);
  headers.delete('content-length');headers.delete('etag');headers.set('Cache-Control','no-cache');
  if(!indexable)headers.set('X-Robots-Tag','noindex, nofollow');
  return new Response(html,{status:response.status,headers});
}
export default {
  async fetch(request:Request,env:Env,ctx:Context){
    const url=new URL(request.url);const path=url.pathname;const api=path.startsWith('/api/');
    // PUBLIC_SITE=1 opens the page, covers and extension scripts to everyone so
    // links can be shared and previewed. The network relay is opened only for
    // the hosts the built-in sources need (PUBLIC_RELAY_HOSTS); any other
    // target, and the media relay, still require the password, so the Worker
    // never becomes an anonymous proxy.
    const publicSite=env.PUBLIC_SITE==='1';
    if(path==='/robots.txt')return new Response(publicSite?`User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${url.origin}/sitemap.xml\n`:`User-agent: *\nDisallow: /\n`,{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'max-age=3600'}});
    if(path==='/sitemap.xml'&&publicSite){
      const pages=['/',...Object.keys(SOURCES).slice(1).map(id=>'/?s='+id)];
      return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.map(page=>`<url><loc>${escapeHTML(url.origin+page)}</loc><changefreq>daily</changefreq></url>`).join('')}</urlset>\n`,{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'max-age=3600'}});
    }
    if(!env.PLAYER_ACCESS_KEY)return new Response('请先配置 PLAYER_ACCESS_KEY 后再使用播放器。',{status:503});
    const open=publicSite&&(!api||path==='/api/image'||path==='/api/source'||(path==='/api/network'&&await relayAllowed(request,env.PUBLIC_RELAY_HOSTS||'huangguoai.com')));
    if(!open&&!await passwordMatches(request,env.PLAYER_ACCESS_KEY))return new Response('需要访问密码。用户名可填写 player。',{status:401,headers:{'WWW-Authenticate':'Basic realm="Yingliu Player", charset="UTF-8"','Cache-Control':'no-store'}});
    let response:Response;
    if(api){
      // Decrypted covers never change for a given URL: keep them at the edge
      // so repeat views skip the origin fetch and the AES pass.
      const edge=path==='/api/image'&&request.method==='GET'?(globalThis as unknown as {caches?:{default?:Cache}}).caches?.default:undefined;
      const key=new Request(url.toString());
      const hit=edge?await edge.match(key).catch(()=>undefined):undefined;
      response=hit||(await handlePlayerAPI(request))!;
      if(edge&&!hit&&response.status===200)ctx.waitUntil(edge.put(key,response.clone()).catch(()=>{}));
    }else{
      response=await env.ASSETS.fetch(request);
      const type=response.headers.get('content-type')||'';
      // A missing hashed file falls back to index.html; never let that be cached as a script.
      if(path.startsWith('/assets/')&&type.includes('text/html'))return new Response('Not found',{status:404,headers:{'Cache-Control':'no-store'}});
      if(response.status===200&&type.includes('text/html'))response=await sharePage(response,url,publicSite);
    }
    const out=new Response(response.body,response);
    if(!api&&response.status===200){
      if(path.startsWith('/assets/'))out.headers.set('Cache-Control','max-age=31536000, immutable');
      else if(path==='/sw.js'||path==='/manifest.webmanifest')out.headers.set('Cache-Control','no-cache');
      else if(/\.(png|svg|ico)$/.test(path))out.headers.set('Cache-Control','max-age=86400');
    }
    out.headers.set('Referrer-Policy','no-referrer');out.headers.set('X-Content-Type-Options','nosniff');
    return out;
  }
};
