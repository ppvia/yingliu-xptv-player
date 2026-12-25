'use client';
import {useEffect,useLayoutEffect,useRef,useState,type MouseEvent,type ReactNode} from 'react';
import {ArrowUpRight,Check,ChevronLeft,Copy,Film,History,Link2,LoaderCircle,Play,RefreshCw,Search,Share2,X} from 'lucide-react';
import {ExtensionClient,sources,safeHttp,type Source,type SourceConfig,type Card,type Track,type TrackGroup,type PlayInfo} from '@/lib/extension-client';
import {coverSource} from '@/lib/covers';
import {readCache,writeCache,readSetting,writeSetting,readHistory,findWatched,saveWatched,removeWatched,type Watched} from '@/lib/cache';

// How long a stored copy is shown without asking the source again. Older
// copies are still shown at once and replaced when the fresh answer arrives.
const LIST_FRESH=10*60*1000;
const TRACKS_FRESH=30*60*1000;
const SITE='映流';
const TAGLINE='热门短剧在线观看';

type Ext=Record<string,unknown>;
type Tab={name:string;ext?:Ext};
type HomeRoute={view:'home';source:string;cat:number;term:string};
type WatchRoute={view:'watch';source:string;id:string;name:string;ext?:Ext;ep:number};
type PlayRoute={view:'play';url:string};
type Route=HomeRoute|WatchRoute|PlayRoute;

const message=(e:unknown)=>e instanceof Error?e.message:String(e);
const sourceById=(id:string)=>sources.find(s=>s.id===id)||sources[0];
const useIsoLayoutEffect=typeof window==='undefined'?useEffect:useLayoutEffect;

function parseRoute(location:{pathname:string;search:string},boot=false):Route{
  const query=new URLSearchParams(location.search);
  const parts=location.pathname.split('/').filter(Boolean).map(part=>{try{return decodeURIComponent(part);}catch{return part;}});
  if(parts[0]==='watch'&&parts[1]&&parts[2]&&sources.some(s=>s.id===parts[1])){
    let ext:Ext|undefined;
    try{const parsed=JSON.parse(query.get('x')||'null');if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))ext=parsed as Ext;}catch{}
    const ep=parseInt(query.get('ep')||'',10);
    return {view:'watch',source:parts[1],id:parts[2],name:(query.get('n')||'').slice(0,80),ext,ep:ep>0?ep-1:-1};
  }
  if(parts[0]==='play'){const url=query.get('url')||'';if(safeHttp(url))return {view:'play',url};}
  // A bare "/" on a fresh visit reopens the source used last time.
  const remembered=boot&&!location.search?readSetting('source',sources[0].id):sources[0].id;
  return {view:'home',source:sourceById(query.get('s')||remembered).id,cat:Math.max(0,parseInt(query.get('c')||'0',10)||0),term:(query.get('q')||'').trim().slice(0,60)};
}
function hrefFor(route:Route){
  if(route.view==='play')return '/play?'+new URLSearchParams({url:route.url});
  const query=new URLSearchParams();
  if(route.view==='watch'){
    if(route.name)query.set('n',route.name);
    // Both built-in sources can reopen a drama from its id alone; other shapes travel in the link.
    if(route.ext&&JSON.stringify(route.ext)!==JSON.stringify({id:route.id})&&!(route.source==='yeguodj'&&String(route.ext.id)===route.id))query.set('x',JSON.stringify(route.ext));
    if(route.ep>=0)query.set('ep',String(route.ep+1));
    const text=query.toString();
    return `/watch/${encodeURIComponent(route.source)}/${encodeURIComponent(route.id)}${text?'?'+text:''}`;
  }
  if(route.source!==sources[0].id)query.set('s',route.source);
  if(route.cat)query.set('c',String(route.cat));
  if(route.term)query.set('q',route.term);
  const text=query.toString();return text?'/?'+text:'/';
}
const listKey=(source:string,ext:Ext|undefined,term:string,page:number)=>`list:${source}:${term?'q:'+term:'c:'+JSON.stringify(ext??null)}:${page}`;
const watchRouteFor=(source:string,card:Card,ep=-1):WatchRoute=>({view:'watch',source,id:String(card.vod_id),name:card.vod_name,ext:card.ext,ep});
const plainClick=(event:MouseEvent)=>!(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.button!==0);
const idle=(task:()=>void)=>{const w=window as Window&{requestIdleCallback?:(cb:()=>void,options?:{timeout:number})=>number};if(w.requestIdleCallback)w.requestIdleCallback(task,{timeout:2500});else setTimeout(task,800);};
const loadPlayer=()=>import('@/lib/hls-player');

function Poster({card,eager}:{card:{vod_name:string;vod_pic?:string};eager?:boolean}){
  // The loaded address is stored with the picture it belongs to, so a poster
  // reused for another drama never shows the previous cover.
  const [loaded,setLoaded]=useState({picture:'',src:'',failed:false});
  const box=useRef<HTMLDivElement>(null);
  const picture=card.vod_pic&&safeHttp(card.vod_pic)?card.vod_pic:'';
  const src=loaded.picture===picture?loaded.src:'';
  const failed=loaded.picture===picture&&loaded.failed;
  // Covers are fetched only when the poster is about to scroll into view.
  useEffect(()=>{
    if(!picture)return;
    let alive=true;const load=()=>{void coverSource(picture).then(url=>{if(alive)setLoaded({picture,src:url,failed:false});});};
    const el=box.current;
    if(eager||!el||typeof IntersectionObserver==='undefined'){load();return()=>{alive=false;};}
    const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();load();}},{rootMargin:'500px'});
    observer.observe(el);
    return()=>{alive=false;observer.disconnect();};
  },[picture,eager]);
  return <div className="poster" ref={box}>
    {src&&!failed?<img src={src} alt={card.vod_name} width={300} height={450} decoding="async" onError={()=>setLoaded({picture,src,failed:true})}/>:(!picture||failed)&&<Film className="poster-blank" size={36} strokeWidth={1}/>}
    <span className="poster-play"><Play size={30} fill="currentColor"/></span>
  </div>;
}

function Modal({title,note,onClose,children}:{title:string;note:string;onClose:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;if(el&&!el.open)el.showModal();},[]);
  return <dialog ref={ref} className="modal" onClose={onClose} onClick={event=>{if(event.target===ref.current)onClose();}}>
    <div className="modal-body">
      <button className="modal-close" aria-label="关闭" onClick={onClose}><X size={18}/></button>
      <h2>{title}</h2><p className="modal-note">{note}</p>
      {children}
    </div>
  </dialog>;
}

export default function PlayerApp(){
  const [route,setRoute]=useState<Route>(()=>typeof window==='undefined'?{view:'home',source:sources[0].id,cat:0,term:''}:parseRoute(window.location,true));
  // Catalog
  const [tabs,setTabs]=useState<Tab[]>([]);
  const [cards,setCards]=useState<Card[]>([]);
  const [pages,setPages]=useState(1);
  const [more,setMore]=useState(false);
  const [listState,setListState]=useState<'idle'|'loading'|'refreshing'|'more'>('loading');
  const [listError,setListError]=useState('');
  const [cardsSource,setCardsSource]=useState('');
  const [query,setQuery]=useState(route.view==='home'?route.term:'');
  const [history,setHistory]=useState<Watched[]>(()=>typeof window==='undefined'?[]:readHistory());
  // Watch page
  const [card,setCard]=useState<Card|null>(null);
  const [groups,setGroups]=useState<TrackGroup[]>([]);
  const [group,setGroup]=useState(0);
  const [episode,setEpisode]=useState(-1);
  const [playInfo,setPlayInfo]=useState<PlayInfo|null>(null);
  const [line,setLine]=useState(0);
  const [tracksLoading,setTracksLoading]=useState(false);
  const [resolving,setResolving]=useState(false);
  const [watchError,setWatchError]=useState('');
  const [playError,setPlayError]=useState('');
  const [videoState,setVideoState]=useState('');
  // Dialogs and feedback
  const [modal,setModal]=useState<'direct'|'url'|null>(null);
  const [directURL,setDirectURL]=useState('');
  const [modalError,setModalError]=useState('');
  const [toast,setToast]=useState('');

  const session=useRef<{id:string;client:ExtensionClient;ready:Promise<SourceConfig>}|null>(null);
  const routeRef=useRef(route);
  const listToken=useRef(0);
  const watchToken=useRef(0);
  const playToken=useRef(0);
  const homeKey=useRef('');
  const pagesRef=useRef(1);
  const homeScroll=useRef(0);
  const restoreScroll=useRef(false);
  const resumeAt=useRef(0);
  const savedAt=useRef(0);
  const hoverTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const toastTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const video=useRef<HTMLVideoElement>(null);
  const sentinel=useRef<HTMLDivElement>(null);

  const homeSource=sourceById(route.view==='home'?route.source:route.view==='watch'?route.source:readSetting('source',sources[0].id));
  const currentTracks=groups[group]?.tracks||[];
  const currentURL=route.view==='play'?route.url:playInfo?.urls[line]||'';
  const watching=route.view!=='home';
  // Latest values for callbacks that outlive a render (video events, timers).
  const live=useRef({card,groups,group,episode});
  // Declared first so every later effect in the same commit sees current values.
  useIsoLayoutEffect(()=>{routeRef.current=route;pagesRef.current=pages;live.current={card,groups,group,episode};});

  function notify(text:string){setToast(text);if(toastTimer.current)clearTimeout(toastTimer.current);toastTimer.current=setTimeout(()=>setToast(''),2200);}
  function navigate(next:Route,replace=false){
    if(routeRef.current.view==='home'&&next.view!=='home')homeScroll.current=window.scrollY;
    restoreScroll.current=false;
    const href=hrefFor(next);
    if(href!==window.location.pathname+window.location.search)window.history[replace?'replaceState':'pushState'](null,'',href);
    setRoute(next);
  }
  function goHome(patch:Partial<HomeRoute>={}){
    const base:HomeRoute=routeRef.current.view==='home'?routeRef.current:{view:'home',source:homeSource.id,cat:0,term:''};
    navigate({...base,...patch,view:'home'});
  }

  // ---- extension session -------------------------------------------------
  function ensure(source:Source){
    const current=session.current;
    if(current&&current.id===source.id&&!current.client.closed)return current;
    current?.client.stop();
    const client=new ExtensionClient(source.id);
    const ready=client.load(source.path,{}).then(config=>{
      writeCache('cfg:'+source.id,config);
      const now=routeRef.current;if(now.view==='home'&&now.source===source.id)setTabs(config.tabs||[]);
      return config;
    });
    const created={id:source.id,client,ready};
    ready.catch(()=>{if(session.current===created){client.stop();session.current=null;}});
    session.current=created;return created;
  }
  async function call<T>(source:Source,method:string,args:Ext){const current=ensure(source);await current.ready;return current.client.call<T>(method,args);}

  // ---- catalog -----------------------------------------------------------
  async function fetchPage(source:Source,ext:Ext|undefined,term:string,page:number){
    const result=await call<{list?:Card[]}>(source,term?'search':'getCards',term?{text:term,page}:{...ext,page});
    const list=Array.isArray(result.list)?result.list.filter(item=>item&&item.vod_name):[];
    if(list.length)writeCache(listKey(source.id,ext,term,page),list);
    return list;
  }
  async function loadHome(target:HomeRoute,force=false){
    const token=++listToken.current;const source=sourceById(target.source);
    setListError('');setCardsSource(source.id);
    let tabList=readCache<SourceConfig>('cfg:'+source.id)?.value?.tabs||[];
    setTabs(tabList);
    if(!target.term&&!tabList.length){
      setCards([]);setMore(false);setListState('loading');
      try{tabList=(await ensure(source).ready).tabs||[];}
      catch(e){if(token===listToken.current){setListError(message(e));setListState('idle');}return;}
      if(token!==listToken.current)return;
      if(!tabList.length){setListState('idle');return;}
    }
    const ext=target.term?undefined:tabList[Math.min(target.cat,tabList.length-1)]?.ext;
    const cached=force?null:readCache<Card[]>(listKey(source.id,ext,target.term,1));
    const stored=cached&&Array.isArray(cached.value)&&cached.value.length?cached:null;
    if(stored){
      setCards(stored.value);setPages(1);setMore(true);
      // Fresh enough: nothing to fetch. Start the source quietly so the next click is instant.
      if(stored.age<LIST_FRESH){setListState('idle');idle(()=>{if(token===listToken.current)ensure(source);});return;}
      setListState('refreshing');
    }else if(force&&cards.length)setListState('refreshing');
    else{setCards([]);setMore(false);setListState('loading');}
    try{
      const list=await fetchPage(source,ext,target.term,1);
      if(token!==listToken.current)return;
      // Sources report an outage as an empty list: never let that replace a stored page.
      if(!stored||(list.length&&pagesRef.current===1)){setCards(list);setPages(1);setMore(list.length>0);}
    }catch(e){if(token===listToken.current&&!stored)setListError(message(e));}
    finally{if(token===listToken.current)setListState('idle');}
  }
  async function loadMore(){
    const target=routeRef.current;if(target.view!=='home'||listState!=='idle'||!more)return;
    const token=listToken.current;const source=sourceById(target.source);const page=pages+1;
    const ext=target.term?undefined:tabs[Math.min(target.cat,tabs.length-1)]?.ext;
    setListState('more');
    try{
      const cached=readCache<Card[]>(listKey(source.id,ext,target.term,page));
      const list=cached&&cached.age<LIST_FRESH&&Array.isArray(cached.value)?cached.value:await fetchPage(source,ext,target.term,page);
      if(token!==listToken.current)return;
      const known=new Set(cards.map(item=>String(item.vod_id)));
      const fresh=list.filter(item=>!known.has(String(item.vod_id)));
      if(fresh.length){setCards([...cards,...fresh]);setPages(page);}else setMore(false);
    }catch(e){if(token===listToken.current){setMore(false);notify(message(e));}}
    finally{if(token===listToken.current)setListState('idle');}
  }
  function prefetchTracks(item:Card){
    const key=`tracks:${homeSource.id}:${item.vod_id}`;
    if(!item.ext||readCache(key))return;
    const source=homeSource;
    call<{list?:TrackGroup[]}>(source,'getTracks',item.ext).then(result=>{
      const list=(result.list||[]).filter(entry=>Array.isArray(entry.tracks));
      if(list.length)writeCache(key,list);
    }).catch(()=>{});
  }
  function openCard(item:Card,event?:MouseEvent){
    if(event){if(!plainClick(event))return;event.preventDefault();}
    writeCache(`card:${homeSource.id}:${item.vod_id}`,item);
    navigate(watchRouteFor(homeSource.id,item));
  }

  // ---- watch page --------------------------------------------------------
  async function playTrack(source:Source,item:Card,list:TrackGroup[],groupIndex:number,index:number,position=0){
    const track=list[groupIndex]?.tracks[index];if(!track)return;
    const token=++playToken.current;const page=watchToken.current;
    setGroup(groupIndex);setEpisode(index);setPlayInfo(null);setLine(0);setPlayError('');setVideoState('');
    resumeAt.current=position;
    const now=routeRef.current;
    if(now.view==='watch'&&now.ep!==index){
      const next={...now,ep:index};window.history.replaceState(null,'',hrefFor(next));routeRef.current=next;setRoute(next);
    }
    if(track.pan)return;
    setResolving(true);
    try{
      const result=await call<PlayInfo>(source,'getPlayinfo',track.ext||{});
      if(token!==playToken.current||page!==watchToken.current)return;
      if(!Array.isArray(result.urls)||!result.urls.length)throw new Error('未解析到播放地址。此源可能已失效或需要观看权限。');
      if(result.urls.some(url=>typeof url!=='string'||!safeHttp(url)))throw new Error('源返回非 HTTP 播放地址，网页版暂不支持此协议。');
      setPlayInfo(result);
      saveWatched({source:source.id,id:String(item.vod_id),name:item.vod_name,pic:item.vod_pic,ext:item.ext,group:groupIndex,episode:index,episodeName:track.name,total:list[groupIndex].tracks.length,position,duration:0});
    }catch(e){if(token===playToken.current&&page===watchToken.current)setPlayError(message(e));}
    finally{if(token===playToken.current&&page===watchToken.current)setResolving(false);}
  }
  async function openWatch(target:WatchRoute){
    const token=++watchToken.current;playToken.current++;
    const source=sourceById(target.source);
    const watched=findWatched(target.source,target.id);
    const stored=readCache<Card>(`card:${target.source}:${target.id}`)?.value;
    let item:Card=stored&&stored.vod_name?stored:{vod_id:target.id,vod_name:target.name||watched?.name||'',vod_pic:watched?.pic,
      ext:target.ext||watched?.ext||{id:target.id}};
    setCard(item);setGroups([]);setGroup(0);setEpisode(-1);setPlayInfo(null);setLine(0);setPlayError('');setWatchError('');setResolving(false);setVideoState('');
    void loadPlayer().catch(()=>{});
    // Resume the last episode, or start with the one named in the link.
    const want=target.ep>=0?{group:0,episode:target.ep,position:watched&&watched.group===0&&watched.episode===target.ep?watched.position:0}
      :watched?{group:watched.group,episode:watched.episode,position:watched.position}:{group:0,episode:0,position:0};
    let started=false;
    const begin=(list:TrackGroup[])=>{
      if(!item.vod_name&&list[0]?.title){item={...item,vod_name:list[0].title};setCard(item);}
      if(started)return;
      const groupIndex=Math.min(want.group,list.length-1);const tracks=list[groupIndex]?.tracks||[];if(!tracks.length)return;
      started=true;const index=Math.min(Math.max(want.episode,0),tracks.length-1);
      void playTrack(source,item,list,groupIndex,index,index===want.episode?want.position:0);
    };
    const key=`tracks:${target.source}:${target.id}`;
    const cached=readCache<TrackGroup[]>(key);
    const stale=cached&&Array.isArray(cached.value)&&cached.value.length?cached:null;
    if(stale){setGroups(stale.value);setTracksLoading(false);begin(stale.value);if(stale.age<TRACKS_FRESH)return;}
    else setTracksLoading(true);
    try{
      const result=await call<{list?:TrackGroup[]}>(source,'getTracks',item.ext||{});
      if(token!==watchToken.current)return;
      const list=(result.list||[]).filter(entry=>Array.isArray(entry.tracks));
      if(list.some(entry=>entry.tracks.length)){writeCache(key,list);setGroups(list);begin(list);}
      else if(!stale)setWatchError('没有获取到剧集，源站结构可能已变化。');
    }catch(e){if(token===watchToken.current&&!stale)setWatchError(message(e));}
    finally{if(token===watchToken.current)setTracksLoading(false);}
  }
  function pickEpisode(index:number,groupIndex=group){
    if(!card||route.view!=='watch')return;
    void playTrack(sourceById(route.source),card,groups,groupIndex,index,0);
  }
  async function share(){
    if(route.view!=='watch'||!card)return;
    const url=window.location.origin+hrefFor({...route,name:card.vod_name,ext:card.ext});
    const title=`${card.vod_name}${episode>=0?` ${currentTracks[episode]?.name||''}`:''} - ${SITE}`;
    try{
      if(navigator.share&&matchMedia('(pointer:coarse)').matches){await navigator.share({title,text:`我在${SITE}看《${card.vod_name}》，免费在线看全集`,url});return;}
      await navigator.clipboard.writeText(`《${card.vod_name}》免费在线看全集 ${url}`);notify('分享链接已复制');
    }catch(e){if((e as Error).name!=='AbortError')notify('复制失败，请手动复制地址栏链接');}
  }
  function playDirect(){
    const url=directURL.trim();
    if(!safeHttp(url)){setModalError('请填写完整的 HTTP/HTTPS 媒体地址');return;}
    setModal(null);navigate({view:'play',url});
  }
  async function copyURL(){try{await navigator.clipboard.writeText(currentURL);notify('播放地址已复制');}catch{setModalError('复制失败，请手动选中地址复制。');}}

  // ---- effects -----------------------------------------------------------
  useEffect(()=>{
    try{window.history.scrollRestoration='manual';}catch{}
    const initial=routeRef.current;const href=hrefFor(initial);
    if(initial.view==='home'&&href!==window.location.pathname+window.location.search)window.history.replaceState(null,'',href);
    const onPop=()=>{restoreScroll.current=true;setRoute(parseRoute(window.location));};
    window.addEventListener('popstate',onPop);
    return()=>{window.removeEventListener('popstate',onPop);session.current?.client.stop();};
  },[]);

  const homeDeps=route.view==='home'?`${route.source}|${route.cat}|${route.term}`:'';
  useIsoLayoutEffect(()=>{
    if(route.view!=='home')return;
    setQuery(route.term);writeSetting('source',route.source);setHistory(readHistory());
    if(homeKey.current===homeDeps&&cards.length){
      if(restoreScroll.current){const top=homeScroll.current;requestAnimationFrame(()=>window.scrollTo(0,top));}
      return;
    }
    homeKey.current=homeDeps;window.scrollTo(0,0);
    void loadHome(route);
  },[route.view,homeDeps]);

  const watchDeps=route.view==='watch'?`${route.source}|${route.id}`:route.view==='play'?route.url:'';
  useIsoLayoutEffect(()=>{
    if(route.view==='home'){watchToken.current++;playToken.current++;setPlayInfo(null);return;}
    window.scrollTo(0,0);
    if(route.view==='watch'){void openWatch(route);return;}
    watchToken.current++;playToken.current++;resumeAt.current=0;
    setCard({vod_id:'direct',vod_name:'链接播放'});setGroups([]);setEpisode(-1);setPlayInfo(null);setPlayError('');setWatchError('');setTracksLoading(false);setResolving(false);
  },[route.view,watchDeps]);

  useEffect(()=>{
    const el=video.current;if(!currentURL||!el)return;
    let cancelled=false;let detach:(()=>void)|null=null;
    setPlayError('');setVideoState('正在加载视频');
    const started=()=>setVideoState('正在播放');
    const ready=()=>{
      const position=resumeAt.current;resumeAt.current=0;
      if(position>5&&Number.isFinite(el.duration)&&position<el.duration-8)el.currentTime=position;
      setVideoState('已就绪');el.play().catch(()=>setVideoState('点击播放按钮开始'));
    };
    const failed=()=>{if(cancelled)return;setVideoState('播放失败');setPlayError('浏览器无法播放此地址。请尝试其他线路或重新解析；源站失效和不支持的编码也会导致失败。');};
    const progress=()=>{
      const now=routeRef.current;const state=live.current;
      if(now.view!=='watch'||!state.card||state.episode<0||Date.now()-savedAt.current<4000)return;
      savedAt.current=Date.now();
      const tracks=state.groups[state.group]?.tracks||[];
      saveWatched({source:now.source,id:now.id,name:state.card.vod_name,pic:state.card.vod_pic,ext:state.card.ext,group:state.group,episode:state.episode,episodeName:tracks[state.episode]?.name,total:tracks.length,position:el.currentTime,duration:Number.isFinite(el.duration)?el.duration:0});
    };
    el.addEventListener('playing',started);el.addEventListener('canplay',ready,{once:true});el.addEventListener('error',failed);el.addEventListener('timeupdate',progress);
    const primed=routeRef.current.view==='watch'&&(routeRef.current as WatchRoute).source==='huangguo';
    loadPlayer().then(player=>{
      if(cancelled)return;
      detach=player.attachMedia(el,currentURL,{primed,onError:text=>{setPlayError(text);setVideoState('播放失败');}});
      if(!detach)failed();
    }).catch(()=>{if(!cancelled){setVideoState('播放失败');setPlayError('播放组件加载失败，请刷新页面后重试。');}});
    return()=>{
      cancelled=true;detach?.();
      el.removeEventListener('playing',started);el.removeEventListener('canplay',ready);el.removeEventListener('error',failed);el.removeEventListener('timeupdate',progress);
      el.pause();el.removeAttribute('src');el.load();
    };
  },[currentURL]);

  // Load the next page when the end of the grid scrolls into view.
  useEffect(()=>{
    const el=sentinel.current;if(!el||watching||!more||listState!=='idle'||typeof IntersectionObserver==='undefined')return;
    const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))void loadMore();},{rootMargin:'600px'});
    observer.observe(el);return()=>observer.disconnect();
  });

  const tabName=tabs[Math.min(route.view==='home'?route.cat:0,Math.max(0,tabs.length-1))]?.name||'';
  const episodeName=episode>=0?currentTracks[episode]?.name||`第 ${episode+1} 集`:'';
  useEffect(()=>{
    document.title=route.view==='home'?(route.term?`“${route.term}”搜索结果 - ${SITE}短剧`:`${SITE} - ${homeSource.name}${TAGLINE}`)
      :route.view==='play'?`链接播放 - ${SITE}`
      :card?.vod_name?`《${card.vod_name}》${episodeName}在线观看 - ${SITE}短剧`:`${SITE}短剧`;
  },[route,card?.vod_name,episodeName,homeSource.name]);

  // ---- render ------------------------------------------------------------
  const pan=currentTracks[episode]?.pan;
  const loadingFirst=listState==='loading';
  const continueList=route.view==='home'&&!route.term?history.slice(0,12):[];
  const hoverProps=(item:Card)=>({
    onPointerEnter:()=>{if(hoverTimer.current)clearTimeout(hoverTimer.current);hoverTimer.current=setTimeout(()=>prefetchTracks(item),180);},
    onPointerLeave:()=>{if(hoverTimer.current)clearTimeout(hoverTimer.current);},
  });

  return <div className="app">
    <header className="topbar"><div className="topbar-inner">
      <a className="brand" href={hrefFor({view:'home',source:homeSource.id,cat:0,term:''})} aria-label={`${SITE}首页`} onClick={event=>{if(!plainClick(event))return;event.preventDefault();goHome({cat:0,term:''});}}>
        <span className="brand-mark"><Play size={17} fill="currentColor"/></span>{SITE}
      </a>
      <form className="search" role="search" onSubmit={event=>{event.preventDefault();goHome({cat:0,term:query.trim().slice(0,60)});}}>
        <Search size={17} aria-hidden="true"/>
        <input type="search" enterKeyHint="search" aria-label="搜索短剧" value={query} onChange={event=>setQuery(event.target.value)} placeholder={`在${homeSource.name}中搜索剧名`}/>
        {query&&<button type="button" className="search-clear" aria-label="清除搜索" onClick={()=>{setQuery('');if(route.view==='home'&&route.term)goHome({cat:0,term:''});}}><X size={16}/></button>}
      </form>
      <nav className="sources" aria-label="视频源">
        {sources.map(item=><button key={item.id} className={homeSource.id===item.id?'active':''} aria-current={homeSource.id===item.id?'true':undefined} onClick={()=>navigate({view:'home',source:item.id,cat:0,term:''})}>{item.name}</button>)}
      </nav>
      <button className="icon-button" aria-label="粘贴链接播放" title="粘贴链接播放" onClick={()=>{setModalError('');setModal('direct');}}><Link2 size={18}/></button>
    </div></header>

    {!watching&&<main className="page">
      {continueList.length>0&&<section className="continue" aria-label="继续观看">
        <h2 className="row-title"><History size={16}/>继续观看</h2>
        <div className="continue-row">
          {continueList.map(item=>{
            const target:WatchRoute={view:'watch',source:item.source,id:item.id,name:item.name,ext:item.ext,ep:-1};
            const percent=item.duration>0?Math.min(100,Math.round(item.position/item.duration*100)):0;
            return <div className="continue-item" key={item.source+':'+item.id}>
              <a href={hrefFor(target)} onClick={event=>{if(!plainClick(event))return;event.preventDefault();navigate(target);}}>
                <Poster card={{vod_name:item.name,vod_pic:item.pic}}/>
                <span className="continue-bar"><i style={{width:percent+'%'}}/></span>
                <strong title={item.name}>{item.name}</strong>
                <small>看到{item.episodeName||`第 ${item.episode+1} 集`}{item.total?` · 共 ${item.total} 集`:''}</small>
              </a>
              <button className="continue-remove" aria-label={`移除《${item.name}》的观看记录`} onClick={()=>{removeWatched(item.source,item.id);setHistory(readHistory());}}><X size={14}/></button>
            </div>;
          })}
        </div>
      </section>}

      <div className="catalog-head">
        <h1>{route.view==='home'&&route.term?`“${route.term}”的搜索结果`:`${homeSource.name}${tabName?' · '+tabName:''}`}</h1>
        <button className="ghost-button" disabled={listState!=='idle'} onClick={()=>{if(route.view==='home')void loadHome(route,true);}}><RefreshCw size={15} className={listState==='idle'?'':'spin'}/>{listState==='refreshing'?'更新中':'刷新'}</button>
      </div>
      {tabs.length>0&&route.view==='home'&&<div className="chips" role="tablist" aria-label="分类">
        {tabs.map((tab,index)=><button role="tab" key={index} aria-selected={route.cat===index&&!route.term} className={route.cat===index&&!route.term?'active':''} onClick={()=>navigate({view:'home',source:route.source,cat:index,term:''},!route.term)}>{tab.name}</button>)}
      </div>}
      {listError&&<div className="notice" role="alert">{listError}<button className="ghost-button" onClick={()=>{if(route.view==='home')void loadHome(route,true);}}>重试</button></div>}
      {loadingFirst?<div className="grid" aria-busy="true">{Array.from({length:12},(_,index)=><div className="movie" key={index}><div className="poster skeleton"/><div className="skeleton line"/><div className="skeleton line short"/></div>)}</div>
        :cards.length?<div className="grid">
          {cards.map((item,index)=><a className="movie" key={item.vod_id+'-'+index} href={hrefFor(watchRouteFor(homeSource.id,item))} onClick={event=>openCard(item,event)} {...hoverProps(item)}>
            <Poster card={item} eager={index<8}/>
            <h3 title={item.vod_name}>{item.vod_name}</h3>
            <p>{item.vod_remarks||item.vod_duration||'点击观看'}</p>
          </a>)}
        </div>
        :!listError&&<div className="empty"><Film size={30} strokeWidth={1.2}/><strong>{route.view==='home'&&route.term?'没有找到匹配的短剧':'这里暂时没有内容'}</strong><p>换个关键词、分类或视频源试试。</p></div>}
      <div ref={sentinel} className="list-foot">
        {listState==='more'?<span><LoaderCircle size={16} className="spin"/>正在加载更多</span>
          :more&&cards.length>0&&!loadingFirst?<button className="ghost-button" onClick={()=>void loadMore()}>加载更多</button>
          :cards.length>0&&!loadingFirst?<span>已经到底了</span>:null}
      </div>
    </main>}

    {watching&&<main className="page watch-page">
      <button className="back" onClick={()=>{if(window.history.length>1&&homeKey.current)window.history.back();else goHome();}}><ChevronLeft size={18}/>返回片库</button>
      <div className="watch">
        <section className="screen" aria-label="播放器">
          <video ref={video} controls playsInline preload="metadata" hidden={!currentURL}
            onEnded={()=>{if(episode>=0&&episode<currentTracks.length-1)pickEpisode(episode+1);}}/>
          {!currentURL&&<div className="screen-state">
            {resolving||tracksLoading?<><LoaderCircle size={30} className="spin"/><p>{tracksLoading?'正在获取剧集…':'正在解析播放地址…'}</p></>
              :playError||watchError?<><p className="screen-error">{playError||watchError}</p>{episode>=0&&<button className="primary-button" onClick={()=>pickEpisode(episode)}>重新解析</button>}</>
              :pan?<><p>这是网盘分享资源，需要在对应网盘中打开。</p>{safeHttp(pan)&&<a className="primary-button" href={pan} target="_blank" rel="noreferrer">打开网盘分享<ArrowUpRight size={15}/></a>}</>
              :<p>选择一集开始观看</p>}
          </div>}
        </section>
        <aside className="episodes" aria-label="选集">
          <div className="episodes-head"><strong>选集</strong><span>{currentTracks.length?`共 ${currentTracks.length} 集`:''}</span></div>
          {groups.length>1&&<select aria-label="剧集分组" value={group} onChange={event=>{playToken.current++;setGroup(Number(event.target.value));setEpisode(-1);setPlayInfo(null);setResolving(false);}}>
            {groups.map((item,index)=><option key={index} value={index}>{item.title||`分组 ${index+1}`}</option>)}
          </select>}
          {currentTracks.length?<div className="episode-grid">
            {currentTracks.map((track:Track,index)=><button key={index} className={episode===index?'active':''} aria-current={episode===index?'true':undefined} onClick={()=>pickEpisode(index)}>{track.name||`第 ${index+1} 集`}</button>)}
          </div>:<p className="episodes-empty">{tracksLoading?'正在获取剧集…':route.view==='play'?'链接播放没有选集。':'暂无剧集。'}</p>}
        </aside>
      </div>
      <div className="watch-info">
        <div className="watch-title"><h1>{card?.vod_name||'正在加载…'}</h1><p>{[episodeName,currentURL?videoState:resolving?'正在解析':''].filter(Boolean).join(' · ')||' '}</p></div>
        <div className="watch-actions">
          {playInfo&&playInfo.urls.length>1&&<select aria-label="播放线路" value={line} onChange={event=>{resumeAt.current=video.current?.currentTime||0;setLine(Number(event.target.value));}}>
            {playInfo.urls.map((_,index)=><option key={index} value={index}>线路 {index+1}</option>)}
          </select>}
          {route.view==='watch'&&<button className="primary-button" onClick={()=>void share()}><Share2 size={15}/>分享</button>}
          {currentURL&&<button className="ghost-button" onClick={()=>{setModalError('');setModal('url');}}><Link2 size={15}/>播放地址</button>}
        </div>
      </div>
      {currentURL&&playError&&<div className="notice" role="alert">{playError}{episode>=0&&<button className="ghost-button" onClick={()=>pickEpisode(episode)}>重新解析</button>}</div>}
      {cards.length>0&&route.view==='watch'&&route.source===cardsSource&&<section className="more">
        <h2 className="row-title">更多短剧</h2>
        <div className="grid">
          {cards.filter(item=>String(item.vod_id)!==route.id).slice(0,12).map((item,index)=><a className="movie" key={item.vod_id+'-'+index} href={hrefFor(watchRouteFor(homeSource.id,item))} onClick={event=>openCard(item,event)}>
            <Poster card={item}/><h3 title={item.vod_name}>{item.vod_name}</h3><p>{item.vod_remarks||item.vod_duration||'点击观看'}</p>
          </a>)}
        </div>
      </section>}
    </main>}

    <footer className="footer"><span>{SITE} · 免费短剧在线观看</span><span>内容来自对应视频源，本站不存储任何视频文件</span></footer>

    {modal==='direct'&&<Modal title="链接播放" note="粘贴你可以访问的 HLS（m3u8）或 MP4 媒体地址，浏览器会直接请求它。" onClose={()=>setModal(null)}>
      <form onSubmit={event=>{event.preventDefault();playDirect();}}>
        <input className="field" aria-label="媒体地址" autoFocus value={directURL} onChange={event=>setDirectURL(event.target.value)} placeholder="https://…/video.m3u8"/>
        {modalError&&<p className="modal-error" role="alert">{modalError}</p>}
        <div className="modal-actions"><button className="primary-button"><Play size={15}/>开始播放</button></div>
      </form>
    </Modal>}
    {modal==='url'&&<Modal title="播放地址" note="这是视频源解析得到的原始地址，通常有时效限制。" onClose={()=>setModal(null)}>
      <p className="raw-url">{currentURL}</p>
      {modalError&&<p className="modal-error" role="alert">{modalError}</p>}
      <div className="modal-actions">
        <button className="ghost-button" onClick={()=>void copyURL()}><Copy size={15}/>复制地址</button>
        <a className="primary-button" href={currentURL} target="_blank" rel="noreferrer">打开原始地址<ArrowUpRight size={15}/></a>
      </div>
    </Modal>}
    {toast&&<div className="toast" role="status"><Check size={15}/>{toast}</div>}
  </div>;
}
