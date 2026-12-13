SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
SET LOCK_TIMEOUT 10000;

BEGIN TRY
BEGIN TRANSACTION;

EXEC(N'CREATE OR ALTER PROCEDURE dbo.SP_ATINO_CAP_KHOANG_MA
 @Prefix varchar(3), @Quantity int, @First int OUTPUT
AS
BEGIN
 SET NOCOUNT ON;
 IF @Quantity IS NULL OR @Quantity NOT BETWEEN 1 AND 999
   THROW 52498,N''So luong ma can cap khong hop le.'',1;
 DECLARE @Result table(FirstCode int);
 UPDATE dbo.ATINO_SO_MA SET SO_CUOI=SO_CUOI+@Quantity
 OUTPUT deleted.SO_CUOI+1 INTO @Result
 WHERE TIEN_TO=@Prefix AND DO_RONG=3 AND SO_CUOI<=999-@Quantity;
 SELECT @First=FirstCode FROM @Result;
 IF @First IS NULL THROW 52499,N''Da cap het ma cua nhom nay (toi da 999).'',1;
END;');

DECLARE @Families table(Prefix varchar(3), TableName sysname, CodeColumn sysname, SortColumn sysname NULL, RenameOld bit);
INSERT @Families VALUES
('PN','PHIEU_NHAP','MAPN','NGAYTAO',1),('PX','PHIEU_XUAT','MAPX','NGAYTAO',1),
('HD','HOA_DON','MAHD','SOHOADON',1),('PDH','PHIEU_DOI_HANG','MAPDH','SOPHIEUDOI',1),
('BT','CHI_TIET_SAN_PHAM','MACTSP',NULL,0),('CTH','CHI_TIET_HOA_DON','MACTHD',NULL,0),
('CTD','CHI_TIET_DOI_HANG','MACTDH',NULL,0);
CREATE TABLE #DocCodes(Prefix varchar(3), OldCode nvarchar(10), NewCode nvarchar(10), PRIMARY KEY(Prefix,OldCode), UNIQUE(Prefix,NewCode));
DECLARE @P varchar(3), @T sysname, @C sysname, @S sysname, @Rename bit, @Sql nvarchar(max), @Max int, @Count int;
DECLARE code_groups CURSOR LOCAL FAST_FORWARD FOR SELECT Prefix,TableName,CodeColumn,SortColumn,RenameOld FROM @Families;
OPEN code_groups;
FETCH NEXT FROM code_groups INTO @P,@T,@C,@S,@Rename;
WHILE @@FETCH_STATUS=0
BEGIN
 SET @Sql=N'SELECT @M=COALESCE(MAX(CASE WHEN '+QUOTENAME(@C)+N' LIKE @Pattern THEN TRY_CONVERT(int,RIGHT('+QUOTENAME(@C)+N',3)) END),0),
 @K=COUNT(CASE WHEN '+QUOTENAME(@C)+N' NOT LIKE @Pattern THEN 1 END) FROM dbo.'+QUOTENAME(@T)+N';';
 DECLARE @Pattern varchar(20)=@P+'[0-9][0-9][0-9]';
 EXEC sys.sp_executesql @Sql,N'@Pattern varchar(20),@M int OUTPUT,@K int OUTPUT',@Pattern,@Max OUTPUT,@Count OUTPUT;
 IF @Rename=1 AND @Count>0
 BEGIN
  IF @Max+@Count>999 THROW 52497,N'Khong du ma de chuan hoa phieu cu.',1;
  SET @Sql=N'INSERT #DocCodes SELECT @Prefix,'+QUOTENAME(@C)+N',@Prefix+RIGHT(''000''+CONVERT(varchar(10),@M+ROW_NUMBER() OVER(ORDER BY '+QUOTENAME(@S)+N','+QUOTENAME(@C)+N')),3) FROM dbo.'+QUOTENAME(@T)+N' WHERE '+QUOTENAME(@C)+N' NOT LIKE @Pattern;';
  EXEC sys.sp_executesql @Sql,N'@Prefix varchar(3),@Pattern varchar(20),@M int',@P,@Pattern,@Max;
  SET @Max=@Max+@Count;
 END;
 IF EXISTS(SELECT 1 FROM dbo.ATINO_SO_MA WHERE TIEN_TO=@P)
  UPDATE dbo.ATINO_SO_MA SET SO_CUOI=CASE WHEN DO_RONG=3 AND SO_CUOI>@Max THEN SO_CUOI ELSE @Max END,DO_RONG=3 WHERE TIEN_TO=@P;
 ELSE
  INSERT dbo.ATINO_SO_MA(TIEN_TO,DO_RONG,SO_CUOI) VALUES(@P,3,@Max);
 FETCH NEXT FROM code_groups INTO @P,@T,@C,@S,@Rename;
END;
CLOSE code_groups;
DEALLOCATE code_groups;
DELETE dbo.ATINO_SO_MA WHERE TIEN_TO='DH';

IF EXISTS(SELECT 1 FROM #DocCodes)
BEGIN
 SELECT DISTINCT f.object_id,f.parent_object_id,f.name INTO #Keys
 FROM sys.foreign_keys f JOIN @Families x ON f.referenced_object_id=OBJECT_ID(N'dbo.'+x.TableName) WHERE x.RenameOld=1;
 IF EXISTS(SELECT 1 FROM #Keys k JOIN sys.foreign_keys f ON f.object_id=k.object_id WHERE f.is_disabled=1 OR f.is_not_trusted=1)
  THROW 52496,N'Khoa ngoai cua phieu can duoc kiem tra truoc khi doi ma.',1;
 SELECT x.Prefix,OBJECT_ID(N'dbo.'+x.TableName) AS TableId,x.CodeColumn INTO #Refs 
 FROM @Families x WHERE x.RenameOld=1
 UNION
 SELECT x.Prefix,c.parent_object_id,COL_NAME(c.parent_object_id,c.parent_column_id)
 FROM sys.foreign_key_columns c JOIN @Families x ON c.referenced_object_id=OBJECT_ID(N'dbo.'+x.TableName)
 AND COL_NAME(c.referenced_object_id,c.referenced_column_id)=x.CodeColumn WHERE x.RenameOld=1;
 SELECT parent_id,name INTO #Triggers FROM sys.triggers WHERE is_disabled=0 AND parent_id IN(SELECT TableId FROM #Refs);
 SELECT @Sql=STRING_AGG(CONVERT(nvarchar(max),N'ALTER TABLE '+QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id))+N'.'+QUOTENAME(OBJECT_NAME(parent_object_id))+N' NOCHECK CONSTRAINT '+QUOTENAME(name)+N';'),N' ') FROM #Keys;
 EXEC sys.sp_executesql @Sql;
 SELECT @Sql=STRING_AGG(CONVERT(nvarchar(max),N'DISABLE TRIGGER '+QUOTENAME(name)+N' ON '+QUOTENAME(OBJECT_SCHEMA_NAME(parent_id))+N'.'+QUOTENAME(OBJECT_NAME(parent_id))+N';'),N' ') FROM #Triggers;
 EXEC sys.sp_executesql @Sql;
 SELECT @Sql=STRING_AGG(CONVERT(nvarchar(max),N'UPDATE t SET '+QUOTENAME(CodeColumn)+N'=c.NewCode FROM '+QUOTENAME(OBJECT_SCHEMA_NAME(TableId))+N'.'+QUOTENAME(OBJECT_NAME(TableId))+N' t JOIN #DocCodes c ON c.Prefix='''+Prefix+N''' AND c.OldCode=t.'+QUOTENAME(CodeColumn)+N';'),N' ') FROM #Refs;
 EXEC sys.sp_executesql @Sql;
 SELECT @Sql=STRING_AGG(CONVERT(nvarchar(max),N'ALTER TABLE '+QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id))+N'.'+QUOTENAME(OBJECT_NAME(parent_object_id))+N' WITH CHECK CHECK CONSTRAINT '+QUOTENAME(name)+N';'),N' ') FROM #Keys;
 EXEC sys.sp_executesql @Sql;
 SELECT @Sql=STRING_AGG(CONVERT(nvarchar(max),N'ENABLE TRIGGER '+QUOTENAME(name)+N' ON '+QUOTENAME(OBJECT_SCHEMA_NAME(parent_id))+N'.'+QUOTENAME(OBJECT_NAME(parent_id))+N';'),N' ') FROM #Triggers;
 EXEC sys.sp_executesql @Sql;

 INSERT dbo.ATINO_MA_CU(NHOM,MA_CU,MA_MOI) SELECT Prefix,OldCode,NewCode FROM #DocCodes;
 UPDATE a SET THAMCHIEU=c.NewCode FROM atino_audit.NHAT_KY_THAO_TAC a
 JOIN #DocCodes c ON c.Prefix='PDH' JOIN dbo.PHIEU_DOI_HANG e ON e.MAPDH=c.NewCode
 WHERE a.THAOTAC='exchange_correct' AND a.THAMCHIEU IN(c.OldCode,CONCAT(N'PDH',FORMAT(e.SOPHIEUDOI,'00000','en-US')));
 UPDATE a SET THAMCHIEU=c.NewCode FROM atino_audit.NHAT_KY_THAO_TAC a
 JOIN #DocCodes c ON c.Prefix='HD' JOIN dbo.HOA_DON h ON h.MAHD=c.NewCode
 WHERE a.THAOTAC IN('invoice_correct','invoice_void','invoice_customer')
   AND a.THAMCHIEU IN(c.OldCode,CONVERT(nvarchar(40),h.SOHOADON));
END;

IF OBJECT_ID(N'dbo.CK_ATINO_PN_MA3',N'C') IS NULL
 ALTER TABLE dbo.PHIEU_NHAP WITH CHECK ADD CONSTRAINT CK_ATINO_PN_MA3
 CHECK(MAPN COLLATE Latin1_General_100_BIN2 LIKE N'PN[0-9][0-9][0-9]' AND MAPN<>N'PN000');
IF OBJECT_ID(N'dbo.CK_ATINO_PX_MA3',N'C') IS NULL
 ALTER TABLE dbo.PHIEU_XUAT WITH CHECK ADD CONSTRAINT CK_ATINO_PX_MA3
 CHECK(MAPX COLLATE Latin1_General_100_BIN2 LIKE N'PX[0-9][0-9][0-9]' AND MAPX<>N'PX000');
IF OBJECT_ID(N'dbo.CK_ATINO_HD_MA3',N'C') IS NULL
 ALTER TABLE dbo.HOA_DON WITH CHECK ADD CONSTRAINT CK_ATINO_HD_MA3
 CHECK(MAHD COLLATE Latin1_General_100_BIN2 LIKE N'HD[0-9][0-9][0-9]' AND MAHD<>N'HD000');
IF OBJECT_ID(N'dbo.CK_ATINO_PDH_MA3',N'C') IS NULL
 ALTER TABLE dbo.PHIEU_DOI_HANG WITH CHECK ADD CONSTRAINT CK_ATINO_PDH_MA3
 CHECK(MAPDH COLLATE Latin1_General_100_BIN2 LIKE N'PDH[0-9][0-9][0-9]' AND MAPDH<>N'PDH000');

DECLARE @Replacements table(ModuleName nvarchar(150), Position int, BeforeText nvarchar(max), AfterText nvarchar(max));
INSERT @Replacements VALUES
(N'dbo.SP_NHAP_HANG',1,N'SET @MAPN=CONCAT(N''PN'',RIGHT(''0000000''+CONVERT(varchar(7),NEXT VALUE FOR dbo.SEQ_ATINO_MA),7));',N'BEGIN
       DECLARE @AtinoCode int;
       EXEC dbo.SP_ATINO_CAP_KHOANG_MA ''PN'',1,@AtinoCode OUTPUT;
       SET @MAPN=N''PN''+RIGHT(''000''+CONVERT(varchar(10),@AtinoCode),3);
   END;'),
(N'dbo.SP_XUAT_HANG',1,N'SET @MAPX=CONCAT(N''PX'',RIGHT(''0000000''+CONVERT(varchar(7),NEXT VALUE FOR dbo.SEQ_ATINO_MA),7));',N'BEGIN
       DECLARE @AtinoCode int;
       EXEC dbo.SP_ATINO_CAP_KHOANG_MA ''PX'',1,@AtinoCode OUTPUT;
       SET @MAPX=N''PX''+RIGHT(''000''+CONVERT(varchar(10),@AtinoCode),3);
   END;'),
(N'dbo.SP_BAN_HANG',1,N'SET @MAHD=CONCAT(N''HD'',RIGHT(''0000000''+CONVERT(varchar(7),NEXT VALUE FOR dbo.SEQ_ATINO_MA),7));',N'BEGIN
       DECLARE @AtinoCode int;
       EXEC dbo.SP_ATINO_CAP_KHOANG_MA ''HD'',1,@AtinoCode OUTPUT;
       SET @MAHD=N''HD''+RIGHT(''000''+CONVERT(varchar(10),@AtinoCode),3);
   END;'),
(N'dbo.SP_BAN_HANG',2,N'INSERT INTO dbo.CHI_TIET_HOA_DON(MACTHD,MAHD,MACTSP,MAKM,SOLUONG,DONGIABANTHUCTE)',N'DECLARE @AtinoFirst int,@AtinoCount int=(SELECT COUNT(*) FROM @I);
   EXEC dbo.SP_ATINO_CAP_KHOANG_MA ''CTH'',@AtinoCount,@AtinoFirst OUTPUT;
   INSERT INTO dbo.CHI_TIET_HOA_DON(MACTHD,MAHD,MACTSP,MAKM,SOLUONG,DONGIABANTHUCTE)'),
(N'dbo.SP_BAN_HANG',3,N'CONCAT(N''CTH'',RIGHT(''0000000''+CONVERT(varchar(7),NEXT VALUE FOR dbo.SEQ_ATINO_MA),7))',N'N''CTH''+RIGHT(''000''+CONVERT(varchar(10),@AtinoFirst+ROW_NUMBER() OVER(ORDER BY i.MACTSP)-1),3)'),
(N'dbo.SP_DOI_HANG',1,N'SET @MAPDH=CONCAT(N''DH'',RIGHT(''0000000''+CONVERT(varchar(7),NEXT VALUE FOR dbo.SEQ_ATINO_MA),7));',N'BEGIN
             DECLARE @AtinoCode int;
             EXEC dbo.SP_ATINO_CAP_KHOANG_MA ''PDH'',1,@AtinoCode OUTPUT;
             SET @MAPDH=N''PDH''+RIGHT(''000''+CONVERT(varchar(10),@AtinoCode),3);
         END;'),
(N'dbo.SP_DOI_HANG',2,N'INSERT dbo.CHI_TIET_DOI_HANG(MACTDH,MAPDH,MACTHD_CU,MACTSP_MOI,SLDOI,DONGIAGIAOMOI)',N'DECLARE @AtinoFirst int,@AtinoCount int=(SELECT COUNT(*) FROM @I);
         EXEC dbo.SP_ATINO_CAP_KHOANG_MA ''CTD'',@AtinoCount,@AtinoFirst OUTPUT;
         INSERT dbo.CHI_TIET_DOI_HANG(MACTDH,MAPDH,MACTHD_CU,MACTSP_MOI,SLDOI,DONGIAGIAOMOI)'),
(N'dbo.SP_DOI_HANG',3,N'CONCAT(N''CTD'',RIGHT(''0000000''+CONVERT(varchar(7),NEXT VALUE FOR dbo.SEQ_ATINO_MA),7))',N'N''CTD''+RIGHT(''000''+CONVERT(varchar(10),@AtinoFirst+ROW_NUMBER() OVER(ORDER BY i.MACTHD_CU,i.MACTSP_MOI)-1),3)'),
(N'dbo.SP_DIEU_CHINH_PHIEU_DOI',1,N'CONCAT(N''PDH'',FORMAT(SOPHIEUDOI,''00000'',''en-US''))',N'MAPDH'),
(N'dbo.SP_DIEU_CHINH_PHIEU_DOI',2,N'INSERT dbo.CHI_TIET_DOI_HANG(MACTDH,MAPDH,MACTHD_CU,MACTSP_MOI,SLDOI,DONGIAGIAOMOI)',N'DECLARE @AtinoFirst int,@AtinoCount int=(SELECT COUNT(*) FROM @New);
         EXEC dbo.SP_ATINO_CAP_KHOANG_MA ''CTD'',@AtinoCount,@AtinoFirst OUTPUT;
         INSERT dbo.CHI_TIET_DOI_HANG(MACTDH,MAPDH,MACTHD_CU,MACTSP_MOI,SLDOI,DONGIAGIAOMOI)'),
(N'dbo.SP_DIEU_CHINH_PHIEU_DOI',3,N'CONCAT(N''CTD'',RIGHT(''0000000''+CONVERT(varchar(7),NEXT VALUE FOR dbo.SEQ_ATINO_MA),7))',N'N''CTD''+RIGHT(''000''+CONVERT(varchar(10),@AtinoFirst+ROW_NUMBER() OVER(ORDER BY MACTHD,MACTSP)-1),3)'),
(N'dbo.TRG_BAO_VE_CHI_TIET_DOI',1,N'CONCAT(N''PDH'',FORMAT(p.SOPHIEUDOI,''00000'',''en-US''))',N'p.MAPDH'),
(N'dbo.TRG_KIEM_TRA_DOI_HANG',1,N'CONCAT(N''PDH'',FORMAT(i.SOPHIEUDOI,''00000'',''en-US''))',N'i.MAPDH'),
(N'atino_audit.VW_NHAT_KY_THAO_TAC',1,N'CONCAT(N''PDH'', FORMAT(p.SOPHIEUDOI, ''00000'', ''en-US''))',N'p.MAPDH'),
(N'atino_audit.VW_NHAT_KY_THAO_TAC',2,N'CONVERT(nvarchar(40),h.SOHOADON)',N'h.MAHD');
DECLARE @Mod nvarchar(150), @Old nvarchar(max), @New nvarchar(max), @Def nvarchar(max), @Trim int;
DECLARE modules CURSOR LOCAL FAST_FORWARD FOR SELECT DISTINCT ModuleName FROM @Replacements;
OPEN modules;
FETCH NEXT FROM modules INTO @Mod;
WHILE @@FETCH_STATUS=0
BEGIN
 SET @Def=OBJECT_DEFINITION(OBJECT_ID(@Mod));
 IF @Def IS NULL THROW 52495,N'Thieu thu tuc hoac trigger cua ATINO.',1;
 DECLARE substitutions CURSOR LOCAL FAST_FORWARD FOR SELECT BeforeText,AfterText FROM @Replacements WHERE ModuleName=@Mod ORDER BY Position;
 OPEN substitutions;
 FETCH NEXT FROM substitutions INTO @Old,@New;
 WHILE @@FETCH_STATUS=0
 BEGIN
  IF CHARINDEX(@Old,@Def)>0
  BEGIN
   IF CHARINDEX(@Old,@New)=0 OR CHARINDEX(@New,@Def)=0 SET @Def=REPLACE(@Def,@Old,@New);
  END
  ELSE IF CHARINDEX(@New,@Def)=0
  BEGIN
   DECLARE @Mismatch nvarchar(2048)=N'Khong khop dinh nghia SQL: '+@Mod+N' / '+LEFT(@Old,120);
   THROW 52494,@Mismatch,1;
  END;
  FETCH NEXT FROM substitutions INTO @Old,@New;
 END;
 CLOSE substitutions;
 DEALLOCATE substitutions;
 SET @Trim=PATINDEX(N'%[^ '+NCHAR(9)+NCHAR(13)+NCHAR(10)+N']%',@Def);
 SET @Def=SUBSTRING(@Def,@Trim,LEN(@Def));
 IF UPPER(LEFT(@Def,15))<>N'CREATE OR ALTER' AND UPPER(LEFT(@Def,6))=N'CREATE'
  SET @Def=STUFF(@Def,1,6,N'ALTER');
 EXEC sys.sp_executesql @Def;
 FETCH NEXT FROM modules INTO @Mod;
END;
CLOSE modules;
DEALLOCATE modules;

COMMIT;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
