# Checklist đồ ăn Tết 2027

Trang: `https://kuromeido.github.io/tet-2027/`

Danh sách đồ ăn vặt, mì gói, nước uống… chuẩn bị Tết Đinh Mùi (Mùng 1 = 06/02/2027).
Dữ liệu lưu trong **Google Sheet trên Google Drive**, đọc/ghi qua một Apps Script Web App.

## Đang dùng
- Sheet: Tet2027_Checklist (Drive của kts.kuromeido) — https://docs.google.com/spreadsheets/d/1MylIoz6YGmCHgx7qpAuTpY6eAyf_YMx5034_a3Yq_do/edit
- Apps Script project: Tet2027 Checklist API (standalone, dùng openById tới Sheet trên)
- Web app URL và mật khẩu ghi gắn sẵn trong `SHEET_URL` / `WRITE_KEY` của index.html (trang tự kết nối, không cần cài đặt)
- Lưu ý: repo public nên ai đọc source cũng thấy WRITE_KEY. Đổi KEY trong Apps Script + WRITE_KEY nếu cần

## Cài đặt (5 phút, làm 1 lần)

1. Vào Google Drive → **New → Google Sheets**, đặt tên `Tet2027_Checklist`.
2. Trong Sheet: **Extensions → Apps Script**. Xoá code mẫu, dán toàn bộ `apps-script.gs`.
3. Đổi dòng `const KEY = 'doi-mat-khau-nay';` thành mật khẩu riêng → **Save**.
4. **Deploy → New deployment** → loại **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   → Deploy → Authorize (chọn tài khoản → Advanced → Go to … (unsafe) → Allow).
5. Copy **Web app URL** (đuôi `/exec`).
6. Dán URL vào `SHEET_URL` và mật khẩu vào `WRITE_KEY` trong `index.html`, rồi push.

Muốn mọi máy (điện thoại, người nhà) tự kết nối: dán URL vào `const SHEET_URL = '';`
trong `index.html` rồi push. Mật khẩu **không** để trong code (repo public) — mỗi máy nhập 1 lần.

## Quyền
- Ai có link trang: **xem** được danh sách.
- Ai có mật khẩu: **thêm / sửa / xoá / tick đã mua**.

## Sửa code Apps Script sau này
Deploy → **Manage deployments** → ✏️ → Version: **New version** → Deploy (giữ nguyên URL).

## Ghi chú giá
Giá trong danh sách gợi ý là **ước tính tham khảo** theo mức giá siêu thị lớn cuối 2026,
chưa tính khuyến mãi Tết — sửa trực tiếp trên trang theo giá thực tế ở MM Mega Market.
