SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF COL_LENGTH(N'atino_audit.NHAT_KY_THAO_TAC', N'TRUOC_JSON') IS NULL
    ALTER TABLE atino_audit.NHAT_KY_THAO_TAC ADD TRUOC_JSON nvarchar(max) NULL, SAU_JSON nvarchar(max) NULL;

DECLARE @trigger nvarchar(max)=OBJECT_DEFINITION(OBJECT_ID(N'dbo.TRG_KIEM_TRA_DOI_HANG'));
IF @trigger IS NULL THROW 52300,N'Không tìm thấy trigger phiếu đổi đang hoạt động.',1;
IF CHARINDEX(N'ATINO_EXCHANGE_ADJUST',@trigger)=0
BEGIN
    DECLARE @guard int=CHARINDEX(N'IF EXISTS(SELECT 1 FROM deleted WHERE TRANGTHAI=N''HOAN_TAT'')',@trigger);
    IF @guard=0 THROW 52300,N'Phiên bản trigger phiếu đổi chưa khớp để cập nhật.',1;
    SET @trigger=STUFF(@trigger,@guard,0,N'
    IF UPDATE(PTTT) AND NOT (UPDATE(MAPDH) OR UPDATE(MAHD) OR UPDATE(MANV) OR UPDATE(MACA)
        OR UPDATE(THOIGIANDOI) OR UPDATE(LYDODOI) OR UPDATE(TRANGTHAI) OR UPDATE(SOPHIEUDOI)
        OR UPDATE(KHOAYEUCAU) OR UPDATE(BAMYEUCAU))
        AND (SELECT COUNT(*) FROM inserted)=1 AND (SELECT COUNT(*) FROM deleted)=1
        AND EXISTS (
            SELECT 1 FROM inserted i JOIN deleted d ON d.MAPDH=i.MAPDH
            JOIN atino_audit.NHAT_KY_THAO_TAC a
                ON a.THAMCHIEU=CONCAT(N''PDH'',FORMAT(i.SOPHIEUDOI,''00000'',''en-US''))
            JOIN dbo.NHAN_VIEN n ON n.MANV=a.MANV AND n.VAITRO=N''QUAN_LY'' AND n.HOATDONG=1
            WHERE i.TRANGTHAI=N''HOAN_TAT'' AND d.TRANGTHAI=N''HOAN_TAT''
              AND a.THAOTAC=''exchange_correct''
              AND a.ID=TRY_CONVERT(bigint, SESSION_CONTEXT(N''ATINO_EXCHANGE_ADJUST''))
        ) RETURN;

    ');
    SET @trigger=N'CREATE OR ALTER '+SUBSTRING(@trigger,CHARINDEX(N'TRIGGER',UPPER(@trigger)),LEN(@trigger));
    EXEC sys.sp_executesql @trigger;
END;
GO
CREATE OR ALTER TRIGGER dbo.TRG_BAO_VE_CHI_TIET_DOI
ON dbo.CHI_TIET_DOI_HANG AFTER INSERT,UPDATE,DELETE AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS(
        SELECT 1 FROM (SELECT MAPDH FROM inserted UNION SELECT MAPDH FROM deleted) x
        JOIN dbo.PHIEU_DOI_HANG p ON p.MAPDH=x.MAPDH AND p.TRANGTHAI=N'HOAN_TAT'
        WHERE NOT EXISTS(
            SELECT 1 FROM atino_audit.NHAT_KY_THAO_TAC a
            JOIN dbo.NHAN_VIEN n ON n.MANV=a.MANV AND n.VAITRO=N'QUAN_LY' AND n.HOATDONG=1
            WHERE a.ID=TRY_CONVERT(bigint,SESSION_CONTEXT(N'ATINO_EXCHANGE_ADJUST'))
              AND a.THAOTAC='exchange_correct'
              AND a.THAMCHIEU=CONCAT(N'PDH',FORMAT(p.SOPHIEUDOI,'00000','en-US'))
        )
    ) THROW 52301,N'Chi tiết phiếu đã hoàn tất chỉ được ghi qua điều chỉnh có nhật kí.',1;
END;
GO
CREATE OR ALTER PROCEDURE dbo.SP_DIEU_CHINH_PHIEU_DOI
    @Mapdh nvarchar(10), @Actor nvarchar(10), @Reason nvarchar(400),
    @Method nvarchar(20), @Lines nvarchar(max), @Expected decimal(38,0),
    @Before nvarchar(max), @After nvarchar(max),
    @ActualCash decimal(18,0)=NULL, @ActualBank decimal(18,0)=NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    IF @@TRANCOUNT=0 THROW 52302,N'Điều chỉnh phiếu đổi cần giao dịch SQL.',1;
    DECLARE @ActorName nvarchar(120);
    SELECT @ActorName=TENNV FROM dbo.NHAN_VIEN WITH (HOLDLOCK)
        WHERE MANV=@Actor AND VAITRO=N'QUAN_LY' AND HOATDONG=1;
    IF @ActorName IS NULL THROW 52303,N'Chỉ quản lý đang hoạt động được điều chỉnh phiếu đổi.',1;
    IF NULLIF(TRIM(@Reason),N'') IS NULL OR ISNULL(ISJSON(@Before),0)<>1
        OR ISNULL(ISJSON(@After),0)<>1 OR ISNULL(ISJSON(@Lines),0)<>1
        THROW 52304,N'Cần lý do và hai trạng thái hợp lệ khi điều chỉnh.',1;

    DECLARE @MaHD nvarchar(10), @Ca nvarchar(10), @Public nvarchar(40), @NgayDoi datetime2(0),
            @OldMethod nvarchar(20), @Closed datetime2(0), @OldTotal decimal(38,0), @Total decimal(38,0);
    SELECT @MaHD=MAHD,@Ca=MACA,@NgayDoi=THOIGIANDOI,@OldMethod=PTTT,
           @Public=CONCAT(N'PDH',FORMAT(SOPHIEUDOI,'00000','en-US'))
    FROM dbo.PHIEU_DOI_HANG WHERE MAPDH=@Mapdh AND TRANGTHAI=N'HOAN_TAT';
    IF @MaHD IS NULL THROW 52305,N'Không tìm thấy phiếu đổi đã hoàn tất.',1;
    IF @Ca IS NOT NULL SELECT @Closed=GIOCHOT FROM dbo.CA_LAM_VIEC WITH (UPDLOCK,HOLDLOCK) WHERE MACA=@Ca;
    IF NOT EXISTS(SELECT 1 FROM dbo.HOA_DON WITH (UPDLOCK,HOLDLOCK)
        WHERE MAHD=@MaHD AND TRANGTHAI=N'HOAN_TAT' AND @NgayDoi BETWEEN THOIGIANLAP AND DATEADD(day,30,THOIGIANLAP))
        THROW 52306,N'Hóa đơn gốc của phiếu đổi không hợp lệ.',1;
    SELECT @MaHD=MAHD FROM dbo.PHIEU_DOI_HANG WITH (UPDLOCK,HOLDLOCK) WHERE MAPDH=@Mapdh;
    SELECT @OldTotal=TONGTIEN FROM dbo.VW_QUAN_LY WHERE LOAIGIAODICH=N'DOI' AND MAPDH=@Mapdh;

    DECLARE @New TABLE(MACTHD nvarchar(10), MACTSP nvarchar(10), Qty int, Price decimal(18,0));
    INSERT @New SELECT MACTHD,MACTSP,Qty,Price FROM OPENJSON(@Lines) WITH (
        MACTHD nvarchar(10) '$.macthd_cu',MACTSP nvarchar(10) '$.mactsp_moi',
        Qty int '$.sldoi',Price decimal(18,0) '$.unitPrice');
    IF NOT EXISTS(SELECT 1 FROM @New) OR EXISTS(
        SELECT 1 FROM @New a
        LEFT JOIN dbo.VW_NHAN_VIEN old ON old.MACTHD=a.MACTHD AND old.MAHD=@MaHD
        LEFT JOIN dbo.CHI_TIET_SAN_PHAM v ON v.MACTSP=a.MACTSP
        LEFT JOIN dbo.SAN_PHAM p WITH (HOLDLOCK) ON p.MASP=v.MASP
        OUTER APPLY (
            SELECT TOP (1) d.DONGIAGIAOMOI FROM dbo.CHI_TIET_DOI_HANG d
            WHERE d.MAPDH=@Mapdh AND d.MACTHD_CU=a.MACTHD AND d.MACTSP_MOI=a.MACTSP ORDER BY d.MACTDH
        ) previous
        WHERE old.MACTHD IS NULL OR p.MASP IS NULL OR a.MACTSP=old.MACTSP
           OR a.Qty IS NULL OR a.Qty<=0 OR a.Price IS NULL OR a.Price<old.DONGIATHUCTRA
           OR a.Price<>COALESCE(previous.DONGIAGIAOMOI,CASE WHEN v.MASP=old.MASP THEN old.DONGIATHUCTRA ELSE p.GIABAN END)
    ) THROW 52307,N'Mặt hàng, số lượng hoặc giá đổi đã thay đổi. Hãy kiểm tra lại phiếu.',1;

    IF EXISTS(
        SELECT 1 FROM (SELECT MACTHD,SUM(CONVERT(bigint,Qty)) AS Qty FROM @New GROUP BY MACTHD) a
        JOIN dbo.CHI_TIET_HOA_DON d ON d.MACTHD=a.MACTHD
        OUTER APPLY (
            SELECT SUM(CONVERT(bigint,x.SLDOI)) AS UsedQty FROM dbo.CHI_TIET_DOI_HANG x
            JOIN dbo.PHIEU_DOI_HANG p ON p.MAPDH=x.MAPDH
            WHERE p.MAHD=@MaHD AND p.MAPDH<>@Mapdh AND p.TRANGTHAI=N'HOAN_TAT' AND x.MACTHD_CU=a.MACTHD
        ) used
        WHERE a.Qty+COALESCE(used.UsedQty,0)>d.SOLUONG
    ) THROW 52308,N'Số lượng điều chỉnh vượt số hàng còn được đổi trên hóa đơn gốc.',1;

    SELECT @Total=SUM(CONVERT(decimal(38,0),a.Qty)*(a.Price-old.DONGIATHUCTRA))
    FROM @New a JOIN dbo.VW_NHAN_VIEN old ON old.MACTHD=a.MACTHD;
    IF @Expected IS NULL OR @Total<>@Expected OR (@Total=0 AND @Method IS NOT NULL)
        OR (@Total>0 AND ISNULL(@Method,N'') NOT IN (N'TIEN_MAT',N'CHUYEN_KHOAN'))
        THROW 52309,N'Tiền bù hoặc phương thức thanh toán đã thay đổi.',1;
    IF @Closed IS NOT NULL AND (@Total<>@OldTotal OR ISNULL(@Method,N'')<>ISNULL(@OldMethod,N''))
        AND (@ActualCash IS NULL OR @ActualBank IS NULL OR @ActualCash<0 OR @ActualBank<0)
        THROW 52310,N'Cần đối soát tiền thực tế của ca đã chốt.',1;

    DECLARE @Stock TABLE(MACTSP nvarchar(10) PRIMARY KEY, Delta bigint NOT NULL);
    INSERT @Stock
    SELECT MACTSP,SUM(Delta) FROM (
        SELECT d.MACTSP_MOI AS MACTSP,CONVERT(bigint,d.SLDOI) AS Delta FROM dbo.CHI_TIET_DOI_HANG d WHERE d.MAPDH=@Mapdh
        UNION ALL
        SELECT old.MACTSP,-CONVERT(bigint,d.SLDOI) FROM dbo.CHI_TIET_DOI_HANG d
            JOIN dbo.CHI_TIET_HOA_DON old ON old.MACTHD=d.MACTHD_CU WHERE d.MAPDH=@Mapdh
        UNION ALL
        SELECT old.MACTSP,CONVERT(bigint,a.Qty) FROM @New a JOIN dbo.CHI_TIET_HOA_DON old ON old.MACTHD=a.MACTHD
        UNION ALL
        SELECT MACTSP,-CONVERT(bigint,Qty) FROM @New
    ) lines GROUP BY MACTSP HAVING SUM(Delta)<>0;

    UPDATE v SET SLTON=v.SLTON+s.Delta
    FROM dbo.CHI_TIET_SAN_PHAM v JOIN @Stock s ON s.MACTSP=v.MACTSP
    WHERE CONVERT(bigint,v.SLTON)+s.Delta>=0;
    IF @@ROWCOUNT<>(SELECT COUNT(*) FROM @Stock)
        THROW 52311,N'Tồn hiện tại không đủ để điều chỉnh các mặt hàng.',1;

    INSERT atino_audit.NHAT_KY_THAO_TAC(MANV,TENNGUOITHUCHIEN,THAOTAC,THAMCHIEU,TRUOC_JSON,SAU_JSON)
    VALUES(@Actor,@ActorName,'exchange_correct',@Public,JSON_MODIFY(@Before,'$.reason',@Reason),@After);
    DECLARE @Audit bigint=CONVERT(bigint,SCOPE_IDENTITY());
    BEGIN TRY
        EXEC sys.sp_set_session_context @key=N'ATINO_EXCHANGE_ADJUST',@value=@Audit;
        DELETE dbo.CHI_TIET_DOI_HANG WHERE MAPDH=@Mapdh;
        INSERT dbo.CHI_TIET_DOI_HANG(MACTDH,MAPDH,MACTHD_CU,MACTSP_MOI,SLDOI,DONGIAGIAOMOI)
        SELECT CONCAT(N'CTD',RIGHT('0000000'+CONVERT(varchar(7),NEXT VALUE FOR dbo.SEQ_ATINO_MA),7)),
               @Mapdh,MACTHD,MACTSP,Qty,Price FROM @New;
        IF ISNULL(@Method,N'')<>ISNULL(@OldMethod,N'')
            UPDATE dbo.PHIEU_DOI_HANG SET PTTT=@Method WHERE MAPDH=@Mapdh;
        EXEC sys.sp_set_session_context @key=N'ATINO_EXCHANGE_ADJUST',@value=NULL;
    END TRY
    BEGIN CATCH
        EXEC sys.sp_set_session_context @key=N'ATINO_EXCHANGE_ADJUST',@value=NULL;
        THROW;
    END CATCH;
    IF @Closed IS NOT NULL AND (@Total<>@OldTotal OR ISNULL(@Method,N'')<>ISNULL(@OldMethod,N''))
        UPDATE dbo.CA_LAM_VIEC SET TIENMATTHUCTE=@ActualCash,TIENCKTHUCTE=@ActualBank WHERE MACA=@Ca;
    SELECT @Public AS Code,@Total AS Total,@Audit AS AuditId;
END;
GO
COMMIT TRANSACTION;
GO
