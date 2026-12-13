-- Chạy trên cơ sở dữ liệu ATINO hiện hành bằng một kết nối duy nhất.
-- Dùng sqlcmd -b hoặc công cụ dừng ở lỗi đầu tiên để kết nối hoàn tác giao dịch.
-- SQL Server ghi nhớ hai tùy chọn này khi tạo lại thủ tục và trigger.
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET NOCOUNT ON;
SET XACT_ABORT ON;

IF COL_LENGTH(N'dbo.HOA_DON',N'SOHOADON') IS NULL
   OR COL_LENGTH(N'dbo.PHIEU_DOI_HANG',N'SOPHIEUDOI') IS NULL
   OR COL_LENGTH(N'dbo.CHI_TIET_HOA_DON',N'DONGIABANTHUCTE') IS NULL
    THROW 52201,N'Cần cơ sở dữ liệu ATINO đã cập nhật hóa đơn và số phiếu đổi.',1;

BEGIN TRANSACTION;

SELECT MAPDH,TONGTIEN INTO #TienDoiTruoc
FROM dbo.VW_QUAN_LY WHERE LOAIGIAODICH=N'DOI';

IF OBJECT_ID(N'dbo.NHAT_KY_HOA_DON',N'U') IS NULL
BEGIN
    CREATE TABLE dbo.NHAT_KY_HOA_DON(
        MANHATKY bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_NKHD PRIMARY KEY,
        MAHD nvarchar(10) NOT NULL CONSTRAINT FK_NKHD_HOA_DON REFERENCES dbo.HOA_DON(MAHD),
        MANV nvarchar(10) NOT NULL CONSTRAINT FK_NKHD_NHAN_VIEN REFERENCES dbo.NHAN_VIEN(MANV),
        TENNGUOITHUCHIEN nvarchar(120) NOT NULL,
        THOIDIEM datetime2(3) NOT NULL,
        THOIGIANCHOT datetime2(3) NULL,
        THAOTAC varchar(10) NOT NULL,
        LYDO nvarchar(400) NOT NULL,
        DAAPDUNG bit NOT NULL CONSTRAINT DF_NKHD_DAAPDUNG DEFAULT (0),
        CONSTRAINT CK_NKHD_THAOTAC CHECK (THAOTAC IN ('correct','void')),
        CONSTRAINT CK_NKHD_LYDO CHECK (LEN(TRIM(LYDO))>0)
    );
    CREATE INDEX IX_NKHD_HOA_DON ON dbo.NHAT_KY_HOA_DON(MAHD,MANHATKY DESC);
END;

IF OBJECT_ID(N'dbo.TRANG_THAI_NHAT_KY_HOA_DON',N'U') IS NULL
    CREATE TABLE dbo.TRANG_THAI_NHAT_KY_HOA_DON(
        MANHATKY bigint NOT NULL CONSTRAINT FK_TTNKHD_NHAT_KY REFERENCES dbo.NHAT_KY_HOA_DON(MANHATKY),
        VITRI char(1) NOT NULL,
        PTTT nvarchar(20) NULL,
        TIENKHACHDUA decimal(18,0) NULL,
        MAKH bigint NULL CONSTRAINT FK_TTNKHD_KHACH_HANG REFERENCES dbo.KHACH_HANG(MAKH),
        TENKH nvarchar(120) NULL,
        SDTKH varchar(10) NULL,
        DIEUCHINHTIENMAT decimal(18,0) NULL,
        TONGTIEN decimal(38,0) NULL,
        TIENMATDUKIEN decimal(38,0) NULL,
        CHUYENKHOANDUKIEN decimal(38,0) NULL,
        TIENMATTHUCTE decimal(18,0) NULL,
        CHUYENKHOANTHUCTE decimal(18,0) NULL,
        CONSTRAINT PK_TTNKHD PRIMARY KEY(MANHATKY,VITRI),
        CONSTRAINT CK_TTNKHD_VITRI CHECK (VITRI IN ('T','S'))
    );

IF OBJECT_ID(N'dbo.CHI_TIET_NHAT_KY_HOA_DON',N'U') IS NULL
    CREATE TABLE dbo.CHI_TIET_NHAT_KY_HOA_DON(
        MANHATKY bigint NOT NULL,
        VITRI char(1) NOT NULL,
        STT int NOT NULL,
        MACTSP nvarchar(10) NOT NULL,
        SOLUONG int NOT NULL,
        DONGIATHUCTRA decimal(18,0) NOT NULL,
        CONSTRAINT PK_CTNKHD PRIMARY KEY(MANHATKY,VITRI,STT),
        CONSTRAINT FK_CTNKHD_TRANG_THAI FOREIGN KEY(MANHATKY,VITRI)
            REFERENCES dbo.TRANG_THAI_NHAT_KY_HOA_DON(MANHATKY,VITRI),
        CONSTRAINT CK_CTNKHD_DONG CHECK (STT>0 AND SOLUONG>0 AND DONGIATHUCTRA>=0)
    );

-- Mốc chốt ca phụ thuộc vào sự kiện. Hai trạng thái chỉ lưu số tiền đối chiếu tương ứng.
IF COL_LENGTH(N'dbo.NHAT_KY_HOA_DON',N'THOIGIANCHOT') IS NULL
    ALTER TABLE dbo.NHAT_KY_HOA_DON ADD THOIGIANCHOT datetime2(3) NULL;
IF COL_LENGTH(N'dbo.TRANG_THAI_NHAT_KY_HOA_DON',N'THOIGIANCHOT') IS NOT NULL
    EXEC sys.sp_executesql N'
        IF EXISTS(
            SELECT MANHATKY FROM dbo.TRANG_THAI_NHAT_KY_HOA_DON
            GROUP BY MANHATKY
            HAVING COUNT(THOIGIANCHOT)>0 AND (COUNT(THOIGIANCHOT)<>COUNT(*) OR MIN(THOIGIANCHOT)<>MAX(THOIGIANCHOT))
        ) THROW 52206,N''Mốc chốt ca trước và sau không khớp. Kiểm tra lại nhật ký.'',1;
        WITH MocChot AS(
            SELECT MANHATKY,MAX(THOIGIANCHOT) AS Luc
            FROM dbo.TRANG_THAI_NHAT_KY_HOA_DON GROUP BY MANHATKY
        )
        UPDATE n SET THOIGIANCHOT=t.Luc
        FROM dbo.NHAT_KY_HOA_DON n JOIN MocChot t ON t.MANHATKY=n.MANHATKY;
        ALTER TABLE dbo.TRANG_THAI_NHAT_KY_HOA_DON DROP COLUMN THOIGIANCHOT;';

IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.CHI_TIET_HOA_DON')
           AND name=N'DONGIABANTHUCTE' AND is_nullable=1)
BEGIN
    UPDATE d SET DONGIABANTHUCTE=v.DONGIATHUCTRA
    FROM dbo.CHI_TIET_HOA_DON d JOIN dbo.VW_NHAN_VIEN v ON v.MACTHD=d.MACTHD
    WHERE d.DONGIABANTHUCTE IS NULL;
    ALTER TABLE dbo.CHI_TIET_HOA_DON ALTER COLUMN DONGIABANTHUCTE decimal(18,0) NOT NULL;
END;

IF COL_LENGTH(N'dbo.CHI_TIET_DOI_HANG',N'DONGIAGIAOMOI') IS NULL
BEGIN
    ALTER TABLE dbo.CHI_TIET_DOI_HANG ADD DONGIAGIAOMOI decimal(18,0) NULL;
    -- Chốt giá theo cách tính đang dùng để giữ nguyên giá trị báo cáo cũ.
    EXEC sys.sp_executesql N'
        UPDATE d SET DONGIAGIAOMOI=CASE WHEN cu.MASP=b.MASP THEN cu.DONGIATHUCTRA ELSE p.GIABAN END
        FROM dbo.CHI_TIET_DOI_HANG d JOIN dbo.VW_NHAN_VIEN cu ON cu.MACTHD=d.MACTHD_CU
        JOIN dbo.CHI_TIET_SAN_PHAM b ON b.MACTSP=d.MACTSP_MOI
        JOIN dbo.SAN_PHAM p ON p.MASP=b.MASP;
        ALTER TABLE dbo.CHI_TIET_DOI_HANG ALTER COLUMN DONGIAGIAOMOI decimal(18,0) NOT NULL;
        ALTER TABLE dbo.CHI_TIET_DOI_HANG ADD CONSTRAINT CK_CTDH_DONGIAGIAOMOI CHECK (DONGIAGIAOMOI>=0);';
END;
GO

CREATE OR ALTER PROCEDURE dbo.SP_GHI_NHAT_KY_HOA_DON
    @MAHD nvarchar(10),
    @MANV nvarchar(10),
    @TenNguoiThucHien nvarchar(120),
    @ThoiDiem datetime2(3),
    @ThaoTac varchar(10),
    @LyDo nvarchar(400),
    @TruocJson nvarchar(max),
    @SauJson nvarchar(max),
    @MaNhatKy bigint=NULL OUTPUT,
    @TraMa bit=1
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    IF @@TRANCOUNT=0
        THROW 52202,N'Nhật ký phải được ghi cùng giao dịch điều chỉnh hóa đơn.',1;
    IF ISNULL(ISJSON(@TruocJson),0)<>1 OR ISNULL(ISJSON(@SauJson),0)<>1
        THROW 52203,N'Trạng thái trước và sau chưa hợp lệ.',1;

    DECLARE @MocTruoc bigint=CONVERT(bigint,JSON_VALUE(@TruocJson,'$.closing.closedAt')),
            @MocSau bigint=CONVERT(bigint,JSON_VALUE(@SauJson,'$.closing.closedAt'));
    IF @MocTruoc<>@MocSau OR (@MocTruoc IS NULL AND @MocSau IS NOT NULL)
       OR (@MocTruoc IS NOT NULL AND @MocSau IS NULL)
        THROW 52206,N'Mốc chốt ca trước và sau không khớp. Kiểm tra lại nhật ký.',1;

    DECLARE @LucChot datetime2(3)=DATEADD(millisecond,CONVERT(int,@MocTruoc%86400000),
        DATEADD(day,CONVERT(int,@MocTruoc/86400000),CONVERT(datetime2(3),N'1970-01-01T07:00:00')));
    INSERT dbo.NHAT_KY_HOA_DON(MAHD,MANV,TENNGUOITHUCHIEN,THOIDIEM,THOIGIANCHOT,THAOTAC,LYDO)
    VALUES(@MAHD,@MANV,@TenNguoiThucHien,@ThoiDiem,@LucChot,@ThaoTac,@LyDo);
    SET @MaNhatKy=SCOPE_IDENTITY();

    INSERT dbo.TRANG_THAI_NHAT_KY_HOA_DON(MANHATKY,VITRI,PTTT,TIENKHACHDUA,MAKH,TENKH,SDTKH,
        DIEUCHINHTIENMAT,TONGTIEN,TIENMATDUKIEN,CHUYENKHOANDUKIEN,TIENMATTHUCTE,CHUYENKHOANTHUCTE)
    SELECT @MaNhatKy,n.VITRI,s.PTTT,s.TIENKHACHDUA,TRY_CONVERT(bigint,NULLIF(s.MAKH,N'')),s.TENKH,s.SDTKH,
        s.DIEUCHINHTIENMAT,s.TONGTIEN,s.TIENMATDUKIEN,s.CHUYENKHOANDUKIEN,s.TIENMATTHUCTE,s.CHUYENKHOANTHUCTE
    FROM (VALUES('T',@TruocJson),('S',@SauJson)) n(VITRI,NOIDUNG)
    CROSS APPLY OPENJSON(n.NOIDUNG) WITH (
        PTTT nvarchar(20) '$.method',
        TIENKHACHDUA decimal(18,0) '$.cashReceived',
        MAKH nvarchar(32) '$.customerId',
        TENKH nvarchar(120) '$.buyer',
        SDTKH varchar(10) '$.customerPhone',
        DIEUCHINHTIENMAT decimal(18,0) '$.cashAdjustment',
        TONGTIEN decimal(38,0) '$.total',
        TIENMATDUKIEN decimal(38,0) '$.closing.cash',
        CHUYENKHOANDUKIEN decimal(38,0) '$.closing.bank',
        TIENMATTHUCTE decimal(18,0) '$.closing.cashActual',
        CHUYENKHOANTHUCTE decimal(18,0) '$.closing.bankActual'
    ) s;
    IF @@ROWCOUNT<>2 THROW 52203,N'Trạng thái trước và sau chưa hợp lệ.',1;

    INSERT dbo.CHI_TIET_NHAT_KY_HOA_DON(MANHATKY,VITRI,STT,MACTSP,SOLUONG,DONGIATHUCTRA)
    SELECT @MaNhatKy,n.VITRI,CONVERT(int,j.[key])+1,d.MACTSP,d.SOLUONG,d.DONGIATHUCTRA
    FROM (VALUES('T',@TruocJson),('S',@SauJson)) n(VITRI,NOIDUNG)
    CROSS APPLY OPENJSON(n.NOIDUNG,'$.items') j
    CROSS APPLY OPENJSON(j.[value]) WITH (
        MACTSP nvarchar(10) '$.code',
        SOLUONG int '$.qty',
        DONGIATHUCTRA decimal(18,0) '$.paid'
    ) d;

    IF @TraMa=1 SELECT @MaNhatKy AS MANHATKY;
END;
GO

-- JSON chỉ còn là định dạng truyền một sự kiện từ ứng dụng. Chuyển dữ liệu cũ trước khi bỏ cột.
IF COL_LENGTH(N'dbo.HOA_DON',N'NHATKYDIEUCHINH') IS NOT NULL
BEGIN
    CREATE TABLE #NhatKyCu(MAHD nvarchar(10) NOT NULL, STT int NOT NULL, NOIDUNG nvarchar(max) NOT NULL,
                           PRIMARY KEY(MAHD,STT));
    EXEC sys.sp_executesql N'
        INSERT #NhatKyCu(MAHD,STT,NOIDUNG)
        SELECT h.MAHD,CONVERT(int,j.[key]),j.[value]
        FROM dbo.HOA_DON h CROSS APPLY OPENJSON(h.NHATKYDIEUCHINH) j;';

    DECLARE @HoaDon nvarchar(10),@Nguoi nvarchar(10),@Ten nvarchar(120),
            @At bigint,@Luc datetime2(3),@Loai varchar(10),@LyDo nvarchar(400),
            @Truoc nvarchar(max),@Sau nvarchar(max),@Ma bigint;

    DECLARE chuyen_nhat_ky CURSOR LOCAL FAST_FORWARD FOR
        SELECT n.MAHD,j.NGUOI,j.TEN,j.MOCGIO,COALESCE(j.THAOTAC,'correct'),j.LYDO,j.TRUOC,j.SAU
        FROM #NhatKyCu n CROSS APPLY OPENJSON(n.NOIDUNG) WITH(
            NGUOI nvarchar(10) '$.actor', TEN nvarchar(120) '$.actorName',
            MOCGIO bigint '$.at', THAOTAC varchar(10) '$.action', LYDO nvarchar(400) '$.reason',
            TRUOC nvarchar(max) '$.before' AS JSON, SAU nvarchar(max) '$.after' AS JSON
        ) j ORDER BY n.MAHD,n.STT DESC;

    OPEN chuyen_nhat_ky;
    FETCH NEXT FROM chuyen_nhat_ky INTO @HoaDon,@Nguoi,@Ten,@At,@Loai,@LyDo,@Truoc,@Sau;
    WHILE @@FETCH_STATUS=0
    BEGIN
        SET @Luc=DATEADD(millisecond,CONVERT(int,@At%86400000),
            DATEADD(day,CONVERT(int,@At/86400000),CONVERT(datetime2(3),N'1970-01-01T07:00:00')));
        EXEC dbo.SP_GHI_NHAT_KY_HOA_DON @HoaDon,@Nguoi,@Ten,@Luc,@Loai,@LyDo,@Truoc,@Sau,@Ma OUTPUT,0;
        UPDATE dbo.NHAT_KY_HOA_DON SET DAAPDUNG=1 WHERE MANHATKY=@Ma;
        FETCH NEXT FROM chuyen_nhat_ky INTO @HoaDon,@Nguoi,@Ten,@At,@Loai,@LyDo,@Truoc,@Sau;
    END;
    CLOSE chuyen_nhat_ky;
    DEALLOCATE chuyen_nhat_ky;

    IF (SELECT COUNT_BIG(*) FROM #NhatKyCu)<>(SELECT COUNT_BIG(*) FROM dbo.NHAT_KY_HOA_DON WHERE DAAPDUNG=1)
        THROW 52204,N'Số sự kiện hóa đơn sau chuyển đổi không khớp.',1;
    DROP TABLE #NhatKyCu;
END;
GO

CREATE OR ALTER VIEW dbo.VW_NHAN_VIEN AS
SELECT d.MACTHD,d.MAHD,d.MACTSP,d.MAKM,d.SOLUONG,b.MASP,sp.TENSP,ms.TENMS,kc.TENKC,sp.GIABAN,
       COALESCE(k.TYLEGIAM,CONVERT(decimal(5,2),0)) AS TYLEGIAM,
       d.DONGIABANTHUCTE AS DONGIATHUCTRA,
       CONVERT(decimal(18,0),d.SOLUONG*d.DONGIABANTHUCTE) AS THANHTIEN
FROM dbo.CHI_TIET_HOA_DON d
JOIN dbo.CHI_TIET_SAN_PHAM b ON b.MACTSP=d.MACTSP
JOIN dbo.SAN_PHAM sp ON sp.MASP=b.MASP
JOIN dbo.MAU_SAC ms ON ms.MAMS=b.MAMS
JOIN dbo.KICH_CO kc ON kc.MAKC=b.MAKC
LEFT JOIN dbo.CHI_TIET_KHUYEN_MAI k ON k.MAKM=d.MAKM AND k.MASP=b.MASP;
GO

CREATE OR ALTER VIEW dbo.VW_QUAN_LY AS
WITH TienBan AS (
    SELECT MAHD,SUM(THANHTIEN) AS TongTien,SUM(CONVERT(bigint,SOLUONG)) AS SoLuong
    FROM dbo.VW_NHAN_VIEN GROUP BY MAHD
), TienDoi AS (
    SELECT d.MAPDH,SUM(CONVERT(decimal(38,0),d.SLDOI)*(d.DONGIAGIAOMOI-cu.DONGIATHUCTRA)) AS TongTien
    FROM dbo.CHI_TIET_DOI_HANG d
    JOIN dbo.VW_NHAN_VIEN cu ON cu.MACTHD=d.MACTHD_CU
    GROUP BY d.MAPDH
)
SELECT N'BAN' AS LOAIGIAODICH,h.MAHD,CONVERT(nvarchar(10),NULL) AS MAPDH,
       h.MANV,h.MACA,h.THOIGIANLAP AS THOIGIAN,CONVERT(date,h.THOIGIANLAP) AS NGAY,
       k.TENKH,h.PTTT,h.TIENKHACHDUA,h.TRANGTHAI,CONVERT(nvarchar(400),NULL) AS LYDODOI,
       COALESCE(b.TongTien,0)+COALESCE(h.DIEUCHINHTIENMAT,0) AS TONGTIEN,COALESCE(b.SoLuong,0) AS SLBAN,
       1 AS SOHOADON,0 AS SOPHIEUDOI
FROM dbo.HOA_DON h LEFT JOIN TienBan b ON b.MAHD=h.MAHD
LEFT JOIN dbo.KHACH_HANG k ON k.MAKH=h.MAKH
UNION ALL
SELECT N'DOI',p.MAHD,p.MAPDH,p.MANV,p.MACA,p.THOIGIANDOI,CONVERT(date,p.THOIGIANDOI),
       k.TENKH,p.PTTT,NULL,p.TRANGTHAI,p.LYDODOI,COALESCE(d.TongTien,0),0,0,1
FROM dbo.PHIEU_DOI_HANG p LEFT JOIN TienDoi d ON d.MAPDH=p.MAPDH
JOIN dbo.HOA_DON h ON h.MAHD=p.MAHD
LEFT JOIN dbo.KHACH_HANG k ON k.MAKH=h.MAKH;
GO

CREATE OR ALTER TRIGGER dbo.TRG_KIEM_TRA_DOI_HANG
ON dbo.PHIEU_DOI_HANG AFTER INSERT,UPDATE,DELETE AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1 FROM inserted i LEFT JOIN deleted d ON d.MAPDH=i.MAPDH
        JOIN dbo.NHAN_VIEN nv WITH (HOLDLOCK) ON nv.MANV=i.MANV
        JOIN dbo.CA_LAM_VIEC c WITH (HOLDLOCK) ON c.MACA=i.MACA
        WHERE (d.MAPDH IS NULL OR d.TRANGTHAI<>N'HOAN_TAT' OR i.MANV<>d.MANV OR i.MACA<>d.MACA)
          AND (c.GIOCHOT IS NOT NULL OR c.NGAYLAM<>CONVERT(date,i.THOIGIANDOI)
            OR (nv.VAITRO<>N'QUAN_LY' AND NOT EXISTS(
              SELECT 1 FROM dbo.LAM_CA l WHERE l.MANV=i.MANV AND l.MACA=i.MACA)))
    ) THROW 52110,N'Giao dịch cần ca mở; nhân viên cần được phân ca.',1;

    IF EXISTS(SELECT 1 FROM deleted WHERE TRANGTHAI=N'HOAN_TAT')
        THROW 51511,N'Phiếu đổi hoàn tất đã khóa.',1;
    IF NOT EXISTS(SELECT 1 FROM inserted WHERE TRANGTHAI=N'HOAN_TAT') RETURN;

    DECLARE @HoaDonKhoa bigint;
    SELECT @HoaDonKhoa=COUNT_BIG(*) FROM dbo.HOA_DON h WITH (UPDLOCK,HOLDLOCK)
    JOIN (SELECT DISTINCT MAHD FROM inserted WHERE TRANGTHAI=N'HOAN_TAT') i ON i.MAHD=h.MAHD;

    IF EXISTS(
        SELECT 1 FROM inserted i JOIN dbo.HOA_DON h ON h.MAHD=i.MAHD
        WHERE i.TRANGTHAI=N'HOAN_TAT' AND (
            h.TRANGTHAI<>N'HOAN_TAT' OR i.THOIGIANDOI<h.THOIGIANLAP
            OR i.THOIGIANDOI>DATEADD(day,30,h.THOIGIANLAP)
            OR NOT EXISTS (SELECT 1 FROM dbo.CHI_TIET_DOI_HANG d WHERE d.MAPDH=i.MAPDH)
        )
    ) THROW 51512,N'Hóa đơn và thời hạn đổi phải hợp lệ. Phiếu hoàn tất cần có chi tiết.',1;

    DECLARE @Dong TABLE (
        MACTHD nvarchar(10) NOT NULL, MACTSP_CU nvarchar(10) NOT NULL, MACTSP_MOI nvarchar(10) NOT NULL,
        SOLUONG int NOT NULL, TIENBU decimal(38,0) NOT NULL, MAPDH nvarchar(10) NOT NULL,
        DUNGHOADON bit NOT NULL, DUNGGIA bit NOT NULL
    );
    INSERT @Dong
    SELECT d.MACTHD_CU,cu.MACTSP,d.MACTSP_MOI,d.SLDOI,
           CONVERT(decimal(38,0),d.SLDOI)*(d.DONGIAGIAOMOI-cu.DONGIATHUCTRA),
           i.MAPDH,CASE WHEN cu.MAHD=i.MAHD THEN 1 ELSE 0 END,
           CASE WHEN d.DONGIAGIAOMOI=CASE WHEN cu.MASP=moi.MASP THEN cu.DONGIATHUCTRA ELSE sp.GIABAN END
                THEN 1 ELSE 0 END
    FROM inserted i JOIN dbo.CHI_TIET_DOI_HANG d ON d.MAPDH=i.MAPDH
    JOIN dbo.VW_NHAN_VIEN cu ON cu.MACTHD=d.MACTHD_CU
    JOIN dbo.CHI_TIET_SAN_PHAM moi ON moi.MACTSP=d.MACTSP_MOI
    JOIN dbo.SAN_PHAM sp WITH (HOLDLOCK) ON sp.MASP=moi.MASP
    WHERE i.TRANGTHAI=N'HOAN_TAT';

    IF EXISTS(SELECT 1 FROM @Dong WHERE DUNGHOADON=0 OR DUNGGIA=0 OR TIENBU<0 OR MACTSP_CU=MACTSP_MOI)
        THROW 51513,N'Dòng đổi phải thuộc hóa đơn gốc và đổi sang biến thể phù hợp với giá hiện hành.',1;

    IF EXISTS(
        SELECT d.MACTHD_CU FROM dbo.CHI_TIET_DOI_HANG d
        JOIN dbo.PHIEU_DOI_HANG p ON p.MAPDH=d.MAPDH AND p.TRANGTHAI=N'HOAN_TAT'
        JOIN dbo.CHI_TIET_HOA_DON h ON h.MACTHD=d.MACTHD_CU
        WHERE EXISTS (SELECT 1 FROM @Dong n WHERE n.MACTHD=d.MACTHD_CU)
        GROUP BY d.MACTHD_CU,h.SOLUONG
        HAVING SUM(CONVERT(bigint,d.SLDOI))>h.SOLUONG
    ) THROW 51514,N'Tổng số đã đổi vượt số đã mua.',1;

    IF EXISTS(
        SELECT 1 FROM inserted i
        JOIN (SELECT MAPDH,SUM(TIENBU) AS Tong FROM @Dong GROUP BY MAPDH) n ON n.MAPDH=i.MAPDH
        WHERE (n.Tong=0 AND i.PTTT IS NOT NULL) OR (n.Tong>0 AND i.PTTT IS NULL)
    ) THROW 51515,N'Phương thức thanh toán phải phù hợp số tiền bù.',1;

    DECLARE @NhuCau TABLE(MACTSP nvarchar(10) PRIMARY KEY, SOLUONG bigint NOT NULL);
    INSERT @NhuCau SELECT MACTSP_MOI,SUM(CONVERT(bigint,SOLUONG)) FROM @Dong GROUP BY MACTSP_MOI;
    UPDATE b SET b.SLTON=b.SLTON-n.SOLUONG
    FROM dbo.CHI_TIET_SAN_PHAM b JOIN @NhuCau n ON n.MACTSP=b.MACTSP
    WHERE b.SLTON>=n.SOLUONG;
    IF @@ROWCOUNT<>(SELECT COUNT(*) FROM @NhuCau)
        THROW 51516,N'Tồn không đủ cho hàng thay thế.',1;

    ;WITH HangTra AS (
        SELECT MACTSP_CU,SUM(CONVERT(bigint,SOLUONG)) AS SOLUONG FROM @Dong GROUP BY MACTSP_CU
    )
    UPDATE b SET b.SLTON=b.SLTON+t.SOLUONG
    FROM dbo.CHI_TIET_SAN_PHAM b JOIN HangTra t ON t.MACTSP_CU=b.MACTSP;
END;
GO

CREATE OR ALTER PROCEDURE dbo.SP_DOI_HANG
    @MANV nvarchar(10),@MACA nvarchar(10),@MAHD nvarchar(10),
    @LYDODOI nvarchar(400),@ChiTietJson nvarchar(max),
    @PTTT nvarchar(20)=NULL,@DaKiemTra bit=0,@MaChungTuOnline nvarchar(10)=NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    IF @DaKiemTra<>1 OR @DaKiemTra IS NULL
        THROW 51301,N'Cần kiểm tra hàng cũ đạt điều kiện bán lại trước khi đổi.',1;
    IF COALESCE(ISJSON(@ChiTietJson),0)<>1
        THROW 51302,N'Chi tiết đổi hàng không hợp lệ.',1;
    IF NULLIF(TRIM(@LYDODOI),N'') IS NULL
        THROW 51303,N'Cần ghi lý do đổi hàng.',1;

    DECLARE @I TABLE(MACTHD_CU nvarchar(10),MACTSP_MOI nvarchar(10),SLDOI int);
    INSERT @I
    SELECT MACTHD_CU,MACTSP_MOI,SLDOI
    FROM OPENJSON(@ChiTietJson) WITH (MACTHD_CU nvarchar(10) '$.macthd_cu',
                                     MACTSP_MOI nvarchar(10) '$.mactsp_moi',SLDOI int '$.sldoi');
    IF NOT EXISTS(SELECT 1 FROM @I) OR EXISTS(
        SELECT 1 FROM @I WHERE MACTHD_CU IS NULL OR MACTSP_MOI IS NULL OR SLDOI IS NULL OR SLDOI<=0)
        THROW 51304,N'Sản phẩm và số lượng đổi không hợp lệ.',1;
    IF @MaChungTuOnline IS NULL AND EXISTS(SELECT 1 FROM @I GROUP BY MACTHD_CU HAVING COUNT(*)>1)
        THROW 51305,N'Mỗi dòng hóa đơn chỉ đổi một loại hàng mới trong một phiếu.',1;

    BEGIN TRY
        BEGIN TRANSACTION;
        DECLARE @Luc datetime2(0)=SYSDATETIME();
        IF NOT EXISTS(
           SELECT 1 FROM dbo.NHAN_VIEN nv WITH (HOLDLOCK)
           WHERE nv.MANV=@MANV AND ((nv.VAITRO=N'QUAN_LY' AND @MACA IS NULL) OR EXISTS(
               SELECT 1 FROM dbo.CA_LAM_VIEC c WITH (UPDLOCK,HOLDLOCK)
               WHERE c.MACA=@MACA AND c.GIOCHOT IS NULL AND c.NGAYLAM=CONVERT(date,@Luc)
                 AND (nv.VAITRO=N'QUAN_LY' OR EXISTS(
                     SELECT 1 FROM dbo.LAM_CA l WHERE l.MANV=@MANV AND l.MACA=@MACA))
           ))
        ) THROW 51306,N'Nhân viên không được phân công ca đang mở.',1;

        IF NOT EXISTS(SELECT 1 FROM dbo.HOA_DON WITH (UPDLOCK,HOLDLOCK) WHERE MAHD=@MAHD)
            THROW 51307,N'Không tìm thấy hóa đơn gốc.',1;

        DECLARE @MAPDH nvarchar(10)=@MaChungTuOnline;
        IF @MAPDH IS NULL
            SET @MAPDH=CONCAT(N'DH',RIGHT('0000000'+CONVERT(varchar(7),NEXT VALUE FOR dbo.SEQ_ATINO_MA),7));

        INSERT dbo.PHIEU_DOI_HANG(MAPDH,MAHD,MANV,MACA,THOIGIANDOI,LYDODOI,PTTT,TRANGTHAI)
        VALUES(@MAPDH,@MAHD,@MANV,@MACA,@Luc,@LYDODOI,@PTTT,N'CHO');

        INSERT dbo.CHI_TIET_DOI_HANG(MACTDH,MAPDH,MACTHD_CU,MACTSP_MOI,SLDOI,DONGIAGIAOMOI)
        SELECT CONCAT(N'CTD',RIGHT('0000000'+CONVERT(varchar(7),NEXT VALUE FOR dbo.SEQ_ATINO_MA),7)),
               @MAPDH,i.MACTHD_CU,i.MACTSP_MOI,i.SLDOI,
               CASE WHEN cu.MASP=b.MASP THEN cu.DONGIATHUCTRA ELSE sp.GIABAN END
        FROM @I i JOIN dbo.VW_NHAN_VIEN cu ON cu.MACTHD=i.MACTHD_CU
        JOIN dbo.CHI_TIET_SAN_PHAM b ON b.MACTSP=i.MACTSP_MOI
        JOIN dbo.SAN_PHAM sp WITH (HOLDLOCK) ON sp.MASP=b.MASP;
        IF @@ROWCOUNT<>(SELECT COUNT(*) FROM @I)
            THROW 51304,N'Sản phẩm và số lượng đổi không hợp lệ.',1;

        UPDATE dbo.PHIEU_DOI_HANG SET TRANGTHAI=N'HOAN_TAT' WHERE MAPDH=@MAPDH;

        DECLARE @TongBu decimal(38,0);
        SELECT @TongBu=TONGTIEN FROM dbo.VW_QUAN_LY WHERE LOAIGIAODICH=N'DOI' AND MAPDH=@MAPDH;
        COMMIT TRANSACTION;
        SELECT @MAPDH AS MaChungTu,@TongBu AS TongTienBu;
    END TRY
    BEGIN CATCH
        IF XACT_STATE()<>0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO

CREATE OR ALTER TRIGGER dbo.TRG_CAP_NHAT_TON_KHI_BAN
ON dbo.HOA_DON AFTER INSERT,UPDATE,DELETE AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS(
        SELECT 1 FROM deleted d LEFT JOIN inserted i ON i.MAHD=d.MAHD
        WHERE d.TRANGTHAI=N'HUY' AND (i.MAHD IS NULL OR i.TRANGTHAI<>N'HUY')
    ) THROW 52122,N'Hóa đơn đã hủy được giữ lại trong lịch sử.',1;

    IF EXISTS(
        SELECT 1 FROM inserted i LEFT JOIN deleted d ON d.MAHD=i.MAHD
        JOIN dbo.NHAN_VIEN nv WITH (HOLDLOCK) ON nv.MANV=i.MANV
        JOIN dbo.CA_LAM_VIEC c WITH (HOLDLOCK) ON c.MACA=i.MACA
        WHERE (d.MAHD IS NULL OR d.TRANGTHAI<>N'HOAN_TAT' OR i.MANV<>d.MANV OR i.MACA<>d.MACA)
          AND (c.GIOCHOT IS NOT NULL OR c.NGAYLAM<>CONVERT(date,i.THOIGIANLAP)
            OR (nv.VAITRO<>N'QUAN_LY' AND NOT EXISTS(
              SELECT 1 FROM dbo.LAM_CA l WHERE l.MANV=i.MANV AND l.MACA=i.MACA)))
    ) THROW 52110,N'Giao dịch cần ca mở; nhân viên cần được phân ca.',1;

    IF EXISTS(SELECT 1 FROM deleted WHERE TRANGTHAI=N'HOAN_TAT')
    BEGIN
        DECLARE @NhatKy bigint=TRY_CONVERT(bigint,SESSION_CONTEXT(N'ATINO_NHAT_KY_HOA_DON'));
        DECLARE @HoaDonNhatKy nvarchar(10),@ThaoTac varchar(10);
        IF @NhatKy IS NOT NULL
            SELECT @HoaDonNhatKy=n.MAHD,@ThaoTac=n.THAOTAC
            FROM dbo.NHAT_KY_HOA_DON n WITH (UPDLOCK,HOLDLOCK)
            JOIN dbo.NHAN_VIEN nv ON nv.MANV=n.MANV AND nv.VAITRO=N'QUAN_LY'
            WHERE n.MANHATKY=@NhatKy AND n.DAAPDUNG=0;

        IF UPDATE(TRANGTHAI) AND EXISTS(
            SELECT 1 FROM inserted i JOIN deleted d ON d.MAHD=i.MAHD
            WHERE d.TRANGTHAI=N'HOAN_TAT' AND i.TRANGTHAI=N'HUY'
        )
        BEGIN
            IF @HoaDonNhatKy IS NULL OR @ThaoTac<>'void'
               OR (SELECT COUNT(*) FROM inserted)<>1 OR (SELECT COUNT(*) FROM deleted)<>1
               OR NOT EXISTS(SELECT 1 FROM inserted WHERE MAHD=@HoaDonNhatKy AND TRANGTHAI=N'HUY')
               OR UPDATE(MAHD) OR UPDATE(MANV) OR UPDATE(MACA) OR UPDATE(THOIGIANLAP)
               OR UPDATE(PTTT) OR UPDATE(TIENKHACHDUA) OR UPDATE(DIEUCHINHTIENMAT) OR UPDATE(MAKH)
                THROW 52120,N'Hủy hóa đơn cần quản lý và lý do trong lịch sử.',1;
            IF EXISTS(SELECT 1 FROM dbo.PHIEU_DOI_HANG WITH (UPDLOCK,HOLDLOCK) WHERE MAHD=@HoaDonNhatKy)
                THROW 52121,N'Hóa đơn đã có phiếu đổi trả nên không thể hủy.',1;

            ;WITH HangHoan AS (
                SELECT MACTSP,SUM(CONVERT(bigint,SOLUONG)) AS SL
                FROM dbo.CHI_TIET_HOA_DON WHERE MAHD=@HoaDonNhatKy GROUP BY MACTSP
            )
            UPDATE v SET v.SLTON=v.SLTON+h.SL
            FROM dbo.CHI_TIET_SAN_PHAM v JOIN HangHoan h ON h.MACTSP=v.MACTSP;
            UPDATE dbo.NHAT_KY_HOA_DON SET DAAPDUNG=1 WHERE MANHATKY=@NhatKy;
            RETURN;
        END;

        IF UPDATE(MAKH) AND @NhatKy IS NULL AND NOT(UPDATE(MAHD) OR UPDATE(MANV) OR UPDATE(MACA)
            OR UPDATE(THOIGIANLAP) OR UPDATE(PTTT) OR UPDATE(TIENKHACHDUA)
            OR UPDATE(DIEUCHINHTIENMAT) OR UPDATE(TRANGTHAI))
            AND NOT EXISTS(SELECT 1 FROM deleted d WHERE NOT EXISTS(SELECT 1 FROM inserted i WHERE i.MAHD=d.MAHD))
            RETURN;

        IF (UPDATE(PTTT) OR UPDATE(TIENKHACHDUA))
           AND NOT(UPDATE(MAHD) OR UPDATE(MANV) OR UPDATE(MACA) OR UPDATE(THOIGIANLAP) OR UPDATE(TRANGTHAI))
           AND NOT EXISTS(
               SELECT 1 FROM deleted d
               LEFT JOIN dbo.CA_LAM_VIEC c WITH (HOLDLOCK) ON c.MACA=d.MACA
               LEFT JOIN dbo.VW_QUAN_LY v ON v.MAHD=d.MAHD AND v.LOAIGIAODICH=N'BAN'
               LEFT JOIN inserted i ON i.MAHD=d.MAHD
               WHERE d.TRANGTHAI<>N'HOAN_TAT' OR i.MAHD IS NULL
                  OR (c.GIOCHOT IS NULL AND @NhatKy IS NOT NULL)
                  OR (c.GIOCHOT IS NOT NULL AND (@HoaDonNhatKy IS NULL OR @ThaoTac<>'correct'
                        OR @HoaDonNhatKy<>d.MAHD))
                  OR (d.DIEUCHINHTIENMAT IS NOT NULL AND i.DIEUCHINHTIENMAT IS NULL)
                  OR (i.DIEUCHINHTIENMAT IS NOT NULL AND i.PTTT=N'TIEN_MAT' AND v.TONGTIEN%1000<>0)
                  OR v.SLBAN=0 OR (i.PTTT=N'TIEN_MAT' AND i.TIENKHACHDUA<v.TONGTIEN)
           )
        BEGIN
            IF @NhatKy IS NOT NULL
                UPDATE dbo.NHAT_KY_HOA_DON SET DAAPDUNG=1 WHERE MANHATKY=@NhatKy;
            RETURN;
        END;
        THROW 51501,N'Điều chỉnh hóa đơn đã chốt cần quản lý, lịch sử và số tiền hợp lệ.',1;
    END;

    IF NOT EXISTS(SELECT 1 FROM inserted WHERE TRANGTHAI=N'HOAN_TAT') RETURN;

    IF EXISTS(
        SELECT 1 FROM inserted i JOIN dbo.VW_QUAN_LY v ON v.MAHD=i.MAHD AND v.LOAIGIAODICH=N'BAN'
        WHERE i.TRANGTHAI=N'HOAN_TAT' AND i.PTTT=N'TIEN_MAT' AND i.DIEUCHINHTIENMAT IS NOT NULL
          AND (v.TONGTIEN%1000<>0 OR i.TIENKHACHDUA<v.TONGTIEN)
    ) THROW 51505,N'Số tiền mặt sau làm tròn không hợp lệ.',1;

    IF EXISTS(
        SELECT 1 FROM inserted i WHERE i.TRANGTHAI=N'HOAN_TAT' AND NOT EXISTS(
            SELECT 1 FROM dbo.CHI_TIET_HOA_DON d WHERE d.MAHD=i.MAHD
        )
    ) THROW 51502,N'Hóa đơn hoàn tất phải có chi tiết.',1;

    IF EXISTS(
        SELECT 1 FROM inserted i JOIN dbo.CHI_TIET_HOA_DON d ON d.MAHD=i.MAHD
        JOIN dbo.CHI_TIET_SAN_PHAM b ON b.MACTSP=d.MACTSP
        LEFT JOIN dbo.KHUYEN_MAI k WITH (HOLDLOCK) ON k.MAKM=d.MAKM
        LEFT JOIN dbo.CHI_TIET_KHUYEN_MAI p WITH (HOLDLOCK) ON p.MAKM=d.MAKM AND p.MASP=b.MASP
        WHERE i.TRANGTHAI=N'HOAN_TAT' AND d.MAKM IS NOT NULL
          AND (p.MAKM IS NULL OR CONVERT(date,i.THOIGIANLAP) NOT BETWEEN k.NGAYBD AND k.NGAYKT)
    ) THROW 51503,N'Khuyến mãi sai mẫu hoặc ngoài thời hạn.',1;

    DECLARE @NhuCau TABLE(MACTSP nvarchar(10) PRIMARY KEY,SOLUONG bigint NOT NULL);
    INSERT @NhuCau
    SELECT d.MACTSP,SUM(CONVERT(bigint,d.SOLUONG))
    FROM inserted i JOIN dbo.CHI_TIET_HOA_DON d ON d.MAHD=i.MAHD
    WHERE i.TRANGTHAI=N'HOAN_TAT' GROUP BY d.MACTSP;

    UPDATE b SET b.SLTON=b.SLTON-n.SOLUONG
    FROM dbo.CHI_TIET_SAN_PHAM b JOIN @NhuCau n ON n.MACTSP=b.MACTSP
    WHERE b.SLTON>=n.SOLUONG;
    IF @@ROWCOUNT<>(SELECT COUNT(*) FROM @NhuCau)
        THROW 51504,N'Tồn không đủ để hoàn tất hóa đơn.',1;
END;
GO

IF COL_LENGTH(N'dbo.HOA_DON',N'NHATKYDIEUCHINH') IS NOT NULL
BEGIN
    IF OBJECT_ID(N'dbo.CK_HD_NHATKYDIEUCHINH',N'C') IS NOT NULL
        ALTER TABLE dbo.HOA_DON DROP CONSTRAINT CK_HD_NHATKYDIEUCHINH;
    ALTER TABLE dbo.HOA_DON DROP COLUMN NHATKYDIEUCHINH;
END;

IF EXISTS(
    SELECT MAPDH,TONGTIEN FROM #TienDoiTruoc
    EXCEPT SELECT MAPDH,TONGTIEN FROM dbo.VW_QUAN_LY WHERE LOAIGIAODICH=N'DOI'
) OR EXISTS(
    SELECT MAPDH,TONGTIEN FROM dbo.VW_QUAN_LY WHERE LOAIGIAODICH=N'DOI'
    EXCEPT SELECT MAPDH,TONGTIEN FROM #TienDoiTruoc
) THROW 52205,N'Tiền chênh lệch phiếu đổi cũ sau chuyển đổi không khớp.',1;

DROP TABLE #TienDoiTruoc;
COMMIT TRANSACTION;
