CREATE TABLE dbo.CounterPayOS(
 request_id varchar(41) PRIMARY KEY,
 staff nvarchar(64) NOT NULL,
 order_no bigint NOT NULL UNIQUE,
 link varchar(64) NOT NULL UNIQUE,
 amount bigint NOT NULL CHECK(amount>0),
 payload varbinary(max) NOT NULL,
 expires bigint NOT NULL,
 received bigint NULL,
 ref varchar(128) NULL,
 state varchar(12) NOT NULL CHECK(state IN ('waiting','paid','review','cancelled','done')),
 invoice nvarchar(32) NULL,
 checked bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX UX_CounterPayOS_ref ON dbo.CounterPayOS(ref) WHERE ref IS NOT NULL;
CREATE INDEX IX_CounterPayOS_staff ON dbo.CounterPayOS(staff,state);