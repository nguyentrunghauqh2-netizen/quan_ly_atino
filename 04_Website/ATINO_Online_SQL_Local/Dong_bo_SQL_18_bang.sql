/*
    ATINO Local | Bỏ bản sao tên và số điện thoại khỏi HOA_DON.
    Chạy trong cơ sở dữ liệu ATINO đã có bảng KHACH_HANG và khóa ngoại FK_HD_KH.
    Mỗi lần chuyển đổi đều tạo và xác minh bản sao lưu COPY_ONLY có CHECKSUM.
    Hồ sơ thiếu số điện thoại không thể tạo khách hàng hợp lệ. Tên cũ được giữ trong bản sao lưu.
*/
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
IF DB_NAME()<>N'ATINO_TIEU_LUAN_17BANG' THROW 52120,N'Sai cơ sở dữ liệu đích.',1;
IF @@TRANCOUNT<>0 OR (2 & @@OPTIONS)=2 THROW 52121,N'Cần phiên riêng không có giao dịch mở.',1;
IF COL_LENGTH('dbo.HOA_DON','TENKH') IS NULL AND COL_LENGTH('dbo.HOA_DON','SDTKH') IS NULL
BEGIN
    IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name=N'FK_HD_KH'
        AND parent_object_id=OBJECT_ID('dbo.HOA_DON') AND referenced_object_id=OBJECT_ID('dbo.KHACH_HANG')
        AND is_disabled=0 AND is_not_trusted=0)
        THROW 52127,N'Thiếu khóa ngoại khách hàng đã được kiểm tra.',1;
    SELECT N'Hóa đơn đã đồng bộ.' AS KetQua;
    RETURN;
END;
IF COL_LENGTH('dbo.HOA_DON','TENKH') IS NULL OR COL_LENGTH('dbo.HOA_DON','SDTKH') IS NULL
    OR NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name=N'FK_HD_KH'
        AND parent_object_id=OBJECT_ID('dbo.HOA_DON') AND referenced_object_id=OBJECT_ID('dbo.KHACH_HANG')
        AND is_disabled=0 AND is_not_trusted=0)
    THROW 52122,N'Cấu trúc hóa đơn khác với bản cập nhật khách hàng đã kiểm tra.',1;

DECLARE @name nvarchar(300)=DB_NAME()+N'_before_normalize_'+
    REPLACE(REPLACE(REPLACE(CONVERT(nvarchar(30),SYSDATETIME(),126),N':',N''),N'-',N''),N'.',N'')+
    N'_'+CONVERT(nvarchar(36),NEWID())+N'.bak';
DECLARE @folder nvarchar(3000)=CONVERT(nvarchar(3000),SERVERPROPERTY('InstanceDefaultBackupPath'));
IF @folder IS NULL THROW 52123,N'Không tìm được thư mục sao lưu SQL Server.',1;

BEGIN TRY
    -- The backup must include the values immediately before conversion. Compare the legacy
    -- fields to a locked snapshot after the backup, since BACKUP cannot run in a transaction.
    CREATE TABLE #OldInvoice(MAHD nvarchar(40) COLLATE DATABASE_DEFAULT PRIMARY KEY,
       MAKH bigint NULL, TENKH nvarchar(120) COLLATE DATABASE_DEFAULT NULL,
       SDTKH varchar(30) COLLATE DATABASE_DEFAULT NULL);
    EXEC(N'INSERT #OldInvoice SELECT MAHD,MAKH,TENKH,SDTKH FROM dbo.HOA_DON;');
    DECLARE @path nvarchar(4000)=@folder+N'\'+@name;
    BACKUP DATABASE [ATINO_TIEU_LUAN_17BANG] TO DISK=@path WITH COPY_ONLY,CHECKSUM;
    RESTORE VERIFYONLY FROM DISK=@path WITH CHECKSUM;
    SELECT @path AS VerifiedBackup;

    BEGIN TRANSACTION;
    EXEC(N'
      IF EXISTS (SELECT MAHD,MAKH,CONVERT(varbinary(240),TENKH),CONVERT(varbinary(30),SDTKH)
                 FROM dbo.HOA_DON WITH (TABLOCKX,HOLDLOCK)
                 EXCEPT SELECT MAHD,MAKH,CONVERT(varbinary(240),TENKH),CONVERT(varbinary(30),SDTKH) FROM #OldInvoice)
         OR EXISTS(SELECT MAHD,MAKH,CONVERT(varbinary(240),TENKH),CONVERT(varbinary(30),SDTKH) FROM #OldInvoice
                   EXCEPT SELECT MAHD,MAKH,CONVERT(varbinary(240),TENKH),CONVERT(varbinary(30),SDTKH) FROM dbo.HOA_DON)
          THROW 52124,N''Hóa đơn đổi sau khi chụp dữ liệu. Chạy lại để sao lưu bản mới.'',1;
      IF EXISTS(SELECT 1 FROM dbo.HOA_DON WHERE MAKH IS NULL AND NULLIF(TRIM(SDTKH),'''') IS NOT NULL)
          THROW 52125,N''Có hóa đơn chứa số điện thoại chưa có liên kết khách hàng. Cần đối chiếu trước.'',1;
      IF EXISTS(SELECT 1 FROM dbo.HOA_DON h JOIN dbo.KHACH_HANG k WITH (HOLDLOCK) ON k.MAKH=h.MAKH
         WHERE (NULLIF(TRIM(h.TENKH),N'''') IS NOT NULL AND TRIM(h.TENKH)<>k.TENKH)
            OR (NULLIF(TRIM(h.SDTKH),'''') IS NOT NULL AND TRIM(h.SDTKH)<>k.SDT))
          THROW 52126,N''Thông tin trên hóa đơn khác hồ sơ khách hàng. Cần đối chiếu trước.'',1;');
    EXEC sys.sp_executesql N'CREATE OR ALTER VIEW dbo.VW_QUAN_LY AS
WITH TienBan AS (
    SELECT MAHD, SUM(THANHTIEN) AS TongTien, SUM(CONVERT(bigint,SOLUONG)) AS SoLuong
    FROM dbo.VW_NHAN_VIEN GROUP BY MAHD
), TienDoi AS (
    SELECT d.MAPDH, SUM(CONVERT(decimal(38,0),d.SLDOI) *
           CASE WHEN cu.MASP=moi.MASP THEN 0 ELSE sp.GIABAN-cu.DONGIATHUCTRA END) AS TongTien
    FROM dbo.CHI_TIET_DOI_HANG d
    JOIN dbo.VW_NHAN_VIEN cu ON cu.MACTHD=d.MACTHD_CU
    JOIN dbo.CHI_TIET_SAN_PHAM moi ON moi.MACTSP=d.MACTSP_MOI
    JOIN dbo.SAN_PHAM sp ON sp.MASP=moi.MASP
    GROUP BY d.MAPDH
)
SELECT N''BAN'' AS LOAIGIAODICH, h.MAHD, CONVERT(nvarchar(40),NULL) AS MAPDH,
       h.MANV,h.MACA,h.THOIGIANLAP AS THOIGIAN,CONVERT(date,h.THOIGIANLAP) AS NGAY,
       k.TENKH,h.PTTT,h.TIENKHACHDUA,h.TRANGTHAI,CONVERT(nvarchar(400),NULL) AS LYDODOI,
       COALESCE(b.TongTien,0)+COALESCE(h.DIEUCHINHTIENMAT,0) AS TONGTIEN,COALESCE(b.SoLuong,0) AS SLBAN,
       1 AS SOHOADON,0 AS SOPHIEUDOI
FROM dbo.HOA_DON h LEFT JOIN TienBan b ON b.MAHD=h.MAHD
LEFT JOIN dbo.KHACH_HANG k ON k.MAKH=h.MAKH
UNION ALL
SELECT N''DOI'',p.MAHD,p.MAPDH,p.MANV,p.MACA,p.THOIGIANDOI,CONVERT(date,p.THOIGIANDOI),
       k.TENKH,p.PTTT,NULL,p.TRANGTHAI,p.LYDODOI,COALESCE(d.TongTien,0),0,0,1
FROM dbo.PHIEU_DOI_HANG p LEFT JOIN TienDoi d ON d.MAPDH=p.MAPDH
JOIN dbo.HOA_DON h ON h.MAHD=p.MAHD
LEFT JOIN dbo.KHACH_HANG k ON k.MAKH=h.MAKH;';
    EXEC sys.sp_executesql N'CREATE OR ALTER PROCEDURE dbo.SP_BAN_HANG
 @MANV NVARCHAR(40), @MACA NVARCHAR(40),
 @PTTT NVARCHAR(20),@ChiTietJson NVARCHAR(MAX),
 @TENKH NVARCHAR(120)=NULL,@TIENKHACHDUA DECIMAL(18,0)=NULL,
 @MaChungTuOnline NVARCHAR(40)=NULL, @LamTronCuoiHoaDon BIT=0, @MAKH BIGINT=NULL, @SDTKH VARCHAR(30)=NULL
AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;
 IF COALESCE(ISJSON(@ChiTietJson),0)<>1 THROW 51201,N''Gio hang JSON khong hop le.'',1;
 DECLARE @I TABLE(MACTSP NVARCHAR(40),SOLUONG INT,MAKM NVARCHAR(40));
 INSERT INTO @I
 SELECT MACTSP,SOLUONG,NULLIF(MAKM,N'''')
 FROM OPENJSON(@ChiTietJson) WITH (MACTSP NVARCHAR(40) ''$.mactsp'',SOLUONG INT ''$.soluong'',MAKM NVARCHAR(40) ''$.makm'');
 IF NOT EXISTS(SELECT 1 FROM @I) OR EXISTS(SELECT 1 FROM @I WHERE MACTSP IS NULL OR SOLUONG IS NULL OR SOLUONG<=0)
  THROW 51202,N''Mat hang va so luong ban phai hop le.'',1;
 IF EXISTS(SELECT 1 FROM @I GROUP BY MACTSP HAVING COUNT(*)>1)
  THROW 51203,N''Hay gop san pham trung trong gio hang.'',1;
 IF @PTTT NOT IN (N''TIEN_MAT'',N''CHUYEN_KHOAN'') OR @PTTT IS NULL
  THROW 51204,N''Phuong thuc thanh toan khong hop le.'',1;
 IF (@PTTT=N''TIEN_MAT'' AND (@TIENKHACHDUA IS NULL OR @TIENKHACHDUA<0))
    OR (@PTTT=N''CHUYEN_KHOAN'' AND @TIENKHACHDUA IS NOT NULL)
  THROW 51205,N''So tien khach dua khong hop le.'',1;
 BEGIN TRY
  BEGIN TRAN;
  DECLARE @now DATETIME2(0)=SYSDATETIME();
  IF NOT EXISTS(
   SELECT 1 FROM dbo.LAM_CA l
   JOIN dbo.CA_LAM_VIEC c WITH (UPDLOCK,HOLDLOCK) ON c.MACA=l.MACA
   WHERE l.MANV=@MANV AND l.MACA=@MACA AND c.GIOCHOT IS NULL AND c.NGAYLAM=CAST(@now AS DATE))
   THROW 51206,N''Nhan vien khong thuoc ca dang mo hom nay.'',1;
  IF EXISTS(SELECT 1 FROM @I i LEFT JOIN dbo.CHI_TIET_SAN_PHAM s WITH (UPDLOCK,HOLDLOCK) ON s.MACTSP=i.MACTSP WHERE s.MACTSP IS NULL)
   THROW 51207,N''Bien the san pham khong ton tai.'',1;
  IF EXISTS(
   SELECT 1 FROM @I i JOIN dbo.CHI_TIET_SAN_PHAM b ON b.MACTSP=i.MACTSP
   LEFT JOIN dbo.KHUYEN_MAI k ON k.MAKM=i.MAKM
   LEFT JOIN dbo.CHI_TIET_KHUYEN_MAI p ON p.MAKM=i.MAKM AND p.MASP=b.MASP
   WHERE i.MAKM IS NOT NULL AND (
     k.MAKM IS NULL OR p.MAKM IS NULL OR CAST(@now AS DATE) NOT BETWEEN k.NGAYBD AND k.NGAYKT))
   THROW 51208,N''Khuyen mai khong hop le cho san pham hoac da het han.'',1;
  SET @TENKH=NULLIF(TRIM(@TENKH),N'''');
  SET @SDTKH=NULLIF(TRIM(@SDTKH),'''');
  IF @MAKH IS NOT NULL
  BEGIN
   IF NOT EXISTS(
      SELECT 1 FROM dbo.KHACH_HANG WITH (HOLDLOCK)
      WHERE MAKH=@MAKH AND (@TENKH IS NULL OR TENKH=@TENKH)
        AND (@SDTKH IS NULL OR SDT=@SDTKH))
    THROW 51211,N''Thông tin khách hàng không khớp.'',1;
  END
  ELSE IF @TENKH IS NOT NULL OR @SDTKH IS NOT NULL
  BEGIN
   IF @TENKH IS NULL OR @SDTKH IS NULL OR LEN(@SDTKH)<>10
       OR @SDTKH NOT LIKE ''0%'' OR @SDTKH LIKE ''%[^0-9]%''
    THROW 51212,N''Nhập đủ tên và số điện thoại 10 chữ số, hoặc để trống cả hai cho khách vãng lai.'',1;
   DECLARE @TenDaLuu nvarchar(120);
   SELECT @MAKH=MAKH,@TenDaLuu=TENKH FROM dbo.KHACH_HANG WITH (UPDLOCK,HOLDLOCK) WHERE SDT=@SDTKH;
   IF @MAKH IS NULL
   BEGIN
    INSERT dbo.KHACH_HANG(TENKH,SDT) VALUES(@TENKH,@SDTKH);
    SET @MAKH=CONVERT(bigint,SCOPE_IDENTITY());
   END
   ELSE IF @TenDaLuu<>@TENKH
    THROW 51211,N''Số điện thoại đã gắn với hồ sơ khách hàng khác tên.'',1;
  END;
  -- Tồn bán do trigger xử lý khi hóa đơn chuyển sang HOAN_TAT.
  DECLARE @MAHD NVARCHAR(40)=COALESCE(@MaChungTuOnline,CONCAT(N''HD-'',REPLACE(CONVERT(NVARCHAR(36),NEWID()),N''-'',N'''')));
  INSERT INTO dbo.HOA_DON(MAHD,MANV,MACA,THOIGIANLAP,PTTT,TIENKHACHDUA,TRANGTHAI,MAKH)
  VALUES (@MAHD,@MANV,@MACA,@now,@PTTT,@TIENKHACHDUA,N''CHO'',@MAKH);
  INSERT INTO dbo.CHI_TIET_HOA_DON(MACTHD,MAHD,MACTSP,MAKM,SOLUONG,DONGIABANTHUCTE)
  SELECT CONCAT(N''CTH-'',REPLACE(CONVERT(NVARCHAR(36),NEWID()),N''-'',N'''')),@MAHD,i.MACTSP,i.MAKM,i.SOLUONG,
         CASE WHEN @LamTronCuoiHoaDon=1
              THEN ROUND(sp.GIABAN * (1 - COALESCE(k.TYLEGIAM,0)/CONVERT(decimal(8,2),100)),0)
              WHEN @MaChungTuOnline IS NOT NULL AND COALESCE(k.TYLEGIAM,0)>0
              THEN CASE WHEN gia.GIA<sp.GIABAN THEN gia.GIA ELSE sp.GIABAN END
         END
  FROM @I i JOIN dbo.CHI_TIET_SAN_PHAM b ON b.MACTSP=i.MACTSP
  JOIN dbo.SAN_PHAM sp ON sp.MASP=b.MASP
  LEFT JOIN dbo.CHI_TIET_KHUYEN_MAI k ON k.MAKM=i.MAKM AND k.MASP=b.MASP
  CROSS APPLY (VALUES(
    1000 * ROUND(sp.GIABAN * (1 - COALESCE(k.TYLEGIAM,0)/CONVERT(decimal(8,2),100)) / 1000.0,0)
  )) gia(GIA);
  DECLARE @Tong DECIMAL(18,0);
  SELECT @Tong=TONGTIEN FROM dbo.VW_QUAN_LY WHERE LOAIGIAODICH=N''BAN'' AND MAHD=@MAHD;
  -- NULL marks invoices using the prior settlement rule.
  DECLARE @DieuChinh SMALLINT=NULL;
  IF @LamTronCuoiHoaDon=1
  BEGIN
   SET @DieuChinh=CASE WHEN @PTTT=N''TIEN_MAT'' THEN 500 - (@Tong + 500) % 1000 ELSE 0 END;
   SET @Tong=@Tong+@DieuChinh;
  END;
  IF @PTTT=N''TIEN_MAT'' AND @TIENKHACHDUA<@Tong
   THROW 51210,N''Tien mat khach dua nho hon tong hoa don.'',1;
  UPDATE dbo.HOA_DON SET TRANGTHAI=N''HOAN_TAT'',DIEUCHINHTIENMAT=@DieuChinh WHERE MAHD=@MAHD;
  COMMIT;
  SELECT @MAHD AS MaChungTu, @Tong AS TongTien,
      CASE WHEN @PTTT=N''TIEN_MAT'' THEN @TIENKHACHDUA-@Tong ELSE CONVERT(DECIMAL(18,0),0) END AS TienThua;
 END TRY BEGIN CATCH
  IF @@TRANCOUNT>0 ROLLBACK;
  THROW;
 END CATCH
END;';
    EXEC sys.sp_executesql N'CREATE OR ALTER TRIGGER dbo.TRG_CAP_NHAT_TON_KHI_BAN
ON dbo.HOA_DON AFTER INSERT,UPDATE,DELETE AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS(SELECT 1 FROM deleted WHERE TRANGTHAI=N''HOAN_TAT'')
    BEGIN
        DECLARE @NguoiDieuChinh nvarchar(40) =
            TRY_CONVERT(nvarchar(40),SESSION_CONTEXT(N''ATINO_HOA_DON_DIEU_CHINH''));
        DECLARE @CoNhatKy bit=0;
        IF UPDATE(NHATKYDIEUCHINH) SET @CoNhatKy=1;
        -- Đổi liên kết khách hàng hoặc điều chỉnh hóa đơn không trừ tồn của hóa đơn lần nữa.
        IF UPDATE(MAKH) AND @CoNhatKy=0 AND NOT (UPDATE(MAHD) OR UPDATE(MANV) OR UPDATE(MACA)
           OR UPDATE(THOIGIANLAP) OR UPDATE(PTTT) OR UPDATE(TIENKHACHDUA)
           OR UPDATE(DIEUCHINHTIENMAT) OR UPDATE(TRANGTHAI))
           AND NOT EXISTS (SELECT 1 FROM deleted d WHERE NOT EXISTS
               (SELECT 1 FROM inserted i WHERE i.MAHD=d.MAHD))
            RETURN;
        IF (UPDATE(PTTT) OR UPDATE(TIENKHACHDUA))
           AND NOT (UPDATE(MAHD) OR UPDATE(MANV) OR UPDATE(MACA) OR UPDATE(THOIGIANLAP) OR UPDATE(TRANGTHAI))
           AND NOT EXISTS (
               SELECT 1 FROM deleted d
               JOIN dbo.CA_LAM_VIEC c WITH (HOLDLOCK) ON c.MACA=d.MACA
               LEFT JOIN dbo.VW_QUAN_LY v ON v.MAHD=d.MAHD AND v.LOAIGIAODICH=N''BAN''
               LEFT JOIN inserted i ON i.MAHD=d.MAHD
               WHERE d.TRANGTHAI<>N''HOAN_TAT'' OR i.MAHD IS NULL
                   OR (c.GIOCHOT IS NULL AND @CoNhatKy=1)
                   OR (c.GIOCHOT IS NOT NULL AND (
                       @CoNhatKy=0 OR @NguoiDieuChinh IS NULL
                       OR NOT EXISTS(SELECT 1 FROM dbo.NHAN_VIEN nv
                                     WHERE nv.MANV=@NguoiDieuChinh AND nv.VAITRO=N''QUAN_LY'')
                       OR COALESCE(JSON_VALUE(i.NHATKYDIEUCHINH,N''$[0].actor''),N'''')<>@NguoiDieuChinh
                       OR COALESCE(DATALENGTH(i.NHATKYDIEUCHINH),0)<=COALESCE(DATALENGTH(d.NHATKYDIEUCHINH),0)
                   ))
                   OR (d.DIEUCHINHTIENMAT IS NOT NULL AND i.DIEUCHINHTIENMAT IS NULL)
                   OR (i.DIEUCHINHTIENMAT IS NOT NULL AND i.PTTT=N''TIEN_MAT'' AND v.TONGTIEN % 1000<>0)
                   OR v.SLBAN=0 OR (i.PTTT=N''TIEN_MAT'' AND i.TIENKHACHDUA<v.TONGTIEN)
           )
            RETURN;
        THROW 51501,N''Điều chỉnh hóa đơn đã chốt cần quản lý, lịch sử và số tiền hợp lệ.'',1;
    END;
    IF NOT EXISTS(SELECT 1 FROM inserted WHERE TRANGTHAI=N''HOAN_TAT'') RETURN;
    IF EXISTS (
        SELECT 1 FROM inserted i JOIN dbo.VW_QUAN_LY v ON v.MAHD=i.MAHD AND v.LOAIGIAODICH=N''BAN''
        WHERE i.TRANGTHAI=N''HOAN_TAT'' AND i.PTTT=N''TIEN_MAT'' AND i.DIEUCHINHTIENMAT IS NOT NULL
          AND (v.TONGTIEN % 1000<>0 OR i.TIENKHACHDUA<v.TONGTIEN)
    ) THROW 51505,N''Số tiền mặt sau làm tròn không hợp lệ.'',1;

    IF EXISTS(
        SELECT 1 FROM inserted i
        WHERE i.TRANGTHAI=N''HOAN_TAT'' AND NOT EXISTS (
            SELECT 1 FROM dbo.CHI_TIET_HOA_DON d WHERE d.MAHD=i.MAHD
        )
    ) THROW 51502,N''Hóa đơn hoàn tất phải có chi tiết.'',1;
    IF EXISTS(
        SELECT 1 FROM inserted i JOIN dbo.CHI_TIET_HOA_DON d ON d.MAHD=i.MAHD
        JOIN dbo.CHI_TIET_SAN_PHAM b ON b.MACTSP=d.MACTSP
        LEFT JOIN dbo.KHUYEN_MAI k WITH (HOLDLOCK) ON k.MAKM=d.MAKM
        LEFT JOIN dbo.CHI_TIET_KHUYEN_MAI p WITH (HOLDLOCK) ON p.MAKM=d.MAKM AND p.MASP=b.MASP
        WHERE i.TRANGTHAI=N''HOAN_TAT'' AND d.MAKM IS NOT NULL
          AND (p.MAKM IS NULL OR CONVERT(date,i.THOIGIANLAP) NOT BETWEEN k.NGAYBD AND k.NGAYKT)
    ) THROW 51503,N''Khuyến mãi sai mẫu hoặc ngoài thời hạn.'',1;

    DECLARE @NhuCau TABLE(MACTSP nvarchar(40) PRIMARY KEY, SOLUONG bigint NOT NULL);
    INSERT @NhuCau
    SELECT d.MACTSP,SUM(CONVERT(bigint,d.SOLUONG))
    FROM inserted i JOIN dbo.CHI_TIET_HOA_DON d ON d.MAHD=i.MAHD
    WHERE i.TRANGTHAI=N''HOAN_TAT'' GROUP BY d.MACTSP;
    UPDATE b SET b.SLTON=b.SLTON-n.SOLUONG
    FROM dbo.CHI_TIET_SAN_PHAM b JOIN @NhuCau n ON n.MACTSP=b.MACTSP
    WHERE b.SLTON>=n.SOLUONG;
    IF @@ROWCOUNT<>(SELECT COUNT(*) FROM @NhuCau)
        THROW 51504,N''Tồn không đủ để hoàn tất hóa đơn.'',1;
END;';

    IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name=N'CK_HD_SDTKH'
       AND parent_object_id=OBJECT_ID('dbo.HOA_DON'))
        ALTER TABLE dbo.HOA_DON DROP CONSTRAINT CK_HD_SDTKH;
    ALTER TABLE dbo.HOA_DON DROP COLUMN TENKH,SDTKH;
    EXEC sys.sp_refreshview N'dbo.VW_QUAN_LY';
    DECLARE @count bigint;
    SELECT @count=COUNT_BIG(*) FROM dbo.VW_QUAN_LY;
    IF (SELECT COUNT_BIG(*) FROM dbo.HOA_DON)<>(SELECT COUNT_BIG(*) FROM #OldInvoice)
        THROW 52128,N'Số lượng hóa đơn thay đổi trong giao dịch.',1;
    COMMIT;
    SELECT @count AS TransactionRows, (SELECT COUNT(*) FROM dbo.HOA_DON) AS InvoiceRows,
        (SELECT COUNT(*) FROM dbo.KHACH_HANG) AS CustomerRows,
        (SELECT COUNT(*) FROM sys.tables WHERE schema_id=SCHEMA_ID('dbo') AND is_ms_shipped=0) AS DboTables,
        (SELECT COUNT(*) FROM #OldInvoice WHERE MAKH IS NULL AND NULLIF(TRIM(TENKH),N'') IS NOT NULL)
            AS UnlinkedNamesInBackup;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT>0 ROLLBACK;
    THROW;
END CATCH;
