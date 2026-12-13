"""Truy xuất nhật kí thao tác thuộc quyền quản lý."""
import json


class ActivityLogDAO:
    """Ghi sự kiện trong giao dịch hiện tại và truy vấn lịch sử đã phân trang."""

    ACTIONS = {
        "sale": "Lập hóa đơn bán",
        "exchange": "Lập phiếu đổi hàng",
        "exchange_correct": "Điều chỉnh phiếu đổi hàng",
        "receipt": "Nhập kho",
        "dispatch": "Xuất kho",
        "invoice_correct": "Sửa hóa đơn bán",
        "invoice_void": "Hủy hóa đơn bán",
        "invoice_customer": "Đổi khách hàng trên hóa đơn",
        "product_create": "Tạo sản phẩm",
        "product_update": "Cập nhật sản phẩm",
        "promotion_create": "Tạo khuyến mãi",
        "promotion_update": "Cập nhật khuyến mãi",
        "promotion_delete": "Xóa khuyến mãi",
        "staff_create": "Tạo tài khoản nhân viên",
        "staff_update": "Cập nhật tài khoản nhân viên",
        "shift_assign": "Cập nhật phân ca",
        "shift_close": "Chốt ca",
        "profile_update": "Cập nhật hồ sơ cá nhân",
        "password_update": "Đổi mật khẩu",
        "login": "Đăng nhập",
        "logout": "Đăng xuất",
    }

    @staticmethod
    def record(cursor, actor, action, reference, detail=None):
        """Lưu người thực hiện và đối tượng tham chiếu, bỏ qua dữ liệu nhạy cảm."""
        cursor.execute("""
            INSERT atino_audit.NHAT_KY_THAO_TAC
                (MANV,TENNGUOITHUCHIEN,THAOTAC,THAMCHIEU,CHITIET)
            VALUES (?,?,?,?,?)
        """, actor["manv"], actor["tennv"] or actor["manv"], action, reference, detail)

    @staticmethod
    def list_events(conn, read_rows, *, query, action, start, end, page, page_size):
        """Lọc theo người thực hiện, đối tượng, thao tác và khoảng ngày."""
        sql = """
            SELECT MA_DONG,THOIDIEM,MANV,TENNGUOITHUCHIEN,THAOTAC,THAMCHIEU,CHITIET
            FROM atino_audit.VW_NHAT_KY_THAO_TAC
            WHERE 1=1
        """
        params = []
        if query:
            sql += """
                AND CHARINDEX(?, CONCAT(MANV,N' ',TENNGUOITHUCHIEN,N' ',THAMCHIEU)
                    COLLATE Vietnamese_100_CI_AI)>0
            """
            params.append(query)
        if action:
            sql += " AND THAOTAC=?"
            params.append(action)
        if start:
            sql += " AND THOIDIEM>=?"
            params.append(start)
        if end:
            sql += " AND CONVERT(date,THOIDIEM)<=?"
            params.append(end)
        sql += """
            ORDER BY THOIDIEM DESC, MA_DONG DESC
            OFFSET ? ROWS FETCH NEXT ? ROWS ONLY
        """
        params.extend(((page - 1) * page_size, page_size + 1))
        return read_rows(conn, sql, *params)

    @staticmethod
    def event(conn, read_rows, event_id):
        """Đọc đúng một sự kiện theo mã dòng lấy từ danh sách nhật kí."""
        found = read_rows(conn, """
            SELECT MA_DONG,THOIDIEM,MANV,TENNGUOITHUCHIEN,THAOTAC,THAMCHIEU,CHITIET
            FROM atino_audit.VW_NHAT_KY_THAO_TAC WHERE MA_DONG=?
        """, event_id)
        return found[0] if found else None

    @staticmethod
    def invoice_edit_counts(conn, read_rows):
        """Đếm các lần sửa đã áp dụng theo hóa đơn, gồm nhật kí cũ."""
        entries = read_rows(conn, """
            SELECT MAHD, SUM(SOLAN) AS SOLAN
            FROM (
                SELECT MAHD, COUNT_BIG(*) AS SOLAN FROM dbo.NHAT_KY_HOA_DON
                WHERE THAOTAC='correct' AND DAAPDUNG=1 GROUP BY MAHD
                UNION ALL
                SELECT h.MAHD, COUNT_BIG(*) FROM atino_audit.NHAT_KY_THAO_TAC a
                JOIN dbo.HOA_DON h ON h.MAHD=a.THAMCHIEU
                WHERE a.THAOTAC IN ('invoice_correct','invoice_customer') GROUP BY h.MAHD
            ) AS so_lan_sua GROUP BY MAHD
        """)
        return {entry["mahd"]: entry["solan"] for entry in entries}

    @staticmethod
    def invoice_history(conn, read_rows, invoice_key, invoice_number, page):
        """Đọc các lần sửa của một hóa đơn, kể cả dòng cũ thiếu ảnh chụp."""
        page_size = 12
        entries = read_rows(conn, """
            SELECT MA_DONG, THOIDIEM, MANV, TENNGUOITHUCHIEN, THAOTAC, LYDO
            FROM (
                SELECT CONCAT(N'H:', MANHATKY) AS MA_DONG, THOIDIEM, MANV, TENNGUOITHUCHIEN,
                       CASE THAOTAC WHEN 'void' THEN 'invoice_void' ELSE 'invoice_correct' END AS THAOTAC,
                       LYDO, 1 AS NGUON, MANHATKY AS STT
                FROM dbo.NHAT_KY_HOA_DON
                WHERE MAHD=? AND DAAPDUNG=1
                UNION ALL
                SELECT CONCAT(N'A:', ID), THOIDIEM, MANV, TENNGUOITHUCHIEN, THAOTAC,
                       NULL, 0, ID
                FROM atino_audit.NHAT_KY_THAO_TAC
                WHERE THAMCHIEU=? AND THAOTAC IN ('invoice_correct','invoice_customer','invoice_void')
            ) AS lich_su
            ORDER BY THOIDIEM DESC, NGUON DESC, STT DESC
            OFFSET ? ROWS FETCH NEXT ? ROWS ONLY
        """, invoice_key, invoice_number, (page - 1) * page_size, page_size + 1)
        return entries[:page_size], len(entries) > page_size

    @staticmethod
    def invoice_changes(conn, read_rows, audit_id):
        """Đọc ảnh chụp trước và sau của đúng lần sửa hoặc hủy đã áp dụng."""
        states = read_rows(conn, """
            SELECT s.VITRI,s.TENKH,s.PTTT,s.TIENKHACHDUA,s.DIEUCHINHTIENMAT,s.TONGTIEN,n.LYDO
            FROM dbo.TRANG_THAI_NHAT_KY_HOA_DON s
            JOIN dbo.NHAT_KY_HOA_DON n ON n.MANHATKY=s.MANHATKY
            WHERE s.MANHATKY=TRY_CONVERT(bigint,?) AND n.DAAPDUNG=1
        """, audit_id)
        if {state["vitri"] for state in states} != {"T", "S"}:
            return None
        lines = {"T": [], "S": []}
        for line in read_rows(conn, """
            SELECT d.VITRI,d.MACTSP,d.SOLUONG,d.DONGIATHUCTRA,p.TENSP
            FROM dbo.CHI_TIET_NHAT_KY_HOA_DON d
            LEFT JOIN dbo.CHI_TIET_SAN_PHAM v ON v.MACTSP=d.MACTSP
            LEFT JOIN dbo.SAN_PHAM p ON p.MASP=v.MASP
            WHERE d.MANHATKY=TRY_CONVERT(bigint,?) ORDER BY d.VITRI,d.STT
        """, audit_id):
            lines[line["vitri"]].append({"code": line["mactsp"], "name": line["tensp"], "qty": line["soluong"],
                                         "unitPrice": line["dongiathuctra"]})
        snapshots = {}
        for state in states:
            key = "before" if state["vitri"] == "T" else "after"
            snapshots[key] = {"customer": state["tenkh"], "method": state["pttt"], "cash": state["tienkhachdua"],
                              "rounding": state["dieuchinhtienmat"], "total": state["tongtien"],
                              "items": lines[state["vitri"]]}
        return {**snapshots, "reason": states[0]["lydo"]}

    @staticmethod
    def exchange_changes(conn, read_rows, audit_id):
        """Đọc ảnh chụp của riêng lần điều chỉnh phiếu đổi."""
        found = read_rows(conn, """
            SELECT TRUOC_JSON,SAU_JSON FROM atino_audit.NHAT_KY_THAO_TAC
            WHERE ID=TRY_CONVERT(bigint,?) AND THAOTAC='exchange_correct'
        """, audit_id)
        if not found or not found[0]["truoc_json"] or not found[0]["sau_json"]:
            return None
        before = json.loads(found[0]["truoc_json"])
        reason = before.pop("reason", None)
        return {"before": before, "after": json.loads(found[0]["sau_json"]), "reason": reason}

    @staticmethod
    def exchange_edit_counts(conn, read_rows):
        """Đếm các lần điều chỉnh đã lưu theo mã phiếu đổi."""
        entries = read_rows(conn, """
            SELECT THAMCHIEU,COUNT_BIG(*) AS SOLAN FROM atino_audit.NHAT_KY_THAO_TAC
            WHERE THAOTAC='exchange_correct' GROUP BY THAMCHIEU
        """)
        return {entry["thamchieu"]: entry["solan"] for entry in entries}

    @staticmethod
    def exchange_history(conn, read_rows, reference, page):
        """Trả lần điều chỉnh phiếu đổi theo thời gian mới nhất."""
        size = 12
        records = read_rows(conn, """
            SELECT CONCAT(N'A:',ID) AS MA_DONG,THOIDIEM,MANV,TENNGUOITHUCHIEN,THAOTAC,
                   JSON_VALUE(TRUOC_JSON,'$.reason') AS LYDO
            FROM atino_audit.NHAT_KY_THAO_TAC WHERE THAOTAC='exchange_correct' AND THAMCHIEU=?
            ORDER BY THOIDIEM DESC,ID DESC OFFSET ? ROWS FETCH NEXT ? ROWS ONLY
        """, reference, (page - 1) * size, size + 1)
        return records[:size], len(records) > size
