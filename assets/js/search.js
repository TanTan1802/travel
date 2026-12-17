/*==================== Ô TÌM KIẾM TOÀN SITE ====================*/
/*
 * Nút kính lúp trên thanh menu (mọi trang) mở hộp tìm. Chỉ mục assets/js/data/search-<lang>.json (sinh khi build)
 * chỉ tải lần đầu mở hộp. Tìm không dấu, theo đầu từ; mọi từ gõ vào phải khớp (không có thì lấy mục khớp nhiều nhất).
 * Phím tắt: "/" hoặc Ctrl / ⌘ + K; ↑ ↓ chọn, Enter mở, Esc đóng.
 */
/*==================== LÕI TÌM KIẾM (hàm thuần – test Node dùng chung, xem tests/data.test.js) ====================*/
const SearchCore = (() => {
    const plain = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    const BONUS = { dest: 3, topic: 3, tour: 2, food: 1, trek: 1, guide: 0, page: 0 }
    /* Từ trong câu tìm cho biết người dùng muốn loại kết quả nào ("tour …", "trekking …", "cẩm nang …") */
    const INTENT = [[/\b(tour|combo)\b/, 'tour'], [/\b(trekking|trek|leo nui|hiking)\b/, 'trek'], [/\b(cam nang|kinh nghiem|guide)\b/, 'guide']]
    const FOOD = /\b(an gi|am thuc|mon ngon|dac san|food|eat)\b/

    /* Thêm dạng viết liền của tên ("sapa", "halong", "dalat"): ghép cả tên và từng cặp chữ liền nhau */
    const joined = w => [w.join(''), ...w.slice(1).map((x, i) => w[i] + x)].filter(x => x.length > 3)
    const prepare = raw => raw.map(x => {
        const nameWords = plain(x.n).split(' ').filter(Boolean)
        const extra = joined(nameWords)
        return { ...x, text: ` ${x.k} `, words: [...x.k.split(' '), ...extra], nameWords: [...nameWords, ...extra] }
    })

    /* "3 ngày" / "3 days" / "3n" → một từ "3ngay" (khớp đúng số ngày của tour); từ ≤ 2 ký tự phải khớp nguyên chữ */
    const tokenize = q => [...new Set(plain(q).replace(/\b(\d+) ?(ngay|days?|n)\b/g, '$1ngay').split(' ').filter(Boolean))]
    const matches = (words, tok) => words.some(w => (tok.length <= 2 || /^\d/.test(tok) ? w === tok : w.startsWith(tok)))

    function search(index, q) {
        const tokens = tokenize(q)
        if (!tokens.length || !index) return []
        const flat = plain(q)
        const wantsFood = FOOD.test(flat)
        const intent = (INTENT.find(([re]) => re.test(flat)) || [])[1]
        /* Cả câu khớp liền một mạch (vd. "bun cha") thì được cộng điểm lớn – tránh khớp rời từng chữ ở chỗ khác */
        const seq = plain(q).replace(/\b(\d+) ?(ngay|days?|n)\b/g, '$1ngay')
        const phrase = tokens.length > 1 ? ` ${seq} ` : ''
        const scored = index.map(x => {
            const hit = tokens.filter(tok => matches(x.words, tok)).length
            const exact = tokens.filter(tok => x.words.includes(tok)).length
            const inName = tokens.filter(tok => matches(x.nameWords, tok)).length
            const together = phrase && x.text.includes(phrase) ? (` ${plain(x.n)} `.includes(phrase) ? 30 : 20) : 0
            return { x, hit, score: hit * 10 + exact * 3 + inName * 4 + together + BONUS[x.t] + (wantsFood && x.t === 'food' ? 20 : 0) + (intent === x.t ? 15 : 0) }
        })
        let pool = scored.filter(s => s.hit === tokens.length)
        const partial = !pool.length && tokens.length > 1
        if (partial) pool = scored.filter(s => s.hit >= tokens.length - 1)
        const list = pool.sort((a, b) => b.score - a.score).slice(0, 8).map(s => s.x)
        /* partial: không mục nào khớp đủ mọi từ – giao diện hỏi thêm "Có phải bạn muốn tìm…" */
        list.partial = partial && list.length > 0
        return list
    }

    /* Khoảng cách sửa chữ (Damerau – Levenshtein rút gọn: thêm, bớt, thay, đảo 2 chữ liền nhau), tối đa max + 1 */
    function editDistance(a, b, max) {
        if (Math.abs(a.length - b.length) > max) return max + 1
        let before = null
        let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
        for (let i = 1; i <= a.length; i++) {
            const cur = [i]
            let best = i
            for (let j = 1; j <= b.length; j++) {
                cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
                if (before && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], before[j - 2] + 1)
                best = Math.min(best, cur[j])
            }
            if (best > max) return max + 1
            before = prev
            prev = cur
        }
        return Math.min(prev[b.length], max + 1)
    }

    /*
     * Gõ sai chữ ("hoi na", "phu qoc", "nha tarng"): mỗi từ gõ vào (> 2 ký tự) phải gần một từ trong tên (bỏ dấu) –
     * sai tối đa 1 chữ với từ ≤ 5 ký tự, 2 chữ với từ dài hơn; cũng nhận khi từ gõ là đầu của từ trong tên mà chỉ sai 1 chữ.
     * Trả về tối đa n mục khác tên nhau, gần nhất trước (ngang nhau thì ưu tiên điểm đến).
     */
    function nearest(index, q, n = 3) {
        const tokens = tokenize(q).filter(tok => tok.length > 2)
        if (!tokens.length || !index) return []
        const seen = new Set()
        return index
            .map(x => {
                let cost = 0
                for (const tok of tokens) {
                    const max = tok.length <= 5 ? 1 : 2
                    const d = Math.min(...x.nameWords.map(w => Math.min(
                        editDistance(tok, w, max),
                        w.length > tok.length && editDistance(tok, w.slice(0, tok.length), 1) <= 1 ? 1 : max + 1,
                    )))
                    if (d > max) return null
                    cost += d
                }
                return { x, cost: cost * 10 - BONUS[x.t] }
            })
            .filter(Boolean)
            .sort((a, b) => a.cost - b.cost)
            .filter(({ x }) => !seen.has(x.n) && seen.add(x.n))
            .slice(0, n)
            .map(({ x }) => x)
    }

    return { plain, prepare, tokenize, search, nearest, editDistance }
})()
if (typeof module !== 'undefined') module.exports = SearchCore;

(function () {
    if (typeof document === 'undefined') return
    const openBtn = document.getElementById('search-open')
    if (!openBtn) return
    const { plain } = SearchCore
    const TYPES = {
        dest: ['ri-map-pin-2-line', t('Điểm đến')],
        food: ['ri-restaurant-line', t('Ẩm thực')],
        tour: ['ri-suitcase-3-line', t('Tour')],
        trek: ['ri-footprint-line', t('Trekking')],
        guide: ['ri-book-open-line', t('Cẩm nang')],
        topic: ['ri-compass-3-line', t('Chủ đề')],
        page: ['ri-compass-3-line', t('Trang')],
    }
    /* Badge xanh trong chỉ mục (x.b) – chỉ hiện icon, tên đầy đủ ở title / aria-label */
    const BADGES = {
        rail: ['ri-train-line', t('Đi tàu được')],
        animal: ['ri-bear-smile-line', t('Không khai thác động vật')],
        community: ['ri-community-line', t('Có lựa chọn cộng đồng')],
        eco: ['ri-leaf-line', t('Có lựa chọn Eco')],
        certified: ['ri-shield-check-line', t('Chỗ ở có chứng nhận')],
    }
    const badgeIcons = b => ((b || []).filter(k => BADGES[k]).length
        ? `<span class="search__badges">${b.filter(k => BADGES[k]).map(k => `<i class="${BADGES[k][0]}" title="${BADGES[k][1]}" role="img" aria-label="${BADGES[k][1]}"></i>`).join('')}</span>` : '')
    const RECENT_KEY = 'viet-travel:search-recent'
    const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || [] } catch { return [] } }
    const remember = q => {
        q = q.trim()
        if (!q) return
        try { localStorage.setItem(RECENT_KEY, JSON.stringify([q, ...recent().filter(x => plain(x) !== plain(q))].slice(0, 5))) } catch { /* trình duyệt chặn lưu */ }
    }
    /* Gợi ý khi ô tìm còn trống */
    const SUGGEST = () => [
        typeof CATEGORIES !== 'undefined' ? CATEGORIES.bien : '',
        typeof monthLabel === 'function' ? t('Tháng {m}', { m: monthLabel(new Date().getMonth() + 1) }) : '',
        t('Tour 3 ngày'), 'Trekking', t('Hội An ăn gì'),
    ].filter(Boolean)
    let index = null
    let results = []
    let active = -1

    const box = document.createElement('div')
    box.className = 'search'
    box.hidden = true
    box.setAttribute('role', 'dialog')
    box.setAttribute('aria-modal', 'true')
    box.setAttribute('aria-label', t('Tìm kiếm'))
    box.innerHTML = `
        <div class="search__box">
            <div class="search__bar">
                <i class="ri-search-line" aria-hidden="true"></i>
                <input type="search" class="search__input" placeholder="${t('Tìm điểm đến, món ăn, tour…')}" aria-label="${t('Tìm kiếm')}"
                    role="combobox" aria-expanded="false" aria-controls="search-list" aria-autocomplete="list" autocomplete="off" enterkeyhint="go">
                <button type="button" class="search__close" aria-label="${t('Đóng')}"><i class="ri-close-line"></i></button>
            </div>
            <ul class="search__list" id="search-list" role="listbox"></ul>
            <p class="search__hint">${t('Ví dụ: "Phú Quốc 3 ngày", "Hội An ăn gì", "trekking", "tháng 12"')}</p>
        </div>`
    document.body.append(box)
    const input = box.querySelector('.search__input')
    const list = box.querySelector('.search__list')

    async function load() {
        if (index) return index
        try {
            const res = await fetch(`${SITE_ROOT}assets/js/data/search-${LANG}.json`)
            index = SearchCore.prepare(await res.json())
        } catch {
            index = []
        }
        return index
    }

    const search = q => SearchCore.search(index, q)

    function render() {
        const q = input.value.trim()
        active = results.length ? 0 : -1
        input.setAttribute('aria-expanded', String(results.length > 0))
        const didYouMean = results.partial ? SearchCore.nearest(index, q, 1).filter(x => x !== results[0]) : []
        list.innerHTML = (didYouMean.length ? `<li class="search__empty search__empty--hint"><span>${t('Có phải bạn muốn tìm:')}</span> ${chipsFor(didYouMean)}</li>` : '') + (results.length
            ? results.map((x, i) => `
                <li role="option" id="search-opt-${i}" aria-selected="${i === active}">
                    <a href="${SITE_ROOT}${x.u}" class="search__item">
                        <i class="${TYPES[x.t][0]}" aria-hidden="true"></i>
                        <span><strong>${x.n}${badgeIcons(x.b)}</strong><small>${TYPES[x.t][1]} · ${x.s}</small></span>
                    </a>
                </li>`).join('')
            : q ? emptyHtml(q) : suggestHtml())
        input.setAttribute('aria-activedescendant', active >= 0 ? `search-opt-${active}` : '')
    }

    /* Không có kết quả: "Không thấy? Thử…" + tối đa 3 tên gần đúng nhất (gõ sai chữ, thiếu/thừa ký tự) */
    const chipsFor = list => list.map(x => `<button type="button" class="search__chip" data-q="${x.n.replace(/"/g, '&quot;')}">${x.n.replace(/</g, '&lt;')}</button>`).join('')
    function emptyHtml(q) {
        const near = SearchCore.nearest(index, q)
        return `<li class="search__empty">${near.length
            ? `<span>${t('Không thấy? Thử:')}</span> ${chipsFor(near)}`
            : t('Không tìm thấy – thử tên khác, viết không dấu hoặc ít từ hơn.')}</li>`
    }

    /* Ô trống: tìm gần đây (lưu trên máy này) + gợi ý – bấm là điền vào ô tìm */
    function suggestHtml() {
        const chips = list => list.map(x => `<button type="button" class="search__chip" data-q="${String(x).replace(/"/g, '&quot;')}">${String(x).replace(/</g, '&lt;')}</button>`).join('')
        const past = recent()
        return `<li class="search__suggest">
            ${past.length ? `<div class="search__group"><span>${t('Tìm gần đây')}</span>${chips(past)}<button type="button" class="search__clear" data-clear-recent>${t('Xóa lịch sử tìm')}</button></div>` : ''}
            <div class="search__group"><span>${t('Gợi ý')}</span>${chips(SUGGEST())}</div>
        </li>`
    }

    function move(step) {
        if (!results.length) return
        active = (active + step + results.length) % results.length
        list.querySelectorAll('[role=option]').forEach((li, i) => li.setAttribute('aria-selected', String(i === active)))
        input.setAttribute('aria-activedescendant', `search-opt-${active}`)
        list.querySelector(`#search-opt-${active}`)?.scrollIntoView({ block: 'nearest' })
    }

    function open() {
        box.hidden = false
        document.body.classList.add('search-is-open')
        input.focus()
        load().then(() => { results = search(input.value); render() })
    }
    function close() {
        box.hidden = true
        document.body.classList.remove('search-is-open')
        ;(trigger || openBtn).focus()
        trigger = null
    }

    list.addEventListener('click', e => {
        const chip = e.target.closest('[data-q]')
        if (chip) {
            input.value = chip.dataset.q
            input.dispatchEvent(new Event('input'))
            input.focus()
            return
        }
        if (e.target.closest('[data-clear-recent]')) {
            try { localStorage.removeItem(RECENT_KEY) } catch { /* bỏ qua */ }
            render()
            input.focus()
            return
        }
        if (e.target.closest('.search__item')) remember(input.value)
    })

    openBtn.addEventListener('click', open)
    /* Nút mở tìm kiếm khác trên trang (vd. lối vào "Tôi biết muốn đi đâu" ở trang chủ): đóng lại thì trả focus về đúng nút đó */
    let trigger = null
    document.addEventListener('click', e => {
        const btn = e.target.closest('[data-search-open]')
        if (btn) { trigger = btn; open() }
    })
    box.querySelector('.search__close').addEventListener('click', close)
    box.addEventListener('click', e => { if (e.target === box) close() })
    input.addEventListener('input', async () => { await load(); results = search(input.value); render() })
    input.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
        else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
        else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); remember(input.value); location.href = `${SITE_ROOT}${results[active].u}` }
        else if (e.key === 'Escape') close()
    })
    document.addEventListener('keydown', e => {
        const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable
        if (box.hidden && ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey)))) {
            e.preventDefault()
            open()
        }
    })
})()
