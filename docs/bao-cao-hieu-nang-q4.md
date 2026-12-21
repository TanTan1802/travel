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

## Đợt 2 – nhóm hiệu năng (đo ngày 17/12/2026, cùng cách đo)

### Đã làm

1. **Tách CSS theo loại trang.**
   - Các quy tắc trong `styles.css` / `vietnam.css` chỉ khớp lớp có ở trang chủ, trang điểm đến hoặc trang kế hoạch được dời sang `page-home.css` / `page-destination.css` / `page-planner.css`.
   - Có 22 quy tắc của mẫu giao diện cũ không trang nào dùng (`experience__*`, `*__social`) đã được xóa.
   - Cách xác định: quét lớp CSS trong toàn bộ HTML đã build, các gói JS, và mã render lúc build. Mã render tính cho mọi loại trang để thận trọng.
   - Kiểm chứng: chụp toàn trang 17 URL × sáng/tối × 390/1280px trước và sau, so từng điểm ảnh. Các trang cẩm nang, lễ hội, tour, trekking, tháng, giá vé, so sánh, chi phí, bền vững, kế hoạch **giống hệt**. Trang chủ và trang điểm đến khác ở đúng những chỗ ảnh tải nhanh/chậm khác nhau giữa 2 lần chụp; hai lần chụp cùng một bản cũng khác như vậy.
2. **Dữ liệu lễ hội ra khỏi gói JS trang chủ.**
   - `data/events.js` (~16KB gzip) không còn gộp vào gói.
   - Build ghi `assets/js/data/home-events/<lang>.json`, chỉ gồm các sự kiện cần dùng và đã dịch sẵn một ngôn ngữ.
   - Trang chủ tải file này khi cuộn gần tới mục "Đi đâu tháng này".
3. **Ảnh bìa trang chủ theo mùa tải sớm.**
   - Script trong `<head>` (chạy trước CSS) chọn mùa và chèn `<link rel="preload">` cho đúng ảnh bìa.
   - Khi có mùa mang ảnh riêng, ảnh mặc định không còn bị tải thừa (trước đây tải cả Hạ Long ~77KB rồi mới đổi).
4. **Không gán lại `src` cho ảnh bìa đã có sẵn.**
   - Trước đây JS gán lại `src` cho ảnh bìa đã ghi sẵn lúc build, khiến ảnh được vẽ lại sau khi JS chạy.
   - Giờ JS chỉ gắn xử lý lỗi. Nếu ảnh đã lỗi trước khi JS chạy thì chuyển ngay sang ảnh dự phòng.

### Kích thước (gzip)

| | Trước | Sau | |
|---|---|---|---|
| CSS trang cẩm nang/lễ hội/tour/trekking… | 22,4KB | 21,4KB | −4,9% |
| CSS trang điểm đến | 21,7KB | 20,8KB | −3,9% |
| CSS trang kế hoạch | 21,0KB | 20,0KB | −4,4% |
| CSS trang chủ | 21,4KB | 21,1KB | −1,6% |
| JS trang chủ (vi) | 86,3KB | 71,1KB | −17,6% |
| JS trang chủ (en) | 111,0KB | 95,9KB | −13,6% |

### LCP mobile sau đợt 2

| Trang | LCP | Ghi chú |
|---|---|---|
| Trang chủ | **3,29s** (trung vị 5 lần; trước 3,75s) | 1 trong 5 lần đo ra 3,84s |
| Hội An | 3,61s | |
| Huế (EN) | 3,53s | |
| Kế hoạch | 2,97s | |
| Cẩm nang ẩm thực | 2,44s | |
| Lễ hội | 2,83s | |
| Tour | 2,98s | |
| Trekking | 3,14s | |

CLS ≤ 0,016 và TBT ≤ 150ms ở mọi trang.

### Vì sao chưa đạt 2,5s: font web

Thí nghiệm trên bản copy trang chủ, mỗi thí nghiệm đo 1 lần:

| Thí nghiệm | LCP | FCP | Kết luận |
|---|---|---|---|
| Bỏ toàn bộ JS | 2,71s | 1,96s | JS chiếm khoảng 0,6s |
| Bỏ font web (dùng font hệ thống) | **2,06s** | 0,91s | Font web là yếu tố lớn nhất |
| Giữ font nhưng bỏ `preload` | 3,0–3,9s | 2,3–2,8s | Chậm hơn, nên giữ `preload` |

Mỗi trang dùng tới 11 file font (Open Sans 400/600, Raleway 500/600/700, mỗi kiểu 2 bộ ký tự, cộng font icon), tổng khoảng 165KB. Muốn đạt ≤ 2,5s cần giảm số kiểu chữ (ví dụ bỏ một độ đậm của Raleway, hoặc dùng font hệ thống cho thân bài). Việc này đổi giao diện nên cần chủ site quyết định.

## Đợt 3: giảm file font

### Đã thử và bỏ: chỉ giữ Raleway 600

Bỏ hẳn Raleway 500 và 700 (còn 7 file font) làm LCP trang chủ trên Lighthouse còn 2,98s. Nhưng tiêu đề trang chủ mất độ tương phản: phần chữ nhạt (500) và phần chữ đậm (`<b>`, 700) đều thành 600. Logo và tiêu đề trang điểm đến cũng đổi. Vì vậy không dùng cách này.

### Đã làm: font biến thiên (variable)

- Thay 3 file tĩnh Raleway 500/600/700 bằng 1 file Raleway biến thiên. Thay 2 file tĩnh Open Sans 400/600 bằng 1 file Open Sans biến thiên. Mỗi file có 2 bộ ký tự (latin và tiếng Việt).
- Nguồn: Fontsource `@fontsource-variable/*` 5.3.1, cùng giấy phép OFL. Trục `wght` được cắt bằng `fontTools varLib.instancer`: Raleway còn 500–700, Open Sans còn 400–600. Ba độ đậm đang dùng hiển thị như cũ.
- So ảnh chụp 17 URL × sáng/tối × 390/1280px: chữ giống bản cũ. Trang lễ hội trên điện thoại dài thêm 38px trên tổng 22.098px vì một dòng xuống hàng khác đi.

| | Trước | Sau |
|---|---|---|
| File font mỗi trang (kể cả font icon) | 11 file | 5 file |
| Font chữ (không tính icon) | 144KB | 83KB |
| Font truyền tải theo Lighthouse | ~165KB | 97,5KB |

### LCP sau đợt 3

- **Lighthouse ở máy local:** kết quả chia thành hai mức, khoảng 2,7s và khoảng 3,6s, gần một nửa số lần đo mỗi mức. Vì vậy trung vị không ổn định. Ở mức nhanh, trang chủ đạt 2,68s, trước đây khoảng 3,0s.
- **Chrome thật, giả lập 4G chậm + CPU chậm 4 lần, chặn mạng ngoài (7 lần mỗi trang):** LCP bản cũ và bản mới gần như bằng nhau (chênh khoảng 25ms). Ở phép đo này phần tử LCP là chữ hiển thị bằng font dự phòng (`font-display: swap`), nên font web không chặn LCP.
- **Kết luận:** con số "bỏ font → LCP 2,06s" ở đợt 2 là từ mô phỏng của Lighthouse, vốn tính cả dung lượng font. Lợi ích chắc chắn của đợt này là ít byte và ít file hơn, nhất là trên mạng di động. Muốn LCP thực tế ≤ 2,5s, việc tiếp theo nên nhắm vào ảnh bìa (xem đợt 4; ảnh bìa nằm sẵn trên site, không tải từ Wikimedia).

## Đợt 4: ảnh bìa cho màn hình máy tính

Ảnh bìa nằm sẵn trên site (`assets/img/wiki/`), không tải từ Wikimedia.

**Vấn đề:** ảnh bìa trước đây chỉ có 3 cỡ: 480, 960 và 1920px. Màn hình 1280–1600px vì thế phải tải bản 1920, thường nặng 280–430 KB.

**Đã làm:**
- `npm run images` (`tools/optimize-images.js`) tạo thêm cỡ 1280 và 1600px. Chỉ áp dụng cho ảnh bìa: ảnh bìa điểm đến, ảnh bìa trang chủ, ảnh bìa theo mùa. Tổng cộng 85 file, thêm khoảng 14 MB vào repo.
- `wikiSrcset` đưa các cỡ này vào `srcset`. `LOCAL_IMAGES` dạng gọn có thêm phần tử thứ 4 (`"md,xl"`) cho các ảnh này.

**File ảnh bìa trình duyệt tải** (đo bằng Chrome):

| Trang | Màn hình | Trước | Sau |
|---|---|---|---|
| Trang chủ | 1280px | 1920 – 281 KB | 1280 – 90 KB |
| Trang chủ | 1440px | 1920 – 281 KB | 1600 – 122 KB |
| Hội An | 1280px | 1920 – 432 KB | 1280 – 205 KB |
| Hội An | 1440px | 1920 – 432 KB | 1600 – 287 KB |
| Mọi trang | 390px, 1920px | không đổi | không đổi |

**Lighthouse bản máy tính** (trung vị 5 lần):

| Trang | Trước | Sau |
|---|---|---|
| Trang chủ | 1,00s | 0,80s |
| Hội An | 1,31s | 1,19s |

**Bản điện thoại** không đổi: vẫn dùng tối đa bản 960 (61–129 KB). Muốn giảm thêm cho điện thoại thì phải hạ chất lượng nén ảnh bìa hoặc dùng AVIF. Cả hai đều ảnh hưởng chất lượng ảnh hoặc độ phức tạp, nên cần chủ site quyết định.

## Đợt 5: ảnh bìa trên điện thoại

**So sánh hai cách** (bản 960 của 5 ảnh bìa đang dùng):

| Cách | Dung lượng so với hiện tại | Ghi chú |
|---|---|---|
| WebP chất lượng 65 | −20 đến −30% | So 1:1 gần như không khác |
| WebP chất lượng 55 | −30 đến −40% | Bắt đầu thấy mờ ở chi tiết nhỏ |
| AVIF chất lượng 55 | −0 đến −20% | Ảnh gốc JPG đã xóa, phải chuyển từ WebP nên AVIF không nhẹ hơn bao nhiêu |
| AVIF chất lượng 45 | −30 đến −50% | Nhẹ nhất, nhưng phải thêm `<source type="image/avif">` và sửa script đổi ảnh theo mùa |

**Đã chọn WebP chất lượng 65.** `tools/optimize-images.js` nén lại bản 960 của 44 ảnh bìa từ bản 1920. Đây là bản điện thoại tải, và cũng là ảnh thẻ điểm đến.
- Kết quả nén từ cùng bản 1920 luôn giống nhau, và tool chỉ ghi khi file mới nhẹ hơn ít nhất 10%. Vì vậy chạy lại `npm run images` không nén chồng: đã kiểm tra, lần chạy thứ hai không đổi file nào.
- Tổng 44 file: 3.906 KB → 3.050 KB (−22%).
- Ví dụ: trang chủ (Hội An đèn lồng) 61 → 47 KB; trang Hội An 129 → 102 KB.

**LCP điện thoại:**
- **Lighthouse ở máy local** (7 lần): kết quả vẫn chia hai mức. Ở mức nhanh, trang chủ 2,67 → 2,38–2,68s; Hội An 3,16 → 2,56–3,16s.
- **Chrome thật, giả lập 4G chậm + CPU chậm 4 lần:** cả bản cũ và bản mới đều có LCP bằng FCP, khoảng 1,9–2,1s, tức đã dưới 2,5s. Ảnh bìa hiện cùng lúc với lần vẽ đầu tiên, nên ảnh nhẹ hơn không đổi số này.
- **Lợi ích chắc chắn:** mỗi lần mở trang trên điện thoại tải ít hơn 14–28 KB ảnh bìa.
