# Design system Việt Travel – v1.0

Đây là tài liệu tham chiếu cho người sửa giao diện. Mọi giá trị dưới đây lấy từ mã nguồn:

- `assets/css/styles.css`
- `assets/css/vietnam.css`
- `assets/js/components.js`
- `assets/js/favorites.js`

Khi đổi token, sửa trong CSS rồi cập nhật lại tài liệu này.

## Nguyên tắc

1. **Component mới dùng token, không viết giá trị cứng.** Áp dụng cho màu, khoảng cách, bo góc, đổ bóng và thời gian chuyển động.
2. **Mùa chỉ đổi 2 biến.**
   - Hai biến này là `--hue-color` (màu chính) và `--accent-hue` (màu nhấn), đặt trong `data/site.json`.
   - Màu ngữ nghĩa không đổi theo mùa: nguy hiểm, thông tin, eco, vùng miền, lịch, độ khó trekking.
3. **Giao diện tối là `body.dark-theme`.**
   - Mỗi token màu có giá trị sáng và tối.
   - Không viết `opacity` lên chữ để làm mờ, vì làm hỏng độ tương phản. Dùng `--text-color-light` hoặc viền nét đứt.
4. **Vùng chạm tối thiểu:**
   - Nút và chip: `--tap` (2,75rem ≈ 44px).
   - Link chữ đứng riêng: 24px (WCAG 2.5.8).
5. **Tên cho trình đọc màn hình phải chứa nguyên chữ đang hiển thị (WCAG 2.5.3).**
   - Mẫu chung: `"<chữ hiển thị>: <ngữ cảnh>"`.
   - Ví dụ: `Thêm vào kế hoạch: Phú Quốc`.
6. **Tôn trọng `prefers-reduced-motion`:** hiệu ứng tắt hoặc rút còn tức thì.

## Token

### Màu nền tảng (`styles.css`, đổi theo mùa)

| Token | Giá trị sáng | Dùng cho |
|---|---|---|
| `--first-color` | `hsl(hue 64% 22%)` | Nút chính, liên kết, viền focus |
| `--first-color-alt` | `hsl(hue 64% 15%)` | Hover nút chính |
| `--title-color` | `hsl(hue 64% 18%)` | Tiêu đề |
| `--text-color` | `hsl(hue 24% 35%)` | Chữ thường |
| `--text-color-light` | `hsl(hue 8% 40%)` | Chữ phụ. Vẫn đạt 4,5:1 trên nền trắng |
| `--body-color` / `--container-color` | nền trang / nền thẻ | |
| `--input-color` | `hsl(hue 24% 97%)` | Ô nhập, chip, viền nhạt |
| `--accent-color` / `--accent-color-text` | cam vàng / cam đậm cho chữ nhỏ | Nhấn, phụ đề mục |

### Màu ngữ nghĩa (`vietnam.css`, không đổi theo mùa)

| Token | Sáng | Tối |
|---|---|---|
| `--danger` / `--danger-bg` | `hsl(4 72% 42%)` / `hsl(4 85% 96%)` | `hsl(4 80% 72%)` / nền đỏ 18% |
| `--info` / `--info-bg` | `hsl(212 70% 38%)` / `hsl(212 80% 96%)` | `hsl(212 80% 76%)` / nền xanh 18% |

Các nhóm token khác:

- `--eco-*`: badge xanh, thanh CO₂, lọc ít CO₂.
- `--region-bac`, `--region-trung`, `--region-nam`: màu vùng miền.
- `--cal-good-*`, `--cal-caution-*`, `--cal-avoid-*`: lịch "nên đi tháng nào".
- `--trek-easy-*` … `--trek-expert-*`: độ khó trekking.

### Khoảng cách, bo góc, bóng, chuyển động

- Khoảng cách:
  - `--sp-1` .25rem
  - `--sp-2` .5rem
  - `--sp-3` .75rem
  - `--sp-4` 1rem
  - `--sp-6` 1.5rem
  - `--sp-8` 2rem
  - `--sp-12` 3rem
- Bo góc:
  - `--radius-s` .375rem
  - `--radius` .75rem
  - `--radius-l` 1.25rem
  - `--radius-pill` 999px
- Bóng:
  - `--shadow`: thẻ
  - `--shadow-raised`: thanh dính đáy (sticky CTA, thanh kế hoạch). Ở giao diện tối là `none`.
- Chuyển động:
  - Thời gian: `--motion-fast`, `--motion-base`, `--motion-slow`.
  - Đường cong: `--ease-out`.
- Lớp z: `--z-tooltip` 10, `--z-fixed` 100. Thanh ngoại tuyến dùng `calc(var(--z-fixed) + 5)`.

### Chữ

- Font tự host (`assets/css/fonts.css`) với `font-display: swap`. Chỉ có bộ ký tự latin và tiếng Việt.
- Thân bài: Open Sans 400/600 – một file biến thiên (trục `wght` cắt còn 400–600) cho mỗi bộ ký tự.
- Tiêu đề: Raleway 500/600/700 – một file biến thiên (trục `wght` cắt còn 500–700) cho mỗi bộ ký tự.
- Cỡ chữ:
  - `--biggest-font-size` 2.25rem
  - `--h1-font-size` 1.5rem
  - `--h2-font-size` 1.25rem
  - `--h3-font-size` 1rem
  - `--normal-font-size` .938rem
  - `--small-font-size` .813rem
  - `--smaller-font-size` .75rem

## Component

### Chip (`.chip`, `.chip--active`, `.chip-row`)

- Là nút lọc hoặc lựa chọn nhanh.
- Chip trạng thái bật/tắt có `aria-pressed`.
- Số đếm (`.chip__count`) giữ màu chữ đầy đủ, không làm mờ.
- `.chip-row` cuộn ngang trên điện thoại. Chữ tiếng Anh dài được kiểm tra không bị cắt ở 360px (test e2e "bố cục").

### Khối trạng thái – `stateBlock(kind, options)` (`components.js`)

Một mẫu chung cho 4 trạng thái của mọi khối tải dữ liệu:

| kind | Hiển thị | Vai trò ARIA |
|---|---|---|
| `loading` | Khung xương `lines` dòng, giữ chỗ để không nhảy bố cục | `aria-busy="true"` + chữ ẩn "Đang tải…" |
| `empty` | Icon + tiêu đề + gợi ý việc làm tiếp | `role="note"` |
| `error` | Icon + nói rõ lỗi + nút **Thử lại** (`retry: true`) / liên kết thay thế (`link`) | `role="status"` |
| `offline` | Như error. Tự chọn khi `navigator.onLine === false` | `role="status"` |

Gắn nút Thử lại bằng `onStateRetry(el, reload)`. Hàm này chạy một lần, vì khối được vẽ lại sau mỗi lần thử.

### Toast – `showToast(message, action?)` (`favorites.js`)

- Là thông báo ngắn ở góc màn hình, có `role="status"`.
- Truyền `action = { href, label }` để thêm liên kết, ví dụ "Xem kế hoạch". Khi có liên kết, toast hiện lâu hơn để người dùng kịp bấm.

### Nút trên thẻ – `cardPlanButton(id, name)` (`components.js`)

- Nút "Thêm vào kế hoạch" ở chân thẻ điểm đến, nằm ngoài liên kết của thẻ.
- Khi đã thêm, nút đổi thành "Trong kế hoạch" và bấm vào thì mở kế hoạch.
- Tên ARIA:
  - chưa thêm: `Thêm vào kế hoạch: {tên}`;
  - đã thêm: `Trong kế hoạch: {tên} – Xem kế hoạch`.
- `syncFavoriteButtons()` cập nhật mọi nút khi danh sách đổi (sự kiện `favorites:change`).

### Sticky CTA (`.sticky-cta`)

- Thanh hành động dính đáy, chỉ có trên điện thoại, ở trang điểm đến và trang tour.
- Chỉ hiện khi khối tóm tắt đầu trang đã cuộn khỏi màn hình (`.sticky-cta--show`).
- Dùng `--shadow-raised`.

### Thanh ngoại tuyến (`.offline-bar`)

- Hiện khi mất mạng.
- Khi có mạng lại, thanh ẩn đi và hiện toast báo.

### Vùng cuộn ngang

- Lưới cuộn ngang (Ẩm thực, Trải nghiệm, …) phải có `tabindex="0" role="region" aria-label="…"` để dùng được bằng bàn phím.
- Viền focus chung: `[role="region"][tabindex="0"]:focus-visible`.

### Bản đồ (Leaflet) ở giao diện tối

- Lớp ảnh bản đồ được đảo màu (`invert + hue-rotate`) để không chói.
- Nút zoom, popup và ghi nguồn dùng `--container-color` / `--text-color`.
- Marker giữ màu gốc.

## Kiểm tra tự động

- `tests/e2e.test.js`, test `a11y: axe-core…`: WCAG 2.2 AA trên 10 trang chính, sáng + tối.
- `tests/e2e.test.js`, test `bố cục: 5 ngôn ngữ…`: không tràn ngang, không cắt chữ ở 360/1440px.
- `lighthouserc.json`: ngân sách hiệu năng, khả năng truy cập và SEO cho mỗi PR.
