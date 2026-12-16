/*==================== TOUR & COMBO: TRANG TỔNG tour/ + TỪNG TOUR tour/<id>/ ====================*/
/*
 * Chỉ dùng khi build (tools/build.js) – dữ liệu ở data/tours.json (TOUR_STYLES, TOUR_PACKAGES).
 * Lịch trình trỏ tới điểm tham quan trong SIGHTS (theo tên tiếng Việt) nên giá vé, giờ mở cửa, địa chỉ luôn
 * khớp trang điểm đến. Chi phí / người tính từ dữ liệu: vé các điểm + phòng đôi chia 2 (PLACES.stays theo loại)
 * + ăn uống, đi lại tại chỗ (dailyCosts – cùng cách tính với trình lập kế hoạch). Chưa gồm vé máy bay / tàu xe tới nơi.
 * Ngoài ra: mục "Tour & combo ở đây" trên trang điểm đến.
 */
const TOUR_DIR = 'tour'
const TOUR_STYLE_ORDER = () => Object.keys(TOUR_STYLES)

const tourHubUrl = (hash = '') => `${SITE_ROOT}${LANG_PREFIX}${TOUR_DIR}/index.html${hash}`
const tourUrl = id => `${SITE_ROOT}${LANG_PREFIX}${TOUR_DIR}/${id}/index.html`
const tourList = () => (typeof TOUR_PACKAGES !== 'undefined' ? TOUR_PACKAGES : [])
const tourStyle = tp => TOUR_STYLES[tp.style]
const tourDaysText = tp => (tp.days === 1 ? t('Trong ngày') : tp.days === 2 ? t('2 ngày 1 đêm') : t('{days} ngày {nights} đêm', { days: tp.days, nights: tp.days - 1 }))

/*---------- Tour một hoặc nhiều điểm đến ----------*/
/* Điểm đến của ngày i: plan[i].dest nếu có, không thì như ngày trước (ngày đầu: tp.dest). Ngủ đêm ở điểm đến của ngày đó. */
function tourDayDest(tp, i) {
    let dest = tp.dest
    for (let k = 0; k <= i; k++) if (tp.plan[k].dest) dest = tp.plan[k].dest
    return dest
}
/* Các chặng: [{ id, days }] – nối liền các ngày cùng điểm đến (dùng cho trình lập kế hoạch) */
function tourStops(tp) {
    const stops = []
    tp.plan.forEach((_, i) => {
        const id = tourDayDest(tp, i)
        if (stops.length && stops[stops.length - 1].id === id) stops[stops.length - 1].days++
        else stops.push({ id, days: 1 })
    })
    return stops
}
const tourStopNames = tp => tourStops(tp).map(s => getDestination(s.id).name).join(' → ')
/* Tháng đẹp: đẹp ở mọi điểm đến của tour (không có tháng nào chung thì lấy theo điểm đầu) */
function tourBestMonths(tp) {
    const lists = tourStops(tp).map(s => getDestination(s.id).bestMonths)
    const common = lists[0].filter(m => lists.every(l => l.includes(m)))
    return common.length ? common : lists[0]
}

/* Điểm tham quan của ngày i (đối tượng trong SIGHTS – đã kiểm tra lúc build-data) */
function tourDaySights(tp, i) {
    const all = (SIGHTS[tourDayDest(tp, i)] || []).flat()
    return tp.plan[i].sights.map(name => all.find(s => s.name[0] === name)).filter(Boolean)
}
const tourAllSights = tp => tp.plan.flatMap((_, i) => tourDaySights(tp, i))
const sightRange = s => (Array.isArray(s.price) ? s.price : [s.price || 0, s.price || 0])

/* Chặng di chuyển giữa hai điểm đến: phương tiện gợi ý (cùng cách tính với trình lập kế hoạch), chi phí tiết kiệm – thoải mái */
function tourLeg(fromId, toId) {
    if (fromId === toId) return null
    const a = getDestination(fromId)
    const b = getDestination(toId)
    const saving = transportOptions(a, b, 'saving')
    const comfort = transportOptions(a, b, 'comfort')
    const pick = res => res.options.find(o => o.mode === res.recommended) || res.options[0]
    const option = pick(saving)
    return { from: a, to: b, option, cost: [option.cost, pick(comfort).cost] }
}
/* [thấp, cao] → "120k" nếu bằng nhau, không thì "120k–210k" */
const rangeText = r => (r[0] === r[1] ? shortVnd(r[0]) : priceRange(r))
const tourLegs = tp => tp.plan.map((_, i) => (i ? tourLeg(tourDayDest(tp, i - 1), tourDayDest(tp, i)) : null))
const legHtml = leg => `<p class="pkg-leg"><i class="${MODE_ICONS[leg.option.mode]}"></i> <span><strong>${leg.from.name} → ${leg.to.name}</strong> · ${modeLabel(leg.option)} · ${rangeText(leg.cost)}${modeNote(leg.option) ? ` <small>(${modeNote(leg.option)})</small>` : ''}</span></p>`

/* Chi phí / người: từng khoản [thấp, cao] + tổng */
function tourCost(tp) {
    const r10 = n => Math.round(n / 10000) * 10000
    const add = (a, b) => [a[0] + b[0], a[1] + b[1]]
    const nights = tp.days - 1
    const tickets = tourAllSights(tp).map(sightRange).reduce(add, [0, 0])
    const items = [{ key: 'tickets', icon: 'ri-ticket-2-line', label: t('Vé tham quan & trải nghiệm'), range: tickets }]
    if (nights) {
        /* Đêm sau ngày i ngủ ở điểm đến của ngày i; loại lưu trú: các loại trong tp.stay mà điểm đến đó có */
        const stay = Array.from({ length: nights }, (_, i) => {
            const stays = (placesOf(tourDayDest(tp, i))?.stays || []).filter(x => tp.stay.includes(x.type))
            return [Math.min(...stays.map(x => x.price[0])) / 2, Math.max(...stays.map(x => x.price[1])) / 2]
        }).reduce(add, [0, 0])
        items.push({ key: 'stay', icon: 'ri-hotel-bed-line', label: t('{n} đêm lưu trú (phòng đôi, chia 2 người)', { n: nights }), range: [r10(stay[0]), r10(stay[1])] })
    }
    const legs = tourLegs(tp).filter(Boolean)
    if (legs.length) items.push({ key: 'legs', icon: 'ri-route-line', label: t('Di chuyển giữa các điểm ({n} chặng)', { n: legs.length }), range: legs.map(l => l.cost).reduce(add, [0, 0]) })
    const food = tp.plan.map((_, i) => {
        const saving = dailyCosts(tourDayDest(tp, i), 'saving')
        const comfort = dailyCosts(tourDayDest(tp, i), 'comfort')
        return saving && comfort ? [saving.food + saving.transport, comfort.food + comfort.transport] : [0, 0]
    }).reduce(add, [0, 0])
    if (food[1]) items.push({ key: 'food', icon: 'ri-restaurant-line', label: t('Ăn uống, đi lại tại chỗ'), range: food })
    const total = items.reduce((a, x) => add(a, x.range), [0, 0])
    return { items, total }
}

/* Link trình lập kế hoạch đã điền sẵn các chặng (một hoặc nhiều tour nối nhau) */
function tourPlannerUrl(...tours) {
    const stops = []
    tours.flatMap(tourStops).forEach(s => {
        if (stops.length && stops[stops.length - 1].id === s.id) stops[stops.length - 1].days += s.days
        else stops.push({ ...s })
    })
    return plannerUrl(`?p=${stops.map(s => `${s.id}.${s.days}`).join(',')}`)
}

/* Ảnh: ảnh riêng nếu có; không thì ảnh điểm đến đầu – các tour cùng điểm đến lần lượt dùng ảnh khác nhau */
function tourImages(tp) {
    const all = heroCandidates(getDestination(tp.dest))
    const k = tourList().filter(x => x.dest === tp.dest).findIndex(x => x.id === tp.id) % all.length
    return [...(tp.images || []), ...all.slice(k), ...all.slice(0, k)]
}

/* Tên ngắn của điểm dừng trên thẻ: "Châu Đốc – Núi Sam" → "Châu Đốc" */
const stopShortName = id => getDestination(id).name.split(' – ')[0]

/* Badge của tour: đi tàu tới điểm đầu (từ dữ liệu ga), không khai thác động vật (đã rà lịch trình), nhóm nhỏ (đơn vị tổ chức xác nhận) */
const SMALL_GROUP_MAX = 12
/* Tên điểm tham quan có động vật nuôi nhốt / cưỡi / biểu diễn – để nêu tên khi lịch trình "chưa đạt" */
const ANIMAL_SIGHT_RE = /safari|vườn thú|sở thú|thảo cầm|xiếc|cá heo|cưỡi/i
function tourBadges(tp) {
    const station = railStationOf(tourStops(tp)[0].id)
    return [
        station && ecoBadge({ icon: 'ri-train-line', label: t('Đi tàu được'), title: t('Có tàu hỏa tới ga {station}', { station }), tier: 'data' }),
        tp.animalFree === true && ecoBadge({ icon: 'ri-bear-smile-line', label: t('Không khai thác động vật'), title: t('Lịch trình không có vườn thú, cưỡi hay xem biểu diễn động vật'), tier: 'data' }),
        tp.groupMax && tp.groupMax <= SMALL_GROUP_MAX && ecoBadge({ icon: 'ri-group-line', label: t('Nhóm nhỏ'), title: t('Tối đa {n} khách mỗi đoàn', { n: tp.groupMax }), tier: 'data' }),
    ].filter(Boolean)
}

/* Tiêu chí xanh của tour cho bộ lọc: rail = bắt đầu nơi có ga tàu, animal = đã rà không khai thác động vật */
const tourGreenKeys = tp => [railStationOf(tourStops(tp)[0].id) && 'rail', tp.animalFree === true && 'animal'].filter(Boolean)
const TOUR_GREEN_MIN = 3

function tourCard(tp) {
    const style = tourStyle(tp)
    const d = getDestination(tp.dest)
    const { total } = tourCost(tp)
    const stops = tourStops(tp)
    return `
        <div class="dest-card-wrap" data-tour-id="${tp.id}" data-tour-style="${tp.style}" data-tour-days="${tp.days}" data-tour-region="${d.region}" data-tour-months="${tourBestMonths(tp).join(' ')}" data-tour-green="${tourGreenKeys(tp).join(' ')}">
            <a href="${tourUrl(tp.id)}" class="dest-card pkg-card">
                <div class="pkg-card__media">
                    <img data-wiki="${wikiAttr(tourImages(tp))}" data-width="960" data-sizes="(max-width: 576px) calc(100vw - 32px), (max-width: 1024px) 46vw, 360px" alt="${pickLang(tp.name)}" class="dest-card__img" loading="lazy">
                    <span class="pkg-card__style"><i class="${style.icon}"></i> ${pickLang(style.label)}</span>
                    <span class="pkg-card__days"><i class="ri-time-line"></i> ${tourDaysText(tp)}</span>
                </div>
                <div class="pkg-card__body">
                    <h3 class="pkg-card__title">${pickLang(tp.name)}</h3>
                    ${badgeRow(tourBadges(tp), 'pkg-card__eco')}
                    <ol class="pkg-card__route${stops.length > 1 ? '' : ' pkg-card__route--single'}" aria-label="${t('Lộ trình')}">
                        ${stops.map(s => `<li>${stopShortName(s.id)}</li>`).join('')}
                    </ol>
                    <p class="pkg-card__summary">${pickLang(tp.summary)}</p>
                    <div class="pkg-card__foot">
                        <div class="pkg-card__price">
                            <small>${t('Chi phí ước tính / người')}</small>
                            <strong>${priceRange(total)}</strong>
                        </div>
                        <span class="pkg-card__cta">${t('Xem lịch trình')} <i class="ri-arrow-right-line"></i></span>
                    </div>
                </div>
            </a>
            <a href="${tourPlannerUrl(tp)}" class="card-plan card-plan--tour" aria-label="${t('Mở {name} trong kế hoạch', { name: pickLang(tp.name) })}" title="${t('Mở trong kế hoạch')}">
                <i class="ri-calendar-todo-line" aria-hidden="true"></i>
            </a>
        </div>
    `
}

/* Số ngày ngắn nhất / dài nhất của các tour – tiêu đề trang Tour lấy từ dữ liệu */
const tourDayRange = () => { const d = tourList().map(x => x.days); return { min: Math.min(...d), max: Math.max(...d) } }

function tourHubTitle() {
    return t('Tour & combo du lịch Việt Nam: lịch trình {min} – {max} ngày, chi phí ước tính', tourDayRange())
}

function tourFilterHtml(tours) {
    const opt = (value, label) => `<option value="${value}">${label}</option>`
    const select = (name, label, options) => `<label class="trek-filter__field"><span>${label}</span><select name="${name}">${opt('', t('Tất cả'))}${options}</select></label>`
    const styles = TOUR_STYLE_ORDER().filter(s => tours.some(x => x.style === s))
    const regions = Object.keys(REGIONS).filter(r => tours.some(x => getDestination(x.dest).region === r))
    return `
        <form class="trek-filter" id="tour-filter" hidden>
            ${select('style', t('Phong cách'), styles.map(s => opt(s, pickLang(TOUR_STYLES[s].label))).join(''))}
            ${select('days', t('Số ngày'), [opt('1', t('Trong ngày')), opt('2', t('2 ngày 1 đêm')), opt('3', t('3 ngày trở lên'))].join(''))}
            ${select('region', t('Miền'), regions.map(r => opt(r, REGIONS[r])).join(''))}
            ${select('month', t('Tháng đi'), Array.from({ length: 12 }, (_, i) => opt(i + 1, t('Tháng {m}', { m: monthLabel(i + 1) }))).join(''))}
            ${(green => (green.length ? `<fieldset class="trek-filter__green"><legend>${t('Tour xanh')}</legend>${green.map(([k, icon, label]) => `
                <label class="chip chip--eco"><input type="checkbox" class="visually-hidden" name="green" value="${k}"><i class="${icon}"></i> ${label}</label>`).join('')}</fieldset>` : ''))([['rail', 'ri-train-line', t('Đi tàu được')], ['animal', 'ri-bear-smile-line', t('Không khai thác động vật')]]
                .filter(([k]) => tours.filter(x => tourGreenKeys(x).includes(k)).length >= TOUR_GREEN_MIN))}
            <p class="trek-filter__count" aria-live="polite" data-template="${t('{count} tour phù hợp')}"></p>
            <button type="reset" class="trek-filter__reset" hidden><i class="ri-close-circle-line"></i> ${t('Xóa bộ lọc')}</button>
        </form>
        <p class="trek-filter__empty" hidden>${t('Không có tour nào phù hợp – thử bỏ bớt điều kiện.')}</p>`
}

function tourHubPage() {
    const tours = tourList()
    const notes = [
        t('Giá là ước tính / người, tính từ giá vé và giá phòng trên trang điểm đến (có ghi tháng kiểm tra): mức thấp là phòng rẻ nhất + ăn bình dân, mức cao là phòng đắt nhất cùng loại + nhà hàng.'),
        t('Chưa gồm vé máy bay, tàu xe tới điểm đến – xem trang đường đi hoặc trình lập kế hoạch.'),
        t('Combo của resort, khu vui chơi (phòng + vé) thường rẻ hơn mua lẻ – so giá trước khi đặt.'),
    ]
    const styles = TOUR_STYLE_ORDER().filter(s => tours.some(x => x.style === s))
    const { min, max } = tourDayRange()
    const rail = tours.filter(x => tourGreenKeys(x).includes('rail')).length
    return `
        <section class="planner-hero guide-hero">
            <div class="container">
                ${breadcrumbHtml([[t('Trang chủ'), homeUrl()], [t('Tour & combo'), tourHubUrl()]])}
                <span class="guide-hero__icon"><i class="ri-suitcase-3-line"></i></span>
                <h1 class="planner-hero__title">${t('Tour & combo du lịch Việt Nam')}</h1>
                <p class="planner-hero__text">${t('{count} tour trọn gói từ {min} đến {max} ngày: lịch trình từng ngày, điểm tham quan kèm giá vé, chi phí ước tính và link đặt phòng.', { count: tours.length, min, max })}</p>
                <ul class="hero-stats">
                    <li><i class="ri-suitcase-3-line" aria-hidden="true"></i> <b>${tours.length}</b> ${t('tour')}</li>
                    <li><i class="ri-time-line" aria-hidden="true"></i> <b>${min} – ${max}</b> ${t('ngày')}</li>
                    <li><i class="ri-compass-3-line" aria-hidden="true"></i> <b>${styles.length}</b> ${t('phong cách')}</li>
                    ${rail ? `<li><i class="ri-train-line" aria-hidden="true"></i> <b>${rail}</b> ${t('tour đi tàu được')}</li>` : ''}
                </ul>
            </div>
        </section>

        <div class="pkg-hub container">
            <section class="pkg-hub__section" id="phong-cach">
                <h2 class="pkg-hub__title">${t('Chọn phong cách')}</h2>
                <div class="pkg-styles" role="group" aria-label="${t('Phong cách')}">
                    <button type="button" class="pkg-styles__item pkg-styles__item--active" data-style-pick="" aria-pressed="true">
                        <span class="pkg-styles__icon"><i class="ri-apps-2-line" aria-hidden="true"></i></span>
                        <strong>${t('Tất cả')} <small>${tours.length}</small></strong>
                        <span>${t('Mọi tour trọn gói, từ đi trong ngày tới hành trình xuyên Việt.')}</span>
                    </button>
                    ${styles.map(s => `
                        <button type="button" class="pkg-styles__item" data-style-pick="${s}" aria-pressed="false">
                            <span class="pkg-styles__icon"><i class="${TOUR_STYLES[s].icon}" aria-hidden="true"></i></span>
                            <strong>${pickLang(TOUR_STYLES[s].label)} <small>${tours.filter(x => x.style === s).length}</small></strong>
                            <span>${pickLang(TOUR_STYLES[s].desc)}</span>
                        </button>
                    `).join('')}
                </div>
            </section>
            <section class="pkg-hub__section" id="tim-tour">
                <h2 class="pkg-hub__title">${t('Tìm tour phù hợp')}</h2>
                <div class="pkg-hub__filter">${tourFilterHtml(tours)}</div>
                <div class="dest__grid trek-grid pkg-grid">${tours.map(tourCard).join('')}</div>
            </section>
            <section class="pkg-hub__notes" id="cach-tinh">
                <span class="pkg-hub__notes-icon"><i class="ri-calculator-line" aria-hidden="true"></i></span>
                <div>
                    <h2 class="pkg-hub__notes-title">${t('Cách tính chi phí')}</h2>
                    <ul class="guide-section__list">${notes.map(x => `<li>${x}</li>`).join('')}</ul>
                </div>
            </section>
        </div>
    `
}

function tourTitle(tp) {
    return t('Tour {name}: lịch trình {days}, chi phí', { name: pickLang(tp.name), days: tourDaysText(tp).toLowerCase() })
}

function tourDescription(tp) {
    return `${pickLang(tp.summary)} ${t('Lịch trình từng ngày, giá vé từng điểm, chi phí ước tính {cost} / người.', { cost: priceRange(tourCost(tp).total) })}`
}

/* JSON-LD: TouristTrip với các điểm dừng theo thứ tự */
function tourJsonLd(tp, url) {
    return {
        '@type': 'TouristTrip',
        name: pickLang(tp.name),
        description: pickLang(tp.summary),
        url,
        itinerary: {
            '@type': 'ItemList',
            itemListElement: tourAllSights(tp).map((s, i) => ({ '@type': 'ListItem', position: i + 1, item: { '@type': 'TouristAttraction', name: pickLang(s.name) } })),
        },
    }
}

function tourStats(tp) {
    const style = tourStyle(tp)
    const stats = [
        [tourStops(tp).length > 1 ? 'ri-route-line' : 'ri-map-pin-2-line', tourStops(tp).length > 1 ? t('Hành trình') : t('Điểm đến'),
            tourStops(tp).map(x => `<a href="${destinationUrl(x.id)}">${getDestination(x.id).name}</a>${x.days > 1 || tourStops(tp).length > 1 ? ` <small>(${t('{n} ngày', { n: x.days })})</small>` : ''}`).join(' → ')],
        ['ri-compass-3-line', t('Phong cách'), `<i class="${style.icon}"></i> ${pickLang(style.label)}`],
        ['ri-time-line', t('Thời gian'), tourDaysText(tp)],
        ['ri-wallet-3-line', t('Chi phí ước tính / người'), priceRange(tourCost(tp).total)],
        ...(tp.stay.length ? [['ri-hotel-bed-line', t('Lưu trú'), tp.stay.map(s => pickLang(STAY_TYPES[s])).join(', ')]] : []),
    ]
    return `<dl class="trek-stats pkg-stats">${stats.map(([icon, label, value]) => `<div><dt><i class="${icon}"></i> ${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`
}

/* Điểm có vé từ mức này (cáp treo, khu vui chơi, tour đảo…) hiện link tìm vé online */
const TICKET_LINK_MIN = 300000
const escapeAttr = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/* key: mã ổn định của điểm trong tour (ngày + tên) để nhớ lựa chọn tùy chỉnh; on: có trong tour gốc */
function tourSightHtml(s, key = '', on = true) {
    const [low, high] = sightRange(s)
    const price = !high ? t('Miễn phí') : low === high ? shortVnd(low) : priceRange([low, high])
    return `
        <li class="pkg-sight${on ? '' : ' pkg-sight--extra'}">
            ${key ? `<label class="pkg-pick" hidden><input type="checkbox" data-pick="${escapeAttr(key)}" data-lo="${low}" data-hi="${high}"${on ? ' checked' : ''}> <span class="visually-hidden">${on ? t('Giữ trong tour') : t('Thêm vào tour')}</span></label>` : ''}
            <span class="pkg-sight__name">${pickLang(s.name)}</span>
            <span class="pkg-sight__meta">
                <span><i class="ri-ticket-2-line"></i> ${price}</span>
                ${s.hours ? `<span><i class="ri-time-line"></i> ${sightHours(s.hours)}</span>` : ''}
                ${s.address ? `<a href="${mapsSearchUrl(s.address)}" target="_blank" rel="noopener"><i class="ri-map-pin-line"></i> ${s.address}</a>` : ''}
                ${high >= TICKET_LINK_MIN ? `<a href="${ticketSearchUrl(s.name[1] || s.name[0])}" target="_blank" rel="noopener nofollow${affiliateActive() ? ' sponsored' : ''}"><i class="ri-coupon-3-line"></i> ${t('Tìm vé online')}</a>` : ''}
            </span>
            ${sightGuideHtml(s)}
        </li>`
}

/*
 * "Tour này bền vững ở đâu?": từng tiêu chí đạt / chưa đạt, tính từ dữ liệu (ga tàu, CO₂ các chặng theo hệ số đã công bố,
 * chứng nhận chỗ ở còn hiệu lực) – ghi cả điểm chưa đạt, không tô vẽ.
 */
const MODE_NAMES = { flight: 'Máy bay', train: 'Tàu hỏa', road: 'Xe khách', boat: 'Tàu cao tốc' }
function tourGreenRows(tp) {
    const stops = tourStops(tp)
    const start = getDestination(stops[0].id)
    const rows = []
    const station = railStationOf(start.id)
    /* Đến điểm đầu: so CO₂ từ Hà Nội hoặc TP.HCM (nơi gần hơn – phần lớn khách xuất phát từ đây) */
    const hub = ['ha-noi', 'sai-gon'].filter(id => id !== start.id).map(getDestination).sort((a, b) => distanceKm(a, start) - distanceKm(b, start))[0]
    const near = hub && distanceKm(hub, start) > 30 && !['ha-noi', 'sai-gon'].includes(start.id)
    const compare = near ? transportOptions(hub, start, 'saving').options
        .filter((o, i, all) => all.findIndex(x => x.mode === o.mode) === i)
        .sort((a, b) => a.co2 - b.co2)
        .map(o => `${t(MODE_NAMES[o.mode])} ${co2Text(o.co2)}${o.co2Partial ? '*' : ''}`).join(' · ') : ''
    rows.push({
        ok: Boolean(station),
        title: station ? t('Đi tàu tới được điểm đầu (ga {station})', { station }) : t('Chưa có ga tàu ở {dest}', { dest: start.name }),
        text: near ? `${t('Từ {city}, mỗi người', { city: hub.name })}: ${compare}` : '',
    })
    const legs = tourLegs(tp).filter(Boolean)
    if (legs.length) {
        const kg = legs.reduce((sum, l) => sum + (l.option.co2 || 0), 0)
        const flights = legs.filter(l => l.option.mode === 'flight')
        rows.push({
            ok: !flights.length,
            title: flights.length ? t('Có {n} chặng bay trong tour', { n: flights.length }) : t('Các chặng trong tour đi đường bộ, tàu hỏa hoặc tàu thủy'),
            text: t('CO₂ ước tính các chặng: {co2} / người', { co2: co2Text(kg) }) + (legs.some(l => l.option.co2Partial) ? '*' : ''),
        })
    }
    if (typeof tp.animalFree === 'boolean') {
        rows.push({
            ok: tp.animalFree,
            title: tp.animalFree ? t('Không khai thác động vật') : t('Lịch trình có điểm nuôi nhốt động vật'),
            text: tp.animalFree ? t('Việt Travel đã rà lịch trình: không vườn thú, không cưỡi hay xem biểu diễn động vật.')
                : [...tp.plan.flatMap(d => d.sights).filter(n => ANIMAL_SIGHT_RE.test(n)), t('Muốn tránh, bạn có thể bỏ điểm này khi tùy chỉnh lịch trình.')].join(' · '),
        })
    }
    if (tp.groupMax) {
        rows.push({
            ok: tp.groupMax <= SMALL_GROUP_MAX,
            title: tp.groupMax <= SMALL_GROUP_MAX ? t('Nhóm nhỏ') : t('Đoàn đông'),
            text: t('Tối đa {n} khách mỗi đoàn', { n: tp.groupMax }),
        })
    }
    if (tp.days > 1) {
        const nightStops = stops.filter((x, k) => k < stops.length - 1 || x.days > 1)
        const certified = nightStops.flatMap(x => ((placesOf(x.id) || {}).stays || [])
            .filter(st => tp.stay.includes(st.type) && activeCertifications(st.certifications || []).length)
            .map(st => st.name))
        rows.push({
            ok: certified.length > 0,
            title: certified.length ? t('Có chỗ ở có chứng nhận đã xác minh') : t('Chưa có chỗ ở có chứng nhận đã xác minh'),
            text: certified.length ? certified.join(', ') : `${t('Việt Travel đang xác minh đối tác – bạn biết chỗ ở xanh ở đây?')} <a href="${reportUrl({ dest: nightStops.map(x => getDestination(x.id).name).join(', '), item: t('Gợi ý chỗ ở xanh'), page: tourUrl(tp.id) })}" target="_blank" rel="noopener">${t('Gợi ý cho chúng tôi')}</a>`,
        })
    }
    return rows
}

function tourGreenHtml(tp) {
    const rows = tourGreenRows(tp)
    return `
        <section class="guide-section" id="di-xanh">
            <h2 class="guide-section__title">${t('Tour này bền vững ở đâu?')}</h2>
            <ul class="green-check">
                ${rows.map(r => `
                    <li class="green-check__item${r.ok ? ' green-check__item--ok' : ''}">
                        <i class="${r.ok ? 'ri-checkbox-circle-fill' : 'ri-close-circle-line'}" aria-hidden="true"></i>
                        <div><strong>${r.ok ? '' : `<span class="visually-hidden">${t('Chưa đạt')}: </span>`}${r.title}</strong>${r.text ? `<span>${r.text}</span>` : ''}</div>
                    </li>`).join('')}
            </ul>
            <p class="budget__note">${t('CO₂e ước tính theo hệ số phát thải đã công bố; * chưa gồm phần đi tàu thủy.')} <a href="${trustUrl('cach-tinh-chi-phi')}#co2">${t('Cách tính CO₂')}</a> · <a href="${trustUrl('tieu-chi-badge')}">${t('Tiêu chí badge')}</a></p>
        </section>`
}

function tourPage(tp) {
    const list = items => `<ul class="guide-section__list">${items.map(x => `<li>${pickLang(x)}</li>`).join('')}</ul>`
    const { items, total } = tourCost(tp)
    const legs = tourLegs(tp)
    const stops = tourStops(tp)
    const next = tourNextHtml(tp)
    const others = tourList().filter(x => x.id !== tp.id).sort((a, b) => (b.dest === tp.dest) - (a.dest === tp.dest) || (b.style === tp.style) - (a.style === tp.style)).slice(0, 3)
    const sections = [
        ['tong-quan', t('Tổng quan')],
        ['lich-trinh', t('Lịch trình từng ngày')],
        ['chi-phi', t('Chi phí ước tính')],
        ['di-xanh', t('Bền vững')],
        ['dat-cho', t('Đặt phòng & lên kế hoạch')],
        ['mua-dep', t('Mùa đẹp')],
        ['noi-tiep', t('Nối tiếp hành trình')],
    ]
    return `
        <section class="planner-hero guide-hero">
            <div class="container">
                ${breadcrumbHtml([[t('Trang chủ'), homeUrl()], [t('Tour & combo'), tourHubUrl()]])}
                <span class="guide-hero__icon"><i class="${tourStyle(tp).icon}"></i></span>
                <h1 class="planner-hero__title">${pickLang(tp.name)}</h1>
                <p class="planner-hero__text">${tourStopNames(tp)} · ${pickLang(tourStyle(tp).label)} · ${tourDaysText(tp)} · ${priceRange(total)} / ${t('người')}</p>
                ${tourBadges(tp).length ? `<div class="pkg-hero__badges">${tourBadges(tp).join('')}<a class="pkg-hero__why" href="#di-xanh"><i class="ri-question-line"></i> ${t('Badge này nghĩa là gì?')}</a></div>` : ''}
                <p class="guide-hero__updated">${t('Cập nhật: tháng {date}', { date: `${tp.updated.slice(5)}/${tp.updated.slice(0, 4)}` })}</p>
            </div>
        </section>

        <div class="guide container">
            <aside class="guide__toc pkg-aside">
                <div class="pkg-side">
                    <span class="pkg-side__label">${t('Chi phí ước tính / người')}</span>
                    <strong class="pkg-side__price" data-cost-side>${priceRange(total)}</strong>
                    <span class="pkg-side__meta"><i class="ri-time-line" aria-hidden="true"></i> ${tourDaysText(tp)} · <i class="${tourStyle(tp).icon}" aria-hidden="true"></i> ${pickLang(tourStyle(tp).label)}</span>
                    <a href="${tourPlannerUrl(tp)}" class="button button--flex pkg-side__cta"><i class="ri-calendar-todo-line" aria-hidden="true"></i> ${t('Thêm vào kế hoạch chuyến đi')}</a>
                    <a href="#lich-trinh" class="pkg-side__link">${t('Xem lịch trình từng ngày')} <i class="ri-arrow-down-line" aria-hidden="true"></i></a>
                </div>
                <nav class="pkg-toc" aria-label="${t('Nội dung')}">
                    <strong>${t('Nội dung')}</strong>
                    <ol>${sections.map(([id, title]) => `<li><a href="#${id}">${title}</a></li>`).join('')}</ol>
                </nav>
            </aside>
            <article class="guide__body">
                <section class="guide-section" id="tong-quan">
                    <h2 class="guide-section__title">${t('Tổng quan')}</h2>
                    <figure class="trek-photo">
                        <img data-wiki="${wikiAttr(tourImages(tp))}" data-width="1280" data-sizes="(max-width: 768px) calc(100vw - 32px), 760px" alt="${pickLang(tp.name)}" loading="lazy">
                    </figure>
                    <p>${pickLang(tp.summary)}</p>
                    ${tourStats(tp)}
                    ${tourMapHtml(tp)}
                </section>
                <section class="guide-section" id="lich-trinh" data-tour-custom="${tp.id}">
                    <h2 class="guide-section__title">${t('Lịch trình từng ngày')}</h2>
                    <p class="pkg-custom-hint" hidden><i class="ri-equalizer-line"></i> ${t('Tùy chỉnh: bỏ tick điểm không muốn đi, mở "Thêm điểm" để thêm – chi phí tính lại ngay, lựa chọn được nhớ trên máy này.')} <button type="button" class="chip" data-custom-reset>${t('Về lịch gốc')}</button></p>
                    <div class="pkg-actions" hidden data-tour-name="${escapeAttr(pickLang(tp.name))}">
                        <button type="button" class="chip" data-tour-action="share"><i class="ri-share-line"></i> ${t('Chia sẻ lịch này')}</button>
                        <label class="pkg-actions__date">${t('Ngày đi')} <input type="date" data-tour-start></label>
                        <button type="button" class="chip" data-tour-action="ics"><i class="ri-calendar-event-line"></i> ${t('Thêm vào lịch (.ics)')}</button>
                        <button type="button" class="chip" data-tour-action="print"><i class="ri-printer-line"></i> ${t('In lịch trình')}</button>
                    </div>
                    <p class="print-only"><strong>${pickLang(tp.name)}</strong> · ${tourStopNames(tp)} · ${tourDaysText(tp)}</p>
                    <ol class="trek-plan pkg-plan">
                        ${tp.plan.map((day, i) => `
                            <li class="trek-plan__day" data-day-num="${i + 1}" data-day-title="${escapeAttr(`${tp.days > 1 ? `${t('Ngày {n}', { n: i + 1 })}: ` : ''}${pickLang(day.title)}`)}" data-day-dest="${escapeAttr(getDestination(tourDayDest(tp, i)).name)}">
                                ${legs[i] ? legHtml(legs[i]) : ''}
                                <h3 class="trek-plan__title">${tp.days > 1 ? `${t('Ngày {n}', { n: i + 1 })}: ` : ''}${pickLang(day.title)}</h3>
                                <p>${pickLang(day.text)}</p>
                                <ul class="pkg-sights">${tourDaySights(tp, i).map(x => tourSightHtml(x, `${i}:${x.name[0]}`)).join('')}</ul>
                                ${tourExtrasHtml(tp, i)}
                            </li>
                        `).join('')}
                    </ol>
                </section>
                <section class="guide-section" id="chi-phi">
                    <h2 class="guide-section__title">${t('Chi phí ước tính')}</h2>
                    <table class="pkg-cost">
                        <caption class="visually-hidden">${t('Chi phí ước tính / người')}</caption>
                        <tbody>
                            ${items.map(x => `<tr><th scope="row"><i class="${x.icon}"></i> ${x.label}</th><td${x.key === 'tickets' ? ' data-cost-tickets' : ''}>${priceRange(x.range)}</td></tr>`).join('')}
                        </tbody>
                        <tfoot><tr><th scope="row">${t('Tổng / người')}</th><td data-cost-total data-other="${total[0] - items[0].range[0]},${total[1] - items[0].range[1]}">${priceRange(total)}</td></tr></tfoot>
                    </table>
                    <p class="budget__note">${t('Chưa gồm vé máy bay, tàu xe tới {dest} và chi tiêu cá nhân. Giá vé, giá phòng lấy từ trang điểm đến – combo phòng + vé của resort, khu vui chơi có thể rẻ hơn.', { dest: getDestination(stops[0].id).name })}</p>
                </section>
                ${tourGreenHtml(tp)}
                <section class="guide-section" id="dat-cho">
                    <h2 class="guide-section__title">${t('Đặt phòng & lên kế hoạch')}</h2>
                    <div class="book-links">
                        <a href="${tourPlannerUrl(tp)}" class="book-link"><i class="ri-calendar-todo-line"></i> ${t('Thêm vào kế hoạch chuyến đi')}</a>
                        ${tp.stay.length ? stops.filter((x, k) => k < stops.length - 1 || x.days > 1).map(x => `<a href="${stayLinks(getDestination(x.id).name, '', '', x.days)[0].url}" class="book-link" target="_blank" rel="noopener nofollow"><i class="ri-hotel-line"></i> ${stops.length > 1 ? t('Phòng ở {dest}', { dest: getDestination(x.id).name }) : 'Booking.com'}</a>`).join('') : ''}
                    </div>
                    ${affiliateActive() ? `<p class="budget__note">${t('Một số link đặt phòng, đặt vé có mã giới thiệu: Việt Travel có thể nhận hoa hồng, giá bạn trả không đổi.')}</p>` : ''}
                    <div class="month-nav">
                        ${HUB_IDS.filter(id => id !== stops[0].id).map(id => `<a href="${routeUrl(id, stops[0].id)}" class="chip">${t('{from} đi {to}', { from: getDestination(id).name, to: getDestination(stops[0].id).name })}</a>`).join('')}
                    </div>
                    ${tp.tips && tp.tips.length ? `<h3 class="trek-subtitle">${t('Mẹo')}</h3>${list(tp.tips)}` : ''}
                </section>
                <section class="guide-section" id="mua-dep">
                    <h2 class="guide-section__title">${t('Mùa đẹp')}</h2>
                    ${stops.length > 1 ? `<p>${t('Tháng đẹp ở mọi điểm của hành trình')}:</p>` : ''}
                    ${trekMonths({ bestMonths: tourBestMonths(tp) })}
                </section>
                ${next}
                ${others.length ? `
                <section class="guide-section">
                    <h2 class="guide-section__title">${t('Tour khác')}</h2>
                    <div class="dest__grid trek-grid pkg-grid">${others.map(tourCard).join('')}</div>
                    <p><a href="${tourHubUrl()}">${t('Xem tất cả tour & combo')} <i class="ri-arrow-right-line"></i></a></p>
                </section>` : ''}
            </article>
        </div>
        <div class="sticky-cta" data-sticky-cta data-after=".pkg-side" data-hide-near=".pkg-side, #dat-cho" hidden>
            <div class="sticky-cta__info">
                <strong data-cost-side>${priceRange(total)}</strong>
                <span>${t('mỗi người')} · ${tourDaysText(tp)}</span>
            </div>
            <a href="${tourPlannerUrl(tp)}" class="button button--flex sticky-cta__btn"><i class="ri-calendar-todo-line" aria-hidden="true"></i> ${t('Thêm vào kế hoạch')}</a>
        </div>
    `
}

/* "Thêm điểm": điểm tham quan khác của điểm đến – chỉ ở ngày đầu mỗi chặng để không trùng */
function tourExtrasHtml(tp, i) {
    const dest = tourDayDest(tp, i)
    if (i && tourDayDest(tp, i - 1) === dest) return ''
    const used = new Set(tp.plan.flatMap((d, k) => (tourDayDest(tp, k) === dest ? d.sights : [])))
    const extras = (SIGHTS[dest] || []).flat().filter(x => !used.has(x.name[0]))
    if (!extras.length) return ''
    return `
        <details class="pkg-more" hidden>
            <summary>${t('+ Thêm điểm ở {dest} ({n})', { dest: getDestination(dest).name, n: extras.length })}</summary>
            <ul class="pkg-sights">${extras.map(x => tourSightHtml(x, `+${dest}:${x.name[0]}`, false)).join('')}</ul>
        </details>`
}

/* Bản đồ hành trình (tour nhiều điểm): dữ liệu điểm dừng + chặng cho guide.js; Leaflet chỉ tải khi cuộn tới */
function tourMapHtml(tp) {
    const stops = tourStops(tp)
    if (stops.length < 2) return ''
    const legs = tourLegs(tp).filter(Boolean)
    const data = stops.map(s => { const d = getDestination(s.id); return { n: d.name, lat: d.lat, lng: d.lng, d: s.days, r: d.region } })
    const legData = legs.map(l => ({ m: l.option.mode, l: `${modeLabel(l.option)} · ${rangeText(l.cost)}` }))
    const label = t('Bản đồ hành trình: {route}', { route: tourStopNames(tp) })
    return `
        <figure class="pkg-map-wrap">
            <div class="pkg-map" data-tour-map="${escapeAttr(JSON.stringify(data))}" data-legs="${escapeAttr(JSON.stringify(legData))}" data-days-label="${escapeAttr(t('{n} ngày'))}" role="img" aria-label="${escapeAttr(label)}"></div>
            <figcaption class="pkg-map__caption">${stops.map((s, i) => `<span><b>${i + 1}</b> ${getDestination(s.id).name} · ${t('{n} ngày', { n: s.days })}</span>`).join('<i class="ri-arrow-right-line" aria-hidden="true"></i>')}</figcaption>
        </figure>`
}

/* Trang chủ: tour nổi bật – ưu tiên tour liên tuyến, mỗi điểm đến đầu tiên một tour, tối đa 6 */
/* extra: tour nổi bật của các mùa (data/site.json featuredTours) – dựng sẵn ở dạng ẩn, home.js đưa lên đầu khi mùa chạy */
function homeToursSection(extra = []) {
    const all = tourList()
    const ordered = [...all.filter(x => tourStops(x).length > 1), ...all.filter(x => tourStops(x).length === 1)]
    const seen = new Set()
    const picks = ordered.filter(x => (seen.has(x.dest) ? false : seen.add(x.dest))).slice(0, 6)
    if (!picks.length) return ''
    const shown = new Set(picks.map(x => x.id))
    const hidden = [...new Set(extra)].filter(id => !shown.has(id)).map(id => all.find(x => x.id === id)).filter(Boolean)
    return `
        <section class="section pkg-home" id="tours">
            <span class="section__subtitle">${t('Tour & combo')}</span>
            <h2 class="section__title">${t('Đi trọn gói, khỏi lo lịch trình')}</h2>
            <p class="season__description container">${t('{count} tour từ 1 đến 7 ngày, có tour liên tuyến nhiều điểm đến – lịch từng ngày, chặng di chuyển và chi phí đã tính sẵn.', { count: all.length })}</p>
            <div class="dest__grid pkg-grid container" id="home-tours">${picks.map(tourCard).join('')}${hidden.map(x => tourCard(x).replace('<div class="dest-card-wrap"', '<div hidden class="dest-card-wrap"')).join('')}</div>
            <div class="guides-home__more">
                <a href="${tourHubUrl()}" class="button button--flex">${t('Xem tất cả tour & combo')} <i class="ri-arrow-right-line"></i></a>
            </div>
        </section>
    `
}

/* Trang tháng: tour đẹp trong tháng (đẹp ở mọi điểm của hành trình) */
function monthToursHtml(m) {
    const tours = tourList().filter(x => tourBestMonths(x).includes(m))
    if (!tours.length) return ''
    return `
        <section class="section">
            <h2 class="section__title">${t('Tour đẹp tháng {m}', { m: monthLabel(m) })}</h2>
            <div class="dest__grid pkg-grid container">${tours.map(tourCard).join('')}</div>
            <p class="container"><a href="${tourHubUrl()}">${t('Xem tất cả tour & combo')} <i class="ri-arrow-right-line"></i></a></p>
        </section>
    `
}

/* Trang điểm đến: các tour ở đây */
function nearbyToursHtml(d) {
    const tours = tourList().filter(x => tourStops(x).some(s => s.id === d.id))
    if (!tours.length) return ''
    return `
        <div class="hub-transport">
            <h4 class="hub-transport__title"><i class="ri-suitcase-3-line"></i> ${t('Tour & combo ở đây')}</h4>
            <ul class="hub-modes">
                ${tours.map(x => `<li><a href="${tourUrl(x.id)}">${pickLang(x.name)}</a> <span>· ${tourStops(x).length > 1 ? `${tourStopNames(x)} · ` : ''}${tourDaysText(x)} · ${priceRange(tourCost(x).total)}</span></li>`).join('')}
            </ul>
        </div>
    `
}

/* "Nối tiếp hành trình": tour bắt đầu gần nơi tour này kết thúc – chặng nối, tổng số ngày, 1 nút mở trình lập kế hoạch đã ghép sẵn */
function tourNextHtml(tp) {
    const stops = tourStops(tp)
    const last = stops[stops.length - 1].id
    const lastIds = new Set(stops.map(s => s.id))
    const picks = tourList()
        .filter(x => x.id !== tp.id && !tourStops(x).every(s => lastIds.has(s.id)))
        .map(x => ({ x, leg: tourLeg(last, tourStops(x)[0].id) }))
        .map(o => ({ ...o, hours: o.leg ? o.leg.option.hours : 0 }))
        .filter(o => o.hours <= 6)
        .sort((a, b) => a.hours - b.hours)
        .slice(0, 3)
    if (!picks.length) return ''
    return `
        <section class="guide-section" id="noi-tiep">
            <h2 class="guide-section__title">${t('Nối tiếp hành trình')}</h2>
            <p>${t('Đi tiếp từ {dest} sang một tour khác – chặng nối và chi phí đã tính sẵn, bấm để mở trình lập kế hoạch với cả hai tour.', { dest: getDestination(last).name })}</p>
            <ul class="pkg-next">
                ${picks.map(({ x, leg }) => `
                    <li class="pkg-next__item">
                        <a href="${tourUrl(x.id)}" class="pkg-next__name">${pickLang(x.name)}</a>
                        <span class="pkg-next__meta">${tourDaysText(x)} · ${priceRange(tourCost(x).total)} / ${t('người')}</span>
                        ${leg ? legHtml(leg) : `<p class="pkg-leg"><i class="ri-map-pin-2-line"></i> <span>${t('Cùng điểm đến – không cần di chuyển')}</span></p>`}
                        <a href="${tourPlannerUrl(tp, x)}" class="book-link"><i class="ri-links-line"></i> ${t('Ghép 2 tour: {n} ngày', { n: tp.days + x.days })}</a>
                    </li>
                `).join('')}
            </ul>
        </section>`
}
