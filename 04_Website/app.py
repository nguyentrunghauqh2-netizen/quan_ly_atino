"""ATINO Local — Flask REST API + static frontend. Bind localhost ONLY.

Requirements: Python 3.10+, SQL Server 2016+, ODBC Driver 18, database scripts.
"""
import json
import logging
import os
import re
import secrets
from datetime import date
from functools import wraps
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory, session
from werkzeug.security import check_password_hash
import pyodbc

from db import query, single, execute, procedure, transaction

ROOT = Path(__file__).resolve().parent
from local_setup import ensure_env
load_dotenv(ensure_env())
app = Flask(__name__, static_folder=str(ROOT / 'static'))
secret_key = os.environ.get('SECRET_KEY')
if not secret_key or secret_key == 'CHANGE_ME':
    raise RuntimeError('Chua co SECRET_KEY an toan. Hay chay: python local_setup.py')
app.secret_key = secret_key
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE='Lax',
    SESSION_COOKIE_SECURE=False,  # http://localhost ONLY
    MAX_CONTENT_LENGTH=1 * 1024 * 1024,
    JSON_AS_ASCII=False,
)
logging.basicConfig(level=logging.INFO)


def fail(message, status=400):
    return jsonify({'error': str(message)}), status


def payload():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ValueError('Yeu cau phai la JSON object.')
    return data


def string(data, key, required=True, maxlen=500):
    val = data.get(key)
    if val is None:
        if required:
            raise ValueError(f'Thieu truong {key}.')
        return None
    if not isinstance(val, str) or (required and not val.strip()) or len(val) > maxlen:
        raise ValueError(f'Truong {key} khong hop le.')
    return val.strip() or None


def amount(data, key, nullable=False):
    v = data.get(key)
    if v in (None, ''):
        if nullable:
            return None
        raise ValueError(f'Thieu so tien {key}.')
    if isinstance(v, bool) or not re.fullmatch(r'\d{1,15}', str(v)):
        raise ValueError(f'{key} phai la so VND nguyen khong am.')
    return int(v)


def date_ymd(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
        raise ValueError('Ngay phai o dang YYYY-MM-DD.')
    return date.fromisoformat(value)


def as_items(data):
    items = data.get('items')
    if not isinstance(items, list) or not (1 <= len(items) <= 60):
        raise ValueError('Chung tu can tu 1 den 60 dong chi tiet.')
    return json.dumps(items, ensure_ascii=False)


def refresh_user():
    user = session.get('user')
    if not user:
        return None
    active_staff = 'SELECT MANV,TENNV,TENDANGNHAP,VAITRO FROM dbo.NHAN_VIEN WHERE MANV=? AND HOATDONG=1'
    current = single(active_staff, user['manv'])
    if not current and single("SELECT OBJECT_ID('dbo.ATINO_MA_CU', 'U') AS table_id")['table_id']:
        alias = single("SELECT MA_MOI AS new_code FROM dbo.ATINO_MA_CU WHERE NHOM='NV' AND MA_CU=?", user['manv'])
        if alias:
            current = single(active_staff, alias['new_code'])
    if not current:
        session.clear()
        return None
    if user != current:
        session['user'] = current
    return current


def login_required(fn):
    @wraps(fn)
    def call(*args, **kwargs):
        if not session.get('user'):
            return fail('Hay dang nhap de su dung he thong.', 401)
        if request.method not in ('GET', 'HEAD', 'OPTIONS'):
            if request.headers.get('X-CSRF-Token') != session.get('csrf_token'):
                return fail('Yeu cau thieu token bao ve CSRF.', 403)
        if not refresh_user():
            return fail('Tài khoản đang khóa hoặc không còn tồn tại.', 401)
        return fn(*args, **kwargs)
    return call


def manager_required(fn):
    @wraps(fn)
    @login_required
    def call(*args, **kwargs):
        if session['user']['vaitro'] != 'QUAN_LY':
            return fail('Chuc nang chi danh cho Quan ly.', 403)
        return fn(*args, **kwargs)
    return call


def user_id():
    return session['user']['manv']


@app.errorhandler(ValueError)
def value_error(exc):
    return fail(exc, 400)


@app.errorhandler(pyodbc.Error)
def db_error(exc):
    msg = str(exc)
    logging.warning('SQL error: %s', msg)
    if any(x in msg for x in ['08001', 'IM002', 'HYT00', 'Login timeout', 'Cannot open database']):
        return fail('Khong ket noi duoc SQL Server. Hay xem .env, SQL Server va ODBC Driver.', 503)
    # Trusted input ends up in parameterized statements; emit human-readable SQL THROW for local demo.
    match = re.search(r'\((5\d{4})\) \(SQLExecDirectW\)', msg)
    if match:
        msg = msg.split('[SQL Server]')[-1].split(' (')[0]
    return fail(msg[:450], 409)


@app.after_request
def secure_headers(response):
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['X-Frame-Options'] = 'DENY'
    if request.path.startswith('/api/'):
        response.headers['Cache-Control'] = 'no-store'
    return response


@app.get('/')
def index():
    return send_from_directory(ROOT / 'static', 'index.html')


@app.get('/api/health')
def health():
    result = single('SELECT DB_NAME() AS CoSoDuLieu, (SELECT COUNT(*) FROM sys.tables WHERE schema_id=SCHEMA_ID(\'dbo\')) AS SoBang')
    return jsonify({'ok': True, 'database': result['cosodulieu'], 'tables': result['sobang']})


@app.post('/api/login')
def login():
    d = payload()
    account = string(d, 'username', maxlen=80)
    password = d.get('password')
    if not isinstance(password, str) or len(password) > 256:
        return fail('Ten tai khoan hoac mat khau khong dung.', 401)
    nv = single('SELECT MANV,TENNV,TENDANGNHAP,MATKHAUHASH,VAITRO FROM dbo.NHAN_VIEN WHERE TENDANGNHAP=? AND HOATDONG=1',
                account)
    if not nv or not check_password_hash(nv['matkhauhash'], password):
        return fail('Ten tai khoan hoac mat khau khong dung.', 401)
    session.clear()
    session['user'] = {k: nv[k] for k in ['manv', 'tennv', 'tendangnhap', 'vaitro']}
    session['csrf_token'] = secrets.token_urlsafe(32)
    return jsonify({'user': session['user'], 'csrf_token': session['csrf_token']})


@app.get('/api/me')
@login_required
def me():
    return jsonify({'user': session['user'], 'csrf_token': session['csrf_token']})


@app.post('/api/logout')
@login_required
def logout():
    session.clear()
    return jsonify({'ok': True})


@app.get('/api/products')
@login_required
def products():
    q = request.args.get('q', '').strip()
    wild = '%' + q.replace('[', '[[]').replace('%', '[%]').replace('_', '[_]') + '%'
    data = query('''
       SELECT s.MASP,s.TENSP,s.LOAISP,s.GIABAN,s.DVT,s.ANHSP,
              v.MACTSP,v.SLTON,v.MAMS,m.TENMS,v.MAKC,k.TENKC
       FROM dbo.SAN_PHAM s
       LEFT JOIN dbo.CHI_TIET_SAN_PHAM v ON v.MASP=s.MASP
       LEFT JOIN dbo.MAU_SAC m ON m.MAMS=v.MAMS
       LEFT JOIN dbo.KICH_CO k ON k.MAKC=v.MAKC
       WHERE s.MASP LIKE ? OR s.TENSP LIKE ? OR s.LOAISP LIKE ?
       ORDER BY s.TENSP,m.TENMS,k.TENKC
    ''', wild, wild, wild)
    groups = {}
    for p in data:
        code = p['masp']
        if code not in groups:
            groups[code] = {k: p[k] for k in ['masp','tensp','loaisp','giaban','dvt','anhsp']}
            groups[code].update(variants=[], tongton=0)
        if p['mactsp']:
            variant = {k: p[k] for k in ['mactsp','slton','mams','tenms','makc','tenkc']}
            groups[code]['variants'].append(variant)
            groups[code]['tongton'] += p['slton']
    return jsonify(list(groups.values()))


@app.get('/api/promotions')
@login_required
def promotions():
    return jsonify(query('''
        SELECT k.MAKM,k.TENKM,k.NGAYBD,k.NGAYKT,c.MASP,c.TYLEGIAM,s.TENSP
        FROM dbo.KHUYEN_MAI k JOIN dbo.CHI_TIET_KHUYEN_MAI c ON c.MAKM=k.MAKM
        JOIN dbo.SAN_PHAM s ON s.MASP=c.MASP ORDER BY k.NGAYBD DESC,k.MAKM,c.MASP
    '''))


@app.post('/api/promotions')
@manager_required
def create_promotion():
    d = payload()
    makm = string(d, 'makm', maxlen=10)
    tenkm = string(d, 'tenkm', maxlen=160)
    bd = str(date_ymd(string(d, 'ngaybd')))
    kt = str(date_ymd(string(d, 'ngaykt')))
    if kt < bd:
        raise ValueError('Ngay ket thuc khong duoc truoc ngay bat dau.')
    details = d.get('items')
    if not isinstance(details, list) or not details or len(details) > 100:
        raise ValueError('Can chon san pham va ty le giam.')
    actions = [('INSERT INTO dbo.KHUYEN_MAI(MAKM,TENKM,NGAYBD,NGAYKT) VALUES(?,?,?,?)', (makm, tenkm, bd, kt))]
    seen = set()
    for item in details:
        masp = string(item, 'masp', maxlen=10)
        if masp in seen:
            raise ValueError('Mot san pham khong duoc trung trong chuong trinh.')
        seen.add(masp)
        try:
            discount = float(item['tylegiam'])
        except (KeyError, ValueError, TypeError):
            raise ValueError('Ty le giam khong hop le.')
        if not (0 <= discount <= 100):
            raise ValueError('Ty le giam phai tu 0 den 100.')
        actions.append(('INSERT INTO dbo.CHI_TIET_KHUYEN_MAI(MAKM,MASP,TYLEGIAM) VALUES(?,?,?)', (makm, masp, discount)))
    transaction(actions)
    return jsonify({'makm': makm}), 201


@app.get('/api/shifts')
@login_required
def shifts():
    ngay = request.args.get('date')
    if ngay:
        date_ymd(ngay)
    sql = '''
     SELECT c.MACA,c.NGAYLAM,c.LOAICA,c.GIOCHOT,c.TIENMATTHUCTE,c.TIENCKTHUCTE,
       (SELECT COUNT(*) FROM dbo.LAM_CA x WHERE x.MACA=c.MACA) AS SONHANVIEN,
       CASE WHEN EXISTS(SELECT 1 FROM dbo.LAM_CA x WHERE x.MACA=c.MACA AND x.MANV=?) THEN 1 ELSE 0 END AS DUOCPHANCONG
     FROM dbo.CA_LAM_VIEC c'''
    if ngay:
        return jsonify(query(sql + ' WHERE c.NGAYLAM=? ORDER BY c.NGAYLAM DESC,c.LOAICA', user_id(), ngay))
    return jsonify(query(sql + ' ORDER BY c.NGAYLAM DESC,c.LOAICA', user_id()))


@app.post('/api/shifts')
@manager_required
def create_shift():
    d = payload()
    day = str(date_ymd(string(d,'ngaylam')))
    kind = string(d,'loaica')
    if kind not in ('SANG','CHIEU','TOI'):
        raise ValueError('Ca phai la SANG, CHIEU hoac TOI.')
    sequence = single('SELECT NEXT VALUE FOR dbo.SEQ_ATINO_MA AS n')['n']
    ma = f'CA{sequence:07d}'
    transaction([
        ('INSERT INTO dbo.CA_LAM_VIEC(MACA,NGAYLAM,LOAICA) VALUES (?,?,?)', (ma, day, kind)),
        ('INSERT INTO dbo.LAM_CA(MANV,MACA) VALUES(?,?)', (user_id(), ma)),
    ])
    return jsonify({'maca': ma}), 201


@app.post('/api/shifts/<ma>/assign')
@manager_required
def assign_shift(ma):
    d = payload()
    employee = string(d,'manv',maxlen=10)
    execute('INSERT INTO dbo.LAM_CA(MANV,MACA) VALUES(?,?)',employee,ma)
    return jsonify({'ok': True})


@app.get('/api/shifts/<ma>/summary')
@manager_required
def shift_summary(ma):
    shift = single('SELECT MACA,NGAYLAM,LOAICA,GIOCHOT,TIENMATTHUCTE,TIENCKTHUCTE FROM dbo.CA_LAM_VIEC WHERE MACA=?',ma)
    if not shift:
        return fail('Khong tim thay ca.',404)
    values = query('''
        SELECT PTTT,SUM(TONGTIEN) AS TONG FROM dbo.VW_QUAN_LY
        WHERE MACA=? AND TRANGTHAI=N'HOAN_TAT' AND PTTT IS NOT NULL GROUP BY PTTT
    ''',ma)
    shift['du_kien'] = {v['pttt']: v['tong'] for v in values}
    return jsonify(shift)


@app.post('/api/shifts/<ma>/close')
@manager_required
def close_shift(ma):
    d = payload()
    return jsonify(procedure('''EXEC dbo.SP_CHOT_CA @MANVQUANLY=?,@MACA=?,@TIENMATTHUCTE=?,@TIENCKTHUCTE=?''',
           user_id(),ma,amount(d,'tienmatthucte'),amount(d,'tienckthucte')))


@app.get('/api/employees')
@manager_required
def employees():
    return jsonify(query('SELECT MANV,TENNV,SDT,DIACHI,TENDANGNHAP,VAITRO,HOATDONG FROM dbo.NHAN_VIEN ORDER BY TENNV'))


@app.get('/api/receipts')
@login_required
def receipts():
    return jsonify(query('''
      SELECT TOP (100) p.MAPN,p.MANV,p.NGAYTAO,p.THOIGIANNHAP,p.TRANGTHAI,
      (SELECT COUNT(*) FROM dbo.CHI_TIET_PHIEU_NHAP d WHERE d.MAPN=p.MAPN) AS SODONG
      FROM dbo.PHIEU_NHAP p ORDER BY p.NGAYTAO DESC
    '''))


@app.post('/api/receipts')
@login_required
def add_receipt():
    d = payload()
    return jsonify(procedure('EXEC dbo.SP_NHAP_HANG @MANV=?,@ChiTietJson=?,@MAPN=?',
                             user_id(),as_items(d),string(d,'mapn',maxlen=10))),201


@app.get('/api/exports')
@login_required
def exports():
    return jsonify(query('''
      SELECT TOP (100) p.MAPX,p.MANV,p.NGAYTAO,p.THOIGIANXUAT,p.TRANGTHAI,p.LYDOXUAT,
      (SELECT COUNT(*) FROM dbo.CHI_TIET_PHIEU_XUAT d WHERE d.MAPX=p.MAPX) AS SODONG
      FROM dbo.PHIEU_XUAT p ORDER BY p.NGAYTAO DESC
    '''))


@app.post('/api/exports')
@login_required
def add_export():
    d = payload()
    return jsonify(procedure('EXEC dbo.SP_XUAT_HANG @MANV=?,@LYDOXUAT=?,@ChiTietJson=?',
                            user_id(),string(d,'lydoxuat',maxlen=300),as_items(d))),201


@app.get('/api/invoices')
@login_required
def invoices():
    return jsonify(query('''
      SELECT TOP (100) MAHD,MANV,MACA,THOIGIAN AS THOIGIANLAP,TENKH,PTTT,TIENKHACHDUA,TRANGTHAI,TONGTIEN,SLBAN
      FROM dbo.VW_QUAN_LY WHERE LOAIGIAODICH=N'BAN' ORDER BY THOIGIAN DESC,MAHD DESC
    '''))


@app.get('/api/invoices/<ma>')
@login_required
def invoice_detail(ma):
    head = single('''SELECT MAHD,MANV,MACA,THOIGIAN AS THOIGIANLAP,TENKH,PTTT,
                         TIENKHACHDUA,TRANGTHAI,TONGTIEN,SLBAN FROM dbo.VW_QUAN_LY
                         WHERE LOAIGIAODICH=N'BAN' AND MAHD=?''',ma)
    if not head:
        return fail('Khong tim thay hoa don.',404)
    lines = query('SELECT * FROM dbo.VW_NHAN_VIEN WHERE MAHD=? ORDER BY TENSP',ma)
    return jsonify({'invoice':head,'items':lines})


@app.post('/api/sales')
@login_required
def sales():
    d=payload()
    method=string(d,'pttt',maxlen=20)
    given=amount(d,'tienkhachdua',nullable=True)
    return jsonify(procedure('''EXEC dbo.SP_BAN_HANG @MANV=?,@MACA=?,@TENKH=?,@SDTKH=?,@PTTT=?,@TIENKHACHDUA=?,@ChiTietJson=?''',
      user_id(),string(d,'maca',maxlen=10),string(d,'tenkh',required=False,maxlen=120),
      string(d,'sdtkh',required=False,maxlen=30),method,given,as_items(d))),201


@app.get('/api/exchanges')
@login_required
def exchanges():
    return jsonify(query('''
      SELECT TOP (100) MAPDH,MAHD,MANV,MACA,THOIGIAN AS THOIGIANDOI,LYDODOI,PTTT,TRANGTHAI,TONGTIEN AS TONGTIENBU
      FROM dbo.VW_QUAN_LY WHERE LOAIGIAODICH=N'DOI' ORDER BY THOIGIAN DESC,MAPDH DESC
    '''))


@app.post('/api/exchanges')
@login_required
def add_exchange():
    d=payload()
    if d.get('da_kiem_tra') is not True:
        raise ValueError('Phai danh dau da kiem tra chat luong hang cu.')
    return jsonify(procedure('''EXEC dbo.SP_DOI_HANG @MANV=?,@MACA=?,@MAHD=?,@LYDODOI=?,@PTTT=?,@DaKiemTra=?,@ChiTietJson=?''',
       user_id(),string(d,'maca',maxlen=10),string(d,'mahd',maxlen=10),
       string(d,'lydodoi',maxlen=400),string(d,'pttt',required=False,maxlen=20),1,as_items(d))),201


@app.get('/api/dashboard')
@manager_required
def dashboard():
    day = str(date_ymd(request.args.get('date', date.today().isoformat())))
    summary=single('''
       SELECT COALESCE(SUM(TONGTIEN),0) AS DOANHTHU,
        COALESCE(SUM(SOHOADON),0) AS SOHOADON,COALESCE(SUM(SLBAN),0) AS SOLUONGBAN,
        COALESCE(SUM(SOPHIEUDOI),0) AS SOPHIEUDOI
       FROM dbo.VW_QUAN_LY WHERE TRANGTHAI=N'HOAN_TAT' AND NGAY=?
    ''',day)
    inventory=single('SELECT COALESCE(SUM(SLTON),0) AS TONGTON FROM dbo.CHI_TIET_SAN_PHAM')
    summary.update(inventory)
    summary['ngay']=day
    return jsonify(summary)


@app.get('/api/reports')
@manager_required
def reports():
    year=request.args.get('year',str(date.today().year))
    if not re.fullmatch(r'20\d\d', year):
        raise ValueError('Nam bao cao khong hop le.')
    months=query('''
      SELECT MONTH(NGAY) AS THANG,SUM(TONGTIEN) AS DOANHTHU,SUM(SOHOADON) AS SOHOADON,SUM(SLBAN) AS SLBAN
      FROM dbo.VW_QUAN_LY WHERE TRANGTHAI=N'HOAN_TAT' AND YEAR(NGAY)=?
      GROUP BY MONTH(NGAY) ORDER BY THANG
    ''',int(year))
    top=query('''
       SELECT TOP (8) s.MASP,s.TENSP,SUM(d.SOLUONG) AS SOLUONGBAN,
        SUM(d.THANHTIEN) AS DOANHTHUBAN
       FROM dbo.HOA_DON h JOIN dbo.VW_NHAN_VIEN d ON d.MAHD=h.MAHD
       JOIN dbo.SAN_PHAM s ON s.MASP=d.MASP
       WHERE h.TRANGTHAI=N'HOAN_TAT' AND YEAR(h.THOIGIANLAP)=?
       GROUP BY s.MASP,s.TENSP ORDER BY SOLUONGBAN DESC
    ''',int(year))
    return jsonify({'year':int(year),'months':months,'top':top})


if __name__ == '__main__':
    print('ATINO Local: http://127.0.0.1:5000')
    app.run(host='127.0.0.1',port=int(os.getenv('PORT','5000')),debug=False)
