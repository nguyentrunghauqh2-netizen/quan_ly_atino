"""ODBC access to local SQL Server; all variable input uses SQL parameters."""
import os
from datetime import date, datetime
from decimal import Decimal
from contextlib import closing
import pyodbc


def connect():
    driver = os.getenv('SQL_ODBC_DRIVER', 'ODBC Driver 18 for SQL Server')
    server = os.getenv('SQL_SERVER', r'lpc:.\SQLEXPRESS')
    dbname = os.getenv('SQL_DATABASE', 'ATINO_TIEU_LUAN_17BANG')
    # Local development only; do not turn off certificate checking on a public SQL server.
    cs = (f'DRIVER={{{driver}}};SERVER={server};DATABASE={dbname};'
          f'Encrypt={os.getenv("SQL_ENCRYPT", "yes")};TrustServerCertificate={os.getenv("SQL_TRUST_SERVER_CERTIFICATE", "yes")};')
    if os.getenv('SQL_AUTH', 'windows').lower() == 'sql':
        cs += f'UID={os.getenv("SQL_USER", "")};PWD={os.getenv("SQL_PASSWORD", "")};'
    else:
        cs += 'Trusted_Connection=yes;'
    return pyodbc.connect(cs, timeout=8, autocommit=True)


def value(v):
    if isinstance(v, Decimal):
        return int(v) if v == int(v) else float(v)
    if isinstance(v, (date, datetime)):
        return v.isoformat()
    return v


def rows(cursor):
    if not cursor.description:
        return []
    names = [x[0].lower() for x in cursor.description]
    return [{key: value(val) for key, val in zip(names, record)} for record in cursor.fetchall()]


def query(sql, *params):
    with closing(connect()) as conn:
        cursor = conn.cursor()
        cursor.execute(sql, *params)
        return rows(cursor)


def single(sql, *params):
    results = query(sql, *params)
    return results[0] if results else None


def execute(sql, *params):
    with closing(connect()) as conn:
        cursor = conn.cursor()
        cursor.execute(sql, *params)
        return cursor.rowcount


def procedure(sql, *params):
    # Stored procedure implements ACID transaction on SQL Server.
    with closing(connect()) as conn:
        cursor = conn.cursor()
        cursor.execute(sql, *params)
        while cursor.description is None:
            if not cursor.nextset():
                return {}
        records = rows(cursor)
        return records[0] if records else {}


def transaction(actions):
    # Suitable for admin tasks creating parent + child; main trade flows use stored procs.
    with closing(connect()) as conn:
        conn.autocommit = False
        try:
            cur = conn.cursor()
            for sql, params in actions:
                cur.execute(sql, *params)
            conn.commit()
        except Exception:
            conn.rollback()
            raise
