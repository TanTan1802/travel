/*
 * Bộ đếm tổng hợp lượt dùng tính năng xanh của Việt Travel.
 * POST /metric  body {"e": "badge" | "green-filter" | "train-switch"} → cộng 1 vào khóa "YYYY-MM:<sự kiện>" trong KV METRICS.
 * GET  /metric  → số đếm tháng này và tháng trước (chỉ là con số tổng, không có dữ liệu cá nhân).
 * Không lưu IP, trang, thời điểm chính xác hay mã người dùng. Chưa gắn KV METRICS thì bỏ qua (204).
 */
export const METRIC_EVENTS = ['badge', 'green-filter', 'train-switch']

const monthKey = (date, back = 0) => {
    const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - back, 1))
    return d.toISOString().slice(0, 7)
}

export async function handleMetric(request, env, cors, now = new Date()) {
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (request.method === 'GET') {
        const months = [monthKey(now), monthKey(now, 1)]
        const counts = {}
        for (const m of months) {
            counts[m] = {}
            for (const e of METRIC_EVENTS) counts[m][e] = env.METRICS ? Number(await env.METRICS.get(`${m}:${e}`)) || 0 : 0
        }
        return json({ enabled: Boolean(env.METRICS), counts })
    }
    if (request.method !== 'POST') return json({ error: 'Chỉ nhận GET, POST.' }, 405)
    let e = ''
    try { e = JSON.parse((await request.text()).slice(0, 200)).e } catch { /* bỏ qua */ }
    if (!METRIC_EVENTS.includes(e)) return json({ error: 'Sự kiện không hợp lệ.' }, 400)
    if (env.METRICS) {
        /* Đọc – cộng – ghi: vài lượt trùng lúc có thể mất một lần đếm, chấp nhận được cho số liệu tham khảo */
        const key = `${monthKey(now)}:${e}`
        await env.METRICS.put(key, String((Number(await env.METRICS.get(key)) || 0) + 1))
    }
    return new Response(null, { status: 204, headers: cors })
}
