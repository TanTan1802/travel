/*==================== TRANG KHÁM PHÁ (SEO): GIÁ VÉ, THEO THÁNG, THEO CHỦ ĐỀ ====================*/
/*
 * Chỉ dùng khi build trang tĩnh (tools/build.js) – trình duyệt không cần file này.
 * - diem-den/<id>/gia-ve/   : bảng giá vé + giờ mở cửa mọi điểm tham quan của một điểm đến (mỗi điểm có anchor riêng)
 * - thang/<1..12>/          : tháng N nên đi đâu (điểm đến đúng mùa, lễ hội, lưu ý thời tiết)
 * - chu-de/<chủ đề | miền>/ : điểm đến theo loại hình (biển, núi…) hoặc theo miền
 * - le-hoi/                 : lịch lễ hội & sự kiện cả năm theo tháng (lọc theo loại, miền bằng guide.js)
 * Nội dung lấy từ dữ liệu sẵn có (destinations, itineraries, sights, events) nên tự cập nhật khi dữ liệu đổi.
 */
const PRICES_DIR = 'gia-ve'
const MONTH_DIR = 'thang'
const THEME_DIR = 'chu-de'
const FESTIVAL_DIR = 'le-hoi'

const REGION_SLUGS = { bac: 'mien-bac', trung: 'mien-trung', nam: 'mien-nam' }

const pricesUrl = id => `${SITE_ROOT}${LANG_PREFIX}diem-den/${id}/${PRICES_DIR}/index.html`
const monthUrl = m => `${SITE_ROOT}${LANG_PREFIX}${MONTH_DIR}/${m}/index.html`
const themeUrl = slug => `${SITE_ROOT}${LANG_PREFIX}${THEME_DIR}/${slug}/index.html`
const festivalUrl = (hash = '') => `${SITE_ROOT}${LANG_PREFIX}${FESTIVAL_DIR}/index.html${hash}`

/* Mã anchor không dấu: "Hang Sửng Sốt" → "hang-sung-sot" */
function slugify(text) {
    return text.toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function breadcrumbHtml(items) {
    return `
        <nav class="breadcrumb" aria-label="Breadcrumb">
            ${items.map(([label, url]) => `<a href="${url}">${label}</a>`).join('<i class="ri-arrow-right-s-line"></i>')}
        </nav>
    `
}

/* Dữ liệu cấu trúc BreadcrumbList (url tuyệt đối do build truyền vào) */
function breadcrumbJsonLd(items) {
    return {
        '@type': 'BreadcrumbList',
        itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: url })),
    }
}

/*---------- Giá vé & giờ mở cửa ----------*/
/* Danh sách điểm tham quan theo ngày lịch trình, mỗi điểm một lần (trùng tên → giữ lần đầu) */
function destinationSights(id) {
    const days = (typeof SIGHTS !== 'undefined' && SIGHTS[id]) || []
    const plan = (typeof ITINERARIES !== 'undefined' && ITINERARIES[id]) || { days: [] }
    const seen = new Set()
    return days.map((list, i) => ({
        title: plan.days[i] ? plan.days[i].title : '',
        sights: list.filter(s => !seen.has(s.name[0]) && seen.add(s.name[0])).map(s => ({ ...s, anchor: slugify(s.name[0]) })),
    })).filter(day => day.sights.length)
}

function pricesSummary(groups) {
    const all = groups.flatMap(g => g.sights)
    const bounds = all.map(s => priceBounds(s.price))
    const free = bounds.filter(([, hi]) => !hi).length
    const paid = bounds.filter(([, hi]) => hi)
    const low = paid.length ? Math.min(...paid.map(([lo, hi]) => lo || hi)) : 0
    const high = paid.length ? Math.max(...paid.map(([, hi]) => hi)) : 0
    return { count: all.length, free, low, high }
}

function pricesPage(d) {
    const groups = destinationSights(d.id)
    const sum = pricesSummary(groups)
    return `
        <section class="planner-hero guide-hero">
            <div class="container">
                ${breadcrumbHtml([[t('Trang chủ'), homeUrl()], [d.name, destinationUrl(d.id)]])}
                <span class="guide-hero__icon"><i class="ri-ticket-2-line"></i></span>
                <h1 class="planner-hero__title">${t('Giá vé tham quan {name} & giờ mở cửa', { name: d.name })}</h1>
                <p class="planner-hero__text">${t('{count} điểm tham quan theo lịch trình gợi ý, có giá vé, giờ mở cửa, địa chỉ và quán nước gần đó.', { count: sum.count })}</p>
            </div>
        </section>

        <div class="guide container">
            <aside class="guide__toc">
                <strong>${t('Nội dung')}</strong>
                <ol>${groups.map((g, i) => `<li><a href="#ngay-${i + 1}">${t('Ngày {n}', { n: i + 1 })}: ${g.title}</a></li>`).join('')}</ol>
            </aside>
            <article class="guide__body">
                <section class="guide-section">
                    <ul class="guide-section__list">
                        <li>${t('{count} điểm tham quan, {free} điểm miễn phí.', { count: sum.count, free: sum.free })}</li>
                        ${sum.high ? `<li>${t('Vé có phí từ {low} đến {high} mỗi người.', { low: formatVnd(sum.low), high: formatVnd(sum.high) })}</li>` : ''}
                        <li>${t('Thời điểm đẹp: {time}.', { time: d.bestTime })}</li>
                    </ul>
                </section>
                ${groups.map((g, i) => `
                    <section class="guide-section" id="ngay-${i + 1}">
                        <h2 class="guide-section__title">${t('Ngày {n}', { n: i + 1 })}: ${g.title}</h2>
                        <ul class="day-tl__sights">
                            ${g.sights.map(s => sightHtml({ ...s, dest: d.name }, { id: s.anchor })).join('')}
                        </ul>
                    </section>
                `).join('')}
                <p class="budget__note">${t('Giá tham khảo cho người lớn, có thể thay đổi theo mùa – hãy kiểm tra tại quầy vé hoặc trang chính thức. Thấy thông tin sai? Bấm "Báo sai" ở từng điểm.')}</p>
                <p><a href="${destinationUrl(d.id)}#itinerary" class="button button--flex">${t('Xem lịch trình {name}', { name: d.name })} <i class="ri-arrow-right-line"></i></a></p>
            </article>
        </div>

        <section class="section">
            <h2 class="section__title">${t('Điểm đến gần {name}', { name: d.name })}</h2>
            <div class="dest__grid container">${nearestDestinations(d, 3).map(x => destinationCard(x.d)).join('')}</div>
        </section>
    `
}

/* ItemList các điểm tham quan cho schema.org */
function pricesJsonLd(d, pageUrl) {
    const items = destinationSights(d.id).flatMap(g => g.sights)
    return {
        '@type': 'ItemList',
        name: t('Giá vé tham quan {name} & giờ mở cửa', { name: d.name }),
        itemListElement: items.map((s, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            item: {
                '@type': 'TouristAttraction',
                name: pickLang(s.name),
                url: `${pageUrl}#${s.anchor}`,
                address: { '@type': 'PostalAddress', streetAddress: s.address, addressRegion: d.province, addressCountry: 'VN' },
                isAccessibleForFree: !priceBounds(s.price)[1],
            },
        })),
    }
}

/*---------- Theo tháng ----------*/
/* Nhận xét chung về thời tiết từng tháng (bổ sung cho danh sách tự sinh) */
const MONTH_NOTES = {
    1: ['Miền Bắc lạnh và khô, vùng núi có thể có băng giá; miền Nam vào mùa khô nắng đẹp. Tết Nguyên Đán thường rơi vào cuối tháng 1 hoặc tháng 2.',
        'The north is cold and dry, with possible frost in the mountains; the south is in its sunny dry season. Tết usually falls in late January or February.'],
    2: ['Miền Bắc mưa phùn, se lạnh và vào mùa lễ hội đầu xuân; miền Nam khô ráo, nắng nhẹ.',
        'The north has drizzle, cool air and spring festivals; the south is dry with gentle sunshine.'],
    3: ['Miền Bắc ấm dần, hoa ban nở ở Tây Bắc; miền Trung bắt đầu nắng ráo; miền Nam nóng và khô.',
        'The north warms up and bauhinia blooms in the northwest; central Vietnam turns sunny; the south is hot and dry.'],
    4: ['Một trong những tháng dễ chịu nhất cả nước; biển miền Trung bắt đầu vào mùa đẹp. Dịp 30/4 – 1/5 rất đông khách.',
        'One of the most pleasant months nationwide; central beaches enter their best season. The 30 April – 1 May holiday is very busy.'],
    5: ['Biển miền Trung trong xanh, ít mưa; miền Bắc bắt đầu nóng; miền Nam và Tây Nguyên chớm mùa mưa.',
        'Central beaches are clear and dry; the north heats up; the south and Central Highlands enter the rainy season.'],
    6: ['Cao điểm hè: biển miền Bắc và miền Trung đông vui; miền Nam, Tây Nguyên, Phú Quốc có mưa rào chiều.',
        'Peak summer: northern and central beaches are lively; the south, Central Highlands and Phu Quoc get afternoon showers.'],
    7: ['Miền Bắc nóng, có thể có mưa bão; biển miền Trung vẫn nắng đẹp; miền Nam mưa rào ngắn.',
        'The north is hot with possible storms; central beaches stay sunny; the south has short showers.'],
    8: ['Miền Bắc vào mùa mưa bão; miền Trung còn nắng; cuối tháng lúa bắt đầu chín ở vùng cao Tây Bắc.',
        'The north is in storm season; central Vietnam is still sunny; rice terraces in the northwest start to ripen late in the month.'],
    9: ['Mùa lúa chín vàng ở Mù Cang Chải, Hoàng Su Phì; dịp Quốc khánh 2/9 đông khách; cuối tháng miền Trung bắt đầu mưa.',
        'Golden rice season in Mu Cang Chai and Hoang Su Phi; the 2 September holiday is busy; rains reach central Vietnam late in the month.'],
    10: ['Hà Nội vào thu mát mẻ; miền Trung mưa lớn, có thể ngập lụt; miền Tây vào mùa nước nổi.',
        'Hanoi has its mild autumn; central Vietnam gets heavy rain and possible floods; the Mekong Delta is in its flood season.'],
    11: ['Miền Bắc se lạnh, hoa tam giác mạch nở ở Hà Giang; miền Trung còn mưa; miền Nam và Phú Quốc bắt đầu mùa khô.',
        'The north is cool and buckwheat flowers bloom in Ha Giang; central Vietnam is still rainy; the south and Phu Quoc start their dry season.'],
    12: ['Miền Bắc lạnh, vùng núi cao có thể có băng tuyết; miền Nam và các đảo phía Nam khô ráo, nắng đẹp – mùa du lịch biển phía Nam.',
        'The north is cold with possible frost on high peaks; the south and southern islands are dry and sunny – beach season in the south.'],
}

const monthDestinations = m => DESTINATIONS.filter(d => d.bestMonths.includes(m)).sort((a, b) => b.rating - a.rating)
/*
 * "Đi trái mùa": tháng đầu / cuối của mỗi đoạn mùa đẹp (bestMonths, vòng qua năm) – thời tiết vẫn hợp đi,
 * giãn khách khỏi giữa mùa. Chỉ xét đoạn dài ≥ SHOULDER_MIN_SEASON tháng để "đầu" và "cuối" khác "giữa mùa".
 */
const SHOULDER_MIN_SEASON = 3
function seasonEdges(months) {
    const set = new Set(months || [])
    if (set.size >= 12) return { start: [], end: [] }
    const prev = x => (x === 1 ? 12 : x - 1)
    const next = x => (x === 12 ? 1 : x + 1)
    const start = []
    const end = []
    for (const m of set) {
        if (set.has(prev(m))) continue
        let len = 1
        let last = m
        while (set.has(next(last))) { last = next(last); len++ }
        if (len >= SHOULDER_MIN_SEASON) { start.push(m); end.push(last) }
    }
    return { start, end }
}
const shoulderDestinations = m => DESTINATIONS
    .map(d => { const e = seasonEdges(d.bestMonths); return [d, e.start.includes(m) ? 'start' : e.end.includes(m) ? 'end' : ''] })
    .filter(([, edge]) => edge)
    .sort((a, b) => b[0].rating - a[0].rating)

function monthShoulderHtml(m) {
    const list = shoulderDestinations(m)
    if (!list.length) return ''
    return `
                    <section class="guide-section" id="trai-mua">
                        <h2 class="guide-section__title">${t('Đi trái mùa: đầu hoặc cuối mùa đẹp')}</h2>
                        <p>${t('Tháng {m} là tháng đầu hoặc cuối mùa đẹp của các điểm dưới đây (theo thời điểm đẹp Việt Travel ghi cho từng nơi). Đi lúc này thời tiết vẫn hợp, lại giãn bớt khách khỏi giữa mùa – nhẹ hơn cho điểm đến và cho bạn. Tránh trùng nghỉ Tết, 30/4 – 1/5, 2/9 nếu muốn vắng.', { m: monthLabel(m) })}</p>
                        <ul class="guide-section__list">
                            ${list.map(([d, edge]) => `<li><a href="${destinationUrl(d.id)}"><strong>${d.name}</strong></a> – <em>${edge === 'start' ? t('đầu mùa') : t('cuối mùa')}</em>. ${t('Thời điểm đẹp: {time}.', { time: d.bestTime })}</li>`).join('')}
                        </ul>
                    </section>`
}
const monthEvents = m => EVENTS.filter(e => eventInMonth(e, m)).sort((a, b) => eventMonths(a)[0] - eventMonths(b)[0])

function monthTitle(m) {
    return t('Tháng {m} nên đi du lịch đâu? {count} điểm đến đẹp nhất', { m: monthLabel(m), count: monthDestinations(m).length })
}

function monthPage(m) {
    const picks = monthDestinations(m)
    const events = monthEvents(m)
    const prev = m === 1 ? 12 : m - 1
    const next = m === 12 ? 1 : m + 1
    const byRegion = Object.keys(REGIONS).map(r => [r, picks.filter(d => d.region === r)]).filter(([, list]) => list.length)
    return `
        <section class="planner-hero guide-hero">
            <div class="container">
                ${breadcrumbHtml([[t('Trang chủ'), homeUrl()], [t('Đi đâu theo tháng'), monthUrl(1)]])}
                <span class="guide-hero__icon"><i class="ri-calendar-event-line"></i></span>
                <h1 class="planner-hero__title">${monthTitle(m)}</h1>
                <p class="planner-hero__text">${pickLang(MONTH_NOTES[m])}</p>
            </div>
        </section>

        <nav class="month-nav container" aria-label="${t('Chọn tháng')}">
            ${Array.from({ length: 12 }, (_, i) => i + 1).map(x => `<a href="${monthUrl(x)}" class="chip${x === m ? ' chip--active' : ''}"${x === m ? ' aria-current="page"' : ''}>${monthShort(x)}</a>`).join('')}
        </nav>

        <div class="guide container">
            <aside class="guide__toc">
                <strong>${t('Theo miền')}</strong>
                <ol>${byRegion.map(([r, list]) => `<li><a href="#${REGION_SLUGS[r]}">${REGIONS[r]} (${list.length})</a></li>`).join('')}${shoulderDestinations(m).length ? `<li><a href="#trai-mua">${t('Đi trái mùa')}</a></li>` : ''}${events.length ? `<li><a href="#le-hoi">${t('Lễ hội & lưu ý')}</a></li>` : ''}</ol>
            </aside>
            <article class="guide__body">
                ${byRegion.map(([r, list]) => `
                    <section class="guide-section" id="${REGION_SLUGS[r]}">
                        <h2 class="guide-section__title">${REGIONS[r]}</h2>
                        <ul class="guide-section__list">
                            ${list.map(d => `<li><a href="${destinationUrl(d.id)}"><strong>${d.name}</strong></a> (${d.province}) – ${d.tagline}. ${t('Thời điểm đẹp: {time}.', { time: d.bestTime })}</li>`).join('')}
                        </ul>
                    </section>
                `).join('')}
                ${monthShoulderHtml(m)}
                ${events.length ? `
                    <section class="guide-section" id="le-hoi">
                        <h2 class="guide-section__title">${t('Lễ hội & lưu ý trong tháng {m}', { m: monthLabel(m) })}</h2>
                        <ul class="events__list">${events.map(e => eventCardHtml(e, { destName: e.where === 'all' ? '' : e.where.map(id => getDestination(id)?.name).filter(Boolean).join(', ') })).join('')}</ul>
                        <p class="festival__more"><a href="${festivalUrl(`#thang-${m}`)}"><i class="ri-calendar-event-line"></i> ${t('Xem lịch lễ hội cả năm')}</a></p>
                    </section>
                ` : ''}
                <p class="month-nav__prevnext">
                    <a href="${monthUrl(prev)}"><i class="ri-arrow-left-line"></i> ${t('Tháng {m}', { m: monthLabel(prev) })}</a>
                    <a href="${monthUrl(next)}">${t('Tháng {m}', { m: monthLabel(next) })} <i class="ri-arrow-right-line"></i></a>
                </p>
            </article>
        </div>

        <section class="section">
            <h2 class="section__title">${t('Điểm đến đẹp nhất tháng {m}', { m: monthLabel(m) })}</h2>
            <div class="dest__grid container">${picks.map(d => destinationCard(d)).join('')}</div>
        </section>
        ${typeof monthTreksHtml === 'function' ? monthTreksHtml(m) : ''}
        ${typeof monthToursHtml === 'function' ? monthToursHtml(m) : ''}
    `
}

/*---------- Theo chủ đề / theo miền ----------*/
const THEME_INTROS = {
    bien: ['Hơn 3.000 km bờ biển cho Việt Nam những vịnh đá vôi, bãi cát trắng và hòn đảo hoang sơ – từ vịnh Hạ Long phía Bắc đến Phú Quốc phía Nam.',
        'Over 3,000 km of coastline give Vietnam limestone bays, white-sand beaches and unspoilt islands – from Ha Long Bay in the north to Phu Quoc in the south.'],
    nui: ['Ruộng bậc thang, đèo cao, bản làng dân tộc và khí hậu mát lạnh – những vùng núi Việt Nam hợp với người thích trekking, săn mây và khám phá văn hóa.',
        'Rice terraces, high passes, ethnic villages and cool air – Vietnam\'s mountains suit travellers who love trekking, cloud-hunting and culture.'],
    'di-san': ['Kinh thành, phố cổ, thánh địa và kỳ quan thiên nhiên được UNESCO công nhận – nơi lịch sử và cảnh quan Việt Nam được gìn giữ rõ nét nhất.',
        'Citadels, old towns, sanctuaries and natural wonders recognised by UNESCO – where Vietnam\'s history and landscapes are best preserved.'],
    'thanh-pho': ['Ẩm thực đường phố, kiến trúc thuộc địa, cà phê và nhịp sống sôi động – các thành phố Việt Nam là điểm khởi đầu lý tưởng cho mọi hành trình.',
        'Street food, colonial architecture, coffee culture and a buzzing pace of life – Vietnam\'s cities are the ideal starting point for any trip.'],
    'hang-dong': ['Những hệ thống hang động lớn và đẹp bậc nhất thế giới, cùng sông ngầm và rừng nguyên sinh bao quanh.',
        'Some of the largest and most beautiful cave systems in the world, surrounded by underground rivers and primary forest.'],
    bac: ['Núi non hùng vĩ, vịnh biển kỳ vĩ và thủ đô ngàn năm văn hiến; bốn mùa rõ rệt – mùa thu (tháng 9–11) và mùa xuân (tháng 3–4) là đẹp nhất.',
        'Majestic mountains, a spectacular bay and a thousand-year-old capital; four distinct seasons – autumn (Sep–Nov) and spring (Mar–Apr) are the best.'],
    trung: ['Cố đô, phố cổ, di sản và những bãi biển đẹp nhất nước; mùa khô từ tháng 2 đến tháng 8, mùa mưa bão từ tháng 9 đến tháng 12.',
        'An imperial capital, old towns, heritage sites and the country\'s finest beaches; dry from February to August, rainy and stormy from September to December.'],
    nam: ['Sài Gòn sôi động, miền Tây sông nước và các đảo phía Nam; nắng ấm quanh năm, mùa khô từ tháng 11 đến tháng 4.',
        'Lively Saigon, the Mekong Delta waterways and southern islands; warm all year, with a dry season from November to April.'],
}

/* Danh sách chủ đề: loại hình (CATEGORIES) + miền (REGIONS) */
function themeList() {
    return [
        ...Object.keys(CATEGORIES).map(key => ({ slug: key, key, kind: 'category', label: CATEGORIES[key] })),
        ...Object.keys(REGIONS).map(key => ({ slug: REGION_SLUGS[key], key, kind: 'region', label: REGIONS[key] })),
    ]
}

const themeDestinations = theme => DESTINATIONS
    .filter(d => (theme.kind === 'region' ? d.region === theme.key : d.categories.includes(theme.key)))
    .sort((a, b) => b.rating - a.rating)

function themeTitle(theme) {
    const count = themeDestinations(theme).length
    return theme.kind === 'region'
        ? t('Du lịch {label}: {count} điểm đến nên đi', { label: theme.label, count })
        : t('Du lịch {label} Việt Nam: {count} điểm đến nên đi', { label: theme.label.toLowerCase(), count })
}

/* Trang chủ đề Biển: điểm đến theo từng kiểu biển (data/destinations.json → beachTypes), mỗi kiểu có liên kết
   sang bộ lọc "Kiểu biển" của trang chủ (index.html?beach=<mã>) */
function beachTypesHtml(picks) {
    const groups = Object.entries(BEACH_TYPES).map(([key, label]) => [key, label, picks.filter(d => (d.beach || []).includes(key))])
        .filter(([, , list]) => list.length)
    return `
        <section class="guide-section" id="kieu-bien">
            <h2 class="guide-section__title">${t('Chọn biển theo sở thích')}</h2>
            ${groups.map(([key, label, list]) => `
                <h3 class="beach-type__title">${t(label)} <small>(${list.length})</small></h3>
                <p class="beach-type__list">${list.map(d => `<a href="${destinationUrl(d.id)}">${d.name}</a>`).join(' · ')}
                    – <a href="${homeUrl(`?beach=${key}#place`)}">${t('Lọc trên trang chủ')} <i class="ri-arrow-right-line"></i></a></p>
            `).join('')}
        </section>
    `
}

function themePage(theme) {
    const picks = themeDestinations(theme)
    return `
        <section class="planner-hero guide-hero">
            <div class="container">
                ${breadcrumbHtml([[t('Trang chủ'), homeUrl()], [t('Chủ đề'), themeUrl(themeList()[0].slug)]])}
                <span class="guide-hero__icon"><i class="${theme.kind === 'region' ? 'ri-map-2-line' : 'ri-compass-3-line'}"></i></span>
                <h1 class="planner-hero__title">${themeTitle(theme)}</h1>
                <p class="planner-hero__text">${pickLang(THEME_INTROS[theme.key])}</p>
            </div>
        </section>

        <nav class="month-nav container" aria-label="${t('Chủ đề')}">
            ${themeList().map(x => `<a href="${themeUrl(x.slug)}" class="chip${x.slug === theme.slug ? ' chip--active' : ''}"${x.slug === theme.slug ? ' aria-current="page"' : ''}>${x.label}</a>`).join('')}
        </nav>

        <div class="guide container">
            <article class="guide__body">
                <section class="guide-section">
                    <ul class="guide-section__list">
                        ${picks.map(d => `<li><a href="${destinationUrl(d.id)}"><strong>${d.name}</strong></a> (${d.province}) – ${d.tagline}. ${t('Thời điểm đẹp: {time}.', { time: d.bestTime })} <a href="${pricesUrl(d.id)}">${t('Giá vé tham quan')}</a></li>`).join('')}
                    </ul>
                </section>
                ${theme.key === 'bien' ? beachTypesHtml(picks) : ''}
            </article>
        </div>

        <section class="section">
            <div class="dest__grid container">${picks.map(d => destinationCard(d)).join('')}</div>
        </section>
    `
}

/*---------- Lịch lễ hội & sự kiện cả năm ----------*/
const EVENT_TYPE_ORDER = ['festival', 'nature', 'holiday', 'weather']
const yearRound = e => eventMonths(e).length === 12
/* Miền của sự kiện để lọc ('all' = toàn quốc, hợp mọi miền) */
const eventRegions = e => (e.where === 'all' ? ['all'] : [...new Set(e.where.map(id => getDestination(id)?.region).filter(Boolean))])

/* Mỗi sự kiện xuất hiện một lần, ở tháng bắt đầu; sự kiện quanh năm gom riêng */
function festivalGroups() {
    const sorted = [...EVENTS].sort((a, b) => EVENT_TYPE_ORDER.indexOf(a.type) - EVENT_TYPE_ORDER.indexOf(b.type))
    return [
        ...Array.from({ length: 12 }, (_, i) => [i + 1, sorted.filter(e => !yearRound(e) && eventMonths(e)[0] === i + 1)]),
        [0, sorted.filter(yearRound)],
    ]
}

function festivalTitle() {
    return t('Lịch lễ hội & sự kiện Việt Nam: {count} lễ hội, mùa hoa, mùa lúa theo tháng', { count: EVENTS.length })
}

/* Các lần diễn ra (ngày dương) từ năm build − 1 tới + 4, để trình duyệt tự tính "đang / sắp diễn ra" theo ngày xem */
function festivalRanges(e) {
    const y0 = new Date().getUTCFullYear()
    const list = Array.from({ length: 6 }, (_, i) => eventRange(e, y0 - 1 + i)).filter(Boolean)
    return list.length ? ` data-ranges="${list.map(r => `${r.start}_${r.end}`).join(' ')}"` : ''
}

/* Thẻ sự kiện của trang lễ hội: dải màu theo loại, nhãn loại + thời gian, nơi diễn ra, mẹo ở cuối thẻ */
function festivalCard(e, places) {
    const type = EVENT_TYPES[e.type]
    const next = eventNextText(e)
    return `
        <li class="event event--${e.type} fest-card" id="su-kien-${e.id}" data-event-months="${eventMonths(e).join(',')}" data-type="${e.type}" data-regions="${eventRegions(e).join(' ')}"${festivalRanges(e)}>
            <div class="fest-card__top">
                <span class="fest-card__type"><i class="${type.icon}" aria-hidden="true"></i> ${pickLang(type.label)}</span>
                <span class="fest-card__when"><i class="ri-calendar-line" aria-hidden="true"></i> ${eventWhenText(e)}${e.lunar ? ` · ${t('âm lịch')}` : ''}</span>
            </div>
            <h3 class="fest-card__name">${pickLang(e.name)}</h3>
            <p class="fest-card__place"><i class="ri-map-pin-line" aria-hidden="true"></i> <span>${places}</span></p>
            ${next ? `<p class="event__next"><i class="ri-calendar-event-line" aria-hidden="true"></i> ${next}</p>` : ''}
            <p class="fest-card__desc">${pickLang(e.desc)}</p>
            <p class="fest-card__tip"><i class="ri-lightbulb-line" aria-hidden="true"></i> ${pickLang(e.tip)}</p>
        </li>
    `
}

function festivalPage() {
    const groups = festivalGroups().filter(([m, list]) => list.length || m)
    const groupId = m => (m ? `thang-${m}` : 'quanh-nam')
    const groupLabel = m => (m ? t('Tháng {m}', { m: monthLabel(m) }) : t('Quanh năm'))
    const places = e => (e.where === 'all' ? t('Toàn quốc')
        : e.where.map(getDestination).filter(Boolean).map(d => `<a href="${destinationUrl(d.id)}">${d.name}</a>`).join(', '))
    /* Sự kiện bắt đầu từ tháng trước nhưng vẫn đang diễn ra trong tháng m */
    const ongoing = m => (m ? EVENTS.filter(e => !yearRound(e) && eventMonths(e)[0] !== m && eventMonths(e).includes(m)) : [])
    const chip = (filter, value, label, count, active) => `<button type="button" class="chip${active ? ' chip--active' : ''}" data-filter="${filter}" data-value="${value}" aria-pressed="${active}">${label}${count == null ? '' : ` <span class="chip__count">${count}</span>`}</button>`
    return `
        <section class="planner-hero guide-hero fest-hero">
            <div class="container">
                ${breadcrumbHtml([[t('Trang chủ'), homeUrl()], [t('Lễ hội & sự kiện'), festivalUrl()]])}
                <span class="guide-hero__icon"><i class="ri-flag-2-line"></i></span>
                <h1 class="planner-hero__title">${t('Lịch lễ hội & sự kiện Việt Nam')}</h1>
                <p class="planner-hero__text">${t('Lễ hội truyền thống, mùa hoa, mùa lúa chín, dịp nghỉ lễ đông khách và thời tiết cần lưu ý – sắp theo tháng để bạn chọn đúng thời điểm vui chơi.')}</p>
                <ul class="fest-hero__stats">
                    ${EVENT_TYPE_ORDER.map(k => `<li><i class="${EVENT_TYPES[k].icon}" aria-hidden="true"></i> <b>${EVENTS.filter(e => e.type === k).length}</b> ${pickLang(EVENT_TYPES[k].label).toLowerCase()}</li>`).join('')}
                </ul>
            </div>
        </section>

        <section class="fest-now container" id="fest-now" aria-labelledby="fest-now-title" hidden>
            <h2 class="fest-now__title" id="fest-now-title"><i class="ri-fire-line" aria-hidden="true"></i> ${t('Đang & sắp diễn ra')}</h2>
            <ul class="fest-now__list" data-fest-now></ul>
        </section>

        <div class="festival-bar">
            <div class="festival-filter container" id="festival-filter" hidden>
                <div class="festival-filter__row" role="group" aria-label="${t('Loại sự kiện')}">
                    ${chip('type', '', t('Tất cả'), EVENTS.length, true)}
                    ${EVENT_TYPE_ORDER.map(k => chip('type', k, `<i class="${EVENT_TYPES[k].icon}"></i> ${pickLang(EVENT_TYPES[k].label)}`, EVENTS.filter(e => e.type === k).length, false)).join('')}
                </div>
                <div class="festival-filter__row" role="group" aria-label="${t('Vùng miền')}">
                    ${chip('region', '', t('Cả nước'), null, true)}
                    ${Object.entries(REGIONS).map(([k, name]) => chip('region', k, name, null, false)).join('')}
                </div>
            </div>
        </div>

        <nav class="month-nav festival-nav container" aria-label="${t('Chọn tháng')}">
            ${groups.map(([m]) => `<a href="#${groupId(m)}" class="chip" data-month="${m}">${m ? monthShort(m) : t('Quanh năm')}</a>`).join('')}
        </nav>

        <div class="festival container">
            ${groups.map(([m, list]) => `
                <section class="festival__month" id="${groupId(m)}" data-month-group="${m}">
                    <div class="festival__head">
                        <h2 class="festival__title">${m ? `<span class="festival__num" aria-hidden="true">${String(m).padStart(2, '0')}</span>` : `<span class="festival__num festival__num--icon" aria-hidden="true"><i class="ri-refresh-line"></i></span>`}${groupLabel(m)}${list.length ? ` <span class="festival__count">${list.length}</span>` : ''}</h2>
                        ${m ? `<a class="festival__more" href="${monthUrl(m)}">${t('Điểm đến đẹp nhất tháng {m}', { m: monthLabel(m) })} <i class="ri-arrow-right-line"></i></a>` : ''}
                    </div>
                    ${list.length ? `<ul class="events__list festival__list">${list.map(e => festivalCard(e, places(e))).join('')}</ul>` : ''}
                    ${ongoing(m).length ? `<p class="festival__ongoing"><span>${t('Vẫn đang diễn ra:')}</span> ${ongoing(m).map(e => `<a href="#su-kien-${e.id}" class="tag" data-type="${e.type}" data-regions="${eventRegions(e).join(' ')}">${pickLang(e.name)}</a>`).join('')}</p>` : ''}
                </section>
            `).join('')}
            <p class="festival__empty" hidden>${t('Không có sự kiện phù hợp – thử bỏ bớt bộ lọc.')}</p>
        </div>
    `
}

/* Schema.org Event cho lễ hội có ngày cụ thể (ngày dương cố định hoặc ngày âm có nguồn) – lần diễn ra tới tính từ today */
/* destId: chỉ lễ hội diễn ra ở điểm đến đó (trang điểm đến) – bỏ sự kiện toàn quốc để không lặp trên 39 trang */
function festivalEventsLd(pageUrl, today, destId = '') {
    const place = e => (e.where === 'all'
        ? [{ '@type': 'Place', name: t('Việt Nam'), address: { '@type': 'PostalAddress', addressCountry: 'VN' } }]
        : e.where.map(getDestination).filter(Boolean).map(d => ({
            '@type': 'Place', name: d.name,
            address: { '@type': 'PostalAddress', addressRegion: d.province, addressCountry: 'VN' },
        })))
    return EVENTS.filter(e => e.type === 'festival' && (!destId || (e.where !== 'all' && e.where.includes(destId)))).map(e => [e, eventNextDates(e, today)]).filter(([, r]) => r).map(([e, r]) => {
        const loc = place(e)
        return {
            '@type': 'Event',
            name: pickLang(e.name),
            description: pickLang(e.desc),
            startDate: r.start,
            endDate: r.end,
            eventStatus: 'https://schema.org/EventScheduled',
            eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
            location: loc.length === 1 ? loc[0] : loc,
            url: `${pageUrl}#su-kien-${e.id}`,
        }
    })
}

/* Khối liên kết tới các trang khám phá (đặt ở trang cẩm nang) */
function exploreHubHtml() {
    return `
        <section class="section container explore-hub">
            <h2 class="section__title">${t('Khám phá theo tháng & chủ đề')}</h2>
            <div class="explore-hub__group">
                <strong>${t('Đi đâu theo tháng')}</strong>
                <div class="month-nav">${Array.from({ length: 12 }, (_, i) => i + 1).map(m => `<a href="${monthUrl(m)}" class="chip">${t('Tháng {m}', { m: monthLabel(m) })}</a>`).join('')}</div>
            </div>
            <div class="explore-hub__group">
                <strong>${t('Lễ hội & sự kiện')}</strong>
                <div class="month-nav"><a href="${festivalUrl()}" class="chip"><i class="ri-flag-2-line"></i> ${t('Lịch lễ hội cả năm ({count})', { count: EVENTS.length })}</a></div>
            </div>
            <div class="explore-hub__group">
                <strong>${t('Chi phí')}</strong>
                <div class="month-nav"><a href="${costUrl()}" class="chip"><i class="ri-wallet-3-line"></i> ${costHubTitle()}</a></div>
            </div>
            <div class="explore-hub__group">
                <strong>${t('Theo chủ đề')}</strong>
                <div class="month-nav">${themeList().map(x => `<a href="${themeUrl(x.slug)}" class="chip">${x.label}</a>`).join('')}</div>
            </div>
        </section>
    `
}

/*---------- Chi phí theo số ngày: chi-phi/<id>-<n>-ngay/ và trang tổng chi-phi/ ----------*/
/*
 * Toàn bộ số liệu lấy từ tripCost (lưu trú, ăn uống, đi lại tại chỗ, vé tham quan – xem trang Cách tính chi phí)
 * và transportOptions (vé đi về từ Hà Nội / Đà Nẵng / Sài Gòn, phương tiện gợi ý) nên tự cập nhật khi dữ liệu đổi.
 */
const costLengths = id => {
    const plan = typeof ITINERARIES !== 'undefined' && ITINERARIES[id]
    return plan && placesOf(id) ? TOUR_LENGTHS.filter(n => n <= plan.days.length) : []
}
const costPairs = () => DESTINATIONS.flatMap(d => costLengths(d.id).map(n => [d, n]))
const costTitle = (d, n) => t('Chi phí du lịch {name} {tour}', { name: d.name, tour: tourLabel(n) })
const costTotals = (d, n) => Object.fromEntries(BUDGET_TIERS.map(({ tier }) => [tier, tripCost(d.id, n, tier)]))

/* Vé khứ hồi từ ba thành phố lớn theo phương tiện gợi ý (giá một chiều × 2) */
function costTrips(d) {
    return HUB_IDS.filter(id => id !== d.id && getDestination(id)).map(id => {
        const hub = getDestination(id)
        const saving = transportOptions(hub, d, 'saving')
        const comfort = transportOptions(hub, d, 'comfort')
        const best = saving.options.find(o => o.mode === saving.recommended) || saving.options[0]
        const comfortBest = comfort.options.find(o => o.mode === best.mode) || best
        return { hub, option: best, saving: best.cost * 2, comfort: comfortBest.cost * 2 }
    })
}

function costDescription(d, n) {
    const c = costTotals(d, n)
    return t('Du lịch {name} {tour} hết khoảng {saving} (tiết kiệm) đến {comfort} (thoải mái) mỗi người, chưa gồm vé đi về. Chi tiết lưu trú, ăn uống, đi lại, vé tham quan và vé khứ hồi từ Hà Nội, Đà Nẵng, Sài Gòn.',
        { name: d.name, tour: tourLabel(n), saving: formatVnd(c.saving.total), comfort: formatVnd(c.comfort.total) })
}

function costFaq(d, n) {
    const c = costTotals(d, n)
    const vars = { name: d.name, tour: tourLabel(n) }
    const top = [...c.saving.items].sort((a, b) => b.amount - a.amount)[0]
    const trips = costTrips(d)
    const near = [...trips].sort((a, b) => a.saving - b.saving)[0]
    return [
        [t('Du lịch {name} {tour} hết bao nhiêu tiền?', vars),
            t('Khoảng {saving}/người nếu đi tiết kiệm (homestay, quán địa phương, xe máy) và {comfort}/người nếu đi thoải mái (khách sạn 3–4 sao, nhà hàng, Grab), chưa gồm vé đi về.',
                { saving: formatVnd(c.saving.total), comfort: formatVnd(c.comfort.total) })],
        [t('Khoản nào tốn nhiều nhất?'),
            t('{label}: khoảng {amount}, chiếm {pct}% chi phí mức tiết kiệm.', { label: top.label, amount: formatVnd(top.amount), pct: Math.round(top.amount / c.saving.total * 100) })],
        ...(near ? [[t('Tính cả vé đi về từ {hub} thì hết bao nhiêu?', { hub: near.hub.name }),
            t('Phương tiện gợi ý: {mode}. Vé khứ hồi khoảng {trip}/người, cộng lại cả chuyến khoảng {total}/người ở mức tiết kiệm.',
                { mode: modeLabel(near.option), trip: formatVnd(near.saving), total: formatVnd(near.saving + c.saving.total) })]] : []),
    ]
}

function costPage(d, n) {
    const c = costTotals(d, n)
    const plan = ITINERARIES[d.id]
    const trips = costTrips(d)
    const vars = { name: d.name, tour: tourLabel(n) }
    const sections = [
        ['tong-chi-phi', t('Tổng chi phí mỗi người')],
        ['chi-tiet', t('Chi tiết từng khoản')],
        ...(trips.length ? [['ve-di-ve', t('Vé khứ hồi từ thành phố lớn')]] : []),
        ['lich-trinh', t('Lịch trình {tour}', vars)],
        ['hoi-dap', t('Câu hỏi thường gặp')],
    ]
    const others = costLengths(d.id).filter(x => x !== n)
    const sameRegion = DESTINATIONS.filter(x => x.region === d.region && x.id !== d.id && costLengths(x.id).includes(n))
        .map(x => [x, tripCost(x.id, n, 'saving').total]).sort((a, b) => a[1] - b[1]).slice(0, 8)
    return `
        <section class="planner-hero guide-hero">
            <div class="container">
                ${breadcrumbHtml([[t('Trang chủ'), homeUrl()], [t('Chi phí du lịch'), costUrl()], [d.name, destinationUrl(d.id)]])}
                <span class="guide-hero__icon"><i class="ri-wallet-3-line"></i></span>
                <h1 class="planner-hero__title">${costTitle(d, n)}</h1>
                <p class="planner-hero__text">${t('Khoảng {saving} – {comfort} mỗi người, chưa gồm vé đi về.', { saving: formatVnd(c.saving.total), comfort: formatVnd(c.comfort.total) })}</p>
            </div>
        </section>

        <div class="guide container">
            <aside class="guide__toc">
                <strong>${t('Nội dung')}</strong>
                <ol>${sections.map(([id, title]) => `<li><a href="#${id}">${title}</a></li>`).join('')}</ol>
            </aside>
            <article class="guide__body">
                <section class="guide-section" id="tong-chi-phi">
                    <h2 class="guide-section__title">${sections[0][1]}</h2>
                    <div class="cost-tiers">
                        ${BUDGET_TIERS.map(({ tier, label, desc }) => `
                            <div class="cost-tier">
                                <span class="cost-tier__label">${label()}</span>
                                <strong class="cost-tier__total">${formatVnd(c[tier].total)}</strong>
                                <small>${t('≈ {price}/ngày', { price: formatVnd(Math.round(c[tier].total / n / 1000) * 1000) })}</small>
                                <p class="cost-tier__desc">${desc()}</p>
                            </div>
                        `).join('')}
                    </div>
                    <p class="budget__note">${t('Ước tính cho 1 người, phòng đôi ở 2 người, {n} đêm; giá thay đổi theo mùa và ngày lễ.', { n: Math.max(1, n - 1) })}
                        <a href="${SITE_ROOT}${LANG_PREFIX}cach-tinh-chi-phi/index.html">${t('Cách tính chi phí')}</a></p>
                </section>
                <section class="guide-section" id="chi-tiet">
                    <h2 class="guide-section__title">${sections[1][1]}</h2>
                    ${BUDGET_TIERS.map(({ tier, label }) => `
                        <h3 class="cost-page__tier">${t('Mức {tier}', { tier: label().toLowerCase() })} · ${formatVnd(c[tier].total)}</h3>
                        ${costBreakdownHtml(c[tier])}
                    `).join('')}
                </section>
                ${trips.length ? `
                    <section class="guide-section" id="ve-di-ve">
                        <h2 class="guide-section__title">${t('Vé khứ hồi từ thành phố lớn')}</h2>
                        <div class="compare-scroll">
                            <table class="compare-table cost-table">
                                <thead><tr><th scope="col">${t('Đi từ')}</th><th scope="col">${t('Phương tiện gợi ý')}</th><th scope="col">${t('Tiết kiệm')}</th><th scope="col">${t('Cả chuyến')}</th></tr></thead>
                                <tbody>
                                    ${trips.map(x => `
                                        <tr>
                                            <th scope="row"><a href="${routeUrl(x.hub.id, d.id)}">${x.hub.name}</a></th>
                                            <td class="cost-table__mode"><i class="${MODE_ICONS[x.option.mode]}" aria-hidden="true"></i> ${modeLabel(x.option)}</td>
                                            <td>${formatVnd(x.saving)}</td>
                                            <td><strong>${formatVnd(x.saving + c.saving.total)}</strong></td>
                                        </tr>
                                    `).join('')}
                                </tbody>
                            </table>
                        </div>
                        <p class="budget__note">${t('Vé khứ hồi = giá một chiều × 2 ở mức tiết kiệm; "Cả chuyến" = vé khứ hồi + chi phí tại {name}. Bấm tên thành phố để xem mọi cách đi và link đặt vé.', vars)}</p>
                    </section>
                ` : ''}
                <section class="guide-section" id="lich-trinh">
                    <h2 class="guide-section__title">${t('Lịch trình {tour}', vars)}</h2>
                    <ol class="cost-days">${plan.days.slice(0, n).map(day => `<li>${day.title}</li>`).join('')}</ol>
                    <p class="book-links route-cta">
                        <a href="${destinationUrl(d.id)}#itinerary" class="button button--flex">${t('Xem lịch trình {name}', { name: d.name })} <i class="ri-arrow-right-line"></i></a>
                        <a href="${plannerUrl(`?p=${d.id}.${n}`)}" class="book-link"><i class="ri-calendar-todo-line"></i> ${t('Lên kế hoạch & chỉnh chi phí')}</a>
                    </p>
                </section>
                <section class="guide-section" id="hoi-dap">
                    <h2 class="guide-section__title">${t('Câu hỏi thường gặp')}</h2>
                    <dl class="route-faq">${costFaq(d, n).map(([q, a]) => `<dt>${q}</dt><dd>${a}</dd>`).join('')}</dl>
                </section>
                <section class="guide-section explore-hub">
                    ${others.length ? `
                        <div class="explore-hub__group">
                            <strong>${t('Đi {name} dài ngày hơn / ngắn hơn', vars)}</strong>
                            <div class="month-nav">${others.map(x => `<a href="${costUrl(d.id, x)}" class="chip">${costTitle(d, x)}</a>`).join('')}</div>
                        </div>
                    ` : ''}
                    ${sameRegion.length ? `
                        <div class="explore-hub__group">
                            <strong>${t('Điểm đến cùng miền, {tour}', vars)}</strong>
                            <div class="month-nav">${sameRegion.map(([x, total]) => `<a href="${costUrl(x.id, n)}" class="chip">${x.name} · ${formatVnd(total)}</a>`).join('')}</div>
                        </div>
                    ` : ''}
                    <div class="explore-hub__group">
                        <div class="month-nav"><a href="${costUrl()}" class="chip"><i class="ri-table-line"></i> ${t('Bảng chi phí {count} điểm đến', { count: DESTINATIONS.filter(x => costLengths(x.id).length).length })}</a></div>
                    </div>
                </section>
            </article>
        </div>
    `
}

const costHubTitle = () => t('Chi phí du lịch {count} điểm đến Việt Nam', { count: DESTINATIONS.filter(d => costLengths(d.id).length).length })

/*
 * Bảng chi phí tải về (CSV) cho báo chí / blogger – sinh khi build cạnh trang chi-phi/, cùng số liệu với bảng trên trang.
 * Có BOM để Excel đọc đúng tiếng Việt; số tiền là số nguyên VND (không định dạng) để tính toán được.
 */
const COST_CSV = 'chi-phi-du-lich-viet-nam.csv'
function costCsv(siteUrl) {
    const cell = v => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
    const lengths = TOUR_LENGTHS
    const head = [t('Điểm đến'), t('Tỉnh / thành'), t('Miền'),
        ...lengths.flatMap(n => [`${tourLabel(n)} – ${t('Tiết kiệm')} (VND)`, `${tourLabel(n)} – ${t('Thoải mái')} (VND)`]), t('Chi tiết')]
    const rows = DESTINATIONS.filter(d => costLengths(d.id).length).map(d => [d.name, d.province, REGIONS[d.region],
        ...lengths.flatMap(n => (costLengths(d.id).includes(n) ? [tripCost(d.id, n, 'saving').total, tripCost(d.id, n, 'comfort').total] : ['', ''])),
        `${siteUrl}${destinationUrl(d.id).replace(SITE_ROOT, '').replace(/index\.html$/, '')}`])
    return `\ufeff${[head, ...rows].map(r => r.map(cell).join(',')).join('\r\n')}\r\n`
}

function costHubPage() {
    const lengths = TOUR_LENGTHS
    const rows = DESTINATIONS.filter(d => costLengths(d.id).length)
        .map(d => [d, tripCost(d.id, lengths[0], 'saving').total]).sort((a, b) => a[1] - b[1])
    return `
        <section class="planner-hero guide-hero">
            <div class="container">
                ${breadcrumbHtml([[t('Trang chủ'), homeUrl()]])}
                <span class="guide-hero__icon"><i class="ri-wallet-3-line"></i></span>
                <h1 class="planner-hero__title">${costHubTitle()}</h1>
                <p class="planner-hero__text">${t('Chi phí mỗi người tại điểm đến (lưu trú, ăn uống, đi lại, vé tham quan), chưa gồm vé đi về. Sắp xếp từ rẻ đến đắt theo mức tiết kiệm {tour}.', { tour: tourLabel(lengths[0]) })}</p>
            </div>
        </section>
        <div class="guide container">
            <article class="guide__body">
                <section class="guide-section">
                    <div class="compare-scroll">
                        <table class="compare-table cost-table cost-hub">
                            <thead><tr><th scope="col">${t('Điểm đến')}</th>${lengths.map(n => `<th scope="col">${tourLabel(n)}</th>`).join('')}</tr></thead>
                            <tbody>
                                ${rows.map(([d]) => `
                                    <tr>
                                        <th scope="row"><a href="${destinationUrl(d.id)}">${d.name}</a><small>${REGIONS[d.region]}</small></th>
                                        ${lengths.map(n => costLengths(d.id).includes(n) ? `<td><a href="${costUrl(d.id, n)}"><strong>${formatVnd(tripCost(d.id, n, 'saving').total)}</strong><small>${t('đến {price}', { price: formatVnd(tripCost(d.id, n, 'comfort').total) })}</small></a></td>` : '<td>–</td>').join('')}
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                    <p class="budget__note">${t('Mức tiết kiệm → mức thoải mái, mỗi người. Bấm số tiền để xem chi tiết từng khoản và vé khứ hồi.')}
                        <a href="${SITE_ROOT}${LANG_PREFIX}cach-tinh-chi-phi/index.html">${t('Cách tính chi phí')}</a></p>
                    <p class="budget__note"><a href="${COST_CSV}" download class="book-link"><i class="ri-download-2-line"></i> ${t('Tải bảng số liệu (CSV)')}</a>
                        ${t('Dùng lại thoải mái, vui lòng ghi nguồn Việt Travel kèm link trang này.')}</p>
                </section>
            </article>
        </div>
    `
}

/*---------- Tiêu đề & mô tả trang điểm đến (thẻ <title>, meta description) ----------*/
/* Số tiền gọn cho tiêu đề: 2,1 triệu (vi) / 2.1M VND (ngôn ngữ khác) – làm tròn xuống 100.000đ */
function compactVnd(amount) {
    const millions = Math.floor(amount / 100000) / 10
    return LANG === 'vi' ? `${String(millions).replace('.', ',')} ${t('triệu')}` : `${millions}M VND`
}

/* "Du lịch Đà Lạt: lịch trình 3 ngày 2 đêm, chi phí từ 2,1 triệu" – đúng cụm từ người đọc hay tìm */
function destinationSeoTitle(d) {
    const cost = tripCost(d.id, 3, 'saving').total
    return cost
        ? t('Du lịch {name}: lịch trình 3 ngày 2 đêm, chi phí từ {cost}', { name: d.name, cost: compactVnd(cost) })
        : t('Du lịch {name}: lịch trình 3 ngày 2 đêm', { name: d.name })
}

/* Mô tả nêu con số cụ thể của trang (lịch trình, chi phí, số quán, số điểm tham quan, mùa đẹp) */
function destinationSeoDescription(d) {
    const places = (typeof PLACES !== 'undefined' && PLACES[d.id]) || {}
    const eats = (places.eats || []).length + (places.cafes || []).length
    const sights = destinationSights(d.id).flatMap(g => g.sights).length
    const cost = tripCost(d.id, 3, 'saving').total
    return t('Lịch trình {name} 3, 4, 5 ngày theo từng giờ, chi phí từ {cost}/người, {eats} quán ngon, giá vé {sights} điểm tham quan. Mùa đẹp: {season}.',
        { name: d.name, cost: formatVnd(cost), eats, sights, season: d.bestTime })
}

/*---------- Đường đi: "Hà Nội đi Sa Pa" (duong-di/<từ>-<đến>/) ----------*/
/*
 * Một trang cho mỗi cặp thành phố lớn (HUB_IDS) → điểm đến: các phương án máy bay / tàu / xe / tàu ra đảo
 * (transportOptions – thời gian, giá hai mức chi tiêu, link đặt vé), cách đi chi tiết (places.getThere),
 * câu hỏi thường gặp (cũng là FAQPage JSON-LD) và liên kết sang lịch trình, trình lập kế hoạch, các tuyến lân cận.
 */
const routePairs = () => HUB_IDS.filter(id => getDestination(id))
    .flatMap(from => DESTINATIONS.filter(d => d.id !== from).map(d => [getDestination(from), d]))

function routeInfo(a, b) {
    const saving = transportOptions(a, b, 'saving')
    const comfort = transportOptions(a, b, 'comfort')
    const options = MODES.map(mode => saving.options.find(o => o.mode === mode)).filter(Boolean)
        .map(o => ({ ...o, comfortCost: comfort.options.find(c => c.mode === o.mode).cost }))
    const fastest = [...options].sort((x, y) => x.hours - y.hours)[0]
    const cheapest = [...options].sort((x, y) => x.cost - y.cost)[0]
    const road = options.find(o => o.mode === 'road')
    return { options, recommended: saving.recommended, fastest, cheapest, km: road ? road.km : Math.round(distanceKm(a, b)), byRoad: Boolean(road) }
}

const routeTitle = (a, b) => t('{from} đi {to} bằng gì? Thời gian & giá vé', { from: a.name, to: b.name })

function routeDescription(a, b) {
    const r = routeInfo(a, b)
    return t('Các cách đi từ {from} đến {to}: {modes}. Giá một chiều từ {cost}/người, kèm kinh nghiệm và lịch trình {to}.',
        { from: a.name, to: b.name, modes: r.options.map(modeLabel).join(', '), cost: formatVnd(r.cheapest.cost) })
}

/* Câu hỏi thường gặp – hiện trên trang và đưa vào FAQPage */
function routeFaq(a, b) {
    const r = routeInfo(a, b)
    const vars = { from: a.name, to: b.name }
    return [
        [t('{from} đi {to} bao xa?', vars),
            r.byRoad ? t('Khoảng {km} km đường bộ.', { km: r.km }) : t('Khoảng {km} km đường chim bay.', { km: r.km })],
        [t('{from} đi {to} mất bao lâu?', vars),
            `${r.options.map(modeLabel).join('; ')}.`],
        [t('Đi từ {from} đến {to} bằng gì rẻ nhất?', vars),
            t('{mode}, khoảng {cost} một chiều mỗi người.', { mode: modeLabel(r.cheapest), cost: formatVnd(r.cheapest.cost) })],
        [t('Thời điểm nào đẹp nhất để đi {name}?', { name: b.name }), `${b.bestTime}.`],
    ]
}

function routePage(a, b) {
    const r = routeInfo(a, b)
    const vars = { from: a.name, to: b.name }
    const place = placesOf(b.id)
    /* Cách đi chi tiết chỉ có tiếng Việt / Anh */
    const howTo = place && (LANG === 'vi' || LANG === 'en') ? pickLang(place.getThere) : ''
    const faq = routeFaq(a, b)
    const others = HUB_IDS.filter(id => id !== a.id && id !== b.id && getDestination(id))
    const nextFromHub = nearestDestinations(b, 7).map(x => x.d).filter(d => d.id !== a.id).slice(0, 6)
    const sections = [
        ['phuong-tien', t('Các cách đi từ {from} đến {to}', vars)],
        ...(howTo ? [['kinh-nghiem', t('Kinh nghiệm đi {name}', { name: b.name })]] : []),
        ['hoi-dap', t('Câu hỏi thường gặp')],
    ]
    return `
        <section class="planner-hero guide-hero">
            <div class="container">
                ${breadcrumbHtml([[t('Trang chủ'), homeUrl()], [b.name, destinationUrl(b.id)]])}
                <span class="guide-hero__icon"><i class="ri-route-line"></i></span>
                <h1 class="planner-hero__title">${routeTitle(a, b)}</h1>
                <p class="planner-hero__text">${r.byRoad ? t('Khoảng {km} km đường bộ.', { km: r.km }) : t('Khoảng {km} km đường chim bay.', { km: r.km })}
                    ${t('Nhanh nhất: {mode}. Rẻ nhất từ {cost}/người.', { mode: modeLabel(r.fastest), cost: formatVnd(r.cheapest.cost) })}</p>
            </div>
        </section>

        <div class="guide container">
            <aside class="guide__toc">
                <strong>${t('Nội dung')}</strong>
                <ol>${sections.map(([id, title]) => `<li><a href="#${id}">${title}</a></li>`).join('')}</ol>
            </aside>
            <article class="guide__body">
                <section class="guide-section" id="phuong-tien">
                    <h2 class="guide-section__title">${sections[0][1]}</h2>
                    <div class="route-options">
                        ${r.options.map(o => `
                            <div class="route-option${o.mode === r.recommended ? ' route-option--best' : ''}">
                                <h3 class="route-option__title"><i class="${MODE_ICONS[o.mode]}"></i> ${modeLabel(o)}</h3>
                                ${o.mode === r.recommended ? `<span class="route-option__badge">${t('Gợi ý')}</span>` : ''}
                                <dl class="route-option__facts">
                                    <div><dt>${t('Tiết kiệm')}</dt><dd>${formatVnd(o.cost)}</dd></div>
                                    <div><dt>${t('Thoải mái')}</dt><dd>${formatVnd(o.comfortCost)}</dd></div>
                                    <div><dt>CO₂e</dt><dd>${(kg => (o.co2Partial ? t('{co2} + đoạn tàu biển', { co2: kg }) : kg))(co2Text(o.co2).replace(/ CO₂e$/, ''))}</dd></div>
                                </dl>
                                ${modeNote(o) ? `<p class="route-option__note">${modeNote(o)}</p>` : ''}
                                <div class="book-links">${linkButtons(transportLinks(a, b, o.mode).filter(l => l.mode === o.mode))}</div>
                            </div>
                        `).join('')}
                    </div>
                    <p class="budget__note">${t('Giá một chiều / người, thời gian lúc di chuyển – ước tính để tham khảo, hãy kiểm tra khi đặt vé.')}
                        ${t('CO₂: phát thải ước tính mỗi người cho chặng này.')} <a href="${SITE_ROOT}${LANG_PREFIX}cach-tinh-chi-phi/index.html#co2">${t('Cách tính')}</a></p>
                    <div class="book-links">${linkButtons(transportLinks(a, b, '').filter(l => !l.mode))}</div>
                </section>
                ${howTo ? `
                    <section class="guide-section" id="kinh-nghiem">
                        <h2 class="guide-section__title">${sections[1][1]}</h2>
                        <p>${howTo}</p>
                    </section>
                ` : ''}
                <section class="guide-section" id="hoi-dap">
                    <h2 class="guide-section__title">${t('Câu hỏi thường gặp')}</h2>
                    <dl class="route-faq">
                        ${faq.map(([q, ans]) => `<dt>${q}</dt><dd>${ans}</dd>`).join('')}
                    </dl>
                </section>
                <section class="guide-section">
                    <p class="book-links route-cta">
                        <a href="${destinationUrl(b.id)}#itinerary" class="button button--flex">${t('Xem lịch trình {name}', { name: b.name })} <i class="ri-arrow-right-line"></i></a>
                        <a href="${plannerUrl(`?p=${b.id}.3&o=${a.id}`)}" class="book-link"><i class="ri-calendar-todo-line"></i> ${t('Lên kế hoạch từ {from}', vars)}</a>
                    </p>
                    ${typeof nearbyToursHtml === 'function' ? nearbyToursHtml(b) : ''}
                </section>
                <section class="guide-section explore-hub">
                    ${others.length ? `
                        <div class="explore-hub__group">
                            <strong>${t('Đi {name} từ thành phố khác', { name: b.name })}</strong>
                            <div class="month-nav">${others.map(id => `<a href="${routeUrl(id, b.id)}" class="chip">${t('{from} đi {to}', { from: getDestination(id).name, to: b.name })}</a>`).join('')}</div>
                        </div>
                    ` : ''}
                    <div class="explore-hub__group">
                        <strong>${t('Từ {from} đi các điểm gần {to}', vars)}</strong>
                        <div class="month-nav">${nextFromHub.map(d => `<a href="${routeUrl(a.id, d.id)}" class="chip">${t('{from} đi {to}', { from: a.name, to: d.name })}</a>`).join('')}</div>
                    </div>
                </section>
            </article>
        </div>

        <section class="section">
            <h2 class="section__title">${t('Điểm đến gần {name}', { name: b.name })}</h2>
            <div class="dest__grid container">${nearestDestinations(b, 3).map(x => destinationCard(x.d)).join('')}</div>
        </section>
    `
}
