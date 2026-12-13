SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @name sysname, @src nvarchar(max), @sql nvarchar(max);
DECLARE code_modules CURSOR LOCAL FAST_FORWARD FOR
    SELECT o.name, m.definition
    FROM sys.sql_modules m
    JOIN sys.objects o ON o.object_id = m.object_id
    WHERE o.type IN ('V','TR')
      AND o.schema_id = SCHEMA_ID(N'dbo')
      AND (m.definition LIKE N'%NVARCHAR(40)%' OR m.definition LIKE N'%nvarchar(40)%');

OPEN code_modules;
FETCH NEXT FROM code_modules INTO @name, @src;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @sql = @src;
    -- These are identifier variables/columns only; descriptive text stays unchanged.
    SET @sql = REPLACE(@sql, N'@NguoiDieuChinh nvarchar(40)', N'@NguoiDieuChinh nvarchar(10)');
    SET @sql = REPLACE(@sql, N'@NhuCau TABLE(MACTSP nvarchar(40)', N'@NhuCau TABLE(MACTSP nvarchar(10)');
    SET @sql = REPLACE(@sql, N'MACTHD nvarchar(40)', N'MACTHD nvarchar(10)');
    SET @sql = REPLACE(@sql, N'MACTSP_CU nvarchar(40)', N'MACTSP_CU nvarchar(10)');
    SET @sql = REPLACE(@sql, N'MACTSP_MOI nvarchar(40)', N'MACTSP_MOI nvarchar(10)');
    SET @sql = REPLACE(@sql, N'MAPDH nvarchar(40)', N'MAPDH nvarchar(10)');
    SET @sql = REPLACE(@sql, N'CONVERT(nvarchar(40),NULL)', N'CONVERT(nvarchar(10),NULL)');
    SET @sql = REPLACE(@sql, N'CREATE   VIEW', N'ALTER   VIEW');
    SET @sql = REPLACE(@sql, N'CREATE   TRIGGER', N'ALTER   TRIGGER');
    SET @sql = REPLACE(@sql, N'CREATE VIEW', N'ALTER VIEW');
    SET @sql = REPLACE(@sql, N'CREATE TRIGGER', N'ALTER TRIGGER');
    IF @sql <> @src EXEC sys.sp_executesql @sql;
    FETCH NEXT FROM code_modules INTO @name, @src;
END;
CLOSE code_modules;
DEALLOCATE code_modules;
COMMIT;
