# Báo cáo hiệu năng – Quý 4 (Core Web Vitals mobile)

Mục tiêu trong kế hoạch: LCP ≤ 2,5s, CLS ≤ 0,1, INP ≤ 200ms trên điện thoại.

## Cách đo

- **Công cụ:** Lighthouse 12 qua `@lhci/cli@0.15.1`, cùng cấu hình với CI (`lighthouserc.json`).
- **Thiết lập:**
  - Chế độ mobile mặc định: giả lập 4G chậm và CPU chậm 4 lần.
  - Mỗi trang đo 1 lần.
  - Máy chủ tĩnh cục bộ, ảnh Wikimedia bị chặn.
- **Thời điểm đo:** 17/12/2026. Lúc này mùa "Đặt vé Tết 2027" đang bật, nên ảnh bìa trang chủ là đèn lồng Hội An.
- **Hai bản được so:**
  - "Trước" là nhánh main trước Quý 4.
  - "Sau" là nhánh này.
- **Độ tin cậy:**
  - Đo 1 lần có dao động khoảng ±0,3s LCP giữa các lần chạy, nên chênh lệch nhỏ không có ý nghĩa.
  - Đây là số đo phòng thí nghiệm, không phải số liệu người dùng thật (CrUX/RUM). Site cam kết không theo dõi, nên không thu RUM.
- **INP:** Lighthouse không đo được INP khi tải trang. Bảng dùng TBT (Total Blocking Time) làm chỉ báo thay thế. TBT < 200ms thường đi kèm INP tốt.

## Kết quả

| Trang | Perf trước → sau | LCP trước → sau | CLS sau | TBT sau |
|---|---|---|---|---|
| Trang chủ | 86 → 89 | 3,91s → 3,63s | 0,003 | 54ms |
| Hội An | 86 → 89 | 3,76s → 3,61s | 0,004 | 35ms |
| Huế (EN) | 90 → 90 | 3,47s → 3,47s | 0,004 | 46ms |
| Kế hoạch | 93 → 98 | 2,98s → 2,21s | 0,004 | 50ms |
| Cẩm nang ẩm thực | 93 → 97 | 3,10s → 2,37s | 0,003 | 0ms |
| Lễ hội | 94 → 95 | 2,81s → 2,79s | 0,003 | 51ms |
| Tour | 99 → 96 | 1,95s → 2,63s | 0,006 | 47ms |
| Trekking | 96 → 93 | 2,53s → 3,09s | 0,025 | 40ms |

Quý 4 chỉ sửa khả năng truy cập và giao diện tối. Mã tải trang không đổi, nên chênh lệch giữa hai cột chủ yếu là dao động giữa các lần đo. Kích thước tài nguyên trang chủ gần như giữ nguyên:

- CSS: 111,5KB → 112,3KB (gzip 20,8KB → 21,0KB).
- JS: 258,8KB (gzip 86,3KB), không đổi.

## Đánh giá theo mục tiêu

- **CLS ≤ 0,1: đạt** ở mọi trang (≤ 0,025). CI đã chặn ở mức `error`.
- **TBT ≤ 200ms (chỉ báo cho INP): đạt** ở mọi trang (trước: cao nhất 159ms; sau: cao nhất 97ms qua 2 lần đo).
- **LCP ≤ 2,5s: chưa đạt** ở trang chủ, trang điểm đến, lễ hội và trekking. Số đo phòng thí nghiệm là 2,6–3,9s.
  - Trang điểm đến, lễ hội, tour, trekking:
    - Phần tử LCP là chữ, cụ thể là tiêu đề hoặc đoạn giới thiệu ở đầu trang.
    - FCP khoảng 1,8s, trong đó CSS chặn hiển thị khoảng 21KB gzip.
    - LCP đến muộn hơn FCP 0,7–1,8s. Nguyên nhân là chữ được vẽ lại khi font web tải xong, và JS (58–86KB gzip) cạnh tranh băng thông.
  - Trang chủ:
    - Phần tử LCP là ảnh bìa.
    - Khi một mùa có ảnh riêng, ảnh được đổi bằng script nội tuyến ngay sau thẻ ảnh. Trình duyệt đã kịp bắt đầu tải ảnh mặc định (Hạ Long), nên ảnh mùa được phát hiện muộn.

## Việc tiếp theo (chưa làm trong Quý 4)

1. **Tách JS trang chủ.** Bundle hiện là 86KB gzip, gồm cả khám phá, so sánh, gần đây và trợ lý. Có thể chỉ nạp phần dưới màn hình đầu khi cần.
2. **Tách CSS theo trang.** Mục tiêu −25% so với 112KB.
   - Cần một bước gộp hoặc loại trùng có kiểm chứng: so sánh ảnh chụp trước/sau.
   - Không xóa luật thủ công khi chưa có cách chứng minh không làm vỡ trang nào.
3. **Font.** Cân nhắc chỉ preload Raleway cho tiêu đề, và bỏ preload font icon khỏi màn hình đầu.
4. **Ảnh bìa theo mùa.**
   - Không thể chọn sẵn ảnh mùa lúc build: HTML build ra phải giống nhau mỗi ngày để CI so khớp.
   - Hướng khả thi: dùng `<link rel="preload">` có điều kiện do script nội tuyến trong `<head>` chèn vào.

Báo cáo Lighthouse đầy đủ của mỗi PR nằm trong tab Actions → Lighthouse → Artifacts → `lighthouse-reports`.
