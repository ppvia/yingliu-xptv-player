// Loaded on demand: the catalog never needs the HLS engine, so it stays out of
// the first-load bundle and is fetched when a drama is opened.
import Hls,{type LoaderCallbacks,type LoaderConfiguration,type LoaderContext,type PlaylistLoaderConstructor,type PlaylistLoaderContext} from 'hls.js';
import {decoyPlaylist} from './playlist';

// The Huangguo playlist CDN answers every browser CORS request from a foreign
// origin (Origin + Sec-Fetch-Mode: cors + Sec-Fetch-Dest: empty, all forced by
// the browser) with one fixed decoy playlist, whatever episode was requested.
// A no-cors request carries none of those headers and receives the real
// playlist, which the browser stores in its HTTP cache (max-age=300); the
// regular load that follows is served from that cached copy. A decoy that
// still gets through is reported as an error instead of being played.
class PrimedPlaylistLoader extends Hls.DefaultConfig.loader {
  private stopped=false;
  load(context:PlaylistLoaderContext,config:LoaderConfiguration,callbacks:LoaderCallbacks<PlaylistLoaderContext>){
    const guarded:LoaderCallbacks<PlaylistLoaderContext>={...callbacks,onSuccess:(response,stats,ctx,networkDetails)=>{
      if(typeof response.data==='string'&&decoyPlaylist(ctx.url,response.data))callbacks.onError({code:0,text:'源站防盗链返回了其他视频的清单'},ctx,networkDetails,stats);
      else callbacks.onSuccess(response,stats,ctx,networkDetails);
    }};
    fetch(context.url,{mode:'no-cors',credentials:'omit'}).catch(()=>{}).then(()=>{if(!this.stopped)super.load(context,config,guarded as LoaderCallbacks<LoaderContext>);});
  }
  abort(){this.stopped=true;super.abort();}
  destroy(){this.stopped=true;super.destroy();}
}

export type AttachOptions={primed?:boolean;onError:(message:string)=>void};

// Returns a cleanup function, or null when this browser cannot play the URL.
export function attachMedia(el:HTMLVideoElement,src:string,options:AttachOptions):(()=>void)|null{
  const hlsURL=/\.m3u8(?:[?#]|$)/i.test(src);
  if(hlsURL&&Hls.isSupported()){
    let mediaRetries=0;
    const hls=new Hls({maxBufferLength:30,backBufferLength:30,enableWorker:true,
      ...(options.primed?{pLoader:PrimedPlaylistLoader as unknown as PlaylistLoaderConstructor}:{}),
      // Fetch manifests, keys and segments directly from the source CDN.
      // Its wildcard CORS response requires requests without credentials.
      xhrSetup:(xhr)=>{xhr.withCredentials=false;},
      fetchSetup:(context,init)=>new Request(context.url,{...init,credentials:'omit'}),
    });
    hls.on(Hls.Events.ERROR,(_,data)=>{
      if(!data.fatal)return;
      if(data.type===Hls.ErrorTypes.MEDIA_ERROR&&mediaRetries++<1){hls.recoverMediaError();return;}
      const reason=data.response?.text?`：${data.response.text}`:'';
      options.onError(`HLS 加载失败（${data.details}${reason}）。可重新解析或切换线路后重试。`);
      hls.destroy();
    });
    hls.loadSource(src);hls.attachMedia(el);
    return ()=>hls.destroy();
  }
  if(!hlsURL||el.canPlayType('application/vnd.apple.mpegurl')){el.src=src;return ()=>{};}
  return null;
}
