/*==================== CẨM NANG: HÀM RENDER (dùng cả khi build trang tĩnh) ====================*/
const GUIDE_DIR = 'cam-nang'
const guideUrl = slug => `${SITE_ROOT}${LANG_PREFIX}${GUIDE_DIR}/${slug}/index.html`
const guidesIndexUrl = () => `${SITE_ROOT}${LANG_PREFIX}${GUIDE_DIR}/index.html`
const getGuide = slug => GUIDES.find(g => g.slug === slug)

function guideCard(g) {
    return `
        <a href="${guideUrl(g.slug)}" class="guide-card">
            <span class="guide-card__icon"><i class="${g.icon}"></i></span>
            <h3 class="guide-card__title">${pickLang(g.title)}</h3>
            <p class="guide-card__summary">${pickLang(g.summary)}</p>
            <span class="guide-card__more">${t('Đọc bài')} <i class="ri-arrow-right-line"></i></span>
        </a>
    `
}

/* Mục "Cẩm nang" trên trang chủ */
function homeGuidesSection() {
    return `
        <section class="guides-home section" id="guides">
            <span class="section__subtitle">${t('Cẩm nang')}</span>
            <h2 class="section__title">${t('Chuẩn bị cho chuyến đi')}</h2>
            <div class="guides__grid container">
                ${GUIDES.slice(0, 3).map(guideCard).join('')}
            </div>
            <div class="guides-home__more">
                <a href="${guidesIndexUrl()}" class="button button--flex">${t('Xem tất cả cẩm nang')} <i class="ri-arrow-right-line"></i></a>
            </div>
        </section>
    `
}

/* Trang danh sách cẩm nang */
function guidesIndexPage() {
    return `
        <section class="planner-hero">
            <div class="container">
                <span class="section__subtitle">${t('Cẩm nang')}</span>
                <h1 class="planner-hero__title">${t('Cẩm nang du lịch Việt Nam')}</h1>
                <p class="planner-hero__text">${t('Thời điểm đẹp, di chuyển, chi phí, ẩm thực, giấy tờ và an toàn – những điều nên biết trước khi lên đường.')}</p>
            </div>
        </section>
        <section class="section container">
            ${typeof trustUrl === 'function' ? `<a href="${trustUrl('ben-vung')}" class="guides__eco">
                <i class="ri-plant-line" aria-hidden="true"></i>
                <span><strong>${t('Du lịch bền vững')}</strong><small>${t('Điểm đến đi tàu được, nơi ít phát thải, tour không khai thác động vật và tiêu chí badge minh bạch.')}</small></span>
                <i class="ri-arrow-right-line" aria-hidden="true"></i>
            </a>` : ''}
            <div class="guides__grid">${GUIDES.map(guideCard).join('')}</div>
        </section>
    `
}

/* Bảng tháng nào đi đâu – tự sinh từ bestMonths của các điểm đến */
function monthsWidget() {
    return `
        <div class="months-table">
            ${Array.from({ length: 12 }, (_, i) => i + 1).map(m => {
                const picks = DESTINATIONS.filter(d => d.bestMonths.includes(m))
                return `
                    <div class="months-table__row">
                        <strong class="months-table__month">${typeof monthUrl === 'function'
                            ? `<a href="${monthUrl(m)}">${t('Tháng {m}', { m: monthLabel(m) })}</a>`
                            : t('Tháng {m}', { m: monthLabel(m) })}</strong>
                        <div class="months-table__places">
                            ${picks.map(d => `<a href="${destinationUrl(d.id)}" class="tag tag--${d.region}">${d.name}</a>`).join('')}
                        </div>
                    </div>
                `
            }).join('')}
        </div>
    `
}

/*
 * Lịch du lịch 12 tháng: mỗi điểm đến một hàng, mỗi tháng một ô, tự sinh từ dữ liệu
 * - xanh (nên đi): tháng trong bestMonths – nhãn là mùa cảnh sắc / lễ hội có nhãn ngắn (short)
 * - đỏ (hạn chế): thời tiết nặng (severe: bão, lũ, biển động) ngoài mùa đẹp
 * - vàng (cân nhắc): thời tiết cần lưu ý, thời tiết nặng rơi vào mùa đẹp, hoặc ngoài mùa đẹp (nhãn là mùa hoa / lễ hội nếu có)
 * Các tháng liền nhau cùng trạng thái + nhãn được gộp thành một dải (colspan); dải 1 tháng chỉ hiện biểu tượng
 * (nhãn trong title và cho trình đọc màn hình).
 */
const CAL_STATUS = {
    good: { icon: 'ri-checkbox-circle-fill', label: () => t('Nên đi') },
    caution: { icon: 'ri-error-warning-fill', label: () => t('Cân nhắc') },
    avoid: { icon: 'ri-close-circle-fill', label: () => t('Hạn chế') },
}

function calendarCell(d, m) {
    const here = (typeof EVENTS !== 'undefined' ? EVENTS : []).filter(e => e.where !== 'all' && e.where.includes(d.id) && eventMonths(e).includes(m))
    const weather = here.filter(e => e.type === 'weather')
    const severe = weather.find(e => e.severe)
    const best = d.bestMonths.includes(m)
    const short = e => pickLang(e.short || e.name)
    const scene = here.find(e => e.type === 'nature' && e.short) || here.find(e => e.type === 'festival' && e.short)
    if (best && !severe) return { status: 'good', label: scene ? short(scene) : t('Mùa đẹp') }
    if (severe) return { status: best ? 'caution' : 'avoid', label: short(severe) }
    if (weather.length) return { status: 'caution', label: short(weather[0]) }
    /* Ngoài mùa đẹp nhưng có mùa hoa / lễ hội riêng (vd. hoa đào Hà Giang tháng 2 – 3) → vẫn đáng cân nhắc */
    return { status: 'caution', label: scene ? short(scene) : t('Ngoài mùa đẹp') }
}

/* Gộp các tháng liền nhau giống nhau: [{ status, label, from, span }] */
function calendarRow(d) {
    const segs = []
    for (let m = 1; m <= 12; m++) {
        const cell = calendarCell(d, m)
        const last = segs[segs.length - 1]
        if (last && last.status === cell.status && last.label === cell.label) last.span++
        else segs.push({ ...cell, from: m, span: 1 })
    }
    return segs
}

function calendarWidget() {
    const months = Array.from({ length: 12 }, (_, i) => i + 1)
    const range = seg => (seg.span === 1 ? t('Tháng {m}', { m: monthLabel(seg.from) })
        : t('Tháng {from} – {to}', { from: monthLabel(seg.from), to: monthLabel(seg.from + seg.span - 1) }))
    const regions = Object.keys(REGIONS).map(region => [region, DESTINATIONS.filter(d => d.region === region).sort((a, b) => b.lat - a.lat)])
    return `
        <div class="travel-cal">
            <ul class="travel-cal__legend">
                ${Object.entries(CAL_STATUS).map(([key, s]) => `<li class="travel-cal__key travel-cal__seg--${key}"><i class="${s.icon}"></i> ${s.label()}</li>`).join('')}
            </ul>
            <p class="travel-cal__hint">${t('Kéo ngang để xem đủ 12 tháng. Bấm tên điểm đến để xem lịch trình, bấm tháng để xem nên đi đâu.')}</p>
            <div class="travel-cal__scroll" tabindex="0" role="region" aria-label="${t('Lịch du lịch 12 tháng')}">
                <table class="travel-cal__table">
                    <thead>
                        <tr>
                            <th scope="col" class="travel-cal__name">${t('Điểm đến')}</th>
                            ${months.map(m => `<th scope="col" class="travel-cal__month" data-cal-month="${m}">${typeof monthUrl === 'function' ? `<a href="${monthUrl(m)}">${monthShort(m)}</a>` : monthShort(m)}</th>`).join('')}
                        </tr>
                    </thead>
                    ${regions.map(([region, list]) => `
                        <tbody>
                            <tr><th scope="rowgroup" colspan="13" class="travel-cal__region">${REGIONS[region]}</th></tr>
                            ${list.map(d => `
                                <tr>
                                    <th scope="row" class="travel-cal__name"><a href="${destinationUrl(d.id)}">${d.name}</a></th>
                                    ${calendarRow(d).map(seg => `
                                        <td colspan="${seg.span}" class="travel-cal__seg travel-cal__seg--${seg.status}" title="${range(seg)}: ${CAL_STATUS[seg.status].label()} – ${seg.label}">
                                            <span><i class="${CAL_STATUS[seg.status].icon}" aria-label="${CAL_STATUS[seg.status].label()}"></i> ${seg.span > 1 ? seg.label : `<span class="visually-hidden">${seg.label}</span>`}</span>
                                        </td>
                                    `).join('')}
                                </tr>
                            `).join('')}
                        </tbody>
                    `).join('')}
                </table>
            </div>
        </div>
    `
}

/* Đi dưới 5 triệu: 3 ngày 2 đêm mức tiết kiệm + khứ hồi tiết kiệm từ Hà Nội / TP. Hồ Chí Minh – cùng công thức trang điểm đến */
const BUDGET_LIMIT = 5e6
const BUDGET_HUBS = ['ha-noi', 'sai-gon']
function budgetLeg(hubId, d) {
    if (hubId === d.id) return { cost: 0, html: t('Ngay tại đây') }
    const res = transportOptions(getDestination(hubId), d, 'saving')
    const o = res.options.find(x => x.mode === res.recommended) || res.options[0]
    return { cost: o.cost * 2, html: `<i class="${MODE_ICONS[o.mode]}"></i> ${modeLabel(o)}` }
}
function budgetRows() {
    return DESTINATIONS.map(d => {
        const stay = tripCost(d.id, 3, 'saving').total
        const from = BUDGET_HUBS.map(h => { const leg = budgetLeg(h, d); return { ...leg, total: stay + leg.cost } })
        return { d, stay, from, best: Math.min(...from.map(f => f.total)) }
    }).filter(r => r.best <= BUDGET_LIMIT).sort((a, b) => a.best - b.best)
}
function budgetWidget() {
    const rows = budgetRows()
    return `
        <div class="compare-scroll guide-table" tabindex="0" role="region" aria-label="${t('Điểm đến đi được dưới 5 triệu')}">
            <table class="compare-table">
                <thead>
                    <tr>
                        <th scope="col">${t('Điểm đến')}</th>
                        <th scope="col">${t('3 ngày 2 đêm tại chỗ')}</th>
                        <th scope="col">${t('Từ Hà Nội (khứ hồi)')}</th>
                        <th scope="col">${t('Từ TP. Hồ Chí Minh (khứ hồi)')}</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows.map(r => `
                        <tr>
                            <th scope="row"><a href="${destinationUrl(r.d.id)}">${r.d.name}</a></th>
                            <td>${shortVnd(r.stay)}</td>
                            ${r.from.map(f => (f.total <= BUDGET_LIMIT
                                ? `<td>${f.html}${f.cost ? ` · ${shortVnd(f.cost)}` : ''}<br>${t('Tổng')}: <strong>${shortVnd(f.total)}</strong></td>`
                                : `<td class="is-muted">${t('Trên 5 triệu')}</td>`)).join('')}
                        </tr>`).join('')}
                </tbody>
            </table>
        </div>
        <p class="budget__note">${t('{n} / {all} điểm đến đi được dưới 5 triệu / người từ ít nhất một trong hai thành phố. Chi phí tại chỗ gồm phòng, ăn uống, vé tham quan, đi lại trong vùng ở mức tiết kiệm; vé chặng đi là giá tiết kiệm ước tính cho phương tiện gợi ý.', { n: rows.length, all: DESTINATIONS.length })}</p>
    `
}

/* Đi cùng trẻ em: tour kiểu gia đình / nghỉ dưỡng (tour-render.js) kèm chi phí ước tính */
function familyWidget() {
    const list = tourList().filter(x => ['family', 'resort'].includes(x.style))
    return `
        <ul class="guide-section__list">
            ${list.map(x => `<li><a href="${tourUrl(x.id)}">${pickLang(x.name)}</a> · ${tourDaysText(x)} · ${priceRange(tourCost(x).total)} / ${t('người')}</li>`).join('')}
        </ul>
    `
}

/* Đi tàu khắp Việt Nam: điểm đến có ga, thời gian và CO₂ đi tàu từ Hà Nội / TP.HCM (cùng công thức trang đường đi) */
function railWidget() {
    const rows = DESTINATIONS.filter(d => railStationOf(d.id))
    const cell = (hubId, d) => {
        if (hubId === d.id) return `<td>${t('Ngay tại đây')}</td>`
        if (isIslandDest(d.id)) return `<td>${t('Tàu tới ga {station}, rồi tàu cao tốc ra đảo', { station: railStationOf(d.id) })}</td>`
        const o = transportOptions(getDestination(hubId), d, 'saving').options.find(x => x.mode === 'train')
        return o ? `<td>${formatHours(o.hours)} · ${co2Text(o.co2)}</td>` : `<td class="is-muted">${t('Chưa có tàu thẳng')}</td>`
    }
    return `
        <div class="compare-scroll guide-table" tabindex="0" role="region" aria-label="${t('Điểm đến đi tàu được')}">
            <table class="compare-table">
                <thead>
                    <tr>
                        <th scope="col">${t('Điểm đến')}</th>
                        <th scope="col">${t('Ga tàu')}</th>
                        <th scope="col">${t('Tàu từ Hà Nội')}</th>
                        <th scope="col">${t('Tàu từ TP. Hồ Chí Minh')}</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows.map(d => `
                        <tr>
                            <th scope="row"><a href="${destinationUrl(d.id)}">${d.name}</a></th>
                            <td>${railStationOf(d.id)}</td>
                            ${['ha-noi', 'sai-gon'].map(h => cell(h, d)).join('')}
                        </tr>`).join('')}
                </tbody>
            </table>
        </div>
        <p class="budget__note">${t('Thời gian tàu đã gồm dừng đỗ; CO₂e ước tính / người, một chiều. Mỗi km đi máy bay phát thải gấp khoảng {x} lần tàu hỏa.', { x: Math.round(CO2_FACTORS.flight / CO2_FACTORS.train) })} <a href="${trustUrl('cach-tinh-chi-phi')}#co2">${t('Cách tính CO₂')}</a></p>
    `
}

/* Đi trái mùa: tháng đầu / cuối mùa đẹp của từng điểm đến (seasonEdges – seo-render.js), xếp theo tháng */
function shoulderWidget() {
    const months = Array.from({ length: 12 }, (_, i) => i + 1)
    const names = (m, edge) => shoulderDestinations(m).filter(([, e]) => e === edge).map(([d]) => `<a href="${destinationUrl(d.id)}">${d.name}</a>`).join(', ') || '–'
    return `
        <div class="compare-scroll guide-table" tabindex="0" role="region" aria-label="${t('Đi trái mùa')}">
            <table class="compare-table">
                <thead>
                    <tr>
                        <th scope="col">${t('Tháng')}</th>
                        <th scope="col">${t('Đầu mùa đẹp')}</th>
                        <th scope="col">${t('Cuối mùa đẹp')}</th>
                    </tr>
                </thead>
                <tbody>
                    ${months.map(m => `
                        <tr>
                            <th scope="row"><a href="${monthUrl(m)}#trai-mua">${t('Tháng {m}', { m: monthLabel(m) })}</a></th>
                            <td>${names(m, 'start')}</td>
                            <td>${names(m, 'end')}</td>
                        </tr>`).join('')}
                </tbody>
            </table>
        </div>
        <p class="budget__note">${t('Theo thời điểm đẹp Việt Travel ghi cho từng điểm đến; chỉ xét mùa đẹp dài từ 3 tháng.')}</p>
    `
}

/*
 * Ảnh đang cần: điểm đến còn món dùng ảnh minh họa hoặc ít ảnh, xếp điểm cần nhiều trước. Mỗi món có link gửi ảnh
 * điền sẵn (foodPhotoSubmitUrl), mỗi điểm có nút gửi ảnh phong cảnh (photoSubmitUrl) – tự cập nhật khi dữ liệu đổi.
 */
function photosWidget() {
    const community = typeof COMMUNITY_PHOTOS !== 'undefined' ? COMMUNITY_PHOTOS : []
    const rows = DESTINATIONS.map(d => ({
        d,
        photos: d.gallery.length + 1,
        dishes: d.foods.filter(f => f.illustrative),
        readers: community.filter(p => p.dest === d.id).length,
    }))
        .filter(r => r.dishes.length || r.photos < 6)
        .sort((a, b) => (b.dishes.length + Math.max(0, 6 - b.photos)) - (a.dishes.length + Math.max(0, 6 - a.photos)) || a.d.name.localeCompare(b.d.name, 'vi'))
    const dishTotal = rows.reduce((n, r) => n + r.dishes.length, 0)
    return `
        <p class="guide-photos__summary">${t('Hiện còn {dishes} món ăn dùng ảnh minh họa (ảnh món tương tự, không phải đúng món ở địa phương) và {places} điểm đến có dưới 6 ảnh.', { dishes: dishTotal, places: rows.filter(r => r.photos < 6).length })}</p>
        <div class="compare-scroll guide-table" tabindex="0" role="region" aria-label="${t('Ảnh đang cần')}">
            <table class="compare-table guide-photos">
                <thead>
                    <tr>
                        <th scope="col">${t('Điểm đến')}</th>
                        <th scope="col">${t('Ảnh hiện có')}</th>
                        <th scope="col">${t('Món cần ảnh thật')}</th>
                        <th scope="col">${t('Gửi ảnh')}</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows.map(({ d, photos, dishes, readers }) => `
                        <tr>
                            <th scope="row"><a href="${destinationUrl(d.id)}">${d.name}</a></th>
                            <td${photos < 6 ? ' class="guide-photos__low"' : ''}>${photos}${readers ? ` <small>(${t('{n} từ người đọc', { n: readers })})</small>` : ''}</td>
                            <td>${dishes.length ? dishes.map(f => `<a href="${foodPhotoSubmitUrl(f, d)}" target="_blank" rel="noopener">${f.name}</a>`).join(', ') : `<span class="is-muted">${t('Đã đủ')}</span>`}</td>
                            <td><a href="${photoSubmitUrl(d)}" target="_blank" rel="noopener" class="guide-photos__send"><i class="ri-image-add-line" aria-hidden="true"></i> ${t('Gửi ảnh')}</a></td>
                        </tr>`).join('')}
                </tbody>
            </table>
        </div>
        <p class="budget__note">${t('Bấm tên món để mở form gửi ảnh đã điền sẵn điểm đến và món. Danh sách tự cập nhật khi có ảnh mới.')}</p>
    `
}

const GUIDE_WIDGETS = { months: monthsWidget, calendar: calendarWidget, budget: budgetWidget, family: familyWidget, rail: railWidget, shoulder: shoulderWidget, photos: photosWidget }

/* Hộp "Đi có trách nhiệm" cuối mỗi bài cẩm nang */
function responsibleGuideBox() {
    const items = [
        ['ri-train-line', t('Chặng dài có tàu: cân nhắc tàu hỏa hoặc xe khách thay máy bay – trang kế hoạch ghi CO₂ từng chặng để bạn so sánh.')],
        ['ri-calendar-check-line', t('Đi đầu hoặc cuối mùa đẹp, tránh trùng nghỉ lễ để giãn khách cho điểm đến.')],
        ['ri-home-heart-line', t('Ở, ăn và thuê hướng dẫn viên của người địa phương để tiền ở lại cộng đồng.')],
        ['ri-bear-smile-line', t('Không cưỡi voi, không xem biểu diễn động vật, không mua sản phẩm từ động vật hoang dã.')],
        ['ri-camera-line', t('Hỏi trước khi chụp ảnh người dân, ăn mặc kín đáo khi vào chùa, đền.')],
        ['ri-recycle-line', t('Mang bình nước, túi vải; mang rác ra khỏi bãi biển, đường mòn.')],
    ]
    return `
        <aside class="responsible-box" aria-labelledby="responsible-box-title">
            <h2 class="responsible-box__title" id="responsible-box-title"><i class="ri-leaf-line"></i> ${t('Đi có trách nhiệm')}</h2>
            <ul class="responsible-box__list">${items.map(([icon, text]) => `<li><i class="${icon}" aria-hidden="true"></i> ${text}</li>`).join('')}</ul>
            <p class="responsible-box__more"><a href="${trustUrl('ben-vung')}">${t('Tất cả về du lịch bền vững')} <i class="ri-arrow-right-line"></i></a></p>
        </aside>`
}

function guideSection(section, i) {
    return `
        <section class="guide-section" id="muc-${i + 1}">
            <h2 class="guide-section__title">${pickLang(section.heading)}</h2>
            ${(section.paragraphs || []).map(p => `<p>${pickLang(p)}</p>`).join('')}
            ${section.list ? `<ul class="guide-section__list">${section.list.map(item => `<li>${pickLang(item)}</li>`).join('')}</ul>` : ''}
            ${section.widget && GUIDE_WIDGETS[section.widget] ? GUIDE_WIDGETS[section.widget]() : ''}
        </section>
    `
}

/* Trang một bài cẩm nang */
function guideArticlePage(g) {
    const related = (g.related || []).map(getDestination).filter(Boolean)
    const others = GUIDES.filter(x => x.slug !== g.slug)
    const [year, month] = GUIDE_UPDATED.split('-').map(Number)
    return `
        <section class="planner-hero guide-hero">
            <div class="container">
                <nav class="breadcrumb" aria-label="Breadcrumb">
                    <a href="${homeUrl()}">${t('Trang chủ')}</a>
                    <i class="ri-arrow-right-s-line"></i>
                    <a href="${guidesIndexUrl()}">${t('Cẩm nang')}</a>
                </nav>
                <span class="guide-hero__icon"><i class="${g.icon}"></i></span>
                <h1 class="planner-hero__title">${pickLang(g.title)}</h1>
                <p class="planner-hero__text">${pickLang(g.summary)}</p>
                <p class="guide-hero__updated">${t('Cập nhật: tháng {m}/{y}', { m: month, y: year })}</p>
            </div>
        </section>

        <div class="guide container">
            <aside class="guide__toc">
                <strong>${t('Nội dung')}</strong>
                <ol>${g.sections.map((s, i) => `<li><a href="#muc-${i + 1}">${pickLang(s.heading)}</a></li>`).join('')}</ol>
            </aside>
            <article class="guide__body">
                ${g.sections.map(guideSection).join('')}
                <p class="budget__note">${t('Thông tin mang tính tham khảo và có thể thay đổi – hãy kiểm tra nguồn chính thức trước chuyến đi.')}</p>
                ${responsibleGuideBox()}
            </article>
        </div>

        ${related.length ? `
            <section class="section">
                <h2 class="section__title">${t('Điểm đến liên quan')}</h2>
                <div class="dest__grid container">${related.map(d => destinationCard(d)).join('')}</div>
            </section>
        ` : ''}

        <section class="section container">
            <h2 class="section__title">${t('Cẩm nang khác')}</h2>
            <div class="guides__grid">${others.map(guideCard).join('')}</div>
        </section>
    `
}
