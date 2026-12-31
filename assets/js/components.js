/*==================== THÀNH PHẦN DÙNG CHUNG ====================*/
/* Trang tĩnh của điểm đến (sinh bởi `npm run build`) */
const destinationUrl = id => `${SITE_ROOT}${LANG_PREFIX}diem-den/${encodeURIComponent(id)}/index.html`

/* Trang lập kế hoạch chuyến đi (tham số tùy chọn, ví dụ '?p=hue.2') */
const plannerUrl = (suffix = '') => `${SITE_ROOT}${LANG_PREFIX}ke-hoach/index.html${suffix}`

/* Trang chủ của ngôn ngữ hiện tại */
const homeUrl = (suffix = '') => `${SITE_ROOT}${LANG_PREFIX}index.html${suffix}`

applyTranslations()

/* Định dạng tiền VND theo ngôn ngữ: 2.400.000đ (vi) / 2,400,000 VND (ngôn ngữ khác) */
function formatVnd(amount) {
    const grouped = String(Math.round(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, LANG === 'vi' ? '.' : ',')
    return LANG === 'vi' ? `${grouped}đ` : `${grouped} VND`
}

/* Số tiền dạng HTML: đơn vị (đ / VND) nhỏ hơn con số – dùng cho số tiền nổi bật */
function priceHtml(amount) {
    const text = formatVnd(amount)
    const unit = LANG === 'vi' ? 'đ' : ' VND'
    return `${text.slice(0, -unit.length)}<span class="price__unit">${unit.trim()}</span>`
}

/* Thẻ điểm đến – dùng ở trang chủ và mục "Điểm đến cùng vùng" */
function favoriteButton(id, { withLabel = false } = {}) {
    return `
        <button type="button" class="fav-btn${withLabel ? ' fav-btn--labeled' : ''}" data-favorite="${id}" aria-pressed="false" title="${t('Lưu vào yêu thích')}">
            <i class="ri-heart-3-line fav-btn__off"></i><i class="ri-heart-3-fill fav-btn__on"></i>
            ${withLabel ? `<span class="fav-btn__label">${t('Lưu yêu thích')}</span>` : ''}
        </button>
    `
}


/*==================== BỘ TRẠNG THÁI CHUẨN (đang tải · trống · lỗi · ngoại tuyến) ====================*/
/*
 * Mọi khối cần mạng (thời tiết, bản đồ, dự báo…) dùng chung 4 mẫu này để không bao giờ còn khối trống:
 *   loading  – khung xương (skeleton) giữ chỗ, không nhảy bố cục
 *   empty    – không có dữ liệu: nói rõ và chỉ việc làm tiếp
 *   error    – tải lỗi: nói chuyện gì xảy ra + nút Thử lại (data-state-retry) / liên kết thay thế
 *   offline  – máy đang không có mạng (navigator.onLine = false): nội dung đã lưu vẫn dùng được
 * kind 'error' tự đổi sang 'offline' khi trình duyệt báo mất mạng.
 */
const STATE_ICONS = { empty: 'ri-inbox-line', error: 'ri-error-warning-line', offline: 'ri-wifi-off-line' }

function stateBlock(kind, { title = '', text = '', retry = false, link = null, icon = '', lines = 3, compact = false } = {}) {
    if (kind === 'error' && typeof navigator !== 'undefined' && navigator.onLine === false) {
        kind = 'offline'
        title = t('Bạn đang ngoại tuyến')
        text = t('Phần này cần mạng. Khi có mạng lại, bấm Thử lại.')
    }
    const cls = `state state--${kind}${compact ? ' state--compact' : ''}`
    if (kind === 'loading') {
        return `<div class="${cls}" aria-busy="true">
            ${Array.from({ length: lines }, (_, i) => `<span class="state__bone" style="--w:${[92, 74, 58, 80][i % 4]}%"></span>`).join('')}
            <span class="visually-hidden">${title || t('Đang tải…')}</span>
        </div>`
    }
    const actions = [
        retry ? `<button type="button" class="chip" data-state-retry><i class="ri-refresh-line" aria-hidden="true"></i> ${t('Thử lại')}</button>` : '',
        link ? `<a href="${link.href}">${link.label} <i class="ri-arrow-right-line" aria-hidden="true"></i></a>` : '',
    ].filter(Boolean).join('')
    return `<div class="${cls}" role="${kind === 'empty' ? 'note' : 'status'}">
        <i class="${icon || STATE_ICONS[kind]} state__icon" aria-hidden="true"></i>
        ${title ? `<strong class="state__title">${title}</strong>` : ''}
        ${text ? `<p class="state__text">${text}</p>` : ''}
        ${actions ? `<p class="state__actions">${actions}</p>` : ''}
    </div>`
}

/* Gắn nút Thử lại của stateBlock vào hàm tải lại (một lần – khối được vẽ lại sau mỗi lần thử) */
function onStateRetry(el, reload) {
    el.querySelector('[data-state-retry]')?.addEventListener('click', reload, { once: true })
}

/* Nút "Thêm vào kế hoạch" ở chân thẻ (ngoài liên kết của thẻ): thêm ngay, không phải mở trang chi tiết; đã thêm → mở kế hoạch */
function cardPlanButton(id, name) {
    return `
        <button type="button" class="card-plan" data-plan-add="${id}" data-plan-name="${name}" aria-label="${t('Thêm vào kế hoạch: {name}', { name })}">
            <i class="ri-add-line card-plan__off" aria-hidden="true"></i><i class="ri-check-line card-plan__on" aria-hidden="true"></i>
            <span class="card-plan__label">${t('Thêm vào kế hoạch')}</span>
        </button>
    `
}

/*==================== BADGE "ĐI CÓ TRÁCH NHIỆM" ====================*/
/*
 * Ba tầng badge theo độ mạnh của bằng chứng – bằng chứng càng mạnh, badge càng "đặc":
 * - cert: chứng nhận của bên thứ ba (Travelife, Green Key, Bông Sen Xanh, VITA Green, bộ tiêu chí tỉnh) – nền xanh đặc.
 * - self: Việt Travel đánh giá (Cộng đồng, Eco) và badge tổng hợp của điểm đến – nền xanh nhạt, viền liền.
 * - data: tính từ dữ liệu (Đi tàu được, Không khai thác động vật, Nhóm nhỏ) – nền trong, viền nét đứt.
 * Chứng nhận chỉ hiện khi còn hạn và được xác minh trong 12 tháng gần nhất – quá hạn thì tự ẩn.
 */
const CERT_SCHEMES = {
    'travelife': { name: 'Travelife', icon: 'ri-shield-check-line', third: true },
    'green-key': { name: 'Green Key', icon: 'ri-shield-check-line', third: true },
    'bong-sen-xanh': { name: ['Bông Sen Xanh', 'Green Lotus'], icon: 'ri-shield-check-line', third: true },
    'vita-green': { name: 'VITA Green', icon: 'ri-shield-check-line', third: true },
    'tinh-da-nang': { name: ['Lưu trú xanh Đà Nẵng', 'Da Nang green lodging'], icon: 'ri-shield-check-line', third: true },
    'cong-dong': { name: ['Cộng đồng', 'Community-run'], icon: 'ri-community-line', third: false },
    'eco': { name: 'Eco', icon: 'ri-leaf-line', third: false },
}
const CERT_MAX_AGE_MONTHS = 12
const BADGE_TIERS = ['cert', 'self', 'data']
const monthNumber = ym => { const [y, m] = ym.split('-').map(Number); return y * 12 + m - 1 }

/* Chứng nhận còn hiệu lực tại thời điểm today: đã xác minh, chưa quá 12 tháng, chưa hết hạn */
function activeCertifications(list = [], today = new Date()) {
    const now = today.getFullYear() * 12 + today.getMonth()
    return list.filter(c => CERT_SCHEMES[c.scheme]
        && monthNumber(c.verifiedAt) <= now
        && now - monthNumber(c.verifiedAt) < CERT_MAX_AGE_MONTHS
        && (!c.expires || monthNumber(c.expires) >= now))
}

const monthYear = ym => { const [y, m] = ym.split('-'); return `${Number(m)}/${y}` }

function ecoBadge({ icon, label, title = '', tier = 'cert', href = '', until = '' }) {
    const cls = `eco-badge eco-badge--${BADGE_TIERS.includes(tier) ? tier : 'cert'}`
    const inner = `<i class="${icon}" aria-hidden="true"></i> ${label}`
    const tip = `${title ? ` title="${title}"` : ''}${until ? ` data-until="${until}"` : ''}`
    return href
        ? `<a class="${cls}" href="${href}" target="_blank" rel="noopener"${tip}>${inner}</a>`
        : `<span class="${cls}"${tip}>${inner}</span>`
}

/* Tháng cuối cùng chứng nhận còn được hiện (YYYY-MM): sớm hơn giữa "xác minh + 11 tháng" và "hết hạn" */
function certUntil(c) {
    const last = Math.min(monthNumber(c.verifiedAt) + CERT_MAX_AGE_MONTHS - 1, c.expires ? monthNumber(c.expires) : Infinity)
    return `${Math.floor(last / 12)}-${String(last % 12 + 1).padStart(2, '0')}`
}

/* Trang tĩnh build từ trước: ẩn phần tử có data-until đã qua (badge hết hạn khi chưa kịp build lại) */
function pruneExpiredBadges(root = document, today = new Date()) {
    const now = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
    root.querySelectorAll('[data-until]').forEach(el => { if (el.dataset.until < now) el.remove() })
}

/* Badge cho danh sách chứng nhận (chỗ ở, trải nghiệm): link tới trang tra cứu của tổ chức cấp */
const certBadges = (list, today) => activeCertifications(list, today)
    .sort((a, b) => CERT_SCHEMES[b.scheme].third - CERT_SCHEMES[a.scheme].third)
    .map(c => {
    const scheme = CERT_SCHEMES[c.scheme]
    const name = `${pickLang(scheme.name)}${c.level ? ` ${c.level}` : ''}`
    const title = scheme.third
        ? t('{name} · Việt Travel xác minh {date}', { name, date: monthYear(c.verifiedAt) })
        : t('{name} · Việt Travel đánh giá {date}', { name, date: monthYear(c.verifiedAt) })
    return ecoBadge({ icon: scheme.icon, label: name, title, tier: scheme.third ? 'cert' : 'self', href: c.proof, until: certUntil(c) })
})

/* Ga tàu hỏa gần điểm đến: DEST_RAIL (sinh khi build cho trang không nạp PLACES) hoặc PLACES */
const railStationOf = id => (typeof DEST_RAIL !== 'undefined' && DEST_RAIL[id]) || (placesOf(id) || {}).rail || ''

/*
 * Chỗ ở xanh của điểm đến: { certified, community, eco } = tháng cuối còn hiện (YYYY-MM) của chứng nhận bên thứ ba /
 * đánh giá "Cộng đồng" / đánh giá "Eco" còn hiệu lực, '' nếu không có. DEST_GREEN sinh khi build cho trang không nạp PLACES.
 */
const ymNow = (today = new Date()) => `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
function destGreen(id, today = new Date()) {
    const now = ymNow(today)
    if (typeof DEST_GREEN !== 'undefined' && typeof PLACES === 'undefined') {
        const g = DEST_GREEN[id] || {}
        const live = key => (g[key] >= now ? g[key] : '')
        return { certified: live('certified'), community: live('community'), eco: live('eco') }
    }
    const certs = ((placesOf(id) || {}).stays || []).flatMap(st => activeCertifications(st.certifications || [], today))
    const latest = list => list.map(certUntil).sort().pop() || ''
    return {
        certified: latest(certs.filter(c => CERT_SCHEMES[c.scheme].third)),
        community: latest(certs.filter(c => c.scheme === 'cong-dong')),
        eco: latest(certs.filter(c => c.scheme === 'eco')),
    }
}

/*
 * Badge của điểm đến, xếp theo độ mạnh của bằng chứng: chỗ ở có chứng nhận → lựa chọn cộng đồng / Eco → đi tàu được.
 * Badge tổng hợp (chỗ ở có chứng nhận) không dùng nền đặc – nền đặc chỉ dành cho chính chứng nhận, ở thẻ chỗ ở.
 */
function destinationBadges(d) {
    const station = railStationOf(d.id)
    const green = destGreen(d.id)
    return [
        green.certified && ecoBadge({ icon: 'ri-shield-check-line', label: t('Chỗ ở có chứng nhận'), title: t('Có chỗ ở mang chứng nhận bền vững của tổ chức độc lập, Việt Travel đã xác minh'), tier: 'self', until: green.certified }),
        green.community && ecoBadge({ icon: 'ri-community-line', label: t('Có lựa chọn cộng đồng'), title: t('Có chỗ ở do người địa phương điều hành, Việt Travel đã đánh giá'), tier: 'self', until: green.community }),
        green.eco && ecoBadge({ icon: 'ri-leaf-line', label: t('Có lựa chọn Eco'), title: t('Có chỗ ở đạt tiêu chí Eco công khai, Việt Travel đã đánh giá'), tier: 'self', until: green.eco }),
        station && ecoBadge({ icon: 'ri-train-line', label: t('Đi tàu được'), title: t('Có tàu hỏa tới ga {station}', { station }), tier: 'data' }),
    ].filter(Boolean)
}

/*
 * Đếm tổng hợp lượt dùng tính năng xanh: chỉ gửi tên sự kiện (không trang, không mã người dùng) tới
 * SITE_CONFIG.metricsEndpoint; để trống thì không gửi. text/plain để không cần preflight CORS.
 */
const METRIC_EVENTS = ['badge', 'green-filter', 'train-switch']
function trackMetric(e) {
    const url = typeof SITE_CONFIG !== 'undefined' && SITE_CONFIG.metricsEndpoint
    if (!url || !METRIC_EVENTS.includes(e) || typeof navigator === 'undefined' || !navigator.sendBeacon) return false
    try { return navigator.sendBeacon(url, new Blob([JSON.stringify({ e })], { type: 'text/plain' })) } catch { return false }
}

/*
 * Thẻ chỉ hiện tối đa 2 badge, phần còn lại gộp thành "+n". Thẻ ngang trên điện thoại chỉ đủ chỗ 1 badge: thêm sẵn
 * "+n" bản hẹp (eco-badge--more-sm, ẩn mặc định) để CSS đổi khi cần.
 */
const BADGES_ON_CARD = 2
const moreBadge = (n, cls = '') => `<span class="eco-badge eco-badge--more${cls}">+${n}</span>`
const badgeRow = (badges, cls) => (badges.length
    ? `<div class="${cls}">${badges.slice(0, BADGES_ON_CARD).join('')}${badges.length > 1 ? moreBadge(badges.length - 1, ' eco-badge--more-sm') : ''}${badges.length > BADGES_ON_CARD ? moreBadge(badges.length - BADGES_ON_CARD) : ''}</div>`
    : '')

/* Tháng đẹp dạng gọn: [10,11,12,1,2] → "T10–T2"; nhiều đoạn → "T1–T3, T9–T12"; đủ 12 tháng → "Quanh năm" */
function monthsRangeText(months) {
    const set = new Set(months || [])
    if (!set.size) return ''
    if (set.size >= 12) return t('Quanh năm')
    const prev = m => (m === 1 ? 12 : m - 1)
    const next = m => (m === 12 ? 1 : m + 1)
    return [...set].filter(m => !set.has(prev(m))).sort((x, y) => x - y).map(start => {
        let end = start
        while (set.has(next(end))) end = next(end)
        return start === end ? monthShort(start) : `${monthShort(start)}–${monthShort(end)}`
    }).join(', ')
}

/* Chi phí 3 ngày 2 đêm / người, mức tiết kiệm: DEST_COSTS (sinh khi build) hoặc tính lại khi có dữ liệu điểm đến; không có thì bỏ trống */
function cardCost(id) {
    if (typeof DEST_COSTS !== 'undefined' && DEST_COSTS[id]) return DEST_COSTS[id][0]
    if (!placesOf(id)) return 0
    try { return tripCost(id, 3, 'saving').total } catch { return 0 }
}

function destinationCard(d, hint = '', hintIcon = 'ri-search-line') {
    const best = monthsRangeText(d.bestMonths)
    const cost = cardCost(d.id)
    return `
        <div class="dest-card-wrap">
            <a href="${destinationUrl(d.id)}" class="dest-card">
                <div class="dest-card__media">
                    <img data-wiki="${wikiAttr(heroCandidates(d))}" data-width="960" data-sizes="(max-width: 576px) calc(100vw - 32px), (max-width: 1024px) 46vw, 360px" alt="${d.name}" class="dest-card__img" loading="lazy">
                    <span class="dest-card__region">${REGIONS[d.region]}</span>
                    <span class="dest-card__rating"><i class="ri-star-fill"></i> ${d.rating.toFixed(1)}</span>
                </div>
                <div class="dest-card__body">
                    <h3 class="dest-card__title">${d.name}</h3>
                    <span class="dest-card__province"><i class="ri-map-pin-2-line"></i> <span>${d.province}<span class="dest-card__region-text"> · ${REGIONS[d.region]}</span></span></span>
                    ${badgeRow(destinationBadges(d), 'dest-card__badges')}
                    ${best || cost ? `<div class="dest-card__meta">
                        ${best ? `<span><i class="ri-sun-line"></i> ${t('Đẹp nhất: {m}', { m: best })}</span>` : ''}
                        ${cost ? `<span><i class="ri-wallet-3-line"></i> ${t('Từ {cost} / 3 ngày', { cost: formatVnd(cost) })}</span>` : ''}
                    </div>` : ''}
                    ${hint ? `<span class="dest-card__hint${hintIcon === 'ri-leaf-line' ? ' dest-card__hint--eco' : ''}"><i class="${hintIcon}"></i> ${hint}</span>` : ''}
                    <p class="dest-card__tagline">${d.tagline}</p>
                    <div class="dest-card__tags">
                        ${d.categories.map(c => `<span class="tag">${CATEGORIES[c]}</span>`).join('')}
                    </div>
                </div>
            </a>
            ${favoriteButton(d.id)}
            ${cardPlanButton(d.id, d.name)}
        </div>
    `
}

/*==================== QUÁN ĂN, LƯU TRÚ & ĐẶT CHỖ ====================*/
/*
 * Chọn chuỗi theo ngôn ngữ từ cặp [vi, en] (chuỗi thường giữ nguyên). Trang ko/zh/ja: bản dịch trong CONTENT_LOCAL
 * (data/i18n/<lang>/*.json, khóa là chuỗi tiếng Việt – tools/build.js nạp khi build) nếu có, không thì tiếng Anh.
 * Khi build, cặp phải dùng tiếng Anh thay cho bản dịch được ghi vào CONTENT_MISSING (Map vi → en) để trang đó bị gắn noindex
 * (cặp hai bản giống nhau – tên riêng – không tính). Câu có số / link thay đổi: dùng biến {tên} (xem dưới) để khóa dịch cố định.
 */
const pickPair = pair => {
    if (LANG === 'vi') return pair[0]
    const local = typeof CONTENT_LOCAL !== 'undefined' && CONTENT_LOCAL[pair[0]]
    if (local) return local
    if (typeof CONTENT_MISSING !== 'undefined' && pair[1] && pair[1] !== pair[0]) CONTENT_MISSING.set(pair[0], pair[1])
    return pair[1] || pair[0]
}
/* Phần tử thứ ba (tùy chọn) là biến điền vào {tên} sau khi chọn bản dịch: giá trị thường, hoặc [bản vi, bản ngôn ngữ khác] */
const pickLang = pair => {
    if (!Array.isArray(pair)) return pair
    const text = pickPair(pair)
    const vars = pair[2]
    if (!vars) return text
    return text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? (Array.isArray(vars[k]) ? vars[k][LANG === 'vi' ? 0 : 1] : vars[k]) : m))
}

const placesOf = id => (typeof PLACES !== 'undefined' && PLACES[id]) || null

/* 45000 → 45k · 1200000 → 1,2tr (vi) / 1.2M (ngôn ngữ khác) */
function shortVnd(n) {
    if (n >= 1000000) {
        const m = String(Math.round(n / 100000) / 10)
        return LANG === 'vi' ? `${m.replace('.', ',')}tr` : `${m}M`
    }
    return `${Math.round(n / 1000)}k`
}
/* Quy tắc mã đối tác (SITE_CONFIG.affiliate) khớp với tên miền của link: { wrap } | { params } | null */
function affiliateRule(url) {
    const aff = typeof SITE_CONFIG !== 'undefined' && SITE_CONFIG.affiliate
    if (!aff) return null
    let host = ''
    try { host = new URL(url).hostname.replace(/^www\./, '') } catch { return null }
    const match = rules => Object.entries(rules || {}).find(([h, v]) => v && (host === h || host.endsWith(`.${h}`)))
    const wrap = match(aff.wrap)
    if (wrap) return { wrap: wrap[1] }
    const params = match(aff.params)
    return params ? { params: params[1] } : null
}
/* Link đặt chỗ có mã đối tác – không có mã thì giữ nguyên link */
function affiliateUrl(url) {
    const rule = affiliateRule(url)
    if (!rule) return url
    if (rule.wrap) return rule.wrap.replace('{url}', encodeURIComponent(url))
    return `${url}${url.includes('?') ? '&' : '?'}${rule.params.replace(/^[?&]/, '')}`
}
const affiliateActive = () => {
    const aff = typeof SITE_CONFIG !== 'undefined' && SITE_CONFIG.affiliate
    return Boolean(aff && [...Object.values(aff.params || {}), ...Object.values(aff.wrap || {})].some(Boolean))
}
/* Link đã gắn mã đối tác: link bọc (wrap) hoặc có chuỗi params ở cuối */
function isAffiliateLink(url) {
    const aff = typeof SITE_CONFIG !== 'undefined' && SITE_CONFIG.affiliate
    if (!aff) return false
    const wraps = Object.values(aff.wrap || {}).filter(Boolean).map(w => w.split('{url}')[0])
    if (wraps.some(prefix => prefix && url.startsWith(prefix))) return true
    const rule = affiliateRule(url)
    return Boolean(rule && rule.params && url.includes(rule.params.replace(/^[?&]/, '')))
}
/* Ghi chú minh bạch đặt dưới các khối có link đặt chỗ (chỉ khi đã bật mã đối tác) */
const affiliateNote = () => (affiliateActive()
    ? `<p class="aff-note"><i class="ri-information-line"></i> ${t('Một số link đặt chỗ có mã giới thiệu: Việt Travel có thể nhận hoa hồng, giá bạn trả không đổi.')}</p>`
    : '')
/* Tìm vé trải nghiệm trên Klook theo tên tiếng Anh của điểm */
const ticketSearchUrl = name => affiliateUrl(`https://www.klook.com/en-US/search/?query=${encodeURIComponent(name)}`)

const priceRange = ([low, high]) => `${shortVnd(low)}–${shortVnd(high)}`

const mapsSearchUrl = query => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
const mapsDirectionsUrl = (a, b) => `https://www.google.com/maps/dir/?api=1&origin=${a.lat},${a.lng}&destination=${b.lat},${b.lng}&travelmode=driving`

/* Ngày dạng YYYY-MM-DD (theo giờ địa phương), cộng thêm n ngày */
function addDays(iso, n) {
    const [y, m, d] = iso.split('-').map(Number)
    const date = new Date(y, m - 1, d + n)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const DATE_FORMATS = {
    vi: (y, m, d) => `${d}/${m}/${y}`,
    en: (y, m, d) => `${MONTHS_EN[m - 1].slice(0, 3)} ${d}, ${y}`,
    ko: (y, m, d) => `${y}. ${m}. ${d}.`,
    zh: (y, m, d) => `${y}年${m}月${d}日`,
    ja: (y, m, d) => `${y}年${m}月${d}日`,
}

function formatDate(iso) {
    const [y, m, d] = iso.split('-').map(Number)
    return DATE_FORMATS[LANG](y, m, d)
}

/* Link tìm phòng đã điền sẵn nơi ở + ngày (nếu có) + số người (phòng đôi: 2 người/phòng) */
function stayLinks(city, area = '', checkin = '', nights = 0, people = 2) {
    const checkout = checkin && nights ? addDays(checkin, nights) : ''
    const adults = Math.max(1, people || 2)
    const booking = new URLSearchParams({ ss: `${city}, Vietnam`, group_adults: adults, no_rooms: Math.ceil(adults / 2) })
    const airbnb = new URLSearchParams({ adults })
    if (checkin) {
        booking.set('checkin', checkin); booking.set('checkout', checkout)
        airbnb.set('checkin', checkin); airbnb.set('checkout', checkout)
    }
    return [
        { label: 'Booking.com', icon: 'ri-hotel-line', url: affiliateUrl(`https://www.booking.com/searchresults.html?${booking}`) },
        { label: 'Airbnb', icon: 'ri-home-heart-line', url: affiliateUrl(`https://www.airbnb.com/s/${encodeURIComponent(`${city}, Vietnam`)}/homes?${airbnb}`) },
        { label: 'Google Maps', icon: 'ri-map-pin-line', url: mapsSearchUrl(`${area ? `${area} ` : ''}hotel ${city}`) },
    ]
}

/*==================== PHƯƠNG TIỆN GIỮA HAI ĐIỂM ĐẾN ====================*/
/*
 * Mỗi chặng có thể có: máy bay (flight), tàu hỏa (train), xe khách / ô tô (road), xe + tàu cao tốc ra đảo (boat).
 * transportOptions() trả về các phương án (thời gian, chi phí / người) và phương án gợi ý.
 * Dữ liệu tàu hỏa + cảng ra đảo: TRANSPORT (data/places.json → transport), quãng đường bộ: ROUTES nếu có.
 */
const ROAD_FACTOR = 1.3 // đường bộ dài hơn đường chim bay khoảng 30%
const COACH_FACTOR = 1.25 // xe khách / limousine chậm hơn ô tô riêng (dừng đón trả, nghỉ giữa đường)
const FLIGHT_FROM_KM = 450 // từ quãng đường bộ này trở lên gợi ý bay (hoặc tàu nếu không có chuyến bay)
const FLIGHT_MIN_KM = 200 // đường chim bay ngắn hơn thì không có chuyến bay thẳng
const AIRPORT_ISLANDS = ['phu-quoc', 'con-dao'] // đảo có sân bay riêng
const MODES = ['flight', 'train', 'road', 'boat']
const MODE_ICONS = { flight: 'ri-plane-line', train: 'ri-train-line', road: 'ri-bus-2-line', boat: 'ri-ship-line' }

const TRANSPORT_COST = {
    road: { saving: 900, comfort: 2200, min: 120000 }, // đ/km: xe khách / xe riêng ghép
    flight: { saving: 1300000, comfort: 2800000 }, // vé một chiều phổ thông
}

/*
 * CO₂ ước tính mỗi người (kg CO₂e / hành khách·km) – hệ số của Chính phủ Anh: DESNZ, "Greenhouse gas reporting:
 * conversion factors 2026" (flat file v1.2, cập nhật 10/7/2026). Phương pháp công khai ở trang cach-tinh-chi-phi/.
 *   flight: Flights › Domestic, to/from UK › Average passenger › With RF (gồm hiệu ứng phi CO₂ ở độ cao); hệ số đã
 *           gồm 8% quãng đường bay vòng (Methodology 2026, mục 8.37–8.38) nên nhân với khoảng cách đường chim bay.
 *   train:  Rail › National rail.   road: Bus › Coach (xe khách).
 * Tàu cao tốc ra đảo: bộ hệ số chỉ có phà Anh (ro-ro) – không hợp với tàu cao tốc nhỏ, nên phần đường biển không tính (partial).
 */
const CO2_FACTORS = { flight: 0.22928, train: 0.03092, road: 0.03948 }
const CO2_SOURCE_URL = 'https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2026'
const co2Of = (mode, km) => km * CO2_FACTORS[mode]
/* CO₂e / người thấp nhất từ fromId tới toId trong các cách đi đã tính đủ (bỏ phương án chỉ tính một phần – có đoạn tàu thủy); null nếu không có */
function minCo2From(fromId, toId) {
    if (fromId === toId) return 0
    const full = transportOptions(getDestination(fromId), getDestination(toId), 'saving').options.filter(o => o.co2 != null && !o.co2Partial)
    return full.length ? Math.round(Math.min(...full.map(o => o.co2))) : null
}
/* 12,4 → "~12 kg CO₂e"; dưới 1 kg → "<1 kg CO₂e" */
const co2Text = kg => (kg < 1 ? t('<1 kg CO₂e') : t('~{n} kg CO₂e', { n: Math.round(kg).toLocaleString(LANG === 'vi' ? 'vi-VN' : 'en-US') }))

const transportData = () => (typeof TRANSPORT !== 'undefined' && TRANSPORT) || { rail: { lines: [], fare: {} }, ports: [], stations: {} }
const stationOf = id => transportData().stations[id] || placesOf(id) || {}
const roundTo = (n, step) => Math.round(n / step) * step
const roadCost = (km, tier) => Math.max(TRANSPORT_COST.road.min, roundTo(km * TRANSPORT_COST.road[tier], 10000))

/*
 * Quãng đường + thời gian đường bộ thật giữa hai điểm đến từ bảng ROUTES (OSRM, data/routes.json – xem
 * tools/build-routes.js); chưa có bảng (hoặc là cảng, không có trong bảng) thì ước tính theo đường chim bay × ROAD_FACTOR, 45 km/h.
 */
function roadRoute(a, b) {
    const table = typeof ROUTES !== 'undefined' && ROUTES
    const i = table && a.id ? table.ids.indexOf(a.id) : -1
    const j = table && b.id ? table.ids.indexOf(b.id) : -1
    if (i >= 0 && j >= 0 && table.km[i][j] != null) {
        return { km: table.km[i][j], hours: table.hours[i][j] * COACH_FACTOR, measured: true }
    }
    const km = Math.round(distanceKm(a, b) * ROAD_FACTOR)
    return { km, hours: km / 45, measured: false }
}

/* Tàu hỏa: hai ga trên cùng một tuyến, quãng đường theo km lý trình */
function railRoute(a, b) {
    const ra = stationOf(a.id).rail
    const rb = stationOf(b.id).rail
    if (!ra || !rb || ra === rb) return null
    const line = transportData().rail.lines.find(l => ra in l.stations && rb in l.stations)
    if (!line) return null
    const km = Math.abs(line.stations[ra] - line.stations[rb])
    return { km, hours: km / line.kmh, from: ra, to: rb }
}

/* Ra đảo: đường bộ tới cảng gần nhất (tính theo thời gian tổng) rồi đi tàu cao tốc */
function boatRoute(from, island) {
    const ports = transportData().ports.filter(p => p.dest === island.id)
    return ports.map(port => {
        const road = distanceKm(from, port) < 15 ? { km: 0, hours: 0 } : roadRoute(from, port)
        return { port, road, hours: road.hours + port.hours, km: road.km }
    }).sort((x, y) => x.hours - y.hours)[0] || null
}

/*
 * Tọa độ sân bay gần các đảo không có sân bay riêng (data/places.json → airport): đi xa thì bay tới đây,
 * đi đường bộ ra cảng rồi lên tàu cao tốc.
 */
const AIRPORT_COORDS = {
    HPH: { lat: 20.819, lng: 106.725 }, // Cát Bi (Hải Phòng) – Cát Bà
    VDO: { lat: 21.118, lng: 107.414 }, // Vân Đồn – Cô Tô
    VCL: { lat: 15.403, lng: 108.706 }, // Chu Lai – Lý Sơn
    SGN: { lat: 10.819, lng: 106.652 }, // Tân Sơn Nhất – Phú Quý
    VKG: { lat: 9.958, lng: 105.132 }, // Rạch Giá – Nam Du
}
const isIslandDest = id => AIRPORT_ISLANDS.includes(id) || transportData().ports.some(p => p.dest === id)
/* Đảo không có sân bay: tới / rời đảo luôn qua cảng */
const needsBoat = id => isIslandDest(id) && !AIRPORT_ISLANDS.includes(id)
const boatLegCost = (boat, tier) => (boat.road.km ? roadCost(boat.road.km, tier) : 0) + boat.port.price[tier === 'comfort' ? 1 : 0]

/* Từ sân bay gần đảo ra đảo: đường bộ tới cảng + tàu cao tốc (null nếu thiếu dữ liệu) */
function airportAccess(id, tier) {
    if (!needsBoat(id)) return { hours: 0, cost: 0, port: null }
    const airport = AIRPORT_COORDS[stationOf(id).airport]
    const boat = airport && boatRoute(airport, getDestination(id))
    return boat ? { hours: boat.hours, cost: boatLegCost(boat, tier), port: boat.port } : null
}

/* Giữa hai đảo không bay được: tàu về một cảng của đảo đi, đi tiếp đường bộ tới cảng của đảo đến rồi lên tàu */
function islandHop(a, b) {
    return transportData().ports.filter(p => p.dest === a.id).map(portA => {
        const next = boatRoute(portA, b)
        return next && { portA, next, hours: portA.hours + next.hours, km: next.km }
    }).filter(Boolean).sort((x, y) => x.hours - y.hours)[0] || null
}

function transportOptions(a, b, tier = 'saving') {
    const road = roadRoute(a, b)
    const crow = distanceKm(a, b)
    const pa = stationOf(a.id)
    const pb = stationOf(b.id)
    const islands = [a.id, b.id].filter(isIslandDest)
    const islandId = islands[0]
    const options = []

    /* Máy bay: đảo có sân bay riêng bay thẳng; đảo không có sân bay thì bay tới sân bay gần đó rồi đi tàu ra đảo */
    const airIsland = islands.every(id => AIRPORT_ISLANDS.includes(id))
    if (pa.airport && pb.airport && pa.airport !== pb.airport && (crow >= FLIGHT_MIN_KM || (islandId && airIsland))) {
        const ends = [airportAccess(a.id, tier), airportAccess(b.id, tier)]
        if (ends.every(Boolean)) {
            const port = (ends.find(e => e.port) || {}).port
            options.push({
                mode: 'flight', km: road.km,
                hours: roundTo(0.5 + crow / 750 + ends[0].hours + ends[1].hours, port ? 0.5 : 1 / 6),
                cost: TRANSPORT_COST.flight[tier] + ends[0].cost + ends[1].cost,
                co2: co2Of('flight', crow), co2Partial: Boolean(port),
                ...(port ? { port } : {}),
            })
        }
    }
    const rail = !islandId && railRoute(a, b)
    if (rail) {
        const fare = transportData().rail.fare
        options.push({ mode: 'train', km: rail.km, hours: roundTo(rail.hours, 0.5), cost: Math.max(fare.min, roundTo(rail.km * fare[tier], 10000)), co2: co2Of('train', rail.km), stations: [rail.from, rail.to] })
    }
    if (islands.length === 1) {
        const mainland = islandId === a.id ? b : a
        const boat = boatRoute(mainland, getDestination(islandId))
        if (boat) {
            options.push({
                mode: 'boat', km: boat.km, hours: roundTo(boat.hours, 0.5), port: boat.port,
                cost: boatLegCost(boat, tier),
                co2: co2Of('road', boat.road.km), co2Partial: true,
                direct: boat.road.km === 0,
            })
        }
    } else if (islands.length === 2 && !options.length) {
        /* Hai đảo không bay được: tàu – xe – tàu (đảo nào cũng có cảng trong dữ liệu) */
        const hop = islandHop(a, b)
        if (hop) {
            options.push({
                mode: 'boat', km: hop.km, hours: roundTo(hop.hours, 0.5), port: hop.next.port,
                cost: hop.portA.price[tier === 'comfort' ? 1 : 0] + boatLegCost(hop.next, tier),
                co2: co2Of('road', hop.next.road.km), co2Partial: true,
            })
        }
    } else if (!islands.length) {
        options.push({ mode: 'road', km: road.km, hours: Math.max(1, roundTo(road.hours, 0.5)), cost: roadCost(road.km, tier), co2: co2Of('road', road.km) })
    }
    if (!options.length) options.push({ mode: 'road', km: road.km, hours: Math.max(1, roundTo(road.hours, 0.5)), cost: roadCost(road.km, tier), co2: co2Of('road', road.km) })

    const has = mode => options.find(o => o.mode === mode)
    let recommended
    if (islandId) recommended = (has('boat') && (has('boat').hours <= 4 || !has('flight'))) ? 'boat' : (has('flight') ? 'flight' : options[0].mode)
    else if (road.km >= FLIGHT_FROM_KM) recommended = has('flight') ? 'flight' : has('train') ? 'train' : 'road'
    else recommended = 'road'
    return { options, recommended, km: road.km }
}

/* Thời lượng dạng chữ: 1,33 → "1 giờ 20 phút" */
function formatHours(hours) {
    const m = Math.round(hours * 60 / 10) * 10
    if (m < 60) return t('{m} phút', { m })
    return m % 60 ? t('{h} giờ {m} phút', { h: Math.floor(m / 60), m: m % 60 }) : t('{h} giờ', { h: m / 60 })
}

/* Tên phương tiện + thời gian, vd. "Tàu hỏa ~16 giờ 30 phút" */
function modeLabel(option) {
    const time = formatHours(option.hours)
    if (option.mode === 'flight') return option.port ? t('Máy bay + tàu cao tốc ~{time}', { time }) : t('Máy bay ~{time}', { time })
    if (option.mode === 'train') return t('Tàu hỏa ~{time}', { time })
    if (option.mode === 'boat') return option.direct ? t('Tàu cao tốc ~{time}', { time }) : t('Xe + tàu cao tốc ~{time}', { time })
    return t('Xe khách / ô tô ~{time}', { time })
}

/* Ghi chú thêm: ga đi – ga đến, cảng ra đảo */
function modeNote(option) {
    if (option.mode === 'train') return t('Ga {from} → {to}', { from: option.stations[0], to: option.stations[1] })
    if (option.mode === 'boat') return t('Qua {port}', { port: pickLang(option.port.name) })
    if (option.mode === 'flight') return option.port ? t('Bay rồi đi tàu qua {port}', { port: pickLang(option.port.name) }) : t('Chưa gồm thời gian ra sân bay')
    return ''
}

/* Hà Nội, Đà Nẵng, Sài Gòn: cách đi tới một điểm đến từ ba thành phố lớn (trang điểm đến) */
const HUB_IDS = ['ha-noi', 'da-nang', 'sai-gon']
/* Trang "Hà Nội đi Sa Pa" (duong-di/ha-noi-sa-pa/) – build sinh cho mọi cặp thành phố lớn → điểm đến (seo-render.js) */
const ROUTE_DIR = 'duong-di'
const routeUrl = (fromId, toId) => `${SITE_ROOT}${LANG_PREFIX}${ROUTE_DIR}/${fromId}-${toId}/index.html`
/* Trang chi phí theo số ngày (chi-phi/<id>-<n>-ngay/) và trang tổng (chi-phi/) – build sinh từ tripCost (seo-render.js) */
const COST_DIR = 'chi-phi'
const costUrl = (id = '', n = 0) => `${SITE_ROOT}${LANG_PREFIX}${COST_DIR}/${id ? `${id}-${n}-ngay/` : ''}index.html`

function hubTransportTable(d) {
    const rows = HUB_IDS.filter(id => id !== d.id && getDestination(id)).map(id => {
        const hub = getDestination(id)
        const { options, recommended } = transportOptions(hub, d)
        return `
            <tr>
                <th scope="row"><a href="${routeUrl(id, d.id)}">${t('Từ {name}', { name: hub.name })}</a></th>
                <td>
                    <ul class="hub-modes">
                        ${MODES.map(mode => options.find(o => o.mode === mode)).filter(Boolean).map(o => `
                            <li class="hub-modes__item${o.mode === recommended ? ' hub-modes__item--best' : ''}" title="${modeNote(o)}">
                                <i class="${MODE_ICONS[o.mode]}"></i> ${modeLabel(o)} <span>· ${formatVnd(o.cost)}</span>
                            </li>
                        `).join('')}
                    </ul>
                </td>
            </tr>
        `
    })
    if (!rows.length) return ''
    return `
        <div class="hub-transport">
            <h4 class="hub-transport__title">${t('Đi từ các thành phố lớn')}</h4>
            <table class="hub-transport__table">${rows.join('')}</table>
            <p class="budget__note">${t('Thời gian ước tính lúc di chuyển, giá một chiều / người mức tiết kiệm – tham khảo. Phương án in đậm là gợi ý.')}</p>
        </div>
    `
}

/* Link tìm vé giữa hai điểm đến theo phương tiện gợi ý */
function transportLinks(a, b, mode, date = '') {
    const pa = stationOf(a.id)
    const pb = stationOf(b.id)
    const links = []
    if (pa.airport && pb.airport && pa.airport !== pb.airport && (mode === 'flight' || distanceKm(a, b) >= FLIGHT_MIN_KM)) {
        links.push({ mode: 'flight', label: t('Vé máy bay'), icon: MODE_ICONS.flight, url: `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights from ${pa.airport} to ${pb.airport}${date ? ` on ${date}` : ''}`)}` })
    }
    const rail = railRoute(a, b)
    if (rail) links.push({ mode: 'train', label: t('Vé tàu {from} – {to}', { from: rail.from, to: rail.to }), icon: MODE_ICONS.train, url: 'https://dsvn.vn/' })
    if (mode === 'boat' || (mode === 'flight' && [a.id, b.id].some(needsBoat))) links.push({ mode: 'boat', label: t('Vé tàu cao tốc'), icon: MODE_ICONS.boat, url: affiliateUrl('https://vexere.com/') })
    links.push({ mode: 'road', label: t('Vé xe khách / limousine'), icon: MODE_ICONS.road, url: affiliateUrl('https://vexere.com/') })
    links.push({ label: t('Chỉ đường'), icon: 'ri-route-line', url: mapsDirectionsUrl(a, b) })
    /* Phương tiện đang chọn lên đầu */
    return [...links.filter(l => l.mode === mode), ...links.filter(l => l.mode !== mode)]
}

/* Nút link đặt chỗ / ra trang ngoài: icon ↗ cho biết mở trang khác, link có mã đối tác gắn rel="sponsored" */
const linkButtons = links => links.map(l => {
    const sponsored = isAffiliateLink(l.url)
    return `
    <a href="${l.url}" target="_blank" rel="noopener${sponsored ? ' sponsored' : ''}" class="book-link book-link--ext"><i class="${l.icon}"></i> ${l.label}<i class="ri-arrow-right-up-line book-link__ext" aria-hidden="true"></i></a>
`
}).join('')

/*==================== CHI PHÍ CHI TIẾT THEO MỨC CHI TIÊU ====================*/
/*
 * Chi phí / người được tính từ dữ liệu cụ thể của điểm đến:
 * - Lưu trú: phòng đôi chia 2 người. Tiết kiệm = giá thấp nhất trong PLACES.stays; thoải mái = khách sạn 3–4 sao (≈ 2,5 lần).
 * - Ăn uống: ăn sáng bình dân + 2 bữa ở các quán trong PLACES.eats; thoải mái ≈ 1,8 lần (nhà hàng tầm trung).
 * - Đi lại tại chỗ: xe máy/xe buýt chia 2 người hoặc Grab/taxi.
 * - Vé tham quan & trải nghiệm: ITINERARIES[id].fees theo từng điểm đến.
 */
const COST_TIERS = {
    saving: { stay: 1, food: 1, transport: 60000, fee: 0 },
    comfort: { stay: 2.5, food: 1.8, transport: 150000, fee: 1 },
}
const round10k = n => Math.round(n / 10000) * 10000

/* Khu lưu trú gợi ý: tiết kiệm → nơi rẻ nhất; thoải mái → nơi có giá gần mức khách sạn 3–4 sao nhất */
function tierStay(id, tier) {
    const places = placesOf(id)
    if (!places) return null
    const sorted = [...places.stays].sort((a, b) => a.price[0] - b.price[0])
    if (tier !== 'comfort') return sorted[0]
    const target = sorted[0].price[0] * COST_TIERS.comfort.stay
    const mid = s => (s.price[0] + s.price[1]) / 2
    return sorted.reduce((best, s) => (Math.abs(mid(s) - target) < Math.abs(mid(best) - target) ? s : best))
}

/* Chi phí một ngày / người theo từng khoản */
function dailyCosts(id, tier) {
    const places = placesOf(id)
    const plan = typeof ITINERARIES !== 'undefined' && ITINERARIES[id]
    if (!places || !plan) return null
    const k = COST_TIERS[tier] || COST_TIERS.saving
    const cheapest = [...places.stays].sort((a, b) => a.price[0] - b.price[0])[0]
    const avgEat = places.eats.reduce((sum, e) => sum + e.price[0], 0) / places.eats.length
    const food = round10k(Math.min(300000, Math.max(150000, 40000 + 2 * avgEat)))
    return {
        stay: round10k(cheapest.price[0] / 2 * k.stay),
        food: round10k(food * k.food),
        transport: k.transport,
        fees: plan.fees[k.fee],
    }
}

/* Tổng chi phí cho n ngày (mặc định n − 1 đêm) kèm từng khoản để hiển thị chi tiết */
function tripCost(id, days, tier, nights = Math.max(1, days - 1)) {
    const daily = dailyCosts(id, tier)
    if (!daily) return { total: 0, items: [] }
    const places = placesOf(id)
    const stay = tierStay(id, tier)
    const eats = places.eats.slice(0, 2).map(e => e.name).join(', ')
    const comfort = tier === 'comfort'
    const items = [
        {
            key: 'stay', icon: 'ri-hotel-bed-line', label: t('Lưu trú'), count: nights, unit: t('đêm'), per: daily.stay,
            note: comfort
                ? t('Khách sạn 3–4 sao, phòng đôi chia 2 người')
                : t('{type} {area} ({price}/phòng), chia 2 người', { type: pickLang(STAY_TYPES[stay.type]), area: pickLang(stay.area), price: priceRange(stay.price) }),
        },
        {
            key: 'food', icon: 'ri-restaurant-line', label: t('Ăn uống'), count: days, unit: t('ngày'), per: daily.food,
            note: comfort ? t('Nhà hàng tầm trung, đặc sản và hải sản') : t('Ăn sáng bình dân, quán địa phương như {eats}', { eats }),
        },
        {
            key: 'transport', icon: 'ri-motorbike-line', label: t('Đi lại tại chỗ'), count: days, unit: t('ngày'), per: daily.transport,
            note: comfort ? t('Grab, taxi hoặc xe riêng quãng ngắn') : t('Thuê xe máy hoặc xe buýt, chia 2 người'),
        },
        {
            key: 'fees', icon: 'ri-ticket-2-line', label: t('Vé tham quan & trải nghiệm'), count: days, unit: t('ngày'), per: daily.fees,
            note: comfort ? t('Theo lịch trình, thêm tour/show có hướng dẫn') : t('Vé vào cổng, thuyền, cáp treo theo lịch trình'),
        },
    ].map(item => ({ ...item, amount: item.per * item.count }))
    return { total: items.reduce((sum, item) => sum + item.amount, 0), items }
}

/* Bảng chi tiết chi phí (dùng ở trang điểm đến và trang kế hoạch) */
function costBreakdownHtml(cost) {
    return `
        <ul class="cost-list">
            ${cost.items.map(item => `
                <li class="cost-item">
                    <span class="cost-item__icon"><i class="${item.icon}"></i></span>
                    <div class="cost-item__text">
                        <strong>${item.label}</strong>
                        <small>${item.note}</small>
                    </div>
                    <div class="cost-item__amount">
                        <strong>${formatVnd(item.amount)}</strong>
                        <small>${item.count} ${item.unit} × ${formatVnd(item.per)}</small>
                    </div>
                </li>
            `).join('')}
        </ul>
    `
}

/*==================== TIMELINE CHI TIẾT TỪNG NGÀY ====================*/
/*
 * Ghép một ngày trong lịch trình (sáng / chiều / tối) với quán ăn, quán cà phê trong PLACES
 * và món đặc sản của điểm đến thành timeline theo giờ.
 * - Mỗi quán / món chỉ xuất hiện MỘT lần trong cả chuyến: phân bổ lần lượt từ ngày đầu,
 *   nên tour 3 ngày chính là 3 ngày đầu của tour 5 ngày.
 * - Hết quán có tên → dùng món đặc sản (tìm quán trên Google Maps) → gợi ý chung.
 * - Nếu lịch tham quan đã có bữa ăn (vd. buổi tối "ăn cao lầu") thì không chèn thêm bữa đó.
 * - Mỗi buổi tham quan kèm điểm cụ thể trong SIGHTS (giá vé, giờ mở cửa, địa chỉ); quán nước
 *   ưu tiên quán ngay cạnh điểm tham quan của chính ngày đó.
 */
const NIGHT_SPOT = /chợ đêm|night|ăn đêm|nướng|bè|bbq|carnival/i
const BIG_MEAL = /nhà hàng|hải sản|lẩu|dê|vịt|gà|bò bảy/i
/* Quán chỉ bán đồ uống / quà vặt: không tính là bữa chính, dùng cho khung "quán nước, ăn vặt" */
const SNACK_SPOT = /cà phê|coffee|chè|hạt bàng|sữa|bánh bông lan|dãy mắm|bảo tàng|trái cây|bánh ít|bánh bò/i
const BREAKFAST_DISH = /phở|bánh mì|bún|cháo|xôi|bánh cuốn|hủ tiếu|bánh căn|bánh canh|mì|bánh đa|bánh khọt|cơm tấm|bánh bèo/i
const MEAL_IN_TEXT = {
    breakfast: /ăn sáng|bữa sáng|breakfast/i,
    lunch: /ăn trưa|bữa trưa|lunch/i,
    dinner: /(^|[\s,])(ăn|thưởng thức|nếm)\s|ăn tối|bữa tối|food tour|dinner|\beat\b|\btry\b|seafood|bbq/i,
}

/* Đồ uống đường phố theo vùng – dùng cho buổi chiều khi đã hết quán cà phê có tên */
const STREET_DRINKS = {
    bac: [
        ['Trà đá vỉa hè và hướng dương', 'Street iced tea with sunflower seeds'],
        ['Cà phê trứng hoặc cà phê cốt dừa', 'Egg coffee or coconut coffee'],
        ['Chè, kem que vỉa hè', 'Sweet soups and street ice-cream sticks'],
        ['Nước mía, sữa chua mít', 'Sugarcane juice or jackfruit yogurt'],
        ['Trà nóng và bánh ngô nướng', 'Hot tea with grilled corn cakes'],
    ],
    trung: [
        ['Cà phê muối', 'Salted coffee'],
        ['Nước mía, nước sâm mát lạnh', 'Chilled sugarcane juice or herbal drink'],
        ['Chè đậu, chè bột lọc', 'Bean and tapioca sweet soups'],
        ['Nước dừa tươi', 'Fresh coconut water'],
        ['Sinh tố, nước ép trái cây', 'Fruit smoothies and juices'],
    ],
    nam: [
        ['Cà phê sữa đá vỉa hè', 'Street-side iced milk coffee'],
        ['Nước dừa tươi', 'Fresh coconut water'],
        ['Nước mía, sâm bổ lượng', 'Sugarcane juice or sam bo luong'],
        ['Chè, tàu hũ nước đường', 'Sweet soups and tofu in ginger syrup'],
        ['Sinh tố bơ, xoài', 'Avocado or mango smoothies'],
    ],
}

/* Món đặc sản của điểm đến dưới dạng "quán" để đưa vào timeline */
function specialtyPlaces(d) {
    return (d.foods || []).map(f => ({
        name: f.name,
        dish: f.desc,
        address: t('Quán địa phương ở {name}', { name: d.name }),
        priceText: f.price,
        search: `${f.name} ${placesOf(d.id)?.city || d.name}`,
        specialty: true,
    }))
}

/* Gợi ý chung khi đã dùng hết quán có tên – luân phiên theo ngày để không lặp câu */
const GENERIC_MEALS = {
    breakfast: [
        () => t('Ăn sáng tại nơi ở (thường đã gồm trong giá phòng)'),
        () => t('Ăn sáng quán bình dân đông người địa phương gần nơi ở'),
        () => t('Mang theo bánh mì, xôi nếu khởi hành sớm'),
    ],
    lunch: [
        () => t('Ăn trưa ngay tại khu tham quan buổi sáng – nhiều quán gần bến, cổng'),
        () => t('Cơm trưa bình dân gần điểm tham quan'),
        () => t('Ăn trưa nhẹ, mang theo nước và đồ ăn nếu đi xa'),
    ],
    dinner: [
        () => t('Dạo chợ đêm hoặc phố ẩm thực để chọn món ăn tối'),
        () => t('Ăn tối gần nơi ở – chọn quán đông khách địa phương'),
        () => t('Ăn tối tự chọn: thử lại món bạn thích nhất'),
    ],
}
const genericMeal = (meal, day) => GENERIC_MEALS[meal][day % GENERIC_MEALS[meal].length]()

/* Điểm tham quan của một buổi trong ngày: at = 'm' sáng, 'a' chiều, 'e' tối */
function sightsOf(id, dayIndex, at) {
    const days = typeof SIGHTS !== 'undefined' && SIGHTS[id]
    const list = (days && days[dayIndex]) || []
    return at ? list.filter(s => s.at === at) : list
}

/* Quán nước cạnh các điểm tham quan của ngày, theo thứ tự các buổi truyền vào */
function sightCafes(id, dayIndex, ats) {
    const city = placesOf(id)?.city || getDestination(id)?.name || ''
    return ats.flatMap(at => sightsOf(id, dayIndex, at))
        .filter(s => s.cafe)
        .map(s => ({
            ...s.cafe,
            address: t('Gần {place}', { place: pickLang(s.name) }),
            search: `${s.cafe.name} ${city}`,
            nearAt: s.at,
        }))
}

/* Giá vé một điểm: 0 → miễn phí, số → giá, [thấp, cao] → khoảng */
function sightPriceText(price) {
    if (price == null) return ''
    if (!Array.isArray(price)) return price ? formatVnd(price) : t('Miễn phí')
    const [low, high] = price
    if (!high) return t('Miễn phí')
    return low ? `${formatVnd(low)} – ${formatVnd(high)}` : t('Miễn phí – {max}', { max: formatVnd(high) })
}
const priceBounds = price => (Array.isArray(price) ? price : [price || 0, price || 0])
const sightHours = hours => (hours === 'all' ? t('Mở cả ngày') : pickLang(hours))

const mealPlanCache = {}

/* Phân bổ quán ăn / cà phê / đồ uống cho các ngày 0..count-1, không lặp trong cả chuyến */
function mealPlan(id, count) {
    const cached = mealPlanCache[id]
    if (cached && cached.length >= count) return cached
    const d = getDestination(id)
    const places = placesOf(id) || {}
    const itinerary = (typeof ITINERARIES !== 'undefined' && ITINERARIES[id]) || { days: [] }
    const allEats = places.eats || []
    const eats = allEats.filter(e => !SNACK_SPOT.test(e.name))
    const snacks = allEats.filter(e => SNACK_SPOT.test(e.name))
    const specials = d ? specialtyPlaces(d).filter(f => !SNACK_SPOT.test(f.name)) : []
    const cafes = places.cafes || []
    const drinks = STREET_DRINKS[d?.region] || STREET_DRINKS.nam

    /* Coi "Cao lầu" và "Cao lầu Thanh" là cùng một món để không gợi ý hai lần */
    const norm = x => x.toLowerCase().normalize('NFC')
    const usedNames = []
    const isUsed = p => usedNames.some(n => n.includes(norm(p.name)) || norm(p.name).includes(n))

    /* Món / quán đã nhắc trong phần tham quan (vd. "ăn cao lầu") thì không gợi ý lại ở bữa ăn */
    const itineraryText = norm(itinerary.days.map(day => [day.morning, day.afternoon, day.evening].join(' ')).join(' '))
    const specialNames = (d ? specialtyPlaces(d) : []).map(f => norm(f.name))
    const covered = p => itineraryText.includes(norm(p.name))
        || specialNames.some(n => norm(p.name).includes(n) && itineraryText.includes(n))
    const take = (...lists) => {
        for (const list of lists) {
            const hit = list.find(p => !isUsed(p) && !covered(p))
            if (hit) {
                usedNames.push(norm(hit.name))
                return hit
            }
        }
        return null
    }
    const plan = []
    for (let k = 0; k < Math.max(count, 5); k++) {
        const day = itinerary.days[k] || null
        const has = (meal, ...keys) => Boolean(day) && keys.some(key => MEAL_IN_TEXT[meal].test(day[key] || ''))
        const entry = {}
        if (!has('breakfast', 'morning')) {
            entry.breakfast = take(
                eats.filter(e => e.price[0] <= 50000 && !NIGHT_SPOT.test(e.name) && !BIG_MEAL.test(e.name)),
                specials.filter(f => BREAKFAST_DISH.test(f.name)),
            )
        }
        if (!has('lunch', 'morning', 'afternoon')) {
            entry.lunch = take(eats.filter(e => !NIGHT_SPOT.test(e.name)), specials, eats)
        }
        entry.dinnerInEvening = has('dinner', 'evening')
        if (!entry.dinnerInEvening) {
            entry.dinner = take(eats.filter(e => NIGHT_SPOT.test(e.name) || BIG_MEAL.test(e.name)), eats, specials)
        }
        /* 13:00 – quán cạnh điểm buổi sáng; 16:30 – quán cạnh điểm buổi chiều / tối */
        entry.cafe = take(sightCafes(id, k, ['m']), sightCafes(id, k, ['a']), cafes)
        entry.snack = take(sightCafes(id, k, ['a', 'e']), snacks, cafes)
        entry.drink = drinks[k % drinks.length]
        plan.push(entry)
    }
    mealPlanCache[id] = plan
    return plan
}

/*
 * Trả về danh sách mục { time, icon, kind, title, text, place }.
 * options.arrival: { text } thay buổi sáng bằng chặng di chuyển; options.last: ngày cuối (trả phòng).
 */
function dayTimeline(id, dayIndex, day, { arrival = null, last = false } = {}) {
    const meals = mealPlan(id, dayIndex + 1)[dayIndex]
    const entries = []
    const add = (time, icon, kind, title, text, place = null, sights = []) => {
        if (text || place) entries.push({ time, icon, kind, title, text, place, sights })
    }
    const destName = getDestination(id)?.name || ''
    const sights = at => (day ? sightsOf(id, dayIndex, at).map(s => ({ ...s, dest: destName })) : [])
    /* Ngày có lịch riêng dùng phân bổ bữa đã tính; ngày tự do / ngày di chuyển luôn cần đủ bữa */
    const ownDay = Boolean(day) && !arrival
    const breakfast = 'breakfast' in meals || !ownDay
    const lunch = 'lunch' in meals || !ownDay
    const dinnerInEvening = ownDay && meals.dinnerInEvening

    if (breakfast) add('06:30', 'ri-sun-foggy-line', 'meal', t('Ăn sáng'), meals.breakfast ? '' : genericMeal('breakfast', dayIndex), meals.breakfast)
    if (arrival) add('07:30', 'ri-route-line', 'travel', t('Di chuyển'), arrival.text)
    else if (day) add('07:30', 'ri-map-pin-line', 'visit', t('Tham quan buổi sáng'), day.morning, null, sights('m'))
    if (lunch) add('11:30', 'ri-restaurant-line', 'meal', t('Ăn trưa'), meals.lunch ? '' : genericMeal('lunch', dayIndex), meals.lunch)
    /* Ngày di chuyển không tham quan buổi sáng nên bỏ quán cạnh điểm buổi sáng */
    const cafe = arrival && meals.cafe?.nearAt === 'm' ? null : meals.cafe
    if (cafe) add('13:00', 'ri-cup-line', 'cafe', t('Cà phê & nghỉ trưa'), '', cafe)
    else add('13:00', 'ri-hotel-bed-line', 'rest', t('Nghỉ trưa'), t('Về nơi ở nghỉ ngơi, tránh nắng giữa trưa'))
    if (day) add('14:30', 'ri-camera-line', 'visit', t('Tham quan buổi chiều'), day.afternoon, null, sights('a'))
    else add('14:30', 'ri-compass-3-line', 'visit', t('Buổi chiều tự do'), t('Ngày tự do: nghỉ ngơi, khám phá theo sở thích hoặc đi thêm các điểm lân cận.'))
    add('16:30', 'ri-goblet-line', 'drink', t('Quán nước, ăn vặt'), meals.snack ? '' : pickLang(meals.drink), meals.snack)
    if (!dinnerInEvening) add('18:00', 'ri-restaurant-2-line', 'meal', t('Ăn tối'), meals.dinner ? '' : genericMeal('dinner', dayIndex), meals.dinner)
    if (day) add(dinnerInEvening ? '18:00' : '19:30', 'ri-moon-clear-line', 'visit', dinnerInEvening ? t('Ăn tối & buổi tối') : t('Buổi tối'), day.evening, null, sights('e'))
    if (last) add('21:00', 'ri-luggage-cart-line', 'rest', t('Kết thúc tour'), t('Kết thúc tour: trả phòng, mua đặc sản và di chuyển về.'))
    else add('21:30', 'ri-hotel-bed-line', 'rest', t('Về nghỉ'), t('Dạo phố đêm một chút rồi về nơi ở nghỉ ngơi'))
    return entries
}

function timelinePlaceHtml(place) {
    const what = pickLang(place.dish || place.drink)
    const price = place.price ? priceRange(place.price) : place.priceText
    const query = place.search || `${place.name}, ${place.address}`
    return `
        <a href="${mapsSearchUrl(query)}" target="_blank" rel="noopener" class="day-tl__place">${place.specialty ? `${t('Món đặc sản')}: ` : ''}${place.name}</a>
        <span class="day-tl__what">${what}</span>
        <small class="day-tl__meta"><i class="ri-map-pin-2-line"></i> ${place.address}${price ? ` · ${price}` : ''}</small>
    `
}

/* Buổi tham quan liệt kê nhiều điểm ("A, B, C") → hiện thành từng dòng cho dễ theo dõi.
   Đã có thẻ chi tiết từng điểm thì giữ một đoạn ngắn để khỏi lặp tên hai lần. */
function activityTextHtml(e) {
    const parts = e.kind === 'visit' && !e.sights?.length ? e.text.split(/,\s+/).map(x => x.trim()).filter(Boolean) : []
    if (parts.length < 2) return `<p class="day-tl__text">${e.text}</p>`
    const cap = x => x.charAt(0).toLocaleUpperCase(LANG) + x.slice(1)
    return `<ul class="day-tl__list">${parts.map(x => `<li>${cap(x.replace(/\.$/, ''))}</li>`).join('')}</ul>`
}

/* Thẻ chi tiết một điểm tham quan: tên (mở Google Maps), giá vé, giờ mở cửa, địa chỉ */
function sightHtml(s, { id = '' } = {}) {
    const name = pickLang(s.name)
    const free = !Array.isArray(s.price) ? s.price === 0 : !s.price[1]
    /* Ảnh nhỏ chỉ hiện khi đã có bản tải về (assets/img/wiki) – không lấy thẳng từ Wikimedia cho hàng trăm thẻ */
    const photo = s.image && localImage(s.image) ? s.image : ''
    return `
        <li class="sight${photo ? ' sight--photo' : ''}"${id ? ` id="${id}"` : ''}>
            ${photo ? `<a class="sight__photo" href="${wikiPage(photo)}" target="_blank" rel="noopener" title="${t('Ảnh: Wikimedia Commons')}">
                <img data-wiki="${wikiAttr(photo)}" data-width="480" data-sizes="112px" alt="${name.replace(/"/g, '&quot;')}" class="sight__img" loading="lazy" decoding="async" width="112" height="84">
            </a>` : ''}
            <div class="sight__head">
                <a href="${mapsSearchUrl(`${s.name[0]}, ${s.address}`)}" target="_blank" rel="noopener" class="sight__name">${name}</a>
                <span class="sight__price${free ? ' sight__price--free' : ''}"><i class="ri-ticket-2-line"></i> ${sightPriceText(s.price)}</span>
            </div>
            <small class="sight__meta">
                <span><i class="ri-time-line"></i> ${sightHours(s.hours)}</span>
                <span><i class="ri-map-pin-2-line"></i> ${s.address}</span>
                ${s.updated ? `<span title="${t('Tháng thông tin được cập nhật hoặc kiểm tra lại gần nhất')}"><i class="ri-refresh-line"></i> ${updatedText(s.updated)}</span>` : ''}
            </small>
            ${s.note ? `<small class="sight__note"><i class="ri-information-line"></i> ${pickLang(s.note)}</small>` : ''}
            ${sightGuideHtml(s)}
            ${s.dest ? reportLinkHtml({ dest: s.dest, item: s.name[0], details: `${sightPriceText(s.price)} · ${sightHours(s.hours)} · ${s.address}` }) : ''}
        </li>
    `
}

/* Giới thiệu + hướng dẫn tham quan từng bước (tùy chọn, sửa ở admin → Điểm tham quan) – gập lại để timeline gọn */
function sightGuideHtml(s) {
    if (!s.about && !(s.guide && s.guide.length)) return ''
    return `
        <details class="sight__guide">
            <summary><i class="ri-footprint-line"></i> ${t('Giới thiệu & cách tham quan')}${s.duration ? ` <span class="sight__duration">· ${t('nên dành {time}', { time: pickLang(s.duration) })}</span>` : ''}</summary>
            ${s.about ? `<p class="sight__about">${pickLang(s.about)}</p>` : ''}
            ${s.guide && s.guide.length ? `<ol class="sight__steps">${s.guide.map(x => `<li>${pickLang(x)}</li>`).join('')}</ol>` : ''}
        </details>`
}

/* "2026-09" → "Cập nhật 09/2026" */
const updatedText = ym => t('Cập nhật {m}/{y}', { m: ym.slice(5, 7), y: ym.slice(0, 4) })

/* Chi phí ước tính mỗi người trong ngày: vé tham quan + ăn uống, cà phê (quán có giá) */
function dayCost(entries) {
    const sum = list => list.reduce(([lo, hi], [a, b]) => [lo + a, hi + b], [0, 0])
    return {
        tickets: sum(entries.flatMap(e => e.sights || []).map(s => priceBounds(s.price))),
        food: sum(entries.filter(e => e.place && Array.isArray(e.place.price)).map(e => e.place.price)),
    }
}

function dayCostHtml(entries) {
    const { tickets, food } = dayCost(entries)
    const range = ([lo, hi]) => (hi ? (lo === hi ? formatVnd(lo) : `${formatVnd(lo)} – ${formatVnd(hi)}`) : t('Miễn phí'))
    if (!tickets[1] && !food[1] && !entries.some(e => e.sights?.length)) return ''
    return `
        <div class="day-cost">
            <span class="day-cost__label"><i class="ri-wallet-3-line"></i> ${t('Ước tính mỗi người hôm nay')}</span>
            <span class="day-cost__item">${t('Vé tham quan')}: <strong>${range(tickets)}</strong></span>
            ${food[1] ? `<span class="day-cost__item">${t('Ăn uống, cà phê')}: <strong>${range(food)}</strong></span>` : ''}
        </div>
    `
}

function dayTimelineHtml(entries) {
    return `
        ${dayCostHtml(entries)}
        <ol class="day-tl">
            ${entries.map(e => `
                <li class="day-tl__item day-tl__item--${e.kind}"${e.end ? ` data-end="${e.end}"` : ''}${e.hidden ? ' hidden' : ''}>
                    <time class="day-tl__time">${e.time}</time>
                    <span class="day-tl__icon"><i class="${e.icon}"></i></span>
                    <div class="day-tl__body">
                        <h4 class="day-tl__title">${e.title}</h4>
                        ${e.text ? activityTextHtml(e) : ''}
                        ${e.sights?.length ? `<ul class="day-tl__sights">${e.sights.map(sightHtml).join('')}</ul>` : ''}
                        ${e.place ? timelinePlaceHtml(e.place) : ''}
                    </div>
                </li>
            `).join('')}
        </ol>
    `
}

/*==================== LỄ HỘI & SỰ KIỆN ====================*/
/* Nhãn tháng của sự kiện: "Tháng 9 – 10" hoặc "05/09 – 15/10" */
function eventWhenText(e) {
    if (e.dates) {
        const fmt = md => `${md.slice(3)}/${md.slice(0, 2)}`
        return e.dates[0] === e.dates[1] ? fmt(e.dates[0]) : `${fmt(e.dates[0])} – ${fmt(e.dates[1])}`
    }
    if (e.months.length === 12) return t('Hằng tháng')
    const months = e.months
    const label = months.length === 1 ? monthLabel(months[0]) : `${monthLabel(months[0])} – ${monthLabel(months[months.length - 1])}`
    return t('Tháng {m}', { m: label })
}

/* Ngày dương của lần tới cho lễ âm lịch có ngày cố định, vd. "Năm 2027: 11/2 – 13/2 (6/1 – 8/1 âm lịch)" */
function eventNextText(e, now = new Date()) {
    if (!e.lunarDates) return ''
    /* Tính theo giờ Việt Nam để trang build sẵn và trình duyệt cho cùng kết quả */
    const r = eventNextDates(e, new Date(now.getTime() + 7 * 3600e3).toISOString().slice(0, 10))
    if (!r) return ''
    const dm = iso => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}`
    const lunar = md => `${Number(md.slice(3))}/${Number(md.slice(0, 2))}`
    const span = (a, b) => (a === b ? a : `${a} – ${b}`)
    return t('Năm {y}: {d} ({l} âm lịch)', { y: r.start.slice(0, 4), d: span(dm(r.start), dm(r.end)), l: span(lunar(e.lunarDates[0]), lunar(e.lunarDates[1])) })
}

function eventCardHtml(e, { destName = '', attrs = '' } = {}) {
    const type = EVENT_TYPES[e.type]
    const next = eventNextText(e)
    return `
        <li class="event event--${e.type}" data-event-months="${eventMonths(e).join(',')}"${attrs}>
            <span class="event__icon" title="${pickLang(type.label)}"><i class="${type.icon}"></i></span>
            <div class="event__body">
                <div class="event__head">
                    <strong class="event__name">${pickLang(e.name)}${destName ? ` <small>· ${destName}</small>` : ''}</strong>
                    <span class="event__when">${eventWhenText(e)}${e.lunar ? ` · ${t('âm lịch')}` : ''}</span>
                </div>
                ${next ? `<p class="event__next"><i class="ri-calendar-event-line"></i> ${next}</p>` : ''}
                <p class="event__desc">${pickLang(e.desc)}</p>
                <p class="event__tip"><i class="ri-lightbulb-line"></i> ${pickLang(e.tip)}</p>
            </div>
        </li>
    `
}

/*==================== DANH SÁCH ĐỒ CẦN MANG ====================*/
const PACKING_STORE = 'viet-travel:packing'

function packingState(key) {
    try { return JSON.parse(localStorage.getItem(`${PACKING_STORE}:${key}`) || '{}') } catch { return {} }
}

/* groups từ packingList(); key để ghi nhớ các món đã chuẩn bị (theo điểm đến / kế hoạch) */
function packingHtml(groups, key) {
    const done = packingState(key)
    const total = groups.reduce((n, g) => n + g.items.length, 0)
    const checked = groups.reduce((n, g) => n + g.items.filter(item => done[item.id]).length, 0)
    return `
        <div class="packing" data-packing-key="${key}">
            <p class="packing__progress"><span data-packing-count>${checked}</span>/${total} ${t('món đã chuẩn bị')}</p>
            <div class="packing__groups">
                ${groups.map(g => `
                    <div class="packing__group">
                        <h4 class="packing__title"><i class="${PACKING_GROUPS[g.group].icon}"></i> ${pickLang(PACKING_GROUPS[g.group].label)}</h4>
                        <ul class="packing__list">
                            ${g.items.map(item => `
                                <li><label class="packing__item">
                                    <input type="checkbox" data-pack-item="${item.id}"${done[item.id] ? ' checked' : ''}>
                                    <span>${pickLang(item.name)}</span>
                                </label></li>
                            `).join('')}
                        </ul>
                    </div>
                `).join('')}
            </div>
        </div>
    `
}

/* Ghi nhớ ô đã đánh dấu cho mọi danh sách đồ trên trang */
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('change', e => {
        const box = e.target.closest && e.target.closest('[data-pack-item]')
        if (!box) return
        const root = box.closest('[data-packing-key]')
        const key = root.dataset.packingKey
        const state = packingState(key)
        if (box.checked) state[box.dataset.packItem] = true
        else delete state[box.dataset.packItem]
        try { localStorage.setItem(`${PACKING_STORE}:${key}`, JSON.stringify(state)) } catch { /* bỏ qua */ }
        root.querySelector('[data-packing-count]').textContent = root.querySelectorAll('[data-pack-item]:checked').length
    })
}

/*==================== BÁO SAI THÔNG TIN ====================*/
/* Mở GitHub Issue điền sẵn nội dung – ai cũng góp ý được, không cần server */
const ISSUES_URL = 'https://github.com/TanTan1802/travel/issues/new'

function reportUrl({ dest = '', item = '', details = '', correction = '', source = '', page = '' } = {}) {
    const title = `[Sửa thông tin] ${[dest, item].filter(Boolean).join(' – ')}`
    const body = [
        `**Điểm đến:** ${dest || '-'}`,
        `**Mục cần sửa:** ${item || '-'}`,
        ...(details ? [`**Thông tin hiện tại:** ${details}`] : []),
        ...(page ? [`**Trang:** ${page}`] : []),
        '',
        '**Thông tin đúng / góp ý:**',
        correction,
        '',
        '**Nguồn (link, ảnh chụp bảng giá...):**',
        source,
    ].join('\n')
    return `${ISSUES_URL}?${new URLSearchParams({ title, body, labels: 'sua-thong-tin' })}`
}

/* Liên kết "Báo sai": không có JS → mở GitHub Issue điền sẵn; có JS → report.js mở form ngay trên trang */
function reportLinkHtml(opts, { label = true } = {}) {
    const attr = value => String(value || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;')
    return `<a href="${reportUrl(opts)}" target="_blank" rel="noopener" class="report-link" title="${t('Báo sai thông tin')}"
        data-report-dest="${attr(opts.dest)}" data-report-item="${attr(opts.item)}" data-report-details="${attr(opts.details)}"><i class="ri-flag-line"></i>${label ? ` ${t('Báo sai')}` : ''}</a>`
}

/*==================== CHIA SẺ & IN ====================*/
/* Sao chép chữ vào bộ nhớ tạm; trình duyệt chặn thì hiện hộp để người dùng tự chép */
async function copyText(text, message) {
    try {
        await navigator.clipboard.writeText(text)
        showToast(message)
    } catch {
        window.prompt(t('Sao chép liên kết này:'), text)
    }
}

/* Chia sẻ qua ứng dụng của máy (điện thoại) hoặc sao chép liên kết (máy tính) */
async function shareLink({ title, text = '', url }) {
    if (navigator.share) {
        try {
            await navigator.share({ title, text, url })
            return
        } catch (err) {
            if (err && err.name === 'AbortError') return
        }
    }
    copyText(url, t('Đã sao chép liên kết'))
}

/* Bản in ghi kèm địa chỉ trang để mở lại bản online */
if (typeof window.addEventListener === 'function') {
    window.addEventListener('beforeprint', () => {
        /* Bản in cần đủ nội dung: mở các phần đang thu gọn (vd. "Xem thêm quán") */
        document.querySelectorAll('details.eats__more').forEach(el => { el.open = true })
        document.querySelectorAll('.print-url').forEach(el => { el.textContent = location.href.split('#')[0] })
    })
}

/* Gửi ảnh: form GitHub Issue (.github/ISSUE_TEMPLATE/gui-anh.yml), điền sẵn điểm đến; bài cẩm nang cam-nang/gui-anh/ liệt kê ảnh đang cần */
const PHOTO_GUIDE_SLUG = 'gui-anh'
const photoGuideUrl = () => `${SITE_ROOT}${LANG_PREFIX}cam-nang/${PHOTO_GUIDE_SLUG}/index.html`
const photoSubmitUrl = d => `https://github.com/TanTan1802/travel/issues/new?${new URLSearchParams({ template: 'gui-anh.yml', title: `[Ảnh] ${d.name}`, dest: d.name })}`
/* Món đang dùng ảnh minh họa: mời người đọc gửi ảnh thật, điền sẵn điểm đến + tên món (mã dest/món để duyệt nhanh) */
const foodPhotoSubmitUrl = (f, d) => `https://github.com/TanTan1802/travel/issues/new?${new URLSearchParams({
    template: 'gui-anh.yml', title: `[Ảnh món] ${f.name} – ${d.name}`, dest: d.id, caption: f.name,
})}`
