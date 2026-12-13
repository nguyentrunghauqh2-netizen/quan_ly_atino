# ATINO · Bản đang chạy trên Windows

- `04_Website/ATINO_Online_SQL_Local/` chứa ứng dụng Flask duy nhất. Giao diện khách nằm trong `shop/`, giao diện quản lý và nhân viên nằm trong `dist/`. Cả ba dùng chung danh mục và nghiệp vụ đơn hàng trên cổng 5001.
- Cài Python theo requirements.txt và ODBC Driver cho SQL Server. Cấu hình SQL Server và các khóa riêng trước khi chạy `python server.py` trong ATINO_Online_SQL_Local. Mở http://127.0.0.1:5001/ và đăng nhập để vào đúng giao diện theo vai trò.
- Dữ liệu khách nằm tại `shop/viewer-customers.sqlite`. Khi cài mới, tạo tệp từ `shop/schema.sql`. Khi nâng cấp, dừng bản cũ và dùng SQLite backup để chuyển dữ liệu hiện có vào vị trí này trước khi chạy. Không tạo lại cơ sở dữ liệu của cửa hàng đang dùng.
- `03_SQL_Server/` chứa tập lệnh tham khảo và truy vấn tra cứu khách online. Bảng KHACH_HANG_ONLINE phục vụ tra cứu, đồng bộ từ SQLite. Các tập lệnh không thay thế bản sao cơ sở dữ liệu đang chạy. Không chạy lại hàng loạt trên dữ liệu thật.
- Kho chỉ lưu mã nguồn. Dữ liệu bán hàng, tài khoản, cấu hình payOS, khóa, đường hầm và bản sao lưu được quản lý riêng. Đẩy Git không tự triển khai website.
