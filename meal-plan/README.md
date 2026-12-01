# 🍱 Meal plan – Cơm hộp trưa T2–T6

Trang tĩnh (một file `index.html`) quản lý thực đơn cơm hộp, lịch sơ chế, danh sách đi chợ và bảng giá MM Mega Market. Không cần server hay Google Sheet.

- **Thực đơn**: món theo ngày, calo, chi phí/bữa, ngăn mát/cấp đông, đánh dấu Đã nấu/Đã ăn, chạm tên món để đổi món.
- **Sơ chế**: lịch sơ chế theo tuần (tick xong), bảo quản & hâm, hộp cơm còn trong tủ, nguyên liệu còn lại/thiếu.
- **Đi chợ**: tick đã mua, nhập giá thực tế, thêm món.
- **Giá**: sửa giá → tiền đi chợ tự tính lại.
- **Tổng quan**: tiền đi chợ theo tuần, calo trung bình, gợi ý tăng cân.

## Lưu dữ liệu
Mọi thay đổi lưu tự động trong trình duyệt (localStorage). Mỗi trình duyệt/thiết bị có dữ liệu riêng:
nút ⚙︎ → **Xuất sao lưu** (file .json) → mở trang trên máy khác → ⚙︎ → **Nhập sao lưu**.
Xoá dữ liệu duyệt web sẽ mất thay đổi, nên thỉnh thoảng xuất sao lưu.

## Sửa thực đơn gốc
Dữ liệu gốc nằm trong biến `SEED` ở đầu thẻ `<script>` của `index.html`. Thay đổi của bạn được lưu dạng "bản vá" theo ID, nên cập nhật `SEED` sau này (thêm tuần, thêm món) không làm mất phần đã tick.

## Ghi chú số liệu
- Giá **MM**: MM Mega Market online (An Phú) ngày 30/11/2026; giá **Ước tính** cần kiểm tra lại tại siêu thị.
- Calo ước tính từ định mức nguyên liệu (gồm 100 g gạo và 1 muỗng canh dầu/bữa), sai số khoảng ±15%.
- Không thay thế tư vấn dinh dưỡng; nếu khó tăng cân nên hỏi bác sĩ.
