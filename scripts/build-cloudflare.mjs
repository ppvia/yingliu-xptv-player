import {build,transform} from 'esbuild';
import {createHash} from 'node:crypto';
import {mkdir,readFile,readdir,writeFile,copyFile,rm} from 'node:fs/promises';

const out='cloudflare-dist/public';
const hash=data=>createHash('sha256').update(data).digest('hex').slice(0,10);
const bundle=async options=>(await build({bundle:true,minify:true,write:false,platform:'browser',target:'es2022',legalComments:'none',...options})).outputFiles[0].contents;
// Empty the output folders file by file: a running `wrangler dev` watches the
// directories themselves, and Windows refuses to remove a watched directory.
await mkdir(out+'/assets',{recursive:true});
for(const dir of [out+'/assets',out])for(const entry of await readdir(dir,{withFileTypes:true}))if(entry.isFile())await rm(dir+'/'+entry.name,{force:true});

// Every file under /assets/ carries a content hash and is served as immutable.
// Extension Worker: Cheerio is a separate file fetched only by scripts that parse HTML.
const cheerio=await bundle({entryPoints:['runtime/cheerio-lib.js'],format:'iife'});
const cheerioURL=`/assets/cheerio-${hash(cheerio)}.js`;
await writeFile(out+cheerioURL,cheerio);
const worker=await bundle({entryPoints:['runtime/extension-worker-lazy.js'],format:'iife',define:{__CHEERIO_URL__:JSON.stringify(cheerioURL)}});
const workerURL=`/assets/extension-worker-${hash(worker)}.js`;
await writeFile(out+workerURL,worker);

// Page script: the HLS engine and the built-in source script are split out and loaded on demand.
const app=await build({entryPoints:{app:'cloudflare/entry.tsx'},bundle:true,minify:true,splitting:true,format:'esm',platform:'browser',target:'es2022',jsx:'automatic',legalComments:'none',
  outdir:out+'/assets',entryNames:'[name]-[hash]',chunkNames:'[name]-[hash]',metafile:true,
  define:{'process.env.NODE_ENV':'"production"',__EXT_WORKER__:JSON.stringify(workerURL)}});
const outputs=Object.entries(app.metafile.outputs).map(([file,info])=>({url:'/'+file.replaceAll('\\','/').replace(/^cloudflare-dist\/public\//,''),info}));
const entry=outputs.find(item=>item.info.entryPoint);
const preload=[entry.url,...entry.info.imports.filter(item=>item.kind==='import-statement').map(item=>'/'+item.path.replace(/^cloudflare-dist\/public\//,''))];

const css=(await transform(await readFile('app/player-ui.css','utf8'),{loader:'css',minify:true})).code.trim();
for(const file of ['favicon.svg','icon-192.png','icon-512.png','apple-touch-icon.png','og.png','manifest.webmanifest'])await copyFile('public/'+file,`${out}/${file}`);

// __TITLE__, __DESCRIPTION__, __URL__ and __ORIGIN__ are filled in per request by cloudflare/worker.ts.
// The markup inside #root is a static placeholder painted before any script runs.
const skeleton='<div class="movie"><div class="poster skeleton"></div><div class="skeleton line"></div><div class="skeleton line short"></div></div>'.repeat(12);
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>__TITLE__</title><meta name="description" content="__DESCRIPTION__">
<meta name="keywords" content="映流,短剧,短剧在线观看,免费短剧,野果短剧,黄果短剧,热门短剧,短剧全集">
<link rel="canonical" href="__URL__"><meta name="theme-color" content="#0e0f13">
<meta property="og:type" content="video.other"><meta property="og:site_name" content="映流短剧"><meta property="og:locale" content="zh_CN">
<meta property="og:title" content="__TITLE__"><meta property="og:description" content="__DESCRIPTION__"><meta property="og:url" content="__URL__">
<meta property="og:image" content="__ORIGIN__/og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="__TITLE__"><meta name="twitter:description" content="__DESCRIPTION__"><meta name="twitter:image" content="__ORIGIN__/og.png">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="/manifest.webmanifest">
<meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="映流"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"映流短剧","alternateName":"映流","url":"__ORIGIN__/","inLanguage":"zh-CN","potentialAction":{"@type":"SearchAction","target":"__ORIGIN__/?q={search_term_string}","query-input":"required name=search_term_string"}}</script>
<link rel="preconnect" href="https://www.yeguodj.com" crossorigin>
${preload.map(url=>`<link rel="modulepreload" href="${url}">`).join('')}
<style>${css}</style></head>
<body><div id="root"><div class="app"><header class="topbar"><div class="topbar-inner"><a class="brand" href="/"><span class="brand-mark"></span>映流</a><nav class="sources" aria-label="视频源"><a href="/">野果短剧</a><a href="/?s=huangguo">黄果短剧</a></nav></div></header><main class="page"><div class="catalog-head"><h1>__TITLE__</h1></div><div class="grid" aria-busy="true">${skeleton}</div></main></div></div>
<noscript>映流短剧需要启用 JavaScript 才能浏览和播放。</noscript>
<script type="module" src="${entry.url}"></script></body></html>`;
await writeFile(out+'/index.html',html);

// The service worker stores the shell and every hashed file; its version changes whenever any of them does.
const precache=['/',...new Set([...outputs.map(item=>item.url),workerURL,cheerioURL])];
const sw=(await readFile('cloudflare/sw.js','utf8')).replace('__VERSION__',hash(precache.join('|')+html)).replace('__PRECACHE__',JSON.stringify(precache));
await writeFile(out+'/sw.js',(await transform(sw,{minify:true})).code);

await build({entryPoints:['cloudflare/worker.ts'],bundle:true,minify:true,outfile:'cloudflare-dist/worker.js',platform:'browser',format:'esm',target:'es2022'});
console.log('Cloudflare Worker 与静态页面已构建：cloudflare-dist/');
for(const item of outputs)console.log(' ',item.url.padEnd(44),(item.info.bytes/1024).toFixed(1)+' KB');
console.log('  index.html (含内联 CSS)'.padEnd(46),(Buffer.byteLength(html)/1024).toFixed(1)+' KB');
