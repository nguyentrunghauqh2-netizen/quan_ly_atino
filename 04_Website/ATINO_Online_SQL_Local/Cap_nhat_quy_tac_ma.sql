SET NOCOUNT ON;
SET XACT_ABORT ON;
SET LOCK_TIMEOUT 10000;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;

BEGIN TRY
    BEGIN TRANSACTION;

    IF OBJECT_ID(N'dbo.ATINO_MA_CU', N'U') IS NULL
        CREATE TABLE dbo.ATINO_MA_CU (
            NHOM varchar(3) NOT NULL,
            MA_CU nvarchar(10) NOT NULL,
            MA_MOI nvarchar(10) NOT NULL,
            PRIMARY KEY (NHOM, MA_CU),
            UNIQUE (NHOM, MA_MOI)
        );

    DECLARE @Family table (Prefix varchar(3), TableName sysname, ColumnName sysname, Digits tinyint, RenameLegacy bit);
    INSERT @Family VALUES
        ('SP','SAN_PHAM','MASP',3,1), ('NV','NHAN_VIEN','MANV',3,1),
        ('KM','KHUYEN_MAI','MAKM',3,1), ('KC','KICH_CO','MAKC',3,1), ('MS','MAU_SAC','MAMS',3,1),
        ('CA','CA_LAM_VIEC','MACA',3,0), ('BT','CHI_TIET_SAN_PHAM','MACTSP',7,0),
        ('CTH','CHI_TIET_HOA_DON','MACTHD',7,0), ('HD','HOA_DON','MAHD',5,0),
        ('DH','PHIEU_DOI_HANG','MAPDH',5,0), ('PN','PHIEU_NHAP','MAPN',5,0),
        ('PX','PHIEU_XUAT','MAPX',5,0);

    CREATE TABLE #CodeMap (Prefix varchar(3), OldCode nvarchar(10), NewCode nvarchar(10), PRIMARY KEY(Prefix, OldCode), UNIQUE(Prefix, NewCode));
    DECLARE @Prefix varchar(3), @Table sysname, @Column sysname, @Digits tinyint, @Rename bit, @Sql nvarchar(max), @Max int;
    DECLARE families CURSOR LOCAL FAST_FORWARD FOR SELECT Prefix, TableName, ColumnName, Digits, RenameLegacy FROM @Family;
    OPEN families;
    FETCH NEXT FROM families INTO @Prefix, @Table, @Column, @Digits, @Rename;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        IF @Rename = 1
        BEGIN
            SET @Sql = N'IF EXISTS (SELECT 1 FROM dbo.' + QUOTENAME(@Table) + N' WHERE LEFT(' + QUOTENAME(@Column) + N',LEN(@P)) <> @P OR TRY_CONVERT(int,SUBSTRING(' + QUOTENAME(@Column) + N',LEN(@P)+1,10)) NOT BETWEEN 1 AND 999 OR TRY_CONVERT(int,SUBSTRING(' + QUOTENAME(@Column) + N',LEN(@P)+1,10)) IS NULL) THROW 51010, N''Co ma danh muc khong the chuan hoa thanh ba chu so.'', 1;
              INSERT #CodeMap SELECT @P, ' + QUOTENAME(@Column) + N', @P + RIGHT(''000'' + CONVERT(varchar(10),CONVERT(int,SUBSTRING(' + QUOTENAME(@Column) + N',LEN(@P)+1,10))),3) FROM dbo.' + QUOTENAME(@Table) + N';';
            EXEC sys.sp_executesql @Sql, N'@P varchar(3)', @P=@Prefix;
        END;
        FETCH NEXT FROM families INTO @Prefix, @Table, @Column, @Digits, @Rename;
    END;
    CLOSE families;
    DEALLOCATE families;
    DELETE #CodeMap WHERE OldCode=NewCode;

    IF EXISTS (SELECT 1 FROM #CodeMap)
    BEGIN
        SELECT DISTINCT fk.object_id, fk.parent_object_id, fk.name
        INTO #CodeForeignKeys
        FROM sys.foreign_keys fk JOIN @Family f ON OBJECT_ID(N'dbo.'+f.TableName)=fk.referenced_object_id
        WHERE f.RenameLegacy=1;
        IF EXISTS (SELECT 1 FROM #CodeForeignKeys x JOIN sys.foreign_keys f ON x.object_id=f.object_id WHERE f.is_disabled=1 OR f.is_not_trusted=1)
            THROW 51011, N'Hay kiem tra khoa ngoai truoc khi doi ma.', 1;

        SELECT f.Prefix, OBJECT_ID(N'dbo.'+f.TableName) AS TableId, f.ColumnName
        INTO #CodeColumns FROM @Family f WHERE f.RenameLegacy=1
        UNION
        SELECT f.Prefix, c.parent_object_id, COL_NAME(c.parent_object_id,c.parent_column_id)
        FROM sys.foreign_key_columns c JOIN @Family f ON OBJECT_ID(N'dbo.'+f.TableName)=c.referenced_object_id
            AND f.ColumnName=COL_NAME(c.referenced_object_id,c.referenced_column_id)
        WHERE f.RenameLegacy=1;

        SELECT @Sql=STRING_AGG(CONVERT(nvarchar(max),N'ALTER TABLE '+QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id))+N'.'+QUOTENAME(OBJECT_NAME(parent_object_id))+N' NOCHECK CONSTRAINT '+QUOTENAME(name)+N';'),N' ')
        FROM #CodeForeignKeys;
        EXEC sys.sp_executesql @Sql;

        SELECT parent_id, name INTO #CodeTriggers FROM sys.triggers
        WHERE parent_id IN (SELECT TableId FROM #CodeColumns) AND is_disabled=0;
        SELECT @Sql=STRING_AGG(CONVERT(nvarchar(max),N'DISABLE TRIGGER '+QUOTENAME(name)+N' ON '+QUOTENAME(OBJECT_SCHEMA_NAME(parent_id))+N'.'+QUOTENAME(OBJECT_NAME(parent_id))+N';'),N' ')
        FROM #CodeTriggers;
        EXEC sys.sp_executesql @Sql;

        SELECT @Sql=STRING_AGG(CONVERT(nvarchar(max),N'UPDATE t SET '+QUOTENAME(ColumnName)+N'=m.NewCode FROM '+QUOTENAME(OBJECT_SCHEMA_NAME(TableId))+N'.'+QUOTENAME(OBJECT_NAME(TableId))+N' t JOIN #CodeMap m ON m.Prefix='''+Prefix+N''' AND m.OldCode=t.'+QUOTENAME(ColumnName)+N';'),N' ')
        FROM #CodeColumns;
        EXEC sys.sp_executesql @Sql;

        SELECT @Sql=STRING_AGG(CONVERT(nvarchar(max),N'ALTER TABLE '+QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id))+N'.'+QUOTENAME(OBJECT_NAME(parent_object_id))+N' WITH CHECK CHECK CONSTRAINT '+QUOTENAME(name)+N';'),N' ')
        FROM #CodeForeignKeys;
        EXEC sys.sp_executesql @Sql;
        SELECT @Sql=STRING_AGG(CONVERT(nvarchar(max),N'ENABLE TRIGGER '+QUOTENAME(name)+N' ON '+QUOTENAME(OBJECT_SCHEMA_NAME(parent_id))+N'.'+QUOTENAME(OBJECT_NAME(parent_id))+N';'),N' ')
        FROM #CodeTriggers;
        EXEC sys.sp_executesql @Sql;

        INSERT dbo.ATINO_MA_CU(NHOM,MA_CU,MA_MOI) SELECT Prefix,OldCode,NewCode FROM #CodeMap;
    END;

    IF OBJECT_ID(N'dbo.ATINO_SO_MA', N'U') IS NULL
        CREATE TABLE dbo.ATINO_SO_MA (
            TIEN_TO varchar(3) PRIMARY KEY,
            DO_RONG tinyint NOT NULL CHECK(DO_RONG IN (3,5,7)),
            SO_CUOI int NOT NULL CHECK(SO_CUOI>=0)
        );

    DECLARE counters CURSOR LOCAL FAST_FORWARD FOR SELECT Prefix, TableName, ColumnName, Digits FROM @Family;
    OPEN counters;
    FETCH NEXT FROM counters INTO @Prefix, @Table, @Column, @Digits;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        SET @Sql=N'SELECT @M=COALESCE(MAX(TRY_CONVERT(int,SUBSTRING('+QUOTENAME(@Column)+N',LEN(@P)+1,10))),0) FROM dbo.'+QUOTENAME(@Table)+N' WHERE LEFT('+QUOTENAME(@Column)+N',LEN(@P))=@P AND SUBSTRING('+QUOTENAME(@Column)+N',LEN(@P)+1,10) NOT LIKE ''%[^0-9]%'';';
        EXEC sys.sp_executesql @Sql,N'@P varchar(3),@M int OUTPUT',@P=@Prefix,@M=@Max OUTPUT;
        IF @Max >= POWER(10,@Digits)
            THROW 51012, N'Co nhom ma vuot qua so chu so da chot.', 1;
        IF NOT EXISTS (SELECT 1 FROM dbo.ATINO_SO_MA WHERE TIEN_TO=@Prefix)
            INSERT dbo.ATINO_SO_MA(TIEN_TO,DO_RONG,SO_CUOI) VALUES(@Prefix,@Digits,@Max);
        FETCH NEXT FROM counters INTO @Prefix,@Table,@Column,@Digits;
    END;
    CLOSE counters;
    DEALLOCATE counters;

    IF OBJECT_ID(N'dbo.CK_ATINO_MAKH_3_SO', N'C') IS NULL
        ALTER TABLE dbo.KHACH_HANG WITH CHECK ADD CONSTRAINT CK_ATINO_MAKH_3_SO CHECK(MAKH BETWEEN 1 AND 999);

    IF COL_LENGTH(N'dbo.PHIEU_NHAP', N'SO_PHIEU_KHO_TONG') IS NULL
    BEGIN
        ALTER TABLE dbo.PHIEU_NHAP ADD SO_PHIEU_KHO_TONG nvarchar(10) NULL;
        EXEC(N'CREATE UNIQUE INDEX UX_ATINO_SO_PHIEU_KHO_TONG ON dbo.PHIEU_NHAP(SO_PHIEU_KHO_TONG) WHERE SO_PHIEU_KHO_TONG IS NOT NULL;');
    END;

    COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
