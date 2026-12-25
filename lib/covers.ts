// Cover thumbnails. The sources serve covers as AES-encrypted full-size files
// (about 0.5 MB each) from a CDN that allows cross-origin fetch. Instead of
// relaying every cover through the Worker, the browser fetches it directly,
// decrypts it, shrinks it to a small WebP and keeps that in Cache Storage, so
// a cover costs a few dozen KB on disk and nothing at all on later visits.
// Anything that fails falls back to the Worker relay (/api/image).
import {imageURL} from './extension-client';

const STORE='yl-thumbs-v1';
const WIDTH=360;
const PARALLEL=6;
const LIMIT=600;
const KEY='f5d965df75336270';
const IV='97b60394abc2fbe1';

const ready=new Map<string,Promise<string>>();
const waiting:(()=>void)[]=[];
let running=0;
let aesKey:Promise<CryptoKey>|null=null;

function isImage(b:Uint8Array){
  return (b[0]===0xff&&b[1]===0xd8)||(b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47)||(b[0]===0x47&&b[1]===0x49&&b[2]===0x46)||
    (b[0]===0x52&&b[1]===0x49&&b[2]===0x46&&b[3]===0x46&&b[8]===0x57&&b[9]===0x45&&b[10]===0x42&&b[11]===0x50)||
    (b[4]===0x66&&b[5]===0x74&&b[6]===0x79&&b[7]===0x70);
}
async function decrypt(bytes:Uint8Array<ArrayBuffer>):Promise<Uint8Array<ArrayBuffer>>{
  if(isImage(bytes))return bytes;
  if(bytes.byteLength<16||bytes.byteLength%16!==0)throw new Error('not an image');
  const encoder=new TextEncoder();
  aesKey??=crypto.subtle.importKey('raw',encoder.encode(KEY),{name:'AES-CBC'},false,['decrypt']);
  const plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-CBC',iv:encoder.encode(IV)},await aesKey,bytes));
  if(!isImage(plain))throw new Error('not an image');
  return plain;
}
async function shrink(bytes:Uint8Array<ArrayBuffer>){
  const bitmap=await createImageBitmap(new Blob([bytes]));
  try{
    const scale=Math.min(1,WIDTH/bitmap.width);
    const canvas=new OffscreenCanvas(Math.max(1,Math.round(bitmap.width*scale)),Math.max(1,Math.round(bitmap.height*scale)));
    const context=canvas.getContext('2d');if(!context)throw new Error('no canvas');
    context.imageSmoothingQuality='high';context.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return await canvas.convertToBlob({type:'image/webp',quality:.82});
  }finally{bitmap.close();}
}
function slot<T>(task:()=>Promise<T>):Promise<T>{
  return new Promise((resolve,reject)=>{
    const run=()=>{running++;task().then(resolve,reject).finally(()=>{running--;waiting.shift()?.();});};
    if(running<PARALLEL)run();else waiting.push(run);
  });
}
async function trim(cache:Cache){
  const keys=await cache.keys();
  for(const key of keys.slice(0,Math.max(0,keys.length-LIMIT)))await cache.delete(key);
}
async function build(url:string){
  const source=new URL(url);
  // Signature parameters change between visits; the file at a path does not.
  const key='/__thumb/'+encodeURIComponent(source.origin+source.pathname);
  const cache=await caches.open(STORE);
  const hit=await cache.match(key);
  if(hit)return URL.createObjectURL(await hit.blob());
  return slot(async()=>{
    const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw new Error('cover '+response.status);
    const blob=await shrink(await decrypt(new Uint8Array(await response.arrayBuffer())));
    cache.put(key,new Response(blob,{headers:{'Content-Type':blob.type}})).then(()=>{if(Math.random()<.03)return trim(cache);}).catch(()=>{});
    return URL.createObjectURL(blob);
  });
}
const supported=()=>typeof caches!=='undefined'&&typeof OffscreenCanvas!=='undefined'&&typeof createImageBitmap!=='undefined'&&!!globalThis.crypto?.subtle;

// Resolves to something an <img> can show: a local thumbnail, or the relay URL.
export function coverSource(url:string):Promise<string>{
  let pending=ready.get(url);
  if(!pending){
    pending=supported()?build(url).catch(()=>imageURL(url)):Promise.resolve(imageURL(url));
    ready.set(url,pending);
  }
  return pending;
}
