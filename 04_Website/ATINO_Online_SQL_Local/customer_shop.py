"""Customer actions in the same Flask process as the sales and inventory views."""
from collections import deque
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
import hashlib
import hmac
import json
from pathlib import Path
import re
import secrets
import sqlite3
import threading
import time
import unicodedata

from online_customers import SOURCE

ROOT = Path(__file__).resolve().parent / 'shop'
SIZES = ['XXS','XS','S','M','L','XL','XXL','2XL','3XL','4XL','5XL','Một cỡ']
ATTEMPTS = deque()
ATTEMPT_LOCK = threading.Lock()
SCRYPT_SLOTS = threading.BoundedSemaphore(3)
SESSION_SECONDS = 28800
LEGACY = """CREATE TEMP VIEW viewer_orders AS
 SELECT *, CASE WHEN code GLOB 'ATN[0-9]*' THEN code
 ELSE printf('ATN%03d',id+(SELECT coalesce(max(id),0) FROM orders)) END AS public_code
 FROM pending_orders"""


class Invalid(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


@lru_cache(maxsize=1)
def metadata():
    html = (ROOT/'ATINO-Viewer.html').read_text('utf8')
    def section(name):
        return json.loads(html.split(f'<script type="application/json" id="{name}">', 1)[1].split('</script>', 1)[0])
    return section('vn63'), {s['code']:s for s in section('samples')}, json.loads((ROOT/'binding.json').read_text('utf8'))


def group(category):
    key = ''.join(x for x in unicodedata.normalize('NFD', category.lower()) if not unicodedata.combining(x)).replace('đ','d')
    if key.startswith(('quan','vay')):
        return 'quan'
    if re.search('khoac|ao ni|len|hoodie|ao am|dai tay|cardigan|ao gio|thu dong', key):
        return 'ao-thu-dong'
    return 'ao-xuan-he' if key.startswith(('ao','so mi','polo','thun','bo ')) else 'phu-kien'


def size_key(size):
    if size in SIZES:
        return (SIZES.index(size),)
    return (100, re.sub(r'[0-9]+', lambda m:m[0].zfill(12), size))


def products(catalog):
    _, samples, bindings = metadata()
    out = []
    for row in catalog():
        model, name, category = row['model'], row['name'], row['category']
        variants, image, price = row['variants'], row['image'], row['price']
        if not variants:
            continue
        binding = bindings.get(model, {})
        sample = samples.get(binding.get('code'), {})
        same = sample.get('name') == name
        sizes = sorted({v[1] for v in variants}, key=size_key)
        colors = list(dict.fromkeys(v[0] for v in variants))
        stock = {c:[None]*len(sizes) for c in [*sample.get('stock', {}), *colors] if c in colors}
        for color, size, qty in variants:
            i = sizes.index(size)
            if type(qty) is not int or qty < 0 or stock[color][i] is not None:
                raise Invalid('Dữ liệu tồn kho không hợp lệ.', 503)
            stock[color][i] = qty
        out.append(dict(model=model, code=sample.get('code','QL-'+model), name=name,
                        type=category, slug=sample.get('slug',model.lower()), group=group(category),
                        sizes=sizes, stock=stock, price=price, was=row['listed'] if row['listed']>price else None,
                        image=image if image and (image!=binding.get('hash') or not same) else '',
                        seed=bool(same and image), desc=sample.get('desc') if same else category))
    parents = {}
    for item in sorted(out, key=lambda p:p['code'].startswith('QL-')):
        key = (item['group'],item['type'])
        if key in parents:
            item['parent'] = parents[key]
        else:
            parents[key] = item['slug']
    return out


def contacts(data, register=False):
    email = (data.get('email') or '').strip().lower()
    raw = (data.get('phone') or '').strip()
    phone = re.sub(r'^\+84', '0', re.sub(r'[\s.-]', '', raw))
    if not raw and not email:
        raise Invalid('Nhập email hoặc số điện thoại.')
    if raw and not re.fullmatch('0[35789][0-9]{8}', phone):
        raise Invalid('Vui lòng nhập số điện thoại di động Việt Nam hợp lệ.')
    if email:
        local, _, domain = email.partition('@')
        if (len(email)>254 or len(local)>64 or local.startswith('.') or local.endswith('.') or '..' in local
            or not re.fullmatch(r"[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+",local)
            or '.' not in domain or domain.split('.')[-1].isdigit()
            or any(not re.fullmatch('[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?',x) for x in domain.split('.'))):
            raise Invalid('Vui lòng nhập địa chỉ email hợp lệ.')
        if register and not email.endswith('.com'):
            raise Invalid('Email đăng ký phải kết thúc bằng .com.')
    return email or None, phone or None


def delivery(body):
    src = body.get('delivery')
    if not isinstance(src,dict):
        raise Invalid('Thiếu địa chỉ giao hàng.')
    data = {}
    for k, low, high in [('name',2,70),('phone',1,22),('email',0,254),('address',3,250),('note',0,600)]:
        value = src.get(k) if src.get(k) is not None else ''
        if not isinstance(value,str) or not low<=len(value.strip())<=high:
            raise Invalid('Vui lòng kiểm tra thông tin giao hàng.')
        data[k] = value.strip()
    def find(rows,key):
        return next((x for x in rows if x['id']==src.get(key)), {})
    province = find(metadata()[0],'provinceId')
    district = find(province.get('children',[]),'districtId')
    ward = find(district.get('children',[]),'wardId')
    if not district or (not ward if district['children'] else src.get('wardId') is not None):
        raise Invalid('Khu vực giao hàng không hợp lệ. Hãy chọn lại từ danh sách.')
    data.update(province=province['name'], district=district['name'], area=ward.get('name',''),
                provinceId=province['id'], districtId=district['id'], wardId=ward.get('id'))
    data['email'], data['phone'] = contacts(data)
    if not data['phone']:
        raise Invalid('Cần số điện thoại giao hàng.')
    return data


def addresses(db, uid, body):
    def read():
        return [dict(json.loads(row['delivery']),id=row['id'],preferred=bool(row['preferred']))
                for row in db.execute('SELECT * FROM address_book WHERE customer=? ORDER BY preferred DESC,id DESC',(uid,))]
    if body is None:
        return dict(addresses=read())
    op, key = body.get('op'), body.get('id')
    if op not in ('add','edit','default','delete'):
        raise Invalid('Thao tác không hợp lệ.')
    if op in ('add','edit'):
        data = delivery(body)
        del data['email'], data['note']
    db.execute('BEGIN IMMEDIATE')
    rows = read()
    old = next((x for x in rows if x['id']==key and type(key) is int),None)
    if op!='add' and not old:
        raise Invalid('Không tìm thấy địa chỉ.',404)
    if op=='delete':
        db.execute('DELETE FROM address_book WHERE customer=? AND id=?',(uid,key))
        if old['preferred'] and len(rows)>1:
            other = next(x for x in rows if x['id']!=key)
            db.execute('UPDATE address_book SET preferred=1 WHERE customer=? AND id=?',(uid,other['id']))
    else:
        preferred = not rows or op=='default' or body.get('preferred') is True or bool(old and old['preferred'])
        if preferred:
            db.execute('UPDATE address_book SET preferred=0 WHERE customer=?',(uid,))
        if op=='add':
            db.execute('INSERT INTO address_book(customer,delivery,preferred) VALUES(?,?,?)',(uid,encode(data),preferred))
        elif op=='edit':
            db.execute('UPDATE address_book SET delivery=?,preferred=? WHERE customer=? AND id=?',(encode(data),preferred,uid,key))
        else:
            db.execute('UPDATE address_book SET preferred=1 WHERE customer=? AND id=?',(uid,key))
    return dict(addresses=read())

def aliases(db, order):
    keys = [r[0] for r in db.execute("SELECT printf('ATN%03d',id) FROM orders UNION SELECT public_code FROM viewer_orders")]
    return order('alias',dict(aliases=sorted(keys,key=lambda k:int(k[3:])))) if keys else {}


def legacy_amounts(row):
    fee = row.get('shipping_fee')
    return dict(shippingFee=fee,grandTotal=None if fee is None else row['total']+fee)


def history(db, uid, order):
    result = order('list',dict(customer=uid))
    for item in result['orders']:
        item['events'] = [dict(status=e['event'],time=e['at_ms']) for e in item['history']]
    mapping = aliases(db,order)
    for sql in ("""SELECT public_code AS code,created,items,total,status,delivery,payment,shipping_fee
                   FROM viewer_orders WHERE customer=? ORDER BY id DESC""",
                """SELECT id,created,items,CASE WHEN cancelled_at IS NULL THEN 'pending' ELSE 'cancelled' END AS status
                   FROM orders LEFT JOIN cancelled_legacy ON order_id=id WHERE customer=? ORDER BY id DESC"""):
        for record in db.execute(sql,(uid,)):
            row = dict(record)
            old = row.get('code') or 'ATN%03d'%row['id']
            row.update(code=mapping[old],legacyCode=old,items=json.loads(row['items']),
                       delivery=json.loads(row['delivery']) if row.get('delivery') else None, **legacy_amounts(row))
            result['orders'].append(row)
    return result


def cancel(db, uid, body, order):
    if body.get('confirm') is not True:
        raise Invalid('Vui lòng xác nhận hủy đơn.')
    code, key = body.get('code'), body.get('id')
    if isinstance(code,str) and re.fullmatch('HD[0-9]{3,8}',code):
        old = next((k for k,v in aliases(db,order).items() if v==code),None)
        if not old:
            return order('cancel',dict(code=code,customer=uid))
        key = int(old[3:])
        code = None if db.execute('SELECT 1 FROM orders WHERE id=? AND customer=?',(key,uid)).fetchone() else old
    if isinstance(code,str) and code:
        changed = db.execute("""UPDATE pending_orders SET status='cancelled' WHERE id IN
            (SELECT id FROM viewer_orders WHERE public_code=? OR code=?) AND customer=? AND status='pending'""",
            (code,code,uid)).rowcount
    elif type(key) is int and 0<key<2**53:
        changed = db.execute("""INSERT OR IGNORE INTO cancelled_legacy(order_id,cancelled_at)
            SELECT id,? FROM orders WHERE id=? AND customer=?""",(now(),key,uid)).rowcount
    else:
        changed = 0
    if not changed:
        raise Invalid('Không thể hủy đơn này. Vui lòng kiểm tra lại trạng thái.',409)
    return dict(status='cancelled')


def receipt(db, uid, body, order):
    rid = body.get('requestId')
    if not isinstance(rid,str):
        raise Invalid('Không tìm thấy đơn.',404)
    row = db.execute("""SELECT public_code AS code,total,shipping_fee,status FROM viewer_orders
                        WHERE request_id=? AND customer IS ?""",(rid,uid)).fetchone()
    if row:
        data = dict(row)
        data.update(code=aliases(db,order)[data['code']], **legacy_amounts(data))
    else:
        data = order('receipt',dict(requestId=rid,customer=uid))
    return dict(data,member=uid is not None)


def purchase(db, uid, body, catalog, order):
    if 'customer' not in body or body['customer']!=uid or type(body['customer'])!=type(uid):
        raise Invalid('Tài khoản đã thay đổi. Vui lòng tải lại trang.',409)
    rid = body.get('requestId')
    if not isinstance(rid,str) or not re.fullmatch('[a-f0-9-]{36}',rid) or body.get('payment') not in ('COD','payOS'):
        raise Invalid('Yêu cầu đặt hàng không hợp lệ.')
    if not isinstance(body.get('items'),list) or not 1<=len(body['items'])<=100:
        raise Invalid('Hãy kiểm tra giỏ hàng.')
    shipping = delivery(body)
    available = {p['code']:p for p in products(catalog)}
    items, seen = [], set()
    for line in body['items']:
        if not isinstance(line,dict) or not all(isinstance(line.get(k),str) for k in ('code','color','size')):
            raise Invalid('Hãy kiểm tra giỏ hàng.')
        code, color, size, qty = (line.get(k) for k in ('code','color','size','qty'))
        p = available.get(code)
        if not p or color not in p['stock']:
            raise Invalid('Sản phẩm hoặc màu không còn trong danh mục. Vui lòng chọn lại.')
        if line.get('price')!=p['price']:
            raise Invalid('Giá bán đã thay đổi. Vui lòng kiểm tra lại giỏ hàng.',409)
        if (size not in p['sizes'] or p['stock'][color][p['sizes'].index(size)] is None
                or type(qty) is not int or not 1<=qty<=2147483647):
            raise Invalid('Vui lòng kiểm tra kích cỡ và số lượng của '+p['name']+'.')
        if (code,color,size) in seen:
            raise Invalid('Sản phẩm bị lặp trong giỏ.')
        seen.add((code,color,size))
        items.append(dict(code=code,name=p['name'],color=color,size=size,price=p['price'],qty=qty))
    old = db.execute('SELECT public_code AS code,total,shipping_fee,fingerprint,status FROM viewer_orders WHERE request_id=?',(rid,)).fetchone()
    if old:
        fingerprint = hashlib.sha256(encode([uid,items,shipping]).encode()).hexdigest()
        if old['fingerprint']!=fingerprint:
            raise Invalid('Yêu cầu này đã được ghi nhận với thông tin khác.',409)
        return dict(code=aliases(db,order)[old['code']],total=old['total'],status=old['status'],**legacy_amounts(dict(old)))
    lines = [dict(item,model=available[item['code']]['model']) for item in items]
    payload = dict(requestId=rid,customer=uid,delivery=shipping,items=lines)
    if body['payment']=='payOS':
        payload['payment']='payOS'
    saved = order('create',payload)
    return {k:saved[k] for k in ('code','total','shippingFee','grandTotal','status')}


def now():
    return time.time_ns()//1000000


def current(db, key):
    return db.execute("""SELECT c.* FROM customer_sessions s JOIN customers c ON c.id=s.customer
                         WHERE s.token_hash=? AND s.expires>?""",(key,now())).fetchone()


def profile(user):
    return {k:user[k] for k in ('id','name','email','phone','birthday')} if user else None


def digest(password, salt):
    with SCRYPT_SLOTS:
        return hashlib.scrypt(password.encode(),salt=salt.encode(),n=32768,r=8,p=3,maxmem=67108864,dklen=64).hex()


def account(db, key, me, action, body):
    if action!='password':
        if any(body.get(k) is not None and not isinstance(body[k],str) for k in ('name','email','phone')):
            raise Invalid('Thông tin không hợp lệ.')
        data = {**dict(me),**body} if action=='profile' else body
        email, phone = contacts(data,action=='register')
        if action=='login' and email and phone:
            raise Invalid('Chỉ nhập một email hoặc số điện thoại để đăng nhập.')
    if action in ('register','profile'):
        name = (body.get('name') or '').strip()
        birthday = body.get('birthday') or ''
        if not 2<=len(name)<=70:
            raise Invalid('Họ tên cần từ 2 đến 70 ký tự.')
        if birthday:
            try:
                today = datetime.now(timezone(timedelta(hours=7))).date()
                if len(birthday)!=10 or not date(1900,1,1)<=date.fromisoformat(birthday)<=today:
                    raise ValueError
            except (TypeError,ValueError):
                raise Invalid('Ngày sinh không hợp lệ.')
    basic = action=='profile' and phone==me['phone'] and email==me['email']
    target = me
    if not basic:
        password = body.get('current' if action=='profile' else 'password')
        if not isinstance(password,str) or not 8<=len(password)<=128:
            raise Invalid('Mật khẩu cần từ 8 đến 128 ký tự.')
        with ATTEMPT_LOCK:
            t = time.monotonic()
            while ATTEMPTS and ATTEMPTS[0]<t-60:
                ATTEMPTS.popleft()
            if len(ATTEMPTS)>=20:
                raise Invalid('Vui lòng chờ một phút rồi thử lại.',429)
            ATTEMPTS.append(t)
        if action=='login':
            target = db.execute('SELECT * FROM customers WHERE email=? OR phone=?',(email,phone)).fetchone()
        if action!='register':
            old = body.get('current') if action=='password' else password
            if not isinstance(old,str) or len(old)>128:
                raise Invalid('Vui lòng nhập mật khẩu hiện tại.')
            check = digest(old,target['salt'] if target else secrets.token_hex(32))
            if not target or not hmac.compare_digest(check,target['digest']):
                raise Invalid('Email, số điện thoại hoặc mật khẩu ATINO chưa đúng.' if action=='login' else 'Mật khẩu hiện tại chưa đúng.')
        if action in ('register','password'):
            salt = secrets.token_hex(32)
            hashed = digest(password,salt)
    db.execute('BEGIN IMMEDIATE')
    if action in ('password','profile') and not current(db,key):
        raise Invalid('Vui lòng đăng nhập lại.',401)
    if action!='register':
        uid = target['id']
        if not db.execute('SELECT 1 FROM customers WHERE id=? AND digest=? AND email IS ? AND phone IS ?',
                          (uid,target['digest'],target['email'],target['phone'])).fetchone():
            raise Invalid('Tài khoản đã thay đổi. Vui lòng đăng nhập lại.',409)
    try:
        if action=='register':
            uid = db.execute('INSERT INTO customers(email,phone,name,birthday,salt,digest) VALUES(?,?,?,?,?,?)',
                             (email,phone,name,birthday,salt,hashed)).lastrowid
        elif action=='password':
            db.execute('UPDATE customers SET salt=?,digest=? WHERE id=?',(salt,hashed,uid))
        elif action=='profile':
            db.execute('UPDATE customers SET name=?,birthday=?,phone=?,email=? WHERE id=?',(name,birthday,phone,email,uid))
    except sqlite3.IntegrityError:
        raise Invalid('Email hoặc số điện thoại đã được sử dụng.',409)
    user = profile(db.execute('SELECT * FROM customers WHERE id=?',(uid,)).fetchone())
    if basic:
        return dict(user=user),None
    token = secrets.token_hex(32)
    db.execute('DELETE FROM customer_sessions WHERE token_hash=? OR expires<=?',(key,now()))
    db.execute('INSERT INTO customer_sessions(token_hash,customer,expires) VALUES(?,?,?)',
               (hashlib.sha256(token.encode()).hexdigest(),uid,now()+SESSION_SECONDS*1000))
    return dict(user=user),token


def handle(action, token, body, catalog, order):
    if action=='products' and body is None:
        return dict(products=products(catalog)),None
    key = hashlib.sha256(token.encode()).hexdigest() if re.fullmatch('[0-9a-f]{64}',token) else ''
    with closing(sqlite3.connect(SOURCE.as_uri()+'?mode=rw',uri=True)) as db, db:
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA foreign_keys=ON')
        me = current(db,key)
        uid = me['id'] if me else None
        if body is None:
            if action=='me':
                return dict(user=profile(me)),None
            if action not in ('addresses','orders'):
                raise Invalid('Yêu cầu không hợp lệ.',405)
        if action=='logout':
            db.execute('DELETE FROM customer_sessions WHERE token_hash=?',(key,))
            return dict(user=None),''
        if action in ('orders','receipt','cancel-order'):
            db.execute(LEGACY)
        if action=='receipt':
            return receipt(db,uid,body,order),None
        if action=='orders' and body is not None:
            return purchase(db,uid,body,catalog,order),None
        if not me and action not in ('login','register'):
            raise Invalid('Vui lòng đăng nhập lại.',401)
        if action=='addresses':
            return addresses(db,uid,body),None
        if action=='orders':
            return history(db,uid,order),None
        if action=='cancel-order':
            return cancel(db,uid,body,order),None
        if action in ('register','login','profile','password'):
            return account(db,key,me,action,body)
        raise Invalid('Yêu cầu không hợp lệ.',405)
