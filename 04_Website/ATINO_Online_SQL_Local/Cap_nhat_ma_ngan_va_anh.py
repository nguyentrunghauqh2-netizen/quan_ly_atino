"""Normalize local ATINO business keys. Default: rehearse in a rolled-back transaction.
Run with --apply to take a verified SQL backup and commit. Existing short codes are preserved.
"""
import argparse
from collections import defaultdict
from contextlib import closing
import json
from pathlib import Path
import re
import sys

HERE = Path(__file__).resolve().parent
CORE = HERE.parent if (HERE.parent/'db.py').exists() else Path(r'D:\QUẢN LÝ ATINO\04_Website')
sys.path[:0] = [str(CORE), str(CORE/'.deps')]
import db

KEYS = {
    'MACA': ('CA_LAM_VIEC','CA'), 'MACTDH': ('CHI_TIET_DOI_HANG','CTD'),
    'MACTHD': ('CHI_TIET_HOA_DON','CTH'), 'MACTSP': ('CHI_TIET_SAN_PHAM','BT'),
    'MAHD': ('HOA_DON','HD'), 'MAKM': ('KHUYEN_MAI','KM'),
    'MAKC': ('KICH_CO','KC'), 'MAMS': ('MAU_SAC','MS'), 'MANV': ('NHAN_VIEN','NV'),
    'MAPDH': ('PHIEU_DOI_HANG','DH'), 'MAPN': ('PHIEU_NHAP','PN'),
    'MAPX': ('PHIEU_XUAT','PX'), 'MASP': ('SAN_PHAM','SP')
}
ALIAS = {'MACTHD_CU':'MACTHD','MACTSP_MOI':'MACTSP'}
DOCS = {'MAPN':'OWN','MAPX':'OWX','MAHD':'OWB','MAPDH':'OWD'}
DATABASE = 'ATINO_TIEU_LUAN_17BANG'

def ident(name):
    return '[' + name.replace(']',']]') + ']'

def fetch(cur, sql, *args):
    return list(cur.execute(sql,*args))

def backup(cur):
    result=cur.execute("""DECLARE @path nvarchar(4000)=CONVERT(nvarchar(3000),SERVERPROPERTY('InstanceDefaultBackupPath'))+
        N'\\ATINO_before_short_codes_'+CONVERT(nvarchar(36),NEWID())+N'.bak';
        BACKUP DATABASE [ATINO_TIEU_LUAN_17BANG] TO DISK=@path WITH COPY_ONLY,CHECKSUM;
        RESTORE VERIFYONLY FROM DISK=@path WITH CHECKSUM; SELECT @path;""")
    while result.description is None:
        if not result.nextset(): raise RuntimeError('Backup verification failed')
    print('Verified SQL backup:',result.fetchone()[0])

def rewrite_routines(cur):
    generator=r"CONCAT\(N'([A-Z]+)-',REPLACE\(CONVERT\(NVARCHAR\(36\),NEWID\(\)\),N'-',N''\)\)"
    procs=fetch(cur,"SELECT o.name,m.definition FROM sys.sql_modules m JOIN sys.objects o ON o.object_id=m.object_id WHERE o.type='P' AND o.schema_id=SCHEMA_ID('dbo')")
    for name,src in procs:
        def expression(prefix):
            return "CONCAT(N'%s',RIGHT('0000000'+CONVERT(varchar(7),NEXT VALUE FOR dbo.SEQ_ATINO_MA),7))"%prefix
        def optional(m):
            var,prefix=m.groups()
            return "DECLARE "+var+" NVARCHAR(10)=@MaChungTuOnline; IF "+var+" IS NULL SET "+var+"="+expression(prefix)
        new=re.sub(r"DECLARE (@MA[A-Z]+) NVARCHAR\(40\)=COALESCE\(@MaChungTuOnline,"+generator+r"\)",optional,src,flags=re.I)
        new=re.sub(generator,lambda m:expression(m.group(1)),new,flags=re.I)
        # Only business identifiers. Keep size names, status and other text at their original lengths.
        names='|'.join(map(re.escape,[*KEYS,*ALIAS,'MaChungTuOnline','MANVQUANLY']))
        new=re.sub(rf'(?<!\w)(@?(?:{names})\s+)NVARCHAR\((?:40|100)\)',r'\1NVARCHAR(10)',new,flags=re.I)
        if 'NEWID()' in new.upper(): raise RuntimeError('Unexpected code generator: '+name)
        if new!=src:
            new=re.sub(r'^\s*(?:CREATE(?:\s+OR\s+ALTER)?|ALTER)\s+PROC(?:EDURE)?\b','ALTER PROCEDURE',new,count=1,flags=re.I)
            cur.execute(new)

def rewrite_sql_code_declarations(cur):
    """Keep code-shaped declarations in views/triggers aligned with NVARCHAR(10)."""
    modules=fetch(cur,"""SELECT o.name,m.definition FROM sys.sql_modules m
        JOIN sys.objects o ON o.object_id=m.object_id
        WHERE o.type IN ('V','TR') AND o.schema_id=SCHEMA_ID('dbo')
          AND (m.definition LIKE '%NVARCHAR(40)%' OR m.definition LIKE '%nvarchar(40)%')""")
    code_names='|'.join(map(re.escape,[*KEYS,*ALIAS,'MANVQUANLY','MaChungTuOnline']))
    for name,src in modules:
        new=re.sub(rf'(?<!\\w)(@?(?:{code_names})\\s+)NVARCHAR\\(40\\)',r'\\1NVARCHAR(10)',src,flags=re.I)
        if new==src:
            continue
        new=re.sub(r'^\\s*CREATE\\s+VIEW\\b','ALTER VIEW',new,count=1,flags=re.I)
        new=re.sub(r'^\\s*CREATE\\s+TRIGGER\\b','ALTER TRIGGER',new,count=1,flags=re.I)
        cur.execute(new)

def history_codes(cur,mapping):
    for invoice,raw in fetch(cur,"SELECT MAHD,NHATKYDIEUCHINH FROM dbo.HOA_DON WHERE NHATKYDIEUCHINH IS NOT NULL"):
        history=json.loads(raw)
        changes=False
        for event in history:
            if event.get('actor') in mapping['MANV']:
                event['actor']=mapping['MANV'][event['actor']];changes=True
            for side in ('before','after'):
                for item in event.get(side,{}).get('items',[]):
                    if item.get('code') in mapping['MACTSP']:
                        item['code']=mapping['MACTSP'][item['code']];changes=True
        if changes: cur.execute('UPDATE dbo.HOA_DON SET NHATKYDIEUCHINH=? WHERE MAHD=?',json.dumps(history,ensure_ascii=False),invoice)

def migrate(cur):
    cols=fetch(cur,"""SELECT t.name,c.name,c.is_nullable,c.max_length,c.collation_name FROM sys.tables t
        JOIN sys.columns c ON c.object_id=t.object_id WHERE t.schema_id=SCHEMA_ID('dbo')
        AND c.system_type_id=231 AND c.name LIKE 'MA%' AND c.name<>'MATKHAUHASH' ORDER BY t.name,c.column_id""")
    if not cols or any(ALIAS.get(c,c) not in KEYS for t,c,*_ in cols): raise RuntimeError('Unexpected identifier schema')
    changing={(t,c) for t,c,_,length,_ in cols if length!=20}
    if not changing:
        if not cur.execute("SELECT OBJECT_ID(N'dbo.SEQ_ATINO_MA'),COL_LENGTH('dbo.SAN_PHAM','ANHTAI')").fetchone()[0]:
            raise RuntimeError('Incomplete migration')
        print('Business codes already normalized.');return
    tables=sorted({c[0] for c in cols})
    counts={t:cur.execute('SELECT COUNT_BIG(*) FROM dbo.'+ident(t)+' WITH (TABLOCKX,HOLDLOCK)').fetchone()[0] for t in tables}
    def figures():
        return tuple(cur.execute("""SELECT (SELECT SUM(CONVERT(bigint,SLTON)) FROM dbo.CHI_TIET_SAN_PHAM),
         (SELECT SUM(CONVERT(bigint,SLTHUCNHAP)*GIANIEMYET) FROM dbo.CHI_TIET_PHIEU_NHAP),
         (SELECT SUM(CONVERT(bigint,SLXUAT)*GIANIEMYET) FROM dbo.CHI_TIET_PHIEU_XUAT),
         (SELECT SUM(TONGTIEN) FROM dbo.VW_QUAN_LY)""").fetchone())
    before=figures()
    mapping=defaultdict(dict)
    old={}
    highest=0
    for column,(table,prefix) in KEYS.items():
        old[column]=[r[0] for r in fetch(cur,f'SELECT {ident(column)} FROM dbo.{ident(table)} ORDER BY {ident(column)}')]
        for value in old[column]:
            if re.fullmatch(prefix+r'\d{7}',value,re.I):highest=max(highest,int(value[len(prefix):]))
    for column,values in old.items():
        for value in values:
            if len(value.encode('utf-16-le'))>20:
                highest+=1
                if highest>=9999999:raise RuntimeError('Short code sequence full')
                mapping[column][value]=f'{KEYS[column][1]}{highest:07d}'
    cur.execute(f'CREATE SEQUENCE dbo.SEQ_ATINO_MA AS int START WITH {highest+1} INCREMENT BY 1 MAXVALUE 9999999 NO CYCLE')
    triggers=fetch(cur,"SELECT OBJECT_NAME(parent_id),name FROM sys.triggers WHERE parent_class=1 AND is_disabled=0")
    for t,n in triggers:cur.execute(f'DISABLE TRIGGER dbo.{ident(n)} ON dbo.{ident(t)}')
    # Store retry tokens at original insertion, including for invoices that are immediately closed.
    for column,prefix in DOCS.items():
        table=KEYS[column][0]
        cur.execute(f"""ALTER TABLE dbo.{table} ADD
             KHOAYEUCAU varchar(32) NULL DEFAULT(CONVERT(varchar(32),SESSION_CONTEXT(N'ATINO_REQUEST'))),
             BAMYEUCAU varchar(64) NULL DEFAULT(CONVERT(varchar(64),SESSION_CONTEXT(N'ATINO_DIGEST')))""")
        for value in mapping[column]:
            if re.fullmatch(prefix+r'[0-9A-F]{37}',value):
                cur.execute(f'UPDATE dbo.{table} SET KHOAYEUCAU=?, BAMYEUCAU=? WHERE {column}=?',
                            value[3:27],value[27:],value)
        cur.execute(f'CREATE UNIQUE INDEX UX_{table}_YEUCAU ON dbo.{table}(KHOAYEUCAU) WHERE KHOAYEUCAU IS NOT NULL')
    cur.execute('ALTER TABLE dbo.SAN_PHAM ADD ANHTAI varbinary(max) NULL')
    keys=fetch(cur,"""SELECT f.name,p.name,c.name,r.name,k.name,f.update_referential_action_desc,
        f.delete_referential_action_desc, f.is_disabled,f.is_not_trusted
        FROM sys.foreign_keys f JOIN sys.foreign_key_columns x ON x.constraint_object_id=f.object_id
        JOIN sys.tables p ON p.object_id=f.parent_object_id JOIN sys.tables r ON r.object_id=f.referenced_object_id
        JOIN sys.columns c ON c.object_id=p.object_id AND c.column_id=x.parent_column_id
        JOIN sys.columns k ON k.object_id=r.object_id AND k.column_id=x.referenced_column_id""")
    indices=fetch(cur,"""SELECT t.name,i.name,i.type_desc,i.is_primary_key,i.is_unique_constraint,i.is_unique,c.name,
        ic.key_ordinal,ic.is_descending_key,ic.is_included_column,i.filter_definition FROM sys.indexes i
        JOIN sys.tables t ON t.object_id=i.object_id JOIN sys.index_columns ic ON ic.object_id=i.object_id AND ic.index_id=i.index_id
        JOIN sys.columns c ON c.object_id=t.object_id AND c.column_id=ic.column_id ORDER BY t.name,i.index_id,ic.key_ordinal""")
    groups=defaultdict(list)
    for row in indices:groups[(row[0],row[1])].append(row)
    fk_restore=[];idx_restore=[];checks=[]
    for name,table,col,ref,rcol,upd,delete,disabled,untrusted in keys:
        if (table,col) not in changing and (ref,rcol) not in changing:continue
        if disabled or untrusted or upd!='NO_ACTION' or delete!='NO_ACTION':raise RuntimeError('Unexpected FK '+name)
        cur.execute(f'ALTER TABLE dbo.{ident(table)} DROP CONSTRAINT {ident(name)}')
        fk_restore.append(f'ALTER TABLE dbo.{ident(table)} WITH CHECK ADD CONSTRAINT {ident(name)} FOREIGN KEY ({ident(col)}) REFERENCES dbo.{ident(ref)}({ident(rcol)})')
    for table,name,definition in fetch(cur,"SELECT OBJECT_NAME(parent_object_id),name,definition FROM sys.check_constraints"):
        if any(t==table and ident(c).lower() in definition.lower() for t,c in changing):
            cur.execute(f'ALTER TABLE dbo.{ident(table)} DROP CONSTRAINT {ident(name)}')
            checks.append(f'ALTER TABLE dbo.{ident(table)} WITH CHECK ADD CONSTRAINT {ident(name)} CHECK {definition}')
    for (table,name),rows in groups.items():
        if not any((table,r[6]) in changing for r in rows):continue
        _,_,kind,pk,uq,unique,*_=rows[0]
        cols_sql=', '.join(ident(r[6])+(' DESC' if r[8] else ' ASC') for r in rows if not r[9])
        included=', '.join(ident(r[6]) for r in rows if r[9])
        if pk or uq:
            cur.execute(f'ALTER TABLE dbo.{ident(table)} DROP CONSTRAINT {ident(name)}')
            idx_restore.append(f'ALTER TABLE dbo.{ident(table)} ADD CONSTRAINT {ident(name)} '+('PRIMARY KEY ' if pk else 'UNIQUE ')+f'{kind} ({cols_sql})')
        else:
            cur.execute(f'DROP INDEX {ident(name)} ON dbo.{ident(table)}')
            idx_restore.append('CREATE '+('UNIQUE ' if unique else '')+f'{kind} INDEX {ident(name)} ON dbo.{ident(table)} ({cols_sql})'+
                               (f' INCLUDE ({included})' if included else '')+(' WHERE '+rows[0][10] if rows[0][10] else ''))
    history_codes(cur,mapping)
    for t,c,nullable,length,collation in cols:
        if (t,c) not in changing: continue
        for a,b in mapping[ALIAS.get(c,c)].items():
            cur.execute(f'UPDATE dbo.{ident(t)} SET {ident(c)}=? WHERE {ident(c)}=?',b,a)
        cur.execute(f'ALTER TABLE dbo.{ident(t)} ALTER COLUMN {ident(c)} nvarchar(10) COLLATE {collation} '+('NULL' if nullable else 'NOT NULL'))
    for query in idx_restore+checks+fk_restore: cur.execute(query)
    for t,n in triggers:cur.execute(f'ENABLE TRIGGER dbo.{ident(n)} ON dbo.{ident(t)}')
    for name in ('VW_NHAN_VIEN','VW_QUAN_LY'):cur.execute('EXEC sp_refreshview ?', 'dbo.'+name)
    rewrite_routines(cur)
    rewrite_sql_code_declarations(cur)
    cur.execute("""UPDATE dbo.CHI_TIET_PHIEU_NHAP SET GHICHU=NULL WHERE MAPN=N'PNMAU01' AND
        GHICHU IN (N'Dữ liệu mẫu 10 mẫu, 2 màu, đủ 6 size.', N'Dữ liệu mẫu 10 mẫu, 2 màu, đủ 6 size. Giá nhập ước tính.')""")
    if before!=figures() or any(cur.execute('SELECT COUNT_BIG(*) FROM dbo.'+ident(t)).fetchone()[0]!=n for t,n in counts.items()):
        raise RuntimeError('Document counts, stock or value changed')
    print('Updated business columns:',len(changing),'Renamed keys:',{k:len(v) for k,v in mapping.items() if v})
    print('Receipts:',list(mapping['MAPN'].values()),'Stock/receipt/dispatch/revenue totals:',before)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--apply',action='store_true')
    args=parser.parse_args()
    with closing(db.connect()) as conn:
        cur=conn.cursor()
        if cur.execute('SELECT DB_NAME()').fetchone()[0]!=DATABASE:raise RuntimeError('Unexpected database')
        cur.execute('SET NOCOUNT ON; SET XACT_ABORT ON; SET LOCK_TIMEOUT 15000; SET QUOTED_IDENTIFIER ON;')
        if args.apply:backup(cur)
        cur.execute('BEGIN TRANSACTION')
        try:
            migrate(cur)
            cur.execute('COMMIT' if args.apply else 'ROLLBACK')
            print('Committed.' if args.apply else 'Rehearsal rolled back.')
        except BaseException:
            cur.execute('IF XACT_STATE()<>0 ROLLBACK')
            raise

