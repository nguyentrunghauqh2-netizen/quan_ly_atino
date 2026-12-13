"""Install the guarded invoice void transition for the local ATINO database."""
import argparse
from contextlib import closing
import re

import server
import db


MARKER = "ATINO_HOA_DON_HUY"
ANCHOR = "IF UPDATE(NHATKYDIEUCHINH) SET @CoNhatKy=1;"
VOID_BRANCH = """
        IF UPDATE(TRANGTHAI) AND EXISTS (
            SELECT 1 FROM inserted i JOIN deleted d ON d.MAHD=i.MAHD
            WHERE d.TRANGTHAI=N'HOAN_TAT' AND i.TRANGTHAI=N'HUY'
        )
        BEGIN
            DECLARE @NguoiHuy nvarchar(10)=TRY_CONVERT(nvarchar(10),SESSION_CONTEXT(N'ATINO_HOA_DON_HUY'));
            IF @NguoiHuy IS NULL OR @CoNhatKy=0
                OR UPDATE(MAHD) OR UPDATE(MANV) OR UPDATE(MACA) OR UPDATE(THOIGIANLAP)
                OR UPDATE(PTTT) OR UPDATE(TIENKHACHDUA) OR UPDATE(DIEUCHINHTIENMAT) OR UPDATE(MAKH)
                OR NOT EXISTS(SELECT 1 FROM dbo.NHAN_VIEN WHERE MANV=@NguoiHuy AND VAITRO=N'QUAN_LY')
                OR EXISTS (
                    SELECT 1 FROM inserted i JOIN deleted d ON d.MAHD=i.MAHD
                    WHERE d.TRANGTHAI<>N'HOAN_TAT' OR i.TRANGTHAI<>N'HUY'
                        OR ISNULL(JSON_VALUE(i.NHATKYDIEUCHINH,N'$[0].actor'),N'')<>@NguoiHuy
                        OR ISNULL(JSON_VALUE(i.NHATKYDIEUCHINH,N'$[0].action'),N'')<>N'void'
                        OR NULLIF(LTRIM(RTRIM(JSON_VALUE(i.NHATKYDIEUCHINH,N'$[0].reason'))),N'') IS NULL
                        OR DATALENGTH(i.NHATKYDIEUCHINH)<=ISNULL(DATALENGTH(d.NHATKYDIEUCHINH),0)
                )
                THROW 52120,N'Hủy hóa đơn cần quản lý và lý do trong lịch sử.',1;
            IF EXISTS (
                SELECT 1 FROM inserted i JOIN dbo.PHIEU_DOI_HANG p WITH (UPDLOCK,HOLDLOCK) ON p.MAHD=i.MAHD
            ) THROW 52121,N'Hóa đơn đã có phiếu đổi trả nên không thể hủy.',1;

            ;WITH HangHoan AS (
                SELECT d.MACTSP,SUM(CONVERT(bigint,d.SOLUONG)) AS SL
                FROM dbo.CHI_TIET_HOA_DON d JOIN inserted i ON i.MAHD=d.MAHD
                GROUP BY d.MACTSP
            )
            UPDATE v SET v.SLTON=v.SLTON+h.SL
            FROM dbo.CHI_TIET_SAN_PHAM v JOIN HangHoan h ON h.MACTSP=v.MACTSP;
            RETURN;
        END;
"""
REOPEN_GUARD = """
    IF EXISTS (
        SELECT 1 FROM deleted d LEFT JOIN inserted i ON i.MAHD=d.MAHD
        WHERE d.TRANGTHAI=N'HUY' AND (i.MAHD IS NULL OR i.TRANGTHAI<>N'HUY')
    ) THROW 52122,N'Hóa đơn đã hủy được giữ lại trong lịch sử.',1;
"""


def install(cursor):
    current = cursor.execute("SELECT OBJECT_DEFINITION(OBJECT_ID(N'dbo.TRG_CAP_NHAT_TON_KHI_BAN'))").fetchone()[0]
    if not current:
        raise RuntimeError("Missing expected invoice trigger")
    if MARKER in current:
        return
    if current.count(ANCHOR) != 1 or current.count("SET NOCOUNT ON;") != 1:
        raise RuntimeError("Invoice trigger has an unexpected definition")
    revised = current.replace(ANCHOR, ANCHOR + VOID_BRANCH, 1)
    revised = revised.replace("SET NOCOUNT ON;", "SET NOCOUNT ON;" + REOPEN_GUARD, 1)
    revised, replacements = re.subn(r"\A\s*(?:CREATE(?:\s+OR\s+ALTER)?|ALTER)\s+TRIGGER\b", "ALTER TRIGGER", revised, count=1, flags=re.I)
    if replacements != 1:
        raise RuntimeError("Cannot change the invoice trigger")
    cursor.execute(revised)


def backup(cursor):
    query = r"""DECLARE @path nvarchar(4000)=CONVERT(nvarchar(3000),SERVERPROPERTY('InstanceDefaultBackupPath'))
        +N'\ATINO_before_invoice_void_'+CONVERT(nvarchar(36),NEWID())+N'.bak';
        BACKUP DATABASE [ATINO_TIEU_LUAN_17BANG] TO DISK=@path WITH COPY_ONLY,CHECKSUM;
        RESTORE VERIFYONLY FROM DISK=@path WITH CHECKSUM;
        SELECT @path;"""
    cursor.execute(query)
    while cursor.description is None:
        if not cursor.nextset():
            raise RuntimeError("Could not verify backup")
    print("Verified SQL backup:", cursor.fetchone()[0])


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--apply", action="store_true")
    apply = args.parse_args().apply
    with closing(db.connect()) as conn:
        server.check_database(conn)
        cursor = conn.cursor()
        cursor.execute("SET NOCOUNT ON; SET XACT_ABORT ON; SET LOCK_TIMEOUT 15000;")
        if apply:
            backup(cursor)
        cursor.execute("BEGIN TRANSACTION")
        try:
            install(cursor)
            cursor.execute("COMMIT" if apply else "ROLLBACK")
            print("Invoice void guard installed." if apply else "Invoice void rehearsal rolled back.")
        except Exception:
            cursor.execute("IF XACT_STATE()<>0 ROLLBACK")
            raise
