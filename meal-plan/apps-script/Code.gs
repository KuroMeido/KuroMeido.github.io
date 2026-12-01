/**
 * Meal Plan – Google Apps Script backend
 * 1) Tạo Google Sheet trống → Tiện ích mở rộng → Apps Script → dán toàn bộ file này.
 * 2) Chạy hàm setup() một lần (cấp quyền khi được hỏi). Mã token sẽ in ra ở Nhật ký thực thi.
 * 3) Triển khai → Tùy chọn triển khai mới → Ứng dụng web: "Thực thi với tư cách: Tôi",
 *    "Người có quyền truy cập: Bất kỳ ai". Sao chép URL /exec dán vào trang web.
 */

const SHEETS = { menu: 'Menu', shopping: 'Shopping', prices: 'Prices', settings: 'Settings', prep: 'Prep', usage: 'Usage' };
const ID_COL = { menu: 'ID', shopping: 'ID', prices: 'ID', settings: 'Khoá', prep: 'ID', usage: 'ID' };
const READONLY = { shopping: ['ID', 'Thành tiền dự tính'], menu: ['ID'], prices: ['ID'], settings: ['Khoá'], prep: ['ID'], usage: ['ID'] };
const STATUS = ['Chưa nấu', 'Đã nấu', 'Đã ăn', 'Bỏ qua'];

const SEED = {
 "menu": [
  {
   "ID": "W0-T4",
   "Tuần": 0,
   "Thứ": "T4",
   "Ngày": "2026-12-02",
   "Món chính": "Cà ri gà nấm nấu sữa",
   "Ăn kèm": "Cơm + dưa leo",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Nấm đùi gà tươi VN, Hành tây, Cà rốt Đà Lạt, Bí đỏ, Viên cà ri Nhật, Sữa tiệt trùng Vinamilk nguyên chất, Dưa leo Đà Lạt We Are Fresh",
   "Chi phí/bữa (ước tính)": 48500,
   "Calo (kcal)": 980,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W0-T5",
   "Tuần": 0,
   "Thứ": "T5",
   "Ngày": "2026-12-03",
   "Món chính": "Cơm chiên gà, trứng, nấm",
   "Ăn kèm": "Cải thìa luộc",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Trứng gà Happy Egg số 2, Nấm kim châm VN, Cà rốt Đà Lạt, Hành tây, Cải thìa",
   "Chi phí/bữa (ước tính)": 35500,
   "Calo (kcal)": 910,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W0-T6",
   "Tuần": 0,
   "Thứ": "T6",
   "Ngày": "2026-12-04",
   "Món chính": "Gà sốt kem nấm",
   "Ăn kèm": "Nui + bông cải + trứng cuộn rau củ",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Nấm đùi gà tươi VN, Nấm kim châm VN, Sữa tiệt trùng Vinamilk nguyên chất, Phô mai lát Chesdale Cheddar, Nui, Bông cải xanh đông lạnh MM, Trứng gà Happy Egg số 2, Cà rốt Đà Lạt",
   "Chi phí/bữa (ước tính)": 70500,
   "Calo (kcal)": 1120,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W1-T2",
   "Tuần": 1,
   "Thứ": "T2",
   "Ngày": "2026-12-07",
   "Món chính": "Cà ri gà nấm nấu sữa",
   "Ăn kèm": "Cơm + dưa leo",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Nấm đùi gà tươi VN, Hành tây, Cà rốt Đà Lạt, Bí đỏ, Viên cà ri Nhật, Sữa tiệt trùng Vinamilk nguyên chất, Dưa leo Đà Lạt We Are Fresh",
   "Chi phí/bữa (ước tính)": 48500,
   "Calo (kcal)": 980,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W1-T3",
   "Tuần": 1,
   "Thứ": "T3",
   "Ngày": "2026-12-08",
   "Món chính": "Gà sốt kem nấm",
   "Ăn kèm": "Nui + bông cải + trứng cuộn rau củ",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Nấm đùi gà tươi VN, Nấm kim châm VN, Sữa tiệt trùng Vinamilk nguyên chất, Phô mai lát Chesdale Cheddar, Nui, Bông cải xanh đông lạnh MM, Trứng gà Happy Egg số 2, Cà rốt Đà Lạt",
   "Chi phí/bữa (ước tính)": 70500,
   "Calo (kcal)": 1120,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W1-T4",
   "Tuần": 1,
   "Thứ": "T4",
   "Ngày": "2026-12-09",
   "Món chính": "Cơm chiên gà, trứng, nấm",
   "Ăn kèm": "Cải thìa luộc",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Trứng gà Happy Egg số 2, Nấm kim châm VN, Cà rốt Đà Lạt, Hành tây, Cải thìa",
   "Chi phí/bữa (ước tính)": 35500,
   "Calo (kcal)": 910,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W1-T5",
   "Tuần": 1,
   "Thứ": "T5",
   "Ngày": "2026-12-10",
   "Món chính": "Gà xào nấm đùi gà sốt dầu hào",
   "Ăn kèm": "Cơm + bông cải luộc",
   "Bảo quản": "Cấp đông",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Nấm đùi gà tươi VN, Hành tây, Dầu hào Kum Chun Lee Kum Kee, Bông cải xanh đông lạnh MM",
   "Chi phí/bữa (ước tính)": 56500,
   "Calo (kcal)": 830,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W1-T6",
   "Tuần": 1,
   "Thứ": "T6",
   "Ngày": "2026-12-11",
   "Món chính": "Cơm cà ri đút lò kiểu doria",
   "Ăn kèm": "Phô mai rắc mặt",
   "Bảo quản": "Cấp đông",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Nấm đùi gà tươi VN, Cà rốt Đà Lạt, Bí đỏ, Viên cà ri Nhật, Phô mai lát Chesdale Cheddar",
   "Chi phí/bữa (ước tính)": 58500,
   "Calo (kcal)": 1030,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W2-T2",
   "Tuần": 2,
   "Thứ": "T2",
   "Ngày": "2026-12-14",
   "Món chính": "Gà kho gừng nấm hương",
   "Ăn kèm": "Cơm + bông cải luộc",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Nấm hương tươi, Dầu hào Kum Chun Lee Kum Kee, Bông cải xanh đông lạnh MM",
   "Chi phí/bữa (ước tính)": 39000,
   "Calo (kcal)": 770,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W2-T3",
   "Tuần": 2,
   "Thứ": "T3",
   "Ngày": "2026-12-15",
   "Món chính": "Trứng chiên rau củ nấm phô mai (frittata) + gà xé",
   "Ăn kèm": "Cơm + dưa leo",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Trứng gà Happy Egg số 2, Sữa tiệt trùng Vinamilk nguyên chất, Phô mai lát Chesdale Cheddar, Nấm kim châm VN, Cà rốt Đà Lạt, Dưa leo Đà Lạt We Are Fresh",
   "Chi phí/bữa (ước tính)": 46000,
   "Calo (kcal)": 1030,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W2-T4",
   "Tuần": 2,
   "Thứ": "T4",
   "Ngày": "2026-12-16",
   "Món chính": "Nui xào gà nấm rau củ",
   "Ăn kèm": "Cải thìa luộc",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Nui, Nấm đùi gà tươi VN, Nấm kim châm VN, Cà rốt Đà Lạt, Hành tây, Dầu hào Kum Chun Lee Kum Kee, Cải thìa",
   "Chi phí/bữa (ước tính)": 48500,
   "Calo (kcal)": 750,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W2-T5",
   "Tuần": 2,
   "Thứ": "T5",
   "Ngày": "2026-12-17",
   "Món chính": "Cà ri gà bí đỏ",
   "Ăn kèm": "Cơm + dưa leo",
   "Bảo quản": "Cấp đông",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Bí đỏ, Hành tây, Cà rốt Đà Lạt, Viên cà ri Nhật, Sữa tiệt trùng Vinamilk nguyên chất, Dưa leo Đà Lạt We Are Fresh",
   "Chi phí/bữa (ước tính)": 42500,
   "Calo (kcal)": 970,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W2-T6",
   "Tuần": 2,
   "Thứ": "T6",
   "Ngày": "2026-12-18",
   "Món chính": "Gà sốt cà chua nấm hương",
   "Ăn kèm": "Cơm + cải thìa luộc",
   "Bảo quản": "Cấp đông",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Cà chua, Nấm hương tươi, Nấm đùi gà tươi VN, Cải thìa",
   "Chi phí/bữa (ước tính)": 60500,
   "Calo (kcal)": 830,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W3-T2",
   "Tuần": 3,
   "Thứ": "T2",
   "Ngày": "2026-12-21",
   "Món chính": "Gà áp chảo sốt teriyaki",
   "Ăn kèm": "Cơm + bông cải + trứng luộc",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Hành tây, Bông cải xanh đông lạnh MM, Trứng gà Happy Egg số 2",
   "Chi phí/bữa (ước tính)": 28500,
   "Calo (kcal)": 820,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W3-T3",
   "Tuần": 3,
   "Thứ": "T3",
   "Ngày": "2026-12-22",
   "Món chính": "Nui đút lò gà nấm sốt kem phô mai",
   "Ăn kèm": "Dưa leo",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Nui, Nấm đùi gà tươi VN, Sữa tiệt trùng Vinamilk nguyên chất, Phô mai lát Chesdale Cheddar, Dưa leo Đà Lạt We Are Fresh",
   "Chi phí/bữa (ước tính)": 63500,
   "Calo (kcal)": 950,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W3-T4",
   "Tuần": 3,
   "Thứ": "T4",
   "Ngày": "2026-12-23",
   "Món chính": "Cơm trộn kiểu Hàn: gà, trứng, rau củ, nấm",
   "Ăn kèm": "Cải thìa + cà rốt xào",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Trứng gà Happy Egg số 2, Nấm kim châm VN, Cà rốt Đà Lạt, Cải thìa, Bông cải xanh đông lạnh MM",
   "Chi phí/bữa (ước tính)": 35500,
   "Calo (kcal)": 850,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W3-T5",
   "Tuần": 3,
   "Thứ": "T5",
   "Ngày": "2026-12-24",
   "Món chính": "Gà xào sả ớt nấm đùi gà",
   "Ăn kèm": "Cơm + cải thìa luộc",
   "Bảo quản": "Cấp đông",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Nấm đùi gà tươi VN, Hành tây, Cải thìa",
   "Chi phí/bữa (ước tính)": 52000,
   "Calo (kcal)": 800,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W3-T6",
   "Tuần": 3,
   "Thứ": "T6",
   "Ngày": "2026-12-25",
   "Món chính": "Cà ri gà rau củ nấm",
   "Ăn kèm": "Cơm + dưa leo",
   "Bảo quản": "Cấp đông",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Nấm kim châm VN, Cà rốt Đà Lạt, Hành tây, Viên cà ri Nhật, Sữa tiệt trùng Vinamilk nguyên chất, Dưa leo Đà Lạt We Are Fresh",
   "Chi phí/bữa (ước tính)": 45500,
   "Calo (kcal)": 970,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W4-T2",
   "Tuần": 4,
   "Thứ": "T2",
   "Ngày": "2026-12-28",
   "Món chính": "Gà sốt nấm kem (stroganoff)",
   "Ăn kèm": "Cơm + cà rốt luộc",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Nấm đùi gà tươi VN, Nấm kim châm VN, Hành tây, Sữa tiệt trùng Vinamilk nguyên chất, Cà rốt Đà Lạt",
   "Chi phí/bữa (ước tính)": 50000,
   "Calo (kcal)": 920,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W4-T3",
   "Tuần": 4,
   "Thứ": "T3",
   "Ngày": "2026-12-29",
   "Món chính": "Trứng chưng sữa nấm gà xé",
   "Ăn kèm": "Cơm + cải thìa luộc",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Trứng gà Happy Egg số 2, Sữa tiệt trùng Vinamilk nguyên chất, Nấm rơm tươi, Cải thìa",
   "Chi phí/bữa (ước tính)": 40500,
   "Calo (kcal)": 910,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W4-T4",
   "Tuần": 4,
   "Thứ": "T4",
   "Ngày": "2026-12-30",
   "Món chính": "Cơm chiên cà ri gà trứng",
   "Ăn kèm": "Dưa leo",
   "Bảo quản": "Ngăn mát",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Trứng gà Happy Egg số 2, Viên cà ri Nhật, Hành tây, Cà rốt Đà Lạt, Dưa leo Đà Lạt We Are Fresh",
   "Chi phí/bữa (ước tính)": 35000,
   "Calo (kcal)": 950,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W4-T5",
   "Tuần": 4,
   "Thứ": "T5",
   "Ngày": "2026-12-31",
   "Món chính": "Gà kho nấm rơm",
   "Ăn kèm": "Cơm + cải thìa luộc",
   "Bảo quản": "Cấp đông",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Nấm rơm tươi, Dầu hào Kum Chun Lee Kum Kee, Cải thìa",
   "Chi phí/bữa (ước tính)": 35000,
   "Calo (kcal)": 750,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": ""
  },
  {
   "ID": "W4-T6",
   "Tuần": 4,
   "Thứ": "T6",
   "Ngày": "2027-01-01",
   "Món chính": "Cơm cà ri đút lò kiểu doria",
   "Ăn kèm": "Phô mai rắc mặt",
   "Bảo quản": "Cấp đông",
   "Nguyên liệu chính": "Ức gà phi lê tươi, Nấm đùi gà tươi VN, Cà rốt Đà Lạt, Hành tây, Viên cà ri Nhật, Phô mai lát Chesdale Cheddar",
   "Chi phí/bữa (ước tính)": 57500,
   "Calo (kcal)": 1020,
   "Trạng thái": "Chưa nấu",
   "Ghi chú": "Nghỉ Tết Dương lịch – có thể ăn ở nhà"
  }
 ],
 "shopping": [
  {
   "ID": "W0-01",
   "Tuần": 0,
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Số lượng (đơn vị mua)": 0.4,
   "Thành tiền dự tính": 44000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "400g cho 3 bữa"
  },
  {
   "ID": "W0-02",
   "Tuần": 0,
   "Mã giá": "P03",
   "Mặt hàng": "Trứng gà Happy Egg số 2",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 28000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "Dùng tiếp tuần 1"
  },
  {
   "ID": "W0-03",
   "Tuần": 0,
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Số lượng (đơn vị mua)": 2,
   "Thành tiền dự tính": 58400,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W0-04",
   "Tuần": 0,
   "Mã giá": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 13000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W0-05",
   "Tuần": 0,
   "Mã giá": "P16",
   "Mặt hàng": "Cải thìa",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 20000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W0-06",
   "Tuần": 0,
   "Mã giá": "P17",
   "Mặt hàng": "Dưa leo Đà Lạt We Are Fresh",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 18000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W0-07",
   "Tuần": 0,
   "Mã giá": "P14",
   "Mặt hàng": "Bí đỏ",
   "Số lượng (đơn vị mua)": 0.3,
   "Thành tiền dự tính": 7500,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "1 miếng ~300g"
  },
  {
   "ID": "W0-08",
   "Tuần": 0,
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 15000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W0-09",
   "Tuần": 0,
   "Mã giá": "P20",
   "Mặt hàng": "Viên cà ri Nhật (S&B Golden Curry)",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 85000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "Dùng cả tháng"
  },
  {
   "ID": "W0-10",
   "Tuần": 0,
   "Mã giá": "P04",
   "Mặt hàng": "Sữa tiệt trùng Vinamilk nguyên chất",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 35800,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "Dùng tới tuần 2"
  },
  {
   "ID": "W0-11",
   "Tuần": 0,
   "Mã giá": "P05",
   "Mặt hàng": "Phô mai lát Chesdale Cheddar",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 85500,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "Dùng cả tháng"
  },
  {
   "ID": "W0-12",
   "Tuần": 0,
   "Mã giá": "P21",
   "Mặt hàng": "Nui",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 25000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "Dùng tới tuần 3"
  },
  {
   "ID": "W0-13",
   "Tuần": 0,
   "Mã giá": "P15",
   "Mặt hàng": "Bông cải xanh đông lạnh MM",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 69000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "Dùng tới tuần 3"
  },
  {
   "ID": "W0-14",
   "Tuần": 0,
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 20000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "Dùng cả tháng"
  },
  {
   "ID": "W0-15",
   "Tuần": 0,
   "Mã giá": "P13",
   "Mặt hàng": "Hành tây",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 30000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "Dùng cả tháng"
  },
  {
   "ID": "W1-01",
   "Tuần": 1,
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Số lượng (đơn vị mua)": 0.6,
   "Thành tiền dự tính": 66000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "600g, luộc/áp chảo sẵn Chủ nhật"
  },
  {
   "ID": "W1-02",
   "Tuần": 1,
   "Mã giá": "P03",
   "Mặt hàng": "Trứng gà Happy Egg số 2",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 28000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "Dùng cho tuần 1–2"
  },
  {
   "ID": "W1-03",
   "Tuần": 1,
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Số lượng (đơn vị mua)": 2,
   "Thành tiền dự tính": 58400,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W1-04",
   "Tuần": 1,
   "Mã giá": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 13000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W1-05",
   "Tuần": 1,
   "Mã giá": "P14",
   "Mặt hàng": "Bí đỏ",
   "Số lượng (đơn vị mua)": 0.5,
   "Thành tiền dự tính": 12500,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "Khoảng 500g"
  },
  {
   "ID": "W1-06",
   "Tuần": 1,
   "Mã giá": "P16",
   "Mặt hàng": "Cải thìa",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 20000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W1-07",
   "Tuần": 1,
   "Mã giá": "P17",
   "Mặt hàng": "Dưa leo Đà Lạt We Are Fresh",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 18000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W1-08",
   "Tuần": 1,
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 15000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W1-09",
   "Tuần": 1,
   "Mã giá": "P22",
   "Mặt hàng": "Dầu hào Kum Chun Lee Kum Kee",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 32000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "Dùng cả tháng"
  },
  {
   "ID": "W2-01",
   "Tuần": 2,
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Số lượng (đơn vị mua)": 0.6,
   "Thành tiền dự tính": 66000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W2-02",
   "Tuần": 2,
   "Mã giá": "P11",
   "Mặt hàng": "Nấm hương tươi",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 27000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W2-03",
   "Tuần": 2,
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 29200,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W2-04",
   "Tuần": 2,
   "Mã giá": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 13000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W2-05",
   "Tuần": 2,
   "Mã giá": "P14",
   "Mặt hàng": "Bí đỏ",
   "Số lượng (đơn vị mua)": 0.5,
   "Thành tiền dự tính": 12500,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "Khoảng 500g"
  },
  {
   "ID": "W2-06",
   "Tuần": 2,
   "Mã giá": "P18",
   "Mặt hàng": "Cà chua",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 18000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W2-07",
   "Tuần": 2,
   "Mã giá": "P16",
   "Mặt hàng": "Cải thìa",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 20000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W2-08",
   "Tuần": 2,
   "Mã giá": "P17",
   "Mặt hàng": "Dưa leo Đà Lạt We Are Fresh",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 18000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W2-09",
   "Tuần": 2,
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 15000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W3-01",
   "Tuần": 3,
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Số lượng (đơn vị mua)": 0.6,
   "Thành tiền dự tính": 66000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W3-02",
   "Tuần": 3,
   "Mã giá": "P03",
   "Mặt hàng": "Trứng gà Happy Egg số 2",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 28000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": "Dùng tuần 3–4"
  },
  {
   "ID": "W3-03",
   "Tuần": 3,
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Số lượng (đơn vị mua)": 2,
   "Thành tiền dự tính": 58400,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W3-04",
   "Tuần": 3,
   "Mã giá": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 13000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W3-05",
   "Tuần": 3,
   "Mã giá": "P16",
   "Mặt hàng": "Cải thìa",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 20000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W3-06",
   "Tuần": 3,
   "Mã giá": "P17",
   "Mặt hàng": "Dưa leo Đà Lạt We Are Fresh",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 18000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W3-07",
   "Tuần": 3,
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 15000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W4-01",
   "Tuần": 4,
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Số lượng (đơn vị mua)": 0.6,
   "Thành tiền dự tính": 66000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W4-02",
   "Tuần": 4,
   "Mã giá": "P04",
   "Mặt hàng": "Sữa tiệt trùng Vinamilk nguyên chất",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 35800,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W4-03",
   "Tuần": 4,
   "Mã giá": "P10",
   "Mặt hàng": "Nấm rơm tươi",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 25000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W4-04",
   "Tuần": 4,
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 29200,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W4-05",
   "Tuần": 4,
   "Mã giá": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 13000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W4-06",
   "Tuần": 4,
   "Mã giá": "P16",
   "Mặt hàng": "Cải thìa",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 20000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W4-07",
   "Tuần": 4,
   "Mã giá": "P17",
   "Mặt hàng": "Dưa leo Đà Lạt We Are Fresh",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 18000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  },
  {
   "ID": "W4-08",
   "Tuần": 4,
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Số lượng (đơn vị mua)": 1,
   "Thành tiền dự tính": 15000,
   "Đã mua": false,
   "Giá thực tế": "",
   "Ghi chú": ""
  }
 ],
 "prices": [
  {
   "ID": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Quy cách": "1 kg",
   "Giá (VND)": 110000,
   "Nguồn": "Ước tính",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P02",
   "Mặt hàng": "Gà nướng sốt tiêu tỏi (thay thế nhanh)",
   "Quy cách": "1 con",
   "Giá (VND)": 99000,
   "Nguồn": "MM An Phú (online)",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P03",
   "Mặt hàng": "Trứng gà Happy Egg số 2",
   "Quy cách": "hộp 10 quả",
   "Giá (VND)": 28000,
   "Nguồn": "MM An Phú (online)",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P04",
   "Mặt hàng": "Sữa tiệt trùng Vinamilk nguyên chất",
   "Quy cách": "lốc 4 x 180ml",
   "Giá (VND)": 35800,
   "Nguồn": "MM An Phú (online)",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P05",
   "Mặt hàng": "Phô mai lát Chesdale Cheddar",
   "Quy cách": "gói 250g (~12 lát)",
   "Giá (VND)": 85500,
   "Nguồn": "MM An Phú (online)",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P06",
   "Mặt hàng": "Sữa chua Vinamilk không đường (tuỳ chọn)",
   "Quy cách": "lốc 4 hộp",
   "Giá (VND)": 24000,
   "Nguồn": "MM An Phú (online)",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Quy cách": "gói 200g",
   "Giá (VND)": 29200,
   "Nguồn": "MM An Phú (online)",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Quy cách": "gói 150g",
   "Giá (VND)": 13000,
   "Nguồn": "MM An Phú (online)",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P10",
   "Mặt hàng": "Nấm rơm tươi",
   "Quy cách": "gói 200g",
   "Giá (VND)": 25000,
   "Nguồn": "Ước tính",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P11",
   "Mặt hàng": "Nấm hương tươi",
   "Quy cách": "gói 150g",
   "Giá (VND)": 27000,
   "Nguồn": "Ước tính",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Quy cách": "1 kg",
   "Giá (VND)": 20000,
   "Nguồn": "MM An Phú (online)",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P13",
   "Mặt hàng": "Hành tây",
   "Quy cách": "1 kg",
   "Giá (VND)": 30000,
   "Nguồn": "Ước tính",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P14",
   "Mặt hàng": "Bí đỏ",
   "Quy cách": "1 kg",
   "Giá (VND)": 25000,
   "Nguồn": "Ước tính",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P15",
   "Mặt hàng": "Bông cải xanh đông lạnh MM",
   "Quy cách": "gói 1 kg",
   "Giá (VND)": 69000,
   "Nguồn": "MM An Phú (online)",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P16",
   "Mặt hàng": "Cải thìa",
   "Quy cách": "500 g",
   "Giá (VND)": 20000,
   "Nguồn": "Ước tính",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P17",
   "Mặt hàng": "Dưa leo Đà Lạt We Are Fresh",
   "Quy cách": "gói 500g",
   "Giá (VND)": 18000,
   "Nguồn": "MM An Phú (online)",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P18",
   "Mặt hàng": "Cà chua",
   "Quy cách": "500 g",
   "Giá (VND)": 18000,
   "Nguồn": "Ước tính",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Quy cách": "1 lần mua",
   "Giá (VND)": 15000,
   "Nguồn": "Ước tính",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P20",
   "Mặt hàng": "Viên cà ri Nhật (S&B Golden Curry)",
   "Quy cách": "hộp ~220g (~10 phần)",
   "Giá (VND)": 85000,
   "Nguồn": "Ước tính",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P21",
   "Mặt hàng": "Nui",
   "Quy cách": "gói 400g",
   "Giá (VND)": 25000,
   "Nguồn": "Ước tính",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P22",
   "Mặt hàng": "Dầu hào Kum Chun Lee Kum Kee",
   "Quy cách": "chai 510g",
   "Giá (VND)": 32000,
   "Nguồn": "MM An Phú (online)",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Quy cách": "5 kg",
   "Giá (VND)": 110000,
   "Nguồn": "Ước tính",
   "Cập nhật": "2026-11-30"
  },
  {
   "ID": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Quy cách": "chai 1 lít",
   "Giá (VND)": 55000,
   "Nguồn": "Ước tính",
   "Cập nhật": "2026-11-30"
  }
 ],
 "settings": [
  {
   "Khoá": "start_date",
   "Giá trị": "2026-12-07",
   "Mô tả": "Thứ Hai của tuần 1"
  },
  {
   "Khoá": "budget_min",
   "Giá trị": 35000,
   "Mô tả": "Ngân sách tối thiểu/bữa"
  },
  {
   "Khoá": "budget_max",
   "Giá trị": 50000,
   "Mô tả": "Ngân sách tối đa/bữa"
  },
  {
   "Khoá": "kcal_lunch",
   "Giá trị": 800,
   "Mô tả": "Mục tiêu calo bữa trưa"
  },
  {
   "Khoá": "kcal_day",
   "Giá trị": 2200,
   "Mô tả": "Mục tiêu calo cả ngày (tăng cân)"
  },
  {
   "Khoá": "store",
   "Giá trị": "MM Mega Market An Phú",
   "Mô tả": "Nơi mua chính"
  }
 ],
 "prep": [
  {
   "ID": "W0-S01",
   "Tuần": 0,
   "Ngày sơ chế": "2026-12-01",
   "Bước": 1,
   "Việc": "Vo gạo, nấu nồi cơm 2 phần; để nguội 1 phần cất ngăn mát cho cơm chiên T5",
   "Phút": 5,
   "Món liên quan": "T4, T5",
   "Xong": false
  },
  {
   "ID": "W0-S02",
   "Tuần": 0,
   "Ngày sơ chế": "2026-12-01",
   "Bước": 2,
   "Việc": "Cắt 400g ức gà thành 3 phần ~120g",
   "Phút": 10,
   "Món liên quan": "T4–T6",
   "Xong": false
  },
  {
   "ID": "W0-S03",
   "Tuần": 0,
   "Ngày sơ chế": "2026-12-01",
   "Bước": 3,
   "Việc": "Rửa, cắt nấm đùi gà, kim châm, hành tây, cà rốt, bí đỏ",
   "Phút": 15,
   "Món liên quan": "T4–T6",
   "Xong": false
  },
  {
   "ID": "W0-S04",
   "Tuần": 0,
   "Ngày sơ chế": "2026-12-01",
   "Bước": 4,
   "Việc": "Nấu cà ri gà nấm nấu sữa; trong lúc chờ luộc nui hơi sống, luộc tái bông cải và cải thìa",
   "Phút": 25,
   "Món liên quan": "T4, T6",
   "Xong": false
  },
  {
   "ID": "W0-S05",
   "Tuần": 0,
   "Ngày sơ chế": "2026-12-01",
   "Bước": 5,
   "Việc": "Gà sốt kem nấm + trứng cuộn rau củ",
   "Phút": 15,
   "Món liên quan": "T6",
   "Xong": false
  },
  {
   "ID": "W0-S06",
   "Tuần": 0,
   "Ngày sơ chế": "2026-12-01",
   "Bước": 6,
   "Việc": "Chiên cơm gà, trứng, nấm kim châm (có thể để sáng T5 nếu có thời gian)",
   "Phút": 10,
   "Món liên quan": "T5",
   "Xong": false
  },
  {
   "ID": "W0-S07",
   "Tuần": 0,
   "Ngày sơ chế": "2026-12-01",
   "Bước": 7,
   "Việc": "Để nguội → chia hộp, dán nhãn ngày, cất ngăn mát (ăn trước T6 04/12)",
   "Phút": 5,
   "Món liên quan": "T4–T6",
   "Xong": false
  },
  {
   "ID": "W1-S01",
   "Tuần": 1,
   "Ngày sơ chế": "2026-12-06",
   "Bước": 1,
   "Việc": "Vo gạo, nấu nồi cơm 4 phần (để riêng 1 phần nguội cho cơm chiên T4)",
   "Phút": 5,
   "Món liên quan": "T2–T6",
   "Xong": false
  },
  {
   "ID": "W1-S02",
   "Tuần": 1,
   "Ngày sơ chế": "2026-12-06",
   "Bước": 2,
   "Việc": "Cắt 600g ức gà thành 5 phần ~120g; luộc 3 phần (T2–T4), ướp sẵn 2 phần (T5, T6)",
   "Phút": 20,
   "Món liên quan": "Tất cả",
   "Xong": false
  },
  {
   "ID": "W1-S03",
   "Tuần": 1,
   "Ngày sơ chế": "2026-12-06",
   "Bước": 3,
   "Việc": "Rửa, cắt rau củ: hành tây, cà rốt, bí đỏ, nấm đùi gà, nấm kim châm",
   "Phút": 20,
   "Món liên quan": "Tất cả",
   "Xong": false
  },
  {
   "ID": "W1-S04",
   "Tuần": 1,
   "Ngày sơ chế": "2026-12-06",
   "Bước": 4,
   "Việc": "Luộc tái bông cải và cải thìa, để thật ráo, chia hộp nhỏ",
   "Phút": 10,
   "Món liên quan": "T3, T4, T5",
   "Xong": false
  },
  {
   "ID": "W1-S05",
   "Tuần": 1,
   "Ngày sơ chế": "2026-12-06",
   "Bước": 5,
   "Việc": "Nấu cà ri gà nấm nấu sữa; chia 1 phần cho T2, 1 phần cho doria T6",
   "Phút": 25,
   "Món liên quan": "T2, T6",
   "Xong": false
  },
  {
   "ID": "W1-S06",
   "Tuần": 1,
   "Ngày sơ chế": "2026-12-06",
   "Bước": 6,
   "Việc": "Gà sốt kem nấm + luộc nui hơi sống + chiên trứng cuộn rau củ",
   "Phút": 20,
   "Món liên quan": "T3",
   "Xong": false
  },
  {
   "ID": "W1-S07",
   "Tuần": 1,
   "Ngày sơ chế": "2026-12-06",
   "Bước": 7,
   "Việc": "Chiên cơm gà, trứng, nấm kim châm",
   "Phút": 10,
   "Món liên quan": "T4",
   "Xong": false
  },
  {
   "ID": "W1-S08",
   "Tuần": 1,
   "Ngày sơ chế": "2026-12-06",
   "Bước": 8,
   "Việc": "Xào gà với nấm đùi gà, hành tây, dầu hào",
   "Phút": 10,
   "Món liên quan": "T5",
   "Xong": false
  },
  {
   "ID": "W1-S09",
   "Tuần": 1,
   "Ngày sơ chế": "2026-12-06",
   "Bước": 9,
   "Việc": "Để nguội hẳn → chia hộp, dán nhãn ngày. T2–T4 ngăn mát, T5–T6 ngăn đá",
   "Phút": 10,
   "Món liên quan": "T2–T6",
   "Xong": false
  },
  {
   "ID": "W2-S01",
   "Tuần": 2,
   "Ngày sơ chế": "2026-12-13",
   "Bước": 1,
   "Việc": "Nấu nồi cơm 4 phần",
   "Phút": 5,
   "Món liên quan": "T2, T3, T5, T6",
   "Xong": false
  },
  {
   "ID": "W2-S02",
   "Tuần": 2,
   "Ngày sơ chế": "2026-12-13",
   "Bước": 2,
   "Việc": "Cắt ức gà 5 phần; luộc rồi xé 1 phần cho frittata T3",
   "Phút": 20,
   "Món liên quan": "Tất cả",
   "Xong": false
  },
  {
   "ID": "W2-S03",
   "Tuần": 2,
   "Ngày sơ chế": "2026-12-13",
   "Bước": 3,
   "Việc": "Rửa, cắt nấm hương, nấm đùi gà, kim châm, bí đỏ, cà chua, cà rốt",
   "Phút": 20,
   "Món liên quan": "Tất cả",
   "Xong": false
  },
  {
   "ID": "W2-S04",
   "Tuần": 2,
   "Ngày sơ chế": "2026-12-13",
   "Bước": 4,
   "Việc": "Luộc tái bông cải và cải thìa",
   "Phút": 10,
   "Món liên quan": "T2, T4, T6",
   "Xong": false
  },
  {
   "ID": "W2-S05",
   "Tuần": 2,
   "Ngày sơ chế": "2026-12-13",
   "Bước": 5,
   "Việc": "Kho gà gừng với nấm hương, dầu hào",
   "Phút": 20,
   "Món liên quan": "T2",
   "Xong": false
  },
  {
   "ID": "W2-S06",
   "Tuần": 2,
   "Ngày sơ chế": "2026-12-13",
   "Bước": 6,
   "Việc": "Đánh 3 trứng + sữa + phô mai + rau củ nấm + gà xé → chiên chảo nắp đậy (frittata)",
   "Phút": 15,
   "Món liên quan": "T3",
   "Xong": false
  },
  {
   "ID": "W2-S07",
   "Tuần": 2,
   "Ngày sơ chế": "2026-12-13",
   "Bước": 7,
   "Việc": "Luộc nui hơi sống, xào nui với gà, nấm, rau củ",
   "Phút": 15,
   "Món liên quan": "T4",
   "Xong": false
  },
  {
   "ID": "W2-S08",
   "Tuần": 2,
   "Ngày sơ chế": "2026-12-13",
   "Bước": 8,
   "Việc": "Nấu cà ri gà bí đỏ (cấp đông)",
   "Phút": 25,
   "Món liên quan": "T5",
   "Xong": false
  },
  {
   "ID": "W2-S09",
   "Tuần": 2,
   "Ngày sơ chế": "2026-12-13",
   "Bước": 9,
   "Việc": "Gà sốt cà chua nấm hương (cấp đông)",
   "Phút": 15,
   "Món liên quan": "T6",
   "Xong": false
  },
  {
   "ID": "W2-S10",
   "Tuần": 2,
   "Ngày sơ chế": "2026-12-13",
   "Bước": 10,
   "Việc": "Để nguội → chia hộp, dán nhãn. T2–T4 ngăn mát, T5–T6 ngăn đá",
   "Phút": 10,
   "Món liên quan": "T2–T6",
   "Xong": false
  },
  {
   "ID": "W3-S01",
   "Tuần": 3,
   "Ngày sơ chế": "2026-12-20",
   "Bước": 1,
   "Việc": "Nấu nồi cơm 4 phần",
   "Phút": 5,
   "Món liên quan": "T2, T4, T5, T6",
   "Xong": false
  },
  {
   "ID": "W3-S02",
   "Tuần": 3,
   "Ngày sơ chế": "2026-12-20",
   "Bước": 2,
   "Việc": "Cắt ức gà 5 phần; ướp 1 phần teriyaki (nước tương + đường + tỏi)",
   "Phút": 15,
   "Món liên quan": "Tất cả",
   "Xong": false
  },
  {
   "ID": "W3-S03",
   "Tuần": 3,
   "Ngày sơ chế": "2026-12-20",
   "Bước": 3,
   "Việc": "Rửa, cắt nấm đùi gà, kim châm, cà rốt, hành tây; luộc tái bông cải, cải thìa",
   "Phút": 25,
   "Món liên quan": "Tất cả",
   "Xong": false
  },
  {
   "ID": "W3-S04",
   "Tuần": 3,
   "Ngày sơ chế": "2026-12-20",
   "Bước": 4,
   "Việc": "Áp chảo gà sốt teriyaki; luộc 1 quả trứng",
   "Phút": 15,
   "Món liên quan": "T2",
   "Xong": false
  },
  {
   "ID": "W3-S05",
   "Tuần": 3,
   "Ngày sơ chế": "2026-12-20",
   "Bước": 5,
   "Việc": "Luộc nui, trộn gà + nấm + sốt kem sữa, rắc phô mai (nướng hoặc quay vi sóng cho chảy)",
   "Phút": 20,
   "Món liên quan": "T3",
   "Xong": false
  },
  {
   "ID": "W3-S06",
   "Tuần": 3,
   "Ngày sơ chế": "2026-12-20",
   "Bước": 6,
   "Việc": "Xào riêng cà rốt, cải thìa, nấm kim châm; ốp la trứng; gà xé cho cơm trộn",
   "Phút": 15,
   "Món liên quan": "T4",
   "Xong": false
  },
  {
   "ID": "W3-S07",
   "Tuần": 3,
   "Ngày sơ chế": "2026-12-20",
   "Bước": 7,
   "Việc": "Xào gà sả ớt nấm đùi gà (cấp đông)",
   "Phút": 10,
   "Món liên quan": "T5",
   "Xong": false
  },
  {
   "ID": "W3-S08",
   "Tuần": 3,
   "Ngày sơ chế": "2026-12-20",
   "Bước": 8,
   "Việc": "Nấu cà ri gà rau củ nấm (cấp đông)",
   "Phút": 25,
   "Món liên quan": "T6",
   "Xong": false
  },
  {
   "ID": "W3-S09",
   "Tuần": 3,
   "Ngày sơ chế": "2026-12-20",
   "Bước": 9,
   "Việc": "Để nguội → chia hộp, dán nhãn. T2–T4 ngăn mát, T5–T6 ngăn đá",
   "Phút": 10,
   "Món liên quan": "T2–T6",
   "Xong": false
  },
  {
   "ID": "W4-S01",
   "Tuần": 4,
   "Ngày sơ chế": "2026-12-27",
   "Bước": 1,
   "Việc": "Nấu nồi cơm 4 phần (để 1 phần nguội cho cơm chiên T4)",
   "Phút": 5,
   "Món liên quan": "T2–T6",
   "Xong": false
  },
  {
   "ID": "W4-S02",
   "Tuần": 4,
   "Ngày sơ chế": "2026-12-27",
   "Bước": 2,
   "Việc": "Cắt ức gà 5 phần; luộc xé 1 phần cho trứng chưng T3",
   "Phút": 15,
   "Món liên quan": "Tất cả",
   "Xong": false
  },
  {
   "ID": "W4-S03",
   "Tuần": 4,
   "Ngày sơ chế": "2026-12-27",
   "Bước": 3,
   "Việc": "Rửa, cắt nấm đùi gà, kim châm, nấm rơm, cà rốt, hành tây; luộc cải thìa, cà rốt",
   "Phút": 25,
   "Món liên quan": "Tất cả",
   "Xong": false
  },
  {
   "ID": "W4-S04",
   "Tuần": 4,
   "Ngày sơ chế": "2026-12-27",
   "Bước": 4,
   "Việc": "Gà sốt nấm kem (stroganoff)",
   "Phút": 20,
   "Món liên quan": "T2",
   "Xong": false
  },
  {
   "ID": "W4-S05",
   "Tuần": 4,
   "Ngày sơ chế": "2026-12-27",
   "Bước": 5,
   "Việc": "Trứng chưng sữa với nấm rơm + gà xé (hấp 15 phút)",
   "Phút": 20,
   "Món liên quan": "T3",
   "Xong": false
  },
  {
   "ID": "W4-S06",
   "Tuần": 4,
   "Ngày sơ chế": "2026-12-27",
   "Bước": 6,
   "Việc": "Cơm chiên cà ri gà trứng (dùng ½ phần viên cà ri)",
   "Phút": 10,
   "Món liên quan": "T4",
   "Xong": false
  },
  {
   "ID": "W4-S07",
   "Tuần": 4,
   "Ngày sơ chế": "2026-12-27",
   "Bước": 7,
   "Việc": "Gà kho nấm rơm (cấp đông)",
   "Phút": 20,
   "Món liên quan": "T5",
   "Xong": false
  },
  {
   "ID": "W4-S08",
   "Tuần": 4,
   "Ngày sơ chế": "2026-12-27",
   "Bước": 8,
   "Việc": "Cà ri gà nấm cho doria (cấp đông; sáng T6 rắc phô mai rồi quay)",
   "Phút": 20,
   "Món liên quan": "T6",
   "Xong": false
  },
  {
   "ID": "W4-S09",
   "Tuần": 4,
   "Ngày sơ chế": "2026-12-27",
   "Bước": 9,
   "Việc": "Để nguội → chia hộp, dán nhãn. T2–T4 ngăn mát, T5–T6 ngăn đá. T6 01/01 nghỉ lễ: có thể để dành",
   "Phút": 10,
   "Món liên quan": "T2–T6",
   "Xong": false
  }
 ],
 "usage": [
  {
   "ID": "W0-T4-P01",
   "Món (ID)": "W0-T4",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W0-T4-P07",
   "Món (ID)": "W0-T4",
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Lượng dùng (đơn vị mua)": 0.25
  },
  {
   "ID": "W0-T4-P13",
   "Món (ID)": "W0-T4",
   "Mã giá": "P13",
   "Mặt hàng": "Hành tây",
   "Lượng dùng (đơn vị mua)": 0.06
  },
  {
   "ID": "W0-T4-P12",
   "Món (ID)": "W0-T4",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.05
  },
  {
   "ID": "W0-T4-P14",
   "Món (ID)": "W0-T4",
   "Mã giá": "P14",
   "Mặt hàng": "Bí đỏ",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W0-T4-P20",
   "Món (ID)": "W0-T4",
   "Mã giá": "P20",
   "Mặt hàng": "Viên cà ri Nhật (S&B Golden Curry)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W0-T4-P04",
   "Món (ID)": "W0-T4",
   "Mã giá": "P04",
   "Mặt hàng": "Sữa tiệt trùng Vinamilk nguyên chất",
   "Lượng dùng (đơn vị mua)": 0.125
  },
  {
   "ID": "W0-T4-P23",
   "Món (ID)": "W0-T4",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W0-T4-P17",
   "Món (ID)": "W0-T4",
   "Mã giá": "P17",
   "Mặt hàng": "Dưa leo Đà Lạt We Are Fresh",
   "Lượng dùng (đơn vị mua)": 0.3
  },
  {
   "ID": "W0-T4-P19",
   "Món (ID)": "W0-T4",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W0-T4-P24",
   "Món (ID)": "W0-T4",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W0-T5-P01",
   "Món (ID)": "W0-T5",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W0-T5-P03",
   "Món (ID)": "W0-T5",
   "Mã giá": "P03",
   "Mặt hàng": "Trứng gà Happy Egg số 2",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W0-T5-P09",
   "Món (ID)": "W0-T5",
   "Mã giá": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W0-T5-P12",
   "Món (ID)": "W0-T5",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.03
  },
  {
   "ID": "W0-T5-P13",
   "Món (ID)": "W0-T5",
   "Mã giá": "P13",
   "Mặt hàng": "Hành tây",
   "Lượng dùng (đơn vị mua)": 0.03
  },
  {
   "ID": "W0-T5-P23",
   "Món (ID)": "W0-T5",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W0-T5-P16",
   "Món (ID)": "W0-T5",
   "Mã giá": "P16",
   "Mặt hàng": "Cải thìa",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W0-T5-P19",
   "Món (ID)": "W0-T5",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W0-T5-P24",
   "Món (ID)": "W0-T5",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W0-T6-P01",
   "Món (ID)": "W0-T6",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W0-T6-P07",
   "Món (ID)": "W0-T6",
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Lượng dùng (đơn vị mua)": 0.25
  },
  {
   "ID": "W0-T6-P09",
   "Món (ID)": "W0-T6",
   "Mã giá": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W0-T6-P04",
   "Món (ID)": "W0-T6",
   "Mã giá": "P04",
   "Mặt hàng": "Sữa tiệt trùng Vinamilk nguyên chất",
   "Lượng dùng (đơn vị mua)": 0.25
  },
  {
   "ID": "W0-T6-P05",
   "Món (ID)": "W0-T6",
   "Mã giá": "P05",
   "Mặt hàng": "Phô mai lát Chesdale Cheddar",
   "Lượng dùng (đơn vị mua)": 0.1667
  },
  {
   "ID": "W0-T6-P21",
   "Món (ID)": "W0-T6",
   "Mã giá": "P21",
   "Mặt hàng": "Nui",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W0-T6-P15",
   "Món (ID)": "W0-T6",
   "Mã giá": "P15",
   "Mặt hàng": "Bông cải xanh đông lạnh MM",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W0-T6-P03",
   "Món (ID)": "W0-T6",
   "Mã giá": "P03",
   "Mặt hàng": "Trứng gà Happy Egg số 2",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W0-T6-P12",
   "Món (ID)": "W0-T6",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W0-T6-P19",
   "Món (ID)": "W0-T6",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W0-T6-P24",
   "Món (ID)": "W0-T6",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W1-T2-P01",
   "Món (ID)": "W1-T2",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W1-T2-P07",
   "Món (ID)": "W1-T2",
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Lượng dùng (đơn vị mua)": 0.25
  },
  {
   "ID": "W1-T2-P13",
   "Món (ID)": "W1-T2",
   "Mã giá": "P13",
   "Mặt hàng": "Hành tây",
   "Lượng dùng (đơn vị mua)": 0.06
  },
  {
   "ID": "W1-T2-P12",
   "Món (ID)": "W1-T2",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.05
  },
  {
   "ID": "W1-T2-P14",
   "Món (ID)": "W1-T2",
   "Mã giá": "P14",
   "Mặt hàng": "Bí đỏ",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W1-T2-P20",
   "Món (ID)": "W1-T2",
   "Mã giá": "P20",
   "Mặt hàng": "Viên cà ri Nhật (S&B Golden Curry)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W1-T2-P04",
   "Món (ID)": "W1-T2",
   "Mã giá": "P04",
   "Mặt hàng": "Sữa tiệt trùng Vinamilk nguyên chất",
   "Lượng dùng (đơn vị mua)": 0.125
  },
  {
   "ID": "W1-T2-P23",
   "Món (ID)": "W1-T2",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W1-T2-P17",
   "Món (ID)": "W1-T2",
   "Mã giá": "P17",
   "Mặt hàng": "Dưa leo Đà Lạt We Are Fresh",
   "Lượng dùng (đơn vị mua)": 0.3
  },
  {
   "ID": "W1-T2-P19",
   "Món (ID)": "W1-T2",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W1-T2-P24",
   "Món (ID)": "W1-T2",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W1-T3-P01",
   "Món (ID)": "W1-T3",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W1-T3-P07",
   "Món (ID)": "W1-T3",
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Lượng dùng (đơn vị mua)": 0.25
  },
  {
   "ID": "W1-T3-P09",
   "Món (ID)": "W1-T3",
   "Mã giá": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W1-T3-P04",
   "Món (ID)": "W1-T3",
   "Mã giá": "P04",
   "Mặt hàng": "Sữa tiệt trùng Vinamilk nguyên chất",
   "Lượng dùng (đơn vị mua)": 0.25
  },
  {
   "ID": "W1-T3-P05",
   "Món (ID)": "W1-T3",
   "Mã giá": "P05",
   "Mặt hàng": "Phô mai lát Chesdale Cheddar",
   "Lượng dùng (đơn vị mua)": 0.1667
  },
  {
   "ID": "W1-T3-P21",
   "Món (ID)": "W1-T3",
   "Mã giá": "P21",
   "Mặt hàng": "Nui",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W1-T3-P15",
   "Món (ID)": "W1-T3",
   "Mã giá": "P15",
   "Mặt hàng": "Bông cải xanh đông lạnh MM",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W1-T3-P03",
   "Món (ID)": "W1-T3",
   "Mã giá": "P03",
   "Mặt hàng": "Trứng gà Happy Egg số 2",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W1-T3-P12",
   "Món (ID)": "W1-T3",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W1-T3-P19",
   "Món (ID)": "W1-T3",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W1-T3-P24",
   "Món (ID)": "W1-T3",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W1-T4-P01",
   "Món (ID)": "W1-T4",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W1-T4-P03",
   "Món (ID)": "W1-T4",
   "Mã giá": "P03",
   "Mặt hàng": "Trứng gà Happy Egg số 2",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W1-T4-P09",
   "Món (ID)": "W1-T4",
   "Mã giá": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W1-T4-P12",
   "Món (ID)": "W1-T4",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.03
  },
  {
   "ID": "W1-T4-P13",
   "Món (ID)": "W1-T4",
   "Mã giá": "P13",
   "Mặt hàng": "Hành tây",
   "Lượng dùng (đơn vị mua)": 0.03
  },
  {
   "ID": "W1-T4-P23",
   "Món (ID)": "W1-T4",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W1-T4-P16",
   "Món (ID)": "W1-T4",
   "Mã giá": "P16",
   "Mặt hàng": "Cải thìa",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W1-T4-P19",
   "Món (ID)": "W1-T4",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W1-T4-P24",
   "Món (ID)": "W1-T4",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W1-T5-P01",
   "Món (ID)": "W1-T5",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W1-T5-P07",
   "Món (ID)": "W1-T5",
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Lượng dùng (đơn vị mua)": 1.0
  },
  {
   "ID": "W1-T5-P13",
   "Món (ID)": "W1-T5",
   "Mã giá": "P13",
   "Mặt hàng": "Hành tây",
   "Lượng dùng (đơn vị mua)": 0.04
  },
  {
   "ID": "W1-T5-P22",
   "Món (ID)": "W1-T5",
   "Mã giá": "P22",
   "Mặt hàng": "Dầu hào Kum Chun Lee Kum Kee",
   "Lượng dùng (đơn vị mua)": 0.05
  },
  {
   "ID": "W1-T5-P23",
   "Món (ID)": "W1-T5",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W1-T5-P15",
   "Món (ID)": "W1-T5",
   "Mã giá": "P15",
   "Mặt hàng": "Bông cải xanh đông lạnh MM",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W1-T5-P19",
   "Món (ID)": "W1-T5",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W1-T5-P24",
   "Món (ID)": "W1-T5",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W1-T6-P01",
   "Món (ID)": "W1-T6",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W1-T6-P07",
   "Món (ID)": "W1-T6",
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W1-T6-P12",
   "Món (ID)": "W1-T6",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.05
  },
  {
   "ID": "W1-T6-P14",
   "Món (ID)": "W1-T6",
   "Mã giá": "P14",
   "Mặt hàng": "Bí đỏ",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W1-T6-P20",
   "Món (ID)": "W1-T6",
   "Mã giá": "P20",
   "Mặt hàng": "Viên cà ri Nhật (S&B Golden Curry)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W1-T6-P05",
   "Món (ID)": "W1-T6",
   "Mã giá": "P05",
   "Mặt hàng": "Phô mai lát Chesdale Cheddar",
   "Lượng dùng (đơn vị mua)": 0.1667
  },
  {
   "ID": "W1-T6-P23",
   "Món (ID)": "W1-T6",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W1-T6-P19",
   "Món (ID)": "W1-T6",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W1-T6-P24",
   "Món (ID)": "W1-T6",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W2-T2-P01",
   "Món (ID)": "W2-T2",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W2-T2-P11",
   "Món (ID)": "W2-T2",
   "Mã giá": "P11",
   "Mặt hàng": "Nấm hương tươi",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W2-T2-P22",
   "Món (ID)": "W2-T2",
   "Mã giá": "P22",
   "Mặt hàng": "Dầu hào Kum Chun Lee Kum Kee",
   "Lượng dùng (đơn vị mua)": 0.03
  },
  {
   "ID": "W2-T2-P23",
   "Món (ID)": "W2-T2",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W2-T2-P15",
   "Món (ID)": "W2-T2",
   "Mã giá": "P15",
   "Mặt hàng": "Bông cải xanh đông lạnh MM",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W2-T2-P19",
   "Món (ID)": "W2-T2",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W2-T2-P24",
   "Món (ID)": "W2-T2",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W2-T3-P01",
   "Món (ID)": "W2-T3",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.08
  },
  {
   "ID": "W2-T3-P03",
   "Món (ID)": "W2-T3",
   "Mã giá": "P03",
   "Mặt hàng": "Trứng gà Happy Egg số 2",
   "Lượng dùng (đơn vị mua)": 0.3
  },
  {
   "ID": "W2-T3-P04",
   "Món (ID)": "W2-T3",
   "Mã giá": "P04",
   "Mặt hàng": "Sữa tiệt trùng Vinamilk nguyên chất",
   "Lượng dùng (đơn vị mua)": 0.125
  },
  {
   "ID": "W2-T3-P05",
   "Món (ID)": "W2-T3",
   "Mã giá": "P05",
   "Mặt hàng": "Phô mai lát Chesdale Cheddar",
   "Lượng dùng (đơn vị mua)": 0.0833
  },
  {
   "ID": "W2-T3-P09",
   "Món (ID)": "W2-T3",
   "Mã giá": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W2-T3-P12",
   "Món (ID)": "W2-T3",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.04
  },
  {
   "ID": "W2-T3-P23",
   "Món (ID)": "W2-T3",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W2-T3-P17",
   "Món (ID)": "W2-T3",
   "Mã giá": "P17",
   "Mặt hàng": "Dưa leo Đà Lạt We Are Fresh",
   "Lượng dùng (đơn vị mua)": 0.3
  },
  {
   "ID": "W2-T3-P19",
   "Món (ID)": "W2-T3",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W2-T3-P24",
   "Món (ID)": "W2-T3",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W2-T4-P01",
   "Món (ID)": "W2-T4",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W2-T4-P21",
   "Món (ID)": "W2-T4",
   "Mã giá": "P21",
   "Mặt hàng": "Nui",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W2-T4-P07",
   "Món (ID)": "W2-T4",
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W2-T4-P09",
   "Món (ID)": "W2-T4",
   "Mã giá": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W2-T4-P12",
   "Món (ID)": "W2-T4",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.04
  },
  {
   "ID": "W2-T4-P13",
   "Món (ID)": "W2-T4",
   "Mã giá": "P13",
   "Mặt hàng": "Hành tây",
   "Lượng dùng (đơn vị mua)": 0.04
  },
  {
   "ID": "W2-T4-P22",
   "Món (ID)": "W2-T4",
   "Mã giá": "P22",
   "Mặt hàng": "Dầu hào Kum Chun Lee Kum Kee",
   "Lượng dùng (đơn vị mua)": 0.03
  },
  {
   "ID": "W2-T4-P16",
   "Món (ID)": "W2-T4",
   "Mã giá": "P16",
   "Mặt hàng": "Cải thìa",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W2-T4-P19",
   "Món (ID)": "W2-T4",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W2-T4-P24",
   "Món (ID)": "W2-T4",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W2-T5-P01",
   "Món (ID)": "W2-T5",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W2-T5-P14",
   "Món (ID)": "W2-T5",
   "Mã giá": "P14",
   "Mặt hàng": "Bí đỏ",
   "Lượng dùng (đơn vị mua)": 0.15
  },
  {
   "ID": "W2-T5-P13",
   "Món (ID)": "W2-T5",
   "Mã giá": "P13",
   "Mặt hàng": "Hành tây",
   "Lượng dùng (đơn vị mua)": 0.06
  },
  {
   "ID": "W2-T5-P12",
   "Món (ID)": "W2-T5",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.04
  },
  {
   "ID": "W2-T5-P20",
   "Món (ID)": "W2-T5",
   "Mã giá": "P20",
   "Mặt hàng": "Viên cà ri Nhật (S&B Golden Curry)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W2-T5-P04",
   "Món (ID)": "W2-T5",
   "Mã giá": "P04",
   "Mặt hàng": "Sữa tiệt trùng Vinamilk nguyên chất",
   "Lượng dùng (đơn vị mua)": 0.125
  },
  {
   "ID": "W2-T5-P23",
   "Món (ID)": "W2-T5",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W2-T5-P17",
   "Món (ID)": "W2-T5",
   "Mã giá": "P17",
   "Mặt hàng": "Dưa leo Đà Lạt We Are Fresh",
   "Lượng dùng (đơn vị mua)": 0.3
  },
  {
   "ID": "W2-T5-P19",
   "Món (ID)": "W2-T5",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W2-T5-P24",
   "Món (ID)": "W2-T5",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W2-T6-P01",
   "Món (ID)": "W2-T6",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W2-T6-P18",
   "Món (ID)": "W2-T6",
   "Mã giá": "P18",
   "Mặt hàng": "Cà chua",
   "Lượng dùng (đơn vị mua)": 0.6
  },
  {
   "ID": "W2-T6-P11",
   "Món (ID)": "W2-T6",
   "Mã giá": "P11",
   "Mặt hàng": "Nấm hương tươi",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W2-T6-P07",
   "Món (ID)": "W2-T6",
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W2-T6-P23",
   "Món (ID)": "W2-T6",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W2-T6-P16",
   "Món (ID)": "W2-T6",
   "Mã giá": "P16",
   "Mặt hàng": "Cải thìa",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W2-T6-P19",
   "Món (ID)": "W2-T6",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W2-T6-P24",
   "Món (ID)": "W2-T6",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W3-T2-P01",
   "Món (ID)": "W3-T2",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W3-T2-P13",
   "Món (ID)": "W3-T2",
   "Mã giá": "P13",
   "Mặt hàng": "Hành tây",
   "Lượng dùng (đơn vị mua)": 0.03
  },
  {
   "ID": "W3-T2-P23",
   "Món (ID)": "W3-T2",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W3-T2-P15",
   "Món (ID)": "W3-T2",
   "Mã giá": "P15",
   "Mặt hàng": "Bông cải xanh đông lạnh MM",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W3-T2-P03",
   "Món (ID)": "W3-T2",
   "Mã giá": "P03",
   "Mặt hàng": "Trứng gà Happy Egg số 2",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W3-T2-P19",
   "Món (ID)": "W3-T2",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W3-T2-P24",
   "Món (ID)": "W3-T2",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W3-T3-P01",
   "Món (ID)": "W3-T3",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W3-T3-P21",
   "Món (ID)": "W3-T3",
   "Mã giá": "P21",
   "Mặt hàng": "Nui",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W3-T3-P07",
   "Món (ID)": "W3-T3",
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W3-T3-P04",
   "Món (ID)": "W3-T3",
   "Mã giá": "P04",
   "Mặt hàng": "Sữa tiệt trùng Vinamilk nguyên chất",
   "Lượng dùng (đơn vị mua)": 0.25
  },
  {
   "ID": "W3-T3-P05",
   "Món (ID)": "W3-T3",
   "Mã giá": "P05",
   "Mặt hàng": "Phô mai lát Chesdale Cheddar",
   "Lượng dùng (đơn vị mua)": 0.1667
  },
  {
   "ID": "W3-T3-P17",
   "Món (ID)": "W3-T3",
   "Mã giá": "P17",
   "Mặt hàng": "Dưa leo Đà Lạt We Are Fresh",
   "Lượng dùng (đơn vị mua)": 0.3
  },
  {
   "ID": "W3-T3-P19",
   "Món (ID)": "W3-T3",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W3-T3-P24",
   "Món (ID)": "W3-T3",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W3-T4-P01",
   "Món (ID)": "W3-T4",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W3-T4-P03",
   "Món (ID)": "W3-T4",
   "Mã giá": "P03",
   "Mặt hàng": "Trứng gà Happy Egg số 2",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W3-T4-P09",
   "Món (ID)": "W3-T4",
   "Mã giá": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W3-T4-P12",
   "Món (ID)": "W3-T4",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.05
  },
  {
   "ID": "W3-T4-P16",
   "Món (ID)": "W3-T4",
   "Mã giá": "P16",
   "Mặt hàng": "Cải thìa",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W3-T4-P15",
   "Món (ID)": "W3-T4",
   "Mã giá": "P15",
   "Mặt hàng": "Bông cải xanh đông lạnh MM",
   "Lượng dùng (đơn vị mua)": 0.05
  },
  {
   "ID": "W3-T4-P23",
   "Món (ID)": "W3-T4",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W3-T4-P19",
   "Món (ID)": "W3-T4",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W3-T4-P24",
   "Món (ID)": "W3-T4",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W3-T5-P01",
   "Món (ID)": "W3-T5",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W3-T5-P07",
   "Món (ID)": "W3-T5",
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Lượng dùng (đơn vị mua)": 1.0
  },
  {
   "ID": "W3-T5-P13",
   "Món (ID)": "W3-T5",
   "Mã giá": "P13",
   "Mặt hàng": "Hành tây",
   "Lượng dùng (đơn vị mua)": 0.04
  },
  {
   "ID": "W3-T5-P23",
   "Món (ID)": "W3-T5",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W3-T5-P16",
   "Món (ID)": "W3-T5",
   "Mã giá": "P16",
   "Mặt hàng": "Cải thìa",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W3-T5-P19",
   "Món (ID)": "W3-T5",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W3-T5-P24",
   "Món (ID)": "W3-T5",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W3-T6-P01",
   "Món (ID)": "W3-T6",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W3-T6-P09",
   "Món (ID)": "W3-T6",
   "Mã giá": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W3-T6-P12",
   "Món (ID)": "W3-T6",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.05
  },
  {
   "ID": "W3-T6-P13",
   "Món (ID)": "W3-T6",
   "Mã giá": "P13",
   "Mặt hàng": "Hành tây",
   "Lượng dùng (đơn vị mua)": 0.06
  },
  {
   "ID": "W3-T6-P20",
   "Món (ID)": "W3-T6",
   "Mã giá": "P20",
   "Mặt hàng": "Viên cà ri Nhật (S&B Golden Curry)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W3-T6-P04",
   "Món (ID)": "W3-T6",
   "Mã giá": "P04",
   "Mặt hàng": "Sữa tiệt trùng Vinamilk nguyên chất",
   "Lượng dùng (đơn vị mua)": 0.125
  },
  {
   "ID": "W3-T6-P23",
   "Món (ID)": "W3-T6",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W3-T6-P17",
   "Món (ID)": "W3-T6",
   "Mã giá": "P17",
   "Mặt hàng": "Dưa leo Đà Lạt We Are Fresh",
   "Lượng dùng (đơn vị mua)": 0.3
  },
  {
   "ID": "W3-T6-P19",
   "Món (ID)": "W3-T6",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W3-T6-P24",
   "Món (ID)": "W3-T6",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W4-T2-P01",
   "Món (ID)": "W4-T2",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W4-T2-P07",
   "Món (ID)": "W4-T2",
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W4-T2-P09",
   "Món (ID)": "W4-T2",
   "Mã giá": "P09",
   "Mặt hàng": "Nấm kim châm VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W4-T2-P13",
   "Món (ID)": "W4-T2",
   "Mã giá": "P13",
   "Mặt hàng": "Hành tây",
   "Lượng dùng (đơn vị mua)": 0.04
  },
  {
   "ID": "W4-T2-P04",
   "Món (ID)": "W4-T2",
   "Mã giá": "P04",
   "Mặt hàng": "Sữa tiệt trùng Vinamilk nguyên chất",
   "Lượng dùng (đơn vị mua)": 0.25
  },
  {
   "ID": "W4-T2-P12",
   "Món (ID)": "W4-T2",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.06
  },
  {
   "ID": "W4-T2-P23",
   "Món (ID)": "W4-T2",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W4-T2-P19",
   "Món (ID)": "W4-T2",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W4-T2-P24",
   "Món (ID)": "W4-T2",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W4-T3-P01",
   "Món (ID)": "W4-T3",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.06
  },
  {
   "ID": "W4-T3-P03",
   "Món (ID)": "W4-T3",
   "Mã giá": "P03",
   "Mặt hàng": "Trứng gà Happy Egg số 2",
   "Lượng dùng (đơn vị mua)": 0.3
  },
  {
   "ID": "W4-T3-P04",
   "Món (ID)": "W4-T3",
   "Mã giá": "P04",
   "Mặt hàng": "Sữa tiệt trùng Vinamilk nguyên chất",
   "Lượng dùng (đơn vị mua)": 0.125
  },
  {
   "ID": "W4-T3-P10",
   "Món (ID)": "W4-T3",
   "Mã giá": "P10",
   "Mặt hàng": "Nấm rơm tươi",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W4-T3-P23",
   "Món (ID)": "W4-T3",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W4-T3-P16",
   "Món (ID)": "W4-T3",
   "Mã giá": "P16",
   "Mặt hàng": "Cải thìa",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W4-T3-P19",
   "Món (ID)": "W4-T3",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W4-T3-P24",
   "Món (ID)": "W4-T3",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W4-T4-P01",
   "Món (ID)": "W4-T4",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W4-T4-P03",
   "Món (ID)": "W4-T4",
   "Mã giá": "P03",
   "Mặt hàng": "Trứng gà Happy Egg số 2",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W4-T4-P20",
   "Món (ID)": "W4-T4",
   "Mã giá": "P20",
   "Mặt hàng": "Viên cà ri Nhật (S&B Golden Curry)",
   "Lượng dùng (đơn vị mua)": 0.05
  },
  {
   "ID": "W4-T4-P13",
   "Món (ID)": "W4-T4",
   "Mã giá": "P13",
   "Mặt hàng": "Hành tây",
   "Lượng dùng (đơn vị mua)": 0.04
  },
  {
   "ID": "W4-T4-P12",
   "Món (ID)": "W4-T4",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.04
  },
  {
   "ID": "W4-T4-P23",
   "Món (ID)": "W4-T4",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W4-T4-P17",
   "Món (ID)": "W4-T4",
   "Mã giá": "P17",
   "Mặt hàng": "Dưa leo Đà Lạt We Are Fresh",
   "Lượng dùng (đơn vị mua)": 0.3
  },
  {
   "ID": "W4-T4-P19",
   "Món (ID)": "W4-T4",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W4-T4-P24",
   "Món (ID)": "W4-T4",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W4-T5-P01",
   "Món (ID)": "W4-T5",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W4-T5-P10",
   "Món (ID)": "W4-T5",
   "Mã giá": "P10",
   "Mặt hàng": "Nấm rơm tươi",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W4-T5-P22",
   "Món (ID)": "W4-T5",
   "Mã giá": "P22",
   "Mặt hàng": "Dầu hào Kum Chun Lee Kum Kee",
   "Lượng dùng (đơn vị mua)": 0.03
  },
  {
   "ID": "W4-T5-P23",
   "Món (ID)": "W4-T5",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W4-T5-P16",
   "Món (ID)": "W4-T5",
   "Mã giá": "P16",
   "Mặt hàng": "Cải thìa",
   "Lượng dùng (đơn vị mua)": 0.2
  },
  {
   "ID": "W4-T5-P19",
   "Món (ID)": "W4-T5",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W4-T5-P24",
   "Món (ID)": "W4-T5",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  },
  {
   "ID": "W4-T6-P01",
   "Món (ID)": "W4-T6",
   "Mã giá": "P01",
   "Mặt hàng": "Ức gà phi lê tươi",
   "Lượng dùng (đơn vị mua)": 0.12
  },
  {
   "ID": "W4-T6-P07",
   "Món (ID)": "W4-T6",
   "Mã giá": "P07",
   "Mặt hàng": "Nấm đùi gà tươi VN",
   "Lượng dùng (đơn vị mua)": 0.5
  },
  {
   "ID": "W4-T6-P12",
   "Món (ID)": "W4-T6",
   "Mã giá": "P12",
   "Mặt hàng": "Cà rốt Đà Lạt",
   "Lượng dùng (đơn vị mua)": 0.05
  },
  {
   "ID": "W4-T6-P13",
   "Món (ID)": "W4-T6",
   "Mã giá": "P13",
   "Mặt hàng": "Hành tây",
   "Lượng dùng (đơn vị mua)": 0.04
  },
  {
   "ID": "W4-T6-P20",
   "Món (ID)": "W4-T6",
   "Mã giá": "P20",
   "Mặt hàng": "Viên cà ri Nhật (S&B Golden Curry)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W4-T6-P05",
   "Món (ID)": "W4-T6",
   "Mã giá": "P05",
   "Mặt hàng": "Phô mai lát Chesdale Cheddar",
   "Lượng dùng (đơn vị mua)": 0.1667
  },
  {
   "ID": "W4-T6-P23",
   "Món (ID)": "W4-T6",
   "Mã giá": "P23",
   "Mặt hàng": "Gạo (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.02
  },
  {
   "ID": "W4-T6-P19",
   "Món (ID)": "W4-T6",
   "Mã giá": "P19",
   "Mặt hàng": "Gia vị tươi (tỏi, gừng, sả, hành lá, ớt)",
   "Lượng dùng (đơn vị mua)": 0.1
  },
  {
   "ID": "W4-T6-P24",
   "Món (ID)": "W4-T6",
   "Mã giá": "P24",
   "Mặt hàng": "Dầu ăn (thường có sẵn)",
   "Lượng dùng (đơn vị mua)": 0.015
  }
 ]
};

/* ---------------- Setup ---------------- */

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  writeTable_(ss, 'prices', SEED.prices);
  writeTable_(ss, 'menu', SEED.menu);
  writeTable_(ss, 'shopping', SEED.shopping);
  writeTable_(ss, 'settings', SEED.settings);
  writeTable_(ss, 'prep', SEED.prep);
  writeTable_(ss, 'usage', SEED.usage);
  const sh = ss.getSheetByName('Sheet1') || ss.getSheetByName('Trang tính1');
  if (sh && ss.getSheets().length > 1) ss.deleteSheet(sh);
  const token = getToken_(true);
  Logger.log('TOKEN cho trang web: ' + token);
  return token;
}

/**
 * Chỉ tạo (hoặc làm mới) 2 tab Prep (lịch sơ chế) và Usage (định mức nguyên liệu).
 * KHÔNG đụng tới Menu / Shopping / Prices / Settings – dùng khi đã chạy setup() trước đó.
 */
function setupExtra() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  writeTable_(ss, 'prep', SEED.prep);
  writeTable_(ss, 'usage', SEED.usage);
  Logger.log('Đã tạo tab Prep và Usage.');
}

/**
 * Thêm Tuần 0 (nấu tối 01/12 cho T4–T6 02–04/12) vào Sheet đang dùng, KHÔNG xoá dữ liệu cũ.
 * Đồng thời đặt số lượng = 0 cho các món ở Tuần 1 đã mua ở Tuần 0. Chạy lại nhiều lần cũng không bị trùng.
 */
function addWeek0() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ['menu', 'shopping', 'prep', 'usage'].forEach(key => {
    if (!ss.getSheetByName(SHEETS[key])) { writeTable_(ss, key, SEED[key]); return; }
    const rows = SEED[key].filter(r => key === 'usage' ? String(r['Món (ID)']).indexOf('W0-') === 0 : Number(r['Tuần']) === 0);
    appendRows_(ss, key, rows);
  });
  const moved = ['P04', 'P05', 'P12', 'P13', 'P15', 'P20', 'P21'];
  const sh = ss.getSheetByName(SHEETS.shopping);
  const data = sh.getDataRange().getValues();
  const h = data[0], cW = h.indexOf('Tuần'), cP = h.indexOf('Mã giá'), cQ = h.indexOf('Số lượng (đơn vị mua)'), cN = h.indexOf('Ghi chú');
  for (let i = 1; i < data.length; i++) {
    if (Number(data[i][cW]) === 1 && moved.indexOf(String(data[i][cP])) >= 0) {
      sh.getRange(i + 1, cQ + 1).setValue(0);
      sh.getRange(i + 1, cN + 1).setValue('Đã mua ở tuần 0 (01/12)');
    }
  }
  SpreadsheetApp.flush();
  Logger.log('Đã thêm Tuần 0.');
}

function appendRows_(ss, key, rows) {
  if (!rows.length) return;
  const sh = ss.getSheetByName(SHEETS[key]);
  const data = sh.getDataRange().getValues();
  const headers = data[0];
  const idc = headers.indexOf(ID_COL[key]);
  const have = {};
  data.slice(1).forEach(r => { have[String(r[idc])] = true; });
  const add = rows.filter(r => !have[String(r[ID_COL[key]])]);
  if (!add.length) return;
  const start = data.length + 1;
  const values = add.map(r => headers.map(hd => (r[hd] === undefined ? '' : r[hd])));
  ['Ngày', 'ID', 'Mã giá', 'Khoá', 'Cập nhật', 'Ngày sơ chế', 'Món (ID)'].forEach(hd => {
    const c = headers.indexOf(hd);
    if (c >= 0) sh.getRange(start, c + 1, add.length, 1).setNumberFormat('@');
  });
  sh.getRange(start, 1, add.length, headers.length).setValues(values);
  const col = hd => headers.indexOf(hd) + 1;
  if (key === 'shopping') {
    const q = columnLetter_(col('Số lượng (đơn vị mua)')), pc = columnLetter_(col('Mã giá'));
    sh.getRange(start, col('Thành tiền dự tính'), add.length, 1).setFormulas(
      add.map((_, i) => ['=ROUND(' + q + (start + i) + '*IFERROR(VLOOKUP(' + pc + (start + i) + ',Prices!A:D,4,FALSE),0))']));
    sh.getRange(start, col('Đã mua'), add.length, 1).insertCheckboxes();
  }
  if (key === 'prep') sh.getRange(start, col('Xong'), add.length, 1).insertCheckboxes();
  if (key === 'menu') sh.getRange(start, col('Trạng thái'), add.length, 1)
    .setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(STATUS, true).build());
  // sắp xếp theo ID để tuần 0 nằm trên cùng (bảng không có công thức)
  if (key === 'menu' || key === 'prep') sh.getRange(2, 1, sh.getLastRow() - 1, headers.length).sort({ column: idc + 1, ascending: true });
}

/** Chạy hàm này nếu quên token. */
function showToken() {
  Logger.log('TOKEN: ' + getToken_(true));
}

/** Tạo token mới (token cũ hết hiệu lực). */
function resetToken() {
  PropertiesService.getScriptProperties().deleteProperty('TOKEN');
  Logger.log('TOKEN mới: ' + getToken_(true));
}

function getToken_(create) {
  const props = PropertiesService.getScriptProperties();
  let t = props.getProperty('TOKEN');
  if (!t && create) {
    t = Utilities.getUuid().replace(/-/g, '').slice(0, 20);
    props.setProperty('TOKEN', t);
  }
  return t;
}

function writeTable_(ss, key, rows) {
  const name = SHEETS[key];
  let sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.clear();
  sh.getDataRange().clearDataValidations();
  const headers = Object.keys(rows[0]);
  const values = rows.map(r => headers.map(h => r[h]));
  sh.getRange(1, 1, 1, headers.length).setValues([headers])
    .setFontWeight('bold').setBackground('#1f2937').setFontColor('#ffffff');
  const body = sh.getRange(2, 1, values.length, headers.length);
  // Ngày & mã giữ dạng chữ để không lệch múi giờ
  ['Ngày', 'ID', 'Mã giá', 'Khoá', 'Cập nhật', 'Ngày sơ chế', 'Món (ID)'].forEach(h => {
    const c = headers.indexOf(h);
    if (c >= 0) sh.getRange(2, c + 1, values.length, 1).setNumberFormat('@');
  });
  body.setValues(values);
  sh.setFrozenRows(1);

  const col = h => headers.indexOf(h) + 1;
  if (key === 'shopping') {
    const c = col('Thành tiền dự tính');
    const q = columnLetter_(col('Số lượng (đơn vị mua)'));
    const p = columnLetter_(col('Mã giá'));
    const formulas = values.map((_, i) =>
      ['=ROUND(' + q + (i + 2) + '*IFERROR(VLOOKUP(' + p + (i + 2) + ',Prices!A:D,4,FALSE),0))']);
    sh.getRange(2, c, values.length, 1).setFormulas(formulas);
    sh.getRange(2, col('Đã mua'), values.length, 1).insertCheckboxes();
    ['Thành tiền dự tính', 'Giá thực tế'].forEach(h => sh.getRange(2, col(h), values.length, 1).setNumberFormat('#,##0'));
  }
  if (key === 'menu') {
    const rule = SpreadsheetApp.newDataValidation().requireValueInList(STATUS, true).build();
    sh.getRange(2, col('Trạng thái'), values.length, 1).setDataValidation(rule);
    sh.getRange(2, col('Chi phí/bữa (ước tính)'), values.length, 1).setNumberFormat('#,##0');
  }
  if (key === 'prep') sh.getRange(2, col('Xong'), values.length, 1).insertCheckboxes();
  if (key === 'prices') sh.getRange(2, col('Giá (VND)'), values.length, 1).setNumberFormat('#,##0');
  sh.autoResizeColumns(1, headers.length);
}

function columnLetter_(n) {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/* ---------------- Web API ---------------- */

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (!authorized_(p.token)) return json_({ ok: false, error: 'Sai token' });
  return json_({ ok: true, data: readAll_() });
}

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Dữ liệu không hợp lệ' }); }
  if (!authorized_(body.token)) return json_({ ok: false, error: 'Sai token' });
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (body.action === 'update') return json_({ ok: true, row: updateCell_(body.sheet, body.id, body.field, body.value) });
    if (body.action === 'addShopping') return json_({ ok: true, row: addShopping_(body) });
    return json_({ ok: false, error: 'Không rõ thao tác' });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function authorized_(t) {
  const token = getToken_(false);
  return !!token && t === token;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function readAll_() {
  const out = {};
  Object.keys(SHEETS).forEach(k => { out[k] = readSheet_(k); });
  return out;
}

function readSheet_(key) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS[key]);
  if (!sh) return [];
  const values = sh.getDataRange().getValues();
  const headers = values.shift();
  const tz = Session.getScriptTimeZone();
  return values.filter(r => r[0] !== '').map(r => {
    const o = {};
    headers.forEach((h, i) => {
      const v = r[i];
      o[h] = v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : v;
    });
    return o;
  });
}

function findRow_(sh, key, id) {
  const data = sh.getDataRange().getValues();
  const headers = data[0];
  const idc = headers.indexOf(ID_COL[key]);
  for (let i = 1; i < data.length; i++) if (String(data[i][idc]) === String(id)) return { row: i + 1, headers };
  throw new Error('Không tìm thấy dòng ' + id);
}

function updateCell_(key, id, field, value) {
  if (!SHEETS[key]) throw new Error('Sai tên bảng');
  if ((READONLY[key] || []).indexOf(field) >= 0) throw new Error('Cột này không sửa được');
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS[key]);
  const f = findRow_(sh, key, id);
  const c = f.headers.indexOf(field);
  if (c < 0) throw new Error('Không có cột ' + field);
  if (field === 'Trạng thái' && STATUS.indexOf(value) < 0) throw new Error('Trạng thái không hợp lệ');
  sh.getRange(f.row, c + 1).setValue(value);
  SpreadsheetApp.flush();
  const row = sh.getRange(f.row, 1, 1, f.headers.length).getValues()[0];
  const o = {};
  f.headers.forEach((h, i) => { o[h] = row[i] instanceof Date ? Utilities.formatDate(row[i], Session.getScriptTimeZone(), 'yyyy-MM-dd') : row[i]; });
  return o;
}

function addShopping_(b) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.shopping);
  const data = sh.getDataRange().getValues();
  const headers = data[0];
  const week = Number(b.week);
  const n = data.filter((r, i) => i > 0 && Number(r[headers.indexOf('Tuần')]) === week).length + 1;
  const id = 'W' + week + '-' + ('0' + n).slice(-2) + 'x';
  const prices = readSheet_('prices');
  const p = prices.filter(x => x.ID === b.priceId)[0];
  const r = data.length + 1;
  const obj = { 'ID': id, 'Tuần': week, 'Mã giá': b.priceId || '', 'Mặt hàng': p ? p['Mặt hàng'] : (b.name || ''),
    'Số lượng (đơn vị mua)': Number(b.qty) || 1, 'Thành tiền dự tính': '', 'Đã mua': false, 'Giá thực tế': '', 'Ghi chú': b.note || '' };
  sh.getRange(r, headers.indexOf('ID') + 1).setNumberFormat('@');
  sh.getRange(r, 1, 1, headers.length).setValues([headers.map(h => obj[h])]);
  const q = columnLetter_(headers.indexOf('Số lượng (đơn vị mua)') + 1);
  const pc = columnLetter_(headers.indexOf('Mã giá') + 1);
  sh.getRange(r, headers.indexOf('Thành tiền dự tính') + 1)
    .setFormula('=ROUND(' + q + r + '*IFERROR(VLOOKUP(' + pc + r + ',Prices!A:D,4,FALSE),0))');
  sh.getRange(r, headers.indexOf('Đã mua') + 1).insertCheckboxes();
  SpreadsheetApp.flush();
  return readSheet_('shopping').filter(x => x.ID === id)[0];
}
