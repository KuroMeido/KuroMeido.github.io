# 🍱 Meal plan – Cơm hộp trưa T2–T6

Web quản lý thực đơn 4 tuần (20 bữa trưa), danh sách đi chợ và bảng giá MM Mega Market, đồng bộ hai chiều với Google Sheet qua Google Apps Script.

- **Thực đơn**: món theo ngày, calo, chi phí/bữa, bảo quản (ngăn mát/cấp đông), đánh dấu Đã nấu/Đã ăn, chạm tên món để đổi món.
- **Đi chợ**: tick đã mua, nhập giá thực tế, thêm món.
- **Bảng giá**: sửa giá → tiền đi chợ tự tính lại (công thức trong Sheet).
- **Sơ chế**: món trong tuần, lịch sơ chế Chủ nhật (tick xong), bảo quản & hâm, hộp cơm còn trong tủ, nguyên liệu còn lại / thiếu.
- **Tổng quan**: ngân sách vs thực chi theo tuần, calo trung bình, gợi ý tăng cân.

Chưa kết nối thì trang chạy ở chế độ **Demo** với dữ liệu mẫu.

## Cài đặt (khoảng 5 phút)

### 1. Google Sheet + Apps Script
1. Vào [sheets.new](https://sheets.new) tạo Sheet trống, đặt tên ví dụ `Meal plan`.
2. **Tiện ích mở rộng → Apps Script**. Xoá code mặc định, dán toàn bộ nội dung `apps-script/Code.gs`, bấm **Lưu**.
3. Chọn hàm `setup` → **Chạy** → cấp quyền. Sheet sẽ có 4 tab: `Menu`, `Shopping`, `Prices`, `Settings`.
4. Mở **Nhật ký thực thi** để lấy **TOKEN** (quên thì chạy `showToken`).
5. **Triển khai → Tùy chọn triển khai mới → Ứng dụng web**
   - Thực thi với tư cách: **Tôi**
   - Người có quyền truy cập: **Bất kỳ ai**
   - Bấm Triển khai, sao chép **URL kết thúc bằng `/exec`**.

> **Đã chạy `setup()` trước đó?** Dán Code.gs mới rồi chạy `setupExtra()` – chỉ thêm tab `Prep` và `Usage`, không xoá dữ liệu cũ.

> Mọi yêu cầu đọc/ghi đều phải có token đúng. Nếu lộ token, chạy `resetToken` để tạo token mới.
> Sửa `Code.gs` xong phải **Quản lý triển khai → Chỉnh sửa → Phiên bản mới** thì web mới nhận thay đổi.

### 2. GitHub Pages
1. Thư mục `meal-plan/` nằm trong repo site `kuromeido.github.io` — chỉ cần commit & push.
2. Mở `https://kuromeido.github.io/meal-plan/` → nút ⚙︎ → dán URL `/exec` + token → **Lưu & tải**.

URL và token chỉ lưu trong trình duyệt của bạn (localStorage), không nằm trong repo.

## Cấu trúc Sheet

| Tab | Nội dung |
|---|---|
| `Menu` | ID, Tuần, Thứ, Ngày, Món chính, Ăn kèm, Bảo quản, Nguyên liệu, Chi phí/bữa, Calo, Trạng thái, Ghi chú |
| `Shopping` | ID, Tuần, Mã giá, Mặt hàng, Số lượng, Thành tiền dự tính (công thức), Đã mua, Giá thực tế, Ghi chú |
| `Prices` | ID, Mặt hàng, Quy cách, Giá, Nguồn (MM / Ước tính), Cập nhật |
| `Prep` | Lịch sơ chế Chủ nhật theo tuần, cột Xong (checkbox) |
| `Usage` | Định mức nguyên liệu cho từng món (dùng tính tồn kho) |
| `Settings` | start_date, budget_min/max, kcal_lunch, kcal_day, store |

## Ghi chú số liệu
- Giá **MM**: lấy từ MM Mega Market online (An Phú) ngày 30/11/2026; giá **Ước tính** cần kiểm tra lại tại siêu thị.
- Calo là ước tính từ định mức nguyên liệu (bao gồm 100 g gạo và 1 muỗng canh dầu ăn/bữa), sai số khoảng ±15%.
- Không thay thế tư vấn dinh dưỡng; nếu khó tăng cân nên hỏi bác sĩ.
