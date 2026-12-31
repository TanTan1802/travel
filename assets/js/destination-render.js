/*==================== TRANG CHI TIẾT: CÁC KHỐI HTML ====================*/
/*
 * Các hàm thuần trả về chuỗi HTML – dùng chung cho trình duyệt (destination.js)
 * và script build trang tĩnh (tools/build.js).
 */
function heroSection(d) {
    return `
        <section class="dest-hero" id="top">
            <img data-wiki="${wikiAttr(heroCandidates(d))}" data-width="1920" data-priority alt="${d.name}" class="dest-hero__img">
            <div class="dest-hero__overlay"></div>

            <div class="dest-hero__content container">
                <nav class="breadcrumb" aria-label="Breadcrumb">
                    <a href="${homeUrl()}">${t('Trang chủ')}</a>
                    <i class="ri-arrow-right-s-line"></i>
                    <a href="${homeUrl(`?region=${d.region}#place`)}">${REGIONS[d.region]}</a>
                    <i class="ri-arrow-right-s-line"></i>
                    <span>${d.name}</span>
                </nav>

                <span class="dest-hero__subtitle"><i class="ri-map-pin-2-fill"></i> ${d.province} <span class="dest-hero__rating" aria-label="${t('Đánh giá')} ${d.rating.toFixed(1)} / 5"><i class="ri-star-fill" aria-hidden="true"></i> ${d.rating.toFixed(1)}</span></span>
                <h1 class="dest-hero__title">${d.name}</h1>
                <p class="dest-hero__tagline">${d.tagline}</p>
                ${destinationBadges(d).length ? `<div class="dest-hero__eco">${badgeRow(destinationBadges(d), 'dest-hero__badges')}<a class="dest-hero__why" href="#di-xanh"><i class="ri-question-line"></i> ${t('Badge này nghĩa là gì?')}</a></div>` : ''}

                <div class="dest-hero__actions">
                    <a href="#gallery" class="button button--flex">${t('Xem hình ảnh')} <i class="ri-image-line"></i></a>
                    <a href="#food" class="button button--flex button--ghost">${t('Ẩm thực')} <i class="ri-restaurant-line"></i></a>
                    ${favoriteButton(d.id, { withLabel: true })}
                </div>
            </div>
        </section>

        <div class="container">
            ${quickSummary(d)}
        </div>
    `
}

/* Điện thoại: thanh dính đáy – giá 3 ngày bên trái, "Thêm vào kế hoạch" bên phải (main.js: initStickyCta) */
function destStickyCta(d) {
    const cost = summaryCost(d)
    return `
        <div class="sticky-cta" data-sticky-cta data-after=".dest-facts" data-hide-near=".plan-cta" hidden>
            <div class="sticky-cta__info">
                <strong>${d.name}</strong>
                <span>${cost ? t('3 ngày · từ {price}', { price: formatVnd(cost.lo) }) : d.duration}</span>
            </div>
            <button type="button" class="button button--flex sticky-cta__btn" data-plan-add="${d.id}">
                <i class="ri-add-circle-line" aria-hidden="true"></i> <span class="plan-btn__short">${t('Thêm vào kế hoạch')}</span>
            </button>
        </div>`
}

/*
 * Tóm tắt "đọc trong 3 giây" ngay dưới ảnh bìa: tháng đẹp · chi phí 3 ngày / người · CO₂ đường tới (so với máy bay)
 * · đi tàu được không. Ô nào thiếu dữ liệu thật thì ghi rõ "Chưa có số liệu" thay vì ẩn (người đọc biết là thiếu).
 */
function summaryCost(d) {
    try {
        const lo = tripCost(d.id, 3, 'saving').total, hi = tripCost(d.id, 3, 'comfort').total
        return lo ? { lo, hi } : null
    } catch { return null }
}
function summaryCo2(d) {
    const arrivals = greenArrivals(d)
    const near = arrivals.length && nearestArrival(arrivals)
    if (!near) return null
    const flight = near.options.find(o => o.mode === 'flight' && !o.co2Partial)
    const ground = near.options.find(o => o.mode !== 'flight' && !o.co2Partial)
    return { hub: near.hub, low: near.options[0], flight, ground }
}
function quickSummary(d) {
    const cost = summaryCost(d)
    const co2 = summaryCo2(d)
    const station = railStationOf(d.id)
    const names = GREEN_MODE_NAMES()
    const nf = n => Math.round(n).toLocaleString(LANG === 'vi' ? 'vi-VN' : 'en-US')
    const missing = `<span class="dest-facts__missing">${t('Chưa có số liệu')}</span>`
    const co2Html = !co2 ? missing : co2.flight && co2.ground
        ? `${names[co2.ground.mode]} ${co2Text(co2.ground.co2)}
            <span class="mini-co2" aria-hidden="true"><span class="mini-co2__bar mini-co2__bar--low" style="--w:${Math.max(4, Math.round(co2.ground.co2 / co2.flight.co2 * 100))}%"></span><span class="mini-co2__bar" style="--w:100%"></span></span>
            <small class="dest-facts__note">${t('Máy bay {kg}', { kg: co2Text(co2.flight.co2) })}${co2.flight.co2 > co2.ground.co2 * 1.5 ? ` · ${t('ít hơn ~{x} lần', { x: nf(co2.flight.co2 / co2.ground.co2) })}` : ''}</small>`
        : `${names[co2.low.mode]} ${co2Text(co2.low.co2)}`
    return `
            <div class="dest-facts dest-facts--summary">
                ${fact('ri-calendar-event-line', t('Thời điểm đẹp'), d.bestTime)}
                ${fact('ri-wallet-3-line', t('3 ngày / người'), cost
                    ? `<span class="num">${formatVnd(cost.lo)} – ${formatVnd(cost.hi)}</span><small class="dest-facts__note"><a href="#itinerary">${t('Chưa gồm vé tới nơi · chi tiết')}</a></small>`
                    : missing)}
                ${fact('ri-leaf-line', co2 ? t('CO₂ từ {city}, một chiều', { city: co2.hub.name }) : t('CO₂ đường tới'), co2Html)}
                ${station
                    ? fact('ri-train-line', t('Đi tàu được'), `${t('Ga {station}', { station })}<small class="dest-facts__note">${t('Thời gian gợi ý')}: ${d.duration}</small>`)
                    : fact('ri-time-line', t('Thời gian gợi ý'), `${d.duration}<small class="dest-facts__note">${t('Chưa có ga tàu gần')}</small>`)}
            </div>`
}

function fact(icon, label, value) {
    return `
        <div class="dest-facts__item">
            <i class="${icon} dest-facts__icon"></i>
            <div>
                <span class="dest-facts__label">${label}</span>
                <span class="dest-facts__value">${value}</span>
            </div>
        </div>
    `
}

function overviewSection(d) {
    const side = d.gallery[0]
    const sideFiles = d.gallery.slice(0, 3).map(g => g.file)
    return `
        <section class="overview section" id="overview">
            <div class="overview__container container grid">
                <div class="overview__data">
                    <span class="section__subtitle">${t('Tổng quan')}</span>
                    <h2 class="section__title overview__title">${t('Vì sao nên đến {name}?', { name: d.name })}</h2>
                    ${d.description.split(/\n\s*\n/).map(x => `<p class="overview__description">${x.trim()}</p>`).join('')}

                    <h3 class="overview__highlights-title">${t('Điểm nhấn không thể bỏ lỡ')}</h3>
                    <ul class="overview__highlights">
                        ${d.highlights.map(h => `<li><i class="ri-checkbox-circle-fill"></i> ${h}</li>`).join('')}
                    </ul>

                    <div class="dest-card__tags">
                        ${d.categories.map(c => `<span class="tag">${CATEGORIES[c]}</span>`).join('')}
                    </div>
                    ${greenSummary(d)}
                </div>

                ${side ? `
                <div class="overview__img">
                    <img data-wiki="${wikiAttr(sideFiles)}" data-width="960" alt="${side.caption}" loading="lazy">
                </div>` : ''}
            </div>
        </section>
    `
}

function climateSection(d) {
    const months = Array.from({ length: 12 }, (_, i) => i + 1)
    return `
        <section class="climate section" id="climate">
            <span class="section__subtitle">${t('Thời tiết')}</span>
            <h2 class="section__title">${t('Thời tiết & mùa đẹp')}</h2>

            <div class="climate__container container">
                <div class="climate__card weather weather--loading" id="weather" aria-live="polite">
                    ${stateBlock('loading', { title: t('Đang tải thời tiết...'), lines: 4 })}
                </div>

                <div class="climate__card season">
                    <h3 class="season__title"><i class="ri-calendar-event-line"></i> ${t('Thời điểm đẹp')}: ${d.bestTime}</h3>
                    <p class="season__hint">${t('Bấm vào một tháng để xem có nên đi không')}</p>
                    <div class="season__months" role="group" aria-label="${t('Các tháng trong năm')}">
                        ${months.map(m => {
                            const best = d.bestMonths.includes(m)
                            return `<button type="button" class="season__month${best ? ' season__month--best' : ''}" data-month="${m}" aria-pressed="false"
                                        title="${t('Tháng {m}', { m: monthLabel(m) })}${best ? ` – ${t('mùa đẹp')}` : ''}">${monthShort(m)}</button>`
                        }).join('')}
                    </div>
                    <div class="season__legend">
                        <span><i class="season__dot season__dot--best"></i> ${t('Mùa đẹp')}</span>
                        <span><i class="season__dot season__dot--current"></i> ${t('Tháng hiện tại')}</span>
                        <span><i class="season__dot season__dot--selected"></i> ${t('Tháng đang xem')}</span>
                    </div>
                    <p class="season__status" data-season-status="${d.bestMonths.join(',')}" aria-live="polite"></p>
                    <div class="season__others" id="season-others"></div>
                </div>
                ${eventsCardHtml(d)}
            </div>
        </section>
    `
}

/* Lễ hội & mùa đặc sắc của điểm đến – bấm tháng trên thanh 12 tháng để làm nổi sự kiện của tháng đó */
function eventsCardHtml(d) {
    const events = destinationEvents(d.id)
    if (!events.length) return ''
    return `
        <div class="climate__card events-card">
            <h3 class="season__title"><i class="ri-flag-2-line"></i> ${t('Lễ hội & mùa đặc sắc')}</h3>
            <ul class="events__list" id="dest-events">${events.map(e => eventCardHtml(e)).join('')}</ul>
            <p class="budget__note">${t('Lễ theo âm lịch đổi ngày dương mỗi năm – kiểm tra lịch chính thức trước khi đi.')}</p>
        </div>
    `
}

function gallerySection(d) {
    const photos = [{ file: d.hero, caption: d.name }, ...d.gallery]
    return `
        <section class="gallery section" id="gallery">
            <span class="section__subtitle">${t('Hình ảnh')}</span>
            <h2 class="section__title">${t('Vẻ đẹp {name}', { name: d.name })}</h2>

            <div class="gallery__grid container">
                ${photos.map((p, i) => `
                    <button type="button" class="gallery__item${i === 0 ? ' is-featured' : ''}" data-index="${i}" aria-label="${t('Xem ảnh')}: ${p.caption}">
                        <img data-wiki="${wikiAttr(p.file)}" data-width="960" alt="" class="gallery__img" loading="lazy">
                        <span class="gallery__caption"><i class="ri-zoom-in-line"></i> ${p.caption}</span>
                    </button>
                `).join('')}
            </div>
            <p class="gallery__submit container">
                <i class="ri-camera-3-line" aria-hidden="true"></i>
                ${photos.length < 6 ? t('{name} còn ít ảnh – bạn đã chụp ở đây?', { name: d.name }) : t('Bạn có ảnh đẹp ở {name}?', { name: d.name })}
                <a href="${photoSubmitUrl(d)}" target="_blank" rel="noopener">${t('Gửi cho Việt Travel')}</a>
                · <a href="${photoGuideUrl()}">${t('Ảnh đang cần & cách gửi')}</a>
            </p>
        </section>
    `
}

function foodSection(d) {
    return `
        <section class="food section" id="food">
            <span class="section__subtitle">${t('Ẩm thực')}</span>
            <h2 class="section__title">${t('Món ngon phải thử')}</h2>

            <div class="food__grid container" tabindex="0" role="region" aria-label="${t('Ẩm thực')}">
                ${d.foods.map(f => foodCard(f, d)).join('')}
            </div>
            ${eatsBlock(d)}
        </section>
    `
}

/* Quán cụ thể nên ghé (dữ liệu PLACES) */
function eatCard(e, d) {
    return `
        <li class="eat">
            <div class="eat__head">
                <h4 class="eat__name">${e.name}</h4>
                <span class="eat__price">${priceRange(e.price)}</span>
            </div>
            <p class="eat__dish">${pickLang(e.dish)}</p>
            <a href="${mapsSearchUrl(`${e.name}, ${e.address}`)}" target="_blank" rel="noopener" class="eat__address">
                <i class="ri-map-pin-2-line"></i> ${e.address}
            </a>
            ${e.updated ? `<small class="eat__updated"><i class="ri-refresh-line"></i> ${updatedText(e.updated)}</small>` : ''}
            ${reportLinkHtml({ dest: d.name, item: e.name, details: `${e.address} · ${priceRange(e.price)}` })}
        </li>
    `
}

/* Hiện trước 4 quán, phần còn lại mở khi cần để trang không quá dài */
const EATS_VISIBLE = 4

function eatsBlock(d) {
    const places = placesOf(d.id)
    if (!places) return ''
    return `
        <div class="eats container">
            <h3 class="eats__title"><i class="ri-restaurant-2-line"></i> ${t('Quán nên ghé ở {name}', { name: d.name })}</h3>
            <ul class="eats__list">${places.eats.slice(0, EATS_VISIBLE).map(e => eatCard(e, d)).join('')}</ul>
            ${places.eats.length > EATS_VISIBLE ? `
                <details class="eats__more">
                    <summary class="button button--ghost button--flex">${t('Xem thêm {n} quán', { n: places.eats.length - EATS_VISIBLE })} <i class="ri-arrow-down-s-line"></i></summary>
                    <ul class="eats__list">${places.eats.slice(EATS_VISIBLE).map(e => eatCard(e, d)).join('')}</ul>
                </details>
            ` : ''}
            <p class="budget__note">${t('Giá tham khảo mỗi người. Bấm địa chỉ để mở Google Maps xem giờ mở cửa và đánh giá mới nhất.')}</p>
        </div>
    `
}

/* Nên ở khu nào + đặt phòng + cách đi tới */
function stayCard(s, city) {
    return `
        <article class="stay-card">
            <span class="stay-card__type stay-card__type--${s.type}">${pickLang(STAY_TYPES[s.type])}</span>
            <h3 class="stay-card__area">${s.name ? s.name : pickLang(s.area)}</h3>
            ${s.name ? `<p class="stay-card__where"><i class="ri-map-pin-line" aria-hidden="true"></i> ${pickLang(s.area)}</p>` : ''}
            ${badgeRow(certBadges(s.certifications || []), 'stay-card__badges')}
            <p class="stay-card__price">${priceRange(s.price)} <small>/ ${t('đêm')}</small></p>
            <p class="stay-card__note">${pickLang(s.note)}</p>
            <div class="book-links">${linkButtons(stayLinks(city, s.name || pickLang(s.area)))}</div>
        </article>
    `
}

/* Chỗ ở có chứng nhận bên thứ ba lên đầu, rồi Cộng đồng / Eco (Việt Travel đánh giá), rồi còn lại – cùng nhóm giữ thứ tự */
function sortStaysByGreen(stays) {
    const rank = s => {
        const certs = activeCertifications(s.certifications || [])
        return certs.some(c => CERT_SCHEMES[c.scheme].third) ? 0 : certs.length ? 1 : 2
    }
    return stays.map((s, i) => [rank(s), i, s]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2])
}

function staySection(d) {
    const places = placesOf(d.id)
    if (!places) return ''
    const travel = [
        places.airport ? { label: t('Vé máy bay tới {code}', { code: places.airport }), icon: 'ri-plane-line', url: `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights to ${places.airport}`)}` } : null,
        places.rail ? { label: t('Vé tàu (ga {station})', { station: places.rail }), icon: 'ri-train-line', url: 'https://dsvn.vn/' } : null,
        { label: t('Vé xe khách / limousine'), icon: 'ri-bus-2-line', url: affiliateUrl('https://vexere.com/') },
    ].filter(Boolean)
    return `
        <section class="stay section" id="stay">
            <span class="section__subtitle">${t('Lưu trú & đi lại')}</span>
            <h2 class="section__title">${t('Ở đâu khi đến {name}', { name: d.name })}</h2>

            <div class="stay__container container">
                <div class="stay__grid">${sortStaysByGreen(places.stays).map(s => stayCard(s, places.city)).join('')}</div>

                <div class="getthere">
                    <h3 class="getthere__title"><i class="ri-map-2-line"></i> ${t('Cách đi tới {name}', { name: d.name })}</h3>
                    <p>${pickLang(places.getThere)}</p>
                    ${hubTransportTable(d)}
                    ${typeof nearbyTreksHtml === 'function' ? nearbyTreksHtml(d) : ''}
                    ${typeof nearbyToursHtml === 'function' ? nearbyToursHtml(d) : ''}
                    ${typeof compareLinkHtml === 'function' ? compareLinkHtml(d) : ''}
                    <div class="book-links">${linkButtons(travel)}</div>
                </div>
                ${affiliateActive()
                    ? `<p class="budget__note">${t('Giá phòng tham khảo cho 2 người/đêm, cao hơn vào lễ Tết và cuối tuần.')}</p>${affiliateNote()}`
                    : `<p class="budget__note">${t('Giá phòng tham khảo cho 2 người/đêm, cao hơn vào lễ Tết và cuối tuần. Việt Travel không nhận hoa hồng từ các trang đặt chỗ.')}</p>`}
            </div>
        </section>
    `
}

function foodCard(f, d) {
    /* Thẻ chữ kiểu thực đơn nằm dưới ảnh: hiện ra khi món chưa có ảnh hoặc ảnh tải lỗi */
    return `
        <article class="food-card">
            <div class="food-card__media">
                <span class="food-card__menu"><small>${t('Đặc sản')}</small>${f.name}</span>
                ${f.file ? `<img data-wiki="${wikiAttr(f.file)}" data-width="960" alt="${f.name}" class="food-card__img" loading="lazy">` : ''}
                ${f.illustrative ? `<span class="food-card__badge" title="${f.illustrative}">${t('Ảnh minh họa')}</span>` : ''}
                <span class="food-card__price">${f.price}</span>
            </div>
            <div class="food-card__body">
                <h3 class="food-card__title">${f.name}</h3>
                <p class="food-card__desc">${f.desc}</p>
                ${f.illustrative ? `<span class="food-card__note"><i class="ri-information-line"></i> ${t('Ảnh minh họa')}: ${f.illustrative}</span>
                <a href="${foodPhotoSubmitUrl(f, d)}" target="_blank" rel="noopener" class="food-card__submit"><i class="ri-camera-line"></i> ${t('Có ảnh thật của món này? Gửi cho Việt Travel')}</a>` : ''}
            </div>
        </article>
    `
}

/*
 * Đi có trách nhiệm: lời khuyên chung theo loại điểm đến (biển, núi, di sản, thành phố, hang động)
 * + thông tin lấy từ dữ liệu (ga tàu, khu lưu trú có chứng nhận còn hiệu lực). Không nêu số liệu riêng
 * của từng nơi khi chưa có nguồn.
 */
/* build:responsible-tips – trang điểm đến tĩnh đã có sẵn khối này trong HTML, tools/build.js thay bằng {} */
const RESPONSIBLE_TIPS = {
    'bien': [
        ['ri-recycle-line', 'Mang bình nước và túi vải, hạn chế đồ nhựa dùng một lần – rác nhựa dễ trôi ra biển.'],
        ['ri-water-flash-line', 'Khi lặn ngắm san hô: không giẫm, không chạm, không bẻ; không mua đồ lưu niệm làm từ san hô, vỏ đồi mồi.'],
    ],
    'nui': [
        ['ri-camera-off-line', 'Hỏi trước khi chụp ảnh người dân, nhất là trẻ em và người lớn tuổi ở bản làng.'],
        ['ri-hand-heart-line', 'Không cho trẻ em kẹo hay tiền; muốn giúp thì mua đồ thủ công, ở homestay, thuê người dẫn đường của bản.'],
        ['ri-delete-bin-line', 'Mang rác của mình xuống núi, đi đúng đường mòn.'],
    ],
    'di-san': [
        ['ri-t-shirt-line', 'Ăn mặc kín vai và gối khi vào đền, chùa, lăng; nói khẽ ở nơi thờ tự.'],
        ['ri-forbid-line', 'Không chạm, leo trèo hay viết lên di tích, hiện vật.'],
    ],
    'thanh-pho': [
        ['ri-walk-line', 'Quãng ngắn thì đi bộ, xe đạp hoặc xe buýt thay cho xe riêng.'],
        ['ri-store-2-line', 'Ăn ở quán địa phương, mua đồ trực tiếp từ người làm nghề.'],
    ],
    'hang-dong': [
        ['ri-forbid-line', 'Không chạm vào nhũ đá – dầu trên tay làm nhũ đá đổi màu và ngừng phát triển.'],
        ['ri-footprint-line', 'Đi đúng lối, theo người hướng dẫn; không để lại rác hay vẽ lên vách hang.'],
    ],
}
/* /build:responsible-tips */
const RESPONSIBLE_MAX_TIPS = 4

/* Lấy lần lượt lời khuyên thứ nhất của mỗi loại, rồi thứ hai… (tối đa 4) để điểm đến nhiều loại vẫn đủ đa dạng */
function responsibleTips(d) {
    const lists = d.categories.map(c => RESPONSIBLE_TIPS[c] || [])
    const out = []
    for (let i = 0; out.length < RESPONSIBLE_MAX_TIPS && lists.some(l => l[i]); i++) {
        lists.forEach(l => { if (l[i] && out.length < RESPONSIBLE_MAX_TIPS && !out.some(x => x[1] === l[i][1])) out.push(l[i]) })
    }
    return out
}

/* CO₂ / người từ Hà Nội và TP.HCM theo từng cách đi (thấp → cao); trang không có dữ liệu đi lại thì bỏ qua */
function greenArrivals(d) {
    try {
        return ['ha-noi', 'sai-gon'].filter(id => id !== d.id).map(getDestination).filter(Boolean)
            .filter(hub => distanceKm(hub, d) > 30)
            .map(hub => ({
                hub,
                km: distanceKm(hub, d),
                options: transportOptions(hub, d, 'saving').options
                    .filter((o, i, all) => all.findIndex(x => x.mode === o.mode) === i && o.co2 != null)
                    .sort((a, b) => a.co2 - b.co2),
            }))
            .filter(x => x.options.length)
    } catch {
        return []
    }
}

const GREEN_MODE_NAMES = () => ({ flight: t('Máy bay'), train: t('Tàu hỏa'), road: t('Xe khách'), boat: t('Tàu cao tốc') })
const GREEN_MODE_ICONS = { flight: 'ri-plane-line', train: 'ri-train-line', road: 'ri-bus-2-line', boat: 'ri-ship-line' }
/* Hub mặc định: gần điểm đến hơn (Sa Pa → Hà Nội, Phú Quốc → TP.HCM) */
const nearestArrival = arrivals => [...arrivals].sort((a, b) => a.km - b.km)[0]
/* Cách đi ít CO₂ nhất có thể so sánh: chỉ khi có ≥ 2 cách và cách thấp nhất tính đủ (không có đoạn tàu thủy) */
const bestArrival = options => (options.length > 1 && !options[0].co2Partial ? options[0] : null)
const certifiedStays = d => ((placesOf(d.id) || {}).stays || []).map(s => activeCertifications(s.certifications || [])).filter(l => l.length)

/* Dải tóm tắt "Đi xanh" cuối mục Tổng quan: tối đa 3 ô, ô nào thiếu dữ liệu thật thì ẩn */
function greenSummary(d) {
    const station = railStationOf(d.id)
    const arrivals = greenArrivals(d)
    const near = arrivals.length && nearestArrival(arrivals)
    const stays = certifiedStays(d).length
    if (!station && !near) return ''
    const names = GREEN_MODE_NAMES()
    const low = near && near.options[0]
    const cell = (icon, html, cls = '') => `<li class="green-summary__item${cls}"><i class="${icon}" aria-hidden="true"></i> <span>${html}</span></li>`
    return `
                    <div class="green-summary">
                        <ul class="green-summary__list">
                            ${station ? cell('ri-train-line', t('Có ga {station}', { station })) : ''}
                            ${low ? cell('ri-leaf-line', `${t('Từ {city}', { city: near.hub.name })}: ${names[low.mode].toLocaleLowerCase(LANG)} ${co2Text(low.co2)}${low.co2Partial ? '*' : bestArrival(near.options) ? ` <small>(${t('ít nhất')})</small>` : ''}`) : ''}
                            ${stays ? cell('ri-shield-check-line', `<a href="#stay">${t('{n} chỗ ở có chứng nhận', { n: stays })}</a>`, ' green-summary__item--ok') : cell('ri-hotel-line', t('Chưa có chỗ ở xanh xác minh'), ' green-summary__item--muted')}
                        </ul>
                        <a class="green-summary__more" href="#di-xanh">${t('Xem đi xanh')} <i class="ri-arrow-right-line" aria-hidden="true"></i></a>
                    </div>`
}

/* Planner dựng sẵn: đi và về hub bằng tàu hỏa (ke-hoach đọc p / o / t – planFromQuery trong planner.js) */
/* Số ngày như planDefaultDays (favorites.js – không có lúc build): số lớn nhất trong "2 – 3 ngày", tối đa 3 */
const planStopDays = d => Math.min(3, Math.max(1, ...(String(d.duration || '').match(/\d+/g) || ['2']).map(Number)))
const trainPlanUrl = (hub, d) => plannerUrl(`?p=${d.id}.${planStopDays(d)}&o=${hub.id}&t=${hub.id}.${d.id}.t,${d.id}.${hub.id}.t`)

/* Một hub: thanh ngang CO₂ từng cách đi (thanh dài nhất = 100%), câu so sánh với máy bay, nút đi tàu */
function co2Panel(d, { hub, options }, station, active) {
    const names = GREEN_MODE_NAMES()
    const max = Math.max(...options.map(o => o.co2))
    const best = bestArrival(options)
    const flight = options.find(o => o.mode === 'flight' && !o.co2Partial)
    const ground = options.find(o => o.mode !== 'flight' && !o.co2Partial)
    const saved = flight && ground ? Math.round(flight.co2 - ground.co2) : 0
    const train = station && options.some(o => o.mode === 'train' && !o.co2Partial)
    const row = o => `
                        <li class="co2-bar${o === best ? ' co2-bar--best' : ''}${o.co2Partial ? ' co2-bar--partial' : ''}">
                            <span class="co2-bar__label"><i class="${GREEN_MODE_ICONS[o.mode]}" aria-hidden="true"></i> ${names[o.mode]}</span>
                            <span class="co2-bar__track" aria-hidden="true"><span class="co2-bar__fill" style="--w:${Math.max(2, Math.round((o.co2 / max) * 100))}%"></span></span>
                            <span class="co2-bar__value">${co2Text(o.co2)}${o.co2Partial ? '*' : ''}${o === best ? ` <small class="co2-bar__tag">${t('ít nhất')}</small>` : ''}</span>
                        </li>`
    return `
                <div class="co2-panel${active ? ' co2-panel--active' : ''}" id="co2-${hub.id}" data-co2-panel="${hub.id}" role="tabpanel" aria-label="${t('Từ {city}', { city: hub.name })}">
                    <p class="co2-panel__hub">${t('Từ {city}', { city: hub.name })}</p>
                    <ul class="co2-bars">${options.map(row).join('')}</ul>
                    ${saved > 0 ? `<p class="co2-panel__compare">${t('Đi {mode} thay máy bay: ít hơn ~{n} kg CO₂e mỗi người, một chiều.', { mode: names[ground.mode].toLocaleLowerCase(LANG), n: saved.toLocaleString(LANG === 'vi' ? 'vi-VN' : 'en-US') })}</p>` : ''}
                    <p class="co2-panel__actions">
                        ${train ? `<a class="button button--flex button--eco" href="${trainPlanUrl(hub, d)}" data-train-plan><i class="ri-train-line" aria-hidden="true"></i> ${t('Lên kế hoạch đi tàu')}</a>` : ''}
                        <a href="${routeUrl(hub.id, d.id)}">${t('Xem cách đi')} <i class="ri-arrow-right-line" aria-hidden="true"></i></a>
                    </p>
                </div>`
}

function responsibleBlock(d) {
    const station = railStationOf(d.id)
    const certified = certifiedStays(d)
    const until = certified.flat().map(certUntil).sort().pop()
    const page = slug => `${SITE_ROOT}${LANG_PREFIX}${slug}/index.html`
    const li = (icon, html, attrs = '') => `<li class="tip-item responsible__item"${attrs}><i class="${icon}" aria-hidden="true"></i> <span>${html}</span></li>`
    const arrivals = greenArrivals(d)
    const near = arrivals.length && nearestArrival(arrivals)
    const tabs = arrivals.length > 1 ? `
                <div class="co2-tabs" role="tablist" aria-label="${t('Đi từ')}">
                    ${arrivals.map(a => `<button type="button" role="tab" class="co2-tabs__btn" data-co2-hub="${a.hub.id}" aria-controls="co2-${a.hub.id}" aria-selected="${a === near}">${t('Từ {city}', { city: a.hub.name })}</button>`).join('')}
                </div>` : ''
    const getThere = `
                ${station ? `<p class="co2-rail"><i class="ri-train-line" aria-hidden="true"></i> ${t('Có tàu hỏa tới ga {station}', { station })} · <a href="https://dsvn.vn/" target="_blank" rel="noopener">${t('Vé tàu (dsvn.vn)')} <i class="ri-arrow-right-up-line" aria-hidden="true"></i></a></p>` : ''}
                ${arrivals.length ? `<div class="co2-compare" data-co2-default="${near.hub.id}">${tabs}<div class="co2-panels">${arrivals.map(a => co2Panel(d, a, station, a === near)).join('')}</div></div>` : ''}`
    const stay = certified.length
        ? li('ri-shield-check-line', `<a href="#stay">${t('{n} khu lưu trú có chứng nhận xanh còn hiệu lực', { n: certified.length })}</a>`, ` data-until="${until}"`)
        : li('ri-hotel-line', `${t('Chưa có chỗ ở có chứng nhận đã xác minh')}. <a href="${reportUrl({ dest: d.name, item: t('Gợi ý chỗ ở xanh') })}" target="_blank" rel="noopener">${t('Gợi ý cho chúng tôi')}</a>`)
    const tips = responsibleTips(d).map(([icon, text]) => li(icon, t(text)))
    const group = (title, items) => (items.length ? `<h4 class="responsible__group">${title}</h4><ul class="tips__list">${items.join('')}</ul>` : '')
    return `
            <div class="tips responsible container" id="di-xanh">
                <h3 class="tips__title"><i class="ri-leaf-line"></i> ${t('Đi xanh ở {dest}', { dest: d.name })}</h3>
                ${station || arrivals.length ? `<h4 class="responsible__group">${t('Đến bằng gì')}</h4>${getThere}` : ''}
                ${group(t('Ở đâu'), [stay])}
                ${group(t('Ứng xử'), tips)}
                <p class="responsible__more">
                    ${arrivals.length ? `${t('CO₂e ước tính / người, một chiều; * chưa gồm phần đi tàu thủy.')} <a href="${page('cach-tinh-chi-phi')}#co2">${t('Cách tính CO₂')}</a> ·` : ''}
                    <a href="${page('cam-ket')}">${t('Cam kết của Việt Travel')}</a> ·
                    <a href="${page('tieu-chi-badge')}">${t('Tiêu chí badge')}</a>
                </p>
            </div>`
}

function activitiesSection(d) {
    return `
        <section class="activities section" id="activities">
            <span class="section__subtitle">${t('Vui chơi')}</span>
            <h2 class="section__title">${t('Trải nghiệm đáng nhớ')}</h2>

            <div class="activities__grid container" tabindex="0" role="region" aria-label="${t('Trải nghiệm')}">
                ${d.activities.map(a => `
                    <article class="activity-card">
                        <span class="activity-card__icon"><i class="${a.icon}"></i></span>
                        <h3 class="activity-card__title">${a.title}</h3>
                        <p class="activity-card__desc">${a.desc}</p>
                    </article>
                `).join('')}
            </div>

            ${d.tips.length ? `
            <div class="tips container">
                <h3 class="tips__title"><i class="ri-lightbulb-flash-line"></i> ${t('Kinh nghiệm du lịch')}</h3>
                <ul class="tips__list">
                    ${d.tips.map(t => `<li class="tip-item">${t}</li>`).join('')}
                </ul>
            </div>` : ''}

            ${responsibleBlock(d)}

            <div class="packing-block container" id="packing" data-dest="${d.id}">
                <h3 class="tips__title"><i class="ri-luggage-cart-line"></i> <span data-packing-title>${t('Đồ cần mang')}</span></h3>
                <p class="packing-block__hint">${t('Tự gợi ý theo điểm đến và tháng đi (chọn ngày khởi hành ở phần Lịch trình để đổi tháng). Đánh dấu để ghi nhớ món đã chuẩn bị.')}</p>
                <div data-packing-slot></div>
            </div>

            <p class="report-page container">
                <i class="ri-feedback-line"></i> ${t('Thấy giá vé, giờ mở cửa hay quán đã thay đổi?')}
                ${reportLinkHtml({ dest: d.name, item: t('Thông tin chung') })}
            </p>
        </section>
    `
}

const tourLabel = n => t('{n} ngày {m} đêm', { n, m: n - 1 })

/*
 * Công cụ của một ngày: lộ trình trên Google Maps (luôn có) + ngày, dự báo thời tiết và link
 * Google Calendar (hiện khi người dùng chọn ngày khởi hành – điền bởi destination.js).
 */
function dayToolsHtml(d, dayIndex) {
    const route = dayRouteUrl(d.id, dayIndex)
    return `
        <div class="day-tools" data-day-offset="${dayIndex}">
            <span class="day-tools__date" data-day-date hidden></span>
            <span class="day-tools__forecast" data-forecast-dest="${d.id}"></span>
            <span class="day-tools__links">
                ${route ? `<a href="${route}" target="_blank" rel="noopener" class="day-tools__link"><i class="ri-route-line"></i> ${t('Lộ trình trên Google Maps')}</a>` : ''}
                <a href="#" target="_blank" rel="noopener" class="day-tools__link" data-gcal hidden><i class="ri-calendar-event-line"></i> ${t('Thêm ngày này vào Google Calendar')}</a>
            </span>
        </div>
    `
}

/*
 * Các ngày của mọi tour dùng chung một bộ (tour 3/4 ngày = 3/4 ngày đầu của tour dài nhất) nên chỉ
 * render một lần: ngày ngoài tour đang chọn được ẩn (itinerary__panel--off). Mục cuối ngày có hai
 * dạng – "Về nghỉ" hoặc "Kết thúc tour" (data-end) – khi ngày đó là ngày cuối của một tour ngắn hơn.
 * n: tour hiển thị mặc định; lengths: các tour có thể chọn. destination.js chuyển tour bằng setTourLength().
 */
function tourDaysHtml(d, plan, n, lengths = [n]) {
    const days = plan.days.slice(0, Math.max(n, ...lengths))
    return `
        <div class="itinerary__tabs" role="tablist" aria-label="${t('Chọn ngày')}">
            ${days.map((day, i) => `
                <button type="button" class="itinerary__tab${i === 0 ? ' itinerary__tab--active' : ''}" role="tab"
                        id="tour-tab-${i}" aria-controls="tour-panel-${i}" aria-selected="${i === 0}" data-day="${i}"${i < n ? '' : ' hidden'}>
                    <span>${t('Ngày {n}', { n: i + 1 })}</span>
                    <small>${day.title}</small>
                </button>
            `).join('')}
        </div>

        ${days.map((day, i) => `
            <div class="itinerary__panel${i < n ? '' : ' itinerary__panel--off'}" role="tabpanel" id="tour-panel-${i}" aria-labelledby="tour-tab-${i}"${i === 0 ? '' : ' hidden'}>
                <h3 class="itinerary__day-title">${t('Ngày {n}', { n: i + 1 })}: ${day.title}</h3>
                ${dayToolsHtml(d, i)}
                ${dayTimelineHtml(tourDayEntries(d, i, day, n, lengths))}
            </div>
        `).join('')}
    `
}

/* Timeline một ngày trong khối tour dùng chung: kèm cả hai dạng mục cuối ngày nếu cần */
function tourDayEntries(d, i, day, n, lengths) {
    const endsTour = lengths.includes(i + 1)
    const continues = lengths.some(len => len > i + 1)
    const entries = dayTimeline(d.id, i, day, { last: !continues })
    if (!endsTour || !continues) return entries
    const end = dayTimeline(d.id, i, day, { last: true }).pop()
    const rest = entries.pop()
    const isLast = i === n - 1
    return [...entries, { ...rest, end: 'more', hidden: isLast }, { ...end, end: 'last', hidden: !isLast }]
}

/* Chi phí tour: hai mức chọn được, mỗi mức có bảng chi tiết từng khoản */
const BUDGET_TIERS = [
    { tier: 'saving', label: () => t('Tiết kiệm'), desc: () => t('Homestay, ăn quán địa phương, xe máy') },
    { tier: 'comfort', label: () => t('Thoải mái'), desc: () => t('Khách sạn 3–4 sao, nhà hàng, Grab') },
]

function budgetBlock(d, n, hidden = false) {
    const costs = Object.fromEntries(BUDGET_TIERS.map(({ tier }) => [tier, tripCost(d.id, n, tier)]))
    return `
        <div class="budget" data-tour-len="${n}"${hidden ? ' hidden' : ''}>
            <div class="budget__head">
                <h3 class="budget__title"><i class="ri-wallet-3-line"></i> ${t('Chi phí ước tính')}</h3>
                <span class="budget__meta">${t('Mỗi người')} · ${tourLabel(n)}</span>
            </div>
            <div class="budget__options" role="group" aria-label="${t('Mức chi tiêu')}">
                ${BUDGET_TIERS.map(({ tier, label, desc }, i) => `
                    <button type="button" class="budget__option${i === 0 ? ' budget__option--active' : ''}" data-budget-tier="${tier}" aria-pressed="${i === 0}">
                        <span class="budget__label">${label()}</span>
                        <strong class="budget__price">${priceHtml(costs[tier].total)}</strong>
                        <small class="budget__desc">${desc()}</small>
                        <em class="budget__more">${t('Xem chi tiết')} <i class="ri-arrow-down-s-line"></i></em>
                    </button>
                `).join('')}
            </div>
            ${BUDGET_TIERS.map(({ tier, label }, i) => `
                <div class="budget__detail" data-budget-detail="${tier}"${i === 0 ? '' : ' hidden'}>
                    <p class="budget__detail-title">${t('Chi tiết mức {tier}', { tier: label().toLowerCase() })}</p>
                    ${costBreakdownHtml(costs[tier])}
                </div>
            `).join('')}
            <a class="budget__link" href="${costUrl(d.id, n)}"><i class="ri-calculator-line"></i> ${t('Chi phí {tour} kèm vé khứ hồi từ Hà Nội, Đà Nẵng, Sài Gòn', { tour: tourLabel(n) })}</a>
        </div>
    `
}

function itinerarySection(d) {
    const plan = typeof ITINERARIES !== 'undefined' && ITINERARIES[d.id]
    if (!plan) return ''
    const lengths = (typeof TOUR_LENGTHS !== 'undefined' ? TOUR_LENGTHS : [plan.days.length])
        .filter(n => n <= plan.days.length)
    const first = lengths[0]

    return `
        <section class="itinerary section" id="itinerary">
            <span class="section__subtitle">${t('Lịch trình tour')}</span>
            <h2 class="section__title">${t('Lịch trình tour {name}', { name: d.name })}</h2>

            <div class="itinerary__container container">
                <div class="print-only print-header">
                    <strong>${t('Lịch trình tour {name}', { name: d.name })}</strong>
                    <p>Việt Travel · ${d.province} · ${t('Thời điểm đẹp')}: ${d.bestTime}</p>
                    <p class="print-url"></p>
                </div>
                <div class="trip-date">
                    <label class="trip-date__label" for="tour-start"><i class="ri-calendar-event-line"></i> ${t('Ngày khởi hành')}</label>
                    <input type="date" id="tour-start" class="planner__select trip-date__input">
                    <small class="trip-date__hint">${t('Chọn ngày để xem dự báo thời tiết từng ngày và thêm lịch trình vào lịch của bạn.')}</small>
                    <ul class="trip-alerts events__list" id="tour-alerts" hidden></ul>
                </div>

                <div class="tour-picker" role="tablist" aria-label="${t('Chọn tour')}">
                    ${lengths.map((n, i) => `
                        <button type="button" class="tour-picker__btn${i === 0 ? ' tour-picker__btn--active' : ''}" role="tab"
                                aria-selected="${i === 0}" aria-controls="tour-plan" data-tour="${n}">
                            <strong>${tourLabel(n)}</strong>
                            <small>${t('từ {price}', { price: formatVnd(tripCost(d.id, n, 'saving').total) })}</small>
                        </button>
                    `).join('')}
                </div>

                <div class="tour" id="tour-plan" data-tour="${first}">
                    <div class="tour__toolbar">
                        ${lengths.map(n => `
                            <p class="tour__summary" data-tour-len="${n}"${n === first ? '' : ' hidden'}><i class="ri-route-line"></i> ${tourLabel(n)} · ${plan.days.slice(0, n).map(day => day.title).join(' → ')}</p>
                        `).join('')}
                        <div class="tour__buttons">
                            <button type="button" class="tour__expand" data-expanded="false">
                                <i class="ri-list-check-2"></i> <span>${t('Xem tất cả các ngày')}</span>
                            </button>
                            <button type="button" class="tour__expand" data-tour-action="print" aria-label="${t('In / PDF: {tour}', { tour: tourLabel(first) })}">
                                <i class="ri-printer-line"></i> <span>${t('In / PDF')}</span>
                            </button>
                            <button type="button" class="tour__expand" data-tour-action="ics" aria-label="${t('Thêm vào lịch: {tour} (.ics)', { tour: tourLabel(first) })}">
                                <i class="ri-calendar-2-line"></i> <span>${t('Thêm vào lịch')}</span>
                            </button>
                            <button type="button" class="tour__expand" data-tour-action="share" aria-label="${t('Chia sẻ lịch trình')}">
                                <i class="ri-share-line"></i> <span>${t('Chia sẻ')}</span>
                            </button>
                        </div>
                    </div>

                    ${tourDaysHtml(d, plan, first, lengths)}

                    ${lengths.map(n => budgetBlock(d, n, n !== first)).join('')}
                </div>

                <p class="budget__note">${t('Chưa gồm vé máy bay/tàu xe tới {name}. Giá tham khảo, thay đổi theo mùa.', { name: d.name })}</p>

                <p class="budget__note"><i class="ri-ticket-2-line"></i> <a href="${SITE_ROOT}${LANG_PREFIX}diem-den/${d.id}/gia-ve/index.html">${t('Bảng giá vé & giờ mở cửa các điểm tham quan ở {name}', { name: d.name })}</a></p>

                <div class="plan-cta">
                    <p><i class="ri-route-line"></i> ${t('Muốn đi nhiều nơi trong một chuyến? Ghép {name} với các điểm đến khác.', { name: d.name })}</p>
                    <button type="button" class="button button--flex plan-btn" data-plan-add="${d.id}">
                        <i class="ri-add-circle-line"></i> <span class="plan-btn__label">${t('Thêm vào kế hoạch chuyến đi')}</span>
                    </button>
                </div>
            </div>
        </section>
    `
}

function locationSection(d) {
    const nearby = nearestDestinations(d, 3)
    return `
        <section class="location section" id="location">
            <span class="section__subtitle">${t('Vị trí')}</span>
            <h2 class="section__title">${t('Bản đồ & điểm lân cận')}</h2>

            <div class="location__container container">
                <div class="location__map" id="dest-map" role="region" aria-label="${t('Bản đồ')} ${d.name}"></div>

                <div class="location__side">
                    <h3 class="location__title">${t('Gần {name}', { name: d.name })}</h3>
                    <ul class="location__nearby">
                        ${nearby.map(({ d: n, km }) => `
                            <li>
                                <a href="${destinationUrl(n.id)}" class="nearby-item">
                                    <span class="nearby-item__media">
                                        <img data-wiki="${wikiAttr(heroCandidates(n))}" data-width="500" alt="${n.name}" loading="lazy">
                                    </span>
                                    <span class="nearby-item__body">
                                        <strong>${n.name}</strong>
                                        <small>${n.province}</small>
                                    </span>
                                    <span class="nearby-item__distance">~${Math.round(km)} km</span>
                                </a>
                            </li>
                        `).join('')}
                    </ul>
                    <a href="https://www.google.com/maps/dir/?api=1&amp;destination=${d.lat},${d.lng}" target="_blank" rel="noopener" class="button button--flex location__directions">
                        <i class="ri-direction-line"></i> ${t('Chỉ đường Google Maps')}
                    </a>
                </div>
            </div>
        </section>
    `
}

function communityPhotoHtml(p) {
    const src = size => `${SITE_ROOT}assets/img/community/${p.base}-${size}.webp`
    return `
        <figure class="community-photo">
            <img src="${src(960)}" srcset="${src(480)} 480w, ${src(960)} 960w, ${src(1920)} 1920w"
                 sizes="(max-width: 576px) calc(100vw - 32px), 360px" width="${p.w}" height="${p.h}" alt="${pickLang(p.caption)}" loading="lazy">
            <figcaption>${pickLang(p.caption)} <small>· ${t('Ảnh: {author}', { author: p.author })} (${p.license})</small></figcaption>
        </figure>
    `
}

/* Cộng đồng: ảnh người đọc gửi (đã duyệt) + bình luận/đánh giá bằng Giscus (khi đã cấu hình) */
function commentsSection(d) {
    const photos = (typeof COMMUNITY_PHOTOS !== 'undefined' ? COMMUNITY_PHOTOS : []).filter(p => p.dest === d.id)
    const comments = typeof giscusEnabled !== 'undefined' && giscusEnabled()
    return `
        <section class="comments section" id="comments">
            <span class="section__subtitle">${t('Cộng đồng')}</span>
            <h2 class="section__title">${t('Chia sẻ trải nghiệm của bạn')}</h2>
            <div class="comments__container container">
                <h3 class="community__title"><i class="ri-camera-3-line"></i> ${t('Ảnh từ người đọc')}</h3>
                ${photos.length
                    ? `<div class="community__photos">${photos.map(communityPhotoHtml).join('')}</div>`
                    : `<p class="comments__intro">${t('Chưa có ảnh nào – hãy là người đầu tiên chia sẻ khoảnh khắc ở {name}!', { name: d.name })}</p>`}
                <a href="${photoSubmitUrl(d)}" target="_blank" rel="noopener" class="button button--flex community__submit">
                    <i class="ri-image-add-line"></i> ${t('Gửi ảnh của bạn')}
                </a>
                <p class="community__how"><a href="${photoGuideUrl()}">${t('Ảnh được duyệt và ghi công thế nào?')}</a></p>
                ${comments ? `
                    <h3 class="community__title"><i class="ri-chat-smile-2-line"></i> ${t('Cảm nhận & đánh giá')}</h3>
                    <p class="comments__intro">${t('Bạn đã đến {name}? Hãy để lại cảm nhận, mẹo hay câu hỏi – và thả cảm xúc để đánh giá nhé!', { name: d.name })}</p>
                    <div class="giscus" id="giscus" data-term="${d.id}"></div>
                ` : ''}
            </div>
        </section>
    `
}

function relatedSection(d) {
    /* Các điểm đến cùng vùng, bỏ qua những điểm đã có trong "lân cận" */
    const nearbyIds = nearestDestinations(d, 3).map(n => n.d.id)
    const related = DESTINATIONS
        .filter(x => x.region === d.region && x.id !== d.id && !nearbyIds.includes(x.id))
        .slice(0, 3)
    if (!related.length) return ''
    return `
        <section class="related section" id="related">
            <span class="section__subtitle">${t('Gợi ý')}</span>
            <h2 class="section__title">${t('Điểm đến khác ở {region}', { region: REGIONS[d.region] })}</h2>

            <div class="dest__grid container">
                ${related.map(x => destinationCard(x)).join('')}
            </div>

            <div class="related__more">
                <a href="${homeUrl('#place')}" class="button button--flex">${t('Xem tất cả điểm đến')} <i class="ri-arrow-right-line"></i></a>
            </div>
        </section>
    `
}

function notFoundSection() {
    return `
        <section class="dest-notfound section">
            <div class="container">
                <i class="ri-map-pin-line dest-notfound__icon"></i>
                <h1 class="section__title">${t('Không tìm thấy điểm đến')}</h1>
                <p>${t('Điểm đến bạn tìm không tồn tại hoặc đã bị đổi tên.')}</p>
                <a href="${homeUrl('#place')}" class="button">${t('Quay lại danh sách điểm đến')}</a>
            </div>
        </section>
    `
}

/* Toàn bộ nội dung trang của một điểm đến */
/* Mục lục cố định dưới thanh menu: nhảy nhanh giữa các phần của trang (chỉ các phần có nội dung) */
function destNav(d) {
    const items = [
        ['overview', t('Tổng quan')],
        ['climate', t('Thời tiết')],
        ['gallery', t('Hình ảnh')],
        ['food', t('Ẩm thực')],
        ['activities', t('Vui chơi')],
        ['di-xanh', t('Đi xanh')],
        placesOf(d.id) && ['stay', t('Lưu trú & đi lại')],
        typeof ITINERARIES !== 'undefined' && ITINERARIES[d.id] && ['itinerary', t('Lịch trình')],
        ['location', t('Bản đồ')],
    ].filter(Boolean)
    return `
        <nav class="dest-nav" id="dest-nav" aria-label="${t('Mục lục trang')}">
            <div class="dest-nav__inner container">
                ${items.map(([id, label]) => `<a href="#${id}" class="dest-nav__link" data-nav="${id}">${label}</a>`).join('')}
            </div>
        </nav>
    `
}

function renderDestinationPage(d) {
    return [
        heroSection(d),
        destNav(d),
        overviewSection(d),
        climateSection(d),
        gallerySection(d),
        foodSection(d),
        activitiesSection(d),
        staySection(d),
        itinerarySection(d),
        locationSection(d),
        commentsSection(d),
        relatedSection(d),
        destStickyCta(d),
    ].join('')
}
