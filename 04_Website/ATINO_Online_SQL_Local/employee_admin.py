"""Save staff profiles and login accounts from the manager workspace."""

import re

from flask import jsonify
from werkzeug.security import generate_password_hash


ROLES = {"employee": "NHAN_VIEN", "manager": "QUAN_LY"}


def register(app, core, write_connection, lock_request, next_code, record_activity):
    @app.post("/online-api/employee")
    @core.manager_required
    def online_employee():
        data = core.payload()
        code = core.string(data, "code", required=False, maxlen=10)
        name = core.string(data, "name", maxlen=120)
        phone = core.string(data, "phone", required=False, maxlen=25)
        if phone and not re.fullmatch(r"[0-9]{10}", phone):
            raise ValueError("Số điện thoại phải có đúng 10 chữ số.")
        address = core.string(data, "address", required=False, maxlen=250)
        username = core.string(data, "username", maxlen=80)
        role = ROLES.get(core.string(data, "role", maxlen=8))
        active = data.get("active")
        if not role or not isinstance(active, bool):
            raise ValueError("Quyền hoặc trạng thái tài khoản không hợp lệ.")
        password = data.get("password", "")
        if not isinstance(password, str) or (not code or password) and not 8 <= len(password) <= 256:
            raise ValueError("Mật khẩu cần từ 8 đến 256 ký tự.")
        password_hash = generate_password_hash(password) if password else None

        actor = core.user_id()
        with write_connection() as (conn, cursor):
            lock_request(conn, "employee-admin")
            if not cursor.execute("""
                SELECT 1 FROM dbo.NHAN_VIEN WHERE MANV=? AND VAITRO=N'QUAN_LY' AND HOATDONG=1
            """, actor).fetchone():
                return core.fail("Chức năng chỉ dành cho quản lý đang hoạt động.", 403)
            current_username = None
            detail = []
            if code:
                person = cursor.execute("""
                    SELECT MANV,TENDANGNHAP,VAITRO,HOATDONG FROM dbo.NHAN_VIEN WHERE MANV=?
                """, code).fetchone()
                if not person:
                    return core.fail("Không tìm thấy nhân viên.", 404)
                code, current_username, current_role, current_active = person
                if code == actor and (role != "QUAN_LY" or not active):
                    raise ValueError("Bạn không thể khóa hoặc đổi quyền của tài khoản đang dùng.")
                if role != current_role:
                    detail.append("Đổi vai trò")
                if active != current_active:
                    detail.append("Mở tài khoản" if active else "Khóa tài khoản")
                if password_hash:
                    detail.append("Đặt lại mật khẩu")

            if username != current_username:
                if len(username) < 3:
                    raise ValueError("Tên đăng nhập cần ít nhất 3 ký tự.")
                owner = cursor.execute("SELECT MANV FROM dbo.NHAN_VIEN WHERE TENDANGNHAP=?", username).fetchone()
                if owner and owner[0] != code:
                    return core.fail("Tên đăng nhập đã có người sử dụng.", 409)

            if code:
                cursor.execute("""
                    UPDATE dbo.NHAN_VIEN SET TENNV=?,SDT=?,DIACHI=?,TENDANGNHAP=?,VAITRO=?,HOATDONG=?,
                           MATKHAUHASH=COALESCE(?,MATKHAUHASH) WHERE MANV=?
                """, name, phone, address, username, role, active, password_hash, code)
                record_activity(cursor, "staff_update", code, ", ".join(detail) or None)
            else:
                code = next_code(cursor, "NV")
                cursor.execute("""
                    INSERT dbo.NHAN_VIEN(MANV,TENNV,SDT,DIACHI,TENDANGNHAP,MATKHAUHASH,VAITRO,HOATDONG)
                    VALUES(?,?,?,?,?,?,?,?)
                """, code, name, phone, address, username, password_hash, role, active)
                record_activity(cursor, "staff_create", code)
        return jsonify(id=code)
