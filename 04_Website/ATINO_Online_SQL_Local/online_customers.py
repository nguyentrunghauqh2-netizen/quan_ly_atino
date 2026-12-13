"""The Flask storefront owns sign-in. Mirror online accounts for SQL lookup."""
import logging
import sqlite3
import time
from pathlib import Path
from contextlib import closing

SOURCE = Path(__file__).resolve().parent / 'shop' / 'viewer-customers.sqlite'

def sync(source, cur):
    for uid,name,phone,email,salt,digest,bday,created in source.execute(
            'SELECT id,name,phone,email,salt,digest,birthday,registered_at FROM customers ORDER BY id'):
        if not 0 < uid <= 999999:
            raise ValueError('KHON code overflow')
        code = f'KHON{uid:03d}'
        fields = (name,phone or None,email or None,'scrypt$32768$8$3$'+salt+'$'+digest,bday or None,created)
        old = cur.execute("""SELECT TENKH,SDT,EMAIL,MATKHAUHASH,CONVERT(varchar(10),NGAYSINH,23),
            CONVERT(varchar(19),NGAYTAO,126) FROM dbo.KHACH_HANG_ONLINE WITH(UPDLOCK,HOLDLOCK)
            WHERE MAKHON=?""",code).fetchone()
        if old is None:
            cur.execute("""INSERT dbo.KHACH_HANG_ONLINE
                (TENKH,SDT,EMAIL,MATKHAUHASH,NGAYSINH,NGAYTAO,MAKHON) VALUES(?,?,?,?,?,?,?)""",*fields,code)
        elif tuple(old) != fields:
            cur.execute("""UPDATE dbo.KHACH_HANG_ONLINE SET TENKH=?,SDT=?,EMAIL=?,MATKHAUHASH=?,
                NGAYSINH=?,NGAYTAO=? WHERE MAKHON=?""",*fields,code)

def watch(write_connection):
    while True:
        try:
            with closing(sqlite3.connect(SOURCE.as_uri()+'?mode=ro',uri=True)) as source:
                last = None
                while True:
                    version = source.execute('PRAGMA data_version').fetchone()[0]
                    if version != last:
                        with write_connection() as (_,cur):
                            sync(source,cur)
                        last = version
                    time.sleep(2)
        except Exception as exc:
            logging.error('KHON sync failed (%s), retry in 10s',type(exc).__name__)
            time.sleep(10)
