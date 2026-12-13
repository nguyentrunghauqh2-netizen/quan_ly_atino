# ATINO · Bản đang chạy trên Windows

- `04_Website/ATINO_Online_SQL_Local/` chứa máy chủ Flask cổng 5001, giao diện quản lý và nhân viên trong dist, các cập nhật SQL Server và ảnh SP031.
- `VIEWR KHÁCH HÀNG ATINO/` chứa giao diện khách và bộ xử lý Node nội bộ do Flask tự khởi động qua stdin/stdout. Bản hiện tại dùng đường dẫn cố định trên ổ D. Đặt thư mục này ở D:\VIEWR KHÁCH HÀNG ATINO và 04_Website ở D:\QUẢN LÝ ATINO\04_Website.
- Dùng Python với requirements.txt, ODBC Driver cho SQL Server và Node hỗ trợ node:sqlite. Khi tạo mới, khởi tạo viewer-customers.sqlite bằng schema.sql trước lần chạy đầu tiên. Chỉ chạy python server.py trong ATINO_Online_SQL_Local sau khi cấu hình SQL, khóa nội bộ và môi trường riêng.
- `03_SQL_Server/` chứa tập lệnh tham khảo và truy vấn tra cứu khách online. Bảng KHACH_HANG_ONLINE phục vụ tra cứu, đồng bộ từ SQLite. Các tập lệnh không thay thế bản sao cơ sở dữ liệu đang chạy. Không chạy lại hàng loạt trên dữ liệu thật.
- Kho chỉ lưu mã nguồn. Dữ liệu bán hàng, tài khoản, cấu hình payOS, khóa, đường hầm và bản sao lưu được quản lý riêng. Đẩy Git không tự triển khai website.
