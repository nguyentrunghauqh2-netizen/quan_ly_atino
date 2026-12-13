CREATE TABLE dbo.WebPayOS(
 code nvarchar(10) NOT NULL PRIMARY KEY REFERENCES dbo.WebOrder(code),
 order_no bigint NOT NULL UNIQUE,
 link varchar(64) NOT NULL UNIQUE,
 amount bigint NOT NULL CHECK(amount>0),
 reference_no varchar(128) NULL,
 received bigint NULL,
 expires bigint NOT NULL,
 checked_at bigint NOT NULL DEFAULT 0,
 review bit NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX UX_WebPayOS_ref ON dbo.WebPayOS(reference_no) WHERE reference_no IS NOT NULL;