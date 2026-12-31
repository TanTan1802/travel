/*==================== TRANG QUẢN TRỊ DỮ LIỆU ====================*/
/*
 * Sửa / thêm điểm đến ngay trên trình duyệt, không cần máy chủ:
 * - Đăng nhập bằng fine-grained token GitHub (chỉ repo travel, quyền Contents + Pull requests: Read and write).
 *   Token chỉ lưu trên trình duyệt của người quản trị, gửi thẳng tới api.github.com.
 * - Đọc data/*.json + data/i18n/*.json từ nhánh main, sửa bằng form, kiểm tra cơ bản trên trình duyệt.
 * - Lưu = tạo nhánh admin/<mã>-<thời gian> + một commit + Pull Request. Workflow "Kiểm tra PR từ trang quản trị"
 *   tự build lại trang và chạy toàn bộ test; người quản trị duyệt rồi merge – site tự cập nhật.
 */
'use strict'

const REPO = 'TanTan1802/travel'
const BASE_BRANCH = 'main'
const API = 'https://api.github.com'
const TOKEN_KEY = 'vt-admin-token'
const TOKEN_EXP_KEY = 'vt-admin-token-exp' // ngày hết hạn token (YYYY-MM-DD) – GitHub báo qua header hoặc người dùng tự nhập
const FILES = {
    destinations: 'data/destinations.json',
    itineraries: 'data/itineraries.json',
    places: 'data/places.json',
    sights: 'data/sights.json',
    en: 'data/i18n/en.json',
    ko: 'data/i18n/ko.json',
    zh: 'data/i18n/zh.json',
    ja: 'data/i18n/ja.json',
    site: 'data/site.json',
    events: 'data/events.json',
    treks: 'data/treks.json',
    guides: 'data/guides.json',
    tours: 'data/tours.json',
    trust: 'data/trust.json',
}
/* File không phải JSON – chỉ giữ văn bản gốc, sửa bằng thay chuỗi có đích (giữ nguyên chú thích) */
const TEXT_FILES = {
    config: 'assets/js/config.js',
}
const TR_LANGS = ['en', 'ko', 'zh', 'ja']
const LANG_NAMES = { en: 'English', ko: '한국어 (Hàn)', zh: '中文 (Trung)', ja: '日本語 (Nhật)' }
const DAYS = 5
const MONTH = () => new Date().toISOString().slice(0, 7)
const SITE_URL = 'https://viet-travel.congtan5918.workers.dev/'

const state = {
    token: null,
    user: null,
    baseSha: null,
    texts: {},     // nội dung gốc từng file (để so sánh, chỉ commit file đổi)
    data: {},      // JSON đã parse
    bundle: null,  // dữ liệu đang sửa: { dest, plan, place, sights, tr } hoặc { site } (giao diện & mùa)
    mode: null,    // 'dest' | 'site'
    id: null,
    isNew: false,
    tab: 'info',
    lang: 'en',
    dirty: false,
    errors: [],
    showErrors: false, // hiện lỗi chi tiết sau lần bấm lưu đầu tiên
    open: new Map(),   // mục danh sách đang mở / đóng
    draft: null,       // bản nháp tìm thấy khi mở trang sửa
    prs: null,         // Pull Request từ trang quản trị (đang mở)
    updating: {},      // PR vừa bấm "Cập nhật nhánh": số PR → thời điểm bấm
}

/*---------- Tiện ích ----------*/
const $ = sel => document.querySelector(sel)
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)))
const get = (obj, path) => path.reduce((o, k) => (o == null ? undefined : o[k]), obj)
function set(obj, path, value) {
    let o = obj
    path.slice(0, -1).forEach((k, i) => {
        if (o[k] == null) o[k] = typeof path[i + 1] === 'number' ? [] : {}
        o = o[k]
    })
    o[path[path.length - 1]] = value
}
/* Ảnh đã tải về site (assets/js/data/local-images.js nạp trước admin.js) – nhanh hơn; chưa có thì lấy từ Commons */
const LOCAL = typeof LOCAL_IMAGES !== 'undefined' ? LOCAL_IMAGES : {}
const thumbUrl = file => (LOCAL[file] ? `../${LOCAL[file].xs}` : `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=320`)
const commonsPage = file => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, '_'))}`
const IMAGE_RE = /\.(jpe?g|png|webp|JPE?G|PNG)$/
const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/
const YM_RE = /^20[0-9]{2}-(0[1-9]|1[0-2])$/

function toast(message, ms = 4000, type = 'info') {
    const box = $('#toasts')
    if (!box) return
    const el = document.createElement('div')
    el.className = `toast toast--${type}`
    el.textContent = message
    box.append(el)
    while (box.children.length > 3) box.firstElementChild.remove() // chỉ giữ 3 thông báo mới nhất
    setTimeout(() => el.remove(), ms)
}

/*---------- GitHub API ----------*/
async function gh(path, { method = 'GET', body, raw = false } = {}) {
    const res = await fetch(`${API}${path}`, {
        method,
        headers: {
            Authorization: `Bearer ${state.token}`,
            Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
    })
    /* Fine-grained token: GitHub gửi ngày hết hạn ("2026-12-01 00:00:00 UTC") nếu trình duyệt đọc được header */
    const exp = res.headers.get('github-authentication-token-expiration')
    if (exp) setTokenExp(exp.slice(0, 10))
    if (!res.ok) {
        let detail = ''
        try { detail = (await res.json()).message } catch { /* không có JSON */ }
        const err = new Error(`GitHub ${res.status}${detail ? `: ${detail}` : ''}`)
        err.status = res.status
        throw err
    }
    return raw ? res.text() : res.json()
}

async function login(token, remember) {
    state.token = token
    const repo = await gh(`/repos/${REPO}`)
    if (!repo.permissions || !repo.permissions.push) throw new Error('Token không có quyền ghi vào repo travel (cần Contents: Read and write).')
    const user = await gh('/user').catch(() => null)
    state.user = user ? user.login : 'token'
    state.avatar = user ? user.avatar_url : null
    try {
        if (remember) localStorage.setItem(TOKEN_KEY, token)
        else sessionStorage.setItem(TOKEN_KEY, token)
    } catch { /* trình duyệt chặn lưu trữ – vẫn dùng được trong phiên này */ }
}

function logout(reason) {
    try { localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(TOKEN_KEY) } catch { /* bỏ qua */ }
    Object.assign(state, { token: null, user: null, avatar: null, baseSha: null, texts: {}, data: {}, bundle: null, mode: null, dirty: false, prs: null })
    location.hash = '#/'
    if (reason) renderLogin(reason)
    else render()
}

/*---------- Hạn token ----------*/
const DATE_RE = /^20\d{2}-\d{2}-\d{2}$/
function tokenExp() {
    try { const v = localStorage.getItem(TOKEN_EXP_KEY) || ''; return DATE_RE.test(v) ? v : '' } catch { return '' }
}
function setTokenExp(day) {
    try {
        if (DATE_RE.test(day || '')) localStorage.setItem(TOKEN_EXP_KEY, day)
        else localStorage.removeItem(TOKEN_EXP_KEY)
    } catch { /* bỏ qua */ }
}
/* Số ngày còn lại tới ngày hết hạn (âm = đã hết hạn), null = chưa biết */
function tokenDaysLeft() {
    const exp = tokenExp()
    if (!exp) return null
    const today = new Date(new Date().toISOString().slice(0, 10))
    return Math.round((new Date(exp) - today) / 864e5)
}
const TOKEN_NEW_URL = 'https://github.com/settings/personal-access-tokens'
function tokenNotice() {
    const left = tokenDaysLeft()
    const date = tokenExp().split('-').reverse().join('/')
    if (left === null) {
        return `<p class="muted small token-line">Chưa biết ngày hết hạn của token – <button type="button" class="link" data-token-exp>đặt ngày để được nhắc trước</button>.</p>`
    }
    if (left > 14) return `<p class="muted small token-line">Token hết hạn ngày ${date} (còn ${left} ngày) · <button type="button" class="link" data-token-exp>Đổi ngày</button></p>`
    const cls = left <= 3 ? 'notice notice--bad' : 'notice notice--warn'
    const msg = left < 0 ? `Token đã hết hạn ngày ${date}` : left === 0 ? 'Token hết hạn hôm nay' : `Token sắp hết hạn: còn ${left} ngày (${date})`
    return `<div class="${cls}"><span><strong>${msg}.</strong> Tạo token mới (cùng quyền) trên GitHub rồi đăng xuất và đăng nhập lại bằng token mới – nếu không, trang quản trị sẽ không lưu được.</span>
        <a class="btn btn--sm" href="${TOKEN_NEW_URL}" target="_blank" rel="noopener">Tạo token mới ↗</a>
        <button type="button" class="btn btn--ghost btn--sm" data-token-exp>Đổi ngày</button></div>`
}

async function loadData() {
    const ref = await gh(`/repos/${REPO}/git/ref/heads/${BASE_BRANCH}`)
    state.baseSha = ref.object.sha
    state.loadedAt = new Date().toISOString()
    const entries = await Promise.all(Object.entries(FILES).map(async ([key, path]) => {
        const text = await gh(`/repos/${REPO}/contents/${encodeURIComponent(path).replace(/%2F/g, '/')}?ref=${state.baseSha}`, { raw: true })
        return [key, text]
    }))
    entries.forEach(([key, text]) => {
        state.texts[key] = text
        state.data[key] = JSON.parse(text)
    })
    await Promise.all(Object.entries(TEXT_FILES).map(async ([key, path]) => {
        state.texts[key] = await gh(`/repos/${REPO}/contents/${encodeURIComponent(path).replace(/%2F/g, '/')}?ref=${state.baseSha}`, { raw: true })
    }))
}

/*---------- Dữ liệu một điểm đến ----------*/
const emptyDay = () => ({ title: '', morning: '', afternoon: '', evening: '' })

function newBundle() {
    return {
        dest: {
            id: '', name: '', province: '', region: 'bac', categories: [], rating: 4.5, lat: 16, lng: 106, bestMonths: [],
            tagline: '', description: '', highlights: [''], bestTime: '', duration: '', hero: '',
            gallery: [{ file: '', caption: '' }],
            foods: [{ name: '', desc: '', price: '', file: '' }],
            activities: [{ icon: 'ri-map-pin-line', title: '', desc: '' }],
            tips: [''],
        },
        plan: { days: Array.from({ length: DAYS }, emptyDay), fees: [0, 0] },
        place: { city: '', airport: '', getThere: ['', ''], eats: [], cafes: [], stays: [] },
        sights: Array.from({ length: DAYS }, () => []),
        tr: Object.fromEntries(TR_LANGS.map(l => [l, {}])),
    }
}

function loadBundle(id) {
    const d = state.data
    const dest = d.destinations.destinations.find(x => x.id === id)
    if (!dest) return null
    const tr = {}
    TR_LANGS.forEach(lang => {
        const src = d[lang] || {}
        tr[lang] = { ...clone((src.destinations || {})[id] || {}), days: clone(((src.itineraries || {})[id] || {}).days || []) }
    })
    return {
        dest: clone(dest),
        plan: clone(d.itineraries.itineraries[id] || { days: Array.from({ length: DAYS }, emptyDay), fees: [0, 0] }),
        place: clone(d.places.places[id] || newBundle().place),
        sights: clone(d.sights.sights[id] || newBundle().sights),
        tr,
    }
}

/* Mảng bản dịch luôn khớp số mục của bản tiếng Việt (để hiện cạnh nhau) */
function alignTranslation(b, lang) {
    const t = b.tr[lang]
    const v = b.dest
    const fit = (arr, n, make) => Array.from({ length: n }, (_, i) => (arr && arr[i] !== undefined ? arr[i] : make()))
    t.highlights = fit(t.highlights, v.highlights.length, () => '')
    t.tips = fit(t.tips, v.tips.length, () => '')
    t.gallery = fit(t.gallery, v.gallery.length, () => ({ caption: '' }))
    t.foods = fit(t.foods, v.foods.length, () => ({ name: '', desc: '' }))
    t.activities = fit(t.activities, v.activities.length, () => ({ title: '', desc: '' }))
    t.days = fit(t.days, b.plan.days.length, () => (lang === 'en' ? emptyDay() : { title: '' }))
}

/*---------- Làm sạch trước khi lưu ----------*/
const trim = s => (typeof s === 'string' ? s.trim() : s)
const filled = v => (typeof v === 'string' ? v.trim() !== '' : v != null)
const pairFilled = p => Array.isArray(p) && filled(p[0]) && filled(p[1])

function cleanBundle(b) {
    const d = b.dest
    for (const k of ['id', 'name', 'province', 'tagline', 'description', 'bestTime', 'duration', 'hero']) d[k] = trim(d[k]) || ''
    d.highlights = d.highlights.map(trim).filter(filled)
    d.tips = d.tips.map(trim).filter(filled)
    d.gallery = d.gallery.map(g => ({ file: trim(g.file), caption: trim(g.caption) })).filter(g => g.file || g.caption)
    d.foods = d.foods.map(f => {
        const files = (Array.isArray(f.file) ? f.file : String(f.file || '').split('|')).map(trim).filter(Boolean)
        const out = { name: trim(f.name), desc: trim(f.desc), price: trim(f.price), file: files.length > 1 ? files : files[0] || '' }
        if (filled(f.illustrative)) out.illustrative = trim(f.illustrative)
        return out
    }).filter(f => f.name || f.desc)
    d.activities = d.activities.map(a => ({ icon: trim(a.icon), title: trim(a.title), desc: trim(a.desc) })).filter(a => a.title || a.desc)
    d.categories = [...new Set(d.categories)]
    /* Kiểu biển chỉ giữ cho điểm đến loại hình Biển đảo (bộ lọc biển ở trang chủ) */
    if (d.categories.includes('bien') && (d.beach || []).length) d.beach = [...new Set(d.beach)]
    else delete d.beach
    d.bestMonths = [...new Set(d.bestMonths)]

    const cleanPrice = p => (Array.isArray(p) ? (p[1] ? [Number(p[0]) || 0, Number(p[1])] : Number(p[0]) || 0) : Number(p) || 0)
    b.place.getThere = b.place.getThere.map(trim)
    ;['eats', 'cafes'].forEach(list => {
        b.place[list] = b.place[list].map(e => ({ ...e, name: trim(e.name), address: trim(e.address) })).filter(e => e.name)
    })
    b.place.stays = b.place.stays.filter(s => filled(s.area?.[0]) || filled(s.area?.[1])).map(s => {
        const out = { ...s }
        if (filled(s.name)) out.name = trim(s.name); else delete out.name
        const certs = (s.certifications || []).map(c => {
            const x = { scheme: c.scheme, verifiedAt: trim(c.verifiedAt), proof: trim(c.proof), verifiedBy: trim(c.verifiedBy) }
            if (filled(c.level)) x.level = trim(c.level)
            if (filled(c.expires)) x.expires = trim(c.expires)
            return x
        }).filter(c => c.proof || c.verifiedBy)
        if (certs.length) out.certifications = certs; else delete out.certifications
        return out
    })
    if (!filled(b.place.rail)) delete b.place.rail
    b.sights = b.sights.map(list => list.filter(s => filled(s.name?.[0]) || filled(s.name?.[1])).map(s => {
        const out = { at: s.at || 'm', name: s.name.map(trim), price: cleanPrice(s.price) }
        if (s.note && (filled(s.note[0]) || filled(s.note[1]))) out.note = s.note.map(trim)
        if (s.about && (filled(s.about[0]) || filled(s.about[1]))) out.about = s.about.map(trim)
        if (s.duration && (filled(s.duration[0]) || filled(s.duration[1]))) out.duration = s.duration.map(trim)
        const guide = (s.guide || []).filter(x => filled(x?.[0]) || filled(x?.[1])).map(x => x.map(trim))
        if (guide.length) out.guide = guide
        out.hours = trim(s.hours) || 'all'
        out.address = trim(s.address)
        if (filled(s.image)) out.image = trim(s.image)
        if (s.cafe && filled(s.cafe.name)) out.cafe = { name: trim(s.cafe.name), drink: (s.cafe.drink || ['', '']).map(trim), price: (s.cafe.price || [0, 0]).map(Number) }
        out.updated = s.updated || MONTH()
        return out
    }))
}

/* Bản dịch → đúng dạng trong data/i18n/<lang>.json (bỏ mục để trống) */
function exportTranslation(b, lang) {
    const t = b.tr[lang]
    const v = b.dest
    const out = {}
    for (const k of ['name', 'province', 'tagline', 'bestTime', 'duration', 'description']) if (filled(t[k])) out[k] = t[k].trim()
    const allOrNone = (key, arr) => {
        if (arr.some(x => (typeof x === 'string' ? filled(x) : Object.values(x).some(filled)))) out[key] = arr
    }
    allOrNone('highlights', t.highlights.slice(0, v.highlights.length).map(trim))
    allOrNone('tips', t.tips.slice(0, v.tips.length).map(trim))
    allOrNone('gallery', t.gallery.slice(0, v.gallery.length).map(g => ({ caption: trim(g.caption) })))
    allOrNone('foods', t.foods.slice(0, v.foods.length).map((f, i) => {
        const o = { name: trim(f.name), desc: trim(f.desc) }
        if (lang === 'en' && filled(f.price)) o.price = trim(f.price)
        if (v.foods[i].illustrative) o.illustrative = trim(f.illustrative || '')
        return o
    }))
    allOrNone('activities', t.activities.slice(0, v.activities.length).map(a => ({ title: trim(a.title), desc: trim(a.desc) })))
    /* ko / zh / ja: sáng / chiều / tối là tùy chọn – chỉ ghi ô đã dịch (trước đây bị bỏ mất khi lưu) */
    const days = t.days.slice(0, b.plan.days.length).map(d => (lang === 'en'
        ? { title: trim(d.title), morning: trim(d.morning), afternoon: trim(d.afternoon), evening: trim(d.evening) }
        : Object.fromEntries(['title', 'morning', 'afternoon', 'evening'].filter(k => k === 'title' || filled(d[k])).map(k => [k, trim(d[k])]))))
    return { dest: out, days: days.some(d => Object.values(d).some(filled)) ? days : null }
}

/*---------- Kiểm tra (CI kiểm tra đầy đủ hơn sau khi mở PR) ----------*/
function validate(b) {
    const e = []
    const d = b.dest
    const need = (cond, msg) => { if (!cond) e.push(msg) }
    need(ID_RE.test(d.id), 'Mã điểm đến chỉ gồm chữ thường không dấu, số và gạch nối (vd. tam-dao)')
    if (state.isNew) need(!state.data.destinations.destinations.some(x => x.id === d.id), `Mã "${d.id}" đã tồn tại`)
    for (const [k, label] of [['name', 'Tên'], ['province', 'Tỉnh'], ['tagline', 'Câu giới thiệu ngắn'], ['bestTime', 'Thời điểm đẹp'], ['duration', 'Số ngày nên đi']]) need(filled(d[k]), `Thông tin chung: thiếu ${label}`)
    need(d.description.length >= 20, 'Thông tin chung: mô tả cần ít nhất 20 ký tự')
    need(d.categories.length > 0, 'Thông tin chung: chọn ít nhất một loại hình')
    need(!d.categories.includes('bien') || (d.beach || []).length > 0, 'Thông tin chung: điểm đến biển cần chọn ít nhất một kiểu biển')
    need(d.bestMonths.length > 0, 'Thông tin chung: chọn ít nhất một tháng đẹp')
    need(d.highlights.length > 0, 'Thông tin chung: cần ít nhất một điểm nổi bật')
    need(d.rating > 0 && d.rating <= 5, 'Thông tin chung: đánh giá trong khoảng 0–5')
    need(d.lat > 8 && d.lat < 24 && d.lng > 102 && d.lng < 110, 'Thông tin chung: tọa độ phải nằm trong Việt Nam')
    need(IMAGE_RE.test(d.hero), 'Ảnh: ảnh bìa phải là tên file .jpg/.png/.webp trên Wikimedia Commons')
    need(d.gallery.length > 0, 'Ảnh: thư viện cần ít nhất một ảnh')
    d.gallery.forEach((g, i) => need(IMAGE_RE.test(g.file || '') && filled(g.caption), `Ảnh: ảnh thư viện ${i + 1} thiếu tên file hợp lệ hoặc chú thích`))
    need(d.foods.length > 0, 'Ẩm thực: cần ít nhất một món')
    d.foods.forEach((f, i) => need(filled(f.name) && filled(f.desc) && filled(f.price) && [].concat(f.file).every(x => IMAGE_RE.test(x || '')), `Ẩm thực: món ${i + 1} thiếu tên, mô tả, giá hoặc ảnh hợp lệ`))
    need(d.activities.length > 0, 'Hoạt động: cần ít nhất một hoạt động')
    d.activities.forEach((a, i) => need(/^ri-[a-z0-9-]+$/.test(a.icon) && filled(a.title) && filled(a.desc), `Hoạt động ${i + 1}: thiếu biểu tượng (ri-…), tiêu đề hoặc mô tả`))

    need(b.plan.days.length === DAYS, `Lịch trình: cần đúng ${DAYS} ngày`)
    b.plan.days.forEach((day, i) => need(['title', 'morning', 'afternoon', 'evening'].every(k => filled(day[k])), `Lịch trình ngày ${i + 1}: điền đủ tiêu đề, sáng, chiều, tối`))
    need(b.plan.fees[0] > 0 && b.plan.fees[0] <= b.plan.fees[1], 'Lịch trình: phí tham quan tiết kiệm phải > 0 và ≤ mức thoải mái')

    const p = b.place
    need(filled(p.city), 'Quán & lưu trú: thiếu tên thành phố (không dấu, dùng cho link đặt phòng)')
    need(/^[A-Z]{3}$/.test(p.airport || ''), 'Quán & lưu trú: mã sân bay gần nhất gồm 3 chữ in hoa (vd. HAN)')
    need(pairFilled(p.getThere), 'Quán & lưu trú: cách đi tới cần cả tiếng Việt và tiếng Anh')
    const priceOk = r => Array.isArray(r) && r[0] > 0 && r[0] < r[1]
    need(p.eats.length >= 3, 'Quán & lưu trú: cần ít nhất 3 quán ăn')
    p.eats.forEach((x, i) => need(filled(x.address) && pairFilled(x.dish) && priceOk(x.price) && YM_RE.test(x.updated || ''), `Quán ăn ${i + 1} (${x.name}): thiếu địa chỉ, món (2 thứ tiếng), giá thấp < cao hoặc tháng cập nhật`))
    need(p.cafes.length >= 3, 'Quán & lưu trú: cần ít nhất 3 quán cà phê / quán nước')
    p.cafes.forEach((x, i) => need(filled(x.address) && pairFilled(x.drink) && priceOk(x.price) && YM_RE.test(x.updated || ''), `Quán nước ${i + 1} (${x.name}): thiếu địa chỉ, đồ uống (2 thứ tiếng), giá thấp < cao hoặc tháng cập nhật`))
    need(p.stays.length >= 2, 'Quán & lưu trú: cần ít nhất 2 khu lưu trú')
    p.stays.forEach((x, i) => need(pairFilled(x.area) && pairFilled(x.note) && priceOk(x.price) && state.data.places.stayTypes[x.type], `Lưu trú ${i + 1}: thiếu khu vực / ghi chú (2 thứ tiếng), loại hoặc giá thấp < cao`))
    p.stays.forEach((x, i) => (x.certifications || []).forEach((c, j) => {
        need(filled(x.name), `Lưu trú ${i + 1}: có chứng nhận thì phải điền tên cơ sở`)
        need(/^20\d{2}-(0[1-9]|1[0-2])$/.test(c.verifiedAt || '') && (!c.expires || /^20\d{2}-(0[1-9]|1[0-2])$/.test(c.expires)), `Lưu trú ${i + 1}, chứng nhận ${j + 1}: tháng xác minh / hết hạn phải dạng YYYY-MM`)
        need(/^https:\/\//.test(c.proof || '') && filled(c.verifiedBy), `Lưu trú ${i + 1}, chứng nhận ${j + 1}: cần link bằng chứng (https) và người xác minh`)
    }))

    need(b.sights.length === DAYS, `Điểm tham quan: cần đủ ${DAYS} ngày`)
    let cafes = 0
    b.sights.forEach((list, i) => {
        need(list.length > 0, `Điểm tham quan ngày ${i + 1}: chưa có điểm nào`)
        list.forEach(s => {
            need(pairFilled(s.name) && filled(s.address) && filled(s.hours), `Điểm tham quan ngày ${i + 1}: "${s.name[0] || '?'}" thiếu tên (2 thứ tiếng), địa chỉ hoặc giờ mở cửa`)
            if (Array.isArray(s.price)) need(s.price[0] >= 0 && s.price[0] < s.price[1], `Điểm tham quan ngày ${i + 1}: "${s.name[0]}" giá thấp phải < giá cao`)
            ;['about', 'duration'].forEach(k => { if (s[k]) need(pairFilled(s[k]), `Điểm tham quan ngày ${i + 1}: "${s.name[0]}" – ${k === 'about' ? 'giới thiệu' : 'thời gian nên dành'} cần đủ 2 thứ tiếng`) })
            ;(s.guide || []).forEach((x, j) => need(pairFilled(x), `Điểm tham quan ngày ${i + 1}: "${s.name[0]}" – bước ${j + 1} của hướng dẫn cần đủ 2 thứ tiếng`))
            need(!s.guide || s.guide.length <= 10, `Điểm tham quan ngày ${i + 1}: "${s.name[0]}" – hướng dẫn tối đa 10 bước`)
            if (s.cafe) {
                cafes++
                need(pairFilled(s.cafe.drink) && priceOk(s.cafe.price), `Điểm tham quan ngày ${i + 1}: quán cạnh "${s.name[0]}" thiếu đồ uống (2 thứ tiếng) hoặc giá`)
            }
        })
    })
    need(cafes >= 6, `Điểm tham quan: cần ít nhất 6 quán nước gần điểm (đang có ${cafes})`)

    TR_LANGS.forEach(lang => {
        alignTranslation(b, lang)
        const { dest: t, days } = exportTranslation(b, lang)
        const name = LANG_NAMES[lang]
        const groupFull = (key, arr, test) => {
            if (t[key] && !arr.every(test)) e.push(`Bản dịch ${name}: mục "${key}" đã dịch một phần – dịch đủ hoặc để trống cả mục`)
        }
        groupFull('highlights', t.highlights || [], filled)
        groupFull('tips', t.tips || [], filled)
        groupFull('gallery', t.gallery || [], g => filled(g.caption))
        groupFull('foods', t.foods || [], f => filled(f.name) && filled(f.desc) && (!('illustrative' in f) || filled(f.illustrative)))
        groupFull('activities', t.activities || [], a => filled(a.title) && filled(a.desc))
        if (lang === 'en') {
            for (const k of ['name', 'province', 'tagline', 'description', 'bestTime', 'duration', 'highlights', 'gallery', 'foods', 'activities', 'tips']) {
                if (!t[k]) e.push(`Bản dịch English (bắt buộc): thiếu "${k}"`)
            }
            if (!days || !days.every(day => ['title', 'morning', 'afternoon', 'evening'].every(k => filled(day[k])))) e.push('Bản dịch English (bắt buộc): lịch trình cần đủ tiêu đề, sáng, chiều, tối cho cả 5 ngày')
        } else if (days && !days.every(day => filled(day.title))) {
            e.push(`Bản dịch ${name}: tên ngày trong lịch trình đã dịch một phần – dịch đủ hoặc để trống`)
        }
    })
    return e
}

/*---------- Áp dụng vào file JSON ----------*/
/* Giữ thứ tự khóa như bản cũ để diff của PR chỉ gồm phần thật sự sửa */
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
function ordered(value, ref) {
    if (Array.isArray(value)) return value.map((x, i) => ordered(x, Array.isArray(ref) ? ref[i] : undefined))
    if (!isObj(value)) return value
    const old = isObj(ref) ? Object.keys(ref).filter(k => k in value) : []
    const keys = [...old, ...Object.keys(value).filter(k => !old.includes(k))]
    return Object.fromEntries(keys.map(k => [k, ordered(value[k], isObj(ref) ? ref[k] : undefined)]))
}

function buildFiles(b) {
    const d = clone(state.data)
    const id = b.dest.id
    const list = d.destinations.destinations
    const idx = list.findIndex(x => x.id === (state.isNew ? null : state.id))
    if (idx >= 0) list[idx] = ordered(b.dest, list[idx])
    else list.push(b.dest)
    d.itineraries.itineraries[id] = ordered(b.plan, d.itineraries.itineraries[id])
    d.places.places[id] = ordered(b.place, d.places.places[id])
    d.sights.sights[id] = ordered(b.sights, d.sights.sights[id])
    TR_LANGS.forEach(lang => {
        const { dest, days } = exportTranslation(b, lang)
        d[lang].destinations = d[lang].destinations || {}
        d[lang].itineraries = d[lang].itineraries || {}
        if (Object.keys(dest).length) d[lang].destinations[id] = ordered(dest, d[lang].destinations[id])
        else delete d[lang].destinations[id]
        if (days) d[lang].itineraries[id] = ordered({ days }, d[lang].itineraries[id])
        else delete d[lang].itineraries[id]
    })
    const changed = {}
    /* Chỉ file của trình sửa điểm đến – bản dịch ko / zh / ja của cẩm nang, tour… (tr_*) do tab Bản dịch ghi */
    Object.keys(FILES).filter(key => !key.startsWith('tr_')).forEach(key => {
        const text = `${JSON.stringify(d[key], null, 2)}\n`
        if (text !== state.texts[key]) changed[FILES[key]] = text
    })
    return changed
}

async function saveAsPullRequest(b, note, autoPublish) {
    const action = state.isNew ? 'Thêm' : 'Cập nhật'
    return createPullRequest(buildFiles(b), {
        title: `${action} điểm đến: ${b.dest.name}`,
        slug: b.dest.id,
        summary: `${action} dữ liệu điểm đến **${b.dest.name}** (\`${b.dest.id}\`) từ trang quản trị.`,
    }, note, autoPublish)
}

async function createPullRequest(changed, { title, slug, summary }, note, autoPublish = false) {
    const paths = Object.keys(changed)
    if (!paths.length) throw new Error('Không có thay đổi nào so với dữ liệu hiện tại.')
    const baseCommit = await gh(`/repos/${REPO}/git/commits/${state.baseSha}`)
    const tree = await gh(`/repos/${REPO}/git/trees`, {
        method: 'POST',
        body: {
            base_tree: baseCommit.tree.sha,
            /* Chuỗi = file văn bản; { base64 } = file nhị phân (ảnh) – tạo blob trước */
            tree: await Promise.all(paths.map(async path => {
                const v = changed[path]
                if (typeof v === 'string') return { path, mode: '100644', type: 'blob', content: v }
                const blob = await gh(`/repos/${REPO}/git/blobs`, { method: 'POST', body: { content: v.base64, encoding: 'base64' } })
                return { path, mode: '100644', type: 'blob', sha: blob.sha }
            })),
        },
    })
    const message = `${title}\n\nTạo từ trang quản trị dữ liệu (/admin) bởi ${state.user}.${note ? `\n\n${note}` : ''}`
    const commit = await gh(`/repos/${REPO}/git/commits`, { method: 'POST', body: { message, tree: tree.sha, parents: [state.baseSha] } })
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12)
    const branch = `admin/${slug}-${stamp}`
    await gh(`/repos/${REPO}/git/refs`, { method: 'POST', body: { ref: `refs/heads/${branch}`, sha: commit.sha } })
    const body = [
        summary,
        note ? `\n> ${note.replace(/\n/g, '\n> ')}` : '',
        '\n**File thay đổi:**',
        ...paths.map(p => `- \`${p}\``),
        '\nWorkflow **Kiểm tra PR từ trang quản trị** sẽ tự build lại trang, thêm commit vào PR này và chạy toàn bộ test.',
        autoPublish
            ? `**Tự đăng:** bật – khi kiểm tra xanh, PR tự gộp vào main (Cloudflare tự deploy, ảnh mới được tải về tự động).\n${AUTO_MARK}`
            : 'Khi kiểm tra xanh: xem lại thay đổi rồi merge – Cloudflare tự deploy, ảnh mới được tải về tự động.',
    ].join('\n')
    return gh(`/repos/${REPO}/pulls`, { method: 'POST', body: { title, head: branch, base: BASE_BRANCH, body } })
}

/*==================== GIAO DIỆN & MÙA (data/site.json) ====================*/
const SITE_LANGS = ['vi', 'en', 'ko', 'zh', 'ja']
const SITE_LANG_LABELS = { vi: 'Tiếng Việt *', en: 'English *', ko: '한국어', zh: '中文', ja: '日本語' }
const DEFAULT_THEME = { hue: 190, accentHue: 38 }
/*
 * Bảng màu mẫu theo mùa: [tên, màu chủ đạo, màu nhấn]. Mọi cặp đã kiểm tra độ tương phản ≥ 5:1
 * (chuẩn WCAG AA là 4.5:1) ở cả nền sáng lẫn nền tối – xem contrastIssues / minContrast.
 */
const THEME_GROUPS = [
    ['quanh-nam', 'Quanh năm', [['Biển xanh ngọc (mặc định)', 190, 38], ['Biển đêm – vàng đồng', 225, 34], ['Rừng thông Đà Lạt', 160, 30], ['Cà phê sữa', 22, 32]]],
    ['xuan', 'Xuân – Tết', [['Tết đỏ son – vàng kim', 355, 34], ['Hoa đào', 340, 30], ['Lộc xuân xanh non', 145, 34]]],
    ['he', 'Hè', [['Hè biển xanh', 205, 30], ['Sen hồng', 335, 26], ['Nhiệt đới', 175, 30]]],
    ['thu', 'Thu', [['Lúa chín vàng', 28, 34], ['Thu Hà Nội', 15, 30], ['Cốm làng Vòng', 95, 32]]],
    ['dong', 'Đông', [['Đông sương lạnh', 220, 205], ['Tam giác mạch', 322, 30], ['Tím hoa sim', 270, 28], ['Giáng sinh', 150, 28]]],
    ['le', 'Lễ hội', [['Đèn lồng Hội An', 8, 32], ['Trung thu', 25, 36]]],
]
/* Nhóm mẫu hợp với tháng bắt đầu của mùa (MM-DD hoặc YYYY-MM-DD) */
function seasonGroupOf(day) {
    const m = Number(String(day || '').slice(-5, -3))
    if (!m) return ''
    return m <= 3 ? 'xuan' : m <= 8 ? 'he' : m <= 11 ? 'thu' : 'dong'
}

/* Bản sao tools/theme.js (contrastIssues) – build kiểm tra lại khi mở PR */
function hslToRgb(h, sat, l) {
    h = ((h % 360) + 360) % 360
    sat /= 100
    l /= 100
    const k = n => (n + h / 30) % 12
    const a = sat * Math.min(l, 1 - l)
    const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))
    return [f(0), f(8), f(4)]
}
const luminance = rgb => {
    const [r, g, b] = rgb.map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrastRatio(a, b) {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
    return (x + 0.05) / (y + 0.05)
}
function contrastPairs({ hue, accentHue }) {
    const white = [1, 1, 1]
    return [
        ['Nút / chữ trắng trên màu chủ đạo', hslToRgb(hue, 64, 22), white],
        ['Tiêu đề trên nền sáng', hslToRgb(hue, 64, 18), hslToRgb(hue, 100, 99)],
        ['Chữ thường trên nền sáng', hslToRgb(hue, 24, 35), hslToRgb(hue, 100, 99)],
        ['Chữ nhấn trên nền sáng', hslToRgb(accentHue - 5, 90, 31), hslToRgb(hue, 100, 99)],
        ['Chữ nhấn trên thẻ trắng', hslToRgb(accentHue - 6, 90, 34), white],
        ['Chữ nhấn trên nền tối', hslToRgb(accentHue, 92, 55), hslToRgb(hue, 29, 16)],
        ['Chữ thường trên nền tối', hslToRgb(hue, 8, 75), hslToRgb(hue, 29, 12)],
    ].map(([label, fg, bg]) => ({ label, ratio: contrastRatio(fg, bg) }))
}
function contrastIssues(theme) {
    return contrastPairs(theme).filter(p => p.ratio < 4.5).map(p => `${p.label}: ${p.ratio.toFixed(2)}:1 (cần ≥ 4.5:1)`)
}
/* Độ tương phản thấp nhất trong các cặp chữ / nền – càng cao càng dễ đọc */
const minContrast = theme => Math.min(...contrastPairs(theme).map(p => p.ratio))

/* Mùa đang có hiệu lực hôm nay (giống script trên site) */
function seasonActive(season, iso) {
    if (season.from.length > 5) return iso >= season.from && iso <= season.to
    const md = iso.slice(5, 10)
    return season.from <= season.to ? md >= season.from && md <= season.to : md >= season.from || md <= season.to
}
/* Bản sao tools/theme.js: hôm nay giờ Việt Nam (site chọn mùa theo giờ này) */
const vnToday = (now = Date.now()) => new Date(now + 7 * 36e5).toISOString().slice(0, 10)
const validDays = sea => DAY_RE.test(sea.from) && DAY_RE.test(sea.to) && sea.from.length === sea.to.length
/*
 * Mùa site đang hiện (giống pickSeason trong tools/theme.js): override còn hạn > mùa bật đầu tiên khớp ngày.
 * Dùng cho cả dữ liệu đã lưu (seasonOverride) lẫn bản đang sửa (override.on) – trả { index, why } hoặc null.
 */
function liveSeason(seasons, override, today = vnToday()) {
    const o = override && (override.on === undefined || override.on) && override.id && override.until >= today ? override : null
    if (o) {
        const index = seasons.findIndex(x => x.id === o.id)
        if (index >= 0) return { index, why: 'override' }
    }
    const index = seasons.findIndex(x => x.enabled && validDays(x) && seasonActive(x, today))
    return index >= 0 ? { index, why: 'date' } : null
}
/*
 * Mùa nào thực sự hiện được (bỏ qua override – chỉ tạm thời): duyệt từng ngày từ hôm nay tới 3 năm sau,
 * mỗi ngày site chọn mùa bật đầu tiên khớp ngày. Mỗi mùa bật: số ngày khớp, số ngày thắng, các mùa đứng trước che nó.
 */
const COVER_DAYS = 3 * 366
function seasonCoverage(seasons, today = vnToday()) {
    const res = seasons.map(() => ({ active: 0, wins: 0, by: new Map() }))
    const ok = seasons.map(x => x.enabled && validDays(x))
    const start = Date.parse(today)
    for (let k = 0; k < COVER_DAYS; k++) {
        const iso = new Date(start + k * 864e5).toISOString().slice(0, 10)
        let winner = -1
        seasons.forEach((x, i) => {
            if (!ok[i] || !seasonActive(x, iso)) return
            res[i].active++
            if (winner < 0) { winner = i; res[i].wins++ } else res[i].by.set(winner, (res[i].by.get(winner) || 0) + 1)
        })
    }
    return res
}
/* Cảnh báo cho một mùa: { level: 'warn' | 'info', text } hoặc null */
function seasonIssue(seasons, i, cover, today = vnToday()) {
    const sea = seasons[i]
    if (!sea.enabled || !validDays(sea)) return null
    const c = cover[i]
    const fmt = iso => iso.split('-').reverse().join('/')
    const names = [...c.by.keys()].map(j => `"${esc(seasons[j].name || seasons[j].id)}"`).join(', ')
    if (sea.to.length > 5 && sea.to < today) return { level: 'warn', text: `Đã qua (hết ${fmt(sea.to)}) – sẽ không chạy lại. Tắt hoặc xóa mùa này cho gọn.` }
    if (!c.active) return null
    if (!c.wins) return { level: 'warn', text: `Sẽ không bao giờ hiện: mọi ngày của mùa này đều trùng mùa đứng trước (${names}). Bấm "↑ Ưu tiên" để đưa lên trên, hoặc sửa ngày.` }
    if (c.wins < c.active) return { level: 'info', text: `${c.active - c.wins} / ${c.active} ngày (trong 3 năm tới) trùng mùa đứng trước (${names}) – những ngày đó site hiện mùa kia.` }
    return null
}
/*
 * Checklist bật mùa (form đang sửa): một mùa chỉ nên bật khi slogan, ảnh bìa, điểm nổi bật cùng một câu chuyện.
 * HERO_TOPICS / heroTopics: bản sao tools/theme.js – test dữ liệu kiểm tra lại các mùa đang bật khi mở PR.
 */
const HERO_TOPICS = {
    tet: ['tết', 'tet', 'xuân', 'lunar', 'đèn lồng', 'lantern', 'hoa đào', 'hoa mai', 'pháo hoa'],
    bien: ['biển', 'beach', 'đảo', 'island', 'bãi', 'vịnh', 'bay', 'sea'],
    nui: ['núi', 'mountain', 'ruộng', 'lúa', 'terrace', 'rice', 'đèo', 'pass', 'cao nguyên', 'trek'],
}
const TOPIC_NAMES = { tet: 'Tết / xuân', bien: 'biển', nui: 'núi / ruộng' }
function heroTopics(text) {
    const t = ' ' + String(text || '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, ' ') + ' '
    return Object.keys(HERO_TOPICS).filter(k => HERO_TOPICS[k].some(w => t.includes(' ' + w + ' ')))
}
function seasonChecklist(sea) {
    const h = sea.hero
    const images = splitFiles(h.image)
    const said = heroTopics(`${h.title.vi} ${h.subtitle.vi}`)
    const shown = heroTopics([h.alt.vi, ...images].join(' '))
    const match = !images.length || !said.length || !shown.length || said.some(k => shown.includes(k))
    const names = list => list.map(k => TOPIC_NAMES[k]).join(', ')
    return [
        { ok: !!(h.title.vi.trim() && h.title.en.trim()), text: 'Slogan có tiếng Việt và tiếng Anh' },
        { ok: images.length > 0 && !!h.alt.vi.trim(), text: 'Có ảnh bìa riêng kèm mô tả ảnh' },
        { ok: match, text: match ? 'Ảnh bìa cùng chủ đề với slogan' : `Ảnh bìa lệch chủ đề: slogan nói về ${names(said)}, ảnh là ${names(shown)}` },
        { ok: sea.featured.length >= 3, text: `Có ≥ 3 điểm nổi bật trong mùa (đang có ${sea.featured.length})` },
        { ok: !!Object.values(sea.featuredTitle).some(v => String(v).trim()) || !sea.featured.length, text: 'Có tiêu đề cho mục nổi bật' },
    ]
}
const checklistFails = sea => seasonChecklist(sea).filter(c => !c.ok).length
function seasonChecklistHtml(sea) {
    const items = seasonChecklist(sea)
    const bad = items.filter(c => !c.ok).length
    return `<div class="season-check${bad ? ' season-check--bad' : ''}"><b>Checklist bật mùa · ${items.length - bad}/${items.length}</b>
        <ul>${items.map(c => `<li class="${c.ok ? 'is-ok' : 'is-bad'}"><span aria-hidden="true">${c.ok ? '✓' : '✗'}</span> ${esc(c.text)}</li>`).join('')}</ul>
        ${bad && sea.enabled ? '<p class="small">Mùa đang bật nhưng chưa đủ – sửa các dòng ✗ trước khi merge PR (test dữ liệu sẽ báo lỗi).</p>' : ''}</div>`
}
/* Ô cảnh báo ở tab Chung: các mùa đang bật nhưng không bao giờ hiện */
function seasonReachNotice() {
    const seasons = state.bundle.site.seasons
    const cover = seasonCoverage(seasons)
    const bad = seasons.map((x, i) => [i, seasonIssue(seasons, i, cover)]).filter(([, w]) => w && w.level === 'warn')
    if (!bad.length) return ''
    return `<div class="notice notice--warn season-reach"><span><b>${bad.length} mùa đang bật nhưng sẽ không hiện trên site:</b></span>
        <ul>${bad.map(([i, w]) => `<li><button type="button" class="btn btn--ghost btn--sm" data-tab="s${i}">${esc(seasons[i].name || seasons[i].id)}</button> ${w.text}</li>`).join('')}</ul></div>`
}
/* Quý hiện tại và số ngày tới quý sau (giờ Việt Nam) */
function quarterStatus(today = vnToday()) {
    const y = Number(today.slice(0, 4)), q = Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1
    const next = q === 4 ? `${y + 1}-01-01` : `${y}-${String(q * 3 + 1).padStart(2, '0')}-01`
    return { q, next, days: Math.round((Date.parse(next) - Date.parse(today)) / 864e5) }
}
/* "tet: 2027-02-06, 2028-01-26" (mỗi dòng một sự kiện) ⇄ eventDates */
const eventDatesText = map => Object.entries(map || {}).map(([k, v]) => `${k}: ${v.join(', ')}`).join('\n')
function parseEventDates(text) {
    const out = {}
    String(text || '').split('\n').map(l => l.trim()).filter(Boolean).forEach(line => {
        const [k, ...rest] = line.split(':')
        out[k.trim()] = rest.join(':').split(',').map(x => x.trim()).filter(Boolean)
    })
    return out
}

const joinFiles = files => (files || []).join(' | ')
const splitFiles = text => String(text || '').split('|').map(x => x.trim()).filter(Boolean)
const langText = map => Object.fromEntries(SITE_LANGS.map(l => [l, (map && map[l]) || '']))

/* data/site.json → dạng dễ sửa trên form (mọi khối tùy chọn đều có sẵn, để trống = không dùng) */
function toEditableSite(site) {
    return {
        theme: { ...site.theme },
        hero: { subtitle: langText(site.hero.subtitle), title: langText(site.hero.title), image: joinFiles(site.hero.image), alt: langText(site.hero.alt) },
        featured: [...site.featured],
        featuredTitle: langText(site.featuredTitle),
        eventDates: eventDatesText(site.eventDates),
        override: site.seasonOverride ? { on: true, note: '', ...site.seasonOverride } : { on: false, id: (site.seasons[0] || {}).id || '', until: '', note: '' },
        seasons: site.seasons.map(sea => {
            const hero = sea.hero || {}
            return {
                id: sea.id, name: sea.name, enabled: sea.enabled, from: sea.from, to: sea.to,
                useTheme: !!sea.theme, theme: { ...(sea.theme || site.theme) },
                hero: { subtitle: langText(hero.subtitle), title: langText(hero.title), image: joinFiles(hero.image), alt: langText(hero.alt),
                    overlayOpacity: hero.overlayOpacity != null ? String(hero.overlayOpacity) : '', textColor: hero.textColor || '' },
                banner: { text: langText(sea.banner && sea.banner.text), textAfter: langText(sea.banner && sea.banner.textAfter), link: (sea.banner && sea.banner.link) || '' },
                countdown: (cd => ({ date: cd.date || '', event: cd.event || '', maxDays: cd.maxDays ? String(cd.maxDays) : '', label: langText(cd.label) }))((sea.banner && sea.banner.countdown) || {}),
                decor: sea.decor || '',
                featured: [...(sea.featured || [])],
                featuredTitle: langText(sea.featuredTitle),
                featuredTours: [...(sea.featuredTours || [])],
            }
        }),
    }
}

const newSeason = () => ({
    id: '', name: '', enabled: true, from: '', to: '', useTheme: false, theme: { ...DEFAULT_THEME },
    hero: { subtitle: langText(), title: langText(), image: '', alt: langText(), overlayOpacity: '', textColor: '' },
    banner: { text: langText(), textAfter: langText(), link: '' }, countdown: { date: '', event: '', maxDays: '', label: langText() },
    decor: '', featured: [], featuredTitle: langText(), featuredTours: [],
})

/* Chữ theo ngôn ngữ: bỏ ô trống; cả khối trống → undefined */
function cleanText(map) {
    const out = {}
    SITE_LANGS.forEach(l => { const v = String(map[l] || '').trim(); if (v) out[l] = v })
    return Object.keys(out).length ? out : undefined
}

/* Dạng form → data/site.json (giữ thứ tự khóa như file gốc) */
function fromEditableSite(e) {
    const site = {
        $schema: (state.data.site && state.data.site.$schema) || './schema/site.schema.json',
        theme: { hue: Number(e.theme.hue), accentHue: Number(e.theme.accentHue) },
        hero: { subtitle: cleanText(e.hero.subtitle), title: cleanText(e.hero.title), image: splitFiles(e.hero.image), alt: cleanText(e.hero.alt) },
        featured: e.featured,
        featuredTitle: cleanText(e.featuredTitle),
        ...(String(e.eventDates || '').trim() ? { eventDates: parseEventDates(e.eventDates) } : {}),
        ...(e.override.on ? { seasonOverride: { id: e.override.id, until: e.override.until.trim(), ...(e.override.note.trim() ? { note: e.override.note.trim() } : {}) } } : {}),
        seasons: e.seasons.map(sea => {
            const out = { id: sea.id.trim(), name: sea.name.trim(), enabled: !!sea.enabled, from: sea.from.trim(), to: sea.to.trim() }
            if (sea.useTheme) out.theme = { hue: Number(sea.theme.hue), accentHue: Number(sea.theme.accentHue) }
            const hero = {}
            for (const k of ['subtitle', 'title']) { const t = cleanText(sea.hero[k]); if (t) hero[k] = t }
            const image = splitFiles(sea.hero.image)
            if (image.length) {
                hero.image = image
                const alt = cleanText(sea.hero.alt)
                if (alt) hero.alt = alt
            }
            if (String(sea.hero.overlayOpacity).trim()) hero.overlayOpacity = Number(sea.hero.overlayOpacity)
            if (sea.hero.textColor) hero.textColor = sea.hero.textColor
            if (Object.keys(hero).length) out.hero = hero
            const text = cleanText(sea.banner.text)
            if (text) {
                out.banner = { text }
                const after = cleanText(sea.banner.textAfter)
                if (after) out.banner.textAfter = after
                if (sea.banner.link.trim()) out.banner.link = sea.banner.link.trim()
                const cd = sea.countdown
                if (cd.event || cd.date.trim()) {
                    out.banner.countdown = cd.event ? { event: cd.event } : { date: cd.date.trim() }
                    const label = cleanText(cd.label)
                    if (label) out.banner.countdown.label = label
                    if (String(cd.maxDays).trim()) out.banner.countdown.maxDays = Number(cd.maxDays)
                }
            }
            if (sea.featured.length) {
                out.featured = sea.featured
                out.featuredTitle = cleanText(sea.featuredTitle)
            }
            if (sea.featuredTours.length) out.featuredTours = sea.featuredTours
            if (sea.decor) out.decor = sea.decor
            return out
        }),
    }
    return ordered(site, state.data.site)
}

const DAY_RE = /^(20[0-9]{2}-)?(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/
const LINK_RE = /^(https:\/\/\S+|[a-z0-9-]+(\/[a-z0-9-]+)*\/index\.html)$/

/* Kiểm tra trước khi lưu (build kiểm tra lại theo data/schema/site.schema.json) */
function validateSite(site) {
    const e = []
    const ids = new Set(state.data.destinations.destinations.map(d => d.id))
    const text = (where, map, required) => {
        if (!map) { if (required) e.push(`${where}: chưa nhập`); return }
        if (!map.vi || !map.en) e.push(`${where}: cần ít nhất tiếng Việt và tiếng Anh`)
    }
    const images = (where, list) => list.forEach(f => { if (!IMAGE_RE.test(f)) e.push(`${where}: "${f}" không phải tên file ảnh .jpg/.png/.webp`) })
    const featured = (where, list) => {
        if (list.length < 3 || list.length > 12) e.push(`${where}: chọn 3 – 12 điểm đến nổi bật (đang chọn ${list.length})`)
    }
    const theme = (where, t) => contrastIssues(t).forEach(m => e.push(`${where}: màu chưa đủ tương phản – ${m}`))
    theme('Mặc định', site.theme)
    text('Mặc định – dòng chữ nhỏ', site.hero.subtitle, true)
    text('Mặc định – slogan', site.hero.title, true)
    text('Mặc định – mô tả ảnh', site.hero.alt, true)
    if (!site.hero.image.length) e.push('Mặc định: cần ảnh bìa')
    images('Mặc định – ảnh bìa', site.hero.image)
    featured('Mặc định', site.featured)
    text('Mặc định – tiêu đề mục nổi bật', site.featuredTitle, true)
    const seen = new Set()
    site.seasons.forEach((sea, i) => {
        const w = `Mùa ${i + 1} (${sea.name || sea.id || 'chưa đặt tên'})`
        if (!ID_RE.test(sea.id)) e.push(`${w}: mã chỉ gồm chữ thường không dấu, số, gạch nối (vd. tet-2027)`)
        if (seen.has(sea.id)) e.push(`${w}: mã bị trùng`)
        seen.add(sea.id)
        if (!sea.name) e.push(`${w}: thiếu tên`)
        if (!DAY_RE.test(sea.from) || !DAY_RE.test(sea.to)) e.push(`${w}: ngày dạng MM-DD (hằng năm) hoặc YYYY-MM-DD (một lần)`)
        else if (sea.from.length !== sea.to.length) e.push(`${w}: ngày bắt đầu và kết thúc phải cùng dạng`)
        else if (sea.from.length > 5 && sea.from > sea.to) e.push(`${w}: ngày bắt đầu sau ngày kết thúc`)
        if (sea.theme) theme(w, sea.theme)
        if (sea.hero) {
            for (const k of ['subtitle', 'title', 'alt']) if (sea.hero[k]) text(`${w} – ${k === 'alt' ? 'mô tả ảnh' : k === 'title' ? 'slogan' : 'dòng chữ nhỏ'}`, sea.hero[k])
            if (sea.hero.image) images(w, sea.hero.image)
        }
        if (sea.hero && sea.hero.overlayOpacity != null && !(sea.hero.overlayOpacity >= 0.3 && sea.hero.overlayOpacity <= 0.7)) e.push(`${w}: độ đậm lớp phủ trong khoảng 0.3 – 0.7`)
        if (sea.banner) {
            text(`${w} – thông báo`, sea.banner.text)
            const hasDays = Object.values(sea.banner.text || {}).some(t => t.includes('{days}'))
            const cd = sea.banner.countdown
            if (hasDays && !cd) e.push(`${w}: thông báo có {days} thì cần chọn đếm ngược (ngày hoặc sự kiện)`)
            if (cd && !hasDays && !cd.label) e.push(`${w}: nhập tên sự kiện đếm ngược, hoặc đặt {days} vào chữ thông báo`)
            if (sea.banner.textAfter && !hasDays) e.push(`${w}: chữ thay thế chỉ dùng khi thông báo có {days}`)
            if (sea.banner.textAfter) text(`${w} – chữ thay thế`, sea.banner.textAfter)
            if (cd && cd.event && !(site.eventDates || {})[cd.event]) e.push(`${w}: sự kiện "${cd.event}" chưa có trong Ngày sự kiện (tab Mặc định)`)
            if (cd && cd.maxDays != null && !(Number.isInteger(cd.maxDays) && cd.maxDays >= 1 && cd.maxDays <= 366)) e.push(`${w}: số ngày tối đa là số nguyên 1 – 366`)
            if (sea.banner.link && !LINK_RE.test(sea.banner.link)) e.push(`${w}: liên kết thông báo phải dạng diem-den/<mã>/index.html, thang/9/index.html… hoặc https://…`)
            if (cd && cd.date !== undefined && !DAY_RE.test(cd.date)) e.push(`${w}: ngày đếm ngược dạng MM-DD hoặc YYYY-MM-DD`)
            if (cd && cd.label) text(`${w} – tên sự kiện đếm ngược`, cd.label)
        }
        if (sea.featured) {
            featured(w, sea.featured)
            text(`${w} – tiêu đề mục nổi bật`, sea.featuredTitle, true)
            sea.featured.filter(id => !ids.has(id)).forEach(id => e.push(`${w}: điểm đến ${id} không tồn tại`))
        }
        if (sea.featuredTours && sea.featuredTours.length > 6) e.push(`${w}: chọn tối đa 6 tour nổi bật`)
    })
    for (const [k, list] of Object.entries(site.eventDates || {})) {
        if (!ID_RE.test(k)) e.push(`Ngày sự kiện: mã "${k}" chỉ gồm chữ thường không dấu, số, gạch nối`)
        if (!list.length) e.push(`Ngày sự kiện ${k}: chưa có ngày`)
        list.filter(d => !DAY_RE.test(d)).forEach(d => e.push(`Ngày sự kiện ${k}: "${d}" phải dạng YYYY-MM-DD hoặc MM-DD`))
    }
    if (site.seasonOverride) {
        if (!site.seasons.some(x => x.id === site.seasonOverride.id)) e.push('Override: chọn một mùa có thật')
        if (!/^20\d{2}-\d{2}-\d{2}$/.test(site.seasonOverride.until)) e.push('Override: nhập ngày kết thúc dạng YYYY-MM-DD')
        else if (site.seasonOverride.until < vnToday()) e.push('Override: ngày kết thúc đã qua – override sẽ không có tác dụng')
    }
    return e
}

function buildSiteFiles(site) {
    const text = `${JSON.stringify(site, null, 2)}\n`
    return text === state.texts.site ? {} : { [FILES.site]: text }
}

/*==================== GIAO DIỆN ====================*/
/*
 * Form khai báo bằng đặc tả trường: { type, path, label, ... }. Ô nhập mang data-path (JSON) và data-kind;
 * một bộ lắng nghe chung cập nhật state.bundle; thêm / xóa / đổi chỗ mục trong danh sách thì vẽ lại tab.
 */
function attrs(path, kind) {
    return `data-path="${esc(JSON.stringify(path))}" data-kind="${kind}"`
}

/* Gắn nhãn cho ô nhập (trình đọc màn hình): ô đơn → <label for>; ô nhiều phần (cặp Việt / Anh, khoảng giá, 5 thứ tiếng)
   → aria-label từng ô. Mã ô chỉ cần không trùng trong một lần vẽ. */
let fieldSeq = 0
const FIELD_SINGLE = new Set(['text', 'textarea', 'number', 'select', 'lines', 'image'])
function labelControls(type, input, id, label) {
    if (FIELD_SINGLE.has(type)) return input.replace(/<(input|select|textarea)\b/, m => `${m} id="${id}"`)
    const parts = type === 'pair' ? ['tiếng Việt', 'English'] : type === 'range' ? ['thấp', 'cao'] : type === 'price' ? ['giá thấp', 'giá cao']
        : type === 'langtext' ? SITE_LANGS.map(l => SITE_LANG_LABELS[l]) : null
    if (!parts || !label) return input
    let i = 0
    return input.replace(/<(input|textarea)\b(?![^>]*aria-label)/g, m => `${m} aria-label="${esc(`${label} – ${parts[i++] || ''}`)}"`)
}

function field(spec) {
    const b = state.bundle
    const v = spec.path ? get(b, spec.path) : undefined
    const fieldId = `f${++fieldSeq}`
    const label = spec.label ? `<label${FIELD_SINGLE.has(spec.type) ? ` for="${fieldId}"` : ` id="${fieldId}-l"`}>${esc(spec.label)}</label>` : ''
    const help = spec.help ? `<div class="field__help">${spec.help}</div>` : ''
    const src = spec.src !== undefined ? `<div class="field__src">🇻🇳 ${esc(spec.src) || '<em>(trống)</em>'}</div>` : ''
    let input = ''
    switch (spec.type) {
        case 'text':
            input = `<input type="text" ${attrs(spec.path, 'text')} value="${esc(v)}"${spec.placeholder ? ` placeholder="${esc(spec.placeholder)}"` : ''}${spec.list ? ` list="${spec.list}"` : ''}>`
            if (spec.list === 'icon-list') input = `<div class="icon-field">${iconPreview(v)}${input}</div>`
            break
        case 'textarea':
            input = `<textarea ${attrs(spec.path, 'text')} rows="${spec.rows || 3}">${esc(v)}</textarea>`
            break
        case 'number':
            input = `<input type="number" ${attrs(spec.path, 'number')} value="${esc(v)}" step="${spec.step || 'any'}">`
            break
        case 'select':
            input = `<select ${attrs(spec.path, spec.numeric ? 'number' : 'text')}${spec.rerender ? ' data-rerender' : ''}>${Object.entries(spec.options).map(([k, l]) => `<option value="${esc(k)}"${String(v) === String(k) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`
            break
        case 'checks': {
            const many = Object.keys(spec.options).length > 15
            const key = esc(JSON.stringify(spec.path))
            const picked = (v || []).length
            input = `${many ? `<div class="checks-tools"><input type="search" class="checks-filter" data-filter-for="${key}" placeholder="Lọc nhanh trong ${Object.keys(spec.options).length} mục…" aria-label="Lọc nhanh"><span class="muted small" aria-live="polite">Đã chọn ${picked}</span></div>` : ''}<div class="checks"${many ? ` data-filter-key="${key}"` : ''}>${Object.entries(spec.options).map(([k, l]) => `<label><input type="checkbox" ${attrs(spec.path, spec.numeric ? 'check-number' : 'check')} value="${esc(k)}"${(v || []).map(String).includes(String(k)) ? ' checked' : ''}> ${esc(l)}</label>`).join('')}</div>`
            break
        }
        case 'lines':
            input = `<textarea ${attrs(spec.path, 'lines')} rows="${Math.max(3, (v || []).length + 1)}">${esc((v || []).join('\n'))}</textarea>`
            break
        case 'pair':
            input = `<div class="grid grid--2">
                <div>${spec.multiline ? `<textarea ${attrs([...spec.path, 0], 'text')} rows="2" placeholder="Tiếng Việt">${esc(v?.[0])}</textarea>` : `<input type="text" ${attrs([...spec.path, 0], 'text')} value="${esc(v?.[0])}" placeholder="Tiếng Việt">`}</div>
                <div>${spec.multiline ? `<textarea ${attrs([...spec.path, 1], 'text')} rows="2" placeholder="English">${esc(v?.[1])}</textarea>` : `<input type="text" ${attrs([...spec.path, 1], 'text')} value="${esc(v?.[1])}" placeholder="English">`}</div>
            </div>`
            break
        case 'range':
            input = `<div class="grid grid--2">
                <input type="number" ${attrs([...spec.path, 0], 'number')} value="${esc(v?.[0])}" step="1000" placeholder="${esc(spec.low || 'Thấp')}">
                <input type="number" ${attrs([...spec.path, 1], 'number')} value="${esc(v?.[1])}" step="1000" placeholder="${esc(spec.high || 'Cao')}">
            </div>`
            break
        case 'price': {
            const [lo, hi] = Array.isArray(v) ? v : [v, '']
            input = `<div class="grid grid--2">
                <input type="number" ${attrs(spec.path, 'price-lo')} value="${esc(lo)}" step="1000" placeholder="Giá (hoặc giá thấp)">
                <input type="number" ${attrs(spec.path, 'price-hi')} value="${esc(hi)}" step="1000" placeholder="Giá cao (để trống nếu một giá)">
            </div>`
            break
        }
        case 'image': {
            const file = Array.isArray(v) ? v.join(' | ') : v || ''
            const first = file.split('|')[0].trim()
            input = `<div class="img-input"><input type="text" ${attrs(spec.path, spec.multi ? 'files' : 'text')} value="${esc(file)}" placeholder="Tên file trên Wikimedia Commons, vd. Hoi An Ancient Town.jpg">
                <button type="button" class="btn btn--ghost btn--sm" data-img-search="${esc(JSON.stringify(spec.path))}" data-multi="${spec.multi ? '1' : ''}" data-query="${esc(spec.query !== undefined ? spec.query : imageQuery(spec.path))}">🔍 Tìm ảnh</button></div>
                ${first ? `<a href="${commonsPage(first)}" target="_blank" rel="noopener" aria-label="Mở ${esc(first)} trên Wikimedia Commons"><img class="thumb" src="${thumbUrl(first)}" alt="" loading="lazy" onerror="this.classList.add('thumb--missing');this.alt='Không tìm thấy ảnh trên Commons'"></a>` : ''}`
            break
        }
        case 'langtext':
            input = `<div class="grid grid--langs">${SITE_LANGS.map(l => `<div><span class="field__lang">${SITE_LANG_LABELS[l]}</span>${spec.multiline
                ? `<textarea ${attrs([...spec.path, l], 'text')} rows="${spec.rows || 3}">${esc(v?.[l])}</textarea>`
                : `<input type="text" ${attrs([...spec.path, l], 'text')} value="${esc(v?.[l])}">`}</div>`).join('')}</div>`
            break
        case 'bool':
            input = `<label class="checks"><input type="checkbox" ${attrs(spec.path, 'bool')}${v ? ' checked' : ''}> ${esc(spec.text || '')}</label>`
            break
        case 'theme':
            input = themeField(spec.path, v)
            break
        case 'verify': {
            const old = monthsAgo(v) > 12
            input = `<div class="verify"><span class="${old ? 'text-bad' : 'muted'}">${v ? `Kiểm tra lần cuối: ${esc(v)}${old ? ' (quá 12 tháng)' : ''}` : 'Chưa ghi tháng kiểm tra'}</span>
                ${v === MONTH() ? '<span class="chip chip--ok">✓ Đã kiểm tra tháng này</span>' : `<button type="button" class="btn btn--ghost btn--sm" data-verify="${esc(JSON.stringify(spec.path))}">✓ Vẫn đúng – đánh dấu đã kiểm tra</button>`}</div>`
            break
        }
        case 'list':
            return listField(spec, v || [])
        case 'group':
            return `<div class="grid grid--${spec.cols || 2}">${spec.fields.map(field).join('')}</div>`
        case 'html':
            return spec.html
        default:
            input = ''
    }
    if (spec.label) input = labelControls(spec.type, input, fieldId, spec.label)
    return `<div class="field"${spec.type === 'checks' && spec.label ? ` role="group" aria-labelledby="${fieldId}-l"` : ''}>${label}${src}${input}${help}</div>`
}

/*---------- Chứng nhận xanh / badge (xem trang Tiêu chí badge) ----------*/
const CERT_OPTIONS = {
    'travelife': 'Travelife (bên thứ ba)',
    'green-key': 'Green Key (bên thứ ba)',
    'bong-sen-xanh': 'Bông Sen Xanh (bên thứ ba)',
    'vita-green': 'VITA Green (bên thứ ba)',
    'tinh-da-nang': 'Lưu trú xanh Đà Nẵng (bên thứ ba)',
    'cong-dong': 'Cộng đồng – Việt Travel tự đánh giá',
    'eco': 'Eco – Việt Travel tự đánh giá',
}
/* Còn bao nhiêu tháng trước khi badge tự ẩn (12 tháng từ lần xác minh hoặc tới tháng hết hạn) */
function certMonthsLeft(c) {
    if (!/^\d{4}-\d{2}$/.test(c.verifiedAt || '')) return -1
    const num = ym => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1
    const last = Math.min(num(c.verifiedAt) + 11, /^\d{4}-\d{2}$/.test(c.expires || '') ? num(c.expires) : Infinity)
    return last - num(MONTH())
}
function certWarning(list = []) {
    if (!list.length) return ''
    const left = Math.min(...list.map(certMonthsLeft))
    return left < 0 ? ' · ⚠ badge đã ẩn (hết hạn)' : left <= 1 ? ' · ⚠ badge sắp hết hạn' : ` · ${list.length} chứng nhận`
}
function certificationsField(path) {
    return { type: 'list', path, label: 'Chứng nhận xanh / badge', addLabel: 'Thêm chứng nhận',
        help: 'Chỉ nhập khi đã tự tra cứu tại nguồn. Badge tự ẩn sau 12 tháng kể từ tháng xác minh hoặc khi quá tháng hết hạn – xác minh lại thì sửa tháng xác minh.',
        newItem: () => ({ scheme: 'cong-dong', verifiedAt: MONTH(), proof: '', verifiedBy: '' }),
        itemLabel: c => `${CERT_OPTIONS[c.scheme] || c.scheme}${certMonthsLeft(c) < 0 ? ' · ⚠ đã ẩn' : certMonthsLeft(c) <= 1 ? ' · ⚠ sắp hết hạn' : ''}`,
        fields: j => [
            { type: 'group', fields: [
                { type: 'select', path: [...path, j, 'scheme'], label: 'Loại', options: CERT_OPTIONS },
                { type: 'text', path: [...path, j, 'level'], label: 'Hạng (tùy chọn)', placeholder: 'vd. 4 bông sen' },
            ] },
            { type: 'group', cols: 3, fields: [
                { type: 'text', path: [...path, j, 'verifiedAt'], label: 'Tháng xác minh', placeholder: 'YYYY-MM' },
                { type: 'text', path: [...path, j, 'expires'], label: 'Hết hạn (tùy chọn)', placeholder: 'YYYY-MM' },
                { type: 'text', path: [...path, j, 'verifiedBy'], label: 'Người xác minh' },
            ] },
            { type: 'text', path: [...path, j, 'proof'], label: 'Bằng chứng (link https)', help: 'Trang tra cứu của tổ chức cấp, hoặc ảnh giấy chứng nhận đã đăng' },
        ] }
}

/* Mục danh sách thu gọn được (nhớ trạng thái mở theo đường dẫn); danh sách ngắn mở sẵn */
function listField(spec, items) {
    const path = spec.path
    const rows = items.map((item, i) => {
        if (spec.filter && !spec.filter(item)) return ''
        const key = JSON.stringify([...path, i])
        const open = state.open.has(key) ? state.open.get(key) : (spec.filter ? items.filter(spec.filter).length : items.length) <= 3
        const label = spec.itemLabel ? spec.itemLabel(item, i) : `#${i + 1}`
        const short = String(label).length > 60 ? `${String(label).slice(0, 59)}…` : label
        /* Nút lên / xuống nằm cạnh <details> (không trong <summary> – nút lồng trong nút khó dùng với bàn phím, trình đọc màn hình) */
        const tools = spec.fixed || spec.filter ? '' : `<span class="list__tools">
                    <button type="button" class="icon-btn" data-op="up" ${attrs([...path, i], 'op')} title="Lên" aria-label="Đưa ${esc(short)} lên"${i === 0 ? ' disabled' : ''}>↑</button>
                    <button type="button" class="icon-btn" data-op="down" ${attrs([...path, i], 'op')} title="Xuống" aria-label="Đưa ${esc(short)} xuống"${i === items.length - 1 ? ' disabled' : ''}>↓</button>
                </span>`
        return `
        <div class="list__row${tools ? ' list__row--tools' : ''}"${spec.flag && spec.flag(item) ? ' data-flag' : ''}>
        <details class="list__item" data-key="${esc(key)}"${open ? ' open' : ''}>
            <summary class="list__head">
                <span class="list__label"><span class="list__num">${i + 1}</span>${esc(label)}</span>
            </summary>
            <div class="list__body">${spec.fields(i).map(field).join('')}
                ${spec.fixed ? '' : `<div class="list__foot"><button type="button" class="btn btn--ghost btn--sm btn--danger" data-op="del" ${attrs([...path, i], 'op')}>Xóa mục này</button></div>`}</div>
        </details>${tools}</div>`
    }).join('')
    return `<div class="field">
        ${spec.label ? `<h3>${esc(spec.label)}</h3>` : ''}
        ${spec.help ? `<div class="field__help">${spec.help}</div>` : ''}
        ${spec.search ? `<div class="list-tools" data-list-tools="${esc(JSON.stringify(path))}${spec.filter ? `:${esc(spec.searchKey || '')}` : ''}">
            <input type="search" class="list-search" placeholder="Tìm theo tên…" aria-label="Tìm theo tên">
            ${spec.flagLabel ? `<label class="checks"><input type="checkbox" class="list-flag"> ${esc(spec.flagLabel)}</label>` : ''}
            <span class="muted small list-tools__count" aria-live="polite"></span>
        </div>` : ''}
        <div class="list">${rows || '<p class="muted small">Chưa có mục nào.</p>'}</div>
        ${spec.fixed ? '' : `<p><button type="button" class="btn btn--ghost btn--sm" data-op="add" data-template="${esc(JSON.stringify(spec.newItem()))}" ${attrs(path, 'op')}>+ ${esc(spec.addLabel || 'Thêm')}</button></p>`}
    </div>`
}

/*---------- Chọn màu (giao diện & mùa) ----------*/
/* Mức dễ đọc theo độ tương phản thấp nhất: build chặn khi < 4.5:1, trang quản trị khuyên ≥ 5:1 để có khoảng an toàn */
const SAFE_CONTRAST = 5
function contrastLevel(ratio) {
    if (ratio < 4.5) return ['bad', 'Chưa đạt – chữ khó đọc, build sẽ báo lỗi']
    if (ratio < SAFE_CONTRAST) return ['warn', 'Sát ngưỡng – đạt tối thiểu nhưng chữ hơi nhạt, nên chỉnh thêm']
    if (ratio < 7) return ['ok', 'Tốt – dễ đọc ở nền sáng lẫn nền tối']
    return ['ok', 'Rất dễ đọc']
}
/* Cặp màu gần nhất (đổi ít độ nhất, chỉ đổi một màu) đạt ≥ 5:1 */
function nearestSafeTheme({ hue, accentHue }) {
    const wrap = v => ((v % 360) + 360) % 360
    for (let d = 1; d <= 180; d++) {
        for (const t of [{ hue, accentHue: wrap(accentHue + d) }, { hue, accentHue: wrap(accentHue - d) }, { hue: wrap(hue + d), accentHue }, { hue: wrap(hue - d), accentHue }]) {
            if (minContrast(t) >= SAFE_CONTRAST) return t
        }
    }
    return null
}
function themePreview({ hue, accentHue }, path) {
    const t = { hue: Number(hue), accentHue: Number(accentHue) }
    const issues = contrastIssues(t)
    const pairs = contrastPairs(t)
    const weakest = pairs.reduce((a, b) => (b.ratio < a.ratio ? b : a))
    const [level, text] = contrastLevel(weakest.ratio)
    const fix = level === 'ok' ? null : nearestSafeTheme(t)
    const meter = `<div class="tp__meter tp__meter--${level}" role="status">
            <span class="tp__ratio">${weakest.ratio.toFixed(2).replace('.', ',')}:1</span>
            <span class="tp__bar" aria-hidden="true"><i style="width:${Math.min(100, (weakest.ratio / 7) * 100).toFixed(0)}%"></i><b style="left:${((4.5 / 7) * 100).toFixed(0)}%"></b><b style="left:${((SAFE_CONTRAST / 7) * 100).toFixed(0)}%"></b></span>
            <span class="tp__level"><strong>${text}</strong><span class="small">Thấp nhất: ${esc(weakest.label.toLowerCase())}</span></span>
            ${fix && path ? `<button type="button" class="btn btn--ghost btn--sm" data-preset="${fix.hue},${fix.accentHue}" data-path="${esc(JSON.stringify(path))}" title="Màu ${fix.hue} / nhấn ${fix.accentHue} – tương phản ${minContrast(fix).toFixed(1)}:1">Dùng màu gần nhất đạt chuẩn (${fix.hue} / ${fix.accentHue})</button>` : ''}
        </div>`
    return `${meter}<div class="tp" style="--h:${t.hue};--a:${t.accentHue}">
            <div class="tp__box tp__box--light"><span class="tp__sub">Chữ nhấn</span><strong class="tp__title">Tiêu đề trang</strong><span class="tp__text">Chữ nội dung thường</span><span class="tp__btn">Nút bấm</span></div>
            <div class="tp__box tp__box--dark"><span class="tp__sub">Chữ nhấn</span><strong class="tp__title">Chế độ tối</strong><span class="tp__text">Chữ nội dung thường</span><span class="tp__btn">Nút bấm</span></div>
        </div>
        <div class="tp__issues">${issues.length ? `<div class="errors">⚠ Chưa đủ tương phản (chữ khó đọc) – chọn màu khác:<ul>${issues.map(m => `<li>${esc(m)}</li>`).join('')}</ul></div>` : level === 'warn' ? '' : '<p class="small tp__ok">✔ Độ tương phản đạt chuẩn WCAG AA</p>'}</div>`
}

/* Thẻ mẫu màu: mô phỏng thu nhỏ đầu trang + tiêu đề + nút + chữ nhấn, kèm điểm tương phản */
function presetCard([name, h, a], path, current) {
    const ratio = minContrast({ hue: h, accentHue: a })
    const on = current.hue === h && current.accentHue === a
    return `<button type="button" class="pcard${on ? ' is-on' : ''}" data-preset="${h},${a}" data-path="${esc(JSON.stringify(path))}" aria-pressed="${on}" title="${esc(name)} – màu ${h} / nhấn ${a}">
        <span class="pcard__mock" style="--h:${h};--a:${a}" aria-hidden="true">
            <span class="pcard__bar"><span class="pcard__logo"></span><span class="pcard__nav"></span></span>
            <span class="pcard__body"><span class="pcard__sub">Mùa đẹp</span><span class="pcard__title">Việt Travel</span><span class="pcard__btn">Khám phá</span></span>
            <span class="pcard__dark"><span class="pcard__dark-sub">Nhấn</span><span class="pcard__dark-text">Tối</span></span>
        </span>
        <span class="pcard__name">${esc(name)}</span>
        <span class="pcard__ratio">${on ? '✓ Đang dùng · ' : ''}Tương phản ${ratio.toFixed(1).replace('.', ',')}:1</span>
    </button>`
}

function themeField(path, t) {
    /* Đang sửa một mùa: đưa nhóm mẫu hợp với tháng của mùa đó lên đầu */
    const season = path[1] === 'seasons' ? state.bundle.site.seasons[path[2]] : null
    const hint = season ? seasonGroupOf(season.from) : ''
    const groups = [...THEME_GROUPS].sort((x, y) => (y[0] === hint) - (x[0] === hint))
    const presets = groups.map(([key, label, list]) => `<div class="pgroup">
            <h4 class="pgroup__title">${esc(label)}${key === hint ? ' <span class="chip chip--info">Gợi ý cho mùa này</span>' : ''}</h4>
            <div class="pgroup__list">${list.map(p => presetCard(p, path, t)).join('')}</div>
        </div>`).join('')
    return `<div class="theme-field">
        <details class="presets">
            <summary>Bảng màu mẫu (${THEME_GROUPS.reduce((n, g) => n + g[2].length, 0)} mẫu) – ${(cur => cur ? `đang dùng <strong>${esc(cur[0])}</strong>` : 'đang dùng màu tự chọn')(THEME_GROUPS.flatMap(g => g[2]).find(([, h, a]) => h === t.hue && a === t.accentHue))} · bấm để mở và áp dụng mẫu khác</summary>
            ${presets}
        </details>
        <div class="grid grid--2">
            <div><span class="field__lang">Màu chủ đạo (nút, tiêu đề, nền) – <output data-out="hue">${t.hue}</output></span>
                <input type="range" class="hue-range" min="0" max="359" ${attrs([...path, 'hue'], 'number')} value="${t.hue}"></div>
            <div><span class="field__lang">Màu nhấn (chữ nhỏ, sao đánh giá) – <output data-out="accentHue">${t.accentHue}</output></span>
                <input type="range" class="hue-range" min="0" max="359" ${attrs([...path, 'accentHue'], 'number')} value="${t.accentHue}"></div>
        </div>
        <div class="theme-preview">${themePreview(t, path)}</div>
    </div>`
}

/*---------- Tab của trang Giao diện & mùa ----------*/
const destOptions = () => Object.fromEntries(state.data.destinations.destinations.map(d => [d.id, d.name]))
const SLOGAN_HELP = 'Xuống dòng = xuống dòng trên trang; <code>*chữ*</code> = in đậm. Tiếng Việt và tiếng Anh bắt buộc; ngôn ngữ để trống sẽ hiện tiếng Anh.'
const LINK_HELP = 'Trang trong site, vd. <code>diem-den/mu-cang-chai/index.html</code>, <code>thang/9/index.html</code>, <code>chu-de/bien/index.html</code>, <code>le-hoi/index.html</code>, <code>ke-hoach/index.html</code> – hoặc địa chỉ <code>https://…</code>. Để trống = chỉ hiện chữ.'

/* Mùa đang chạy hôm nay che những phần nào của nội dung mặc định (màu, slogan, ảnh bìa…) */
function seasonOverrideNotice() {
    const live = liveSeason(state.bundle.site.seasons, state.bundle.site.override)
    if (!live) return ''
    const i = live.index
    const sea = state.bundle.site.seasons[i]
    const filled = v => (typeof v === 'string' ? v.trim() : v && Object.values(v).some(x => String(x || '').trim()))
    const parts = [
        sea.useTheme && 'màu giao diện',
        filled(sea.hero.title) && 'slogan',
        filled(sea.hero.subtitle) && 'dòng chữ nhỏ',
        filled(sea.hero.image) && 'ảnh bìa',
        sea.featured.length && 'điểm đến nổi bật',
        filled(sea.featuredTitle) && 'tiêu đề mục nổi bật',
    ].filter(Boolean)
    if (!parts.length) return ''
    return `<div class="notice notice--warn"><span><b>Mùa "${esc(sea.name || sea.id)}" đang chạy hôm nay (${live.why === 'override' ? 'do override' : `${esc(sea.from)} → ${esc(sea.to)}`})</b>
        nên site đang hiện <b>${parts.join(', ')}</b> của mùa này, không phải phần mặc định bên dưới.
        Sửa ở đây chỉ thấy khi hết mùa – muốn đổi ngay thì sửa trong tab của mùa (hoặc bỏ phần đó / tắt mùa).</span>
        <button type="button" class="btn btn--ghost btn--sm" data-tab="s${i}">Sửa mùa "${esc(sea.name || sea.id)}"</button>
        <a href="${SITE_URL}?season=none" target="_blank" rel="noopener">Xem bản mặc định trên site ↗</a></div>`
}

/* Trạng thái: mùa đang hiện, lý do, quý hiện tại và số ngày tới quý sau (giờ Việt Nam) */
function seasonStatus() {
    const site = state.bundle.site
    const today = vnToday()
    const live = liveSeason(site.seasons, site.override, today)
    const sea = live && site.seasons[live.index]
    const { q, next, days } = quarterStatus(today)
    const fmt = iso => iso.split('-').reverse().join('/')
    const why = !live ? 'không mùa nào khớp ngày – đang dùng nội dung mặc định'
        : live.why === 'override' ? `do override tới hết ${fmt(site.override.until)}`
        : `theo ngày (${esc(sea.from)} → ${esc(sea.to)})`
    return `<div class="season-status">
        <div><span class="muted small">Hôm nay (giờ Việt Nam)</span><b>${fmt(today)} · Quý ${q}</b></div>
        <div><span class="muted small">Site đang hiện</span><b>${live ? `● ${esc(sea.name || sea.id)}` : 'Mặc định'}</b><span class="muted small">${why}</span></div>
        <div><span class="muted small">Sang quý ${q === 4 ? 1 : q + 1}</span><b>còn ${days} ngày</b><span class="muted small">từ ${fmt(next)}</span></div>
    </div>`
}

/* Override: ép cả site hiện một mùa tới ngày kết thúc (tự hết hạn) */
function overrideFields() {
    const o = state.bundle.site.override
    const options = Object.fromEntries(state.bundle.site.seasons.map(x => [x.id, x.name || x.id || 'Mùa mới']))
    const expired = o.on && o.until && o.until < vnToday()
    return [
        { type: 'html', html: `<h3>Override</h3><p class="muted small">Ép cả site hiện một mùa, bỏ qua ngày của mùa – vd. chạy chiến dịch Tết sớm. Override tự hết hạn sau ngày kết thúc để không quên tắt. Có hiệu lực sau khi merge PR.</p>` },
        { type: 'group', cols: 3, fields: [
            { type: 'select', path: ['site', 'override', 'id'], label: 'Mùa', options },
            { type: 'text', path: ['site', 'override', 'until'], label: 'Tới hết ngày', placeholder: 'YYYY-MM-DD' },
            { type: 'text', path: ['site', 'override', 'note'], label: 'Lý do (chỉ hiện ở đây)', placeholder: 'vd. Chạy chiến dịch Tết sớm' },
        ] },
        { type: 'html', html: `<div class="toolbar">
            <span class="badge ${o.on && !expired ? 'badge--ok' : 'badge--miss'}">${o.on ? (expired ? 'Override đã hết hạn' : 'Override đang bật') : 'Không override'}</span>
            <button type="button" class="btn btn--sm" data-override="on"${o.on ? ' disabled' : ''}>Kích hoạt override</button>
            <button type="button" class="btn btn--ghost btn--sm" data-override="off"${o.on ? '' : ' disabled'}>Xóa override</button>
        </div>` },
    ]
}

function siteGeneralFields() {
    return [
        { type: 'html', html: seasonStatus() },
        { type: 'html', html: seasonOverrideNotice() },
        { type: 'html', html: seasonReachNotice() },
        ...overrideFields(),
        { type: 'html', html: '<h3>Ngày sự kiện (cho đếm ngược {days})</h3>' },
        { type: 'textarea', path: ['site', 'eventDates'], label: 'Mỗi dòng một sự kiện: mã: ngày, ngày…', rows: 3,
            help: 'vd. <code>tet: 2027-02-06, 2028-01-26</code> (Tết âm lịch ghi từng năm – đối chiếu lịch âm chính thức) hoặc <code>quoc-khanh: 09-02</code> (lặp mỗi năm). Mùa chọn sự kiện ở mục Đếm ngược; site tự lấy lần gần nhất.' },
        { type: 'html', html: '<h3>Nội dung mặc định</h3>' },
        { type: 'html', html: '<p class="muted small">Áp dụng khi không có mùa nào đang chạy. Mỗi mùa (tab bên cạnh) có thể đổi màu, slogan, ảnh bìa, thêm dải thông báo và danh sách điểm đến nổi bật trong khoảng ngày của nó – site tự đổi theo ngày, không cần build lại.</p>' },
        { type: 'theme', path: ['site', 'theme'], label: 'Màu giao diện' },
        { type: 'langtext', path: ['site', 'hero', 'subtitle'], label: 'Dòng chữ nhỏ trên slogan' },
        { type: 'langtext', path: ['site', 'hero', 'title'], label: 'Slogan (tiêu đề lớn trang chủ)', multiline: true, help: SLOGAN_HELP },
        { type: 'image', path: ['site', 'hero', 'image'], label: 'Ảnh bìa trang chủ (ảnh ngang, nhiều ảnh dự phòng: ngăn cách bằng |)', multi: true },
        { type: 'langtext', path: ['site', 'hero', 'alt'], label: 'Mô tả ảnh bìa' },
        { type: 'langtext', path: ['site', 'featuredTitle'], label: 'Tiêu đề mục "điểm đến nổi bật"', multiline: true, rows: 2, help: SLOGAN_HELP },
        { type: 'checks', path: ['site', 'featured'], label: 'Điểm đến nổi bật (3 – 12, hiện theo thứ tự tích chọn)', options: destOptions() },
    ]
}

function seasonFields(i) {
    const sea = state.bundle.site.seasons[i]
    const n = state.bundle.site.seasons.length
    const current = liveSeason(state.bundle.site.seasons, state.bundle.site.override)
    const live = !!current && current.index === i
    const issue = seasonIssue(state.bundle.site.seasons, i, seasonCoverage(state.bundle.site.seasons))
    const base = ['site', 'seasons', i]
    const events = Object.keys(parseEventDates(state.bundle.site.eventDates))
    const tourOptions = Object.fromEntries(state.data.tours.tours.map(x => [x.id, x.name[0]]))
    return [
        { type: 'html', html: `<div class="toolbar">
                <span class="badge ${live ? 'badge--ok' : 'badge--miss'}">${live ? (current.why === 'override' ? 'Đang chạy (override)' : 'Đang chạy hôm nay') : !sea.enabled ? 'Đang tắt' : issue && issue.level === 'warn' ? 'Không bao giờ hiện' : 'Chưa tới'}</span>
                ${ID_RE.test(sea.id) ? `<a href="${SITE_URL}?season=${sea.id}" target="_blank" rel="noopener">Xem thử trên site ↗</a><span class="muted small">(mùa mới / thay đổi chỉ thấy sau khi merge PR)</span>` : ''}
                <span style="margin-left:auto"></span>
                <button type="button" class="icon-btn" data-season-op="up" data-index="${i}"${i === 0 ? ' disabled' : ''} title="Ưu tiên hơn">↑ Ưu tiên</button>
                <button type="button" class="icon-btn" data-season-op="down" data-index="${i}"${i === n - 1 ? ' disabled' : ''}>↓</button>
                <button type="button" class="icon-btn icon-btn--danger" data-season-op="del" data-index="${i}">Xóa mùa</button>
            </div>
            <p class="muted small">Mùa đứng trước được ưu tiên khi trùng ngày. Ô nào để trống thì dùng nội dung mặc định.</p>
            ${issue ? `<div class="notice ${issue.level === 'warn' ? 'notice--warn' : ''}"><span>${issue.text}</span></div>` : ''}
            ${seasonChecklistHtml(sea)}` },
        { type: 'group', fields: [
            { type: 'text', path: [...base, 'name'], label: 'Tên mùa / chiến dịch (chỉ hiện ở đây)', placeholder: 'vd. Tết 2027' },
            { type: 'text', path: [...base, 'id'], label: 'Mã (dùng để xem thử ?season=…)', placeholder: 'vd. tet-2027' },
        ] },
        { type: 'group', cols: 3, fields: [
            { type: 'text', path: [...base, 'from'], label: 'Từ ngày', placeholder: 'MM-DD hoặc YYYY-MM-DD', help: 'MM-DD lặp lại hằng năm (vd. 12-20 → 01-05 vắt qua năm mới); YYYY-MM-DD chỉ một lần (Tết âm lịch).' },
            { type: 'text', path: [...base, 'to'], label: 'Đến ngày', placeholder: 'MM-DD hoặc YYYY-MM-DD' },
            { type: 'bool', path: [...base, 'enabled'], label: 'Trạng thái', text: 'Bật (tự chạy theo ngày)' },
        ] },
        { type: 'html', html: '<h3>Màu</h3>' },
        { type: 'bool', path: [...base, 'useTheme'], text: 'Đổi màu giao diện trong mùa này (mọi trang)' },
        ...(sea.useTheme ? [{ type: 'theme', path: [...base, 'theme'] }] : []),
        { type: 'html', html: '<h3>Trang chủ</h3>' },
        { type: 'langtext', path: [...base, 'hero', 'subtitle'], label: 'Dòng chữ nhỏ trên slogan' },
        { type: 'langtext', path: [...base, 'hero', 'title'], label: 'Slogan', multiline: true, help: SLOGAN_HELP },
        { type: 'image', path: [...base, 'hero', 'image'], label: 'Ảnh bìa (để trống = ảnh mặc định)', multi: true },
        { type: 'langtext', path: [...base, 'hero', 'alt'], label: 'Mô tả ảnh bìa' },
        { type: 'group', fields: [
            { type: 'select', path: [...base, 'hero', 'overlayOpacity'], label: 'Lớp phủ tối trên ảnh bìa', options: { '': 'Mặc định (0.45)', 0.3: '0.3 – nhạt', 0.4: '0.4', 0.45: '0.45', 0.5: '0.5', 0.55: '0.55', 0.6: '0.6', 0.7: '0.7 – đậm' }, help: 'Ảnh sáng (biển, tuyết) nên đậm hơn để chữ trắng dễ đọc.' },
            { type: 'select', path: [...base, 'hero', 'textColor'], label: 'Màu chữ trên ảnh bìa', options: { '': 'Trắng (mặc định)', '#ffffff': 'Trắng', '#fff4d6': 'Trắng kem' } },
        ] },
        { type: 'langtext', path: [...base, 'banner', 'text'], label: 'Dải thông báo trên slogan (để trống = không hiện)', help: 'Viết <code>{days}</code> để chèn số ngày tới ngày đếm ngược, vd. <code>Còn {days} ngày đến Tết</code>.' },
        { type: 'langtext', path: [...base, 'banner', 'textAfter'], label: 'Chữ thay thế khi {days} không dùng được (đã qua / còn quá xa)', help: 'Để trống = ẩn dải thông báo lúc đó.' },
        { type: 'text', path: [...base, 'banner', 'link'], label: 'Liên kết của thông báo', list: 'link-list', help: LINK_HELP },
        { type: 'group', cols: 3, fields: [
            { type: 'select', path: [...base, 'countdown', 'event'], label: 'Đếm ngược tới sự kiện', options: { '': '— Không / theo ngày bên cạnh —', ...Object.fromEntries(events.map(k => [k, k])) }, rerender: true, help: 'Danh sách ở tab Mặc định → Ngày sự kiện.' },
            ...(sea.countdown.event ? [] : [{ type: 'text', path: [...base, 'countdown', 'date'], label: 'hoặc tới ngày', placeholder: 'vd. 2027-02-06 hoặc 12-25' }]),
            { type: 'text', path: [...base, 'countdown', 'maxDays'], label: 'Chỉ đếm khi còn ≤ (ngày)', placeholder: '120', help: 'Xa hơn thì dùng chữ thay thế.' },
        ] },
        { type: 'langtext', path: [...base, 'countdown', 'label'], label: 'Tên sự kiện (hiện "Tên: còn N ngày" cạnh thông báo – để trống nếu đã dùng {days})', help: 'vd. Tết Đinh Mùi / Lunar New Year' },
        { type: 'select', path: [...base, 'decor'], label: 'Hiệu ứng trang trí trên ảnh bìa', options: { '': 'Không có', 'hoa-dao': '🌸 Hoa đào rơi', 'hoa-mai': '🌼 Hoa mai rơi', 'la-vang': '🍂 Lá vàng rơi', tuyet: '❄ Tuyết rơi' }, help: 'Người xem tắt được; không hiện khi họ bật chế độ giảm chuyển động.' },
        { type: 'checks', path: [...base, 'featured'], label: 'Điểm đến nổi bật trong mùa (3 – 12, để trống = mặc định)', options: destOptions() },
        { type: 'langtext', path: [...base, 'featuredTitle'], label: 'Tiêu đề mục nổi bật trong mùa', multiline: true, rows: 2 },
        { type: 'checks', path: [...base, 'featuredTours'], label: 'Tour đưa lên đầu mục Tour & combo (tối đa 6, theo thứ tự tích chọn)', options: tourOptions },
    ]
}

function linkDatalist() {
    const links = ['ke-hoach/index.html', 'cam-nang/index.html', 'le-hoi/index.html',
        ...Array.from({ length: 12 }, (_, i) => `thang/${i + 1}/index.html`),
        ...Object.keys(state.data.destinations.categories).map(c => `chu-de/${c}/index.html`),
        ...state.data.destinations.destinations.map(d => `diem-den/${d.id}/index.html`)]
    return `<datalist id="link-list">${links.map(l => `<option value="${l}">`).join('')}</datalist>`
}

function currentTabs() {
    return MODES[state.mode] ? MODES[state.mode].tabs() : TABS
}

function siteTabs() {
    const tabs = { general: { label: 'Mặc định', fields: siteGeneralFields } }
    const current = liveSeason(state.bundle.site.seasons, state.bundle.site.override)
    const cover = seasonCoverage(state.bundle.site.seasons)
    state.bundle.site.seasons.forEach((sea, i) => {
        const live = !!current && current.index === i
        const issue = seasonIssue(state.bundle.site.seasons, i, cover)
        tabs[`s${i}`] = { label: `${live ? '● ' : ''}${(issue && issue.level === 'warn') || (sea.enabled && checklistFails(sea)) ? '⚠ ' : ''}${sea.name || 'Mùa mới'}`, fields: () => seasonFields(i) }
    })
    return tabs
}

/*==================== LỄ HỘI & SỰ KIỆN (data/events.json) ====================*/
const EVENT_TYPES = () => Object.fromEntries(Object.entries(state.data.events.eventTypes).map(([k, v]) => [k, v.label[0]]))
const MD_RE = /^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/

function toEditableEvents(data) {
    return {
        events: data.events.map(e => ({
            id: e.id, type: e.type, whereAll: e.where === 'all', where: e.where === 'all' ? [] : [...e.where],
            useDates: !!e.dates, dates: e.dates ? [...e.dates] : ['', ''], months: e.months ? [...e.months] : [], lunar: !!e.lunar,
            lunarDates: e.lunarDates ? [...e.lunarDates] : ['', ''], dateSource: e.dateSource || '',
            severe: !!e.severe, name: [...e.name], short: e.short ? [...e.short] : ['', ''], desc: [...e.desc], tip: [...e.tip],
        })),
    }
}

const newEvent = () => ({ id: '', type: 'festival', whereAll: false, where: [], useDates: false, dates: ['', ''], months: [], lunar: false, lunarDates: ['', ''], dateSource: '', severe: false, name: ['', ''], short: ['', ''], desc: ['', ''], tip: ['', ''] })

function fromEditableEvents(e) {
    const data = {
        $schema: state.data.events.$schema,
        eventTypes: state.data.events.eventTypes,
        events: e.events.map(x => {
            const out = { id: x.id.trim(), where: x.whereAll ? 'all' : x.where, type: x.type }
            if (x.useDates) out.dates = x.dates.map(d => String(d || '').trim())
            else out.months = x.months
            if (x.lunar && !x.useDates) {
                out.lunar = true
                /* Ngày âm cố định (tùy chọn): cần đủ cả hai ô */
                const ld = x.lunarDates.map(d => String(d || '').trim())
                if (ld.every(Boolean)) out.lunarDates = ld
            }
            const src = String(x.dateSource || '').trim()
            if (src && (out.dates || out.lunarDates)) out.dateSource = src
            if (x.severe && x.type === 'weather') out.severe = true
            out.name = x.name.map(t => String(t || '').trim())
            /* Nhãn ngắn trên lịch 12 tháng: bỏ trống cả hai ô = không có */
            const short = x.short.map(t => String(t || '').trim())
            if (short.some(Boolean)) out.short = short
            for (const k of ['desc', 'tip']) out[k] = x[k].map(t => String(t || '').trim())
            return out
        }),
    }
    return ordered(data, state.data.events)
}

function validateEvents(data) {
    const e = []
    const ids = new Set(state.data.destinations.destinations.map(d => d.id))
    const seen = new Set()
    data.events.forEach((x, i) => {
        const w = `Sự kiện ${i + 1} (${x.name[0] || x.id || 'mới'})`
        if (!ID_RE.test(x.id)) e.push(`${w}: mã chỉ gồm chữ thường không dấu, số, gạch nối`)
        if (seen.has(x.id)) e.push(`${w}: mã bị trùng`)
        seen.add(x.id)
        if (x.where !== 'all' && !x.where.length) e.push(`${w}: chọn "Cả nước" hoặc ít nhất một điểm đến`)
        if (x.where !== 'all') x.where.filter(id => !ids.has(id)).forEach(id => e.push(`${w}: điểm đến ${id} không tồn tại`))
        if (x.dates) {
            if (!x.dates.every(d => MD_RE.test(d))) e.push(`${w}: ngày dạng MM-DD (vd. 04-28)`)
        } else if (!x.months.length) e.push(`${w}: chọn ít nhất một tháng`)
        if (x.lunarDates) {
            if (!x.lunarDates.every(d => MD_RE.test(d) && Number(d.slice(3)) <= 30)) e.push(`${w}: ngày âm lịch dạng MM-DD, ngày ≤ 30 (vd. 01-06 là mùng 6 tháng Giêng)`)
            else if (x.lunarDates[0] > x.lunarDates[1]) e.push(`${w}: ngày âm lịch kết thúc phải sau ngày bắt đầu`)
        }
        if (x.dateSource && !/^https:\/\//.test(x.dateSource)) e.push(`${w}: nguồn ngày phải là link https://`)
        for (const [k, label] of [['name', 'tên'], ['desc', 'mô tả'], ['tip', 'lời khuyên']]) {
            if (!pairFilled(x[k])) e.push(`${w}: thiếu ${label} (tiếng Việt và tiếng Anh)`)
        }
        if (x.short && !pairFilled(x.short)) e.push(`${w}: nhãn ngắn cần đủ tiếng Việt và tiếng Anh (hoặc bỏ trống cả hai)`)
    })
    return e
}

function buildEventsFiles(data) {
    const text = `${JSON.stringify(data, null, 2)}\n`
    return text === state.texts.events ? {} : { [FILES.events]: text }
}

function eventFields(i) {
    const ev = state.bundle.events.events[i]
    const base = ['events', 'events', i]
    return [
        { type: 'group', cols: 3, fields: [
            { type: 'text', path: [...base, 'id'], label: 'Mã', placeholder: 'vd. le-hoi-hoa-ban' },
            { type: 'select', path: [...base, 'type'], label: 'Loại', options: EVENT_TYPES() },
            { type: 'bool', path: [...base, 'whereAll'], label: 'Nơi diễn ra', text: 'Cả nước (mọi điểm đến)' },
        ] },
        ...(ev.whereAll ? [] : [{ type: 'checks', path: [...base, 'where'], label: 'Điểm đến liên quan', options: destOptions() }]),
        { type: 'bool', path: [...base, 'useDates'], label: 'Thời gian', text: 'Ngày dương lịch cố định (bỏ chọn = theo tháng, dùng cho lễ âm lịch và các mùa)' },
        ...(ev.useDates ? [{ type: 'group', fields: [
            { type: 'text', path: [...base, 'dates', 0], label: 'Từ ngày (MM-DD)', placeholder: '04-28' },
            { type: 'text', path: [...base, 'dates', 1], label: 'Đến ngày (MM-DD)', placeholder: '05-03' },
        ] }] : [
            { type: 'checks', path: [...base, 'months'], label: 'Các tháng', options: MONTHS, numeric: true },
            { type: 'bool', path: [...base, 'lunar'], text: 'Theo âm lịch (ngày dương thay đổi mỗi năm)' },
            ...(ev.lunar ? [{ type: 'group', cols: 3, fields: [
                { type: 'text', path: [...base, 'lunarDates', 0], label: 'Từ ngày âm (MM-DD, tùy chọn)', placeholder: '01-06' },
                { type: 'text', path: [...base, 'lunarDates', 1], label: 'Đến ngày âm (MM-DD)', placeholder: '01-08' },
                { type: 'text', path: [...base, 'dateSource'], label: 'Nguồn ngày (link)', placeholder: 'https://…' },
            ] }] : []),
        ]),
        ...(ev.useDates ? [{ type: 'text', path: [...base, 'dateSource'], label: 'Nguồn ngày (link, tùy chọn)', placeholder: 'https://…' }] : []),
        ...(ev.type === 'weather' ? [{ type: 'bool', path: [...base, 'severe'], label: 'Mức độ', text: 'Nên tránh (bão, lũ, biển động) – lịch 12 tháng tô đỏ các tháng ngoài mùa đẹp' }] : []),
        { type: 'pair', path: [...base, 'name'], label: 'Tên sự kiện' },
        { type: 'pair', path: [...base, 'short'], label: 'Nhãn ngắn trên lịch 12 tháng (tùy chọn, vd. "Lúa chín")' },
        { type: 'pair', path: [...base, 'desc'], label: 'Mô tả', multiline: true },
        { type: 'pair', path: [...base, 'tip'], label: 'Lời khuyên cho du khách', multiline: true },
    ]
}

/* Lễ hội đi theo năm mà chưa có ngày cụ thể (dương hay âm) – site chỉ hiện theo tháng */
const eventUndatedRaw = x => x.type === 'festival' && !(x.dates && x.dates.every(Boolean)) && !(x.lunar && x.lunarDates && x.lunarDates.every(Boolean))
const eventUndated = x => x.type === 'festival' && !(x.useDates && x.dates.every(d => String(d || '').trim())) && !(x.lunar && x.lunarDates.every(d => String(d || '').trim()))

function eventsTabs() {
    const list = state.bundle.events.events
    const types = EVENT_TYPES()
    const tab = type => () => [
        { type: 'html', html: '<p class="muted small">Lễ hội, mùa cảnh sắc, nghỉ lễ và thời tiết cần lưu ý – hiện ở trang theo tháng, trang điểm đến (chọn tháng đi) và trình lập kế hoạch. Mỗi sự kiện có tên, mô tả, lời khuyên bằng tiếng Việt và tiếng Anh.</p>'
            + (type === 'festival' ? (n => n ? `<p class="muted small" data-undated>⚠ ${n} lễ hội chưa có ngày cụ thể (dương lịch hoặc âm lịch) – site chỉ ghi theo tháng. Thêm ngày khi có nguồn chính thức.</p>` : '')(list.filter(eventUndated).length) : '') },
        { type: 'list', path: ['events', 'events'], label: types[type] || 'Sự kiện', addLabel: 'Thêm sự kiện',
            newItem: () => ({ ...newEvent(), type }),
            filter: item => item.type === type,
            search: true, searchKey: type,
            ...(type === 'festival' ? { flag: eventUndated, flagLabel: 'Chỉ hiện lễ hội chưa có ngày' } : {}),
            itemLabel: x => `${eventUndated(x) ? '⚠ chưa có ngày · ' : ''}${x.name[0] || 'Sự kiện mới'} · ${x.whereAll ? 'cả nước' : `${x.where.length} điểm`} · ${x.useDates ? `${x.dates[0]} → ${x.dates[1]}` : `tháng ${x.months.join(', ')}${x.lunar ? ' (âm lịch)' : ''}`}`,
            fields: eventFields },
    ]
    return Object.fromEntries(Object.keys(types).map(type => [type, { label: `${types[type]} (${list.filter(x => x.type === type).length})`, fields: tab(type) }]))
}

/* Nút ↑ ↓ Xóa của một mục (mỗi mục một tab) – xử lý chung ở trình bấm data-item-op */
const itemTools = (i, n, delLabel) => `<button type="button" class="icon-btn" data-item-op="up" data-index="${i}"${i === 0 ? ' disabled' : ''} title="Đưa lên trước">↑</button>
                <button type="button" class="icon-btn" data-item-op="down" data-index="${i}"${i === n - 1 ? ' disabled' : ''} title="Đưa xuống">↓</button>
                <button type="button" class="icon-btn icon-btn--danger" data-item-op="del" data-index="${i}">${delLabel}</button>`

/*==================== TREKKING (data/treks.json) ====================*/
const TREK_LEVELS = () => Object.fromEntries(Object.entries(state.data.treks.levels).map(([k, v]) => [k, v.label[0]]))
const TREK_REGIONS = { bac: 'Miền Bắc', trung: 'Miền Trung', nam: 'Miền Nam' }
const TREK_GUIDE = { required: 'Bắt buộc / thực tế phải có người dẫn đường', recommended: 'Nên thuê người dẫn đường' }
const emptyPair = () => ['', '']
const emptyStage = () => ({ title: emptyPair(), text: emptyPair() })

/* Bản sửa: ảnh là chuỗi "a | b" (ô Tìm ảnh), thông báo luôn có ô (để trống = không có), độ cao '' = không leo đỉnh */
function toEditableTreks(data) {
    return {
        treks: data.treks.map(t => ({
            ...clone(t),
            summit: t.summit == null ? '' : t.summit,
            notice: t.notice ? [...t.notice] : emptyPair(),
            images: joinFiles(t.images),
        })),
    }
}

const newTrek = () => ({
    id: '', name: emptyPair(), province: emptyPair(), region: 'bac', near: [], level: 'moderate', days: 2,
    distanceKm: [0, 0], distanceNote: emptyPair(), summit: '', bestMonths: [], guide: 'required',
    start: emptyPair(), end: emptyPair(), notice: emptyPair(), images: '',
    highlights: [emptyPair()], plan: [emptyStage(), emptyStage()], costs: [emptyPair()], safety: [emptyPair()], updated: MONTH(),
})

const trimPair = p => (p || []).map(x => String(x || '').trim())

function fromEditableTreks(e) {
    const data = {
        $schema: state.data.treks.$schema,
        levels: state.data.treks.levels,
        treks: e.treks.map(x => {
            const out = {
                id: String(x.id || '').trim(), name: trimPair(x.name), province: trimPair(x.province), region: x.region,
                near: [...x.near], level: x.level, days: Number(x.days) || 0,
                distanceKm: (x.distanceKm || []).map(n => Number(n) || 0), distanceNote: trimPair(x.distanceNote),
                summit: x.summit === '' || x.summit == null ? null : Number(x.summit),
                bestMonths: [...x.bestMonths], guide: x.guide, start: trimPair(x.start), end: trimPair(x.end),
            }
            const notice = trimPair(x.notice)
            if (notice.some(Boolean)) out.notice = notice
            const images = splitFiles(x.images)
            if (images.length) out.images = images
            out.highlights = x.highlights.map(trimPair)
            out.plan = x.plan.map(s => ({ title: trimPair(s.title), text: trimPair(s.text) }))
            out.costs = x.costs.map(trimPair)
            out.safety = x.safety.map(trimPair)
            out.updated = String(x.updated || '').trim()
            return out
        }),
    }
    return ordered(data, state.data.treks)
}

/* Giống schema + tools/build-data.js (trekChecks): lỗi hiện ngay trên trang thay vì đợi CI */
function validateTreks(data) {
    const e = []
    const ids = new Set(state.data.destinations.destinations.map(d => d.id))
    const seen = new Set()
    data.treks.forEach((x, i) => {
        const w = `Cung ${i + 1} (${x.name[0] || x.id || 'mới'})`
        if (!ID_RE.test(x.id)) e.push(`${w}: mã chỉ gồm chữ thường không dấu, số, gạch nối`)
        if (seen.has(x.id)) e.push(`${w}: mã bị trùng`)
        seen.add(x.id)
        for (const [k, label] of [['name', 'tên cung'], ['province', 'tỉnh'], ['distanceNote', 'ghi chú quãng đường'], ['start', 'điểm xuất phát'], ['end', 'điểm kết thúc']]) {
            if (!pairFilled(x[k])) e.push(`${w}: thiếu ${label} (tiếng Việt và tiếng Anh)`)
        }
        if (x.notice && !pairFilled(x.notice)) e.push(`${w}: quy định cần đủ tiếng Việt và tiếng Anh (hoặc bỏ trống cả hai)`)
        if (!x.near.length) e.push(`${w}: chọn ít nhất một điểm đến gần`)
        x.near.filter(id => !ids.has(id)).forEach(id => e.push(`${w}: điểm đến ${id} không tồn tại`))
        if (!Number.isInteger(x.days) || x.days < 1 || x.days > 7) e.push(`${w}: số ngày đi bộ từ 1 đến 7`)
        else if (x.plan.length !== x.days) e.push(`${w}: lịch trình có ${x.plan.length} chặng nhưng số ngày là ${x.days} – thêm / xóa chặng cho khớp`)
        const [lo, hi] = x.distanceKm
        if (!(lo > 0) || !(hi > 0)) e.push(`${w}: nhập quãng đường (km) thấp và cao`)
        else if (lo > hi) e.push(`${w}: quãng đường thấp lớn hơn cao`)
        if (x.summit !== null && !(Number.isInteger(x.summit) && x.summit >= 0 && x.summit <= 3200)) e.push(`${w}: độ cao đỉnh là số nguyên 0 – 3200 m (để trống nếu không leo đỉnh)`)
        if (!x.bestMonths.length) e.push(`${w}: chọn ít nhất một tháng đi đẹp`)
        ;(x.images || []).filter(f => !IMAGE_RE.test(f)).forEach(f => e.push(`${w}: ảnh "${f}" phải là tên file .jpg / .png / .webp`))
        for (const [k, label] of [['highlights', 'điểm nổi bật'], ['costs', 'chi phí'], ['safety', 'lưu ý an toàn']]) {
            if (!x[k].length) e.push(`${w}: cần ít nhất một mục ${label}`)
            x[k].forEach((p, j) => { if (!pairFilled(p)) e.push(`${w}: ${label} ${j + 1} thiếu tiếng Việt hoặc tiếng Anh`) })
        }
        x.plan.forEach((s, j) => {
            if (!pairFilled(s.title) || !pairFilled(s.text)) e.push(`${w}: chặng ${j + 1} thiếu tiêu đề hoặc nội dung (tiếng Việt và tiếng Anh)`)
        })
        if (!YM_RE.test(x.updated)) e.push(`${w}: tháng cập nhật dạng YYYY-MM`)
    })
    return e
}

function buildTreksFiles(data) {
    const text = `${JSON.stringify(data, null, 2)}\n`
    return text === state.texts.treks ? {} : { [FILES.treks]: text }
}

const pairList = (path, label, addLabel, help) => ({
    type: 'list', path, label, addLabel, help, newItem: emptyPair,
    itemLabel: p => p[0] || '(trống)',
    fields: j => [{ type: 'pair', path: [...path, j], multiline: true }],
})

function trekFields(i) {
    const tr = state.bundle.treks.treks[i]
    const n = state.bundle.treks.treks.length
    const base = ['treks', 'treks', i]
    const saved = state.data.treks.treks.some(x => x.id === tr.id)
    return [
        { type: 'html', html: `<div class="toolbar">
                ${saved ? `<a href="${SITE_URL}trekking/${esc(tr.id)}/" target="_blank" rel="noopener">Trang hiện tại ↗</a>` : '<span class="badge badge--miss">Cung mới – có trang sau khi đăng</span>'}
                <span style="margin-left:auto"></span>
                ${itemTools(i, n, 'Xóa cung')}
            </div>
            <p class="muted small">Trekking ảnh hưởng an toàn người đọc: chỉ ghi thông tin đã kiểm chứng (quy định địa phương, độ cao, quãng đường). Nguồn lệch nhau thì ghi khoảng và giải thích ở "Ghi chú quãng đường".</p>` },
        { type: 'group', cols: 3, fields: [
            { type: 'text', path: [...base, 'id'], label: 'Mã (đường dẫn trang)', placeholder: 'vd. bach-moc-luong-tu', help: saved ? 'Đổi mã sẽ đổi địa chỉ trang – hạn chế đổi.' : 'Chữ thường không dấu, số, gạch nối.' },
            { type: 'select', path: [...base, 'level'], label: 'Độ khó', options: TREK_LEVELS() },
            { type: 'select', path: [...base, 'region'], label: 'Miền', options: TREK_REGIONS },
        ] },
        { type: 'pair', path: [...base, 'name'], label: 'Tên cung' },
        { type: 'pair', path: [...base, 'province'], label: 'Tỉnh' },
        { type: 'checks', path: [...base, 'near'], label: 'Điểm đến gần (trang điểm đến hiện mục "Trekking quanh đây")', options: destOptions() },
        { type: 'html', html: '<h3>Thông số</h3>' },
        { type: 'group', cols: 3, fields: [
            { type: 'number', path: [...base, 'days'], label: 'Số ngày đi bộ (1 – 7)', step: 1, help: 'Lịch trình bên dưới phải có đúng chừng ấy chặng.' },
            { type: 'number', path: [...base, 'distanceKm', 0], label: 'Quãng đường thấp (km)', step: 0.5 },
            { type: 'number', path: [...base, 'distanceKm', 1], label: 'Quãng đường cao (km)', step: 0.5 },
        ] },
        { type: 'pair', path: [...base, 'distanceNote'], label: 'Ghi chú quãng đường', help: 'vd. "cả lên và xuống" / "chặng leo lên, khoảng 7 – 8 giờ đi bộ".' },
        { type: 'group', fields: [
            { type: 'text', path: [...base, 'summit'], label: 'Độ cao điểm cao nhất (m)', placeholder: 'để trống nếu không leo đỉnh' },
            { type: 'select', path: [...base, 'guide'], label: 'Người dẫn đường', options: TREK_GUIDE },
        ] },
        { type: 'checks', path: [...base, 'bestMonths'], label: 'Tháng đi đẹp (hiện ở trang theo tháng)', options: MONTHS, numeric: true },
        { type: 'pair', path: [...base, 'start'], label: 'Điểm xuất phát' },
        { type: 'pair', path: [...base, 'end'], label: 'Điểm kết thúc' },
        { type: 'pair', path: [...base, 'notice'], label: 'Quy định / thông báo cần biết (tùy chọn)', multiline: true, help: 'vd. cấm đi tự phát, phải đăng ký với kiểm lâm. Để trống cả hai ô = không có.' },
        { type: 'image', path: [...base, 'images'], label: 'Ảnh của chính cung (ảnh đầu là ảnh bìa, ngăn bằng |)', multi: true, query: tr.name[1] || tr.name[0] || '',
            help: 'Chỉ chọn ảnh chụp đúng cung / đỉnh này. Để trống = dùng ảnh điểm đến gần.' },
        { type: 'html', html: '<h3>Nội dung</h3>' },
        pairList([...base, 'highlights'], 'Điểm nổi bật', 'Thêm điểm nổi bật'),
        { type: 'list', path: [...base, 'plan'], label: `Lịch trình (${tr.plan.length} / ${tr.days} chặng)`, addLabel: 'Thêm chặng', newItem: emptyStage,
            itemLabel: (s, j) => s.title[0] || `Chặng ${j + 1}`,
            fields: j => [
                { type: 'pair', path: [...base, 'plan', j, 'title'], label: 'Tiêu đề chặng' },
                { type: 'pair', path: [...base, 'plan', j, 'text'], label: 'Nội dung', multiline: true },
            ] },
        pairList([...base, 'costs'], 'Chi phí tham khảo', 'Thêm mục chi phí', 'Ghi khoảng giá và nguồn gốc (porter, phí vào rừng, xe…), không ghi giá cứng.'),
        pairList([...base, 'safety'], 'Lưu ý an toàn', 'Thêm lưu ý'),
        { type: 'verify', path: [...base, 'updated'], label: 'Kiểm tra thông tin' },
    ]
}

function treksTabs() {
    if (!state.bundle.treks.treks.length) return { t0: { label: 'Chưa có cung', fields: () => [{ type: 'html', html: '<p class="empty">Chưa có cung trekking nào – bấm "＋ Thêm cung".</p>' }] } }
    return Object.fromEntries(state.bundle.treks.treks.map((tr, i) => [`t${i}`, { label: tr.name[0] || 'Cung mới', fields: () => trekFields(i) }]))
}

/*==================== TOUR & COMBO (data/tours.json) ====================*/
const TOUR_STYLE_OPTS = () => Object.fromEntries(Object.entries(state.data.tours.styles).map(([k, v]) => [k, v.label[0]]))
const STAY_OPTS = () => Object.fromEntries(Object.entries(state.data.places.stayTypes).map(([k, v]) => [k, v[0]]))
const destSightNames = dest => ((state.data.sights.sights[dest] || []).flat()).map(x => x.name[0])
const newTourDay = () => ({ dest: '', title: emptyPair(), text: emptyPair(), sights: [] })
/* Điểm đến của ngày i (tour liên tuyến: ngày nào ghi dest thì đổi từ ngày đó) */
const tourDayDest = (tp, i) => tp.plan.slice(0, i + 1).reduce((d, day) => day.dest || d, tp.dest)

function toEditableTours(data) {
    return { tours: data.tours.map(x => ({ ...clone(x), plan: x.plan.map(d => ({ dest: '', ...clone(d) })), tips: clone(x.tips || []), images: joinFiles(x.images),
        animalFree: typeof x.animalFree === 'boolean' ? String(x.animalFree) : '', groupMax: x.groupMax || '' })) }
}

const newTour = () => ({ id: '', name: emptyPair(), dest: '', style: Object.keys(state.data.tours.styles)[0], days: 2, stay: ['hotel'],
    summary: emptyPair(), plan: [newTourDay(), newTourDay()], tips: [], images: '', updated: MONTH() })

function fromEditableTours(e) {
    const data = {
        $schema: state.data.tours.$schema,
        styles: state.data.tours.styles,
        tours: e.tours.map(x => {
            const out = { id: String(x.id || '').trim(), name: trimPair(x.name), dest: x.dest, style: x.style, days: Number(x.days) || 0,
                stay: Number(x.days) === 1 ? [] : [...x.stay],
                ...(x.animalFree === 'true' || x.animalFree === 'false' ? { animalFree: x.animalFree === 'true' } : {}),
                ...(Number(x.groupMax) ? { groupMax: Number(x.groupMax) } : {}),
                summary: trimPair(x.summary),
                plan: x.plan.map((d, k) => ({ ...(k && d.dest && d.dest !== tourDayDest(x, k - 1) ? { dest: d.dest } : {}), title: trimPair(d.title), text: trimPair(d.text), sights: [...d.sights] })) }
            if (x.tips.length) out.tips = x.tips.map(trimPair)
            const images = splitFiles(x.images)
            if (images.length) out.images = images
            out.updated = String(x.updated || '').trim()
            return out
        }),
    }
    return ordered(data, state.data.tours)
}

/* Giống schema + tools/build-data.js (tourChecks) */
function validateTours(data) {
    const e = []
    const ids = new Set(state.data.destinations.destinations.map(d => d.id))
    const seen = new Set()
    data.tours.forEach((x, i) => {
        const w = `Tour ${i + 1} (${x.name[0] || x.id || 'mới'})`
        if (!ID_RE.test(x.id)) e.push(`${w}: mã chỉ gồm chữ thường không dấu, số, gạch nối`)
        if (seen.has(x.id)) e.push(`${w}: mã bị trùng`)
        seen.add(x.id)
        if (!pairFilled(x.name)) e.push(`${w}: thiếu tên tour (tiếng Việt và tiếng Anh)`)
        if (!pairFilled(x.summary)) e.push(`${w}: thiếu tóm tắt (tiếng Việt và tiếng Anh)`)
        if (!ids.has(x.dest)) { e.push(`${w}: chọn điểm đến`); return }
        if (!Number.isInteger(x.days) || x.days < 1 || x.days > 7) e.push(`${w}: số ngày từ 1 đến 7`)
        else if (x.plan.length !== x.days) e.push(`${w}: lịch trình có ${x.plan.length} ngày nhưng số ngày là ${x.days} – thêm / xóa ngày cho khớp`)
        if (x.days > 1 && !x.stay.length) e.push(`${w}: tour qua đêm cần chọn loại lưu trú`)
        x.plan.forEach((d, j) => {
            const dest = tourDayDest(x, j)
            if (!pairFilled(d.title) || !pairFilled(d.text)) e.push(`${w}: ngày ${j + 1} thiếu tiêu đề hoặc nội dung (tiếng Việt và tiếng Anh)`)
            const names = new Set(destSightNames(dest))
            d.sights.filter(n => !names.has(n)).forEach(n => e.push(`${w}: ngày ${j + 1} – "${n}" không thuộc điểm đến của ngày đó`))
            if (j < x.days - 1 && x.stay.length && !state.data.places.places[dest].stays.some(s => x.stay.includes(s.type))) {
                e.push(`${w}: đêm ${j + 1} ở ${destOptions()[dest]} – chưa có lưu trú loại đã chọn, chọn thêm loại khác`)
            }
        })
        ;(x.tips || []).forEach((p, j) => { if (!pairFilled(p)) e.push(`${w}: mẹo ${j + 1} thiếu tiếng Việt hoặc tiếng Anh`) })
        ;(x.images || []).filter(f => !IMAGE_RE.test(f)).forEach(f => e.push(`${w}: ảnh "${f}" phải là tên file .jpg / .png / .webp`))
        if (x.groupMax !== undefined && (!Number.isInteger(x.groupMax) || x.groupMax < 1 || x.groupMax > 60)) e.push(`${w}: số khách tối đa mỗi đoàn là số nguyên 1 – 60`)
        if (!YM_RE.test(x.updated)) e.push(`${w}: tháng cập nhật dạng YYYY-MM`)
    })
    return e
}

function buildToursFiles(data) {
    const text = `${JSON.stringify(data, null, 2)}\n`
    return text === state.texts.tours ? {} : { [FILES.tours]: text }
}

/* Ước tính nhanh vé + phòng (site cộng thêm ăn uống, đi lại theo trình lập kế hoạch) */
function tourQuickCost(tp) {
    const fmt = n => (n >= 1e6 ? `${(Math.round(n / 1e5) / 10).toString().replace('.', ',')}tr` : `${Math.round(n / 1000)}k`)
    const tickets = tp.plan.flatMap((d, i) => d.sights.map(n => (state.data.sights.sights[tourDayDest(tp, i)] || []).flat().find(s => s.name[0] === n))).filter(Boolean)
        .map(s => (Array.isArray(s.price) ? s.price : [s.price || 0, s.price || 0])).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0])
    const nights = Number(tp.days) - 1
    const stay = Array.from({ length: Math.max(0, nights) }, (_, i) => {
        const stays = ((state.data.places.places[tourDayDest(tp, i)] || {}).stays || []).filter(s => tp.stay.includes(s.type))
        return stays.length ? [Math.min(...stays.map(s => s.price[0])) / 2, Math.max(...stays.map(s => s.price[1])) / 2] : [0, 0]
    }).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0])
    return `<p class="notice">Vé các điểm: <strong>${fmt(tickets[0])} – ${fmt(tickets[1])}</strong>${nights > 0 ? ` · ${nights} đêm phòng đôi chia 2: <strong>${fmt(stay[0])} – ${fmt(stay[1])}</strong>` : ''} / người. Trang tour cộng thêm ăn uống, đi lại và chặng di chuyển giữa các điểm (cùng cách tính với trình lập kế hoạch).</p>`
}

function tourFields(i) {
    const tp = state.bundle.tours.tours[i]
    const base = ['tours', 'tours', i]
    const saved = state.data.tours.tours.some(x => x.id === tp.id)
    return [
        { type: 'html', html: `<div class="toolbar">
                ${saved ? `<a href="${SITE_URL}tour/${esc(tp.id)}/" target="_blank" rel="noopener">Trang hiện tại ↗</a>` : '<span class="badge badge--miss">Tour mới – có trang sau khi đăng</span>'}
                <span style="margin-left:auto"></span>
                ${itemTools(i, state.bundle.tours.tours.length, 'Xóa tour')}
            </div>
            ${animalSummaryHtml()}
            <p class="muted small">Lịch trình chọn từ điểm tham quan đã có của điểm đến – giá vé, giờ mở cửa lấy từ đó nên tour luôn khớp trang điểm đến. Muốn thêm điểm mới: sửa ở Điểm đến → tab Điểm tham quan trước.</p>` },
        { type: 'group', cols: 3, fields: [
            { type: 'text', path: [...base, 'id'], label: 'Mã (đường dẫn tour/…/)', placeholder: 'vd. phu-quoc-3-ngay', help: saved ? 'Đổi mã sẽ đổi địa chỉ trang – hạn chế đổi.' : 'Chữ thường không dấu, số, gạch nối.' },
            { type: 'select', path: [...base, 'dest'], label: 'Điểm đến (ngày đầu)', options: { '': '— chọn —', ...destOptions() }, rerender: true },
            { type: 'select', path: [...base, 'style'], label: 'Phong cách', options: TOUR_STYLE_OPTS() },
        ] },
        { type: 'pair', path: [...base, 'name'], label: 'Tên tour' },
        { type: 'pair', path: [...base, 'summary'], label: 'Tóm tắt (thẻ tour, mô tả tìm kiếm)', multiline: true },
        { type: 'group', fields: [
            { type: 'number', path: [...base, 'days'], label: 'Số ngày (1 – 7)', step: 1, help: 'Số đêm = số ngày − 1. Lịch trình phải có đúng chừng ấy ngày.' },
            ...(Number(tp.days) > 1 ? [{ type: 'checks', path: [...base, 'stay'], label: 'Loại lưu trú (lấy giá phòng của điểm đến)', options: STAY_OPTS() }] : []),
        ] },
        { type: 'group', fields: [
            { type: 'select', path: [...base, 'animalFree'], label: 'Không khai thác động vật', options: { '': 'Chưa rà soát (không hiện)', true: 'Đã rà: không vườn thú, cưỡi, biểu diễn động vật', false: 'Có điểm nuôi nhốt / cưỡi / biểu diễn động vật' }, rerender: true,
                help: 'Đọc từng ngày trong lịch trình rồi mới chọn. Chọn "Đã rà" sẽ hiện badge Không khai thác động vật.' },
            { type: 'number', path: [...base, 'groupMax'], label: 'Số khách tối đa mỗi đoàn (tùy chọn)', step: 1,
                help: 'Chỉ ghi khi đơn vị tổ chức xác nhận. Từ 12 trở xuống hiện badge Nhóm nhỏ. Tour tự túc để trống.' },
        ] },
        ...(tp.dest ? [{ type: 'html', html: tourQuickCost(tp) }] : []),
        { type: 'list', path: [...base, 'plan'], label: `Lịch trình (${tp.plan.length} / ${tp.days} ngày)`, addLabel: 'Thêm ngày', newItem: newTourDay,
            itemLabel: (d, j) => `${d.title[0] || `Ngày ${j + 1}`} · ${destOptions()[tourDayDest(tp, j)] || '?'}`,
            fields: j => [
                ...(j ? [{ type: 'select', path: [...base, 'plan', j, 'dest'], label: 'Điểm đến của ngày (tour liên tuyến)', options: { '': `Như ngày trước (${destOptions()[tourDayDest(tp, j - 1)] || '?'})`, ...destOptions() }, rerender: true,
                    help: 'Đổi điểm đến từ ngày này – trang tour tự tính chặng di chuyển (xe / tàu / bay), thời gian và giá.' }] : []),
                { type: 'pair', path: [...base, 'plan', j, 'title'], label: 'Tiêu đề ngày' },
                { type: 'pair', path: [...base, 'plan', j, 'text'], label: 'Nội dung', multiline: true },
                tp.dest ? { type: 'checks', path: [...base, 'plan', j, 'sights'], label: `Điểm tham quan trong ngày – ${destOptions()[tourDayDest(tp, j)] || ''}`, options: Object.fromEntries(destSightNames(tourDayDest(tp, j)).map(n => [n, n])) }
                    : { type: 'html', html: '<p class="muted small">Chọn điểm đến trước để chọn điểm tham quan.</p>' },
            ] },
        pairList([...base, 'tips'], 'Mẹo (tùy chọn)', 'Thêm mẹo'),
        { type: 'image', path: [...base, 'images'], label: 'Ảnh riêng (tùy chọn, ngăn bằng |)', multi: true, query: tp.name[1] || tp.name[0] || '', help: 'Để trống = dùng ảnh điểm đến.' },
        { type: 'verify', path: [...base, 'updated'], label: 'Kiểm tra thông tin' },
    ]
}

/* Dấu rà soát động vật trên tab tour: ✓ đã rà · ⚠ có điểm nuôi nhốt · ? chưa rà */
const ANIMAL_MARK = { true: '✓', false: '⚠', '': '?' }
function animalSummaryHtml() {
    const list = state.bundle.tours.tours
    const n = v => list.filter(x => (x.animalFree || '') === v).length
    return `<p class="muted small" data-animal-summary>Rà soát động vật (dấu trên tab): <b>✓ ${n('true')}</b> đã rà · <b>⚠ ${n('false')}</b> có điểm nuôi nhốt / cưỡi / biểu diễn · <b>? ${n('')}</b> chưa rà.</p>`
}

function toursTabs() {
    if (!state.bundle.tours.tours.length) return { u0: { label: 'Chưa có tour', fields: () => [{ type: 'html', html: '<p class="empty">Chưa có tour nào – bấm "＋ Thêm tour".</p>' }] } }
    return Object.fromEntries(state.bundle.tours.tours.map((tp, i) => [`u${i}`, { label: `${ANIMAL_MARK[tp.animalFree || '']} ${tp.name[0] || 'Tour mới'}`, fields: () => tourFields(i) }]))
}

/*==================== CẨM NANG (data/guides.json) ====================*/
const GUIDE_WIDGETS = { '': 'Không có', calendar: 'Lịch du lịch 12 tháng (tự sinh)', months: 'Điểm đến đẹp theo từng tháng (tự sinh)', budget: 'Điểm đến dưới 5 triệu (tự sinh)', family: 'Tour hợp gia đình (tự sinh)', rail: 'Điểm đến đi tàu được (tự sinh)', shoulder: 'Lịch đi trái mùa (tự sinh)', photos: 'Ảnh đang cần: món còn ảnh minh họa, điểm ít ảnh (tự sinh)' }
const emptySection = () => ({ heading: emptyPair(), paragraphs: [], list: [], widget: '' })

function toEditableGuides(data) {
    return {
        updated: data.updated,
        guides: data.guides.map(g => ({
            ...clone(g),
            related: [...(g.related || [])],
            sections: g.sections.map(sec => ({ heading: [...sec.heading], paragraphs: clone(sec.paragraphs || []), list: clone(sec.list || []), widget: sec.widget || '' })),
        })),
    }
}

const newGuide = () => ({ slug: '', icon: 'ri-book-open-line', title: emptyPair(), summary: emptyPair(), sections: [{ ...emptySection(), paragraphs: [emptyPair()] }], related: [] })

function fromEditableGuides(e) {
    const data = {
        $schema: state.data.guides.$schema,
        updated: String(e.updated || '').trim(),
        guides: e.guides.map(g => {
            const out = { slug: String(g.slug || '').trim(), icon: String(g.icon || '').trim(), title: trimPair(g.title), summary: trimPair(g.summary) }
            out.sections = g.sections.map(sec => {
                const s = { heading: trimPair(sec.heading) }
                if (sec.paragraphs.length) s.paragraphs = sec.paragraphs.map(trimPair)
                if (sec.list.length) s.list = sec.list.map(trimPair)
                if (sec.widget) s.widget = sec.widget
                return s
            })
            if (g.related.length) out.related = [...g.related]
            return out
        }),
    }
    return ordered(data, state.data.guides)
}

function validateGuides(data) {
    const e = []
    const ids = new Set(state.data.destinations.destinations.map(d => d.id))
    const seen = new Set()
    if (!YM_RE.test(data.updated)) e.push('Chung: tháng cập nhật dạng YYYY-MM')
    if (data.guides.length < 3) e.push('Chung: cần ít nhất 3 bài (trang chủ hiện 3 bài)')
    data.guides.forEach((g, i) => {
        const w = `Bài ${i + 1} (${g.title[0] || g.slug || 'mới'})`
        if (!ID_RE.test(g.slug)) e.push(`${w}: đường dẫn chỉ gồm chữ thường không dấu, số, gạch nối`)
        if (seen.has(g.slug)) e.push(`${w}: đường dẫn bị trùng`)
        seen.add(g.slug)
        if (!/^ri-[a-z0-9-]+$/.test(g.icon)) e.push(`${w}: biểu tượng dạng ri-…-line`)
        if (!pairFilled(g.title)) e.push(`${w}: thiếu tiêu đề (tiếng Việt và tiếng Anh)`)
        if (!pairFilled(g.summary)) e.push(`${w}: thiếu tóm tắt (tiếng Việt và tiếng Anh)`)
        if (!g.sections.length) e.push(`${w}: cần ít nhất một mục`)
        g.sections.forEach((sec, j) => {
            const m = `${w}: mục ${j + 1}`
            if (!pairFilled(sec.heading)) e.push(`${m} thiếu tiêu đề`)
            if (!sec.paragraphs && !sec.list && !sec.widget) e.push(`${m} chưa có nội dung (đoạn văn, danh sách hoặc bảng tự sinh)`)
            ;[...(sec.paragraphs || []), ...(sec.list || [])].forEach(p => { if (!pairFilled(p)) e.push(`${m} có dòng thiếu tiếng Việt hoặc tiếng Anh`) })
        })
        ;(g.related || []).filter(id => !ids.has(id)).forEach(id => e.push(`${w}: điểm đến ${id} không tồn tại`))
    })
    return [...new Set(e)]
}

function buildGuidesFiles(data) {
    const text = `${JSON.stringify(data, null, 2)}\n`
    return text === state.texts.guides ? {} : { [FILES.guides]: text }
}

function guideFields(i) {
    const g = state.bundle.guides.guides[i]
    const base = ['guides', 'guides', i]
    const saved = state.data.guides.guides.some(x => x.slug === g.slug)
    return [
        { type: 'html', html: `<div class="toolbar">
                ${saved ? `<a href="${SITE_URL}cam-nang/${esc(g.slug)}/" target="_blank" rel="noopener">Trang hiện tại ↗</a>` : '<span class="badge badge--miss">Bài mới – có trang sau khi đăng</span>'}
                <span style="margin-left:auto"></span>
                ${itemTools(i, state.bundle.guides.guides.length, 'Xóa bài')}
            </div>
            <p class="muted small">Thứ tự bài = thứ tự trên trang Cẩm nang; 3 bài đầu hiện ở trang chủ. Tiếng Anh nhập cạnh từng ô; tiếng Hàn / Trung / Nhật ở tab "🌐 Bản dịch Hàn · Trung · Nhật" cuối danh sách.</p>` },
        { type: 'group', fields: [
            { type: 'text', path: [...base, 'slug'], label: 'Đường dẫn (cam-nang/…/)', placeholder: 'vd. mang-theo-gi', help: saved ? 'Đổi đường dẫn sẽ đổi địa chỉ trang – hạn chế đổi.' : 'Chữ thường không dấu, số, gạch nối.' },
            { type: 'text', path: [...base, 'icon'], label: 'Biểu tượng', placeholder: 'ri-book-open-line', list: 'icon-list', help: ICON_HELP },
        ] },
        { type: 'pair', path: [...base, 'title'], label: 'Tiêu đề bài' },
        { type: 'pair', path: [...base, 'summary'], label: 'Tóm tắt (hiện trên thẻ bài và mô tả tìm kiếm)', multiline: true },
        { type: 'list', path: [...base, 'sections'], label: `Các mục (${g.sections.length})`, addLabel: 'Thêm mục', newItem: () => ({ ...emptySection(), paragraphs: [emptyPair()] }),
            itemLabel: (sec, j) => sec.heading[0] || `Mục ${j + 1}`,
            fields: j => [
                { type: 'pair', path: [...base, 'sections', j, 'heading'], label: 'Tiêu đề mục' },
                pairList([...base, 'sections', j, 'paragraphs'], 'Đoạn văn', 'Thêm đoạn văn'),
                pairList([...base, 'sections', j, 'list'], 'Danh sách gạch đầu dòng', 'Thêm dòng'),
                { type: 'select', path: [...base, 'sections', j, 'widget'], label: 'Bảng tự sinh từ dữ liệu (tùy chọn)', options: GUIDE_WIDGETS },
            ] },
        { type: 'checks', path: [...base, 'related'], label: 'Điểm đến liên quan (hiện cuối bài)', options: destOptions() },
    ]
}

function guidesTabs() {
    const tabs = { general: { label: 'Chung', fields: () => [
        { type: 'html', html: '<p class="muted small">Tháng cập nhật hiện là "ngày sửa đổi" của mọi bài cẩm nang (Google dùng để biết nội dung còn mới).</p>' },
        { type: 'verify', path: ['guides', 'updated'], label: 'Kiểm tra nội dung cẩm nang' },
        { type: 'text', path: ['guides', 'updated'], label: 'Tháng cập nhật (YYYY-MM)' },
    ] } }
    state.bundle.guides.guides.forEach((g, i) => { tabs[`g${i}`] = { label: g.title[0] || 'Bài mới', fields: () => guideFields(i) } })
    return tabs
}

/*==================== CẢNG TÀU & ĐƯỜNG SẮT (data/places.json → transport) ====================*/
const newPort = () => ({ dest: '', name: emptyPair(), lat: '', lng: '', hours: '', price: ['', ''] })
const newLine = () => ({ name: emptyPair(), kmh: 40, stations: '' })
const stationsText = st => Object.entries(st).map(([n, km]) => `${n}: ${km}`).join('\n')

function toEditableTransport(t) {
    return {
        ports: clone(t.ports),
        rail: { note: t.rail.note || '', fare: { ...t.rail.fare }, lines: t.rail.lines.map(l => ({ name: [...l.name], kmh: l.kmh, stations: stationsText(l.stations) })) },
    }
}

/* "Hà Nội: 0" mỗi dòng → { "Hà Nội": 0 }; dòng sai dạng giữ lại để báo lỗi */
function parseStations(text) {
    const out = {}
    const bad = []
    String(text || '').split('\n').map(l => l.trim()).filter(Boolean).forEach(l => {
        const m = l.match(/^(.+?)\s*:\s*(\d+(?:\.\d+)?)$/)
        if (m) out[m[1].trim()] = Number(m[2])
        else bad.push(l)
    })
    return { stations: out, bad }
}

const num = v => (v === '' || v == null ? NaN : Number(v))

function fromEditableTransport(e) {
    const rail = { fare: { saving: num(e.rail.fare.saving), comfort: num(e.rail.fare.comfort), min: num(e.rail.fare.min) },
        lines: e.rail.lines.map(l => ({ name: trimPair(l.name), kmh: num(l.kmh), stations: parseStations(l.stations).stations })) }
    if (String(e.rail.note || '').trim()) rail.note = String(e.rail.note).trim()
    const places = clone(state.data.places)
    places.transport = {
        ...places.transport,
        rail,
        ports: e.ports.map(p => ({ dest: p.dest, name: trimPair(p.name), lat: num(p.lat), lng: num(p.lng), hours: num(p.hours), price: (p.price || []).map(num) })),
    }
    return ordered(places, state.data.places)
}

function validateTransport(places) {
    const e = []
    const ids = new Set(state.data.destinations.destinations.map(d => d.id))
    const { ports, rail } = places.transport
    const edit = state.bundle.transport
    ports.forEach((p, i) => {
        const w = `Cảng ${i + 1} (${p.name[0] || 'mới'})`
        if (!ids.has(p.dest)) e.push(`${w}: chọn đảo / điểm đến tàu chạy tới`)
        if (!pairFilled(p.name)) e.push(`${w}: thiếu tên cảng (tiếng Việt và tiếng Anh)`)
        if (!(p.lat >= 8 && p.lat <= 24) || !(p.lng >= 102 && p.lng <= 110)) e.push(`${w}: tọa độ phải trong Việt Nam (vĩ độ 8 – 24, kinh độ 102 – 110)`)
        if (!(p.hours > 0)) e.push(`${w}: thời gian đi tàu (giờ) phải lớn hơn 0`)
        if (!p.price.every(n => Number.isInteger(n) && n >= 0)) e.push(`${w}: nhập giá vé thấp và cao (đồng)`)
        else if (p.price[0] > p.price[1]) e.push(`${w}: giá thấp lớn hơn giá cao`)
    })
    const f = rail.fare
    if (!(Number.isInteger(f.saving) && f.saving > 0) || !(Number.isInteger(f.comfort) && f.comfort > 0)) e.push('Đường sắt: giá vé đ/km là số nguyên lớn hơn 0')
    if (!(Number.isInteger(f.min) && f.min >= 0)) e.push('Đường sắt: giá tối thiểu một chặng (đồng)')
    if (!rail.lines.length) e.push('Đường sắt: cần ít nhất một tuyến')
    rail.lines.forEach((l, i) => {
        const w = `Đường sắt: tuyến ${i + 1} (${l.name[0] || 'mới'})`
        if (!pairFilled(l.name)) e.push(`${w} thiếu tên (tiếng Việt và tiếng Anh)`)
        if (!(l.kmh > 0)) e.push(`${w}: tốc độ trung bình phải lớn hơn 0`)
        const { bad } = parseStations(edit.rail.lines[i] && edit.rail.lines[i].stations)
        bad.forEach(x => e.push(`${w}: dòng "${x}" không đúng dạng "Tên ga: km"`))
        if (Object.keys(l.stations).length < 2) e.push(`${w}: cần ít nhất 2 ga`)
    })
    /* Ga của từng điểm đến (tab Quán & lưu trú → cách đi) phải còn trên một tuyến */
    const stations = new Set(rail.lines.flatMap(l => Object.keys(l.stations)))
    Object.entries(places.places).forEach(([id, p]) => {
        if (p.rail && !stations.has(p.rail)) e.push(`Đường sắt: ga "${p.rail}" (ga gần ${id}) không còn trên tuyến nào`)
    })
    return e
}

function buildTransportFiles(places) {
    const text = `${JSON.stringify(places, null, 2)}\n`
    return text === state.texts.places ? {} : { [FILES.places]: text }
}

function transportTabs() {
    const portTab = () => [
        { type: 'html', html: '<p class="muted small">Cảng tàu cao tốc ra đảo: trình lập kế hoạch tính chặng đường bộ tới cảng rồi đi tàu. Giá vé một chiều, người lớn.</p>' },
        { type: 'list', path: ['transport', 'ports'], label: 'Cảng tàu ra đảo', addLabel: 'Thêm cảng', newItem: newPort,
            itemLabel: p => `${p.name[0] || 'Cảng mới'} → ${(destOptions()[p.dest]) || '?'}`,
            fields: i => [
                { type: 'group', fields: [
                    { type: 'select', path: ['transport', 'ports', i, 'dest'], label: 'Đảo / điểm đến', options: { '': '— chọn —', ...destOptions() } },
                    { type: 'number', path: ['transport', 'ports', i, 'hours'], label: 'Thời gian tàu chạy (giờ)', step: 0.25 },
                ] },
                { type: 'pair', path: ['transport', 'ports', i, 'name'], label: 'Tên cảng' },
                { type: 'group', fields: [
                    { type: 'number', path: ['transport', 'ports', i, 'lat'], label: 'Vĩ độ', step: 0.001 },
                    { type: 'number', path: ['transport', 'ports', i, 'lng'], label: 'Kinh độ', step: 0.001 },
                ] },
                { type: 'range', path: ['transport', 'ports', i, 'price'], label: 'Giá vé (đồng)', low: 'Giá thấp', high: 'Giá cao' },
            ] },
    ]
    const railTab = () => [
        { type: 'textarea', path: ['transport', 'rail', 'note'], label: 'Ghi chú cách tính', rows: 2 },
        { type: 'group', cols: 3, fields: [
            { type: 'number', path: ['transport', 'rail', 'fare', 'saving'], label: 'Giá tiết kiệm (đ/km)', step: 50, help: 'Ghế mềm điều hòa' },
            { type: 'number', path: ['transport', 'rail', 'fare', 'comfort'], label: 'Giá thoải mái (đ/km)', step: 50, help: 'Giường nằm khoang 4' },
            { type: 'number', path: ['transport', 'rail', 'fare', 'min'], label: 'Giá tối thiểu một chặng (đồng)', step: 10000 },
        ] },
        { type: 'list', path: ['transport', 'rail', 'lines'], label: 'Các tuyến', addLabel: 'Thêm tuyến', newItem: newLine,
            itemLabel: l => `${l.name[0] || 'Tuyến mới'} · ${String(l.stations || '').split('\n').filter(x => x.trim()).length} ga`,
            fields: i => [
                { type: 'group', fields: [
                    { type: 'pair', path: ['transport', 'rail', 'lines', i, 'name'], label: 'Tên tuyến' },
                    { type: 'number', path: ['transport', 'rail', 'lines', i, 'kmh'], label: 'Tốc độ trung bình kể cả dừng đỗ (km/h)', step: 1 },
                ] },
                { type: 'textarea', path: ['transport', 'rail', 'lines', i, 'stations'], label: 'Các ga – mỗi dòng "Tên ga: km lý trình"', rows: 8 },
            ] },
    ]
    return { ports: { label: `Cảng tàu ra đảo (${state.bundle.transport.ports.length})`, fields: portTab }, rail: { label: 'Đường sắt', fields: railTab } }
}

/*==================== ĐỐI TÁC XANH (chỗ ở có tên cơ sở trong data/places.json) ====================*/
/*
 * Gom mọi chỗ ở có tên cơ sở (đối tác) của các điểm đến vào một danh sách để nhập / xác minh lại nhanh.
 * Khu lưu trú chung (không có tên) giữ nguyên ở tab Quán & lưu trú của từng điểm đến.
 */
const THIRD_PARTY_CERTS = ['travelife', 'green-key', 'bong-sen-xanh', 'vita-green', 'tinh-da-nang']
const GREEN_FILTER_MIN = 3
const PARTNER_GOAL = 10
const certActive = c => /^\d{4}-\d{2}$/.test(c.verifiedAt || '') && c.verifiedAt <= MONTH() && certMonthsLeft(c) >= 0

function partnerList(places = state.data.places) {
    return Object.entries(places.places).flatMap(([dest, p]) => (p.stays || []).map((s, i) => [dest, s, i]).filter(([, s]) => s.name))
}

/* Số liệu bền vững cho trang Tổng quan và đầu trang Đối tác xanh */
function greenStats(places = state.data.places) {
    const list = partnerList(places)
    const verified = list.filter(([, s]) => (s.certifications || []).some(certActive))
    const destsWith = test => new Set(list.filter(([, s]) => (s.certifications || []).some(c => certActive(c) && test(c))).map(([d]) => d)).size
    const certs = list.flatMap(([dest, s]) => (s.certifications || []).map(c => ({ dest, stay: s.name, c, left: certMonthsLeft(c) })))
    return {
        partners: list.length,
        verified: verified.length,
        community: destsWith(c => c.scheme === 'cong-dong'),
        certified: destsWith(c => THIRD_PARTY_CERTS.includes(c.scheme)),
        soon: certs.filter(x => x.left >= 0 && x.left <= 2).sort((a, b) => a.left - b.left),
        hidden: certs.filter(x => x.left < 0),
    }
}

function toEditablePartners(places) {
    return { partners: partnerList(places).map(([dest, s, i]) => ({ _key: `${dest}#${i}`, dest, ...clone(s), note: clone(s.note || ['', '']), certifications: clone(s.certifications || []) })) }
}
const newPartner = () => ({ _key: '', dest: '', name: '', area: ['', ''], type: 'homestay', price: [0, 0], note: ['', ''],
    certifications: [{ scheme: 'cong-dong', verifiedAt: MONTH(), proof: '', verifiedBy: '' }] })

function cleanPartnerStay(x) {
    const out = { area: trimPair(x.area), name: String(x.name || '').trim(), type: x.type, price: (x.price || [0, 0]).map(Number), note: trimPair(x.note) }
    const certs = (x.certifications || []).map(c => {
        const y = { scheme: c.scheme, verifiedAt: String(c.verifiedAt || '').trim(), proof: String(c.proof || '').trim(), verifiedBy: String(c.verifiedBy || '').trim() }
        if (filled(c.level)) y.level = String(c.level).trim()
        if (filled(c.expires)) y.expires = String(c.expires).trim()
        return y
    })
    if (certs.length) out.certifications = certs
    return out
}

/* Ghép lại places.json: khu lưu trú chung giữ chỗ cũ, đối tác thay đúng vị trí, đối tác mới / đổi điểm đến thêm vào cuối */
function fromEditablePartners(e) {
    const places = clone(state.data.places)
    const byKey = new Map(e.partners.filter(x => x._key).map(x => [x._key, x]))
    for (const [dest, p] of Object.entries(places.places)) {
        p.stays = (state.data.places.places[dest].stays || []).flatMap((s, i) => {
            if (!s.name) return [s]
            const x = byKey.get(`${dest}#${i}`)
            return x && x.dest === dest ? [cleanPartnerStay(x)] : []
        })
    }
    e.partners.filter(x => !x._key || x._key.split('#')[0] !== x.dest).forEach(x => {
        if (places.places[x.dest]) places.places[x.dest].stays.push(cleanPartnerStay(x))
    })
    return ordered(places, state.data.places)
}

function validatePartners(places) {
    const e = []
    const ym = v => /^20\d{2}-(0[1-9]|1[0-2])$/.test(v || '')
    state.bundle.partners.partners.forEach((x, i) => {
        const w = `Đối tác ${i + 1} (${x.name || 'mới'})`
        if (!places.places[x.dest]) { e.push(`${w}: chọn điểm đến`); return }
        if (!filled(x.name)) e.push(`${w}: thiếu tên cơ sở`)
        if (!pairFilled(x.area) || !pairFilled(x.note)) e.push(`${w}: thiếu khu vực / ghi chú (tiếng Việt và tiếng Anh)`)
        if (!state.data.places.stayTypes[x.type]) e.push(`${w}: chọn loại chỗ ở`)
        if (!(Number(x.price[0]) > 0 && Number(x.price[0]) < Number(x.price[1]))) e.push(`${w}: giá phòng / đêm – thấp phải > 0 và < cao`)
        if (!(x.certifications || []).length) e.push(`${w}: cần ít nhất một chứng nhận / đánh giá (không có thì thêm ở tab Quán & lưu trú của điểm đến)`)
        ;(x.certifications || []).forEach((c, j) => {
            if (!ym(c.verifiedAt) || (filled(c.expires) && !ym(c.expires))) e.push(`${w}, chứng nhận ${j + 1}: tháng xác minh / hết hạn dạng YYYY-MM`)
            else if (c.verifiedAt > MONTH()) e.push(`${w}, chứng nhận ${j + 1}: tháng xác minh không được ở tương lai`)
            if (!/^https:\/\//.test(String(c.proof || '').trim()) || !filled(c.verifiedBy)) e.push(`${w}, chứng nhận ${j + 1}: cần link bằng chứng (https) và người xác minh`)
        })
    })
    const names = state.bundle.partners.partners.map(x => `${x.dest}|${String(x.name || '').trim().toLowerCase()}`)
    names.forEach((k, i) => { if (k.split('|')[1] && names.indexOf(k) !== i) e.push(`Đối tác ${i + 1}: trùng tên với đối tác khác ở cùng điểm đến`) })
    Object.entries(places.places).forEach(([id, p]) => { if ((p.stays || []).length < 2) e.push(`Điểm đến ${id}: cần ít nhất 2 khu lưu trú`) })
    return e
}

function buildPartnersFiles(places) {
    const text = `${JSON.stringify(places, null, 2)}\n`
    return text === state.texts.places ? {} : { [FILES.places]: text }
}

function greenStatsHtml(g) {
    const need = n => (n >= GREEN_FILTER_MIN ? '<span class="text-ok">đã bật trên trang chủ</span>' : `còn thiếu ${GREEN_FILTER_MIN - n} điểm để bật bộ lọc`)
    return `
        <div class="stats">
            <div class="stat"><span class="stat__num">${g.verified}<small> / ${PARTNER_GOAL}</small></span><span class="stat__label">Đối tác có chứng nhận còn hiệu lực</span></div>
            <div class="stat"><span class="stat__num">${g.community}</span><span class="stat__label">Điểm đến có lựa chọn cộng đồng · ${need(g.community)}</span></div>
            <div class="stat"><span class="stat__num">${g.certified}</span><span class="stat__label">Điểm đến có chỗ ở chứng nhận (bên thứ ba) · ${need(g.certified)}</span></div>
            <div class="stat"><span class="stat__num${g.soon.length + g.hidden.length ? ' text-bad' : ''}">${g.soon.length + g.hidden.length}</span><span class="stat__label">Chứng nhận sắp hết hạn (≤ 2 tháng) hoặc đã ẩn</span></div>
        </div>`
}

/*---------- Mẫu nhập đối tác xanh: CSV (mở bằng Excel / Google Sheets), phiếu thu thập in được, nhập lại từ CSV ----------*/
const PARTNER_CSV_COLS = ['diem_den', 'ten_co_so', 'loai', 'khu_vuc_vi', 'khu_vuc_en', 'gia_thap', 'gia_cao', 'ghi_chu_vi', 'ghi_chu_en',
    'chung_nhan', 'hang', 'thang_xac_minh', 'het_han', 'link_bang_chung', 'nguoi_xac_minh']
const PARTNER_EXAMPLE = 'VÍ DỤ'
const fold = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const csvCell = v => (/[",\n\r;]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))

function downloadFile(name, text, type) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type }))
    a.download = name
    document.body.append(a)
    a.click()
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 1000)
}

/* Mẫu CSV: tiêu đề + 2 dòng ví dụ (tên bắt đầu bằng "VÍ DỤ" – bị bỏ qua khi nhập) + đối tác đang có (để sửa / xác minh lại hàng loạt) */
function partnerCsvTemplate() {
    const ex = (name, extra) => ({ diem_den: 'sa-pa', ten_co_so: `${PARTNER_EXAMPLE} – ${name} (xóa dòng này)`, loai: 'homestay', khu_vuc_vi: 'Bản Tả Van', khu_vuc_en: 'Ta Van village',
        gia_thap: 350000, gia_cao: 600000, ghi_chu_vi: 'Chủ nhà người Giáy, có bữa tối cùng gia đình', ghi_chu_en: 'Run by a Giay family, with family dinner', ...extra })
    const rows = [
        ex('Homestay A', { chung_nhan: 'cong-dong', thang_xac_minh: MONTH(), link_bang_chung: 'https://…/anh-giay-phep.jpg', nguoi_xac_minh: 'Tên người xác minh' }),
        ex('Homestay A', { chung_nhan: 'eco', thang_xac_minh: MONTH(), link_bang_chung: 'https://…/bien-ban-danh-gia.pdf', nguoi_xac_minh: 'Tên người xác minh' }),
    ]
    state.bundle.partners.partners.forEach(x => {
        const base = { diem_den: x.dest, ten_co_so: x.name, loai: x.type, khu_vuc_vi: x.area[0], khu_vuc_en: x.area[1], gia_thap: x.price[0], gia_cao: x.price[1], ghi_chu_vi: x.note[0], ghi_chu_en: x.note[1] }
        const certs = x.certifications && x.certifications.length ? x.certifications : [{}]
        certs.forEach(c => rows.push({ ...base, chung_nhan: c.scheme || '', hang: c.level || '', thang_xac_minh: c.verifiedAt || '', het_han: c.expires || '', link_bang_chung: c.proof || '', nguoi_xac_minh: c.verifiedBy || '' }))
    })
    return `﻿${[PARTNER_CSV_COLS, ...rows.map(r => PARTNER_CSV_COLS.map(k => r[k] ?? ''))].map(r => r.map(csvCell).join(',')).join('\r\n')}\r\n`
}

/* Đọc CSV (dấu phẩy hoặc chấm phẩy như Excel bản tiếng Việt, có ngoặc kép, xuống dòng trong ô) */
function parseCsv(text) {
    text = String(text).replace(/^﻿/, '')
    const first = text.split(/\r?\n/)[0] || ''
    const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : first.includes('\t') && !first.includes(',') ? '\t' : ','
    const rows = []
    let row = [], cell = '', q = false
    for (let i = 0; i < text.length; i++) {
        const ch = text[i]
        if (q) {
            if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ }
            else if (ch === '"') q = false
            else cell += ch
        } else if (ch === '"') q = true
        else if (ch === sep) { row.push(cell); cell = '' }
        else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i++
            row.push(cell); rows.push(row); row = []; cell = ''
        } else cell += ch
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
    return rows.filter(r => r.some(c => c.trim() !== ''))
}

const partnerMonth = v => {
    const s = String(v || '').trim()
    const m = s.match(/^(20\d{2})[-/.](\d{1,2})$/) || s.match(/^(\d{1,2})[-/.](20\d{2})$/)
    if (!m) return s
    const [y, mo] = m[1].length === 4 ? [m[1], m[2]] : [m[2], m[1]]
    return `${y}-${mo.padStart(2, '0')}`
}
const partnerPrice = v => {
    const s = String(v || '').toLowerCase().replace(/\s|đ|vnd/g, '')
    const k = /k$/.test(s)
    const n = Number(s.replace(/k$/, '').replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.'))
    return Number.isFinite(n) ? Math.round(k ? n * 1000 : n) : 0
}

/* Gộp các dòng CSV vào danh sách đối tác đang sửa; trả về { added, updated, certs, errors } */
function importPartnersCsv(text) {
    const rows = parseCsv(text)
    if (!rows.length) return { added: 0, updated: 0, certs: 0, errors: ['Tệp trống.'] }
    const head = rows[0].map(h => fold(h).replace(/ /g, '_'))
    const miss = ['diem_den', 'ten_co_so'].filter(k => !head.includes(k))
    if (miss.length) return { added: 0, updated: 0, certs: 0, errors: [`Thiếu cột ${miss.join(', ')} – hãy dùng mẫu CSV tải ở đây.`] }
    const dests = state.data.destinations.destinations
    const destOf = v => { const f = fold(v); return (dests.find(d => d.id === String(v).trim() || fold(d.name) === f || fold(d.id) === f) || {}).id }
    const typeOf = v => { const f = fold(v); return Object.entries(state.data.places.stayTypes).find(([k, l]) => k === f || l.some(x => fold(x) === f))?.[0] || (f.startsWith('du thuyen') ? 'boat' : '') }
    const schemeOf = v => { const f = fold(v); return Object.entries(CERT_OPTIONS).find(([k, l]) => k === String(v).trim() || fold(k) === f || fold(l.split(/ [–(]/)[0]) === f)?.[0] || '' }
    const list = state.bundle.partners.partners
    const out = { added: 0, updated: 0, certs: 0, errors: [] }
    const seen = new Set()
    rows.slice(1).forEach((r, n) => {
        const v = Object.fromEntries(head.map((h, i) => [h, String(r[i] ?? '').trim()]))
        const line = `Dòng ${n + 2}`
        if (!v.ten_co_so && !v.diem_den) return
        if (fold(v.ten_co_so).startsWith(fold(PARTNER_EXAMPLE))) return
        const dest = destOf(v.diem_den)
        if (!dest) { out.errors.push(`${line}: không nhận ra điểm đến "${v.diem_den}" (dùng mã như sa-pa, hoi-an hoặc tên điểm đến)`); return }
        if (!v.ten_co_so) { out.errors.push(`${line}: thiếu tên cơ sở`); return }
        let x = list.find(p => p.dest === dest && fold(p.name) === fold(v.ten_co_so))
        const key = `${dest}|${fold(v.ten_co_so)}`
        if (!x) {
            x = { ...newPartner(), dest, name: v.ten_co_so, certifications: [] }
            list.push(x)
            out.added++
        } else if (!seen.has(key)) out.updated++
        seen.add(key)
        if (v.loai) { const t = typeOf(v.loai); t ? (x.type = t) : out.errors.push(`${line}: loại "${v.loai}" không hợp lệ (homestay, hotel, resort, boat)`) }
        if (v.khu_vuc_vi) x.area[0] = v.khu_vuc_vi
        if (v.khu_vuc_en) x.area[1] = v.khu_vuc_en
        if (v.gia_thap) x.price[0] = partnerPrice(v.gia_thap)
        if (v.gia_cao) x.price[1] = partnerPrice(v.gia_cao)
        if (v.ghi_chu_vi) x.note[0] = v.ghi_chu_vi
        if (v.ghi_chu_en) x.note[1] = v.ghi_chu_en
        if (v.chung_nhan) {
            const scheme = schemeOf(v.chung_nhan)
            if (!scheme) { out.errors.push(`${line}: chứng nhận "${v.chung_nhan}" không hợp lệ (${Object.keys(CERT_OPTIONS).join(', ')})`); return }
            const c = { scheme, verifiedAt: partnerMonth(v.thang_xac_minh), proof: v.link_bang_chung, verifiedBy: v.nguoi_xac_minh }
            if (v.hang) c.level = v.hang
            if (v.het_han) c.expires = partnerMonth(v.het_han)
            const same = x.certifications.findIndex(y => y.scheme === scheme)
            if (same >= 0) x.certifications[same] = c
            else x.certifications.push(c)
            out.certs++
        }
    })
    return out
}

function partnerFormHtml() {
    const tr = state.data.trust.selfCriteria
    const box = '<span class="box"></span>'
    const crit = list => list.map((p, i) => `<tr><td>${box}</td><td>${i + 1}. ${esc(p[0])}</td><td class="ev"></td></tr>`).join('')
    const third = THIRD_PARTY_CERTS.map(k => `<li>${box} ${esc(CERT_OPTIONS[k].replace(/ \(bên thứ ba\)/, ''))} – hạng: ………… còn hạn tới: ……/………</li>`).join('')
    const dests = state.data.destinations.destinations.map(d => `${esc(d.name)} (<code>${esc(d.id)}</code>)`).join(' · ')
    const field = (label, wide) => `<div class="f${wide ? ' f--wide' : ''}"><span>${label}</span><i></i></div>`
    return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Phiếu thông tin đối tác xanh – Việt Travel</title>
<style>
body{font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1d2b26;background:#fff;max-width:820px;margin:0 auto;padding:24px 16px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:22px 0 8px;padding-bottom:4px;border-bottom:2px solid #1f7a5c}
.muted{color:#5b6b65;font-size:13px}.f{display:flex;gap:8px;align-items:flex-end;margin:8px 0}.f span{white-space:nowrap}.f i{flex:1;border-bottom:1px dotted #777;height:1.2em}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:0 24px}.f--wide{grid-column:1/-1}
table{width:100%;border-collapse:collapse;margin-top:4px}td,th{border:1px solid #c9d3cf;padding:6px 8px;vertical-align:top;text-align:left}th{background:#eef5f2;font-size:13px}
td:first-child{width:28px;text-align:center}.ev{width:38%}.box{display:inline-block;width:14px;height:14px;border:1.5px solid #333;border-radius:2px;vertical-align:-2px}
ul{list-style:none;padding:0;margin:4px 0}li{margin:6px 0}code{font-size:12px}.note{background:#f6f9f8;border-left:3px solid #1f7a5c;padding:8px 12px;font-size:13px}
@media print{body{padding:0}h2{break-after:avoid}table,tr{break-inside:avoid}}
@media (max-width:600px){.grid{grid-template-columns:1fr}}
</style></head><body>
<h1>Phiếu thông tin đối tác xanh</h1>
<p class="muted">Việt Travel · mẫu tháng ${MONTH()} · Mỗi cơ sở lưu trú điền một phiếu. Việt Travel chỉ hiển thị badge khi đã tự kiểm tra bằng chứng; badge tự ẩn sau 12 tháng nếu không xác minh lại.</p>

<h2>1. Thông tin cơ sở</h2>
<div class="grid">${field('Tên cơ sở:', true)}${field('Điểm đến:')}${field('Khu vực / thôn, bản:')}
<div class="f f--wide"><span>Loại:</span> ${box} Homestay ${box} Khách sạn ${box} Resort ${box} Du thuyền ngủ đêm</div>
${field('Giá phòng / đêm thấp nhất (VND):')}${field('Cao nhất (VND):')}${field('Người liên hệ:')}${field('Điện thoại / Zalo:')}
${field('Mô tả ngắn để hiện trên trang (tiếng Việt):', true)}${field('', true)}${field('Mô tả ngắn (tiếng Anh, nếu có):', true)}</div>

<h2>2. Chứng nhận của tổ chức bên thứ ba (nếu có)</h2>
<ul>${third}</ul>
<p class="note">Gửi kèm ảnh giấy chứng nhận hoặc link tra cứu trên trang của tổ chức cấp.</p>

<h2>3. Tiêu chí badge Cộng đồng (cần đạt đủ ${tr.community.length}/${tr.community.length})</h2>
<table><tr><th></th><th>Tiêu chí</th><th>Bằng chứng (ảnh, giấy tờ, ghi chú)</th></tr>${crit(tr.community)}</table>

<h2>4. Tiêu chí badge Eco (cần đạt ít nhất 3/${tr.eco.length})</h2>
<table><tr><th></th><th>Tiêu chí</th><th>Bằng chứng (ảnh, hóa đơn, mô tả)</th></tr>${crit(tr.eco)}</table>

<h2>5. Phần Việt Travel xác minh</h2>
<div class="grid">${field('Người xác minh:')}${field('Tháng xác minh (YYYY-MM):')}
<div class="f f--wide"><span>Hình thức:</span> ${box} Đến tận nơi ${box} Gọi video ${box} Tra cứu trên trang tổ chức cấp</div>
${field('Link bằng chứng đã lưu (https://…):', true)}
<div class="f f--wide"><span>Kết quả:</span> ${box} Cộng đồng ${box} Eco ${box} Chứng nhận bên thứ ba ${box} Chưa đạt</div></div>

<h2>6. Xác nhận của cơ sở</h2>
<p>Tôi xác nhận thông tin trên là đúng và đồng ý để Việt Travel hiển thị tên cơ sở, khu vực, giá tham khảo và badge trên website. Việt Travel có thể gỡ badge nếu thông tin không còn đúng.</p>
<div class="grid">${field('Họ tên, chức vụ:')}${field('Ngày:')}${field('Chữ ký:', true)}</div>

<p class="muted" style="margin-top:28px">Mã điểm đến dùng khi nhập CSV: ${dests}</p>
</body></html>`
}

function partnerImportHtml() {
    const log = state.partnerImport
    return `<div class="card" style="margin:12px 0">
        <h3 style="margin-top:0">Mẫu nhập đối tác</h3>
        <ol class="small">
            <li><strong>Phiếu thông tin</strong> – in hoặc gửi cho cơ sở điền; đã kèm tiêu chí badge Cộng đồng và Eco hiện hành.</li>
            <li><strong>Mẫu CSV</strong> – mở bằng Excel / Google Sheets, mỗi dòng là một chứng nhận của một cơ sở (cơ sở có 2 chứng nhận thì 2 dòng, cùng tên). Mẫu có sẵn các đối tác đang có để sửa hàng loạt; dòng bắt đầu bằng "${PARTNER_EXAMPLE}" bị bỏ qua.</li>
            <li><strong>Nhập từ CSV</strong> – lưu dạng CSV rồi chọn tệp: đối tác mới được thêm, đối tác trùng tên ở cùng điểm đến được cập nhật. Kiểm tra lại rồi mới đăng.</li>
        </ol>
        <div class="row" style="display:flex;flex-wrap:wrap;gap:8px">
            <button type="button" class="btn btn--ghost btn--sm" data-partner-form>⬇ Phiếu thông tin (in được)</button>
            <button type="button" class="btn btn--ghost btn--sm" data-partner-csv>⬇ Mẫu CSV</button>
            <label class="btn btn--sm">⬆ Nhập từ CSV<input type="file" accept=".csv,text/csv" id="partner-csv-file" hidden></label>
        </div>
        ${log ? `<p class="small" role="status" style="margin-bottom:0">Lần nhập gần nhất: thêm ${log.added}, cập nhật ${log.updated} cơ sở, ${log.certs} chứng nhận.${log.errors.length ? `</p><ul class="small text-bad">${log.errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '</p>'}` : ''}
    </div>`
}

function partnersTabs() {
    const list = state.bundle.partners.partners
    const g = greenStats()
    const tab = () => [
        { type: 'html', html: `${greenStatsHtml(g)}
            <p class="muted small">Mỗi đối tác là một chỗ ở cụ thể (có tên) của một điểm đến. Chỉ nhập khi đã tự tra cứu chứng nhận tại nguồn hoặc tự đánh giá theo
            <a href="../tieu-chi-badge/" target="_blank" rel="noopener">tiêu chí badge</a>. Badge tự ẩn sau 12 tháng kể từ tháng xác minh – xác minh lại thì sửa tháng xác minh.
            Số liệu bên trên tính theo dữ liệu đã đăng.</p>${partnerImportHtml()}` },
        { type: 'list', path: ['partners', 'partners'], label: `Đối tác (${list.length})`, addLabel: 'Thêm đối tác', newItem: newPartner,
            itemLabel: x => `${x.name || 'Đối tác mới'} · ${destOptions()[x.dest] || 'chưa chọn điểm đến'}${certWarning(x.certifications)}`,
            fields: i => [
                { type: 'group', fields: [
                    { type: 'select', path: ['partners', 'partners', i, 'dest'], label: 'Điểm đến', options: { '': '— chọn —', ...destOptions() } },
                    { type: 'text', path: ['partners', 'partners', i, 'name'], label: 'Tên cơ sở', placeholder: 'vd. Homestay A Phủ' },
                ] },
                { type: 'pair', path: ['partners', 'partners', i, 'area'], label: 'Khu vực' },
                { type: 'group', fields: [
                    { type: 'select', path: ['partners', 'partners', i, 'type'], label: 'Loại', options: Object.fromEntries(Object.entries(state.data.places.stayTypes).map(([k, v]) => [k, v[0]])) },
                    { type: 'range', path: ['partners', 'partners', i, 'price'], label: 'Giá phòng / đêm (VND)' },
                ] },
                { type: 'pair', path: ['partners', 'partners', i, 'note'], label: 'Ghi chú (hiện trên trang điểm đến)', multiline: true },
                certificationsField(['partners', 'partners', i, 'certifications']),
            ] },
    ]
    return { list: { label: 'Đối tác xanh', fields: tab } }
}

/* Trang Tổng quan: mục Bền vững – đối tác, chứng nhận cần xác minh lại, tour chưa rà mục động vật */
function greenDashboardHtml() {
    const g = greenStats()
    const tours = state.data.tours.tours
    const unchecked = tours.filter(x => typeof x.animalFree !== 'boolean')
    const certRow = x => `<li><a href="#/partners"><strong>${esc(x.stay)}</strong> · ${esc(destOptions()[x.dest] || x.dest)} · ${esc(CERT_OPTIONS[x.c.scheme] || x.c.scheme)}</a>
        <span class="${x.left < 0 ? 'text-bad' : 'muted'} small">${x.left < 0 ? 'badge đã ẩn – cần xác minh lại' : x.left === 0 ? 'hết hiệu lực cuối tháng này' : `còn ${x.left} tháng`}</span></li>`
    return `
        <section class="card">
            <div class="card__head"><h2>Bền vững</h2><a href="#/partners">Đối tác xanh →</a></div>
            ${greenStatsHtml(g)}
            ${g.hidden.length + g.soon.length ? `<h3>Cần xác minh lại</h3><ul class="green-due">${[...g.hidden, ...g.soon].map(certRow).join('')}</ul>`
                : `<p class="muted small">${g.partners ? 'Không có chứng nhận nào sắp hết hạn trong 2 tháng tới.' : 'Chưa có đối tác nào – bấm "Đối tác xanh" để nhập đối tác đầu tiên.'}</p>`}
            <p class="small">${unchecked.length
                ? `<a href="#/tours">${unchecked.length} / ${tours.length} tour</a> chưa rà mục "Không khai thác động vật" (${unchecked.map(x => esc(x.name[0])).join(', ')}).`
                : `<span class="text-ok">Đã rà mục động vật cho cả ${tours.length} tour.</span>`}</p>
        </section>`
}

/* Các loại dữ liệu không phải điểm đến: cách mở, kiểm tra, lưu và tab của từng loại */
/*==================== TRANG TIN CẬY & BỀN VỮNG (data/trust.json) ====================*/
const TRUST_SLUGS = { 'ben-vung': 'Bền vững', 've-chung-toi': 'Về Việt Travel', 'cam-ket': 'Cam kết', 'tieu-chi-badge': 'Tiêu chí badge', 'cach-tinh-chi-phi': 'Cách tính chi phí', 'minh-bach': 'Báo cáo minh bạch' }
const TRUST_TOKENS = ['dest', 'tours', 'treks', 'guides', 'events', 'issues', 'privacy']
const TRUST_HELP = 'Chỗ giữ trong câu (giữ nguyên cả hai bản): {dest} {tours} {treks} {guides} {events} = số lượng tự đếm · {link:cam-ket} = link trang tin cậy (ve-chung-toi, cam-ket, tieu-chi-badge, cach-tinh-chi-phi, ben-vung, minh-bach) · {issues} = link báo lỗi GitHub · {privacy} = link Chính sách bảo mật.'

const toEditableTrustSections = list => list.map(sec => ({
    title: [...sec.title],
    items: sec.items.map(x => (Array.isArray(x) ? { kind: '', text: [...x], alt: ['', ''] } : { kind: 'aff', text: [...x.affiliate], alt: [...x.noAffiliate] })),
}))
function toEditableTrust(d) {
    return {
        about: toEditableTrustSections(d.about),
        commitments: toEditableTrustSections(d.commitments),
        badgeRules: d.badgeRules.map(p => [...p]),
        eco: d.selfCriteria.eco.map(p => [...p]),
        community: d.selfCriteria.community.map(p => [...p]),
        does: d.hub.does.map(p => [...p]),
        notYet: d.hub.notYet.map(p => [...p]),
        experiences: d.hub.experiences.map(x => ({ title: [...x.title], text: [...x.text], month: x.month, dest: x.dest || '', by: x.by || '' })),
    }
}

const fromEditableTrustSections = list => list.map(sec => ({
    title: trimPair(sec.title),
    items: sec.items.map(x => (x.kind === 'aff' ? { affiliate: trimPair(x.text), noAffiliate: trimPair(x.alt) } : trimPair(x.text))),
}))
function fromEditableTrust(e) {
    const old = state.data.trust
    const body = {
        about: fromEditableTrustSections(e.about),
        commitments: fromEditableTrustSections(e.commitments),
        badgeRules: e.badgeRules.map(trimPair),
        selfCriteria: { eco: e.eco.map(trimPair), community: e.community.map(trimPair) },
        hub: {
            does: e.does.map(trimPair),
            notYet: e.notYet.map(trimPair),
            experiences: e.experiences.map(x => ({
                title: trimPair(x.title), text: trimPair(x.text), month: String(x.month || '').trim(),
                ...(x.dest ? { dest: x.dest } : {}), ...(String(x.by || '').trim() ? { by: String(x.by).trim() } : {}),
            })),
        },
    }
    /* Đổi nội dung thì tự cập nhật tháng hiển thị "Cập nhật: tháng …" */
    const same = JSON.stringify(body) === JSON.stringify({ about: old.about, commitments: old.commitments, badgeRules: old.badgeRules, selfCriteria: old.selfCriteria, hub: old.hub })
    return { $schema: old.$schema, updated: same ? old.updated : MONTH(), ...body }
}

function validateTrust(d) {
    const e = []
    const tokens = (where, p) => p.forEach(text => [...text.matchAll(/\{([^}]*)\}/g)].forEach(([tok, inner]) => {
        const link = inner.match(/^link:(.+)$/)
        if (link ? !TRUST_SLUGS[link[1]] : !TRUST_TOKENS.includes(inner)) e.push(`${where}: chỗ giữ ${tok} không hợp lệ`)
    }))
    const pair = (where, p) => { if (!pairFilled(p)) e.push(`${where}: cần đủ tiếng Việt và tiếng Anh`); else tokens(where, p) }
    const sections = (name, list) => {
        if (!list.length) e.push(`${name}: cần ít nhất một mục`)
        list.forEach((sec, i) => {
            const w = `${name} – mục ${i + 1} (${sec.title[0] || 'mới'})`
            pair(`${w}, tiêu đề`, sec.title)
            if (!sec.items.length) e.push(`${w}: cần ít nhất một đoạn`)
            sec.items.forEach((x, j) => (Array.isArray(x) ? pair(`${w}, đoạn ${j + 1}`, x) : (pair(`${w}, đoạn ${j + 1} (có mã đối tác)`, x.affiliate), pair(`${w}, đoạn ${j + 1} (chưa có mã)`, x.noAffiliate))))
        })
    }
    sections('Về Việt Travel', d.about)
    sections('Cam kết', d.commitments)
    if (!d.badgeRules.length) e.push('Quy tắc badge: cần ít nhất một dòng')
    d.badgeRules.forEach((p, i) => pair(`Quy tắc badge ${i + 1}`, p))
    if (d.selfCriteria.eco.length < 3) e.push('Quy tắc badge – tiêu chí Eco: cần ít nhất 3 tiêu chí (badge yêu cầu đạt 3)')
    d.selfCriteria.eco.forEach((p, i) => pair(`Quy tắc badge – tiêu chí Eco ${i + 1}`, p))
    if (!d.selfCriteria.community.length) e.push('Quy tắc badge – điều kiện Cộng đồng: cần ít nhất một dòng')
    d.selfCriteria.community.forEach((p, i) => pair(`Quy tắc badge – điều kiện Cộng đồng ${i + 1}`, p))
    if (!d.hub.does.length) e.push('Bền vững – Việt Travel làm gì: cần ít nhất một dòng')
    d.hub.does.forEach((p, i) => pair(`Bền vững – Việt Travel làm gì ${i + 1}`, p))
    d.hub.notYet.forEach((p, i) => pair(`Bền vững – Điều chưa có ${i + 1}`, p))
    const ids = new Set(state.data.destinations.destinations.map(x => x.id))
    d.hub.experiences.forEach((x, i) => {
        const w = `Trải nghiệm ${i + 1} (${x.title[0] || 'mới'})`
        pair(`${w}, tiêu đề`, x.title)
        pair(`${w}, nội dung`, x.text)
        if (!YM_RE.test(x.month)) e.push(`${w}: tháng đi dạng YYYY-MM`)
        else if (x.month > MONTH()) e.push(`${w}: tháng đi ở tương lai – chỉ ghi chuyến đã đi`)
        if (x.dest && !ids.has(x.dest)) e.push(`${w}: điểm đến không tồn tại`)
    })
    return e
}

function buildTrustFiles(d) {
    const text = `${JSON.stringify(d, null, 2)}\n`
    return text === state.texts.trust ? {} : { [FILES.trust]: text }
}

function trustSectionsField(key, label) {
    return {
        type: 'list', path: ['trust', key], label, addLabel: 'Thêm mục',
        newItem: () => ({ title: ['', ''], items: [{ kind: '', text: ['', ''], alt: ['', ''] }] }),
        itemLabel: x => x.title[0] || 'Mục mới',
        fields: i => [
            { type: 'pair', path: ['trust', key, i, 'title'], label: 'Tiêu đề mục' },
            { type: 'list', path: ['trust', key, i, 'items'], label: 'Các đoạn', addLabel: 'Thêm đoạn',
                newItem: () => ({ kind: '', text: ['', ''], alt: ['', ''] }),
                itemLabel: x => `${x.kind === 'aff' ? '⇄ ' : ''}${x.text[0] || '(trống)'}`,
                fields: j => {
                    const x = state.bundle.trust[key][i].items[j]
                    const p = ['trust', key, i, 'items', j]
                    return [
                        { type: 'select', path: [...p, 'kind'], label: 'Hiển thị', rerender: true,
                            options: { '': 'Luôn hiện', aff: 'Đổi theo việc có bật mã đối tác (affiliate)' } },
                        { type: 'pair', path: [...p, 'text'], label: x.kind === 'aff' ? 'Khi đã bật mã đối tác' : 'Nội dung', multiline: true },
                        ...(x.kind === 'aff' ? [{ type: 'pair', path: [...p, 'alt'], label: 'Khi chưa bật mã đối tác', multiline: true }] : []),
                    ]
                } },
        ],
    }
}

function trustTabs() {
    const note = html => ({ type: 'html', html: `<p class="muted small">${html}</p><p class="muted small">${esc(TRUST_HELP)}</p>` })
    const ex = ['trust', 'experiences']
    return {
        about: { label: 'Về Việt Travel', fields: () => [note('Trang <a href="../ve-chung-toi/" target="_blank" rel="noopener">Về Việt Travel ↗</a>. Số điểm đến, tour… tự đếm khi build.'), trustSectionsField('about', 'Các mục')] },
        commitments: { label: 'Cam kết', fields: () => [note('Trang <a href="../cam-ket/" target="_blank" rel="noopener">Cam kết ↗</a>. Chỉ ghi điều site thật sự làm.'), trustSectionsField('commitments', 'Các cam kết')] },
        rules: { label: 'Quy tắc badge', fields: () => [note('Mục "Quy tắc hiển thị" ở trang <a href="../tieu-chi-badge/" target="_blank" rel="noopener">Tiêu chí badge ↗</a>. Bảng badge phía trên tự sinh từ danh sách chứng nhận.'),
            pairList(['trust', 'eco'], 'Tiêu chí Eco (badge cần đạt ít nhất 3)', 'Thêm tiêu chí'),
            pairList(['trust', 'community'], 'Điều kiện badge Cộng đồng (cần đạt tất cả)', 'Thêm điều kiện'),
            pairList(['trust', 'badgeRules'], 'Quy tắc hiển thị', 'Thêm quy tắc')] },
        hub: { label: 'Bền vững', fields: () => [
            note('Trang <a href="../ben-vung/" target="_blank" rel="noopener">Bền vững ↗</a>. Danh sách ga tàu, nơi ít CO₂ và tour xanh tự tính từ dữ liệu – ở đây chỉ sửa phần chữ.'),
            pairList(['trust', 'does'], 'Việt Travel làm gì', 'Thêm dòng'),
            pairList(['trust', 'notYet'], 'Điều chưa có (ghi thật điều chưa làm được)', 'Thêm dòng'),
        ] },
        stories: { label: `Trải nghiệm thật (${state.bundle.trust.experiences.length})`, fields: () => [
            { type: 'html', html: '<p class="muted small">Chuyến đi có thật của người viết – hiện thành mục "Trải nghiệm thật" trên trang Bền vững (trống thì không hiện). Không ghi chuyến chưa đi hoặc nghe kể lại.</p>' },
            { type: 'list', path: ex, label: 'Trải nghiệm', addLabel: 'Thêm trải nghiệm',
                newItem: () => ({ title: ['', ''], text: ['', ''], month: MONTH(), dest: '', by: '' }),
                itemLabel: x => `${x.title[0] || 'Trải nghiệm mới'} · ${x.month || '?'}`,
                fields: i => [
                    { type: 'pair', path: [...ex, i, 'title'], label: 'Tiêu đề' },
                    { type: 'group', cols: 3, fields: [
                        { type: 'text', path: [...ex, i, 'month'], label: 'Tháng đi (YYYY-MM)', placeholder: MONTH() },
                        { type: 'select', path: [...ex, i, 'dest'], label: 'Điểm đến (tùy chọn)', options: { '': '— không —', ...destOptions() } },
                        { type: 'text', path: [...ex, i, 'by'], label: 'Người viết (tùy chọn)' },
                    ] },
                    { type: 'pair', path: [...ex, i, 'text'], label: 'Nội dung', multiline: true },
                ] },
        ] },
    }
}

/*==================== CẤU HÌNH TÍNH NĂNG (assets/js/config.js) ====================*/
/* Mỗi ô ứng với đúng một dòng `khóa: '...'` trong config.js – đọc và ghi bằng biểu thức có đích nên chú thích trong file giữ nguyên */
const CFG_KEYS = [
    { id: 'newsletterEndpoint', re: /(\bnewsletterEndpoint:\s*)'((?:[^'\\]|\\.)*)'/, group: 'forms', kind: 'url',
        label: 'Đăng ký nhận tin – URL form', placeholder: 'https://formspree.io/f/xxxxxxx',
        help: 'Tạo form miễn phí ở formspree.io rồi dán URL form. Để trống: mục đăng ký ở trang chủ được ẩn.' },
    { id: 'reportEndpoint', re: /(\breportEndpoint:\s*)'((?:[^'\\]|\\.)*)'/, group: 'forms', kind: 'url',
        label: 'Báo sai thông tin – URL form', placeholder: 'https://formspree.io/f/yyyyyyy',
        help: 'Có thể là một form Formspree khác. Để trống: nút mở GitHub Issue điền sẵn (người báo cần tài khoản GitHub).' },
    { id: 'assistantEndpoint', re: /(\bassistantEndpoint:\s*)'((?:[^'\\]|\\.)*)'/, group: 'worker', kind: 'url',
        label: 'Trợ lý hỏi đáp – URL Worker', placeholder: 'https://<tên-worker>.<tài-khoản>.workers.dev',
        help: 'Deploy thư mục worker/ (xem worker/README.md) rồi dán URL. Để trống: không hiện nút "Hỏi Việt Travel".' },
    { id: 'metricsEndpoint', re: /(\bmetricsEndpoint:\s*)'((?:[^'\\]|\\.)*)'/, group: 'worker', kind: 'metric',
        label: 'Đếm tính năng xanh – URL /metric', placeholder: 'https://<worker trợ lý>/metric',
        help: 'Chỉ cộng dồn số lần dùng theo tháng, không gửi trang, IP hay mã người dùng. Cần bật KV METRICS cho Worker (worker/README.md). Bật lên thì trang Chính sách bảo mật tự thêm mục nói rõ.' },
    ...['booking.com', 'agoda.com', 'airbnb.com', 'vexere.com'].map(host => ({
        id: `param:${host}`, re: new RegExp(`('${host.replace('.', '\\.')}':\\s*)'((?:[^'\\\\]|\\\\.)*)'`), group: 'aff', kind: 'param',
        label: `${host} – chuỗi thêm vào link`, placeholder: 'vd. aid=1234567',
        help: 'Lấy trong trang quản lý chương trình đối tác. Không gõ dấu ? hay & ở đầu.' })),
    { id: 'wrap:klook.com', re: /('klook\.com':\s*)'((?:[^'\\]|\\.)*)'/, group: 'aff', kind: 'wrap',
        label: 'klook.com – mẫu link bọc', placeholder: 'https://…{url}…',
        help: 'Chép đúng mẫu link do Klook cung cấp; {url} là chỗ đặt link gốc.' },
    { id: 'giscus:repoId', re: /(\brepoId:\s*)'((?:[^'\\]|\\.)*)'/, group: 'giscus', kind: 'id',
        label: 'Giscus – data-repo-id', placeholder: 'R_…',
        help: 'Bật Discussions cho repo, cài app giscus, rồi vào giscus.app nhập repo để lấy mã.' },
    { id: 'giscus:category', re: /(\bcategory:\s*)'((?:[^'\\]|\\.)*)'/, group: 'giscus', kind: 'id',
        label: 'Giscus – data-category', placeholder: 'Announcements', help: 'Tên chuyên mục Discussions dùng cho bình luận.' },
    { id: 'giscus:categoryId', re: /(\bcategoryId:\s*)'((?:[^'\\]|\\.)*)'/, group: 'giscus', kind: 'id',
        label: 'Giscus – data-category-id', placeholder: 'DIC_…', help: 'Lấy cùng chỗ với data-repo-id trên giscus.app.' },
]
const CFG_GROUPS = {
    forms: 'Biểu mẫu', worker: 'Trợ lý & đếm xanh', aff: 'Mã đối tác (affiliate)', giscus: 'Bình luận Giscus',
}
const cfgUnescape = v => v.replace(/\\(.)/g, '$1')
const cfgEscape = v => v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")

/* Tìm khóa trong mã, bỏ qua chú thích (chú thích có ví dụ cùng dạng 'booking.com': '…') */
function cfgFind(text, re) {
    const masked = (text || '').replace(/\/\*[\s\S]*?\*\//g, c => c.replace(/[^\n]/g, ' '))
    const m = re.exec(masked)
    return m && { index: m.index, length: m[0].length, pre: m[1], value: cfgUnescape(text.slice(m.index + m[1].length + 1, m.index + m[0].length - 1)) }
}

function readConfig(text) {
    return Object.fromEntries(CFG_KEYS.map(k => { const m = cfgFind(text, k.re); return [k.id, m ? m.value : null] }))
}

/* Các tính năng phụ thuộc cấu hình – bật khi đủ khóa */
function configFeatures(v) {
    const on = id => Boolean(String(v[id] || '').trim())
    const aff = CFG_KEYS.filter(k => k.group === 'aff' && on(k.id)).map(k => k.id.split(':')[1])
    return [
        { name: 'Đăng ký nhận tin', on: on('newsletterEndpoint'), off: 'mục đăng ký ở trang chủ được ẩn', tab: 'forms' },
        { name: 'Báo sai thông tin qua form', on: on('reportEndpoint'), off: 'mở GitHub Issue điền sẵn', tab: 'forms' },
        { name: 'Trợ lý hỏi đáp', on: on('assistantEndpoint'), off: 'không hiện nút hỏi đáp', tab: 'worker' },
        { name: 'Đếm tính năng xanh', on: on('metricsEndpoint'), off: 'không gửi gì', tab: 'worker' },
        { name: 'Mã đối tác trên link đặt chỗ', on: aff.length > 0, note: aff.length ? aff.join(', ') : '', off: 'link giữ nguyên', tab: 'aff' },
        { name: 'Bình luận Giscus', on: on('giscus:repoId') && on('giscus:category') && on('giscus:categoryId'), off: 'mục bình luận ẩn', tab: 'giscus' },
    ]
}

function configStatusHtml(v) {
    return `<table class="cfg-status"><tbody>${configFeatures(v).map(f => `<tr>
        <td>${esc(f.name)}</td>
        <td>${f.on ? `<span class="badge badge--ok">Đang bật</span>${f.note ? ` <span class="muted small">${esc(f.note)}</span>` : ''}` : `<span class="badge badge--miss">Chưa bật</span> <span class="muted small">– ${esc(f.off)}</span>`}</td>
    </tr>`).join('')}</tbody></table>`
}

const toEditableConfig = () => readConfig(state.texts.config)
const fromEditableConfig = c => Object.fromEntries(CFG_KEYS.map(k => [k.id, c[k.id] === null ? null : String(c[k.id] || '').trim()]))

function validateConfig(c) {
    const e = []
    CFG_KEYS.forEach(k => {
        const v = c[k.id]
        if (v === null) { e.push(`${k.label}: không tìm thấy dòng tương ứng trong ${TEXT_FILES.config} – sửa file trực tiếp`); return }
        if (!v) return
        if (/[\n\r]/.test(v)) e.push(`${k.label}: không được xuống dòng`)
        if ((k.kind === 'url' || k.kind === 'metric') && !/^https:\/\/[^\s/]+\.[^\s]+$/.test(v)) e.push(`${k.label}: cần URL bắt đầu bằng https://`)
        if (k.kind === 'metric' && !/\/metric$/.test(v)) e.push(`${k.label}: URL phải kết thúc bằng /metric`)
        if (k.kind === 'param' && (/^[?&]/.test(v) || /\s/.test(v) || !v.includes('='))) e.push(`${k.label}: dạng tên=giá-trị, không dấu cách, không bắt đầu bằng ? hay &`)
        if (k.kind === 'wrap' && (!/^https:\/\//.test(v) || !v.includes('{url}'))) e.push(`${k.label}: mẫu phải bắt đầu bằng https:// và chứa {url}`)
        if (k.kind === 'id' && /\s/.test(v)) e.push(`${k.label}: không chứa dấu cách`)
    })
    const g = ['giscus:repoId', 'giscus:categoryId'].map(id => Boolean(c[id]))
    if (g[0] !== g[1]) e.push('Bình luận Giscus: cần điền cả data-repo-id lẫn data-category-id (thiếu một thì mục bình luận vẫn ẩn)')
    return e
}

function buildConfigFiles(c) {
    let text = state.texts.config
    CFG_KEYS.forEach(k => {
        const m = c[k.id] !== null && cfgFind(text, k.re)
        if (m) text = `${text.slice(0, m.index)}${m.pre}'${cfgEscape(c[k.id])}'${text.slice(m.index + m.length)}`
    })
    return text === state.texts.config ? {} : { [TEXT_FILES.config]: text }
}

function configDashboardHtml() {
    const f = configFeatures(readConfig(state.texts.config))
    return `
        <section class="card" data-config-card>
            <div class="card__head"><h2>Cấu hình tính năng</h2><a href="#/config">Sửa →</a></div>
            <p class="muted small">${f.filter(x => x.on).length} / ${f.length} tính năng cần dịch vụ ngoài đang bật.</p>
            ${configStatusHtml(readConfig(state.texts.config))}
        </section>`
}

function configTabs() {
    const now = readConfig(state.texts.config)
    const tab = group => () => [
        ...(group === 'forms' ? [{ type: 'html', html: `<p class="muted small">Trạng thái đang chạy trên site (theo nhánh main):</p>${configStatusHtml(now)}
            <p class="muted small">Số liệu Cloudflare ở ô Lượt truy cập không nằm ở đây: cần hai secret <code>CF_API_TOKEN</code> và <code>CF_ACCOUNT_ID</code> trong GitHub → Settings → Secrets and variables → Actions. Không dán token vào trang này – mọi thứ ở đây đều công khai trong mã nguồn.</p>` }] : []),
        ...CFG_KEYS.filter(k => k.group === group).map(k => ({ type: 'text', path: ['config', k.id], label: k.label, placeholder: k.placeholder, help: k.help })),
    ]
    return Object.fromEntries(Object.entries(CFG_GROUPS).map(([g, label]) => [g, { label, fields: tab(g) }]))
}

const MODES = {
    site: {
        route: '/site', label: 'Giao diện & mùa', firstTab: 'general',
        desc: 'Màu giao diện, slogan, ảnh bìa trang chủ và các mùa / chiến dịch tự đổi theo ngày.',
        open: () => ({ site: toEditableSite(state.data.site) }),
        working: b => fromEditableSite(b.site), validate: validateSite, files: buildSiteFiles, tabs: siteTabs,
        errorTab: msg => { const m = msg.match(/^Mùa (\d+)/); return m ? `s${Number(m[1]) - 1}` : 'general' },
        extraTab: '<button type="button" class="tab--add" data-season-add>＋ Thêm mùa</button>',
        datalist: () => linkDatalist(),
        view: '<a class="btn btn--ghost btn--sm" href="../" target="_blank" rel="noopener">Trang chủ hiện tại ↗</a><button type="button" class="btn btn--sm" data-preview>👁 Xem trước trang chủ</button>',
        pr: w => ({ title: 'Cập nhật giao diện & mùa', slug: 'giao-dien', summary: `Cập nhật giao diện & mùa (\`data/site.json\`) từ trang quản trị: ${w.seasons.length} mùa (${w.seasons.filter(x => x.enabled).map(x => x.name).join(', ') || 'không mùa nào bật'}).` }),
    },
    events: {
        route: '/events', label: 'Lễ hội & sự kiện', firstTab: 'festival',
        desc: 'Lễ hội, mùa cảnh sắc, kỳ nghỉ lễ đông khách và thời tiết cần lưu ý theo tháng.',
        open: () => ({ events: toEditableEvents(state.data.events) }),
        working: b => fromEditableEvents(b.events), validate: validateEvents, files: buildEventsFiles, tabs: eventsTabs,
        errorTab: msg => { const m = msg.match(/^Sự kiện (\d+)/); const ev = m && state.bundle.events.events[Number(m[1]) - 1]; return ev ? ev.type : 'festival' },
        extraTab: '', datalist: () => '',
        view: `<a class="btn btn--ghost btn--sm" href="../thang/${new Date().getMonth() + 1}/index.html" target="_blank" rel="noopener">Xem trang tháng này ↗</a>`,
        pr: w => ({ title: 'Cập nhật lễ hội & sự kiện', slug: 'su-kien', summary: `Cập nhật lễ hội & sự kiện (\`data/events.json\`) từ trang quản trị: ${w.events.length} sự kiện.` }),
    },
    treks: {
        route: '/treks', label: 'Trekking', firstTab: 't0',
        desc: 'Các cung trekking: độ khó, quãng đường, lịch trình từng chặng, chi phí, lưu ý an toàn và ảnh.',
        open: () => ({ treks: toEditableTreks(state.data.treks) }),
        working: b => fromEditableTreks(b.treks), validate: validateTreks, files: buildTreksFiles, tabs: treksTabs,
        errorTab: msg => { const m = msg.match(/^Cung (\d+)/); return m ? `t${Number(m[1]) - 1}` : 't0' },
        extraTab: '<button type="button" class="tab--add" data-item-add>＋ Thêm cung</button>',
        items: { list: b => b.treks.treks, make: () => newTrek(), prefix: 't', name: x => x.name[0] || x.id, confirmDel: 'Trang của cung sẽ bị gỡ khỏi site sau khi đăng.' },
        datalist: () => '',
        view: `<a class="btn btn--ghost btn--sm" href="../trekking/" target="_blank" rel="noopener">Trang Trekking hiện tại ↗</a>`,
        pr: w => {
            const old = new Map(state.data.treks.treks.map(t => [t.id, JSON.stringify(t)]))
            const added = w.treks.filter(t => !old.has(t.id)).map(t => t.name[0])
            const edited = w.treks.filter(t => old.has(t.id) && old.get(t.id) !== JSON.stringify(t)).map(t => t.name[0])
            const ids = new Set(w.treks.map(t => t.id))
            const removed = state.data.treks.treks.filter(t => !ids.has(t.id)).map(t => t.name[0])
            const parts = [added.length && `thêm ${added.join(', ')}`, edited.length && `sửa ${edited.join(', ')}`, removed.length && `xóa ${removed.join(', ')}`].filter(Boolean)
            const what = parts.join('; ') || 'sắp xếp lại'
            return { title: `Trekking: ${what}`.slice(0, 120), slug: 'trekking', summary: `Cập nhật trekking (\`data/treks.json\`) từ trang quản trị: ${what} – ${w.treks.length} cung.` }
        },
    },
    tours: {
        route: '/tours', label: 'Tour & combo', firstTab: 'u0',
        desc: 'Gói tour 1 – 7 ngày, một hoặc nhiều điểm đến: điểm đến, phong cách, lưu trú, lịch trình chọn từ điểm tham quan có sẵn – chi phí tự tính trên site.',
        open: () => ({ tours: toEditableTours(state.data.tours) }),
        working: b => fromEditableTours(b.tours), validate: validateTours, files: buildToursFiles, tabs: toursTabs,
        errorTab: msg => { const m = msg.match(/^Tour (\d+)/); return m ? `u${Number(m[1]) - 1}` : 'u0' },
        extraTab: '<button type="button" class="tab--add" data-item-add>＋ Thêm tour</button>',
        items: { list: b => b.tours.tours, make: () => newTour(), prefix: 'u', name: x => x.name[0] || x.id, confirmDel: 'Trang của tour sẽ bị gỡ khỏi site sau khi đăng.' },
        datalist: () => '',
        view: '<a class="btn btn--ghost btn--sm" href="../tour/" target="_blank" rel="noopener">Trang Tour hiện tại ↗</a>',
        pr: w => {
            const old = new Map(state.data.tours.tours.map(x => [x.id, JSON.stringify(x)]))
            const added = w.tours.filter(x => !old.has(x.id)).map(x => x.name[0])
            const edited = w.tours.filter(x => old.has(x.id) && old.get(x.id) !== JSON.stringify(x)).map(x => x.name[0])
            const ids = new Set(w.tours.map(x => x.id))
            const removed = state.data.tours.tours.filter(x => !ids.has(x.id)).map(x => x.name[0])
            const parts = [added.length && `thêm ${added.join(', ')}`, edited.length && `sửa ${edited.join(', ')}`, removed.length && `xóa ${removed.join(', ')}`].filter(Boolean)
            const what = parts.join('; ') || 'sắp xếp lại'
            return { title: `Tour: ${what}`.slice(0, 120), slug: 'tour', summary: `Cập nhật tour & combo (\`data/tours.json\`) từ trang quản trị: ${what} – ${w.tours.length} tour.` }
        },
    },
    guides: {
        route: '/guides', label: 'Cẩm nang', firstTab: 'g0',
        desc: 'Các bài cẩm nang du lịch: tiêu đề, tóm tắt, từng mục (đoạn văn, danh sách, bảng tự sinh) và điểm đến liên quan.',
        open: () => ({ guides: toEditableGuides(state.data.guides) }),
        working: b => fromEditableGuides(b.guides), validate: validateGuides, files: buildGuidesFiles, tabs: guidesTabs,
        errorTab: msg => { const m = msg.match(/^Bài (\d+)/); return m ? `g${Number(m[1]) - 1}` : 'general' },
        extraTab: '<button type="button" class="tab--add" data-item-add>＋ Thêm bài</button>',
        items: { list: b => b.guides.guides, make: () => newGuide(), prefix: 'g', name: x => x.title[0] || x.slug, confirmDel: 'Trang của bài sẽ bị gỡ khỏi site sau khi đăng.' },
        datalist: () => iconDatalist(),
        view: '<a class="btn btn--ghost btn--sm" href="../cam-nang/" target="_blank" rel="noopener">Trang Cẩm nang hiện tại ↗</a>',
        pr: w => {
            const old = new Map(state.data.guides.guides.map(g => [g.slug, JSON.stringify(g)]))
            const added = w.guides.filter(g => !old.has(g.slug)).map(g => g.title[0])
            const edited = w.guides.filter(g => old.has(g.slug) && old.get(g.slug) !== JSON.stringify(g)).map(g => g.title[0])
            const slugs = new Set(w.guides.map(g => g.slug))
            const removed = state.data.guides.guides.filter(g => !slugs.has(g.slug)).map(g => g.title[0])
            const parts = [added.length && `thêm "${added.join('", "')}"`, edited.length && `sửa "${edited.join('", "')}"`, removed.length && `xóa "${removed.join('", "')}"`].filter(Boolean)
            const what = parts.join('; ') || 'cập nhật'
            return { title: `Cẩm nang: ${what}`.slice(0, 120), slug: 'cam-nang', summary: `Cập nhật cẩm nang (\`data/guides.json\`) từ trang quản trị: ${what} – ${w.guides.length} bài.` }
        },
    },
    trust: {
        route: '/trust', label: 'Trang tin cậy & Bền vững', firstTab: 'about',
        desc: 'Phần chữ của trang Về Việt Travel, Cam kết, quy tắc badge và trang Bền vững (kể cả trải nghiệm thật). Số liệu vẫn tự tính từ dữ liệu.',
        open: () => ({ trust: toEditableTrust(state.data.trust) }),
        working: b => fromEditableTrust(b.trust), validate: validateTrust, files: buildTrustFiles, tabs: trustTabs,
        errorTab: msg => (msg.startsWith('Cam kết') ? 'commitments' : msg.startsWith('Quy tắc') ? 'rules' : msg.startsWith('Bền vững') ? 'hub' : msg.startsWith('Trải nghiệm') ? 'stories' : 'about'),
        extraTab: '', datalist: () => '',
        view: '<a class="btn btn--ghost btn--sm" href="../ben-vung/" target="_blank" rel="noopener">Trang Bền vững ↗</a>',
        pr: w => {
            const old = state.data.trust
            const parts = [['about', 'Về Việt Travel'], ['commitments', 'Cam kết'], ['badgeRules', 'quy tắc badge'], ['selfCriteria', 'tiêu chí tự đánh giá']].filter(([k]) => JSON.stringify(old[k]) !== JSON.stringify(w[k])).map(([, l]) => l)
            if (JSON.stringify({ ...old.hub, experiences: [] }) !== JSON.stringify({ ...w.hub, experiences: [] })) parts.push('Bền vững')
            const added = w.hub.experiences.length - old.hub.experiences.length
            if (JSON.stringify(old.hub.experiences) !== JSON.stringify(w.hub.experiences)) parts.push(added > 0 ? `thêm ${added} trải nghiệm thật` : 'trải nghiệm thật')
            const what = parts.join(', ') || 'không đổi'
            return { title: `Trang tin cậy: ${what}`.slice(0, 120), slug: 'trang-tin-cay', summary: `Cập nhật nội dung trang tin cậy (\`data/trust.json\`) từ trang quản trị: ${what}.` }
        },
    },
    config: {
        route: '/config', label: 'Cấu hình tính năng', firstTab: 'forms',
        desc: 'Bật / tắt các tính năng cần dịch vụ ngoài: form nhận tin, form báo sai, trợ lý, đếm tính năng xanh, mã đối tác, bình luận. Lưu = sửa assets/js/config.js qua Pull Request.',
        open: () => ({ config: toEditableConfig() }),
        working: b => fromEditableConfig(b.config), validate: validateConfig, files: buildConfigFiles, tabs: configTabs,
        errorTab: msg => (CFG_KEYS.find(k => msg.startsWith(k.label)) || { group: msg.startsWith('Bình luận') ? 'giscus' : 'forms' }).group,
        extraTab: '', datalist: () => '',
        view: '',
        pr: w => {
            const old = readConfig(state.texts.config)
            const changed = CFG_KEYS.filter(k => (old[k.id] || '') !== (w[k.id] || '')).map(k => `${k.label.split(' – ')[0]} (${w[k.id] ? 'đặt' : 'xóa'})`)
            const what = changed.join(', ') || 'không đổi'
            return { title: `Cấu hình tính năng: ${what}`.slice(0, 120), slug: 'cau-hinh', summary: `Cập nhật \`${TEXT_FILES.config}\` từ trang quản trị: ${what}.` }
        },
    },
    partners: {
        route: '/partners', label: 'Đối tác xanh', firstTab: 'list',
        desc: 'Chỗ ở có chứng nhận bền vững hoặc đánh giá "Cộng đồng" – badge, bộ lọc chỗ ở xanh và mục "Ở đâu" trên trang điểm đến lấy từ đây.',
        open: () => ({ partners: toEditablePartners(state.data.places) }),
        working: b => fromEditablePartners(b.partners), validate: validatePartners, files: buildPartnersFiles, tabs: partnersTabs,
        errorTab: () => 'list', extraTab: '', datalist: () => '',
        view: '<a class="btn btn--ghost btn--sm" href="../ben-vung/" target="_blank" rel="noopener">Trang Bền vững ↗</a>',
        pr: () => {
            const old = new Set(partnerList().map(([d, s]) => `${d}|${s.name}`))
            const now = state.bundle.partners.partners
            const added = now.filter(x => !old.has(`${x.dest}|${String(x.name).trim()}`)).map(x => String(x.name).trim())
            const removed = partnerList().filter(([d, s]) => !now.some(x => x.dest === d && String(x.name).trim() === s.name)).map(([, s]) => s.name)
            const parts = [added.length && `thêm ${added.join(', ')}`, removed.length && `bỏ ${removed.join(', ')}`].filter(Boolean)
            const what = parts.join('; ') || 'cập nhật chứng nhận'
            return { title: `Đối tác xanh: ${what}`.slice(0, 120), slug: 'doi-tac-xanh', summary: `Cập nhật đối tác xanh (\`data/places.json\` → stays có tên cơ sở) từ trang quản trị: ${what} – ${now.length} đối tác.` }
        },
    },
    transport: {
        route: '/transport', label: 'Cảng tàu & đường sắt', firstTab: 'ports',
        desc: 'Cảng tàu cao tốc ra đảo và các tuyến đường sắt (ga, km lý trình, giá vé) – dùng để tính chặng trong trình lập kế hoạch.',
        open: () => ({ transport: toEditableTransport(state.data.places.transport) }),
        working: b => fromEditableTransport(b.transport), validate: validateTransport, files: buildTransportFiles, tabs: transportTabs,
        errorTab: msg => (msg.startsWith('Đường sắt') ? 'rail' : 'ports'),
        extraTab: '', datalist: () => '',
        view: '<a class="btn btn--ghost btn--sm" href="../ke-hoach/" target="_blank" rel="noopener">Trình lập kế hoạch ↗</a>',
        pr: w => ({ title: 'Cập nhật cảng tàu & đường sắt', slug: 'giao-thong', summary: `Cập nhật cảng tàu & đường sắt (\`data/places.json\` → transport) từ trang quản trị: ${w.transport.ports.length} cảng, ${w.transport.rail.lines.length} tuyến đường sắt.` }),
    },
}

/*---------- Đặc tả từng tab ----------*/
const MONTHS = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, `T${i + 1}`]))
const AT = { m: 'Sáng', a: 'Chiều', e: 'Tối' }
const ICON_HELP = 'Biểu tượng <a href="https://remixicon.com" target="_blank" rel="noopener">Remix Icon</a> dạng <code>ri-…-line</code>. Biểu tượng mới được tự thêm vào bộ icon khi build.'

const TABS = {
    info: {
        label: 'Thông tin chung',
        fields: () => [
            ...(state.isNew ? [{ type: 'text', path: ['dest', 'id'], label: 'Mã điểm đến (đường dẫn)', placeholder: 'vd. tam-dao', help: 'Chữ thường không dấu, số, gạch nối. Không đổi được sau khi tạo.' }] : []),
            { type: 'group', fields: [
                { type: 'text', path: ['dest', 'name'], label: 'Tên điểm đến' },
                { type: 'text', path: ['dest', 'province'], label: 'Tỉnh / thành', help: 'Sau sáp nhập ghi kèm tên cũ, vd. "Phú Thọ (Vĩnh Phúc cũ)"' },
            ] },
            { type: 'group', fields: [
                { type: 'select', path: ['dest', 'region'], label: 'Vùng miền', options: state.data.destinations.regions },
                { type: 'checks', path: ['dest', 'categories'], label: 'Loại hình', options: state.data.destinations.categories },
            ] },
            { type: 'checks', path: ['dest', 'beach'], label: 'Kiểu biển (chỉ với loại hình Biển đảo)', options: state.data.destinations.beachTypes || {}, help: 'Dùng cho bộ lọc "Kiểu biển" ở trang chủ – chọn mọi kiểu đúng với điểm đến.' },
            { type: 'group', cols: 3, fields: [
                { type: 'number', path: ['dest', 'rating'], label: 'Đánh giá (0–5)', step: '0.1' },
                { type: 'number', path: ['dest', 'lat'], label: 'Vĩ độ', step: '0.0001' },
                { type: 'number', path: ['dest', 'lng'], label: 'Kinh độ', step: '0.0001' },
            ] },
            { type: 'checks', path: ['dest', 'bestMonths'], label: 'Tháng đẹp nhất', options: MONTHS, numeric: true },
            { type: 'text', path: ['dest', 'tagline'], label: 'Câu giới thiệu ngắn' },
            { type: 'textarea', path: ['dest', 'description'], label: 'Mô tả (các đoạn cách nhau một dòng trống)', rows: 10 },
            { type: 'lines', path: ['dest', 'highlights'], label: 'Điểm nổi bật (mỗi dòng một điểm)' },
            { type: 'group', fields: [
                { type: 'text', path: ['dest', 'bestTime'], label: 'Thời điểm đẹp (chữ)', placeholder: 'vd. Tháng 4 – 9' },
                { type: 'text', path: ['dest', 'duration'], label: 'Số ngày nên đi', placeholder: 'vd. 2 – 3 ngày' },
            ] },
        ],
    },
    images: {
        label: 'Ảnh',
        fields: () => [
            { type: 'html', html: `<p class="muted small">Ảnh lấy từ <a href="https://commons.wikimedia.org" target="_blank" rel="noopener">Wikimedia Commons</a> (giấy phép tự do) – nhập đúng tên file, ảnh xem trước hiện bên dưới (viền đỏ = không tìm thấy). Tìm ảnh nhanh: tab Actions → <a href="https://github.com/${REPO}/actions/workflows/find-images.yml" target="_blank" rel="noopener">Tìm ảnh Wikimedia</a> (tích "Ảnh xem trước"). Sau khi merge, ảnh được tự tải về và tối ưu.</p>` },
            { type: 'image', path: ['dest', 'hero'], label: 'Ảnh bìa (ảnh ngang, đẹp nhất)' },
            { type: 'list', path: ['dest', 'gallery'], label: 'Thư viện ảnh', addLabel: 'Thêm ảnh', newItem: () => ({ file: '', caption: '' }),
                itemLabel: g => g.caption || 'Ảnh',
                fields: i => [
                    { type: 'image', path: ['dest', 'gallery', i, 'file'], label: 'Tên file' },
                    { type: 'text', path: ['dest', 'gallery', i, 'caption'], label: 'Chú thích (mô tả đúng nội dung ảnh)' },
                ] },
        ],
    },
    food: {
        label: 'Ẩm thực & hoạt động',
        fields: () => [
            { type: 'list', path: ['dest', 'foods'], label: 'Món đặc sản', addLabel: 'Thêm món', newItem: () => ({ name: '', desc: '', price: '', file: '' }),
                itemLabel: f => f.name || 'Món mới',
                fields: i => [
                    { type: 'group', fields: [
                        { type: 'text', path: ['dest', 'foods', i, 'name'], label: 'Tên món' },
                        { type: 'text', path: ['dest', 'foods', i, 'price'], label: 'Giá (chữ)', placeholder: 'vd. 50.000đ hoặc 300.000đ/kg' },
                    ] },
                    { type: 'textarea', path: ['dest', 'foods', i, 'desc'], label: 'Mô tả', rows: 2 },
                    { type: 'image', path: ['dest', 'foods', i, 'file'], label: 'Ảnh (nhiều ảnh dự phòng: ngăn cách bằng |)', multi: true },
                    { type: 'text', path: ['dest', 'foods', i, 'illustrative'], label: 'Ảnh minh họa? Ghi nội dung ảnh', help: 'Để trống nếu ảnh đúng là món này. Nếu ảnh chỉ minh họa (món tương tự), ghi ảnh chụp gì – trang hiện nhãn "Ảnh minh họa".' },
                ] },
            { type: 'list', path: ['dest', 'activities'], label: 'Hoạt động / trải nghiệm', addLabel: 'Thêm hoạt động', newItem: () => ({ icon: 'ri-map-pin-line', title: '', desc: '' }),
                itemLabel: a => a.title || 'Hoạt động mới',
                fields: i => [
                    { type: 'group', fields: [
                        { type: 'text', path: ['dest', 'activities', i, 'title'], label: 'Tiêu đề' },
                        { type: 'text', path: ['dest', 'activities', i, 'icon'], label: 'Biểu tượng', list: 'icon-list', help: ICON_HELP },
                    ] },
                    { type: 'textarea', path: ['dest', 'activities', i, 'desc'], label: 'Mô tả', rows: 2 },
                ] },
            { type: 'lines', path: ['dest', 'tips'], label: 'Kinh nghiệm (mỗi dòng một mẹo)' },
        ],
    },
    plan: {
        label: 'Lịch trình 5 ngày',
        fields: () => [
            { type: 'range', path: ['plan', 'fees'], label: 'Phí tham quan cả chuyến / người (VND): tiết kiệm – thoải mái', low: 'Tiết kiệm', high: 'Thoải mái' },
            { type: 'list', path: ['plan', 'days'], label: 'Các ngày (tour 3/4 ngày = 3/4 ngày đầu)', fixed: true,
                itemLabel: (d, i) => `Ngày ${i + 1}${d.title ? ` – ${d.title}` : ''}`,
                fields: i => [
                    { type: 'text', path: ['plan', 'days', i, 'title'], label: 'Tiêu đề ngày' },
                    { type: 'group', cols: 3, fields: [
                        { type: 'textarea', path: ['plan', 'days', i, 'morning'], label: 'Sáng' },
                        { type: 'textarea', path: ['plan', 'days', i, 'afternoon'], label: 'Chiều' },
                        { type: 'textarea', path: ['plan', 'days', i, 'evening'], label: 'Tối' },
                    ] },
                ] },
        ],
    },
    places: {
        label: 'Quán & lưu trú',
        fields: () => [
            { type: 'html', html: verifyAllHtml('places') },
            { type: 'group', cols: 3, fields: [
                { type: 'text', path: ['place', 'city'], label: 'Thành phố (không dấu)', help: 'Dùng cho link tìm phòng, vd. Tam Dao' },
                { type: 'text', path: ['place', 'airport'], label: 'Sân bay gần nhất (IATA)', placeholder: 'HAN' },
                { type: 'text', path: ['place', 'rail'], label: 'Ga tàu (tùy chọn)', help: 'Phải trùng tên ga trong transport.rail của data/places.json' },
            ] },
            { type: 'pair', path: ['place', 'getThere'], label: 'Cách đi tới', multiline: true },
            { type: 'list', path: ['place', 'eats'], label: 'Quán ăn (ít nhất 3, nên 8 để lịch theo giờ không lặp)', addLabel: 'Thêm quán ăn',
                newItem: () => ({ name: '', dish: ['', ''], address: '', price: [0, 0], updated: MONTH() }),
                itemLabel: e => `${e.name || 'Quán mới'}${monthsAgo(e.updated) > 12 ? ' · ⚠ cần kiểm tra lại' : ''}`,
                fields: i => placeFields('eats', i, 'dish', 'Món') },
            { type: 'list', path: ['place', 'cafes'], label: 'Quán cà phê / quán nước (ít nhất 3)', addLabel: 'Thêm quán nước',
                newItem: () => ({ name: '', drink: ['', ''], address: '', price: [0, 0], updated: MONTH() }),
                itemLabel: e => `${e.name || 'Quán mới'}${monthsAgo(e.updated) > 12 ? ' · ⚠ cần kiểm tra lại' : ''}`,
                fields: i => placeFields('cafes', i, 'drink', 'Đồ uống') },
            { type: 'list', path: ['place', 'stays'], label: 'Khu lưu trú (ít nhất 2)', addLabel: 'Thêm khu lưu trú',
                newItem: () => ({ area: ['', ''], type: 'hotel', price: [0, 0], note: ['', ''] }),
                itemLabel: s => `${s.name ? `${s.name} · ` : ''}${s.area?.[0] || 'Khu mới'}${certWarning(s.certifications)}`,
                fields: i => [
                    { type: 'pair', path: ['place', 'stays', i, 'area'], label: 'Khu vực' },
                    { type: 'text', path: ['place', 'stays', i, 'name'], label: 'Tên cơ sở (tùy chọn)', help: 'Chỉ điền khi đây là một cơ sở cụ thể (đối tác) – bắt buộc nếu gắn chứng nhận bên dưới' },
                    { type: 'group', fields: [
                        { type: 'select', path: ['place', 'stays', i, 'type'], label: 'Loại', options: Object.fromEntries(Object.entries(state.data.places.stayTypes).map(([k, v]) => [k, v[0]])) },
                        { type: 'range', path: ['place', 'stays', i, 'price'], label: 'Giá phòng / đêm (VND)' },
                    ] },
                    { type: 'pair', path: ['place', 'stays', i, 'note'], label: 'Ghi chú' },
                    certificationsField(['place', 'stays', i, 'certifications']),
                ] },
        ],
    },
    sights: {
        label: 'Điểm tham quan',
        fields: () => [
            { type: 'html', html: '<p class="muted small">Mỗi ngày của lịch trình gắn với các điểm tham quan (giá vé, giờ mở cửa, địa chỉ) và quán nước gần đó – cần ít nhất 6 quán nước trong cả 5 ngày. Giờ mở cửa: <code>all</code> (luôn mở) hoặc <code>07:00–17:00</code>.</p>' },
            { type: 'html', html: verifyAllHtml('sights') },
            ...state.bundle.sights.map((_, day) => ({
                type: 'list', path: ['sights', day], label: `Ngày ${day + 1}${state.bundle.plan.days[day]?.title ? ` – ${state.bundle.plan.days[day].title}` : ''}`, addLabel: 'Thêm điểm',
                newItem: () => ({ at: 'm', name: ['', ''], price: 0, hours: 'all', address: '', note: ['', ''], cafe: { name: '', drink: ['', ''], price: [0, 0] } }),
                itemLabel: s => `${AT[s.at] || ''} · ${s.name?.[0] || 'Điểm mới'}${monthsAgo(s.updated) > 12 ? ' · ⚠ cần kiểm tra lại' : ''}`,
                fields: i => [
                    { type: 'group', cols: 3, fields: [
                        { type: 'select', path: ['sights', day, i, 'at'], label: 'Buổi', options: AT },
                        { type: 'text', path: ['sights', day, i, 'hours'], label: 'Giờ mở cửa' },
                        { type: 'text', path: ['sights', day, i, 'address'], label: 'Địa chỉ' },
                    ] },
                    { type: 'pair', path: ['sights', day, i, 'name'], label: 'Tên điểm' },
                    { type: 'image', path: ['sights', day, i, 'image'], label: 'Ảnh (tùy chọn) – tên file trên Wikimedia Commons' },
                    { type: 'price', path: ['sights', day, i, 'price'], label: 'Giá vé (VND, 0 = miễn phí)' },
                    { type: 'pair', path: ['sights', day, i, 'note'], label: 'Ghi chú (tùy chọn)' },
                    { type: 'pair', path: ['sights', day, i, 'about'], label: 'Giới thiệu (tùy chọn) – điểm này có gì, vì sao nên ghé, viết như đang kể cho bạn bè', multiline: true },
                    { type: 'pair', path: ['sights', day, i, 'duration'], label: 'Thời gian nên dành (tùy chọn), vd. 1 – 1,5 giờ' },
                    pairList(['sights', day, i, 'guide'], 'Hướng dẫn tham quan từng bước (tùy chọn)', 'Thêm bước',
                        'Theo thứ tự đi: vào cổng nào, xem gì trước, góc chụp đẹp, lưu ý trang phục / giờ đông. Chỉ ghi điều đã kiểm chứng; mỗi bước 1 – 2 câu, tối đa 10 bước.'),
                    { type: 'group', fields: [
                        { type: 'text', path: ['sights', day, i, 'cafe', 'name'], label: 'Quán nước gần đó (tùy chọn)' },
                        { type: 'range', path: ['sights', day, i, 'cafe', 'price'], label: 'Giá đồ uống (VND)' },
                    ] },
                    { type: 'pair', path: ['sights', day, i, 'cafe', 'drink'], label: 'Đồ uống của quán' },
                    { type: 'verify', path: ['sights', day, i, 'updated'] },
                ],
            })),
        ],
    },
    tr: {
        label: 'Bản dịch',
        fields: () => {
            const lang = state.lang
            alignTranslation(state.bundle, lang)
            const v = state.bundle.dest
            const base = ['tr', lang]
            const fields = [
                { type: 'html', html: `<div class="toolbar">${TR_LANGS.map(l => `<button type="button" class="btn btn--sm${l === lang ? '' : ' btn--ghost'}" data-lang="${l}">${LANG_NAMES[l]}</button>`).join('')}</div>
                    <p class="muted small">${lang === 'en' ? 'Tiếng Anh <strong>bắt buộc</strong> (build báo lỗi nếu thiếu).' : 'Tùy chọn – mục nào để trống sẽ hiện tiếng Anh. Mỗi mục (vd. món ăn) dịch đủ hoặc để trống cả mục.'} Dòng 🇻🇳 là bản gốc tiếng Việt.</p>` },
                { type: 'group', fields: [
                    { type: 'text', path: [...base, 'name'], label: 'Tên', src: v.name },
                    { type: 'text', path: [...base, 'province'], label: 'Tỉnh', src: v.province },
                ] },
                { type: 'text', path: [...base, 'tagline'], label: 'Câu giới thiệu', src: v.tagline },
                { type: 'textarea', path: [...base, 'description'], label: 'Mô tả', src: v.description, rows: 10 },
                { type: 'group', fields: [
                    { type: 'text', path: [...base, 'bestTime'], label: 'Thời điểm đẹp', src: v.bestTime },
                    { type: 'text', path: [...base, 'duration'], label: 'Số ngày nên đi', src: v.duration },
                ] },
                { type: 'html', html: '<h3>Điểm nổi bật</h3>' },
                ...v.highlights.map((h, i) => ({ type: 'text', path: [...base, 'highlights', i], src: h })),
                { type: 'html', html: '<h3>Chú thích ảnh</h3>' },
                ...v.gallery.map((g, i) => ({ type: 'text', path: [...base, 'gallery', i, 'caption'], src: g.caption })),
                { type: 'html', html: '<h3>Món ăn</h3>' },
                ...v.foods.flatMap((f, i) => [
                    { type: 'group', fields: [
                        { type: 'text', path: [...base, 'foods', i, 'name'], label: `Món ${i + 1}`, src: f.name },
                        ...(lang === 'en' ? [{ type: 'text', path: [...base, 'foods', i, 'price'], label: 'Giá (tiếng Anh, tùy chọn)', src: f.price }] : []),
                    ] },
                    { type: 'textarea', path: [...base, 'foods', i, 'desc'], src: f.desc, rows: 2 },
                    ...(f.illustrative ? [{ type: 'text', path: [...base, 'foods', i, 'illustrative'], label: 'Nhãn ảnh minh họa', src: f.illustrative }] : []),
                ]),
                { type: 'html', html: '<h3>Hoạt động</h3>' },
                ...v.activities.flatMap((a, i) => [
                    { type: 'text', path: [...base, 'activities', i, 'title'], label: `Hoạt động ${i + 1}`, src: a.title },
                    { type: 'textarea', path: [...base, 'activities', i, 'desc'], src: a.desc, rows: 2 },
                ]),
                { type: 'html', html: '<h3>Kinh nghiệm</h3>' },
                ...v.tips.map((tip, i) => ({ type: 'textarea', path: [...base, 'tips', i], src: tip, rows: 2 })),
                { type: 'html', html: '<h3>Lịch trình</h3>' },
                ...state.bundle.plan.days.flatMap((d, i) => [
                    { type: 'text', path: [...base, 'days', i, 'title'], label: `Ngày ${i + 1}`, src: d.title },
                    ...([{ type: 'group', cols: 3, fields: [
                        { type: 'textarea', path: [...base, 'days', i, 'morning'], label: 'Sáng', src: d.morning },
                        { type: 'textarea', path: [...base, 'days', i, 'afternoon'], label: 'Chiều', src: d.afternoon },
                        { type: 'textarea', path: [...base, 'days', i, 'evening'], label: 'Tối', src: d.evening },
                    ] }]),
                ]),
            ]
            return fields
        },
    },
}

function placeFields(list, i, key, keyLabel) {
    return [
        { type: 'group', fields: [
            { type: 'text', path: ['place', list, i, 'name'], label: 'Tên quán' },
            { type: 'text', path: ['place', list, i, 'address'], label: 'Địa chỉ' },
        ] },
        { type: 'pair', path: ['place', list, i, key], label: keyLabel },
        { type: 'range', path: ['place', list, i, 'price'], label: 'Giá / người (VND)' },
        { type: 'verify', path: ['place', list, i, 'updated'] },
    ]
}

/* Gợi ý từ khóa tìm ảnh theo ô đang sửa: món ăn → tên món, còn lại → tên điểm đến */
function imageQuery(path) {
    const b = state.bundle
    if (!b || path[0] !== 'dest') return ''
    if (path[1] === 'foods') return (b.dest.foods[path[2]] || {}).name || ''
    return b.dest.name || ''
}

/* Đánh dấu "đã kiểm tra tháng này" cho cả loạt quán / điểm tham quan */
function verifyAllHtml(kind) {
    const b = state.bundle
    const list = kind === 'places' ? [...b.place.eats, ...b.place.cafes] : b.sights.flat()
    const todo = list.filter(x => x.updated !== MONTH()).length
    const old = list.filter(x => monthsAgo(x.updated) > 12).length
    return `<div class="verify-all"><span>${todo ? `${todo} / ${list.length} mục chưa kiểm tra tháng này${old ? ` · <strong class="text-bad">${old} mục quá 12 tháng</strong>` : ''}` : `✓ Cả ${list.length} mục đã kiểm tra tháng này`}</span>
        ${todo ? `<button type="button" class="btn btn--ghost btn--sm" data-verify-all="${kind}">✓ Tất cả vẫn đúng</button>` : ''}</div>`
}

/*==================== KHUNG TRANG ====================*/
const NAV = [
    ['/', 'Tổng quan', 'ri-dashboard-line'],
    ['/dest', 'Điểm đến', 'ri-map-pin-line'],
    ['/prices', 'Giá & ngày kiểm tra', 'ri-price-tag-3-line'],
    ['/site', 'Giao diện & mùa', 'ri-palette-line'],
    ['/events', 'Lễ hội & sự kiện', 'ri-calendar-event-line'],
    ['/tours', 'Tour & combo', 'ri-route-line'],
    ['/treks', 'Trekking', 'ri-footprint-line'],
    ['/guides', 'Cẩm nang', 'ri-book-open-line'],
    ['/partners', 'Đối tác xanh', 'ri-leaf-line'],
    ['/trust', 'Trang tin cậy', 'ri-shield-check-line'],
    ['/config', 'Cấu hình tính năng', 'ri-settings-3-line'],
    ['/transport', 'Cảng tàu & đường sắt', 'ri-ship-line'],
    ['/photos', 'Ảnh người đọc', 'ri-image-line'],
    ['/prs', 'Pull Request', 'ri-git-pull-request-line'],
]
const route = () => location.hash.replace(/^#/, '') || '/'
const navOf = r => (r.startsWith('/edit/') || r === '/new' ? '/dest' : r)

function renderShell(crumbs = [], actions = '') {
    $('#side').hidden = false
    $('#topbar').hidden = false
    const active = navOf(route().split('?')[0])
    $('#side-nav').innerHTML = (state.baseSha ? '<button type="button" class="side__jump" data-open-jump><i class="ri-search-line" aria-hidden="true"></i> Tìm nhanh<kbd>Ctrl K</kbd></button>' : '') + NAV.map(([href, label, icon]) => `<a href="#${href}" class="side__link${active === href ? ' is-active' : ''}"${active === href ? ' aria-current="page"' : ''}>
            <i class="side__icon ${icon}" aria-hidden="true"></i>${label}${navCount(href)}</a>`).join('') +
        '<a href="#/new" class="side__link side__link--add"><i class="side__icon ri-add-line" aria-hidden="true"></i>Thêm điểm đến</a>'
    const left = tokenDaysLeft()
    $('#side-user').innerHTML = (state.user ? `@${esc(state.user)}` : '') +
        (left !== null && left <= 14 ? `<span class="side__token">${left < 0 ? 'Token đã hết hạn' : `Token còn ${left} ngày`}</span>` : '')
    const avatar = $('#side-avatar')
    if (state.avatar) { avatar.src = state.avatar; avatar.hidden = false }
    $('#crumbs').innerHTML = crumbs.map(([label, href], i) => (href && i < crumbs.length - 1 ? `<a href="${href}">${esc(label)}</a>` : `<span>${esc(label)}</span>`)).join('<span class="crumbs__sep">/</span>')
    $('#topbar-actions').innerHTML = actions
    closeNav()
}

/* Số việc đang chờ trên thanh bên: PR chờ đăng, ảnh chờ duyệt */
function navCount(href) {
    const n = href === '/prs' ? state.prs && state.prs.length : href === '/photos' ? state.photos && state.photos.filter(p => !p.processing).length : 0
    return n ? `<span class="side__count">${n}</span>` : ''
}

function closeNav() {
    $('#shell').classList.remove('shell--nav-open')
    $('#side-backdrop').hidden = true
    $('#menu-toggle').setAttribute('aria-expanded', 'false')
}

/*==================== TÌNH TRẠNG SITE (workflow kiem-tra-site.yml) ====================*/
/* Lần chạy gần nhất của bước kiểm tra site đang chạy + Issue "site-loi" còn mở (nếu có) */
async function loadSiteHealth() {
    try {
        const [runs, issues] = await Promise.all([
            gh(`/repos/${REPO}/actions/workflows/kiem-tra-site.yml/runs?per_page=1`),
            gh(`/repos/${REPO}/issues?labels=site-loi&state=open&per_page=1`).catch(() => []),
        ])
        const run = runs.workflow_runs && runs.workflow_runs[0]
        const issue = issues[0]
        if (!run) return '<p class="muted small" data-unset>Chưa có lần kiểm tra nào – workflow chạy sau lần đẩy lên main tới hoặc 6:41 sáng mai.</p>'
        const when = `${ago(run.updated_at)} · <a href="${esc(run.html_url)}" target="_blank" rel="noopener">xem lần chạy ↗</a>`
        if (run.status !== 'completed') return `<div class="health health--run"><span class="spin"></span><div><strong>Đang kiểm tra site…</strong><span class="muted small">Bắt đầu ${when}</span></div></div>`
        if (run.conclusion === 'success') return `<div class="health health--ok"><span class="health__icon" aria-hidden="true">✓</span><div><strong>Site không có lỗi</strong><span class="muted small">Mọi trang, file JS / CSS / ảnh và liên kết nội bộ đều ổn · kiểm tra ${when}</span></div></div>`
        if (run.conclusion === 'cancelled') return `<p class="muted small">Lần kiểm tra gần nhất bị hủy (có lần mới hơn đang chờ) · ${when}</p>`
        return `<div class="health health--bad"><span class="health__icon" aria-hidden="true">!</span><div><strong>Site đang có lỗi</strong><span class="muted small">Kiểm tra ${when}${issue ? ` · <a href="${esc(issue.html_url)}" target="_blank" rel="noopener">chi tiết trong Issue #${issue.number} ↗</a>` : ''}</span></div></div>`
    } catch (err) {
        if (err.status === 404) return '<p class="muted small" data-unset>Chưa có workflow kiểm tra site trên main.</p>'
        if (err.status === 403) return '<p class="muted small" data-unset>Token chưa có quyền <code>Actions: Read</code> – thêm quyền này để xem tình trạng site.</p>'
        return `<p class="muted small">Không tải được kết quả kiểm tra: ${esc(err.message)}</p>`
    }
}

/*==================== NGƯỜI XEM (Cloudflare Web Analytics → nhánh stats, workflow thong-ke.yml) ====================*/
const fmtNum = n => Number(n || 0).toLocaleString('vi-VN')
const fmtDay = iso => iso.slice(8, 10) + '/' + iso.slice(5, 7)

async function loadTraffic() {
    let s
    try {
        s = JSON.parse(await gh(`/repos/${REPO}/contents/analytics.json?ref=stats`, { raw: true }))
    } catch (err) {
        if (err.status === 404) return `<p class="muted small" data-unset>Chưa có số liệu. Bật bằng cách thêm 2 secret <code>CF_API_TOKEN</code> (Cloudflare → My Profile → API Tokens → Create Token, quyền <em>Account › Account Analytics › Read</em>) và <code>CF_ACCOUNT_ID</code> vào
            <a href="https://github.com/${REPO}/settings/secrets/actions" target="_blank" rel="noopener">Settings → Secrets → Actions</a>, rồi chạy workflow
            <a href="https://github.com/${REPO}/actions/workflows/thong-ke.yml" target="_blank" rel="noopener">Số liệu người xem</a>.</p>`
        return `<p class="muted small">Không tải được số liệu: ${esc(err.message)}</p>`
    }
    const upd = $('#traffic-updated')
    if (upd) upd.textContent = `cập nhật ${ago(s.updated)}`
    const max = Math.max(1, ...s.daily.map(d => d.views))
    const perDay = Math.round(s.totals.views / Math.max(1, s.daily.length))
    const bars = s.daily.map(d => `<span class="traffic__bar" tabindex="0" data-tip="${fmtDay(d.date)}: ${fmtNum(d.views)} lượt xem · ${fmtNum(d.visits)} lượt truy cập" aria-hidden="true"><i style="height:${Math.max(2, Math.round(d.views / max * 100))}%"></i></span>`).join('')
    const list = (rows, label, href) => rows.length ? `<ul class="traffic__list">${rows.slice(0, 8).map(r => `<li><span>${href ? `<a href="${esc(href(r))}" target="_blank" rel="noopener">${esc(label(r))}</a>` : esc(label(r))}</span><span>${fmtNum(r.views)}</span></li>`).join('')}</ul>` : '<p class="muted small">Chưa có.</p>'
    return `
        <div class="traffic__tiles">
            <div class="traffic__tile"><strong>${fmtNum(s.totals.views)}</strong><span>lượt xem trang</span></div>
            <div class="traffic__tile"><strong>${fmtNum(s.totals.visits)}</strong><span>lượt truy cập</span></div>
            <div class="traffic__tile"><strong>${fmtNum(perDay)}</strong><span>lượt xem / ngày</span></div>
        </div>
        <div class="traffic__chart" role="img" aria-label="Lượt xem mỗi ngày từ ${fmtDay(s.from)} đến ${fmtDay(s.to)}, cao nhất ${fmtNum(max)}">${bars}</div>
        <div class="traffic__axis"><span>${fmtDay(s.from)}</span><span>cao nhất ${fmtNum(max)} / ngày</span><span>${fmtDay(s.to)}</span></div>
        <table class="sr-table"><caption>Lượt xem mỗi ngày</caption><thead><tr><th>Ngày</th><th>Lượt xem</th><th>Lượt truy cập</th></tr></thead>
            <tbody>${s.daily.map(d => `<tr><td>${fmtDay(d.date)}</td><td>${d.views}</td><td>${d.visits}</td></tr>`).join('')}</tbody></table>
        <div class="traffic__cols">
            <div><h3>Trang xem nhiều nhất</h3>${list(s.pages, r => r.path, r => SITE_URL + r.path.replace(/^\//, ''))}</div>
            <div><h3>Quốc gia</h3>${list(s.countries, r => r.country)}<h3 style="margin-top:.8rem">Đến từ</h3>${list(s.referrers.filter(r => r.host && r.host !== '(không rõ)'), r => r.host)}</div>
        </div>`
}

/* Tính năng xanh: số đếm tổng hợp theo tháng từ Worker /metric (SITE_CONFIG.metricsEndpoint) */
const GREEN_METRICS = { badge: 'lần bấm badge bền vững', 'green-filter': 'lần dùng bộ lọc xanh', 'train-switch': 'lần đổi chặng sang tàu' }
async function loadGreenMetrics() {
    const url = typeof SITE_CONFIG !== 'undefined' && SITE_CONFIG.metricsEndpoint
    if (!url) return '<p class="muted small" data-unset>Chưa bật. Làm theo mục "Đếm lượt dùng tính năng xanh" trong <code>worker/README.md</code> rồi đặt <code>metricsEndpoint</code> trong <code>assets/js/config.js</code>.</p>'
    try {
        const res = await fetch(url, { cache: 'no-store' })
        const body = await res.json()
        if (!body.enabled) return '<p class="muted small" data-unset>Worker chưa gắn KV <code>METRICS</code> – xem <code>worker/README.md</code>.</p>'
        return Object.entries(body.counts).map(([month, c]) => `
            <h3>Tháng ${esc(month.slice(5))}/${esc(month.slice(0, 4))}</h3>
            <div class="traffic__tiles">${Object.entries(GREEN_METRICS).map(([k, label]) => `<div class="traffic__tile"><strong>${fmtNum(c[k])}</strong><span>${label}</span></div>`).join('')}</div>`).join('')
    } catch (err) {
        return `<p class="muted small">Không tải được số liệu: ${esc(err.message)}</p>`
    }
}

/*==================== CHỈ SỐ DỮ LIỆU ====================*/
function monthsAgo(ym) {
    if (!YM_RE.test(ym || '')) return 0
    const [y, m] = ym.split('-').map(Number)
    const now = new Date()
    return (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m)
}

/* Trang điểm đến mời bạn đọc gửi ảnh khi ảnh bìa + bộ sưu tập dưới 6 ảnh (gallerySection trong assets/js/destination-render.js) */
const GALLERY_MIN = 6

/* Tình trạng một điểm đến: thiếu bản dịch, món dùng ảnh minh họa, mục quá 12 tháng chưa kiểm tra, ít ảnh */
function destHealth(x) {
    const d = state.data
    const missing = ['ko', 'zh', 'ja'].filter(l => !(d[l].destinations || {})[x.id])
    const illus = x.foods.filter(f => f.illustrative).length
    const p = d.places.places[x.id] || {}
    const entries = [...(p.eats || []), ...(p.cafes || []), ...(d.sights.sights[x.id] || []).flat()]
    const stale = entries.filter(e => monthsAgo(e.updated) > 12).length
    const gallery = (x.hero ? 1 : 0) + (x.gallery || []).length
    const fewPhotos = gallery < GALLERY_MIN
    return { missing, illus, stale, gallery, fewPhotos, eats: (p.eats || []).length, sights: (d.sights.sights[x.id] || []).flat().length, score: missing.length * 2 + illus + stale + (fewPhotos ? 1 : 0) }
}

function healthChips(h, { ok = true } = {}) {
    return [
        h.missing.length ? `<span class="chip chip--warn" title="Chưa có bản dịch">Thiếu ${h.missing.join(', ')}</span>` : ok ? '<span class="chip chip--ok">Đủ 5 thứ tiếng</span>' : '',
        h.illus ? `<span class="chip chip--muted" title="Món đang dùng ảnh minh họa">${h.illus} ảnh minh họa</span>` : '',
        h.stale ? `<span class="chip chip--warn" title="Quán / điểm tham quan quá 12 tháng chưa kiểm tra">${h.stale} mục cũ</span>` : '',
        h.fewPhotos ? `<span class="chip chip--muted" title="Ảnh bìa + bộ sưu tập dưới ${GALLERY_MIN} ảnh – trang đang mời bạn đọc gửi ảnh">${h.gallery} ảnh</span>` : '',
    ].join('')
}

function activeSeason(today = vnToday()) {
    const live = liveSeason(state.data.site.seasons, state.data.site.seasonOverride, today)
    return live ? state.data.site.seasons[live.index] : null
}

/* Mùa sắp tới gần nhất (trong 365 ngày) */
function nextSeason() {
    const day = new Date()
    for (let i = 1; i <= 365; i++) {
        day.setDate(day.getDate() + 1)
        const iso = vnToday(day.getTime())
        const s = activeSeason(iso)
        if (s && s !== activeSeason()) return { season: s, from: iso, days: i }
    }
    return null
}

const swatch = theme => `<span class="swatch" style="background:hsl(${theme.hue}, 64%, 22%)"></span><span class="swatch" style="background:hsl(${theme.accentHue}, 92%, 55%)"></span>`
const fmtDate = iso => {
    const d = new Date(iso)
    return `${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} ngày ${d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`
}
function ago(iso) {
    const min = Math.round((Date.now() - new Date(iso)) / 60000)
    if (min < 1) return 'vừa xong'
    if (min < 60) return `${min} phút trước`
    if (min < 60 * 24) return `${Math.round(min / 60)} giờ trước`
    return `${Math.round(min / 1440)} ngày trước`
}

/*==================== PULL REQUEST TỪ TRANG QUẢN TRỊ ====================*/
const STATUS_CONTEXT = 'Kiểm tra (admin)'
const PR_STATUS = {
    pending: ['Đang build & kiểm tra', 'chip--info'],
    success: ['Sẵn sàng đăng', 'chip--ok'],
    failure: ['Kiểm tra lỗi', 'chip--bad'],
    error: ['Kiểm tra lỗi', 'chip--bad'],
    unknown: ['Chưa rõ kết quả', 'chip--muted'],
}

/* Dấu trong nội dung PR: workflow tự gộp vào main khi kiểm tra xanh */
const AUTO_MARK = '<!-- tu-dang -->'
const AUTO_KEY = 'vt-admin-auto-publish'
const autoPublishPref = () => { try { return localStorage.getItem(AUTO_KEY) !== '0' } catch { return true } }

async function prStatus(sha) {
    try {
        const combined = await gh(`/repos/${REPO}/commits/${sha}/status`)
        const st = combined.statuses.find(x => x.context === STATUS_CONTEXT)
        return st ? { status: st.state, url: st.target_url, reason: st.description || '' } : { status: 'pending' }
    } catch {
        return { status: 'unknown' } // token chưa có quyền Commit statuses: Read
    }
}

/* Nhánh PR thiếu bao nhiêu commit của main (main đã đổi sau khi PR được kiểm tra) */
async function prBehind(sha) {
    try {
        return (await gh(`/repos/${REPO}/compare/${BASE_BRANCH}...${sha}?per_page=1`)).behind_by || 0
    } catch {
        return 0
    }
}

/* Bình luận tóm tắt lỗi mới nhất do workflow ghi (dấu admin-build-error) → các dòng lỗi trong khối ``` */
async function prErrorDetail(number) {
    try {
        const comments = await gh(`/repos/${REPO}/issues/${number}/comments?per_page=100`)
        const last = comments.filter(c => (c.body || '').includes('<!-- admin-build-error -->')).pop()
        const m = last && last.body.match(/```\n([\s\S]*?)\n```/)
        return m ? m[1].trim() : ''
    } catch {
        return ''
    }
}

async function loadPrs() {
    const list = await gh(`/repos/${REPO}/pulls?state=open&per_page=50`)
    const mine = list.filter(p => p.head.ref.startsWith('admin/'))
    state.prs = await Promise.all(mine.map(async p => {
        const [st, behind] = await Promise.all([prStatus(p.head.sha), prBehind(p.head.sha)])
        const bad = st.status === 'failure' || st.status === 'error'
        return {
            number: p.number, title: p.title, url: p.html_url, branch: p.head.ref, sha: p.head.sha,
            created: p.created_at, user: p.user && p.user.login, auto: (p.body || '').includes(AUTO_MARK), behind,
            ...st, detail: bad ? await prErrorDetail(p.number) : '',
            /* Vừa bấm Cập nhật: chờ workflow báo "đang kiểm tra" (tối đa 2 phút) */
            updating: st.status !== 'pending' && Date.now() - (state.updating[p.number] || 0) < 120000,
        }
    }))
    return state.prs
}

function prItem(p) {
    const [label, cls] = PR_STATUS[p.status] || PR_STATUS.unknown
    const bad = p.status === 'failure' || p.status === 'error'
    const pending = p.status === 'pending'
    /* Nhánh cũ hơn main: đăng thẳng có thể ghi đè trang vừa build trên main → cập nhật (gộp main, build, test lại) trước */
    if (p.updating) {
        return `<li class="pr" data-pr="${p.number}">
            <div class="pr__main"><a class="pr__title" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title)}</a>
                <span class="pr__meta">#${p.number} · ${esc(p.user || '')} · ${ago(p.created)}</span></div>
            <span class="chip chip--info"><span class="spin" aria-hidden="true"></span>Đang cập nhật theo main…</span>
        </li>`
    }
    const stale = p.behind > 0 && !pending
    const ready = p.status === 'success' || p.status === 'unknown'
    const reason = bad && p.reason ? `<div class="pr__reason">
            <p><strong>Lý do:</strong> ${esc(p.reason)}</p>
            ${p.detail ? `<details><summary>Chi tiết lỗi</summary><pre>${esc(p.detail)}</pre></details>` : ''}
            <p class="muted small">Sửa lại trong trang quản trị rồi tạo PR mới${p.behind ? ', hoặc bấm <strong>Cập nhật nhánh</strong> nếu lỗi do dữ liệu main đã đổi' : ''}. <a href="${esc(p.url || '')}" target="_blank" rel="noopener">Mở PR ↗</a></p>
        </div>` : ''
    return `<li class="pr" data-pr="${p.number}">
        <div class="pr__main">
            <a class="pr__title" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title)}</a>
            <span class="pr__meta">#${p.number} · ${esc(p.user || '')} · ${ago(p.created)}</span>
        </div>
        <span class="pr__chips">
            <span class="chip ${cls}">${pending ? '<span class="spin" aria-hidden="true"></span>' : ''}${label}</span>
            ${p.auto ? `<span class="chip chip--info" title="Tự gộp vào main khi kiểm tra xanh">${pending ? 'Tự đăng khi xanh' : 'Tự đăng'}</span>` : ''}
            ${stale ? `<span class="chip chip--warn" title="Main có ${p.behind} commit mới sau khi PR được kiểm tra">Cũ hơn main</span>` : ''}
        </span>
        <div class="pr__actions">
            <a class="btn btn--ghost btn--sm" href="${esc(p.url)}/files" target="_blank" rel="noopener">Xem thay đổi</a>
            ${bad ? `<a class="btn btn--ghost btn--sm" href="${esc(p.url || '')}/checks" target="_blank" rel="noopener">Log</a>` : ''}
            ${stale ? `<button type="button" class="btn btn--ghost btn--sm" data-pr-update="${p.number}" title="Gộp dữ liệu mới của main vào PR, build và chạy test lại (khoảng 5 phút)">Cập nhật nhánh</button>` : ''}
            ${stale && ready ? `<button type="button" class="btn btn--sm" data-pr-update="${p.number}" data-publish="1" title="Cập nhật nhánh theo main, kiểm tra lại rồi tự đăng khi xanh">Cập nhật & đăng</button>`
                : `<button type="button" class="btn btn--sm" data-pr-merge="${p.number}"${ready ? '' : ' disabled'} title="Gộp vào main – site tự cập nhật sau vài phút">Đăng lên site</button>`}
            <button type="button" class="btn btn--ghost btn--sm btn--danger" data-pr-close="${p.number}">Đóng</button>
        </div>
        ${reason}
    </li>`
}

function prListHtml(prs, empty = 'Không có Pull Request nào đang chờ.') {
    if (!prs) return '<p class="muted"><span class="spin"></span> Đang tải…</p>'
    return prs.length ? `<ul class="prs">${prs.map(prItem).join('')}</ul>` : `<p class="empty">${empty}</p>`
}

async function mergePr(number) {
    const pr = state.prs.find(p => p.number === number)
    const warn = pr && pr.status !== 'success' ? '\n\nChưa xem được kết quả kiểm tra của PR này – chỉ đăng khi chắc chắn PR đã xanh.' : ''
    if (!confirm(`Đăng PR #${number} lên site?${warn}`)) return
    await gh(`/repos/${REPO}/pulls/${number}/merge`, { method: 'PUT', body: { merge_method: 'merge' } })
    if (pr) await gh(`/repos/${REPO}/git/refs/heads/${pr.branch}`, { method: 'DELETE' }).catch(() => {})
    state.baseSha = null // dữ liệu main đã đổi
    toast(`Đã đăng PR #${number} – Cloudflare cập nhật site sau vài phút.`, 6000, 'ok')
}

/*
 * Cập nhật nhánh: chạy lại workflow kiểm tra trên nhánh PR – workflow gộp main, build, test lại (publish = tự đăng khi xanh).
 * Token thiếu quyền Actions thì dùng "Update branch" của GitHub (lần push đó cũng kích hoạt workflow).
 */
async function updatePr(number, publish) {
    const pr = state.prs.find(p => p.number === number)
    if (!pr) return
    try {
        await gh(`/repos/${REPO}/actions/workflows/admin-build.yml/dispatches`, { method: 'POST', body: { ref: pr.branch, inputs: { publish: publish ? 'true' : 'false' } } })
    } catch (err) {
        if (err.status !== 403 && err.status !== 404) throw err
        if (publish) throw new Error('Token chưa có quyền Actions: Read and write – thêm quyền này cho token (GitHub → Settings → Developer settings → Fine-grained tokens) để dùng "Cập nhật & đăng".')
        try {
            await gh(`/repos/${REPO}/pulls/${number}/update-branch`, { method: 'PUT', body: { expected_head_sha: pr.sha } })
        } catch (e) {
            if (e.status === 422) throw new Error('Nhánh xung đột với main – thêm quyền Actions: Read and write cho token để workflow tự gộp, hoặc tạo lại thay đổi trên dữ liệu mới.')
            throw e
        }
    }
    toast(publish ? `Đang cập nhật PR #${number} – tự đăng khi kiểm tra xanh (khoảng 5 phút).` : `Đang cập nhật PR #${number} theo main và kiểm tra lại (khoảng 5 phút).`, 6000, 'ok')
}

async function closePr(number) {
    const pr = state.prs.find(p => p.number === number)
    if (!confirm(`Đóng PR #${number} mà không đăng? Thay đổi trong PR sẽ bị bỏ.`)) return
    await gh(`/repos/${REPO}/pulls/${number}`, { method: 'PATCH', body: { state: 'closed' } })
    if (pr) await gh(`/repos/${REPO}/git/refs/heads/${pr.branch}`, { method: 'DELETE' }).catch(() => {})
    toast(`Đã đóng PR #${number}.`, 4000, 'ok')
}

/* Làm mới danh sách PR trong vùng đang hiện; tự hỏi lại khi còn PR đang kiểm tra */
function refreshPrs(target) {
    clearTimeout(refreshPrs.timer)
    loadPrs().then(prs => {
        const box = document.getElementById(target)
        if (!box) return
        box.innerHTML = prListHtml(prs)
        renderShellCount()
        if (prs.some(p => p.status === 'pending' || p.updating)) refreshPrs.timer = setTimeout(() => refreshPrs(target), 20000)
    }).catch(err => {
        const box = document.getElementById(target)
        if (box) box.innerHTML = `<p class="errors">Không tải được Pull Request: ${esc(err.message)}</p>`
    })
}

function renderShellCount() {
    for (const href of ['/prs', '/photos']) {
        const link = document.querySelector(`.side__link[href="#${href}"]`)
        if (!link) continue
        link.querySelector('.side__count')?.remove()
        link.insertAdjacentHTML('beforeend', navCount(href))
    }
}

/*==================== ẢNH NGƯỜI ĐỌC GỬI (Issue "Gửi ảnh", nhãn anh-nguoi-doc) ====================*/
/* Chỉ hiện ảnh đính kèm do GitHub lưu – giống tools/approve-photo.js */
const ISSUE_IMAGE = /^https:\/\/(github\.com\/user-attachments\/assets\/[0-9a-f-]+|user-images\.githubusercontent\.com\/\S+|private-user-images\.githubusercontent\.com\/\S+)$/
const plain = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim()

/* Issue tạo từ form: các mục "### Tiêu đề" → nội dung */
function parseIssueForm(body) {
    const sections = {}
    String(body || '').split(/^### /m).slice(1).forEach(part => {
        const nl = part.indexOf('\n')
        sections[part.slice(0, nl).trim()] = part.slice(nl + 1).trim()
    })
    const pick = prefix => (Object.entries(sections).find(([k]) => k.startsWith(prefix)) || [])[1] || ''
    const imagesText = pick('Ảnh')
    const images = [...imagesText.matchAll(/!\[[^\]]*\]\((\S+?)\)|<img[^>]*\ssrc="([^"]+)"/g)].map(m => m[1] || m[2]).filter(u => ISSUE_IMAGE.test(u))
    const consent = (pick('Giấy phép').match(/- \[x\]/gi) || []).length >= 2
    return { dest: pick('Điểm đến').replace(/^_No response_$/, ''), caption: pick('Chú thích').replace(/^_No response_$/, ''), author: pick('Tên hiển thị').replace(/^_No response_$/, ''), images, consent }
}

function guessDest(text) {
    const q = plain(text)
    if (!q) return ''
    const list = state.data.destinations.destinations
    const exact = list.find(d => d.id === q || plain(d.name) === q)
    if (exact) return exact.id
    const hit = list.find(d => plain(d.name).includes(q) || q.includes(plain(d.name)) || q.includes(d.id.replace(/-/g, ' ')))
    return hit ? hit.id : ''
}

async function loadPhotos() {
    const issues = await gh(`/repos/${REPO}/issues?labels=anh-nguoi-doc&state=open&per_page=50`)
    state.photos = issues.filter(i => !i.pull_request).map(i => {
        const form = parseIssueForm(i.body)
        return {
            number: i.number, title: i.title, url: i.html_url, user: i.user && i.user.login, created: i.created_at,
            processing: (i.labels || []).some(l => l.name === 'dang-dang'), ...form, guess: guessDest(form.dest),
        }
    })
    return state.photos
}

function photoCard(p) {
    const opts = state.data.destinations.destinations.map(d => `<option value="${d.id}"${d.id === p.guess ? ' selected' : ''}>${esc(d.name)}</option>`).join('')
    return `<article class="card photo" data-photo="${p.number}">
        <div class="photo__head">
            <a href="${esc(p.url)}" target="_blank" rel="noopener"><strong>#${p.number}</strong> ${esc(p.title)}</a>
            <span class="muted small">@${esc(p.user || '')} · ${ago(p.created)}</span>
            ${p.processing ? '<span class="chip chip--info"><span class="spin"></span> Đang đăng</span>' : ''}
        </div>
        ${p.images.length ? `<div class="photo__imgs">${p.images.map(u => `<label class="photo__img"><input type="checkbox" data-photo-img value="${esc(u)}" checked><img src="${esc(u)}" alt="Ảnh gửi kèm" loading="lazy"></label>`).join('')}</div>`
            : '<p class="errors">Issue không có ảnh đính kèm hợp lệ – yêu cầu người gửi kéo thả ảnh vào Issue.</p>'}
        ${p.consent ? '' : '<p class="errors">Người gửi chưa tích đủ 2 ô đồng ý giấy phép – không nên đăng.</p>'}
        <div class="grid grid--2">
            <div class="field"><label>Điểm đến</label><select data-photo-field="dest"><option value="">— Chọn điểm đến —</option>${opts}</select>
                <div class="field__help">Người gửi ghi: “${esc(p.dest)}”</div></div>
            <div class="field"><label>Tác giả (ghi công)</label><input type="text" data-photo-field="author" value="${esc(p.author)}"></div>
        </div>
        <div class="grid grid--2">
            <div class="field"><label>Chú thích (tiếng Việt)</label><input type="text" data-photo-field="caption" value="${esc(p.caption)}" maxlength="200"></div>
            <div class="field"><label>Chú thích (English)</label><input type="text" data-photo-field="captionEn" placeholder="Để trống = dùng tiếng Việt" maxlength="200"></div>
        </div>
        <div class="photo__actions">
            <button type="button" class="btn" data-photo-approve="${p.number}"${p.processing || !p.images.length ? ' disabled' : ''}>✓ Duyệt & đăng</button>
            <button type="button" class="btn btn--ghost btn--danger" data-photo-reject="${p.number}"${p.processing ? ' disabled' : ''}>Từ chối</button>
        </div>
    </article>`
}

function renderPhotosPage() {
    renderShell([['Tổng quan', '#/'], ['Ảnh người đọc']], '<button type="button" class="btn btn--ghost btn--sm" id="reload-photos">↻ Làm mới</button>')
    $('#app').innerHTML = `
        <div class="page-head"><div><h1>Ảnh người đọc gửi</h1>
            <p class="muted">Ảnh gửi qua nút “Gửi ảnh của bạn” trên trang điểm đến (Issue có nhãn <code>anh-nguoi-doc</code>). Duyệt → GitHub tự tải ảnh, xóa thông tin vị trí, nén WebP và đăng vào mục Cộng đồng của điểm đến (khoảng 3 – 5 phút).</p></div></div>
        ${uploadCardHtml()}
        <h2 class="section-title">Ảnh chờ duyệt</h2>
        <div id="photo-list"><div class="loading"><span class="spin"></span> Đang tải…</div></div>`
    loadPhotos().then(list => {
        const box = $('#photo-list')
        if (!box) return
        box.innerHTML = list.length ? list.map(photoCard).join('') : '<section class="card"><p class="empty">Không có ảnh nào đang chờ duyệt.</p></section>'
        renderShellCount()
        if (list.some(p => p.processing)) setTimeout(() => { if (route() === '/photos') renderPhotosPage() }, 30000)
    }).catch(err => {
        const box = $('#photo-list')
        if (box) box.innerHTML = `<p class="errors">${err.status === 403 || err.status === 404 ? 'Token cần thêm quyền <strong>Issues: Read and write</strong> để duyệt ảnh.' : `Không tải được: ${esc(err.message)}`}</p>`
    })
}

const toBase64 = text => btoa(String.fromCharCode(...new TextEncoder().encode(text)))

async function approvePhoto(number) {
    const card = document.querySelector(`[data-photo="${number}"]`)
    const val = name => card.querySelector(`[data-photo-field="${name}"]`).value.trim()
    const approval = {
        dest: val('dest'), author: val('author'), caption: val('caption'), captionEn: val('captionEn'),
        images: [...card.querySelectorAll('[data-photo-img]:checked')].map(x => x.value),
    }
    if (!approval.dest) throw new Error('Chọn điểm đến cho ảnh.')
    if (!approval.author || !approval.caption) throw new Error('Cần tên tác giả và chú thích.')
    if (!approval.images.length) throw new Error('Chọn ít nhất một ảnh.')
    const dest = state.data.destinations.destinations.find(d => d.id === approval.dest)
    if (!confirm(`Đăng ${approval.images.length} ảnh vào mục Cộng đồng của ${dest.name}?`)) return false
    const body = `✅ Đã duyệt – đang đăng ${approval.images.length} ảnh vào trang ${dest.name} (workflow “Đăng ảnh người đọc”).\n\n<!-- duyet-anh:${toBase64(JSON.stringify(approval))} -->`
    await gh(`/repos/${REPO}/issues/${number}/comments`, { method: 'POST', body: { body } })
    await gh(`/repos/${REPO}/issues/${number}/labels`, { method: 'POST', body: { labels: ['dang-dang'] } }).catch(() => {})
    toast('Đã duyệt – ảnh sẽ lên site sau vài phút.', 5000, 'ok')
    return true
}

async function rejectPhoto(number) {
    const reason = prompt('Lý do từ chối (gửi cho người gửi, có thể để trống):', 'ảnh chưa rõ nét hoặc không đúng điểm đến')
    if (reason === null) return false
    const body = `Cảm ơn bạn đã gửi ảnh! Lần này Việt Travel chưa đăng được${reason.trim() ? `: ${reason.trim()}` : ''}. Bạn có thể gửi ảnh khác bất cứ lúc nào.`
    await gh(`/repos/${REPO}/issues/${number}/comments`, { method: 'POST', body: { body } })
    await gh(`/repos/${REPO}/issues/${number}/labels`, { method: 'POST', body: { labels: ['tu-choi'] } }).catch(() => {})
    await gh(`/repos/${REPO}/issues/${number}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'not_planned' } })
    toast(`Đã từ chối và đóng #${number}.`, 4000, 'ok')
    return true
}

/*==================== TRANG ====================*/
function renderLogin(error) {
    $('#side').hidden = true
    $('#topbar').hidden = true
    $('#app').innerHTML = `
        <div class="login">
            <div class="login__brand"><span class="side__logo">VT</span><div><strong>Việt Travel</strong><small>Quản trị dữ liệu</small></div></div>
            <div class="card login__card">
                <h1>Đăng nhập</h1>
                <p class="muted">Dùng một <strong>fine-grained token</strong> GitHub chỉ có quyền với repo <a href="https://github.com/${REPO}" target="_blank" rel="noopener">${REPO}</a>. Token chỉ lưu trên trình duyệt này và chỉ gửi tới api.github.com.</p>
                ${error ? `<div class="errors">${esc(error)}</div>` : ''}
                <form id="login-form">
                    <div class="field"><label for="token">Token</label><input type="password" id="token" autocomplete="off" required placeholder="github_pat_…"></div>
                    <div class="field"><label for="token-exp">Ngày hết hạn token (tùy chọn)</label><input type="date" id="token-exp" value="${esc(tokenExp())}">
                        <p class="field__help">Trang quản trị nhắc trước 14 ngày để kịp tạo token mới.</p></div>
                    <label class="checks"><input type="checkbox" id="remember"> Ghi nhớ trên máy này (chỉ máy riêng của bạn)</label>
                    <button class="btn btn--block" type="submit">Đăng nhập</button>
                </form>
                <details class="login__help">
                    <summary>Cách tạo token</summary>
                    <ol class="steps">
                        <li>Mở <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub → Fine-grained tokens → Generate new token</a>.</li>
                        <li><strong>Repository access</strong>: Only select repositories → <code>travel</code>. Đặt thời hạn (vd. 90 ngày).</li>
                        <li><strong>Permissions → Repository</strong>: <code>Contents</code>, <code>Pull requests</code> và <code>Issues</code> = Read and write (Issues để duyệt ảnh người đọc); <code>Actions</code> = Read and write (nút <em>Cập nhật nhánh</em>); <code>Commit statuses</code> = Read-only để xem PR đã kiểm tra xong chưa.</li>
                        <li>Bấm Generate, chép token (bắt đầu bằng <code>github_pat_</code>) và dán vào ô trên. Không gửi token cho ai khác.</li>
                    </ol>
                </details>
            </div>
        </div>`
    $('#login-form').addEventListener('submit', async e => {
        e.preventDefault()
        const btn = e.target.querySelector('button')
        btn.disabled = true
        btn.textContent = 'Đang kiểm tra…'
        try {
            const exp = $('#token-exp').value
            await login($('#token').value.trim(), $('#remember').checked)
            if (exp) setTokenExp(exp)
            await loadData()
            render()
        } catch (err) {
            state.token = null
            renderLogin(err.status === 401 ? 'Token không hợp lệ hoặc đã hết hạn.' : err.message)
        }
    })
}

function renderDashboard() {
    const d = state.data
    const dests = d.destinations.destinations
    const health = dests.map(x => ({ x, h: destHealth(x) }))
    const sum = key => health.reduce((n, { h }) => n + (Array.isArray(h[key]) ? (h[key].length ? 1 : 0) : Number(h[key]) || 0), 0)
    const season = activeSeason()
    const next = nextSeason()
    const staleTreks = d.treks.treks.filter(t => monthsAgo(t.updated) > 12)
    const attention = health.filter(({ h }) => h.score > 0).sort((a, b) => b.h.score - a.h.score).slice(0, 8)
    const undated = d.events.events.filter(eventUndatedRaw).length
    const features = configFeatures(readConfig(state.texts.config))
    renderShell([['Tổng quan']], '<button type="button" class="btn btn--ghost btn--sm" id="reload">↻ Tải lại dữ liệu</button>')
    $('#app').innerHTML = `
        <div class="page-head">
            <div><h1>Xin chào${state.user ? `, ${esc(state.user)}` : ''}</h1>
            <p class="muted">Dữ liệu nhánh main · commit <code>${esc(state.baseSha.slice(0, 7))}</code> · tải ${ago(state.loadedAt)}</p>
            ${tokenDaysLeft() === null || tokenDaysLeft() > 14 ? tokenNotice() : ''}</div>
            <div class="page-head__actions"><a class="btn" href="#/new">＋ Thêm điểm đến</a><a class="btn btn--ghost" href="#/site">Giao diện & mùa</a></div>
        </div>
        ${tokenDaysLeft() !== null && tokenDaysLeft() <= 14 ? tokenNotice() : ''}
        <div class="stats">
            <a class="stat" href="#/dest"><span class="stat__num">${dests.length}</span><span class="stat__label">Điểm đến</span></a>
            <a class="stat" href="#/tours"><span class="stat__num">${d.tours.tours.length}</span><span class="stat__label">Tour & combo</span></a>
            <a class="stat" href="#/treks"><span class="stat__num">${d.treks.treks.length}</span><span class="stat__label">Cung trekking${staleTreks.length ? ` · <span class="text-bad">${staleTreks.length} quá 12 tháng chưa kiểm tra</span>` : ''}</span></a>
            <a class="stat" href="#/events"><span class="stat__num">${d.events.events.length}</span><span class="stat__label">Lễ hội & sự kiện${undated ? ` · <span class="text-bad">${undated} chưa có ngày</span>` : ''}</span></a>
        </div>
        <div class="cols">
            <section class="card">
                <div class="card__head"><h2>Mùa trên site</h2><a href="#/site">Sửa →</a></div>
                ${season ? `<div class="season-now">${season.theme ? swatch(season.theme) : swatch(d.site.theme)}<div><strong>${esc(season.name)}</strong><span class="muted small">Đang chạy · ${esc(season.from)} → ${esc(season.to)}</span></div>
                    <a class="btn btn--ghost btn--sm" href="${SITE_URL}?season=${esc(season.id)}" target="_blank" rel="noopener">Xem ↗</a></div>`
                    : `<div class="season-now">${swatch(d.site.theme)}<div><strong>Giao diện mặc định</strong><span class="muted small">Không có mùa nào đang chạy</span></div></div>`}
                ${next ? `<p class="muted small">Tiếp theo: <strong>${esc(next.season.name)}</strong> sau ${next.days} ngày (${next.from.split('-').reverse().join('/')}).</p>` : ''}
                <p class="muted small">${d.site.seasons.length} mùa · ${d.site.seasons.filter(s => s.enabled).length} đang bật</p>
            </section>
            <section class="card">
                <div class="card__head"><h2>Pull Request chờ đăng</h2><a href="#/prs">Tất cả →</a></div>
                <div id="dash-prs">${prListHtml(state.prs)}</div>
            </section>
        </div>
        <section class="card">
            <div class="card__head"><h2>Cần chú ý</h2><a href="#/dest?f=attention">Xem tất cả →</a></div>
            <div class="mini-stats">
                <a href="#/dest?f=illus"><strong>${sum('illus')}</strong> món đang dùng ảnh minh họa</a>
                <a href="#/dest?f=stale"><strong>${sum('stale')}</strong> quán / điểm quá 12 tháng chưa kiểm tra</a>
                <a href="#/dest?f=lang"><strong>${sum('missing')}</strong> điểm đến thiếu bản dịch</a>
                <a href="#/dest?f=photos"><strong>${health.filter(({ h }) => h.fewPhotos).length}</strong> điểm đến dưới ${GALLERY_MIN} ảnh</a>
                ${ctrDashboardLinks()}
            </div>
            ${attention.length ? `<ul class="attention">${attention.map(({ x, h }) => `<li><a href="#/edit/${x.id}"><img src="${esc(thumbUrl(x.hero))}" alt="" loading="lazy"><span><strong>${esc(x.name)}</strong><span class="chips">${healthChips(h, { ok: false })}</span></span></a></li>`).join('')}</ul>` : '<p class="empty">Mọi điểm đến đều đủ bản dịch và dữ liệu mới.</p>'}
        </section>
        ${greenDashboardHtml()}
        <details class="card setup" id="dash-setup">
            <summary class="setup__head"><h2>Thiết lập & theo dõi</h2>
                <span class="setup__chips">
                    <span class="chip${features.some(x => x.on) ? ' chip--ok' : ''}">Tính năng ${features.filter(x => x.on).length}/${features.length}</span>
                    <span class="chip" data-setup-chip="traffic">Người xem: …</span>
                    <span class="chip" data-setup-chip="green">Tính năng xanh: …</span>
                    <span class="chip" data-setup-chip="health">Tình trạng site: …</span>
                </span>
            </summary>
            <p class="muted small">Các mục cần dịch vụ ngoài (Cloudflare, Worker…) – tự mở ra khi đã có số liệu.</p>
            ${configDashboardHtml()}
            <section class="card traffic">
                <div class="card__head"><h2>Người xem 30 ngày</h2><span class="muted small" id="traffic-updated"></span></div>
                <div id="dash-traffic"><p class="muted small"><span class="spin"></span> Đang tải số liệu…</p></div>
            </section>
            <section class="card traffic">
                <div class="card__head"><h2>Tính năng xanh</h2><span class="muted small">số đếm tổng hợp, không theo dõi cá nhân</span></div>
                <div id="dash-green"><p class="muted small"><span class="spin"></span> Đang tải…</p></div>
            </section>
            <section class="card">
                <div class="card__head"><h2>Tình trạng site</h2><a href="https://github.com/${REPO}/actions/workflows/kiem-tra-site.yml" target="_blank" rel="noopener">Lịch sử ↗</a></div>
                <div id="dash-health"><p class="muted small"><span class="spin"></span> Đang tải kết quả kiểm tra…</p></div>
            </section>
        </details>`
    /* Mục thiết lập: chip tóm tắt trạng thái; có số liệu thật (hoặc site lỗi) thì mở sẵn */
    const fill = (box, chip, label) => html => {
        const el = $(box)
        if (!el) return
        el.innerHTML = html
        const unset = html.includes('data-unset')
        const bad = html.includes('health--bad')
        const c = document.querySelector(`[data-setup-chip="${chip}"]`)
        if (c) {
            c.textContent = `${label}: ${bad ? 'đang có lỗi' : unset ? 'chưa bật' : 'có số liệu'}`
            c.className = `chip${bad ? ' chip--bad' : unset ? '' : ' chip--ok'}`
        }
        if (!unset) $('#dash-setup').open = true
    }
    refreshPrs('dash-prs')
    loadSiteHealth().then(fill('#dash-health', 'health', 'Tình trạng site'))
    loadTraffic().then(fill('#dash-traffic', 'traffic', 'Người xem'))
    loadGreenMetrics().then(fill('#dash-green', 'green', 'Tính năng xanh'))
    loadPhotos().then(renderShellCount).catch(() => {})
}

const DEST_FILTERS = {
    all: ['Tất cả', () => true],
    attention: ['Cần chú ý', h => h.score > 0],
    lang: ['Thiếu bản dịch', h => h.missing.length > 0],
    illus: ['Có ảnh minh họa', h => h.illus > 0],
    stale: ['Dữ liệu cũ', h => h.stale > 0],
    photos: [`Dưới ${GALLERY_MIN} ảnh`, h => h.fewPhotos],
}
const DEST_SORTS = { order: 'Thứ tự trên site', name: 'Tên A → Z', attention: 'Cần chú ý nhất' }

function renderList() {
    const d = state.data
    const params = new URLSearchParams(route().split('?')[1] || '')
    const view = (() => { try { return localStorage.getItem('vt-admin-view') || 'grid' } catch { return 'grid' } })()
    const f = state.listFilter || { q: '', region: '', filter: DEST_FILTERS[params.get('f')] ? params.get('f') : 'all', sort: 'order', view }
    if (params.get('f')) f.filter = params.get('f')
    /* Liên kết có ?f= (từ Tổng quan) luôn áp bộ lọc đó, kể cả khi đã mở danh sách trước */
    if (state.listRoute !== route() && DEST_FILTERS[params.get('f')]) f.filter = params.get('f')
    state.listRoute = route()
    state.listFilter = f
    renderShell([['Tổng quan', '#/'], ['Điểm đến']], '<a class="btn btn--sm" href="#/new">＋ Thêm điểm đến</a>')
    $('#app').innerHTML = `
        <div class="page-head"><div><h1>Điểm đến</h1><p class="muted" id="list-count"></p></div></div>
        <div class="toolbar">
            <input type="search" id="search" placeholder="Tìm theo tên, mã, tỉnh…" aria-label="Tìm điểm đến" value="${esc(f.q)}">
            <select id="f-region" aria-label="Vùng miền"><option value="">Mọi vùng</option>${Object.entries(d.destinations.regions).map(([k, v]) => `<option value="${k}"${f.region === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
            <select id="f-filter" aria-label="Lọc">${Object.entries(DEST_FILTERS).map(([k, [label]]) => `<option value="${k}"${f.filter === k ? ' selected' : ''}>${label}</option>`).join('')}</select>
            <select id="f-sort" aria-label="Sắp xếp">${Object.entries(DEST_SORTS).map(([k, label]) => `<option value="${k}"${f.sort === k ? ' selected' : ''}>${label}</option>`).join('')}</select>
            <div class="seg" role="group" aria-label="Kiểu xem">
                <button type="button" data-view="grid" aria-pressed="${f.view === 'grid'}">▦ Lưới</button>
                <button type="button" data-view="table" aria-pressed="${f.view === 'table'}">☰ Bảng</button>
            </div>
        </div>
        <div id="dest-results"></div>`
    const update = () => {
        const q = f.q.trim().toLowerCase()
        let rows = d.destinations.destinations.map(x => ({ x, h: destHealth(x) }))
            .filter(({ x, h }) => (!q || `${x.id} ${x.name} ${x.province}`.toLowerCase().includes(q))
                && (!f.region || x.region === f.region) && DEST_FILTERS[f.filter][1](h))
        if (f.sort === 'name') rows.sort((a, b) => a.x.name.localeCompare(b.x.name, 'vi'))
        if (f.sort === 'attention') rows.sort((a, b) => b.h.score - a.h.score)
        $('#list-count').textContent = `${rows.length} / ${d.destinations.destinations.length} điểm đến`
        const region = x => esc(d.destinations.regions[x.region] || x.region)
        $('#dest-results').innerHTML = !rows.length ? '<p class="empty">Không có điểm đến nào khớp bộ lọc.</p>' : f.view === 'table'
            ? `<div class="card card--flush"><table class="table">
                <thead><tr><th>Điểm đến</th><th>Vùng</th><th>Nội dung</th><th>Tình trạng</th><th></th></tr></thead>
                <tbody>${rows.map(({ x, h }) => `<tr>
                    <td><a href="#/edit/${x.id}" class="table__name"><img src="${esc(thumbUrl(x.hero))}" alt="" loading="lazy"><span><strong>${esc(x.name)}</strong><small>${esc(x.province)}</small></span></a></td>
                    <td>${region(x)}</td>
                    <td class="small">${x.foods.length} món · ${h.eats} quán · ${h.sights} điểm</td>
                    <td><span class="chips">${healthChips(h)}</span></td>
                    <td><a class="btn btn--ghost btn--sm" href="#/edit/${x.id}">Sửa</a></td></tr>`).join('')}</tbody></table></div>`
            : `<div class="grid-cards">${rows.map(({ x, h }) => `<a class="dcard" href="#/edit/${x.id}">
                <span class="dcard__img"><img src="${esc(thumbUrl(x.hero))}" alt="" loading="lazy"><span class="dcard__region">${region(x)}</span></span>
                <span class="dcard__body"><strong>${esc(x.name)}</strong><small>${esc(x.province)}</small>
                <span class="dcard__meta">${x.foods.length} món · ${h.eats} quán · ${h.sights} điểm</span>
                <span class="chips">${healthChips(h)}</span></span></a>`).join('')}</div>`
    }
    update()
    $('#search').addEventListener('input', e => { f.q = e.target.value; update() })
    $('#f-region').addEventListener('change', e => { f.region = e.target.value; update() })
    $('#f-filter').addEventListener('change', e => { f.filter = e.target.value; update() })
    $('#f-sort').addEventListener('change', e => { f.sort = e.target.value; update() })
    document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
        f.view = b.dataset.view
        try { localStorage.setItem('vt-admin-view', f.view) } catch { /* bỏ qua */ }
        document.querySelectorAll('[data-view]').forEach(x => x.setAttribute('aria-pressed', String(x === b)))
        update()
    }))
}

function renderPrsPage() {
    renderShell([['Tổng quan', '#/'], ['Pull Request']], '<button type="button" class="btn btn--ghost btn--sm" id="reload-prs">↻ Làm mới</button>')
    $('#app').innerHTML = `
        <div class="page-head"><div><h1>Pull Request từ trang quản trị</h1>
            <p class="muted">Mỗi lần lưu tạo một PR. GitHub tự build lại trang và chạy toàn bộ test (khoảng 5 phút); khi <strong>Sẵn sàng đăng</strong>, bấm <strong>Đăng lên site</strong> (PR chọn <strong>Tự đăng</strong> thì tự lên site) – Cloudflare cập nhật sau vài phút. PR <strong>Cũ hơn main</strong>: bấm <strong>Cập nhật nhánh</strong> để gộp dữ liệu mới của site và kiểm tra lại.</p></div></div>
        <section class="card"><div id="all-prs">${prListHtml(state.prs)}</div></section>
        <p class="muted small">PR do người khác mở hoặc không bắt đầu bằng <code>admin/</code> xem ở <a href="https://github.com/${REPO}/pulls" target="_blank" rel="noopener">GitHub</a>.</p>`
    refreshPrs('all-prs')
}

/* Icon có sẵn trong bộ icon rút gọn của site (assets/css/icons.css – admin cũng nạp file này) */
function siteIcons() {
    if (siteIcons.cache) return siteIcons.cache
    const names = new Set()
    for (const sheet of document.styleSheets) {
        if (!/icons\.css/.test(sheet.href || '')) continue
        try { for (const r of sheet.cssRules) { const m = /^\.(ri-[a-z0-9-]+)::?before$/.exec(r.selectorText || ''); if (m) names.add(m[1]) } } catch { /* không đọc được stylesheet */ }
    }
    if (names.size) siteIcons.cache = names
    return names
}

function iconPreview(name) {
    const v = String(name || '').trim()
    const known = siteIcons().has(v)
    const title = !v ? 'Chưa chọn biểu tượng' : known ? v : /^ri-[a-z0-9]+(-[a-z0-9]+)*$/.test(v) ? 'Chưa có trong bộ icon của site – được thêm khi build nếu đúng tên Remix Icon' : 'Tên không đúng dạng ri-…'
    return `<span class="icon-field__preview${known ? '' : ' is-unknown'}" data-icon-preview title="${esc(title)}" aria-hidden="true">${known ? `<i class="${esc(v)}"></i>` : '?'}</span>`
}

function iconDatalist() {
    const icons = new Set(siteIcons())
    state.data.destinations.destinations.forEach(d => d.activities.forEach(a => icons.add(a.icon)))
    return `<datalist id="icon-list">${[...icons].sort().map(i => `<option value="${esc(i)}">`).join('')}</datalist>`
}

/*---------- Trình sửa: lỗi theo tab ----------*/
function errorTab(msg) {
    if (MODES[state.mode]) return MODES[state.mode].errorTab(msg)
    const rules = [[/^(Mã|Thông tin chung)/, 'info'], [/^Ảnh/, 'images'], [/^(Ẩm thực|Hoạt động)/, 'food'], [/^Lịch trình/, 'plan'],
        [/^(Quán|Lưu trú)/, 'places'], [/^Điểm tham quan/, 'sights'], [/^Bản dịch/, 'tr']]
    const hit = rules.find(([re]) => re.test(msg))
    return hit ? hit[1] : 'info'
}

function workingCopy() {
    if (MODES[state.mode]) return MODES[state.mode].working(state.bundle)
    const w = clone(state.bundle)
    cleanBundle(w)
    return w
}

function computeErrors() {
    const w = workingCopy()
    return MODES[state.mode] ? MODES[state.mode].validate(w) : validate(w)
}

function errorsByTab(errors) {
    const by = {}
    errors.forEach(m => { const t = errorTab(m); (by[t] = by[t] || []).push(m) })
    return by
}

/* Cập nhật số lỗi trên tab + thanh lưu mà không vẽ lại form (gõ phím không mất con trỏ) */
function updateErrorBadges() {
    if (!state.bundle) return
    state.errors = computeErrors()
    const by = errorsByTab(state.errors)
    document.querySelectorAll('.tabs [data-tab]').forEach(btn => {
        const n = (by[btn.dataset.tab] || []).length
        let badge = btn.querySelector('.tab__count')
        if (!n) { badge?.remove(); return }
        if (!badge) { badge = document.createElement('span'); badge.className = 'tab__count'; btn.append(badge) }
        badge.textContent = n
        badge.classList.toggle('tab__count--bad', state.showErrors)
    })
    const status = $('#save-status')
    if (status) status.innerHTML = saveStatusHtml()
}

function saveStatusHtml() {
    const n = state.errors.length
    const draft = state.draftSavedAt ? ` · nháp tự lưu ${new Date(state.draftSavedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : ''
    return `${state.dirty ? '<span class="dot dot--warn"></span>Có thay đổi chưa đăng' : '<span class="dot"></span>Chưa có thay đổi'}${draft}${n ? ` · <span class="${state.showErrors ? 'text-bad' : ''}">${n} mục cần điền / sửa</span>` : ''}`
}

/*---------- Trình sửa: bản nháp tự lưu trên trình duyệt ----------*/
const draftKey = () => `vt-admin-draft:${MODES[state.mode] ? state.mode : state.isNew ? 'new' : `edit:${state.id}`}`
function readDraft() {
    try { return JSON.parse(localStorage.getItem(draftKey()) || 'null') } catch { return null }
}
function clearDraft() {
    try { localStorage.removeItem(draftKey()) } catch { /* bỏ qua */ }
    state.draftSavedAt = null
}
function saveDraftSoon() {
    clearTimeout(saveDraftSoon.timer)
    saveDraftSoon.timer = setTimeout(() => {
        if (!state.bundle || !state.dirty) return
        try {
            state.draftSavedAt = Date.now()
            localStorage.setItem(draftKey(), JSON.stringify({ bundle: state.bundle, savedAt: state.draftSavedAt, baseSha: state.baseSha }))
        } catch { state.draftSavedAt = null }
        updateErrorBadges()
    }, 800)
}

function markDirty() {
    state.dirty = true
    saveDraftSoon()
    clearTimeout(markDirty.timer)
    markDirty.timer = setTimeout(updateErrorBadges, 300)
}

/*---------- Trình sửa ----------*/
function renderEditor() {
    const b = state.bundle
    const mode = MODES[state.mode]
    const allTabs = currentTabs()
    if (!allTabs[state.tab]) state.tab = Object.keys(allTabs)[0]
    /* Nhiều mục (tour, cung trekking, bài cẩm nang): danh sách dọc bên trái có ô tìm thay cho hàng tab dài */
    const many = Object.keys(allTabs).length > 8
    state.errors = computeErrors()
    const by = errorsByTab(state.errors)
    const tabs = Object.entries(allTabs).map(([key, t]) => {
        const n = (by[key] || []).length
        return `<button type="button" role="tab" data-tab="${key}" aria-selected="${key === state.tab}">${esc(t.label)}${n ? `<span class="tab__count${state.showErrors ? ' tab__count--bad' : ''}">${n}</span>` : ''}</button>`
    }).join('')
    /* Nút "＋ Thêm…" không phải tab – đặt ngoài role=tablist */
    const addTab = mode && mode.extraTab ? `<div class="tabs-add">${mode.extraTab}</div>` : ''
    const title = mode ? mode.label : state.isNew ? 'Thêm điểm đến mới' : b.dest.name
    const tabErrors = state.showErrors && by[state.tab] ? `<div class="errors"><strong>Cần sửa trong tab này:</strong><ul>${by[state.tab].map(m => `<li>${esc(m)}</li>`).join('')}</ul></div>` : ''
    const others = state.showErrors ? Object.keys(by).filter(t => t !== state.tab && allTabs[t]) : []
    const draft = state.draft ? `<div class="notice">
            <span>Có bản nháp chưa đăng lưu lúc ${fmtDate(state.draft.savedAt)}${state.draft.baseSha !== state.baseSha ? ' (trên dữ liệu cũ hơn hiện tại)' : ''}.</span>
            <button type="button" class="btn btn--sm" data-draft="restore">Khôi phục nháp</button>
            <button type="button" class="btn btn--ghost btn--sm" data-draft="discard">Bỏ nháp</button></div>` : ''
    const view = mode ? mode.view : `${state.isNew ? '' : `<a class="btn btn--ghost btn--sm" href="../diem-den/${esc(b.dest.id)}/index.html" target="_blank" rel="noopener">Trang hiện tại ↗</a>`}<button type="button" class="btn btn--sm" data-preview>👁 Xem trước</button>`
    const history = HISTORY[state.mode] && !state.isNew ? '<button type="button" class="btn btn--ghost btn--sm" data-history title="Các lần sửa trước & khôi phục"><i class="ri-history-line" aria-hidden="true"></i><span class="btn__label"> Lịch sử</span></button>' : ''
    renderShell(mode ? [['Tổng quan', '#/'], [mode.label]] : [['Tổng quan', '#/'], ['Điểm đến', '#/dest'], [state.isNew ? 'Thêm mới' : b.dest.name]], history + view)
    $('#app').innerHTML = `
        <div class="page-head page-head--editor">
            ${!mode && !state.isNew && b.dest.hero ? `<img class="page-head__img" src="${esc(thumbUrl(b.dest.hero))}" alt="">` : ''}
            <div><h1>${esc(title)}</h1>
            <p class="muted">${mode ? mode.desc : state.isNew ? 'Điền đủ các tab – số đỏ trên tab là mục còn thiếu.' : `${esc(b.dest.id)} · ${esc(b.dest.province)}`}</p></div>
        </div>
        ${draft}
        ${many ? '<div class="editor-split"><div class="tabs-side">' + `<input type="search" class="tabs-search" placeholder="Tìm trong ${Object.keys(allTabs).length} mục…" aria-label="Tìm mục" value="${esc(state.tabQuery || '')}">` : ''}
        <div class="tabs-row${many ? ' tabs-row--list' : ''}"><div class="tabs${many ? ' tabs--list' : ''}" role="tablist">${tabs}</div>${addTab}</div>
        ${many ? '<p class="tabs-empty muted small" hidden>Không có mục nào khớp.</p></div><div class="editor-main">' : ''}
        ${tabErrors}
        ${others.length ? `<p class="muted small">Còn lỗi ở: ${others.map(t => `<button type="button" class="link" data-tab="${t}">${esc(allTabs[t].label)} (${by[t].length})</button>`).join(', ')}</p>` : ''}
        <div class="card" id="tab-body">${allTabs[state.tab].fields().map(field).join('')}</div>
        ${many ? '</div></div>' : ''}
        ${mode ? mode.datalist() : iconDatalist()}
        <div class="savebar">
            <span class="savebar__status" id="save-status">${saveStatusHtml()}</span>
            <span class="muted small savebar__hint">Ctrl + S</span>
            <button type="button" class="btn" id="save">Xem lại & tạo Pull Request</button>
        </div>`
    applyTabQuery()
    applyQuickFilters()
}

/* Ô tìm trong danh sách mục / ô tích dài: so chữ không dấu, không phân biệt hoa thường */
function applyQuickFilters() {
    const quick = state.quick || (state.quick = {})
    document.querySelectorAll('.checks-filter').forEach(input => {
        const key = input.dataset.filterFor
        const q = fold(quick[key]).trim()
        input.value = quick[key] || ''
        const box = document.querySelector(`.checks[data-filter-key="${CSS.escape(key)}"]`)
        if (!box) return
        box.querySelectorAll('label').forEach(l => { l.hidden = !!q && !l.querySelector('input').checked && !fold(l.textContent).includes(q) })
        input.nextElementSibling.textContent = `Đã chọn ${box.querySelectorAll('input:checked').length}`
    })
    document.querySelectorAll('.list-tools').forEach(tools => {
        const key = tools.dataset.listTools
        const f = quick[key] || {}
        const search = tools.querySelector('.list-search')
        const flag = tools.querySelector('.list-flag')
        search.value = f.q || ''
        if (flag) flag.checked = !!f.flag
        const q = fold(f.q).trim()
        const items = [...tools.nextElementSibling.querySelectorAll(':scope > .list__row')]
        let shown = 0
        items.forEach(it => {
            const ok = (!q || fold(it.querySelector('.list__label').textContent).includes(q)) && (!f.flag || it.hasAttribute('data-flag'))
            it.hidden = !ok
            if (ok) shown++
        })
        tools.querySelector('.list-tools__count').textContent = q || f.flag ? `${shown} / ${items.length} mục` : ''
    })
}

function applyTabQuery() {
    const box = document.querySelector('.tabs--list')
    if (!box) return
    const q = fold(state.tabQuery).trim()
    let shown = 0
    box.querySelectorAll('[role=tab]').forEach(b => {
        const ok = !q || fold(b.textContent).includes(q) || b.getAttribute('aria-selected') === 'true'
        b.hidden = !ok
        if (ok) shown++
    })
    const empty = document.querySelector('.tabs-empty')
    if (empty) empty.hidden = shown > 0
}

function renderDone(pr) {
    renderShell([['Tổng quan', '#/'], ['Đã tạo Pull Request']])
    $('#app').innerHTML = `
        <div class="done card">
            <div class="done__icon" aria-hidden="true">✓</div>
            <h1>Đã tạo Pull Request #${pr.number}</h1>
            <p class="muted">${esc(pr.title)}</p>
            <ol class="timeline">
                <li class="is-done">Đã lưu thay đổi vào nhánh riêng và mở PR</li>
                <li class="is-active">GitHub build lại trang và chạy toàn bộ test (khoảng 5 phút)</li>
                <li>${pr.auto ? 'Kiểm tra xanh → <strong>tự đăng lên site</strong>' : 'Bấm <strong>Đăng lên site</strong> khi PR sẵn sàng'} – Cloudflare cập nhật sau vài phút</li>
            </ol>
            <div id="done-pr">${prListHtml(null)}</div>
            <p><a href="#/">← Về tổng quan</a> · <a href="${esc(pr.html_url)}" target="_blank" rel="noopener">Mở PR trên GitHub ↗</a></p>
        </div>`
    const poll = () => loadPrs().then(async prs => {
        const box = document.getElementById('done-pr')
        if (!box) return
        const mine = prs.filter(p => p.number === pr.number)
        /* Không còn mở: tự đăng xong (merged) hoặc đã đóng */
        const gone = !mine.length && await gh(`/repos/${REPO}/pulls/${pr.number}`).catch(() => null)
        box.innerHTML = gone && gone.merged_at
            ? `<p class="notice notice--ok">✓ Đã kiểm tra xanh và đăng lên site ${ago(gone.merged_at)} – Cloudflare cập nhật sau vài phút. <a href="${SITE_URL}" target="_blank" rel="noopener">Xem site ↗</a></p>`
            : prListHtml(mine, 'PR này đã được đóng.')
        renderShellCount()
        if (gone && gone.merged_at) state.baseSha = null // main đã đổi – lần mở sau tải lại dữ liệu
        if (mine[0] && (mine[0].status === 'pending' || (pr.auto && mine[0].status === 'success'))) setTimeout(poll, 20000)
    }).catch(() => {})
    poll()
}

/*---------- Xem lại thay đổi trước khi tạo PR ----------*/
/* Diff theo dòng: bỏ phần đầu / cuối giống nhau, phần giữa so bằng LCS (nếu đủ nhỏ) */
function lineDiff(oldText, newText) {
    const a = oldText ? oldText.split('\n') : []
    const b = newText.split('\n')
    let s = 0
    while (s < a.length && s < b.length && a[s] === b[s]) s++
    let ea = a.length
    let eb = b.length
    while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb-- }
    const A = a.slice(s, ea)
    const B = b.slice(s, eb)
    let ops
    if (A.length * B.length <= 250000) {
        const L = Array.from({ length: A.length + 1 }, () => new Uint16Array(B.length + 1))
        for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
        ops = []
        let i = 0
        let j = 0
        while (i < A.length && j < B.length) {
            if (A[i] === B[j]) { ops.push([' ', A[i]]); i++; j++ } else if (L[i + 1][j] >= L[i][j + 1]) ops.push(['-', A[i++]])
            else ops.push(['+', B[j++]])
        }
        while (i < A.length) ops.push(['-', A[i++]])
        while (j < B.length) ops.push(['+', B[j++]])
    } else {
        ops = [...A.map(l => ['-', l]), ...B.map(l => ['+', l])]
    }
    const ctx = 3
    const lines = [...a.slice(Math.max(0, s - ctx), s).map(l => [' ', l]), ...ops, ...a.slice(ea, ea + ctx).map(l => [' ', l])]
    /* Thu gọn đoạn dài không đổi ở giữa */
    const out = []
    for (let k = 0; k < lines.length; k++) {
        let run = 0
        while (lines[k + run] && lines[k + run][0] === ' ') run++
        if (run > 2 * ctx + 2) {
            out.push(...lines.slice(k, k + ctx), ['…', `${run - 2 * ctx} dòng không đổi`], ...lines.slice(k + run - ctx, k + run))
            k += run - 1
        } else out.push(lines[k])
    }
    return { lines: out, added: ops.filter(o => o[0] === '+').length, removed: ops.filter(o => o[0] === '-').length }
}

function openModal(html, size = '') {
    $('#modal-box').innerHTML = html
    $('#modal-box').className = `modal__box${size ? ` modal__box--${size}` : ''}`
    $('#modal').hidden = false
    document.body.classList.add('no-scroll')
    $('#modal-box').querySelector('textarea, button')?.focus()
}
function closeModal() {
    $('#modal').hidden = true
    document.body.classList.remove('no-scroll')
}

/* Tóm tắt thay đổi dễ đọc (cho người không đọc JSON): so từng giá trị, gọi mục theo tên, trường theo nhãn tiếng Việt */
const FILE_LABELS = {
    'data/destinations.json': 'Điểm đến', 'data/itineraries.json': 'Lịch trình', 'data/places.json': 'Quán & lưu trú', 'data/sights.json': 'Điểm tham quan',
    'data/i18n/en.json': 'Bản dịch tiếng Anh', 'data/i18n/ko.json': 'Bản dịch tiếng Hàn', 'data/i18n/zh.json': 'Bản dịch tiếng Trung', 'data/i18n/ja.json': 'Bản dịch tiếng Nhật',
    'data/site.json': 'Giao diện & mùa', 'data/events.json': 'Lễ hội & sự kiện', 'data/treks.json': 'Trekking', 'data/guides.json': 'Cẩm nang',
    'data/tours.json': 'Tour & combo', 'data/trust.json': 'Trang tin cậy', 'assets/js/config.js': 'Cấu hình tính năng',
}
const KEY_LABELS = {
    name: 'Tên', province: 'Tỉnh / thành', region: 'Vùng miền', categories: 'Loại hình', rating: 'Đánh giá', lat: 'Vĩ độ', lng: 'Kinh độ',
    bestMonths: 'Tháng đẹp', tagline: 'Câu giới thiệu', description: 'Mô tả', highlights: 'Điểm nổi bật', bestTime: 'Thời điểm đẹp', duration: 'Số ngày nên đi',
    hero: 'Ảnh bìa', images: 'Ảnh', image: 'Ảnh', price: 'Giá', prices: 'Giá', checked: 'Tháng kiểm tra', updated: 'Cập nhật', title: 'Tiêu đề', text: 'Nội dung',
    desc: 'Mô tả', tip: 'Lời khuyên', short: 'Nhãn ngắn', months: 'Các tháng', dates: 'Ngày', where: 'Nơi diễn ra', type: 'Loại', days: 'Số ngày', plan: 'Lịch trình',
    costs: 'Chi phí', safety: 'An toàn', level: 'Độ khó', summit: 'Độ cao', distanceKm: 'Quãng đường', guide: 'Người dẫn đường', start: 'Xuất phát', end: 'Kết thúc',
    notice: 'Thông báo', near: 'Điểm đến gần', style: 'Phong cách', summary: 'Tóm tắt', stops: 'Điểm dừng', sights: 'Điểm tham quan', seasons: 'Mùa', theme: 'Màu',
    enabled: 'Bật', from: 'Từ ngày', to: 'Đến ngày', slogan: 'Slogan', subtitle: 'Dòng phụ', banner: 'Dải thông báo', featured: 'Nổi bật', featuredTours: 'Tour nổi bật',
    food: 'Ẩm thực', foods: 'Món ăn', stays: 'Lưu trú', restaurants: 'Quán ăn', address: 'Địa chỉ', area: 'Khu vực', note: 'Ghi chú', link: 'Liên kết', url: 'Liên kết',
    hours: 'Giờ mở cửa', ticket: 'Vé', partners: 'Đối tác', certifications: 'Chứng nhận', body: 'Nội dung', sections: 'Các mục', ui: 'Chữ giao diện',
}
/*==================== ĐĂNG ẢNH TRỰC TIẾP (không qua Issue) ====================*/
/*
 * Cho ảnh chủ site / cộng tác viên tự chụp: trình duyệt xoay đúng chiều, vẽ lại qua canvas (bỏ toàn bộ EXIF / GPS),
 * tạo WebP 480 / 960 / 1920 theo cạnh dài (không phóng to) – cùng tên file và mục data/community-photos.json như
 * tools/add-photo.js – rồi tạo Pull Request như mọi thay đổi khác. Ảnh hiện ở mục Cộng đồng của điểm đến.
 */
const UPLOAD_SIZES = [480, 960, 1920]
const UPLOAD_MIN = 1000 // cạnh dài tối thiểu (px)
const UPLOAD_LICENSES = ['CC BY 4.0', 'CC BY-SA 4.0', 'CC0']
const COMMUNITY_FILE = 'data/community-photos.json'
const photoSlug = text => text.toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)

function uploadCardHtml() {
    const u = state.upload || {}
    const dests = state.data.destinations.destinations
    return `<section class="card upload" id="upload-card">
        <div class="card__head"><h2>Đăng ảnh của bạn</h2></div>
        <p class="muted small">Cho ảnh bạn (hoặc cộng tác viên) <strong>tự chụp</strong>, đồng ý giấy phép mở. Trình duyệt tự xoay đúng chiều, xóa thông tin máy ảnh và vị trí GPS, nén WebP 3 cỡ rồi tạo Pull Request – ảnh hiện ở mục Cộng đồng của điểm đến sau khi đăng. Ảnh tối thiểu ${UPLOAD_MIN}px cạnh dài.</p>
        <div class="grid grid--2">
            <div class="field"><label for="up-dest">Điểm đến</label><select id="up-dest" data-up="dest"><option value="">– chọn –</option>${dests.map(d => `<option value="${esc(d.id)}"${u.dest === d.id ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>
            <div class="field"><label for="up-author">Tác giả (tên hiện dưới ảnh)</label><input type="text" id="up-author" data-up="author" value="${esc(u.author || '')}"></div>
            <div class="field"><label for="up-caption">Chú thích (tiếng Việt)</label><input type="text" id="up-caption" data-up="caption" value="${esc(u.caption || '')}" placeholder="vd. Phố cổ lúc lên đèn"></div>
            <div class="field"><label for="up-caption-en">Chú thích (tiếng Anh)</label><input type="text" id="up-caption-en" data-up="captionEn" value="${esc(u.captionEn || '')}" placeholder="vd. Old town at dusk" lang="en"></div>
            <div class="field"><label for="up-license">Giấy phép</label><select id="up-license" data-up="license">${UPLOAD_LICENSES.map(l => `<option${(u.license || UPLOAD_LICENSES[0]) === l ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
            <div class="field"><label for="up-file">Ảnh (JPG, PNG, WebP, HEIC nếu trình duyệt đọc được)</label><input type="file" id="up-file" accept="image/*"></div>
        </div>
        <div id="up-preview">${u.preview ? uploadPreviewHtml(u) : ''}</div>
        <label class="checks"><input type="checkbox" id="up-own"${u.own ? ' checked' : ''} data-up-check="own"> Tôi xác nhận ảnh do người ghi ở trên chụp và đồng ý đăng theo giấy phép đã chọn.</label>
        <div class="toolbar upload__foot"><button type="button" class="btn" data-upload-submit${u.busy ? ' disabled' : ''}>${u.busy ? '<span class="spin"></span> Đang tạo Pull Request…' : 'Tạo Pull Request đăng ảnh'}</button></div>
    </section>`
}

function uploadPreviewHtml(u) {
    const big = u.variants[u.variants.length - 1]
    const kb = n => `${Math.round(n / 1024)} KB`
    return `<div class="upload__preview"><img src="${u.preview}" alt="Ảnh xem trước">
        <div class="muted small">Ảnh gốc ${u.width} × ${u.height}px · ${esc(u.fileName)}<br>
        Sẽ đăng: ${u.variants.map(v => `${v.w}×${v.h} (${kb(v.blob.size)})`).join(' · ')}${big.w < 1920 && big.h < 1920 ? '<br>Ảnh nhỏ hơn 1920px – cỡ lớn nhất giữ nguyên kích thước gốc.' : ''}</div></div>`
}

async function imageVariants(file) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    try {
        const variants = []
        for (const size of UPLOAD_SIZES) {
            const k = Math.min(1, size / Math.max(bmp.width, bmp.height))
            const w = Math.max(1, Math.round(bmp.width * k))
            const h = Math.max(1, Math.round(bmp.height * k))
            const canvas = document.createElement('canvas')
            canvas.width = w
            canvas.height = h
            const ctx = canvas.getContext('2d')
            ctx.imageSmoothingQuality = 'high'
            ctx.drawImage(bmp, 0, 0, w, h)
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.8))
            if (!blob || blob.type !== 'image/webp') throw new Error('Trình duyệt này không tạo được ảnh WebP – dùng Chrome, Edge hoặc Firefox.')
            variants.push({ size, w, h, blob })
        }
        return { width: bmp.width, height: bmp.height, variants }
    } finally { bmp.close() }
}

const blobBase64 = blob => new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1])
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
})

async function readUploadFile(file) {
    const u = state.upload ||= {}
    u.preview = null
    u.error = null
    try {
        const img = await imageVariants(file)
        if (Math.max(img.width, img.height) < UPLOAD_MIN) throw new Error(`Ảnh quá nhỏ (${img.width} × ${img.height}px) – cần cạnh dài từ ${UPLOAD_MIN}px.`)
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))
        Object.assign(u, img, { fileName: file.name, hash: [...digest.slice(0, 3)].map(b => b.toString(16).padStart(2, '0')).join(''), preview: URL.createObjectURL(img.variants[0].blob) })
    } catch (err) {
        u.variants = null
        throw err
    }
}

/* Các file sẽ ghi: 3 ảnh WebP (base64) + data/community-photos.json */
async function uploadFiles(u) {
    const text = await gh(`/repos/${REPO}/contents/${COMMUNITY_FILE}?ref=${state.baseSha}`, { raw: true })
    const json = JSON.parse(text)
    const base = `${u.dest}-${photoSlug(u.caption) || 'anh'}-${u.hash}`
    if (json.photos.some(p => p.base === base)) throw new Error('Ảnh này (cùng điểm đến, chú thích và nội dung) đã có trên site.')
    const big = u.variants[u.variants.length - 1]
    json.photos.push({
        dest: u.dest, base, w: big.w, h: big.h,
        caption: [u.caption.trim(), (u.captionEn || '').trim() || u.caption.trim()],
        author: u.author.trim(), license: u.license || UPLOAD_LICENSES[0], date: MONTH(),
    })
    const files = { [COMMUNITY_FILE]: `${JSON.stringify(json, null, 2)}\n` }
    for (const v of u.variants) files[`assets/img/community/${base}-${v.size}.webp`] = { base64: await blobBase64(v.blob) }
    return { files, base }
}

function uploadErrors(u) {
    const e = []
    if (!u.dest) e.push('Chọn điểm đến.')
    if (!String(u.author || '').trim()) e.push('Nhập tên tác giả.')
    if (!String(u.caption || '').trim()) e.push('Nhập chú thích tiếng Việt.')
    if (!u.variants) e.push('Chọn ảnh.')
    if (!u.own) e.push('Đánh dấu xác nhận quyền tác giả & giấy phép.')
    return e
}

async function submitUpload() {
    const u = state.upload ||= {}
    const errs = uploadErrors(u)
    if (errs.length) { toast(errs.join(' '), 5000, 'error'); return }
    const dest = state.data.destinations.destinations.find(d => d.id === u.dest)
    if (!confirm(`Tạo Pull Request đăng ảnh "${u.caption.trim()}" của ${u.author.trim()} vào mục Cộng đồng của ${dest.name}?`)) return
    u.busy = true
    rerenderUpload()
    try {
        const { files, base } = await uploadFiles(u)
        const pr = await createPullRequest(files, {
            title: `Ảnh cộng đồng: ${dest.name} – ${u.caption.trim()}`.slice(0, 120), slug: 'anh-cong-dong',
            summary: `Đăng ảnh "${u.caption.trim()}" (${u.author.trim()}, ${u.license || UPLOAD_LICENSES[0]}) vào mục Cộng đồng của **${dest.name}** từ trang quản trị: \`assets/img/community/${base}-{480,960,1920}.webp\` (đã xóa EXIF / GPS) và một mục trong \`${COMMUNITY_FILE}\`.`,
        }, '', autoPublishPref())
        state.upload = { dest: u.dest, author: u.author, license: u.license }
        state.prs = null
        rerenderUpload()
        toast(`Đã tạo PR #${pr.number} – ảnh lên site sau khi kiểm tra xong${autoPublishPref() ? ' (tự đăng)' : ' và bạn bấm Đăng'}.`, 6000, 'ok')
    } catch (err) {
        u.busy = false
        rerenderUpload()
        toast(`Không tạo được PR: ${err.message}`, 6000, 'error')
    }
}

function rerenderUpload() {
    const card = $('#upload-card')
    if (card) card.outerHTML = uploadCardHtml()
}

/*==================== GIÁ & NGÀY KIỂM TRA (data/sights.json, data/places.json) ====================*/
/*
 * Bảng sửa nhanh cho đợt rà giá định kỳ: mọi điểm tham quan / quán ăn / quán nước của mọi điểm đến trên một trang –
 * giá, giờ mở cửa, tháng kiểm tra; lọc theo điểm đến, tên, độ cũ; đánh dấu "đã kiểm tra tháng này" từng dòng hoặc
 * cả loạt đang hiện. Nội dung khác (giới thiệu, hướng dẫn, ảnh…) vẫn sửa trong trang điểm đến.
 */
const PRICE_LIMIT = 150
const PRICE_KINDS = {
    sights: { label: 'Điểm tham quan & vé', what: 'Điểm tham quan' },
    eats: { label: 'Quán ăn', what: 'Quán ăn' },
    cafes: { label: 'Quán nước', what: 'Quán nước' },
}
const destNames = () => Object.fromEntries(state.data.destinations.destinations.map(d => [d.id, d.name]))

/* Mọi dòng của một loại: { path, dest, name, day, x } – path trỏ vào state.bundle */
function priceRows(b, kind) {
    const order = state.data.destinations.destinations.map(d => d.id)
    if (kind === 'sights') {
        return order.flatMap(dest => (b.sights[dest] || []).flatMap((day, i) => day.map((x, j) => ({ path: ['sights', dest, i, j], dest, day: i + 1, name: x.name[0], x }))))
    }
    return order.flatMap(dest => ((b.places[dest] || {})[kind] || []).map((x, j) => ({ path: ['places', dest, kind, j], dest, name: x.name, x })))
}

function priceFilter() {
    return state.priceF ||= { dest: '', q: '', age: '' }
}

function priceShown(kind) {
    const f = priceFilter()
    const q = f.q.trim().toLowerCase()
    return priceRows(state.bundle, kind).filter(r => (!f.dest || r.dest === f.dest)
        && (!q || r.name.toLowerCase().includes(q))
        && (!f.age || monthsAgo(r.x.updated) >= Number(f.age) || !YM_RE.test(r.x.updated || '')))
}

function priceFields(kind) {
    const f = priceFilter()
    const names = destNames()
    const all = priceRows(state.bundle, kind)
    const shown = priceShown(kind)
    const ages = all.map(r => monthsAgo(r.x.updated))
    const month = MONTH()
    const fmtAge = r => {
        const n = monthsAgo(r.x.updated)
        return n >= 12 ? `<span class="chip chip--warn">${n} tháng</span>` : n >= 6 ? `<span class="chip chip--muted">${n} tháng</span>` : ''
    }
    const bar = `<div class="toolbar price-bar">
            <select data-price-f="dest" aria-label="Điểm đến"><option value="">Mọi điểm đến (${all.length} dòng)</option>${state.data.destinations.destinations.map(d => `<option value="${esc(d.id)}"${f.dest === d.id ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select>
            <input type="search" data-price-f="q" value="${esc(f.q)}" placeholder="Tìm theo tên… (Enter)" aria-label="Tìm theo tên">
            <select data-price-f="age" aria-label="Độ cũ"><option value="">Mọi tháng kiểm tra</option>${[3, 6, 12].map(n => `<option value="${n}"${f.age === String(n) ? ' selected' : ''}>Từ ${n} tháng chưa kiểm tra (${ages.filter(a => a >= n).length})</option>`).join('')}</select>
        </div>
        <div class="price-bulk"><span class="muted small">Đang hiện ${Math.min(shown.length, PRICE_LIMIT)}${shown.length > PRICE_LIMIT ? ` / ${shown.length} dòng – chọn điểm đến hoặc tìm để thu hẹp` : ' dòng'}. Giá tính bằng đồng (0 = miễn phí); giá cao để trống nếu chỉ một giá.</span>
            ${shown.length && (f.dest || f.q.trim()) ? `<button type="button" class="btn btn--ghost btn--sm" data-price-bulk="${kind}">✓ Đánh dấu ${shown.length} dòng đang lọc là đã kiểm tra ${month.split('-').reverse().join('/')}</button>` : ''}</div>`
    if (!shown.length) return [{ type: 'html', html: `${bar}<p class="empty">Không có dòng nào khớp bộ lọc.</p>` }]
    const rows = shown.slice(0, PRICE_LIMIT).map(r => {
        const [lo, hi] = Array.isArray(r.x.price) ? r.x.price : [r.x.price, '']
        const p = [...r.path, 'price']
        return `<tr>
            <td class="price-t__dest">${esc(names[r.dest] || r.dest)}${r.day ? `<span class="muted small"> · ngày ${r.day}</span>` : ''}</td>
            <td class="price-t__name"><a href="#/edit/${esc(r.dest)}?tab=${kind === 'sights' ? 'sights' : 'places'}" title="Mở trang sửa điểm đến">${esc(r.name)}</a></td>
            <td><input type="number" ${attrs(p, 'price-lo')} value="${esc(lo)}" step="1000" min="0" aria-label="Giá ${esc(r.name)}"></td>
            <td><input type="number" ${attrs(p, 'price-hi')} value="${esc(hi)}" step="1000" min="0" aria-label="Giá cao ${esc(r.name)}"></td>
            ${kind === 'sights' ? `<td class="price-t__hours">${Array.isArray(r.x.hours)
                ? `<input type="text" ${attrs([...r.path, 'hours', 0], 'text')} value="${esc(r.x.hours[0])}" aria-label="Giờ mở cửa ${esc(r.name)}"><input type="text" ${attrs([...r.path, 'hours', 1], 'text')} value="${esc(r.x.hours[1])}" aria-label="Giờ mở cửa (tiếng Anh) ${esc(r.name)}" lang="en">`
                : `<input type="text" ${attrs([...r.path, 'hours'], 'text')} value="${esc(r.x.hours)}" aria-label="Giờ mở cửa ${esc(r.name)}">`}</td>` : ''}
            <td class="price-t__month"><input type="text" ${attrs([...r.path, 'updated'], 'text')} value="${esc(r.x.updated)}" placeholder="YYYY-MM" inputmode="numeric" aria-label="Tháng kiểm tra ${esc(r.name)}">${fmtAge(r)}</td>
            <td>${r.x.updated === month ? '<span class="chip chip--ok" title="Đã kiểm tra tháng này">✓</span>' : `<button type="button" class="btn btn--ghost btn--sm" data-price-check="${esc(JSON.stringify(r.path))}" title="Đặt tháng kiểm tra = tháng này">✓ Tháng này</button>`}</td>
        </tr>`
    }).join('')
    return [{ type: 'html', html: `${bar}<div class="table-wrap"><table class="price-t">
        <thead><tr><th>Điểm đến</th><th>Tên</th><th>Giá (thấp)</th><th>Giá cao</th>${kind === 'sights' ? '<th>Giờ mở cửa</th>' : ''}<th>Tháng kiểm tra</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>` }]
}

function validatePrices(w) {
    const e = []
    const names = destNames()
    Object.keys(PRICE_KINDS).forEach(kind => priceRows(w, kind).forEach(r => {
        const where = `${PRICE_KINDS[kind].what} – ${names[r.dest] || r.dest}: "${r.name}"`
        const pr = r.x.price
        if (kind === 'sights') {
            if (Array.isArray(pr) ? !(pr.every(n => Number.isInteger(n) && n >= 0) && pr[0] < pr[1]) : !(Number.isInteger(pr) && pr >= 0)) e.push(`${where}: giá là số đồng ≥ 0, hoặc giá thấp < giá cao`)
            const h = r.x.hours
            if (Array.isArray(h) ? !h.every(x => String(x || '').trim()) : !String(h || '').trim()) e.push(`${where}: thiếu giờ mở cửa${Array.isArray(h) ? ' (2 thứ tiếng)' : ''}`)
        } else if (!(Array.isArray(pr) && pr[0] > 0 && pr[0] < pr[1])) e.push(`${where}: cần giá thấp > 0 và giá cao lớn hơn`)
        if (!YM_RE.test(r.x.updated || '')) e.push(`${where}: tháng kiểm tra dạng YYYY-MM`)
    }))
    return e
}

function buildPricesFiles(w) {
    const out = {}
    const sights = `${JSON.stringify({ ...state.data.sights, sights: w.sights }, null, 2)}\n`
    const places = `${JSON.stringify({ ...state.data.places, places: w.places }, null, 2)}\n`
    if (sights !== state.texts.sights) out[FILES.sights] = sights
    if (places !== state.texts.places) out[FILES.places] = places
    return out
}

MODES.prices = {
    route: '/prices', label: 'Giá & ngày kiểm tra', firstTab: 'sights',
    desc: 'Rà giá vé, giá quán và giờ mở cửa của mọi điểm đến trên một bảng; đánh dấu tháng đã kiểm tra. Giới thiệu, hướng dẫn, ảnh… sửa trong trang điểm đến.',
    open: () => ({ sights: clone(state.data.sights.sights), places: clone(state.data.places.places) }),
    working: b => ({ sights: b.sights, places: b.places }),
    validate: validatePrices, files: buildPricesFiles,
    tabs: () => Object.fromEntries(Object.entries(PRICE_KINDS).map(([k, v]) => [k, { label: v.label, fields: () => priceFields(k) }])),
    errorTab: msg => (Object.entries(PRICE_KINDS).find(([, v]) => msg.startsWith(`${v.what} –`)) || ['sights'])[0],
    extraTab: '', datalist: () => '', view: '',
    pr: w => {
        const changes = Object.keys(PRICE_KINDS).map(kind => {
            const before = priceRows({ sights: state.data.sights.sights, places: state.data.places.places }, kind)
            const now = priceRows(w, kind)
            let price = 0
            let checked = 0
            now.forEach((r, i) => {
                const o = before[i] && before[i].x
                if (!o) return
                if (JSON.stringify(o.price) !== JSON.stringify(r.x.price) || JSON.stringify(o.hours) !== JSON.stringify(r.x.hours)) price++
                if (o.updated !== r.x.updated) checked++
            })
            return price || checked ? `${PRICE_KINDS[kind].what.toLowerCase()}: ${[price && `${price} đổi giá / giờ`, checked && `${checked} cập nhật tháng kiểm tra`].filter(Boolean).join(', ')}` : ''
        }).filter(Boolean)
        const what = changes.join('; ') || 'không đổi'
        return { title: `Giá & ngày kiểm tra: ${what}`.slice(0, 120), slug: 'gia-kiem-tra', summary: `Rà giá từ trang quản trị (\`data/sights.json\`, \`data/places.json\`): ${what}.` }
    },
}

/*==================== LỊCH SỬ THAY ĐỔI & KHÔI PHỤC ====================*/
/*
 * Nút "Lịch sử" trong trình sửa: các commit gần nhất trên main đã đổi file dữ liệu của mục đang sửa (GitHub API
 * commits?path=). Chọn một bản → so với bản đang sửa; "Khôi phục" chép bản cũ vào trình sửa (chưa lưu – vẫn qua
 * "Xem lại & tạo Pull Request" như mọi thay đổi khác).
 *   item: mục mỗi tab một bài (cẩm nang, tour, trekking) – khôi phục đúng bài đang mở, nhận theo mã
 *   whole: khôi phục cả file (lễ hội, trang tin cậy, giao diện & mùa)
 *   không có restore: chỉ xem lịch sử (điểm đến – dữ liệu trải trên nhiều file)
 */
const HISTORY = {
    guides: { key: 'guides', list: 'guides', id: 'slug', restore: 'item' },
    tours: { key: 'tours', list: 'tours', id: 'id', restore: 'item' },
    treks: { key: 'treks', list: 'treks', id: 'id', restore: 'item' },
    events: { key: 'events', restore: 'whole' },
    trust: { key: 'trust', restore: 'whole' },
    site: { key: 'site', restore: 'whole' },
    dest: { key: 'destinations' },
    prices: { key: 'sights' },
}
const historyCache = new Map() // `${path}@${sha}` → JSON đã parse

/* Bài đang mở (tab g3, u0, t5…) của loại mỗi tab một bài */
function historyItem() {
    const h = HISTORY[state.mode]
    const items = MODES[state.mode] && MODES[state.mode].items
    if (!h || h.restore !== 'item' || !items) return null
    const m = String(state.tab).match(new RegExp(`^${items.prefix}(\\d+)$`))
    if (!m) return null
    const w = MODES[state.mode].working(state.bundle)
    const item = w[h.list][Number(m[1])]
    return item ? { index: Number(m[1]), id: item[h.id], name: items.name(items.list(state.bundle)[Number(m[1])]) || item[h.id], item } : null
}

async function openHistory() {
    const h = HISTORY[state.mode]
    if (!h) return
    const path = FILES[h.key]
    const target = historyItem()
    const what = h.restore === 'item' ? (target ? `bài "${target.name}"` : null) : h.restore === 'whole' ? `toàn bộ ${MODES[state.mode].label.toLowerCase()}` : null
    openModal(`
        <div class="modal__head"><h2 id="modal-title">Lịch sử thay đổi</h2><button type="button" class="icon-btn" data-modal-close aria-label="Đóng">✕</button></div>
        <p class="muted small">Các lần sửa <code>${esc(path)}</code> trên nhánh main, mới nhất trước.${what ? ` Chọn một bản để so sánh và khôi phục ${esc(what)}.` : h.restore === 'item' ? ' Mở tab một bài để khôi phục riêng bài đó.' : ' Dữ liệu điểm đến nằm trên nhiều file – ở đây chỉ xem lịch sử, sửa lại bằng tay nếu cần.'}</p>
        <div id="history-body"><p class="muted"><span class="spin"></span> Đang tải lịch sử…</p></div>`, 'history')
    try {
        const commits = await gh(`/repos/${REPO}/commits?path=${encodeURIComponent(path)}&sha=${BASE_BRANCH}&per_page=20`)
        const box = $('#history-body')
        if (!box) return
        if (!commits.length) { box.innerHTML = '<p class="empty">Chưa có lịch sử.</p>'; return }
        box.innerHTML = `<ol class="history">${commits.map((c, i) => {
            const msg = String(c.commit.message || '').split('\n')[0]
            const who = c.author ? c.author.login : c.commit.author.name
            const when = c.commit.author.date
            return `<li class="history__item">
                <div class="history__main"><strong>${esc(msg)}</strong>
                    <span class="muted small">${esc(who)} · ${esc(new Date(when).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }))}${i === 0 ? ' · <span class="chip chip--ok">bản hiện tại trên site</span>' : ''} · <a href="${esc(c.html_url)}" target="_blank" rel="noopener">${esc(c.sha.slice(0, 7))} ↗</a></span></div>
                ${what && i > 0 ? `<button type="button" class="btn btn--ghost btn--sm" data-history-view="${esc(c.sha)}">So sánh</button>` : ''}
                <div class="history__diff" data-history-diff="${esc(c.sha)}" hidden></div></li>`
        }).join('')}</ol>
        ${what ? '<p class="muted small">"So sánh" cho biết khôi phục bản đó sẽ đổi gì so với bản bạn đang sửa (kể cả thay đổi chưa lưu).</p>' : ''}`
    } catch (err) {
        const box = $('#history-body')
        if (box) box.innerHTML = `<div class="errors">Không tải được lịch sử: ${esc(err.message)}</div>`
    }
}

async function historyVersion(sha) {
    const path = FILES[HISTORY[state.mode].key]
    const k = `${path}@${sha}`
    if (!historyCache.has(k)) historyCache.set(k, JSON.parse(await gh(`/repos/${REPO}/contents/${path}?ref=${sha}`, { raw: true })))
    return historyCache.get(k)
}

/* Dữ liệu (dạng file) sau khi khôi phục bản `old` */
function historyRestored(old) {
    const h = HISTORY[state.mode]
    if (h.restore === 'whole') return old
    const target = historyItem()
    const w = clone(MODES[state.mode].working(state.bundle))
    const prev = target && old[h.list].find(x => x[h.id] === target.id)
    if (!prev) return null
    w[h.list][target.index] = clone(prev)
    return w
}

async function viewHistory(btn) {
    const sha = btn.dataset.historyView
    const box = document.querySelector(`[data-history-diff="${CSS.escape(sha)}"]`)
    if (!box) return
    if (!box.hidden) { box.hidden = true; return }
    box.hidden = false
    box.innerHTML = '<p class="muted small"><span class="spin"></span> Đang tải bản này…</p>'
    try {
        const old = await historyVersion(sha)
        const restored = historyRestored(old)
        if (!restored) { box.innerHTML = '<p class="muted small">Bài này chưa có ở bản đó (bài được thêm sau).</p>'; return }
        const now = MODES[state.mode].working(state.bundle)
        const h = HISTORY[state.mode]
        const pick = v => (h.restore === 'item' ? v[h.list][historyItem().index] : v)
        const summary = changeSummaryHtml(FILES[h.key], JSON.stringify(pick(now)), JSON.stringify(pick(restored)))
        box.innerHTML = summary
            ? `${summary}<button type="button" class="btn btn--sm" data-history-restore="${esc(sha)}">Khôi phục bản này vào trình sửa</button>`
            : '<p class="muted small">Giống hệt bản đang sửa – không có gì để khôi phục.</p>'
    } catch (err) {
        box.innerHTML = `<div class="errors">Không tải được: ${esc(err.message)}</div>`
    }
}

async function restoreHistory(sha) {
    const h = HISTORY[state.mode]
    const restored = historyRestored(await historyVersion(sha))
    if (!restored) return
    /* Dựng lại dạng sửa từ dữ liệu khôi phục bằng chính hàm open() của loại dữ liệu */
    const saved = state.data[h.key]
    state.data[h.key] = restored
    let fresh
    try { fresh = MODES[state.mode].open() } finally { state.data[h.key] = saved }
    Object.keys(fresh).filter(k => k !== 'ctr').forEach(k => { state.bundle[k] = fresh[k] })
    closeModal()
    markDirty()
    renderEditor()
    toast(`Đã chép bản ${sha.slice(0, 7)} vào trình sửa – kiểm tra rồi bấm "Xem lại & tạo Pull Request" để đăng.`, 6000, 'ok')
}

/*==================== BẢN DỊCH HÀN / TRUNG / NHẬT (data/i18n/<lang>/<file>.json) ====================*/
/*
 * Cẩm nang, tour, trekking, lễ hội, trang tin cậy lưu chữ dạng cặp [vi, en]; bản ko / zh / ja nằm riêng trong
 * data/i18n/<lang>/<file>.json, khóa là NGUYÊN VĂN câu tiếng Việt. Sửa câu tiếng Việt → khóa cũ không còn khớp: câu đó
 * hiện tiếng Anh và trang ở ngôn ngữ ấy bị noindex đến khi dịch lại. Tab "Bản dịch Hàn · Trung · Nhật" cho sửa các bản
 * này, chỉ ra câu vừa đổi (kèm bản dịch cũ để dùng lại) và khi lưu thì bỏ khóa của câu đã sửa / đã xóa.
 */
const CTR_LANGS = ['ko', 'zh', 'ja']
const CTR_LANG_VI = { ko: 'tiếng Hàn', zh: 'tiếng Trung', ja: 'tiếng Nhật' }
const CTR_MODES = { guides: 'guides', tours: 'tours', treks: 'treks', events: 'events', trust: 'trust' }
const ctrKey = (lang, file) => `tr_${lang}_${file}`
const ctrFile = (lang, file) => `data/i18n/${lang}/${file}.json`
Object.values(CTR_MODES).forEach(file => CTR_LANGS.forEach(lang => {
    FILES[ctrKey(lang, file)] = ctrFile(lang, file)
    FILE_LABELS[ctrFile(lang, file)] = `Bản dịch ${CTR_LANG_VI[lang]} – ${FILE_LABELS[`data/${file}.json`] || file}`
}))

/* Mọi cặp [vi, en] kèm đường dẫn trong dữ liệu (giống pairsOf của tools/build.js) */
function pathPairs(value, path = [], out = []) {
    if (Array.isArray(value)) {
        if (value.length === 2 && value.every(x => typeof x === 'string')) out.push({ path, vi: value[0], en: value[1] })
        else value.forEach((v, i) => pathPairs(v, [...path, i], out))
    } else if (value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => pathPairs(v, [...path, k], out))
    return out
}

/* Mảng 2 chuỗi không phải chữ cần dịch: ngày, mã điểm đến, tên file ảnh, loại chỗ ở, tên điểm tham quan (dịch chung ở sights.json) */
const CTR_SKIP = new Set(['dates', 'lunarDates', 'where', 'near', 'images', 'stay', 'sights'])
const ctrTextPair = p => !CTR_SKIP.has([...p.path].reverse().find(k => typeof k === 'string'))
const ctrPlaceholders = text => [...String(text).matchAll(/\{[^{}]+\}/g)].map(m => m[0]).sort().join(',')

function ctrEnsure(b, file) {
    if (!b.ctr) b.ctr = {}
    CTR_LANGS.forEach(l => { if (!b.ctr[l]) b.ctr[l] = clone(state.data[ctrKey(l, file)] || {}) })
    return b.ctr
}

/* Trạng thái từng câu (không trùng) của dữ liệu đang sửa, theo từng ngôn ngữ */
function ctrRows(mode, w) {
    const file = CTR_MODES[mode]
    const maps = ctrEnsure(state.bundle, file)
    const oldAt = new Map(pathPairs(state.data[file]).map(p => [JSON.stringify(p.path), p.vi]))
    const seen = new Set()
    return pathPairs(w).filter(p => p.vi.trim() && ctrTextPair(p) && !seen.has(p.vi) && seen.add(p.vi)).map(p => {
        const old = oldAt.get(JSON.stringify(p.path))
        const status = {}
        const hint = {}
        CTR_LANGS.forEach(l => {
            const orig = state.data[ctrKey(l, file)] || {}
            if (String(maps[l][p.vi] || '').trim()) status[l] = 'done'
            else if (old && old !== p.vi && orig[old]) { status[l] = 'stale'; hint[l] = { old, text: orig[old] } }
            else status[l] = 'missing'
        })
        const group = typeof p.path[1] === 'number' ? p.path.slice(0, 2) : p.path.slice(0, 1)
        return { ...p, status, hint, group: JSON.stringify(group) }
    })
}

function ctrCounts(rows) {
    return Object.fromEntries(CTR_LANGS.map(l => [l, {
        missing: rows.filter(r => r.status[l] !== 'done').length,
        stale: rows.filter(r => r.status[l] === 'stale').length,
    }]))
}

function ctrLabel(mode) {
    const rows = ctrRows(mode, MODES[mode].working(state.bundle))
    const stale = Math.max(...CTR_LANGS.map(l => ctrCounts(rows)[l].stale))
    return `🌐 Bản dịch Hàn · Trung · Nhật${stale ? ` (${stale} cần dịch lại)` : ''}`
}

function ctrFields(mode) {
    const rows = ctrRows(mode, MODES[mode].working(state.bundle))
    const counts = ctrCounts(rows)
    const lang = CTR_LANGS.includes(state.ctrLang) ? state.ctrLang : 'ko'
    const todo = state.ctrTodo !== false
    const groups = [...rows.reduce((m, r) => (m.has(r.group) ? m : m.set(r.group, r.vi)), new Map()).entries()]
    const group = groups.some(([g]) => g === state.ctrGroup) ? state.ctrGroup : 'all'
    const shown = rows.filter(r => (group === 'all' || r.group === group) && (!todo || r.status[lang] !== 'done'))
    const cutText = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
    const bar = `<div class="toolbar ctr-bar">
            <div class="seg ctr-langs" role="group" aria-label="Ngôn ngữ">${CTR_LANGS.map(l => `<button type="button" data-ctr-lang="${l}" aria-pressed="${l === lang}">${esc(LANG_NAMES[l])}${counts[l].missing ? ` · <span class="ctr-miss">thiếu ${counts[l].missing}</span>` : ' ✓'}</button>`).join('')}</div>
            <select data-ctr-group aria-label="Lọc theo mục"><option value="all">Mọi mục (${groups.length})</option>${groups.map(([g, vi]) => `<option value="${esc(g)}"${g === group ? ' selected' : ''}>${esc(cutText(vi, 60))}</option>`).join('')}</select>
            <label class="checks"><input type="checkbox" data-ctr-todo${todo ? ' checked' : ''}> Chỉ câu chưa dịch / cần dịch lại</label>
        </div>
        <p class="muted small">Bản dịch gắn với <strong>nguyên văn</strong> câu tiếng Việt. Khi sửa câu tiếng Việt, bản dịch cũ không còn khớp: câu đó hiện tiếng Anh và trang ở ngôn ngữ ấy tạm không được Google index cho đến khi dịch lại. Để trống = dùng tiếng Anh. Câu đã sửa hoặc đã xóa được tự dọn khỏi file bản dịch khi lưu.</p>
        ${counts[lang].stale ? `<div class="notice notice--warn ctr-notice"><span><strong>${counts[lang].stale} câu tiếng Việt vừa sửa</strong> chưa có bản ${CTR_LANG_VI[lang]} mới – mỗi câu có sẵn bản dịch cũ để dùng lại rồi chỉnh.</span></div>` : ''}`
    if (!shown.length) return [{ type: 'html', html: `${bar}<p class="empty ctr-empty">${todo ? `✓ Mọi câu${group === 'all' ? '' : ' của mục này'} đã có bản ${CTR_LANG_VI[lang]}.` : 'Không có câu nào.'}</p>` }]
    let last = null
    const html = shown.map(r => {
        const head = r.group !== last && group === 'all' ? `<h3 class="ctr-group">${esc(cutText(groups.find(([g]) => g === r.group)[1], 90))}</h3>` : ''
        last = r.group
        const st = r.status[lang]
        const value = state.bundle.ctr[lang][r.vi] || ''
        const long = r.vi.length > 90
        const input = long
            ? `<textarea ${attrs(['ctr', lang, r.vi], 'text')} aria-label="${esc(`Bản dịch ${CTR_LANG_VI[lang]}: ${cutText(r.vi, 80)}`)}" rows="${Math.min(8, Math.ceil(r.vi.length / 90) + 1)}" lang="${lang}">${esc(value)}</textarea>`
            : `<input type="text" ${attrs(['ctr', lang, r.vi], 'text')} aria-label="${esc(`Bản dịch ${CTR_LANG_VI[lang]}: ${cutText(r.vi, 80)}`)}" value="${esc(value)}" lang="${lang}">`
        const hint = r.hint[lang]
        return `${head}<div class="field ctr-row ctr-row--${st}">
            <div class="field__src">🇻🇳 ${esc(r.vi)}</div>
            <div class="ctr-en">🇬🇧 ${esc(r.en) || '<em>(chưa có tiếng Anh)</em>'}</div>
            ${hint ? `<div class="ctr-stale"><span class="badge badge--warn">Cần dịch lại</span> Câu cũ: <q>${esc(cutText(hint.old, 160))}</q><br>Bản dịch cũ: <q lang="${lang}">${esc(hint.text)}</q>
                <button type="button" class="btn btn--ghost btn--sm" data-ctr-reuse="${esc(JSON.stringify([lang, r.vi, hint.text]))}">Dùng lại bản cũ để chỉnh</button></div>` : ''}
            ${input}</div>`
    }).join('')
    return [{ type: 'html', html: bar + html }]
}

function ctrValidate(mode, w) {
    if (!state.bundle || !state.bundle.ctr) return []
    const e = []
    ctrRows(mode, w).forEach(r => CTR_LANGS.forEach(l => {
        const v = String(state.bundle.ctr[l][r.vi] || '').trim()
        if (v && ctrPlaceholders(v) !== ctrPlaceholders(r.vi)) e.push(`Bản dịch ${CTR_LANG_VI[l]}: "${r.vi.slice(0, 50)}" phải giữ nguyên các biến {…} (${ctrPlaceholders(r.vi) || 'không có biến'})`)
    }))
    return e
}

/* File bản dịch sẽ ghi: giữ thứ tự khóa cũ, thêm khóa mới cuối file; bỏ ô trống, khóa của câu đã sửa / đã xóa */
function ctrFinalMaps(mode, w) {
    const file = CTR_MODES[mode]
    const maps = ctrEnsure(state.bundle, file)
    const now = new Set(pathPairs(w).map(p => p.vi))
    const before = new Set(pathPairs(state.data[file]).map(p => p.vi))
    return Object.fromEntries(CTR_LANGS.map(l => {
        const orig = state.data[ctrKey(l, file)] || {}
        const out = {}
        Object.entries(maps[l]).forEach(([k, v]) => {
            if (typeof v !== 'string' || !v.trim()) return
            if (!now.has(k) && (before.has(k) || !(k in orig))) return
            out[k] = v === orig[k] ? v : v.trim()
        })
        return [l, out]
    }))
}

function ctrFiles(mode, w) {
    const file = CTR_MODES[mode]
    const maps = ctrFinalMaps(mode, w)
    const out = {}
    CTR_LANGS.forEach(l => {
        const text = `${JSON.stringify(maps[l], null, 4)}\n`
        if (text !== state.texts[ctrKey(l, file)]) out[ctrFile(l, file)] = text
    })
    return out
}

function ctrPrNote(mode, w) {
    const file = CTR_MODES[mode]
    const maps = ctrFinalMaps(mode, w)
    const rows = ctrRows(mode, w)
    const parts = CTR_LANGS.map(l => {
        const orig = state.data[ctrKey(l, file)] || {}
        const changed = Object.keys(maps[l]).filter(k => maps[l][k] !== orig[k]).length
        const removed = Object.keys(orig).filter(k => !(k in maps[l])).length
        const missing = rows.filter(r => !maps[l][r.vi]).length
        return changed || removed || missing ? `${CTR_LANG_VI[l]}: ${[changed && `${changed} câu dịch mới / sửa`, removed && `bỏ ${removed} câu cũ`, missing && `còn ${missing} câu chưa dịch`].filter(Boolean).join(', ')}` : ''
    }).filter(Boolean)
    return parts.length ? `**Bản dịch Hàn / Trung / Nhật** – ${parts.join(' · ')}.` : ''
}

/* Tổng quan: số câu chưa có bản dịch ko / zh / ja (ngôn ngữ thiếu nhiều nhất) ở từng loại dữ liệu */
function ctrMissingCount(mode) {
    const file = CTR_MODES[mode]
    const seen = new Set()
    const rows = pathPairs(state.data[file]).filter(p => p.vi.trim() && ctrTextPair(p) && !seen.has(p.vi) && seen.add(p.vi))
    return Math.max(...CTR_LANGS.map(l => rows.filter(r => !String((state.data[ctrKey(l, file)] || {})[r.vi] || '').trim()).length))
}

function ctrDashboardLinks() {
    const miss = Object.keys(CTR_MODES).map(m => [m, ctrMissingCount(m)]).filter(([, n]) => n)
    if (!miss.length) return '<a href="#/guides?tab=ctr" title="Cẩm nang, tour, trekking, lễ hội, trang tin cậy"><strong>✓</strong> Bản dịch Hàn · Trung · Nhật đủ</a>'
    return miss.map(([m, n]) => `<a href="#${MODES[m].route}?tab=ctr"><strong>${n}</strong> câu ${esc(MODES[m].label.toLowerCase())} chưa dịch Hàn / Trung / Nhật</a>`).join('')
}

/* Ghi chú trong hộp "Xem lại thay đổi": câu vừa sửa chưa dịch lại */
function ctrReviewNote() {
    if (!CTR_MODES[state.mode] || !state.bundle) return ''
    const counts = ctrCounts(ctrRows(state.mode, MODES[state.mode].working(state.bundle)))
    const stale = CTR_LANGS.filter(l => counts[l].stale)
    if (!stale.length) return ''
    return `<div class="notice notice--warn"><span><strong>Câu tiếng Việt đã sửa chưa có bản dịch mới:</strong> ${stale.map(l => `${CTR_LANG_VI[l]} ${counts[l].stale} câu`).join(', ')}. Vẫn lưu được – các câu đó tạm hiện tiếng Anh và trang ở ngôn ngữ ấy chưa được index.</span>
        <button type="button" class="btn btn--sm" data-ctr-goto>Dịch ngay</button></div>`
}

/* Gắn tab bản dịch vào từng loại dữ liệu */
Object.keys(CTR_MODES).forEach(mode => {
    const m = MODES[mode]
    const { open, tabs, validate: check, files, errorTab: tabOf, pr } = m
    m.open = () => { const b = open(); b.ctr = Object.fromEntries(CTR_LANGS.map(l => [l, clone(state.data[ctrKey(l, CTR_MODES[mode])] || {})])); return b }
    m.tabs = () => ({ ...tabs(), ctr: { label: ctrLabel(mode), fields: () => ctrFields(mode) } })
    m.validate = w => [...check(w), ...ctrValidate(mode, w)]
    m.errorTab = msg => (CTR_LANGS.some(l => msg.startsWith(`Bản dịch ${CTR_LANG_VI[l]}`)) ? 'ctr' : tabOf(msg))
    m.files = w => ({ ...files(w), ...ctrFiles(mode, w) })
    m.pr = w => {
        const r = pr(w)
        const note = ctrPrNote(mode, w)
        const trOnly = !Object.keys(files(w)).length && Object.keys(ctrFiles(mode, w)).length
        if (trOnly) {
            const langs = CTR_LANGS.filter(l => ctrFile(l, CTR_MODES[mode]) in ctrFiles(mode, w)).map(l => CTR_LANG_VI[l])
            r.title = `${m.label}: cập nhật bản dịch ${langs.join(', ')}`.slice(0, 120)
            r.summary = `Cập nhật bản dịch ${langs.join(', ')} của ${m.label.toLowerCase()} từ trang quản trị.`
        }
        if (note) r.summary += `\n\n${note}`
        return r
    }
})

const itemName = x => {
    if (!x || typeof x !== 'object') return ''
    const n = x.name ?? x.title ?? x.label
    const v = Array.isArray(n) ? n[0] : n && typeof n === 'object' ? n.vi || Object.values(n)[0] : n
    return String(v || x.id || '').trim()
}
const showVal = v => {
    if (v === undefined || v === null || v === '') return '(trống)'
    if (Array.isArray(v)) return v.every(x => x === null || typeof x !== 'object') ? (v.length ? v.join(', ') : '(trống)') : `${v.length} mục`
    if (typeof v === 'object') return itemName(v) || '{…}'
    if (typeof v === 'boolean') return v ? 'có' : 'không'
    return String(v)
}
const cut = (t, n = 90) => (t.length > n ? `${t.slice(0, n - 1)}…` : t)
function changeSummary(oldText, newText) {
    let a, b
    try { a = oldText ? JSON.parse(oldText) : {}; b = JSON.parse(newText) } catch { return null }
    const out = []
    const same = (x, y) => JSON.stringify(x) === JSON.stringify(y)
    const label = k => (typeof k === 'number' ? `#${k + 1}` : KEY_LABELS[k] || k)
    const walk = (x, y, where) => {
        if (same(x, y)) return
        /* Danh sách mục có mã (id): ghép theo mã – thêm / xóa / sửa từng mục */
        if (Array.isArray(x) && Array.isArray(y) && [...x, ...y].length && [...x, ...y].every(v => v && typeof v === 'object' && 'id' in v)) {
            const ids = new Map(x.map(v => [v.id, v]))
            const newIds = new Set(y.map(v => v.id))
            y.forEach(v => { if (!ids.has(v.id)) out.push({ kind: 'add', where, what: itemName(v) || v.id }) })
            x.forEach(v => { if (!newIds.has(v.id)) out.push({ kind: 'del', where, what: itemName(v) || v.id }) })
            y.forEach(v => { if (ids.has(v.id)) walk(ids.get(v.id), v, [...where, itemName(v) || v.id]) })
            if (x.filter(v => newIds.has(v.id)).map(v => v.id).join() !== y.filter(v => ids.has(v.id)).map(v => v.id).join()) out.push({ kind: 'order', where })
            return
        }
        const plain = v => v && typeof v === 'object' && !Array.isArray(v)
        if (plain(x) && plain(y)) {
            /* Gốc file: bỏ tên danh sách (vd. "destinations") – tên mục đã đủ rõ */
            new Set([...Object.keys(x), ...Object.keys(y)]).forEach(k => walk(x[k], y[k], [...where, !where.length && Array.isArray(y[k] ?? x[k]) && k !== 'seasons' ? '' : label(k)]))
            return
        }
        if (Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.some(v => v && typeof v === 'object')) {
            x.forEach((v, i) => walk(v, y[i], [...where, itemName(y[i]) || label(i)]))
            return
        }
        /* Cặp ngôn ngữ [vi, en]: gọi rõ bản nào đổi */
        if (Array.isArray(x) && Array.isArray(y) && x.length === 2 && y.length === 2 && [...x, ...y].every(v => typeof v === 'string')) {
            ['Tiếng Việt', 'English'].forEach((l, i) => { if (x[i] !== y[i]) out.push({ kind: 'set', where: [...where, l], from: showVal(x[i]), to: showVal(y[i]) }) })
            return
        }
        out.push({ kind: x === undefined ? 'new' : y === undefined ? 'unset' : 'set', where, from: showVal(x), to: showVal(y) })
    }
    walk(a, b, [])
    return out
}
function changeSummaryHtml(file, oldText, newText) {
    const list = changeSummary(oldText, newText)
    if (!list || !list.length) return ''
    const MAX = 30
    const where = w => esc(w.filter(Boolean).join(' › ')) || 'Chung'
    list.forEach(c => { c.where = c.where.filter(Boolean) })
    const row = c => `<li class="changes__item changes__item--${c.kind}">${
        c.kind === 'add' ? `<strong>＋ Thêm</strong> ${esc(c.what)}${c.where.length ? ` <span class="muted">vào ${where(c.where)}</span>` : ''}`
        : c.kind === 'del' ? `<strong>− Xóa</strong> ${esc(c.what)}${c.where.length ? ` <span class="muted">khỏi ${where(c.where)}</span>` : ''}`
        : c.kind === 'order' ? `<strong>⇅ Đổi thứ tự</strong> ${where(c.where)}`
        : `<span class="changes__where">${where(c.where)}</span> <span class="changes__from">${esc(cut(c.from))}</span> → <span class="changes__to">${esc(cut(c.to))}</span>`}</li>`
    return `<div class="changes"><h3>${esc(FILE_LABELS[file] || file)} <span class="muted small">· ${list.length} thay đổi</span></h3>
        <ul>${list.slice(0, MAX).map(row).join('')}${list.length > MAX ? `<li class="muted small">… và ${list.length - MAX} thay đổi khác – xem chi tiết kỹ thuật bên dưới.</li>` : ''}</ul></div>`
}

function openReview() {
    if (!state.bundle) return
    state.showErrors = true
    state.errors = computeErrors()
    if (state.errors.length) {
        const by = errorsByTab(state.errors)
        const first = Object.keys(currentTabs()).find(t => by[t])
        if (first) state.tab = first
        renderEditor()
        window.scrollTo(0, 0)
        toast(`Còn ${state.errors.length} mục cần điền / sửa – xem các tab có số đỏ.`, 5000, 'error')
        return
    }
    const w = workingCopy()
    const changed = MODES[state.mode] ? MODES[state.mode].files(w) : buildFiles(w)
    const files = Object.keys(changed)
    if (!files.length) {
        toast('Không có thay đổi nào so với dữ liệu hiện tại.', 4000)
        return
    }
    const texts = Object.fromEntries(Object.entries({ ...FILES, ...TEXT_FILES }).map(([k, f]) => [f, state.texts[k]]))
    const diffs = files.map(f => ({ f, ...lineDiff(texts[f], changed[f]) }))
    const total = diffs.reduce((n, x) => [n[0] + x.added, n[1] + x.removed], [0, 0])
    const MAX = 400
    openModal(`
        <div class="modal__head"><h2 id="modal-title">Xem lại thay đổi</h2><button type="button" class="icon-btn" data-modal-close aria-label="Đóng">✕</button></div>
        <p class="muted">${files.length} file · <span class="text-ok">+${total[0]}</span> <span class="text-bad">−${total[1]}</span> dòng. Pull Request sẽ được build và kiểm tra tự động trước khi đăng.</p>
        ${(summary => summary ? `<div class="changes-box">${summary}</div>` : '')(diffs.filter(x => x.f.endsWith('.json')).map(x => changeSummaryHtml(x.f, texts[x.f], changed[x.f])).join(''))}
        ${ctrReviewNote()}
        <details class="diffs-raw"${diffs.some(x => x.f.endsWith('.json')) ? '' : ' open'}><summary>Chi tiết kỹ thuật (từng dòng JSON)</summary>
        <div class="diffs">${diffs.map(x => `<details open class="diff">
            <summary><code>${esc(x.f)}</code><span><span class="text-ok">+${x.added}</span> <span class="text-bad">−${x.removed}</span></span></summary>
            <pre>${x.lines.slice(0, MAX).map(([t, l]) => `<span class="diff__l diff__l--${t === '+' ? 'add' : t === '-' ? 'del' : t === '…' ? 'gap' : 'ctx'}">${t === '…' ? `⋯ ${esc(l)}` : `${t} ${esc(l)}`}</span>`).join('')}${x.lines.length > MAX ? `<span class="diff__l diff__l--gap">⋯ còn ${x.lines.length - MAX} dòng – xem đầy đủ trên GitHub sau khi tạo PR</span>` : ''}</pre></details>`).join('')}</div></details>
        <div class="field"><label for="save-note">Ghi chú cho người duyệt (tùy chọn)</label><textarea id="save-note" rows="2" placeholder="vd. Cập nhật giá vé theo bảng giá mới tháng 10"></textarea></div>
        <label class="checks auto-publish"><input type="checkbox" id="save-auto"${autoPublishPref() ? ' checked' : ''}> <span><strong>Tự đăng lên site khi kiểm tra xong</strong><br><span class="muted small">Build và test xanh → tự gộp vào main, không cần quay lại bấm Đăng. Lỗi thì PR giữ nguyên và hiện lý do.</span></span></label>
        <div class="modal__foot"><button type="button" class="btn btn--ghost" data-modal-close>Quay lại sửa</button><button type="button" class="btn" id="confirm-save">Tạo Pull Request</button></div>`)
}

async function confirmSave(btn) {
    const mode = MODES[state.mode]
    const working = workingCopy()
    btn.disabled = true
    btn.innerHTML = '<span class="spin"></span> Đang tạo Pull Request…'
    try {
        const note = $('#save-note').value.trim()
        const auto = $('#save-auto').checked
        try { localStorage.setItem(AUTO_KEY, auto ? '1' : '0') } catch { /* bỏ qua */ }
        const pr = mode
            ? await createPullRequest(mode.files(working), mode.pr(working), note, auto)
            : await saveAsPullRequest(working, note, auto)
        pr.auto = auto
        clearDraft()
        closeModal()
        Object.assign(state, { dirty: false, bundle: null, mode: null, id: null, showErrors: false, draft: null, baseSha: null, prs: null })
        renderDone(pr)
        toast(`Đã tạo PR #${pr.number}.`, 4000, 'ok')
    } catch (err) {
        btn.disabled = false
        btn.textContent = 'Tạo Pull Request'
        toast(err.status === 403 ? 'Token thiếu quyền (cần Contents + Pull requests: Read and write).' : err.message, 8000, 'error')
    }
}

/*---------- Tìm ảnh trên Wikimedia Commons (gọi thẳng API từ trình duyệt, origin=*) ----------*/
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php'
const MIN_WIDTH = 1200
const FREE_LICENSE = /^(CC BY(-SA)?( \d\.\d)?|CC0|Public domain|PD.*)$/i
const stripHtml = html => String(html || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()

async function commonsSearch(query, offset = 0) {
    const params = new URLSearchParams({
        action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: `${query} filetype:bitmap`,
        gsrnamespace: '6', gsrlimit: '40', gsroffset: String(offset), prop: 'imageinfo',
        iiprop: 'size|url|extmetadata', iiurlwidth: '360', iiextmetadatafilter: 'LicenseShortName|ImageDescription|Artist',
    })
    const res = await fetch(`${COMMONS_API}?${params}`)
    if (!res.ok) throw new Error(`Wikimedia Commons trả lỗi ${res.status}`)
    const data = await res.json()
    const items = Object.values(data.query?.pages || {}).sort((a, b) => a.index - b.index).map(p => {
        const info = p.imageinfo?.[0] || {}
        const meta = info.extmetadata || {}
        const license = stripHtml(meta.LicenseShortName?.value)
        return {
            file: p.title.replace(/^File:/, ''), width: info.width, height: info.height, thumb: info.thumburl, license,
            artist: stripHtml(meta.Artist?.value).slice(0, 60), desc: stripHtml(meta.ImageDescription?.value).slice(0, 120),
            ok: info.width >= MIN_WIDTH && FREE_LICENSE.test(license),
        }
    })
    return { items, next: data.continue?.gsroffset }
}

function imgCard(x) {
    const s = state.imgSearch
    return `<figure class="img-card${x.ok ? '' : ' img-card--warn'}">
        <img src="${esc(x.thumb)}" alt="" loading="lazy">
        <figcaption>
            <strong title="${esc(x.file)}">${esc(x.file)}</strong>
            <small>${x.width}×${x.height}px · ${esc(x.license || 'không rõ giấy phép')}${x.artist ? ` · ${esc(x.artist)}` : ''}</small>
            ${x.desc ? `<small class="muted">${esc(x.desc)}</small>` : ''}
            ${x.ok ? '' : `<small class="text-bad">${x.width < MIN_WIDTH ? 'Ảnh nhỏ hơn 1200px' : 'Giấy phép không tự do'} – không nên dùng</small>`}
        </figcaption>
        <div class="img-card__actions">
            <button type="button" class="btn btn--sm" data-img-pick="${esc(x.file)}">Chọn</button>
            ${s.multi ? `<button type="button" class="btn btn--ghost btn--sm" data-img-add="${esc(x.file)}" title="Thêm làm ảnh dự phòng">+ Dự phòng</button>` : ''}
            <a class="btn btn--ghost btn--sm" href="${commonsPage(x.file)}" target="_blank" rel="noopener">↗</a>
        </div>
    </figure>`
}

function renderImgResults() {
    const s = state.imgSearch
    const shown = s.items.filter(x => !s.onlyGood || x.ok)
    $('#img-results').innerHTML = s.loading && !s.items.length ? '<p class="loading"><span class="spin"></span> Đang tìm…</p>'
        : s.error ? `<p class="errors">${esc(s.error)}</p>`
            : shown.length ? shown.map(imgCard).join('') : '<p class="empty">Không có ảnh phù hợp – thử từ khóa tiếng Anh hoặc tên không dấu.</p>'
    $('#img-more').hidden = !s.next || s.loading
    $('#img-count').textContent = s.items.length ? `${shown.length} ảnh phù hợp / ${s.items.length} kết quả` : ''
}

async function runImgSearch(more = false) {
    const s = state.imgSearch
    if (!s.query.trim()) return
    s.loading = true
    s.error = ''
    if (!more) { s.items = []; s.next = 0 }
    renderImgResults()
    try {
        const { items, next } = await commonsSearch(s.query, more ? s.next : 0)
        s.items.push(...items)
        s.next = next
    } catch (err) {
        s.error = `Không tìm được: ${err.message}`
    }
    s.loading = false
    renderImgResults()
}

function openImgSearch(path, multi, query) {
    state.imgSearch = { path, multi, query, items: [], next: 0, onlyGood: true, loading: false, error: '' }
    openModal(`
        <div class="modal__head"><h2 id="modal-title">Tìm ảnh trên Wikimedia Commons</h2><button type="button" class="icon-btn" data-modal-close aria-label="Đóng">✕</button></div>
        <form class="img-search" id="img-search-form">
            <input type="search" id="img-q" value="${esc(query)}" placeholder="vd. Hoi An lantern, Bánh xèo" aria-label="Từ khóa">
            <button type="submit" class="btn">Tìm</button>
        </form>
        <div class="img-search__opts">
            <label class="checks"><input type="checkbox" id="img-good" checked> Chỉ ảnh ≥ 1200px, giấy phép tự do (CC BY / CC BY-SA / CC0)</label>
            <span class="muted small" id="img-count"></span>
        </div>
        <p class="muted small">Chọn ảnh đúng nội dung (đúng món, đúng địa điểm). Sau khi đăng, ảnh được tự tải về site và ghi nguồn tác giả.</p>
        <div class="img-grid" id="img-results"></div>
        <p class="center"><button type="button" class="btn btn--ghost" id="img-more" hidden>Xem thêm kết quả</button></p>`)
    $('#img-search-form').addEventListener('submit', e => {
        e.preventDefault()
        state.imgSearch.query = $('#img-q').value
        runImgSearch()
    })
    $('#img-good').addEventListener('change', e => { state.imgSearch.onlyGood = e.target.checked; renderImgResults() })
    $('#img-more').addEventListener('click', () => runImgSearch(true))
    runImgSearch()
}

/* Chọn ảnh: ô một ảnh → thay; ô nhiều ảnh → đưa lên đầu (hoặc thêm cuối làm dự phòng) */
function pickImage(file, asFallback) {
    const { path, multi } = state.imgSearch
    if (multi) {
        const cur = get(state.bundle, path)
        const list = (Array.isArray(cur) ? cur : String(cur || '').split('|')).map(x => x.trim()).filter(x => x && x !== file)
        set(state.bundle, path, (asFallback ? [...list, file] : [file, ...list]).join(' | '))
    } else set(state.bundle, path, file)
    markDirty()
    closeModal()
    rerenderTab()
    toast(asFallback ? 'Đã thêm ảnh dự phòng.' : 'Đã chọn ảnh.', 2500, 'ok')
}

/*---------- Xem trước trang điểm đến (destination.html dựng trang từ bản nháp – assets/js/preview.js) ----------*/
function openPreview() {
    const w = workingCopy()
    if (!ID_RE.test(w.dest.id) || !w.dest.name) {
        toast('Nhập mã và tên điểm đến (tab Thông tin chung) trước khi xem trước.', 4000, 'error')
        return
    }
    try {
        localStorage.setItem('vt-admin-preview', JSON.stringify({ dest: w.dest, plan: w.plan, place: w.place, sights: w.sights }))
    } catch {
        toast('Trình duyệt chặn lưu dữ liệu tạm – không xem trước được.', 5000, 'error')
        return
    }
    const url = `../destination.html?id=${encodeURIComponent(w.dest.id)}&preview=1`
    openModal(`
        <div class="modal__head"><h2 id="modal-title">Xem trước: ${esc(w.dest.name)}</h2>
            <div class="preview-tools">
                <div class="seg" role="group" aria-label="Kích thước"><button type="button" data-device="desktop" aria-pressed="true">Máy tính</button><button type="button" data-device="phone" aria-pressed="false">Điện thoại</button></div>
                <a class="btn btn--ghost btn--sm" href="${url}" target="_blank" rel="noopener">Mở tab mới ↗</a>
                <button type="button" class="icon-btn" data-modal-close aria-label="Đóng">✕</button>
            </div>
        </div>
        <p class="muted small">Trang dựng từ dữ liệu đang sửa (tiếng Việt). Ảnh mới hiện từ Wikimedia Commons cho tới khi được tải về site sau khi đăng.${state.errors.length ? ` Còn ${state.errors.length} mục cần điền – phần thiếu có thể hiện trống.` : ''}</p>
        <div class="preview-frame" id="preview-frame"><iframe src="${url}" title="Xem trước trang điểm đến"></iframe></div>`, 'wide')
}

/*---------- Xem trước trang chủ với giao diện & mùa đang sửa (themeScript / homeSeasonScript trong tools/build.js đọc ?preview=site) ----------*/
const PREVIEW_SITE_KEY = 'vt-admin-preview-site'
const sloganHtml = text => esc(String(text || '').trim()).replace(/\*([^*]+)\*/g, '<b>$1</b>').replace(/\s*\n\s*/g, ' <br> ')
const heroImg = (files, alt) => {
    const file = files[0]
    return { wiki: files.join('|'), src: LOCAL[file] ? LOCAL[file].lg : `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=1920`, srcset: '', sizes: '100vw', alt }
}

/* data/site.json (bản nháp) → dữ liệu xem trước tiếng Việt, cùng dạng với script build ghi vào trang */
function previewSiteData(site) {
    const vi = map => (map && map.vi) || ''
    const H = {}
    site.seasons.forEach(sea => {
        const hero = sea.hero || {}
        const o = {}
        if (hero.subtitle) o.sub = esc(vi(hero.subtitle))
        if (hero.title) o.title = sloganHtml(vi(hero.title))
        if (hero.image) o.img = heroImg(hero.image, vi(hero.alt || site.hero.alt))
        if (hero.overlayOpacity != null) o.ov = hero.overlayOpacity
        if (hero.textColor) o.tc = hero.textColor
        if (sea.banner) {
            const link = sea.banner.link || ''
            o.promo = { text: vi(sea.banner.text), href: link, ext: link.startsWith('https://') }
            if (sea.banner.textAfter) o.promo.after = vi(sea.banner.textAfter)
            const cd = sea.banner.countdown
            if (cd) {
                o.promo.cd = { dates: cd.event ? (site.eventDates || {})[cd.event] || [] : [cd.date], ...(cd.label ? { label: vi(cd.label) } : {}) }
                if (cd.maxDays) o.promo.max = cd.maxDays
            }
        }
        if (sea.decor) o.decor = sea.decor
        if (sea.featured) Object.assign(o, { featured: sea.featured, ft: sloganHtml(vi(sea.featuredTitle)) })
        if (sea.featuredTours) o.tours = sea.featuredTours
        H[sea.id] = o
    })
    return {
        s: site.seasons.map(sea => ({ i: sea.id, f: sea.from, t: sea.to, ...(sea.enabled ? {} : { x: 1 }), ...(sea.theme ? { h: sea.theme.hue, a: sea.theme.accentHue } : {}) })),
        d: { h: site.theme.hue, a: site.theme.accentHue },
        o: site.seasonOverride ? { i: site.seasonOverride.id, u: site.seasonOverride.until } : null,
        home: { sub: esc(vi(site.hero.subtitle)), title: sloganHtml(vi(site.hero.title)), img: site.hero.image.length ? heroImg(site.hero.image, vi(site.hero.alt)) : null, ft: sloganHtml(vi(site.featuredTitle)), featured: site.featured },
        H,
    }
}

function openSitePreview() {
    const site = workingCopy()
    try {
        localStorage.setItem(PREVIEW_SITE_KEY, JSON.stringify(previewSiteData(site)))
    } catch {
        toast('Trình duyệt chặn lưu dữ liệu tạm – không xem trước được.', 5000, 'error')
        return
    }
    const live = liveSeason(site.seasons, site.seasonOverride)
    const active = live && site.seasons[live.index]
    const url = season => `../index.html?preview=site${season ? `&season=${encodeURIComponent(season)}` : ''}`
    openModal(`
        <div class="modal__head"><h2 id="modal-title">Xem trước trang chủ</h2>
            <div class="preview-tools">
                <select id="preview-season" aria-label="Mùa xem trước">
                    <option value="">Hôm nay (${active ? esc(active.name) : 'giao diện mặc định'})</option>
                    <option value="none">Giao diện mặc định (không mùa)</option>
                    ${site.seasons.map(sea => `<option value="${esc(sea.id)}">Mùa: ${esc(sea.name)}${sea.enabled ? '' : ' (đang tắt)'}</option>`).join('')}
                </select>
                <div class="seg" role="group" aria-label="Kích thước"><button type="button" data-device="desktop" aria-pressed="true">Máy tính</button><button type="button" data-device="phone" aria-pressed="false">Điện thoại</button></div>
                <a class="btn btn--ghost btn--sm" id="preview-open" href="${url('')}" target="_blank" rel="noopener">Mở tab mới ↗</a>
                <button type="button" class="icon-btn" data-modal-close aria-label="Đóng">✕</button>
            </div>
        </div>
        <p class="muted small">Trang chủ tiếng Việt dựng từ bản đang sửa: màu, slogan, ảnh bìa, thông báo, đếm ngược và điểm đến nổi bật. Chọn một mùa để xem trước mùa đó dù chưa tới ngày. Ảnh mới hiện từ Wikimedia Commons cho tới khi được tải về site.</p>
        <div class="preview-frame" id="preview-frame"><iframe src="${url('')}" title="Xem trước trang chủ"></iframe></div>`, 'wide')
    $('#preview-season').addEventListener('change', e => {
        $('#preview-frame iframe').src = url(e.target.value)
        $('#preview-open').href = url(e.target.value)
    })
}

/*---------- Điều hướng ----------*/
function openEditor(mode, id, isNew) {
    Object.assign(state, { mode, id, isNew, dirty: false, errors: [], showErrors: false, open: new Map(), draftSavedAt: null, tabQuery: '', quick: {} })
    state.tab = MODES[mode] ? MODES[mode].firstTab : 'info'
    state.bundle = MODES[mode] ? MODES[mode].open() : isNew ? newBundle() : loadBundle(id)
    const draft = state.bundle && readDraft()
    state.draft = draft && JSON.stringify(draft.bundle) !== JSON.stringify(state.bundle) ? draft : null
}

function render() {
    clearTimeout(refreshPrs.timer)
    if (!state.token) return renderLogin()
    if (!state.baseSha) {
        renderShell([['Đang tải…']])
        $('#app').innerHTML = '<div class="loading"><span class="spin"></span> Đang tải dữ liệu từ GitHub…</div>'
        return loadData().then(render).catch(err => {
            if (err.status === 401) return logout('Token đã hết hạn hoặc bị thu hồi – tạo token mới trên GitHub rồi đăng nhập lại.')
            $('#app').innerHTML = `<div class="errors">Không tải được dữ liệu: ${esc(err.message)}</div>`
        })
    }
    const r = route()
    const path = r.split('?')[0]
    const edit = path.match(/^\/edit\/([a-z0-9-]+)$/)
    const modeKey = Object.keys(MODES).find(k => MODES[k].route === path)
    /* #/guides?tab=ctr, #/edit/hoi-an?tab=sights: mở thẳng một tab (liên kết từ Tổng quan) */
    const tabParam = new URLSearchParams(r.split('?')[1] || '').get('tab')
    if (modeKey) {
        if (state.mode !== modeKey || !state.bundle) openEditor(modeKey, null, false)
        const jump = state.jump
        state.jump = null
        if (jump && jump.tab) state.tab = jump.tab
        if (jump && jump.priceF) state.priceF = { ...jump.priceF }
        else if (tabParam && currentTabs()[tabParam]) state.tab = tabParam
        renderEditor()
        if (jump && jump.q) {
            const tools = document.querySelector('.list-tools')
            if (tools) { (state.quick ||= {})[tools.dataset.listTools] = { q: jump.q }; applyQuickFilters() }
        }
        if (jump) window.scrollTo(0, 0)
        return
    }
    if (path === '/new' || edit) {
        const id = edit ? edit[1] : null
        if (state.mode !== 'dest' || state.id !== id || !state.bundle || state.isNew !== !edit) openEditor('dest', id, !edit)
        if (!state.bundle) {
            renderShell([['Tổng quan', '#/'], ['Điểm đến', '#/dest'], ['Không tìm thấy']])
            $('#app').innerHTML = `<div class="errors">Không có điểm đến "${esc(id)}".</div><p><a href="#/dest">← Danh sách</a></p>`
            return
        }
        if (tabParam && TABS[tabParam]) state.tab = tabParam
        return renderEditor()
    }
    Object.assign(state, { bundle: null, mode: null, id: null })
    if (path === '/dest') return renderList()
    if (path === '/prs') return renderPrsPage()
    if (path === '/photos') return renderPhotosPage()
    return renderDashboard()
}

/*---------- Tìm nhanh (Ctrl + K): nhảy thẳng tới điểm đến, tour, cung, cẩm nang, lễ hội, mùa hay mục quản trị ----------*/
function jumpItems() {
    const d = state.data
    if (!d.destinations) return NAV.map(([href, label]) => ({ kind: 'Mục', label, href: `#${href}` }))
    /* Đang sửa mục nào thì lấy danh sách đang sửa (thứ tự tab khớp cả khi vừa thêm / xóa) */
    const live = (mode, list) => (state.mode === mode && state.bundle && MODES[mode].items ? MODES[mode].items.list(state.bundle) : list)
    const name = x => (Array.isArray(x) ? x[0] : x) || ''
    const types = EVENT_TYPES()
    return [
        ...NAV.map(([href, label]) => ({ kind: 'Mục', label, href: `#${href}` })),
        { kind: 'Mục', label: 'Thêm điểm đến', href: '#/new' },
        ...d.destinations.destinations.map(x => ({ kind: 'Điểm đến', label: x.name, sub: [x.province, d.destinations.regions?.[x.region]].filter(Boolean).join(' · '), extra: x.id, href: `#/edit/${x.id}` })),
        ...live('tours', d.tours.tours).map((x, i) => ({ kind: 'Tour', label: name(x.name), extra: x.id, mode: 'tours', tab: `u${i}` })),
        ...live('treks', d.treks.treks).map((x, i) => ({ kind: 'Trekking', label: name(x.name), extra: x.id, mode: 'treks', tab: `t${i}` })),
        ...live('guides', d.guides.guides).map((x, i) => ({ kind: 'Cẩm nang', label: name(x.title), extra: x.slug, mode: 'guides', tab: `g${i}` })),
        ...d.events.events.map(x => ({ kind: types[x.type] || 'Sự kiện', label: name(x.name), extra: x.id, mode: 'events', tab: x.type, q: name(x.name) })),
        ...d.site.seasons.map((x, i) => ({ kind: 'Mùa', label: x.name || x.id, extra: x.id, mode: 'site', tab: `s${i}` })),
        /* Điểm tham quan, quán: mở bảng Giá & ngày kiểm tra, lọc sẵn theo điểm đến và tên */
        ...Object.keys(PRICE_KINDS).flatMap(kind => priceRows({ sights: d.sights.sights, places: d.places.places }, kind).map(r => ({
            kind: PRICE_KINDS[kind].what, label: r.name, sub: (d.destinations.destinations.find(x => x.id === r.dest) || {}).name, extra: r.dest,
            mode: 'prices', tab: kind, priceF: { dest: r.dest, q: r.name, age: '' },
        }))),
    ]
}

function jumpMatches(q) {
    const words = fold(q).split(' ').filter(Boolean)
    const items = jumpItems()
    if (!words.length) return items.filter(x => x.kind === 'Mục').slice(0, 12)
    return items.map(x => {
        const label = fold(x.label)
        const hay = ` ${label} ${fold(x.sub)} ${fold(x.extra)} ${fold(x.kind)} `
        if (!words.every(w => hay.includes(w))) return null
        /* Khớp đầu tên > khớp đầu một từ trong tên > khớp chỗ khác */
        const score = (label.startsWith(words[0]) ? 30 : 0) + words.filter(w => ` ${label} `.includes(` ${w}`)).length * 10 + (x.kind === 'Mục' ? 5 : 0)
        return { x, score }
    }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 30).map(r => r.x)
}

function openJump() {
    openModal(`<div class="jump">
        <label class="jump__field"><span aria-hidden="true">⌕</span>
            <input type="search" id="jump-q" placeholder="Gõ tên điểm đến, tour, cung trek, cẩm nang, lễ hội, mùa, điểm tham quan, quán…" autocomplete="off" aria-label="Tìm nhanh" aria-controls="jump-list" aria-activedescendant=""></label>
        <ul class="jump__list" id="jump-list" role="listbox" aria-label="Kết quả"></ul>
        <p class="muted small jump__hint">↑ ↓ để chọn · Enter để mở · Esc để đóng · mở nhanh bằng <kbd>Ctrl</kbd> + <kbd>K</kbd></p>
    </div>`, 'jump')
    const input = $('#jump-q')
    let results = []
    let active = 0
    const draw = () => {
        results = jumpMatches(input.value)
        active = Math.min(active, Math.max(0, results.length - 1))
        $('#jump-list').innerHTML = results.length ? results.map((x, i) => `<li role="option" id="jump-${i}" class="jump__item${i === active ? ' is-active' : ''}" aria-selected="${i === active}" data-jump="${i}">
                <span class="jump__kind">${esc(x.kind)}</span><span class="jump__label">${esc(x.label)}</span>${x.sub ? `<span class="muted small">${esc(x.sub)}</span>` : ''}</li>`).join('')
            : '<li class="muted small jump__none">Không tìm thấy – thử gõ ít chữ hơn hoặc không dấu.</li>'
        input.setAttribute('aria-activedescendant', results.length ? `jump-${active}` : '')
        $(`#jump-${active}`)?.scrollIntoView({ block: 'nearest' })
    }
    const go = i => {
        const x = results[i]
        if (!x) return
        closeModal()
        if (x.mode) {
            state.jump = { tab: x.tab, q: x.q, priceF: x.priceF }
            const href = `#${MODES[x.mode].route}`
            if (location.hash === href) render()
            else location.hash = href
        } else if (location.hash === x.href) render()
        else location.hash = x.href
    }
    input.addEventListener('input', () => { active = 0; draw() })
    input.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            active = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % Math.max(1, results.length)
            draw()
        } else if (e.key === 'Enter') {
            e.preventDefault()
            go(active)
        }
    })
    $('#jump-list').addEventListener('click', e => {
        const li = e.target.closest('[data-jump]')
        if (li) go(Number(li.dataset.jump))
    })
    draw()
    input.focus()
}

/*---------- Sự kiện ----------*/
function rerenderTab() {
    const y = window.scrollY
    renderEditor()
    window.scrollTo(0, y)
}

/* Ô tìm / lọc nhanh: chỉ ẩn hiện, không đổi dữ liệu */
document.addEventListener('input', e => {
    const el = e.target
    if (!el.classList) return
    if (el.closest && el.closest('.checks[data-filter-key]')) { setTimeout(applyQuickFilters); return }
    if (el.classList.contains('tabs-search')) { state.tabQuery = el.value; applyTabQuery() }
    else if (el.classList.contains('checks-filter')) { (state.quick ||= {})[el.dataset.filterFor] = el.value; applyQuickFilters() }
    else if (el.classList.contains('list-search') || el.classList.contains('list-flag')) {
        const tools = el.closest('.list-tools')
        const key = tools.dataset.listTools
        const quick = state.quick ||= {}
        quick[key] = { q: tools.querySelector('.list-search').value, flag: !!tools.querySelector('.list-flag')?.checked }
        applyQuickFilters()
    }
})

document.addEventListener('input', e => {
    const el = e.target
    if (!state.bundle || !el.dataset || !el.dataset.path) return
    const path = JSON.parse(el.dataset.path)
    const kind = el.dataset.kind
    const b = state.bundle
    if (kind === 'text') {
        set(b, path, el.value)
        if (el.getAttribute('list') === 'icon-list') el.parentElement.querySelector('[data-icon-preview]').outerHTML = iconPreview(el.value)
        /* Ô chọn làm đổi các ô khác (vd. điểm đến của tour → danh sách điểm tham quan): vẽ lại tab */
        if (el.dataset.rerender !== undefined) { markDirty(); rerenderTab(); return }
    }
    else if (kind === 'number') {
        set(b, path, el.value === '' ? 0 : Number(el.value))
        const box = el.closest('.theme-field')
        if (box) {
            const t = get(b, path.slice(0, -1))
            box.querySelector(`[data-out="${path[path.length - 1]}"]`).textContent = el.value
            box.querySelector('.theme-preview').innerHTML = themePreview(t, path.slice(0, -1))
        }
    } else if (kind === 'bool') {
        set(b, path, el.checked)
        markDirty()
        rerenderTab()
        return
    }
    else if (kind === 'lines') set(b, path, el.value.split('\n'))
    else if (kind === 'files') set(b, path, el.value)
    else if (kind === 'check' || kind === 'check-number') {
        const value = kind === 'check-number' ? Number(el.value) : el.value
        const list = (get(b, path) || []).filter(x => x !== value)
        if (el.checked) list.push(value)
        if (kind === 'check-number') list.sort((x, y) => x - y)
        set(b, path, list)
    } else if (kind === 'price-lo' || kind === 'price-hi') {
        const cur = get(b, path)
        let [lo, hi] = Array.isArray(cur) ? cur : [cur, '']
        if (kind === 'price-lo') lo = el.value === '' ? 0 : Number(el.value)
        else hi = el.value === '' ? '' : Number(el.value)
        set(b, path, hi === '' ? lo : [lo, hi])
    } else return
    markDirty()
})
document.addEventListener('change', async e => {
    if (e.target.matches('input[type="checkbox"][data-path]')) e.target.dispatchEvent(new Event('input', { bubbles: true }))
    if (e.target.id === 'up-file' && e.target.files[0]) {
        const box = $('#up-preview')
        if (box) box.innerHTML = '<p class="muted small"><span class="spin"></span> Đang xử lý ảnh…</p>'
        readUploadFile(e.target.files[0]).then(rerenderUpload).catch(err => { rerenderUpload(); toast(err.message, 6000, 'error') })
        return
    }
    if (e.target.matches('[data-up-check]')) { (state.upload ||= {})[e.target.dataset.upCheck] = e.target.checked; return }
    if (e.target.matches('[data-price-f]') && state.mode === 'prices') { priceFilter()[e.target.dataset.priceF] = e.target.value; rerenderTab(); return }
    if (e.target.matches('[data-ctr-group]')) { state.ctrGroup = e.target.value; rerenderTab(); return }
    if (e.target.matches('[data-ctr-todo]')) { state.ctrTodo = e.target.checked; rerenderTab(); return }
    if (e.target.id === 'partner-csv-file' && state.bundle && state.bundle.partners) {
        const file = e.target.files[0]
        if (!file) return
        const log = importPartnersCsv(await file.text())
        state.partnerImport = log
        if (log.added || log.updated) markDirty()
        rerenderTab()
        toast(`Đã nhập: thêm ${log.added}, cập nhật ${log.updated} cơ sở${log.errors.length ? ` · ${log.errors.length} dòng lỗi (xem bên dưới nút)` : ''}.`, 5000, log.errors.length ? 'error' : 'ok')
    }
})
/* Nhớ mục danh sách đang mở / đóng (sự kiện toggle không nổi bọt nên bắt ở pha capture) */
document.addEventListener('toggle', e => {
    if (e.target.matches && e.target.matches('details.list__item')) state.open.set(e.target.dataset.key, e.target.open)
}, true)

document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && state.baseSha) {
        e.preventDefault()
        if ($('#modal').hidden) openJump()
        return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && state.bundle) {
        e.preventDefault()
        if ($('#modal').hidden) openReview()
    }
    if (e.key === 'Escape' && !$('#modal').hidden) closeModal()
})

document.addEventListener('click', async e => {
    const t = e.target
    if (t.closest('[data-modal-close]') || t.id === 'modal') { closeModal(); return }
    if (t.closest('#confirm-save')) { confirmSave(t.closest('#confirm-save')); return }
    const priceCheck = t.closest('[data-price-check]')
    if (priceCheck && state.mode === 'prices') {
        set(state.bundle, [...JSON.parse(priceCheck.dataset.priceCheck), 'updated'], MONTH())
        markDirty()
        rerenderTab()
        return
    }
    const priceBulk = t.closest('[data-price-bulk]')
    if (priceBulk && state.mode === 'prices') {
        const rows = priceShown(priceBulk.dataset.priceBulk)
        if (!confirm(`Đặt tháng kiểm tra = ${MONTH()} cho ${rows.length} dòng đang lọc? Chỉ làm khi bạn đã kiểm tra giá, giờ của tất cả các dòng này.`)) return
        rows.forEach(r => { r.x.updated = MONTH() })
        markDirty()
        rerenderTab()
        return
    }
    if (t.closest('[data-upload-submit]')) { submitUpload(); return }
    if (t.closest('[data-history]')) { openHistory(); return }
    const histView = t.closest('[data-history-view]')
    if (histView) { viewHistory(histView); return }
    const histRestore = t.closest('[data-history-restore]')
    if (histRestore) { histRestore.disabled = true; restoreHistory(histRestore.dataset.historyRestore).catch(err => { histRestore.disabled = false; toast(err.message, 5000, 'error') }); return }
    if (t.closest('[data-ctr-goto]')) { closeModal(); state.tab = 'ctr'; renderEditor(); window.scrollTo(0, 0); return }
    const ctrLang = t.closest('[data-ctr-lang]')
    if (ctrLang) { state.ctrLang = ctrLang.dataset.ctrLang; rerenderTab(); return }
    const ctrReuse = t.closest('[data-ctr-reuse]')
    if (ctrReuse && state.bundle) {
        const [lang, vi, text] = JSON.parse(ctrReuse.dataset.ctrReuse)
        state.bundle.ctr[lang][vi] = text
        markDirty()
        rerenderTab()
        const box = document.querySelector(`[data-path="${CSS.escape(JSON.stringify(['ctr', lang, vi]))}"]`)
        if (box) box.focus()
        return
    }
    if (t.closest('#menu-toggle')) {
        const open = !$('#shell').classList.contains('shell--nav-open')
        $('#shell').classList.toggle('shell--nav-open', open)
        $('#side-backdrop').hidden = !open
        $('#menu-toggle').setAttribute('aria-expanded', String(open))
        return
    }
    if (t.closest('#side-backdrop')) { closeNav(); return }
    if (t.closest('#theme-toggle')) {
        const order = [null, 'dark', 'light']
        const cur = document.documentElement.getAttribute('data-theme')
        const next = order[(order.indexOf(cur) + 1) % order.length]
        if (next) document.documentElement.setAttribute('data-theme', next)
        else document.documentElement.removeAttribute('data-theme')
        try { next ? localStorage.setItem('vt-admin-theme', next) : localStorage.removeItem('vt-admin-theme') } catch { /* bỏ qua */ }
        themeLabel()
        return
    }
    if (t.closest('#reload')) {
        state.baseSha = null
        state.prs = null
        render()
        return
    }
    if (t.closest('[data-token-exp]')) {
        const v = prompt('Ngày hết hạn token (xem ở GitHub → Settings → Developer settings → Fine-grained tokens), dạng ngày/tháng/năm. Để trống = xóa.', tokenExp().split('-').reverse().join('/'))
        if (v === null) return
        const m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})$/) || v.trim().match(/^(20\d{2})-(\d{2})-(\d{2})$/)
        if (v.trim() && !m) { toast('Ngày chưa đúng dạng ngày/tháng/năm, vd. 31/12/2026.', 5000, 'error'); return }
        const day = !m ? '' : m[1].length === 4 ? `${m[1]}-${m[2]}-${m[3]}` : `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
        setTokenExp(day)
        render()
        return
    }
    if (t.closest('#reload-prs')) { state.prs = null; renderPrsPage(); return }
    if (t.closest('#reload-photos')) { renderPhotosPage(); return }
    const photoBtn = t.closest('[data-photo-approve], [data-photo-reject]')
    if (photoBtn) {
        photoBtn.disabled = true
        try {
            const done = photoBtn.dataset.photoApprove ? await approvePhoto(Number(photoBtn.dataset.photoApprove)) : await rejectPhoto(Number(photoBtn.dataset.photoReject))
            if (done) renderPhotosPage()
            else photoBtn.disabled = false
        } catch (err) {
            photoBtn.disabled = false
            toast(err.status === 403 ? 'Token cần thêm quyền Issues: Read and write.' : err.message, 6000, 'error')
        }
        return
    }
    const upd = t.closest('[data-pr-update]')
    if (upd) {
        upd.disabled = true
        const number = Number(upd.dataset.prUpdate)
        try {
            await updatePr(number, !!upd.dataset.publish)
            state.updating[number] = Date.now()
        } catch (err) {
            toast(err.message, 9000, 'error')
        }
        upd.disabled = false
        render()
        return
    }
    const merge = t.closest('[data-pr-merge]')
    const close = t.closest('[data-pr-close]')
    if (merge || close) {
        const btn = merge || close
        btn.disabled = true
        try {
            if (merge) await mergePr(Number(merge.dataset.prMerge))
            else await closePr(Number(close.dataset.prClose))
        } catch (err) {
            toast(err.status === 405 ? 'Chưa đăng được: PR chưa đủ điều kiện (đang kiểm tra hoặc bị xung đột).' : err.message, 7000, 'error')
        }
        btn.disabled = false
        render()
        return
    }
    if (t.closest('[data-preview]') && state.bundle) { state.mode === 'site' ? openSitePreview() : openPreview(); return }
    const device = t.closest('[data-device]')
    if (device) {
        $('#preview-frame').classList.toggle('preview-frame--phone', device.dataset.device === 'phone')
        document.querySelectorAll('[data-device]').forEach(b => b.setAttribute('aria-pressed', String(b === device)))
        return
    }
    const imgSearch = t.closest('[data-img-search]')
    if (imgSearch && state.bundle) {
        openImgSearch(JSON.parse(imgSearch.dataset.imgSearch), !!imgSearch.dataset.multi, imgSearch.dataset.query || '')
        return
    }
    const imgPick = t.closest('[data-img-pick], [data-img-add]')
    if (imgPick && state.imgSearch) {
        pickImage(imgPick.dataset.imgPick || imgPick.dataset.imgAdd, !!imgPick.dataset.imgAdd)
        return
    }
    const verify = t.closest('[data-verify]')
    if (verify && state.bundle) {
        set(state.bundle, JSON.parse(verify.dataset.verify), MONTH())
        markDirty()
        rerenderTab()
        return
    }
    if (t.closest('[data-partner-csv]') && state.bundle && state.bundle.partners) {
        downloadFile(`doi-tac-xanh-${MONTH()}.csv`, partnerCsvTemplate(), 'text/csv;charset=utf-8')
        return
    }
    if (t.closest('[data-partner-form]') && state.bundle) {
        downloadFile('phieu-thong-tin-doi-tac-xanh.html', partnerFormHtml(), 'text/html;charset=utf-8')
        return
    }
    const verifyAll = t.closest('[data-verify-all]')
    if (verifyAll && state.bundle) {
        const b = state.bundle
        const list = verifyAll.dataset.verifyAll === 'places' ? [...b.place.eats, ...b.place.cafes] : b.sights.flat()
        list.forEach(x => { x.updated = MONTH() })
        markDirty()
        rerenderTab()
        toast(`Đã đánh dấu ${list.length} mục là đã kiểm tra tháng ${MONTH()}.`, 3000, 'ok')
        return
    }
    const draftBtn = t.closest('[data-draft]')
    if (draftBtn && state.draft) {
        if (draftBtn.dataset.draft === 'restore') {
            state.bundle = state.draft.bundle
            state.dirty = true
            toast('Đã khôi phục bản nháp.', 3000, 'ok')
        } else clearDraft()
        state.draft = null
        renderEditor()
        return
    }
    const tab = t.closest('[data-tab]')
    if (tab) {
        state.tab = tab.dataset.tab
        renderEditor()
        window.scrollTo(0, 0)
        return
    }
    const preset = t.closest('[data-preset]')
    if (preset && state.bundle) {
        const [hue, accentHue] = preset.dataset.preset.split(',').map(Number)
        set(state.bundle, JSON.parse(preset.dataset.path), { hue, accentHue })
        markDirty()
        rerenderTab()
        return
    }
    if (t.closest('[data-season-add]') && state.mode === 'site') {
        state.bundle.site.seasons.push(newSeason())
        state.tab = `s${state.bundle.site.seasons.length - 1}`
        markDirty()
        renderEditor()
        return
    }
    /* Thêm / di chuyển / xóa mục ở các loại dữ liệu mỗi mục một tab (trekking, cẩm nang…) – MODES[x].items */
    const items = MODES[state.mode] && MODES[state.mode].items
    if (t.closest('[data-item-add]') && items) {
        const list = items.list(state.bundle)
        list.push(items.make())
        state.tab = `${items.prefix}${list.length - 1}`
        markDirty()
        renderEditor()
        return
    }
    const itemOp = t.closest('[data-item-op]')
    if (itemOp && items) {
        const list = items.list(state.bundle)
        const i = Number(itemOp.dataset.index)
        if (itemOp.dataset.itemOp === 'del') {
            if (!confirm(`Xóa "${items.name(list[i]) || 'mục mới'}"? ${items.confirmDel || ''}`)) return
            list.splice(i, 1)
            state.tab = `${items.prefix}${Math.max(0, i - 1)}`
        } else {
            const j = itemOp.dataset.itemOp === 'up' ? i - 1 : i + 1
            ;[list[i], list[j]] = [list[j], list[i]]
            state.tab = `${items.prefix}${j}`
        }
        markDirty()
        renderEditor()
        return
    }
    const overrideBtn = t.closest('[data-override]')
    if (overrideBtn && state.mode === 'site') {
        const o = state.bundle.site.override
        o.on = overrideBtn.dataset.override === 'on'
        if (o.on && !o.until) {
            /* Mặc định: tới hết ngày cuối của mùa (nếu mùa có năm), không thì 7 ngày */
            const sea = state.bundle.site.seasons.find(x => x.id === o.id)
            o.until = sea && sea.to.length > 5 && sea.to >= vnToday() ? sea.to : vnToday(Date.now() + 7 * 864e5)
        }
        markDirty()
        renderEditor()
        return
    }
    const seasonOp = t.closest('[data-season-op]')
    if (seasonOp && state.mode === 'site') {
        const list = state.bundle.site.seasons
        const i = Number(seasonOp.dataset.index)
        if (seasonOp.dataset.seasonOp === 'del') {
            if (!confirm(`Xóa mùa "${list[i].name || list[i].id || 'mới'}"?`)) return
            list.splice(i, 1)
            state.tab = 'general'
        } else {
            const j = seasonOp.dataset.seasonOp === 'up' ? i - 1 : i + 1
            ;[list[i], list[j]] = [list[j], list[i]]
            state.tab = `s${j}`
        }
        markDirty()
        renderEditor()
        return
    }
    const langBtn = t.closest('[data-lang]')
    if (langBtn) {
        state.lang = langBtn.dataset.lang
        rerenderTab()
        return
    }
    const op = t.closest('[data-op]')
    if (op && state.bundle) {
        e.preventDefault() // nút nằm trong <summary>: không đóng / mở mục
        const path = JSON.parse(op.dataset.path)
        if (op.dataset.op === 'add') {
            const list = get(state.bundle, path) || []
            list.push(JSON.parse(op.dataset.template))
            set(state.bundle, path, list)
            state.open.set(JSON.stringify([...path, list.length - 1]), true)
        } else {
            const i = path[path.length - 1]
            const list = get(state.bundle, path.slice(0, -1))
            if (op.dataset.op === 'del') {
                if (!confirm('Xóa mục này?')) return
                list.splice(i, 1)
            } else {
                const j = op.dataset.op === 'up' ? i - 1 : i + 1
                ;[list[i], list[j]] = [list[j], list[i]]
            }
        }
        markDirty()
        rerenderTab()
        return
    }
    if (t.closest('#logout')) {
        if (state.dirty && !confirm('Đăng xuất? Thay đổi chưa đăng vẫn được giữ dạng nháp trên máy này.')) return
        logout()
        return
    }
    if (t.closest('#save')) openReview()
    if (t.closest('[data-open-jump]')) openJump()
})

/* Rời trang sửa: thay đổi vẫn còn trong bản nháp tự lưu, mở lại sẽ được hỏi khôi phục */
window.addEventListener('hashchange', () => {
    if (state.dirty && state.bundle) {
        clearTimeout(saveDraftSoon.timer)
        try { localStorage.setItem(draftKey(), JSON.stringify({ bundle: state.bundle, savedAt: Date.now(), baseSha: state.baseSha })) } catch { /* bỏ qua */ }
        const here = MODES[state.mode] ? `#${MODES[state.mode].route}` : state.isNew ? '#/new' : `#/edit/${state.id}`
        if (!location.hash.startsWith(here)) {
            state.dirty = false
            toast('Thay đổi chưa đăng đã được lưu nháp trên máy này.', 3500)
        }
    }
    closeModal()
    render()
})
window.addEventListener('beforeunload', () => {
    if (state.dirty && state.bundle) {
        try { localStorage.setItem(draftKey(), JSON.stringify({ bundle: state.bundle, savedAt: Date.now(), baseSha: state.baseSha })) } catch { /* bỏ qua */ }
    }
})

/* Nút nền sáng / tối ở chân thanh bên: ghi rõ đang ở chế độ nào */
function themeLabel() {
    const cur = document.documentElement.getAttribute('data-theme')
    const btn = $('#theme-toggle')
    if (btn) btn.textContent = `Nền: ${cur === 'dark' ? 'tối' : cur === 'light' ? 'sáng' : 'tự động'}`
}
themeLabel()

/* Khởi động: token đã lưu (nếu có) */
try { state.token = localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) } catch { state.token = null }
if (state.token) {
    gh('/user').then(u => { state.user = u.login; state.avatar = u.avatar_url }).catch(() => {}).finally(render)
} else {
    render()
}

/* Ô của form đăng ảnh (không thuộc trình sửa – lưu vào state.upload, không vẽ lại khi gõ) */
document.addEventListener('input', e => {
    const key = e.target.dataset && e.target.dataset.up
    if (key) (state.upload ||= {})[key] = e.target.value
})
