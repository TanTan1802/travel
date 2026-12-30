/*==================== ĐĂNG KÝ NHẬN TIN ====================*/
function initNewsletter(form) {
    const endpoint = typeof SITE_CONFIG !== 'undefined' && SITE_CONFIG.newsletterEndpoint
    /* Chưa cấu hình nơi nhận: cả mục giữ hidden (home.html) thay vì mời điền email rồi báo "sắp ra mắt" */
    if (!form || !endpoint) return
    form.closest('.subscribe').hidden = false
    const input = form.querySelector('input[type="email"]')
    const button = form.querySelector('button')
    const message = document.getElementById('subscribe-message')

    const show = (text, type) => {
        message.textContent = text
        message.className = `subscribe__message subscribe__message--${type}`
    }

    form.addEventListener('submit', async e => {
        e.preventDefault()
        const email = input.value.trim()

        if (!input.checkValidity() || !email) {
            show(t('Vui lòng nhập địa chỉ email hợp lệ.'), 'error')
            input.focus()
            return
        }

        button.disabled = true
        show(t('Đang gửi...'), 'info')
        try {
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ email, source: 'Việt Travel – đăng ký nhận tin' }),
            })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            form.reset()
            show(t('Đăng ký thành công! Hãy kiểm tra hộp thư của bạn.'), 'success')
        } catch {
            show(t('Chưa gửi được, vui lòng thử lại sau.'), 'error')
        } finally {
            button.disabled = false
        }
    })
}

initNewsletter(document.querySelector('.subscribe__form'))
