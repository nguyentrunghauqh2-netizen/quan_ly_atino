class CodePolicy:
    """Cấp mã theo từng nhóm trong cùng giao dịch với bản ghi nghiệp vụ."""

    @staticmethod
    def allocate(cursor, prefix):
        """Tăng bộ đếm của tiền tố và trả mã có đủ số chữ số quy định."""
        allocated = cursor.execute("""
            UPDATE dbo.ATINO_SO_MA SET SO_CUOI = SO_CUOI + 1
            OUTPUT inserted.SO_CUOI, inserted.DO_RONG
            WHERE TIEN_TO = ? AND DO_RONG = 3 AND (SO_CUOI < 999 OR (TIEN_TO='HD' AND SO_CUOI < 99999999))
        """, prefix).fetchone()
        if allocated is None:
            raise ValueError(f"Không còn mã khả dụng cho nhóm {prefix}.")
        number, width = allocated
        return f"{prefix}{number:0{width}d}"

    @staticmethod
    def preview(cursor, prefix):
        """Trả mã dự kiến mà không giữ hoặc tăng số."""
        counter = cursor.execute("""
            SELECT SO_CUOI FROM dbo.ATINO_SO_MA WHERE TIEN_TO = ? AND DO_RONG = 3
        """, prefix).fetchone()
        if counter is None or counter[0] >= (99999999 if prefix=="HD" else 999):
            return None
        return f"{prefix}{counter[0]+1:03d}"

    @staticmethod
    def resolve(cursor, prefix, code):
        """Tra mã mới từ mã cũ, giữ lại mã đầu vào nếu không có ánh xạ."""
        match = cursor.execute("""
            SELECT MA_MOI FROM dbo.ATINO_MA_CU WHERE NHOM = ? AND MA_CU = ?
        """, prefix, code).fetchone()
        return match[0] if match else code
