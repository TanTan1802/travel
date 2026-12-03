/*
 * Badge xanh sắp hết hạn: liệt kê chứng nhận (data/places.json → stays[].certifications) sẽ tự ẩn
 * trong tháng này hoặc tháng sau, để kịp xác minh lại tại nguồn và sửa tháng xác minh.
 * Badge tự ẩn sau 12 tháng kể từ tháng xác minh, hoặc khi quá tháng hết hạn (assets/js/components.js).
 * Chạy:  npm run check-badges             (--strict: có badge sắp hết hạn → mã lỗi 1)
 *        node tools/check-badges.js --months 2
 */
const fs = require('fs')
const path = require('path')
const { ROOT } = require('./lib')

const MAX_AGE = 12
const num = ym => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1
const ym = n => `${Math.floor(n / 12)}-${String(n % 12 + 1).padStart(2, '0')}`

function badgeStatus(places, now = new Date().toISOString().slice(0, 7), months = 1) {
    const rows = []
    Object.entries(places).forEach(([dest, p]) => (p.stays || []).forEach(s => (s.certifications || []).forEach(c => {
        const last = Math.min(num(c.verifiedAt) + MAX_AGE - 1, c.expires ? num(c.expires) : Infinity)
        rows.push({ dest, name: s.name || s.area[0], scheme: c.scheme, verifiedAt: c.verifiedAt, until: ym(last), left: last - num(now) })
    })))
    return {
        total: rows.length,
        expiring: rows.filter(r => r.left >= 0 && r.left <= months),
        hidden: rows.filter(r => r.left < 0),
    }
}

if (require.main === module) {
    const args = process.argv.slice(2)
    const months = args.includes('--months') ? Number(args[args.indexOf('--months') + 1]) : 1
    const places = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'places.json'), 'utf8')).places
    const { total, expiring, hidden } = badgeStatus(places, undefined, months)
    const line = r => `- ${r.dest} · ${r.name} · ${r.scheme} (xác minh ${r.verifiedAt}) → hiện tới hết ${r.until}`
    const summary = [
        '## Badge xanh',
        '',
        !total ? 'Chưa có chứng nhận nào trong dữ liệu.'
            : expiring.length ? `⚠ **${expiring.length}/${total}** badge sẽ tự ẩn trong ${months + 1} tháng tới – xác minh lại tại nguồn rồi sửa tháng xác minh (trang quản trị → Quán & lưu trú).`
                : `✅ Không có badge nào sắp hết hạn (${total} chứng nhận).`,
        '',
        ...expiring.map(line),
        ...(hidden.length ? ['', `Đã tự ẩn (${hidden.length}): xác minh lại hoặc xóa khỏi dữ liệu.`, ...hidden.map(line)] : []),
    ].join('\n')
    console.log(summary)
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n')
    if (args.includes('--strict') && expiring.length) process.exitCode = 1
}

module.exports = { badgeStatus }
