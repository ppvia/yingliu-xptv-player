// Source text evaluated inside the browser's isolated XPTV Worker.
// Keep this as text: the Worker supplies $fetch, createCryptoJS, argsify and jsonify.
export default String.raw`// 野果短剧 yeguodj.com - signed AES-CBC API, browser direct connection
const SITE = 'https://yeguodj.com'
const API = 'https://www.yeguodj.com/api.php'
const Crypto = createCryptoJS()
const AES_KEY = '2acf7e91e9864673'
const AES_IV = '1c29882d3ddfcfd6'
const SIGN_KEY = '5589d41f92a597d016b037ac37db243d'
const OAUTH_ID = '7d05538c4b8a5e74e82f93c0dab0163c'
const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
    Accept: 'application/json,text/plain,*/*',
    'Accept-Language': 'zh-CN,zh;q=0.9',
    Referer: SITE + '/',
}
const COMMON = {
    bundleId: 'com.pwa.mater',
    version: '1.3.2',
    oauth_type: 'web',
    language: 'zh',
    via: 'pwa',
    oauth_id: OAUTH_ID,
    token: '',
    trace_id: OAUTH_ID,
}

function card(item) {
    if (!item || !item.video_id || !item.title) return null
    const remarks = [
        item.play_count_text ? item.play_count_text + '播放' : '',
        item.badge && item.badge.text ? item.badge.text : '',
        item.content_access_type === 'vip' ? 'VIP' : item.content_access_type === 'coin' ? '金币' : '',
    ].filter(Boolean).join(' · ')
    return {
        vod_id: String(item.video_id),
        vod_name: String(item.title),
        vod_pic: item.cover || item.cover_img || '',
        vod_remarks: remarks || '点击查看剧集',
        ext: { id: String(item.video_id), latest_episode_id: item.latest_episode_id || 0 },
    }
}

function cards(items) {
    const output = []
    const seen = new Set()
    for (const item of items || []) {
        const mapped = card(item)
        if (!mapped || seen.has(mapped.vod_id)) continue
        seen.add(mapped.vod_id)
        output.push(mapped)
    }
    return output
}

function signature(response) {
    const signed = Object.keys(response)
        .filter((key) => !['sign', '_ver'].includes(key) && response[key] !== undefined && response[key] !== null)
        .sort()
        .map((key) => key + '=' + (key === 'data' ? String(response[key]).replace(/ /g, '+') : response[key]))
        .join('&') + SIGN_KEY
    return Crypto.MD5(Crypto.SHA256(signed).toString()).toString()
}

function decryptResponse(response) {
    if (!response || typeof response !== 'object') throw new Error('野果接口返回为空')
    if (response.sign && signature(response) !== response.sign) throw new Error('野果接口签名校验失败')
    if (response.data && typeof response.data === 'object') return response.data
    if (!response.data) throw new Error(response.msg || '野果接口没有返回数据')
    const plaintext = Crypto.AES.decrypt(String(response.data).replace(/ /g, '+'), Crypto.enc.Utf8.parse(AES_KEY), {
        iv: Crypto.enc.Utf8.parse(AES_IV),
        mode: Crypto.mode.CBC,
        padding: Crypto.pad.Pkcs7,
    }).toString(Crypto.enc.Utf8)
    if (!plaintext) throw new Error('野果播放数据解密失败')
    const decoded = JSON.parse(plaintext)
    if (decoded.status !== 1) throw new Error(decoded.msg || '野果接口返回错误')
    return decoded.data
}

async function apiPost(path, data) {
    const response = await $fetch.post(API + path, Object.assign({}, COMMON, data), {
        headers: Object.assign({}, HEADERS, {
            'Content-Type': 'application/x-www-form-urlencoded',
            Origin: SITE,
        }),
    })
    return decryptResponse(JSON.parse(response.data))
}

// getConfig and the home list both read the home page; share one request.
let homeRequest = null
let homeTime = 0
async function homeData() {
    if (!homeRequest || Date.now() - homeTime > 120000) {
        homeTime = Date.now()
        homeRequest = apiPost('/api/home/homePage', {})
        homeRequest.catch(() => { homeRequest = null })
    }
    return homeRequest
}

async function getLocalInfo() {
    return jsonify({ ver: 1, name: '野果短剧', api: 'csp_yeguodj', type: 3 })
}

async function getConfig() {
    const home = await homeData()
    const modules = home.modules && Array.isArray(home.modules.list) ? home.modules.list : []
    const tabs = [{ name: '推荐首页', ext: { id: 'home' } }]
    for (const module of modules) {
        if (module.id && module.title) tabs.push({ name: module.title, ext: { id: String(module.id), code: module.code || '' } })
    }
    return jsonify({ ver: 1, title: '野果短剧', site: SITE, tabs: tabs })
}

async function getCards(ext) {
    ext = argsify(ext)
    const id = String(ext.id || 'home')
    const page = Math.max(1, parseInt(ext.page) || 1)
    if (id === 'home') {
        if (page > 1) return jsonify({ list: [], page: page })
        const home = await homeData()
        const modules = home.modules && Array.isArray(home.modules.list) ? home.modules.list : []
        const items = []
        for (const module of modules) {
            if (Array.isArray(module.items)) items.push.apply(items, module.items)
        }
        return jsonify({ list: cards(items), page: 1, pagecount: 1 })
    }
    if (!/^\d+$/.test(id)) throw new Error('分类标识无效')
    const data = await apiPost('/api/home/recommendDetail', { module_id: id, page: page, limit: 20 })
    const total = Number(data.total) || 0
    return jsonify({
        list: cards(data.list),
        page: page,
        pagecount: total ? Math.ceil(total / Math.max(1, (data.list || []).length)) : page,
        total: total,
    })
}

async function getTracks(ext) {
    ext = argsify(ext)
    const id = String(ext.id || '')
    if (!/^\d+$/.test(id)) throw new Error('剧集标识无效')
    const detail = await apiPost('/api/playlet/detail', { playlet_id: id, video_id: id, host: 'yeguodj.com' })
    const episodes = Array.isArray(detail.episodes) ? detail.episodes.slice() : []
    episodes.sort((a, b) => Number(a.sort) - Number(b.sort))
    const tracks = episodes.filter((episode) => episode && episode.id).map((episode, index) => ({
        name: '第' + (Number(episode.sort) || index + 1) + '集',
        ext: {
            id: id,
            episode_id: String(episode.id),
            sort: Number(episode.sort) || index + 1,
            can_play: !episode.access || episode.access.can_play !== false,
        },
    }))
    return jsonify({ list: [{ title: detail.title || '野果短剧', tracks: tracks }] })
}

async function getPlayinfo(ext) {
    ext = argsify(ext)
    const id = String(ext.id || '')
    const episodeId = String(ext.episode_id || '')
    if (!/^\d+$/.test(id) || !/^\d+$/.test(episodeId)) throw new Error('选集参数无效')
    if (ext.can_play === false) throw new Error('该剧集需要源站观看权限，播放器不会绕过付费或会员限制。')
    const data = await apiPost('/api/playlet/play', {
        playlet_id: id,
        video_id: id,
        host: 'yeguodj.com',
        episode_id: episodeId,
    })
    if (data.access && data.access.can_play === false) {
        throw new Error('该剧集需要源站观看权限，请在原站登录或解锁后观看。')
    }
    const lines = Array.isArray(data.video_lines) ? data.video_lines : []
    const urls = lines.map((line) => String(line.url || '').trim()).filter((url) => /^https?:\/\//.test(url))
    if (!urls.length && data.video_url) urls.push(String(data.video_url).trim())
    if (!urls.length) throw new Error('源站没有返回可播放线路，可能已失效或需要观看权限。')
    const headers = urls.map(() => ({
        'User-Agent': HEADERS['User-Agent'],
        Referer: SITE + '/drama/video/' + id + '/',
        Accept: 'application/vnd.apple.mpegurl,application/x-mpegURL,*/*;q=0.8',
    }))
    return jsonify({ urls: urls, headers: headers })
}

async function search(ext) {
    ext = argsify(ext)
    const keyword = String(ext.text || ext.wd || '').trim()
    const page = Math.max(1, parseInt(ext.page) || 1)
    if (!keyword) return jsonify({ list: [], page: 1 })
    const data = await apiPost('/api/search/result', {
        keyword: keyword,
        tab: 'video',
        page: page,
        limit: 20,
    })
    const total = Number(data.total) || 0
    return jsonify({ list: cards(data.list), page: page, pagecount: Math.max(1, Math.ceil(total / 20)), total: total })
}
`;
