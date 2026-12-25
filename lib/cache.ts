// Browser-side data cache. Lists, tabs and episode lists are kept in
// localStorage so the next visit paints from disk first and refreshes in the
// background. Signed play URLs are never stored here: they expire quickly.
const PREFIX='yl1:';
const MAX_ENTRIES=160;
type Entry<T>={t:number;v:T};
export type Cached<T>={value:T;age:number};

function storage():Storage|null{try{return typeof localStorage==='undefined'?null:localStorage;}catch{return null;}}

export function readCache<T>(key:string):Cached<T>|null{
  const s=storage();if(!s)return null;
  try{
    const raw=s.getItem(PREFIX+key);if(!raw)return null;
    const entry=JSON.parse(raw) as Entry<T>;
    if(!entry||typeof entry.t!=='number')return null;
    return {value:entry.v,age:Math.max(0,Date.now()-entry.t)};
  }catch{return null;}
}

// Oldest entries go first. History and settings are never evicted.
function evict(s:Storage,keep:number){
  const entries:{key:string;t:number}[]=[];
  for(let i=0;i<s.length;i++){
    const key=s.key(i);if(!key||!key.startsWith(PREFIX)||key.startsWith(PREFIX+'keep:'))continue;
    let t=0;try{t=Number((JSON.parse(s.getItem(key)||'{}') as Entry<unknown>).t)||0;}catch{}
    entries.push({key,t});
  }
  entries.sort((a,b)=>a.t-b.t);
  for(const entry of entries.slice(0,Math.max(0,entries.length-keep)))s.removeItem(entry.key);
}

export function writeCache<T>(key:string,value:T){
  const s=storage();if(!s)return;
  const raw=JSON.stringify({t:Date.now(),v:value} satisfies Entry<T>);
  try{s.setItem(PREFIX+key,raw);if(s.length>MAX_ENTRIES+40)evict(s,MAX_ENTRIES);}
  catch{try{evict(s,Math.floor(MAX_ENTRIES/3));s.setItem(PREFIX+key,raw);}catch{}}
}

export function dropCache(prefix:string){
  const s=storage();if(!s)return;
  const doomed:string[]=[];
  for(let i=0;i<s.length;i++){const key=s.key(i);if(key&&key.startsWith(PREFIX+prefix))doomed.push(key);}
  for(const key of doomed)s.removeItem(key);
}

// Small values that must outlive cache eviction (last source, watch history).
export function readSetting<T>(key:string,fallback:T):T{return readCache<T>('keep:'+key)?.value??fallback;}
export function writeSetting<T>(key:string,value:T){writeCache('keep:'+key,value);}

export type Watched={
  source:string;id:string;name:string;pic?:string;ext?:Record<string,unknown>;
  group:number;episode:number;episodeName?:string;total?:number;
  position:number;duration:number;at:number;
};
const HISTORY_LIMIT=24;
export function readHistory():Watched[]{const list=readSetting<Watched[]>('history',[]);return Array.isArray(list)?list:[];}
export function findWatched(source:string,id:string){return readHistory().find(item=>item.source===source&&item.id===id)||null;}
export function saveWatched(entry:Omit<Watched,'at'>){
  const rest=readHistory().filter(item=>!(item.source===entry.source&&item.id===entry.id));
  writeSetting('history',[{...entry,at:Date.now()},...rest].slice(0,HISTORY_LIMIT));
}
export function removeWatched(source:string,id:string){
  writeSetting('history',readHistory().filter(item=>!(item.source===source&&item.id===id)));
}
