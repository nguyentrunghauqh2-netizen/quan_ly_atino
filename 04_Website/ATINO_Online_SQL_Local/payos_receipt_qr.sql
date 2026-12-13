IF COL_LENGTH('dbo.WebPayOS', 'instructions') IS NULL
    ALTER TABLE dbo.WebPayOS ADD instructions varbinary(max) NULL;
