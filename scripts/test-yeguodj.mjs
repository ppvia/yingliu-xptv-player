import {build} from 'esbuild';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import CryptoJS from 'crypto-js';
import {createCipheriv,createHash} from 'node:crypto';
import {mkdir} from 'node:fs/promises';

await mkdir('test-output',{recursive:true});
await build({entryPoints:['lib/player-api.ts'],bundle:true,platform:'node',format:'esm',outfile:'test-output/player-api.mjs'});
const {handlePlayerAPI}=await import('../test-output/player-api.mjs');
const response=await handlePlayerAPI(new Request('https://player.example.com/api/source?path=builtin:yeguodj'));
assert.equal(response.status,200);
const {code}=await response.json();
assert.ok(code.includes("apiPost('/api/playlet/play'"));

function encrypted(data){
  const json=JSON.stringify({data,status:1,msg:'ok'});
  const cipher=createCipheriv('aes-128-cbc','2acf7e91e9864673','1c29882d3ddfcfd6');
  const envelope={errcode:0,timestamp:1798128260,data:Buffer.concat([cipher.update(json,'utf8'),cipher.final()]).toString('base64')};
  const signed=Object.keys(envelope).sort().map(key=>`${key}=${envelope[key]}`).join('&')+'5589d41f92a597d016b037ac37db243d';
  envelope.sign=createHash('md5').update(createHash('sha256').update(signed).digest('hex')).digest('hex');
  return JSON.stringify(envelope);
}
const cover='https://pic.example.com/cover.jpg';
const item={video_id:5036,title:'测试剧',cover,play_count_text:'4.4W',badge:{text:'完结'},content_access_type:'free'};
const home={modules:{list:[{id:3,code:'rec-sweet-romance',title:'野果原创短剧',items:[item]}]}};
const listing={list:[item],total:20};
const detail={title:'测试剧',episodes:[{id:195266,sort:2,access:{can_play:true}},{id:195265,sort:1,access:{can_play:true}}]};
const playLines=[{name:'线路1',url:'https://media.example.com/one.m3u8'},{name:'线路2',url:'https://media.example.com/two.m3u8'}];
const sandbox={console,URL,URLSearchParams,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,setTimeout,clearTimeout,atob,btoa};
sandbox.createCryptoJS=()=>CryptoJS;
sandbox.argsify=value=>typeof value==='string'?JSON.parse(value||'{}'):(value??{});
sandbox.jsonify=value=>JSON.stringify(value);
sandbox.$fetch={
  post:async(url,data)=>{
    let result;
    if(url.endsWith('/api/home/homePage'))result=home;
    else if(url.endsWith('/api/home/recommendDetail')){assert.equal(data.module_id,'3');result=listing;}
    else if(url.endsWith('/api/playlet/detail'))result=detail;
    else if(url.endsWith('/api/playlet/play'))result={video_url:playLines[0].url,video_lines:playLines,access:{can_play:true}};
    else if(url.endsWith('/api/search/result'))result={list:[item],total:1};
    else throw new Error('Unexpected API '+url);
    return {data:encrypted(result)};
  },
};
sandbox.self=sandbox;vm.createContext(sandbox);
vm.runInContext(code+';globalThis.api={getConfig,getCards,getTracks,getPlayinfo,search};',sandbox,{timeout:10000});
async function call(name,args={}){return JSON.parse(await sandbox.api[name](JSON.stringify(args)));}
const config=await call('getConfig');
assert.equal(config.title,'野果短剧');assert.equal(config.tabs.length,2);assert.equal(config.tabs[1].ext.id,'3');
const homeCards=await call('getCards',{id:'home',page:1});assert.equal(homeCards.list.length,1);
const list=await call('getCards',{id:'3',page:1});assert.equal(list.list[0].vod_name,'测试剧');assert.equal(list.list[0].vod_pic,cover);
const tracks=await call('getTracks',{id:'5036'});assert.equal(tracks.list[0].tracks.length,2);assert.equal(tracks.list[0].tracks[0].ext.episode_id,'195265');
const play=await call('getPlayinfo',tracks.list[0].tracks[0].ext);assert.deepEqual(Array.from(play.urls),playLines.map(x=>x.url));
const search=await call('search',{text:'测试',page:1});assert.equal(search.total,1);assert.equal(search.list[0].vod_id,'5036');
console.log('PASS 野果内置扩展加载、首页、分类、详情选集、签名 AES 解密、多线路与搜索');
