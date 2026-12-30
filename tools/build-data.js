/*
 * Dữ liệu gốc nằm trong data/*.json (có JSON Schema ở data/schema/).
 * Script này kiểm tra dữ liệu rồi sinh lại các file assets/js/data/*.js mà trình duyệt dùng.
 *
 *   node tools/build-data.js           – kiểm tra + sinh file (chạy tự động trong `npm run build`)
 *   node tools/build-data.js --check   – chỉ kiểm tra, không ghi file
 *
 * Muốn sửa dữ liệu: sửa file JSON trong data/, KHÔNG sửa assets/js/data/*.js (sẽ bị ghi đè).
 */
const fs = require('fs')
const path = require('path')
const Ajv2020 = require('ajv/dist/2020')
const { contrastIssues } = require('./theme')

const ROOT = path.join(__dirname, '..')
const DATA_DIR = path.join(ROOT, 'data')
const OUT_DIR = path.join(ROOT, 'assets/js/data')

/* Tên bộ dữ liệu → các biến toàn cục sinh ra (khóa JSON → tên hằng JS) + mô tả đầu file */
const DATASETS = {
    destinations: {
        vars: { regions: 'REGIONS', categories: 'CATEGORIES', beachTypes: 'BEACH_TYPES', destinations: 'DESTINATIONS' },
        doc: 'Điểm đến: thông tin, ảnh Wikimedia Commons, món đặc sản, trải nghiệm, kinh nghiệm.\n * Hàm dùng chung (getDestination, wikiImg, ...) nằm ở assets/js/core.js.',
    },
    itineraries: {
        vars: { tourLengths: 'TOUR_LENGTHS', itineraries: 'ITINERARIES' },
        doc: 'Lịch trình 5 ngày mỗi điểm đến (tour 3/4/5 ngày = 3/4/5 ngày đầu) + fees [tiết kiệm, thoải mái].',
    },
    places: {
        vars: { stayTypes: 'STAY_TYPES', transport: 'TRANSPORT', places: 'PLACES' },
        doc: 'Quán ăn, quán nước, khu lưu trú và cách đi tới từng điểm đến; TRANSPORT: tàu hỏa, cảng tàu ra đảo\n * và (sinh thêm) stations = sân bay + ga của từng điểm đến.',
        /* Sân bay + ga của mọi điểm đến đi kèm TRANSPORT để trang điểm đến (chỉ nạp dữ liệu của riêng nó) vẫn tính được chặng từ thành phố khác */
        transform: json => ({ ...json, transport: { ...json.transport, stations: Object.fromEntries(Object.entries(json.places).map(([id, p]) => [id, { airport: p.airport, ...(p.rail ? { rail: p.rail } : {}) }])) } }),
    },
    sights: {
        vars: { sights: 'SIGHTS' },
        doc: 'Điểm tham quan theo từng ngày (giá vé, giờ mở cửa, địa chỉ) và quán nước gần điểm.',
    },
    events: {
        vars: { eventTypes: 'EVENT_TYPES', events: 'EVENTS' },
        doc: 'Lễ hội, mùa cảnh sắc, nghỉ lễ, thời tiết cần lưu ý. Hàm tra cứu nằm ở assets/js/core.js.',
    },
    'community-photos': {
        vars: { photos: 'COMMUNITY_PHOTOS' },
        doc: 'Ảnh do người đọc gửi (đã duyệt, ghi tác giả + giấy phép) – thêm bằng tools/add-photo.js.',
    },
    treks: {
        vars: { levels: 'TREK_LEVELS', treks: 'TREKS' },
        doc: 'Cung trekking: độ khó, quãng đường, độ cao, mùa đẹp, lịch trình từng ngày, chi phí, an toàn, quy định.\n * Trang trekking/ và trekking/<id>/ do assets/js/trek-render.js dựng khi build.',
    },
    tours: {
        vars: { styles: 'TOUR_STYLES', tours: 'TOUR_PACKAGES' },
        doc: 'Tour & combo 1 – 7 ngày: lịch trình trỏ tới điểm tham quan (sights.json) để lấy giá vé; chi phí ước tính tính lúc build.\n * Trang tour/ và tour/<id>/ do assets/js/tour-render.js dựng khi build.',
    },
    guides: {
        vars: { updated: 'GUIDE_UPDATED', guides: 'GUIDES' },
        doc: 'Cẩm nang du lịch: mỗi bài có slug (đường dẫn cam-nang/<slug>/), icon Remix, tiêu đề, tóm tắt, các mục\n * (đoạn văn, danh sách hoặc bảng tự sinh: months / calendar) và điểm đến liên quan. Trang do assets/js/guide-render.js dựng.',
    },
    trust: {
        vars: { updated: 'TRUST_UPDATED', about: 'TRUST_ABOUT', commitments: 'TRUST_COMMITMENTS', badgeRules: 'TRUST_BADGE_RULES', selfCriteria: 'TRUST_SELF_CRITERIA', hub: 'TRUST_HUB' },
        doc: 'Văn bản trang Về Việt Travel, Cam kết, quy tắc badge và trang Bền vững (sửa được trong trang quản trị).\n * Chỗ giữ {dest} {tours} {link:<slug>} {issues} {privacy}… do assets/js/legal-render.js điền lúc build.',
    },
    /* Không bắt buộc: chưa có data/routes.json thì ROUTES = null (trình lập kế hoạch ước tính theo đường chim bay) */
    routes: {
        whole: 'ROUTES',
        optional: true,
        doc: 'Quãng đường (km) + thời gian lái xe (giờ) giữa các điểm đến từ OSRM – sinh bởi tools/build-routes.js.',
    },
}

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function createValidator() {
    const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false })
    for (const file of fs.readdirSync(path.join(DATA_DIR, 'schema'))) {
        ajv.addSchema(readJson(path.join(DATA_DIR, 'schema', file)))
    }
    return ajv
}

/* Ràng buộc giữa các bộ dữ liệu mà JSON Schema không diễn tả được */
function crossChecks(data) {
    const errors = []
    const ids = data.destinations.destinations.map(d => d.id)
    const idSet = new Set(ids)
    if (idSet.size !== ids.length) errors.push('destinations: có mã điểm đến bị trùng')
    const sameIds = (name, keys) => {
        const missing = ids.filter(id => !keys.includes(id))
        const extra = keys.filter(id => !idSet.has(id))
        if (missing.length) errors.push(`${name}: thiếu ${missing.join(', ')}`)
        if (extra.length) errors.push(`${name}: có mã không tồn tại ${extra.join(', ')}`)
    }
    sameIds('itineraries', Object.keys(data.itineraries.itineraries))
    sameIds('places', Object.keys(data.places.places))
    sameIds('sights', Object.keys(data.sights.sights))

    const { regions, categories, beachTypes } = data.destinations
    data.destinations.destinations.forEach(d => {
        if (!regions[d.region]) errors.push(`${d.id}: vùng ${d.region} chưa khai báo trong regions`)
        d.categories.filter(c => !categories[c]).forEach(c => errors.push(`${d.id}: loại hình ${c} chưa khai báo`))
        /* Bộ lọc biển: điểm đến biển phải có kiểu biển, điểm đến khác thì không */
        const isBeach = d.categories.includes('bien')
        if (isBeach && !d.beach) errors.push(`${d.id}: điểm đến biển cần ít nhất một kiểu biển (beach)`)
        if (!isBeach && d.beach) errors.push(`${d.id}: có kiểu biển nhưng không thuộc loại hình bien`)
        ;(d.beach || []).filter(b => !beachTypes[b]).forEach(b => errors.push(`${d.id}: kiểu biển ${b} chưa khai báo trong beachTypes`))
    })
    Object.entries(data.itineraries.itineraries).forEach(([id, plan]) => {
        if (plan.fees[0] > plan.fees[1]) errors.push(`itineraries.${id}: phí tiết kiệm lớn hơn thoải mái`)
    })
    const rangeOk = (r, where) => { if (r[0] > r[1]) errors.push(`${where}: giá thấp lớn hơn giá cao`) }
    /* Tháng cập nhật không được ở tương lai (gõ nhầm năm/tháng) */
    const thisMonth = new Date().toISOString().slice(0, 7)
    Object.entries(data.sights.sights).forEach(([id, days]) => days.flat().forEach(s => {
        if (s.updated > thisMonth) errors.push(`sights.${id} · ${s.name[0]}: updated ${s.updated} ở tương lai`)
    }))
    Object.entries(data.places.places).forEach(([id, p]) => [...p.eats, ...p.cafes].forEach(e => {
        if (e.updated > thisMonth) errors.push(`places.${id} · ${e.name}: updated ${e.updated} ở tương lai`)
    }))
    const stations = new Set(data.places.transport.rail.lines.flatMap(l => Object.keys(l.stations)))
    Object.entries(data.places.places).forEach(([id, p]) => {
        if (p.rail && !stations.has(p.rail)) errors.push(`places.${id}: ga ${p.rail} không có trong transport.rail.lines`)
    })
    data.places.transport.ports.forEach((port, i) => { if (!idSet.has(port.dest)) errors.push(`places.transport.ports[${i}]: điểm đến ${port.dest} không tồn tại`) })
    Object.entries(data.places.places).forEach(([id, p]) => {
        p.eats.forEach((e, i) => rangeOk(e.price, `places.${id}.eats[${i}]`))
        p.cafes.forEach((c, i) => rangeOk(c.price, `places.${id}.cafes[${i}]`))
        p.stays.forEach((s, i) => {
            rangeOk(s.price, `places.${id}.stays[${i}]`)
            if (!data.places.stayTypes[s.type]) errors.push(`places.${id}.stays[${i}]: loại ${s.type} chưa khai báo`)
        })
    })
    Object.entries(data.sights.sights).forEach(([id, days]) => days.forEach((list, day) => list.forEach(s => {
        if (Array.isArray(s.price)) rangeOk(s.price, `sights.${id}[${day}] ${s.name[0]}`)
        if (s.cafe) rangeOk(s.cafe.price, `sights.${id}[${day}] quán ${s.cafe.name}`)
    })))
    const eventIds = new Set()
    data.events.events.forEach(e => {
        if (eventIds.has(e.id)) errors.push(`events: trùng mã ${e.id}`)
        eventIds.add(e.id)
        if (!data.events.eventTypes[e.type]) errors.push(`events.${e.id}: loại ${e.type} chưa khai báo`)
        if (e.where !== 'all') e.where.filter(id => !idSet.has(id)).forEach(id => errors.push(`events.${e.id}: điểm đến ${id} không tồn tại`))
        if (e.dates && e.dates[0] > e.dates[1]) errors.push(`events.${e.id}: ngày bắt đầu sau ngày kết thúc`)
    })
    data['community-photos'].photos.forEach((p, i) => {
        if (!idSet.has(p.dest)) errors.push(`community-photos[${i}]: điểm đến ${p.dest} không tồn tại`)
        ;[480, 960, 1920].forEach(size => {
            if (!fs.existsSync(path.join(ROOT, 'assets/img/community', `${p.base}-${size}.webp`))) errors.push(`community-photos[${i}]: thiếu assets/img/community/${p.base}-${size}.webp`)
        })
    })
    if (data.routes) {
        const { ids: routeIds, km, hours } = data.routes
        routeIds.filter(id => !idSet.has(id)).forEach(id => errors.push(`routes: điểm đến ${id} không tồn tại`))
        const square = m => m.length === routeIds.length && m.every(row => row.length === routeIds.length)
        if (!square(km) || !square(hours)) errors.push(`routes: km/hours phải là bảng ${routeIds.length}×${routeIds.length}`)
    }
    return errors
}

/* data/site.json: điểm đến nổi bật có thật, ngày hợp lệ, màu đủ tương phản */
function siteChecks(site, idSet, tourIds = new Set()) {
    const errors = []
    const checkFeatured = (where, list) => list.filter(id => !idSet.has(id)).forEach(id => errors.push(`${where}: điểm đến ${id} không tồn tại`))
    const checkTheme = (where, theme) => contrastIssues(theme).forEach(msg => errors.push(`${where}: màu chưa đủ tương phản – ${msg}`))
    checkFeatured('site.featured', site.featured)
    checkTheme('site.theme', site.theme)
    const seen = new Set()
    site.seasons.forEach((s, i) => {
        const where = `site.seasons[${i}] (${s.id})`
        if (seen.has(s.id)) errors.push(`${where}: mã mùa bị trùng`)
        seen.add(s.id)
        if (s.from.length !== s.to.length) errors.push(`${where}: from và to phải cùng dạng (MM-DD hoặc YYYY-MM-DD)`)
        else if (s.from.length > 5 && s.from > s.to) errors.push(`${where}: ngày bắt đầu sau ngày kết thúc`)
        const cd = s.banner && s.banner.countdown
        for (const day of [s.from, s.to, ...(cd && cd.date ? [cd.date] : [])]) {
            const [y, m, d] = (day.length > 5 ? day : `2024-${day}`).split('-').map(Number)
            const date = new Date(Date.UTC(y, m - 1, d))
            if (date.getUTCMonth() !== m - 1) errors.push(`${where}: ngày ${day} không có thật`)
        }
        if (s.theme) checkTheme(where, s.theme)
        if (s.featured) checkFeatured(where, s.featured)
        if (s.featured && !s.featuredTitle) errors.push(`${where}: có danh sách nổi bật thì cần featuredTitle`)
        if (s.featuredTours) s.featuredTours.filter(id => !tourIds.has(id)).forEach(id => errors.push(`${where}: tour ${id} không tồn tại`))
        if (s.banner) {
            const hasDays = Object.values(s.banner.text).some(t => t.includes('{days}'))
            if (hasDays && !cd) errors.push(`${where}: thông báo có {days} thì cần countdown`)
            if (cd && !hasDays && !cd.label) errors.push(`${where}: đếm ngược cần label (hoặc chữ thông báo có {days})`)
            if (s.banner.textAfter && !hasDays) errors.push(`${where}: textAfter chỉ dùng khi thông báo có {days}`)
            if (cd && cd.event && !(site.eventDates || {})[cd.event]) errors.push(`${where}: sự kiện ${cd.event} chưa có trong eventDates`)
        }
    })
    for (const [key, dates] of Object.entries(site.eventDates || {})) {
        dates.forEach(day => {
            const [y, m, d] = (day.length > 5 ? day : `2024-${day}`).split('-').map(Number)
            if (new Date(Date.UTC(y, m - 1, d)).getUTCMonth() !== m - 1) errors.push(`site.eventDates.${key}: ngày ${day} không có thật`)
        })
    }
    if (site.seasonOverride && !seen.has(site.seasonOverride.id)) errors.push(`site.seasonOverride: mùa ${site.seasonOverride.id} không tồn tại`)
    return errors
}

/* Cung trekking: mã không trùng, điểm đến gần có thật, lịch trình đủ số ngày, quãng đường thấp ≤ cao */
function trekChecks(data) {
    const errors = []
    const dests = new Set(data.destinations.destinations.map(d => d.id))
    const seen = new Set()
    data.treks.treks.forEach(t => {
        if (seen.has(t.id)) errors.push(`treks: mã ${t.id} bị trùng`)
        seen.add(t.id)
        t.near.filter(id => !dests.has(id)).forEach(id => errors.push(`treks.${t.id}: điểm đến gần ${id} không tồn tại`))
        if (t.plan.length !== t.days) errors.push(`treks.${t.id}: lịch trình có ${t.plan.length} ngày, days = ${t.days}`)
        if (t.distanceKm[0] > t.distanceKm[1]) errors.push(`treks.${t.id}: distanceKm thấp > cao`)
    })
    return errors
}

function tourChecks(data) {
    const errors = []
    const dests = new Set(data.destinations.destinations.map(d => d.id))
    const seen = new Set()
    data.tours.tours.forEach(t => {
        const w = `tours.${t.id}`
        if (seen.has(t.id)) errors.push(`tours: mã ${t.id} bị trùng`)
        seen.add(t.id)
        if (!dests.has(t.dest)) return errors.push(`${w}: điểm đến ${t.dest} không tồn tại`)
        if (!data.tours.styles[t.style]) errors.push(`${w}: phong cách ${t.style} chưa khai báo trong styles`)
        if (t.plan.length !== t.days) errors.push(`${w}: lịch trình có ${t.plan.length} ngày, days = ${t.days}`)
        if (t.days > 1 && !t.stay.length) errors.push(`${w}: tour qua đêm cần loại lưu trú (stay)`)
        if (t.days === 1 && t.stay.length) errors.push(`${w}: tour 1 ngày không có lưu trú`)
        /* Điểm đến từng ngày (liên tuyến: plan[i].dest), nơi ngủ đêm phải có loại lưu trú, điểm tham quan thuộc đúng điểm đến */
        let dest = t.dest
        t.plan.forEach((d, k) => {
            if (d.dest) {
                if (!dests.has(d.dest)) return errors.push(`${w}: ngày ${k + 1} – điểm đến ${d.dest} không tồn tại`)
                dest = d.dest
            }
            if (k < t.days - 1 && !data.places.places[dest].stays.some(s => t.stay.includes(s.type))) {
                errors.push(`${w}: đêm ${k + 1} ở ${dest} – chưa có lưu trú loại ${t.stay.join(' / ')} trong places.json`)
            }
            const names = new Set(data.sights.sights[dest].flat().map(s => s.name[0]))
            d.sights.filter(n => !names.has(n)).forEach(n => errors.push(`${w}: ngày ${k + 1} – "${n}" không có trong sights.${dest}`))
        })
    })
    return errors
}

function guideChecks(data) {
    const errors = []
    const dests = new Set(data.destinations.destinations.map(d => d.id))
    const seen = new Set()
    data.guides.guides.forEach(g => {
        if (seen.has(g.slug)) errors.push(`guides: slug ${g.slug} bị trùng`)
        seen.add(g.slug)
        ;(g.related || []).filter(id => !dests.has(id)).forEach(id => errors.push(`guides.${g.slug}: điểm đến liên quan ${id} không tồn tại`))
    })
    return errors
}

/* Trang tin cậy: chỉ dùng chỗ giữ đã biết, link tới trang tin cậy có thật, trải nghiệm không ở tương lai */
const TRUST_SLUGS = ['ben-vung', 've-chung-toi', 'cam-ket', 'tieu-chi-badge', 'cach-tinh-chi-phi', 'minh-bach']
const TRUST_TOKENS = ['dest', 'tours', 'treks', 'guides', 'events', 'issues', 'privacy']
function trustChecks(data) {
    const errors = []
    const dests = new Set(data.destinations.destinations.map(d => d.id))
    const thisMonth = new Date().toISOString().slice(0, 7)
    const { about, commitments, badgeRules, hub } = data.trust
    const texts = [...about, ...commitments].flatMap(s => [s.title, ...s.items.flatMap(x => (Array.isArray(x) ? [x] : [x.affiliate, x.noAffiliate]))])
        .concat(badgeRules, data.trust.selfCriteria.eco, data.trust.selfCriteria.community, hub.does, hub.notYet, hub.experiences.flatMap(x => [x.title, x.text]))
    texts.flat().forEach(text => [...text.matchAll(/\{([^}]*)\}/g)].forEach(([tok, inner]) => {
        const link = inner.match(/^link:(.+)$/)
        if (link ? !TRUST_SLUGS.includes(link[1]) : !TRUST_TOKENS.includes(inner)) errors.push(`trust: chỗ giữ ${tok} không hợp lệ trong "${text.slice(0, 50)}…"`)
    }))
    hub.experiences.forEach(x => {
        if (x.dest && !dests.has(x.dest)) errors.push(`trust.hub.experiences · ${x.title[0]}: điểm đến ${x.dest} không tồn tại`)
        if (x.month > thisMonth) errors.push(`trust.hub.experiences · ${x.title[0]}: tháng ${x.month} ở tương lai`)
    })
    return errors
}

function loadAndValidate() {
    const ajv = createValidator()
    const data = {}
    const errors = []
    for (const name of Object.keys(DATASETS)) {
        const file = path.join(DATA_DIR, `${name}.json`)
        if (DATASETS[name].optional && !fs.existsSync(file)) {
            data[name] = null
            continue
        }
        const json = readJson(file)
        const validate = ajv.getSchema(`${name}.schema.json`)
        if (!validate(json)) {
            validate.errors.slice(0, 20).forEach(err => errors.push(`data/${name}.json${err.instancePath}: ${err.message}${err.params && err.params.additionalProperty ? ` (${err.params.additionalProperty})` : ''}`))
        }
        data[name] = json
    }
    if (!errors.length) errors.push(...crossChecks(data))
    if (!errors.length) errors.push(...trekChecks(data), ...guideChecks(data), ...tourChecks(data), ...trustChecks(data))

    /* Giao diện & mùa: tools/build.js đọc thẳng data/site.json (trình duyệt không cần cả file) */
    const site = readJson(path.join(DATA_DIR, 'site.json'))
    const validateSite = ajv.getSchema('site.schema.json')
    if (!validateSite(site)) {
        validateSite.errors.slice(0, 20).forEach(err => errors.push(`data/site.json${err.instancePath}: ${err.message}${err.params && err.params.additionalProperty ? ` (${err.params.additionalProperty})` : ''}`))
    } else if (!errors.length) {
        errors.push(...siteChecks(site, new Set(data.destinations.destinations.map(d => d.id)), new Set(data.tours.tours.map(t => t.id))))
    }
    data.site = site
    return { data, errors }
}

function generate(name, json) {
    const { vars, whole, doc, transform } = DATASETS[name]
    if (transform && json) json = transform(json)
    const body = whole
        ? `const ${whole} = ${json ? JSON.stringify((({ $schema, ...rest }) => rest)(json)) : 'null'}`
        : Object.entries(vars)
            .map(([key, constName]) => `const ${constName} = ${JSON.stringify(json[key])}`)
            .join('\n\n')
    return `/*=============== SINH TỰ ĐỘNG TỪ data/${name}.json – KHÔNG SỬA TAY ===============*/\n` +
        `/*\n * ${doc}\n * Sửa dữ liệu trong data/${name}.json rồi chạy \`npm run build\` (kiểm tra theo data/schema/${name}.schema.json).\n */\n` +
        `${body}\n`
}

/*==================== BẢN DỊCH EN / KO / ZH / JA ====================*/
/*
 * data/i18n/en.json – bản tiếng Anh ĐẦY ĐỦ (ui, html, regions, categories, destinations, itineraries) → sinh
 *   assets/js/data/en.js (TRANSLATION_EN). Mọi điểm đến / lịch trình phải có bản tiếng Anh.
 * data/i18n/<lang>.json (ko, zh, ja) – khóa là chuỗi tiếng Việt gốc (giống en.json):
 *   ui, html, regions, categories, destinations (chữ của điểm đến: thông tin, chú thích ảnh, món ăn,
 *   trải nghiệm, kinh nghiệm), itineraries (tên ngày + sáng / chiều / tối).
 * Sinh assets/js/data/i18n/<lang>.js (TRANSLATION_LOCAL) – i18n.js phủ lên bản tiếng Anh,
 * chuỗi chưa dịch sẽ hiện tiếng Anh. Thêm ngôn ngữ: tạo file JSON + khai báo trong LANGS của tools/build.js.
 */
const I18N_DIR = path.join(DATA_DIR, 'i18n')
const I18N_OUT = path.join(OUT_DIR, 'i18n')
const I18N_FIELDS = ['name', 'province', 'tagline', 'bestTime', 'duration', 'highlights', 'description', 'gallery', 'foods', 'activities', 'tips']
/* Trường chữ được dịch trong từng phần tử của mảng */
const I18N_ITEM_FIELDS = { gallery: ['caption'], foods: ['name', 'desc', 'price', 'illustrative'], activities: ['title', 'desc'] }

const placeholders = text => [...String(text).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',')

function checkTranslation(lang, json, data, en) {
    const errors = []
    for (const section of ['ui', 'html']) {
        Object.entries(json[section] || {}).forEach(([key, value]) => {
            if (!(key in en[section])) errors.push(`i18n/${lang}.${section}: "${key.slice(0, 50)}" không còn trong en.js (chuỗi gốc đã đổi?)`)
            else if (typeof value !== 'string' || !value.trim()) errors.push(`i18n/${lang}.${section}: "${key.slice(0, 50)}" để trống`)
            else if (placeholders(key) !== placeholders(value)) errors.push(`i18n/${lang}.${section}: "${key.slice(0, 50)}" sai biến {…}`)
        })
    }
    ;['regions', 'categories'].forEach(section => Object.keys(json[section] || {}).forEach(key => {
        if (!data.destinations[section][key]) errors.push(`i18n/${lang}.${section}: ${key} không tồn tại`)
    }))
    const dests = new Map(data.destinations.destinations.map(d => [d.id, d]))
    Object.entries(json.destinations || {}).forEach(([id, d]) => {
        if (!dests.has(id)) return errors.push(`i18n/${lang}.destinations: ${id} không tồn tại`)
        Object.keys(d).filter(k => !I18N_FIELDS.includes(k)).forEach(k => errors.push(`i18n/${lang}.destinations.${id}: trường ${k} không dịch được`))
        const vi = dests.get(id)
        ;['highlights', 'gallery', 'foods', 'activities', 'tips'].forEach(key => {
            if (d[key] && d[key].length !== vi[key].length) errors.push(`i18n/${lang}.destinations.${id}: ${key} phải có ${vi[key].length} mục`)
        })
        Object.entries(I18N_ITEM_FIELDS).forEach(([key, fields]) => (d[key] || []).forEach((item, i) => {
            Object.keys(item).filter(k => !fields.includes(k)).forEach(k => errors.push(`i18n/${lang}.destinations.${id}.${key}[${i}]: trường ${k} không dịch được`))
            if (key === 'foods' && !!item.illustrative !== !!(vi.foods[i] && vi.foods[i].illustrative)) errors.push(`i18n/${lang}.destinations.${id}.foods[${i}]: illustrative phải khớp dữ liệu gốc`)
        }))
    })
    Object.entries(json.itineraries || {}).forEach(([id, plan]) => {
        const days = data.itineraries.itineraries[id] && data.itineraries.itineraries[id].days
        if (!days) errors.push(`i18n/${lang}.itineraries: ${id} không tồn tại`)
        else if (plan.days.length > days.length) errors.push(`i18n/${lang}.itineraries.${id}: nhiều ngày hơn lịch trình gốc`)
    })
    return errors
}

/* Bản tiếng Anh: cùng luật trường với ko/zh/ja, cộng thêm: điểm đến và lịch trình nào cũng phải có (đủ số ngày) */
function checkEnglish(en, data) {
    const errors = []
    ;['ui', 'html', 'regions', 'categories', 'destinations', 'itineraries'].forEach(k => {
        if (!en[k] || typeof en[k] !== 'object') errors.push(`i18n/en: thiếu mục ${k}`)
    })
    if (errors.length) return errors
    data.destinations.destinations.forEach(d => {
        const e = en.destinations[d.id]
        if (!e) return errors.push(`i18n/en.destinations: thiếu ${d.id}`)
        ;['name', 'province', 'tagline', 'description', 'bestTime', 'duration'].forEach(k => { if (!e[k]) errors.push(`i18n/en.destinations.${d.id}: thiếu ${k}`) })
        ;['highlights', 'gallery', 'foods', 'activities', 'tips'].forEach(k => { if (!e[k]) errors.push(`i18n/en.destinations.${d.id}: thiếu ${k}`) })
        const plan = en.itineraries[d.id]
        const days = data.itineraries.itineraries[d.id]?.days || []
        if (!plan || plan.days.length !== days.length) errors.push(`i18n/en.itineraries.${d.id}: cần ${days.length} ngày`)
        else plan.days.forEach((day, i) => ['title', 'morning', 'afternoon', 'evening'].forEach(k => { if (!day[k]) errors.push(`i18n/en.itineraries.${d.id} ngày ${i + 1}: thiếu ${k}`) }))
    })
    ;['ui', 'html'].forEach(section => Object.entries(en[section]).forEach(([key, value]) => {
        if (typeof value !== 'string' || !value.trim()) errors.push(`i18n/en.${section}: "${key.slice(0, 50)}" để trống`)
        else if (placeholders(key) !== placeholders(value)) errors.push(`i18n/en.${section}: "${key.slice(0, 50)}" sai biến {…}`)
    }))
    const { ui, html, ...content } = en
    return [...errors, ...checkTranslation('en', content, data, en)]
}

/*
 * data/i18n/<lang>/*.json (ko, zh, ja): bản dịch chữ trong các cặp [vi, en] của dữ liệu và mã render (tour, trekking,
 * cẩm nang, lễ hội, trang giới thiệu…) – { "chuỗi tiếng Việt gốc": "bản dịch" }. tools/build.js nạp vào CONTENT_LOCAL
 * khi dựng trang; trang nào còn chuỗi chưa dịch bị noindex (xem node tools/build.js --missing).
 */
const contentPlaceholders = text => [...String(text).matchAll(/\{[^{}]+\}/g)].map(m => m[0]).sort().join(',')
function checkContentTranslations() {
    const errors = []
    if (!fs.existsSync(I18N_DIR)) return errors
    for (const lang of fs.readdirSync(I18N_DIR).filter(f => fs.statSync(path.join(I18N_DIR, f)).isDirectory()).sort()) {
        for (const file of fs.readdirSync(path.join(I18N_DIR, lang)).filter(f => f.endsWith('.json')).sort()) {
            const where = `i18n/${lang}/${file}`
            const json = readJson(path.join(I18N_DIR, lang, file))
            if (!json || typeof json !== 'object' || Array.isArray(json)) { errors.push(`${where}: phải là object { "chuỗi tiếng Việt": "bản dịch" }`); continue }
            Object.entries(json).forEach(([key, value]) => {
                if (typeof value !== 'string' || !value.trim()) errors.push(`${where}: "${key.slice(0, 50)}" để trống`)
                else if (contentPlaceholders(key) !== contentPlaceholders(value)) errors.push(`${where}: "${key.slice(0, 50)}" sai biến {…}`)
            })
        }
    }
    return errors
}

function loadTranslations(data) {
    if (!fs.existsSync(I18N_DIR)) return { translations: {}, errors: [] }
    const en = readJson(path.join(I18N_DIR, 'en.json'))
    const translations = {}
    const errors = checkEnglish(en, data)
    for (const file of fs.readdirSync(I18N_DIR).filter(f => f.endsWith('.json') && f !== 'en.json').sort()) {
        const lang = file.replace(/\.json$/, '')
        translations[lang] = readJson(path.join(I18N_DIR, file))
        errors.push(...checkTranslation(lang, translations[lang], data, en))
    }
    errors.push(...checkContentTranslations())
    return { en, translations, errors }
}

function generateEnglish(en) {
    return '/*=============== SINH TỰ ĐỘNG TỪ data/i18n/en.json – KHÔNG SỬA TAY ===============*/\n' +
        '/*\n * Bản dịch tiếng Anh: ui (chuỗi giao diện qua t(\'...\'), khóa là câu tiếng Việt gốc), html (HTML tĩnh – build.js thay\n' +
        ' * khi sinh trang /en/), regions, categories, destinations / itineraries (chỉ các trường có chữ). Sửa trong data/i18n/en.json.\n */\n' +
        `const TRANSLATION_EN = ${JSON.stringify(en)}\n`
}

function generateTranslation(lang, json) {
    return `/*=============== SINH TỰ ĐỘNG TỪ data/i18n/${lang}.json – KHÔNG SỬA TAY ===============*/\n` +
        '/* Bản dịch phủ lên TRANSLATION_EN (assets/js/i18n.js) – chuỗi chưa dịch hiện tiếng Anh. */\n' +
        `const TRANSLATION_LOCAL = ${JSON.stringify(json)}\n`
}

function main() {
    const checkOnly = process.argv.includes('--check')
    const { data, errors } = loadAndValidate()
    if (errors.length) {
        console.error(`❌ Dữ liệu không hợp lệ (${errors.length} lỗi):`)
        errors.forEach(e => console.error(`  - ${e}`))
        process.exit(1)
    }
    const { en, translations, errors: i18nErrors } = loadTranslations(data)
    if (i18nErrors.length) {
        console.error(`❌ Bản dịch không hợp lệ (${i18nErrors.length} lỗi):`)
        i18nErrors.slice(0, 30).forEach(e => console.error(`  - ${e}`))
        process.exit(1)
    }
    if (checkOnly) {
        console.log('✅ Dữ liệu hợp lệ theo schema')
        return
    }
    for (const name of Object.keys(DATASETS)) {
        fs.writeFileSync(path.join(OUT_DIR, `${name}.js`), generate(name, data[name]))
    }
    fs.writeFileSync(path.join(OUT_DIR, 'en.js'), generateEnglish(en))
    fs.rmSync(I18N_OUT, { recursive: true, force: true })
    fs.mkdirSync(I18N_OUT, { recursive: true })
    Object.entries(translations).forEach(([lang, json]) => fs.writeFileSync(path.join(I18N_OUT, `${lang}.js`), generateTranslation(lang, json)))
    console.log(`✅ Dữ liệu hợp lệ – đã sinh ${Object.keys(DATASETS).length} file assets/js/data/*.js`)
}

if (require.main === module) main()

module.exports = { loadAndValidate, loadTranslations, DATASETS }
