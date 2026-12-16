/*==================== TRANG CẨM NANG ====================*/
/* Nội dung đã được build sẵn – chỉ cần nạp ảnh thẻ điểm đến và trạng thái yêu thích */
hydrateWikiImages(document.getElementById('guide-page'))
syncFavoriteButtons()
syncPlanButtons()

/* Lịch du lịch 12 tháng: đánh dấu tháng hiện tại (theo ngày trên máy người xem) */
document.querySelector(`.travel-cal [data-cal-month="${new Date().getMonth() + 1}"]`)?.classList.add('travel-cal__month--now')

/*
 * Trang lễ hội: khối "Đang & sắp diễn ra" tính theo ngày trên máy người xem (giờ Việt Nam).
 * Ưu tiên sự kiện có ngày cụ thể đang diễn ra / bắt đầu trong 45 ngày tới, sau đó tới lễ hội và mùa cảnh sắc
 * đang vào mùa trong tháng này. Bỏ "thời tiết cần lưu ý" và sự kiện quanh năm. Tối đa 4 thẻ.
 */
function renderFestivalNow(month) {
    const box = document.getElementById('fest-now')
    const list = box && box.querySelector('[data-fest-now]')
    if (!list) return
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
    const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5)
    const dm = iso => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}`
    const picks = []
    document.querySelectorAll('.festival .fest-card').forEach(card => {
        const type = card.dataset.type
        const months = card.dataset.eventMonths.split(',').map(Number)
        if (type === 'weather' || months.length === 12) return
        if (card.dataset.ranges) {
            const r = card.dataset.ranges.split(' ').map(x => x.split('_')).find(([, end]) => end >= today)
            if (!r) return
            const until = days(today, r[0])
            if (until <= 45) picks.push({ card, type, rank: 0, sort: Math.max(until, 0), until, r })
        } else if (months.includes(month) && type !== 'holiday') {
            picks.push({ card, type, rank: type === 'festival' ? 1 : 2, sort: months[0] === month ? 0 : 1 })
        }
    })
    picks.sort((a, b) => a.rank - b.rank || a.sort - b.sort)
    const shown = picks.slice(0, 4)
    if (!shown.length) return
    const badge = p => (!p.r ? t('Đang vào mùa')
        : p.until <= 0 ? t('Đang diễn ra')
        : p.until === 1 ? t('Ngày mai')
        : t('Còn {n} ngày', { n: p.until }))
    const text = (card, sel) => card.querySelector(sel)?.textContent.trim() || ''
    list.innerHTML = shown.map(p => {
        const when = p.r ? (p.r[0] === p.r[1] ? dm(p.r[0]) : `${dm(p.r[0])} – ${dm(p.r[1])}`) : text(p.card, '.fest-card__when')
        const place = text(p.card, '.fest-card__place span')
        return `
            <li class="fest-now__item event--${p.type}${p.r && p.until <= 0 ? ' fest-now__item--live' : ''}">
                <a href="#${p.card.id}">
                    <span class="fest-now__badge">${badge(p)}</span>
                    <span class="fest-now__icon"><i class="${p.card.querySelector('.fest-card__type i').className}" aria-hidden="true"></i></span>
                    <strong class="fest-now__name">${text(p.card, '.fest-card__name')}</strong>
                    <span class="fest-now__meta"><i class="ri-calendar-line" aria-hidden="true"></i> ${when}</span>
                    ${place ? `<span class="fest-now__meta"><i class="ri-map-pin-line" aria-hidden="true"></i> ${place}</span>` : ''}
                </a>
            </li>`
    }).join('')
    box.hidden = false
}

/* Trang lịch lễ hội (le-hoi/): lọc theo loại / miền, đánh dấu tháng hiện tại và sự kiện đang diễn ra */
const festivalFilter = document.getElementById('festival-filter')
if (festivalFilter) {
    const month = new Date().getMonth() + 1
    const nowChip = document.querySelector(`.festival-nav [data-month="${month}"]`)
    if (nowChip) {
        nowChip.classList.add('chip--now')
        nowChip.setAttribute('title', t('Tháng này'))
    }
    document.querySelectorAll('.festival .event').forEach(li => {
        if (li.dataset.eventMonths.split(',').map(Number).includes(month)) li.classList.add('event--active')
    })
    renderFestivalNow(month)
    const state = { type: '', region: '' }
    festivalFilter.hidden = false
    festivalFilter.addEventListener('click', e => {
        const btn = e.target.closest('[data-filter]')
        if (!btn) return
        state[btn.dataset.filter] = btn.dataset.value
        festivalFilter.querySelectorAll(`[data-filter="${btn.dataset.filter}"]`).forEach(b => {
            b.classList.toggle('chip--active', b === btn)
            b.setAttribute('aria-pressed', String(b === btn))
        })
        let total = 0
        document.querySelectorAll('[data-month-group]').forEach(group => {
            let shown = 0
            let ongoing = 0
            group.querySelectorAll('.event, .festival__ongoing a').forEach(el => {
                const regions = el.dataset.regions.split(' ')
                const ok = (!state.type || el.dataset.type === state.type)
                    && (!state.region || regions.includes('all') || regions.includes(state.region))
                el.hidden = !ok
                if (ok && el.matches('.event')) shown++
                if (ok && !el.matches('.event')) ongoing++
            })
            const more = group.querySelector('.festival__ongoing')
            if (more) more.hidden = !ongoing
            group.hidden = !shown && !ongoing
            const count = group.querySelector('.festival__count')
            if (count) {
                count.textContent = shown
                count.hidden = !shown
            }
            const link = document.querySelector(`.festival-nav [href="#${group.id}"]`)
            if (link) link.hidden = group.hidden
            total += shown
        })
        document.querySelector('.festival__empty').hidden = total > 0
    })
}

/* Lịch lễ hội: thanh tháng dính trên đầu sáng theo tháng đang xem, tự cuộn ngang để chip đó luôn thấy được (điện thoại) */
{
    const nav = document.querySelector('.festival-nav')
    const groups = [...document.querySelectorAll('.festival__month')]
    if (nav && groups.length && 'IntersectionObserver' in window) {
        const visible = new Set()
        const mark = () => {
            const current = groups.find(g => visible.has(g) && !g.hidden)
            nav.querySelectorAll('.chip').forEach(chip => {
                const on = !!current && chip.getAttribute('href') === `#${current.id}`
                chip.classList.toggle('chip--current', on)
                if (on) {
                    chip.setAttribute('aria-current', 'true')
                    const left = chip.offsetLeft - (nav.clientWidth - chip.offsetWidth) / 2
                    if (nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left, behavior: 'smooth' })
                } else chip.removeAttribute('aria-current')
            })
        }
        /* "Đang xem" = phần cắt dải ngay dưới thanh tháng */
        const io = new IntersectionObserver(entries => {
            entries.forEach(e => (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target)))
            mark()
        }, { rootMargin: '-120px 0px -65% 0px' })
        groups.forEach(g => io.observe(g))
    }
}

/* Trang Trekking / Tour: lọc thẻ theo độ khó hoặc phong cách / số ngày / miền / tháng đi (thẻ có data-<loại>-*) */
function setupCardFilter(form, kind, first) {
    if (!form) return
    const attr = k => `${kind}${k[0].toUpperCase()}${k.slice(1)}`
    const cards = [...document.querySelectorAll(`[data-${kind}-${first}]`)]
    const count = form.querySelector('.trek-filter__count')
    const empty = form.parentElement.querySelector('.trek-filter__empty')
    const apply = () => {
        const data = new FormData(form)
        const f = Object.fromEntries(data)
        /* Tiêu chí xanh là ô đánh dấu (chip): bật nhiều cái thì thẻ phải đạt tất cả */
        const green = data.getAll('green')
        let shown = 0
        cards.forEach(card => {
            const d = card.dataset
            const days = Number(d[attr('days')])
            const ok = (!f[first] || d[attr(first)] === f[first])
                && (!f.days || (f.days === '3' ? days >= 3 : days === Number(f.days)))
                && (!f.region || d[attr('region')] === f.region)
                && (!f.month || d[attr('months')].split(' ').includes(f.month))
                && green.every(g => (d[attr('green')] || '').split(' ').includes(g))
            card.hidden = !ok
            if (ok) shown++
        })
        document.querySelectorAll('[data-trek-group]').forEach(sec => { sec.hidden = !sec.querySelector('[data-trek-level]:not([hidden])') })
        count.textContent = count.dataset.template.replace('{count}', shown)
        empty.hidden = shown > 0
        const on = [...data.values()].some(Boolean)
        if (reset) reset.hidden = !on
        writeUrl(data)
    }
    /* Bộ lọc nằm trên địa chỉ trang (?style=…&days=…&green=rail) để chia sẻ / quay lại đúng danh sách */
    const names = [...new Set([...form.elements].map(el => el.name).filter(Boolean))]
    const writeUrl = data => {
        if (!history.replaceState) return
        const params = new URLSearchParams(location.search)
        names.forEach(n => params.delete(n))
        names.forEach(n => { const v = data.getAll(n).filter(Boolean).join(','); if (v) params.set(n, v) })
        const query = params.toString()
        const url = location.pathname + (query ? `?${query}` : '') + location.hash
        if (url !== location.pathname + location.search + location.hash) history.replaceState(history.state, '', url)
    }
    const params = new URLSearchParams(location.search)
    names.forEach(n => {
        const v = params.get(n)
        if (!v) return
        const els = [...form.elements].filter(el => el.name === n)
        els.forEach(el => {
            if (el.type === 'checkbox') el.checked = v.split(',').includes(el.value)
            else if ([...el.options].some(o => o.value === v)) el.value = v
        })
    })
    const reset = form.querySelector('.trek-filter__reset')
    form.hidden = false
    form.addEventListener('change', apply)
    /* type=reset đặt lại ô sau sự kiện – lọc lại ở lượt kế tiếp, rồi báo các ô chọn nhanh (data-style-pick…) sáng theo */
    form.addEventListener('reset', () => setTimeout(() => {
        apply()
        form.querySelectorAll('select').forEach(sel => sel.dispatchEvent(new Event('change')))
        form.querySelector('select')?.focus()
    }))
    form.addEventListener('submit', e => e.preventDefault())
    apply()
}
setupCardFilter(document.getElementById('trek-filter'), 'trek', 'level')
setupCardFilter(document.getElementById('tour-filter'), 'tour', 'style')

/* Trang Tour / Trekking: ô phong cách / độ khó bấm được – chọn = đặt ô chọn tương ứng trong bộ lọc, bấm lại ô đang chọn thì bỏ chọn;
   đổi ô chọn trong bộ lọc thì ô sáng theo */
function setupPicks(attr, select, active, target) {
    const picks = [...document.querySelectorAll(`[data-${attr}]`)]
    if (!picks.length || !select) return
    const key = attr.replace(/-(\w)/g, (_, c) => c.toUpperCase())
    const sync = () => picks.forEach(b => {
        const on = b.dataset[key] === select.value
        b.classList.toggle(active, on)
        b.setAttribute('aria-pressed', String(on))
    })
    picks.forEach(b => b.addEventListener('click', () => {
        select.value = b.dataset[key] === select.value ? '' : b.dataset[key]
        select.dispatchEvent(new Event('change', { bubbles: true }))
        sync()
        document.getElementById(target)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
    }))
    select.addEventListener('change', sync)
    sync()
}
setupPicks('style-pick', document.querySelector('#tour-filter select[name=style]'), 'pkg-styles__item--active', 'tim-tour')
setupPicks('level-pick', document.querySelector('#trek-filter select[name=level]'), 'trek-pick--active', 'tim-cung')

/* Trang một cung: danh sách đồ cần mang – nhớ món đã tick trên máy này, in riêng danh sách */
const gearBox = document.querySelector('[data-gear]')
if (gearBox) {
    const key = `trek-gear:${gearBox.dataset.gear}`
    const boxes = [...gearBox.querySelectorAll('[data-gear-item]')]
    const count = gearBox.querySelector('.trek-gear__count')
    const save = () => {
        const done = boxes.filter(b => b.checked).map(b => b.dataset.gearItem)
        try { done.length ? localStorage.setItem(key, done.join(',')) : localStorage.removeItem(key) } catch { /* trình duyệt chặn lưu – vẫn tick được */ }
        count.textContent = count.dataset.template.replace('{done}', done.length).replace('{total}', boxes.length)
    }
    let saved = []
    try { saved = (localStorage.getItem(key) || '').split(',') } catch { /* bỏ qua */ }
    boxes.forEach(b => { b.checked = saved.includes(b.dataset.gearItem) })
    gearBox.querySelector('.trek-gear__bar').hidden = false
    gearBox.addEventListener('change', e => { if (e.target.matches('[data-gear-item]')) save() })
    gearBox.addEventListener('click', e => {
        const btn = e.target.closest('[data-gear-action]')
        if (!btn) return
        if (btn.dataset.gearAction === 'reset') {
            boxes.forEach(b => { b.checked = false })
            save()
        } else {
            document.body.classList.add('print-gear')
            window.addEventListener('afterprint', () => document.body.classList.remove('print-gear'), { once: true })
            window.print()
        }
    })
    save()
}

/* Trang một tour: tùy chỉnh lịch – bỏ / thêm điểm tham quan, tính lại vé và tổng; nhớ lựa chọn trên máy này */
/* Ghi "đã xem gần đây" cho trang tour / trekking (trang chủ hiện lại) */
{
    const tourId = document.querySelector('[data-tour-custom]')?.dataset.tourCustom
    const trekId = (location.pathname.match(/\/trekking\/([a-z0-9-]+)\/(index\.html)?$/) || [])[1]
    const name = document.querySelector('h1')?.textContent.trim()
    if ((tourId || trekId) && name) Recent.add({ t: tourId ? 'tour' : 'trek', id: tourId || trekId, n: { [LANG]: name }, d: Recent.pageDest() })
}

const tourCustom = document.querySelector('[data-tour-custom]')
if (tourCustom) {
    const key = `tour-custom:${tourCustom.dataset.tourCustom}`
    const boxes = [...tourCustom.querySelectorAll('[data-pick]')]
    const ticketsCell = document.querySelector('[data-cost-tickets]')
    const totalCell = document.querySelector('[data-cost-total]')
    const other = (totalCell?.dataset.other || '0,0').split(',').map(Number)
    const defaults = new Map(boxes.map(b => [b.dataset.pick, b.checked]))
    let saved = {}
    try { saved = JSON.parse(localStorage.getItem(key) || '{}') } catch { /* bỏ qua */ }
    /* Link chia sẻ #c=<vị trí các ô đổi so với lịch gốc, cơ số 36> – ưu tiên hơn lựa chọn đã lưu trên máy */
    const shared = (location.hash.match(/^#c=([0-9a-z.]*)$/) || [])[1]
    if (shared !== undefined) {
        const flip = new Set(shared.split('.').filter(Boolean).map(x => parseInt(x, 36)))
        boxes.forEach((b, i) => { b.checked = flip.has(i) ? !defaults.get(b.dataset.pick) : defaults.get(b.dataset.pick) })
    } else boxes.forEach(b => { if (b.dataset.pick in saved) b.checked = saved[b.dataset.pick] })
    const update = () => {
        let lo = 0
        let hi = 0
        const changed = {}
        boxes.forEach(b => {
            b.closest('.pkg-sight').classList.toggle('pkg-sight--off', !b.checked)
            if (b.checked) { lo += Number(b.dataset.lo); hi += Number(b.dataset.hi) }
            if (b.checked !== defaults.get(b.dataset.pick)) changed[b.dataset.pick] = b.checked
        })
        if (ticketsCell) ticketsCell.textContent = priceRange([lo, hi])
        if (totalCell) totalCell.textContent = priceRange([lo + other[0], hi + other[1]])
        document.querySelectorAll('[data-cost-side]').forEach(el => { el.textContent = priceRange([lo + other[0], hi + other[1]]) })
        try { Object.keys(changed).length ? localStorage.setItem(key, JSON.stringify(changed)) : localStorage.removeItem(key) } catch { /* bỏ qua */ }
        tourCustom.querySelector('[data-custom-reset]').hidden = !Object.keys(changed).length
    }
    tourCustom.querySelectorAll('.pkg-pick, .pkg-more, .pkg-custom-hint, .pkg-actions').forEach(el => { el.hidden = false })
    const actions = tourCustom.querySelector('.pkg-actions')
    const shareUrl = () => {
        const flip = boxes.map((b, i) => (b.checked !== defaults.get(b.dataset.pick) ? i.toString(36) : null)).filter(Boolean)
        return `${location.href.split('#')[0]}${flip.length ? `#c=${flip.join('.')}` : ''}`
    }
    /* Mỗi ngày: tiêu đề, điểm đến, các điểm đang chọn (kể cả điểm thêm), chặng di chuyển */
    const dayPlans = () => [...tourCustom.querySelectorAll('.trek-plan__day')].map(day => ({
        title: day.dataset.dayTitle,
        dest: day.dataset.dayDest,
        leg: day.querySelector(':scope > .pkg-leg')?.textContent.replace(/\s+/g, ' ').trim() || '',
        sights: [...day.querySelectorAll('[data-pick]:checked')].map(b => b.closest('.pkg-sight').querySelector('.pkg-sight__name').textContent.trim()),
    }))
    actions.addEventListener('click', async e => {
        const btn = e.target.closest('[data-tour-action]')
        if (!btn) return
        const name = actions.dataset.tourName
        if (btn.dataset.tourAction === 'share') {
            const url = shareUrl()
            if (navigator.share) { try { await navigator.share({ title: name, url }); return } catch { /* người dùng hủy – sao chép thay */ } }
            copyText(url, t('Đã sao chép liên kết'))
        } else if (btn.dataset.tourAction === 'ics') {
            const input = actions.querySelector('[data-tour-start]')
            if (!input.value) { input.focus(); showToast(t('Chọn ngày đi để tạo lịch')); return }
            const url = shareUrl()
            const events = dayPlans().map((d, i) => ({
                start: localStamp(addDays(input.value, i), '08:00'),
                end: localStamp(addDays(input.value, i), '20:00'),
                summary: `${d.title} – ${d.dest}`,
                description: [d.leg, ...d.sights.map(x => `• ${x}`), url].filter(Boolean).join('\n'),
                location: d.dest,
            }))
            downloadTextFile(`${safeFileName(name)}.ics`, buildIcs({ name, events }))
        } else {
            document.body.classList.add('print-tour')
            window.addEventListener('afterprint', () => document.body.classList.remove('print-tour'), { once: true })
            window.print()
        }
    })
    tourCustom.addEventListener('change', e => { if (e.target.matches('[data-pick]')) update() })
    tourCustom.querySelector('[data-custom-reset]').addEventListener('click', () => {
        boxes.forEach(b => { b.checked = defaults.get(b.dataset.pick) })
        update()
    })
    update()
}

/* Trang tour nhiều điểm: bản đồ hành trình – điểm dừng đánh số, đường nối, nhãn chặng (Leaflet tải khi cuộn tới) */
const tourMap = document.querySelector('[data-tour-map]')
if (tourMap && typeof whenVisible === 'function') {
    whenVisible(tourMap, async () => {
        if (!(await loadLeaflet())) return showMapUnavailable(tourMap)
        const stops = JSON.parse(tourMap.dataset.tourMap)
        const legs = JSON.parse(tourMap.dataset.legs || '[]')
        const map = createMap(tourMap, { zoom: 6 })
        const points = stops.map(s => [s.lat, s.lng])
        L.polyline(points, { color: getComputedStyle(document.documentElement).getPropertyValue('--first-color').trim() || '#8b4513', weight: 3, dashArray: '6 8' }).addTo(map)
        stops.forEach((s, i) => {
            L.marker([s.lat, s.lng], {
                icon: L.divIcon({ className: 'pkg-map-pin', html: `<span>${i + 1}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] }),
                keyboard: false,
            }).bindTooltip(`${i + 1}. ${s.n} · ${tourMap.dataset.daysLabel.replace('{n}', s.d)}`, { direction: 'top', offset: [0, -14] }).addTo(map)
        })
        legs.forEach((leg, i) => {
            const [a, b] = [points[i], points[i + 1]]
            if (!a || !b) return
            L.marker([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], {
                interactive: false, keyboard: false,
                icon: L.divIcon({ className: 'pkg-map-leg', html: `<span>${leg.l}</span>`, iconSize: null }),
            }).addTo(map)
        })
        map.fitBounds(points, { padding: [40, 40], maxZoom: 9 })
    })
}

/* Trang so sánh: hiện 2 – 3 cột theo lựa chọn, ghi vào link ?d=a,b,c để chia sẻ */
const compareBox = document.querySelector('[data-compare]')
if (compareBox) {
    const picks = [...compareBox.querySelectorAll('[data-compare-pick]')]
    const valid = new Set([...picks[0].options].map(o => o.value))
    const fromUrl = (new URLSearchParams(location.search).get('d') || '').split(',').filter(id => valid.has(id)).slice(0, 3)
    if (fromUrl.length >= 2) picks.forEach((sel, i) => { sel.value = fromUrl[i] || '' })
    const apply = () => {
        const chosen = [...new Set(picks.map(s => s.value).filter(Boolean))]
        compareBox.querySelectorAll('[data-col]').forEach(el => { el.hidden = !chosen.includes(el.dataset.col) })
        /* Cột theo đúng thứ tự đã chọn */
        compareBox.querySelectorAll('tr').forEach(tr => chosen.forEach(id => { const c = tr.querySelector(`[data-col="${id}"]`); if (c) tr.append(c) }))
        hydrateWikiImages(compareBox)
        const url = new URL(location.href)
        url.searchParams.set('d', chosen.join(','))
        history.replaceState(null, '', url)
    }
    compareBox.addEventListener('change', e => { if (e.target.matches('[data-compare-pick]')) apply() })
    apply()
}
