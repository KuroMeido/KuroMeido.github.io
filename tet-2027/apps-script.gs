/**
 * Tết 2027 – Checklist đồ ăn · Backend Google Sheets (Google Drive)
 * ------------------------------------------------------------------
 * Cách dùng: xem tet-2027/README.md
 *  1. Tạo Google Sheet mới trên Drive → Extensions → Apps Script
 *  2. Dán toàn bộ file này vào Code.gs, đổi KEY bên dưới
 *  3. Deploy → New deployment → Web app
 *       Execute as: Me   ·   Who has access: Anyone
 *  4. Copy Web app URL (…/exec) dán vào trang tet-2027
 */

const KEY   = 'doi-mat-khau-nay';   // ← ĐỔI. Ai có mật khẩu này mới được thêm/sửa/xoá
const SHEET = 'Items';
const HEAD  = ['id', 'name', 'category', 'unit', 'price', 'qty', 'done', 'note', 'updated'];

function sheet_() {
  const ss = SpreadsheetApp.getActive();
  let s = ss.getSheetByName(SHEET);
  if (!s) {
    s = ss.insertSheet(SHEET);
    s.appendRow(HEAD);
    s.setFrozenRows(1);
    s.getRange(1, 1, 1, HEAD.length).setFontWeight('bold');
  }
  return s;
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function items_() {
  const v = sheet_().getDataRange().getValues();
  const h = v.shift();
  return v.filter(r => r[0] !== '').map(r => {
    const o = {};
    h.forEach((k, i) => (o[k] = r[i]));
    o.id = String(o.id);
    o.price = Number(o.price) || 0;
    o.qty = Number(o.qty) || 0;
    o.done = o.done === true || String(o.done).toUpperCase() === 'TRUE';
    o.updated = o.updated ? new Date(o.updated).toISOString() : '';
    return o;
  });
}

function findRow_(s, id) {
  const last = s.getLastRow();
  if (last < 2) return -1;
  const ids = s.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function toRow_(it) {
  return [
    String(it.id), String(it.name || '').slice(0, 200), String(it.category || 'Khác'),
    String(it.unit || ''), Number(it.price) || 0, Number(it.qty) || 0,
    !!it.done, String(it.note || '').slice(0, 500), new Date()
  ];
}

// Đọc danh sách: không cần mật khẩu
function doGet() {
  return out_({ ok: true, items: items_() });
}

// Ghi: cần mật khẩu. Body JSON gửi dạng text/plain để tránh CORS preflight.
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const b = JSON.parse((e.postData && e.postData.contents) || '{}');
    if (b.key !== KEY) return out_({ ok: false, error: 'Sai mật khẩu' });
    const s = sheet_();

    switch (b.action) {
      case 'ping':
        break;
      case 'upsert':
        (b.items || []).forEach(it => {
          if (!it.id) return;
          const r = findRow_(s, it.id);
          if (r > 0) s.getRange(r, 1, 1, HEAD.length).setValues([toRow_(it)]);
          else s.appendRow(toRow_(it));
        });
        break;
      case 'delete':
        (b.ids || []).forEach(id => {
          const r = findRow_(s, id);
          if (r > 0) s.deleteRow(r);
        });
        break;
      case 'seed': // chỉ chạy khi sheet đang trống
        if (s.getLastRow() < 2 && (b.items || []).length) {
          s.getRange(2, 1, b.items.length, HEAD.length).setValues(b.items.map(toRow_));
        }
        break;
      default:
        return out_({ ok: false, error: 'Unknown action' });
    }
    return out_({ ok: true, items: items_() });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
