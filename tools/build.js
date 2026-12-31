/*
 * Sinh trang tĩnh cho cả hai ngôn ngữ + sitemap.   Chạy:  npm run build
 *
 * Tiếng Việt (gốc site):
 *   - diem-den/<id>/index.html – trang điểm đến render sẵn (SEO + Open Graph).
 *   - index.html – chèn sẵn danh sách thẻ điểm đến.
 * Tiếng Anh (thư mục en/), Hàn (ko/), Trung giản thể (zh/), Nhật (ja/):
 *   - <lang>/index.html, <lang>/diem-den/<id>/index.html, ... – dịch từ assets/js/data/en.js;
 *     ko/zh/ja phủ thêm bản dịch riêng assets/js/data/i18n/<lang>.js (sinh từ data/i18n/<lang>.json),
 *     chuỗi chưa dịch hiện tiếng Anh.
 * Kèm sitemap.xml, robots.txt và cập nhật phiên bản service worker.
 *
 * Mẫu giao diện là home.html (→ index.html), destination.html, planner.html, guide.html – sửa ở đó rồi chạy lại build.
 * Script của mỗi trang được gộp + nén bằng esbuild thành assets/js/dist/<hash>.js (xem bundleScripts).
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const esbuild = require('esbuild')
const { ROOT, SITE_URL, SITE_VERIFICATION, WEB_ANALYTICS_TOKEN, loadBrowserScripts } = require('./lib')
const { DEFAULT_THEME, logoSvg, pickText, sloganHtml, countdownDates } = require('./theme')

const PAGE_DIR = 'diem-den'
const PLANNER_DIR = 'ke-hoach'
const GUIDE_DIR = 'cam-nang'
const PRICES_DIR = 'gia-ve'
const MONTH_DIR = 'thang'
const THEME_DIR = 'chu-de'
const ROUTE_DIR = 'duong-di'
const COST_DIR = 'chi-phi'
const FESTIVAL_DIR = 'le-hoi'

/* code: mã trong SITE_LANG / thư mục; html: thuộc tính lang + hreflang; label: tên trong menu ngôn ngữ */
const LANGS = {
    vi: { prefix: '', html: 'vi', locale: 'vi_VN', label: 'Tiếng Việt' },
    en: { prefix: 'en/', html: 'en', locale: 'en_US', label: 'English' },
    ko: { prefix: 'ko/', html: 'ko', locale: 'ko_KR', label: '한국어' },
    zh: { prefix: 'zh/', html: 'zh-Hans', locale: 'zh_CN', label: '中文（简体）' },
    ja: { prefix: 'ja/', html: 'ja', locale: 'ja_JP', label: '日本語' },
}
/*
 * Các mục này lấy chữ từ cặp [vi, en] trong dữ liệu (tour, trekking, cẩm nang, lễ hội, trang giới thiệu…). Bản ko / zh / ja
 * dịch qua data/i18n/<lang>/*.json (CONTENT_LOCAL, khóa là chuỗi tiếng Việt). Trước khi ghi trang, build dựng thử từng trang
 * của các mục này (probeTranslations): trang nào còn chuỗi phải hiện tiếng Anh thì gắn noindex, bỏ khỏi sitemap và hreflang
 * để công cụ tìm kiếm không coi là trang trùng lặp mỏng. Thêm tour / bài mới mà chưa dịch thì chỉ trang đó bị ẩn.
 * Xem chuỗi còn thiếu: node tools/build.js --missing
 */
const PARTIAL_LANGS = ['ko', 'zh', 'ja']
const UNTRANSLATED_DIRS = ['cam-nang', 'le-hoi', 'thang', 'tour', 'trekking', 'chinh-sach-bao-mat', 've-chung-toi', 'cam-ket', 'tieu-chi-badge', 'cach-tinh-chi-phi', 'ben-vung', 'minh-bach']
const CONTENT_DIR = 'data/i18n'
/* Bản dịch nội dung của một ngôn ngữ: gộp mọi file data/i18n/<lang>/*.json thành { 'chuỗi tiếng Việt': 'bản dịch' } */
function loadContentTranslations(lang) {
    const dir = path.join(ROOT, CONTENT_DIR, lang)
    if (!fs.existsSync(dir)) return {}
    return Object.assign({}, ...fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()
        .map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))))
}
/* null = chưa dựng thử (coi mọi trang của các mục trên là chưa dịch); sau probeTranslations: tập trang còn thiếu bản dịch */
let untranslatedPages = null
const isUntranslated = rel => {
    const [lang, dir] = rel.split('/')
    if (!PARTIAL_LANGS.includes(lang) || !UNTRANSLATED_DIRS.includes(dir)) return false
    return untranslatedPages ? untranslatedPages.has(rel) : true
}
const robotsMeta = rel => (isUntranslated(rel) ? `
        <meta name="robots" content="noindex, follow">` : '')

/* Script dịch nạp trước local-images.js: tiếng Anh làm nền, ko/zh/ja phủ thêm bản dịch riêng */
const translationScripts = lang => (lang === 'vi' ? [] : lang === 'en' ? ['assets/js/data/en.js'] : ['assets/js/data/en.js', `assets/js/data/i18n/${lang}.js`])

const SCRIPTS = [
    'assets/js/data/local-images.js',
    'assets/js/i18n.js',
    'assets/js/data/destinations.js',
    'assets/js/core.js',
    'assets/js/data/itineraries.js',
    'assets/js/data/places.js',
    'assets/js/data/routes.js',
    'assets/js/data/sights.js',
    'assets/js/data/events.js',
    'assets/js/data/community-photos.js',
    'assets/js/data/packing.js',
    'assets/js/data/guides.js',
    'assets/js/components.js',
    'assets/js/trip-export.js',
    'assets/js/config.js',
    'assets/js/destination-render.js',
    'assets/js/guide-render.js',
    'assets/js/seo-render.js',
    'assets/js/data/treks.js',
    'assets/js/trek-render.js',
    'assets/js/data/tours.js',
    'assets/js/tour-render.js',
    'assets/js/data/trust.js',
    'assets/js/legal-render.js',
    'assets/js/compare-render.js',
]
const EXPORTS = ['costPairs', 'costPage', 'costTitle', 'costDescription', 'costFaq', 'costHubPage', 'costHubTitle', 'RESPONSIBLE_TIPS', 'PLACES', 'SIGHTS', 'STAY_TYPES', 'TRANSPORT', 'ITINERARIES', 'TOUR_LENGTHS', 'COMMUNITY_PHOTOS', 'DESTINATIONS', 'REGIONS', 'CATEGORIES', 'LOCAL_IMAGES', 'WIKI_BASE', 'TRANSLATION_EN',
    'renderDestinationPage', 'destinationCard', 'wikiImg', 'wikiSrcset', 'imageSizes',
    'TRANSLATION_LOCAL', 'GUIDES', 'GUIDE_UPDATED', 'guidesIndexPage', 'guideArticlePage', 'homeGuidesSection', 'pickLang',
    'pricesPage', 'pricesJsonLd', 'destinationSights', 'monthPage', 'monthTitle', 'monthDestinations', 'MONTH_NOTES',
    'themeList', 'themePage', 'themeTitle', 'THEME_INTROS', 'exploreHubHtml', 't', 'monthLabel',
    'festivalPage', 'festivalTitle', 'festivalGroups', 'festivalEventsLd', 'destinationSeoTitle', 'destinationSeoDescription',
    'routePairs', 'routePage', 'routeTitle', 'routeDescription', 'routeFaq', 'EVENTS', 'EVENT_TYPES',
    'TREKS', 'trekHubPage', 'trekHubTitle', 'trekPage', 'trekTitle', 'trekDescription', 'trekFaq', 'getDestination',
    'TOUR_PACKAGES', 'tourStops', 'tourHubPage', 'tourHubTitle', 'tourPage', 'tourTitle', 'tourDescription', 'tourJsonLd', 'homeToursSection', 'tourStopNames', 'tourDaysText', 'tourCost', 'priceRange', 'TREK_LEVELS', 'TOUR_STYLES', 'privacyPage', 'privacyTitle', 'TRUST_PAGES', 'trustPage', 'homeEcoSection', 'trustTitle', 'trustDescription', 'comparePage', 'compareTitle', 'tripCost', 'minCo2From', 'destGreen', 'railStationOf', 'tourGreenKeys', 'tourDayRange', 'costCsv', 'COST_CSV']

const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const write = (rel, content) => {
    fs.mkdirSync(path.dirname(path.join(ROOT, rel)), { recursive: true })
    fs.writeFileSync(path.join(ROOT, rel), content)
}

const escapeHtml = text => String(text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/*==================== GIAO DIỆN & MÙA (data/site.json – đã kiểm tra bởi build-data.js) ====================*/
const SITE_CONFIG = JSON.parse(read('data/site.json'))
const DARK_THEME_SCRIPT = `<script>try{if(localStorage.getItem('selected-theme')==='dark')document.body.classList.add('dark-theme')}catch(e){}</script>`
const inlineJson = value => JSON.stringify(value).replace(/</g, '\\u003c')

/*
 * Chạy ngay đầu <body> mọi trang (trước khi vẽ): chọn mùa theo ngày giờ Việt Nam (UTC+7 – khách ở nước ngoài
 * thấy cùng mùa), đặt window.SEASON + màu của mùa. Thứ tự giống pickSeason (tools/theme.js):
 * ?season=<mã> (xem thử; none = tắt) > seasonOverride còn hạn > mùa bật đầu tiên khớp ngày.
 * Mùa tắt (enabled: false) chỉ hiện khi xem thử hoặc override. Mùa đứng trước được ưu tiên.
 * ?preview=site: trang quản trị xem trước bản nháp data/site.json (localStorage PREVIEW_SITE_KEY, dạng previewSiteData
 * trong admin/admin.js) – thay danh sách mùa và màu mặc định, homeSeasonScript thay nội dung trang chủ.
 */
const PREVIEW_SITE_KEY = 'vt-admin-preview-site'
function seasonList(seasons) {
    return seasons.map(s => ({
        i: s.id, f: s.from, t: s.to,
        ...(s.enabled ? {} : { x: 1 }),
        ...(s.theme ? { h: s.theme.hue, a: s.theme.accentHue } : {}),
    }))
}
const seasonOverride = o => (o ? { i: o.id, u: o.until } : null)
function themeScript() {
    return DARK_THEME_SCRIPT.replace('</script>', `\n(function(S,F,O){var r=document.documentElement,m,P,c=function(h,a){r.style.setProperty('--hue-color',h);` +
        `r.style.setProperty('--accent-hue',a);if(m=document.querySelector('meta[name=theme-color]'))m.content='hsl('+h+', 64%, 22%)';` +
        `if(m=document.querySelector('link[rel=icon]'))m.href='data:image/svg+xml,'+encodeURIComponent(F.replace(/\\{h\\}/g,h).replace(/\\{a\\}/g,a))};` +
        `try{P=/[?&]preview=site/.test(location.search)&&JSON.parse(localStorage.getItem(${inlineJson(PREVIEW_SITE_KEY)}))}catch(e){}if(P){window.PREVIEW_SITE=P;S=P.s;O=P.o||null;c(P.d.h,P.d.a)}` +
        `var q=/[?&]season=([a-z0-9-]+)/.exec(location.search),n=new Date(Date.now()+252e5),p=function(v){return(v<10?'0':'')+v},` +
        `md=p(n.getUTCMonth()+1)+'-'+p(n.getUTCDate()),ymd=n.getUTCFullYear()+'-'+md,w=q?q[1]:O&&ymd<=O.u&&O.i;for(var i=0;i<S.length;i++){var s=S[i];` +
        `if(w?w===s.i:!s.x&&(s.f.length>5?ymd>=s.f&&ymd<=s.t:s.f<=s.t?md>=s.f&&md<=s.t:md>=s.f||md<=s.t)){` +
        `window.SEASON=s.i;r.setAttribute('data-season',s.i);if(s.h!=null)c(s.h,s.a);return}}})(` +
        `${inlineJson(seasonList(SITE_CONFIG.seasons))},${inlineJson(logoSvg('{h}', '{a}'))},${inlineJson(seasonOverride(SITE_CONFIG.seasonOverride))})</script>`)
}

/*
 * Trang chủ – ảnh bìa theo mùa (LCP): script trong <head>, chạy trước khi tải CSS, chọn mùa giống themeScript
 * (?season=, seasonOverride, ngày giờ Việt Nam; bỏ qua ?preview=site) và chèn <link rel="preload"> cho ảnh bìa của mùa
 * để trình duyệt tải ngay từ đầu thay vì đợi script mùa trong <body> đổi ảnh (sau khi CSS tải xong).
 */
function heroPreloadScript(lang, site, fallback) {
    const imgs = { '': fallback }
    for (const s of SITE_CONFIG.seasons) {
        const file = s.hero?.image?.[0]
        if (!file) continue
        imgs[s.id] = { src: site.wikiImg(file, 1920), srcset: site.wikiSrcset(file) || '', sm: site.wikiSrcset(file, 960) || '', sizes: site.imageSizes(1920) }
    }
    if (Object.keys(imgs).length < 2) return ''
    return `<script>(function(S,O,I){var q=/[?&]season=([a-z0-9-]+)/.exec(location.search),n=new Date(Date.now()+252e5),p=function(v){return(v<10?'0':'')+v},` +
        `md=p(n.getUTCMonth()+1)+'-'+p(n.getUTCDate()),ymd=n.getUTCFullYear()+'-'+md,w=q?q[1]:O&&ymd<=O.u&&O.i;for(var i=0;i<S.length;i++){var s=S[i];` +
        `if(w?w===s.i:!s.x&&(s.f.length>5?ymd>=s.f&&ymd<=s.t:s.f<=s.t?md>=s.f&&md<=s.t:md>=s.f||md<=s.t)){if(I[s.i])break;s=null;break}s=null}` +
        `var g=s?I[s.i]:I[''],m=g&&g.sm&&matchMedia('(max-width: 768px)').matches,l;if(!g)return;l=document.createElement('link');l.rel='preload';l.as='image';l.setAttribute('fetchpriority','high');` +
        `if(g.srcset){l.setAttribute('imagesrcset',m?g.sm:g.srcset);l.setAttribute('imagesizes',m?'100vw':g.sizes)}l.href=g.src;document.head.appendChild(l)})(` +
        `${inlineJson(seasonList(SITE_CONFIG.seasons))},${inlineJson(seasonOverride(SITE_CONFIG.seasonOverride))},${inlineJson(imgs)})</script>`
}

/* Mọi trang: script màu theo mùa + màu thanh trình duyệt theo màu chủ đạo */
function applyTheme(html) {
    if (!html.includes(DARK_THEME_SCRIPT)) throw new Error('Mẫu HTML thiếu script chế độ tối ngay sau <body>')
    html = html.replace(DARK_THEME_SCRIPT, themeScript())
    const { hue } = SITE_CONFIG.theme
    return hue === DEFAULT_THEME.hue ? html : html.replace(/(<meta name="theme-color" content=")[^"]*(">)/, `$1hsl(${hue}, 64%, 22%)$2`)
}

/* Màu mặc định khác màu gốc trong CSS (190 / 38) thì ghi đè ở cuối gói CSS */
function themeCss() {
    const { hue, accentHue } = SITE_CONFIG.theme
    return hue === DEFAULT_THEME.hue && accentHue === DEFAULT_THEME.accentHue ? '' : `\n:root{--hue-color:${hue};--accent-hue:${accentHue}}`
}

/* Trang chủ: slogan, ảnh bìa, tiêu đề mục nổi bật mặc định theo ngôn ngữ */
function applyHomeContent(html, lang) {
    const hero = SITE_CONFIG.hero
    const replaceOnce = (input, re, fn, what) => {
        if (!re.test(input)) throw new Error(`home.html thiếu ${what}`)
        return input.replace(re, fn)
    }
    html = replaceOnce(html, /(<span class="home__data-subtitle">)[^<]*(<\/span>)/, (m, a, b) => `${a}${escapeHtml(pickText(hero.subtitle, lang))}${b}`, 'home__data-subtitle')
    html = replaceOnce(html, /(<h1 class="home__data-title">)[\s\S]*?(<\/h1>)/, (m, a, b) => `${a}${sloganHtml(pickText(hero.title, lang))}${b}`, 'home__data-title')
    html = replaceOnce(html, /<img [^>]*class="home__img"[^>]*>/, tag => tag
        .replace(/data-wiki="[^"]*"/, `data-wiki="${escapeHtml(hero.image.join('|'))}"`)
        .replace(/alt="[^"]*"/, `alt="${escapeHtml(pickText(hero.alt, lang))}"`), 'ảnh bìa .home__img')
    return replaceOnce(html, /(<section class="discover section" id="discover">\s*<h2 class="section__title">)[\s\S]*?(<\/h2>)/,
        (m, a, b) => `${a}${sloganHtml(pickText(SITE_CONFIG.featuredTitle, lang))}${b}`, 'tiêu đề mục nổi bật')
}

/*
 * Trang chủ: nội dung riêng của từng mùa (slogan, ảnh bìa, thông báo, điểm đến nổi bật) cho đúng ngôn ngữ,
 * áp dụng ngay sau khối chữ đầu trang để không nháy nội dung mặc định. home.js đọc window.HOME_SEASON.
 */
/* Chữ đếm ngược + nút tắt hiệu ứng theo ngôn ngữ ({label} = tên sự kiện, {n} = số ngày) */
const COUNTDOWN_TEXT = {
    vi: { left: '{label}: còn {n} ngày', today: '{label}: hôm nay!', decorOff: 'Tắt hiệu ứng' },
    en: { left: '{label}: {n} days to go', today: '{label}: today!', decorOff: 'Turn off effect' },
    ko: { left: '{label}: {n}일 남음', today: '{label}: 오늘!', decorOff: '효과 끄기' },
    zh: { left: '{label}：还有 {n} 天', today: '{label}：就在今天！', decorOff: '关闭特效' },
    ja: { left: '{label}：あと{n}日', today: '{label}：今日！', decorOff: '効果をオフ' },
}

function homeSeasonScript(lang, site, siteRoot) {
    const langRoot = siteRoot + LANGS[lang].prefix
    const seasons = {}
    for (const s of SITE_CONFIG.seasons) {
        const hero = s.hero || {}
        const o = {}
        if (hero.subtitle) o.sub = escapeHtml(pickText(hero.subtitle, lang))
        if (hero.title) o.title = sloganHtml(pickText(hero.title, lang))
        if (hero.image) {
            const file = hero.image[0]
            o.img = { wiki: hero.image.join('|'), src: site.wikiImg(file, 1920), srcset: site.wikiSrcset(file) || '', sm: site.wikiSrcset(file, 960) || '', sizes: site.imageSizes(1920), alt: pickText(hero.alt || SITE_CONFIG.hero.alt, lang) }
        }
        if (hero.overlayOpacity != null) o.ov = hero.overlayOpacity
        if (hero.textColor) o.tc = hero.textColor
        if (s.banner) {
            const link = s.banner.link || ''
            o.promo = { text: pickText(s.banner.text, lang), href: link && (link.startsWith('https://') ? link : langRoot + link), ext: link.startsWith('https://') }
            if (s.banner.textAfter) o.promo.after = pickText(s.banner.textAfter, lang)
            const cd = s.banner.countdown
            if (cd) {
                o.promo.cd = { dates: countdownDates(SITE_CONFIG, cd), ...(cd.label ? { label: pickText(cd.label, lang) } : {}) }
                if (cd.maxDays) o.promo.max = cd.maxDays
            }
        }
        if (s.decor) o.decor = s.decor
        if (s.featured) Object.assign(o, { featured: s.featured, ft: sloganHtml(pickText(s.featuredTitle, lang)) })
        if (s.featuredTours) o.tours = s.featuredTours
        seasons[s.id] = o
    }
    const T = COUNTDOWN_TEXT[lang] || COUNTDOWN_TEXT.en
    /*
     * Đếm ngược (giống daysToNext / bannerDaysText trong tools/theme.js): số ngày từ hôm nay (giờ Việt Nam) tới ngày gần nhất
     * còn tới trong c.dates (MM-DD lặp mỗi năm); hết ngày → null. Chữ thông báo có {days}: còn 1..max ngày thì thay số,
     * không thì dùng chữ "after" (không có thì ẩn thông báo). Có label → hiện thêm "Tết: còn N ngày".
     */
    const countdown = `function dd(L){var n=new Date(Date.now()+252e5),y=n.getUTCFullYear(),t=Date.UTC(y,n.getUTCMonth(),n.getUTCDate()),b=null;` +
        `L.forEach(function(v){(v.length>5?[v]:[y+'-'+v,y+1+'-'+v]).forEach(function(w){var k=Math.round((Date.UTC(+w.slice(0,4),w.slice(5,7)-1,+w.slice(8,10))-t)/864e5);if(k>=0&&(b==null||k<b))b=k})});return b}` +
        `function cd(c,d){return c.label&&d!=null?(d?${inlineJson(T.left)}.replace('{n}',d):${inlineJson(T.today)}).replace('{label}',c.label):''}`
    /* Hiệu ứng rơi nhẹ trên ảnh bìa: không hiện khi người xem bật giảm chuyển động hoặc đã tắt */
    const decor = `function decor(kind){try{if(matchMedia('(prefers-reduced-motion: reduce)').matches||localStorage.getItem('vt-decor-off'))return}catch(x){}` +
        `var h=q('.home');if(!h)return;var box=document.createElement('div');box.className='decor decor--'+kind;box.setAttribute('aria-hidden','true');` +
        `for(var i=0;i<18;i++){var p=document.createElement('i');p.style.cssText='--x:'+(i*5.5+(i*37%11))%100+'%;--d:'+(9+i*7%8)+'s;--delay:-'+(i*13%17)+'s;--s:'+(9+i*5%9)+'px;--dx:'+((i%2?1:-1)*(20+i*11%60))+'px';box.appendChild(p)}` +
        `var b=document.createElement('button');b.type='button';b.className='decor__off';b.textContent=${inlineJson(T.decorOff)};` +
        `b.onclick=function(){box.remove();b.remove();try{localStorage.setItem('vt-decor-off','1')}catch(x){}};h.appendChild(box);h.appendChild(b)}`
    /* Xem trước (?preview=site): nội dung mặc định + các mùa lấy từ bản nháp (tiếng Việt) thay cho bản đã build */
    return `<script>window.HOME_FEATURED=${inlineJson(SITE_CONFIG.featured)};` +
        `(function(H){var q=function(c){return document.querySelector(c)},e,P=window.PREVIEW_SITE,A=function(s){` +
        `if(s.sub)q('.home__data-subtitle').innerHTML=s.sub;if(s.title)q('.home__data-title').innerHTML=s.title;` +
        `if((e=q('.home'))){if(s.ov!=null)e.style.setProperty('--hero-overlay',s.ov);if(s.tc)e.style.setProperty('--hero-text',s.tc)}` +
        `if(s.img&&(e=q('.home__img'))){var o=e.parentElement.querySelector('source');if(o){if(s.img.sm)o.srcset=s.img.sm;else o.remove()}e.setAttribute('data-wiki',s.img.wiki);e.alt=s.img.alt;if(s.img.srcset){e.sizes=s.img.sizes;e.srcset=s.img.srcset}else e.removeAttribute('srcset');e.src=s.img.src}};` +
        `if(P&&P.home){H=P.H;window.HOME_FEATURED=P.home.featured;A(P.home)}` +
        `var s=window.SEASON&&H[window.SEASON];if(P&&P.home)s=Object.assign({ft:P.home.ft},s);window.HOME_SEASON=s||null;if(!s)return;A(s);` +
        `var x=s.promo&&s.promo.text,d=s.promo&&s.promo.cd?dd(s.promo.cd.dates):null;if(x&&x.indexOf('{days}')>=0)x=d>0&&d<=(s.promo.max||120)?x.replace('{days}',d):s.promo.after;` +
        `if(x&&(e=q('#home-promo'))){e.querySelector('span').textContent=x;var c=s.promo.cd&&cd(s.promo.cd,d),k=e.querySelector('.home__countdown');if(c&&k){k.textContent=c;k.hidden=false}` +
        `if(s.promo.href){e.href=s.promo.href;if(s.promo.ext){e.target='_blank';e.rel='noopener'}}else e.lastElementChild.remove();e.hidden=false}` +
        `if(s.decor)decor(s.decor);${countdown}${decor}` +
        `})(${inlineJson(seasons)})</script>`
}

function truncate(text, max = 160) {
    text = String(text).replace(/\s+/g, ' ').trim()
    if (text.length <= max) return text
    /* Cắt ở khoảng trắng gần nhất; tiếng Trung / Nhật không có khoảng trắng thì cắt đúng độ dài */
    const cut = text.lastIndexOf(' ', max - 1)
    return text.slice(0, cut > max / 2 ? cut : max - 1) + '…'
}

/* Đoạn đầu của mô tả nhiều đoạn (ngăn bằng dòng trống) – dùng cho og:description */
const leadParagraph = text => String(text).split(/\n\s*\n/)[0]

/* Nạp dữ liệu + hàm render cho một ngôn ngữ, với đường dẫn gốc tương ứng độ sâu của trang */
const siteCache = new Map()
const siteLangs = new WeakMap()
const contentCache = new Map()
const contentFor = lang => {
    if (!contentCache.has(lang)) contentCache.set(lang, loadContentTranslations(lang))
    return contentCache.get(lang)
}
function loadSite(lang, siteRoot) {
    const key = `${lang}:${siteRoot}`
    if (!siteCache.has(key)) {
        const scripts = [...translationScripts(lang), ...SCRIPTS]
        const content = PARTIAL_LANGS.includes(lang) ? { CONTENT_LOCAL: contentFor(lang), CONTENT_MISSING: new Map() } : {}
        siteCache.set(key, loadBrowserScripts(scripts, EXPORTS, { SITE_ROOT: siteRoot, SITE_LANG: lang, ...content }))
        siteLangs.set(siteCache.get(key), lang)
    }
    return siteCache.get(key)
}

const homePath = lang => `${LANGS[lang].prefix}index.html`
const destPath = (lang, id) => `${LANGS[lang].prefix}${PAGE_DIR}/${id}/index.html`
const plannerPath = lang => `${LANGS[lang].prefix}${PLANNER_DIR}/index.html`
const guidePath = (lang, slug = '') => `${LANGS[lang].prefix}${GUIDE_DIR}/${slug ? `${slug}/` : ''}index.html`
const pricesPath = (lang, id) => `${LANGS[lang].prefix}${PAGE_DIR}/${id}/${PRICES_DIR}/index.html`
const monthPath = (lang, m) => `${LANGS[lang].prefix}${MONTH_DIR}/${m}/index.html`
const themePath = (lang, slug) => `${LANGS[lang].prefix}${THEME_DIR}/${slug}/index.html`
const festivalPath = lang => `${LANGS[lang].prefix}${FESTIVAL_DIR}/index.html`
const routePath = (lang, from, to) => `${LANGS[lang].prefix}${ROUTE_DIR}/${from}-${to}/index.html`
const costPath = (lang, id = '', n = 0) => `${LANGS[lang].prefix}${COST_DIR}/${id ? `${id}-${n}-ngay/` : ''}index.html`
const comparePath = lang => `${LANGS[lang].prefix}so-sanh/index.html`
const privacyPath = lang => `${LANGS[lang].prefix}chinh-sach-bao-mat/index.html`
const trustPath = (lang, slug) => `${LANGS[lang].prefix}${slug}/index.html`
const tourPath = (lang, id = '') => `${LANGS[lang].prefix}tour/${id ? `${id}/` : ''}index.html`
const trekPath = (lang, id = '') => `${LANGS[lang].prefix}trekking/${id ? `${id}/` : ''}index.html`
/* Ngày build (giờ Việt Nam) – lễ hội tính "lần tới" theo ngày này */
const BUILD_DAY = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
const pageUrl = rel => SITE_URL + rel.replace(/index\.html$/, '')
const rootFor = rel => '../'.repeat(rel.split('/').length - 1)

/* URL tuyệt đối của ảnh (dùng cho og:image) */
/* Ảnh chia sẻ của điểm đến (JPEG 1200x630 do optimize-images.js tạo), nếu chưa có thì dùng ảnh bìa */
function ogImage(site, d) {
    const rel = `assets/img/og/${d.id}.jpg`
    return fs.existsSync(path.join(ROOT, rel)) ? SITE_URL + rel : absoluteImage(site, d.hero)
}

function absoluteImage(site, file) {
    const local = site.LOCAL_IMAGES && site.LOCAL_IMAGES[file]
    if (local) return SITE_URL + local.lg
    return `${site.WIKI_BASE}Special:FilePath/${encodeURIComponent(file)}?width=1280`
}

/*
 * Sửa đường dẫn tương đối trong mẫu HTML cho trang nằm ở thư mục con:
 * trang HTML (index.html, diem-den/) trỏ về bản cùng ngôn ngữ, còn tài nguyên trỏ về gốc site.
 */
function prefixPaths(html, siteRoot, langRoot) {
    return html.replace(/(href|src)="(?!https?:|#|mailto:|data:|\/)([^"]+)"/g, (m, attr, url) => {
        const isPage = url.startsWith('index.html') || [PAGE_DIR, PLANNER_DIR, GUIDE_DIR, MONTH_DIR, THEME_DIR, FESTIVAL_DIR].some(dir => url.startsWith(`${dir}/`))
        return `${attr}="${isPage ? langRoot : siteRoot}${url}"`
    })
}

/* Dịch chuỗi trong HTML tĩnh theo bảng TRANSLATION_EN.html (bỏ qua <script>) */
function translateHtml(html, map) {
    const scripts = []
    html = html.replace(/<script[\s\S]*?<\/script>/g, m => `\u0000${scripts.push(m) - 1}\u0000`)
    html = html.replace(/>([^<>]+)</g, (m, text) => {
        const key = text.replace(/\s+/g, ' ').trim()
        if (!key || !(key in map)) return m
        const [, lead, trail] = text.match(/^(\s*)[\s\S]*?(\s*)$/)
        return `>${lead}${map[key]}${trail}<`
    })
    html = html.replace(/\b(content|placeholder|alt|aria-label|title)="([^"]+)"/g,
        (m, attr, value) => (value in map ? `${attr}="${map[value]}"` : m))
    return html.replace(/\u0000(\d+)\u0000/g, (m, i) => scripts[i])
}

/*
 * Ảnh quan trọng nhất trang (data-priority: ảnh bìa) được ghi sẵn src/srcset vào HTML
 * để trình duyệt tải ngay từ đầu thay vì chờ JavaScript – cải thiện LCP.
 * Ảnh bìa toàn màn hình nằm trong <picture>: màn hình ≤ 768px chỉ chọn tới bản 960 (điện thoại mật độ 2,5 – 3
 * sẽ lấy bản 1920 nặng gấp ~3 lần); .hero-pic { display: contents } nên bố cục không đổi.
 */
function prioritizeImages(html, site) {
    return html.replace(/<img ([^>]*?)data-priority([^>]*)>/g, (m, before, after) => {
        const attrs = (before + after).replace(/\s(src|srcset|sizes|fetchpriority)="[^"]*"/g, '').replace(/\s+/g, ' ')
        const files = (attrs.match(/data-wiki="([^"]*)"/) || [])[1]?.split('|') || []
        const file = files.find(f => site.LOCAL_IMAGES[f.replace(/&quot;/g, '"')])
        if (!file) return `<img ${before}data-priority${after}>`
        const width = Number((attrs.match(/data-width="(\d+)"/) || [])[1]) || 1280
        const name = file.replace(/&quot;/g, '"')
        const img = `<img ${attrs.trim()} data-priority src="${site.wikiImg(name, width)}" ` +
            `srcset="${site.wikiSrcset(name)}" sizes="${site.imageSizes(width)}" fetchpriority="high">`
        const small = width > 960 && site.wikiSrcset(name, 960)
        return small ? `<picture class="hero-pic"><source media="(max-width: 768px)" srcset="${small}" sizes="100vw">${img}</picture>` : img
    })
}

/* relOf(lang) → đường dẫn trang tương ứng ở ngôn ngữ đó */
function alternateLinks(relOf) {
    return Object.entries(LANGS).filter(([lang]) => !isUntranslated(relOf(lang))).map(([lang, { html }]) => `
        <link rel="alternate" hreflang="${html}" href="${pageUrl(relOf(lang))}">`).join('') + `
        <link rel="alternate" hreflang="x-default" href="${pageUrl(relOf('vi'))}">`
}

/* Menu ngôn ngữ: mỗi mục trỏ tới trang tương ứng của ngôn ngữ đó */
function setLangSwitch(html, lang, siteRoot, relOf) {
    const items = Object.entries(LANGS).map(([code, l]) =>
        `<li><a href="${siteRoot}${relOf(code)}" hreflang="${l.html}" lang="${l.html}" data-lang="${code}"${code === lang ? ' aria-current="true"' : ''}>${l.label}</a></li>`)
    const menu = `<details class="nav__lang" id="lang-menu">
                        <summary class="nav__lang-btn" title="Ngôn ngữ / Language"><i class="ri-global-line"></i> ${lang.toUpperCase()}</summary>
                        <ul class="nav__lang-list">
                            ${items.join('\n                            ')}
                        </ul>
                    </details>`
    if (!/<details class="nav__lang"[\s\S]*?<\/details>/.test(html)) throw new Error('Mẫu HTML thiếu menu ngôn ngữ (details.nav__lang)')
    return html.replace(/<details class="nav__lang"[\s\S]*?<\/details>/, menu)
}

/* Chuẩn bị mẫu HTML cho một ngôn ngữ và độ sâu thư mục */
function prepareTemplate(template, lang, rel, site) {
    const siteRoot = rootFor(rel)
    let html = template
    if (lang !== 'vi') {
        const scripts = [...translationScripts(lang), 'assets/js/data/local-images.js']
        html = translateHtml(html, site.TRANSLATION_EN.html)
            .replace('<html lang="vi">', `<html lang="${LANGS[lang].html}">`)
            .replace('<script defer src="assets/js/data/local-images.js"></script>',
                scripts.map(src => `<script defer src="${src}"></script>`).join('\n        '))
    }
    html = prefixPaths(html, siteRoot, siteRoot + LANGS[lang].prefix)
    return { html, siteRoot }
}

/*==================== DỮ LIỆU CÓ CẤU TRÚC (schema.org) ====================*/
const ldScript = graph => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })}</script>`

/* Đường dẫn breadcrumb: [[tên, rel], ...] – mục cuối là trang hiện tại */
function breadcrumbLd(items) {
    return {
        '@type': 'BreadcrumbList',
        itemListElement: items.map(([name, rel], i) => ({ '@type': 'ListItem', position: i + 1, name, item: pageUrl(rel) })),
    }
}

/* Câu hỏi thường gặp lấy từ thông tin đã hiện trên trang (thời điểm đẹp, số ngày, điểm nổi bật, cách đi) */
function faqLd(site, d, lang) {
    const pairs = [
        [site.t('Thời điểm nào đẹp nhất để đi {name}?', { name: d.name }), `${d.bestTime}.`],
        [site.t('Nên đi {name} mấy ngày?', { name: d.name }), site.t('Khoảng {duration}.', { duration: d.duration })],
        [site.t('{name} có gì nổi bật?', { name: d.name }), `${d.highlights.join(', ')}.`],
    ]
    /* Cách đi tới chỉ có tiếng Việt / Anh – các ngôn ngữ khác bỏ qua để câu trả lời cùng ngôn ngữ với trang */
    const place = site.PLACES && site.PLACES[d.id]
    if (place && (lang === 'vi' || lang === 'en')) pairs.push([site.t('Đi {name} bằng cách nào?', { name: d.name }), site.pickLang(place.getThere)])
    return {
        '@type': 'FAQPage',
        mainEntity: pairs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    }
}

/* Bài cẩm nang: Article + breadcrumb; trang danh sách: chỉ breadcrumb */
function guideLd(site, lang, guide, rel, description) {
    const crumbs = [[site.t('Trang chủ'), homePath(lang)], [site.t('Cẩm nang'), guidePath(lang)]]
    if (!guide) return [breadcrumbLd(crumbs)]
    const headline = site.pickLang(guide.title)
    return [
        {
            '@type': 'Article',
            headline,
            description,
            inLanguage: LANGS[lang].html,
            url: pageUrl(rel),
            dateModified: site.GUIDE_UPDATED,
            image: `${SITE_URL}assets/img/og/${guide.related && guide.related[0] ? guide.related[0] : 'hoi-an'}.jpg`,
            author: { '@type': 'Organization', name: 'Việt Travel', url: SITE_URL },
            publisher: { '@type': 'Organization', name: 'Việt Travel', url: SITE_URL },
        },
        breadcrumbLd([...crumbs, [headline, rel]]),
    ]
}

/* Lễ hội có ngày cụ thể (lần tới) ở điểm đến này – Event trỏ về trang Lễ hội (bản ko / zh / ja chưa dịch thì dùng bản tiếng Anh) */
function destEventsLd(site, d, lang) {
    const fest = isUntranslated(festivalPath(lang)) ? festivalPath('en') : festivalPath(lang)
    return site.festivalEventsLd(pageUrl(fest), BUILD_DAY, d.id)
}

function headTags(site, d, lang) {
    const rel = destPath(lang, d.id)
    const url = pageUrl(rel)
    const title = `${d.name} – ${d.tagline}`
    const image = ogImage(site, d)
    const jsonLd = {
        '@type': 'TouristDestination',
        name: d.name,
        description: d.description.replace(/\s+/g, ' ').trim(),
        url,
        inLanguage: LANGS[lang].html,
        image: [d.hero, ...d.gallery.map(g => g.file)].slice(0, 4).map(f => absoluteImage(site, f)),
        address: { '@type': 'PostalAddress', addressRegion: d.province, addressCountry: 'VN' },
        touristType: d.categories.map(c => site.CATEGORIES[c]),
        ...(d.lat ? { geo: { '@type': 'GeoCoordinates', latitude: d.lat, longitude: d.lng } } : {}),
    }

    return `
        <link rel="canonical" href="${url}">${alternateLinks(l => destPath(l, d.id))}
        <meta property="og:type" content="article">
        <meta property="og:site_name" content="Việt Travel">
        <meta property="og:locale" content="${LANGS[lang].locale}">
        <meta property="og:title" content="${escapeHtml(title)}">
        <meta property="og:description" content="${escapeHtml(truncate(leadParagraph(d.description)))}">
        <meta property="og:url" content="${url}">
        <meta property="og:image" content="${escapeHtml(image)}">
        <meta property="og:image:width" content="1200">
        <meta property="og:image:height" content="630">
        <meta name="twitter:card" content="summary_large_image">
        ${ldScript([jsonLd, breadcrumbLd([[site.t('Trang chủ'), homePath(lang)], [d.name, rel]]), faqLd(site, d, lang), ...destEventsLd(site, d, lang)])}
    `
}

/*
 * Dữ liệu quán ăn / lưu trú / điểm tham quan / lịch trình (kèm bản dịch lịch trình) chỉ của một điểm đến
 * (~10 KB) để trang điểm đến khỏi tải cả places.js + sights.js + itineraries.js (~250 KB).
 * Trình lập kế hoạch và trang động destination.html?id= vẫn dùng file đầy đủ.
 */
const DEST_DATA_DIR = 'assets/js/data/dest'
const DEST_DATA_SCRIPTS = /(\s*)<script defer src="assets\/js\/data\/places\.js"><\/script>\s*<script defer src="assets\/js\/data\/sights\.js"><\/script>/
const ITINERARIES_SCRIPT = /\s*<script defer src="assets\/js\/data\/itineraries\.js"><\/script>/
const PHOTOS_SCRIPT = /\s*<script defer src="assets\/js\/data\/community-photos\.js"><\/script>/
/* Lễ hội & sự kiện: trang điểm đến chỉ cần sự kiện của chính nó + nghỉ lễ toàn quốc → đưa vào data/dest/<id>.js */
const EVENTS_SCRIPT = /\s*<script defer src="assets\/js\/data\/events\.js"><\/script>/
/* Xem trước từ trang quản trị chỉ dùng cho destination.html?id=…&preview=1 – không đưa vào trang tĩnh */
const PREVIEW_SCRIPT = /\s*<script defer src="assets\/js\/preview\.js"><\/script>/

function destDataFile(d, site, enSite) {
    const pick = (obj, key) => JSON.stringify(obj && obj[key] ? { [key]: obj[key] } : {})
    return '/* Sinh tự động bởi tools/build.js từ places.js + sights.js + itineraries.js + en.js + events.js – không sửa tay. */\n' +
        `const STAY_TYPES = ${JSON.stringify(site.STAY_TYPES)}\n` +
        `const TRANSPORT = ${JSON.stringify(site.TRANSPORT)}\n` +
        `const PLACES = ${pick(site.PLACES, d.id)}\n` +
        `const SIGHTS = ${pick(site.SIGHTS, d.id)}\n` +
        `const TOUR_LENGTHS = ${JSON.stringify(site.TOUR_LENGTHS)}\n` +
        `const ITINERARIES = ${pick(site.ITINERARIES, d.id)}\n` +
        `const ITINERARIES_EN = ${pick(enSite.TRANSLATION_EN.itineraries, d.id)}\n` +
        `const COMMUNITY_PHOTOS = ${JSON.stringify((site.COMMUNITY_PHOTOS || []).filter(p => p.dest === d.id))}\n` +
        `const EVENT_TYPES = ${JSON.stringify(site.EVENT_TYPES)}\n` +
        `const EVENTS = ${JSON.stringify(site.EVENTS.filter(e => e.where === 'all' || e.where.includes(d.id)))}\n`
}

/*
 * Lịch trình sáng / chiều / tối đã dịch (ko/zh/ja) của một điểm đến → data/dest/<lang>/<id>.js (ITINERARIES_LOCAL),
 * để gói bản dịch dùng chung của mọi trang chỉ mang tên ngày (xem scriptSource) mà không phình theo số điểm đến.
 */
const localItinerary = (site, id) => site.TRANSLATION_LOCAL && site.TRANSLATION_LOCAL.itineraries && site.TRANSLATION_LOCAL.itineraries[id]
const localDataPath = (lang, id) => `${DEST_DATA_DIR}/${lang}/${id}.js`
const localDataFile = (site, id) => '/* Sinh tự động bởi tools/build.js từ data/i18n – không sửa tay. */\n' +
    `const ITINERARIES_LOCAL = ${JSON.stringify({ [id]: localItinerary(site, id) })}\n`

function buildDestinationPage(template, lang, d, site) {
    const rel = destPath(lang, d.id)
    if (!DEST_DATA_SCRIPTS.test(template)) throw new Error('destination.html thiếu thẻ script places.js + sights.js')
    if (!ITINERARIES_SCRIPT.test(template)) throw new Error('destination.html thiếu thẻ script itineraries.js')
    if (!EVENTS_SCRIPT.test(template)) throw new Error('destination.html thiếu thẻ script events.js')
    const ownScripts = [`${DEST_DATA_DIR}/${d.id}.js`, ...(localItinerary(site, d.id) ? [localDataPath(lang, d.id)] : [])]
    template = template.replace(DEST_DATA_SCRIPTS, ownScripts.map(src => `$1<script defer src="${src}"></script>`).join(''))
        .replace(ITINERARIES_SCRIPT, '')
        .replace(PHOTOS_SCRIPT, '')
        .replace(EVENTS_SCRIPT, '')
        .replace(PREVIEW_SCRIPT, '')
    let { html, siteRoot } = prepareTemplate(template, lang, rel, site)

    html = setLangSwitch(html, lang, siteRoot, l => destPath(l, d.id))
        .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(site.destinationSeoTitle(d))} – Việt Travel</title>`)
        .replace(/<meta name="description" content="[^"]*">/,
            `<meta name="description" content="${escapeHtml(truncate(site.destinationSeoDescription(d)))}">`)
        .replace('</head>', `${headTags(site, d, lang)}</head>`)
        .replace(/(\s*)<script defer src="/,
            `$1<script>window.SITE_ROOT = '${siteRoot}'; window.SITE_LANG = '${lang}'; window.DEST_ID = '${d.id}'</script>$1<script defer src="`)
        .replace('<main class="main" id="destination"></main>',
            `<main class="main" id="destination" data-prerendered>${site.renderDestinationPage(d)}</main>`)

    html = prioritizeImages(html, site)
    if (!html.includes('data-prerendered')) throw new Error('Không tìm thấy <main id="destination"> trong destination.html')
    return html
}

/* Thẻ xác minh Google Search Console / Bing (chỉ cần ở trang chủ) – khai báo trong tools/lib.js */
const verificationTags = () => [['google-site-verification', SITE_VERIFICATION.google], ['msvalidate.01', SITE_VERIFICATION.bing]]
    .filter(([, code]) => code)
    .map(([name, code]) => `    <meta name="${name}" content="${escapeHtml(code)}">\n`).join('')

function buildHome(template, lang, site) {
    const rel = homePath(lang)
    let { html, siteRoot } = prepareTemplate(template, lang, rel, site)
    const cards = site.DESTINATIONS.map(d => site.destinationCard(d)).join('')
    html = applyHomeContent(html, lang)
        .replace('<!-- build:season --><!-- /build:season -->', `<!-- build:season -->${homeSeasonScript(lang, site, siteRoot)}<!-- /build:season -->`)
    if (!html.includes('<!-- build:season --><script>')) throw new Error('home.html thiếu <!-- build:season --><!-- /build:season -->')

    html = setLangSwitch(html, lang, siteRoot, homePath)
        .replace(/<!-- build:grid -->[\s\S]*?<!-- \/build:grid -->/, `<!-- build:grid -->${cards}<!-- /build:grid -->`)
        .replace(/<!-- build:guides -->[\s\S]*?<!-- \/build:guides -->/, `<!-- build:guides -->${site.homeGuidesSection()}<!-- /build:guides -->`)
        .replace(/<!-- build:tours -->[\s\S]*?<!-- \/build:tours -->/, `<!-- build:tours -->${site.homeToursSection(SITE_CONFIG.seasons.flatMap(s => s.featuredTours || []))}<!-- /build:tours -->`)
        .replace(/<!-- build:eco -->[\s\S]*?<!-- \/build:eco -->/, `<!-- build:eco -->${site.homeEcoSection()}<!-- /build:eco -->`)
        .replace(/(<span id="dest-count">)\d+(<\/span>)/, `$1${site.DESTINATIONS.length}$2`)
        .replace(/(data-dest-count>)\d+/g, `$1${site.DESTINATIONS.length}`)
        .replace(/<!-- build:alternate -->[\s\S]*?<!-- \/build:alternate -->/,
            `<!-- build:alternate -->${alternateLinks(homePath)}\n        <!-- /build:alternate -->`)
        .replace(/(<link rel="canonical" href=")[^"]*(">)/, `$1${pageUrl(rel)}$2`)
        .replace(/(<meta property="og:url" content=")[^"]*(">)/, `$1${pageUrl(rel)}$2`)
        .replace(/(<meta property="og:locale" content=")[^"]*(">)/, `$1${LANGS[lang].locale}$2`)
        .replace('</head>', `${verificationTags()}    ${ldScript([{
            '@type': 'WebSite',
            name: 'Việt Travel',
            url: pageUrl(rel),
            inLanguage: LANGS[lang].html,
            description: (html.match(/<meta name="description" content="([^"]*)">/) || [])[1],
            publisher: { '@id': `${SITE_URL}#organization` },
        }, {
            '@type': 'Organization',
            '@id': `${SITE_URL}#organization`,
            name: 'Việt Travel',
            url: SITE_URL,
            logo: `${SITE_URL}assets/img/icons/icon-512.png`,
            description: 'Cẩm nang du lịch Việt Nam: lịch trình, chi phí minh bạch và gợi ý đi có trách nhiệm.',
        }])}\n    </head>`)

    html = prioritizeImages(html, site)
    /* Trước thẻ <link> đầu tiên của <head> (font, CSS) để chạy ngay, không phải chờ CSS */
    /*
     * Có mùa mang ảnh bìa riêng: ảnh mặc định không ghi src/srcset thật (data-src, data-srcset) để trình duyệt không tải
     * ảnh sẽ bị thay ngay; script trong <head> tải trước đúng ảnh cần dùng, script ngay sau ảnh bìa gán src (mùa hoặc mặc định).
     */
    const pic = html.match(/<picture class="hero-pic"><source media="\(max-width: 768px\)" srcset="([^"]*)" sizes="100vw"><img ([^>]*class="home__img"[^>]*)>/)
    const attr = (tag, name) => (tag.match(new RegExp(`\\s${name}="([^"]*)"`)) || [])[1] || ''
    const fallback = pic && { src: attr(pic[2], 'src'), srcset: attr(pic[2], 'srcset'), sm: pic[1], sizes: attr(pic[2], 'sizes') }
    const preload = fallback ? heroPreloadScript(lang, site, fallback) : ''
    if (preload) {
        html = html.replace(pic[0], pic[0].replace(' srcset="', ' data-srcset="').replace(/<img ([^>]*?)\ssrc="/, '<img $1 data-src="').replace(/(<img [^>]*?)\ssrcset="/, '$1 data-srcset="'))
        html = html.replace('<!-- /build:season -->', `<script>(function(e){if(!e||e.getAttribute('src'))return;var o=e.parentElement.querySelector('source[data-srcset]');` +
            `if(o)o.srcset=o.dataset.srcset;if(e.dataset.srcset)e.srcset=e.dataset.srcset;e.src=e.dataset.src})(document.querySelector('.home__img'))</script><!-- /build:season -->`)
        if (!/\n\s*<link rel="preload"/.test(html)) throw new Error('home.html thiếu <link rel="preload"> (font) trong <head>')
        html = html.replace(/(\n\s*)(<link rel="preload")/, (m, ws, tag) => `${ws}${preload}${ws}${tag}`)
    }
    const homeEvents = `window.HOME_EVENTS = '${siteRoot}${HOME_EVENTS_DIR}/${lang}.json'`
    html = html.replace(/(\s*)<script defer src="/,
        `$1<script>${lang !== 'vi' ? `window.SITE_ROOT = '${siteRoot}'; window.SITE_LANG = '${lang}'; ` : ''}${homeEvents}</script>$1<script defer src="`)
    return html
}

/* Trang lập kế hoạch chuyến đi: nội dung do planner.js tạo trên trình duyệt */
function buildPlanner(template, lang, site) {
    const rel = plannerPath(lang)
    let { html, siteRoot } = prepareTemplate(template, lang, rel, site)
    const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1]
    const description = (html.match(/<meta name="description" content="([^"]*)">/) || [])[1]
    const head = `
        <link rel="canonical" href="${pageUrl(rel)}">${alternateLinks(plannerPath)}
        <meta property="og:type" content="website">
        <meta property="og:site_name" content="Việt Travel">
        <meta property="og:locale" content="${LANGS[lang].locale}">
        <meta property="og:title" content="${title}">
        <meta property="og:description" content="${description}">
        <meta property="og:url" content="${pageUrl(rel)}">
        <meta property="og:image" content="${SITE_URL}assets/img/og/hoi-an.jpg">
        <meta name="twitter:card" content="summary_large_image">
    `
    /* Thư viện lịch trình mẫu của planner: các tour nhiều điểm đến (tên theo ngôn ngữ trang + chặng) – không nạp cả tours.js */
    const tourRoutes = site.TOUR_PACKAGES
        .map(tp => ({ id: tp.id, name: site.pickLang(tp.name), stops: site.tourStops(tp).map(s => [s.id, s.days]) }))
        .filter(r => r.stops.length > 1)
    const tourJson = JSON.stringify(tourRoutes).replace(/</g, '\\u003c')
    return setLangSwitch(html, lang, siteRoot, plannerPath)
        .replace('</head>', `${head}</head>`)
        .replace(/(\s*)<script defer src="/,
            `$1<script>window.SITE_ROOT = '${siteRoot}'; window.SITE_LANG = '${lang}'; window.PLAN_DATA = '${siteRoot}${PLAN_DATA_DIR}/${lang}/'; window.TOUR_ROUTES = ${tourJson}</script>$1<script defer src="`)
}

/* Trang cẩm nang (danh sách hoặc một bài): nội dung render sẵn từ guide-render.js */
function buildGuidePage(template, lang, slug, site) {
    const rel = guidePath(lang, slug)
    const guide = slug && site.GUIDES.find(g => g.slug === slug)
    let { html, siteRoot } = prepareTemplate(template, lang, rel, site)
    const title = guide ? `${site.pickLang(guide.title)} – Việt Travel` : (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1]
    const description = guide ? site.pickLang(guide.summary) : (html.match(/<meta name="description" content="([^"]*)">/) || [])[1]
    const head = `
        <link rel="canonical" href="${pageUrl(rel)}">${alternateLinks(l => guidePath(l, slug))}${robotsMeta(rel)}
        <meta property="og:type" content="${guide ? 'article' : 'website'}">
        <meta property="og:site_name" content="Việt Travel">
        <meta property="og:locale" content="${LANGS[lang].locale}">
        <meta property="og:title" content="${escapeHtml(title)}">
        <meta property="og:description" content="${escapeHtml(description)}">
        <meta property="og:url" content="${pageUrl(rel)}">
        <meta property="og:image" content="${SITE_URL}assets/img/og/${guide && guide.related && guide.related[0] ? guide.related[0] : 'hoi-an'}.jpg">
        <meta name="twitter:card" content="summary_large_image">
        ${ldScript(guideLd(site, lang, guide, rel, description))}
    `
    html = setLangSwitch(html, lang, siteRoot, l => guidePath(l, slug))
        .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`)
        .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${escapeHtml(description)}">`)
        .replace('</head>', `${head}</head>`)
        .replace(/(\s*)<script defer src="/,
            `$1<script>window.SITE_ROOT = '${siteRoot}'; window.SITE_LANG = '${lang}'</script>$1<script defer src="`)
        .replace('<main class="main guide-page" id="guide-page"></main>',
            `<main class="main guide-page" id="guide-page" data-prerendered>${guide ? site.guideArticlePage(guide) : site.guidesIndexPage() + site.exploreHubHtml()}</main>`)
    if (!html.includes('data-prerendered')) throw new Error('Không tìm thấy <main id="guide-page"> trong guide.html')
    return html
}

/*
 * Trang nội dung tĩnh dùng khung guide.html (trang giá vé, theo tháng, theo chủ đề):
 * title/description/canonical/hreflang/Open Graph + JSON-LD (kèm BreadcrumbList).
 */
function buildContentPage(template, lang, relOf, site, { title, description, main, image, jsonLd = [], crumbs = [] }) {
    const rel = relOf(lang)
    let { html, siteRoot } = prepareTemplate(template, lang, rel, site)
    const url = pageUrl(rel)
    const graph = [...jsonLd, {
        '@type': 'BreadcrumbList',
        itemListElement: [...crumbs, [title, url]].map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
    }]
    const head = `
        <link rel="canonical" href="${url}">${alternateLinks(relOf)}${robotsMeta(rel)}
        <meta property="og:type" content="article">
        <meta property="og:site_name" content="Việt Travel">
        <meta property="og:locale" content="${LANGS[lang].locale}">
        <meta property="og:title" content="${escapeHtml(title)}">
        <meta property="og:description" content="${escapeHtml(description)}">
        <meta property="og:url" content="${url}">
        <meta property="og:image" content="${escapeHtml(image)}">
        <meta name="twitter:card" content="summary_large_image">
        <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })}</script>
    `
    html = setLangSwitch(html, lang, siteRoot, relOf)
        .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)} – Việt Travel</title>`)
        .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${escapeHtml(truncate(description))}">`)
        .replace('</head>', `${head}</head>`)
        .replace(/(\s*)<script defer src="/,
            `$1<script>window.SITE_ROOT = '${siteRoot}'; window.SITE_LANG = '${lang}'</script>$1<script defer src="`)
        .replace('<main class="main guide-page" id="guide-page"></main>',
            `<main class="main guide-page" id="guide-page" data-prerendered>${main}</main>`)
    if (!html.includes('data-prerendered')) throw new Error('Không tìm thấy <main id="guide-page"> trong guide.html')
    return html
}

/* Trang khám phá: giá vé từng điểm đến, 12 tháng, chủ đề/miền */
function explorePages(template, lang) {
    const pages = []
    const home = [loadSite(lang, '').t('Trang chủ'), pageUrl(homePath(lang))]
    const destSite = loadSite(lang, rootFor(pricesPath(lang, 'x')))
    for (const d of destSite.DESTINATIONS) {
        const rel = pricesPath(lang, d.id)
        const sum = destSite.destinationSights(d.id).flatMap(g => g.sights).length
        if (!sum) continue
        pages.push([rel, () => buildContentPage(template, lang, l => pricesPath(l, d.id), destSite, {
            title: destSite.t('Giá vé tham quan {name} & giờ mở cửa', { name: d.name }),
            description: destSite.t('Giá vé, giờ mở cửa và địa chỉ {count} điểm tham quan ở {name} theo lịch trình từng ngày, kèm quán nước gần đó.', { count: sum, name: d.name }),
            main: destSite.pricesPage(d),
            image: ogImage(destSite, d),
            jsonLd: [destSite.pricesJsonLd(d, pageUrl(rel))],
            crumbs: [home, [d.name, pageUrl(destPath(lang, d.id))]],
        }), destSite])
    }
    const monthSite = loadSite(lang, rootFor(monthPath(lang, 1)))
    for (let m = 1; m <= 12; m++) {
        const rel = monthPath(lang, m)
        const picks = monthSite.monthDestinations(m)
        pages.push([rel, () => buildContentPage(template, lang, l => monthPath(l, m), monthSite, {
            title: monthSite.monthTitle(m),
            description: `${monthSite.pickLang(monthSite.MONTH_NOTES[m])} ${picks.slice(0, 5).map(d => d.name).join(', ')}…`,
            main: monthSite.monthPage(m),
            image: picks[0] ? ogImage(monthSite, picks[0]) : `${SITE_URL}assets/img/og/hoi-an.jpg`,
            jsonLd: [{ '@type': 'ItemList', name: monthSite.monthTitle(m),
                itemListElement: picks.map((d, i) => ({ '@type': 'ListItem', position: i + 1, url: pageUrl(destPath(lang, d.id)), name: d.name })) }],
            crumbs: [home],
        }), monthSite])
    }
    const themeSite = loadSite(lang, rootFor(themePath(lang, 'x')))
    for (const theme of themeSite.themeList()) {
        const rel = themePath(lang, theme.slug)
        const picks = themeSite.DESTINATIONS.filter(d => (theme.kind === 'region' ? d.region === theme.key : d.categories.includes(theme.key)))
            .sort((a, b) => b.rating - a.rating)
        pages.push([rel, () => buildContentPage(template, lang, l => themePath(l, theme.slug), themeSite, {
            title: themeSite.themeTitle(theme),
            description: themeSite.pickLang(themeSite.THEME_INTROS[theme.key]),
            main: themeSite.themePage(theme),
            image: picks[0] ? ogImage(themeSite, picks[0]) : `${SITE_URL}assets/img/og/hoi-an.jpg`,
            jsonLd: [{ '@type': 'ItemList', name: themeSite.themeTitle(theme),
                itemListElement: picks.map((d, i) => ({ '@type': 'ListItem', position: i + 1, url: pageUrl(destPath(lang, d.id)), name: d.name })) }],
            crumbs: [home],
        }), themeSite])
    }
    /* Đường đi từ Hà Nội / Đà Nẵng / Sài Gòn tới từng điểm đến */
    const routeSite = loadSite(lang, rootFor(routePath(lang, 'x', 'y')))
    for (const [a, b] of routeSite.routePairs()) {
        const rel = routePath(lang, a.id, b.id)
        pages.push([rel, () => buildContentPage(template, lang, l => routePath(l, a.id, b.id), routeSite, {
            title: routeSite.routeTitle(a, b),
            description: routeSite.routeDescription(a, b),
            main: routeSite.routePage(a, b),
            image: ogImage(routeSite, b),
            jsonLd: [{ '@type': 'FAQPage', mainEntity: routeSite.routeFaq(a, b).map(([q, ans]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: ans } })) }],
            crumbs: [home, [b.name, pageUrl(destPath(lang, b.id))]],
        }), routeSite])
    }
    /* Chi phí theo số ngày: trang tổng + mỗi điểm đến × số ngày của tour (3/4/5) */
    const costHubSite = loadSite(lang, rootFor(costPath(lang)))
    pages.push([costPath(lang), () => buildContentPage(template, lang, l => costPath(l), costHubSite, {
        title: costHubSite.costHubTitle(),
        description: costHubSite.t('Bảng chi phí du lịch mỗi người cho 3, 4, 5 ngày ở từng điểm đến Việt Nam: lưu trú, ăn uống, đi lại, vé tham quan theo mức tiết kiệm và thoải mái.'),
        main: costHubSite.costHubPage(),
        image: ogImage(costHubSite, costHubSite.getDestination('hoi-an') || costHubSite.DESTINATIONS[0]),
        jsonLd: [{ '@type': 'ItemList', name: costHubSite.costHubTitle(),
            itemListElement: costHubSite.costPairs().filter(([, n]) => n === costHubSite.TOUR_LENGTHS[0])
                .map(([d, n], i) => ({ '@type': 'ListItem', position: i + 1, url: pageUrl(costPath(lang, d.id, n)), name: costHubSite.costTitle(d, n) })) }],
        crumbs: [home],
    }), costHubSite])
    const costSite = loadSite(lang, rootFor(costPath(lang, 'x', 3)))
    for (const [d, n] of costSite.costPairs()) {
        const rel = costPath(lang, d.id, n)
        pages.push([rel, () => buildContentPage(template, lang, l => costPath(l, d.id, n), costSite, {
            title: costSite.costTitle(d, n),
            description: costSite.costDescription(d, n),
            main: costSite.costPage(d, n),
            image: ogImage(costSite, d),
            jsonLd: [{ '@type': 'FAQPage', mainEntity: costSite.costFaq(d, n).map(([q, ans]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: ans } })) }],
            crumbs: [home, [costSite.t('Chi phí du lịch'), pageUrl(costPath(lang))], [d.name, pageUrl(destPath(lang, d.id))]],
        }), costSite])
    }
    /* Trekking: trang tổng + từng cung (menu đánh dấu "Trekking") */
    const trekTemplate = template.replace(' class="nav__link active-link"', ' class="nav__link"')
        .replace('href="trekking/index.html" class="nav__link"', 'href="trekking/index.html" class="nav__link active-link"')
    const faqLd = pairs => ({ '@type': 'FAQPage', mainEntity: pairs.map(([q, ans]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: ans } })) })
    const trekHubSite = loadSite(lang, rootFor(trekPath(lang)))
    pages.push([trekPath(lang), () => buildContentPage(trekTemplate, lang, l => trekPath(l), trekHubSite, {
        title: trekHubSite.trekHubTitle(),
        description: trekHubSite.t('{count} cung trekking từ dễ đến rất khó, mỗi cung có quãng đường, độ cao, mùa đẹp, lịch trình từng ngày, chi phí và quy định cần biết.', { count: trekHubSite.TREKS.length }),
        main: trekHubSite.trekHubPage(),
        image: ogImage(trekHubSite, trekHubSite.getDestination('sa-pa') || trekHubSite.DESTINATIONS[0]),
        jsonLd: [{ '@type': 'ItemList', name: trekHubSite.trekHubTitle(),
            itemListElement: trekHubSite.TREKS.map((x, i) => ({ '@type': 'ListItem', position: i + 1, url: pageUrl(trekPath(lang, x.id)), name: trekHubSite.pickLang(x.name) })) }],
        crumbs: [home],
    }), trekHubSite])
    const trekSite = loadSite(lang, rootFor(trekPath(lang, 'x')))
    for (const tr of trekSite.TREKS) {
        pages.push([trekPath(lang, tr.id), () => buildContentPage(trekTemplate, lang, l => trekPath(l, tr.id), trekSite, {
            title: trekSite.trekTitle(tr),
            description: trekSite.trekDescription(tr),
            main: trekSite.trekPage(tr),
            image: ogImage(trekSite, trekSite.getDestination(tr.near[0])),
            jsonLd: [faqLd(trekSite.trekFaq(tr))],
            crumbs: [home, [trekSite.t('Trekking'), pageUrl(trekPath(lang))]],
        }), trekSite])
    }
    /* Tour & combo: trang tổng + từng tour (menu đánh dấu "Tour") */
    const tourTemplate = template.replace(' class="nav__link active-link"', ' class="nav__link"')
        .replace('href="tour/index.html" class="nav__link"', 'href="tour/index.html" class="nav__link active-link"')
    const tourHubSite = loadSite(lang, rootFor(tourPath(lang)))
    pages.push([tourPath(lang), () => buildContentPage(tourTemplate, lang, l => tourPath(l), tourHubSite, {
        title: tourHubSite.tourHubTitle(),
        description: tourHubSite.t('{count} tour trọn gói từ {min} đến {max} ngày: lịch trình từng ngày, điểm tham quan kèm giá vé, chi phí ước tính và link đặt phòng.', { count: tourHubSite.TOUR_PACKAGES.length, ...tourHubSite.tourDayRange() }),
        main: tourHubSite.tourHubPage(),
        image: ogImage(tourHubSite, tourHubSite.getDestination('phu-quoc') || tourHubSite.DESTINATIONS[0]),
        jsonLd: [{ '@type': 'ItemList', name: tourHubSite.tourHubTitle(),
            itemListElement: tourHubSite.TOUR_PACKAGES.map((x, i) => ({ '@type': 'ListItem', position: i + 1, url: pageUrl(tourPath(lang, x.id)), name: tourHubSite.pickLang(x.name) })) }],
        crumbs: [home],
    }), tourHubSite])
    const tourSite = loadSite(lang, rootFor(tourPath(lang, 'x')))
    for (const tp of tourSite.TOUR_PACKAGES) {
        pages.push([tourPath(lang, tp.id), () => buildContentPage(tourTemplate, lang, l => tourPath(l, tp.id), tourSite, {
            title: tourSite.tourTitle(tp),
            description: tourSite.tourDescription(tp),
            main: tourSite.tourPage(tp),
            image: ogImage(tourSite, tourSite.getDestination(tp.dest)),
            jsonLd: [tourSite.tourJsonLd(tp, pageUrl(tourPath(lang, tp.id)))],
            crumbs: [home, [tourSite.t('Tour & combo'), pageUrl(tourPath(lang))]],
        }), tourSite])
    }
    /* So sánh điểm đến: bảng dựng sẵn mọi điểm, guide.js hiện 2 – 3 cột theo ?d= */
    const compareSite = loadSite(lang, rootFor(comparePath(lang)))
    pages.push([comparePath(lang), () => buildContentPage(template.replace(' class="nav__link active-link"', ' class="nav__link"'), lang, comparePath, compareSite, {
        title: compareSite.compareTitle(),
        description: compareSite.t('Chọn 2 – 3 điểm đến để xem cạnh nhau: chi phí 3 ngày, tháng đẹp, đường đi từ Hà Nội và TP. Hồ Chí Minh, điểm nhấn, đặc sản.'),
        main: compareSite.comparePage(),
        image: ogImage(compareSite, compareSite.getDestination('phu-quoc')),
        jsonLd: [],
        crumbs: [home],
    }), compareSite])
    /* Chính sách bảo mật: nội dung theo cấu hình thật lúc build (đo lượt xem, form, trợ lý, bình luận) */
    const privacySite = loadSite(lang, rootFor(privacyPath(lang)))
    pages.push([privacyPath(lang), () => buildContentPage(template.replace(' class="nav__link active-link"', ' class="nav__link"'), lang, privacyPath, privacySite, {
        title: privacySite.privacyTitle(),
        description: privacySite.t('Việt Travel lưu gì trên máy bạn, đo lượt xem thế nào, dùng dịch vụ bên ngoài nào và cách liên hệ, yêu cầu xóa.'),
        main: privacySite.privacyPage({ analytics: Boolean(WEB_ANALYTICS_TOKEN) }),
        image: `${SITE_URL}assets/img/og/hoi-an.jpg`,
        jsonLd: [],
        crumbs: [home],
    }), privacySite])
    /* Trang tin cậy: giới thiệu, cam kết, tiêu chí badge, cách tính chi phí */
    const trustSite = loadSite(lang, rootFor(trustPath(lang, 'x')))
    for (const { slug } of trustSite.TRUST_PAGES) {
        pages.push([trustPath(lang, slug), () => buildContentPage(template.replace(' class="nav__link active-link"', ' class="nav__link"'), lang, l => trustPath(l, slug), trustSite, {
            title: trustSite.trustTitle(slug),
            description: trustSite.trustDescription(slug),
            main: trustSite.trustPage(slug),
            image: `${SITE_URL}assets/img/og/hoi-an.jpg`,
            jsonLd: slug === 've-chung-toi' ? [{ '@type': 'AboutPage', name: trustSite.trustTitle(slug), url: pageUrl(trustPath(lang, slug)),
                about: { '@type': 'Organization', name: 'Việt Travel', url: SITE_URL, logo: `${SITE_URL}assets/img/icons/icon-512.png` } }] : [],
            crumbs: [home],
        }), trustSite])
    }
    const festSite = loadSite(lang, rootFor(festivalPath(lang)))
    const festPicks = festSite.festivalGroups().flatMap(([, list]) => list)
    /* Menu: đánh dấu "Lễ hội" thay cho "Cẩm nang" (mẫu guide.html) */
    const festTemplate = template.replace(' class="nav__link active-link"', ' class="nav__link"')
        .replace('href="le-hoi/index.html" class="nav__link"', 'href="le-hoi/index.html" class="nav__link active-link"')
    pages.push([festivalPath(lang), () => buildContentPage(festTemplate, lang, festivalPath, festSite, {
        title: festSite.festivalTitle(),
        description: festSite.t('Lễ hội truyền thống, mùa hoa, mùa lúa chín, dịp nghỉ lễ đông khách và thời tiết cần lưu ý – sắp theo tháng để bạn chọn đúng thời điểm vui chơi.'),
        main: festSite.festivalPage(),
        image: `${SITE_URL}assets/img/og/hoi-an.jpg`,
        jsonLd: [{ '@type': 'ItemList', name: festSite.festivalTitle(),
            itemListElement: festPicks.map((e, i) => ({ '@type': 'ListItem', position: i + 1, name: festSite.pickLang(e.name) })) },
        ...festSite.festivalEventsLd(pageUrl(festivalPath(lang)), BUILD_DAY)],
        crumbs: [home],
    }), festSite])
    return pages
}

/*
 * <lastmod> là ngày nội dung trang thực sự đổi (Google bỏ qua lastmod nếu trang nào cũng mang ngày build).
 * Mỗi dòng kèm chú thích <!-- h:… --> = dấu vân tay nội dung trang (bỏ mã băm gói JS/CSS, phiên bản service worker);
 * build lại mà dấu vân tay không đổi thì giữ ngày cũ trong sitemap.xml hiện có – build ngày nào cũng ra cùng kết quả.
 */
const SITEMAP_LINE = /<loc>([^<]+)<\/loc><lastmod>([\d-]+)<\/lastmod><\/url><!-- h:(\w+) -->/g
const pageFingerprint = rel => crypto.createHash('md5')
    .update(read(rel).replace(/assets\/js\/dist\/\w+\.js|assets\/css\/site-\w+\.css/g, ''))
    .digest('hex').slice(0, 12)

function buildSitemap(site, today = new Date().toISOString().slice(0, 10)) {
    const previous = new Map()
    if (fs.existsSync(path.join(ROOT, 'sitemap.xml'))) {
        for (const [, loc, date, hash] of read('sitemap.xml').matchAll(SITEMAP_LINE)) previous.set(loc, { date, hash })
    }
    const rels = Object.keys(LANGS).flatMap(lang =>
        [homePath(lang), plannerPath(lang), guidePath(lang), ...site.GUIDES.map(g => guidePath(lang, g.slug)),
            ...site.DESTINATIONS.map(d => destPath(lang, d.id)), ...exploreRels(lang)]).filter(rel => !isUntranslated(rel))
    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${rels.map(rel => {
        const loc = pageUrl(rel)
        const hash = pageFingerprint(rel)
        const old = previous.get(loc)
        return `  <url><loc>${loc}</loc><lastmod>${old && old.hash === hash ? old.date : today}</lastmod></url><!-- h:${hash} -->`
    }).join('\n')}
</urlset>
`
}

const exploreRels = lang => explorePages(read('guide.html'), lang).map(([rel]) => rel)

/* Đổi VERSION của service worker theo nội dung tài nguyên để trình duyệt tải bản mới */
/* Gồm tài nguyên tải sẵn trong sw.js và mọi file CSS/JS (kể cả file chỉ được lưu khi mở trang) */
function updateServiceWorkerVersion(sw) {
    const listed = [...sw.matchAll(/'\.\/([^']+\.(?:css|js|html|webmanifest))'/g)].map(m => m[1])
    const walk = dir => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap(e =>
        e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.(?:css|js)$/.test(e.name) ? [`${dir}/${e.name}`] : [])
    const assets = [...new Set([...listed, ...walk('assets/js'), ...walk('assets/css')])].sort()
    const hash = crypto.createHash('md5')
    assets.forEach(file => hash.update(read(file)))
    return sw.replace(/const VERSION = '[^']*'/, `const VERSION = '${hash.digest('hex').slice(0, 10)}'`)
}

/*==================== GỘP & NÉN SCRIPT ====================*/
/*
 * Mỗi chuỗi thẻ <script defer src="assets/js/..."> liền nhau trong trang đã build được gộp thành một
 * file nén assets/js/dist/<hash>.js (cùng nội dung → cùng file, trang giống nhau dùng chung).
 * Các script là script thường dùng chung phạm vi toàn cục nên nối theo đúng thứ tự là tương đương.
 * Dữ liệu riêng từng điểm đến (data/dest/<id>.js) giữ file riêng để "Tải về dùng offline" lưu theo điểm.
 * Rút gọn theo trang: bỏ bảng dịch HTML tĩnh (chỉ build dùng) và bản dịch lịch trình khi trang không
 * nạp itineraries.js (trang điểm đến lấy lịch trình + bản dịch của riêng nó trong data/dest/<id>.js).
 * Nhờ vậy mọi trang điểm đến cùng ngôn ngữ dùng chung một bundle (trình duyệt chỉ tải một lần).
 */
const DIST_DIR = 'assets/js/dist'
/*
 * Giữ bundle của KEEP_GENERATIONS lần build khác nhau gần nhất. Ngay sau deploy, bộ nhớ đệm (Cloudflare, trình duyệt,
 * service worker) còn trang HTML cũ vài phút – trang cũ gọi bundle cũ; xóa ngay thì trang đó mất JS / CSS (lỗi 404).
 * Danh sách thế hệ ghi ở assets/js/dist/generations.json (được commit cùng bundle).
 */
const KEEP_GENERATIONS = 3
const GENERATIONS_FILE = `${DIST_DIR}/generations.json`
function pruneBundles(current) {
    let generations = []
    try { generations = JSON.parse(read(GENERATIONS_FILE)).generations || [] } catch { /* lần đầu: chưa có */ }
    const now = [...current].sort()
    generations = [now, ...generations.filter(g => JSON.stringify(g) !== JSON.stringify(now))]
    generations = generations.slice(0, KEEP_GENERATIONS)
    const keep = new Set(generations.flat())
    const existing = [
        ...(fs.existsSync(path.join(ROOT, DIST_DIR)) ? fs.readdirSync(path.join(ROOT, DIST_DIR)).filter(f => f.endsWith('.js')).map(f => `${DIST_DIR}/${f}`) : []),
        ...fs.readdirSync(path.join(ROOT, CSS_DIR)).filter(f => /^site-\w+\.css$/.test(f)).map(f => `${CSS_DIR}/${f}`),
    ]
    existing.filter(rel => !keep.has(rel)).forEach(rel => fs.rmSync(path.join(ROOT, rel)))
    write(GENERATIONS_FILE, `${JSON.stringify({ note: 'Sinh bởi tools/build.js – bundle của các lần build gần nhất (mới nhất trước), file ngoài danh sách bị xóa', generations }, null, 2)}\n`)
}
const bundles = new Map()

/* LOCAL_IMAGES dạng gọn: chỉ lưu tên gốc + kích thước, đường dẫn 3 cỡ dựng lại trên trình duyệt (~64 KB → ~25 KB) */
const HERO_KEYS = { md: 1280, xl: 1600 }
function compactLocalImages(images) {
    const compact = {}
    const full = {}
    for (const [file, e] of Object.entries(images)) {
        const base = (e.lg || '').match(/^assets\/img\/wiki\/(.+)-1920\.webp$/)
        const extra = Object.keys(e).filter(k => !['xs', 'sm', 'lg', 'w', 'h'].includes(k))
        const hero = extra.length && extra.every(k => HERO_KEYS[k] && e[k] === `assets/img/wiki/${base?.[1]}-${HERO_KEYS[k]}.webp`)
        if (base && e.sm === `assets/img/wiki/${base[1]}-960.webp` && e.xs === `assets/img/wiki/${base[1]}-480.webp` && (!extra.length || hero)) {
            /* Phần tử thứ 4 (nếu có): các cỡ ảnh bìa trung gian, ví dụ "md,xl" */
            compact[file] = extra.length ? [base[1], e.w, e.h, extra.join(',')] : [base[1], e.w, e.h]
        } else {
            full[file] = e
        }
    }
    return `const LOCAL_IMAGES = (() => {
    const out = ${JSON.stringify(full)}
    const path = (base, size) => \`assets/img/wiki/\${base}-\${size}.webp\`
    const extra = ${JSON.stringify(HERO_KEYS)}
    Object.entries(${JSON.stringify(compact)}).forEach(([file, [base, w, h, more]]) => {
        out[file] = { xs: path(base, 480), sm: path(base, 960), lg: path(base, 1920), w, h }
        if (more) more.split(',').forEach(k => { out[file][k] = path(base, extra[k]) })
    })
    return out
})()`
}

/*
 * Quán / lưu trú / điểm tham quan lưu cặp [tiếng Việt, English]; trên trình duyệt chỉ đọc qua pickLang (chấp nhận
 * cả chuỗi) nên mỗi trang chỉ cần một ngôn ngữ. Giữ nguyên cặp ở tên điểm tham quan (link Google Maps dùng tên tiếng Việt).
 */
const monoPair = lang => pair => (Array.isArray(pair) && pair.length === 2 && pair.every(x => typeof x === 'string') ? pair[lang === 'vi' ? 0 : 1] || pair[0] : pair)
const monoSights = (days, lang, one = monoPair(lang)) => days.map(list => list.map(s => ({
    ...s,
    ...(s.note ? { note: one(s.note) } : {}),
    ...(s.about ? { about: one(s.about) } : {}),
    ...(s.duration ? { duration: one(s.duration) } : {}),
    ...(s.guide ? { guide: s.guide.map(one) } : {}),
    ...(s.cafe ? { cafe: { ...s.cafe, drink: one(s.cafe.drink) } } : {}),
})))
const monoPlaces = (p, lang, one = monoPair(lang)) => ({
    ...p,
    getThere: one(p.getThere),
    eats: p.eats.map(e => ({ ...e, dish: one(e.dish) })),
    cafes: p.cafes.map(c => ({ ...c, drink: one(c.drink) })),
    stays: p.stays.map(st => ({ ...st, area: one(st.area), note: one(st.note) })),
})
const mapValues = (obj, fn) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v)]))

/*
 * Trang lập kế hoạch không nạp sẵn quán / điểm tham quan / lịch trình của cả 34 điểm đến: planner.js tải
 * assets/js/data/plan/<lang>/<id>.json của các điểm trong kế hoạch khi cần (đã một ngôn ngữ, lịch trình đã dịch).
 */
const PLAN_DATA_DIR = 'assets/js/data/plan'

/*
 * Lễ hội & mùa đặc sắc trong tháng ở trang chủ: không gộp data/events.js (~16 KB gzip) vào gói JS trang chủ,
 * build ghi sẵn các sự kiện cần dùng (đã một ngôn ngữ) vào assets/js/data/home-events/<lang>.json,
 * trang chủ tải khi người xem cuộn gần tới mục "Đi đâu tháng này" (window.HOME_EVENTS – assets/js/home.js).
 */
const HOME_EVENTS_DIR = 'assets/js/data/home-events'
function homeEventsFile(site) {
    const icons = Object.fromEntries(Object.entries(site.EVENT_TYPES).map(([type, v]) => [type, v.icon]))
    const events = site.EVENTS.filter(e => e.where !== 'all' && e.months?.length !== 12).map(e => ({
        name: site.pickLang(e.name), desc: site.pickLang(e.desc), type: e.type, where: e.where,
        ...(e.months ? { months: e.months } : { dates: e.dates }),
    }))
    return JSON.stringify({ icons, events }) + '\n'
}
const isPlannerPage = pageFiles => pageFiles.includes('assets/js/planner.js')
const planDataFile = (site, lang, id) => JSON.stringify({
    places: monoPlaces(site.PLACES[id], lang),
    sights: monoSights(site.SIGHTS[id], lang),
    itinerary: site.ITINERARIES[id],
})

function monolingualData(file, site, lang, lazy) {
    const one = monoPair(lang)
    if (file === 'assets/js/data/sights.js') return `const SIGHTS = ${lazy ? '{}' : JSON.stringify(mapValues(site.SIGHTS, days => monoSights(days, lang)))}`
    const stayTypes = mapValues(site.STAY_TYPES, one)
    const transport = { ...site.TRANSPORT, ports: site.TRANSPORT.ports.map(port => ({ ...port, name: one(port.name) })) }
    const places = lazy ? {} : mapValues(site.PLACES, p => monoPlaces(p, lang))
    return `const STAY_TYPES = ${JSON.stringify(stayTypes)}\nconst TRANSPORT = ${JSON.stringify(transport)}\nconst PLACES = ${JSON.stringify(places)}`
}

/*
 * Chuỗi chỉ dùng khi build (trang khám phá, chi phí, tour… do *-render.js sinh sẵn HTML) không cần có trong gói bản dịch
 * tải về trình duyệt: chỉ giữ chuỗi xuất hiện trong mã JS mà các mẫu trang nạp (home / destination / planner / guide.html).
 * Lời khuyên "Đi có trách nhiệm" có trong destination-render.js nhưng chỉ trang động tiếng Việt dùng → cũng bỏ.
 */
let browserCode = null
function browserSource() {
    if (browserCode === null) {
        const files = new Set(['home.html', 'destination.html', 'planner.html', 'guide.html'].flatMap(f =>
            [...read(f).matchAll(/<script defer src="(assets\/js\/[^"]+\.js)"><\/script>/g)].map(m => m[1])))
        browserCode = [...files].map(f => read(f)).join('\n').replace(/\\(['"])/g, '$1')
    }
    return browserCode
}
const uiCache = new WeakMap()
const withoutBuildOnly = (ui = {}, site) => {
    if (!uiCache.has(ui)) {
        const tips = new Set(Object.values(site.RESPONSIBLE_TIPS).flat().map(([, text]) => text))
        const code = browserSource()
        uiCache.set(ui, Object.fromEntries(Object.entries(ui).filter(([k]) => !tips.has(k) && code.includes(k))))
    }
    return uiCache.get(ui)
}

/*
 * Trường điểm đến chỉ dùng khi vẽ toàn bộ trang điểm đến (lúc build, hoặc trang động destination.html?id= – trang này
 * nạp file dữ liệu đầy đủ, không qua gói): bỏ khỏi gói JS của trang đã build, cả dữ liệu gốc lẫn bản dịch.
 * Điểm nhấn + tên trải nghiệm chỉ ô tìm kiếm ở trang chủ (home.js) dùng.
 */
const BUILD_ONLY_DEST_FIELDS = ['description', 'tips', 'bestTime']
const isHomePage = pageFiles => pageFiles.includes('assets/js/home.js')
function slimDestination(d, home) {
    const out = { ...d }
    BUILD_ONLY_DEST_FIELDS.forEach(k => delete out[k])
    if (!home) {
        delete out.highlights
        delete out.activities
    } else if (Array.isArray(out.activities)) {
        out.activities = out.activities.map(a => (a && a.title ? { title: a.title } : {}))
    }
    return out
}

function scriptSource(file, site, pageFiles) {
    if (file === 'assets/js/data/local-images.js') return compactLocalImages(site.LOCAL_IMAGES)
    if (file === 'assets/js/data/destinations.js') {
        const code = read(file)
        const out = code.replace(/^const DESTINATIONS = (.*)$/m, (_, json) =>
            `const DESTINATIONS = ${JSON.stringify(JSON.parse(json).map(d => slimDestination(d, isHomePage(pageFiles))))}`)
        if (out === code) throw new Error('destinations.js: không tìm thấy dòng const DESTINATIONS = [...]')
        return out
    }
    if (file === 'assets/js/data/places.js' || file === 'assets/js/data/sights.js') return monolingualData(file, site, siteLangs.get(site), isPlannerPage(pageFiles))
    if (file === 'assets/js/data/itineraries.js' && isPlannerPage(pageFiles)) return `const TOUR_LENGTHS = ${JSON.stringify(site.TOUR_LENGTHS)}\nconst ITINERARIES = {}`
    if (file === 'assets/js/data/en.js') {
        /* Bản tiếng Anh gốc (trang ko/zh/ja: i18n.js tự phủ bản dịch riêng lên trên trình duyệt) */
        const { html, itineraries, ...en } = loadSite('en', '').TRANSLATION_EN
        const local = site.TRANSLATION_LOCAL
        if (local) {
            /* Bỏ chuỗi tiếng Anh đã có bản dịch riêng (không bao giờ hiện); giữ phần bản dịch không có (vd. giá món ăn) */
            const covered = (a, b) => (a && typeof a === 'object'
                ? b != null && typeof b === 'object' && Object.keys(a).every(k => covered(a[k], b[k]))
                : b !== undefined)
            const omit = (obj, over = {}) => Object.fromEntries(Object.entries(obj).filter(([k, v]) => !covered(v, over[k])))
            ;['ui', 'regions', 'categories'].forEach(k => { en[k] = omit(en[k], local[k]) })
            en.destinations = Object.fromEntries(Object.entries(en.destinations).map(([id, d]) => [id, omit(d, local.destinations[id])]))
        }
        en.ui = withoutBuildOnly(en.ui, site)
        en.destinations = mapValues(en.destinations, d => slimDestination(d, isHomePage(pageFiles)))
        const withPlans = pageFiles.includes('assets/js/data/itineraries.js') && !isPlannerPage(pageFiles)
        return `const TRANSLATION_EN = ${JSON.stringify({ ...en, itineraries: withPlans ? itineraries : {} })}`
    }
    if (file.startsWith('assets/js/data/i18n/')) {
        /* Giữ tên ngày của lịch trình (nhỏ); sáng / chiều / tối nằm trong data/dest/<lang>/<id>.js của từng trang điểm đến.
           Bỏ bảng dịch HTML tĩnh */
        const { html, ...local } = site.TRANSLATION_LOCAL
        const titles = mapValues(local.itineraries || {}, plan => ({ days: plan.days.map(day => ({ title: day.title })) }))
        const destinations = mapValues(local.destinations || {}, d => slimDestination(d, isHomePage(pageFiles)))
        return `const TRANSLATION_LOCAL = ${JSON.stringify({ ...local, ui: withoutBuildOnly(local.ui, site), destinations, itineraries: titles })}`
    }
    /* Trang điểm đến tĩnh (có data/dest/<id>.js riêng): lời khuyên "Đi có trách nhiệm" đã nằm trong HTML */
    if (file === 'assets/js/destination-render.js' && pageFiles.some(isOwnFile)) {
        const code = read(file)
        const out = code.replace(/(\/\* build:responsible-tips[^\n]*\n)const RESPONSIBLE_TIPS = \{[\s\S]*?\n\}\n(?=\/\* \/build:responsible-tips \*\/)/, '$1const RESPONSIBLE_TIPS = {}\n')
        if (out === code) throw new Error('destination-render.js: không tìm thấy khối build:responsible-tips')
        return out
    }
    return read(file)
}

function bundleFile(files, site, pageFiles) {
    const code = files.map(f => `/* ${f} */\n${scriptSource(f, site, pageFiles)}`).join('\n;\n')
    const { code: min } = esbuild.transformSync(code, { minify: true, legalComments: 'none', charset: 'utf8' })
    const rel = `${DIST_DIR}/${crypto.createHash('md5').update(min).digest('hex').slice(0, 10)}.js`
    bundles.set(rel, min)
    return rel
}

const isOwnFile = src => src.startsWith(`${DEST_DATA_DIR}/`)

/* Cloudflare Web Analytics – chỉ tải beacon trên tên miền thật (xem WEB_ANALYTICS_TOKEN trong tools/lib.js) */
function analyticsScript() {
    if (!WEB_ANALYTICS_TOKEN) return ''
    const host = new URL(SITE_URL).hostname
    const beacon = JSON.stringify({ token: WEB_ANALYTICS_TOKEN })
    return `<script>if(location.hostname===${JSON.stringify(host)}){var b=document.createElement('script');b.defer=true;` +
        `b.src='https://static.cloudflareinsights.com/beacon.min.js';b.setAttribute('data-cf-beacon',${JSON.stringify(beacon)});document.head.appendChild(b)}</script>`
}

function bundleScripts(html, siteRoot, site) {
    html = html.replace('</body>', `${analyticsScript()}\n</body>`)
    html = bundleStyles(applyTheme(html), siteRoot)
    const pageFiles = [...html.matchAll(/<script defer src="([^"]+)"><\/script>/g)].map(m => m[1].slice(siteRoot.length))
    /* Một chuỗi script liền nhau (cho phép chú thích HTML xen giữa – chú thích bị bỏ) */
    return html.replace(/(?:<script defer src="[^"]+"><\/script>\s*(?:<!--[\s\S]*?-->\s*)*)+/g, (run, offset) => {
        const trailing = run.match(/\s*$/)[0]
        const srcs = [...run.matchAll(/src="([^"]+)"/g)].map(m => m[1])
        if (!srcs.every(src => src.startsWith(`${siteRoot}assets/js/`))) return run
        const rels = srcs.map(src => src.slice(siteRoot.length))
        const groups = []
        rels.forEach(rel => {
            if (isOwnFile(rel)) groups.push({ own: rel })
            else if (groups.length && !groups[groups.length - 1].own) groups[groups.length - 1].files.push(rel)
            else groups.push({ files: [rel] })
        })
        const indent = (html.slice(0, offset).match(/[ \t]*$/) || [''])[0]
        return groups.map(g => `<script defer src="${siteRoot}${g.own || bundleFile(g.files, site, pageFiles)}"></script>`)
            .join(`\n${indent}`) + trailing
    })
}

/*
 * CSS: các <link rel="stylesheet"> liền nhau trỏ tới assets/css/ được gộp + nén thành assets/css/site-<hash>.css
 * (đặt cùng thư mục để đường dẫn url(../fonts/...) giữ nguyên).
 */
const CSS_DIR = 'assets/css'

function bundleStyles(html, siteRoot) {
    return html.replace(/(?:<link rel="stylesheet" href="[^"]+">\s*)+/g, (run, offset) => {
        const trailing = run.match(/\s*$/)[0]
        const hrefs = [...run.matchAll(/href="([^"]+)"/g)].map(m => m[1])
        if (hrefs.length < 2 || !hrefs.every(h => h.startsWith(`${siteRoot}${CSS_DIR}/`))) return run
        const code = hrefs.map(h => read(h.slice(siteRoot.length))).join('\n') + themeCss()
        const { code: min } = esbuild.transformSync(code, { loader: 'css', minify: true, legalComments: 'none', charset: 'utf8' })
        const rel = `${CSS_DIR}/site-${crypto.createHash('md5').update(min).digest('hex').slice(0, 10)}.css`
        bundles.set(rel, min)
        return `<link rel="stylesheet" href="${siteRoot}${rel}">${trailing}`
    })
}

/* CSS + script trang chủ (tiếng Việt) để service worker tải sẵn: ghi vào khối build:core-assets của sw.js */
function updateCoreAssets(sw, homeHtml) {
    const assets = [...homeHtml.matchAll(/<(?:script defer src|link rel="stylesheet" href)="([^"]+)"/g)].map(m => `    './${m[1]}',`)
    return sw.replace(/(\/\* build:core-assets \*\/)[\s\S]*?(\n\s*\/\* \/build:core-assets \*\/)/, `$1\n${assets.join('\n')}$2`)
}

/*
 * Chỉ mục ô tìm kiếm (assets/js/data/search-<lang>.json, search.js tải khi mở ô tìm):
 * mỗi mục { t: loại, n: tên, s: dòng phụ, u: đường dẫn từ gốc site, k: từ khóa đã bỏ dấu }.
 * "Hội An ăn gì" → mục ẩm thực của điểm đến; "Phú Quốc 3 ngày" → tour (từ khóa có "3 ngay 2 dem").
 */
const plainText = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
function buildSearchIndex(lang) {
    const site = loadSite(lang, '')
    const folder = rel => rel.replace(/index\.html$/, '')
    const kw = (...parts) => plainText(parts.flat().join(' '))
    const items = []
    for (const d of site.DESTINATIONS) {
        const url = folder(destPath(lang, d.id))
        /* b: badge xanh (tối đa 2 icon cạnh kết quả) – cùng điều kiện với badge trên thẻ */
        const green = site.destGreen(d.id)
        const b = [green.certified && 'certified', green.community && 'community', green.eco && 'eco', site.railStationOf(d.id) && 'rail'].filter(Boolean).slice(0, 2)
        items.push({ t: 'dest', n: d.name, s: `${d.province} · ${site.REGIONS[d.region]}`, u: url, ...(b.length ? { b } : {}),
            k: kw(d.name, d.province, d.tagline, d.categories.map(c => site.CATEGORIES[c]), d.foods.map(f => f.name)) })
        items.push({ t: 'food', n: site.t('{name}: ăn gì?', { name: d.name }), s: d.foods.slice(0, 4).map(f => f.name).join(', '), u: `${url}#food`,
            k: kw(d.name, d.province, d.foods.map(f => f.name), 'an gi am thuc mon ngon dac san food eat what to eat', site.t('ăn gì')) })
    }
    for (const tp of site.TOUR_PACKAGES) {
        const nights = tp.days - 1
        const b = site.tourGreenKeys(tp).slice(0, 2)
        items.push({ t: 'tour', n: site.pickLang(tp.name), s: `${site.tourStopNames(tp)} · ${site.tourDaysText(tp)} · ${site.priceRange(site.tourCost(tp).total)}`, u: folder(tourPath(lang, tp.id)), ...(b.length ? { b } : {}),
            k: kw(tp.name, site.tourStopNames(tp), site.pickLang(site.TOUR_STYLES[tp.style].label), `${tp.days}ngay ${nights} dem ${tp.days}n${nights}d tour combo`, site.tourDaysText(tp)) })
    }
    for (const tr of site.TREKS) {
        items.push({ t: 'trek', n: site.pickLang(tr.name), s: `${site.pickLang(tr.province)} · ${site.pickLang(site.TREK_LEVELS[tr.level].label)}`, u: folder(trekPath(lang, tr.id)),
            k: kw(tr.name, tr.province, 'trekking leo nui hiking', site.pickLang(site.TREK_LEVELS[tr.level].label), site.REGIONS[tr.region], tr.summit ? `${tr.summit}m` : '') })
    }
    /* Chủ đề (loại hình, vùng miền) → trang chu-de/<slug>/ có danh sách điểm đến */
    for (const theme of site.themeList()) {
        const n = site.DESTINATIONS.filter(d => (theme.kind === 'region' ? d.region === theme.key : d.categories.includes(theme.key))).length
        items.push({ t: 'topic', n: theme.label, s: site.t('{n} điểm đến', { n }), u: folder(themePath(lang, theme.slug)), k: kw(theme.label, theme.kind === 'region' ? 'mien vung region' : 'loai hinh') })
    }
    for (const g of site.GUIDES) items.push({ t: 'guide', n: site.pickLang(g.title), s: site.pickLang(g.summary).slice(0, 90), u: folder(guidePath(lang, g.slug)), k: kw(g.title, g.summary) })
    for (let m = 1; m <= 12; m++) {
        items.push({ t: 'page', n: site.t('Đi đâu tháng {m}?', { m: site.monthLabel(m) }), s: site.t('Điểm đến, lễ hội, tour đẹp trong tháng'), u: folder(monthPath(lang, m)),
            k: kw(`thang ${m} month ${m}`, site.monthLabel(m), site.t('Đi đâu tháng {m}?', { m: site.monthLabel(m) })) })
    }
    items.push(
        { t: 'page', n: site.t('Tour & combo'), s: site.t('Lịch trình 1 – 7 ngày, chi phí ước tính'), u: folder(tourPath(lang)), k: kw('tour combo tron goi package', site.t('Tour & combo')) },
        { t: 'page', n: site.t('Trekking'), s: site.t('Cung đường, độ khó, quy định'), u: folder(trekPath(lang)), k: kw('trekking leo nui hiking', site.t('Trekking')) },
        { t: 'page', n: site.t('Lên kế hoạch'), s: site.t('Ghép nhiều điểm đến, tính chi phí'), u: folder(plannerPath(lang)), k: kw('ke hoach lich trinh planner plan', site.t('Lên kế hoạch')) },
        { t: 'page', n: site.t('Lễ hội'), s: site.t('Lịch lễ hội cả năm'), u: folder(festivalPath(lang)), k: kw('le hoi festival su kien', site.t('Lễ hội')) },
    )
    return items
}

/*
 * Dựng thử (không ghi file) mọi trang ko / zh / ja thuộc UNTRANSLATED_DIRS, ghi lại chuỗi pickLang phải dùng tiếng Anh.
 * Trả về { <lang>: { pages: { <rel>: [chuỗi tiếng Việt…] }, strings: { <chuỗi tiếng Việt>: <bản tiếng Anh> } } }
 * và đặt untranslatedPages cho isUntranslated().
 */
function probeTranslations(guideTemplate) {
    const result = {}
    const pages = new Set()
    /* Tên, mô tả điểm tham quan / quán / chỗ ở (sights.json, places.json) dùng chung với trang điểm đến và giá vé – các trang
       đó vẫn index khi phần này hiện tiếng Anh, nên không tính là thiếu (vẫn dịch được qua CONTENT_LOCAL) */
    const shared = new Set(['sights', 'places'].flatMap(f => [...pairsOf(JSON.parse(read(`data/${f}.json`))).keys()]))
    for (const lang of PARTIAL_LANGS) {
        const out = result[lang] = { pages: {}, strings: {} }
        const guideSite = loadSite(lang, '')
        const builders = [
            [guidePath(lang), () => buildGuidePage(guideTemplate, lang, '', loadSite(lang, rootFor(guidePath(lang)))), loadSite(lang, rootFor(guidePath(lang)))],
            ...guideSite.GUIDES.map(g => {
                const site = loadSite(lang, rootFor(guidePath(lang, g.slug)))
                return [guidePath(lang, g.slug), () => buildGuidePage(guideTemplate, lang, g.slug, site), site]
            }),
            ...explorePages(guideTemplate, lang),
        ].filter(([rel]) => UNTRANSLATED_DIRS.includes(rel.split('/')[1]))
        for (const [rel, build, site] of builders) {
            site.CONTENT_MISSING.clear()
            build()
            const miss = [...site.CONTENT_MISSING].filter(([vi]) => !shared.has(vi))
            if (!miss.length) continue
            pages.add(rel)
            out.pages[rel] = miss.map(([vi]) => vi)
            miss.forEach(([vi, en]) => { out.strings[vi] = en })
        }
    }
    untranslatedPages = pages
    return result
}

/* Mọi cặp [vi, en] trong một giá trị → Map vi → en */
function pairsOf(value, pairs = new Map()) {
    if (Array.isArray(value)) {
        if (value.length === 2 && value.every(x => typeof x === 'string')) pairs.set(value[0], value[1])
        else value.forEach(v => pairsOf(v, pairs))
    } else if (value && typeof value === 'object') Object.values(value).forEach(v => pairsOf(v, pairs))
    return pairs
}

function main() {
    const destTemplate = read('destination.html')
    const homeTemplate = read('home.html')
    const plannerTemplate = read('planner.html')
    const guideTemplate = read('guide.html')
    for (const marker of ['<!-- build:grid -->', '<!-- build:alternate -->', '<details class="nav__lang"']) {
        if (!homeTemplate.includes(marker)) throw new Error(`home.html thiếu ${marker}`)
    }

    const missing = probeTranslations(guideTemplate)
    if (process.argv.includes('--missing')) {
        console.log(JSON.stringify(missing, null, 2))
        return
    }
    PARTIAL_LANGS.forEach(lang => {
        const pages = Object.keys(missing[lang].pages).length
        if (pages) console.log(`ℹ️  ${lang}: ${pages} trang còn chuỗi chưa dịch (noindex) – xem: node tools/build.js --missing`)
    })

    // Xóa trang cũ (điểm đến đã bị đổi tên/xóa)
    fs.rmSync(path.join(ROOT, PAGE_DIR), { recursive: true, force: true })
    Object.values(LANGS).filter(l => l.prefix).forEach(l => fs.rmSync(path.join(ROOT, l.prefix), { recursive: true, force: true }))
    fs.rmSync(path.join(ROOT, PLANNER_DIR), { recursive: true, force: true })
    fs.rmSync(path.join(ROOT, GUIDE_DIR), { recursive: true, force: true })
    fs.rmSync(path.join(ROOT, MONTH_DIR), { recursive: true, force: true })
    fs.rmSync(path.join(ROOT, THEME_DIR), { recursive: true, force: true })
    fs.rmSync(path.join(ROOT, FESTIVAL_DIR), { recursive: true, force: true })
    /* Trang trekking / tour đã xóa khỏi dữ liệu không còn sót lại trên site */
    for (const dir of ['trekking', 'tour', 'chinh-sach-bao-mat', 'so-sanh', 've-chung-toi', 'cam-ket', 'tieu-chi-badge', 'cach-tinh-chi-phi', 'ben-vung', 'minh-bach', 'chi-phi']) fs.rmSync(path.join(ROOT, dir), { recursive: true, force: true })
    fs.rmSync(path.join(ROOT, DEST_DATA_DIR), { recursive: true, force: true })
    /* Bundle JS / CSS cũ không xóa ở đây: pruneBundles() giữ lại vài thế hệ gần nhất (xem dưới) */

    let count = 0
    let explore = 0
    for (const lang of Object.keys(LANGS)) {
        const pageSite = loadSite(lang, rootFor(destPath(lang, 'x')))
        for (const d of pageSite.DESTINATIONS) {
            write(destPath(lang, d.id), bundleScripts(buildDestinationPage(destTemplate, lang, d, pageSite), rootFor(destPath(lang, d.id)), pageSite))
            if (lang === 'vi') write(`${DEST_DATA_DIR}/${d.id}.js`, destDataFile(d, pageSite, loadSite('en', '')))
            if (localItinerary(pageSite, d.id)) write(localDataPath(lang, d.id), localDataFile(pageSite, d.id))
            count++
        }
        const page = (rel, build) => {
            const site = loadSite(lang, rootFor(rel))
            write(rel, bundleScripts(build(site), rootFor(rel), site))
        }
        page(homePath(lang), site => buildHome(homeTemplate, lang, site))
        write(`${HOME_EVENTS_DIR}/${lang}.json`, homeEventsFile(loadSite(lang, '')))
        page(plannerPath(lang), site => buildPlanner(plannerTemplate, lang, site))
        const planSite = loadSite(lang, '')
        fs.rmSync(path.join(ROOT, PLAN_DATA_DIR, lang), { recursive: true, force: true })
        planSite.DESTINATIONS.forEach(d => write(`${PLAN_DATA_DIR}/${lang}/${d.id}.json`, planDataFile(planSite, lang, d.id)))
        page(guidePath(lang), site => buildGuidePage(guideTemplate, lang, '', site))
        for (const g of loadSite(lang, '').GUIDES) page(guidePath(lang, g.slug), site => buildGuidePage(guideTemplate, lang, g.slug, site))
        for (const [rel, build, site] of explorePages(guideTemplate, lang)) {
            write(rel, bundleScripts(build(), rootFor(rel), site))
            explore++
        }
        /* Bảng chi phí tải về (CSV) cạnh trang chi-phi/ */
        const costCsvSite = loadSite(lang, rootFor(costPath(lang)))
        write(costPath(lang).replace('index.html', costCsvSite.COST_CSV), costCsvSite.costCsv(SITE_URL))
    }

    /* Liên kết trong thông báo theo mùa phải trỏ tới trang có thật */
    SITE_CONFIG.seasons.forEach(season => {
        const link = season.banner && season.banner.link
        if (link && !link.startsWith('https://') && !fs.existsSync(path.join(ROOT, link))) {
            throw new Error(`data/site.json: mùa ${season.id} – liên kết ${link} không tồn tại`)
        }
    })

    for (const lang of Object.keys(LANGS)) write(`assets/js/data/search-${lang}.json`, JSON.stringify(buildSearchIndex(lang)))
    /* Chi phí 3 ngày 2 đêm / người [tiết kiệm, thoải mái] cho bộ lọc ngân sách ở trang chủ (trang chủ không nạp giá phòng) */
    const costSite = loadSite('vi', '')
    const CO2_HUBS = ['ha-noi', 'sai-gon', 'da-nang']
    write('assets/js/data/dest-costs.js', `/* Sinh bởi tools/build.js – chi phí 3 ngày 2 đêm / người [tiết kiệm, thoải mái], cùng cách tính tripCost */\nconst DEST_COSTS = ${JSON.stringify(Object.fromEntries(costSite.DESTINATIONS.map(d => [d.id, ['saving', 'comfort'].map(tier => costSite.tripCost(d.id, 3, tier).total)])))}\n/* Ga tàu hỏa gần điểm đến – badge và bộ lọc "Đi tàu được" */\nconst DEST_RAIL = ${JSON.stringify(Object.fromEntries(costSite.DESTINATIONS.filter(d => costSite.PLACES[d.id] && costSite.PLACES[d.id].rail).map(d => [d.id, costSite.PLACES[d.id].rail])))}\n/* CO₂e / người thấp nhất từ Hà Nội, TP.HCM, Đà Nẵng (kg, một chiều; null = chỉ có phương án tính một phần) – bộ lọc "Ít CO₂" */\nconst DEST_CO2 = ${JSON.stringify(Object.fromEntries(costSite.DESTINATIONS.map(d => [d.id, CO2_HUBS.map(h => costSite.minCo2From(h, d.id))])))}\n/* Chỗ ở xanh còn hiệu lực tới tháng (YYYY-MM): certified = chứng nhận bên thứ ba, community / eco = đánh giá Cộng đồng / Eco – badge và bộ lọc */\nconst DEST_GREEN = ${JSON.stringify(Object.fromEntries(costSite.DESTINATIONS.map(d => [d.id, costSite.destGreen(d.id)]).map(([id, g]) => [id, Object.fromEntries(Object.entries(g).filter(([, v]) => v))]).filter(([, g]) => Object.keys(g).length)))}\n`)
    bundles.forEach((code, rel) => write(rel, code))
    pruneBundles([...bundles.keys()])
    write('sitemap.xml', buildSitemap(loadSite('vi', '')))
    write('sw.js', updateServiceWorkerVersion(updateCoreAssets(read('sw.js'), read(homePath('vi')))))
    /* Biểu tượng tab trình duyệt theo màu mặc định (mùa có màu riêng thì script đầu trang thay bằng bản cùng màu) */
    write('assets/img/favicon.svg', `${logoSvg(SITE_CONFIG.theme.hue, SITE_CONFIG.theme.accentHue)}\n`)
    write('robots.txt', `User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${SITE_URL}sitemap.xml\n`)

    const n = Object.keys(LANGS).length
    console.log(`✅ Đã tạo ${count} trang điểm đến (${Object.keys(LANGS).join(' + ')}), ${n} trang chủ, ${n} trang kế hoạch, ${n * (1 + loadSite('vi', '').GUIDES.length)} trang cẩm nang, ${explore} trang khám phá (giá vé, theo tháng, chủ đề, lịch lễ hội), ${bundles.size} bundle JS/CSS, sitemap.xml, robots.txt`)
}

main()
