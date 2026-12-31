/* Tiện ích dùng chung cho các script trong thư mục tools/ */
const fs = require('fs')
const path = require('path')
const vm = require('vm')

const ROOT = path.join(__dirname, '..')
/* Địa chỉ chính của site (canonical, sitemap, og:image) – bản Cloudflare. GitHub Pages là bản sao trỏ canonical về đây. */
const SITE_URL = 'https://viet-travel.congtan5918.workers.dev/'

/* Nạp các file JS của trình duyệt vào một sandbox và lấy ra các biến toàn cục cần dùng */
function loadBrowserScripts(files, exportNames, globals = {}) {
    const context = { window: { ...globals }, URLSearchParams, URL, TextEncoder, ...globals }
    const code = files.map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n;\n')
    const exportCode = exportNames.map(n => `this.${n} = typeof ${n} !== 'undefined' ? ${n} : undefined`).join(';')
    vm.runInNewContext(`${code}\n;${exportCode}`, context)
    return context
}

function loadDestinations() {
    return loadBrowserScripts(['assets/js/data/destinations.js'], ['DESTINATIONS']).DESTINATIONS
}

/* Tất cả ảnh Commons được dùng trên site: Map<tên file, Set<nơi dùng>> */
function collectWikiFiles() {
    const files = new Map()
    const add = (file, where) => {
        if (!file) return
        ;(Array.isArray(file) ? file : [file]).forEach(f => {
            if (!files.has(f)) files.set(f, new Set())
            files.get(f).add(where)
        })
    }

    for (const d of loadDestinations()) {
        add(d.hero, `${d.id} (ảnh bìa)`)
        d.gallery.forEach(g => add(g.file, `${d.id} (gallery)`))
        d.foods.forEach(f => add(f.file, `${d.id} (món: ${f.name})`))
    }

    /* Ảnh điểm tham quan (data/sights.json – image) */
    const sightsFile = path.join(ROOT, 'data/sights.json')
    if (fs.existsSync(sightsFile)) {
        for (const [id, days] of Object.entries(JSON.parse(fs.readFileSync(sightsFile, 'utf8')).sights)) days.flat().forEach(s => add(s.image, `${id} (điểm: ${s.name[0]})`))
    }

    /* Ảnh các cung trekking (data/treks.json – images) */
    const treksFile = path.join(ROOT, 'data/treks.json')
    if (fs.existsSync(treksFile)) {
        JSON.parse(fs.readFileSync(treksFile, 'utf8')).treks.forEach(t => add(t.images, `trekking ${t.id}`))
    }

    /* Ảnh bìa trang chủ mặc định và theo mùa (data/site.json) */
    const site = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/site.json'), 'utf8'))
    add(site.hero.image, 'trang chủ (ảnh bìa)')
    site.seasons.forEach(s => s.hero && add(s.hero.image, `trang chủ (mùa ${s.id})`))

    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
    for (const [, attr] of html.matchAll(/data-wiki="([^"]+)"/g)) {
        attr.split('|').forEach(f => add(f.replace(/&quot;/g, '"'), 'index.html'))
    }
    return files
}

/* Tên file an toàn (không dấu, không khoảng trắng) */
function slugify(text) {
    return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd')
        .toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
        .slice(0, 80)
}

/*
 * Mã xác minh quyền sở hữu site (để trống = không thêm): Google Search Console → Thêm tài sản → Tiền tố URL →
 * phương thức "Thẻ HTML" → chép giá trị content="…"; Bing Webmaster Tools tương tự (thẻ msvalidate.01).
 */
const SITE_VERIFICATION = { google: 'vS11gL2tnYRiS5MSdh18Cg9JxExRDNbk_TXODQvFxd4', bing: '' }

/*
 * Cloudflare Web Analytics (không cookie): token của site trong Cloudflare → Web Analytics.
 * Build chèn vào mọi trang tĩnh; beacon chỉ tải khi trang chạy trên tên miền của SITE_URL
 * (không đếm bản GitHub Pages, máy local, test). Để trống = tắt. Đổi tên miền: thêm site mới trong Cloudflare + đổi token.
 */
const WEB_ANALYTICS_TOKEN = '21920acef23244ae86b2bf329b82871e'

module.exports = { ROOT, SITE_URL, SITE_VERIFICATION, WEB_ANALYTICS_TOKEN, loadBrowserScripts, loadDestinations, collectWikiFiles, slugify }
