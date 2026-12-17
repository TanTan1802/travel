/*==================== LẬP KẾ HOẠCH CHUYẾN ĐI NHIỀU ĐIỂM ĐẾN ====================*/
/*
 * Ghép nhiều điểm đến thành một hành trình: chọn số ngày mỗi nơi, sắp xếp tuyến ngắn nhất,
 * ước tính quãng đường – phương tiện – chi phí, và gộp lịch trình từng ngày từ ITINERARIES.
 * Kế hoạch lưu trên trình duyệt (TripPlan) và chia sẻ được qua URL: ?p=hue.2,hoi-an.3&m=3&b=c
 */

/* Phương tiện giữa các điểm đến (máy bay, tàu hỏa, xe khách, tàu ra đảo): transportOptions() trong components.js */

const SUGGESTED_ROUTES = [
    { title: 'Miền Bắc kinh điển', icon: 'ri-landscape-line', stops: [['ha-noi', 2], ['ninh-binh', 2], ['vinh-ha-long', 2], ['sa-pa', 3]] },
    { title: 'Con đường di sản miền Trung', icon: 'ri-ancient-pavilion-line', stops: [['phong-nha', 2], ['hue', 2], ['da-nang', 2], ['hoi-an', 2]] },
    { title: 'Biển xanh & cao nguyên', icon: 'ri-sun-line', stops: [['nha-trang', 3], ['da-lat', 3], ['mui-ne', 2]] },
    { title: 'Sài Gòn – miền Tây – đảo ngọc', icon: 'ri-ship-line', stops: [['sai-gon', 2], ['can-tho', 2], ['chau-doc', 2], ['phu-quoc', 3]] },
    { title: 'Xuyên Việt 2 tuần', icon: 'ri-flight-takeoff-line', stops: [['ha-noi', 2], ['vinh-ha-long', 2], ['hue', 2], ['hoi-an', 2], ['da-lat', 2], ['sai-gon', 2]] },
    { title: 'Mộc Châu – Pù Luông – Ninh Bình', icon: 'ri-leaf-line', stops: [['ha-noi', 1], ['moc-chau', 2], ['pu-luong', 2], ['ninh-binh', 2]] },
]

const planner = {
    plan: null,
    map: null,
    layer: null,
}

/*---------- Tính toán ----------*/
const legKey = (a, b) => `${a.id}>${b.id}`

/* Chặng a → b: phương tiện người dùng đã chọn (plan.modes), không thì phương án gợi ý */
function legInfo(a, b, tier, modes = {}) {
    const { options, recommended } = transportOptions(a, b, tier)
    const chosen = options.find(o => o.mode === modes[legKey(a, b)]) || options.find(o => o.mode === recommended) || options[0]
    return { ...chosen, key: legKey(a, b), options, recommended }
}

function planTotals(plan) {
    const dests = plan.stops.map(s => getDestination(s.id))
    const modes = plan.modes || {}
    const legs = dests.slice(1).map((d, i) => legInfo(dests[i], d, plan.tier, modes))
    const days = plan.stops.reduce((sum, s) => sum + s.days, 0)
    /* Chi phí từng điểm dừng (lưu trú, ăn uống, đi lại, vé tham quan) – xem tripCost() trong components.js */
    const nights = planStays(plan).map(s => s.nights)
    const stopCosts = plan.stops.map((s, i) => tripCost(s.id, s.days, plan.tier, nights[i]))
    const stay = stopCosts.reduce((sum, c) => sum + c.total, 0)
    const transport = legs.reduce((sum, l) => sum + l.cost, 0)
    const km = legs.reduce((sum, l) => sum + l.km, 0)

    /* Gộp các khoản của mọi điểm dừng để hiển thị chi tiết */
    const byKey = {}
    stopCosts.forEach(c => c.items.forEach(item => {
        const acc = byKey[item.key] || (byKey[item.key] = { ...item, amount: 0, count: 0 })
        acc.amount += item.amount
        acc.count += item.count
    }))
    const breakdown = Object.values(byKey)
    if (legs.length) breakdown.push({ key: 'legs', icon: 'ri-route-line', label: t('Di chuyển giữa các điểm'), amount: transport, count: legs.length, unit: t('chặng') })

    /* Điểm xuất phát: thêm chặng đi và chặng về (bỏ qua nếu trùng điểm đầu / cuối) */
    const origin = plan.origin && getDestination(plan.origin)
    const outbound = origin && dests.length && origin.id !== dests[0].id ? legInfo(origin, dests[0], plan.tier, modes) : null
    const inbound = origin && dests.length && origin.id !== dests[dests.length - 1].id ? legInfo(dests[dests.length - 1], origin, plan.tier, modes) : null
    const originCost = (outbound ? outbound.cost : 0) + (inbound ? inbound.cost : 0)
    if (originCost) {
        breakdown.push({ key: 'origin', icon: 'ri-flight-takeoff-line', label: t('Đi và về {name}', { name: origin.name }), amount: originCost, count: [outbound, inbound].filter(Boolean).length, unit: t('chặng') })
    }
    const total = stay + transport + originCost
    const stayPerPerson = byKey.stay ? byKey.stay.amount : 0
    const people = plan.people || 2
    /* CO₂ đi lại / người (hệ số CO2_FACTORS trong components.js); co2Partial: có chặng chưa tính phần tàu ra đảo */
    const moves = [...legs, outbound, inbound].filter(Boolean)
    return {
        dests, legs, days, stay, stopCosts, breakdown, total, origin, outbound, inbound, people,
        co2: moves.reduce((sum, l) => sum + l.co2, 0),
        co2Partial: moves.some(l => l.co2Partial),
        trainKm: moves.filter(l => l.mode === 'train').reduce((sum, l) => sum + l.km, 0),
        km: km + (outbound ? outbound.km : 0) + (inbound ? inbound.km : 0),
        transport: transport + originCost,
        groupTotal: groupCost(total, stayPerPerson, people),
    }
}

/* Tuyến ngắn nhất (giữ điểm xuất phát): láng giềng gần nhất rồi cải thiện bằng 2-opt */
function optimizeStops(stops) {
    if (stops.length < 3) return stops
    const pts = stops.map(s => getDestination(s.id))
    const dist = (i, j) => distanceKm(pts[i], pts[j])
    const order = [0]
    const left = new Set(pts.map((_, i) => i).slice(1))
    while (left.size) {
        const last = order[order.length - 1]
        const next = [...left].reduce((best, i) => (dist(last, i) < dist(last, best) ? i : best))
        order.push(next)
        left.delete(next)
    }
    const length = o => o.slice(1).reduce((sum, p, i) => sum + dist(o[i], p), 0)
    let improved = true
    while (improved) {
        improved = false
        for (let i = 1; i < order.length - 1; i++) {
            for (let j = i + 1; j < order.length; j++) {
                const candidate = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)]
                if (length(candidate) < length(order) - 0.01) {
                    order.splice(0, order.length, ...candidate)
                    improved = true
                }
            }
        }
    }
    return order.map(i => stops[i])
}

/* Gộp lịch trình từng ngày của các điểm dừng */
/* Lịch nghỉ từng điểm dừng: ngày nhận phòng (nếu đã chọn ngày khởi hành) và số đêm */
function planStays(plan) {
    let offset = 0
    return plan.stops.map((stop, i) => {
        const last = i === plan.stops.length - 1
        const item = {
            id: stop.id,
            dayIndex: offset,
            checkin: plan.start ? addDays(plan.start, offset) : '',
            nights: last ? Math.max(1, stop.days - 1) : stop.days,
            stay: tierStay(stop.id, plan.tier),
        }
        offset += stop.days
        return item
    })
}

function planDays(plan, totals) {
    const out = []
    const stays = planStays(plan)
    plan.stops.forEach((stop, si) => {
        const d = totals.dests[si]
        const source = (ITINERARIES[d.id] || { days: [] }).days
        for (let i = 0; i < stop.days; i++) {
            out.push({
                dest: d,
                stopIndex: si,
                date: plan.start ? addDays(plan.start, stays[si].dayIndex + i) : '',
                day: source[i] || null,
                dayOfStop: i,
                checkin: i === 0 ? stays[si] : null,
                arrival: i === 0 && si > 0 ? { from: totals.dests[si - 1], leg: totals.legs[si - 1] }
                    : i === 0 && si === 0 && totals.outbound ? { from: totals.origin, leg: totals.outbound } : null,
                departure: i === stop.days - 1 && si === plan.stops.length - 1,
            })
        }
    })
    return out
}

/*---------- URL chia sẻ ----------*/
function planToQuery(plan) {
    const params = new URLSearchParams()
    params.set('p', plan.stops.map(s => `${s.id}.${s.days}`).join(','))
    if (plan.start) params.set('d', plan.start)
    else if (plan.month) params.set('m', plan.month)
    if (plan.tier === 'comfort') params.set('b', 'c')
    if (plan.origin) params.set('o', plan.origin)
    if (plan.people && plan.people !== 2) params.set('n', plan.people)
    if (plan.style) params.set('s', plan.style)
    /* Phương tiện tự chọn từng chặng: t=ha-noi.da-nang.t,hue.hoi-an.r */
    const modes = Object.entries(plan.modes || {}).filter(([, m]) => MODES.includes(m))
    if (modes.length) params.set('t', modes.map(([key, m]) => `${key.replace('>', '.')}.${m[0]}`).join(','))
    return `?${params.toString().replace(/%2C/g, ',')}`
}

function planFromQuery(search) {
    const params = new URLSearchParams(search)
    if (!params.get('p')) return null
    const stops = []
    params.get('p').split(',').forEach(part => {
        const [id, n] = part.split('.')
        if (getDestination(id) && !stops.some(s => s.id === id) && stops.length < PLAN_MAX_STOPS) {
            stops.push({ id, days: Math.min(PLAN_MAX_DAYS, Math.max(1, parseInt(n, 10) || 2)) })
        }
    })
    const start = /^\d{4}-\d{2}-\d{2}$/.test(params.get('d') || '') ? params.get('d') : ''
    const month = start ? Number(start.slice(5, 7)) : parseInt(params.get('m'), 10)
    const people = parseInt(params.get('n'), 10)
    const modes = {}
    ;(params.get('t') || '').split(',').forEach(part => {
        const [a, b, m] = part.split('.')
        const mode = MODES.find(x => x[0] === m)
        if (getDestination(a) && getDestination(b) && mode) modes[`${a}>${b}`] = mode
    })
    return {
        stops, start, month: month >= 1 && month <= 12 ? month : 0, tier: params.get('b') === 'c' ? 'comfort' : 'saving', booked: {},
        origin: ORIGIN_IDS.includes(params.get('o')) ? params.get('o') : '',
        people: people >= 1 && people <= PEOPLE_MAX ? people : 2,
        style: TRAVEL_STYLES[params.get('s')] ? params.get('s') : '',
        modes,
    }
}

/*---------- Giao diện ----------*/
const legMode = leg => modeLabel(leg)

/* Một chặng trong danh sách điểm dừng: chọn phương tiện (giá / người, ghi chú ga – cảng) */
/* Cách đi ít CO₂ nhất của chặng: chỉ khi có ≥ 2 cách và cách thấp nhất tính đủ (không có đoạn tàu thủy) */
function lowestCo2Option(options) {
    const sorted = options.filter(o => o.co2 != null).sort((a, b) => a.co2 - b.co2)
    return sorted.length > 1 && !sorted[0].co2Partial ? sorted[0] : null
}

const signed = (n, text) => `${n < 0 ? '−' : '+'}${text}`
/* "So với máy bay: −120 kg CO₂e · −670.000đ · +14 giờ 40 phút" – có cả thời gian để người dùng tự cân nhắc */
function legDiffHtml(leg) {
    const d = planner.legDiff
    if (!d || d.key !== leg.key || d.from === leg.mode) return ''
    const prev = leg.options.find(o => o.mode === d.from)
    if (!prev) return ''
    const kg = Math.round(leg.co2 - prev.co2)
    const parts = [
        !leg.co2Partial && !prev.co2Partial && kg ? signed(kg, `${Math.abs(kg).toLocaleString(LANG === 'vi' ? 'vi-VN' : 'en-US')} kg CO₂e`) : '',
        leg.cost !== prev.cost ? signed(leg.cost - prev.cost, formatVnd(Math.abs(leg.cost - prev.cost))) : '',
        leg.hours !== prev.hours ? signed(leg.hours - prev.hours, formatHours(Math.abs(leg.hours - prev.hours))) : '',
    ].filter(Boolean)
    if (!parts.length) return ''
    return `<p class="leg__diff${d.fresh ? ' leg__diff--fresh' : ''}"><i class="${MODE_ICONS[leg.mode]}" aria-hidden="true"></i> ${t('So với {mode}', { mode: MAP_MODE_NAMES()[d.from].toLocaleLowerCase(LANG) })}: ${parts.join(' · ')}</p>`
}

function legItem(leg, title = '') {
    const options = MODES.map(m => leg.options.find(o => o.mode === m)).filter(Boolean)
    const best = lowestCo2Option(options)
    const note = modeNote(leg)
    /* Thanh ngang so sánh CO₂ các cách đi của cùng chặng (dài nhất = 100%) – chỉ khi có ≥ 2 cách */
    const maxCo2 = Math.max(...options.map(o => o.co2 || 0))
    const co2Bar = o => (options.length > 1 && maxCo2 > 0
        ? `<span class="leg__co2-bar${o === best ? ' leg__co2-bar--best' : ''}${o.co2Partial ? ' leg__co2-bar--partial' : ''}" aria-hidden="true"><span style="--w:${Math.max(3, Math.round((o.co2 / maxCo2) * 100))}%"></span></span>` : '')
    return `
        <li class="leg" aria-label="${title || t('Di chuyển')}">
            ${title ? `<span class="leg__title">${title}</span>` : ''}
            <div class="leg__modes" role="group" aria-label="${t('Chọn phương tiện')}">
                ${options.map(o => `
                    <button type="button" class="leg__mode${o.mode === leg.mode ? ' leg__mode--active' : ''}" data-action="leg-mode" data-leg="${leg.key}" data-mode="${o.mode}" aria-pressed="${o.mode === leg.mode}"${options.length < 2 ? ' disabled' : ''}>
                        <i class="${MODE_ICONS[o.mode]}"></i>
                        <span>${modeLabel(o)}</span>
                        <small>${formatVnd(o.cost)}${o.mode === leg.recommended && options.length > 1 ? ` · ${t('gợi ý')}` : ''}</small>
                        <small class="leg__co2${o === best ? ' leg__co2--best' : ''}">${o === best ? '<i class="ri-leaf-line" aria-hidden="true"></i> ' : ''}${o.co2Partial ? t('{co2} + đoạn tàu biển', { co2: co2Text(o.co2) }) : co2Text(o.co2)}</small>
                        ${co2Bar(o)}
                        ${o === best ? `<small class="leg__best">${t('ít CO₂ nhất')}</small>` : ''}
                    </button>
                `).join('')}
            </div>
            ${legDiffHtml(leg)}
            <span class="leg__meta">~${leg.km} km${note ? ` · ${note}` : ''}</span>
        </li>
    `
}

function destinationOptions(plan) {
    return Object.keys(REGIONS).map(region => `
        <optgroup label="${REGIONS[region]}">
            ${DESTINATIONS.filter(d => d.region === region).map(d => `
                <option value="${d.id}"${plan.stops.some(s => s.id === d.id) ? ' disabled' : ''}>${d.name}</option>
            `).join('')}
        </optgroup>
    `).join('')
}

function renderControls(plan) {
    const favs = Favorites.all().filter(id => getDestination(id) && !plan.stops.some(s => s.id === id))
    return `
        <form class="planner__add" id="planner-add">
            <label class="planner__label" for="planner-select">${t('Thêm điểm đến')}</label>
            <div class="planner__add-row">
                <select id="planner-select" class="planner__select">
                    <option value="">${t('– Chọn điểm đến –')}</option>
                    ${destinationOptions(plan)}
                </select>
                <button type="submit" class="button planner__add-btn"><i class="ri-add-line"></i> ${t('Thêm')}</button>
            </div>
        </form>
        <div class="planner__actions">
            <button type="button" class="chip" data-action="favorites"${favs.length ? '' : ' disabled'}>
                <i class="ri-heart-3-fill"></i> ${t('Thêm từ yêu thích')} <span class="chip__count">${favs.length}</span>
            </button>
            <button type="button" class="chip" data-action="optimize"${plan.stops.length > 2 ? '' : ' disabled'}>
                <i class="ri-route-line"></i> ${t('Sắp xếp tuyến ngắn nhất')}
            </button>
            <button type="button" class="chip" data-action="clear"${plan.stops.length ? '' : ' disabled'}>
                <i class="ri-delete-bin-line"></i> ${t('Xóa tất cả')}
            </button>
        </div>
    `
}

/*
 * Bước 1 khi kế hoạch trống: "Bạn có mấy ngày?" – chọn khoảng ngày thì chỉ còn gợi ý vừa số ngày đó.
 * Chuyến ngắn (≤ 5 ngày): một điểm đẹp tháng này (theo bestMonths), bấm là có lịch luôn; dài hơn: các hành trình gợi ý.
 */
const DAY_RANGES = [['2-3', 2, 3], ['4-5', 4, 5], ['6-8', 6, 8], ['9+', 9, 99]]
const routeDays = r => r.stops.reduce((s, [, n]) => s + n, 0)

/*
 * Thư viện lịch trình mẫu = hành trình gợi ý (SUGGESTED_ROUTES, giữ nguyên thứ tự – data-route là chỉ số)
 * + các tour nhiều điểm đến của site (window.TOUR_ROUTES, build.js chèn vào trang). Không thêm lịch trình bịa.
 * Miền: miền chiếm quá nửa số điểm; không có thì "Nhiều miền". Đi tàu được: chặng nào cũng có tàu hỏa.
 */
let itineraryLibrary = null
function itineraryLibrary_() {
    if (itineraryLibrary) return itineraryLibrary
    const routes = [
        ...SUGGESTED_ROUTES.map(r => ({ title: t(r.title), icon: r.icon, stops: r.stops })),
        ...(window.TOUR_ROUTES || []).filter(r => r.stops.every(([id]) => getDestination(id)))
            .map(r => ({ title: r.name, icon: 'ri-suitcase-3-line', stops: r.stops, tour: r.id })),
    ]
    itineraryLibrary = routes.map(r => {
        const dests = r.stops.map(([id]) => getDestination(id))
        const counts = {}
        dests.forEach(d => { counts[d.region] = (counts[d.region] || 0) + 1 })
        const [top, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
        let train = false
        try {
            train = dests.slice(1).every((d, i) => transportOptions(dests[i], d).options.some(o => o.mode === 'train'))
        } catch { /* thiếu dữ liệu chặng: coi như không đi tàu */ }
        return { ...r, region: n * 2 > dests.length ? top : 'multi', train, days: routeDays(r) }
    })
    return itineraryLibrary
}
const ROUTE_REGIONS = () => [['bac', REGIONS.bac], ['trung', REGIONS.trung], ['nam', REGIONS.nam], ['multi', t('Nhiều miền')]]
function quickPicks(max) {
    const month = new Date(Date.now() + 7 * 36e5).getUTCMonth() + 1
    return DESTINATIONS.filter(d => (d.bestMonths || []).includes(month))
        .sort((a, b) => b.rating - a.rating).slice(0, 6)
        .map(d => ({ d, days: Math.min(PLAN_MAX_DAYS, max) }))
}
function renderDayPicker() {
    const pick = DAY_RANGES.find(r => r[0] === planner.wantDays)
    const routes = itineraryLibrary_().map((r, i) => ({ r, i })).filter(({ r }) => (!pick || (r.days >= pick[1] && r.days <= pick[2]))
        && (!planner.wantRegion || r.region === planner.wantRegion) && (!planner.wantTrain || r.train))
    const regionLabel = Object.fromEntries(ROUTE_REGIONS())
    const singles = pick && pick[2] <= 5 ? quickPicks(pick[2]) : []
    return `
                <div class="planner__ask">
                    <span class="planner__label" id="planner-ask-label">${t('Bạn có mấy ngày?')}</span>
                    <div class="chip-row" role="group" aria-labelledby="planner-ask-label">
                        ${DAY_RANGES.map(([id]) => `<button type="button" class="chip${planner.wantDays === id ? ' chip--active' : ''}" data-action="want-days" data-days="${id}" aria-pressed="${planner.wantDays === id}">${t('{n} ngày', { n: id.replace('-', '–') })}</button>`).join('')}
                    </div>
                    <div class="chip-row planner__lib-filters" role="group" aria-label="${t('Lọc lịch trình mẫu')}">
                        ${ROUTE_REGIONS().map(([id, label]) => `<button type="button" class="chip${planner.wantRegion === id ? ' chip--active' : ''}" data-action="want-region" data-region="${id}" aria-pressed="${planner.wantRegion === id}">${label}</button>`).join('')}
                        <button type="button" class="chip chip--eco${planner.wantTrain ? ' chip--active' : ''}" data-action="want-train" aria-pressed="${Boolean(planner.wantTrain)}"><i class="ri-train-line" aria-hidden="true"></i> ${t('Đi tàu được')}</button>
                    </div>
                </div>
                ${singles.length ? `
                <p class="planner__ask-hint">${t('Đẹp nhất tháng này – bấm để có lịch {n} ngày ngay:', { n: singles[0].days })}</p>
                <div class="planner__routes planner__routes--quick">
                    ${singles.map(({ d, days }) => `
                        <button type="button" class="planner__route" data-action="quick-dest" data-id="${d.id}" data-days="${days}">
                            <i class="ri-map-pin-2-line"></i>
                            <strong>${d.name}</strong>
                            <small>${d.province} · ${REGIONS[d.region]}</small>
                            <span>${t('{n} ngày', { n: days })}</span>
                        </button>
                    `).join('')}
                </div>` : ''}
                ${routes.length ? `<p class="planner__ask-hint">${pick && singles.length ? t('Hoặc một hành trình nhiều điểm:') : t('Lịch trình mẫu ({n}) – bấm là có sẵn trong kế hoạch:', { n: routes.length })}</p>
                <div class="planner__routes">
                    ${routes.map(({ r, i }) => `
                        <button type="button" class="planner__route" data-action="route" data-route="${i}">
                            <i class="${r.icon}"></i>
                            <strong>${r.title}</strong>
                            <small>${r.stops.map(([id]) => getDestination(id).name).join(' → ')}</small>
                            <span class="planner__route-meta">${t('{n} ngày', { n: r.days })} · ${regionLabel[r.region]}${r.train ? ` · <i class="ri-train-line" aria-hidden="true"></i><span class="visually-hidden">${t('Đi tàu được')}</span>` : ''}${r.tour ? ` · ${t('Tour')}` : ''}</span>
                        </button>
                    `).join('')}
                </div>` : (pick || planner.wantRegion || planner.wantTrain) && !singles.length ? `<p class="planner__ask-hint">${t('Chưa có lịch trình mẫu khớp – bỏ bớt điều kiện hoặc thêm điểm đến ở trên.')}</p>` : ''}`
}

function renderStops(plan, totals) {
    if (!plan.stops.length) {
        return `
            <div class="planner__empty">
                <i class="ri-map-2-line"></i>
                <p>${t('Chưa có điểm đến nào. Thêm điểm đến ở trên hoặc bắt đầu từ một hành trình gợi ý:')}</p>
                ${renderDayPicker()}
            </div>
        `
    }

    return `
        <div class="print-only print-header">
            <strong>Việt Travel – ${t('Kế hoạch chuyến đi')}</strong>
            <p>${planRoute(plan)}</p>
            <p>${t('{n} ngày', { n: totals.days })} · ${t('{n} điểm đến', { n: plan.stops.length })} · ~${totals.km} km · ${t('Chi phí ước tính / người')}: ${formatVnd(totals.total)} (${plan.tier === 'comfort' ? t('Thoải mái') : t('Tiết kiệm')})${plan.month ? ` · ${t('Tháng khởi hành')}: ${t('Tháng {m}', { m: monthLabel(plan.month) })}` : ''}</p>
            <p class="print-url"></p>
        </div>
        <ol class="planner__stops">
            ${totals.outbound ? legItem(totals.outbound, t('Đi từ {name}', { name: totals.origin.name })) : ''}
            ${plan.stops.map((stop, i) => {
                const d = totals.dests[i]
                const offSeason = plan.month && !d.bestMonths.includes(plan.month)
                const leg = totals.legs[i]
                return `
                    <li class="stop${planner.flash && planner.flash.has(stop.id) ? ' stop--enter' : ''}" data-index="${i}">
                        <span class="stop__number">${i + 1}</span>
                        <img data-wiki="${wikiAttr(heroCandidates(d))}" data-width="500" data-sizes="96px" alt="" class="stop__img">
                        <div class="stop__info">
                            <a href="${destinationUrl(d.id)}" class="stop__name">${d.name}</a>
                            <span class="stop__meta">${d.province} · ${formatVnd(totals.stopCosts[i].total)}</span>
                            ${offSeason ? `<span class="stop__warn"><i class="ri-error-warning-line"></i> ${t('Tháng {m} không phải mùa đẹp nhất', { m: monthLabel(plan.month) })}</span>` : ''}
                            ${plan.style && TRAVEL_STYLES[plan.style].caution.includes(d.id) ? `<span class="stop__warn"><i class="ri-alert-line"></i> ${t('Nhiều đường đèo, leo dốc hoặc đi tàu xa – cân nhắc với {style}', { style: pickLang(TRAVEL_STYLES[plan.style].label).toLowerCase() })}</span>` : ''}
                        </div>
                        <div class="stop__days" role="group" aria-label="${t('Số ngày tại {name}', { name: d.name })}">
                            <button type="button" data-action="days" data-delta="-1" aria-label="${t('Bớt một ngày')}"${stop.days <= 1 ? ' disabled' : ''}><i class="ri-subtract-line"></i></button>
                            <span>${t('{n} ngày', { n: stop.days })}</span>
                            <button type="button" data-action="days" data-delta="1" aria-label="${t('Thêm một ngày')}"${stop.days >= PLAN_MAX_DAYS ? ' disabled' : ''}><i class="ri-add-line"></i></button>
                        </div>
                        <div class="stop__tools">
                            ${plan.stops.length > 1 ? `<span class="stop__drag" data-drag title="${t('Kéo để đổi thứ tự')}" aria-hidden="true"><i class="ri-drag-move-2-line"></i></span>` : ''}
                            <button type="button" data-action="move" data-delta="-1" aria-label="${t('Lên trên')}"${i === 0 ? ' disabled' : ''}><i class="ri-arrow-up-line"></i></button>
                            <button type="button" data-action="move" data-delta="1" aria-label="${t('Xuống dưới')}"${i === plan.stops.length - 1 ? ' disabled' : ''}><i class="ri-arrow-down-line"></i></button>
                            <button type="button" data-action="remove" aria-label="${t('Xóa {name}', { name: d.name })}"><i class="ri-close-line"></i></button>
                        </div>
                    </li>
                    ${leg ? legItem(leg) : ''}
                `
            }).join('')}
            ${totals.inbound ? legItem(totals.inbound, t('Về {name}', { name: totals.origin.name })) : ''}
        </ol>
    `
}

/* Tinh chỉnh (ngày đi, nơi xuất phát, số người, phong cách, mức chi) gập lại khi chưa có điểm nào – không bắt chọn trước khi thấy lịch */
function renderSettings(plan) {
    const open = planner.refineOpen != null ? planner.refineOpen : plan.stops.length > 0
    return `
        <details class="planner__refine" id="planner-refine"${open ? ' open' : ''}>
        <summary class="planner__refine-sum"><i class="ri-equalizer-line" aria-hidden="true"></i> ${t('Tinh chỉnh')} <small>${t('ngày đi, số người, phong cách, mức chi')}</small></summary>
        <div class="planner__setting">
            <label class="planner__label" for="planner-start">${t('Ngày khởi hành')}</label>
            <input type="date" id="planner-start" class="planner__select" value="${plan.start || ''}">
            <small class="planner__hint">${t('Chọn ngày để link đặt phòng, vé tự điền sẵn ngày.')}</small>
        </div>
        <div class="planner__setting"${plan.start ? ' hidden' : ''}>
            <label class="planner__label" for="planner-month">${t('Tháng khởi hành')}</label>
            <select id="planner-month" class="planner__select">
                <option value="0">${t('Chưa chọn')}</option>
                ${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}"${plan.month === i + 1 ? ' selected' : ''}>${t('Tháng {m}', { m: monthLabel(i + 1) })}</option>`).join('')}
            </select>
        </div>
        <div class="planner__setting planner__setting--row">
            <div>
                <label class="planner__label" for="planner-origin">${t('Xuất phát từ')}</label>
                <select id="planner-origin" class="planner__select">
                    <option value="">${t('Không tính chặng đi/về')}</option>
                    ${ORIGIN_IDS.map(id => `<option value="${id}"${plan.origin === id ? ' selected' : ''}>${getDestination(id).name}</option>`).join('')}
                </select>
            </div>
            <div>
                <label class="planner__label" for="planner-people">${t('Số người')}</label>
                <input type="number" id="planner-people" class="planner__select" min="1" max="${PEOPLE_MAX}" value="${plan.people || 2}">
            </div>
        </div>
        <div class="planner__setting">
            <span class="planner__label" id="planner-style-label">${t('Phong cách chuyến đi')}</span>
            <div class="chip-row planner__styles" role="group" aria-labelledby="planner-style-label">
                ${Object.entries(TRAVEL_STYLES).map(([id, st]) => `
                    <button type="button" class="chip${plan.style === id ? ' chip--active' : ''}" data-action="style" data-style="${id}" aria-pressed="${plan.style === id}">
                        <i class="${st.icon}"></i> ${pickLang(st.label)}
                    </button>
                `).join('')}
            </div>
        </div>
        <div class="planner__setting">
            <span class="planner__label" id="planner-tier-label">${t('Mức chi tiêu')}</span>
            <div class="view-toggle" role="group" aria-labelledby="planner-tier-label">
                ${['saving', 'comfort'].map(tier => `
                    <button type="button" class="view-toggle__btn${plan.tier === tier ? ' view-toggle__btn--active' : ''}" data-action="tier" data-tier="${tier}" aria-pressed="${plan.tier === tier}">
                        ${tier === 'saving' ? t('Tiết kiệm') : t('Thoải mái')}
                    </button>
                `).join('')}
            </div>
        </div>
        </details>
    `
}

function renderSummary(plan, totals) {
    if (!plan.stops.length) return ''
    return `
        <div class="planner__stats">
            <div class="planner__stat"><i class="ri-calendar-2-line"></i><strong>${totals.days}</strong><span>${t('ngày')}</span></div>
            <div class="planner__stat"><i class="ri-map-pin-2-line"></i><strong>${plan.stops.length}</strong><span>${t('điểm đến')}</span></div>
            <div class="planner__stat"><i class="ri-road-map-line"></i><strong>~${totals.km.toLocaleString(LANG === 'vi' ? 'vi-VN' : 'en-US')}</strong><span>km</span></div>
        </div>
        <div class="planner__cost">
            <span>${t('Chi phí ước tính / người')}</span>
            <strong>${formatVnd(totals.total)}</strong>
            <small>${plan.tier === 'comfort' ? t('Khách sạn 3–4 sao, nhà hàng, Grab') : t('Homestay, ăn quán địa phương, xe máy')}</small>
            <p class="planner__group" id="planner-group"><i class="ri-group-line"></i> ${t('Cả nhóm {n} người: {total}', { n: totals.people, total: formatVnd(totals.groupTotal) })}${totals.people === 1 ? ` · ${t('ở một mình trả trọn giá phòng')}` : totals.people % 2 ? ` · ${t('lẻ người nên tính thêm 1 phòng')}` : ''}</p>
        </div>
        ${co2Card(plan, totals)}
        ${plan.style ? `
            <details class="cost-details style-tips" open>
                <summary><i class="${TRAVEL_STYLES[plan.style].icon}"></i> ${t('Gợi ý cho {style}', { style: pickLang(TRAVEL_STYLES[plan.style].label).toLowerCase() })}</summary>
                <ul class="style-tips__list">${TRAVEL_STYLES[plan.style].tips.map(tip => `<li>${pickLang(tip)}</li>`).join('')}</ul>
            </details>
        ` : ''}
        <details class="cost-details"${planner.costOpen ? ' open' : ''}>
            <summary>${t('Xem chi tiết chi phí')}</summary>
            <ul class="cost-list">
                ${totals.breakdown.map(item => `
                    <li class="cost-item">
                        <span class="cost-item__icon"><i class="${item.icon}"></i></span>
                        <div class="cost-item__text">
                            <strong>${item.label}</strong>
                            <small>${item.count} ${item.unit}</small>
                        </div>
                        <div class="cost-item__amount"><strong>${formatVnd(item.amount)}</strong></div>
                    </li>
                `).join('')}
            </ul>
        </details>
        <p class="budget__note">${totals.origin ? t('Đã gồm chặng đi và về {name}. Giá tham khảo, thay đổi theo mùa.', { name: totals.origin.name }) : t('Chưa gồm vé tới điểm đầu tiên và về từ điểm cuối. Giá tham khảo, thay đổi theo mùa.')}</p>
        <div class="planner__share">
            <button type="button" class="button button--flex" data-action="share"><i class="ri-share-line"></i> ${t('Chia sẻ kế hoạch')}</button>
            <button type="button" class="button button--flex button--ghost" data-action="copy-text"><i class="ri-file-copy-line"></i> ${t('Sao chép dạng chữ')}</button>
            <button type="button" class="button button--flex button--ghost" data-action="print"><i class="ri-printer-line"></i> ${t('In / lưu PDF')}</button>
        </div>
        <div class="planner__share planner__export">
            <button type="button" class="button button--flex button--ghost" data-action="ics"><i class="ri-calendar-2-line"></i> ${t('Thêm vào lịch (.ics)')}</button>
            ${totals.dests.length > 1 ? `<a href="${tripRouteUrl(totals.dests)}" target="_blank" rel="noopener" class="button button--flex button--ghost"><i class="ri-route-line"></i> ${t('Cả tuyến trên Google Maps')}</a>` : ''}
            ${offlineSupported() ? `<button type="button" class="button button--flex button--ghost" data-action="offline"><i class="ri-download-cloud-2-line"></i> ${t('Tải về dùng offline')}</button>` : ''}
        </div>
        ${offlineStatusHtml(plan)}
        ${plan.start ? '' : `<p class="budget__note">${t('Chọn ngày khởi hành để thêm lịch trình vào lịch và xem dự báo thời tiết từng ngày.')}</p>`}
    `
}

/* Đã lưu offline chưa (và có đúng tuyến hiện tại không) */
function offlineStatusHtml(plan) {
    const info = offlineSupported() ? offlineInfo() : null
    if (!info) return ''
    const same = info.route === plan.stops.map(s => s.id).join(',')
    const when = new Date(info.time)
    const stamp = `${formatDate(`${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`)} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`
    return `<p class="offline-status${same ? '' : ' offline-status--stale'}" id="offline-status"><i class="${same ? 'ri-checkbox-circle-line' : 'ri-error-warning-line'}"></i> ${same
        ? t('Đã lưu offline {n} tệp lúc {time}', { n: info.count, time: stamp })
        : t('Bản offline đã lưu là của tuyến cũ – bấm tải lại để cập nhật.')}</p>`
}

async function downloadOffline(plan, btn) {
    const totals = planTotals(plan)
    const pages = [location.href, ...totals.dests.map(d => destinationUrl(d.id)),
        ...(window.PLAN_DATA ? totals.dests.map(d => new URL(destDataUrl(d.id), location.href).href) : [])]
    btn.disabled = true
    const label = btn.innerHTML
    try {
        const result = await saveTripOffline(plan, pages, (done, total) => {
            btn.innerHTML = `<i class="ri-loader-4-line"></i> ${t('Đang lưu {done}/{total}', { done, total })}`
        })
        showToast(result.failed
            ? t('Đã lưu {n} tệp để dùng offline ({failed} tệp lỗi)', { n: result.saved, failed: result.failed })
            : t('Đã lưu {n} tệp – mở lại trang này khi mất mạng vẫn xem được', { n: result.saved }))
    } catch {
        showToast(t('Không lưu được bản offline trên trình duyệt này'))
    }
    btn.innerHTML = label
    btn.disabled = false
    const status = document.getElementById('offline-status')
    const html = offlineStatusHtml(plan)
    if (status) status.outerHTML = html
    else btn.closest('.planner__export').insertAdjacentHTML('afterend', html)
}

/*---------- Chế độ "Hôm nay": ngày đang đi, mốc hiện tại / kế tiếp, chỉ đường ----------*/
function renderToday(plan, totals) {
    const status = tripStatus(plan)
    if (!status) return ''
    if (status.kind === 'upcoming') {
        if (status.inDays > 60) return ''
        return `
            <div class="today today--upcoming">
                <i class="ri-suitcase-3-line today__icon"></i>
                <div>
                    <strong>${status.inDays === 1 ? t('Ngày mai khởi hành!') : t('Còn {n} ngày nữa là tới chuyến đi', { n: status.inDays })}</strong>
                    <p>${planRoute(plan)} · ${formatDate(status.trip.start)} – ${formatDate(status.trip.end)}</p>
                </div>
            </div>
        `
    }
    const days = planDays(plan, totals)
    const item = days[status.dayIndex]
    const entries = planDayTimeline(item)
    const { current, next, minutesToNext } = currentAndNext(entries)
    const hm = m => {
        if (m < 60) return t('{m} phút', { m })
        return m % 60 ? t('{h} giờ {m} phút', { h: Math.floor(m / 60), m: m % 60 }) : t('{h} giờ', { h: m / 60 })
    }
    const line = (e, cls) => {
        if (!e) return ''
        const where = entryDestination(e, item.dest.name)
        const what = e.place ? e.place.name : (e.sights && e.sights.length ? e.sights.map(x => pickLang(x.name)).join(', ') : e.text)
        return `
            <div class="today__entry today__entry--${cls}">
                <span class="today__label">${cls === 'now' ? t('Đang diễn ra') : t('Tiếp theo – còn {time}', { time: hm(minutesToNext) })}</span>
                <strong><time>${e.time}</time> ${e.title}</strong>
                <p>${what}</p>
                ${where ? `<a href="${directionsToUrl(where)}" target="_blank" rel="noopener" class="button button--flex today__go"><i class="ri-direction-line"></i> ${t('Chỉ đường')}</a>` : ''}
            </div>
        `
    }
    return `
        <section class="today" id="today" aria-live="polite">
            <div class="today__head">
                <span class="today__badge"><i class="ri-map-pin-time-line"></i> ${t('Hôm nay')}</span>
                <h2 class="today__title">${t('Ngày {n}/{total}', { n: status.dayIndex + 1, total: status.trip.days })} – ${item.dest.name}${item.day ? `: ${item.day.title}` : ''}</h2>
                <span class="day-tools__forecast" data-forecast-dest="${item.dest.id}" data-forecast-date="${item.date}"></span>
            </div>
            <div class="today__entries">
                ${line(current, 'now')}
                ${line(next, 'next')}
                ${!current && !next ? `<p>${t('Chưa có hoạt động nào cho hôm nay.')}</p>` : ''}
                ${current && !next ? `<p class="today__done"><i class="ri-moon-clear-line"></i> ${t('Đã hết các hoạt động hôm nay – nghỉ ngơi nhé!')}</p>` : ''}
            </div>
            ${nearbyLinksHtml()}
            <a href="#plan-day-${status.dayIndex + 1}" class="today__all"><i class="ri-list-check-2"></i> ${t('Xem cả lịch hôm nay')}</a>
        </section>
    `
}

/* Chi tiết một ngày trong kế hoạch dùng cho timeline, lịch và Google Calendar */
function planDayTimeline(item) {
    return dayTimeline(item.dest.id, item.dayOfStop, item.day, {
        arrival: item.arrival ? { text: `${legMode(item.arrival.leg)} · ${t('Từ {from} đến {to} (~{km} km). Nên đi sớm để kịp tham quan buổi chiều.', { from: item.arrival.from.name, to: item.dest.name, km: item.arrival.leg.km })}` } : null,
        last: item.departure,
    })
}

const planDayLabel = (item, i) => `${t('Ngày {n}', { n: i + 1 })} – ${item.dest.name}${item.day ? `: ${item.day.title}` : ''}`

function planDayToolsHtml(item, i, entries) {
    const route = item.day ? dayRouteUrl(item.dest.id, item.dayOfStop, { skipMorning: Boolean(item.arrival) }) : ''
    const gcal = item.date ? googleCalendarDayUrl({
        title: planDayLabel(item, i),
        date: item.date,
        details: `${dayDetailsText(entries)}\n\n${planShareUrl(planner.plan)}`,
        location: `${item.dest.name}, ${item.dest.province}`,
    }) : ''
    if (!route && !gcal && !item.date) return ''
    return `
        <div class="day-tools">
            ${item.date ? `<span class="day-tools__forecast" data-forecast-dest="${item.dest.id}" data-forecast-date="${item.date}"></span>` : ''}
            <span class="day-tools__links">
                ${route ? `<a href="${route}" target="_blank" rel="noopener" class="day-tools__link"><i class="ri-route-line"></i> ${t('Lộ trình trên Google Maps')}</a>` : ''}
                ${gcal ? `<a href="${gcal}" target="_blank" rel="noopener" class="day-tools__link"><i class="ri-calendar-event-line"></i> ${t('Thêm ngày này vào Google Calendar')}</a>` : ''}
            </span>
        </div>
    `
}

/* File .ics cho cả kế hoạch – cần ngày khởi hành */
function exportPlanIcs(plan) {
    if (!plan.start) {
        const input = document.getElementById('planner-start')
        input.scrollIntoView({ behavior: 'smooth', block: 'center' })
        input.focus()
        showToast(t('Chọn ngày khởi hành trước để thêm vào lịch'))
        return
    }
    const totals = planTotals(plan)
    const events = planDays(plan, totals).flatMap((item, i) => timelineToEvents(planDayTimeline(item), {
        date: item.date, destName: item.dest.name, dayLabel: planDayLabel(item, i),
    }))
    const name = t('Kế hoạch chuyến đi: {route}', { route: planRoute(plan) })
    downloadTextFile(`${safeFileName(planRoute(plan))}-${plan.start}.ics`, buildIcs({ name, events }))
    showToast(t('Đã tải file lịch – mở file để thêm vào Google Calendar, Apple Calendar hoặc Outlook'))
}

function renderDays(plan, totals) {
    if (!plan.stops.length) return ''
    const days = planDays(plan, totals)
    return `
        <h2 class="section__title">${t('Lịch trình {n} ngày', { n: days.length })}</h2>
        <ol class="plan-days">
            ${days.map((item, i) => `
                <li class="plan-day${item.arrival ? ' plan-day--travel' : ''}" id="plan-day-${i + 1}">
                    <div class="plan-day__head">
                        <span class="plan-day__number">${t('Ngày {n}', { n: i + 1 })}</span>
                        ${item.date ? `<span class="plan-day__date">${formatDate(item.date)}</span>` : ''}
                        <h3 class="plan-day__title">${item.dest.name}${item.day ? ` – ${item.day.title}` : ''}</h3>
                    </div>
                    ${(entries => `${planDayToolsHtml(item, i, entries)}${dayTimelineHtml(entries)}`)(planDayTimeline(item))}
                    ${item.checkin && item.checkin.stay ? `
                        <div class="plan-day__stay">
                            <p><i class="ri-hotel-bed-line"></i> <strong>${t('Nghỉ đêm')}:</strong> ${pickLang(item.checkin.stay.area)} · ${pickLang(STAY_TYPES[item.checkin.stay.type])} ${priceRange(item.checkin.stay.price)}/${t('đêm')} · ${t('{n} đêm', { n: item.checkin.nights })}</p>
                            <div class="book-links">${linkButtons(stayLinks(placesOf(item.dest.id).city, pickLang(item.checkin.stay.area), item.checkin.checkin, item.checkin.nights, planner.plan.people))}</div>
                        </div>
                    ` : ''}
                </li>
            `).join('')}
        </ol>
    `
}

/* Ngày (ISO) của từng điểm dừng khi đã chọn ngày khởi hành */
function stopDates(plan) {
    return planStays(plan).map((s, i) => (plan.start
        ? Array.from({ length: plan.stops[i].days }, (_, k) => addDays(plan.start, s.dayIndex + k))
        : []))
}

/* Lễ hội, nghỉ lễ, thời tiết cần lưu ý trùng ngày (hoặc tháng) đi của từng điểm dừng */
function renderNotes(plan, totals) {
    if (!plan.stops.length || (!plan.start && !plan.month)) return ''
    const dates = stopDates(plan)
    const seen = new Set()
    const notes = []
    totals.dests.forEach((d, i) => {
        eventsForTrip(d.id, { dates: dates[i], month: plan.month }).forEach(e => {
            const key = e.where === 'all' ? e.id : `${e.id}:${d.id}`
            if (seen.has(key)) return
            seen.add(key)
            notes.push({ e, destName: e.where === 'all' ? '' : d.name })
        })
    })
    if (!notes.length) return ''
    return `
        <section class="planner__block">
            <h2 class="planner__block-title"><i class="ri-alarm-warning-line"></i> ${t('Lưu ý theo ngày đi')}</h2>
            <p class="budget__note">${plan.start ? t('Lễ hội, nghỉ lễ và thời tiết trùng những ngày bạn có mặt ở từng nơi.') : t('Theo tháng khởi hành – chọn ngày cụ thể để lọc chính xác hơn.')}</p>
            <ul class="events__list">${notes.map(n => eventCardHtml(n.e, { destName: n.destName })).join('')}</ul>
        </section>
    `
}

/* Danh sách đồ gộp cho cả chuyến theo điểm đến và tháng đi */
function renderPackingBlock(plan, totals) {
    if (!plan.stops.length) return ''
    const dates = stopDates(plan)
    const months = totals.dests.map((_, i) => (dates[i].length ? Number(dates[i][0].slice(5, 7)) : plan.month || 0))
    return `
        <section class="planner__block">
            <h2 class="planner__block-title"><i class="ri-luggage-cart-line"></i> ${t('Chuẩn bị hành lý')}</h2>
            ${months.some(Boolean) ? '' : `<p class="budget__note">${t('Chọn tháng hoặc ngày khởi hành để thêm đồ theo thời tiết (áo ấm, áo mưa...).')}</p>`}
            ${packingHtml(packingList(totals.dests, months, { style: plan.style }), 'plan')}
        </section>
    `
}

/* Những thứ cần đặt trước: vé từng chặng + phòng từng điểm, có ô đánh dấu đã đặt */
function bookingItems(plan, totals) {
    const stays = planStays(plan)
    const items = []
    const originItem = (from, to, leg, date, key) => ({
        key,
        icon: MODE_ICONS[leg.mode],
        title: `${from.name} → ${to.name}`,
        detail: `${legMode(leg)}${date ? ` · ${formatDate(date)}` : ''}`,
        links: transportLinks(from, to, leg.mode, date),
    })
    if (totals.outbound) items.push(originItem(totals.origin, totals.dests[0], totals.outbound, plan.start, `go:${totals.origin.id}>${totals.dests[0].id}`))
    stays.forEach((s, i) => {
        const d = totals.dests[i]
        if (i > 0) {
            const leg = totals.legs[i - 1]
            const from = totals.dests[i - 1]
            items.push({
                key: `leg:${from.id}>${d.id}`,
                icon: MODE_ICONS[leg.mode],
                title: `${from.name} → ${d.name}`,
                detail: `${legMode(leg)}${s.checkin ? ` · ${formatDate(s.checkin)}` : ''}`,
                links: transportLinks(from, d, leg.mode, s.checkin),
            })
        }
        const places = placesOf(d.id)
        if (places && s.stay) {
            items.push({
                key: `stay:${d.id}`,
                icon: 'ri-hotel-bed-line',
                title: t('Phòng tại {name}', { name: d.name }),
                detail: `${pickLang(s.stay.area)} · ${t('{n} đêm', { n: s.nights })}${(plan.people || 2) > 2 ? ` · ${t('{rooms} phòng cho {n} người', { rooms: Math.ceil(plan.people / 2), n: plan.people })}` : ''}${s.checkin ? ` · ${formatDate(s.checkin)} → ${formatDate(addDays(s.checkin, s.nights))}` : ''}`,
                links: stayLinks(places.city, pickLang(s.stay.area), s.checkin, s.nights, plan.people),
            })
        }
    })
    if (totals.inbound) {
        const last = totals.dests[totals.dests.length - 1]
        const end = plan.start ? addDays(plan.start, totals.days - 1) : ''
        items.push(originItem(last, totals.origin, totals.inbound, end, `back:${last.id}>${totals.origin.id}`))
    }
    return items
}

function renderBookings(plan, totals) {
    if (!plan.stops.length) return ''
    const items = bookingItems(plan, totals)
    const booked = plan.booked || {}
    const done = items.filter(item => booked[item.key]).length
    return `
        <div class="bookings__head">
            <h2 class="bookings__title"><i class="ri-checkbox-multiple-line"></i> ${t('Cần đặt trước')}</h2>
            <span class="bookings__progress">${t('Đã đặt {done}/{total}', { done, total: items.length })}</span>
        </div>
        ${plan.start ? '' : `<p class="bookings__hint"><i class="ri-calendar-event-line"></i> ${t('Chọn ngày khởi hành để các link đặt phòng, vé tự điền ngày tương ứng.')}</p>`}
        <ul class="bookings__list">
            ${items.map(item => `
                <li class="booking${booked[item.key] ? ' booking--done' : ''}">
                    <label class="booking__check">
                        <input type="checkbox" data-booking="${item.key}"${booked[item.key] ? ' checked' : ''}>
                        <span class="booking__icon"><i class="${item.icon}"></i></span>
                        <span class="booking__text"><strong>${item.title}</strong><small>${item.detail}</small></span>
                    </label>
                    <div class="book-links">${linkButtons(item.links)}</div>
                </li>
            `).join('')}
        </ul>
        <p class="budget__note">${t('Các link mở trang tìm kiếm của Booking.com, Airbnb, Google Flights, Vexere, Đường sắt Việt Nam – bạn so sánh giá và đặt trực tiếp trên đó.')}</p>
        ${affiliateNote()}
    `
}

/*---------- Bản đồ tuyến ----------*/
/*---------- Bản đồ lộ trình ----------*/
/* Nét vẽ theo phương tiện: máy bay = đường cong chấm, tàu hỏa = gạch, xe = liền, tàu ra đảo = gạch ngắn */
const MAP_LEG_STYLE = {
    flight: { color: '#2563eb', weight: 3, dashArray: '2 8' },
    train: { color: '#15803d', weight: 4, dashArray: '12 6' },
    road: { color: '#d9771f', weight: 4 },
    boat: { color: '#0e7490', weight: 4, dashArray: '5 6' },
}
const MAP_MODE_NAMES = () => ({ flight: t('Máy bay'), train: t('Tàu hỏa'), road: t('Xe khách / ô tô'), boat: t('Tàu cao tốc') })

/* Đường bay vẽ thành cung (đường cong bậc hai) để phân biệt với đường bộ */
function arcPoints([x1, y1], [x2, y2], n = 24) {
    const cx = (x1 + x2) / 2 - (y2 - y1) * 0.18
    const cy = (y1 + y2) / 2 + (x2 - x1) * 0.18
    return Array.from({ length: n + 1 }, (_, i) => {
        const k = i / n
        return [(1 - k) ** 2 * x1 + 2 * (1 - k) * k * cx + k * k * x2, (1 - k) ** 2 * y1 + 2 * (1 - k) * k * cy + k * k * y2]
    })
}

/* Các đoạn vẽ của một chặng; ra đảo bằng tàu = (xe tới cảng) + tàu từ cảng ra đảo */
function legSegments(a, b, leg) {
    const A = [a.lat, a.lng]
    const B = [b.lat, b.lng]
    if (leg.mode === 'flight') return [{ mode: 'flight', points: arcPoints(A, B) }]
    if (leg.mode === 'boat' && leg.port) {
        const port = [leg.port.lat, leg.port.lng]
        const [mainland, island] = leg.port.dest === b.id ? [A, B] : [B, A]
        return [...(leg.direct ? [] : [{ mode: 'road', points: [mainland, port] }]), { mode: 'boat', points: [port, island] }]
    }
    return [{ mode: leg.mode, points: [A, B] }]
}

async function updatePlannerMap(plan, totals) {
    const el = document.getElementById('planner-map')
    if (!el) return
    el.hidden = !plan.stops.length
    const oldLegend = document.getElementById('planner-map-legend')
    if (oldLegend && !plan.stops.length) oldLegend.hidden = true
    if (!plan.stops.length) return
    if (!(await loadLeaflet())) return showMapUnavailable(el)

    if (!planner.map) planner.map = createMap(el)
    if (planner.layer) planner.layer.remove()

    const points = totals.dests.map(d => [d.lat, d.lng])
    const legs = [
        ...(totals.outbound ? [[totals.origin, totals.dests[0], totals.outbound, true]] : []),
        ...totals.legs.map((leg, i) => [totals.dests[i], totals.dests[i + 1], leg, false]),
        ...(totals.inbound ? [[totals.dests[totals.dests.length - 1], totals.origin, totals.inbound, true]] : []),
    ]
    const segments = legs.flatMap(([a, b, leg, outer]) => legSegments(a, b, leg).map(seg => ({ ...seg, a, b, leg, outer })))
    planner.layer = L.layerGroup([
        ...segments.map(seg => L.polyline(seg.points, { ...MAP_LEG_STYLE[seg.mode], opacity: seg.outer ? 0.55 : 0.9 })
            .bindTooltip(`${seg.a.name} → ${seg.b.name}: ${modeLabel(seg.leg)}`, { sticky: true })),
        ...(totals.origin && legs.some(l => l[3]) ? [L.marker([totals.origin.lat, totals.origin.lng], {
            title: totals.origin.name,
            icon: L.divIcon({ className: 'map-pin map-pin--origin', html: '<i class="ri-home-4-line"></i>', iconSize: [28, 28], iconAnchor: [14, 14] }),
        }).bindTooltip(`${t('Điểm xuất phát')}: ${totals.origin.name}`)] : []),
        ...totals.dests.map((d, i) => bindDestinationPopup(L.marker([d.lat, d.lng], {
            title: d.name,
            icon: L.divIcon({ className: `map-pin map-pin--${d.region} map-pin--numbered`, html: `<span>${i + 1}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] }),
        }), d)),
    ]).addTo(planner.map)

    /* Chú giải dưới bản đồ (không che điểm dừng): chỉ các phương tiện có trong lộ trình */
    let legend = document.getElementById('planner-map-legend')
    if (!legend) {
        legend = document.createElement('p')
        legend.id = 'planner-map-legend'
        legend.className = 'map-legend'
        el.after(legend)
    }
    const used = MODES.filter(m => segments.some(s => s.mode === m))
    legend.hidden = !used.length
    legend.innerHTML = used.map(m => {
        const s = MAP_LEG_STYLE[m]
        return `<span class="map-legend__item"><svg width="28" height="8" aria-hidden="true"><line x1="2" y1="4" x2="26" y2="4" stroke="${s.color}" stroke-width="${s.weight}" stroke-dasharray="${s.dashArray || ''}" stroke-linecap="round"/></svg>${MAP_MODE_NAMES()[m]}</span>`
    }).join('')

    planner.map.invalidateSize()
    /* Khung nhìn gồm cả điểm xuất phát và cảng tàu (nếu có) */
    const bounds = [...points, ...segments.flatMap(seg => [seg.points[0], seg.points[seg.points.length - 1]])]
    if (bounds.length === 1) planner.map.setView(bounds[0], 8)
    else planner.map.fitBounds(L.latLngBounds(bounds), { padding: [40, 40], maxZoom: 9 })
}

/*---------- Dữ liệu từng điểm đến ----------*/
/*
 * Trang đã build không nạp sẵn quán / điểm tham quan / lịch trình của mọi điểm đến (giữ gói JS nhỏ):
 * tải data/plan/<lang>/<id>.json của các điểm trong kế hoạch khi cần (window.PLAN_DATA – tools/build.js).
 * Mở planner.html chưa build thì dữ liệu đã có đủ, không tải gì.
 */
const destDataLoads = new Map()
const hasDestData = id => Boolean(PLACES[id] && SIGHTS[id] && ITINERARIES[id])
const destDataUrl = id => `${window.PLAN_DATA}${id}.json`

function loadDestData(ids) {
    const missing = [...new Set(ids)].filter(id => !hasDestData(id))
    if (!missing.length || !window.PLAN_DATA) return Promise.resolve()
    return Promise.all(missing.map(id => {
        if (!destDataLoads.has(id)) {
            destDataLoads.set(id, fetch(destDataUrl(id))
                .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
                .then(data => {
                    PLACES[id] = data.places
                    SIGHTS[id] = data.sights
                    ITINERARIES[id] = data.itinerary
                })
                .catch(err => {
                    destDataLoads.delete(id) // cho phép thử lại
                    throw err
                }))
        }
        return destDataLoads.get(id)
    }))
}

/*---------- Cập nhật ----------*/
/*---------- Thanh tóm tắt cố định (điện thoại) ----------*/
/* % quãng đường đi giữa các điểm bằng tàu hỏa */
const trainShare = totals => {
    const all = totals.km
    return all > 0 ? Math.round((totals.trainKm / all) * 100) : 0
}
const CO2_URL = () => `${SITE_ROOT}${LANG_PREFIX}cach-tinh-chi-phi/index.html#co2`

/* Các chặng đi lại theo thứ tự hành trình: đi từ nơi xuất phát → giữa các điểm → về */
const planMoves = totals => [totals.outbound, ...totals.legs, totals.inbound].filter(Boolean)
const travelHours = totals => planMoves(totals).reduce((sum, l) => sum + l.hours, 0)
/* CO₂ thấp nhất có thể: mỗi chặng lấy cách đi ít CO₂ nhất trong các cách tính đủ (chặng không có cách tính đủ giữ cách đang chọn) */
function co2Floor(totals) {
    return planMoves(totals).reduce((sum, l) => {
        const full = l.options.filter(o => o.co2 != null && !o.co2Partial)
        return sum + (full.length ? Math.min(l.co2, ...full.map(o => o.co2)) : l.co2)
    }, 0)
}
/* Đổi các chặng sang tàu bớt được bao nhiêu kg (chặng đang chọn cách tính chưa đủ thì không tính) */
const trainSaving = swap => swap.reduce((sum, l) => sum + (l.co2Partial ? 0 : l.co2 - l.options.find(o => o.mode === 'train').co2), 0)
const kgText = kg => Math.round(kg).toLocaleString(LANG === 'vi' ? 'vi-VN' : 'en-US')
const legShortName = l => `${getDestination(l.key.split('>')[0]).name} → ${getDestination(l.key.split('>')[1]).name}`

/*
 * Thẻ "CO₂ đi lại" ngay dưới chi phí: tổng / người theo phương tiện đang chọn, thanh chia theo chặng, vạch mốc
 * "ít nhất có thể" (so với chính chuyến đi này), nút đổi sang tàu nói trước số kg bớt được. Máy bay không tô đỏ.
 */
function co2Card(plan, totals) {
    const moves = planMoves(totals)
    if (!moves.length) {
        return plan.stops.length === 1 && !plan.origin
            ? `<p class="co2-card co2-card--hint"><i class="ri-leaf-line" aria-hidden="true"></i> <a href="#planner-origin">${t('Chọn nơi xuất phát để tính CO₂ đi lại')}</a></p>`
            : ''
    }
    const total = totals.co2
    const floor = co2Floor(totals)
    const swap = trainSwitchable(totals)
    const saving = trainSaving(swap)
    const scale = Math.max(total, 1)
    const enter = planner.co2Shown ? '' : ' co2-card--enter'
    const segs = moves.map(l => `<span class="co2-card__seg${l.co2Partial ? ' co2-card__seg--partial' : ''}" data-seg="${l.key}" style="--w:${((l.co2 / scale) * 100).toFixed(2)}%" title="${legShortName(l)}: ${co2Text(l.co2)}"></span>`).join('')
    const lower = total - floor >= 1
    const trainBtn = swap.length
        ? planner.trainDeclined
            ? `<button type="button" class="btn-link" data-action="all-train">${t('Đổi {n} chặng sang tàu hỏa', { n: swap.length })}</button>`
            : `<button type="button" class="button button--flex button--eco co2-card__btn" data-action="all-train"><i class="ri-train-line" aria-hidden="true"></i> ${saving >= 1 ? t('Đi tàu cả {n} chặng · −{kg} kg', { n: swap.length, kg: kgText(saving) }) : t('Đổi {n} chặng sang tàu hỏa', { n: swap.length })}</button>`
        : ''
    return `
        <div class="co2-card${enter}" id="planner-co2">
            <p class="co2-card__title"><i class="ri-leaf-line" aria-hidden="true"></i> ${t('CO₂ đi lại')} <small>· ${t('theo phương tiện đang chọn')}</small></p>
            <p class="co2-card__total"><strong data-co2-total="${total.toFixed(1)}">${co2Text(total)}</strong> <span>/ ${t('người')}</span></p>
            <span class="visually-hidden" aria-live="polite" data-co2-live>${t('CO₂ đi lại')}: ${co2Text(total)}</span>
            <div class="co2-card__bar" aria-hidden="true">
                ${segs}
                ${lower ? `<span class="co2-card__floor" style="--x:${((floor / scale) * 100).toFixed(2)}%"></span>` : ''}
            </div>
            <ul class="co2-card__legend">
                ${moves.map(l => `<li><i class="${MODE_ICONS[l.mode]}" aria-hidden="true"></i> ${legShortName(l)} <b>${kgText(l.co2)}${l.co2Partial ? '*' : ''}</b></li>`).join('')}
            </ul>
            ${lower ? `<p class="co2-card__floor-text"><span class="co2-card__floor-key" aria-hidden="true"></span> ${t('Ít nhất có thể với các phương tiện có sẵn: {co2}', { co2: co2Text(floor) })}</p>` : ''}
            ${trainBtn}
            ${renderTrainCompare()}
            <p class="co2-card__foot">${t('Tàu hỏa: {pct}% quãng đường', { pct: trainShare(totals) })}${totals.co2Partial ? ` · ${t('* chưa gồm đoạn tàu ra đảo')}` : ''} · <a href="${CO2_URL()}">${t('Cách tính')}</a></p>
        </div>`
}

/* So sánh trước / sau khi bấm "Đi tàu" – giữ tới lần thay đổi kế hoạch tiếp theo */
function renderTrainCompare() {
    const c = planner.trainCompare
    if (!c) return ''
    const row = (label, a, b) => `<tr><th scope="row">${label}</th><td>${a}</td><td>${b}</td></tr>`
    const co2 = x => (x.co2 > 0 ? co2Text(x.co2) : '—')
    return `
        <div class="train-compare" role="status">
            <p class="train-compare__title"><i class="ri-train-line"></i> ${t('Đã đổi {n} chặng sang tàu hỏa', { n: c.n })}</p>
            <table class="train-compare__table">
                <thead><tr><td></td><th scope="col">${t('Trước')}</th><th scope="col">${t('Sau')}</th></tr></thead>
                <tbody>
                    ${row(t('Chi phí ước tính / người'), formatVnd(c.before.total), formatVnd(c.after.total))}
                    ${row(t('CO₂ / người'), co2(c.before), co2(c.after))}
                    ${row(t('Thời gian di chuyển'), `~${formatHours(travelHours(c.before))}`, `~${formatHours(travelHours(c.after))}`)}
                    ${row(t('Quãng đường bằng tàu'), `${trainShare(c.before)}%`, `${trainShare(c.after)}%`)}
                </tbody>
            </table>
            <button type="button" class="btn-link" data-action="undo-train"><i class="ri-arrow-go-back-line"></i> ${t('Hoàn tác')}</button>
        </div>`
}

/* Chặng đi được bằng tàu hỏa nhưng đang chọn phương tiện khác */
const trainSwitchable = totals => [...totals.legs, totals.outbound, totals.inbound]
    .filter(leg => leg && leg.mode !== 'train' && leg.options.some(o => o.mode === 'train'))

function renderPlanBar(plan, totals) {
    if (!plan.stops.length) return ''
    /* Vừa hoàn tác đổi sang tàu thì không nhắc lại cho tới khi kế hoạch đổi */
    const swap = planner.trainDeclined ? [] : trainSwitchable(totals)
    const saving = trainSaving(swap)
    return `
        <div class="plan-bar__inner container">
            <a href="#planner-summary" class="plan-bar__sum">
                <strong>${formatVnd(totals.total)} <small>/ ${t('người')}</small></strong>
                <span>${t('{n} ngày', { n: totals.days })} · ${plan.stops.length} ${t('điểm đến')}${totals.co2 > 0 ? ` · <span class="plan-bar__co2">${co2Text(totals.co2)}</span>` : ''}</span>
            </a>
            ${swap.length ? `<button type="button" class="plan-bar__btn plan-bar__btn--eco" data-action="all-train" title="${t('Đổi {n} chặng sang tàu hỏa', { n: swap.length })}"><i class="ri-train-line"></i><span class="plan-bar__stack"><span>${t('Đi tàu')}</span>${saving >= 1 ? `<small class="plan-bar__save">−${kgText(saving)} kg</small>` : ''}</span></button>` : ''}
            <button type="button" class="plan-bar__btn plan-bar__btn--main" data-action="share"><i class="ri-share-line"></i><span>${t('Chia sẻ')}</span></button>
        </div>
    `
}

function renderPlanner() {
    const plan = planner.plan
    const ids = plan.stops.map(s => s.id)
    if (!ids.every(hasDestData) && window.PLAN_DATA) {
        const page = document.getElementById('planner-page')
        page.setAttribute('aria-busy', 'true')
        loadDestData(ids)
            .then(() => {
                page.removeAttribute('aria-busy')
                /* Kế hoạch có thể đã đổi trong lúc tải – vẽ theo kế hoạch hiện tại */
                renderPlanner()
            })
            .catch(() => {
                page.removeAttribute('aria-busy')
                page.querySelector('.planner')?.classList.add('planner--ready')
                showToast(t('Không tải được dữ liệu điểm đến – kiểm tra kết nối mạng rồi thử lại'))
            })
        return
    }
    const totals = planTotals(plan)
    document.getElementById('planner-today').innerHTML = renderToday(plan, totals)
    document.getElementById('planner-controls').innerHTML = renderControls(plan)
    document.getElementById('planner-stops').innerHTML = renderStops(plan, totals)
    document.getElementById('planner-settings').innerHTML = renderSettings(plan)
    document.getElementById('planner-summary').innerHTML = renderSummary(plan, totals)
    document.getElementById('planner-bookings').innerHTML = renderBookings(plan, totals)
    document.getElementById('planner-notes').innerHTML = renderNotes(plan, totals)
    document.getElementById('planner-packing').innerHTML = renderPackingBlock(plan, totals)
    document.getElementById('planner-days').innerHTML = renderDays(plan, totals)
    const bar = document.getElementById('plan-bar')
    if (bar) {
        bar.innerHTML = renderPlanBar(plan, totals)
        bar.hidden = !plan.stops.length
        document.body.classList.toggle('has-plan-bar', plan.stops.length > 0)
    }
    document.getElementById('planner-page').classList.toggle('planner--empty', !plan.stops.length)
    hydrateWikiImages(document.getElementById('planner-stops'))
    document.querySelector('#planner-page .planner')?.classList.add('planner--ready')
    animateCo2(totals)
    updatePlannerMap(plan, totals)
    if (plan.start) {
        fillForecasts(document.getElementById('planner-days'))
        fillForecasts(document.getElementById('planner-today'))
    }
}

/*
 * Chuyển động thẻ CO₂ (giảm chuyển động thì bỏ qua): lần đầu thanh mọc từ 0; đổi phương tiện thì từng đoạn co / giãn
 * từ độ dài cũ, tổng đếm từ số cũ sang số mới (450 ms), phần vừa giảm sáng xanh rồi nhạt dần.
 */
function animateCo2(totals) {
    const card = document.getElementById('planner-co2')
    const prev = planner.co2Prev
    planner.co2Prev = card ? { total: totals.co2, segs: Object.fromEntries([...card.querySelectorAll('[data-seg]')].map(el => [el.dataset.seg, el.style.getPropertyValue('--w')])) } : null
    planner.co2Shown = Boolean(card)
    if (!card || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const segs = [...card.querySelectorAll('[data-seg]')]
    segs.forEach(el => { el.style.transition = 'none'; el.style.width = prev ? prev.segs[el.dataset.seg] || '0%' : '0%' })
    card.offsetWidth // áp độ dài cũ trước khi chuyển
    segs.forEach(el => { el.style.transition = ''; el.style.width = '' })
    const num = card.querySelector('[data-co2-total]')
    const from = prev ? prev.total : 0
    const to = totals.co2
    if (prev && to < prev.total - 0.5) {
        card.classList.add('co2-card--down')
        setTimeout(() => card.classList.remove('co2-card--down'), 1200)
    }
    if (!num || Math.round(from) === Math.round(to)) return
    const start = performance.now()
    const step = now => {
        const k = Math.min(1, (now - start) / 450)
        const eased = 1 - (1 - k) ** 3
        num.textContent = co2Text(from + (to - from) * eased)
        if (k < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
}

/*
 * Kéo để đổi thứ tự điểm dừng (chuột và cảm ứng, Pointer Events): nắm biểu tượng ⠿, kéo lên / xuống, thả là lưu.
 * Bàn phím và trình đọc màn hình dùng nút Lên trên / Xuống dưới (biểu tượng kéo ẩn với công nghệ hỗ trợ).
 */
function initStopDrag(root) {
    let drag = null
    root.addEventListener('pointerdown', e => {
        const handle = e.target.closest('[data-drag]')
        if (!handle || e.button > 0) return
        const li = handle.closest('.stop')
        const items = [...root.querySelectorAll('.planner__stops > .stop')]
        if (!li || items.length < 2) return
        e.preventDefault()
        handle.setPointerCapture(e.pointerId)
        drag = { li, handle, from: Number(li.dataset.index), y: e.clientY, items, to: Number(li.dataset.index) }
        li.classList.add('stop--dragging')
    })
    root.addEventListener('pointermove', e => {
        if (!drag) return
        const dy = e.clientY - drag.y
        drag.li.style.transform = `translateY(${dy}px)`
        /* Chỗ thả = số điểm khác có tâm nằm phía trên con trỏ */
        const others = drag.items.filter(x => x !== drag.li)
        drag.to = others.filter(x => {
            const r = x.getBoundingClientRect()
            return r.top + r.height / 2 < e.clientY
        }).length
        const moved = drag.to !== drag.from
        others.forEach((x, i) => {
            x.classList.toggle('stop--drop-before', moved && i === drag.to)
            x.classList.toggle('stop--drop-after', moved && drag.to === others.length && i === others.length - 1)
        })
    })
    const end = () => {
        if (!drag) return
        const { li, from, to, items } = drag
        drag = null
        li.style.transform = ''
        items.forEach(x => x.classList.remove('stop--dragging', 'stop--drop-before', 'stop--drop-after'))
        if (to === from) return
        const stops = [...planner.plan.stops]
        const [moved] = stops.splice(from, 1)
        stops.splice(to, 0, moved)
        commit({ ...planner.plan, stops }, { flash: new Set([moved.id]) })
        if (navigator.vibrate && !reduceMotion()) navigator.vibrate(8)
    }
    root.addEventListener('pointerup', end)
    root.addEventListener('pointercancel', end)
}

const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function commit(plan, { scroll = false, legDiff = null, flash = null } = {}) {
    /* Điểm vừa thêm (hoặc vừa kéo sang chỗ mới) nhấp nháy nhẹ một lần để mắt theo kịp */
    const before = new Set((planner.plan?.stops || []).map(x => x.id))
    planner.flash = flash || new Set(plan.stops.map(x => x.id).filter(id => before.size && !before.has(id)))
    planner.plan = plan
    planner.trainCompare = null
    planner.trainDeclined = false
    planner.legDiff = legDiff
    TripPlan.save(plan)
    history.replaceState(null, '', plan.stops.length ? planToQuery(plan) : location.pathname)
    renderPlanner()
    if (scroll) document.getElementById('planner-stops').scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function addStops(plan, ids) {
    const stops = [...plan.stops]
    ids.forEach(id => {
        const d = getDestination(id)
        if (d && !stops.some(s => s.id === id) && stops.length < PLAN_MAX_STOPS) stops.push({ id, days: planDefaultDays(d) })
    })
    if (stops.length === PLAN_MAX_STOPS && ids.length) showToast(t('Kế hoạch tối đa {n} điểm đến', { n: PLAN_MAX_STOPS }))
    return { ...plan, stops }
}

const planRoute = plan => plan.stops.map(s => getDestination(s.id).name).join(' → ')
const planShareUrl = plan => new URL(planToQuery(plan), location.href).href

function sharePlan() {
    const plan = planner.plan
    shareLink({ title: t('Kế hoạch chuyến đi: {route}', { route: planRoute(plan) }), url: planShareUrl(plan) })
}

/* Lịch trình dạng chữ để dán vào tin nhắn (Zalo, Messenger...) */
function planAsText(plan) {
    const totals = planTotals(plan)
    const lines = [
        t('Kế hoạch chuyến đi: {route}', { route: planRoute(plan) }),
        `${t('{n} ngày', { n: totals.days })} · ~${totals.km} km · ${t('Chi phí ước tính / người')}: ${formatVnd(totals.total)} (${plan.tier === 'comfort' ? t('Thoải mái') : t('Tiết kiệm')})`,
        t('Cả nhóm {n} người: {total}', { n: totals.people, total: formatVnd(totals.groupTotal) }),
    ]
    if (totals.co2 > 0) {
        lines.push(`${t('Phát thải khi di chuyển: {co2} / người', { co2: co2Text(totals.co2) })}${totals.co2Partial ? ` (${t('chưa gồm đoạn tàu ra đảo')})` : ''} · ${t('Tàu hỏa: {pct}% quãng đường', { pct: trainShare(totals) })}`)
        lines.push(`${t('Cách tính')}: ${new URL(CO2_URL(), location.href).href}`)
    }
    if (totals.origin) lines.push(`${t('Xuất phát từ')}: ${totals.origin.name}`)
    if (plan.month) lines.push(`${t('Tháng khởi hành')}: ${t('Tháng {m}', { m: monthLabel(plan.month) })}`)
    planDays(plan, totals).forEach((item, i) => {
        lines.push('', `${t('Ngày {n}', { n: i + 1 })} – ${item.dest.name}${item.day ? `: ${item.day.title}` : ''}${item.date ? ` (${formatDate(item.date)})` : ''}`)
        const arrival = item.arrival
            ? { text: `${item.arrival.from.name} → ${item.dest.name} (~${item.arrival.leg.km} km, ${legMode(item.arrival.leg)})` }
            : null
        dayTimeline(item.dest.id, item.dayOfStop, item.day, { arrival, last: item.departure }).forEach(e => {
            const detail = e.place ? `${e.place.name} – ${e.place.address}` : e.text
            lines.push(`  ${e.time} ${e.title}: ${detail}`)
            ;(e.sights || []).forEach(s => {
                lines.push(`      • ${pickLang(s.name)} – ${sightPriceText(s.price)} – ${sightHours(s.hours)}`)
            })
        })
        if (item.checkin && item.checkin.stay) {
            lines.push(`  ${t('Nghỉ đêm')}: ${pickLang(item.checkin.stay.area)} (${pickLang(STAY_TYPES[item.checkin.stay.type])} ${priceRange(item.checkin.stay.price)}/${t('đêm')}, ${t('{n} đêm', { n: item.checkin.nights })})`)
        }
    })
    lines.push('', `${t('Xem kế hoạch')}: ${planShareUrl(plan)}`)
    return lines.join('\n')
}

function handlePlannerClick(e) {
    const btn = e.target.closest('[data-action]')
    if (!btn || btn.disabled) return
    const plan = planner.plan
    const index = Number(btn.closest('[data-index]')?.dataset.index)
    const delta = Number(btn.dataset.delta)

    switch (btn.dataset.action) {
        case 'favorites':
            return commit(addStops(plan, Favorites.all()))
        case 'optimize': {
            /* Báo số km tiết kiệm được (tính cả chặng đi / về điểm xuất phát) – hoặc nói rõ tuyến đã ngắn nhất */
            const next = { ...plan, stops: optimizeStops(plan.stops) }
            const saved = Math.round(planTotals(plan).km - planTotals(next).km)
            showToast(saved > 0 ? t('Đã sắp xếp lại tuyến – ngắn hơn ~{km} km', { km: saved.toLocaleString(LANG === 'vi' ? 'vi-VN' : 'en-US') }) : t('Tuyến hiện tại đã là ngắn nhất'))
            return saved > 0 ? commit(next) : undefined
        }
        case 'clear':
            if (window.confirm(t('Xóa toàn bộ kế hoạch?'))) commit({ ...plan, stops: [] })
            return
        case 'want-days':
            planner.wantDays = planner.wantDays === btn.dataset.days ? '' : btn.dataset.days
            document.getElementById('planner-stops').innerHTML = renderStops(plan, planTotals(plan))
            return document.querySelector(`[data-action="want-days"][data-days="${planner.wantDays}"]`)?.focus()
        case 'want-region':
        case 'want-train': {
            if (btn.dataset.action === 'want-train') planner.wantTrain = !planner.wantTrain
            else planner.wantRegion = planner.wantRegion === btn.dataset.region ? '' : btn.dataset.region
            document.getElementById('planner-stops').innerHTML = renderStops(plan, planTotals(plan))
            return document.querySelector(btn.dataset.action === 'want-train' ? '[data-action="want-train"]' : `[data-action="want-region"][data-region="${btn.dataset.region}"]`)?.focus()
        }
        case 'quick-dest':
            return commit({ ...plan, stops: [{ id: btn.dataset.id, days: Number(btn.dataset.days) }] }, { scroll: true })
        case 'route': {
            const route = itineraryLibrary_()[Number(btn.dataset.route)]
            return commit({ ...plan, stops: route.stops.map(([id, days]) => ({ id, days })) }, { scroll: true })
        }
        case 'days': {
            const stops = plan.stops.map((s, i) => (i === index ? { ...s, days: Math.min(PLAN_MAX_DAYS, Math.max(1, s.days + delta)) } : s))
            return commit({ ...plan, stops })
        }
        case 'move': {
            const stops = [...plan.stops]
            const [moved] = stops.splice(index, 1)
            stops.splice(index + delta, 0, moved)
            commit({ ...plan, stops }, { flash: new Set([moved.id]) })
            return document.querySelector(`.stop[data-index="${index + delta}"] [data-action="move"][data-delta="${delta}"]:not([disabled])`)?.focus()
        }
        case 'remove': {
            const next = { ...plan, stops: plan.stops.filter((_, i) => i !== index) }
            const li = btn.closest('.stop')
            if (!li || reduceMotion()) return commit(next)
            li.classList.add('stop--leave')
            return setTimeout(() => commit(next), 180)
        }
        case 'tier':
            return commit({ ...plan, tier: btn.dataset.tier })
        case 'leg-mode': {
            const leg = planMoves(planTotals(plan)).find(l => l.key === btn.dataset.leg)
            commit({ ...plan, modes: { ...(plan.modes || {}), [btn.dataset.leg]: btn.dataset.mode } }, { legDiff: leg && { key: leg.key, from: leg.mode, fresh: true } })
            /* Dòng chênh lệch nổi 4 giây rồi thu thành chữ nhỏ (không mất hẳn) */
            clearTimeout(planner.legDiffTimer)
            planner.legDiffTimer = setTimeout(() => {
                if (planner.legDiff) planner.legDiff.fresh = false
                document.querySelectorAll('.leg__diff--fresh').forEach(el => el.classList.remove('leg__diff--fresh'))
            }, 4000)
            return
        }
        case 'style': {
            const style = plan.style === btn.dataset.style ? '' : btn.dataset.style
            const suggested = style && TRAVEL_STYLES[style].tier
            if (suggested && suggested !== plan.tier) showToast(t('Đã chuyển sang mức chi tiêu gợi ý cho phong cách này'))
            return commit({ ...plan, style, tier: suggested || plan.tier })
        }
        case 'share':
            return sharePlan()
        case 'all-train': {
            const before = planTotals(plan)
            const swap = trainSwitchable(before)
            const next = { ...plan, modes: { ...(plan.modes || {}), ...Object.fromEntries(swap.map(leg => [leg.key, 'train'])) } }
            const after = planTotals(next)
            commit(next)
            planner.trainCompare = { n: swap.length, before, after, prev: plan }
            renderPlanner()
            /* Từng chặng lần lượt chuyển sang tàu, cách nhau 60 ms */
            if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
                swap.forEach((leg, i) => {
                    const el = document.querySelector(`.leg__mode--active[data-leg="${CSS.escape(leg.key)}"]`)
                    if (!el) return
                    el.style.animationDelay = `${i * 60}ms`
                    el.classList.add('leg__mode--switched')
                    el.addEventListener('animationend', () => { el.classList.remove('leg__mode--switched'); el.style.animationDelay = '' }, { once: true })
                })
            }
            const box = document.querySelector('.train-compare')
            if (box) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
            return
        }
        case 'undo-train':
            if (!planner.trainCompare) return
            commit(planner.trainCompare.prev)
            /* Vừa từ chối: nút đổi sang tàu thành link chữ cho tới khi kế hoạch đổi */
            planner.trainDeclined = true
            return renderPlanner()
        case 'copy-text':
            return copyText(planAsText(plan), t('Đã sao chép lịch trình dạng chữ'))
        case 'print':
            return window.print()
        case 'ics':
            return exportPlanIcs(plan)
        case 'offline':
            return downloadOffline(plan, btn)
    }
}

function initPlanner() {
    const root = document.getElementById('planner-page')
    if (!root) return

    /* Liên kết chia sẻ được ưu tiên hơn kế hoạch đã lưu */
    const saved = TripPlan.get()
    const fromUrl = planFromQuery(location.search)
    const sameStops = fromUrl && fromUrl.stops.map(x => `${x.id}.${x.days}`).join() === saved.stops.map(x => `${x.id}.${x.days}`).join()
    /* Mở lại chính kế hoạch của mình: giữ các mục đã đánh dấu "đã đặt" */
    planner.plan = fromUrl ? { ...fromUrl, booked: sameStops ? saved.booked || {} : {} } : saved
    if (location.search && planner.plan.stops.length) TripPlan.save(planner.plan)

    root.addEventListener('click', handlePlannerClick)
    initStopDrag(root)
    /* Nhớ lựa chọn mở / gập khối Tinh chỉnh do người dùng bấm (vẽ lại không làm mất) */
    root.addEventListener('click', e => {
        const sum = e.target.closest('.planner__refine-sum')
        if (sum) planner.refineOpen = !sum.parentElement.open
    })
    root.addEventListener('toggle', e => {
        if (e.target.classList && e.target.classList.contains('cost-details')) planner.costOpen = e.target.open
    }, true)
    root.addEventListener('submit', e => {
        if (e.target.id !== 'planner-add') return
        e.preventDefault()
        const id = document.getElementById('planner-select').value
        if (id) commit(addStops(planner.plan, [id]))
    })
    root.addEventListener('change', e => {
        if (e.target.id === 'planner-month') commit({ ...planner.plan, month: Number(e.target.value) })
        if (e.target.id === 'planner-origin') commit({ ...planner.plan, origin: e.target.value })
        if (e.target.id === 'planner-people') {
            const people = Math.min(PEOPLE_MAX, Math.max(1, parseInt(e.target.value, 10) || 2))
            commit({ ...planner.plan, people })
        }
        if (e.target.id === 'planner-start') {
            const start = e.target.value
            commit({ ...planner.plan, start, month: start ? Number(start.slice(5, 7)) : planner.plan.month })
        }
        if (e.target.dataset.booking) {
            const booked = { ...(planner.plan.booked || {}), [e.target.dataset.booking]: e.target.checked }
            commit({ ...planner.plan, booked })
        }
    })
    renderPlanner()

    /* Thanh tóm tắt ẩn khi khối chi phí đầy đủ đang hiện trên màn hình (tránh lặp thông tin) */
    const summary = document.getElementById('planner-summary')
    const bar = document.getElementById('plan-bar')
    if (summary && bar && 'IntersectionObserver' in window) {
        new IntersectionObserver(([entry]) => bar.classList.toggle('plan-bar--away', entry.isIntersecting)).observe(summary)
    }

    /* Cập nhật mốc "đang diễn ra / tiếp theo" mỗi phút */
    setInterval(() => {
        const box = document.getElementById('planner-today')
        if (!box || !box.firstElementChild || box.firstElementChild.classList.contains('today--upcoming')) return
        box.innerHTML = renderToday(planner.plan, planTotals(planner.plan))
        fillForecasts(box)
    }, 60000)
}

initPlanner()
