/*
 * Test dữ liệu & trang tĩnh (không cần trình duyệt).   Chạy:  npm run test:data
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { loadBrowserScripts, SITE_URL } = require('../tools/lib')
const siteRe = SITE_URL.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
const { ROOT, LANG_PREFIXES, builtPages } = require('./helpers')

const site = loadBrowserScripts(
    ['assets/js/data/local-images.js', 'assets/js/data/en.js', 'assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/data/itineraries.js', 'assets/js/data/places.js', 'assets/js/data/sights.js'],
    ['LOCAL_IMAGES', 'TRANSLATION_EN', 'DESTINATIONS', 'ITINERARIES', 'REGIONS', 'CATEGORIES', 'TOUR_LENGTHS', 'PLACES', 'STAY_TYPES', 'SIGHTS'],
)
const { DESTINATIONS, ITINERARIES, TRANSLATION_EN: EN, REGIONS, CATEGORIES } = site
/*
 * Bản vi / en luôn có trong sitemap. Bản ko / zh / ja của tour, trekking, lễ hội, cẩm nang…: dịch đủ (data/i18n/<lang>/*.json)
 * thì index và có trong sitemap; còn chuỗi chưa dịch thì noindex và không nằm trong sitemap (tools/build.js probeTranslations)
 */
const isNoindex = rel => /<meta name="robots" content="noindex, follow">/.test(fs.readFileSync(path.join(ROOT, rel.endsWith('/') ? `${rel}index.html` : rel), 'utf8'))
const assertSitemap = (sitemap, p, url, rel) => (['', 'en/'].includes(p) || !isNoindex(rel)
    ? assert.ok(sitemap.includes(url), `sitemap thiếu ${rel}`)
    : assert.ok(!sitemap.includes(url), `${rel} chưa dịch, không được có trong sitemap`))
/* Tên một quán có thật trong dữ liệu – dùng để kiểm tra gói JS trang kế hoạch không nạp sẵn mọi quán */
const PLACES_SAMPLE = site.PLACES['hoi-an'].eats[0].name

test('mã điểm đến không trùng và đủ trường bắt buộc', () => {
    const ids = DESTINATIONS.map(d => d.id)
    assert.equal(new Set(ids).size, ids.length, 'có mã điểm đến bị trùng')
    const required = ['id', 'name', 'province', 'region', 'categories', 'rating', 'lat', 'lng', 'bestMonths',
        'tagline', 'description', 'highlights', 'bestTime', 'duration', 'hero', 'gallery', 'foods', 'activities', 'tips']
    for (const d of DESTINATIONS) {
        for (const key of required) assert.ok(d[key] !== undefined && d[key] !== '', `${d.id} thiếu ${key}`)
        assert.match(d.id, /^[a-z0-9-]+$/, `${d.id}: mã chỉ gồm chữ thường, số, gạch nối`)
        assert.ok(REGIONS[d.region], `${d.id}: vùng không hợp lệ`)
        d.categories.forEach(c => assert.ok(CATEGORIES[c], `${d.id}: loại hình ${c} không hợp lệ`))
        assert.ok(d.lat > 8 && d.lat < 24 && d.lng > 102 && d.lng < 110, `${d.id}: tọa độ ngoài Việt Nam`)
        d.bestMonths.forEach(m => assert.ok(m >= 1 && m <= 12, `${d.id}: tháng ${m} không hợp lệ`))
        assert.ok(d.rating > 0 && d.rating <= 5, `${d.id}: đánh giá ngoài khoảng 0–5`)
    }
})

test('lịch trình: mỗi điểm đến có 5 ngày và phí tham quan cho 2 mức chi tiêu', () => {
    for (const d of DESTINATIONS) {
        const plan = ITINERARIES[d.id]
        assert.ok(plan, `${d.id} chưa có lịch trình`)
        assert.equal(plan.days.length, 5, `${d.id}: cần 5 ngày`)
        plan.days.forEach((day, i) => {
            for (const key of ['title', 'morning', 'afternoon', 'evening']) assert.ok(day[key], `${d.id} ngày ${i + 1} thiếu ${key}`)
        })
        assert.ok(Array.isArray(plan.fees) && plan.fees.length === 2, `${d.id}: fees cần [tiết kiệm, thoải mái]`)
        assert.ok(plan.fees[0] > 0 && plan.fees[0] <= plan.fees[1], `${d.id}: phí tiết kiệm phải > 0 và ≤ thoải mái`)
    }
})

test('chi phí tour: tăng theo số ngày, hai mức chênh hợp lý và cộng đúng các khoản', () => {
    const app = loadBrowserScripts(
        ['assets/js/data/local-images.js', 'assets/js/i18n.js', 'assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/data/itineraries.js',
            'assets/js/data/places.js', 'assets/js/data/sights.js', 'assets/js/components.js'],
        ['DESTINATIONS', 'tripCost'],
    )
    for (const d of app.DESTINATIONS) {
        const [s3, s4, s5] = [3, 4, 5].map(n => app.tripCost(d.id, n, 'saving'))
        const c3 = app.tripCost(d.id, 3, 'comfort')
        assert.ok(s3.total < s4.total && s4.total < s5.total, `${d.id}: chi phí phải tăng theo số ngày`)
        const ratio = c3.total / s3.total
        assert.ok(ratio >= 1.3 && ratio <= 2.3, `${d.id}: mức thoải mái gấp ${ratio.toFixed(2)} lần tiết kiệm (nên 1,3–2,3)`)
        assert.equal(s3.items.reduce((sum, i) => sum + i.amount, 0), s3.total, `${d.id}: tổng phải bằng tổng các khoản`)
        assert.deepEqual([...s3.items.map(i => i.key)], ['stay', 'food', 'transport', 'fees'])
    }
})

test('timeline 5 ngày: không lặp quán / món, không chèn bữa trùng với lịch tham quan', () => {
    const app = loadBrowserScripts(
        ['assets/js/data/local-images.js', 'assets/js/i18n.js', 'assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/data/itineraries.js',
            'assets/js/data/places.js', 'assets/js/data/sights.js', 'assets/js/components.js'],
        ['DESTINATIONS', 'ITINERARIES', 'dayTimeline'],
    )
    for (const d of app.DESTINATIONS) {
        const seen = new Map()
        app.ITINERARIES[d.id].days.forEach((day, i) => {
            const entries = app.dayTimeline(d.id, i, day, { last: i === 4 })
            assert.ok(entries.length >= 7, `${d.id} ngày ${i + 1}: timeline quá ít mục (${entries.length})`)
            const meals = entries.filter(e => e.kind === 'meal').map(e => e.title)
            assert.equal(new Set(meals).size, meals.length, `${d.id} ngày ${i + 1}: một bữa xuất hiện 2 lần`)
            for (const e of entries.filter(x => x.place)) {
                assert.ok(!seen.has(e.place.name), `${d.id}: "${e.place.name}" lặp lại (ngày ${seen.get(e.place.name)} và ${i + 1})`)
                seen.set(e.place.name, i + 1)
            }
        })
    }
})

test('quán ăn, lưu trú, đi lại: đủ cho mọi điểm đến và có cả hai ngôn ngữ', () => {
    const { PLACES, STAY_TYPES } = site
    const pair = (v, where) => assert.ok(Array.isArray(v) && v.length === 2 && v[0] && v[1], `${where}: cần [tiếng Việt, English]`)
    const range = (v, where) => assert.ok(Array.isArray(v) && v[0] > 0 && v[0] < v[1], `${where}: giá phải là [thấp, cao]`)
    assert.deepEqual(Object.keys(PLACES).sort(), [...DESTINATIONS.map(d => d.id)].sort(), 'PLACES phải khớp danh sách điểm đến')
    for (const [id, p] of Object.entries(PLACES)) {
        assert.ok(p.city, `${id}: thiếu city`)
        assert.match(p.airport, /^[A-Z]{3}$/, `${id}: mã sân bay không hợp lệ`)
        pair(p.getThere, `${id}.getThere`)
        assert.ok(p.eats.length >= 3, `${id}: cần ít nhất 3 quán`)
        p.eats.forEach((e, i) => {
            assert.ok(e.name && e.address, `${id}.eats[${i}]: thiếu tên/địa chỉ`)
            pair(e.dish, `${id}.eats[${i}].dish`)
            range(e.price, `${id}.eats[${i}].price`)
        })
        assert.ok(p.cafes && p.cafes.length >= 3, `${id}: cần ít nhất 3 quán cà phê / quán nước`)
        p.cafes.forEach((c, i) => {
            assert.ok(c.name && c.address, `${id}.cafes[${i}]: thiếu tên/địa chỉ`)
            pair(c.drink, `${id}.cafes[${i}].drink`)
            range(c.price, `${id}.cafes[${i}].price`)
        })
        assert.ok(p.stays.length >= 2, `${id}: cần ít nhất 2 khu lưu trú`)
        p.stays.forEach((st, i) => {
            assert.ok(STAY_TYPES[st.type], `${id}.stays[${i}]: loại "${st.type}" không hợp lệ`)
            pair(st.area, `${id}.stays[${i}].area`)
            pair(st.note, `${id}.stays[${i}].note`)
            range(st.price, `${id}.stays[${i}].price`)
        })
    }
})

test('điểm tham quan: đủ 5 ngày, có giá vé, giờ mở cửa, địa chỉ và quán nước gần điểm', () => {
    const { SIGHTS } = site
    const pair = (v, where) => assert.ok(Array.isArray(v) && v.length === 2 && v[0] && v[1], `${where}: cần [tiếng Việt, English]`)
    assert.deepEqual(Object.keys(SIGHTS).sort(), [...DESTINATIONS.map(d => d.id)].sort(), 'SIGHTS phải khớp danh sách điểm đến')
    for (const [id, days] of Object.entries(SIGHTS)) {
        assert.equal(days.length, 5, `${id}: cần điểm tham quan cho 5 ngày`)
        let cafes = 0
        days.forEach((list, i) => {
            const where = `${id} ngày ${i + 1}`
            assert.ok(list.length >= 1, `${where}: chưa có điểm tham quan`)
            list.forEach((s, j) => {
                assert.ok(['m', 'a', 'e'].includes(s.at), `${where}[${j}]: at phải là m / a / e`)
                pair(s.name, `${where}[${j}].name`)
                const ok = typeof s.price === 'number' ? s.price >= 0
                    : Array.isArray(s.price) && s.price[0] >= 0 && s.price[0] < s.price[1]
                assert.ok(ok, `${where}: giá "${s.name[0]}" phải là số ≥ 0 hoặc [thấp, cao]`)
                assert.ok(s.hours === 'all' || typeof s.hours === 'string' || (Array.isArray(s.hours) && s.hours.length === 2), `${where}: "${s.name[0]}" thiếu giờ mở cửa`)
                assert.ok(s.address, `${where}: "${s.name[0]}" thiếu địa chỉ`)
                if (s.note) pair(s.note, `${where}: ghi chú "${s.name[0]}"`)
                if (s.cafe) {
                    cafes++
                    assert.ok(s.cafe.name, `${where}: quán cạnh "${s.name[0]}" thiếu tên`)
                    pair(s.cafe.drink, `${where}: đồ uống quán "${s.cafe.name}"`)
                    assert.ok(Array.isArray(s.cafe.price) && s.cafe.price[0] > 0 && s.cafe.price[0] < s.cafe.price[1], `${where}: giá quán "${s.cafe.name}"`)
                }
            })
        })
        assert.ok(cafes >= 6, `${id}: cần ít nhất 6 quán nước gần điểm tham quan (có ${cafes})`)
    }
})

test('timeline: mỗi ngày có quán nước có tên và ước tính chi phí', () => {
    const app = loadBrowserScripts(
        ['assets/js/data/local-images.js', 'assets/js/i18n.js', 'assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/data/itineraries.js',
            'assets/js/data/places.js', 'assets/js/data/sights.js', 'assets/js/components.js'],
        ['DESTINATIONS', 'ITINERARIES', 'dayTimeline', 'dayCost'],
    )
    for (const d of app.DESTINATIONS) {
        app.ITINERARIES[d.id].days.forEach((day, i) => {
            const entries = app.dayTimeline(d.id, i, day, { last: i === 4 })
            const where = `${d.id} ngày ${i + 1}`
            assert.ok(entries.some(e => e.sights.length), `${where}: buổi tham quan chưa có điểm cụ thể`)
            assert.ok(entries.find(e => e.kind === 'cafe')?.place, `${where}: khung 13:00 cần quán cà phê có tên`)
            assert.ok(entries.find(e => e.kind === 'drink')?.place, `${where}: khung 16:30 cần quán nước có tên`)
            const cost = app.dayCost(entries)
            assert.ok(cost.tickets[0] <= cost.tickets[1] && cost.food[1] > 0, `${where}: chi phí ước tính không hợp lệ`)
        })
    }
})

test('món đặc sản nào cũng có ảnh (ảnh thật hoặc ảnh minh họa có chú thích)', () => {
    for (const d of DESTINATIONS) {
        d.foods.forEach(f => {
            const files = [].concat(f.file || [])
            assert.ok(files.length && files.every(x => typeof x === 'string' && /\.(jpe?g|png|webp)$/i.test(x)), `${d.id}: món "${f.name}" chưa có ảnh`)
        })
    }
})

test('xuất lịch .ics đúng chuẩn RFC 5545, link Google Calendar và Google Maps hợp lệ', () => {
    const app = loadBrowserScripts(
        ['assets/js/data/local-images.js', 'assets/js/i18n.js', 'assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/data/itineraries.js',
            'assets/js/data/places.js', 'assets/js/data/sights.js', 'assets/js/components.js', 'assets/js/trip-export.js'],
        ['DESTINATIONS', 'ITINERARIES', 'dayTimeline', 'timelineToEvents', 'buildIcs', 'foldIcsLine', 'googleCalendarDayUrl',
            'dayDetailsText', 'dayRouteUrl', 'tripRouteUrl', 'safeFileName', 'addDays'],
    )
    const d = app.DESTINATIONS.find(x => x.id === 'hoi-an')
    const days = app.ITINERARIES[d.id].days.slice(0, 3)
    const start = '2026-12-30' // qua năm mới để kiểm tra cộng ngày
    const entries = days.map((day, i) => app.dayTimeline(d.id, i, day, { last: i === 2 }))
    const events = entries.flatMap((list, i) => app.timelineToEvents(list, { date: app.addDays(start, i), destName: d.name, dayLabel: `Ngày ${i + 1}` }))
    assert.equal(events.length, entries.reduce((n, list) => n + list.length, 0), 'mỗi mốc timeline là một sự kiện')
    events.forEach(e => assert.ok(e.end > e.start, `sự kiện ${e.summary} phải kết thúc sau khi bắt đầu`))
    assert.ok(events.some(e => e.start.startsWith('20270101T')), 'ngày thứ 3 phải là 01/01/2027')

    const ics = app.buildIcs({ name: 'Hội An; thử, "ký tự" đặc biệt', events, now: new Date(Date.UTC(2026, 8, 30, 8, 0, 0)) })
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'), 'mở đầu VCALENDAR + VERSION')
    assert.ok(ics.endsWith('END:VCALENDAR\r\n'))
    assert.ok(!/[^\r]\n/.test(ics), 'mọi dòng phải kết thúc bằng CRLF')
    const lines = ics.split('\r\n').slice(0, -1)
    lines.forEach(line => assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `dòng quá 75 byte: ${line}`))
    const unfolded = ics.replace(/\r\n /g, '').split('\r\n')
    assert.equal(unfolded.filter(l => l === 'BEGIN:VEVENT').length, events.length)
    assert.equal(unfolded.filter(l => l === 'END:VEVENT').length, events.length)
    assert.ok(unfolded.includes('TZID:Asia/Ho_Chi_Minh') && unfolded.includes('TZOFFSETTO:+0700'), 'cần VTIMEZONE Việt Nam')
    assert.ok(unfolded.includes('X-WR-CALNAME:Hội An\\; thử\\, "ký tự" đặc biệt'), 'phải thoát ; và , trong TEXT')
    assert.ok(unfolded.every(l => !l.startsWith('DTSTART;') || /^DTSTART;TZID=Asia\/Ho_Chi_Minh:\d{8}T\d{6}$/.test(l)), 'DTSTART sai định dạng')
    assert.ok(unfolded.includes('DTSTAMP:20260930T080000Z'), 'DTSTAMP theo UTC')
    const uids = unfolded.filter(l => l.startsWith('UID:'))
    assert.equal(new Set(uids).size, uids.length, 'UID không được trùng')
    /* Gập dòng không làm vỡ ký tự tiếng Việt nhiều byte */
    const long = `DESCRIPTION:${'Phố cổ Hội An – đèn lồng rực rỡ '.repeat(8)}`
    assert.equal(app.foldIcsLine(long).replace(/\r\n /g, ''), long)

    const gcal = new URL(app.googleCalendarDayUrl({ title: 'Hội An – Ngày 1', date: '2026-12-31', details: app.dayDetailsText(entries[0]), location: 'Hội An' }))
    assert.equal(gcal.hostname, 'calendar.google.com')
    assert.equal(gcal.searchParams.get('dates'), '20261231/20270101', 'sự kiện cả ngày: ngày kết thúc là hôm sau')
    assert.equal(gcal.searchParams.get('ctz'), 'Asia/Ho_Chi_Minh')
    assert.ok(gcal.searchParams.get('details').length <= 1500)

    for (const x of app.DESTINATIONS) {
        app.ITINERARIES[x.id].days.forEach((_, i) => {
            const url = app.dayRouteUrl(x.id, i)
            assert.ok(url.startsWith('https://www.google.com/maps/'), `${x.id} ngày ${i + 1}: thiếu lộ trình Google Maps`)
            if (url.includes('/dir/')) {
                const waypoints = new URL(url).searchParams.get('waypoints')
                assert.ok(!waypoints || waypoints.split('|').length <= 8, `${x.id} ngày ${i + 1}: quá 8 điểm dừng`)
            }
        })
    }
    const route = new URL(app.tripRouteUrl(['ha-noi', 'hue', 'hoi-an'].map(id => app.DESTINATIONS.find(x => x.id === id))))
    assert.equal(route.searchParams.get('waypoints').split('|').length, 1)
    assert.equal(app.safeFileName('Phố cổ Hội An – 3 ngày 2 đêm'), 'pho-co-hoi-an-3-ngay-2-dem')
})

test('dự báo theo ngày đi: chỉ hỏi trong tầm 16 ngày', () => {
    const app = loadBrowserScripts(
        ['assets/js/i18n.js', 'assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/components.js', 'assets/js/weather.js'],
        ['forecastWindow', 'lastForecastDate', 'todayIso'],
    )
    const now = new Date(2026, 8, 30, 10) // 30/09/2026
    assert.equal(app.todayIso(now), '2026-09-30')
    assert.equal(app.lastForecastDate(now), '2026-10-15')
    assert.deepEqual({ ...app.forecastWindow('2026-10-10', '2026-10-20', now) }, { from: '2026-10-10', to: '2026-10-15' })
    assert.deepEqual({ ...app.forecastWindow('2026-09-25', '2026-10-02', now) }, { from: '2026-09-30', to: '2026-10-02' })
    assert.equal(app.forecastWindow('2026-11-01', '2026-11-05', now), null, 'quá xa thì không gọi API')
})

test('lễ hội & sự kiện: dữ liệu hợp lệ và tra đúng theo ngày đi', () => {
    const app = loadBrowserScripts(
        ['assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/data/events.js'],
        ['DESTINATIONS', 'EVENTS', 'EVENT_TYPES', 'eventsForTrip', 'destinationEvents'],
    )
    const ids = new Set(app.DESTINATIONS.map(d => d.id))
    const pair = (v, where) => assert.ok(Array.isArray(v) && v.length === 2 && v[0] && v[1], `${where}: cần [vi, en]`)
    const seen = new Set()
    for (const e of app.EVENTS) {
        assert.ok(!seen.has(e.id), `trùng mã sự kiện ${e.id}`)
        seen.add(e.id)
        assert.ok(app.EVENT_TYPES[e.type], `${e.id}: type không hợp lệ`)
        ;['name', 'desc', 'tip'].forEach(k => pair(e[k], `${e.id}.${k}`))
        assert.ok(e.where === 'all' || (e.where.length && e.where.every(id => ids.has(id))), `${e.id}: where có điểm đến không tồn tại`)
        assert.ok(Boolean(e.dates) !== Boolean(e.months), `${e.id}: cần đúng một trong dates / months`)
        if (e.dates) {
            e.dates.forEach(md => assert.match(md, /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, `${e.id}: ngày ${md} sai định dạng MM-DD`))
            assert.ok(e.dates[0] <= e.dates[1], `${e.id}: ngày bắt đầu phải trước ngày kết thúc`)
        } else {
            assert.ok(e.months.every(m => m >= 1 && m <= 12), `${e.id}: tháng không hợp lệ`)
        }
    }
    const has = (list, id) => list.some(e => e.id === id)
    assert.ok(has(app.eventsForTrip('ha-noi', { dates: ['2027-02-06', '2027-02-07'] }), 'tet'), 'tháng 2 phải có Tết')
    assert.ok(has(app.eventsForTrip('da-lat', { dates: ['2026-04-30'] }), 'le-30-4'), '30/4 là nghỉ lễ toàn quốc')
    assert.ok(!has(app.eventsForTrip('da-lat', { dates: ['2026-05-04'] }), 'le-30-4'), '04/05 đã hết kỳ nghỉ')
    assert.ok(has(app.eventsForTrip('mu-cang-chai', { dates: ['2026-09-20'] }), 'lua-chin-tay-bac'))
    assert.ok(has(app.eventsForTrip('hoi-an', { month: 10 }), 'bao-mien-trung'), 'tháng 10 miền Trung có mưa bão')
    assert.ok(!has(app.eventsForTrip('sa-pa', { month: 10 }), 'bao-mien-trung'))
    assert.ok(app.destinationEvents('ha-noi').every(e => e.where !== 'all'), 'danh sách riêng không gồm nghỉ lễ toàn quốc')
})

test('danh sách đồ cần mang theo điểm đến và tháng', () => {
    const app = loadBrowserScripts(
        ['assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/data/packing.js'],
        ['DESTINATIONS', 'PACKING', 'PACKING_GROUPS', 'packingList'],
    )
    const get = id => app.DESTINATIONS.find(d => d.id === id)
    const ids = (dests, months) => app.packingList(dests, months).flatMap(g => g.items.map(i => i.id))
    const allItems = [...app.PACKING.base, ...app.PACKING.rules.flatMap(r => r.items)]
    allItems.forEach(item => {
        assert.ok(app.PACKING_GROUPS[item.group], `${item.id}: nhóm không hợp lệ`)
        assert.ok(Array.isArray(item.name) && item.name[0] && item.name[1], `${item.id}: cần [vi, en]`)
    })
    const sapaDec = ids([get('sa-pa')], [12])
    assert.ok(sapaDec.includes('down') && sapaDec.includes('trekshoes'), 'Sa Pa tháng 12: áo phao, giày trekking')
    assert.ok(!sapaDec.includes('swim'))
    const pqJul = ids([get('phu-quoc')], [7])
    assert.ok(['swim', 'sunscreen', 'seasick', 'raincoat', 'light'].every(id => pqJul.includes(id)), 'Phú Quốc tháng 7: đồ biển, thuốc say tàu, áo mưa')
    assert.ok(!ids([get('phu-quoc')], [1]).includes('raincoat'), 'Phú Quốc tháng 1 là mùa khô')
    const trip = ids([get('sa-pa'), get('phu-quoc')], [12, 12])
    assert.equal(new Set(trip).size, trip.length, 'không trùng món khi gộp nhiều điểm đến')
    assert.ok(trip.includes('cccd') && trip.includes('down') && trip.includes('swim'))
})

test('báo sai thông tin: link GitHub Issue điền sẵn', () => {
    const app = loadBrowserScripts(['assets/js/i18n.js', 'assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/components.js'], ['reportUrl'])
    const url = new URL(app.reportUrl({ dest: 'Phố cổ Hội An', item: 'Chùa Cầu', details: 'Miễn phí' }))
    assert.equal(url.origin + url.pathname, 'https://github.com/TanTan1802/travel/issues/new')
    assert.equal(url.searchParams.get('title'), '[Sửa thông tin] Phố cổ Hội An – Chùa Cầu')
    assert.match(url.searchParams.get('body'), /Thông tin hiện tại:\*\* Miễn phí/)
})

test('chế độ Hôm nay: trạng thái chuyến đi và mốc hiện tại / kế tiếp', () => {
    const app = loadBrowserScripts(
        ['assets/js/i18n.js', 'assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/components.js', 'assets/js/today.js'],
        ['tripStatus', 'currentAndNext', 'daysBetween', 'assetsInHtml'],
    )
    const plan = { stops: [{ id: 'ha-noi', days: 2 }, { id: 'hoi-an', days: 3 }], start: '2026-12-30' }
    assert.equal(app.daysBetween('2026-12-30', '2027-01-02'), 3)
    assert.equal(app.tripStatus(plan, '2026-12-20').kind, 'upcoming')
    assert.equal(app.tripStatus(plan, '2026-12-20').inDays, 10)
    const ongoing = app.tripStatus(plan, '2027-01-01')
    assert.equal(ongoing.kind, 'ongoing')
    assert.equal(ongoing.dayIndex, 2)
    assert.equal(ongoing.trip.end, '2027-01-03')
    assert.equal(app.tripStatus(plan, '2027-01-04'), null, 'chuyến đã kết thúc')
    assert.equal(app.tripStatus({ ...plan, start: '' }, '2027-01-01'), null, 'chưa có ngày khởi hành')

    const entries = [{ time: '06:30' }, { time: '07:30' }, { time: '11:30' }, { time: '13:00' }]
    const at = (h, m) => app.currentAndNext(entries, h * 60 + m)
    assert.equal(at(6, 0).current, null)
    assert.equal(at(6, 0).next.time, '06:30')
    assert.equal(at(12, 15).current.time, '11:30')
    assert.equal(at(12, 15).next.time, '13:00')
    assert.equal(at(12, 15).minutesToNext, 45)
    assert.equal(at(22, 0).next, null)

    const assets = [...app.assetsInHtml('<script src="../../assets/js/a.js"></script><img srcset="x-480.webp 480w, x-1920.webp 1920w"><a href="https://x.com/a.js">', 'http://h/diem-den/hoi-an/index.html')]
    assert.deepEqual(assets.sort(), ['http://h/assets/js/a.js', 'http://h/diem-den/hoi-an/x-480.webp'], 'bỏ ảnh 1920 và link ngoài')
})

test('hồ sơ chuyến đi: chi phí cả nhóm và trắc nghiệm gợi ý điểm đến', () => {
    const app = loadBrowserScripts(
        ['assets/js/i18n.js', 'assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/components.js', 'assets/js/data/profiles.js', 'assets/js/quiz.js'],
        ['DESTINATIONS', 'TRAVEL_STYLES', 'ORIGIN_IDS', 'groupCost', 'quizRecommendation', 'distanceKm'],
    )
    assert.equal(app.groupCost(1000000, 300000, 2), 2000000, '2 người = 2 lần chi phí / người')
    assert.equal(app.groupCost(1000000, 300000, 3), 3300000, '3 người cần 2 phòng')
    assert.equal(app.groupCost(1000000, 300000, 1), 1300000, '1 người trả trọn phòng')
    app.ORIGIN_IDS.forEach(id => assert.ok(app.DESTINATIONS.some(d => d.id === id), `điểm xuất phát ${id} không tồn tại`))
    Object.entries(app.TRAVEL_STYLES).forEach(([id, st]) => {
        assert.ok(st.label[0] && st.label[1] && st.tips.length, `${id}: thiếu nhãn / gợi ý`)
        st.caution.forEach(x => assert.ok(app.DESTINATIONS.some(d => d.id === x), `${id}: caution ${x} không tồn tại`))
    })

    const get = id => app.DESTINATIONS.find(d => d.id === id)
    const beachSouthJan = app.quizRecommendation({ likes: ['bien'], month: '1', length: 'long', region: 'nam', style: 'couple', tier: 'saving' })
    assert.equal(beachSouthJan.stops.reduce((n, s) => n + s.days, 0), 9, 'chuyến 7–10 ngày ≈ 9 ngày')
    const first = get(beachSouthJan.stops[0].id)
    assert.ok(first.categories.includes('bien') && first.region === 'nam' && first.bestMonths.includes(1), `gợi ý đầu (${first.id}) phải là biển miền Nam đẹp tháng 1`)
    beachSouthJan.stops.slice(1).forEach(s => assert.ok(beachSouthJan.stops.some(o => o.id !== s.id && app.distanceKm(get(o.id), get(s.id)) <= 450), `${s.id} phải gần một điểm khác trong tuyến`))
    const family = app.quizRecommendation({ likes: ['nui'], month: '10', length: 'short', region: 'bac', style: 'family' })
    assert.equal(family.stops.length, 1)
    assert.ok(!app.TRAVEL_STYLES.family.caution.includes(family.stops[0].id), 'gia đình có trẻ nhỏ không nên gợi ý điểm nhiều đèo dốc')
})

test('dữ liệu JSON hợp lệ theo schema và file JS sinh ra khớp với JSON', () => {
    const { loadAndValidate, DATASETS } = require('../tools/build-data')
    const { data, errors } = loadAndValidate()
    assert.deepEqual(errors, [], `dữ liệu không hợp lệ:\n${errors.join('\n')}`)
    for (const [name, { vars, whole, transform }] of Object.entries(DATASETS)) {
        if (whole) {
            /* Bộ dữ liệu không bắt buộc, sinh nguyên khối (vd. ROUTES = null khi chưa có data/routes.json) */
            const value = loadBrowserScripts([`assets/js/data/${name}.js`], [whole])[whole]
            const expected = data[name] && (({ $schema, ...rest }) => rest)(data[name])
            assert.equal(JSON.stringify(value), JSON.stringify(expected || null), `assets/js/data/${name}.js lệch với data/${name}.json – chạy npm run build`)
            continue
        }
        const generated = loadBrowserScripts([`assets/js/data/${name}.js`], Object.values(vars))
        const source = transform ? transform(data[name]) : data[name]
        for (const [key, constName] of Object.entries(vars)) {
            assert.equal(JSON.stringify(generated[constName]), JSON.stringify(source[key]), `assets/js/data/${name}.js lệch với data/${name}.json – chạy npm run build`)
        }
    }
    /* Bản tiếng Anh: assets/js/data/en.js sinh từ data/i18n/en.json */
    const en = loadBrowserScripts(['assets/js/data/en.js'], ['TRANSLATION_EN']).TRANSLATION_EN
    assert.equal(JSON.stringify(en), JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/i18n/en.json'), 'utf8'))), 'assets/js/data/en.js lệch với data/i18n/en.json – chạy npm run build')

    /* Schema phải bắt được lỗi thường gặp */
    const Ajv2020 = require('ajv/dist/2020')
    const ajv = new Ajv2020({ allErrors: true, strictRequired: false })
    for (const file of fs.readdirSync(path.join(ROOT, 'data/schema'))) ajv.addSchema(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/schema', file), 'utf8')))
    const sightsSchema = ajv.getSchema('sights.schema.json')
    const bad = JSON.parse(JSON.stringify(data.sights))
    bad.sights['hoi-an'][0][0].price = -5
    assert.equal(sightsSchema(bad), false, 'giá âm phải bị từ chối')
    const eventsSchema = ajv.getSchema('events.schema.json')
    const ev = JSON.parse(JSON.stringify(data.events))
    const fixed = ev.events.find(e => e.dates)
    fixed.dates = ['13-01', '13-05']
    assert.equal(eventsSchema(ev), false, 'tháng 13 phải bị từ chối')
})

test('đồng bộ Google Sheets: CSV hai chiều, chỉ cập nhật mục đã có', () => {
    const sheets = require('../tools/sheets')
    const sights = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/sights.json'), 'utf8')).sights
    const places = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/places.json'), 'utf8')).places
    const csv = sheets.toCsv(sheets.SIGHT_COLUMNS, sheets.sightsToRows(sights))
    const rows = sheets.parseCsv(csv)
    assert.equal(rows.length, sheets.sightsToRows(sights).length)
    assert.equal(sheets.applySightRows(JSON.parse(JSON.stringify(sights)), rows).changes.length, 0, 'xuất rồi nhập lại không được đổi gì')

    const copy = JSON.parse(JSON.stringify(sights))
    const row = rows.find(r => r.dest_id === 'hoi-an' && r.name_vi === 'Chùa Cầu')
    const edited = [{ ...row, price_min: '30.000', price_max: '30.000đ', hours: '07:00–21:30' }, { ...row, name_vi: 'Không có thật' }]
    const result = sheets.applySightRows(copy, edited)
    const bridge = copy['hoi-an'].flat().find(s => s.name[0] === 'Chùa Cầu')
    assert.equal(bridge.price, 30000, '"30.000" và "30.000đ" → 30000')
    assert.equal(bridge.hours, '07:00–21:30')
    assert.equal(result.unknown.length, 1, 'dòng không khớp bị bỏ qua và báo lại')
    assert.equal(sheets.applySightRows(copy, [{ ...row, price_min: '50000', price_max: '10000' }]).errors.length, 1, 'giá thấp > giá cao là lỗi')

    const eatRows = sheets.parseCsv(sheets.toCsv(sheets.EAT_COLUMNS, sheets.eatsToRows(places)))
    const eat = eatRows.find(r => r.kind === 'cafe')
    const placesCopy = JSON.parse(JSON.stringify(places))
    sheets.applyEatRows(placesCopy, [{ ...eat, price_min: '20000', price_max: '45000' }])
    assert.deepEqual(placesCopy[eat.dest_id].cafes.find(c => c.name === eat.name).price, [20000, 45000])
    assert.deepEqual(sheets.parseCsv('a,b\n"x, ""y""",2\n'), [{ a: 'x, "y"', b: '2' }], 'CSV có dấu phẩy và ngoặc kép')
})

test('độ mới dữ liệu: mọi mục có tháng cập nhật; đồng bộ Sheets ghi tháng khi sửa hoặc đánh dấu đã kiểm tra', () => {
    const { staleItems, monthsBetween } = require('../tools/check-freshness')
    assert.equal(monthsBetween('2025-11', '2026-10'), 11)
    const now = staleItems()
    assert.ok(now.total > 600)
    assert.equal(now.stale.filter(x => !x.updated).length, 0, 'mục nào cũng phải có updated')
    assert.equal(staleItems('2099-01').stale.length, now.total, 'sau nhiều năm thì mọi mục đều cũ')

    const sheets = require('../tools/sheets')
    process.env.SYNC_MONTH = '2027-03'
    try {
        const sights = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/sights.json'), 'utf8')).sights
        const rows = sheets.parseCsv(sheets.toCsv(sheets.SIGHT_COLUMNS, sheets.sightsToRows(sights)))
        const pick = (data, name) => data['hoi-an'].flat().find(s => s.name[0] === name)
        const row = rows.find(r => r.dest_id === 'hoi-an' && r.name_vi === 'Chùa Cầu')
        const other = rows.find(r => r.dest_id === 'hoi-an' && r.name_vi !== 'Chùa Cầu')

        const unchanged = JSON.parse(JSON.stringify(sights))
        sheets.applySightRows(unchanged, [row])
        assert.equal(pick(unchanged, 'Chùa Cầu').updated, '2026-09', 'không đổi gì, không đánh dấu → giữ tháng cũ')

        const edited = JSON.parse(JSON.stringify(sights))
        const result = sheets.applySightRows(edited, [{ ...row, price_min: '99000', price_max: '99000' }, { ...other, confirmed: 'x' }])
        assert.equal(pick(edited, 'Chùa Cầu').updated, '2027-03', 'sửa giá → ghi tháng cập nhật')
        assert.equal(pick(edited, other.name_vi).updated, '2027-03', 'ghi "x" ở cột confirmed → ghi tháng đã kiểm tra')
        assert.ok(result.changes.some(c => c.includes('đã kiểm tra lại')))
    } finally {
        delete process.env.SYNC_MONTH
    }
})

test('bản dịch tiếng Anh đầy đủ và khớp vị trí với dữ liệu gốc', () => {
    for (const d of DESTINATIONS) {
        const e = EN.destinations[d.id]
        assert.ok(e, `${d.id} chưa có bản dịch`)
        for (const key of ['name', 'province', 'tagline', 'description', 'bestTime', 'duration']) assert.ok(e[key], `${d.id}: thiếu bản dịch ${key}`)
        for (const key of ['highlights', 'gallery', 'foods', 'activities', 'tips']) {
            assert.equal(e[key].length, d[key].length, `${d.id}: số phần tử ${key} lệch (en ${e[key].length} / vi ${d[key].length})`)
        }
        d.foods.forEach((f, i) => {
            if (f.illustrative) assert.ok(e.foods[i].illustrative, `${d.id}: món ${f.name} thiếu bản dịch "ảnh minh họa"`)
        })
        const plan = EN.itineraries[d.id]
        assert.ok(plan, `${d.id}: thiếu bản dịch lịch trình`)
        assert.equal(plan.days.length, ITINERARIES[d.id].days.length, `${d.id}: số ngày lịch trình tiếng Anh lệch`)
    }
})

test('mọi chuỗi t(...) trong mã nguồn đều có bản dịch tiếng Anh', () => {
    const keys = new Set()
    for (const file of fs.readdirSync(path.join(ROOT, 'assets/js'))) {
        if (!file.endsWith('.js') || file.endsWith('.min.js')) continue
        const code = fs.readFileSync(path.join(ROOT, 'assets/js', file), 'utf8')
        for (const m of code.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) keys.add(m[1].replace(/\\'/g, "'"))
    }
    keys.delete('Chuỗi tiếng Việt') // ví dụ trong chú thích
    const missing = [...keys].filter(k => !EN.ui[k])
    assert.deepEqual(missing, [], `thiếu bản dịch: ${missing.join(' | ')}`)
})

test('ảnh trong repo: mọi file trong manifest đều tồn tại', () => {
    const missing = []
    for (const [file, entry] of Object.entries(site.LOCAL_IMAGES || {})) {
        for (const key of ['xs', 'sm', 'lg']) {
            if (entry[key] && !fs.existsSync(path.join(ROOT, entry[key]))) missing.push(`${file} (${key})`)
        }
    }
    assert.deepEqual(missing, [], `thiếu file ảnh: ${missing.join(', ')}`)

    /* Ảnh mới chưa được workflow tải về: chỉ cảnh báo (site vẫn dùng ảnh Wikimedia) */
    const used = new Set()
    DESTINATIONS.forEach(d => [d.hero, ...d.gallery.map(g => g.file), ...d.foods.flatMap(f => [].concat(f.file || []))].filter(Boolean).forEach(f => used.add(f)))
    const notLocal = [...used].filter(f => !site.LOCAL_IMAGES[f])
    if (notLocal.length) console.log(`  ⚠️  ${notLocal.length} ảnh chưa tải về repo (workflow sẽ tải sau khi merge): ${notLocal.join(', ')}`)
})

test('trekking: mỗi cung có trang ở mọi ngôn ngữ, có trong sitemap, liên kết từ trang điểm đến gần', () => {
    const { treks } = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/treks.json'), 'utf8'))
    const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8')
    for (const p of LANG_PREFIXES) {
        assert.ok(fs.existsSync(path.join(ROOT, `${p}trekking/index.html`)), `chưa build ${p}trekking/`)
        for (const tr of treks) {
            const rel = `${p}trekking/${tr.id}/index.html`
            assert.ok(fs.existsSync(path.join(ROOT, rel)), `chưa build ${rel}`)
            assertSitemap(sitemap, p, `${SITE_URL}${p}trekking/${tr.id}/`, rel)
        }
    }
    for (const tr of treks) {
        for (const id of tr.near) {
            const html = fs.readFileSync(path.join(ROOT, `diem-den/${id}/index.html`), 'utf8')
            assert.ok(html.includes(`trekking/${tr.id}/index.html`), `trang ${id} thiếu liên kết tới cung ${tr.id}`)
        }
    }
})

test('trang tĩnh đã được build cho mọi điểm đến ở mọi ngôn ngữ', () => {
    for (const d of DESTINATIONS) {
        for (const rel of LANG_PREFIXES.map(p => `${p}diem-den/${d.id}/index.html`)) {
            assert.ok(fs.existsSync(path.join(ROOT, rel)), `chưa build ${rel} – chạy npm run build`)
        }
    }
    const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8')
    DESTINATIONS.forEach(d => LANG_PREFIXES.forEach(p => assert.ok(sitemap.includes(`${SITE_URL}${p}diem-den/${d.id}/`), `sitemap thiếu ${p}${d.id}`)))
})

test('bản dịch ko/zh/ja: đủ điểm đến + giao diện, trang build đúng ngôn ngữ, menu ngôn ngữ trỏ đúng trang', () => {
    const { loadAndValidate, loadTranslations } = require('../tools/build-data')
    const { translations, errors } = loadTranslations(loadAndValidate().data)
    assert.deepEqual(errors, [])
    assert.deepEqual(Object.keys(translations).sort(), ['ja', 'ko', 'zh'])
    const htmlLang = { ko: 'ko', zh: 'zh-Hans', ja: 'ja' }
    for (const [lang, tr] of Object.entries(translations)) {
        const untranslated = Object.keys(EN.ui).filter(k => !tr.ui[k])
        assert.deepEqual(untranslated, [], `${lang}: chưa dịch ${untranslated.slice(0, 5).join(' | ')}`)
        DESTINATIONS.forEach(d => {
            assert.ok(tr.destinations[d.id] && tr.destinations[d.id].name, `${lang}: thiếu ${d.id}`)
            for (const key of ['gallery', 'foods', 'activities', 'tips']) {
                assert.equal((tr.destinations[d.id][key] || []).length, d[key].length, `${lang}: ${d.id}.${key} chưa dịch đủ`)
            }
            assert.equal(tr.itineraries[d.id].days.length, ITINERARIES[d.id].days.length, `${lang}: số ngày lịch trình ${d.id} lệch`)
        })
        const html = fs.readFileSync(path.join(ROOT, `${lang}/diem-den/hue/index.html`), 'utf8')
        assert.ok(html.includes(`<html lang="${htmlLang[lang]}">`), `${lang}: thuộc tính lang`)
        assert.ok(html.includes(`assets/js/data/i18n/${lang}.js`) || /assets\/js\/dist\//.test(html), `${lang}: thiếu script bản dịch`)
        assert.ok(html.includes(tr.destinations.hue.name), `${lang}: tên điểm đến chưa dịch`)
        const menu = html.match(/<details class="nav__lang"[\s\S]*?<\/details>/)[0]
        LANG_PREFIXES.forEach(p => assert.ok(menu.includes(`../../../${p}diem-den/hue/index.html`), `${lang}: menu thiếu ${p || 'vi'}`))
        assert.match(html, new RegExp(`hreflang="${htmlLang[lang]}" href="${siteRe}${lang}/diem-den/hue/"`))
    }
})

test('gói deploy dist/: chỉ file cần đăng, đổi địa chỉ site, có _headers và 404.html', () => {
    const { buildDist, SOURCE_URL } = require('../tools/dist')
    const os = require('os')
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'dist-'))
    try {
        buildDist(out, 'https://vd.pages.dev')
        for (const rel of ['index.html', 'en/index.html', 'ko/diem-den/hue/index.html', 'destination.html', 'sw.js', '_headers', '404.html', 'sitemap.xml']) {
            assert.ok(fs.existsSync(path.join(out, rel)), `dist thiếu ${rel}`)
        }
        for (const rel of ['tools', 'tests', 'data', 'worker', 'node_modules', 'package.json', 'home.html']) {
            assert.ok(!fs.existsSync(path.join(out, rel)), `dist không được chứa ${rel}`)
        }
        const sitemap = fs.readFileSync(path.join(out, 'sitemap.xml'), 'utf8')
        assert.ok(sitemap.includes('https://vd.pages.dev/diem-den/hue/') && !sitemap.includes(SOURCE_URL), 'sitemap phải dùng địa chỉ mới')
        assert.match(fs.readFileSync(path.join(out, 'diem-den/hue/index.html'), 'utf8'), /rel="canonical" href="https:\/\/vd\.pages\.dev\/diem-den\/hue\/"/)
        assert.throws(() => buildDist(out, 'http://khong-https'), /SITE_URL/)
    } finally {
        fs.rmSync(out, { recursive: true, force: true })
    }
})

test('không có liên kết nội bộ hỏng trong các trang đã build', () => {
    const broken = []
    for (const page of builtPages()) {
        const html = fs.readFileSync(path.join(ROOT, page), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '')
        for (const [, url] of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
            if (/^(https?:|#|mailto:|data:|tel:)/.test(url) || url === '') continue
            const target = path.join(ROOT, path.dirname(page), url.split(/[?#]/)[0])
            const file = fs.existsSync(target) && fs.statSync(target).isDirectory() ? path.join(target, 'index.html') : target
            if (!fs.existsSync(file)) broken.push(`${page} → ${url}`)
        }
    }
    assert.deepEqual([...new Set(broken)], [], `liên kết hỏng:\n${[...new Set(broken)].join('\n')}`)
})

test('file mà trang đã build dùng tới không bị .gitignore bỏ qua (nếu không sẽ thiếu trên web)', t => {
    if (!fs.existsSync(path.join(ROOT, '.git'))) return t.skip('không phải git repo')
    const files = new Set()
    for (const page of builtPages()) {
        const html = fs.readFileSync(path.join(ROOT, page), 'utf8')
        for (const [, url] of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
            if (/^(https?:|#|mailto:|data:|tel:)/.test(url) || url === '') continue
            const file = path.relative(ROOT, path.join(ROOT, path.dirname(page), url.split(/[?#]/)[0]))
            if (path.extname(file)) files.add(file)
        }
    }
    const { spawnSync } = require('child_process')
    const res = spawnSync('git', ['check-ignore', '--stdin'], { cwd: ROOT, input: [...files].join('\n'), encoding: 'utf8' })
    const ignored = res.stdout.split('\n').filter(Boolean)
    assert.deepEqual(ignored, [], `file bị .gitignore bỏ qua nên không được commit:\n${ignored.join('\n')}`)
})

test('mọi icon dùng trong mã đều có trong bộ icon rút gọn (npm run icons)', () => {
    const { usedIcons, remixCodepoints, CSS_OUT } = require('../tools/build-icons')
    const codepoints = remixCodepoints()
    const used = usedIcons()
    const unknown = used.filter(name => !codepoints.has(name))
    assert.deepEqual(unknown, [], `icon không có trong Remix Icon 2.5.0: ${unknown.join(', ')}`)
    const css = fs.readFileSync(path.join(ROOT, CSS_OUT), 'utf8')
    const missing = used.filter(name => !css.includes(`.${name}:before`))
    assert.deepEqual(missing, [], `thiếu icon ${missing.join(', ')} – chạy npm run icons`)
    assert.ok(fs.existsSync(path.join(ROOT, 'assets/fonts/remixicon.woff2')), 'thiếu font icon – chạy npm run icons')
})

test('trang khám phá: giá vé từng điểm đến, 12 tháng, chủ đề – có trong sitemap, JSON-LD hợp lệ', () => {
    const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8')
    const rels = [
        ...DESTINATIONS.flatMap(d => [`diem-den/${d.id}/gia-ve/`, `en/diem-den/${d.id}/gia-ve/`]),
        ...Array.from({ length: 12 }, (_, i) => [`thang/${i + 1}/`, `en/thang/${i + 1}/`]).flat(),
        ...['bien', 'nui', 'di-san', 'thanh-pho', 'hang-dong', 'mien-bac', 'mien-trung', 'mien-nam'].flatMap(s => [`chu-de/${s}/`, `en/chu-de/${s}/`]),
    ]
    for (const rel of rels) {
        assert.ok(sitemap.includes(`${SITE_URL}${rel}<`), `sitemap thiếu ${rel}`)
        const html = fs.readFileSync(path.join(ROOT, rel, 'index.html'), 'utf8')
        const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]))
        const graph = blocks.flatMap(b => b['@graph'] || [b])
        assert.ok(graph.some(n => n['@type'] === 'BreadcrumbList'), `${rel} thiếu BreadcrumbList`)
        assert.ok(graph.some(n => n['@type'] === 'ItemList' && n.itemListElement.length), `${rel} thiếu ItemList`)
        assert.match(html, new RegExp(`<link rel="canonical" href="${siteRe}`))
    }
    /* Mỗi điểm tham quan có anchor riêng trên trang giá vé */
    const hue = fs.readFileSync(path.join(ROOT, 'diem-den/hue/gia-ve/index.html'), 'utf8')
    assert.ok(hue.includes('id="dai-noi-hue-ngo-mon-tu-cam-thanh"'))
})

test('bộ lọc biển: mọi điểm đến biển có kiểu biển, tên kiểu biển đủ bản dịch, trang chủ đề Biển liên kết sang bộ lọc', () => {
    const { destinations, beachTypes } = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/destinations.json'), 'utf8'))
    for (const d of destinations) {
        if (d.categories.includes('bien')) assert.ok(d.beach && d.beach.length, `${d.id}: thiếu kiểu biển`)
        else assert.equal(d.beach, undefined, `${d.id}: không phải điểm đến biển mà có kiểu biển`)
    }
    for (const key of Object.keys(beachTypes)) assert.ok(destinations.some(d => (d.beach || []).includes(key)), `kiểu biển ${key} chưa có điểm đến nào`)
    for (const lang of ['en', 'ko', 'zh', 'ja']) {
        const ui = JSON.parse(fs.readFileSync(path.join(ROOT, `data/i18n/${lang}.json`), 'utf8')).ui
        const missing = Object.values(beachTypes).filter(label => !ui[label])
        assert.deepEqual(missing, [], `${lang}: chưa dịch kiểu biển ${missing.join(', ')}`)
    }
    const home = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
    assert.ok(home.includes('id="beach-filters"'), 'trang chủ thiếu bộ lọc kiểu biển')
    const theme = fs.readFileSync(path.join(ROOT, 'chu-de/bien/index.html'), 'utf8')
    for (const key of Object.keys(beachTypes)) assert.ok(theme.includes(`index.html?beach=${key}#place`), `chu-de/bien thiếu liên kết lọc ${key}`)
})

test('lịch lễ hội (le-hoi/): mọi sự kiện xuất hiện đúng một lần, có bộ lọc loại / miền, có trong sitemap', () => {
    const EVENTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/events.json'), 'utf8')).events
    const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8')
    for (const p of LANG_PREFIXES) assertSitemap(sitemap, p, `${SITE_URL}${p}le-hoi/<`, `${p}le-hoi/`)
    const html = fs.readFileSync(path.join(ROOT, 'le-hoi/index.html'), 'utf8')
    const cards = [...html.matchAll(/<li class="event event--(\w+) fest-card"[^>]*data-type="(\w+)" data-regions="([a-z ]+)"/g)]
    assert.equal(cards.length, EVENTS.length, 'số thẻ sự kiện khác số sự kiện trong data/events.json')
    cards.forEach(([, cls, type]) => assert.equal(cls, type))
    for (const type of ['festival', 'nature', 'holiday', 'weather']) assert.ok(html.includes(`data-filter="type" data-value="${type}"`), `thiếu bộ lọc ${type}`)
    for (const region of ['bac', 'trung', 'nam']) assert.ok(html.includes(`data-filter="region" data-value="${region}"`), `thiếu bộ lọc miền ${region}`)
    const graph = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(m => JSON.parse(m[1])['@graph'] || [])
    assert.equal(graph.find(n => n['@type'] === 'ItemList').itemListElement.length, EVENTS.length)
    /* Đủ lễ hội cho cả năm: tháng nào cũng có ít nhất một lễ hội hoặc mùa cảnh sắc */
    for (let m = 1; m <= 12; m++) {
        assert.ok(EVENTS.some(e => ['festival', 'nature'].includes(e.type) && (e.months ? e.months.includes(m) : Number(e.dates[0].slice(0, 2)) <= m && m <= Number(e.dates[1].slice(0, 2)))), `tháng ${m} chưa có lễ hội / mùa cảnh sắc`)
    }
})

test('lập kế hoạch: quãng đường bộ thật (ROUTES), nhiều phương tiện (bay / tàu hỏa / xe / tàu ra đảo), chọn phương tiện từng chặng', () => {
    const vm = require('vm')
    const noop = () => {}
    const files = ['assets/js/i18n.js', 'assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/data/itineraries.js', 'assets/js/data/places.js',
        'assets/js/data/sights.js', 'assets/js/data/events.js', 'assets/js/data/packing.js', 'assets/js/data/profiles.js', 'assets/js/favorites.js',
        'assets/js/components.js', 'assets/js/planner.js']
    const run = routes => {
        const ctx = {
            window: { addEventListener: noop }, URLSearchParams, URL, navigator: {},
            document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, documentElement: { lang: 'vi' } },
            localStorage: { getItem: () => null, setItem: noop }, location: { search: '', href: 'http://x/' },
        }
        vm.runInNewContext(`const ROUTES = ${JSON.stringify(routes)};\n${files.map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n;\n')}
            ;this.leg = (a, b) => legInfo(getDestination(a), getDestination(b), 'saving')
            ;this.options = (a, b) => transportOptions(getDestination(a), getDestination(b), 'saving')
            ;this.isIsland = id => isIslandDest(id)
            ;this.totals = plan => planTotals(plan)
            ;this.toQuery = plan => planToQuery(plan)
            ;this.fromQuery = q => planFromQuery(q)
            ;this.links = stayLinks('Hue', '', '2026-11-10', 2, 5)`, ctx)
        return ctx
    }
    const estimated = run(null)
    const guess = estimated.leg('hue', 'hoi-an')
    assert.equal(guess.mode, 'road')
    assert.ok(guess.km > 100 && guess.km < 200)

    const measured = run({ ids: ['hue', 'hoi-an', 'ha-noi'], km: [[0, 125, 660], [125, 0, 780], [660, 780, 0]], hours: [[0, 2.5, 11], [2.5, 0, 13], [11, 13, 0]] })
    const leg = measured.leg('hue', 'hoi-an')
    assert.equal(leg.km, 125, 'quãng đường lấy từ ROUTES')
    assert.equal(leg.hours, 3, '2,5 giờ lái xe × 1,25 (xe khách) ≈ 3 giờ')
    assert.equal(measured.leg('hue', 'ha-noi').mode, 'flight', 'trên 450 km đường bộ → gợi ý bay')

    /* Nhiều phương tiện: tàu hỏa theo km lý trình, tàu cao tốc ra đảo, đảo không có đường bộ */
    const opts = (a, b) => measured.options(a, b)
    const hnDn = opts('ha-noi', 'da-nang')
    assert.deepEqual([...hnDn.options.map(o => o.mode)].sort(), ['flight', 'road', 'train'], 'Hà Nội – Đà Nẵng: bay, tàu, xe')
    assert.equal(hnDn.recommended, 'flight')
    const train = hnDn.options.find(o => o.mode === 'train')
    assert.equal(train.km, 791, 'km lý trình Hà Nội – Đà Nẵng')
    assert.ok(train.hours >= 15 && train.hours <= 17, `tàu Hà Nội – Đà Nẵng ~16 giờ (${train.hours})`)
    assert.ok(train.cost < hnDn.options.find(o => o.mode === 'flight').cost, 'vé tàu rẻ hơn vé bay')
    assert.ok(opts('hue', 'da-nang').options.some(o => o.mode === 'train'), 'Huế – Đà Nẵng có tàu qua đèo Hải Vân')
    assert.ok(opts('ha-noi', 'sa-pa').options.some(o => o.mode === 'train' && o.stations[1] === 'Lào Cai'), 'Hà Nội – Sa Pa: tàu tới ga Lào Cai')
    assert.ok(!opts('hue', 'sa-pa').options.some(o => o.mode === 'train'), 'khác tuyến thì không gợi ý tàu thẳng')
    assert.ok(!opts('hue', 'da-nang').options.some(o => o.mode === 'flight'), 'quá gần thì không có chuyến bay')
    const island = opts('ha-tien', 'phu-quoc')
    assert.equal(island.recommended, 'boat')
    assert.ok(!island.options.some(o => o.mode === 'road'), 'không đi đường bộ ra đảo')
    assert.deepEqual([...opts('phu-quoc', 'con-dao').options.map(o => o.mode)], ['flight'], 'đảo – đảo chỉ có máy bay')
    assert.equal(opts('ha-noi', 'cat-ba').recommended, 'boat', 'Cát Bà: xe + tàu cao tốc')
    /* Đảo không có sân bay, đi từ xa: bay tới sân bay gần đảo rồi ra cảng (không gợi ý 30+ giờ xe + tàu) */
    const sgCatBa = opts('sai-gon', 'cat-ba')
    assert.equal(sgCatBa.recommended, 'flight')
    const flyBoat = sgCatBa.options.find(o => o.mode === 'flight')
    assert.ok(flyBoat.port && flyBoat.hours < 6, `Sài Gòn – Cát Bà: bay + tàu (${flyBoat.hours} giờ)`)
    assert.ok(flyBoat.cost > 1300000, 'giá gồm vé bay + xe ra cảng + tàu')
    assert.equal(opts('cat-ba', 'co-to').recommended, 'boat', 'Cát Bà – Cô Tô: tàu – xe – tàu, không đi đường bộ')
    assert.ok(!opts('cat-ba', 'co-to').options.some(o => o.mode === 'road'))
    for (const a of DESTINATIONS) {
        for (const b of DESTINATIONS) {
            if (a.id >= b.id) continue
            const r = opts(a.id, b.id)
            const best = r.options.find(o => o.mode === r.recommended)
            assert.ok(best.hours <= 14, `${a.id} → ${b.id}: phương án gợi ý mất ${best.hours} giờ`)
            if ([a.id, b.id].some(id => measured.isIsland(id))) assert.ok(!r.options.some(o => o.mode === 'road'), `${a.id} → ${b.id}: không có đường bộ ra đảo`)
        }
    }

    /* Chọn phương tiện cho từng chặng: lưu trong plan.modes, chia sẻ qua URL (t=...) */
    const plan = { stops: [{ id: 'hue', days: 2 }, { id: 'da-nang', days: 2 }], tier: 'saving', origin: 'ha-noi', modes: {} }
    const before = measured.totals(plan)
    assert.equal(before.legs[0].mode, 'road')
    assert.equal(before.outbound.mode, 'flight')
    const chosen = { ...plan, modes: { 'hue>da-nang': 'train', 'ha-noi>hue': 'train' } }
    const after = measured.totals(chosen)
    assert.equal(after.legs[0].mode, 'train')
    assert.equal(after.outbound.mode, 'train')
    assert.ok(after.total < before.total, 'đi tàu thay máy bay rẻ hơn')
    const query = measured.toQuery(chosen)
    assert.match(query, /t=hue\.da-nang\.t,ha-noi\.hue\.t|t=ha-noi\.hue\.t,hue\.da-nang\.t/)
    assert.deepEqual({ ...measured.fromQuery(query).modes }, chosen.modes)

    /* Link đặt phòng theo số người: 5 người → 3 phòng */
    const booking = new URL(measured.links.find(l => l.label === 'Booking.com').url)
    assert.equal(booking.searchParams.get('group_adults'), '5')
    assert.equal(booking.searchParams.get('no_rooms'), '3')
})

test('trang lập kế hoạch: gói JS không chứa dữ liệu mọi điểm đến, dữ liệu từng điểm tải riêng (data/plan/<lang>/<id>.json)', () => {
    const langs = ['vi', 'en', 'ko', 'zh', 'ja']
    for (const lang of langs) {
        const rel = `${lang === 'vi' ? '' : `${lang}/`}ke-hoach/index.html`
        const html = fs.readFileSync(path.join(ROOT, rel), 'utf8')
        assert.match(html, new RegExp(`window.PLAN_DATA = '[./]*assets/js/data/plan/${lang}/'`), `${rel}: thiếu PLAN_DATA`)
        const bundles = [...html.matchAll(/src="[./]*(assets\/js\/dist\/[0-9a-f]+\.js)"/g)].map(m => fs.readFileSync(path.join(ROOT, m[1]), 'utf8')).join('\n')
        assert.ok(!bundles.includes(PLACES_SAMPLE), `${rel}: gói JS vẫn chứa quán ăn của mọi điểm đến`)
        for (const d of DESTINATIONS) {
            const file = path.join(ROOT, `assets/js/data/plan/${lang}/${d.id}.json`)
            const data = JSON.parse(fs.readFileSync(file, 'utf8'))
            assert.ok(data.places.eats.length && data.sights.length === 5 && data.itinerary.days.length === 5, `${lang}/${d.id}.json thiếu dữ liệu`)
            if (lang !== 'vi') assert.equal(typeof data.places.eats[0].dish, 'string', `${lang}/${d.id}.json: dữ liệu phải một ngôn ngữ`)
        }
    }
})

test('không file nào còn sót dấu xung đột merge; sw.js và trang quản trị là JS hợp lệ', () => {
    const files = require('child_process').execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
        .split('\n').filter(f => /\.(js|json|html|css|xml|txt|md|yml)$/.test(f) && fs.existsSync(path.join(ROOT, f)))
    for (const f of files) {
        const text = fs.readFileSync(path.join(ROOT, f), 'utf8')
        assert.doesNotMatch(text, /^(<<<<<<< |>>>>>>> )/m, `${f}: còn dấu xung đột merge`)
    }
    const vm = require('vm')
    for (const f of ['sw.js', 'admin/admin.js']) {
        assert.doesNotThrow(() => new vm.Script(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f }), `${f}: lỗi cú pháp`)
    }
    assert.match(fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8'), /Disallow: \/admin\//, 'robots.txt phải chặn /admin/')
})

test('mùa theo quý: chọn mùa (giờ Việt Nam, override, năm nhuận, ranh giới quý), đếm ngày tới Tết, chữ {days}', () => {
    const { vnToday, daysBetween, pickSeason, countdownDates, daysToNext, bannerDaysText } = require('../tools/theme')
    const site = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/site.json'), 'utf8'))
    const Q = (id, from, to) => ({ id, from, to, enabled: true })
    const cfg = {
        eventDates: { tet: ['2027-02-06', '2028-01-26'], 'le-30-4': ['04-30'] },
        seasons: [Q('tet-2027', '2027-01-25', '2027-02-14'), Q('lua-chin', '09-01', '10-20'),
            Q('q1', '01-01', '03-31'), Q('q2', '04-01', '06-30'), Q('q3', '07-01', '09-30'), Q('q4', '10-01', '12-31')],
    }
    const pick = (iso, p) => (pickSeason(cfg, iso, p) || {}).id || null
    assert.equal(pick('2027-03-31'), 'q1')
    assert.equal(pick('2027-04-01'), 'q2')
    assert.equal(pick('2028-02-29'), 'q1')
    assert.equal(pick('2026-12-31'), 'q4')
    assert.equal(pick('2027-02-06'), 'tet-2027', 'sự kiện đứng trước được ưu tiên hơn quý')
    assert.equal(pick('2027-09-30'), 'lua-chin')
    assert.equal(pick('2027-10-21'), 'q4')
    /* Override tự hết hạn; ?season= vẫn ưu tiên hơn */
    cfg.seasonOverride = { id: 'q2', until: '2027-01-05' }
    assert.equal(pick('2027-01-05'), 'q2')
    assert.equal(pick('2027-01-06'), 'q1')
    assert.equal(pick('2027-01-05', 'q3'), 'q3')
    assert.equal(pick('2027-01-05', 'none'), null)
    delete cfg.seasonOverride
    assert.equal(daysBetween('2028-02-28', '2028-03-01'), 2)
    assert.equal(daysBetween('2027-02-28', '2027-03-01'), 1)
    assert.equal(vnToday(Date.parse('2026-12-31T17:30:00Z')), '2027-01-01', 'giờ Việt Nam, không theo máy người xem')
    /* Đếm ngày: Tết lấy lần gần nhất; MM-DD lặp mỗi năm; hết ngày → null */
    const tet = countdownDates(cfg, { event: 'tet' })
    assert.equal(daysToNext(tet, '2026-12-14'), 54)
    assert.equal(daysToNext(tet, '2027-02-07'), daysBetween('2027-02-07', '2028-01-26'))
    assert.equal(daysToNext(tet, '2028-02-01'), null)
    assert.equal(daysToNext(countdownDates(cfg, { event: 'le-30-4' }), '2027-05-01'), daysBetween('2027-05-01', '2028-04-30'))
    assert.equal(bannerDaysText('Còn {days} ngày đến Tết', 'Du xuân', 128, 150), 'Còn 128 ngày đến Tết')
    assert.equal(bannerDaysText('Còn {days} ngày đến Tết', 'Du xuân', 0, 150), 'Du xuân', 'đúng ngày thì dùng chữ thay thế')
    assert.equal(bannerDaysText('Còn {days} ngày đến Tết', 'Du xuân', 340, 60), 'Du xuân', 'còn quá xa thì dùng chữ thay thế')
    assert.equal(bannerDaysText('Còn {days} ngày', undefined, null), null, 'không có chữ thay thế thì ẩn')
    assert.equal(bannerDaysText('Không đếm', 'x', null), 'Không đếm')

    /* Dữ liệu thật: 4 quý nối liền nhau phủ cả năm, mỗi quý có chữ thay thế để không bao giờ hiện số ngày âm hoặc quá xa */
    const quarters = site.seasons.filter(s => /^q[1-4]-/.test(s.id))
    assert.deepEqual(quarters.map(s => [s.from, s.to]), [['01-01', '03-31'], ['04-01', '06-30'], ['07-01', '09-30'], ['10-01', '12-31']])
    quarters.forEach(s => assert.ok(s.banner.textAfter && s.banner.countdown.maxDays, `${s.id}: cần textAfter và maxDays`))
    const firstQuarter = site.seasons.indexOf(quarters[0])
    assert.ok(site.seasons.slice(firstQuarter).every(s => /^q[1-4]-/.test(s.id)), 'các quý đứng sau mọi mùa sự kiện')
    for (let d = Date.parse('2027-01-01'); d < Date.parse('2028-01-01'); d += 864e5) {
        assert.ok(pickSeason(site, new Date(d).toISOString().slice(0, 10)), 'ngày nào cũng có mùa')
    }
    /* Trang chủ dựng sẵn thẻ của mọi tour nổi bật theo mùa */
    const home = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
    site.seasons.flatMap(s => s.featuredTours || []).forEach(id => assert.ok(home.includes(`data-tour-id="${id}"`), `index.html thiếu thẻ tour ${id}`))
})

test('giao diện & mùa: màu đủ tương phản, chọn mùa theo ngày, trang chủ lấy slogan từ data/site.json, mọi trang có script mùa', () => {
    const { contrastIssues, seasonActive, sloganHtml, pickText } = require('../tools/theme')
    const site = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/site.json'), 'utf8'))
    for (const theme of [site.theme, ...site.seasons.filter(s => s.theme).map(s => s.theme)]) assert.deepEqual(contrastIssues(theme), [])
    assert.ok(contrastIssues({ hue: 190, accentHue: 60 }).length > 0, 'màu nhấn vàng chanh phải bị chặn')

    /* Mùa đang bật: đủ slogan, ảnh bìa, điểm nổi bật; ảnh bìa cùng chủ đề với slogan (không slogan Tết + ảnh biển) */
    const { heroMismatch } = require('../tools/theme')
    for (const s of site.seasons.filter(x => x.enabled)) {
        assert.ok(s.hero && s.hero.title && s.hero.title.vi && s.hero.title.en, `mùa ${s.id}: thiếu slogan vi/en`)
        assert.ok(s.hero.image && s.hero.image.length && s.hero.alt && s.hero.alt.vi, `mùa ${s.id}: thiếu ảnh bìa hoặc mô tả ảnh`)
        assert.ok(s.featured && s.featured.length >= 3, `mùa ${s.id}: cần ≥ 3 điểm nổi bật`)
        assert.equal(heroMismatch(s), null, `mùa ${s.id}: ảnh bìa không cùng chủ đề slogan`)
    }
    assert.deepEqual(heroMismatch({ hero: { title: { vi: 'Tết này đi đâu' }, alt: { vi: 'Biển Phú Quốc' }, image: ['Beach.jpg'] } }), { said: ['tet'], shown: ['bien'] })

    const wrap = { from: '12-20', to: '01-05' }
    assert.ok(seasonActive(wrap, '2026-12-25') && seasonActive(wrap, '2027-01-03') && !seasonActive(wrap, '2027-01-06'))
    const once = { from: '2027-01-25', to: '2027-02-14' }
    assert.ok(seasonActive(once, '2027-02-01') && !seasonActive(once, '2028-02-01'))
    assert.equal(sloganHtml('Khám Phá\nDanh Thắng *Tuyệt Đẹp\nCủa Việt Nam*'), 'Khám Phá <br> Danh Thắng <b>Tuyệt Đẹp <br> Của Việt Nam</b>')
    assert.equal(sloganHtml('<script>'), '&lt;script&gt;')

    for (const [lang, prefix] of [['vi', ''], ['en', 'en/'], ['ko', 'ko/'], ['zh', 'zh/'], ['ja', 'ja/']]) {
        const html = fs.readFileSync(path.join(ROOT, `${prefix}index.html`), 'utf8')
        assert.ok(html.includes(`<h1 class="home__data-title">${sloganHtml(pickText(site.hero.title, lang))}</h1>`), `${prefix}index.html: slogan`)
        assert.match(html, /<!-- build:season --><script>window\.HOME_FEATURED=/, `${prefix}index.html: thiếu dữ liệu mùa`)
    }
    for (const rel of builtPages()) {
        const html = fs.readFileSync(path.join(ROOT, rel), 'utf8')
        assert.ok(html.includes("classList.add('dark-theme')"), `${rel}: thiếu script chế độ tối`)
        assert.ok(html.includes("--hue-color',h)") && html.includes('preview=site') && (!site.seasons.length || html.includes(`"i":"${site.seasons[0].id}"`)), `${rel}: thiếu script màu theo mùa`)
    }
})

test('duyệt ảnh người đọc: chỉ nhận bình luận duyệt hợp lệ, ảnh đính kèm của GitHub, tối đa 3 ảnh', () => {
    const { parseApproval } = require('../tools/approve-photo')
    const enc = o => `Đã duyệt\n<!-- duyet-anh:${Buffer.from(JSON.stringify(o)).toString('base64')} -->`
    const img = n => `https://github.com/user-attachments/assets/0f1e2d3c-aaaa-bbbb-cccc-12345678900${n}`
    const ok = parseApproval(enc({ dest: 'hoi-an', caption: ' Phố cổ --> tối ', author: 'An', images: [img(1), 'https://evil.example/a.jpg', img(2), img(3), img(4)] }))
    assert.equal(ok.caption, 'Phố cổ --> tối')
    assert.deepEqual(ok.images, [img(1), img(2), img(3)], 'bỏ ảnh ngoài GitHub, tối đa 3 ảnh')
    assert.throws(() => parseApproval('bình luận thường'), /duyet-anh/)
    assert.throws(() => parseApproval(enc({ dest: '../etc', caption: 'a', author: 'b', images: [img(1)] })), /điểm đến/)
    assert.throws(() => parseApproval(enc({ dest: 'hoi-an', caption: '', author: 'b', images: [img(1)] })), /chú thích/)
    assert.throws(() => parseApproval(enc({ dest: 'hoi-an', caption: 'a', author: 'b', images: ['http://x/y.jpg'] })), /ảnh hợp lệ/)
})

test('bảng màu mẫu trong trang quản trị: mọi mẫu đủ tương phản theo đúng kiểm tra của build', () => {
    const { contrastIssues } = require('../tools/theme')
    const src = fs.readFileSync(path.join(ROOT, 'admin/admin.js'), 'utf8')
    const block = src.slice(src.indexOf('const THEME_GROUPS'), src.indexOf('function seasonGroupOf'))
    const presets = [...block.matchAll(/\['([^']+)', (\d+), (\d+)\]/g)].map(m => ({ name: m[1], hue: Number(m[2]), accentHue: Number(m[3]) }))
    assert.ok(presets.length >= 15, `cần đủ mẫu (đang có ${presets.length})`)
    for (const p of presets) assert.deepEqual(contrastIssues(p), [], `${p.name}: chưa đủ tương phản`)
    assert.equal(new Set(presets.map(p => `${p.hue},${p.accentHue}`)).size, presets.length, 'không có hai mẫu trùng màu')
})

test('tóm tắt lỗi CI cho trang quản trị: lấy dòng lỗi chính, một dòng ngắn cho trạng thái', () => {
    const { summarize, shortReason } = require('../tools/ci-summary')
    const log = [
        '2026-10-26T07:07:05.1234567Z \u001b[32m✅ Dữ liệu hợp lệ\u001b[0m',
        'not ok 13 - giao diện tối và sáng: chữ đủ tương phản với nền (WCAG AA)',
        '  error: |-',
        '    chữ khó đọc:',
        '    [he-bien light] index.html?season=he-bien: small.chip__count "38" 4.27 < 4.5',
        '    + actual - expected',
        '# pass 19',
    ].join('\n')
    const lines = summarize(log)
    assert.deepEqual(lines, ['not ok 13 - giao diện tối và sáng: chữ đủ tương phản với nền (WCAG AA)', 'chữ khó đọc:', '[he-bien light] index.html?season=he-bien: small.chip__count "38" 4.27 < 4.5'])
    assert.equal(shortReason(lines), '[he-bien light] index.html?season=he-bien: small.chip__count "38" 4.27 < 4.5')
    assert.equal(shortReason(summarize('❌ Xung đột dữ liệu với main: data/site.json')), 'Xung đột dữ liệu với main: data/site.json')
    assert.equal(shortReason([]), 'Build hoặc test lỗi – xem log')
    assert.ok(shortReason([`❌ ${'x'.repeat(300)}`]).length <= 140)
})

test('kiểm tra site đang chạy: đọc đúng file / liên kết nội bộ của trang', () => {
    process.env.SITE = 'https://site.test/'
    delete require.cache[require.resolve('../tools/check-site')]
    const { refsOf, typeProblem } = require('../tools/check-site')
    const html = `<head><link rel="stylesheet" href="../../assets/css/dist/a.css"><script defer src="../../assets/js/dist/b.js"></script>
        <script>const x = '<img src="khong-phai.jpg">'</script>
        <meta property="og:image" content="https://site.test/assets/img/og/x.png"><meta property="og:image:width" content="1200">
        <link rel="canonical" href="https://site.test/diem-den/hue/"></head>
        <body><img srcset="../../assets/img/wiki/hon-giao,-bidoup-480.webp 480w, ../../assets/img/wiki/b-960.webp 960w" src="../../assets/img/wiki/b-960.webp">
        <a href="../hoi-an/#an">Hội An</a><a href="https://example.com/">ngoài</a><a href="#top">lên</a><a href="mailto:a@b.c">thư</a></body>`
    delete process.env.SITE
    const refs = refsOf(html, 'https://site.test/diem-den/hue/')
    const urls = refs.map(([u, k]) => `${k} ${u.replace('https://site.test/', '/')}`).sort()
    assert.deepEqual(urls, [
        'asset /assets/css/dist/a.css',
        'asset /assets/img/og/x.png',
        'asset /assets/img/wiki/b-960.webp',
        'asset /assets/img/wiki/b-960.webp',
        'asset /assets/img/wiki/hon-giao,-bidoup-480.webp',
        'asset /assets/js/dist/b.js',
        'link /diem-den/hoi-an/',
        'link /diem-den/hue/',
    ])
    /* Cloudflare trả trang HTML cho file JS thiếu: phải báo lỗi dù mã 200 */
    assert.match(typeProblem('https://site.test/assets/js/dist/b.js', 'text/html'), /text\/html/)
    assert.equal(typeProblem('https://site.test/assets/js/dist/b.js', 'application/javascript'), '')
})

test('tour & combo: mỗi tour có trang ở 5 ngôn ngữ, có trong sitemap, trang điểm đến liên kết tới tour', () => {
    const { tours } = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tours.json'), 'utf8'))
    const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8')
    for (const p of ['', 'en/', 'ko/', 'zh/', 'ja/']) {
        assert.ok(fs.existsSync(path.join(ROOT, `${p}tour/index.html`)), `chưa build ${p}tour/`)
        for (const tp of tours) {
            const rel = `${p}tour/${tp.id}/index.html`
            assert.ok(fs.existsSync(path.join(ROOT, rel)), `chưa build ${rel}`)
            assertSitemap(sitemap, p, `${SITE_URL}${p}tour/${tp.id}/`, rel)
        }
    }
    for (const tp of tours) {
        const html = fs.readFileSync(path.join(ROOT, `diem-den/${tp.dest}/index.html`), 'utf8')
        assert.ok(html.includes(`tour/${tp.id}/index.html`), `trang ${tp.dest} thiếu liên kết tới tour ${tp.id}`)
        const page = fs.readFileSync(path.join(ROOT, `tour/${tp.id}/index.html`), 'utf8')
        assert.match(page, /class="pkg-cost"/, `${tp.id}: thiếu bảng chi phí`)
        assert.ok(!/NaN|undefined/.test(page.replace(/<script[\s\S]*?<\/script>/g, '')), `${tp.id}: có NaN / undefined trong trang`)
    }
})

test('trợ lý hỏi đáp: kho kiến thức có mọi tour và cung trekking (kèm đường dẫn)', () => {
    const text = fs.readFileSync(path.join(ROOT, 'worker/src/knowledge.js'), 'utf8')
    const { tours } = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tours.json'), 'utf8'))
    const { treks } = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/treks.json'), 'utf8'))
    for (const tp of tours) assert.ok(text.includes(`tour/${tp.id}/`), `trợ lý thiếu tour ${tp.id}`)
    for (const tr of treks) assert.ok(text.includes(`trekking/${tr.id}/`), `trợ lý thiếu cung ${tr.id}`)
})

test('bundle JS / CSS: trang chỉ gọi bundle của lần build mới nhất, file cũ giữ tối đa 3 thế hệ, không có file thừa', () => {
    const { generations } = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/js/dist/generations.json'), 'utf8'))
    assert.ok(generations.length >= 1 && generations.length <= 3, 'giữ 1 – 3 thế hệ bundle')
    const keep = new Set(generations.flat())
    const files = [
        ...fs.readdirSync(path.join(ROOT, 'assets/js/dist')).filter(f => f.endsWith('.js')).map(f => `assets/js/dist/${f}`),
        ...fs.readdirSync(path.join(ROOT, 'assets/css')).filter(f => /^site-\w+\.css$/.test(f)).map(f => `assets/css/${f}`),
    ]
    files.forEach(f => assert.ok(keep.has(f), `${f} không thuộc thế hệ nào – lẽ ra đã bị xóa`))
    generations.flat().forEach(f => assert.ok(fs.existsSync(path.join(ROOT, f)), `thiếu ${f}`))
    const latest = new Set(generations[0])
    for (const page of ['index.html', 'tour/index.html', 'en/trekking/index.html']) {
        const html = fs.readFileSync(path.join(ROOT, page), 'utf8')
        for (const [, ref] of html.matchAll(/(assets\/(?:js\/dist\/[0-9a-f]+\.js|css\/site-\w+\.css))/g)) {
            assert.ok(latest.has(ref), `${page} gọi ${ref} không thuộc lần build mới nhất`)
        }
    }
})

test('chính sách bảo mật: có ở 5 ngôn ngữ, chân trang liên kết tới, chỉ nêu tính năng đang bật', () => {
    for (const p of ['', 'en/', 'ko/', 'zh/', 'ja/']) assert.ok(fs.existsSync(path.join(ROOT, `${p}chinh-sach-bao-mat/index.html`)), `chưa build ${p}chinh-sach-bao-mat/`)
    assert.match(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), /href="chinh-sach-bao-mat\/index\.html"/, 'chân trang thiếu liên kết chính sách bảo mật')
    const html = fs.readFileSync(path.join(ROOT, 'chinh-sach-bao-mat/index.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '')
    const config = fs.readFileSync(path.join(ROOT, 'assets/js/config.js'), 'utf8')
    const empty = key => new RegExp(`${key}: ''`).test(config)
    if (empty('newsletterEndpoint')) assert.doesNotMatch(html, /Email đăng ký nhận tin/, 'form nhận tin chưa bật nhưng trang nói có thu email')
    if (empty('assistantEndpoint')) assert.doesNotMatch(html, /Claude API/, 'trợ lý chưa bật nhưng trang nói có gửi câu hỏi')
    const { WEB_ANALYTICS_TOKEN } = require('../tools/lib')
    assert.equal(/Cloudflare Web Analytics/.test(html), Boolean(WEB_ANALYTICS_TOKEN), 'đoạn đo lượt xem phải khớp việc có bật Web Analytics')
})

test('link đối tác (affiliate): để trống giữ nguyên link, có mã thì thêm tham số hoặc bọc link đúng trang', () => {
    const vm = require('vm')
    const src = fs.readFileSync(path.join(ROOT, 'assets/js/components.js'), 'utf8')
    const start = src.indexOf('function affiliateRule(')
    const code = src.slice(start, src.indexOf('const priceRange', start))
    const run = affiliate => {
        const ctx = { SITE_CONFIG: { affiliate }, URL }
        vm.createContext(ctx)
        vm.runInContext(`${code}; this.affiliateUrl = affiliateUrl; this.affiliateActive = affiliateActive; this.isAffiliateLink = isAffiliateLink`, ctx)
        return ctx
    }
    const off = run({ params: { 'booking.com': '' }, wrap: { 'klook.com': '' } })
    assert.equal(off.affiliateUrl('https://www.booking.com/searchresults.html?ss=Hue'), 'https://www.booking.com/searchresults.html?ss=Hue')
    assert.equal(off.affiliateActive(), false)
    const on = run({ params: { 'booking.com': 'aid=123' }, wrap: { 'klook.com': 'https://aff.example/r?aid=9&k_site={url}' } })
    assert.equal(on.affiliateUrl('https://www.booking.com/searchresults.html?ss=Hue'), 'https://www.booking.com/searchresults.html?ss=Hue&aid=123')
    assert.equal(on.affiliateUrl('https://www.klook.com/en-US/search/?query=a b'), `https://aff.example/r?aid=9&k_site=${encodeURIComponent('https://www.klook.com/en-US/search/?query=a b')}`)
    assert.equal(on.affiliateUrl('https://www.airbnb.com/s/x'), 'https://www.airbnb.com/s/x', 'trang không có mã giữ nguyên')
    assert.equal(on.affiliateActive(), true)
    /* rel="sponsored" chỉ cho link đã gắn mã */
    assert.equal(on.isAffiliateLink(on.affiliateUrl('https://www.booking.com/searchresults.html?ss=Hue')), true)
    assert.equal(on.isAffiliateLink(on.affiliateUrl('https://www.klook.com/en-US/search/?query=a')), true)
    assert.equal(on.isAffiliateLink('https://www.airbnb.com/s/x'), false)
    assert.equal(off.isAffiliateLink('https://www.booking.com/searchresults.html?ss=Hue'), false)
})

test('chứng nhận xanh: chỉ hiện khi xác minh trong 12 tháng và chưa hết hạn; badge "Đi tàu được" theo ga tàu', () => {
    const vm = require('vm')
    const src = fs.readFileSync(path.join(ROOT, 'assets/js/components.js'), 'utf8')
    const start = src.indexOf('const CERT_SCHEMES')
    const code = src.slice(start, src.indexOf('function destinationCard(', start))
    const ctx = { PLACES: site.PLACES, LANG: 'vi', t: (s, vars = {}) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k]) }
    vm.createContext(ctx)
    vm.runInContext(`const placesOf = id => PLACES[id] || null; const pickLang = p => (Array.isArray(p) ? p[0] : p);
        ${code}; Object.assign(this, { activeCertifications, certBadges, destinationBadges, badgeRow, certUntil, pruneExpiredBadges })`, ctx)
    const today = new Date(2026, 11, 3)
    const cert = (scheme, verifiedAt, expires) => ({ scheme, verifiedAt, expires, proof: 'https://example.org/x', verifiedBy: 'Việt Travel' })
    const list = [
        cert('green-key', '2026-06', '2027-06'),
        cert('travelife', '2025-11'),
        cert('vita-green', '2026-01', '2026-11'),
        cert('khong-ro', '2026-10'),
        cert('eco', '2027-01'),
    ]
    assert.deepEqual(ctx.activeCertifications(list, today).map(c => c.scheme), ['green-key'], 'quá 12 tháng, hết hạn, lạ hoặc xác minh ở tương lai đều bị ẩn')
    const [badge] = ctx.certBadges([cert('cong-dong', '2026-10')], today)
    assert.match(badge, /eco-badge--self/, 'badge tự đánh giá: tầng giữa (nền nhạt)')
    assert.match(badge, /href="https:\/\/example.org\/x"/)
    assert.match(ctx.certBadges([cert('green-key', '2026-10')], today)[0], /eco-badge--cert/, 'chứng nhận bên thứ ba: nền đặc')
    /* Chứng nhận bên thứ ba đứng trước đánh giá của Việt Travel */
    assert.deepEqual(ctx.certBadges([cert('cong-dong', '2026-10'), cert('green-key', '2026-10')], today).map(b => b.match(/eco-badge--(\w+)/)[1]), ['cert', 'self'])
    assert.equal(ctx.destinationBadges({ id: 'sa-pa' }).length, 1)
    assert.match(ctx.destinationBadges({ id: 'sa-pa' })[0], /eco-badge--data/, 'Đi tàu được: tính từ dữ liệu, viền nét đứt')
    assert.equal(ctx.destinationBadges({ id: 'vinh-ha-long' }).length, 0)
    assert.match(ctx.badgeRow(['a', 'b', 'c'], 'row'), /\+1/)
    assert.equal(ctx.badgeRow([], 'row'), '')

    /* Trang tĩnh: badge mang tháng cuối còn hiện, JS ẩn badge đã quá tháng đó khi chưa kịp build lại */
    assert.equal(ctx.certUntil(cert('eco', '2026-03')), '2027-02', '12 tháng tính cả tháng xác minh')
    assert.equal(ctx.certUntil(cert('eco', '2026-03', '2026-08')), '2026-08', 'hết hạn sớm hơn thì lấy tháng hết hạn')
    assert.equal(ctx.certUntil(cert('eco', '2025-12')), '2026-11')
    assert.match(badge, /data-until="2027-09"/)
    const els = ['2026-11', '2026-12', '2027-01'].map(until => ({ dataset: { until }, removed: false, remove() { this.removed = true } }))
    ctx.pruneExpiredBadges({ querySelectorAll: () => els }, today)
    assert.deepEqual(els.map(e => e.removed), [true, false, false])
})

test('khối "Đi xanh ở …": đến bằng gì (CO₂ từ Hà Nội / TP.HCM), ở đâu, ứng xử theo loại điểm đến; chứng nhận chỉ gắn với cơ sở có tên', () => {
    const block = rel => {
        const html = fs.readFileSync(path.join(ROOT, rel), 'utf8')
        const i = html.indexOf('id="di-xanh"')
        assert.ok(i > 0, `${rel}: thiếu khối Đi xanh`)
        return html.slice(i, html.indexOf('id="packing"', i))
    }
    const sapa = block('diem-den/sa-pa/index.html')
    assert.match(sapa, /ga Lào Cai/)
    assert.match(sapa, /chụp ảnh người dân/)
    const panel = (html, hub) => html.slice(html.indexOf(`data-co2-panel="${hub}"`), html.indexOf('</ul>', html.indexOf(`data-co2-panel="${hub}"`)))
    assert.match(panel(sapa, 'ha-noi'), /^[^]*?<li class="co2-bar co2-bar--best">[^]*?Tàu hỏa[^]*?~\d+ kg CO₂e <small class="co2-bar__tag">ít nhất/, 'cách đi ít CO₂ nhất đứng đầu, có nhãn')
    assert.match(sapa, /co2-panel co2-panel--active" id="co2-ha-noi"/, 'Sa Pa: mặc định hub gần hơn (Hà Nội)')
    assert.doesNotMatch(panel(sapa, 'ha-noi'), /thay máy bay/, 'Hà Nội → Sa Pa không có chặng bay thì không so sánh')
    assert.match(sapa, /data-train-plan/)
    const page = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')
    assert.match(page('diem-den/sa-pa/index.html'), /class="green-summary"[^]*Có ga Lào Cai[^]*Từ Hà Nội: tàu hỏa ~\d+ kg CO₂e <small>\(ít nhất\)<\/small>[^]*Chưa có chỗ ở xanh xác minh[^]*href="#di-xanh"/)
    const hoian = block('diem-den/hoi-an/index.html')
    assert.match(hoian, /Đi tàu hỏa thay máy bay: ít hơn ~\d+ kg CO₂e mỗi người, một chiều\./)
    /* Phú Quốc: không ga, cách rẻ CO₂ nhất chưa tính đủ (tàu biển) → không nhãn "ít nhất", không so sánh, không nút đi tàu */
    const pq = block('diem-den/phu-quoc/index.html')
    assert.doesNotMatch(pq, /co2-bar--best|thay máy bay|data-train-plan|ri-train-line/)
    assert.match(pq, /co2-bar co2-bar--partial/)
    const pqSummary = page('diem-den/phu-quoc/index.html').match(/class="green-summary"[^]*?<\/div>/)[0]
    assert.doesNotMatch(pqSummary, /Có ga|ít nhất/)
    assert.match(pqSummary, /kg CO₂e\*/)
    assert.match(sapa, /Chưa có chỗ ở có chứng nhận đã xác minh/, 'chưa có đối tác thì nói thẳng')
    const tips = sapa.slice(sapa.indexOf('Ứng xử'))
    assert.ok((tips.match(/<li /g) || []).length <= 4, 'tối đa 4 lời khuyên')
    assert.match(fs.readFileSync(path.join(ROOT, 'diem-den/sa-pa/index.html'), 'utf8'), /class="dest-hero__why" href="#di-xanh"/)
    assert.match(sapa, /href="\.\.\/\.\.\/cam-ket\/index\.html"/)
    const halong = block('diem-den/vinh-ha-long/index.html')
    assert.doesNotMatch(halong, /ri-train-line/, 'Hạ Long không có ga tàu')
    assert.match(halong, /san hô/)
    assert.match(halong, /đền, chùa/, 'điểm đến nhiều loại lấy lời khuyên của từng loại')
    assert.match(block('en/diem-den/phong-nha/index.html'), /Don't touch the formations/)

    const Ajv2020 = require('ajv/dist/2020')
    const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false })
    ajv.addSchema(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/schema/common.schema.json'), 'utf8')))
    const validate = ajv.compile(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/schema/places.schema.json'), 'utf8')))
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/places.json'), 'utf8'))
    const stay = data.places['sa-pa'].stays[0]
    stay.certifications = [{ scheme: 'cong-dong', verifiedAt: '2026-11', proof: 'https://example.org/x', verifiedBy: 'Việt Travel' }]
    assert.equal(validate(data), false, 'có chứng nhận mà thiếu tên cơ sở → lỗi')
    stay.name = 'Homestay Ví Dụ'
    assert.equal(validate(data), true, JSON.stringify(validate.errors))

    const { badgeStatus } = require('../tools/check-badges')
    const status = badgeStatus({ 'sa-pa': { stays: [stay, { ...stay, certifications: [{ ...stay.certifications[0], verifiedAt: '2025-12' }] }] } }, '2027-10')
    assert.deepEqual(status.expiring.map(r => r.until), ['2027-10'])
    assert.equal(status.hidden.length, 1)
})

test('trang tin cậy & bản ko/zh/ja: dịch đủ thì index, còn thiếu thì noindex, bỏ khỏi sitemap và hreflang', () => {
    const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8')
    for (const slug of ['ve-chung-toi', 'cam-ket', 'tieu-chi-badge', 'cach-tinh-chi-phi']) {
        for (const prefix of ['', 'en/']) {
            const html = fs.readFileSync(path.join(ROOT, `${prefix}${slug}/index.html`), 'utf8')
            assert.doesNotMatch(html, /name="robots"/, `${prefix}${slug}: phải được index`)
            assert.ok(sitemap.includes(`/${prefix}${slug}/</loc>`), `${prefix}${slug}: thiếu trong sitemap`)
        }
    }
    /* Trang cách tính chi phí lấy hằng số thật từ code */
    assert.match(fs.readFileSync(path.join(ROOT, 'cach-tinh-chi-phi/index.html'), 'utf8'), /60\.000đ\/ngày/)
    /* ko / zh / ja: noindex ⇔ không có trong sitemap ⇔ bản tiếng Việt không trỏ hreflang tới */
    const hreflang = { ko: 'ko', zh: 'zh-Hans', ja: 'ja' }
    const dirs = ['cam-nang', 'le-hoi', 'thang', 'tour', 'trekking', 'chinh-sach-bao-mat', 've-chung-toi', 'cam-ket', 'tieu-chi-badge', 'cach-tinh-chi-phi', 'ben-vung', 'minh-bach']
    const walk = dir => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
        .flatMap(e => (e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name === 'index.html' ? [`${dir}/index.html`] : []))
    let checked = 0
    for (const lang of Object.keys(hreflang)) {
        for (const rel of dirs.flatMap(d => walk(`${lang}/${d}`))) {
            const noindex = isNoindex(rel)
            const loc = `/${rel.replace('index.html', '')}</loc>`
            assert.equal(sitemap.includes(loc), !noindex, `${rel}: ${noindex ? 'noindex nhưng có' : 'được index nhưng thiếu'} trong sitemap`)
            const vi = fs.readFileSync(path.join(ROOT, rel.slice(lang.length + 1)), 'utf8')
            assert.equal(vi.includes(`hreflang="${hreflang[lang]}"`), !noindex, `${rel}: hreflang trên bản tiếng Việt không khớp noindex`)
            checked++
        }
    }
    assert.ok(checked >= 64 * 3, `quá ít trang ko/zh/ja được kiểm tra: ${checked}`)
    /* Bản dịch nội dung đã được dùng: trang theo tháng, cẩm nang, lễ hội tiếng Nhật được index và hiện chữ tiếng Nhật */
    for (const rel of ['ja/thang/1/index.html', 'ja/cam-nang/index.html', 'ja/le-hoi/index.html', 'ko/cam-ket/index.html']) {
        assert.ok(!isNoindex(rel), `${rel}: đã dịch đủ, phải được index`)
    }
    assert.match(fs.readFileSync(path.join(ROOT, 'ja/thang/1/index.html'), 'utf8'), /北部は寒く乾燥し/)
    /* Trang đã dịch (điểm đến) vẫn đủ 5 ngôn ngữ */
    const dest = fs.readFileSync(path.join(ROOT, 'ko/diem-den/hoi-an/index.html'), 'utf8')
    assert.doesNotMatch(dest, /name="robots"/)
    assert.equal((dest.match(/<link rel="alternate" hreflang=/g) || []).length, 6)
})

test('chi phí theo số ngày: trang tổng + mỗi điểm đến × 3/4/5 ngày, số liệu từ tripCost, có trong sitemap', () => {
    const loadSite = lang => loadBrowserScripts(
        ['assets/js/data/local-images.js', 'assets/js/i18n.js', 'assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/data/itineraries.js', 'assets/js/data/places.js',
            'assets/js/data/routes.js', 'assets/js/data/sights.js', 'assets/js/data/events.js', 'assets/js/data/packing.js', 'assets/js/components.js', 'assets/js/config.js',
            'assets/js/destination-render.js', 'assets/js/seo-render.js'],
        ['tripCost', 'costPairs'], { SITE_ROOT: '', SITE_LANG: lang })
    const vi = loadSite('vi')
    const pairs = vi.costPairs()
    assert.ok(pairs.length >= DESTINATIONS.length * 3 - 3, `quá ít trang chi phí: ${pairs.length}`)
    const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8')
    const hub = fs.readFileSync(path.join(ROOT, 'chi-phi/index.html'), 'utf8')
    for (const [d, n] of pairs) {
        const rel = `chi-phi/${d.id}-${n}-ngay/index.html`
        assert.ok(fs.existsSync(path.join(ROOT, rel)), `thiếu ${rel}`)
        assert.ok(hub.includes(`href="../chi-phi/${d.id}-${n}-ngay/index.html"`), `trang tổng thiếu link ${rel}`)
        for (const prefix of ['', 'en/']) assert.ok(sitemap.includes(`/${prefix}chi-phi/${d.id}-${n}-ngay/</loc>`), `sitemap thiếu ${prefix}${rel}`)
    }
    const html = fs.readFileSync(path.join(ROOT, 'chi-phi/da-lat-3-ngay/index.html'), 'utf8')
    const vnd = n => n.toLocaleString('vi-VN').replace(/,/g, '.') + 'đ'
    for (const tier of ['saving', 'comfort']) assert.ok(html.includes(vnd(vi.tripCost('da-lat', 3, tier).total)), `thiếu tổng mức ${tier}`)
    assert.match(html, /<title>Chi phí du lịch Đà Lạt 3 ngày 2 đêm – Việt Travel<\/title>/)
    assert.match(html, /"@type":"FAQPage"/)
    assert.match(html, /href="\.\.\/\.\.\/duong-di\/ha-noi-da-lat\/index\.html"/, 'link sang trang đường đi')
    assert.match(html, /href="\.\.\/\.\.\/cach-tinh-chi-phi\/index\.html"/)
    assert.match(fs.readFileSync(path.join(ROOT, 'en/chi-phi/da-lat-4-ngay/index.html'), 'utf8'), /<title>Da Lat travel costs: 4 days 3 nights – Việt Travel<\/title>/)
    /* Trang điểm đến dẫn sang trang chi phí từng độ dài tour */
    assert.match(fs.readFileSync(path.join(ROOT, 'diem-den/da-lat/index.html'), 'utf8'), /class="budget__link" href="\.\.\/\.\.\/chi-phi\/da-lat-3-ngay\/index\.html"/)
})

test('gói bản dịch tải về trình duyệt không mang chuỗi chỉ dùng khi build', () => {
    const html = fs.readFileSync(path.join(ROOT, 'ja/diem-den/hue/index.html'), 'utf8')
    const code = [...html.matchAll(/<script defer src="((?:\.\.\/)+assets\/js\/dist\/[^"]+)"/g)]
        .map(m => fs.readFileSync(path.join(ROOT, 'ja/diem-den/hue', m[1]), 'utf8')).join('\n')
    assert.ok(code.includes('TRANSLATION_LOCAL'), 'trang ja phải có gói bản dịch')
    assert.ok(code.includes('"Đi tàu":'), 'vẫn giữ chuỗi trình duyệt dùng (nút Đi tàu ở trang kế hoạch)')
    for (const key of ['Chi phí du lịch {name} {tour}', 'Khoản nào tốn nhiều nhất?', 'Không chạm vào nhũ đá']) {
        assert.ok(!code.includes(key), `chuỗi chỉ dùng khi build vẫn nằm trong gói JS: ${key}`)
    }
})

test('gói JS trang đã build không mang mô tả, mẹo, trải nghiệm của điểm đến (chỉ dùng khi build / trang động)', () => {
    const bundle = rel => {
        const html = fs.readFileSync(path.join(ROOT, rel), 'utf8')
        return [...html.matchAll(/<script defer src="((?:\.\.\/)*assets\/js\/dist\/[^"]+)"/g)]
            .map(m => fs.readFileSync(path.join(ROOT, path.dirname(rel), m[1]), 'utf8')).join('\n')
    }
    const hue = DESTINATIONS.find(d => d.id === 'hue')
    const jaHue = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/i18n/ja.json'), 'utf8')).destinations.hue
    for (const rel of ['diem-den/hue/index.html', 'ja/diem-den/hue/index.html', 'ja/ke-hoach/index.html', 'ja/index.html', 'cam-nang/index.html']) {
        const code = bundle(rel)
        assert.ok(code.includes('const DESTINATIONS') || code.includes('DESTINATIONS='), `${rel}: thiếu dữ liệu điểm đến`)
        for (const text of [hue.description.slice(0, 30), hue.tips[0].slice(0, 30), jaHue.description.slice(0, 15)]) {
            assert.ok(!code.includes(text), `${rel}: gói JS vẫn mang "${text}"`)
        }
        assert.ok(code.includes(hue.foods[0].name), `${rel}: món ăn cần cho lịch theo giờ / tải offline`)
    }
    /* Ô tìm kiếm trang chủ cần điểm nhấn + tên trải nghiệm; trang khác không cần */
    assert.ok(bundle('index.html').includes(`"${hue.highlights[0]}"`))
    assert.ok(!bundle('diem-den/hue/index.html').includes(`"highlights"`))
    /* Trang động destination.html?id= vẫn nạp file dữ liệu đầy đủ */
    assert.match(fs.readFileSync(path.join(ROOT, 'destination.html'), 'utf8'), /<script defer src="assets\/js\/data\/destinations\.js"><\/script>/)
})

test('CO₂ ước tính: hệ số DESNZ 2026, tàu < xe khách < máy bay, đảo ghi rõ chưa tính đoạn tàu biển, phương pháp công khai', () => {
    const app = loadBrowserScripts(
        ['assets/js/data/local-images.js', 'assets/js/i18n.js', 'assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/data/places.js',
            'assets/js/data/routes.js', 'assets/js/components.js'],
        ['transportOptions', 'CO2_FACTORS', 'getDestination', 'distanceKm'], { SITE_ROOT: '', SITE_LANG: 'vi' })
    assert.deepEqual({ ...app.CO2_FACTORS }, { flight: 0.22928, train: 0.03092, road: 0.03948 })
    const { options } = app.transportOptions(app.getDestination('ha-noi'), app.getDestination('hue'))
    const by = mode => options.find(o => o.mode === mode)
    for (const mode of ['flight', 'train', 'road']) assert.ok(by(mode) && by(mode).co2 > 0, `thiếu CO₂ cho ${mode}`)
    assert.ok(by('train').co2 < by('road').co2 && by('road').co2 < by('flight').co2)
    /* Máy bay: khoảng cách đường chim bay × hệ số (hệ số đã gồm 8% bay vòng) */
    const crow = app.distanceKm(app.getDestination('ha-noi'), app.getDestination('hue'))
    assert.ok(Math.abs(by('flight').co2 - crow * 0.22928) < 1e-6)
    const boat = app.transportOptions(app.getDestination('hai-phong') || app.getDestination('ha-noi'), app.getDestination('cat-ba')).options.find(o => o.mode === 'boat')
    assert.ok(boat && boat.co2Partial, 'chặng ra đảo phải đánh dấu chưa tính đoạn tàu biển')
    const method = fs.readFileSync(path.join(ROOT, 'cach-tinh-chi-phi/index.html'), 'utf8')
    assert.match(method, /id="co2"/)
    assert.ok(method.includes('greenhouse-gas-reporting-conversion-factors-2026') && method.includes('0,22928') && method.includes('0,03092') && method.includes('0,03948'))
    const route = fs.readFileSync(path.join(ROOT, 'duong-di/ha-noi-hue/index.html'), 'utf8')
    assert.match(route, /<dt>CO₂e<\/dt><dd>~\d+ kg<\/dd>/)
    assert.match(route, /cach-tinh-chi-phi\/index\.html#co2/)
})

test('thẻ điểm đến gọn: tháng đẹp dạng đoạn (vòng qua năm), giá từ 3 ngày lấy đúng tripCost', () => {
    const app = loadBrowserScripts(
        ['assets/js/data/local-images.js', 'assets/js/i18n.js', 'assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/data/itineraries.js', 'assets/js/data/places.js',
            'assets/js/data/routes.js', 'assets/js/data/sights.js', 'assets/js/components.js'],
        ['monthsRangeText', 'destinationCard', 'getDestination', 'tripCost'], { SITE_ROOT: '', SITE_LANG: 'vi' })
    assert.equal(app.monthsRangeText([4, 5, 6, 7, 8, 9, 10]), 'T4–T10')
    assert.equal(app.monthsRangeText([11, 12, 1, 2, 3]), 'T11–T3')
    assert.equal(app.monthsRangeText([1, 2, 3, 9, 10, 11, 12]), 'T9–T3')
    assert.equal(app.monthsRangeText([2, 3, 9, 10]), 'T2–T3, T9–T10')
    assert.equal(app.monthsRangeText([5]), 'T5')
    assert.equal(app.monthsRangeText([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 'Quanh năm')
    const card = app.destinationCard(app.getDestination('sa-pa'))
    assert.match(card, /class="dest-card__meta"/)
    assert.ok(card.includes('Đẹp nhất: T9–T11'))
    const cost = app.tripCost('sa-pa', 3, 'saving').total.toLocaleString('vi-VN').replace(/,/g, '.')
    assert.ok(card.includes(`Từ ${cost}đ / 3 ngày`), 'giá từ phải bằng chi phí 3 ngày mức tiết kiệm')
    /* Trang chủ đã build: thẻ có giá từ (DEST_COSTS / tripCost cùng công thức) */
    assert.match(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), /class="dest-card__meta"/)
})

test('lễ hội: đổi âm lịch → dương lịch đúng, lần tới, schema Event trên trang lễ hội', () => {
    const app = loadBrowserScripts(
        ['assets/js/data/local-images.js', 'assets/js/i18n.js', 'assets/js/data/destinations.js', 'assets/js/core.js', 'assets/js/data/events.js'],
        ['lunarToSolar', 'eventNextDates', 'EVENTS'], { SITE_ROOT: '', SITE_LANG: 'vi' })
    /* Mốc đối chiếu: Tết, Trung thu, các ngày đã đưa tin (gồm năm 2025 có tháng 6 nhuận) */
    for (const [d, m, y, iso] of [[1, 1, 2024, '2024-02-10'], [1, 1, 2025, '2025-01-29'], [1, 1, 2026, '2026-02-17'], [1, 1, 2027, '2027-02-06'],
        [15, 7, 2025, '2025-09-06'], [15, 8, 2025, '2025-10-06'], [15, 8, 2026, '2026-09-25'], [6, 1, 2026, '2026-02-22'], [17, 2, 2026, '2026-04-04'], [19, 3, 2025, '2025-04-16']]) {
        assert.equal(app.lunarToSolar(d, m, y), iso, `${d}/${m}/${y} âm lịch`)
    }
    const giong = app.EVENTS.find(e => e.id === 'hoi-giong')
    assert.deepEqual({ ...app.eventNextDates(giong, '2026-12-09') }, { start: '2027-02-11', end: '2027-02-13', lunar: true })
    assert.deepEqual({ ...app.eventNextDates(giong, '2026-02-23') }, { start: '2026-02-22', end: '2026-02-24', lunar: true }, 'đang diễn ra vẫn tính là lần này')
    assert.equal(app.eventNextDates(app.EVENTS.find(e => e.id === 'festival-hue'), '2026-12-09'), null, 'không có ngày cụ thể thì không đoán')
    for (const e of app.EVENTS.filter(x => x.lunarDates)) {
        assert.ok(e.lunar, `${e.id}: lunarDates chỉ dùng cho lễ âm lịch`)
        assert.ok(e.lunarDates[0] <= e.lunarDates[1], `${e.id}: ngày âm kết thúc trước bắt đầu`)
    }
    /* Trang lễ hội đã build: có Event với ngày, địa điểm; thẻ hiện ngày dương của lần tới */
    const html = fs.readFileSync(path.join(ROOT, 'le-hoi/index.html'), 'utf8')
    const graph = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
        .flatMap(m => { const j = JSON.parse(m[1]); return j['@graph'] || [j] })
    const events = graph.filter(x => x['@type'] === 'Event')
    assert.ok(events.length >= 10, `chỉ có ${events.length} Event`)
    for (const ev of events) {
        assert.match(ev.startDate, /^\d{4}-\d{2}-\d{2}$/)
        assert.ok(ev.endDate >= ev.startDate, ev.name)
        assert.ok(ev.location, ev.name)
    }
    assert.ok(events.some(ev => ev.name === 'Hội Gióng đền Sóc'))
    assert.match(html, /class="event__next"/)
})

test('bền vững hiện hình: dải Đi xanh trang chủ, mục bền vững trang tour, CO₂ cho bộ lọc Ít CO₂', () => {
    const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')
    /* Trang chủ: số điểm đi tàu được đúng với dữ liệu ga tàu */
    const costs = read('assets/js/data/dest-costs.js')
    const rail = JSON.parse(costs.match(/const DEST_RAIL = (.*)/)[1])
    const home = read('index.html')
    assert.match(home, /id="ben-vung"/)
    assert.ok(home.includes(`${Object.keys(rail).length} điểm đến đi tàu được`))
    assert.match(read('en/index.html'), /destinations reachable by train/)
    /* DEST_CO2: [Hà Nội, TP.HCM]; điểm xuất phát = 0; đảo chỉ có phương án tính một phần → null */
    const co2 = JSON.parse(costs.match(/const DEST_CO2 = (.*)/)[1])
    assert.deepEqual(co2['ha-noi'].slice(0, 1), [0])
    assert.ok(co2['sa-pa'][0] > 0 && co2['sa-pa'][0] < co2['sa-pa'][1], 'Sa Pa gần Hà Nội hơn')
    assert.ok(Object.values(co2).every(v => v.every(x => x === null || Number.isInteger(x))))
    assert.match(home, /id="eco-filters"/)
    assert.match(home, /id="quick-filters"/)
    /* Trang tour: có mục bền vững trong mục lục, ghi cả điểm chưa đạt */
    const tour = read('tour/sa-pa-3-ngay/index.html')
    assert.match(tour, /href="#di-xanh"/)
    assert.match(tour, /Đi tàu tới được điểm đầu \(ga Lào Cai\)/)
    assert.match(tour, /Chưa có chỗ ở có chứng nhận đã xác minh/)
    assert.match(read('tour/phu-quoc-4-dao-1-ngay/index.html'), /Chưa có ga tàu ở Phú Quốc/)
    assert.match(read('tour/index.html'), /class="pkg-card__eco"/)
})

test('tuần 2 bền vững: cờ "không khai thác động vật" khớp lịch trình, nhóm nhỏ chỉ khi có số, trang /ben-vung/', () => {
    const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')
    const { tours } = JSON.parse(read('data/tours.json'))
    const sights = JSON.parse(read('data/sights.json'))
    const root = sights.sights || sights
    /* Từ khóa điểm có động vật bị nuôi nhốt / cưỡi / biểu diễn: tour gắn animalFree = true không được chứa */
    const ANIMAL = /safari|vườn thú|sở thú|thảo cầm|cưỡi|xiếc|cá heo|thủy cung|aquarium|zoo|voi\b|câu cá/i
    for (const tp of tours) {
        if (tp.animalFree !== true) continue
        let dest = tp.dest
        tp.plan.forEach((day, i) => {
            dest = day.dest || dest
            assert.ok(!ANIMAL.test(`${day.title[0]} ${day.text[0]}`), `${tp.id} ngày ${i + 1}: lịch trình có hoạt động động vật`)
            const all = (root[dest] || []).flat()
            for (const name of day.sights) {
                const s = all.find(x => x.name[0] === name)
                assert.ok(!ANIMAL.test(JSON.stringify(s ? [s.name, s.note] : name)), `${tp.id}: "${name}" có động vật`)
            }
        })
    }
    assert.equal(tours.find(x => x.id === 'phu-quoc-nghi-duong-3-ngay').animalFree, false, 'có Vinpearl Safari')
    assert.ok(tours.every(tp => tp.groupMax === undefined), 'tour tự túc: chưa có số khách tối đa từ đơn vị tổ chức')
    /* Trang tour: badge + dòng đạt / chưa đạt */
    assert.match(read('tour/sa-pa-3-ngay/index.html'), /class="pkg-hero__badges"[\s\S]*Không khai thác động vật/)
    assert.match(read('tour/phu-quoc-nghi-duong-3-ngay/index.html'), /Lịch trình có điểm nuôi nhốt động vật/)
    /* Chưa rà soát (VinWonders Nha Trang chưa có nguồn): không ghi gì ở hero lẫn mục bền vững */
    const nt = read('tour/nha-trang-2-ngay/index.html')
    assert.doesNotMatch(nt.match(/<section class="guide-section" id="di-xanh">[\s\S]*?<\/section>/)[0], /động vật/)
    assert.doesNotMatch(nt.match(/<h1[\s\S]*?<\/section>/)[0], /động vật/)
    assert.doesNotMatch(read('tour/index.html'), /Nhóm nhỏ/)
    /* Trang /ben-vung/: số liệu từ dữ liệu, có ở chân trang và dải trang chủ */
    const hub = read('ben-vung/index.html')
    const rail = JSON.parse(read('assets/js/data/dest-costs.js').match(/const DEST_RAIL = (.*)/)[1])
    assert.ok(hub.includes(`${Object.keys(rail).length} điểm đến đi tàu tới được`))
    assert.ok(hub.includes(`${tours.filter(x => x.animalFree === true).length}/${tours.length} tour đã rà lịch trình`))
    assert.match(hub, /id="it-co2"[\s\S]*Từ Hà Nội[\s\S]*Từ TP\. Hồ Chí Minh/)
    assert.match(hub, /Chưa có chỗ ở nào mang chứng nhận/)
    assert.match(read('index.html'), /href="ben-vung\/index.html"/)
    assert.match(read('tieu-chi-badge/index.html'), /Không khai thác động vật[\s\S]*Nhóm nhỏ/)
    assert.match(read('sitemap.xml'), /\/ben-vung\//)
})

test('tuần 3 bền vững: badge cộng đồng / chứng nhận theo chỗ ở còn hiệu lực, bộ lọc chỉ hiện khi đủ 3, đi trái mùa', () => {
    const vm = require('vm')
    const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')
    const src = read('assets/js/components.js')
    const start = src.indexOf('const CERT_SCHEMES')
    const code = src.slice(start, src.indexOf('function destinationCard(', start))
    const cert = (scheme, verifiedAt) => ({ scheme, verifiedAt, proof: 'https://example.org/x', verifiedBy: 'Việt Travel' })
    const PLACES = {
        'sa-pa': { stays: [{ type: 'homestay', name: 'Nhà A', certifications: [cert('cong-dong', '2026-10')] }] },
        'hoi-an': { stays: [{ type: 'hotel', name: 'KS B', certifications: [cert('green-key', '2026-06'), cert('cong-dong', '2025-01')] }] },
        'phu-quoc': { stays: [{ type: 'resort', name: 'Resort C', certifications: [cert('eco', '2026-09')] }] },
    }
    const ctx = { PLACES, LANG: 'vi', t: (s, vars = {}) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k]) }
    vm.createContext(ctx)
    vm.runInContext(`const placesOf = id => PLACES[id] || null; const pickLang = p => (Array.isArray(p) ? p[0] : p);
        ${code}; Object.assign(this, { destGreen, destinationBadges })`, ctx)
    const today = new Date(2026, 11, 3)
    assert.deepEqual({ ...ctx.destGreen('sa-pa', today) }, { certified: '', community: '2027-09', eco: '' })
    assert.deepEqual({ ...ctx.destGreen('hoi-an', today) }, { certified: '2027-05', community: '', eco: '' }, 'đánh giá cộng đồng quá 12 tháng bị bỏ')
    assert.deepEqual({ ...ctx.destGreen('phu-quoc', today) }, { certified: '', community: '', eco: '2027-08' })
    assert.deepEqual({ ...ctx.destGreen('ha-noi', today) }, { certified: '', community: '', eco: '' })
    /* Dữ liệu sinh sẵn (trang không nạp PLACES): tháng đã qua thì coi như hết */
    const ctx2 = { DEST_GREEN: { 'sa-pa': { community: '2026-11' }, 'hoi-an': { certified: '2027-05' }, 'phu-quoc': { eco: '2027-08' } }, LANG: 'vi', t: s => s }
    vm.createContext(ctx2)
    vm.runInContext(`const placesOf = () => null; const pickLang = p => p; ${code}; Object.assign(this, { destGreen })`, ctx2)
    assert.equal(ctx2.destGreen('sa-pa', today).community, '')
    assert.equal(ctx2.destGreen('hoi-an', today).certified, '2027-05')
    assert.equal(ctx2.destGreen('phu-quoc', today).eco, '2027-08')
    /* Badge trên thẻ điểm đến */
    const badges = ctx.destinationBadges({ id: 'sa-pa' }).join('')
    assert.match(badges, /Có lựa chọn cộng đồng/)
    assert.match(ctx.destinationBadges({ id: 'phu-quoc' }).join(''), /eco-badge--self[^>]*>.*Có lựa chọn Eco/)
    /* Hiện chưa có đối tác xác minh: DEST_GREEN rỗng, ô lọc chỉ bật khi ≥ 3 điểm đến */
    assert.match(read('assets/js/data/dest-costs.js'), /const DEST_GREEN = \{/)
    assert.match(read('assets/js/home.js'), /GREEN_FILTER_MIN = 3/)
    assert.match(read('assets/js/home.js'), /DESTINATIONS\.filter\(d => destGreen\(d\.id\)\[key\]\)\.length >= GREEN_FILTER_MIN/)
    assert.match(read('tieu-chi-badge/index.html'), /Có lựa chọn cộng đồng[\s\S]*Chỗ ở có chứng nhận/)
    /* Đi trái mùa: Sa Pa (9 – 11) là đầu mùa tháng 9, cuối mùa tháng 11, không có ở tháng 10; Ninh Bình (5 – 6) quá ngắn */
    const section = m => (read(`thang/${m}/index.html`).match(/<section class="guide-section" id="trai-mua">[\s\S]*?<\/section>/) || [''])[0]
    assert.match(section(9), /Sa Pa<\/strong><\/a> – <em>đầu mùa/)
    assert.match(section(11), /Sa Pa<\/strong><\/a> – <em>cuối mùa/)
    assert.doesNotMatch(section(10), /Sa Pa</)
    assert.doesNotMatch(section(5) + section(6), /Ninh Bình</)
    assert.match(section(11), /Buôn Ma Thuột<\/strong><\/a> – <em>đầu mùa/, 'mùa vòng qua năm (11 – 3)')
    assert.match(section(3), /Buôn Ma Thuột<\/strong><\/a> – <em>cuối mùa/)
    assert.match(read('en/thang/9/index.html'), /Travel off-peak/)
})

test('tuần 4 bền vững: bài Đi tàu & Đi trái mùa từ dữ liệu, hộp Đi có trách nhiệm, bộ đếm tắt khi chưa cấu hình', () => {
    const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')
    const rail = JSON.parse(read('assets/js/data/dest-costs.js').match(/const DEST_RAIL = (.*)/)[1])
    const tau = read('cam-nang/di-tau-khap-viet-nam/index.html')
    const rows = tau.match(/<table class="compare-table">[\s\S]*?<\/table>/)[0].match(/<tr>\s*<th scope="row">/g)
    assert.equal(rows.length, Object.keys(rail).length, 'mỗi điểm có ga một dòng')
    assert.match(tau, /Lào Cai<\/td>/)
    assert.match(tau, /kg CO₂e<\/td>/)
    const traiMua = read('cam-nang/di-trai-mua/index.html')
    assert.equal((traiMua.match(/#trai-mua">Tháng/g) || []).length, 12)
    assert.match(traiMua, /Tháng chín<\/a><\/th>\s*<td>[^<]*<a[^>]*>Sa Pa<\/a>|Tháng 9<\/a><\/th>\s*<td>[\s\S]*?Sa Pa/)
    /* Hộp cuối mọi bài cẩm nang */
    const { guides } = JSON.parse(read('data/guides.json'))
    for (const g of guides) assert.match(read(`cam-nang/${g.slug}/index.html`), /class="responsible-box"[\s\S]*href="ben-vung\/index.html"|class="responsible-box"[\s\S]*ben-vung\/index.html/, g.slug)
    assert.match(read('en/cam-nang/di-tau-khap-viet-nam/index.html'), /Travel responsibly|Đi có trách nhiệm/)
    /* Đo lường: tắt mặc định, chính sách bảo mật chỉ nói khi bật */
    const cfg = read('assets/js/config.js')
    assert.match(cfg, /metricsEndpoint: ''/)
    assert.doesNotMatch(read('chinh-sach-bao-mat/index.html'), /Đếm lượt dùng tính năng xanh/)
    assert.match(read('assets/js/main.js'), /metric\('train-switch'\)/)
})

test('4 việc: khoảng ngày tour lấy từ dữ liệu, schema Event trên trang điểm đến, CSV chi phí, báo cáo minh bạch', () => {
    const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')
    const { tours } = JSON.parse(read('data/tours.json'))
    const days = tours.map(x => x.days)
    assert.match(read('tour/index.html'), new RegExp(`<title>[^<]*${Math.min(...days)} – ${Math.max(...days)} ngày`))
    /* Event chỉ cho lễ hội có ngày ở đúng điểm đến, không gắn lễ hội cả nước */
    const ld = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(m => { const j = JSON.parse(m[1]); return j['@graph'] || [j].flat() })
    const evs = DESTINATIONS.flatMap(d => ld(read(`diem-den/${d.id}/index.html`)).filter(x => x['@type'] === 'Event'))
    assert.ok(evs.length > 0, 'không trang điểm đến nào có Event')
    for (const e of evs) assert.ok(e.startDate && e.location, 'Event thiếu ngày / địa điểm')
    /* CSV: mỗi điểm đến một dòng, số nguyên VND, link tuyệt đối */
    const csv = read('chi-phi/chi-phi-du-lich-viet-nam.csv')
    assert.ok(csv.startsWith('﻿'), 'thiếu BOM cho Excel')
    const lines = csv.trim().split('\r\n')
    assert.equal(lines.length - 1, DESTINATIONS.length)
    assert.equal(lines[0].split(',').length, 3 + site.TOUR_LENGTHS.length * 2 + 1)
    for (const l of lines.slice(1)) assert.match(l, new RegExp(`(,\\d+){${site.TOUR_LENGTHS.length * 2}},${siteRe}diem-den/[a-z-]+/$`), l)
    assert.match(read('chi-phi/index.html'), /href="chi-phi-du-lich-viet-nam.csv" download/)
    assert.match(read('en/chi-phi/chi-phi-du-lich-viet-nam.csv'), /^﻿Destination,/)
    /* Báo cáo minh bạch: số liệu tính từ dữ liệu */
    const mb = read('minh-bach/index.html')
    const free = tours.filter(x => x.animalFree === true).length
    assert.ok(mb.includes(`<strong>${free}/${tours.length}</strong>`), 'số tour không khai thác động vật lệch dữ liệu')
    assert.match(read('cam-ket/index.html'), /href="\.\.\/minh-bach\/index.html"/)
})

test('giới thiệu & hướng dẫn tham quan: đủ 2 thứ tiếng, hiện trên trang điểm đến, giá vé và bản tiếng Anh', () => {
    const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')
    const { sights } = JSON.parse(read('data/sights.json'))
    const withGuide = Object.entries(sights).flatMap(([id, days]) => days.flat().filter(s => s.about || s.guide).map(s => [id, s]))
    assert.ok(withGuide.length > 0)
    for (const [id, s] of withGuide) {
        for (const pair of [s.about, s.duration, ...(s.guide || [])].filter(Boolean)) assert.ok(pair[0] && pair[1], `${id} · ${s.name[0]} thiếu bản dịch`)
        assert.ok(!s.guide || s.guide.length <= 10, `${id} · ${s.name[0]}: quá 10 bước`)
    }
    const [id, s] = withGuide.find(([, x]) => x.about && x.guide)
    const esc = x => x.replace(/&/g, '&amp;').replace(/'/g, '&#39;')
    for (const [page, k] of [[`diem-den/${id}/index.html`, 0], [`diem-den/${id}/gia-ve/index.html`, 0], [`en/diem-den/${id}/index.html`, 1]]) {
        const html = read(page)
        assert.match(html, /<details class="sight__guide">/, page)
        assert.ok(html.includes(s.about[k]) || html.includes(esc(s.about[k])), `${page} thiếu giới thiệu ${s.name[0]}`)
    }
    assert.match(read(`diem-den/${id}/index.html`), /<ol class="sight__steps">(\s*<li>[^<]+<\/li>){2,}/)
})

test('ô tìm kiếm: bộ 50 truy vấn mẫu có kết quả (≥ 95%), đúng mục mong đợi; gõ sai chữ thì gợi ý tên gần đúng', () => {
    const SearchCore = require('../assets/js/search.js')
    const index = SearchCore.prepare(JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/js/data/search-vi.json'), 'utf8')))
    const queries = JSON.parse(fs.readFileSync(path.join(__dirname, 'search-queries.json'), 'utf8'))
    assert.equal(queries.length, 50, 'bộ truy vấn mẫu giữ đúng 50 câu')
    const misses = []
    let answered = 0
    for (const { q, expect, typo } of queries) {
        const results = SearchCore.search(index, q)
        /* Gõ sai: giao diện hiện "Có phải bạn muốn tìm…" (khớp một phần) hoặc "Không thấy? Thử…" (không khớp) */
        const shown = typo ? [...(results.partial || !results.length ? SearchCore.nearest(index, q) : []), ...results.slice(0, 3)] : results.slice(0, 3)
        if (shown.length) answered++
        if (expect && !shown.some(x => x.n.includes(expect))) misses.push(`${q} → ${shown.map(x => x.n).join(' ; ') || '(trống)'}`)
    }
    assert.ok(answered / queries.length >= 0.95, `chỉ ${answered}/${queries.length} truy vấn có kết quả`)
    assert.deepEqual(misses, [])

    assert.equal(SearchCore.editDistance('tarng', 'trang', 2), 1, 'đảo 2 chữ liền nhau tính là 1 lỗi')
    assert.deepEqual(SearchCore.nearest(index, 'xyzabc'), [], 'chuỗi vô nghĩa thì không gợi ý bừa')
    assert.equal(SearchCore.search(index, 'phu qoc').partial, true)
    assert.match(SearchCore.nearest(index, 'phu qoc')[0].n, /Phú Quốc/)
})

test('workflow tự commit bản build: danh sách git add có đủ mọi thư mục trang', () => {
    // Thiếu một thư mục → workflow "Tải ảnh & build trang" dừng ở check-staged, ảnh mới không được commit
    const pageDirs = fs.readdirSync(ROOT, { withFileTypes: true })
        .filter(d => d.isDirectory() && !LANG_PREFIXES.includes(`${d.name}/`) && d.name !== 'admin' && fs.existsSync(path.join(ROOT, d.name, 'index.html')))
        .map(d => d.name)
    for (const wf of ['images.yml', 'admin-build.yml', 'routes.yml', 'photo-approve.yml']) {
        const line = fs.readFileSync(path.join(ROOT, '.github/workflows', wf), 'utf8').split('\n').find(l => /git add -A .*index\.html/.test(l))
        assert.ok(line, `${wf}: không thấy dòng git add danh sách trang`)
        const listed = line.trim().split(/\s+/)
        for (const d of pageDirs) assert.ok(listed.includes(d), `${wf}: thiếu thư mục ${d}/ trong git add`)
    }
})

test('ảnh điểm tham quan: chỉ hiện khi đã có bản tải về, có alt, nằm trong danh sách ảnh cần tải', () => {
    const { collectWikiFiles } = require('../tools/lib')
    const wanted = collectWikiFiles()
    const sights = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/sights.json'), 'utf8')).sights
    const { LOCAL_IMAGES } = loadBrowserScripts(['assets/js/data/local-images.js'], ['LOCAL_IMAGES'])
    let withImage = 0
    for (const [id, days] of Object.entries(sights)) {
        const seen = new Map()
        days.flat().forEach(s => { if (!seen.has(s.name[0])) seen.set(s.name[0], s) })
        const expected = [...seen.values()].filter(s => s.image && LOCAL_IMAGES[s.image]).length
        withImage += [...seen.values()].filter(s => s.image).length
        days.flat().filter(s => s.image).forEach(s => assert.ok(wanted.has(s.image), `${id}: ảnh ${s.image} không có trong collectWikiFiles`))
        const page = path.join(ROOT, `diem-den/${id}/gia-ve/index.html`)
        if (!fs.existsSync(page)) continue
        const html = fs.readFileSync(page, 'utf8')
        assert.equal((html.match(/class="sight sight--photo"/g) || []).length, expected, `${id}/gia-ve: số thẻ có ảnh phải bằng số điểm có ảnh đã tải về`)
        assert.doesNotMatch(html, /class="sight__img"[^>]*alt=""/, `${id}/gia-ve: ảnh điểm thiếu alt`)
    }
    assert.ok(withImage >= 90, `mới có ${withImage} điểm có ảnh`)
})

test('mô tả điểm đến nhiều đoạn: mỗi đoạn là một <p>, mô tả chia sẻ (og) chỉ lấy đoạn đầu, không xuống dòng', () => {
    const dests = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/destinations.json'), 'utf8')).destinations
    for (const d of dests) {
        const paras = d.description.split(/\n\s*\n/)
        assert.ok(d.description.length >= 500, `${d.id}: mô tả mới ${d.description.length} ký tự`)
        for (const lang of ['', 'en/', 'ja/']) {
            const page = path.join(ROOT, `${lang}diem-den/${d.id}/index.html`)
            if (!fs.existsSync(page)) continue
            const html = fs.readFileSync(page, 'utf8')
            assert.equal((html.match(/class="overview__description"/g) || []).length, paras.length, `${lang}${d.id}: số đoạn mô tả`)
            const og = ((html.match(/<meta property="og:description" content="([^"]*)">/) || [])[1] || '')
                .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
            assert.ok(og && !/\n/.test(og) && og.length <= 161, `${lang}${d.id}: og:description phải là một dòng ≤ 160 ký tự`)
        }
    }
})

test('mời gửi ảnh: bài cam-nang/gui-anh liệt kê đủ món còn ảnh minh họa, trang điểm đến có lời mời dưới thư viện ảnh', () => {
    const dests = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/destinations.json'), 'utf8')).destinations
    const html = fs.readFileSync(path.join(ROOT, 'cam-nang/gui-anh/index.html'), 'utf8')
    const dishes = dests.flatMap(d => d.foods.filter(f => f.illustrative).map(f => [d, f]))
    assert.ok(html.includes(`Hiện còn ${dishes.length} món`), 'tóm tắt số món')
    for (const [d, f] of dishes) {
        const url = `https://github.com/TanTan1802/travel/issues/new?${new URLSearchParams({ template: 'gui-anh.yml', title: `[Ảnh món] ${f.name} – ${d.name}`, dest: d.id, caption: f.name })}`
        assert.ok(html.includes(url.replace(/&/g, '&amp;')) || html.includes(url), `${d.id}: thiếu link gửi ảnh món ${f.name}`)
    }
    for (const d of dests) {
        const page = fs.readFileSync(path.join(ROOT, `diem-den/${d.id}/index.html`), 'utf8')
        assert.match(page, /class="gallery__submit[\s\S]*?template=gui-anh\.yml[\s\S]*?cam-nang\/gui-anh\/index\.html/, `${d.id}: thiếu lời mời gửi ảnh`)
    }
})

test('trang quản trị khớp schema: widget cẩm nang, loại dữ liệu có tab bản dịch ko / zh / ja', () => {
    const admin = fs.readFileSync(path.join(ROOT, 'admin/admin.js'), 'utf8')
    const widgets = admin.match(/^const GUIDE_WIDGETS = (\{.*\})$/m)
    assert.ok(widgets, 'admin.js có GUIDE_WIDGETS')
    const keys = Object.keys(Function(`return ${widgets[1]}`)()).filter(Boolean).sort()
    const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/schema/guides.schema.json'), 'utf8'))
    const findEnum = v => (v && typeof v === 'object' ? (v.widget && v.widget.enum) || Object.values(v).map(findEnum).find(Boolean) : null)
    assert.deepEqual(keys, [...findEnum(schema)].sort(), 'mọi widget trong schema đều chọn được trong admin')
    /* Mọi file bản dịch nội dung (trừ pages.json – chữ của mã render) đều sửa được trong admin */
    const ctr = admin.match(/^const CTR_MODES = (\{.*\})$/m)
    const files = Object.values(Function(`return ${ctr[1]}`)()).sort()
    for (const lang of ['ko', 'zh', 'ja']) {
        const have = fs.readdirSync(path.join(ROOT, 'data/i18n', lang)).filter(f => f.endsWith('.json') && f !== 'pages.json').map(f => f.replace(/\.json$/, '')).sort()
        assert.deepEqual(files, have, `data/i18n/${lang}/`)
    }
})
