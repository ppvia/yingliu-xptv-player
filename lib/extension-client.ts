import {readCache,writeCache} from './cache';
export type Card={vod_id:string;vod_name:string;vod_pic?:string;vod_remarks?:string;vod_duration?:string;ext?:Record<string,unknown>};
export type Track={name:string;pan?:string;ext?:Record<string,unknown>};
export type TrackGroup={title:string;tracks:Track[]};
export type SourceConfig={title:string;site?:string;tabs?:{name:string;ext?:Record<string,unknown>}[]};
export type PlayInfo={urls:string[];headers?:Record<string,string>[]|Record<string,string>};
export type Source={id:string;name:string;kind:string;path:string};
const repositorySources:Source[]=[
  {id:'yeguodj',name:'野果短剧',kind:'短剧 · 内置扩展',path:'builtin:yeguodj'},
  {id:'huangguo',name:'黄果短剧',kind:'短剧 · 自维护扩展',path:'https://raw.githubusercontent.com/ppvia/huangguo-xptv-extension/main/js/huangguo.js'},
];
export const sources:Source[]=[
  ...repositorySources,
];
// The Cloudflare build serves the Worker script under a content-hashed name
// so it can be cached forever; other builds use the stable public path.
declare const __EXT_WORKER__:string|undefined;
const WORKER_URL=typeof __EXT_WORKER__==='string'?__EXT_WORKER__:'/extension-worker.js';
const CODE_FRESH=6*60*60*1000;
// Extension scripts change rarely. Reuse the stored copy at once and refresh
// it in the background, so opening a source does not wait for GitHub.
async function fetchCode(path:string){
  const response=await fetch('/api/source?'+new URLSearchParams({path}),{signal:AbortSignal.timeout(25000)});
  const result=await response.json() as {code:string;error?:string};if(!response.ok)throw new Error(result.error||'无法加载扩展');
  if(typeof result.code!=='string')throw new Error('扩展内容无效');
  writeCache('code:'+path,result.code);return result.code;
}
async function extensionCode(path:string){
  if(path==='builtin:yeguodj')return (await import('./yeguodj-extension')).default;
  const cached=readCache<string>('code:'+path);
  if(cached&&typeof cached.value==='string'){if(cached.age>CODE_FRESH)void fetchCode(path).catch(()=>{});return cached.value;}
  return fetchCode(path);
}
export function mediaURL(url:string,headers:Record<string,string>={}) {return '/api/media?'+new URLSearchParams({url,h:JSON.stringify(headers)});}
export function imageURL(url:string,headers:Record<string,string>={}) {return '/api/image?'+new URLSearchParams({url,h:JSON.stringify(headers)});}
export function safeHttp(url:string){try{return ['http:','https:'].includes(new URL(url).protocol);}catch{return false;}}
// Yeguodj's JSON API allows browser CORS, while its Nuxt payload endpoints
// reject Worker requests. Keep this built-in source entirely browser-direct.
type NetworkPayload={url?:string;method?:string;params?:Record<string,unknown>;headers?:Record<string,string>;data?:unknown};
async function directYeguodj(payload:NetworkPayload){
  const u=new URL(String(payload.url||''));
  if(u.protocol!=='https:'||!(u.hostname==='yeguodj.com'||u.hostname.endsWith('.yeguodj.com')))throw new Error('野果扩展请求地址无效');
  for(const [key,value] of Object.entries(payload.params||{}))u.searchParams.set(key,String(value));
  const method=String(payload.method||'GET').toUpperCase();
  const headers=new Headers(payload.headers||{});
  for(const name of ['origin','user-agent','referer'])headers.delete(name);
  let body:string|undefined;
  if(method==='POST'&&payload.data!==undefined){
    if(typeof payload.data==='string')body=payload.data;
    else if((headers.get('content-type')||'').includes('application/x-www-form-urlencoded'))body=new URLSearchParams(payload.data as Record<string,string>).toString();
    else{body=JSON.stringify(payload.data);if(!headers.has('content-type'))headers.set('content-type','application/json');}
  }
  const response=await fetch(u,{method,headers,body,credentials:'omit',signal:AbortSignal.timeout(35000)});
  const data=await response.text();if(data.length>5*1024*1024)throw new Error('野果接口响应过大');
  const safeHeaders:Record<string,string>={};for(const key of ['content-type','location']){const value=response.headers.get(key);if(value)safeHeaders[key]=value;}
  return {data,status:response.status,headers:safeHeaders,url:response.url};
}
export class ExtensionClient {
  worker:Worker;
  next=0;
  closed=false;
  pending=new Map<number,{resolve:(x:unknown)=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
  constructor(public sourceId:string,public onLog:(msg:string)=>void=()=>{}) {
    this.worker=new Worker(WORKER_URL);
    this.worker.onmessage=async({data:m})=>{
      if(m.kind==='network') {
        try {
          const data=this.sourceId==='yeguodj'?await directYeguodj(m.payload):await (async()=>{
            const response=await fetch('/api/network',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(m.payload),signal:AbortSignal.timeout(35000)});
            const result=await response.json() as {error?:string};
            if(!response.ok)throw new Error(result.error||'源站请求失败');
            return result;
          })();
          if(!this.closed)this.worker.postMessage({kind:'rpc-result',id:m.id,result:data});
        }catch(e){if(!this.closed)this.worker.postMessage({kind:'rpc-result',id:m.id,error:(e as Error).message});}
      }else if(m.kind==='log')this.onLog(m.message);
      else if(m.kind==='result') {
        const p=this.pending.get(m.id);if(!p)return;
        clearTimeout(p.timer);this.pending.delete(m.id);
        if(m.cache)try{sessionStorage.setItem('xptv-cache:'+this.sourceId,JSON.stringify(m.cache));}catch{}
        m.error?p.reject(new Error(m.error)):p.resolve(m.result);
      }
    };
    this.worker.onerror=()=>this.stop('扩展运行失败，请换源或重新加载。');
  }
  send<T=unknown>(message:Record<string,unknown>):Promise<T>{
    if(this.closed)return Promise.reject(new Error('扩展已停止，请重新加载视频源。'));
    return new Promise((resolve,reject)=>{
      const id=++this.next;
      const timer=setTimeout(()=>this.stop('解析超时，已停止扩展。可重新加载或切换视频源。'),60000);
      this.pending.set(id,{resolve:resolve as (x:unknown)=>void,reject,timer});this.worker.postMessage({...message,id});
    });
  }
  async load(path:string,config:Record<string,unknown>={}){
    const code=await extensionCode(path);
    let cache={};try{cache=JSON.parse(sessionStorage.getItem('xptv-cache:'+this.sourceId)||'{}');}catch{}
    return this.send<SourceConfig>({kind:'load',code,config,cache});
  }
  call<T>(method:string,args:Record<string,unknown>={}):Promise<T>{return this.send<T>({kind:'call',method,args});}
  stop(message='已切换视频源') {this.closed=true;this.worker.terminate();for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(new Error(message));}this.pending.clear();}
}

