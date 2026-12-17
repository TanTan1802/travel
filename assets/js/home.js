/*==================== TRANG CHỦ: RENDER DANH SÁCH ĐIỂM ĐẾN ====================*/
/*==================== TÌM KIẾM THÔNG MINH ====================*/
/*
 * - Gõ không dấu ("pho") → so khớp không phân biệt dấu (phở, phố...).
 * - Gõ có dấu ("phở")   → so khớp chính xác theo dấu.
 * - Mọi từ khóa phải cùng khớp trong MỘT trường (tên, món ăn, điểm nhấn...).
 * - Khớp trọn từ được ưu tiên; khớp đầu từ chỉ áp dụng cho từ đang gõ dài từ 4 ký tự.
 * - Kết quả xếp theo mức độ liên quan và hiển thị lý do khớp.
 */
const PREFIX_MIN_LENGTH = 4
const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u

function normalizeText(text) {
    return text.toLowerCase()
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/đ/g, 'd')
}

const hasDiacritics = word => word !== normalizeText(word)

function splitWords(text) {
    return text.normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

/* Các trường dữ liệu được tìm kiếm, kèm trọng số và nhãn gợi ý */
function searchFields(d) {
    return [
        { text: d.name, weight: 10 },
        { text: d.province, weight: 6, label: t('Tỉnh/thành') },
        { text: REGIONS[d.region], weight: 2, label: t('Vùng') },
        ...d.highlights.map(h => ({ text: h, weight: 4, label: t('Điểm nhấn') })),
        ...d.foods.map(f => ({ text: f.name, weight: 3, label: t('Món ăn') })),
        ...d.activities.map(a => ({ text: a.title, weight: 2, label: t('Trải nghiệm') })),
        { text: d.tagline, weight: 1 },
    ].map(field => ({ ...field, words: splitWords(field.text) }))
}

/* 2 = khớp trọn từ, 1 = khớp đầu từ, 0 = không khớp */
function tokenQuality(token, word, allowPrefix) {
    const exact = hasDiacritics(token)
    const a = exact ? word : normalizeText(word)
    const b = exact ? token : normalizeText(token)
    if (a === b) return 2
    if (allowPrefix && a.startsWith(b)) return 1
    /* Tiếng Nhật / Trung không có dấu cách giữa các từ ("フエの王宮" là một "từ") → khớp chuỗi con */
    if (CJK_RE.test(b) && a.includes(b)) return 1
    return 0
}

function fieldQuality(tokens, field) {
    let total = 0
    for (let i = 0; i < tokens.length; i++) {
        const isLast = i === tokens.length - 1
        const allowPrefix = isLast && tokens[i].length >= PREFIX_MIN_LENGTH
        const best = Math.max(0, ...field.words.map(w => tokenQuality(tokens[i], w, allowPrefix)))
        if (!best) return 0
        total += best
    }
    return total / (2 * tokens.length) // 0..1
}

/* Trả về { score, hint } hoặc null nếu không khớp */
function scoreDestination(d, tokens) {
    let best = null
    for (const field of searchFields(d)) {
        const quality = fieldQuality(tokens, field)
        if (!quality) continue
        const score = field.weight * quality
        if (!best || score > best.score) best = { score, field }
    }
    if (!best) return null
    return { score: best.score, hint: best.field.label ? `${best.field.label}: ${best.field.text}` : '' }
}

/*==================== DISCOVER (SWIPER) ====================*/
/* Danh sách nổi bật lấy từ data/site.json (window.HOME_FEATURED / mùa đang chạy: window.HOME_SEASON – do build ghi vào trang) */
const FEATURED_IDS = ['vinh-ha-long', 'hoi-an', 'sa-pa', 'phu-quoc', 'ninh-binh', 'da-nang', 'ha-giang']

function renderDiscover() {
    const list = document.getElementById('discover-list')
    if (!list) return

    const season = window.HOME_SEASON
    const ids = (season && season.featured) || window.HOME_FEATURED || FEATURED_IDS
    const title = document.querySelector('#discover .section__title')
    if (season && season.ft && title) title.innerHTML = season.ft

    list.innerHTML = ids.map(getDestination).filter(Boolean).map(d => `
        <a href="${destinationUrl(d.id)}" class="discover__card">
            <img data-wiki="${wikiAttr(heroCandidates(d))}" data-width="960" data-sizes="(max-width: 1024px) 200px, 237px" alt="${d.name}" class="discover__img">
            <div class="discover__data">
                <h2 class="discover__title">${d.name}</h2>
                <span class="discover__description">${d.province} · ${REGIONS[d.region]}</span>
            </div>
        </a>
    `).join('')
}

/* Mùa có tour nổi bật (featuredTours): hiện các tour đó đầu mục Tour & combo theo thứ tự, phần còn lại giữ thứ tự cũ, tối đa 6 thẻ */
function renderSeasonTours() {
    const ids = window.HOME_SEASON && window.HOME_SEASON.tours
    const grid = document.getElementById('home-tours')
    if (!ids || !grid) return
    const cards = [...grid.children]
    const first = ids.map(id => cards.find(c => c.dataset.tourId === id)).filter(Boolean)
    const rest = cards.filter(c => !first.includes(c) && !c.hidden)
    ;[...first, ...rest].forEach((c, i) => {
        c.hidden = i >= 6
        grid.appendChild(c)
    })
}

/*==================== EXPLORE: TÌM KIẾM + LỌC ====================*/
const exploreState = {
    visible: 0,
    region: 'all',
    category: 'all',
    beach: 'all',
    query: '',
    view: 'grid',
    favoritesOnly: false,
    railOnly: false,
    month: 0,
    budget: 'all',
    co2: '',
    green: [],
    near: null,
}

/*==================== EXPLORE: BẢN ĐỒ ====================*/
const exploreMap = { map: null, markers: [], results: [] }

function updateExploreMap(results) {
    exploreMap.results = results
    if (!exploreMap.map) return

    exploreMap.markers.forEach(m => m.remove())
    exploreMap.markers = results.map(({ d }) =>
        bindDestinationPopup(L.marker([d.lat, d.lng], { icon: pinIcon(d.region), title: d.name }), d).addTo(exploreMap.map))

    if (results.length) {
        const bounds = L.latLngBounds(results.map(({ d }) => [d.lat, d.lng]))
        exploreMap.map.fitBounds(bounds, { padding: [40, 40], maxZoom: 9 })
    }
}

async function showExploreMap() {
    const el = document.getElementById('explore-map')
    el.hidden = false
    if (!(await loadLeaflet())) return showMapUnavailable(el)
    if (exploreState.view !== 'map') return // người dùng đã chuyển lại dạng lưới khi đang tải

    if (!exploreMap.map) {
        exploreMap.map = createMap(el)
        updateExploreMap(exploreMap.results)
    }
    exploreMap.map.invalidateSize()
}

function setView(view) {
    exploreState.view = view
    document.querySelectorAll('.view-toggle__btn').forEach(btn => {
        const active = btn.dataset.view === view
        btn.classList.toggle('view-toggle__btn--active', active)
        btn.setAttribute('aria-pressed', active)
    })
    document.getElementById('dest-grid').hidden = view !== 'grid'
    if (view === 'map') showExploreMap()
    else document.getElementById('explore-map').hidden = true
}

const CATEGORY_ICONS = {
    all: 'ri-apps-2-line',
    bien: 'ri-sailboat-line',
    nui: 'ri-landscape-line',
    'di-san': 'ri-ancient-pavilion-line',
    'thanh-pho': 'ri-building-2-line',
    'hang-dong': 'ri-moon-foggy-line',
}

/* Bộ lọc riêng cho biển (data/destinations.json → beachTypes); tên icon viết đủ để tools/build-icons.js nhận ra */
const BEACH_ICONS = {
    all: 'ri-sun-line',
    dao: 'ri-ship-2-line',
    'du-thuyen': 'ri-anchor-line',
    'gan-thanh-pho': 'ri-building-4-line',
    'gia-dinh': 'ri-parent-line',
    'lan-bien': 'ri-drop-line',
    'the-thao': 'ri-windy-line',
    'hoang-so': 'ri-leaf-line',
}

const matchesFilter = (key, value, d) => (key === 'region' ? d.region === value
    : key === 'beach' ? (d.beach || []).includes(value)
        : d.categories.includes(value))

/* Số điểm đến của mỗi lựa chọn (hiện cạnh tên bộ lọc) */
function optionCount(key, value) {
    if (value === 'all') return key === 'beach' ? DESTINATIONS.filter(d => d.beach).length : DESTINATIONS.length
    return DESTINATIONS.filter(d => matchesFilter(key, value, d)).length
}

function syncChips(containerId, key) {
    document.querySelectorAll(`#${containerId} .chip`).forEach(c => {
        const active = c.dataset.value === exploreState[key]
        c.classList.toggle('chip--active', active)
        c.setAttribute('aria-pressed', active)
    })
}

function renderChips(containerId, options, key, { icons = null } = {}) {
    const container = document.getElementById(containerId)
    if (!container) return

    container.innerHTML = Object.entries(options).map(([value, label]) => `
        <button type="button" class="chip" data-value="${value}" aria-pressed="false">
            ${icons ? `<i class="${icons[value] || 'ri-price-tag-3-line'}"></i>` : ''}
            <span>${label}</span>
            <small class="chip__count">${optionCount(key, value)}</small>
        </button>
    `).join('')
    syncChips(containerId, key)

    container.addEventListener('click', e => {
        const chip = e.target.closest('.chip')
        if (!chip) return
        exploreState[key] = chip.dataset.value
        /* Chọn kiểu biển thì loại hình tự chuyển sang "Biển đảo" (và ngược lại bỏ kiểu biển khi đổi loại hình khác) */
        if (key === 'beach' && exploreState.beach !== 'all' && exploreState.category !== 'bien') {
            exploreState.category = 'bien'
            syncChips('category-filters', 'category')
        }
        if (key === 'category' && exploreState.category !== 'bien' && exploreState.beach !== 'all') {
            exploreState.beach = 'all'
            syncChips('beach-filters', 'beach')
        }
        syncChips(containerId, key)
        renderGrid()
    })
}

/* Có bộ lọc nào đang bật không (để hiện nút "Xóa bộ lọc") */
const filtersActive = () => exploreState.region !== 'all' || exploreState.category !== 'all' || exploreState.beach !== 'all'
    || exploreState.month > 0 || exploreState.budget !== 'all' || exploreState.co2 || exploreState.green.length || exploreState.favoritesOnly || exploreState.railOnly || exploreState.query.trim() !== ''

function resetFilters() {
    Object.assign(exploreState, { region: 'all', category: 'all', beach: 'all', month: 0, budget: 'all', co2: '', green: [], favoritesOnly: false, railOnly: false, query: '' })
    const search = document.getElementById('explore-search')
    if (search) search.value = ''
    syncFilterControls()
    renderGrid()
}

/* Đưa mọi ô lọc về đúng exploreState (sau khi xóa bộ lọc, bỏ bớt một điều kiện, bấm hàng lọc nhanh…) */
function syncFilterControls() {
    syncChips('region-filters', 'region')
    syncChips('category-filters', 'category')
    syncChips('beach-filters', 'beach')
    const select = (id, value, on) => {
        const el = document.getElementById(id)
        if (!el) return
        el.value = value
        el.parentElement.classList.toggle('month-filter--active', on)
    }
    select('month-filter', String(exploreState.month), exploreState.month > 0)
    select('budget-filter', exploreState.budget, exploreState.budget !== 'all')
    const fav = document.getElementById('fav-filter')
    if (fav) {
        fav.classList.toggle('chip--active', exploreState.favoritesOnly)
        fav.setAttribute('aria-pressed', exploreState.favoritesOnly)
    }
}

/*
 * Số đếm cạnh mỗi chip = số điểm đến nếu chọn chip đó, giữ nguyên các bộ lọc khác đang bật
 * (đổi loại hình khác Biển đảo thì bỏ luôn kiểu biển nên không tính kiểu biển). Chip ra 0 điểm thì mờ đi.
 */
function updateChipCounts() {
    const skips = { region: 'region', category: ['category', 'beach'], beach: 'beach' }
    const ids = { region: 'region-filters', category: 'category-filters', beach: 'beach-filters' }
    Object.entries(ids).forEach(([key, id]) => {
        document.querySelectorAll(`#${id} .chip`).forEach(chip => {
            const value = chip.dataset.value
            const skip = key === 'category' && value === 'bien' ? 'category' : skips[key]
            const n = countWith(skip, d => (value === 'all' ? key !== 'beach' || (d.beach || []).length > 0 : matchesFilter(key, value, d)))
            const small = chip.querySelector('.chip__count')
            if (small) small.textContent = n
            chip.classList.toggle('chip--empty', n === 0 && value !== exploreState[key])
        })
    })
    /* Kiểu biển chỉ hiện khi đang xem Biển đảo (đỡ rối cho các loại hình khác) */
    const beach = document.getElementById('beach-group')
    if (beach) beach.hidden = exploreState.category !== 'bien' && exploreState.beach === 'all'
}

/* Hàng chip "đang lọc" trên lưới: thấy ngay mình đang lọc gì, bấm × để bỏ từng điều kiện */
function activeFilterList() {
    const s = exploreState
    const greens = GREEN_FILTERS()
    return [
        s.query.trim() && ['query', 'ri-search-line', `“${s.query.trim()}”`, () => {
            s.query = ''
            const search = document.getElementById('explore-search')
            if (search) search.value = ''
        }],
        s.region !== 'all' && ['region', 'ri-map-pin-2-line', REGIONS[s.region], () => { s.region = 'all' }],
        s.category !== 'all' && ['category', CATEGORY_ICONS[s.category] || 'ri-compass-3-line', CATEGORIES[s.category], () => { s.category = 'all'; s.beach = 'all' }],
        s.beach !== 'all' && ['beach', BEACH_ICONS[s.beach] || 'ri-sun-line', t(BEACH_TYPES[s.beach]), () => { s.beach = 'all' }],
        s.month && ['month', 'ri-calendar-event-line', t('Đi vào tháng {m}', { m: monthLabel(s.month) }), () => { s.month = 0 }],
        s.budget !== 'all' && ['budget', 'ri-wallet-3-line', BUDGET_LABELS()[s.budget], () => { s.budget = 'all' }],
        s.railOnly && ['rail', 'ri-train-line', t('Đi tàu được'), () => { s.railOnly = false }],
        s.co2 && ['co2', 'ri-leaf-line', t('Ít CO₂ từ {city}', { city: hubName(s.co2) }), () => { s.co2 = '' }],
        ...s.green.map(key => {
            const g = greens.find(([k]) => k === key)
            return g && [`green:${key}`, g[1], g[2], () => { s.green = s.green.filter(k => k !== key) }]
        }),
        s.favoritesOnly && ['favorites', 'ri-heart-3-fill', t('Yêu thích'), () => { s.favoritesOnly = false }],
        s.near && ['near', 'ri-focus-3-line', t('Gần tôi'), () => {
            s.near = null
            const btn = document.getElementById('near-filter')
            btn?.setAttribute('aria-pressed', 'false')
            btn?.classList.remove('chip--active')
        }],
    ].filter(Boolean)
}

function renderActiveFilters() {
    const box = document.getElementById('active-filters')
    if (!box) return
    const list = activeFilterList()
    box.hidden = !list.length
    const esc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
    const label = text => esc(t('Bỏ lọc: {label}', { label: text }))
    box.innerHTML = list.map(([key, icon, text]) => `
        <button type="button" class="active-filter" data-remove="${key}" aria-label="${label(text)}" title="${label(text)}">
            <i class="${icon}" aria-hidden="true"></i> <span>${esc(text)}</span> <i class="ri-close-line" aria-hidden="true"></i>
        </button>`).join('') + (list.length > 1 ? `<button type="button" class="active-filters__clear" data-remove="all">${t('Xóa tất cả')}</button>` : '')
}

function initActiveFilters() {
    const box = document.getElementById('active-filters')
    box?.addEventListener('click', e => {
        const btn = e.target.closest('[data-remove]')
        if (!btn) return
        if (btn.dataset.remove === 'all') {
            exploreState.near = null
            document.getElementById('near-filter')?.classList.remove('chip--active')
            document.getElementById('near-filter')?.setAttribute('aria-pressed', 'false')
            return resetFilters()
        }
        const item = activeFilterList().find(([key]) => key === btn.dataset.remove)
        if (!item) return
        item[3]()
        syncFilterControls()
        renderGrid()
        /* Giữ focus trong hàng (chip vừa bấm đã mất) để người dùng bàn phím bỏ tiếp được */
        const next = box.querySelector('[data-remove]')
        if (next) next.focus()
        else document.getElementById('explore-search')?.focus({ preventScroll: true })
    })
}

/*
 * Ghi bộ lọc vào địa chỉ trang (?region=bac&category=bien&month=6…) để chia sẻ / quay lại đúng kết quả.
 * Chỉ ghi bằng replaceState (không thêm lịch sử), không ghi "Gần tôi" (vị trí chỉ nằm trên máy).
 */
const EXPLORE_PARAMS = ['q', 'region', 'category', 'beach', 'month', 'budget', 'rail', 'co2', 'green', 'favorites']
function writeExploreUrl() {
    if (!history.replaceState) return
    const s = exploreState
    const params = new URLSearchParams(location.search)
    EXPLORE_PARAMS.forEach(k => params.delete(k))
    const set = (k, v, on) => { if (on) params.set(k, v) }
    set('q', s.query.trim(), s.query.trim())
    set('region', s.region, s.region !== 'all')
    set('category', s.category, s.category !== 'all')
    set('beach', s.beach, s.beach !== 'all')
    set('month', s.month, s.month > 0)
    set('budget', s.budget, s.budget !== 'all')
    set('rail', '1', s.railOnly)
    set('co2', s.co2, s.co2)
    set('green', s.green.join(','), s.green.length)
    set('favorites', '1', s.favoritesOnly)
    const query = params.toString()
    const url = location.pathname + (query ? `?${query}` : '') + location.hash
    if (url !== location.pathname + location.search + location.hash) history.replaceState(history.state, '', url)
}

/* Đường bộ dài hơn đường chim bay khoảng 30% (giống trình lập kế hoạch) */
const ROAD_FACTOR_HOME = 1.3

/* "Gần tôi": lấy vị trí điện thoại (chỉ dùng trong trình duyệt, không gửi đi đâu) */
function initNearFilter() {
    const btn = document.getElementById('near-filter')
    if (!btn) return
    if (!('geolocation' in navigator)) {
        btn.hidden = true
        return
    }
    btn.addEventListener('click', () => {
        if (exploreState.near) {
            exploreState.near = null
            btn.setAttribute('aria-pressed', 'false')
            btn.classList.remove('chip--active')
            return renderGrid()
        }
        btn.classList.add('chip--loading')
        navigator.geolocation.getCurrentPosition(pos => {
            btn.classList.remove('chip--loading')
            exploreState.near = { lat: pos.coords.latitude, lng: pos.coords.longitude }
            btn.setAttribute('aria-pressed', 'true')
            btn.classList.add('chip--active')
            renderGrid()
            showToast(t('Đã sắp xếp điểm đến theo khoảng cách từ vị trí của bạn'))
        }, () => {
            btn.classList.remove('chip--loading')
            showToast(t('Không lấy được vị trí – hãy cho phép truy cập vị trí trong trình duyệt'))
        }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 })
    })
}

/* Nhắc chuyến đi đã lên kế hoạch: đang đi → hôm nay là ngày mấy; sắp đi (≤ 14 ngày) → đếm ngược */
const TRIP_BANNER_DISMISS = 'viet-travel:trip-banner-closed'

function renderTripBanner() {
    const box = document.getElementById('trip-banner')
    if (!box || typeof tripStatus !== 'function') return
    const plan = TripPlan.get()
    const status = tripStatus(plan)
    const today = currentIsoDate()
    let dismissed = ''
    try { dismissed = sessionStorage.getItem(TRIP_BANNER_DISMISS) || '' } catch { /* bỏ qua */ }
    if (!status || dismissed === today || (status.kind === 'upcoming' && status.inDays > 14)) return

    let text
    if (status.kind === 'ongoing') {
        let offset = status.dayIndex
        const stop = plan.stops.find(s => (offset -= s.days) < 0)
        text = t('Hôm nay là ngày {n}/{total} của chuyến đi – {name}', { n: status.dayIndex + 1, total: status.trip.days, name: getDestination(stop.id).name })
    } else {
        text = status.inDays === 1 ? t('Ngày mai khởi hành!') : t('Còn {n} ngày nữa là tới chuyến đi', { n: status.inDays })
    }
    box.innerHTML = `
        <i class="ri-suitcase-3-line trip-banner__icon"></i>
        <div class="trip-banner__text">
            <strong>${text}</strong>
            <a href="${plannerUrl(status.kind === 'ongoing' ? '#today' : '')}">${status.kind === 'ongoing' ? t('Xem lịch hôm nay') : t('Xem kế hoạch')} <i class="ri-arrow-right-line"></i></a>
        </div>
        <button type="button" class="trip-banner__close" aria-label="${t('Đóng')}"><i class="ri-close-line"></i></button>
    `
    box.hidden = false
    box.querySelector('.trip-banner__close').addEventListener('click', () => {
        box.hidden = true
        try { sessionStorage.setItem(TRIP_BANNER_DISMISS, today) } catch { /* bỏ qua */ }
    })
}

/* Danh sách hiện theo trang để trang chủ không quá dài (nhất là trên điện thoại) */
/* Điện thoại: 6 thẻ (3 hàng) mỗi lần thay vì 8 – trang chủ ngắn lại, "Xem thêm" vẫn mở tiếp */
const GRID_PAGE = typeof matchMedia === 'function' && matchMedia('(max-width: 576px)').matches ? 6 : 8

function renderGrid({ more = false } = {}) {
    const grid = document.getElementById('dest-grid')
    if (!grid) return
    exploreState.visible = more ? exploreState.visible + GRID_PAGE : GRID_PAGE

    const tokens = splitWords(exploreState.query)
    const results = DESTINATIONS
        .filter(d => passesFilters(d))
        .map(d => ({ d, match: tokens.length ? scoreDestination(d, tokens) : { score: 0, hint: '' } }))
        .filter(r => r.match)
        .map(r => (exploreState.near ? { ...r, km: distanceKm(exploreState.near, r.d) } : r))
        /* "Gần tôi" (khi không tìm kiếm): sắp theo khoảng cách; còn lại theo độ khớp từ khóa */
        .sort((a, b) => (exploreState.near && !tokens.length ? a.km - b.km : b.match.score - a.match.score))

    const shown = results.slice(0, exploreState.visible)
    grid.innerHTML = shown.map(r => (r.km != null && !r.match.hint
        ? destinationCard(r.d, t('Cách bạn ~{km} km', { km: Math.round(r.km * ROAD_FACTOR_HOME).toLocaleString(LANG === 'vi' ? 'vi-VN' : 'en-US') }), 'ri-focus-3-line')
        : !r.match.hint && exploreState.co2
            ? destinationCard(r.d, co2Hint(r.d.id), 'ri-leaf-line')
            : destinationCard(r.d, r.match.hint))).join('')
    grid.dataset.results = results.length
    const rest = results.length - shown.length
    document.getElementById('explore-more-wrap').hidden = rest <= 0
    if (rest > 0) {
        document.getElementById('explore-more').innerHTML =
            `${t('Xem thêm {n} điểm đến', { n: Math.min(GRID_PAGE, rest) })} <i class="ri-arrow-down-s-line"></i>`
    }
    hydrateWikiImages(grid)
    syncFavoriteButtons(grid)
    syncPlanButtons(grid)
    updateExploreMap(results)

    document.getElementById('explore-empty').hidden = results.length > 0
    document.getElementById('explore-empty-text').textContent = exploreState.favoritesOnly && !Favorites.count()
        ? t('Bạn chưa lưu điểm đến nào. Nhấn biểu tượng ♥ trên thẻ để lưu lại nhé!')
        : !exploreState.query.trim() && activeFilterList().length
            ? (activeFilterList().length > 1 ? t('Chưa có nơi nào khớp cả {n} điều kiện. Bỏ bớt một điều kiện:', { n: activeFilterList().length }) : t('Chưa có nơi nào khớp điều kiện này.'))
            : t('Không tìm thấy điểm đến phù hợp. Hãy thử từ khóa khác nhé!')
    renderRelax(results.length)
    updateEcoFilters()
    updateChipCounts()
    renderActiveFilters()
    writeExploreUrl()
    document.getElementById('explore-result').textContent =
        t('Hiển thị {count} / {total} điểm đến', { count: results.length, total: DESTINATIONS.length })

    const reset = document.getElementById('filter-reset')
    if (reset) reset.hidden = !filtersActive()
    updateFilterSheet(results.length)

    const tip = document.getElementById('explore-tip')
    const looseSearch = LANG === 'vi' && tokens.some(token => !hasDiacritics(token)) && results.length > 4
    tip.hidden = !looseSearch
    if (looseSearch) {
        tip.textContent = `Mẹo: gõ có dấu (ví dụ "phở" thay vì "pho") để kết quả chính xác hơn.`
    }
}

/*==================== BỘ LỌC: BẢNG TRƯỢT TRÊN ĐIỆN THOẠI ====================*/
/* Số bộ lọc đang bật (không tính ô tìm kiếm – ô này luôn hiện ngoài bảng) */
const activeFilterCount = () => [
    exploreState.region !== 'all', exploreState.category !== 'all', exploreState.beach !== 'all',
    exploreState.month > 0, exploreState.budget !== 'all', Boolean(exploreState.co2), exploreState.green.length > 0, exploreState.favoritesOnly, exploreState.railOnly, Boolean(exploreState.near),
].filter(Boolean).length

function updateFilterSheet(count) {
    const badge = document.getElementById('filter-count')
    if (!badge) return
    const n = activeFilterCount()
    badge.textContent = n
    badge.hidden = !n
    document.getElementById('filter-toggle').classList.toggle('filter-toggle--active', n > 0)
    document.getElementById('filter-sheet-apply').textContent = t('Xem {n} điểm đến', { n: count })
    document.getElementById('filter-sheet-reset').hidden = !n
}

function initFilterSheet() {
    const toggle = document.getElementById('filter-toggle')
    const sheet = document.getElementById('filter-sheet')
    const backdrop = document.getElementById('filter-sheet-backdrop')
    if (!toggle || !sheet) return
    const setOpen = open => {
        sheet.classList.toggle('filter-sheet--open', open)
        backdrop.hidden = !open
        document.body.classList.toggle('sheet-open', open)
        toggle.setAttribute('aria-expanded', open)
        if (open) {
            sheet.setAttribute('role', 'dialog')
            sheet.setAttribute('aria-modal', 'true')
            document.getElementById('filter-sheet-close').focus()
        } else {
            sheet.removeAttribute('role')
            sheet.removeAttribute('aria-modal')
        }
    }
    const close = ({ focus = true, scroll = false } = {}) => {
        if (!sheet.classList.contains('filter-sheet--open')) return
        setOpen(false)
        if (scroll) document.getElementById('dest-grid').scrollIntoView({ behavior: 'smooth', block: 'start' })
        else if (focus) toggle.focus()
    }
    toggle.addEventListener('click', () => setOpen(true))
    document.getElementById('filter-sheet-close').addEventListener('click', () => close())
    backdrop.addEventListener('click', () => close())
    document.getElementById('filter-sheet-apply').addEventListener('click', () => close({ scroll: true }))
    document.getElementById('filter-sheet-reset').addEventListener('click', () => resetFilters())
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close() })
    /* Xoay ngang / mở rộng cửa sổ sang giao diện máy tính: đóng bảng để không khóa cuộn trang */
    window.matchMedia('(max-width: 767px)').addEventListener('change', e => { if (!e.matches) close({ focus: false }) })
}

function initFavoriteFilter() {
    const btn = document.getElementById('fav-filter')
    const counter = document.getElementById('fav-count')
    if (!btn) return

    const update = () => { counter.textContent = Favorites.count() }
    btn.addEventListener('click', () => {
        exploreState.favoritesOnly = !exploreState.favoritesOnly
        btn.classList.toggle('chip--active', exploreState.favoritesOnly)
        btn.setAttribute('aria-pressed', exploreState.favoritesOnly)
        renderGrid()
    })
    window.addEventListener('favorites:change', () => {
        update()
        if (exploreState.favoritesOnly) renderGrid()
    })
    if (new URLSearchParams(location.search).get('favorites') === '1') btn.click()
    update()
}

/* Lọc điểm đến theo tháng muốn đi (dựa trên mùa đẹp) */
function initMonthFilter() {
    const select = document.getElementById('month-filter')
    if (!select) return
    select.innerHTML = [`<option value="0">${t('Mọi tháng')}</option>`,
        ...Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${t('Đi vào tháng {m}', { m: monthLabel(i + 1) })}</option>`)].join('')
    select.addEventListener('change', () => {
        exploreState.month = Number(select.value)
        select.parentElement.classList.toggle('month-filter--active', exploreState.month > 0)
        renderGrid()
    })
}

function initBudgetFilter() {
    const select = document.getElementById('budget-filter')
    if (!select) return
    select.innerHTML = [
        ['all', t('Mọi ngân sách')],
        ['low', t('3 ngày dưới 2 triệu')],
        ['mid', t('3 ngày 2 – 2,5 triệu')],
        ['high', t('3 ngày trên 2,5 triệu')],
    ].map(([v, label]) => `<option value="${v}">${label}</option>`).join('')
    select.title = t('Chi phí ước tính 3 ngày 2 đêm / người, mức tiết kiệm, chưa gồm vé tới nơi')
    select.addEventListener('change', () => {
        exploreState.budget = select.value
        select.parentElement.classList.toggle('month-filter--active', exploreState.budget !== 'all')
        renderGrid()
    })
}

/*==================== BỘ LỌC: ĐIỀU KIỆN CHUNG ====================*/
/*
 * Mỗi điều kiện một hàm; passesFilters(d, skip) bỏ qua điều kiện skip – dùng để đếm số điểm của từng ô lọc
 * theo các bộ lọc khác đang bật, và để gợi ý bỏ bớt một điều kiện khi không còn kết quả.
 */
const FILTER_TESTS = {
    region: d => exploreState.region === 'all' || d.region === exploreState.region,
    category: d => exploreState.category === 'all' || d.categories.includes(exploreState.category),
    beach: d => exploreState.beach === 'all' || (d.beach || []).includes(exploreState.beach),
    favorites: d => !exploreState.favoritesOnly || Favorites.has(d.id),
    rail: d => !exploreState.railOnly || Boolean(railStationOf(d.id)),
    month: d => !exploreState.month || d.bestMonths.includes(exploreState.month),
    budget: d => inBudget(d.id),
    co2: d => !exploreState.co2 || lowCo2(d.id, exploreState.co2),
    green: d => exploreState.green.every(k => destGreen(d.id)[k]),
}
const passesFilters = (d, skip = '') => Object.entries(FILTER_TESTS).every(([key, test]) => [].concat(skip).includes(key) || test(d))
    && (!exploreState.query.trim() || Boolean(scoreDestination(d, splitWords(exploreState.query))))
const countWith = (skip, extra) => DESTINATIONS.filter(d => passesFilters(d, skip) && extra(d)).length

/* Ngân sách 3 ngày 2 đêm / người, mức tiết kiệm (DEST_COSTS sinh khi build, cùng công thức trang điểm đến) */
const BUDGETS = { low: [0, 2e6], mid: [2e6, 2.5e6], high: [2.5e6, Infinity] }
const BUDGET_LABELS = () => ({ low: t('3 ngày dưới 2 triệu'), mid: t('3 ngày 2 – 2,5 triệu'), high: t('3 ngày trên 2,5 triệu') })
function inBudget(id) {
    const range = BUDGETS[exploreState.budget]
    const cost = typeof DEST_COSTS !== 'undefined' && DEST_COSTS[id] ? DEST_COSTS[id][0] : null
    return !range || cost === null || (cost >= range[0] && cost < range[1])
}

/*
 * "Ít CO₂": cách đi ít phát thải nhất từ Hà Nội / TP.HCM / Đà Nẵng ≤ CO2_MAX_KG / người, một chiều (DEST_CO2 sinh khi build theo
 * hệ số đã công bố; điểm chỉ có số liệu tính một phần – có đoạn tàu thủy – không được tính là "ít CO₂").
 */
const CO2_MAX_KG = 15
const CO2_HUB_INDEX = { 'ha-noi': 0, 'sai-gon': 1, 'da-nang': 2 }
const CO2_DEFAULT_HUB = 'ha-noi'
const co2From = (id, hub) => (typeof DEST_CO2 !== 'undefined' && DEST_CO2[id] ? DEST_CO2[id][CO2_HUB_INDEX[hub]] : null)
function lowCo2(id, hub = exploreState.co2) {
    if (!hub) return true
    const kg = co2From(id, hub)
    return kg != null && kg > 0 && kg <= CO2_MAX_KG
}
const hubName = hub => (getDestination(hub) || {}).name || hub
/* Dòng "vì sao khớp" trên thẻ khi lọc Ít CO₂: Từ Hà Nội: ~9 kg CO₂e */
const co2Hint = id => (exploreState.co2 && co2From(id, exploreState.co2) > 0
    ? t('Từ {city}: {co2}', { city: hubName(exploreState.co2), co2: co2Text(co2From(id, exploreState.co2)) }) : '')

/*
 * Chỗ ở xanh: chứng nhận bên thứ ba / lựa chọn cộng đồng / Eco. Chỉ hiện ô có từ GREEN_FILTER_MIN điểm đến trở lên
 * (ít hơn thì lọc ra gần như trống) – chưa đủ dữ liệu thì không có ô nào.
 */
const GREEN_FILTER_MIN = 3
const GREEN_FILTERS = () => [
    ['certified', 'ri-shield-check-line', t('Có chỗ ở có chứng nhận')],
    ['community', 'ri-community-line', t('Có lựa chọn cộng đồng')],
    ['eco', 'ri-leaf-line', t('Có lựa chọn Eco')],
].filter(([key]) => DESTINATIONS.filter(d => destGreen(d.id)[key]).length >= GREEN_FILTER_MIN)

/*==================== BỘ LỌC "ĐI XANH" + HÀNG LỌC NHANH ====================*/
/*
 * Nhóm "Đi xanh" trong bảng lọc: chip Đi tàu được, chip Ít CO₂ khi đến (bật thì mở hàng chọn nơi xuất phát), chip chỗ ở xanh.
 * Hàng lọc nhanh trên lưới (thấy ngay cả trên điện thoại): Đi tàu được · Ít CO₂ từ Hà Nội · Đẹp tháng này – dùng chung exploreState.
 */
const ecoChip = (attrs, icon, label) => `
    <button type="button" class="chip chip--eco" ${attrs} aria-pressed="false">
        <i class="${icon} chip__icon" aria-hidden="true"></i><i class="ri-check-line chip__on" aria-hidden="true"></i>
        <span>${label}</span> <small class="chip__count"></small>
    </button>`
const thisMonth = () => new Date().getMonth() + 1
/* Chip gợi ý theo mùa ("Biển đảo tháng 6", "Núi rừng tháng 10"): loại hình có nhiều điểm đẹp nhất tháng này, đếm từ dữ liệu */
const seasonalCategory = () => ['bien', 'nui']
    .map(cat => [cat, DESTINATIONS.filter(d => d.categories.includes(cat) && d.bestMonths.includes(thisMonth())).length])
    .sort((a, b) => b[1] - a[1])[0][0]

function initEcoFilters() {
    const box = document.getElementById('eco-filters')
    if (!box) return
    const params = new URLSearchParams(location.search)
    if (CO2_HUB_INDEX[params.get('co2')] != null) exploreState.co2 = params.get('co2')
    if (params.get('rail') === '1') exploreState.railOnly = true
    const greens = GREEN_FILTERS()
    exploreState.green = (params.get('green') || '').split(',').filter(k => greens.some(([g]) => g === k))

    box.innerHTML = `
        <span class="filter-group__label"><i class="ri-leaf-line"></i> ${t('Đi xanh')}
            <a class="filter-group__help" href="${SITE_ROOT}${LANG_PREFIX}tieu-chi-badge/index.html">${t('Tiêu chí là gì?')}</a></span>
        <div class="chip-row" role="group" aria-label="${t('Đi xanh')}">
            ${ecoChip(`id="rail-filter" data-eco="rail" title="${t('Điểm đến có ga tàu hỏa')}"`, 'ri-train-line', t('Đi tàu được'))}
            ${ecoChip(`id="co2-filter" data-eco="co2" aria-controls="co2-origins" title="${t('CO₂e ước tính / người, một chiều, theo cách đi ít phát thải nhất (tàu hỏa, xe khách hoặc máy bay) – tối đa {kg} kg', { kg: CO2_MAX_KG })}"`, 'ri-leaf-line', t('Ít CO₂ khi đến'))}
            ${greens.map(([key, icon, label]) => ecoChip(`data-eco="green" data-key="${key}"`, icon, label)).join('')}
        </div>
        <div class="co2-origins" id="co2-origins" role="group" aria-label="${t('Ít CO₂ khi đến')}">
            <span class="co2-origins__label">${t('Từ')}</span>
            ${Object.keys(CO2_HUB_INDEX).map(hub => `<button type="button" class="chip" data-hub="${hub}" aria-pressed="false"><span>${hubName(hub)}</span> <small class="chip__count"></small></button>`).join('')}
        </div>`

    const quick = document.getElementById('quick-filters')
    if (quick) {
        quick.setAttribute('role', 'group')
        quick.setAttribute('aria-label', t('Lọc nhanh'))
        quick.innerHTML = `
            ${ecoChip('data-quick="rail"', 'ri-train-line', t('Đi tàu được'))}
            ${ecoChip('data-quick="co2"', 'ri-leaf-line', t('Ít CO₂ từ {city}', { city: hubName(CO2_DEFAULT_HUB) }))}
            <button type="button" class="chip" data-quick="month" aria-pressed="false"><i class="ri-sun-line"></i> <span>${t('Đẹp tháng này')}</span> <small class="chip__count"></small></button>
            <button type="button" class="chip" data-quick="season" aria-pressed="false"><i class="${seasonalCategory() === 'bien' ? 'ri-sailboat-line' : 'ri-landscape-line'}"></i> <span>${t('{cat} tháng {m}', { cat: CATEGORIES[seasonalCategory()], m: monthLabel(thisMonth()) })}</span> <small class="chip__count"></small></button>`
        quick.hidden = false
    }

    const toggle = action => {
        if (action === 'rail') exploreState.railOnly = !exploreState.railOnly
        else if (action === 'co2') exploreState.co2 = exploreState.co2 ? '' : CO2_DEFAULT_HUB
        else if (action === 'quick-co2') exploreState.co2 = exploreState.co2 === CO2_DEFAULT_HUB ? '' : CO2_DEFAULT_HUB
        else if (action === 'month') exploreState.month = exploreState.month === thisMonth() ? 0 : thisMonth()
        else if (action === 'season') {
            const on = exploreState.category === seasonalCategory() && exploreState.month === thisMonth()
            exploreState.category = on ? 'all' : seasonalCategory()
            exploreState.beach = 'all'
            exploreState.month = on ? 0 : thisMonth()
        }
        syncFilterControls()
        renderGrid()
    }
    box.addEventListener('click', e => {
        const chip = e.target.closest('[data-eco], [data-hub]')
        if (!chip || chip.getAttribute('aria-disabled') === 'true') return
        if (chip.dataset.hub) {
            exploreState.co2 = chip.dataset.hub
            return renderGrid()
        }
        if (chip.dataset.eco === 'green') {
            const key = chip.dataset.key
            exploreState.green = exploreState.green.includes(key) ? exploreState.green.filter(k => k !== key) : [...exploreState.green, key]
            return renderGrid()
        }
        toggle(chip.dataset.eco)
    })
    quick?.addEventListener('click', e => {
        const chip = e.target.closest('[data-quick]')
        if (!chip || chip.getAttribute('aria-disabled') === 'true') return
        toggle(chip.dataset.quick === 'co2' ? 'quick-co2' : chip.dataset.quick)
    })

    /* Dải giới thiệu trên lưới (?rail=1 / ?co2=ha-noi khi mở từ trang khác): bấm thì bật lọc và cuộn tới lưới */
    document.querySelectorAll('[data-rail-on], [data-co2-on]').forEach(a => a.addEventListener('click', e => {
        e.preventDefault()
        if (a.hasAttribute('data-rail-on')) exploreState.railOnly = true
        else exploreState.co2 = a.dataset.co2On
        renderGrid()
        document.getElementById('place')?.scrollIntoView({ behavior: 'smooth' })
    }))
}

/* Trạng thái bật / số đếm / vô hiệu của các chip xanh – gọi sau mỗi lần lọc (không vẽ lại nút để giữ focus bàn phím) */
function updateEcoFilters() {
    const set = (chip, on, count) => {
        chip.classList.toggle('chip--active', on)
        chip.setAttribute('aria-pressed', on)
        const off = !on && count === 0
        chip.classList.toggle('chip--disabled', off)
        chip.setAttribute('aria-disabled', off)
        const small = chip.querySelector('.chip__count')
        if (small) small.textContent = count
    }
    const hub = exploreState.co2 || CO2_DEFAULT_HUB
    document.querySelectorAll('[data-eco="rail"], [data-quick="rail"]').forEach(c => set(c, exploreState.railOnly, countWith('rail', d => Boolean(railStationOf(d.id)))))
    document.querySelectorAll('[data-eco="co2"]').forEach(c => set(c, Boolean(exploreState.co2), countWith('co2', d => lowCo2(d.id, hub))))
    document.querySelectorAll('[data-quick="co2"]').forEach(c => set(c, exploreState.co2 === CO2_DEFAULT_HUB, countWith('co2', d => lowCo2(d.id, CO2_DEFAULT_HUB))))
    document.querySelectorAll('[data-quick="month"]').forEach(c => set(c, exploreState.month === thisMonth(), countWith('month', d => d.bestMonths.includes(thisMonth()))))
    document.querySelectorAll('[data-quick="season"]').forEach(c => {
        const cat = seasonalCategory()
        set(c, exploreState.category === cat && exploreState.month === thisMonth(), countWith(['category', 'beach', 'month'], d => d.categories.includes(cat) && d.bestMonths.includes(thisMonth())))
    })
    document.querySelectorAll('[data-hub]').forEach(c => set(c, exploreState.co2 === c.dataset.hub, countWith('co2', d => lowCo2(d.id, c.dataset.hub))))
    document.querySelectorAll('[data-eco="green"]').forEach(c => {
        const key = c.dataset.key
        set(c, exploreState.green.includes(key), countWith('green', d => [...exploreState.green, key].every(k => destGreen(d.id)[k])))
    })
    const origins = document.getElementById('co2-origins')
    if (origins) origins.classList.toggle('co2-origins--open', Boolean(exploreState.co2))
    document.getElementById('co2-filter')?.setAttribute('aria-expanded', Boolean(exploreState.co2))
}

/*
 * Không còn kết quả: gợi ý bỏ đúng một điều kiện có lợi nhất (nhiều điểm đến nhất), kèm số điểm.
 * Không gợi ý khi đang tìm bằng từ khóa (người dùng tự sửa từ khóa) hoặc khi chỉ có một điều kiện.
 */
function relaxOptions() {
    const s = exploreState
    return [
        s.railOnly && ['rail', t('Đi tàu được'), () => { s.railOnly = false }],
        s.co2 && ['co2', t('Ít CO₂ từ {city}', { city: hubName(s.co2) }), () => { s.co2 = '' }],
        s.green.length && ['green', GREEN_FILTERS().filter(([k]) => s.green.includes(k)).map(g => g[2]).join(', '), () => { s.green = [] }],
        s.month && ['month', t('Đi vào tháng {m}', { m: monthLabel(s.month) }), () => { s.month = 0 }],
        s.budget !== 'all' && ['budget', BUDGET_LABELS()[s.budget], () => { s.budget = 'all' }],
        s.category !== 'all' && ['category', CATEGORIES[s.category], () => { s.category = 'all'; s.beach = 'all' }],
        s.beach !== 'all' && ['beach', t(BEACH_TYPES[s.beach]), () => { s.beach = 'all' }],
        s.region !== 'all' && ['region', REGIONS[s.region], () => { s.region = 'all' }],
    ].filter(Boolean)
}

let nameIndex = null
const destinationNameIndex = () => (nameIndex ||= SearchCore.prepare(DESTINATIONS.map(d => ({ n: d.name, k: SearchCore.plain(`${d.name} ${d.province || ''}`), t: 'dest' }))))

function renderRelax(count) {
    const empty = document.getElementById('explore-empty')
    if (!empty) return
    let box = document.getElementById('explore-relax')
    if (!box) {
        box = document.createElement('p')
        box.id = 'explore-relax'
        box.className = 'explore__relax'
        empty.appendChild(box)
        box.addEventListener('click', e => {
            const tryName = e.target.closest('[data-try]')
            const input = document.getElementById('explore-search')
            if (tryName && input) {
                input.value = tryName.dataset.try
                input.dispatchEvent(new Event('input', { bubbles: true }))
                return
            }
            const btn = e.target.closest('[data-relax]')
            const option = btn && relaxOptions().find(o => o[0] === btn.dataset.relax)
            if (!option) return
            option[2]()
            syncFilterControls()
            renderGrid()
        })
    }
    /* Gõ sai tên ("hoi na", "phu qoc"): "Không thấy? Thử…" + tối đa 3 điểm đến tên gần đúng (SearchCore trong search.js) */
    if (!count && exploreState.query.trim() && typeof SearchCore !== 'undefined') {
        const near = SearchCore.nearest(destinationNameIndex(), exploreState.query)
        box.hidden = !near.length
        box.innerHTML = near.length ? `<span class="explore__relax-label">${t('Không thấy? Thử:')}</span> ${near.map(x => `<button type="button" class="chip" data-try="${x.n.replace(/"/g, '&quot;')}">${x.n}</button>`).join('')}` : ''
        return
    }
    const options = count || exploreState.favoritesOnly || exploreState.query.trim() ? [] : relaxOptions()
    /* Số điểm khi bỏ từng điều kiện: tạm bỏ, lọc lại, rồi trả trạng thái cũ (bỏ loại hình thì bỏ luôn kiểu biển) */
    const scored = options.length ? options.map(o => {
        const saved = { ...exploreState, green: [...exploreState.green] }
        o[2]()
        const n = DESTINATIONS.filter(d => passesFilters(d)).length
        Object.assign(exploreState, saved)
        return [o, n]
    }).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]) : []
    box.hidden = !scored.length
    if (!scored.length) return
    /* Tối đa 3 cách gỡ, cách nhiều kết quả nhất đứng đầu */
    box.innerHTML = scored.slice(0, 3).map(([option, n]) => `<button type="button" class="filter-reset" data-relax="${option[0]}"><i class="ri-close-circle-line"></i> ${t('Bỏ "{label}" → {n} điểm đến', { label: option[1], n })}</button>`).join('')
}

/*==================== BẠN ĐÃ XEM GẦN ĐÂY ====================*/
function initRecent() {
    const box = document.getElementById('recent')
    const list = document.getElementById('recent-list')
    if (!box || !list || typeof Recent === 'undefined') return
    const TYPES = { dest: t('Điểm đến'), tour: t('Tour'), trek: t('Trekking') }
    const url = x => (x.t === 'dest' ? destinationUrl(x.id) : `${SITE_ROOT}${LANG_PREFIX}${x.t === 'tour' ? 'tour' : 'trekking'}/${x.id}/index.html`)
    const nameOf = n => (n && typeof n === 'object' ? n[LANG] || n.vi || Object.values(n)[0] : n)
    const items = Recent.list()
        .filter(x => TYPES[x.t])
        .map(x => ({ ...x, dest: getDestination(x.t === 'dest' ? x.id : x.d), n: nameOf(x.n) }))
        .filter(x => (x.t === 'dest' ? x.dest : x.n))
        .slice(0, 6)
    box.hidden = !items.length
    if (!items.length) return
    list.innerHTML = items.map(x => `
        <a href="${url(x)}" class="recent__item">
            ${x.dest ? `<img data-wiki="${wikiAttr(heroCandidates(x.dest))}" data-width="480" alt="" loading="lazy">` : '<span class="recent__noimg"><i class="ri-image-line"></i></span>'}
            <span class="recent__text"><small>${TYPES[x.t]}</small><strong>${x.t === 'dest' ? x.dest.name : x.n}</strong></span>
        </a>`).join('')
    hydrateWikiImages(list)
    document.getElementById('recent-clear')?.addEventListener('click', () => {
        Recent.clear()
        box.hidden = true
    })
}

/* Dải giới thiệu trên lưới: số điểm đến · số điểm đi tàu được (bấm = bật lọc) · Badge là gì? */
function initExploreIntro() {
    const box = document.getElementById('explore-intro')
    if (!box) return
    const rail = DESTINATIONS.filter(d => railStationOf(d.id)).length
    const low = DESTINATIONS.filter(d => lowCo2(d.id, CO2_DEFAULT_HUB)).length
    box.innerHTML = `<span>${t('{n} điểm đến', { n: DESTINATIONS.length })}</span>
        <a href="?rail=1#place" data-rail-on><i class="ri-train-line"></i> ${t('{n} điểm đi tàu được', { n: rail })}</a>
        ${low ? `<a href="?co2=${CO2_DEFAULT_HUB}#place" data-co2-on="${CO2_DEFAULT_HUB}"><i class="ri-leaf-line"></i> ${t('{n} điểm ít CO₂ từ {city}', { n: low, city: hubName(CO2_DEFAULT_HUB) })}</a>` : ''}
        <a href="${SITE_ROOT}${LANG_PREFIX}tieu-chi-badge/index.html"><i class="ri-shield-check-line"></i> ${t('Badge là gì?')}</a>`
    box.hidden = false
}

function initExplore() {
    const params = new URLSearchParams(location.search)
    if (REGIONS[params.get('region')]) exploreState.region = params.get('region')
    /* ?beach=<kiểu> (liên kết từ trang chủ đề Biển): lọc sẵn kiểu biển */
    if (BEACH_TYPES[params.get('beach')]) Object.assign(exploreState, { beach: params.get('beach'), category: 'bien' })
    else if (CATEGORIES[params.get('category')]) exploreState.category = params.get('category')
    const month = Number(params.get('month'))
    if (month >= 1 && month <= 12) exploreState.month = month
    if (BUDGETS[params.get('budget')]) exploreState.budget = params.get('budget')
    exploreState.query = (params.get('q') || '').slice(0, 80)

    renderChips('region-filters', { all: t('Tất cả'), ...REGIONS }, 'region')
    renderChips('category-filters', { all: t('Mọi loại hình'), ...CATEGORIES }, 'category', { icons: CATEGORY_ICONS })
    renderChips('beach-filters', { all: t('Mọi bãi biển'), ...Object.fromEntries(Object.entries(BEACH_TYPES).map(([k, v]) => [k, t(v)])) }, 'beach', { icons: BEACH_ICONS })
    document.getElementById('filter-reset')?.addEventListener('click', resetFilters)

    const search = document.getElementById('explore-search')
    if (search) {
        search.value = exploreState.query
        search.addEventListener('input', () => {
            exploreState.query = search.value
            renderGrid()
        })
    }

    document.querySelectorAll('.view-toggle__btn').forEach(btn =>
        btn.addEventListener('click', () => setView(btn.dataset.view)))
    if (params.get('view') === 'map') setView('map')

    initFavoriteFilter()
    initMonthFilter()
    initRecent()
    initBudgetFilter()
    initExploreIntro()
    initEcoFilters()
    initFilterSheet()
    initNearFilter()
    initActiveFilters()
    syncFilterControls()

    const count = document.getElementById('dest-count')
    if (count) count.textContent = DESTINATIONS.length

    renderGrid()

    document.getElementById('explore-more')?.addEventListener('click', () => renderGrid({ more: true }))
    document.getElementById('explore-all')?.addEventListener('click', () => {
        exploreState.visible = DESTINATIONS.length - GRID_PAGE
        renderGrid({ more: true })
    })
}

/*==================== ĐI ĐÂU THÁNG NÀY ====================*/
/* Chọn theo tháng trên máy người xem (không render sẵn khi build để luôn đúng tháng).
 * 6 thẻ = đủ hàng ở lưới 3 cột (máy tính) và 2 cột (máy tính bảng); điện thoại vuốt ngang */
const SEASON_COUNT = 6

function renderSeason() {
    const list = document.getElementById('season-list')
    if (!list) return
    const month = new Date().getMonth() + 1
    const picks = DESTINATIONS.filter(d => d.bestMonths.includes(month))
    const lead = document.getElementById('season-lead')
    if (lead) {
        lead.textContent = t('Tháng {m} có {n} điểm đến đang vào mùa đẹp nhất – thời tiết thuận lợi, cảnh sắc rực rỡ.', { m: monthLabel(month), n: picks.length })
    }
    /* Ưu tiên điểm đánh giá cao, mỗi vùng một điểm trước rồi mới lấp đủ – gợi ý đa dạng hơn */
    const byRating = [...picks].sort((a, b) => b.rating - a.rating)
    const chosen = byRating.filter((d, i) => byRating.findIndex(x => x.region === d.region) === i)
    byRating.forEach(d => { if (!chosen.includes(d)) chosen.push(d) })
    chosen.length = Math.min(chosen.length, SEASON_COUNT)
    list.innerHTML = chosen.map(d => destinationCard(d)).join('')
    renderSeasonEvents(month)
    syncFavoriteButtons(list)
    syncPlanButtons(list)
    /* Trang tĩnh "Tháng N nên đi đâu" của tháng hiện tại */
    const monthLink = document.getElementById('season-month-link')
    if (monthLink) monthLink.href = `${SITE_ROOT}${LANG_PREFIX}thang/${month}/index.html`

    document.getElementById('season-more')?.addEventListener('click', () => {
        const select = document.getElementById('month-filter')
        if (select) {
            select.value = String(month)
            select.dispatchEvent(new Event('change', { bubbles: true }))
        }
        document.getElementById('place')?.scrollIntoView({ behavior: 'smooth' })
    })
}

/*
 * Lễ hội & mùa đặc sắc trong tháng: mỗi sự kiện dẫn tới điểm đến tiêu biểu.
 * Trang đã build không gộp data/events.js vào gói JS: tải home-events/<lang>.json (window.HOME_EVENTS – tools/build.js)
 * khi người xem cuộn gần tới mục này. Mở home.html chưa build thì dùng EVENTS có sẵn.
 */
let homeEvents = null
function loadHomeEvents() {
    if (homeEvents) return homeEvents
    if (typeof EVENTS !== 'undefined') {
        homeEvents = Promise.resolve({ events: EVENTS, icons: Object.fromEntries(Object.entries(EVENT_TYPES).map(([k, v]) => [k, v.icon])) })
    } else if (window.HOME_EVENTS) {
        homeEvents = fetch(window.HOME_EVENTS).then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
        homeEvents.catch(() => { homeEvents = null })
    } else {
        homeEvents = Promise.resolve({ events: [], icons: {} })
    }
    return homeEvents
}

let seasonEventsMonth = null
let seasonEventsWatch = null
function renderSeasonEvents(month) {
    const box = document.getElementById('season-events')
    if (!box) return
    seasonEventsMonth = month
    const draw = () => loadHomeEvents().then(data => {
        if (seasonEventsMonth !== month) return
        drawSeasonEvents(box, month, data)
    }, () => { box.hidden = true })
    if (homeEvents || typeof IntersectionObserver === 'undefined') return draw()
    /* Chưa tải: chờ mục "Đi đâu tháng này" gần vào màn hình (khối đang ẩn nên quan sát cả mục) */
    if (seasonEventsWatch) return
    const target = box.closest('section') || box
    seasonEventsWatch = new IntersectionObserver(entries => {
        if (!entries.some(e => e.isIntersecting)) return
        seasonEventsWatch.disconnect()
        loadHomeEvents().then(data => drawSeasonEvents(box, seasonEventsMonth, data), () => { box.hidden = true })
    }, { rootMargin: '600px 0px' })
    seasonEventsWatch.observe(target)
}

function drawSeasonEvents(box, month, { events: all, icons }) {
    const events = all.filter(e => e.where !== 'all' && e.months?.length !== 12 && eventInMonth(e, month))
    box.hidden = !events.length
    box.innerHTML = events.length ? `
        <span class="season__events-title"><i class="ri-flag-2-line"></i> ${t('Lễ hội & mùa đặc sắc tháng {m}:', { m: monthLabel(month) })}</span>
        ${events.slice(0, 8).map(e => {
            const d = getDestination(e.where[0])
            return `<a href="${destinationUrl(d.id)}#climate" class="tag event-tag event-tag--${e.type}" title="${pickLang(e.desc)}">
                <i class="${icons[e.type]}"></i> ${pickLang(e.name)} · ${d.name}
            </a>`
        }).join('')}
        <a href="${SITE_ROOT}${LANG_PREFIX}le-hoi/index.html#thang-${month}" class="season__events-more">${t('Xem lịch lễ hội cả năm')} <i class="ri-arrow-right-line"></i></a>
    ` : ''
}

renderDiscover()
renderSeasonTours()
renderTripBanner()
renderSeason()
initExplore()
hydrateWikiImages()
