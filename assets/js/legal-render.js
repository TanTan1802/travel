/*==================== CHÍNH SÁCH BẢO MẬT: chinh-sach-bao-mat/ ====================*/
/*
 * Chỉ dùng khi build (tools/build.js). Nội dung sinh theo cấu hình THẬT của site lúc build: tính năng nào chưa bật
 * (form nhận tin, trợ lý hỏi đáp, bình luận, đo lượt xem) thì không có đoạn tương ứng – trang luôn đúng với site.
 * Chuỗi hai ngôn ngữ [tiếng Việt, English]; ko / zh / ja hiện tiếng Anh.
 */
const PRIVACY_DIR = 'chinh-sach-bao-mat'
const PRIVACY_UPDATED = '2026-11'
const privacyUrl = () => `${SITE_ROOT}${LANG_PREFIX}${PRIVACY_DIR}/index.html`

function privacyTitle() {
    return t('Chính sách bảo mật')
}

/* opts.analytics: build có chèn Cloudflare Web Analytics hay không (WEB_ANALYTICS_TOKEN) */
function privacySections({ analytics }) {
    const cfg = typeof SITE_CONFIG !== 'undefined' ? SITE_CONFIG : {}
    const issues = `https://github.com/${(cfg.giscus && cfg.giscus.repo) || 'TanTan1802/travel'}/issues`
    const P = (vi, en) => [vi, en]
    const sections = [
        [P('Tóm tắt', 'Summary'), [
            P('Việt Travel không có tài khoản người dùng, không dùng cookie quảng cáo, không bán hay chia sẻ dữ liệu của bạn.', 'Viet Travel has no user accounts, uses no advertising cookies and never sells or shares your data.'),
            P('Phần lớn tính năng (yêu thích, kế hoạch chuyến đi, danh sách đồ) chạy ngay trên trình duyệt của bạn và chỉ lưu trên máy bạn.', 'Most features (favourites, trip plans, packing lists) run in your browser and are stored only on your device.'),
        ]],
        [P('Dữ liệu lưu trên máy bạn', 'Data stored on your device'), [
            P('Bộ nhớ của trình duyệt (localStorage) giữ: điểm đến yêu thích, các trang điểm đến / tour đã xem gần đây, kế hoạch chuyến đi, giao diện sáng / tối, món đồ đã đánh dấu chuẩn bị, lịch đã lưu để xem khi không có mạng.', 'Your browser’s storage (localStorage) keeps: favourite destinations, recently viewed destinations / tours, trip plans, light / dark theme, ticked packing items and itineraries saved for offline use.'),
            P('Bộ nhớ đệm (service worker) lưu sẵn một số trang để site mở được khi mất mạng; dự báo thời tiết được nhớ tạm trong phiên.', 'A cache (service worker) keeps some pages so the site works offline; weather forecasts are remembered for the session.'),
            P('Những dữ liệu này không được gửi về máy chủ. Muốn xóa: vào cài đặt trình duyệt → xóa dữ liệu trang web của site này.', 'None of this is sent to a server. To delete it, clear this site’s data in your browser settings.'),
        ]],
        ...(analytics ? [[P('Đo lượt xem', 'Visitor statistics'), [
            P('Site dùng Cloudflare Web Analytics để đếm lượt xem: trang được xem, trang dẫn tới, quốc gia, loại thiết bị và trình duyệt – ở dạng tổng hợp.', 'The site uses Cloudflare Web Analytics to count visits: pages viewed, referring site, country, device and browser type – in aggregate.'),
            P('Công cụ này không dùng cookie, không lưu dấu vân tay trình duyệt và không theo dõi bạn qua các site khác.', 'It sets no cookies, does no browser fingerprinting and does not track you across other sites.'),
        ]]] : []),
        ...(cfg.metricsEndpoint ? [[P('Đếm lượt dùng tính năng xanh', 'Counting use of green features'), [
            P('Khi bạn bấm badge bền vững, dùng bộ lọc đi tàu / ít CO₂ / chỗ ở xanh hoặc đổi chặng sang tàu, trình duyệt gửi đúng tên hành động đó tới máy chủ của Việt Travel để cộng vào số đếm của tháng.', 'When you click a sustainability badge, use the train / low-CO₂ / green-stay filters or switch a leg to the train, your browser sends just the name of that action to Viet Travel’s server, which adds it to the month’s count.'),
            P('Không gửi trang bạn đang xem, không lưu địa chỉ IP, thời điểm hay bất cứ mã nào gắn với bạn – chỉ có con số tổng.', 'The page you are on is not sent, and no IP address, timestamp or identifier is stored – only the totals.'),
        ]]] : []),
        [P('Vị trí của bạn', 'Your location'), [
            P('Nút "Gần tôi" xin quyền vị trí để xếp điểm đến theo khoảng cách. Việc tính toán diễn ra trên máy bạn; vị trí không được gửi đi hay lưu lại. Bạn có thể từ chối mà vẫn dùng site bình thường.', 'The "Near me" button asks for your location to sort destinations by distance. The calculation happens on your device; your location is never sent or stored. You can decline and still use the site.'),
        ]],
        [P('Dịch vụ bên ngoài', 'Third-party services'), [
            P('Khi bạn mở trang có các phần sau, trình duyệt kết nối trực tiếp tới dịch vụ đó (họ thấy địa chỉ IP như với mọi trang web): Open-Meteo (thời tiết – gửi tọa độ của điểm đến, không phải của bạn), OpenStreetMap và cdnjs (bản đồ), Wikimedia Commons (một số ảnh).', 'When a page uses these, your browser connects to the service directly (they see your IP address, as with any website): Open-Meteo (weather – sends the destination’s coordinates, not yours), OpenStreetMap and cdnjs (maps), Wikimedia Commons (some photos).'),
            P('Các nút Booking.com, Airbnb, Klook, Google Maps, Google Calendar, Vexere chỉ mở trang của họ; từ đó áp dụng chính sách của chính họ.', 'Buttons for Booking.com, Airbnb, Klook, Google Maps, Google Calendar and Vexere just open their sites; their own policies apply from there.'),
        ]],
        ...(typeof affiliateActive === 'function' && affiliateActive() ? [[P('Link giới thiệu (affiliate)', 'Affiliate links'), [
            P('Một số link đặt phòng, đặt vé có mã giới thiệu. Khi bạn đặt qua link đó, đối tác biết bạn đến từ Việt Travel (thường qua cookie của chính họ) và Việt Travel có thể nhận hoa hồng; giá bạn trả không đổi.', 'Some booking and ticket links carry a referral code. If you book through one, the partner knows you came from Viet Travel (usually via its own cookie) and Viet Travel may earn a commission; the price you pay is the same.'),
        ]]] : []),
        [P('Thông tin bạn gửi cho chúng tôi', 'Information you send us'), [
            cfg.reportEndpoint
                ? P('Form "Báo sai thông tin" gửi nội dung bạn nhập qua Formspree tới người quản lý site; chỉ dùng để sửa dữ liệu.', 'The "Report an error" form sends what you type via Formspree to the site owner; it is used only to fix the data.')
                : P('"Báo sai thông tin" mở một GitHub Issue đã điền sẵn – nội dung và tài khoản GitHub của bạn sẽ công khai trên GitHub.', '"Report an error" opens a pre-filled GitHub Issue – its content and your GitHub account are public on GitHub.'),
            P('Gửi ảnh cho mục Cộng đồng cũng qua GitHub Issue công khai; ảnh được duyệt mới đăng, đã xóa thông tin vị trí (EXIF / GPS) và ghi tên tác giả như bạn yêu cầu.', 'Community photos are also submitted through a public GitHub Issue; they are published only after review, with location data (EXIF / GPS) removed and credited as you ask.'),
            ...(cfg.newsletterEndpoint ? [P('Email đăng ký nhận tin được lưu qua Formspree, chỉ dùng để gửi thư của Việt Travel; mỗi thư có cách hủy đăng ký.', 'Newsletter emails are stored via Formspree and used only for Viet Travel mail; every message lets you unsubscribe.')] : []),
            ...(cfg.assistantEndpoint ? [P('Câu hỏi gửi cho trợ lý "Hỏi Việt Travel" được chuyển tới Claude API (Anthropic) để soạn câu trả lời; không kèm tên hay tài khoản của bạn – đừng nhập thông tin cá nhân vào câu hỏi.', 'Questions to the "Ask Viet Travel" assistant are sent to the Claude API (Anthropic) to write the answer, without your name or account – please do not put personal details in questions.')] : []),
            ...(typeof giscusEnabled === 'function' && giscusEnabled() ? [P('Bình luận dùng Giscus và được lưu công khai trong GitHub Discussions dưới tài khoản GitHub của bạn.', 'Comments use Giscus and are stored publicly in GitHub Discussions under your GitHub account.')] : []),
        ]],
        [P('Liên hệ, yêu cầu xóa', 'Contact and deletion requests'), [
            P(`Muốn hỏi hoặc yêu cầu xóa nội dung bạn đã gửi, mở một Issue tại ${issues}.`, `For questions or to have something you sent removed, open an Issue at ${issues}.`),
        ]],
    ]
    return sections
}

function privacyPage(opts = {}) {
    const sections = privacySections(opts)
    const link = text => text.replace(/(https:\/\/github\.com\/\S+?\/issues)/, '<a href="$1" target="_blank" rel="noopener">$1</a>')
    return `
        <section class="planner-hero guide-hero">
            <div class="container">
                ${breadcrumbHtml([[t('Trang chủ'), homeUrl()]])}
                <span class="guide-hero__icon"><i class="ri-shield-check-line"></i></span>
                <h1 class="planner-hero__title">${privacyTitle()}</h1>
                <p class="guide-hero__updated">${t('Cập nhật: tháng {date}', { date: `${PRIVACY_UPDATED.slice(5)}/${PRIVACY_UPDATED.slice(0, 4)}` })}</p>
            </div>
        </section>
        <div class="guide container">
            <article class="guide__body">
                ${sections.map(([title, items]) => `
                    <section class="guide-section">
                        <h2 class="guide-section__title">${pickLang(title)}</h2>
                        <ul class="guide-section__list">${items.map(x => `<li>${link(pickLang(x))}</li>`).join('')}</ul>
                    </section>
                `).join('')}
            </article>
        </div>
    `
}

/*==================== TRANG TIN CẬY: ve-chung-toi/, cam-ket/, tieu-chi-badge/, cach-tinh-chi-phi/ ====================*/
/*
 * Chỉ dùng khi build. Nội dung chỉ nêu điều ĐÚNG với site lúc build: số liệu đếm từ dữ liệu, hằng số lấy thẳng từ code
 * tính chi phí / phương tiện (components.js) nên trang tự cập nhật khi công thức đổi. Chuỗi [tiếng Việt, English].
 */
const TRUST_UPDATED = '2026-12'
const TRUST_PAGES = [
    { slug: 'ben-vung', icon: 'ri-plant-line', title: ['Du lịch bền vững cùng Việt Travel', 'Sustainable travel with Viet Travel'],
        description: ['Điểm đến đi tàu được, nơi đến ít phát thải từ Hà Nội và TP. Hồ Chí Minh, tour không khai thác động vật – tất cả tính từ dữ liệu, kèm cách tính.', 'Destinations you can reach by train, low-emission trips from Hanoi and Ho Chi Minh City, tours without animal exploitation – all derived from data, with the method.'] },
    { slug: 've-chung-toi', icon: 'ri-information-line', title: ['Về Việt Travel', 'About Viet Travel'],
        description: ['Việt Travel là gì, dữ liệu lấy từ đâu, cách site kiếm tiền và cách liên hệ.', 'What Viet Travel is, where its data comes from, how the site makes money and how to get in touch.'] },
    { slug: 'cam-ket', icon: 'ri-leaf-line', title: ['Cam kết của Việt Travel', 'Our commitments'],
        description: ['Những điều Việt Travel cam kết: không theo dõi, badge không bán được, link thương mại luôn ghi rõ, ưu tiên cách đi ít phát thải.', 'What Viet Travel commits to: no tracking, badges that cannot be bought, clearly labelled commercial links, lower-emission travel first.'] },
    { slug: 'tieu-chi-badge', icon: 'ri-shield-check-line', title: ['Tiêu chí badge bền vững', 'Sustainability badge criteria'],
        description: ['Ý nghĩa từng badge trên Việt Travel, ai cấp, cách xác minh và khi nào badge bị ẩn.', 'What each badge on Viet Travel means, who issues it, how it is verified and when it is hidden.'] },
    { slug: 'cach-tinh-chi-phi', icon: 'ri-calculator-line', title: ['Cách tính chi phí', 'How costs are estimated'],
        description: ['Công thức Việt Travel dùng để ước tính chi phí lưu trú, ăn uống, vé tham quan, đi lại giữa các điểm đến và lượng CO₂ khi di chuyển.', 'The formulas Viet Travel uses to estimate accommodation, food, tickets, travel between destinations and the CO₂ from getting around.'] },
]
const trustInfo = slug => TRUST_PAGES.find(p => p.slug === slug)
const trustUrl = slug => `${SITE_ROOT}${LANG_PREFIX}${slug}/index.html`
const trustTitle = slug => pickLang(trustInfo(slug).title)
const trustDescription = slug => pickLang(trustInfo(slug).description)

/* 45000 → "45.000đ" (vi) / "45,000 VND" */
const numText = n => (LANG === 'vi' ? String(n).replace('.', ',') : String(n))
const vndText = n => (LANG === 'vi' ? `${n.toLocaleString('vi-VN')}đ` : `${n.toLocaleString('en-US')} VND`)
const issuesUrl = () => {
    const cfg = typeof SITE_CONFIG !== 'undefined' ? SITE_CONFIG : {}
    return `https://github.com/${(cfg.giscus && cfg.giscus.repo) || 'TanTan1802/travel'}/issues`
}
const extLink = (url, text = url) => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`
const pageLink = (slug) => `<a href="${trustUrl(slug)}">${trustTitle(slug)}</a>`

function aboutSections() {
    const P = (vi, en) => [vi, en]
    const counts = {
        dest: DESTINATIONS.length,
        tours: typeof TOUR_PACKAGES !== 'undefined' ? TOUR_PACKAGES.length : 0,
        treks: typeof TREKS !== 'undefined' ? TREKS.length : 0,
        guides: typeof GUIDES !== 'undefined' ? GUIDES.length : 0,
        events: typeof EVENTS !== 'undefined' ? EVENTS.length : 0,
    }
    const fill = s => s.replace(/\{(\w+)\}/g, (_, k) => counts[k])
    return [
        [P('Việt Travel là gì', 'What Viet Travel is'), [
            P(fill('Việt Travel là trang thông tin du lịch Việt Nam miễn phí, độc lập, với định hướng "Du lịch Việt Nam bền vững & có chiều sâu". Site hiện có {dest} điểm đến ở cả ba miền, {tours} tour gợi ý, {treks} cung trekking, {guides} cẩm nang và lịch {events} lễ hội, mùa hoa, mùa lúa.'),
                fill('Viet Travel is a free, independent Vietnam travel guide built around "sustainable, in-depth travel in Vietnam". It currently covers {dest} destinations across the north, centre and south, {tours} suggested tours, {treks} trekking routes, {guides} guides and a calendar of {events} festivals and seasons.')),
            P('Bạn không cần tài khoản: yêu thích, kế hoạch chuyến đi và danh sách đồ đều lưu ngay trên máy bạn.', 'No account needed: favourites, trip plans and packing lists are stored on your own device.'),
        ]],
        [P('Dữ liệu lấy từ đâu', 'Where the data comes from'), [
            P('Ảnh: phần lớn từ Wikimedia Commons theo giấy phép mở (CC BY / CC BY-SA); ảnh minh họa được ghi rõ "Ảnh minh họa".', 'Photos: mostly from Wikimedia Commons under open licences (CC BY / CC BY-SA); illustrative photos are labelled as such.'),
            P('Bản đồ: OpenStreetMap. Quãng đường và thời gian lái xe giữa các điểm: tính bằng OSRM trên dữ liệu đường của OpenStreetMap. Thời tiết: Open-Meteo.', 'Maps: OpenStreetMap. Driving distances and times between destinations: OSRM on OpenStreetMap road data. Weather: Open-Meteo.'),
            P('Giá quán ăn, chỗ ở, vé tham quan là giá tham khảo do Việt Travel tổng hợp; mỗi quán ghi tháng cập nhật. Giá thực tế thay đổi theo mùa, lễ Tết và cuối tuần.', 'Prices for food, accommodation and tickets are indicative figures compiled by Viet Travel; each eatery shows the month it was last updated. Real prices vary with season, holidays and weekends.'),
            P(`Cách ước tính chi phí được công khai tại trang ${pageLink('cach-tinh-chi-phi')}.`, `How costs are estimated is explained on ${pageLink('cach-tinh-chi-phi')}.`),
        ]],
        [P('Việt Travel kiếm tiền thế nào', 'How Viet Travel makes money'), [
            typeof affiliateActive === 'function' && affiliateActive()
                ? P('Một số link đặt phòng, đặt vé có mã giới thiệu: khi bạn đặt qua đó, Việt Travel có thể nhận hoa hồng, giá bạn trả không đổi. Site không có quảng cáo hiển thị.', 'Some booking links carry a referral code: if you book through one, Viet Travel may earn a commission at no extra cost to you. The site shows no display ads.')
                : P('Hiện Việt Travel không có quảng cáo và không nhận hoa hồng từ các trang đặt chỗ.', 'Viet Travel currently shows no ads and earns no commission from booking sites.'),
            P(`Nếu sau này có link giới thiệu, đối tác hay nội dung tài trợ, chúng luôn được ghi rõ – xem ${pageLink('cam-ket')}.`, `Any future referral links, partners or sponsored content will always be labelled – see ${pageLink('cam-ket')}.`),
        ]],
        [P('Liên hệ & báo sai', 'Contact and corrections'), [
            P(`Thấy thông tin sai, giá đã đổi hay muốn góp ý: dùng nút "Báo sai" trên từng trang hoặc mở một Issue tại ${extLink(issuesUrl())}.`, `Spotted an error or an outdated price, or have feedback? Use the "Report" button on any page or open an Issue at ${extLink(issuesUrl())}.`),
            P(`Dữ liệu cá nhân: xem ${extLink(privacyUrl(), privacyTitle())}.`, `Personal data: see ${extLink(privacyUrl(), privacyTitle())}.`),
        ]],
    ]
}

function commitmentSections() {
    const P = (vi, en) => [vi, en]
    return [
        [P('1. Không theo dõi bạn', '1. We do not track you'), [
            P('Không tài khoản, không cookie quảng cáo, không bán hay chia sẻ dữ liệu. Thống kê lượt xem (nếu bật) dùng công cụ không cookie, chỉ ở dạng tổng hợp.', 'No accounts, no advertising cookies, no selling or sharing of data. Visitor statistics (when enabled) use a cookieless tool and are aggregated only.'),
        ]],
        [P('2. Badge không bán được', '2. Badges cannot be bought'), [
            P(`Badge bền vững chỉ dựa trên chứng nhận còn hạn của tổ chức độc lập hoặc tiêu chí công khai tại ${pageLink('tieu-chi-badge')}. Đối tác trả tiền hiển thị (nếu có) không vì thế mà được gắn badge.`, `Sustainability badges rely only on valid certificates from independent bodies or the public criteria on ${pageLink('tieu-chi-badge')}. A partner paying for visibility (if any) does not get a badge because of it.`),
            P('Chứng nhận được xác minh lại ít nhất 12 tháng một lần; quá hạn thì badge tự ẩn.', 'Certificates are re-checked at least every 12 months; expired badges are hidden automatically.'),
        ]],
        [P('3. Link thương mại luôn ghi rõ', '3. Commercial links are always labelled'), [
            P('Link mở trang ngoài có mũi tên ↗. Link có mã giới thiệu được đánh dấu cho công cụ tìm kiếm (rel="sponsored") và kèm dòng ghi chú "có thể nhận hoa hồng". Nội dung tài trợ (nếu có) gắn nhãn "Tài trợ".', 'Links to other sites carry an ↗ arrow. Referral links are marked for search engines (rel="sponsored") and come with a "may earn a commission" note. Sponsored content (if any) is labelled "Sponsored".'),
            P('Không nhận quảng cáo cho hoạt động khai thác động vật (cưỡi voi, show thú nuôi nhốt), sản phẩm từ động vật hoang dã hay tour "tham quan bản làng" thiếu tôn trọng người dân.', 'No advertising for animal exploitation (elephant rides, captive-animal shows), wildlife products or disrespectful "village viewing" tours.'),
        ]],
        [P('4. Ưu tiên cách đi ít phát thải', '4. Lower-emission travel first'), [
            P('Điểm đến có ga tàu hỏa mang badge "Đi tàu được" và có bộ lọc riêng; trang đường đi luôn hiện lựa chọn tàu hỏa khi tuyến có tàu.', 'Destinations with a railway station carry a "By train" badge and have their own filter; route pages always show the train option where there is one.'),
            P(`Con số CO₂ trên trang kế hoạch và trang đường đi chỉ dùng phương pháp và nguồn hệ số phát thải đã công bố tại ${pageLink('cach-tinh-chi-phi')}.`, `CO₂ figures in the planner and on route pages use only the method and emission-factor sources published on ${pageLink('cach-tinh-chi-phi')}.`),
        ]],
        [P('5. Website nhẹ', '5. A lightweight website'), [
            P('Ảnh nén WebP nhiều kích thước, điện thoại chỉ tải bản vừa màn hình; mỗi lần cập nhật site đều được kiểm tra tự động về dung lượng và tốc độ trước khi đưa lên. Trang nhẹ hơn là ít dữ liệu truyền đi hơn, ít điện năng hơn.', 'Photos are compressed WebP in several sizes and phones only download what fits the screen; every update is automatically checked for page weight and speed before release. Lighter pages mean less data transferred and less energy used.'),
        ]],
        [P('6. Thông tin đúng & minh bạch', '6. Accurate, transparent information'), [
            P(`Giá là giá tham khảo, có tháng cập nhật; công thức tính chi phí công khai tại ${pageLink('cach-tinh-chi-phi')}. Thông tin sai được sửa khi có người báo.`, `Prices are indicative and dated; the cost formulas are public on ${pageLink('cach-tinh-chi-phi')}. Errors are fixed when reported.`),
            P('Khi có đối tác, Việt Travel sẽ công bố định kỳ: số đối tác đã xác minh, số badge bị thu hồi và tỉ lệ doanh thu đến từ đối tác có badge.', 'Once there are partners, Viet Travel will publish regularly: how many partners were verified, how many badges were withdrawn and the share of revenue from badged partners.'),
        ]],
    ]
}

/* Mô tả từng loại chứng nhận / badge (khóa trùng CERT_SCHEMES trong components.js) */
const CERT_INFO = {
    'travelife': ['Chương trình chứng nhận bền vững quốc tế cho công ty lữ hành và cơ sở lưu trú. Lữ hành có các bậc Engaged → Partner → Certified; lưu trú đạt chuẩn được chứng nhận Gold và đánh giá lại định kỳ.', 'International sustainability certification for tour operators and accommodation. Tour operators progress Engaged → Partner → Certified; accommodation that meets the standard is certified Gold and re-audited periodically.'],
    'green-key': ['Nhãn sinh thái quốc tế cho cơ sở lưu trú của Foundation for Environmental Education (FEE); tra cứu cơ sở đạt chuẩn trên greenkey.global.', 'International eco-label for accommodation run by the Foundation for Environmental Education (FEE); certified properties are listed on greenkey.global.'],
    'bong-sen-xanh': ['Nhãn Du lịch bền vững Bông Sen Xanh cho cơ sở lưu trú, theo bộ tiêu chí của Bộ Văn hóa, Thể thao và Du lịch (Quyết định 1355/QĐ-BVHTTDL năm 2012), xếp từ 1 đến 5 bông sen.', 'The Green Lotus sustainable tourism label for accommodation, under criteria from Vietnam’s Ministry of Culture, Sports and Tourism (Decision 1355/QĐ-BVHTTDL, 2012), rated 1 to 5 lotuses.'],
    'vita-green': ['Chứng nhận VITA Green của Hiệp hội Du lịch Việt Nam cho điểm đến, cơ sở lưu trú, lữ hành và ăn uống.', 'The VITA Green label from the Vietnam Tourism Association for destinations, accommodation, tour operators and restaurants.'],
    'tinh-da-nang': ['Bộ tiêu chí cơ sở lưu trú du lịch xanh do TP. Đà Nẵng công bố.', 'The green tourist accommodation criteria published by Da Nang city.'],
    'cong-dong': ['Việt Travel đánh giá: cơ sở do người dân địa phương sở hữu hoặc điều hành, phần lớn tiền khách trả ở lại cộng đồng (thuê người địa phương, mua nguyên liệu tại chỗ).', 'Assessed by Viet Travel: owned or run by local people, with most of what guests pay staying in the community (local staff, locally sourced supplies).'],
    'eco': ['Việt Travel đánh giá: có biện pháp cụ thể và bằng chứng về giảm rác thải nhựa, tiết kiệm nước và năng lượng.', 'Assessed by Viet Travel: concrete, evidenced measures to cut plastic waste and save water and energy.'],
}

function badgeCriteriaHtml() {
    const P = (vi, en) => pickLang([vi, en])
    const row = (badge, text) => `<li class="badge-criteria__item"><span>${badge}</span><p>${text}</p></li>`
    const third = Object.entries(CERT_SCHEMES).filter(([, s]) => s.third)
    const self = Object.entries(CERT_SCHEMES).filter(([, s]) => !s.third)
    const badge = ([, s]) => ecoBadge({ icon: s.icon, label: pickLang(s.name), self: !s.third })
    return `
        <section class="guide-section">
            <h2 class="guide-section__title">${P('Hai loại badge', 'Two kinds of badge')}</h2>
            <ul class="guide-section__list">
                <li>${ecoBadge({ icon: 'ri-shield-check-line', label: 'Green Key' })} ${P('Viền đặc: chứng nhận của tổ chức độc lập, Việt Travel đã tra cứu tại nguồn.', 'Solid border: a certificate from an independent body, checked at the source by Viet Travel.')}</li>
                <li>${ecoBadge({ icon: 'ri-community-line', label: P('Cộng đồng', 'Community-run'), self: true })} ${P('Viền nét đứt: Việt Travel tự đánh giá theo tiêu chí bên dưới, hoặc lấy từ dữ liệu.', 'Dashed border: assessed by Viet Travel against the criteria below, or derived from data.')}</li>
            </ul>
        </section>
        <section class="guide-section">
            <h2 class="guide-section__title">${P('Chứng nhận của tổ chức độc lập', 'Independent certifications')}</h2>
            <ul class="badge-criteria">${third.map(e => row(badge(e), pickLang(CERT_INFO[e[0]]))).join('')}</ul>
        </section>
        <section class="guide-section">
            <h2 class="guide-section__title">${P('Badge Việt Travel đánh giá hoặc lấy từ dữ liệu', 'Badges assessed by Viet Travel or derived from data')}</h2>
            <ul class="badge-criteria">
                ${self.map(e => row(badge(e), pickLang(CERT_INFO[e[0]]))).join('')}
                ${row(ecoBadge({ icon: 'ri-train-line', label: t('Đi tàu được'), self: true }), P('Tự động: điểm đến có ga tàu hỏa trên tuyến Thống Nhất hoặc Hà Nội – Lào Cai (với đảo: tàu tới ga gần cảng rồi đi tàu cao tốc).', 'Automatic: the destination has a station on the North–South or Hanoi–Lao Cai railway (for islands: train to the station nearest the port, then a speedboat).'))}
                ${row(ecoBadge({ icon: 'ri-community-line', label: t('Có lựa chọn cộng đồng'), self: true }), P('Điểm đến: có ít nhất một chỗ ở mang đánh giá "Cộng đồng" còn hiệu lực. Tự ẩn khi đánh giá quá 12 tháng.', 'Destinations: at least one stay with a valid "Community-run" assessment. Hidden once the assessment is over 12 months old.'))}
                ${row(ecoBadge({ icon: 'ri-shield-check-line', label: t('Chỗ ở có chứng nhận'), self: true }), P('Điểm đến: có ít nhất một chỗ ở mang chứng nhận của tổ chức độc lập (bảng trên) còn hiệu lực. Viền nét đứt vì đây là badge tổng hợp – bấm vào chỗ ở để xem chứng nhận gốc.', 'Destinations: at least one stay holds a valid certificate from an independent body (table above). Dashed because it is a summary badge – open the stay to see the original certificate.'))}
                ${row(ecoBadge({ icon: 'ri-bear-smile-line', label: t('Không khai thác động vật'), self: true }), P('Tour: Việt Travel đã rà từng ngày trong lịch trình – không vườn thú, không cưỡi voi, ngựa hay xem biểu diễn động vật. Lịch trình có điểm như vậy thì ghi rõ "chưa đạt"; tour chưa rà xong thì không ghi gì.', 'Tours: Viet Travel has checked every day of the itinerary – no zoos, no elephant or horse rides, no animal shows. Itineraries that include one are marked "not met"; tours not yet checked show nothing.'))}
                ${row(ecoBadge({ icon: 'ri-group-line', label: t('Nhóm nhỏ'), self: true }), P(`Tour: đơn vị tổ chức xác nhận tối đa ${SMALL_GROUP_MAX} khách mỗi đoàn. Tour tự túc trên Việt Travel không có badge này.`, `Tours: the operator confirms a maximum of ${SMALL_GROUP_MAX} guests per group. Self-guided itineraries on Viet Travel do not carry this badge.`))}
            </ul>
        </section>
        <section class="guide-section">
            <h2 class="guide-section__title">${P('Quy tắc hiển thị', 'Display rules')}</h2>
            <ul class="guide-section__list">
                <li>${P('Mỗi chứng nhận phải có bằng chứng: link tra cứu trên trang tổ chức cấp hoặc ảnh giấy chứng nhận còn hạn. Bấm vào badge để mở bằng chứng.', 'Every certificate needs proof: a lookup link on the issuer’s site or a photo of a valid certificate. Click a badge to open its proof.')}</li>
                <li>${P('Badge chỉ hiện khi Việt Travel xác minh trong 12 tháng gần nhất và chứng nhận chưa hết hạn; quá hạn thì tự ẩn cho tới khi xác minh lại.', 'A badge only shows if Viet Travel verified it within the last 12 months and the certificate has not expired; otherwise it is hidden until re-verified.')}</li>
                <li>${P('Badge không mua được và không phụ thuộc việc cơ sở có trả tiền hiển thị hay không.', 'Badges cannot be bought and do not depend on whether a business pays for visibility.')}</li>
                <li>${P('Việt Travel ghi tên chứng nhận bằng chữ, không dùng logo của tổ chức cấp khi chưa được phép.', 'Viet Travel names certificates in text and does not use issuers’ logos without permission.')}</li>
                <li>${P(`Cơ sở muốn được xét badge, hoặc bạn thấy badge không còn đúng: mở một Issue tại ${extLink(issuesUrl())} kèm bằng chứng.`, `Businesses wanting to be assessed, or anyone who finds a badge no longer accurate: open an Issue at ${extLink(issuesUrl())} with evidence.`)}</li>
            </ul>
        </section>
    `
}

function costMethodSections() {
    const P = (vi, en) => [vi, en]
    const s = COST_TIERS.saving
    const c = COST_TIERS.comfort
    const rail = transportData().rail.fare
    const road = TRANSPORT_COST.road
    const flight = TRANSPORT_COST.flight
    const km = n => `${vndText(n)}/km`
    return [
        [P('Nguyên tắc chung', 'General principles'), [
            P('Chi phí tính cho một người, theo hai mức: tiết kiệm và thoải mái. Số đêm lưu trú = số ngày − 1. Các khoản được làm tròn tới 10.000đ.', 'Costs are per person at two levels: budget and comfort. Nights = days − 1. Amounts are rounded to the nearest 10,000 VND.'),
            P('Tất cả dựa trên giá tham khảo trong dữ liệu của từng điểm đến (chỗ ở, quán ăn, vé tham quan). Lễ Tết, cuối tuần và mùa cao điểm thường đắt hơn.', 'Everything is based on the indicative prices stored for each destination (accommodation, eateries, tickets). Holidays, Tet, weekends and peak season usually cost more.'),
        ]],
        [P('Chi phí tại một điểm đến (mỗi ngày)', 'Costs at a destination (per day)'), [
            P(`Lưu trú: tiết kiệm = giá thấp nhất trong các khu lưu trú gợi ý, phòng đôi chia 2 người; thoải mái ≈ ${numText(c.stay)} lần mức đó (tương đương khách sạn 3–4 sao).`, `Accommodation: budget = the lowest price among the suggested areas, double room shared by 2; comfort ≈ ${c.stay}× that (roughly a 3–4 star hotel).`),
            P(`Ăn uống: ăn sáng bình dân + 2 bữa theo giá trung bình của các quán trong danh sách, giới hạn ${vndText(150000)}–${vndText(300000)}/ngày; thoải mái ≈ ${numText(c.food)} lần (nhà hàng tầm trung, đặc sản).`, `Food: a simple breakfast + 2 meals at the average price of the listed eateries, capped at ${vndText(150000)}–${vndText(300000)} a day; comfort ≈ ${c.food}× (mid-range restaurants, specialities).`),
            P(`Đi lại tại chỗ: ${vndText(s.transport)}/ngày khi tiết kiệm (thuê xe máy hoặc xe buýt, chia 2 người); ${vndText(c.transport)}/ngày khi thoải mái (Grab, taxi).`, `Local transport: ${vndText(s.transport)} a day on a budget (motorbike rental or bus, shared by 2); ${vndText(c.transport)} a day for comfort (Grab, taxi).`),
            P('Vé tham quan & trải nghiệm: mức trung bình mỗi ngày theo lịch trình gợi ý của điểm đến; mức thoải mái gồm thêm tour, show có hướng dẫn.', 'Tickets and activities: the average daily amount for the destination’s suggested itinerary; comfort adds guided tours and shows.'),
        ]],
        [P('Đi lại giữa các điểm đến', 'Travel between destinations'), [
            P(`Đường bộ: quãng đường và thời gian lái xe thật (OSRM, dữ liệu OpenStreetMap); xe khách tính chậm hơn ô tô riêng 25% vì dừng đón trả. Khi chưa có số liệu đo: đường chim bay × 1,3, tốc độ 45 km/h. Giá ${km(road.saving)} (tiết kiệm) hoặc ${km(road.comfort)} (thoải mái), tối thiểu ${vndText(road.min)}.`, `Road: real driving distance and time (OSRM, OpenStreetMap data); coaches are counted 25% slower than a private car because of stops. Where no measurement exists: straight-line distance × 1.3 at 45 km/h. Price ${km(road.saving)} (budget) or ${km(road.comfort)} (comfort), minimum ${vndText(road.min)}.`),
            P(`Tàu hỏa: theo km lý trình giữa hai ga và tốc độ trung bình đã gồm thời gian dừng đỗ; giá ${km(rail.saving)} (ghế mềm điều hòa) hoặc ${km(rail.comfort)} (giường nằm khoang 4), tối thiểu ${vndText(rail.min)}.`, `Train: by the official distance between stations and an average speed that includes stops; ${km(rail.saving)} (soft seat, air-con) or ${km(rail.comfort)} (4-berth sleeper), minimum ${vndText(rail.min)}.`),
            P(`Máy bay: gợi ý khi đường bộ từ ${FLIGHT_FROM_KM} km trở lên và hai nơi dùng sân bay khác nhau; vé một chiều phổ thông ước ${vndText(flight.saving)} (tiết kiệm) hoặc ${vndText(flight.comfort)} (thoải mái). Thời gian bay chưa gồm thời gian ra sân bay.`, `Flights: suggested when the road distance is ${FLIGHT_FROM_KM} km or more and the two places use different airports; a one-way economy ticket is estimated at ${vndText(flight.saving)} (budget) or ${vndText(flight.comfort)} (comfort). Flight time excludes getting to the airport.`),
            P('Ra đảo: đường bộ tới cảng gần nhất rồi tàu cao tốc theo giá vé của từng cảng. Đi xa tới đảo không có sân bay (Cát Bà, Cô Tô, Lý Sơn, Nam Du, Phú Quý): bay tới sân bay gần đảo, đi xe ra cảng rồi lên tàu. Giữa hai đảo: tàu – xe – tàu.', 'Islands: road to the nearest port, then a speedboat at that port’s fare. For long trips to islands without an airport (Cat Ba, Co To, Ly Son, Nam Du, Phu Quy): fly to the nearest airport, drive to the port and take the boat. Between two islands: boat – road – boat.'),
        ]],
        [P('Phát thải CO₂ ước tính', 'Estimated CO₂ emissions'), [
            P(`Trang kế hoạch và trang đường đi ghi lượng khí nhà kính ước tính <strong>cho mỗi người</strong> khi di chuyển giữa các điểm đến, tính bằng kg CO₂e (CO₂ tương đương), theo công thức: quãng đường × hệ số của phương tiện.`, `The planner and route pages show the estimated greenhouse gas emissions <strong>per person</strong> for travel between destinations, in kg CO₂e (CO₂ equivalent): distance × the factor for that mode.`),
            P(`Nguồn hệ số: bộ hệ số phát thải năm 2026 của Chính phủ Anh (Bộ An ninh Năng lượng & Net Zero – DESNZ), ${extLink(CO2_SOURCE_URL, 'Greenhouse gas reporting: conversion factors 2026')}, bản cập nhật 10/7/2026. Việt Nam chưa công bố bộ hệ số tương tự cho từng phương tiện chở khách, nên Việt Travel dùng bộ hệ số công khai, cập nhật hằng năm này.`, `Factor source: the UK Government's 2026 emission factors (Department for Energy Security and Net Zero – DESNZ), ${extLink(CO2_SOURCE_URL, 'Greenhouse gas reporting: conversion factors 2026')}, updated 10 July 2026. Vietnam has not published an equivalent per-mode set for passenger transport, so Viet Travel uses this public, annually updated set.`),
            P(`Máy bay: ${numText(CO2_FACTORS.flight)} kg CO₂e/người/km (chuyến bay nội địa, hành khách trung bình, có tính hiệu ứng phi CO₂ ở độ cao – "with RF"), nhân với khoảng cách đường chim bay giữa hai nơi. Hệ số này đã gồm 8% quãng đường bay vòng, chờ hạ cánh.`, `Flights: ${CO2_FACTORS.flight} kg CO₂e per passenger-km (domestic flight, average passenger, including non-CO₂ effects at altitude – "with RF"), multiplied by the straight-line distance. The factor already includes an 8% uplift for indirect routing and holding.`),
            P(`Tàu hỏa: ${numText(CO2_FACTORS.train)} kg CO₂e/người/km (tàu quốc gia), nhân với km lý trình giữa hai ga.`, `Train: ${CO2_FACTORS.train} kg CO₂e per passenger-km (national rail), multiplied by the official distance between stations.`),
            P(`Đường bộ: ${numText(CO2_FACTORS.road)} kg CO₂e/người/km (xe khách), nhân với quãng đường lái xe. Đi ô tô riêng phát thải cao hơn nhiều: hệ số ô tô trung bình là 0,16591 kg CO₂e cho mỗi km xe chạy, chia cho số người đi cùng xe.`, `Road: ${CO2_FACTORS.road} kg CO₂e per passenger-km (coach), multiplied by the driving distance. A private car emits far more: the average-car factor is 0.16591 kg CO₂e per vehicle-km, divided by the number of people in the car.`),
            P('Tàu cao tốc ra đảo: bộ hệ số chỉ có số cho phà lớn chở khách và ô tô ở Anh, không phù hợp với tàu cao tốc nhỏ ở Việt Nam. Vì vậy Việt Travel chưa tính đoạn đường biển và ghi rõ "+ đoạn tàu biển" ở những chặng này.', 'Speedboats to islands: the factor set only covers large UK car-and-passenger ferries, which do not match the small fast boats used in Vietnam. Viet Travel therefore leaves the sea crossing out and marks these legs "+ boat section".'),
            P('Giới hạn: đây là hệ số trung bình của Anh, đội máy bay, tàu và xe ở Việt Nam có thể phát thải khác. Con số dùng để so sánh các cách đi với nhau, không phải số đo chính xác cho chuyến đi của bạn. Chưa tính đi lại tại chỗ, lưu trú và ăn uống.', 'Limitations: these are UK averages, and aircraft, trains and vehicles in Vietnam may emit differently. Use the figures to compare ways of travelling, not as a precise measurement of your trip. Local transport, accommodation and food are not included.'),
        ], 'co2'],
        [P('Chưa tính', 'Not included'), [
            P('Vé tới điểm xuất phát đầu tiên (trừ khi bạn chọn nơi xuất phát trong trang kế hoạch), mua sắm, quà, bảo hiểm du lịch, tiền tip và các chi phí phát sinh.', 'Getting to your first stop (unless you set a starting point in the planner), shopping, souvenirs, travel insurance, tips and other extras.'),
            P(`Thấy giá đã thay đổi? Báo cho Việt Travel tại ${extLink(issuesUrl())}.`, `Seen a price change? Tell Viet Travel at ${extLink(issuesUrl())}.`),
        ]],
    ]
}

/* Khung chung cho trang tin cậy: tiêu đề + các mục [tiêu đề, [đoạn]] hoặc HTML dựng sẵn */
function trustPage(slug) {
    const info = trustInfo(slug)
    const sections = { 've-chung-toi': aboutSections, 'cam-ket': commitmentSections, 'cach-tinh-chi-phi': costMethodSections }[slug]
    const body = slug === 'ben-vung' ? sustainabilityHubHtml() : sections
        ? sections().map(([title, items, id]) => `
            <section class="guide-section"${id ? ` id="${id}"` : ''}>
                <h2 class="guide-section__title">${pickLang(title)}</h2>
                <ul class="guide-section__list">${items.map(x => `<li>${pickLang(x)}</li>`).join('')}</ul>
            </section>`).join('')
        : badgeCriteriaHtml()
    const others = TRUST_PAGES.filter(p => p.slug !== slug)
    return `
        <section class="planner-hero guide-hero">
            <div class="container">
                ${breadcrumbHtml([[t('Trang chủ'), homeUrl()]])}
                <span class="guide-hero__icon"><i class="${info.icon}"></i></span>
                <h1 class="planner-hero__title">${trustTitle(slug)}</h1>
                <p class="planner-hero__text">${trustDescription(slug)}</p>
                <p class="guide-hero__updated">${t('Cập nhật: tháng {date}', { date: `${TRUST_UPDATED.slice(5)}/${TRUST_UPDATED.slice(0, 4)}` })}</p>
            </div>
        </section>
        <div class="guide container">
            <article class="guide__body">
                ${body}
                <nav class="trust-links" aria-label="${t('Xem thêm')}">
                    ${others.map(p => `<a href="${trustUrl(p.slug)}" class="book-link"><i class="${p.icon}"></i> ${pickLang(p.title)}</a>`).join('')}
                </nav>
            </article>
        </div>
    `
}

/*
 * Trang /ben-vung/: gom phần bền vững đã có – mọi con số lấy từ dữ liệu lúc build (ga tàu, CO₂ theo hệ số đã công bố,
 * cờ đã rà soát trên tour), không thêm khẳng định nào chưa có nguồn.
 */
const ECO_HUBS = ['ha-noi', 'sai-gon']
const ECO_LOW_PER_HUB = 6
function sustainabilityHubHtml() {
    const P = (vi, en) => pickLang([vi, en])
    const destLink = d => `<a href="${destinationUrl(d.id)}">${d.name}</a>`
    const rail = DESTINATIONS.filter(d => railStationOf(d.id))
    const railGroups = Object.keys(REGIONS).map(r => [r, rail.filter(d => d.region === r)]).filter(([, list]) => list.length)
    const lowFrom = hubId => DESTINATIONS.filter(d => !ECO_HUBS.includes(d.id))
        .map(d => [d, minCo2From(hubId, d.id)])
        .filter(([, kg]) => kg)
        .sort((a, b) => a[1] - b[1])
        .slice(0, ECO_LOW_PER_HUB)
    const tours = tourList()
    const railTours = tours.filter(tp => railStationOf(tourStops(tp)[0].id))
    const animalTours = tours.filter(tp => tp.animalFree === true)
    const tourLinks = list => `<ul class="eco-hub__tours">${list.map(tp => `<li><a href="${tourUrl(tp.id)}">${pickLang(tp.name)}</a> <small>${tourDaysText(tp)}</small></li>`).join('')}</ul>`
    return `
        <section class="guide-section">
            <h2 class="guide-section__title">${P('Việt Travel làm gì', 'What Viet Travel does')}</h2>
            <ul class="guide-section__list">
                <li>${P('Ghi lượng CO₂ ước tính cho mỗi chặng đi lại trong trang kế hoạch, trang đường đi và trang tour, để bạn so sánh máy bay, tàu hỏa và xe khách.', 'Shows the estimated CO₂ for every leg in the planner, route pages and tours, so you can compare flying, train and coach.')}</li>
                <li>${P('Đánh dấu điểm đến có ga tàu và cho lọc nhanh ở trang chủ.', 'Marks destinations with a railway station and lets you filter them on the home page.')}</li>
                <li>${P('Chỉ gắn badge khi có tiêu chí công khai và bằng chứng; badge không bán được, chứng nhận hết hạn tự ẩn.', 'Only shows a badge when there are public criteria and evidence; badges cannot be bought and expired certificates hide themselves.')}</li>
                <li>${P('Ghi rõ điểm chưa đạt (chặng bay, chưa có chỗ ở có chứng nhận) thay vì chỉ nói điều tốt.', 'States what is not met (flights, no certified stays yet) instead of only the good parts.')}</li>
            </ul>
        </section>
        <section class="guide-section" id="di-tau">
            <h2 class="guide-section__title">${P(`${rail.length} điểm đến đi tàu tới được`, `${rail.length} destinations reachable by train`)}</h2>
            <p>${P(`Mỗi km đi tàu thải khoảng ${numText(CO2_FACTORS.train)} kg CO₂e/người, máy bay khoảng ${numText(CO2_FACTORS.flight)} kg – gấp khoảng ${Math.round(CO2_FACTORS.flight / CO2_FACTORS.train)} lần.`, `Each km by train emits about ${CO2_FACTORS.train} kg CO₂e per person, a flight about ${CO2_FACTORS.flight} kg – roughly ${Math.round(CO2_FACTORS.flight / CO2_FACTORS.train)} times more.`)}</p>
            ${railGroups.map(([r, list]) => `
                <h3 class="eco-hub__region">${REGIONS[r]}</h3>
                <ul class="eco-hub__rail">${list.map(d => `<li>${destLink(d)} <small>${t('ga {station}', { station: railStationOf(d.id) })}</small></li>`).join('')}</ul>`).join('')}
            <p><a href="${homeUrl('?rail=1#place')}"><i class="ri-train-line"></i> ${P('Lọc điểm đi tàu được ở trang chủ', 'Filter train-reachable destinations on the home page')}</a></p>
        </section>
        <section class="guide-section" id="it-co2">
            <h2 class="guide-section__title">${P('Gần mà ít phát thải', 'Close by, low emissions')}</h2>
            <p>${P('Những nơi có cách đi phát thải ít nhất (mỗi người, một chiều, tính cả chặng đường bộ và tàu hỏa):', 'Places with the lowest-emission way to get there (per person, one way, road and rail included):')}</p>
            <div class="eco-hub__cols">
                ${ECO_HUBS.map(id => `
                    <div>
                        <h3 class="eco-hub__region">${P('Từ', 'From')} ${getDestination(id).name}</h3>
                        <ol class="eco-hub__low">${lowFrom(id).map(([d, kg]) => `<li>${destLink(d)} <small>${co2Text(kg)}</small></li>`).join('')}</ol>
                    </div>`).join('')}
            </div>
        </section>
        <section class="guide-section" id="tour-xanh">
            <h2 class="guide-section__title">${P('Tour', 'Tours')}</h2>
            <h3 class="eco-hub__region">${ecoBadge({ icon: 'ri-train-line', label: t('Đi tàu được'), self: true })} ${P(`${railTours.length}/${tours.length} tour bắt đầu ở nơi có ga tàu`, `${railTours.length}/${tours.length} tours start where there is a station`)}</h3>
            ${tourLinks(railTours)}
            <h3 class="eco-hub__region">${ecoBadge({ icon: 'ri-bear-smile-line', label: t('Không khai thác động vật'), self: true })} ${P(`${animalTours.length}/${tours.length} tour đã rà lịch trình`, `${animalTours.length}/${tours.length} tours with a checked itinerary`)}</h3>
            ${tourLinks(animalTours)}
            <p>${P('Mỗi trang tour có mục "Tour này bền vững ở đâu?" ghi từng tiêu chí đạt và chưa đạt.', 'Each tour page has a "How sustainable is this tour?" section listing what is and is not met.')}</p>
        </section>
        <section class="guide-section" id="chua-co">
            <h2 class="guide-section__title">${P('Điều chưa có', 'Not there yet')}</h2>
            <ul class="guide-section__list">
                <li>${P('Chưa có chỗ ở nào mang chứng nhận bền vững đã được Việt Travel xác minh. Việt Travel đang liên hệ các cơ sở và chỉ gắn badge khi có bằng chứng.', 'No accommodation yet carries a sustainability certificate verified by Viet Travel. We are contacting businesses and only add badges with evidence.')}</li>
                <li>${P('Các tour trên Việt Travel là lịch trình tự túc, chưa có đơn vị tổ chức nên chưa có badge Nhóm nhỏ.', 'Tours on Viet Travel are self-guided itineraries without an operator, so none carries the Small group badge yet.')}</li>
                <li>${P('Lượng CO₂ chưa gồm đoạn tàu cao tốc ra đảo, đi lại tại chỗ, lưu trú và ăn uống.', 'CO₂ figures exclude speedboat crossings, local transport, accommodation and food.')}</li>
            </ul>
            <p><a href="${reportUrl({ item: P('Gợi ý đối tác bền vững', 'Suggest a sustainable partner'), page: trustUrl('ben-vung') })}" target="_blank" rel="noopener" class="book-link"><i class="ri-hand-heart-line"></i> ${P('Gợi ý chỗ ở, đơn vị tour bền vững', 'Suggest a sustainable stay or tour operator')}</a></p>
        </section>
        <section class="guide-section">
            <h2 class="guide-section__title">${P('Cách tính & tiêu chí', 'Method & criteria')}</h2>
            <ul class="guide-section__list">
                <li><a href="${trustUrl('cach-tinh-chi-phi')}#co2">${t('Cách tính CO₂')}</a> – ${P('nguồn hệ số, công thức và giới hạn.', 'factor source, formula and limits.')}</li>
                <li><a href="${trustUrl('tieu-chi-badge')}">${t('Tiêu chí badge')}</a> – ${P('ai cấp, cách xác minh, khi nào badge bị ẩn.', 'who issues them, how they are verified, when they are hidden.')}</li>
                <li><a href="${trustUrl('cam-ket')}">${t('Cam kết của Việt Travel')}</a></li>
            </ul>
        </section>
    `
}

/* Trang chủ: dải "Đi xanh cùng Việt Travel" – 3 ô dẫn tới lọc đi tàu, CO₂ trong kế hoạch, tiêu chí badge (số liệu lấy từ dữ liệu) */
function homeEcoSection() {
    const railCount = DESTINATIONS.filter(d => railStationOf(d.id)).length
    const ratio = Math.round(CO2_FACTORS.flight / CO2_FACTORS.train)
    const tiles = [
        { icon: 'ri-train-line', href: `${homeUrl('?rail=1#place')}`, attrs: ' data-rail-on',
            title: t('{n} điểm đến đi tàu được', { n: railCount }),
            text: t('Tàu hỏa thải CO₂ ít hơn máy bay khoảng {x} lần trên mỗi km. Lọc nhanh các điểm có ga tàu.', { x: ratio }),
            cta: t('Xem điểm đi tàu được') },
        { icon: 'ri-leaf-line', href: plannerUrl(),
            title: t('CO₂ cho từng chặng'),
            text: t('Lên kế hoạch là thấy lượng CO₂ ước tính của mỗi chặng, đổi sang tàu chỉ với một chạm.'),
            cta: t('Lên kế hoạch') },
        { icon: 'ri-shield-check-line', href: trustUrl('tieu-chi-badge'),
            title: t('Badge minh bạch'),
            text: t('Badge chỉ gắn khi có tiêu chí công khai và bằng chứng; chứng nhận hết hạn sẽ tự ẩn. Badge không bán được.'),
            cta: t('Xem tiêu chí') },
    ]
    return `
        <section class="eco-home section" id="ben-vung" aria-labelledby="eco-home-title">
            <span class="section__subtitle">${t('Bền vững & có chiều sâu')}</span>
            <h2 class="section__title" id="eco-home-title">${t('Đi xanh cùng Việt Travel')}</h2>
            <div class="eco-home__grid container">
                ${tiles.map(x => `
                    <a class="eco-home__tile" href="${x.href}"${x.attrs || ''}>
                        <span class="eco-home__icon"><i class="${x.icon}"></i></span>
                        <strong class="eco-home__title">${x.title}</strong>
                        <span class="eco-home__text">${x.text}</span>
                        <span class="eco-home__cta">${x.cta} <i class="ri-arrow-right-line"></i></span>
                    </a>`).join('')}
            </div>
            <p class="eco-home__more container"><a href="${trustUrl('ben-vung')}"><i class="ri-plant-line"></i> ${t('Tất cả về du lịch bền vững')}</a> · <a href="${trustUrl('cam-ket')}">${t('Cam kết của Việt Travel')}</a> · <a href="${trustUrl('cach-tinh-chi-phi')}#co2">${t('Cách tính CO₂')}</a></p>
        </section>
    `
}
