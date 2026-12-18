# Báo cáo khả năng truy cập – Quý 4 (WCAG 2.2 AA)

Kế hoạch UI/UX 12 tháng, Quý 4: WCAG 2.2 AA trên 10 trang chính, giao diện sáng + tối, 5 ngôn ngữ không vỡ bố cục ở 360–1440px.

## Cách đo

- **axe-core 4.10.3** (devDependency), bộ luật `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`.
- Khổ điện thoại 390×844, `prefers-reduced-motion: reduce`, chạy cả giao diện sáng và tối.
- Tài nguyên ngoài bị chặn giống test e2e (ảnh Wikimedia, thời tiết, bản đồ). Vì vậy các khối "không tải được" cũng được kiểm tra.
- **Lighthouse 12 (lhci 0.15.1)**, chế độ mobile mặc định, để đối chiếu.
- Lighthouse phát hiện thêm lỗi *label-content-name-mismatch*. Đây là WCAG 2.5.3 "Nhãn có trong tên", mà axe chỉ xếp vào luật thử nghiệm.

10 trang được đo:

1. Trang chủ
2. Trang điểm đến (Hội An)
3. Kế hoạch
4. Cẩm nang
5. Cẩm nang ẩm thực
6. Lễ hội
7. Tour
8. Trang một tour (Đà Lạt 3 ngày)
9. Trekking
10. Trang chủ tiếng Anh

## Trước khi sửa (axe, nhánh main trước Quý 4)

| Luật | Mức | Ở đâu | Chi tiết |
|---|---|---|---|
| color-contrast | serious | Trang chủ: số đếm trên chip lọc nhanh | Độ tương phản 3,94 (cần 4,5). Nguyên nhân là `opacity: .75` |
| color-contrast | serious | Lễ hội: sự kiện đã qua (`.event--dim`) | Ngày, mô tả và mẹo chỉ đạt 3–3,95. Nguyên nhân là `opacity: .75` trên cả thẻ |
| color-contrast | serious | Lễ hội: nhãn loại "Nghỉ lễ" trên thẻ lễ hội | Đạt 4,43 |
| scrollable-region-focusable | serious | Trang điểm đến: lưới Ẩm thực và Trải nghiệm (cuộn ngang) | Không tới được bằng bàn phím |
| target-size | serious | Link "Báo thông tin sai" (`a[data-report-item]`) | Cao 17px, cần tối thiểu 24px |
| target-size | serious | Trang chủ tiếng Anh: các link trong đoạn giới thiệu Khám phá | Cao 18px |

Kế hoạch, Cẩm nang, Cẩm nang ẩm thực, Tour, trang tour và Trekking đã đạt 0 lỗi từ trước.

Lighthouse cũng báo các lỗi sau:

- **WCAG 2.5.3:**
  - Logo có `aria-label="Việt Travel"` nhưng chữ hiển thị là "ViệtTravel".
  - Nút "Thêm vào kế hoạch" trên thẻ có tên "Thêm Phú Quốc vào kế hoạch", không chứa nguyên cụm chữ hiển thị.
  - Nút "In / PDF" và "Thêm vào lịch" trên trang điểm đến có tên khác với chữ hiển thị.
- **heading-order:** tên chỗ ở là `h4` nằm ngay dưới `h2`.

## Đã sửa

- **Tương phản:**
  - Bỏ `opacity` trên chữ. Sự kiện đã qua giờ có viền nét đứt và icon mờ, chữ giữ màu thường.
  - Số đếm trên chip dùng màu chữ đầy đủ.
  - Nhãn "Nghỉ lễ" đổi từ `hsl(30 85% 36%)` sang `31%`.
- **Bàn phím:**
  - Lưới Ẩm thực và Trải nghiệm có `tabindex="0"`, `role="region"` và nhãn.
  - Thêm viền focus `:focus-visible` chung cho mọi vùng cuộn được.
- **Vùng chạm:** link báo sai và link trong đoạn giới thiệu cao tối thiểu 24px (WCAG 2.5.8).
- **Nhãn khớp chữ hiển thị (2.5.3):**
  - Logo bỏ `aria-label` và thêm một khoảng trắng ẩn (`.visually-hidden`), nên tên đọc ra là "Việt Travel".
  - Nút trên thẻ: "Thêm vào kế hoạch: {tên}" / "Trong kế hoạch: {tên} – Xem kế hoạch".
  - Nút lịch trình: "In / PDF: {lịch trình}" / "Thêm vào lịch: {lịch trình} (.ics)".
- **Tiêu đề:** tên chỗ ở đổi thành `h3`.

## Sau khi sửa

**axe:** 0 vi phạm, ở mọi mức, trên cả 10 trang, giao diện sáng và tối. Tổng 20 lần đo.

**Lighthouse, điểm Accessibility (mobile):**

| Trang | Trước (main) | Sau |
|---|---|---|
| Trang chủ | 96 | 96 |
| Hội An | 92 | 100 |
| Huế (EN) | 92 | 100 |
| Kế hoạch | 98 | 98 |
| Cẩm nang ẩm thực | 100 | 100 |
| Lễ hội | 96 | 96 |
| Tour | 100 | 100 |
| Trekking | 100 | 100 |

Sau khi sửa, Lighthouse không còn báo lỗi 2.5.3 (label-content-name-mismatch) ở trang nào. Hai mục còn lại được ghi ở phần dưới.

## Còn lại / ghi chú

- **Trang chủ và Lễ hội – đã sửa (18/12/2026):** Lighthouse báo logo thiếu tương phản (1,1:1). Nguyên nhân: header dùng `position: fixed`, nên axe chỉ xét nền của header và `body` (màu trắng), không thấy ảnh bìa hay nền tối bên dưới. Đã thêm lớp phủ tối nhẹ dạng gradient cho header khi còn trong suốt (`vietnam.css`). Logo dễ đọc hơn trên ảnh sáng, và axe chuyển sang "cần xem lại" thay vì báo sai. Lighthouse trợ năng: trang chủ, Lễ hội, Kế hoạch, Hội An đều 100.
- **Kế hoạch – đã sửa (18/12/2026):** trước đây tiêu đề chân trang (`h3`) đứng ngay sau `h1` khi trang chưa có nội dung. Đã thêm tiêu đề `h2` ẩn ("Công cụ lập hành trình", lớp `visually-hidden`) đầu vùng công cụ.
- **Trình đọc màn hình:** chưa kiểm thử với người dùng thật (NVDA / VoiceOver). Các kiểm tra tự động ở trên không thay được bước này.

## Giữ cho không tái phát

`tests/e2e.test.js` có 2 test mới:

- **`a11y: axe-core…`:** chạy axe trên 10 trang × sáng/tối. Có lỗi mức serious hoặc critical là test đỏ. Lỗi minor/moderate chỉ được in ra.
- **`bố cục: 5 ngôn ngữ…`:** kiểm tra 5 ngôn ngữ × 3 trang × 360/1440px. Test đỏ nếu trang cuộn ngang hoặc chip/nút bị cắt chữ.

Lần quét rộng hơn chạy một lần, không đưa vào CI: 5 ngôn ngữ × 7 trang × sáng/tối × 360/768/1440px. Kết quả: không có trang cuộn ngang, không chip nào bị cắt chữ.
