"""Hàng chờ in của hóa đơn bán và phiếu đổi hàng đã hoàn tất."""


class PrintQueueDAO:
    SOURCES = {
        "sale": ("ATINO_HANG_CHO_IN", "HOA_DON", "MAHD"),
        "exchange": ("ATINO_HANG_CHO_IN_DOI", "PHIEU_DOI_HANG", "MAPDH"),
    }

    @classmethod
    def enqueue(cls, conn, code, staff, kind="sale"):
        """Xếp chứng từ thuộc người gửi vào hàng chờ, mỗi chứng từ một lượt."""
        queue, source, key = cls.SOURCES[kind]
        return conn.cursor().execute(f"""
            SET NOCOUNT ON;
            IF NOT EXISTS (
                SELECT 1 FROM dbo.{source} WITH (UPDLOCK,HOLDLOCK)
                WHERE {key}=? AND MANV=? AND TRANGTHAI=N'HOAN_TAT'
            )
                SELECT 0;
            ELSE
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM dbo.{queue} WITH (UPDLOCK,HOLDLOCK) WHERE {key}=?)
                    INSERT dbo.{queue}({key}) VALUES(?);
                SELECT 1;
            END;
        """, code, staff, code, code).fetchone()[0] == 1

    @staticmethod
    def pending(conn, read_rows):
        """Trả chứng từ chưa in theo thứ tự gửi."""
        return read_rows(conn, """
            SELECT id, type, staff, customer, CONVERT(varchar(27), GUI_LUC, 126) AS queued
            FROM dbo.VW_ATINO_CHUNG_TU_IN
            WHERE IN_LUC IS NULL
            ORDER BY GUI_LUC, id
        """)

    @staticmethod
    def history(conn, read_rows):
        """Trả chứng từ đã in theo thời điểm xác nhận gần nhất."""
        return read_rows(conn, """
            SELECT id, type, staff, customer, CONVERT(varchar(27), GUI_LUC, 126) AS queued,
                   CONVERT(varchar(27), IN_LUC, 126) AS printed
            FROM dbo.VW_ATINO_CHUNG_TU_IN
            WHERE IN_LUC IS NOT NULL
            ORDER BY IN_LUC DESC, id DESC
        """)

    @classmethod
    def start_print(cls, conn, code, ticket):
        """Giữ mã tác vụ riêng để đối chiếu nhật ký Windows."""
        kind = "exchange" if code.upper().startswith("PDH") else "sale"
        queue, source, key = cls.SOURCES[kind]
        result = conn.cursor().execute(f"""
            SET NOCOUNT ON;
            DECLARE @Updated table(Ticket varchar(64));
            UPDATE q SET MA_LENH_IN=COALESCE(MA_LENH_IN, ?)
            OUTPUT inserted.MA_LENH_IN INTO @Updated
            FROM dbo.{queue} q JOIN dbo.{source} s ON s.{key}=q.{key}
            WHERE q.{key}=? AND s.TRANGTHAI=N'HOAN_TAT' AND q.IN_LUC IS NULL;
            SELECT Ticket FROM @Updated;
        """, ticket, code).fetchone()
        return result[0] if result else None

    @staticmethod
    def attempts(conn, read_rows):
        """Lấy mã tác vụ đã mở hộp thoại và đang chờ kết quả."""
        return read_rows(conn, """
            SELECT MA_LENH_IN AS ticket FROM dbo.VW_ATINO_CHUNG_TU_IN
            WHERE IN_LUC IS NULL AND MA_LENH_IN IS NOT NULL
        """)

    @classmethod
    def complete(cls, conn, ticket):
        """Chuyển chứng từ sang lịch sử khi Windows xác nhận đúng mã tác vụ."""
        cursor = conn.cursor()
        for queue, source, key in cls.SOURCES.values():
            cursor.execute(f"""
                UPDATE q SET IN_LUC=SYSDATETIME()
                FROM dbo.{queue} q JOIN dbo.{source} s ON s.{key}=q.{key}
                WHERE q.MA_LENH_IN=? AND s.TRANGTHAI=N'HOAN_TAT' AND q.IN_LUC IS NULL
            """, ticket)
