# 映流 · XPTV Web Player

映流是一个支持野果短剧与黄果短剧的网页播放器。提供首页推荐、分类、搜索、翻页、剧集分组、选集、多线路选择、HLS/MP4 播放、链接播放、原始地址复制和 JSON 配置。野果为默认视频源，黄果保留自维护扩展。

## 怎么用

首次打开会自动加载野果短剧，页面读取首页栏目和片单；也可在左侧切换黄果短剧。选择影片、剧集即可解析并播放。视频由浏览器直接请求解析得到的原始地址，HLS 清单、密钥和分片均不经过播放器的 `/api/media`。遇到失败可重新解析、切换线路或使用“链接播放”手动粘贴地址。需要会员或付费解锁的野果内容只显示权限提示，不绕过源站限制。

## 架构和支持边界

- `app/player-app.tsx`：React 页面和 HLS.js 播放器。黄果清单域名对浏览器跨域 `fetch`/XHR（同时带 `Origin`、`Sec-Fetch-Mode: cors`、`Sec-Fetch-Dest: empty`）一律返回同一份固定的假清单，无论请求哪一集；这三个头由浏览器强制附加，脚本无法去掉。播放器因此给 HLS.js 配置了自定义清单加载器：先用 `mode: "no-cors"` 请求同一地址（不带 `Origin`，源站返回真清单并进入浏览器 HTTP 缓存），再由 HLS.js 正常读取缓存副本；`lib/playlist.ts` 校验清单中的视频 ID 与请求一致，不一致时报错而不是静默播放错误内容。
- `lib/yeguodj-extension.ts`：内置野果扩展，通过 `/api/home/homePage` 读取栏目、`/api/home/recommendDetail` 读取分类、`/api/playlet/detail` 读取选集、`/api/search/result` 搜索，并校验 `/api/playlet/play` 的响应签名后用 AES-CBC 解出多线路 HLS 地址。
- `lib/extension-client.ts`：野果 JSON API 由浏览器直接请求，不经过 Cloudflare 中转；源站的 Nuxt 静态数据不允许跨域且会拦截 Worker，因此不作为运行时数据源。
- `runtime/extension-worker.js`：独立 Web Worker，提供 `$fetch`、axios 别名、Cheerio、CryptoJS、`argsify/jsonify`、`$cache`、`$config_str`、提示函数，以及五个 XPTV 入口。每次运行最多 60 秒，超时终止线程。
- `lib/player-api.ts`：Cloudflare 服务端抓取、扩展加载和封面中转；保留媒体代理接口用于兼容诊断，但播放器播放默认直连源站。黄果清单域名 `yd-hls.bnfuiu.cn` 会识别 Workers 子请求自带且无法移除的 `CF-Worker` 头并返回固定的假清单，因此 `/api/media` 对该域名不抓取，直接 302 到签名原始地址。
- `cloudflare/`：直接部署到用户 Cloudflare 账户的独立 SPA + Worker，不依赖 Sites 服务。
- `worker/index.ts`：Sites/Vinext 的同一业务接口入口。

黄果短剧使用维护版扩展仓库 <https://github.com/ppvia/huangguo-xptv-extension>，已适配新版 `/video/{id}/` 页面及 ECDH + AES-GCM 加密播放接口。野果短剧来自 <https://yeguodj.com/>。播放器的 `/api/image` 会保留图片 CDN 的签名参数并用站点使用的 AES-CBC 参数解密封面；视频由浏览器直接访问源站。黄果分类、搜索、剧集解析与封面解密使用 Worker 接口，野果 JSON API 则由浏览器直连。

兼容性不是“所有 JS 都能运行”：依赖 XPTV 原生 WebView 嗅探、专用插件、浏览器 Cookie 持久化和其他未实现宿主 API 的源可能失败；网盘源提供分享链接，不实现网盘登录、转存或解锁。小雅需公开 HTTPS 域名；本机/内网 IP 与自定义端口不走服务端请求。源站封禁、验证码、过期接口、加密封面、DRM 或浏览器不支持的视频编码不会由本项目自动解决。HLS 通过 .m3u8 URL 识别，无扩展名的 HLS 地址可能需要手动适配。

扩展配置和缓存仅存浏览器 sessionStorage，不上传配置到数据库。执行扩展会按其逻辑向源站发送请求。封面和扩展接口由 Worker 保护，媒体播放由浏览器直接连接源站。

## 本地构建

Node.js 22.13+：

```sh
npm ci
npm run build:cloudflare
npm run test:player
```

完整 Sites/Vinext 构建（Linux）：`npm run build`。

## 部署到自己的 Cloudflare

使用 Workers + Static Assets，页面和服务端接口一次部署。只有静态 Pages 托管无法完整承担扩展抓取和封面解密接口。

```sh
npx wrangler login
npm run build:cloudflare
npm run deploy:cloudflare
npx wrangler secret put PLAYER_ACCESS_KEY --config cloudflare/wrangler.jsonc
```

首次部署在未设置密码时返回 503，不会开放接口。最后一步通过 CLI 安全输入你自己的访问密码，不要写入仓库。打开 Wrangler 返回的 workers.dev 地址，用户名任意（如 player），密码为你设置的值。

如项目同名已存在，请先修改 `cloudflare/wrangler.jsonc` 的 `name`，避免覆盖其他项目。可在 Cloudflare Workers 设置中绑定自定义域名。网站默认有访问密码，接口请求同样需要登录；播放器不会把 Worker 作为匿名媒体代理。

Cloudflare 计费和媒体传输适用账户的实际套餐与服务条款。本项目未修改任何账户设置。构建成功不代表已部署；须以 Wrangler 或 Cloudflare 后台成功结果及实际播放为准。

## 校验

`npm run test:player` 校验实际扩展的隔离运行协议（合成输入）、宿主 API、HTML 解析、HLS URI 重写、内网 URL 拒绝、媒体 Range 转发、上游错误和跨站请求拒绝；另以合成数据回归野果的首页、分类、详情选集、签名 AES 解密、多线路和搜索。网络源是否可用需在部署环境逐个测试；本地测试不作可用性保证。

## 来源

扩展接口参考：https://github.com/Yswag/xptv-extensions

播放器库：https://github.com/video-dev/hls.js

公开播放测试流：https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8

不包含第三方影片文件，不复制或发布仓库中的扩展源码。请仅播放你有权访问的内容。
