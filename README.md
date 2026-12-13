# ATINO · Bản đang chạy trên Windows

- `04_Website/ATINO_Online_SQL_Local/` chứa máy chủ Flask cổng 5001, giao diện quản lý và nhân viên trong dist, các cập nhật SQL Server và ảnh SP031.
- `VIEWR KHÁCH HÀNG ATINO/` chứa giao diện khách và dịch vụ Node cổng 5002. Bản hiện tại dùng đường dẫn cố định trên ổ D. Đặt thư mục này ở D:\VIEWR KHÁCH HÀNG ATINO và 04_Website ở D:\QUẢN LÝ ATINO_Website.
- Dùng Python với requirements.txt, ODBC Driver cho SQL Server và Node hỗ trợ node:sqlite. Khi tạo mới, khởi tạo viewer-customers.sqlite bằng schema.sql trước khi chạy node viewer-local.cjs. Chạy python server.py trong ATINO_Online_SQL_Local sau khi cấu hình SQL, khóa nội bộ và môi trường riêng.
- `03_SQL_Server/` chứa tập lệnh tham khảo và truy vấn tra cứu khách online. Bảng KHACH_HANG_ONLINE phục vụ tra cứu, đồng bộ từ SQLite. Các tập lệnh không thay thế bản sao cơ sở dữ liệu đang chạy. Không chạy lại hàng loạt trên dữ liệu thật.
- Kho chỉ lưu mã nguồn. Dữ liệu bán hàng, tài khoản, cấu hình payOS, khóa, đường hầm và bản sao lưu được quản lý riêng. Đẩy Git không tự triển khai website.

## Tài liệu bản thử trước đây

# quan_ly_atino — Hệ thống Quản lý Cửa hàng Thời trang Atino

Bản đang chạy dùng HTML, CSS và JavaScript trong `dist/`. Dữ liệu cửa hàng được lưu bằng IndexedDB trong trình duyệt. Flask và MySQL là kiến trúc dự kiến cho giai đoạn triển khai máy chủ.

---

## 1. Cấu trúc Repository

```text
quan_ly_atino/
├── AGENTS.md                         # Quy tắc chung bắt buộc cho AI Agent khi lập trình
├── README.md                         # Tài liệu tổng quan dự án
├── RA-SOAT.md                        # Nhật ký rà soát bản giao diện v9 ban đầu
├── .gitignore                        # Bỏ qua tệp tạm Python, .env, IDE, OS
├── .agents/
│   ├── rules/
│   │   ├── oop-and-simple-algorithms.md  # Quy chuẩn OOP & thuật toán dễ hiểu để vấn đáp
│   │   └── business-constraints.md       # Quy ước nghiệp vụ chốt (khớp bản web mới nhất)
│   └── skills/
│       ├── python-oop-backend/SKILL.md       # Hướng dẫn dựng Backend Flask OOP
│       ├── mysql-database-setup/SKILL.md     # Hướng dẫn tạo 14 bảng MySQL theo ERD
│       ├── frontend-api-integration/SKILL.md # Hướng dẫn nối Frontend JS fetch('/api/...')
│       └── viva-defense-readiness/SKILL.md   # Checklist kiểm tra trước khi bảo vệ đồ án
├── docs/
│   ├── SPEC-CHUC-NANG.md             # Đặc tả chi tiết toàn bộ chức năng đã chốt
│   ├── ERD-ATINO.md                  # Tài liệu ERD & thiết kế 14 bảng MySQL (cho Agent)
│   ├── ERD-ATINO.docx                # Tài liệu ERD bản Word thuần tiếng Việt kèm 2 sơ đồ
│   ├── erd-tong-quan.png             # Sơ đồ tổng quan quan hệ dữ liệu (thuần tiếng Việt)
│   ├── erd-atino.png                 # Sơ đồ chi tiết 14 bảng & thuộc tính (thuần tiếng Việt)
│   └── HUONG-DAN-VAN-DAP.md          # Giải thích kiến trúc & thuật toán dễ học để vấn đáp
└── dist/                             # Mã nguồn Frontend tĩnh (HTML, CSS, JS thuần)
    └── assets/documents.js           # Mẫu Hóa đơn Nhập / Xuất (chuyển kho) và Hóa đơn bán hàng (bản in có QR)
```

---

## 2. Chức năng & Quy tắc nghiệp vụ đã chốt

1. **Đăng nhập, Phân quyền & Tài khoản cá nhân:** 2 vai trò (`manager` và `employee`), hồ sơ cá nhân, ảnh đại diện, đổi mật khẩu, mã khôi phục mật khẩu dùng 1 lần.
2. **Sản phẩm, Tem nhãn & Tồn kho chung theo từng Size:** Tồn kho dùng **1 số lượng chung (`stock_qty`)** cho mỗi `(sản phẩm, kích cỡ)` — không tách Kho tổng/Quầy bán, không có hàng lỗi chờ xử lý (`held`); gộp thông tin in tem nhãn (mã vạch + QR) và đánh giá tồn vào sản phẩm.
3. **Nhập / Xuất kho & 1 Nhà cung cấp đầu mối (`NCC001`):** Nhập hàng cộng `stock_qty` (Quản lý nhập/bổ sung giá vốn, Nhân viên chỉ nhập số lượng và giá bán); xuất kho chỉ xuất ra ngoài cửa hàng.
4. **Bán hàng & Thu ngân (POS):** Tách Người bán và Thu ngân, giảm 10% đúng ngày sinh với hạn mức 200.000đ mỗi khách trong ngày, thanh toán Tiền mặt/Chuyển khoản, in hóa đơn.
5. **Đổi hàng:** Trong vòng 30 ngày, **chỉ nhận hàng nguyên vẹn đạt chuẩn (từ chối hàng lỗi)**, đổi ngang hoặc cao hơn giá thực trả và thu chênh lệch.
6. **Khách hàng (CRM):** Lưu hồ sơ, tra cứu lịch sử đơn theo mã khách hàng.
7. **Nhân sự & Ca làm (HRM):** Hồ sơ, phân ca (chặn trùng giờ), dự toán lương tháng.
8. **Báo cáo & Xuất Excel (`.xlsx`):** Doanh thu ngày/tháng/năm, Tiền mặt vs Chuyển khoản, top sản phẩm, doanh thu theo người bán, xuất file Excel nhiều sheet.
9. **Chính sách & Nhật ký kiểm toán:** Quản lý điều kiện đổi hàng và tra cứu lịch sử thao tác (`audit_logs`).

---

## 3. Chạy thử bản Frontend tĩnh hiện tại

```sh
python3 -m http.server 3000 --directory dist
```

Mở [http://localhost:3000](http://localhost:3000) và đăng nhập bằng tài khoản demo có sẵn.
