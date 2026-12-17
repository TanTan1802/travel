/*==================== HÀM DÙNG CHUNG CHO MỌI TRANG ====================*/
/*
 * Tách khỏi các file dữ liệu (assets/js/data/*.js giờ được sinh tự động từ data/*.json).
 * Nạp ngay sau assets/js/data/destinations.js.
 */

/*---------- Ảnh Wikimedia Commons / ảnh đã tải về repo ----------*/
/*
 * Ảnh được lấy từ Wikimedia Commons (giấy phép Creative Commons).
 * Mỗi ảnh chỉ cần khai báo đúng tên file trên Commons; hàm wikiImg() sẽ tạo
 * đường dẫn tới bản thu nhỏ độ phân giải cao, còn wikiPage() trỏ về trang
 * thông tin bản quyền của ảnh.
 */
const WIKI_BASE = 'https://commons.wikimedia.org/wiki/'

/* Đường dẫn gốc của site so với trang hiện tại (vd: "../../" cho trang diem-den/<id>/) */
const SITE_ROOT = (typeof window !== 'undefined' && window.SITE_ROOT) || ''

/*
 * Ảnh đã tải về máy (sinh bởi tools/download-images.js, khai báo trong local-images.js)
 * được ưu tiên dùng; nếu chưa có thì lấy trực tiếp từ Wikimedia Commons.
 */
const localImage = file => (typeof LOCAL_IMAGES !== 'undefined' && LOCAL_IMAGES[file]) || null

function wikiImg(file, width = 1280) {
    const local = localImage(file)
    if (local) return SITE_ROOT + (width > 960 ? local.lg : width > 500 && local.sm ? local.sm : local.xs || local.sm)
    return `${WIKI_BASE}Special:FilePath/${encodeURIComponent(file)}?width=${width}`
}

/*
 * srcset cho ảnh đã tối ưu (WebP 480/960/1920 theo cạnh dài, ảnh bìa thêm 1280/1600) – trình duyệt tự chọn ảnh vừa với màn hình.
 * Mô tả bằng chiều rộng thật (ảnh dọc/ảnh gốc nhỏ hẹp hơn 480/960/1920), bỏ cỡ trùng nhau.
 * maxBox: bỏ các cỡ lớn hơn (ảnh thẻ / ảnh nhỏ không cần bản 1920 – nặng gấp ~3 bản 960 trên màn hình mật độ cao).
 */
function wikiSrcset(file, maxBox = 1920) {
    const local = localImage(file)
    if (!local || !local.xs) return ''
    const long = Math.max(local.w || 0, local.h || 0)
    const widthAt = box => (!long || long <= box ? local.w || box : Math.round(local.w * box / long))
    const seen = new Set()
    /* md / xl (1280 / 1600): chỉ ảnh bìa có (tools/optimize-images.js) – máy tính 1280 – 1600px không phải tải bản 1920 */
    return [['xs', 480], ['sm', 960], ['md', 1280], ['xl', 1600], ['lg', 1920]]
        .filter(([key, box]) => box <= maxBox && local[key])
        .map(([key, box]) => [key, widthAt(box)])
        .filter(([, w]) => !seen.has(w) && seen.add(w))
        .map(([key, w]) => `${SITE_ROOT}${local[key]} ${w}w`).join(', ')
}

/* Chiều rộng hiển thị ước tính theo vị trí ảnh (data-width) */
function imageSizes(width) {
    if (width >= 1920) return '100vw'
    if (width >= 960) return '(max-width: 768px) 100vw, 50vw'
    return '(max-width: 768px) 50vw, 320px'
}

function wikiPage(file) {
    return `${WIKI_BASE}File:${encodeURIComponent(file.replace(/ /g, '_'))}`
}

/*---------- Điểm đến ----------*/
function getDestination(id) {
    return DESTINATIONS.find(d => d.id === id)
}

/* Khoảng cách đường chim bay (km) giữa hai điểm đến – công thức Haversine */
function distanceKm(a, b) {
    const rad = deg => deg * Math.PI / 180
    const dLat = rad(b.lat - a.lat)
    const dLng = rad(b.lng - a.lng)
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
    return 2 * 6371 * Math.asin(Math.sqrt(h))
}

/* Các điểm đến gần nhất, kèm khoảng cách */
function nearestDestinations(dest, count = 3) {
    return DESTINATIONS
        .filter(d => d.id !== dest.id)
        .map(d => ({ d, km: distanceKm(dest, d) }))
        .sort((a, b) => a.km - b.km)
        .slice(0, count)
}

/*=============== ẢNH NHIỀU TẦNG DỰ PHÒNG ===============*/
/* Ảnh đại diện của điểm đến: nếu ảnh bìa lỗi sẽ lần lượt thử các ảnh trong gallery */
function heroCandidates(dest) {
    return [dest.hero, ...dest.gallery.map(g => g.file)]
}

/* Chuỗi dùng cho thuộc tính data-wiki (các ảnh dự phòng ngăn cách bởi "|") */
function wikiAttr(files) {
    return (Array.isArray(files) ? files : [files]).join('|').replace(/"/g, '&quot;')
}

function markImgFallback(img) {
    img.classList.add('img--hidden')
    const box = (img.closest('picture') || img).parentElement
    if (box) box.classList.add('img-fallback')
    img.dispatchEvent(new CustomEvent('wiki:failed', { bubbles: true }))
}

/*
 * Gán src cho các <img data-wiki="a.jpg|b.jpg" data-width="1280">.
 * Khi một ảnh lỗi, tự động chuyển sang ảnh kế tiếp; hết ảnh thì hiện khung thay thế.
 */
function hydrateWikiImages(root = document) {
    root.querySelectorAll('img[data-wiki]:not([data-hydrated])').forEach(img => {
        const files = img.dataset.wiki.split('|').filter(Boolean)
        const width = Number(img.dataset.width) || 1280
        let index = 0

        img.dataset.hydrated = ''
        /*
         * Điện thoại (màn hình ≤ 768px) dùng tối đa bản 960: mật độ điểm ảnh 2,5 – 3 khiến trình duyệt chọn bản 1920
         * (~3 lần dung lượng) cho thẻ chỉ rộng 300 – 400px. Màn hình lớn giữ đủ các cỡ.
         * Ảnh bìa (data-priority) giữ nguyên srcset đã ghi sẵn lúc build (bản cho màn hình nhỏ nằm ở <source>).
         */
        const maxBox = 'priority' in img.dataset || window.innerWidth > 768 ? 1920 : 960
        /* Ảnh bìa trong <picture> (ghi sẵn lúc build): đổi ảnh dự phòng thì đổi cả <source> cho màn hình nhỏ */
        const source = img.parentElement && img.parentElement.tagName === 'PICTURE' ? img.parentElement.querySelector('source') : null
        const load = file => {
            if (source) {
                const small = wikiSrcset(file, 960)
                if (small) source.srcset = small
                else source.remove()
            }
            const srcset = wikiSrcset(file, maxBox)
            if (srcset) {
                img.sizes = img.dataset.sizes || imageSizes(width)
                img.srcset = srcset
            } else {
                img.removeAttribute('srcset')
            }
            img.src = wikiImg(file, width)
        }

        img.addEventListener('error', () => {
            index++
            if (index < files.length) load(files[index])
            else markImgFallback(img)
        })
        if (!img.hasAttribute('decoding')) img.decoding = 'async'
        if ('priority' in img.dataset) img.fetchPriority = 'high'
        else if (!img.hasAttribute('loading')) img.loading = 'lazy'
        /* Ảnh bìa đã có src/srcset ghi sẵn lúc build (hoặc do script mùa đổi): không gán lại – gán lại làm trình duyệt
           vẽ lại ảnh sau khi JavaScript chạy, LCP bị tính muộn. Ảnh lỗi vẫn chuyển sang ảnh dự phòng như thường. */
        if ('priority' in img.dataset && img.getAttribute('src')) {
            /* Ảnh đã lỗi trước khi script chạy (sự kiện error đã qua): chuyển ngay sang ảnh dự phòng */
            if (img.complete && !img.naturalWidth) img.dispatchEvent(new Event('error'))
            return
        }
        load(files[0])
    })
}

/*---------- Lễ hội & sự kiện (dữ liệu: EVENTS, EVENT_TYPES) ----------*/
/* 'MM-DD' của một ngày ISO */
const monthDay = iso => iso.slice(5, 10)

/* Sự kiện có diễn ra vào ngày ISO này không */
function eventOnDate(e, iso) {
    if (e.dates) {
        const md = monthDay(iso)
        return md >= e.dates[0] && md <= e.dates[1]
    }
    return e.months.includes(Number(iso.slice(5, 7)))
}

/* Sự kiện có trong tháng này không (dates được tính theo tháng bắt đầu → kết thúc) */
function eventInMonth(e, month) {
    if (e.months) return e.months.includes(month)
    const from = Number(e.dates[0].slice(0, 2))
    const to = Number(e.dates[1].slice(0, 2))
    return month >= from && month <= to
}

const eventAt = (e, destId) => e.where === 'all' || e.where.includes(destId)

/* Tháng đại diện để sắp xếp và hiển thị */
const eventMonths = e => (e.months ? e.months : Array.from(
    { length: Number(e.dates[1].slice(0, 2)) - Number(e.dates[0].slice(0, 2)) + 1 },
    (_, i) => Number(e.dates[0].slice(0, 2)) + i,
))

/*---------- Âm lịch → dương lịch (thuật toán Hồ Ngọc Đức, múi giờ +7) ----------*/
const jdFromDate = (dd, mm, yy) => {
    const a = Math.floor((14 - mm) / 12), y = yy + 4800 - a, m = mm + 12 * a - 3
    let jd = dd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045
    if (jd < 2299161) jd = dd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083
    return jd
}
function jdToIso(jd) {
    const a = jd + 32044, b = Math.floor((4 * a + 3) / 146097), c = a - Math.floor(b * 146097 / 4)
    const d = Math.floor((4 * c + 3) / 1461), e = c - Math.floor(1461 * d / 4), m = Math.floor((5 * e + 2) / 153)
    const day = e - Math.floor((153 * m + 2) / 5) + 1, month = m + 3 - 12 * Math.floor(m / 10)
    const year = b * 100 + d - 4800 + Math.floor(m / 10)
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}
function newMoonDay(k, tz = 7) {
    const T = k / 1236.85, T2 = T * T, T3 = T2 * T, dr = Math.PI / 180
    let Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3
    Jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr)
    const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3
    const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3
    const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3
    let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M)
    C1 = C1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr) - 0.0004 * Math.sin(dr * 3 * Mpr)
    C1 = C1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr)) - 0.0074 * Math.sin(dr * (M - Mpr))
    C1 = C1 + 0.0004 * Math.sin(dr * (2 * F + M)) - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr))
    C1 = C1 + 0.0010 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M))
    const deltat = T < -11 ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3
        : -0.000278 + 0.000265 * T + 0.000262 * T2
    return Math.floor(Jd1 + C1 - deltat + 0.5 + tz / 24)
}
function sunLongitude(jdn, tz = 7) {
    const T = (jdn - 2451545.5 - tz / 24) / 36525, T2 = T * T, dr = Math.PI / 180
    const M = 357.52910 + 35999.05030 * T - 0.0001559 * T2 - 0.00000048 * T * T2
    const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2
    let DL = (1.914600 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M)
    DL += (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.000290 * Math.sin(dr * 3 * M)
    let L = (L0 + DL) * dr
    L -= Math.PI * 2 * Math.floor(L / (Math.PI * 2))
    return Math.floor(L / Math.PI * 6)
}
function lunarMonth11(yy) {
    const off = jdFromDate(31, 12, yy) - 2415021
    const k = Math.floor(off / 29.530588853)
    let nm = newMoonDay(k)
    if (sunLongitude(nm) >= 9) nm = newMoonDay(k - 1)
    return nm
}
function leapMonthOffset(a11) {
    const k = Math.floor((a11 - 2415021.076998695) / 29.530588853 + 0.5)
    let last, i = 1, arc = sunLongitude(newMoonDay(k + i))
    do { last = arc; i++; arc = sunLongitude(newMoonDay(k + i)) } while (arc !== last && i < 14)
    return i - 1
}
/* Ngày âm (không tính tháng nhuận) của năm âm lịch lunarYear → 'YYYY-MM-DD'. Ngày 30 ở tháng thiếu lùi về 29. */
function lunarToSolar(day, month, lunarYear) {
    let a11, b11
    if (month < 11) { a11 = lunarMonth11(lunarYear - 1); b11 = lunarMonth11(lunarYear) } else { a11 = lunarMonth11(lunarYear); b11 = lunarMonth11(lunarYear + 1) }
    const k = Math.floor(0.5 + (a11 - 2415021.076998695) / 29.530588853)
    let off = month - 11
    if (off < 0) off += 12
    if (b11 - a11 > 365) {
        if (off >= leapMonthOffset(a11)) off += 1
    }
    const start = newMoonDay(k + off), next = newMoonDay(k + off + 1)
    return jdToIso(start + Math.min(day, next - start) - 1)
}

/* Lần diễn ra tới (tính từ ngày ISO today) của sự kiện có ngày cụ thể: dates (dương) hoặc lunarDates (âm). */
/* Khoảng ngày dương của sự kiện trong năm y (âm lịch: năm âm y); không có ngày cụ thể → null */
function eventRange(e, y) {
    if (e.lunarDates) {
        const [a, b] = e.lunarDates.map(md => md.split('-').map(Number))
        return { start: lunarToSolar(a[1], a[0], y), end: lunarToSolar(b[1], b[0], y), lunar: true }
    }
    if (e.dates) return { start: `${y}-${e.dates[0]}`, end: `${y}-${e.dates[1]}`, lunar: false }
    return null
}

function eventNextDates(e, today) {
    const year = Number(today.slice(0, 4))
    for (const y of [year - 1, year, year + 1]) {
        const r = eventRange(e, y)
        if (!r) return null
        if (r.end >= today) return r
    }
    return null
}

/* Sự kiện riêng của điểm đến (không gồm nghỉ lễ toàn quốc), sắp theo tháng */
function destinationEvents(destId, { includeNational = false } = {}) {
    return EVENTS
        .filter(e => (includeNational ? eventAt(e, destId) : e.where !== 'all' && e.where.includes(destId)))
        .sort((a, b) => eventMonths(a)[0] - eventMonths(b)[0])
}

/* Sự kiện trùng các ngày (hoặc tháng) của một chuyến đi tại điểm đến */
function eventsForTrip(destId, { dates = [], month = 0 } = {}) {
    return EVENTS.filter(e => eventAt(e, destId) && (dates.length
        ? dates.some(d => eventOnDate(e, d))
        : month && eventInMonth(e, month)))
}
