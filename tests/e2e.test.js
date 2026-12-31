/*
 * Test giao diện bằng trình duyệt thật (Playwright + Chromium).   Chạy:  npm run test:e2e
 * Lần đầu cần cài trình duyệt:  npx playwright install chromium
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { startServer, setupRoutes, builtPages } = require('./helpers')

/* SITE_CONFIG trong assets/js/config.js – test theo tính năng đang bật thật */
function siteConfig() {
    const vm = require('vm')
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'assets/js/config.js'), 'utf8')
    return vm.runInNewContext(`${src};SITE_CONFIG`)
}

let server, browser

test.before(async () => {
    server = await startServer()
    /* CHROMIUM_PATH: dùng Chromium có sẵn trên máy thay vì bản Playwright tải về */
    browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
})

test.after(async () => {
    await browser?.close()
    await server?.close()
})

/* Trang mới với tài nguyên ngoài đã được giả lập; trả về trang + danh sách lỗi thu được */
async function openPage(url, { viewport = { width: 1280, height: 900 }, geolocation = null, theme = '' } = {}) {
    const context = await browser.newContext({ viewport, serviceWorkers: 'block', reducedMotion: theme ? 'reduce' : 'no-preference', ...(geolocation ? { geolocation, permissions: ['geolocation'] } : {}) })
    /* theme: 'dark' / 'light' – giống người dùng đã bấm nút đổi giao diện */
    if (theme) await context.addInitScript(value => { try { localStorage.setItem('selected-theme', value) } catch { /* bỏ qua */ } }, theme)
    await setupRoutes(context)
    /* grantPermissions thay thế quyền của origin nên phải kèm cả geolocation nếu cần */
    await context.grantPermissions(['clipboard-read', 'clipboard-write', ...(geolocation ? ['geolocation'] : [])], { origin: server.url.replace(/\/$/, '') })
    /* Ghi nhận lệnh in thay vì mở hộp thoại in */
    await context.addInitScript(() => {
        window.print = () => { window.__printed = { count: (window.__printed?.count || 0) + 1, bodyClass: document.body.className } }
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(`JS: ${e.message}`))
    page.on('response', r => {
        if (r.status() >= 400 && r.url().startsWith(server.url)) errors.push(`${r.status()} ${r.url().replace(server.url, '/')}`)
    })
    await page.goto(server.url + url)
    /* Trang kế hoạch tải dữ liệu từng điểm đến sau khi mở (aria-busy) – chờ vẽ xong */
    if (url.includes('ke-hoach/')) await page.waitForSelector('#planner-page:not([aria-busy])')
    return { page, errors, close: () => context.close() }
}

test('mọi trang tải không có lỗi JS và không thiếu tài nguyên nội bộ', async () => {
    const problems = []
    /* ko/zh/ja dùng chung mã + bundle với en: chỉ kiểm tra mỗi loại trang một mẫu cho nhanh */
    const sample = /^(ko|zh|ja)\/(index\.html|ke-hoach\/|cam-nang\/index|diem-den\/hue\/|thang\/1\/|chu-de\/bien\/)/
    for (const rel of builtPages().filter(p => !/^(ko|zh|ja)\//.test(p) || sample.test(p))) {
        const { page, errors, close } = await openPage(rel)
        await page.waitForLoadState('networkidle')
        if (errors.length) problems.push(`${rel}: ${errors.join('; ')}`)
        await close()
    }
    assert.deepEqual(problems, [])
})

test('trang chủ: tìm kiếm, lọc vùng miền, lọc tháng, yêu thích', async () => {
    const { page, errors, close } = await openPage('index.html')
    /* Số kết quả sau lọc (lưới chỉ hiện từng trang 8 thẻ để trang không quá dài) */
    const count = async () => Number(await page.$eval('#dest-grid', g => g.dataset.results))
    const cards = async () => page.$$eval('#dest-grid .dest-card', a => a.length)
    const total = await count()
    assert.ok(total >= 20, `chỉ có ${total} điểm đến`)
    assert.equal(await cards(), 8, 'ban đầu chỉ hiện 8 thẻ')
    await page.click('#explore-more')
    assert.equal(await cards(), 16, 'bấm xem thêm phải hiện thêm 8 thẻ')
    await page.click('#explore-all')
    assert.equal(await cards(), total, 'xem tất cả phải hiện đủ')
    assert.ok(await page.isHidden('#explore-more-wrap'), 'hết thẻ thì ẩn nút xem thêm')

    /* Điểm đến nổi bật: thanh cuộn ngang thay Swiper */
    assert.equal(await page.evaluate(() => typeof Swiper), 'undefined', 'không còn tải Swiper')
    assert.ok(await page.$$eval('#discover-list .discover__card', a => a.length) >= 5)

    /* Đi đâu tháng này: thẻ điểm đến đúng mùa, bấm "xem tất cả" thì lọc theo tháng hiện tại */
    assert.equal(await page.$('video'), null, 'trang chủ không còn video mẫu')
    const month = new Date().getMonth() + 1
    assert.ok(await page.$$eval('#season-list .dest-card', a => a.length) >= 1, 'cần gợi ý điểm đến theo tháng')
    /* Lễ hội trong tháng: dữ liệu không nằm trong gói JS trang chủ, chỉ tải (home-events/vi.json) khi cuộn gần tới mục */
    assert.equal(await page.evaluate(() => typeof EVENTS), 'undefined', 'trang chủ không gộp data/events.js')
    const homeEvents = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'assets/js/data/home-events/vi.json'), 'utf8'))
    const hasEvents = homeEvents.events.some(e => (e.months ? e.months.includes(month) : month >= Number(e.dates[0].slice(0, 2)) && month <= Number(e.dates[1].slice(0, 2))))
    await page.$eval('#season', el => el.scrollIntoView())
    if (hasEvents) await page.waitForSelector('#season-events:not([hidden]) .event-tag')
    else await page.waitForTimeout(300)
    assert.equal(await page.isVisible('#season-events'), hasEvents)
    await page.click('#season-more')
    assert.equal(await page.$eval('#month-filter', s => s.value), String(month))
    assert.ok((await count()) < total, 'bấm xem tất cả phải lọc theo tháng')
    await page.selectOption('#month-filter', '0')

    await page.fill('#explore-search', 'phở')
    assert.ok((await count()) >= 1 && (await count()) < total, 'tìm "phở" phải thu hẹp kết quả')
    await page.fill('#explore-search', 'xyzkhongtontai')
    assert.ok(await page.isVisible('#explore-empty'), 'phải hiện thông báo không có kết quả')
    await page.fill('#explore-search', '')

    await page.click('#region-filters .chip[data-value="nam"]')
    const south = await page.$$eval('#dest-grid .dest-card__region', a => a.map(x => x.textContent.trim()))
    assert.ok(south.length && south.every(r => r === 'Miền Nam'), 'lọc Miền Nam sai')
    assert.ok(await page.isVisible('#filter-reset'), 'phải hiện nút xóa bộ lọc khi đang lọc')
    await page.click('#filter-reset')
    assert.equal(await count(), total, 'xóa bộ lọc phải hiện lại tất cả')
    assert.ok(await page.isHidden('#filter-reset'))

    await page.selectOption('#month-filter', '10')
    const oct = await count()
    assert.ok(oct > 0 && oct < total, 'lọc tháng 10 phải thu hẹp kết quả')
    await page.selectOption('#month-filter', '0')

    /* Lọc ngân sách: đúng số điểm có chi phí 3 ngày (tiết kiệm) dưới 2 triệu theo DEST_COSTS */
    await page.selectOption('#budget-filter', 'low')
    const cheap = await page.evaluate(() => Object.values(DEST_COSTS).filter(c => c[0] < 2e6).length)
    assert.ok(cheap > 0 && cheap < total)
    assert.equal(await count(), cheap, 'lọc ngân sách sai số điểm đến')
    assert.ok(await page.isVisible('#filter-reset'))
    await page.click('#filter-reset')
    assert.equal(await page.$eval('#budget-filter', s => s.value), 'all')
    assert.equal(await count(), total)

    /* "Đi tàu được": chỉ còn điểm có ga tàu (DEST_RAIL), mỗi thẻ có badge */
    await page.click('#rail-filter')
    const rail = await page.evaluate(() => Object.keys(DEST_RAIL).length)
    assert.ok(rail > 0 && rail < total)
    assert.equal(await count(), rail, 'lọc đi tàu sai số điểm đến')
    assert.ok(await page.$$eval('#dest-grid .dest-card', cards => cards.every(c => c.querySelector('.eco-badge'))))
    await page.click('#filter-reset')
    assert.equal(await page.getAttribute('#rail-filter', 'aria-pressed'), 'false')
    assert.equal(await count(), total)

    await page.fill('#explore-search', 'Hội An')
    await page.click('#dest-grid .fav-btn[data-favorite="hoi-an"]')
    await page.fill('#explore-search', '')
    assert.equal(await page.textContent('#fav-count'), '1')
    await page.click('#fav-filter')
    assert.equal(await count(), 1, 'bộ lọc yêu thích phải chỉ còn 1 thẻ')

    assert.deepEqual(errors, [])
    await close()
})

test('trang điểm đến: chọn tour, chuyển ngày, xem tất cả, chọn tháng, lightbox', async () => {
    const { page, errors, close } = await openPage('diem-den/hoi-an/index.html')
    /* Tour 3/4/5 ngày dùng chung một khối: chỉ tính các ngày thuộc tour đang chọn */
    const visiblePanels = () => page.$$eval('.tour:not([hidden]) .itinerary__panel:not(.itinerary__panel--off)', a => a.map(p => (p.hidden ? 0 : 1)).join(''))

    assert.equal(await page.$$eval('.tour-picker__btn', a => a.length), 3, 'cần 3 lựa chọn tour')
    assert.ok(await page.$$eval('.eat', a => a.length) >= 3, 'cần danh sách quán nên ghé')
    assert.equal(await page.$$eval('#stay .stay-card', a => a.length), 3, 'cần 3 gợi ý khu lưu trú')
    assert.match(await page.getAttribute('#stay .book-link', 'href'), /booking\.com.*Hoi\+An/)
    /* Mục lục cố định: có link tới phần lưu trú; badge "Đi tàu được" (ga Đà Nẵng) trên ảnh bìa */
    assert.ok(await page.$('#dest-nav a[href="#stay"]'))
    assert.match(await page.textContent('.dest-hero__badges'), /Đi tàu được/)

    /* Chi phí: mặc định hiện chi tiết mức tiết kiệm, bấm để xem mức thoải mái */
    const budget = '.tour:not([hidden]) .budget:not([hidden])'
    assert.ok(await page.isVisible(`${budget} [data-budget-detail="saving"]`), 'phải xem được chi tiết mức tiết kiệm')
    assert.equal(await page.$$eval(`${budget} [data-budget-detail="saving"] .cost-item`, a => a.length), 4)
    await page.click(`${budget} [data-budget-tier="comfort"]`)
    assert.ok(await page.isVisible(`${budget} [data-budget-detail="comfort"]`))
    assert.ok(await page.isHidden(`${budget} [data-budget-detail="saving"]`))
    assert.equal(await visiblePanels(), '100')

    await page.click('.tour-picker__btn[data-tour="5"]')
    assert.equal(await page.$eval('.tour:not([hidden])', t => t.dataset.tour), '5')
    await page.click('.tour:not([hidden]) .itinerary__tab[data-day="4"]')
    assert.equal(await visiblePanels(), '00001')
    const lastDay = '.tour:not([hidden]) .itinerary__panel:not([hidden])'
    assert.match(await page.textContent(`${lastDay} .day-tl__item:last-child`), /Kết thúc tour/, 'ngày cuối phải có mục kết thúc tour')
    assert.equal(await page.$$eval('.tour:not([hidden]) .budget:not([hidden])', a => a.map(b => b.dataset.tourLen).join()), '5', 'chỉ hiện chi phí tour đang chọn')

    /* Tour 3 ngày: ngày 3 kết thúc tour, ngày 4–5 bị ẩn; quay lại tour 5 ngày thì ngày 3 là "Về nghỉ" */
    await page.click('.tour-picker__btn[data-tour="3"]')
    assert.equal(await visiblePanels(), '100', 'đang ở ngày 5 → về ngày 1 khi đổi sang tour 3 ngày')
    assert.ok(await page.isHidden('.tour:not([hidden]) .itinerary__tab[data-day="3"]'))
    await page.click('.tour:not([hidden]) .itinerary__tab[data-day="2"]')
    const endOfDay = `${lastDay} .day-tl__item:not([hidden])`
    assert.match(await page.$$eval(endOfDay, a => a.at(-1).textContent), /Kết thúc tour/)
    await page.click('.tour-picker__btn[data-tour="5"]')
    assert.match(await page.$$eval(endOfDay, a => a.at(-1).textContent), /Về nghỉ/)
    await page.click('.tour:not([hidden]) .itinerary__tab[data-day="4"]')
    assert.ok(await page.$$eval(`${lastDay} .day-tl__item`, a => a.length) >= 8, 'mỗi ngày cần timeline chi tiết')
    assert.ok(await page.$$eval(`${lastDay} .day-tl__item--cafe, ${lastDay} .day-tl__item--drink`, a => a.length) >= 1, 'timeline cần quán cà phê / quán nước')
    assert.ok(await page.$$eval(`${lastDay} .sight`, a => a.length) >= 1, 'buổi tham quan cần thẻ điểm cụ thể')
    assert.match(await page.textContent(`${lastDay} .sight__price`), /\d|Miễn phí/, 'điểm tham quan cần giá vé')
    assert.ok(await page.$(`${lastDay} .day-cost`), 'mỗi ngày cần ước tính chi phí')

    /* Mỗi ngày có lộ trình Google Maps; chọn ngày khởi hành → ngày, dự báo, Google Calendar, file .ics */
    assert.match(await page.getAttribute(`${lastDay} .day-tools__link[href*="google.com/maps"]`, 'href'), /maps\/(dir|search)\//)
    await page.fill('#tour-start', await page.evaluate(() => addDays(todayIso(), 2)))
    await page.waitForSelector(`${lastDay} .forecast-chip strong`)
    assert.match(await page.textContent(`${lastDay} .day-tools__date`), /\d+\/\d+\/\d{4}/)
    const gcal = new URL(await page.getAttribute(`${lastDay} [data-gcal]`, 'href'))
    assert.equal(gcal.hostname, 'calendar.google.com')
    assert.match(gcal.searchParams.get('dates'), /^\d{8}\/\d{8}$/)
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.click('.tour:not([hidden]) [data-tour-action="ics"]'),
    ])
    assert.match(download.suggestedFilename(), /^pho-co-hoi-an-5-ngay-4-dem-\d{4}-\d{2}-\d{2}\.ics$/)
    const ics = require('fs').readFileSync(await download.path(), 'utf8')
    assert.ok(ics.startsWith('BEGIN:VCALENDAR') && ics.includes('BEGIN:VEVENT') && ics.trim().endsWith('END:VCALENDAR'))
    assert.ok(ics.split('BEGIN:VEVENT').length - 1 >= 5 * 7, 'tour 5 ngày phải có đủ các mốc timeline')

    await page.click('.tour:not([hidden]) .tour__expand')
    assert.equal(await visiblePanels(), '11111')

    await page.click('.season__month[data-month="3"]')
    assert.match(await page.textContent('.season__status'), /Tháng 3/)

    /* Lễ hội & mùa đặc sắc: bấm tháng làm nổi sự kiện của tháng đó */
    assert.ok(await page.$$eval('#dest-events .event', a => a.length) >= 2, 'Hội An cần danh sách lễ hội / mùa đặc sắc')
    await page.click('.season__month[data-month="10"]')
    assert.ok(await page.$$eval('#dest-events .event--active', a => a.length) >= 1, 'tháng 10 phải có sự kiện nổi bật')

    /* Danh sách đồ cần mang: đánh dấu được ghi nhớ khi tải lại trang */
    assert.ok(await page.$$eval('#packing [data-pack-item]', a => a.length) >= 10)
    await page.check('#packing [data-pack-item="cccd"]')
    assert.match(await page.textContent('#packing .packing__progress'), /^1\//)
    await page.reload()
    assert.ok(await page.isChecked('#packing [data-pack-item="cccd"]'), 'phải nhớ món đã chuẩn bị')

    /* Báo sai thông tin trên thẻ điểm tham quan và quán */
    assert.match(await page.getAttribute('.sight .report-link', 'href'), /^https:\/\/github\.com\/TanTan1802\/travel\/issues\/new\?title=/)
    assert.ok(await page.$('.eat .report-link'))
    assert.ok(await page.$$eval('#season-others a', a => a.length) > 0, 'phải gợi ý điểm đến theo tháng')

    await page.click('.gallery__item[data-index="1"]')
    assert.ok(await page.isVisible('#lightbox'))
    await page.keyboard.press('Escape')
    assert.ok(await page.isHidden('#lightbox'))

    assert.deepEqual(errors, [])
    await close()
})

test('bản đồ: Leaflet chỉ tải khi cần, hiện đủ điểm đến', async () => {
    const { page, errors, close } = await openPage('index.html')
    assert.equal(await page.evaluate(() => typeof L), 'undefined', 'Leaflet không được tải sẵn khi chưa mở bản đồ')
    await page.click('.view-toggle__btn[data-view="map"]')
    await page.waitForSelector('#explore-map .leaflet-marker-icon')
    const total = await page.$$eval('#dest-grid .dest-card', a => a.length)
    assert.ok(await page.$$eval('#explore-map .leaflet-marker-icon:not(.map-label)', a => a.length) >= total)
    await close()

    const detail = await openPage('diem-den/sa-pa/index.html')
    await detail.page.locator('#dest-map').scrollIntoViewIfNeeded()
    await detail.page.waitForSelector('#dest-map .leaflet-marker-icon')
    assert.deepEqual([...errors, ...detail.errors], [])
    await detail.close()
})

test('lập kế hoạch: hành trình gợi ý, số ngày, tuyến ngắn nhất, lưu và chia sẻ', async () => {
    const { page, errors, close } = await openPage('ke-hoach/index.html')
    /* Cố định "hôm nay" trước ngày khởi hành 10/11/2026 hơn 16 ngày – kiểm tra được mục "Có dự báo từ…" dù chạy test vào ngày nào */
    await page.clock.setFixedTime(new Date('2026-10-08T10:00:00+07:00'))
    /* Dữ liệu từng điểm đến tải riêng khi cần (aria-busy trong lúc tải) – chờ vẽ xong rồi mới đọc */
    const stops = async () => {
        await page.waitForSelector('#planner-page:not([aria-busy])')
        return page.$$eval('.stop__name', a => a.map(x => x.textContent.trim()))
    }

    await page.click('.planner__route[data-route="1"]')
    assert.equal((await stops()).length, 4)
    assert.match(page.url(), /\?p=phong-nha\.2,hue\.2,da-nang\.2,hoi-an\.2/)
    assert.equal(await page.$$eval('.plan-day', a => a.length), 8, 'lịch trình phải có 8 ngày')

    await page.click('.stop[data-index="0"] [data-action="days"][data-delta="1"]')
    assert.match(page.url(), /phong-nha\.3/)
    assert.equal(await page.$$eval('.plan-day', a => a.length), 9)

    await page.click('.stop[data-index="3"] [data-action="remove"]')
    /* Xóa có hiệu ứng thu lại (~180 ms) rồi mới vẽ lại */
    await page.waitForFunction(() => document.querySelectorAll('.stop').length === 3)
    assert.equal((await stops()).length, 3)

    /* Tuyến lộn xộn → sắp xếp lại theo địa lý */
    await page.goto(page.url().split('?')[0] + '?p=sa-pa.2,hoi-an.2,ha-noi.2,hue.2&m=7')
    await stops()
    assert.equal(await page.$eval('#planner-month', s => s.value), '7')
    await page.click('[data-action="optimize"]')
    assert.deepEqual(await stops(), ['Sa Pa', 'Hà Nội', 'Cố đô Huế', 'Phố cổ Hội An'])
    assert.ok(await page.$$eval('.stop__warn', a => a.length) > 0, 'phải cảnh báo điểm đến ngoài mùa đẹp')

    /* Ngày khởi hành: lịch có ngày, bữa ăn cụ thể, link đặt phòng điền sẵn ngày, checklist đặt chỗ */
    await page.fill('#planner-start', '2026-11-10')
    assert.match(page.url(), /d=2026-11-10/)
    assert.equal(await page.textContent('.plan-day__date'), '10/11/2026')
    assert.ok(await page.$$eval('.plan-day', days => days.every(d => d.querySelectorAll('.day-tl__item').length >= 7)), 'mỗi ngày cần timeline chi tiết')
    assert.equal(await page.$$eval('.plan-day .day-tl__item--drink', a => a.length), 8, 'mỗi ngày cần một mốc quán nước / ăn vặt')
    const named = await page.$$eval('.plan-day .day-tl__place', a => a.map(x => x.textContent.trim()))
    assert.equal(new Set(named).size, named.length, 'không quán nào lặp lại trong kế hoạch')
    const bookingUrl = await page.getAttribute('.booking a[href*="booking.com"]', 'href')
    assert.match(bookingUrl, /checkin=2026-11-10&checkout=2026-11-12/)
    await page.click('.cost-details summary')
    assert.ok(await page.$$eval('.cost-details .cost-item', a => a.length) >= 5, 'chi tiết chi phí phải có các khoản + di chuyển giữa các điểm')
    await page.check('[data-booking="stay:sa-pa"]')
    assert.match(await page.textContent('.bookings__progress'), /Đã đặt 1\//)

    /* Lưu ý theo ngày đi (tháng 11: mưa bão miền Trung ở Huế, Hội An) + danh sách đồ gộp cả chuyến */
    assert.match(await page.textContent('#planner-notes'), /Mùa mưa bão miền Trung/)
    assert.ok(await page.$$eval('#planner-packing [data-pack-item]', a => a.length) >= 12)
    assert.ok(await page.$('#planner-packing [data-pack-item="down"]'), 'Sa Pa tháng 11 cần áo ấm')

    /* Ngày khởi hành quá xa để dự báo: báo ngày sẽ có dự báo; xuất lịch cả kế hoạch và tuyến trên Google Maps */
    assert.match(await page.textContent('.plan-day .forecast-chip--later'), /Có dự báo từ/)
    const tripRoute = new URL(await page.getAttribute('.planner__export a[href*="google.com/maps/dir"]', 'href'))
    assert.equal(tripRoute.searchParams.get('waypoints').split('|').length, 2, '4 điểm đến → 2 điểm dừng giữa')
    const [planDownload] = await Promise.all([page.waitForEvent('download'), page.click('[data-action="ics"]')])
    const planIcs = require('fs').readFileSync(await planDownload.path(), 'utf8')
    const starts = [...planIcs.matchAll(/^DTSTART;TZID=Asia\/Ho_Chi_Minh:(\d{8})T\d{6}\r$/gm)].map(m => m[1])
    assert.equal(starts[0], '20261110', 'sự kiện đầu tiên vào ngày khởi hành 10/11/2026')
    assert.equal(new Set(starts).size, await page.$$eval('.plan-day', a => a.length), 'mỗi ngày của kế hoạch đều có sự kiện')
    assert.ok(await page.$('.plan-day a[href*="calendar.google.com"]'), 'mỗi ngày có link Google Calendar')

    /* Ngày khởi hành gần: hiện dự báo thật từ Open-Meteo (giả lập) */
    await page.fill('#planner-start', await page.evaluate(() => addDays(todayIso(), 1)))
    await page.waitForSelector('.plan-day .forecast-chip strong')

    /* Kế hoạch được lưu lại khi mở lại trang không có tham số */
    await page.goto(page.url().split('?')[0])
    assert.equal((await stops()).length, 4)
    assert.ok(await page.isChecked('[data-booking="stay:sa-pa"]'), 'phải nhớ mục đã đặt')

    /* Thêm từ trang điểm đến */
    await page.goto(page.url().replace('ke-hoach/index.html', 'diem-den/da-lat/index.html'))
    await page.click('[data-plan-add="da-lat"]')
    assert.match(await page.textContent('.plan-btn__label'), /Xem kế hoạch/)
    await page.click('[data-plan-add="da-lat"]')
    await page.waitForURL(/ke-hoach/)
    assert.ok((await stops()).includes('Đà Lạt'))

    assert.deepEqual(errors, [])
    await close()
})

test('lập kế hoạch: chọn phương tiện từng chặng (máy bay / tàu hỏa / xe khách), có chặng đi – về từ Hà Nội', async () => {
    const { page, errors, close } = await openPage('ke-hoach/index.html?p=hue.2,da-nang.2&o=ha-noi')
    await page.waitForSelector('.planner--ready')
    const outbound = page.locator('.leg', { hasText: 'Đi từ Hà Nội' })
    assert.equal(await outbound.locator('.leg__mode--active').getAttribute('data-mode'), 'flight', 'Hà Nội → Huế mặc định đi máy bay')
    const before = await page.textContent('.planner__cost strong')
    await outbound.locator('.leg__mode[data-mode="train"]').click()
    await page.waitForFunction(() => document.querySelector('.leg .leg__mode--active[data-mode="train"]'))
    assert.match(page.url(), /[?&]t=ha-noi\.hue\.t/, 'URL chia sẻ ghi phương tiện đã chọn')
    assert.match(await page.locator('.leg').first().textContent(), /Ga Hà Nội → Huế/)
    assert.notEqual(await page.textContent('.planner__cost strong'), before, 'chi phí cập nhật theo phương tiện')
    /* Huế → Đà Nẵng có tàu qua đèo Hải Vân, không có máy bay */
    const hueDn = page.locator('.leg[aria-label="Di chuyển"]').first()
    assert.equal(await hueDn.locator('.leg__mode[data-mode="train"]').count(), 1)
    assert.equal(await hueDn.locator('.leg__mode[data-mode="flight"]').count(), 0)
    /* Bản đồ lộ trình: nét theo phương tiện + chú giải dưới bản đồ */
    await page.waitForFunction(() => /Tàu hỏa/.test(document.getElementById('planner-map-legend')?.textContent || ''))
    assert.ok(await page.locator('#planner-map .map-pin--origin').count(), 'bản đồ có điểm xuất phát')
    /* Mở lại liên kết: giữ lựa chọn */
    await page.reload()
    await page.waitForSelector('.planner--ready')
    assert.equal(await page.locator('.leg').first().locator('.leg__mode--active').getAttribute('data-mode'), 'train')
    assert.deepEqual(errors, [])
    await close()
})

test('trong chuyến đi: chế độ Hôm nay, nhắc chuyến đi, gần tôi, lưu offline', async () => {
    /* Đang đi: ngày 2/3 ở Hội An lúc 12:00 → đang ăn trưa (11:30), tiếp theo cà phê 13:00 */
    const { page, errors, close } = await openPage('ke-hoach/index.html?p=hoi-an.3&d=2026-11-10&today=2026-11-11&now=12:00', { geolocation: { latitude: 21.03, longitude: 105.85 } })
    assert.match(await page.textContent('#today .today__title'), /Ngày 2\/3 – Phố cổ Hội An/)
    assert.match(await page.textContent('#today .today__entry--now'), /11:30/)
    const next = await page.textContent('#today .today__entry--next')
    assert.match(next, /còn 1 giờ\s/)
    assert.match(next, /13:00/)
    assert.match(await page.getAttribute('#today .today__entry--next .today__go', 'href'), /google\.com\/maps\/dir\/\?api=1&destination=/)
    assert.ok(await page.$$eval('#today .nearby-links__chip', a => a.length) >= 5, 'cần tìm nhanh quanh đây')

    /* Lưu offline: trang kế hoạch, trang điểm đến và mã nguồn vào Cache Storage */
    await page.click('[data-action="offline"]')
    await page.waitForSelector('#offline-status')
    const cached = await page.evaluate(async () => (await (await caches.open('trip-offline')).keys()).map(r => new URL(r.url).pathname))
    assert.ok(cached.some(p => p.endsWith('/diem-den/hoi-an/index.html')), 'phải lưu trang Hội An')
    assert.ok(cached.some(p => p.endsWith('/assets/js/data/dest/hoi-an.js')), 'phải lưu dữ liệu riêng của Hội An')
    assert.ok(cached.some(p => /\/assets\/img\/wiki\/.+-480\.webp$/.test(p)), 'phải lưu ảnh cỡ nhỏ')

    /* Sắp đi: còn 5 ngày */
    await page.goto(page.url().split('?')[0] + '?p=hoi-an.3&d=2026-11-10&today=2026-11-05')
    assert.match(await page.textContent('#planner-today .today--upcoming'), /Còn 5 ngày/)

    /* Trang chủ nhắc chuyến đi đang diễn ra + "Gần tôi" sắp theo khoảng cách (vị trí: Hà Nội) */
    await page.goto(page.url().replace(/ke-hoach\/index\.html.*/, 'index.html?today=2026-11-11'))
    assert.match(await page.textContent('#trip-banner'), /ngày 2\/3 của chuyến đi – Phố cổ Hội An/)
    await page.click('#trip-banner .trip-banner__close')
    assert.ok(await page.isHidden('#trip-banner'))
    await page.click('#near-filter')
    await page.waitForSelector('#near-filter[aria-pressed="true"]')
    assert.match(await page.textContent('#dest-grid .dest-card__hint'), /Cách bạn ~\d+ km/)
    assert.equal((await page.textContent('#dest-grid .dest-card__title')).trim(), 'Hà Nội', 'gần Hà Nội nhất là Hà Nội')

    assert.deepEqual(errors, [])
    await close()
})

test('hồ sơ chuyến đi và trắc nghiệm "Đi đâu hợp với bạn?"', async () => {
    /* Xuất phát từ Hà Nội, 3 người, gia đình có trẻ nhỏ */
    const { page, errors, close } = await openPage('ke-hoach/index.html?p=hue.2,hoi-an.2&o=ha-noi&n=3&s=family')
    const bookings = await page.$$eval('.booking__title, .booking strong', a => a.map(x => x.textContent.trim()))
    assert.ok(bookings.some(x => x.includes('Hà Nội → Cố đô Huế')), 'phải có vé chặng đi từ Hà Nội')
    assert.ok(bookings.some(x => x.includes('Phố cổ Hội An → Hà Nội')), 'phải có vé chặng về Hà Nội')
    assert.match(await page.textContent('#planner-group'), /3 người[\s\S]*thêm 1 phòng/)
    assert.ok(await page.isVisible('.style-tips'), 'phải có gợi ý theo phong cách')
    assert.ok(await page.$('#planner-packing [data-pack-item="kidsmeds"]'), 'gia đình có trẻ nhỏ cần thuốc cho trẻ')
    assert.match(await page.getAttribute('.plan-day:first-child', 'class'), /plan-day--travel/, 'ngày 1 là ngày di chuyển từ Hà Nội')
    await page.fill('#planner-people', '4')
    await page.press('#planner-people', 'Enter')
    await page.waitForFunction(() => /4 người/.test(document.getElementById('planner-group')?.textContent || ''))
    assert.match(page.url(), /n=4/)

    /* Trắc nghiệm trên trang chủ → mở gợi ý trong trình lập kế hoạch */
    await page.goto(page.url().replace(/ke-hoach\/index\.html.*/, 'index.html'))
    await page.click('.home-entries [data-quiz-open]')
    assert.ok(await page.isVisible('#quiz'))
    await page.click('[data-quiz-option="bien"]')
    await page.click('[data-quiz-nav="next"]')
    for (const option of ['1', 'medium', 'nam', 'couple', 'saving']) await page.click(`[data-quiz-option="${option}"]`)
    const href = await page.getAttribute('#quiz-plan', 'href')
    assert.match(href, /ke-hoach\/index\.html\?p=[a-z-]+\.\d/)
    assert.match(href, /m=1/)
    await page.click('#quiz-plan')
    await page.waitForURL(/ke-hoach/)
    assert.equal(await page.$$eval('.stop', a => a.length), 2, 'chuyến 4–6 ngày → 2 điểm đến')

    assert.deepEqual(errors, [])
    await close()
})

test('in & chia sẻ: in lịch trình, chia sẻ liên kết, sao chép kế hoạch dạng chữ', async () => {
    const { page, errors, close } = await openPage('diem-den/hue/index.html')
    await page.click('.tour:not([hidden]) [data-tour-action="print"]')
    const printed = await page.evaluate(() => window.__printed)
    assert.equal(printed?.count, 1)
    assert.match(printed.bodyClass, /print-itinerary/, 'phải bật chế độ chỉ in lịch trình')

    await page.click('.tour:not([hidden]) [data-tour-action="share"]')
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /diem-den\/hue\/index\.html#itinerary$/)

    /* Bản in hiện đủ các ngày của tour đang chọn */
    await page.emulateMedia({ media: 'print' })
    assert.equal(await page.$$eval('.tour:not([hidden]) .itinerary__panel', a => a.filter(p => getComputedStyle(p).display !== 'none').length), 3)
    assert.ok(await page.isHidden('.header'), 'bản in không có thanh menu')
    await page.emulateMedia({ media: 'screen' })

    await page.goto(page.url().replace('diem-den/hue/index.html', 'ke-hoach/index.html?p=hue.2,hoi-an.1&m=3'))
    await page.click('[data-action="copy-text"]')
    const text = await page.evaluate(() => navigator.clipboard.readText())
    assert.match(text, /^Kế hoạch chuyến đi: Cố đô Huế → Phố cổ Hội An/)
    assert.match(text, /Ngày 3 – Phố cổ Hội An/)
    assert.match(text, /ke-hoach\/index\.html\?p=hue\.2,hoi-an\.1&m=3/)
    await page.click('[data-action="print"]')
    assert.equal((await page.evaluate(() => window.__printed))?.count, 1)

    assert.deepEqual(errors, [])
    await close()
})

test('cẩm nang: trang chủ, danh sách, bài viết, bảng tháng', async () => {
    const { page, errors, close } = await openPage('index.html')
    assert.equal(await page.$$eval('#guides .guide-card', a => a.length), 3, 'trang chủ cần 3 thẻ cẩm nang')
    await page.click('#guides .guides-home__more a')
    await page.waitForURL(/cam-nang\/index\.html$/)
    assert.ok(await page.$$eval('.guide-card', a => a.length) >= 6)

    await page.click('.guide-card[href*="thoi-diem-du-lich"]')
    await page.waitForURL(/thoi-diem-du-lich/)
    assert.equal(await page.$$eval('.months-table__row', a => a.length), 12, 'bảng phải đủ 12 tháng')
    assert.ok(await page.$$eval('.months-table__row:nth-child(10) a', a => a.map(x => x.textContent)).then(n => n.includes('Hà Giang')), 'tháng 10 phải gợi ý Hà Giang')
    assert.ok(await page.$$eval('.guide__toc a', a => a.length) >= 3, 'cần mục lục')
    assert.ok(await page.$$eval('#guide-page .dest-card', a => a.length) >= 1, 'cần điểm đến liên quan')

    await page.click('#lang-menu summary')
    await page.click('#lang-menu a[data-lang="en"]')
    await page.waitForURL(/en\/cam-nang\/thoi-diem-du-lich/)
    assert.match(await page.textContent('h1'), /When is the best time/)

    assert.deepEqual(errors, [])
    await close()
})

test('bản tiếng Anh và menu chuyển ngôn ngữ', async () => {
    const { page, errors, close } = await openPage('en/diem-den/hue/index.html')
    assert.equal(await page.$eval('html', h => h.lang), 'en')
    assert.match(await page.textContent('.tour-picker__btn'), /3 days 2 nights/)
    assert.match(await page.textContent('.tour-picker__btn small'), /VND/)

    /* Menu đóng khi bấm ra ngoài */
    await page.click('#lang-menu summary')
    assert.ok(await page.isVisible('#lang-menu a[data-lang="ko"]'))
    await page.mouse.click(5, 500)
    assert.equal(await page.$eval('#lang-menu', d => d.open), false)

    await page.click('#lang-menu summary')
    await page.click('#lang-menu a[data-lang="vi"]')
    await page.waitForLoadState('domcontentloaded')
    assert.match(page.url(), /\/diem-den\/hue\/index\.html$/)
    assert.equal(await page.$eval('html', h => h.lang), 'vi')

    assert.deepEqual(errors, [])
    await close()
})

test('bản tiếng Hàn / Trung / Nhật: giao diện, ngày tháng, lịch trình đã dịch', async () => {
    const { page, errors, close } = await openPage('ko/diem-den/hue/index.html')
    assert.equal(await page.$eval('html', h => h.lang), 'ko')
    assert.match(await page.textContent('.tour-picker__btn'), /3일 2박/)
    assert.match(await page.textContent('.tour-picker__btn small'), /VND/)
    assert.match(await page.textContent('#lang-menu summary'), /KO/)
    /* Tên ngày trong lịch trình dùng bản dịch tiếng Hàn (không phải tiếng Anh) */
    assert.match(await page.textContent('.itinerary__day-title'), /[\uac00-\ud7a3]/)

    await page.click('#lang-menu summary')
    await page.click('#lang-menu a[data-lang="ja"]')
    await page.waitForURL(/\/ja\/diem-den\/hue\/index\.html$/)
    assert.equal(await page.$eval('html', h => h.lang), 'ja')
    assert.match(await page.textContent('.tour-picker__btn'), /3 日間 2 泊/)

    await page.goto(page.url().replace('/ja/diem-den/hue/index.html', '/zh/ke-hoach/index.html'))
    assert.equal(await page.$eval('html', h => h.lang), 'zh-Hans')
    await page.waitForSelector('.planner--ready')
    assert.match(await page.textContent('h1, .section__title'), /[\u4e00-\u9fff]/)

    assert.deepEqual(errors, [])
    await close()
})

/*
 * Tương phản chữ / nền theo WCAG AA (4,5:1; chữ lớn 3:1) cho mọi đoạn chữ có nền đơn sắc hoặc gradient.
 * Bỏ qua chữ đặt trên ảnh (không đo được) – các chỗ đó đã có lớp phủ tối riêng.
 */
async function lowContrastText(page) {
    /* Cuộn tức thì (site bật scroll-behavior: smooth) để đo đúng vị trí */
    await page.addStyleTag({ content: 'html, body { scroll-behavior: auto !important; } *, *::before, *::after { transition: none !important; }' })
    await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 20)) }
        window.scrollTo(0, 0)
    })
    return page.evaluate(() => {
        const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] == null ? 1 : p[3] } }
        const blend = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 })
        const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b) }
        const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
        /* Nền thực sự nằm dưới điểm giữa của chữ (cả lớp phủ, header cố định...); gặp ảnh / video thì không đo */
        const background = el => {
            el.scrollIntoView({ block: 'center', inline: 'center' })
            const r = el.getBoundingClientRect()
            const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2))
            const y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2))
            const layers = []
            for (const n of document.elementsFromPoint(x, y)) {
                if (n.tagName === 'IMG' || n.tagName === 'VIDEO' || n.tagName === 'IFRAME') return null
                const cs = getComputedStyle(n)
                if (cs.backgroundImage.includes('url(')) return null
                if (cs.backgroundImage.includes('gradient')) {
                    const stops = [...cs.backgroundImage.matchAll(/rgba?\([^)]+\)/g)].map(m => parse(m[0])).filter(Boolean)
                    if (stops.length) {
                        const avg = k => stops.reduce((sum, c) => sum + c[k], 0) / stops.length
                        layers.push({ r: avg('r'), g: avg('g'), b: avg('b'), a: Math.min(1, avg('a')) })
                        if (avg('a') >= 0.99) break
                    }
                }
                const c = parse(cs.backgroundColor)
                if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break }
            }
            return layers.reverse().reduce((bg, layer) => blend(layer, bg), { r: 255, g: 255, b: 255, a: 1 })
        }
        const bad = []
        const seen = new Set()
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
            const el = walker.currentNode.parentElement
            const text = walker.currentNode.textContent.trim()
            if (!el || text.length < 2 || seen.has(el)) continue
            seen.add(el)
            if (el.closest('script, style, noscript, svg, [hidden], .print-only, .leaflet-container')) continue
            if (!el.checkVisibility({ checkVisibilityCSS: true }) || !el.getBoundingClientRect().width) continue
            const cs = getComputedStyle(el)
            if (el.closest('[disabled], :disabled')) continue
            const bg = background(el)
            if (!bg) continue
            const fg = blend(parse(cs.color), bg)
            const size = parseFloat(cs.fontSize)
            const need = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700) ? 3 : 4.5
            const r = ratio(fg, bg)
            if (r < need) bad.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${text.slice(0, 30)}" ${r.toFixed(2)} < ${need} (${cs.color})`)
        }
        return [...new Set(bad)]
    })
}

test('giao diện tối và sáng: chữ đủ tương phản với nền (WCAG AA)', async () => {
    const pages = ['index.html', 'diem-den/hue/index.html', 'ke-hoach/index.html?p=hue.2,da-nang.2&o=ha-noi&d=2026-12-10', 'cam-nang/thoi-diem-du-lich/index.html', 'thang/11/index.html',
        'trekking/index.html', 'trekking/fansipan-tram-ton/index.html', 'tour/index.html', 'tour/phu-quoc-nghi-duong-3-ngay/index.html', 'tour/da-lat-nha-trang-5-ngay/index.html', 'chinh-sach-bao-mat/index.html', 'so-sanh/index.html']
    const problems = []
    for (const theme of ['dark', 'light']) {
        for (const rel of pages) {
            const { page, close } = await openPage(rel, { theme })
            await page.waitForLoadState('networkidle')
            assert.equal(await page.evaluate(() => document.body.classList.contains('dark-theme')), theme === 'dark')
            ;(await lowContrastText(page)).forEach(p => problems.push(`[${theme}] ${rel}: ${p}`))
            await close()
        }
    }
    assert.deepEqual(problems, [], `chữ khó đọc:\n${problems.join('\n')}`)
})

test('điện thoại: bảng lọc trượt ở Khám phá, thanh tóm tắt ở trang kế hoạch', async () => {
    const mobile = { viewport: { width: 375, height: 800 } }
    const home = await openPage('index.html', mobile)
    const { page } = home
    const sheetOpen = () => page.$eval('#filter-sheet', el => el.classList.contains('filter-sheet--open'))
    assert.ok(!(await page.isVisible('#region-filters')), 'bộ lọc ẩn trong bảng trượt cho tới khi bấm "Bộ lọc"')
    await page.click('#filter-toggle')
    assert.ok(await sheetOpen())
    assert.equal(await page.getAttribute('#filter-sheet', 'role'), 'dialog')
    await page.click('#region-filters .chip[data-value="bac"]')
    await page.click('#rail-filter')
    assert.equal(await page.textContent('#filter-count'), '2', 'nút "Bộ lọc" đếm số bộ lọc đang bật')
    const shown = await page.$$eval('#dest-grid .dest-card', c => c.length)
    assert.match(await page.textContent('#filter-sheet-apply'), new RegExp(`${shown}`))
    await page.click('#filter-sheet-apply')
    assert.ok(!(await sheetOpen()))
    assert.ok(!(await page.$eval('body', b => b.classList.contains('sheet-open'))), 'đóng bảng thì mở khóa cuộn trang')
    await page.click('#filter-toggle')
    await page.keyboard.press('Escape')
    assert.ok(!(await sheetOpen()), 'Esc đóng bảng lọc')
    assert.deepEqual(home.errors, [])
    await home.close()

    const plan = await openPage('ke-hoach/index.html?p=ha-noi.2,hue.2,da-nang.2', mobile)
    await plan.page.waitForSelector('#plan-bar:not([hidden]) .plan-bar__sum')
    assert.match(await plan.page.textContent('#plan-bar'), /6 ngày/)
    /* "Đi tàu": đổi mọi chặng có tàu sang tàu hỏa; nhãn nói trước số kg giảm */
    assert.match(await plan.page.textContent('#plan-bar [data-action="all-train"]'), /Đi tàu\s*−\d+ kg/)
    await plan.page.click('#plan-bar [data-action="all-train"]')
    assert.equal(await plan.page.$$eval('.leg__mode--active', a => a.filter(b => b.dataset.mode !== 'train').length), 0)
    assert.equal(await plan.page.$('#plan-bar [data-action="all-train"]'), null, 'hết chặng đổi được thì ẩn nút')
    /* Hoàn tác: thanh dưới cùng không nhắc lại lựa chọn vừa từ chối */
    await plan.page.click('[data-action="undo-train"]')
    assert.ok(await plan.page.$('.leg__mode--active[data-mode="flight"], .leg__mode--active[data-mode="road"]'), 'đã quay lại kế hoạch cũ')
    assert.equal(await plan.page.$('#plan-bar [data-action="all-train"]'), null, 'sau hoàn tác không hiện nút Đi tàu')
    assert.match(await plan.page.textContent('#plan-bar'), /kg CO₂e/, 'thanh dưới cùng có CO₂')
    assert.deepEqual(plan.errors, [])
    await plan.close()
})

test('trang lễ hội: khối Đang & sắp diễn ra tính theo ngày xem, bộ lọc loại vẫn chạy', async () => {
    const { page, errors, close } = await openPage('le-hoi/index.html')
    await page.waitForSelector('#fest-now:not([hidden]) .fest-now__item')
    const items = await page.$$eval('.fest-now__item', a => a.map(x => ({ badge: x.querySelector('.fest-now__badge').textContent, href: x.querySelector('a').getAttribute('href') })))
    assert.ok(items.length >= 1 && items.length <= 4, `${items.length} thẻ`)
    for (const it of items) {
        assert.match(it.badge, /^(Đang diễn ra|Ngày mai|Còn \d+ ngày|Đang vào mùa)$/)
        assert.ok(await page.$(it.href), `thẻ ${it.href} có trong lịch`)
    }
    /* Tháng hiện tại được đánh dấu trên thanh tháng */
    assert.equal(await page.$eval('.festival-nav .chip--now', a => a.dataset.month), String(new Date().getMonth() + 1))
    await page.click('#festival-filter [data-value="nature"]')
    assert.equal(await page.$$eval('.festival .fest-card:not([hidden])', a => a.filter(x => x.dataset.type !== 'nature').length), 0)
    assert.ok(await page.$$eval('.festival .fest-card:not([hidden])', a => a.length) > 0)
    assert.deepEqual(errors, [])
    await close()
})

test('giao diện điện thoại không bị tràn ngang', async () => {
    for (const rel of ['index.html', 'diem-den/ha-giang/index.html', 'en/diem-den/phu-quoc/index.html', 'ke-hoach/index.html?p=hue.2,hoi-an.2,da-lat.2&d=2026-11-10']) {
        const { page, close } = await openPage(rel, { viewport: { width: 375, height: 800 } })
        const width = await page.evaluate(() => document.documentElement.scrollWidth)
        assert.ok(width <= 375, `${rel}: rộng ${width}px trên màn hình 375px`)
        await close()
    }
})

test('dữ liệu luôn mới: tháng cập nhật và form báo sai ngay trên trang', async () => {
    const { page, errors, close } = await openPage('diem-den/hue/gia-ve/index.html')
    assert.match(await page.textContent('.sight .sight__meta'), /Cập nhật \d{2}\/\d{4}/, 'điểm tham quan cần hiện tháng cập nhật')

    /* Bấm "Báo sai" → form trên trang (không rời trang), bắt buộc nhập thông tin đúng */
    await page.evaluate(() => { window.open = (url) => { window.__opened = url } })
    await page.click('.sight .report-link')
    await page.waitForSelector('#report-dialog[open]')
    assert.match(await page.textContent('#report-dialog .report-form__item'), /Cố đô Huế – Đại Nội/)
    await page.click('#report-dialog button[type="submit"]')
    assert.match(await page.textContent('#report-dialog .report-form__status'), /thông tin đúng/)
    await page.fill('#report-correction', 'Giá vé mới 220.000đ')
    await page.fill('#report-source', 'https://hueworldheritage.org.vn')
    /* Có reportEndpoint (Formspree) → gửi thẳng nội dung vừa nhập, ở lại trang; chưa có → mở GitHub Issue điền sẵn */
    const endpoint = await page.evaluate(() => SITE_CONFIG.reportEndpoint)
    let posted
    if (endpoint) {
        await page.route(endpoint, route => {
            posted = route.request().postDataJSON()
            route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
        })
    }
    await page.click('#report-dialog button[type="submit"]')
    if (endpoint) {
        await page.waitForSelector('#report-dialog', { state: 'hidden' })
        assert.match(posted._subject, /Sửa thông tin/)
        assert.equal(posted.correction, 'Giá vé mới 220.000đ')
        assert.equal(posted.source, 'https://hueworldheritage.org.vn')
        assert.equal(await page.evaluate(() => window.__opened), undefined, 'đã có Formspree thì không mở GitHub')
    } else {
        const opened = new URL(await page.evaluate(() => window.__opened))
        assert.equal(opened.hostname, 'github.com')
        assert.match(opened.searchParams.get('body'), /Giá vé mới 220\.000đ[\s\S]*hueworldheritage/)
    }
    assert.ok(await page.isHidden('#report-dialog'))

    assert.deepEqual(errors, [])
    await close()
})

test('cộng đồng: mục ảnh người đọc + nút gửi ảnh mở form GitHub điền sẵn điểm đến', async () => {
    const { page, errors, close } = await openPage('diem-den/hoi-an/index.html')
    assert.ok(await page.isVisible('#comments .community__title'))
    const submit = new URL(await page.getAttribute('#comments .community__submit', 'href'))
    assert.equal(submit.hostname, 'github.com')
    assert.equal(submit.searchParams.get('template'), 'gui-anh.yml')
    assert.equal(submit.searchParams.get('dest'), 'Phố cổ Hội An')
    assert.deepEqual(errors, [])
    await close()
})

test('trợ lý hỏi đáp: ẩn khi chưa cấu hình; có endpoint thì hỏi được, gửi kèm điểm đến đang xem', async () => {
    const { page, errors, close } = await openPage('diem-den/hue/index.html')
    assert.equal(await page.$('#assistant-open'), null, 'chưa đặt assistantEndpoint → không có nút')

    let sent
    await page.route('https://assistant.test/**', route => {
        sent = JSON.parse(route.request().postData())
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ answer: 'Huế đẹp nhất tháng 1–4. Xem https://viet-travel.congtan5918.workers.dev/diem-den/hue/ <b>x</b>' }) })
    })
    await page.evaluate(() => initAssistant('https://assistant.test/ask'))
    await page.click('#assistant-open')
    await page.fill('#assistant-input', 'Nên đi tháng mấy?')
    await page.press('#assistant-input', 'Enter')
    await page.waitForSelector('.assistant__msg--assistant a[href*="diem-den/hue"]')
    assert.equal(sent.question, 'Nên đi tháng mấy?')
    assert.equal(sent.page, 'hue')
    assert.equal(await page.$('.assistant__msg b'), null, 'không chèn HTML từ câu trả lời')

    /* Câu hỏi thứ hai gửi kèm lịch sử */
    await page.fill('#assistant-input', 'Còn giá vé?')
    await page.click('#assistant-form button[type="submit"]')
    await page.waitForFunction(() => document.querySelectorAll('.assistant__msg--user').length === 2)
    await page.waitForFunction(() => !document.querySelector('#assistant-form button[type="submit"]').disabled)
    assert.deepEqual(sent.history.map(m => m.role), ['user', 'assistant'])
    assert.deepEqual(errors, [])
    await close()
})

test('giao diện & mùa (data/site.json): mỗi mùa đổi màu, slogan, ảnh bìa, thông báo, điểm nổi bật; chữ vẫn đủ tương phản', async () => {
    const site = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data/site.json'), 'utf8'))
    const read = page => page.evaluate(() => ({
        season: window.SEASON || null,
        hue: getComputedStyle(document.documentElement).getPropertyValue('--hue-color').trim(),
        sub: document.querySelector('.home__data-subtitle').textContent.trim(),
        promo: document.querySelector('#home-promo').hidden ? null : document.querySelector('#home-promo').getAttribute('href'),
        featured: [...document.querySelectorAll('#discover-list .discover__card')].map(a => a.getAttribute('href').match(/diem-den\/([^/]+)/)[1]),
        wiki: document.querySelector('.home__img').dataset.wiki,
    }))

    /* Tắt mùa: nội dung mặc định */
    let { page, errors, close } = await openPage('index.html?season=none')
    await page.waitForLoadState('networkidle')
    let info = await read(page)
    assert.equal(info.season, null)
    assert.equal(info.hue, String(site.theme.hue))
    assert.equal(info.sub, site.hero.subtitle.vi)
    assert.equal(info.promo, null)
    assert.deepEqual(info.featured, site.featured)
    assert.equal(info.wiki, site.hero.image.join('|'))
    await close()

    const problems = []
    for (const s of site.seasons) {
        ;({ page, errors, close } = await openPage(`index.html?season=${s.id}`))
        await page.waitForLoadState('networkidle')
        info = await read(page)
        assert.equal(info.season, s.id)
        if (s.theme) assert.equal(info.hue, String(s.theme.hue), `${s.id}: màu`)
        if (s.hero?.subtitle) assert.equal(info.sub, s.hero.subtitle.vi, `${s.id}: dòng chữ nhỏ`)
        if (s.hero?.image) assert.equal(info.wiki, s.hero.image.join('|'), `${s.id}: ảnh bìa`)
        if (s.banner?.link) assert.equal(info.promo, s.banner.link, `${s.id}: liên kết thông báo`)
        if (s.featured) assert.deepEqual(info.featured, s.featured, `${s.id}: điểm nổi bật`)
        assert.deepEqual(errors, [])
        await close()
        /* Màu của mùa áp cho mọi trang và vẫn đọc rõ ở cả nền sáng lẫn tối */
        for (const theme of ['light', 'dark']) {
            for (const rel of [`index.html?season=${s.id}`, `diem-den/hue/index.html?season=${s.id}`]) {
                ;({ page, close } = await openPage(rel, { theme }))
                await page.waitForLoadState('networkidle')
                ;(await lowContrastText(page)).forEach(p => problems.push(`[${s.id} ${theme}] ${rel}: ${p}`))
                await close()
            }
        }
    }
    assert.deepEqual(problems, [], `chữ khó đọc:\n${problems.join('\n')}`)

    /* Bản tiếng Anh: chữ của mùa theo ngôn ngữ, liên kết trỏ tới trang tiếng Anh */
    const withBanner = site.seasons.find(s => s.banner?.link && !s.banner.link.startsWith('https://') && s.hero?.subtitle)
    if (withBanner) {
        ;({ page, close } = await openPage(`en/index.html?season=${withBanner.id}`))
        info = await read(page)
        assert.equal(info.sub, withBanner.hero.subtitle.en)
        assert.ok(info.promo.endsWith(`en/${withBanner.banner.link}`), info.promo)
        await close()
    }
})

test('xem trước trang chủ từ trang quản trị (?preview=site): màu, slogan, ảnh, mùa và điểm nổi bật lấy từ bản nháp', async () => {
    /* Cùng dạng previewSiteData trong admin/admin.js */
    const draft = {
        s: [{ i: 'thu-nghiem', f: '01-01', t: '12-31', x: 1, h: 340, a: 30 }],
        d: { h: 225, a: 34 },
        home: { sub: 'Bản nháp mặc định', title: 'Slogan <b>nháp</b>', img: null, ft: 'Nổi bật nháp', featured: ['hue', 'sa-pa'] },
        H: { 'thu-nghiem': { sub: 'Mùa thử nghiệm', promo: { text: 'Thông báo nháp', href: 'le-hoi/index.html', ext: false }, featured: ['hoi-an'], ft: 'Nổi bật mùa' } },
    }
    const { page, errors, close } = await openPage('index.html?season=none')
    await page.evaluate(v => localStorage.setItem('vt-admin-preview-site', v), JSON.stringify(draft))
    const read = () => page.evaluate(() => ({
        hue: getComputedStyle(document.documentElement).getPropertyValue('--hue-color').trim(),
        sub: document.querySelector('.home__data-subtitle').textContent.trim(),
        title: document.querySelector('.home__data-title').innerHTML.trim(),
        ft: document.querySelector('#discover .section__title').textContent.trim(),
        promo: document.querySelector('#home-promo').hidden ? null : document.querySelector('#home-promo span').textContent,
        featured: [...document.querySelectorAll('#discover-list .discover__card')].map(a => a.getAttribute('href').match(/diem-den\/([^/]+)/)[1]),
    }))
    /* Mùa thử nghiệm đang tắt (x) → không tự chạy: giao diện mặc định của bản nháp */
    await page.goto(`${server.url}index.html?preview=site`)
    assert.deepEqual(await read(), { hue: '225', sub: 'Bản nháp mặc định', title: 'Slogan <b>nháp</b>', ft: 'Nổi bật nháp', promo: null, featured: ['hue', 'sa-pa'] })
    /* Chọn xem mùa */
    await page.goto(`${server.url}index.html?preview=site&season=thu-nghiem`)
    const info = await read()
    assert.equal(info.hue, '340')
    assert.equal(info.sub, 'Mùa thử nghiệm')
    assert.equal(info.promo, 'Thông báo nháp')
    assert.equal(info.ft, 'Nổi bật mùa')
    assert.deepEqual(info.featured, ['hoi-an'])
    /* Không có ?preview=site: bản nháp không ảnh hưởng tới trang thật */
    await page.goto(`${server.url}index.html?season=none`)
    assert.notEqual((await read()).sub, 'Bản nháp mặc định')
    assert.deepEqual(errors, [])
    await close()
})

test('mùa có đếm ngược và hiệu ứng trang trí: hiện đúng, tắt được, không chạy khi giảm chuyển động', async () => {
    const site = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data/site.json'), 'utf8'))
    const season = site.seasons.find(s => s.decor && s.banner?.countdown)
    if (!season) return
    let { page, errors, close } = await openPage(`index.html?season=${season.id}`)
    const cd = await page.evaluate(() => { const el = document.querySelector('.home__countdown'); return el && !el.hidden ? el.textContent : null })
    const target = season.banner.countdown.date
    const passed = target.length > 5 && new Date(`${target}T00:00:00`) < new Date(new Date().toDateString())
    if (passed) assert.equal(cd, null, 'đã qua ngày thì ẩn đếm ngược')
    else assert.match(cd, new RegExp(`^${season.banner.countdown.label.vi}: (còn \\d+ ngày|hôm nay!)$`))
    assert.ok(await page.$$eval(`.decor--${season.decor} i`, a => a.length) > 5, 'có hiệu ứng trang trí')
    await page.click('.decor__off')
    assert.equal(await page.$('.decor'), null)
    await page.reload()
    assert.equal(await page.$('.decor'), null, 'nhớ lựa chọn tắt hiệu ứng')
    assert.deepEqual(errors, [])
    await close()
    ;({ page, close } = await openPage(`index.html?season=${season.id}`, { theme: 'light' })) // theme → reducedMotion: 'reduce'
    assert.equal(await page.$('.decor'), null, 'giảm chuyển động thì không có hiệu ứng')
    await close()
})

test('trang quản trị /admin/: tải không lỗi, hiện form đăng nhập', async () => {
    const { page, errors, close } = await openPage('admin/index.html')
    await page.waitForSelector('#login-form')
    assert.deepEqual(errors, [])
    await close()
})

test('trang quản trị – Trekking: mở không đổi dữ liệu, cung mới thiếu thông tin bị chặn, đủ thì hết lỗi', async () => {
    const fs = require('fs')
    const path = require('path')
    const { page, errors, close } = await openPage('admin/index.html')
    /* Giả lập API GitHub: đọc file thẳng từ repo, không gọi mạng */
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname === '/user') return json({ login: 'tester' })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats a[href="#/treks"]')
    await page.evaluate(() => { location.hash = '#/treks' })
    await page.waitForSelector('[data-item-add]')
    const treks = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/treks.json'), 'utf8')).treks
    assert.equal(await page.locator('.tabs [role=tab]').count(), treks.length + 1, 'mỗi cung một tab + tab bản dịch')
    /* Mở ra lưu lại ngay: không lỗi, không file nào đổi (định dạng giữ nguyên) */
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    assert.deepEqual(await page.evaluate(() => Object.keys(MODES.treks.files(workingCopy()))), [])

    await page.click('[data-item-add]')
    const i = treks.length
    assert.ok((await page.evaluate(() => computeErrors())).some(m => m.startsWith(`Cung ${treks.length + 1}`)), 'cung mới trống phải báo lỗi')
    const fill = (p, v) => page.fill(`[data-path='${JSON.stringify(['treks', 'treks', i, ...p])}']`, String(v))
    await fill(['id'], 'thu-nghiem')
    for (const k of ['name', 'province', 'distanceNote', 'start', 'end']) { await fill([k, 0], 'vi'); await fill([k, 1], 'en') }
    await fill(['distanceKm', 0], 10)
    await fill(['distanceKm', 1], 12)
    await page.check(`[data-path='${JSON.stringify(['treks', 'treks', i, 'near'])}'][value="${treks[0].near[0]}"]`)
    await page.check(`[data-path='${JSON.stringify(['treks', 'treks', i, 'bestMonths'])}'][value="10"]`)
    for (const k of ['highlights', 'costs', 'safety']) { await fill([k, 0, 0], 'vi'); await fill([k, 0, 1], 'en') }
    for (const j of [0, 1]) for (const k of ['title', 'text']) { await fill(['plan', j, k, 0], 'vi'); await fill(['plan', j, k, 1], 'en') }
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    await fill(['days'], 3)
    assert.match((await page.evaluate(() => computeErrors())).join('\n'), /lịch trình có 2 chặng nhưng số ngày là 3/)
    const added = await page.evaluate(n => MODES.treks.working(state.bundle).treks[n], i)
    assert.equal(added.summit, null, 'độ cao để trống = không leo đỉnh')
    assert.ok(!('notice' in added) && !('images' in added), 'ô tùy chọn để trống không ghi vào dữ liệu')
    assert.deepEqual(errors, [])
    await close()
})

test('trang quản trị – Giao diện & mùa: mở không đổi dữ liệu, trạng thái quý, bật / xóa override, tour nổi bật', async () => {
    const fs = require('fs')
    const path = require('path')
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname === '/user') return json({ login: 'tester' })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    await page.evaluate(() => { location.hash = '#/site' })
    await page.waitForSelector('.season-status')
    /* Mở ra lưu lại ngay: không lỗi, data/site.json giữ nguyên từng ký tự */
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    assert.deepEqual(await page.evaluate(() => Object.keys(MODES.site.files(workingCopy()))), [])
    assert.match(await page.textContent('.season-status'), /Quý [1-4][\s\S]*còn \d+ ngày/)

    /* Bật override mùa Q2: ghi seasonOverride (có ngày hết hạn), mùa Q2 thành "đang chạy" */
    const site = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/site.json'), 'utf8'))
    await page.selectOption(`[data-path='${JSON.stringify(['site', 'override', 'id'])}']`, 'q2-he-bien')
    await page.click('[data-override="on"]')
    const saved = await page.evaluate(() => MODES.site.working(state.bundle))
    assert.equal(saved.seasonOverride.id, 'q2-he-bien')
    assert.match(saved.seasonOverride.until, /^\d{4}-\d{2}-\d{2}$/)
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    assert.match(await page.textContent('.season-status'), /Q2 · Hè Biển[\s\S]*do override/)
    const q2 = site.seasons.findIndex(x => x.id === 'q2-he-bien')
    assert.match(await page.textContent(`[data-tab="s${q2}"]`), /^● /)
    /* Ngày kết thúc đã qua → báo lỗi */
    await page.fill(`[data-path='${JSON.stringify(['site', 'override', 'until'])}']`, '2020-01-01')
    assert.ok((await page.evaluate(() => computeErrors())).some(m => m.startsWith('Override')))
    await page.click('[data-override="off"]')
    assert.ok(!('seasonOverride' in await page.evaluate(() => MODES.site.working(state.bundle))))

    /* Cảnh báo mùa không bao giờ hiện: kéo Lúa chín xuống dưới Q3 + Q4 → bị che hết ngày */
    assert.ok(!(await page.textContent('.tabs, [role="tablist"], body')).includes('⚠ Lúa'), 'dữ liệu hiện tại: Lúa chín vẫn hiện được')
    const lua = site.seasons.findIndex(x => x.id === 'lua-chin')
    await page.click(`[data-tab="s${lua}"]`)
    for (let i = lua; i < site.seasons.length - 1; i++) await page.click(`[data-season-op="down"][data-index="${i}"]`)
    const last = site.seasons.length - 1
    assert.match(await page.textContent(`[data-tab="s${last}"]`), /⚠/)
    assert.match(await page.textContent('.editor, main, body'), /Sẽ không bao giờ hiện: mọi ngày của mùa này đều trùng mùa đứng trước \(.*Q3/)
    await page.click('[data-tab="general"]')
    assert.match(await page.textContent('.season-reach'), /1 mùa đang bật nhưng sẽ không hiện/)
    /* Đưa lại lên đầu: hết cảnh báo; Q3 trùng một phần với Lúa chín chỉ là ghi chú */
    await page.click(`.season-reach [data-tab="s${last}"]`)
    for (let i = last; i > lua; i--) await page.click(`[data-season-op="up"][data-index="${i}"]`)
    await page.click('[data-tab="general"]')
    assert.equal(await page.$('.season-reach'), null)
    const q3 = site.seasons.findIndex(x => x.id === 'q3-mua-vang-nui')
    await page.click(`[data-tab="s${q3}"]`)
    assert.match(await page.textContent('body'), /\d+ \/ \d+ ngày \(trong 3 năm tới\) trùng mùa đứng trước/)

    /* Tour nổi bật theo thứ tự tích chọn; {days} thiếu đếm ngược thì báo lỗi */
    await page.click(`[data-tab="s${q2}"]`)
    const toursPath = JSON.stringify(['site', 'seasons', q2, 'featuredTours'])
    await page.waitForSelector(`[data-path='${toursPath}']`)
    await page.uncheck(`[data-path='${toursPath}'][value="nha-trang-2-ngay"]`)
    await page.check(`[data-path='${toursPath}'][value="nha-trang-2-ngay"]`)
    assert.equal((await page.evaluate(i => MODES.site.working(state.bundle).seasons[i].featuredTours, q2)).at(-1), 'nha-trang-2-ngay')
    await page.selectOption(`[data-path='${JSON.stringify(['site', 'seasons', q2, 'countdown', 'event'])}']`, '')
    assert.ok((await page.evaluate(() => computeErrors())).some(m => m.includes('{days}')))
    assert.deepEqual(errors, [])
    await close()
})

test('trang quản trị – Cẩm nang, Cảng tàu & đường sắt: mở không đổi dữ liệu, dòng ga sai bị chặn', async () => {
    const fs = require('fs')
    const path = require('path')
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    const guides = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/guides.json'), 'utf8')).guides
    await page.evaluate(() => { location.hash = '#/guides' })
    await page.waitForSelector('[data-item-add]')
    assert.equal(await page.locator('.tabs [role=tab]').count(), guides.length + 2, 'tab Chung + mỗi bài một tab + tab bản dịch')
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    assert.deepEqual(await page.evaluate(() => Object.keys(MODES.guides.files(workingCopy()))), [])
    await page.click('[data-item-add]')
    assert.ok((await page.evaluate(() => computeErrors())).some(m => m.startsWith(`Bài ${guides.length + 1}`)))

    await page.evaluate(() => { location.hash = '#/transport' })
    await page.waitForSelector('.tabs [data-tab=rail]')
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    assert.deepEqual(await page.evaluate(() => Object.keys(MODES.transport.files(workingCopy()))), [])
    await page.click('.tabs [data-tab=rail]')
    const box = page.locator(`[data-path='${JSON.stringify(['transport', 'rail', 'lines', 0, 'stations'])}']`)
    await box.fill(`${await box.inputValue()}\nGa không có km`)
    assert.match((await page.evaluate(() => computeErrors())).join('\n'), /không đúng dạng "Tên ga: km"/)
    assert.deepEqual(errors, [])
    await close()
})

test('trekking: lọc cung theo tháng / số ngày, danh sách đồ tick được nhớ trên máy và in riêng', async () => {
    const treks = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data/treks.json'), 'utf8')).treks
    const { page, errors, close } = await openPage('trekking/index.html')
    await page.waitForSelector('#trek-filter:not([hidden])')
    const shown = () => page.$$eval('[data-trek-level]:not([hidden])', a => a.length)
    assert.equal(await shown(), treks.length)
    await page.selectOption('select[name=month]', '1')
    assert.equal(await shown(), treks.filter(x => x.bestMonths.includes(1)).length)
    await page.selectOption('select[name=days]', '3')
    assert.equal(await shown(), treks.filter(x => x.bestMonths.includes(1) && x.days >= 3).length)
    await page.selectOption('select[name=level]', 'easy')
    assert.equal(await shown(), 0)
    assert.equal(await page.$eval('.trek-filter__empty', x => x.hidden), false, 'không còn cung nào thì báo')
    assert.equal(await page.$$eval('[data-trek-group]:not([hidden])', a => a.length), 0, 'ẩn cả nhóm độ khó trống')

    const tr = treks[0]
    await page.goto(`${page.url().replace(/trekking\/.*$/, '')}trekking/${tr.id}/index.html`)
    await page.waitForSelector('.trek-gear__bar:not([hidden])')
    await page.click('[data-gear-item="1"]')
    await page.reload()
    await page.waitForSelector('.trek-gear__bar:not([hidden])')
    assert.equal(await page.$eval('[data-gear-item="1"]', x => x.checked), true, 'món đã tick được nhớ sau khi tải lại')
    assert.match(await page.$eval('.trek-gear__count', x => x.textContent), /^1\//)
    await page.click('[data-gear-action="print"]')
    const printed = await page.evaluate(() => window.__printed)
    assert.equal(printed?.count, 1)
    assert.match(printed.bodyClass, /print-gear/)
    await page.click('[data-gear-action="reset"]')
    assert.equal(await page.$$eval('[data-gear-item]:checked', a => a.length), 0)
    assert.deepEqual(errors, [])
    await close()
})

test('tour & combo: lọc theo phong cách / số ngày / tháng', async () => {
    const { tours } = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data/tours.json'), 'utf8'))
    const dests = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data/destinations.json'), 'utf8')).destinations
    /* Tháng đẹp của tour: đẹp ở mọi điểm của hành trình (không có tháng chung thì theo điểm đầu) – như tourBestMonths */
    const months = id => dests.find(d => d.id === id).bestMonths
    const bestOf = x => {
        let cur = x.dest
        const lists = x.plan.map(d => months(cur = d.dest || cur))
        const common = lists[0].filter(m => lists.every(l => l.includes(m)))
        return common.length ? common : lists[0]
    }
    const { page, errors, close } = await openPage('tour/index.html')
    await page.waitForSelector('#tour-filter:not([hidden])')
    const shown = () => page.$$eval('[data-tour-style]:not([hidden])', a => a.length)
    assert.equal(await shown(), tours.length)
    await page.selectOption('#tour-filter select[name=days]', '1')
    assert.equal(await shown(), tours.filter(x => x.days === 1).length)
    await page.selectOption('#tour-filter select[name=days]', '')
    await page.selectOption('#tour-filter select[name=month]', '12')
    assert.equal(await shown(), tours.filter(x => bestOf(x).includes(12)).length)
    await page.selectOption('#tour-filter select[name=style]', 'culture')
    assert.equal(await shown(), tours.filter(x => bestOf(x).includes(12) && x.style === 'culture').length)
    assert.deepEqual(errors, [])
    await close()
})

test('trang quản trị – Tour & combo: mở không đổi dữ liệu, chọn điểm đến hiện điểm tham quan, đủ thông tin thì hết lỗi', async () => {
    const fs = require('fs')
    const path = require('path')
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    const { tours } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/tours.json'), 'utf8'))
    await page.evaluate(() => { location.hash = '#/tours' })
    await page.waitForSelector('[data-item-add]')
    assert.equal(await page.locator('.tabs [role=tab]').count(), tours.length + 1, 'mỗi tour một tab + tab bản dịch')
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    assert.deepEqual(await page.evaluate(() => Object.keys(MODES.tours.files(workingCopy()))), [])

    await page.click('[data-item-add]')
    const i = tours.length
    const at = p => `[data-path='${JSON.stringify(['tours', 'tours', i, ...p])}']`
    assert.ok((await page.evaluate(() => computeErrors())).some(m => m.includes('chọn điểm đến')))
    await page.selectOption(at(['dest']), 'ninh-binh')
    await page.waitForSelector(`${at(['plan', 0, 'sights'])}[value="Hang Múa"]`)
    await page.fill(at(['id']), 'thu-ninh-binh')
    for (const k of ['name', 'summary']) { await page.fill(at([k, 0]), 'vi'); await page.fill(at([k, 1]), 'en') }
    for (const j of [0, 1]) for (const k of ['title', 'text']) { await page.fill(at(['plan', j, k, 0]), 'vi'); await page.fill(at(['plan', j, k, 1]), 'en') }
    await page.check(`${at(['plan', 0, 'sights'])}[value="Hang Múa"]`)
    await page.check(`${at(['stay'])}[value="homestay"]`)
    await page.uncheck(`${at(['stay'])}[value="hotel"]`)
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    assert.match(await page.textContent('.notice'), /Vé các điểm/)
    assert.deepEqual(errors, [])
    await close()
})

test('tour: tùy chỉnh – bỏ / thêm điểm tính lại chi phí, nhớ sau khi tải lại, về lịch gốc', async () => {
    const { page, errors, close } = await openPage('tour/da-lat-nha-trang-5-ngay/index.html')
    await page.waitForSelector('.pkg-custom-hint:not([hidden])')
    const total = () => page.textContent('[data-cost-total]')
    const start = await total()
    await page.uncheck('[data-pick="3:Cáp treo + VinWonders Nha Trang"]')
    const less = await total()
    assert.notEqual(less, start, 'bỏ điểm có vé phải làm tổng thay đổi')
    await page.reload()
    await page.waitForSelector('.pkg-custom-hint:not([hidden])')
    assert.equal(await total(), less, 'lựa chọn được nhớ sau khi tải lại')
    assert.equal(await page.$eval('[data-pick="3:Cáp treo + VinWonders Nha Trang"]', x => x.checked), false)
    await page.click('[data-custom-reset]')
    assert.equal(await total(), start, 'về lịch gốc')
    assert.deepEqual(errors, [])
    await close()
})

test('tour liên tuyến: bản đồ hành trình có đủ điểm dừng đánh số và nhãn chặng', async () => {
    const { page, errors, close } = await openPage('tour/hue-da-nang-hoi-an-5-ngay/index.html')
    await page.$eval('.pkg-map', x => x.scrollIntoView({ block: 'center' }))
    await page.waitForSelector('.pkg-map-pin', { state: 'attached', timeout: 15000 })
    const stops = JSON.parse(await page.$eval('.pkg-map', x => x.dataset.tourMap))
    assert.equal(await page.$$eval('.pkg-map-pin', a => a.length), stops.length)
    assert.equal(await page.$$eval('.pkg-map-leg', a => a.length), stops.length - 1)
    assert.match(await page.$eval('.pkg-map-leg', x => x.textContent), /~/, 'nhãn chặng có thời gian di chuyển')
    assert.deepEqual(errors, [])
    await close()
})

test('tour: chia sẻ lịch đã chỉnh qua link, xuất .ics theo ngày đi, in riêng lịch trình', async () => {
    const { page, errors, close } = await openPage('tour/da-lat-nha-trang-5-ngay/index.html')
    await page.waitForSelector('.pkg-actions:not([hidden])')
    await page.uncheck('[data-pick="3:Cáp treo + VinWonders Nha Trang"]')
    await page.click('[data-tour-action="share"]')
    const url = await page.evaluate(() => navigator.clipboard.readText())
    assert.match(url, /#c=[0-9a-z.]+$/, 'link chia sẻ mang lựa chọn đã chỉnh')

    /* Người nhận (trình duyệt khác, không có lựa chọn đã lưu) thấy đúng lịch đã chỉnh */
    const other = await openPage(`tour/da-lat-nha-trang-5-ngay/index.html${url.slice(url.indexOf('#'))}`)
    await other.page.waitForSelector('.pkg-actions:not([hidden])')
    assert.equal(await other.page.$eval('[data-pick="3:Cáp treo + VinWonders Nha Trang"]', x => x.checked), false)
    await other.close()

    await page.fill('[data-tour-start]', '2027-01-15')
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-tour-action="ics"]')])
    const ics = require('fs').readFileSync(await download.path(), 'utf8')
    assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 5, 'mỗi ngày một sự kiện')
    assert.match(ics, /DTSTART;TZID=Asia\/Ho_Chi_Minh:20270115T080000/)
    assert.match(ics, /DTSTART;TZID=Asia\/Ho_Chi_Minh:20270119T080000/)
    assert.doesNotMatch(ics.replace(/\r\n /g, ''), /• Cáp treo \+ VinWonders/, 'điểm đã bỏ không có trong lịch')
    assert.match(ics.replace(/\r\n /g, ''), /Tháp Bà Po Nagar/)

    await page.click('[data-tour-action="print"]')
    const printed = await page.evaluate(() => window.__printed)
    assert.equal(printed?.count, 1)
    assert.match(printed.bodyClass, /print-tour/)
    assert.deepEqual(errors, [])
    await close()
})

test('ô tìm kiếm: có trên mọi loại trang, hiểu "Phú Quốc 3 ngày", "Hội An ăn gì", chọn bằng bàn phím', async () => {
    for (const url of ['index.html', 'diem-den/hoi-an/index.html', 'ke-hoach/index.html', 'tour/index.html']) {
        const { page, close } = await openPage(url)
        assert.equal(await page.locator('#search-open').count(), 1, `${url} thiếu nút tìm`)
        await close()
    }
    const { page, errors, close } = await openPage('cam-nang/index.html')
    await page.keyboard.press('/')
    await page.waitForSelector('.search:not([hidden])')
    const first = async q => {
        await page.fill('.search__input', q)
        await page.waitForFunction(() => document.querySelector('.search__item, .search__empty'))
        return page.$eval('.search__item strong', x => x.textContent).catch(() => '')
    }
    assert.match(await first('Phú Quốc 3 ngày'), /Phú Quốc nghỉ dưỡng/)
    assert.match(await first('hoi an an gi'), /Hội An: ăn gì/)
    assert.match(await first('da lat nha trang'), /Đà Lạt – Nha Trang/)
    await page.fill('.search__input', 'xyzabc')
    await page.waitForSelector('.search__empty')
    await page.fill('.search__input', 'Hội An ăn gì')
    await page.waitForSelector('.search__item')
    await Promise.all([page.waitForURL(/diem-den\/hoi-an\/#food$/), page.keyboard.press('Enter')])
    assert.deepEqual(errors, [])
    await close()
})

test('đã xem gần đây: trang điểm đến, tour, trekking hiện lại ở trang chủ', async () => {
    const { page, errors, close } = await openPage('index.html')
    assert.ok(await page.isHidden('#recent'), 'chưa xem gì thì ẩn mục đã xem')
    for (const url of ['diem-den/hoi-an/index.html', 'tour/da-lat-3-ngay/index.html', 'trekking/lao-than/index.html']) {
        await page.goto(`${server.url}${url}`)
        await page.waitForLoadState('load')
    }
    await page.goto(`${server.url}index.html`)
    const items = await page.$$eval('#recent-list .recent__item', a => a.map(x => x.getAttribute('href')))
    assert.deepEqual(items, ['trekking/lao-than/index.html', 'tour/da-lat-3-ngay/index.html', 'diem-den/hoi-an/index.html'])
    await page.goto(`${server.url}en/index.html`)
    assert.ok((await page.textContent('#recent-list')).includes('Hoi An'), 'trang tiếng Anh dùng tên tiếng Anh của điểm đến')
    await page.click('#recent-clear')
    assert.ok(await page.isHidden('#recent'))
    await page.reload()
    assert.ok(await page.isHidden('#recent'), 'xóa lịch sử phải giữ sau khi tải lại')
    assert.deepEqual(errors, [])
    await close()
})

test('cài app (PWA): nút chỉ hiện khi trình duyệt cho cài, bấm mở hộp cài', async () => {
    const { page, errors, close } = await openPage('index.html')
    assert.ok(await page.isHidden('#install-app'), 'chưa có beforeinstallprompt thì ẩn nút')
    await page.evaluate(() => {
        const e = new Event('beforeinstallprompt', { cancelable: true })
        e.prompt = () => { window.__installPrompted = true }
        e.userChoice = Promise.resolve({ outcome: 'accepted' })
        window.dispatchEvent(e)
    })
    assert.ok(await page.isVisible('#install-app'))
    await page.click('#install-app')
    assert.equal(await page.evaluate(() => window.__installPrompted), true)
    await page.waitForFunction(() => document.querySelector('.install').hidden)
    assert.deepEqual(errors, [])
    await close()
})

test('so sánh điểm đến: chọn theo link ?d=, đổi lựa chọn cập nhật cột và link', async () => {
    const { page, errors, close } = await openPage('so-sanh/index.html?d=da-lat,sa-pa,hoi-an')
    const cols = () => page.$$eval('thead th[data-col]:not([hidden])', a => a.map(x => x.dataset.col))
    assert.deepEqual(await cols(), ['da-lat', 'sa-pa', 'hoi-an'])
    await page.selectOption('[data-compare-pick="2"]', '')
    assert.deepEqual(await cols(), ['da-lat', 'sa-pa'])
    assert.match(page.url(), /d=da-lat(%2C|,)sa-pa$/)
    await page.selectOption('[data-compare-pick="0"]', 'phu-quoc')
    assert.deepEqual(await cols(), ['phu-quoc', 'sa-pa'], 'cột theo đúng thứ tự đã chọn')
    assert.match(await page.textContent('tbody tr:nth-child(5) td[data-col="phu-quoc"]'), /Tiết kiệm/)
    assert.deepEqual(errors, [])
    await close()
})

test('trang quản trị – Đối tác xanh: mở không đổi dữ liệu, thêm đối tác ghi vào đúng điểm đến, Tổng quan có mục Bền vững', async () => {
    const fs = require('fs')
    const path = require('path')
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    /* Tổng quan: mục Bền vững, số tour chưa rà mục động vật đúng với dữ liệu */
    const { tours } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/tours.json'), 'utf8'))
    const unchecked = tours.filter(x => typeof x.animalFree !== 'boolean').length
    assert.match(await page.textContent('#app'), new RegExp(`${unchecked} / ${tours.length} tour`))
    assert.match(await page.textContent('#app'), /Đối tác có chứng nhận còn hiệu lực/)

    await page.evaluate(() => { location.hash = '#/partners' })
    await page.waitForSelector('[data-op="add"]')
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    assert.deepEqual(await page.evaluate(() => Object.keys(MODES.partners.files(workingCopy()))), [], 'mở ra lưu lại: places.json không đổi')
    await page.click('[data-op="add"]')
    assert.ok((await page.evaluate(() => computeErrors())).some(m => m.startsWith('Đối tác 1')), 'đối tác trống phải báo lỗi')
    const sel = p => `[data-path='${JSON.stringify(['partners', 'partners', 0, ...p])}']`
    await page.selectOption(sel(['dest']), 'sa-pa')
    await page.fill(sel(['name']), 'Homestay Thử')
    for (const k of ['area', 'note']) { await page.fill(sel([k, 0]), 'vi'); await page.fill(sel([k, 1]), 'en') }
    await page.fill(sel(['price', 0]), '300000')
    await page.fill(sel(['price', 1]), '600000')
    assert.match((await page.evaluate(() => computeErrors())).join('\n'), /link bằng chứng/)
    await page.fill(sel(['certifications', 0, 'proof']), 'https://example.org/chung-nhan')
    await page.fill(sel(['certifications', 0, 'verifiedBy']), 'Việt Travel')
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    const out = await page.evaluate(() => {
        const places = MODES.partners.working(state.bundle)
        const files = MODES.partners.files(places)
        return { stays: places.places['sa-pa'].stays, before: state.data.places.places['sa-pa'].stays.length, files: Object.keys(files) }
    })
    assert.equal(out.stays.length, out.before + 1)
    const added = out.stays[out.stays.length - 1]
    assert.equal(added.name, 'Homestay Thử')
    assert.equal(added.certifications[0].scheme, 'cong-dong')
    assert.ok(!('_key' in added) && !('dest' in added), 'không ghi trường nội bộ vào dữ liệu')
    assert.deepEqual(out.files, ['data/places.json'])
    /* Đối tác có sẵn: mở – ghép lại giữ nguyên vị trí; đổi điểm đến thì chuyển sang điểm mới; đếm vào số liệu bền vững */
    const round = await page.evaluate(() => {
        const saved = state.data.places
        const p = clone(saved)
        p.places['hoi-an'].stays.splice(1, 0, { area: ['a', 'a'], name: 'KS X', type: 'hotel', price: [1, 2], note: ['n', 'n'],
            certifications: [{ scheme: 'green-key', verifiedAt: MONTH(), proof: 'https://example.org/x', verifiedBy: 'VT' }] })
        state.data.places = p
        const e = toEditablePartners(p)
        const same = JSON.stringify(fromEditablePartners(e)) === JSON.stringify(p)
        const stats = greenStats(p)
        e.partners[0].dest = 'da-nang'
        const moved = fromEditablePartners(e)
        state.data.places = saved
        return { same, stats: [stats.partners, stats.verified, stats.certified, stats.community],
            left: moved.places['hoi-an'].stays.some(s => s.name), dn: moved.places['da-nang'].stays.at(-1).name }
    })
    assert.equal(round.same, true)
    assert.deepEqual(round.stats, [1, 1, 1, 0])
    assert.equal(round.left, false)
    assert.equal(round.dn, 'KS X')
    assert.deepEqual(errors, [])
    await close()
})

test('trang quản trị – dấu rà soát tour, lễ hội chưa có ngày, Cấu hình tính năng, Trang tin cậy', async () => {
    const fs = require('fs')
    const path = require('path')
    const root = path.join(__dirname, '..')
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(root, decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    /* Số tính năng đang bật đếm theo assets/js/config.js thật (khóa nào có giá trị) */
    const siteCfg = siteConfig()
    const enabled = [siteCfg.newsletterEndpoint, siteCfg.reportEndpoint, siteCfg.assistantEndpoint, siteCfg.metricsEndpoint,
        [...Object.values(siteCfg.affiliate.params), ...Object.values(siteCfg.affiliate.wrap)].some(Boolean),
        siteCfg.giscus.repoId && siteCfg.giscus.category && siteCfg.giscus.categoryId].filter(Boolean).length
    assert.match(await page.textContent('[data-config-card]'), new RegExp(`${enabled} \\/ 6 tính năng`))

    /* Mục 5: tab tour mang dấu ✓ / ⚠ / ? theo animalFree; lễ hội chưa có ngày được đánh dấu */
    const { tours } = JSON.parse(fs.readFileSync(path.join(root, 'data/tours.json'), 'utf8'))
    await page.evaluate(() => { location.hash = '#/tours' })
    await page.waitForSelector('[data-animal-summary]')
    const labels = await page.$$eval('[role="tab"][data-tab^="u"]', els => els.map(x => x.textContent.trim()))
    tours.forEach((tp, i) => assert.ok(labels[i].startsWith(tp.animalFree === true ? '✓' : tp.animalFree === false ? '⚠' : '?'), `${tp.id}: ${labels[i]}`))
    assert.match(await page.textContent('[data-animal-summary]'), new RegExp(`✓ ${tours.filter(x => x.animalFree === true).length} đã rà`))
    const { events } = JSON.parse(fs.readFileSync(path.join(root, 'data/events.json'), 'utf8'))
    const undated = events.filter(x => x.type === 'festival' && !x.dates && !x.lunarDates).length
    await page.evaluate(() => { location.hash = '#/events' })
    await page.waitForSelector('[data-undated]')
    assert.match(await page.textContent('[data-undated]'), new RegExp(`${undated} lễ hội chưa có ngày`))
    assert.equal((await page.textContent('#app')).split('⚠ chưa có ngày').length - 1, undated)

    /* Mục 3: mở không đổi gì; điền khóa → chỉ sửa đúng dòng trong config.js, giữ chú thích */
    await page.evaluate(() => { location.hash = '#/config' })
    await page.waitForSelector('.cfg-status')
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    assert.deepEqual(await page.evaluate(() => Object.keys(MODES.config.files(workingCopy()))), [])
    const cfg = id => `[data-path='${JSON.stringify(['config', id])}']`
    await page.fill(cfg('newsletterEndpoint'), 'formspree.io/f/abc')
    assert.match((await page.evaluate(() => computeErrors())).join('\n'), /https:\/\//)
    await page.fill(cfg('newsletterEndpoint'), 'https://formspree.io/f/abc')
    await page.click('[role="tab"][data-tab="aff"]')
    await page.fill(cfg('param:booking.com'), 'aid=123')
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    const text = await page.evaluate(() => MODES.config.files(workingCopy())['assets/js/config.js'])
    const before = fs.readFileSync(path.join(root, 'assets/js/config.js'), 'utf8').split('\n')
    const after = text.split('\n')
    assert.equal(after.length, before.length)
    assert.deepEqual(after.map((l, i) => l !== before[i] ? i : -1).filter(i => i >= 0).map(i => after[i].trim()),
        ["newsletterEndpoint: 'https://formspree.io/f/abc',", "params: { 'booking.com': 'aid=123', 'agoda.com': '', 'airbnb.com': '', 'vexere.com': '' },"])

    /* Mục 4: mở không đổi gì; thêm trải nghiệm thật → ghi vào hub.experiences, cập nhật tháng */
    await page.evaluate(() => { location.hash = '#/trust' })
    await page.waitForSelector('[role="tab"][data-tab="stories"]')
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    assert.deepEqual(await page.evaluate(() => Object.keys(MODES.trust.files(workingCopy()))), [], 'mở ra lưu lại: trust.json không đổi')
    await page.click('[role="tab"][data-tab="stories"]')
    await page.click('[data-op="add"]')
    assert.ok((await page.evaluate(() => computeErrors())).some(m => m.startsWith('Trải nghiệm 1')))
    const ex = p => `[data-path='${JSON.stringify(['trust', 'experiences', 0, ...p])}']`
    for (const k of ['title', 'text']) { await page.fill(ex([k, 0]), `vi ${k} {link:cam-ket}`); await page.fill(ex([k, 1]), `en ${k}`) }
    await page.selectOption(ex(['dest']), 'sa-pa')
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    await page.fill(ex(['title', 0]), 'vi {sai}')
    assert.match((await page.evaluate(() => computeErrors())).join('\n'), /chỗ giữ \{sai\}/)
    await page.fill(ex(['title', 0]), 'Một chuyến')
    const out = await page.evaluate(() => { const w = workingCopy(); return { w, files: Object.keys(MODES.trust.files(w)), month: MONTH() } })
    assert.deepEqual(out.files, ['data/trust.json'])
    assert.equal(out.w.updated, out.month)
    assert.deepEqual(out.w.hub.experiences, [{ title: ['Một chuyến', 'en title'], text: ['vi text {link:cam-ket}', 'en text'], month: out.month, dest: 'sa-pa' }])
    assert.deepEqual(errors, [])
    await close()
})

test('trang Bền vững / tin cậy: nội dung lấy từ data/trust.json, điền chỗ giữ', async () => {
    const fs = require('fs')
    const path = require('path')
    const html = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
    const trust = JSON.parse(html('data/trust.json'))
    const about = html('ve-chung-toi/index.html')
    assert.ok(!/\{(dest|tours|link:|issues|privacy)/.test(about + html('cam-ket/index.html') + html('ben-vung/index.html') + html('tieu-chi-badge/index.html')), 'không còn chỗ giữ chưa điền')
    assert.match(about, new RegExp(`Site hiện có ${JSON.parse(html('data/destinations.json')).destinations.length} điểm đến`))
    assert.ok(about.includes('href="../cach-tinh-chi-phi/index.html">Cách tính chi phí</a>'))
    trust.hub.does.forEach(p => assert.ok(html('ben-vung/index.html').includes(p[0])))
    assert.equal(html('ben-vung/index.html').includes('id="trai-nghiem"'), trust.hub.experiences.length > 0)
})

test('bền vững đợt 3 – trang điểm đến: dải tóm tắt, thanh CO₂ theo hub (tab trên điện thoại, nhớ lựa chọn), nút lên kế hoạch đi tàu', async () => {
    const { page, errors, close } = await openPage('diem-den/hoi-an/index.html', { viewport: { width: 375, height: 800 } })
    assert.match(await page.textContent('.green-summary'), /Có ga Đà Nẵng/)
    const active = () => page.$eval('.co2-panel--active', el => el.dataset.co2Panel)
    const first = await active()
    const other = first === 'ha-noi' ? 'sai-gon' : 'ha-noi'
    await page.click(`[data-co2-hub="${other}"]`)
    assert.equal(await active(), other)
    assert.equal(await page.$eval(`[data-co2-hub="${other}"]`, b => b.getAttribute('aria-selected')), 'true')
    await page.reload()
    assert.equal(await active(), other, 'nhớ hub đã chọn trên máy này')
    /* Thanh mọc tới độ dài thật khi cuộn tới */
    await page.locator('.co2-compare').scrollIntoViewIfNeeded()
    await page.waitForFunction(() => !document.querySelector('.co2-compare--wait'))
    /* Nút đi tàu mở planner dựng sẵn: đi và về bằng tàu */
    const href = await page.$eval('.co2-panel--active [data-train-plan]', a => a.getAttribute('href'))
    assert.match(href, /ke-hoach\/index\.html\?p=hoi-an\.\d&o=(ha-noi|sai-gon)&t=/)
    await page.click('.co2-panel--active [data-train-plan]')
    await page.waitForSelector('#planner-co2')
    assert.equal(await page.$$eval('.leg__mode--active', a => a.filter(b => b.dataset.mode !== 'train').length), 0)
    assert.deepEqual(errors, [])
    await close()
})

test('bền vững – phần còn lại: chuyến đi xanh + so sánh trước/sau, dải Khám phá, lọc CO₂ Đà Nẵng, lọc tour xanh, badge trong tìm kiếm, ô Cẩm nang, tiêu chí Eco', async () => {
    /* Lên kế hoạch: % quãng đường bằng tàu, bấm đổi → bảng trước / sau, hoàn tác về như cũ; bản chữ có CO₂ */
    const plan = await openPage('ke-hoach/index.html?p=ha-noi.2,hue.2,da-nang.2')
    const p = plan.page
    await p.waitForSelector('#planner-co2')
    const pct = () => p.textContent('.co2-card__foot').then(s => Number(s.match(/(\d+)%/)[1]))
    const total = () => p.$eval('[data-co2-total]', el => Number(el.dataset.co2Total))
    const before = await pct()
    const co2Before = await total()
    /* Thẻ CO₂: thanh chia theo chặng, vạch mốc "ít nhất có thể", nút nói trước số kg bớt được */
    assert.equal(await p.$$eval('.co2-card__seg', a => a.length), 2)
    assert.match(await p.textContent('.co2-card__floor-text'), /Ít nhất có thể với các phương tiện có sẵn: ~\d+ kg CO₂e/)
    const btnText = await p.textContent('.co2-card__btn')
    const kg = Number(btnText.match(/−([\d.]+) kg/)[1].replace(/\./g, ''))
    assert.ok(kg > 0, btnText)
    await p.click('.co2-card__btn')
    await p.waitForSelector('.train-compare')
    const cells = await p.$$eval('.train-compare tbody tr', rows => rows.map(r => [...r.querySelectorAll('td')].map(td => td.textContent.trim())))
    assert.equal(cells.length, 4)
    assert.match(cells[2][0], /^~/, 'bảng trước / sau có thời gian di chuyển')
    assert.notEqual(cells[2][0], cells[2][1])
    assert.equal(cells[3][0], `${before}%`)
    assert.ok(Number(cells[3][1].replace('%', '')) > before, 'sau khi đổi, % đi tàu tăng')
    assert.equal(await pct(), Number(cells[3][1].replace('%', '')))
    assert.ok(Math.abs(co2Before - (await total()) - kg) <= 1, 'số kg trên nút khớp với mức giảm thật')
    await p.click('[data-action="undo-train"]')
    assert.equal(await p.$('.train-compare'), null)
    assert.equal(await pct(), before)
    assert.ok(await p.$('.co2-card .btn-link[data-action="all-train"]'), 'vừa hoàn tác thì gợi ý đi tàu thành link chữ')
    assert.equal(await p.$('.co2-card__btn'), null)
    /* Từng chặng: nhãn "ít CO₂ nhất" + dòng chênh lệch có cả thời gian sau khi đổi phương tiện */
    assert.ok(await p.$('.leg__best'))
    const leg = await p.$eval('.leg__mode--active', b => ({ key: b.dataset.leg, mode: b.dataset.mode }))
    const other = await p.$eval(`[data-leg="${leg.key}"]:not(.leg__mode--active)`, b => b.dataset.mode)
    await p.click(`[data-leg="${leg.key}"][data-mode="${other}"]`)
    assert.match(await p.textContent('.leg__diff'), /So với .+: [−+].+giờ|So với .+: [−+].+phút/)
    assert.ok(await p.$('.leg__diff--fresh'))
    assert.equal(await p.$('.co2-card .btn-link[data-action="all-train"]'), null, 'kế hoạch đổi thì nút đi tàu trở lại')
    const text = await p.evaluate(() => planAsText(planner.plan))
    assert.match(text, /Phát thải khi di chuyển: .+ \/ người/)
    assert.match(text, /Cách tính: http.+cach-tinh-chi-phi\/index\.html#co2/)
    assert.deepEqual(plan.errors, [])
    await plan.close()

    /* Trang chủ: dải giới thiệu; bấm số điểm đi tàu bật bộ lọc; lọc Ít CO₂ từ Đà Nẵng */
    const home = await openPage('index.html')
    const h = home.page
    await h.waitForSelector('#explore-intro:not([hidden])')
    const rail = await h.evaluate(() => DESTINATIONS.filter(d => railStationOf(d.id)).length)
    assert.match(await h.textContent('#explore-intro'), new RegExp(`${rail} điểm đi tàu được`))
    assert.ok(await h.$('#explore-intro a[href*="tieu-chi-badge/"]'))
    await h.click('#explore-intro [data-rail-on]')
    assert.equal(await h.getAttribute('#rail-filter', 'aria-pressed'), 'true')
    assert.equal(await h.getAttribute('#dest-grid', 'data-results'), String(rail))
    await h.click('#rail-filter')
    /* Chip Ít CO₂: bật thì mở hàng nơi xuất phát (mặc định Hà Nội), chọn Đà Nẵng; thẻ ghi số CO₂ */
    assert.ok(!(await h.isVisible('#co2-origins [data-hub="da-nang"]')), 'hàng nơi xuất phát ẩn khi chưa bật')
    await h.click('#co2-filter')
    assert.equal(await h.getAttribute('#co2-filter', 'aria-pressed'), 'true')
    const hn = await h.evaluate(() => Object.values(DEST_CO2).filter(v => v[0] > 0 && v[0] <= CO2_MAX_KG).length)
    assert.equal(await h.getAttribute('#dest-grid', 'data-results'), String(hn))
    await h.click('#co2-origins [data-hub="da-nang"]')
    const dn = await h.evaluate(() => Object.values(DEST_CO2).filter(v => v[2] > 0 && v[2] <= CO2_MAX_KG).length)
    assert.ok(dn >= 3)
    assert.equal(await h.getAttribute('#dest-grid', 'data-results'), String(dn))
    assert.match(await h.textContent('#dest-grid .dest-card__hint--eco'), /Từ Đà Nẵng: .*kg CO₂e/)
    assert.equal(await h.textContent('#co2-origins [data-hub="da-nang"] .chip__count'), String(dn))
    /* Hàng lọc nhanh đồng bộ với bảng lọc: "Ít CO₂ từ Hà Nội" bật thì chip trong bảng cũng bật, nơi xuất phát về Hà Nội */
    await h.click('#quick-filters [data-quick="co2"]')
    assert.equal(await h.getAttribute('#co2-origins [data-hub="ha-noi"]', 'aria-pressed'), 'true')
    assert.equal(await h.getAttribute('#dest-grid', 'data-results'), String(hn))
    await h.click('#quick-filters [data-quick="rail"]')
    assert.equal(await h.getAttribute('#rail-filter', 'aria-pressed'), 'true')
    /* Số trên chip "Đi tàu được" tính theo bộ lọc khác đang bật */
    const both = await h.evaluate(() => DESTINATIONS.filter(d => railStationOf(d.id) && lowCo2(d.id, 'ha-noi')).length)
    assert.equal(await h.textContent('#rail-filter .chip__count'), String(both))
    await h.click('#filter-reset')
    assert.equal(await h.getAttribute('#quick-filters [data-quick="rail"]', 'aria-pressed'), 'false')
    assert.deepEqual(home.errors, [])
    await home.close()

    /* Mở từ link ?co2=da-nang: bộ lọc bật sẵn. Không còn kết quả thì gợi ý bỏ một điều kiện */
    const linked = await openPage('index.html?co2=da-nang')
    const l = linked.page
    assert.equal(await l.getAttribute('#co2-origins [data-hub="da-nang"]', 'aria-pressed'), 'true')
    await l.click('#category-filters .chip[data-value="hang-dong"]')
    await l.click('#region-filters .chip[data-value="nam"]')
    assert.equal(await l.getAttribute('#dest-grid', 'data-results'), '0')
    assert.ok(await l.isVisible('#explore-relax [data-relax]'))
    await l.click('#explore-relax [data-relax]')
    assert.ok(Number(await l.getAttribute('#dest-grid', 'data-results')) > 0)
    assert.deepEqual(linked.errors, [])
    await linked.close()

    /* Tour: lọc Tour xanh */
    const tour = await openPage('tour/index.html')
    await tour.page.waitForSelector('#tour-filter:not([hidden])')
    const visible = () => tour.page.$$eval('[data-tour-style]', c => c.filter(x => !x.hidden).length)
    const all = await visible()
    await tour.page.click('#tour-filter label:has(input[value="animal"])')
    assert.ok(await tour.page.$eval('#tour-filter input[value="animal"]', i => i.checked))
    const animal = await tour.page.$$eval('[data-tour-green]', c => c.filter(x => x.dataset.tourGreen.split(' ').includes('animal')).length)
    assert.equal(await visible(), animal)
    assert.ok(animal > 0 && animal < all)
    assert.deepEqual(tour.errors, [])
    await tour.close()

    /* Tìm kiếm: icon badge cạnh kết quả; trang Cẩm nang có ô Du lịch bền vững */
    const guide = await openPage('cam-nang/index.html')
    const g = guide.page
    assert.ok(await g.$('.guides__eco[href*="ben-vung/"]'))
    await g.keyboard.press('/')
    await g.waitForSelector('.search:not([hidden])')
    await g.fill('.search__input', 'Huế')
    await g.waitForSelector('.search__item')
    assert.ok(await g.$('.search__item .search__badges i[aria-label="Đi tàu được"]'), 'Huế có ga tàu → icon Đi tàu được')
    assert.deepEqual(guide.errors, [])
    await guide.close()

    /* Tiêu chí badge: tiêu chí Eco và Cộng đồng lấy từ data/trust.json */
    const fs = require('fs')
    const path = require('path')
    const trust = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/trust.json'), 'utf8'))
    const html = fs.readFileSync(path.join(__dirname, '..', 'tieu-chi-badge/index.html'), 'utf8')
    assert.match(html, new RegExp(`Đạt ít nhất 3/${trust.selfCriteria.eco.length} tiêu chí`))
    trust.selfCriteria.eco.concat(trust.selfCriteria.community).forEach(x => assert.ok(html.includes(x[0]), x[0]))
})

test('Khám phá: chip chỗ ở xanh chỉ có khi đủ dữ liệu (từ 3 điểm đến)', async () => {
    const { page, errors, close } = await openPage('index.html')
    await page.waitForSelector('#rail-filter')
    const enough = await page.evaluate(() => ['certified', 'community', 'eco'].filter(k => DESTINATIONS.filter(d => destGreen(d.id)[k]).length >= 3).length)
    assert.equal(await page.$$eval('#eco-filters [data-eco="green"]', c => c.length), enough)
    assert.deepEqual(errors, [])
    await close()
})

test('trang quản trị – điểm tham quan: mở không đổi dữ liệu, sửa giới thiệu & hướng dẫn tham quan, thiếu bản dịch bị chặn', async () => {
    const fs = require('fs')
    const path = require('path')
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    await page.evaluate(() => { location.hash = '#/edit/hoi-an' })
    await page.waitForSelector('[role=tab][data-tab="sights"]')
    assert.deepEqual(await page.evaluate(() => Object.keys(buildFiles(workingCopy()))), [], 'mở ra lưu lại không đổi file nào')
    await page.click('[role=tab][data-tab="sights"]')
    const sel = p => `[data-path='${JSON.stringify(['sights', 0, 0, ...p])}']`
    await page.waitForSelector(sel(['about', 0]), { state: 'attached' })
    await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true }))
    await page.fill(sel(['guide', 0, 0]), 'Bước một đã sửa')
    await page.fill(sel(['guide', 0, 1]), 'Step one edited')
    const files = await page.evaluate(() => buildFiles(workingCopy()))
    assert.deepEqual(Object.keys(files), ['data/sights.json'])
    const s = JSON.parse(files['data/sights.json']).sights['hoi-an'][0][0]
    assert.deepEqual(s.guide[0], ['Bước một đã sửa', 'Step one edited'])
    assert.ok(s.about && s.duration, 'giữ nguyên giới thiệu, thời gian nên dành')
    await page.fill(sel(['about', 1]), '')
    assert.match((await page.evaluate(() => computeErrors())).join('\n'), /giới thiệu cần đủ 2 thứ tiếng/)
    assert.deepEqual(errors, [])
    await close()
})

test('trang quản trị – đối tác xanh: mẫu CSV, phiếu thông tin, nhập từ CSV', async () => {
    const fs = require('fs')
    const path = require('path')
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    await page.evaluate(() => { location.hash = '#/partners' })
    await page.waitForSelector('[data-partner-csv]')
    assert.deepEqual(await page.evaluate(() => Object.keys(MODES.partners.files(workingCopy()))), [], 'mở ra lưu lại không đổi file nào')

    /* Mẫu CSV: có BOM, đủ cột; nhập lại nguyên mẫu (chỉ có dòng ví dụ + đối tác đang có) không đổi dữ liệu */
    const tpl = await page.evaluate(() => partnerCsvTemplate())
    assert.ok(tpl.startsWith('﻿diem_den,ten_co_so,loai,'))
    assert.match(tpl, /VÍ DỤ/)
    await page.evaluate(t => importPartnersCsv(t), tpl)
    assert.deepEqual(await page.evaluate(() => Object.keys(MODES.partners.files(workingCopy()))), [], 'nhập lại mẫu không đổi dữ liệu')

    /* Phiếu thông tin lấy tiêu chí badge hiện hành */
    const form = await page.evaluate(() => partnerFormHtml())
    const trust = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/trust.json'), 'utf8'))
    assert.ok(form.includes(trust.selfCriteria.eco[0][0]) && form.includes(trust.selfCriteria.community[0][0]))
    assert.match(form, /<code>sa-pa<\/code>/)

    /* Nhập CSV kiểu Excel tiếng Việt: chấm phẩy, giá có dấu chấm, tháng dạng MM/YYYY, tên điểm đến thay cho mã */
    const csv = [
        'diem_den;ten_co_so;loai;khu_vuc_vi;khu_vuc_en;gia_thap;gia_cao;ghi_chu_vi;ghi_chu_en;chung_nhan;hang;thang_xac_minh;het_han;link_bang_chung;nguoi_xac_minh',
        'Sa Pa;Homestay Thử Nghiệm;Homestay;Bản Tả Van;Ta Van village;350.000;600k;"Chủ nhà người Giáy; có bữa tối";Run by a Giay family;Cộng đồng;;11/2026;;https://example.com/a.jpg;Người A',
        'sa-pa;Homestay Thử Nghiệm;;;;;;;;eco;;2026-11;;https://example.com/b.pdf;Người A',
        'Nơi không có;Cơ sở X;homestay;;;;;;;;;;;;',
    ].join('\r\n')
    await page.setInputFiles('#partner-csv-file', { name: 'doi-tac.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') })
    await page.waitForSelector('[role=status]')
    const log = await page.evaluate(() => state.partnerImport)
    assert.equal(log.added, 1)
    assert.equal(log.certs, 2)
    assert.equal(log.errors.length, 1)
    assert.match(log.errors[0], /Dòng 4: không nhận ra điểm đến/)
    const files = await page.evaluate(() => MODES.partners.files(workingCopy()))
    assert.deepEqual(Object.keys(files), ['data/places.json'])
    const stay = JSON.parse(files['data/places.json']).places['sa-pa'].stays.find(s => s.name === 'Homestay Thử Nghiệm')
    assert.deepEqual(stay.price, [350000, 600000])
    assert.equal(stay.type, 'homestay')
    assert.equal(stay.note[0], 'Chủ nhà người Giáy; có bữa tối')
    assert.deepEqual(stay.certifications.map(c => [c.scheme, c.verifiedAt]), [['cong-dong', '2026-11'], ['eco', '2026-11']])
    assert.ok(!(await page.evaluate(() => computeErrors())).some(x => x.includes('Homestay Thử Nghiệm')), 'đối tác nhập từ CSV hợp lệ')
    assert.deepEqual(errors, [])
    await close()
})

test('lướt → thêm → kế hoạch: nút trên thẻ, toast có liên kết, số trên menu, mở planner đã có điểm', async () => {
    const { page, errors, close } = await openPage('index.html')
    const card = page.locator('#dest-grid .card-plan[data-plan-add]').first()
    const id = await card.getAttribute('data-plan-add')
    const name = await card.getAttribute('data-plan-name')
    await card.click()
    await page.waitForSelector('.toast--action .toast__action')
    assert.equal((await page.textContent('.nav__link[href$="ke-hoach/index.html"] .nav__count')).trim(), '1', 'menu hiện số điểm trong kế hoạch')
    assert.ok(await card.evaluate(b => b.classList.contains('card-plan--added')), 'thẻ đổi sang "Trong kế hoạch"')
    /* Bấm lần 1 trên thẻ, lần 2 là liên kết trong toast → 2 lần bấm từ danh sách tới kế hoạch */
    await Promise.all([page.waitForURL(/ke-hoach/), page.click('.toast__action')])
    await page.waitForSelector('#planner-page:not([aria-busy])')
    assert.ok((await page.textContent('#planner-page')).includes(name), `planner có ${name} (${id})`)

    /* Gõ sai tên ở ô Khám phá: gợi ý tên gần đúng, bấm là tìm luôn */
    await page.goto(page.url().replace(/ke-hoach\/index\.html.*$/, 'index.html'))
    await page.fill('#explore-search', 'phu qoc')
    await page.waitForSelector('#explore-relax [data-try]')
    await page.click('#explore-relax [data-try="Phú Quốc"]')
    assert.equal(await page.inputValue('#explore-search'), 'Phú Quốc')
    await page.waitForSelector('#dest-grid .dest-card')
    assert.deepEqual(errors, [])
    await close()
})

test('chặn mạng (ảnh, thời tiết, bản đồ): mọi khối có trạng thái lỗi rõ ràng, không còn khối trống', async () => {
    const block = async page => {
        await page.context().route('https://api.open-meteo.com/**', r => r.abort())
        await page.context().route('https://cdnjs.cloudflare.com/ajax/libs/leaflet/**', r => r.abort())
        await page.context().route(/\.(jpe?g|png|webp|avif)(\?.*)?$/i, r => r.abort())
    }
    /* Ảnh lỗi: hoặc đã chuyển ảnh dự phòng, hoặc ẩn đi và hiện khung thay thế – không có ảnh vỡ đang hiện */
    const brokenImages = page => page.$$eval('img', imgs => imgs.filter(img => img.complete && img.naturalWidth === 0 && img.getAttribute('src')
        && !img.classList.contains('img--hidden') && img.getBoundingClientRect().width > 0 && getComputedStyle(img).visibility !== 'hidden').map(img => img.src.slice(-60)))
    const scrollAll = async page => {
        for (let y = 0; y < (await page.evaluate(() => document.body.scrollHeight)); y += 700) {
            await page.evaluate(top => window.scrollTo(0, top), y)
            await page.waitForTimeout(60)
        }
    }

    /* Trang điểm đến: thời tiết → lỗi + Thử lại + khí hậu theo tháng; bản đồ → thông báo */
    let { page, errors, close } = await openPage('offline.html')
    await block(page)
    await page.goto(page.url().replace('offline.html', 'diem-den/hoi-an/index.html'))
    await scrollAll(page)
    await page.waitForSelector('#weather .state--error [data-state-retry]')
    assert.ok(await page.$('#weather .state a[href="#climate"]'), 'chỉ sang khí hậu theo tháng')
    await page.waitForSelector('#dest-map .state')
    assert.match(await page.textContent('#dest-map'), /bản đồ/i)
    assert.deepEqual(await brokenImages(page), [], 'không còn ảnh vỡ trên trang điểm đến')
    /* Thử lại khi vẫn lỗi: hiện khung xương rồi lại báo lỗi, không trống */
    await page.click('#weather [data-state-retry]')
    await page.waitForSelector('#weather .state--error [data-state-retry]')
    await close()

    /* Trang chủ: ảnh thẻ, bản đồ Khám phá */
    ;({ page, errors, close } = await openPage('offline.html'))
    await block(page)
    await page.goto(page.url().replace('offline.html', 'index.html'))
    await scrollAll(page)
    assert.deepEqual(await brokenImages(page), [], 'không còn ảnh vỡ trên trang chủ')
    await page.click('[data-view="map"]')
    await page.waitForSelector('#explore-map .state')
    await close()

    /* Kế hoạch + tour */
    ;({ page, errors, close } = await openPage('offline.html'))
    await block(page)
    await page.goto(page.url().replace('offline.html', 'ke-hoach/index.html?p=hue.2,da-nang.2'))
    await page.waitForSelector('#planner-page:not([aria-busy])')
    await page.waitForSelector('#planner-map .state')
    await scrollAll(page)
    assert.deepEqual(await brokenImages(page), [], 'không còn ảnh vỡ trên trang kế hoạch')
    await page.goto(page.url().replace(/ke-hoach\/.*$/, 'tour/da-lat-3-ngay/index.html'))
    await scrollAll(page)
    assert.deepEqual(await brokenImages(page), [], 'không còn ảnh vỡ trên trang tour')
    assert.deepEqual(errors.filter(e => e.startsWith('JS')), [])
    await close()
})

test('mất mạng: thanh "Bạn đang ngoại tuyến" hiện, có mạng lại thì ẩn và báo', async () => {
    const { page, errors, close } = await openPage('index.html')
    assert.ok(await page.isHidden('.offline-bar'))
    await page.context().setOffline(true)
    await page.waitForSelector('.offline-bar:not([hidden])')
    assert.match(await page.textContent('.offline-bar'), /ngoại tuyến/)
    await page.context().setOffline(false)
    await page.waitForSelector('.offline-bar[hidden]', { state: 'attached' })
    await page.locator('.toast', { hasText: 'Đã có mạng lại' }).waitFor()
    assert.deepEqual(errors, [])
    await close()
})

test('thư viện lịch trình mẫu: lọc theo miền / đi tàu, mỗi miền ≥ 2 lịch, mở ra là planner đã điền sẵn', async () => {
    const { page, errors, close } = await openPage('ke-hoach/index.html')
    await page.waitForSelector('.planner__route[data-action="route"]')
    const counts = await page.evaluate(() => itineraryLibrary_().reduce((c, r) => ({ ...c, [r.region]: (c[r.region] || 0) + 1 }), {}))
    for (const region of ['bac', 'trung', 'nam']) assert.ok(counts[region] >= 2, `miền ${region} chỉ có ${counts[region] || 0} lịch mẫu`)
    const all = await page.locator('.planner__route[data-action="route"]').count()
    assert.ok(all >= 12, `thư viện có ${all} lịch (6 hành trình gợi ý + tour nhiều điểm)`)

    await page.click('[data-action="want-region"][data-region="nam"]')
    const metas = await page.$$eval('.planner__route-meta', a => a.map(x => x.textContent))
    assert.ok(metas.length >= 2 && metas.every(m => m.includes('Miền Nam')), 'lọc Miền Nam chỉ còn lịch miền Nam')
    await page.click('[data-action="want-train"]')
    assert.ok(await page.locator('.planner__route[data-action="route"]').count() <= metas.length)
    await page.click('[data-action="want-train"]')
    await page.locator('.planner__route', { hasText: 'Hà Tiên' }).click()
    await page.waitForFunction(() => document.querySelectorAll('.stop__name').length === 2)
    assert.deepEqual(await page.$$eval('.stop__name', a => a.map(x => x.textContent.trim())), ['Hà Tiên', 'Phú Quốc'])
    assert.deepEqual(errors, [])
    await close()
})

test('planner: thanh CO₂ từng chặng, kéo để đổi thứ tự, hiệu ứng thêm / xóa điểm', async () => {
    const { page, errors, close } = await openPage('ke-hoach/index.html?p=hue.2,da-nang.2,hoi-an.2&o=ha-noi')
    await page.waitForSelector('.planner--ready')
    /* Chặng Hà Nội → Huế có máy bay, tàu, xe: mỗi cách một thanh, cách ít CO₂ nhất tô xanh */
    const outbound = page.locator('.leg', { hasText: 'Đi từ Hà Nội' })
    assert.ok(await outbound.locator('.leg__co2-bar').count() >= 2, 'chặng đi có thanh so sánh CO₂')
    assert.equal(await outbound.locator('.leg__co2-bar--best').count(), 1)
    const widths = await outbound.locator('.leg__co2-bar > span').evaluateAll(a => a.map(x => parseFloat(x.style.getPropertyValue('--w'))))
    assert.ok(widths.includes(100) && Math.min(...widths) < 100, 'thanh dài nhất 100%, các cách khác ngắn hơn')

    const names = () => page.$$eval('.stop__name', a => a.map(x => x.textContent.trim()))
    assert.deepEqual(await names(), ['Cố đô Huế', 'Đà Nẵng', 'Phố cổ Hội An'])
    /* Kéo Huế xuống dưới Hội An */
    const handle = page.locator('.stop').first().locator('[data-drag]')
    const last = await page.locator('.stop').last().boundingBox()
    const box = await handle.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, last.y + last.height - 4, { steps: 8 })
    await page.mouse.up()
    await page.waitForFunction(() => document.querySelector('.stop__name')?.textContent.trim() !== 'Cố đô Huế')
    assert.deepEqual(await names(), ['Đà Nẵng', 'Phố cổ Hội An', 'Cố đô Huế'])
    assert.match(page.url(), /p=da-nang\.2,hoi-an\.2,hue\.2/, 'thứ tự mới lưu vào URL chia sẻ')
    assert.ok(await page.$('.stop--enter'), 'điểm vừa kéo được làm nổi lên')

    /* Xóa: thu lại rồi mới mất; thêm: điểm mới hiện dần */
    await page.locator('.stop').last().locator('[data-action="remove"]').click()
    await page.waitForFunction(() => document.querySelectorAll('.stop').length === 2)
    await page.selectOption('#planner-select', 'quy-nhon')
    await page.click('#planner-add [type="submit"]')
    await page.waitForFunction(() => document.querySelectorAll('.stop').length === 3)
    assert.equal(await page.locator('.stop--enter .stop__name').textContent(), 'Quy Nhơn')
    assert.deepEqual(errors, [])
    await close()
})

/* Quý 4 – WCAG 2.2 AA: axe-core trên 10 trang chính, giao diện sáng + tối, khổ điện thoại.
   Lỗi mức serious / critical làm test thất bại (minor / moderate chỉ in ra để theo dõi). */
test('a11y: axe-core không có lỗi serious/critical trên 10 trang chính (sáng + tối)', async () => {
    const axeSource = require('fs').readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')
    const pages = ['index.html', 'diem-den/hoi-an/index.html', 'ke-hoach/index.html', 'cam-nang/index.html', 'cam-nang/am-thuc/index.html',
        'le-hoi/index.html', 'tour/index.html', 'tour/da-lat-3-ngay/index.html', 'trekking/index.html', 'en/index.html']
    const problems = []
    for (const theme of ['light', 'dark']) for (const url of pages) {
        const { page, close } = await openPage(url, { viewport: { width: 390, height: 844 }, theme })
        await page.waitForLoadState('networkidle')
        await page.addScriptTag({ content: axeSource })
        const violations = await page.evaluate(async () => (await window.axe.run(document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
        })).violations.map(v => ({ id: v.id, impact: v.impact, targets: v.nodes.slice(0, 3).map(n => n.target.join(' ')) })))
        for (const v of violations) {
            const line = `${theme} ${url}: [${v.impact}] ${v.id} → ${v.targets.join(', ')}`
            if (v.impact === 'serious' || v.impact === 'critical') problems.push(line)
            else console.log('a11y (không chặn):', line)
        }
        await close()
    }
    assert.deepEqual(problems, [])
})

/* Quý 4 – 5 ngôn ngữ × sáng/tối × 360/1440px: không cuộn ngang, chip/nút không bị cắt chữ */
test('bố cục: 5 ngôn ngữ không tràn ngang và không cắt chữ ở 360px và 1440px', async () => {
    const problems = []
    const langs = ['', 'en/', 'ko/', 'zh/', 'ja/']
    for (const lang of langs) for (const rel of ['index.html', 'ke-hoach/index.html', 'cam-nang/index.html']) for (const width of [360, 1440]) {
        const { page, close } = await openPage(lang + rel, { viewport: { width, height: 800 }, theme: width === 360 ? 'dark' : 'light' })
        const found = await page.evaluate(() => {
            const out = []
            const root = document.scrollingElement
            if (root.scrollWidth > root.clientWidth + 1) out.push(`cuộn ngang ${root.scrollWidth}>${root.clientWidth}`)
            const hidden = el => { for (let a = el; a && a !== document.body; a = a.parentElement) { const s = getComputedStyle(a); if (s.position === 'fixed' || s.visibility === 'hidden' || s.display === 'none') return true } return false }
            for (const el of document.querySelectorAll('.chip, .button, .nav__link')) {
                if (!el.offsetParent || hidden(el)) continue
                const s = getComputedStyle(el)
                if (s.overflow !== 'visible' && s.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 1) out.push(`cắt chữ: ${el.className} "${el.textContent.trim().slice(0, 30)}"`)
            }
            return out.slice(0, 5)
        })
        found.forEach(f => problems.push(`${lang + rel} @${width}: ${f}`))
        await close()
    }
    assert.deepEqual(problems, [])
})

/* Kế hoạch UI/UX mục 4.1 / 4.2 / 4.4: 3 lối vào dưới ảnh bìa, trang chủ điện thoại gọn hơn, bộ lọc đang bật dính, sắp xếp tuyến báo km */
test('trang chủ: 3 lối vào, trang điện thoại gọn, bộ lọc đang bật dính khi cuộn; planner báo km tiết kiệm', async () => {
    const { page, errors, close } = await openPage('index.html', { viewport: { width: 390, height: 844 } })
    assert.equal(await page.$$eval('.home-entries .home-entry', a => a.length), 3)
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    assert.ok(height < 6300, `trang chủ trên điện thoại dài ${height}px`)
    const shown = sel => page.$$eval(sel, a => a.filter(e => e.getClientRects().length).length)
    for (const sel of ['.numbers', '.eco-home__tile', '.season__actions [data-quiz-open]']) assert.equal(await shown(sel), 0, `${sel} phải ẩn trên điện thoại`)
    /* Mục đăng ký nhận tin: ẩn tới khi có newsletterEndpoint, có thì hiện cả trên điện thoại */
    assert.equal(await shown('.subscribe'), siteConfig().newsletterEndpoint ? 1 : 0, '.subscribe hiện đúng theo newsletterEndpoint')
    assert.equal(await shown('.eco-home__more a'), 3)
    /* Ảnh dọc không kéo cao thẻ điểm đến: ảnh phủ đúng khung, không quyết định chiều cao */
    assert.ok(await page.$$eval('#dest-grid .dest-card', a => a.every(c => c.offsetHeight < 180)), 'thẻ điểm đến cao bất thường')
    assert.equal(await page.$$eval('#dest-grid .dest-card', a => a.length), 6, 'điện thoại hiện 6 thẻ mỗi lần')

    /* "Tôi biết muốn đi đâu" mở ô tìm kiếm; Esc đóng và trả focus về đúng nút */
    await page.click('.home-entries [data-search-open]')
    await page.waitForSelector('.search__input:focus')
    await page.keyboard.press('Escape')
    assert.ok(await page.evaluate(() => document.activeElement.matches('.home-entries [data-search-open]')))

    /* Bật một bộ lọc nhanh rồi cuộn xuống: hàng "Bộ lọc đang bật" nằm ngay dưới thanh menu */
    await page.click('#quick-filters [data-quick="rail"]')
    await page.waitForSelector('#active-filters:not([hidden])')
    await page.evaluate(() => window.scrollTo(0, document.getElementById('dest-grid').getBoundingClientRect().top + scrollY + 300))
    await page.waitForTimeout(100)
    const top = await page.evaluate(() => Math.round(document.getElementById('active-filters').getBoundingClientRect().top))
    const header = await page.evaluate(() => Math.round(document.querySelector('.header').getBoundingClientRect().bottom))
    assert.ok(Math.abs(top - header) <= 2, `bộ lọc đang bật ở ${top}px, thanh menu kết thúc ở ${header}px`)
    assert.deepEqual(errors, [])
    await close()

    /* Planner: sắp xếp tuyến ngắn nhất báo số km bớt được; bấm lại thì báo đã ngắn nhất */
    const p = await openPage('ke-hoach/index.html?p=sa-pa.2,hoi-an.2,ha-noi.2,hue.2')
    await p.page.click('[data-action="optimize"]')
    await p.page.waitForFunction(() => /ngắn hơn ~[\d.]+ km/.test(document.getElementById('toast')?.textContent || ''))
    await p.page.click('[data-action="optimize"]')
    await p.page.waitForFunction(() => /đã là ngắn nhất/.test(document.getElementById('toast')?.textContent || ''))
    await p.close()
})

test('trang quản trị – bản dịch Hàn / Trung / Nhật của cẩm nang: câu tiếng Việt vừa sửa cần dịch lại, lưu dọn khóa cũ', async () => {
    const fs = require('fs')
    const path = require('path')
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    for (const mode of ['guides', 'tours', 'treks', 'events', 'trust']) {
        await page.evaluate(m => { location.hash = `#/${m}` }, mode)
        await page.waitForSelector('[role=tab][data-tab="ctr"]')
        assert.deepEqual(await page.evaluate(m => Object.keys(MODES[m].files(workingCopy())), mode), [], `${mode}: mở ra lưu lại không đổi file nào`)
        assert.equal(await page.evaluate(m => ctrRows(m, workingCopy()).filter(r => r.status.ko !== 'done').length, mode), 0, `${mode}: mọi câu đã có bản tiếng Hàn`)
    }
    await page.evaluate(() => { location.hash = '#/guides' })
    await page.waitForSelector('[role=tab][data-tab="ctr"]')
    const guides = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/guides.json'), 'utf8')).guides
    const oldVi = guides[0].title[0]
    const newVi = `${oldVi} (bản sửa)`
    await page.fill(`[data-path='${JSON.stringify(['guides', 'guides', 0, 'title', 0])}']`, newVi)
    await page.click('[role=tab][data-tab="ctr"]')
    await page.waitForSelector('.ctr-row--stale')
    assert.match(await page.textContent('[role=tab][data-tab="ctr"]'), /1 cần dịch lại/)
    await page.click('[data-ctr-reuse]')
    const files = await page.evaluate(() => MODES.guides.files(workingCopy()))
    assert.deepEqual(Object.keys(files).sort(), ['data/guides.json', 'data/i18n/ja/guides.json', 'data/i18n/ko/guides.json', 'data/i18n/zh/guides.json'])
    const ko = JSON.parse(files['data/i18n/ko/guides.json'])
    const ja = JSON.parse(files['data/i18n/ja/guides.json'])
    const koOld = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/i18n/ko/guides.json'), 'utf8'))
    assert.equal(ko[newVi], koOld[oldVi], 'dùng lại bản dịch cũ cho câu mới')
    assert.ok(!(oldVi in ko) && !(oldVi in ja), 'bỏ khóa của câu cũ')
    assert.ok(!(newVi in ja), 'tiếng Nhật chưa dịch thì để trống (hiện tiếng Anh)')
    assert.match(await page.evaluate(() => MODES.guides.pr(workingCopy()).summary), /tiếng Nhật: bỏ 1 câu cũ, còn 1 câu chưa dịch/)
    await page.uncheck('[data-ctr-todo]')
    await page.fill(`[data-path='${JSON.stringify(['ctr', 'ko', newVi])}']`, '{x} 잘못된 번역')
    assert.match((await page.evaluate(() => computeErrors())).join('\n'), /Bản dịch tiếng Hàn: .* biến/)
    assert.deepEqual(errors, [])
    await close()
})

test('trang quản trị – Tổng quan: liên kết lọc (ít ảnh) luôn áp dụng, ?tab= mở thẳng tab', async () => {
    const fs = require('fs')
    const path = require('path')
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    const dests = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/destinations.json'), 'utf8')).destinations
    const few = dests.filter(d => 1 + d.gallery.length < 6).length
    assert.match(await page.textContent('.mini-stats a[href="#/dest?f=photos"]'), new RegExp(`^${few} điểm đến dưới 6 ảnh`))
    /* Mở danh sách trước (bộ lọc "Tất cả" được nhớ) rồi bấm liên kết lọc từ Tổng quan */
    await page.evaluate(() => { location.hash = '#/dest' })
    await page.waitForSelector('#app .page-head')
    await page.evaluate(() => { location.hash = '#/' })
    await page.click('.mini-stats a[href="#/dest?f=photos"]')
    await page.waitForFunction(n => document.querySelector('#app .page-head p').textContent.startsWith(`${n} /`), few)
    await page.evaluate(() => { location.hash = '#/edit/hoi-an?tab=sights' })
    await page.waitForSelector('[role=tab][data-tab="sights"][aria-selected="true"]')
    await page.evaluate(() => { location.hash = '#/guides?tab=ctr' })
    await page.waitForSelector('[role=tab][data-tab="ctr"][aria-selected="true"]')
    assert.deepEqual(errors, [])
    await close()
})

test('trang quản trị – lịch sử: so sánh bản cũ của một bài cẩm nang và khôi phục vào trình sửa', async () => {
    const fs = require('fs')
    const path = require('path')
    const OLD = 'c'.repeat(40)
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        if (u.pathname.endsWith('/commits')) {
            assert.equal(u.searchParams.get('path'), 'data/guides.json')
            return json([
                { sha: 'b'.repeat(40), html_url: 'https://github.com/TanTan1802/travel/commit/b', author: { login: 'admin' }, commit: { message: 'Cẩm nang: mới nhất', author: { date: '2026-12-30T10:00:00Z' } } },
                { sha: OLD, html_url: 'https://github.com/TanTan1802/travel/commit/c', author: null, commit: { message: 'Cẩm nang: bản cũ', author: { name: 'A', date: '2026-11-02T08:00:00Z' } } },
            ])
        }
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local && u.searchParams.get('ref') === OLD) {
            const old = JSON.parse(fs.readFileSync(local, 'utf8'))
            old.guides[0].title = ['Tiêu đề cũ', 'Old title']
            old.guides[1].title = ['Bài khác cũ', 'Other old']
            return route.fulfill({ status: 200, contentType: 'text/plain', body: JSON.stringify(old) })
        }
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    await page.evaluate(() => { location.hash = '#/guides' })
    await page.click('[role=tab][data-tab="g0"]')
    await page.click('[data-history]')
    await page.waitForSelector('.history__item')
    assert.equal(await page.locator('[data-history-view]').count(), 1, 'bản mới nhất (đang trên site) không có nút so sánh')
    await page.click('[data-history-view]')
    await page.waitForSelector('[data-history-restore]')
    assert.match(await page.textContent('.history__diff:not([hidden])'), /Tiêu đề cũ/)
    await page.click('[data-history-restore]')
    await page.waitForSelector('#modal', { state: 'hidden' })
    const w = await page.evaluate(() => workingCopy())
    const guides = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/guides.json'), 'utf8')).guides
    assert.deepEqual(w.guides[0].title, ['Tiêu đề cũ', 'Old title'], 'khôi phục bài đang mở')
    assert.deepEqual(w.guides[1].title, guides[1].title, 'không đụng bài khác')
    assert.ok(await page.evaluate(() => state.dirty))
    assert.deepEqual(errors, [])
    await close()
})

test('trang quản trị – Giá & ngày kiểm tra: mở không đổi dữ liệu, sửa giá, đánh dấu tháng kiểm tra từng dòng và cả loạt', async () => {
    const fs = require('fs')
    const path = require('path')
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    await page.evaluate(() => { location.hash = '#/prices' })
    await page.waitForSelector('.price-t')
    assert.deepEqual(await page.evaluate(() => Object.keys(MODES.prices.files(workingCopy()))), [], 'mở ra lưu lại không đổi file nào')
    assert.deepEqual(await page.evaluate(() => computeErrors()), [])
    assert.equal(await page.locator('[data-price-bulk]').count(), 0, 'chưa lọc thì không có nút đánh dấu cả loạt')
    const sights = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/sights.json'), 'utf8')).sights['hoi-an'].flat()
    await page.selectOption('[data-price-f="dest"]', 'hoi-an')
    await page.waitForFunction(n => document.querySelectorAll('.price-t tbody tr').length === n, sights.length)
    const first = page.locator('.price-t tbody tr').first()
    await first.locator('input[data-kind="price-lo"]').fill('123000')
    await first.locator('[data-price-check]').click()
    await page.click('[role=tab][data-tab="eats"]')
    page.once('dialog', d => d.accept())
    await page.click('[data-price-bulk]')
    const month = await page.evaluate(() => MONTH())
    const files = await page.evaluate(() => MODES.prices.files(workingCopy()))
    assert.deepEqual(Object.keys(files).sort(), ['data/places.json', 'data/sights.json'])
    const s = JSON.parse(files['data/sights.json']).sights['hoi-an'][0][0]
    assert.deepEqual([s.price, s.updated], [123000, month])
    const places = JSON.parse(files['data/places.json'])
    const before = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/places.json'), 'utf8'))
    assert.ok(places.places['hoi-an'].eats.every(e => e.updated === month), 'đánh dấu cả loạt quán ăn Hội An')
    assert.deepEqual(places.places['sa-pa'], before.places['sa-pa'], 'không đụng điểm đến khác')
    assert.deepEqual(places.transport, before.transport, 'giữ nguyên phần cảng tàu & đường sắt')
    assert.match(await page.evaluate(() => MODES.prices.pr(workingCopy()).title), /1 đổi giá/)
    assert.deepEqual(errors, [])
    await close()
})

test('trang quản trị – đăng ảnh trực tiếp: xoay theo EXIF, bỏ EXIF/GPS, 3 cỡ WebP + mục community-photos.json trong một PR', async () => {
    const fs = require('fs')
    const path = require('path')
    const sharp = require('sharp')
    const jpg = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: { r: 200, g: 120, b: 40 } } }).jpeg()
        .withMetadata({ orientation: 6, exif: { IFD0: { Make: 'TestCam' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '15/1 52/1 0/1' } } }).toBuffer()
    const posts = []
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (route.request().method() === 'POST') {
            posts.push([u.pathname, route.request().postDataJSON()])
            if (u.pathname.endsWith('/git/blobs')) return json({ sha: `blob${posts.length}` })
            if (u.pathname.endsWith('/pulls')) return json({ number: 999, html_url: 'https://github.com/TanTan1802/travel/pull/999' })
            return json({ sha: 'x'.repeat(40) })
        }
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        if (u.pathname.includes('/git/commits/')) return json({ tree: { sha: 't'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    await page.evaluate(() => { location.hash = '#/photos' })
    await page.waitForSelector('#upload-card')
    await page.selectOption('#up-dest', 'hoi-an')
    await page.fill('#up-author', 'Người Thử')
    await page.fill('#up-caption', 'Phố cổ lúc lên đèn')
    await page.setInputFiles('#up-file', { name: 'anh.jpg', mimeType: 'image/jpeg', buffer: jpg })
    await page.waitForSelector('.upload__preview')
    assert.match(await page.textContent('.upload__preview'), /1600 × 2400px/, 'xoay theo EXIF')
    page.on('dialog', d => d.accept())
    await page.click('[data-upload-submit]')
    assert.equal(posts.length, 0, 'chưa xác nhận quyền tác giả thì không tạo PR')
    await page.check('#up-own')
    await page.click('[data-upload-submit]')
    await page.waitForFunction(() => document.body.textContent.includes('Đã tạo PR #999'))
    const blobs = posts.filter(([p]) => p.endsWith('/git/blobs')).map(([, b]) => Buffer.from(b.content, 'base64'))
    assert.equal(blobs.length, 3)
    const metas = await Promise.all(blobs.map(b => sharp(b).metadata()))
    assert.deepEqual(metas.map(m => [m.format, Math.max(m.width, m.height)]), [['webp', 480], ['webp', 960], ['webp', 1920]])
    assert.ok(metas.every(m => !m.exif) && blobs.every(b => !b.includes('TestCam')), 'không còn EXIF / GPS')
    const tree = posts.find(([p]) => p.endsWith('/git/trees'))[1].tree
    const data = JSON.parse(tree.find(t => t.path === 'data/community-photos.json').content)
    const photo = data.photos.at(-1)
    assert.equal(photo.dest, 'hoi-an')
    assert.match(photo.base, /^hoi-an-pho-co-luc-len-den-[0-9a-f]{6}$/)
    assert.deepEqual([photo.w, photo.h, photo.caption, photo.license], [1280, 1920, ['Phố cổ lúc lên đèn', 'Phố cổ lúc lên đèn'], 'CC BY 4.0'])
    assert.deepEqual(tree.filter(t => t.sha).map(t => t.path), [480, 960, 1920].map(n => `assets/img/community/${photo.base}-${n}.webp`))
    assert.deepEqual(errors, [])
    await close()
})

test('trang quản trị – ô biểu tượng: xem trước icon, báo tên chưa có trong bộ icon', async () => {
    const fs = require('fs')
    const path = require('path')
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    await page.evaluate(() => { location.hash = '#/guides' })
    await page.click('[role=tab][data-tab="g0"]')
    const guide = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/guides.json'), 'utf8')).guides[0]
    assert.ok(await page.$(`.icon-field [data-icon-preview] i.${guide.icon}`), 'hiện icon đang dùng')
    const css = fs.readFileSync(path.join(__dirname, '..', 'assets/css/icons.css'), 'utf8')
    assert.equal(await page.locator('#icon-list option').count() >= (css.match(/^\.ri-[a-z0-9-]+:before/gm) || []).length, true, 'gợi ý mọi icon trong bộ icon của site')
    await page.fill('.icon-field input', 'ri-khong-co-line')
    assert.ok(await page.$('.icon-field [data-icon-preview].is-unknown'))
    assert.deepEqual(errors, [])
    await close()
})

test('trang quản trị – Tìm nhanh: điểm tham quan mở bảng Giá & ngày kiểm tra đã lọc sẵn', async () => {
    const fs = require('fs')
    const path = require('path')
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    const all = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/sights.json'), 'utf8')).sights
    const names = Object.values(all).flat(2).map(x => x.name[0])
    /* Điểm tham quan Hội An có tên không trùng nơi khác */
    const sight = all['hoi-an'].flat().find(x => names.filter(n => n === x.name[0]).length === 1 && !names.some(n => n !== x.name[0] && n.includes(x.name[0])))
    await page.keyboard.press('Control+k')
    await page.fill('#jump-q', sight.name[0])
    await page.waitForSelector('#jump-0')
    assert.match(await page.textContent('#jump-0'), /Điểm tham quan/)
    await page.keyboard.press('Enter')
    await page.waitForSelector('.price-t')
    assert.equal(await page.evaluate(() => location.hash), '#/prices')
    assert.equal(await page.inputValue('[data-price-f="dest"]'), 'hoi-an')
    assert.ok(await page.locator('.price-t tbody tr').count() >= 1)
    assert.match(await page.textContent('.price-t tbody tr'), new RegExp(sight.name[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    assert.deepEqual(errors, [])
    await close()
})

test('a11y: trang quản trị không có lỗi axe serious/critical (sáng + tối)', async () => {
    const fs = require('fs')
    const path = require('path')
    const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')
    const { page, errors, close } = await openPage('admin/index.html')
    await page.route('https://api.github.com/**', route => {
        const u = new URL(route.request().url())
        const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        if (u.pathname === '/repos/TanTan1802/travel') return json({ permissions: { push: true } })
        if (u.pathname.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'a'.repeat(40) } })
        const file = u.pathname.match(/\/contents\/(.+)$/)
        const local = file && path.join(__dirname, '..', decodeURIComponent(file[1]))
        if (local) return fs.existsSync(local) ? route.fulfill({ status: 200, contentType: 'text/plain', body: fs.readFileSync(local, 'utf8') }) : route.fulfill({ status: 404, body: '{}' })
        return json([])
    })
    await page.fill('#login-form input', 'github_pat_test')
    await page.evaluate(() => document.querySelector('#login-form').requestSubmit())
    await page.waitForSelector('.stats')
    await page.addScriptTag({ content: axeSource })
    const views = [['/', null], ['/dest', null], ['/prices', 'sights'], ['/guides', 'g0'], ['/guides', 'ctr'], ['/tours', 'u0'], ['/edit/hoi-an', 'info'], ['/edit/hoi-an', 'sights'], ['/photos', null]]
    const found = []
    for (const theme of ['light', 'dark']) {
        await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme)
        for (const [hash, tab] of views) {
            await page.evaluate(h => { location.hash = `#${h}` }, hash)
            await page.waitForSelector('#app h1')
            if (tab) await page.evaluate(x => { state.tab = x; state.ctrTodo = false; renderEditor() }, tab)
            const v = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations
                .filter(x => ['serious', 'critical'].includes(x.impact)).map(x => `${x.id} (${x.nodes.length}): ${x.nodes[0].target.join(' ')}`))
            v.forEach(x => found.push(`${theme} #${hash}${tab ? ` [${tab}]` : ''} – ${x}`))
        }
    }
    assert.deepEqual(found, [])
    assert.deepEqual(errors, [])
    await close()
})
