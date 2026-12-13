"""ATINO payOS integration. Credentials stay in the Windows user profile."""
import http.client, json, time, re, secrets, threading, hmac
from contextlib import closing
from flask import Response
from payos_setup import read_credentials, FILE
from payos_atino import checkout_fields, sign, register_webhook, unique_keys
from web_orders import transaction, now

BASE='https://htqlatinohue.dvfbnth-9878.chatgpt.site/online-api/payos'
READY=FILE.with_name('payos-active.dat')

def api(path, body=None):
    keys=read_credentials()
    with closing(http.client.HTTPSConnection('api-merchant.payos.vn',timeout=5)) as conn:
        conn.request('GET' if body is None else 'POST',path,
            None if body is None else json.dumps(body).encode(),
            {'x-client-id':keys['client_id'],'x-api-key':keys['api_key'],'Content-Type':'application/json'})
        res=conn.getresponse()
        if res.status!=200:
            raise RuntimeError('payOS HTTP '+str(res.status))
        obj=json.loads(res.read(262144),object_pairs_hook=unique_keys)
        if obj.get('code')!='00':
            raise RuntimeError('payOS rejected request')
        return obj

def save_instructions(data):
    """Called only after validation of the signed creation response."""
    from payos_setup import crypt
    fields = ('paymentLinkId','amount','bin','accountName','accountNumber','description','qrCode')
    if not all(data.get(k) for k in fields):
        return None
    return crypt(json.dumps({k:data[k] for k in fields},ensure_ascii=False).encode())


def receipt_instructions(conn, order):
    from counter_payos import qr_image
    from payos_setup import crypt
    url=order['checkoutUrl']
    link=url.rsplit('/',1)[-1]
    row=conn.cursor().execute("""SELECT instructions FROM dbo.WebPayOS
        WHERE code=? AND link=? AND amount=? AND received IS NULL AND review=0 AND expires>?""",
        order['code'],link,order['grandTotal'],now()).fetchone()
    if not row:
        order.pop('checkoutUrl',None)
        return
    if row[0]:
        try:
            d=json.loads(crypt(bytes(row[0]),decrypt=True))
            if d['paymentLinkId']==link and d['amount']==order['grandTotal']:
                order['transfer']=dict(account=d['accountNumber'],name=d['accountName'],
                    bank={'970422':'MB Bank'}.get(str(d['bin']),'BIN '+str(d['bin'])),
                    memo=d['description'])
                order['qrImage']=qr_image(d['qrCode'])
                return
        except (ValueError,KeyError,OSError,TypeError):
            pass
    # Older orders only stored a hosted payment link.
    order.pop('transfer',None)
    order['qrImage']=qr_image(url)


def start(c,code,total):
    if not READY.exists():
        raise ValueError('Chuyển khoản chưa sẵn sàng.')
    no=secrets.randbelow(8*10**12)+10**12
    key=read_credentials()['checksum_key']
    body=checkout_fields(no,total,30000,BASE+'/cancel',BASE+'/return',key)
    body['description']='ATINO '+code
    del body['signature']
    body['signature']=sign(body,key)
    expires=int(time.time())+1800
    body['expiredAt']=expires
    res=api('/v2/payment-requests',body)
    data=res['data']
    link=data['paymentLinkId']
    if (not hmac.compare_digest(sign(data,key),res['signature']) or data['orderCode']!=no
        or data['amount']!=total+30000 or data['status']!='PENDING'
        or data.get('currency')!='VND' or not re.fullmatch('[0-9a-f]{32}',link)
        or data['checkoutUrl']!='https://pay.payos.vn/web/'+link):
        raise ValueError('Không xác minh được link thanh toán.')
    c.execute('INSERT dbo.WebPayOS(code,order_no,amount,link,expires,instructions) VALUES(?,?,?,?,?,?)',
              code,no,total+30000,link,expires*1000,save_instructions(data))

def record(c,no,info,event=None):
    row=c.execute("""SELECT p.code,p.link,p.amount,p.received,p.reference_no,o.status,o.total+o.fee
        FROM dbo.WebPayOS p WITH(UPDLOCK,HOLDLOCK) JOIN dbo.WebOrder o ON o.code=p.code
        WHERE p.order_no=?""",no).fetchone()
    if not row:
        return 'unmatched'
    code,link,amount,received,ref,status,expected=row
    if info.get('id')!=link or info.get('orderCode')!=no:
        raise ValueError('Invalid payment identity')
    if event and (event['orderCode']!=no or event['paymentLinkId']!=link):
        return 'unmatched'
    if received:
        return 'duplicate'
    if info['status'] in ('EXPIRED','CANCELLED') and info.get('amountPaid')==0 and not event:
        if status=='pending':
            c.execute("UPDATE dbo.WebOrder SET status='cancelled' WHERE code=?",code)
            c.execute("INSERT dbo.WebEvent VALUES(?,'cancelled',N'payOS',?)",code,now())
        return 'unmatched'
    if info['status']!='PAID' and info.get('amountPaid')==0:
        if event:
            raise RuntimeError('Awaiting settlement')
        return 'unmatched'
    tx=info.get('transactions') or []
    ref=tx[0].get('reference') if isinstance(tx,list) and len(tx)==1 else None
    if (info['status']!='PAID' or status not in ('pending','approved') or expected!=amount
        or info.get('amount')!=amount or info.get('amountPaid')!=amount or info.get('amountRemaining')!=0
        or not isinstance(ref,str) or not re.fullmatch(r'[a-zA-Z0-9._:/-]{1,128}',ref)
        or tx[0].get('amount')!=amount
        or (event and (event['reference']!=ref or event['amount']!=amount))
        or c.execute('SELECT 1 FROM dbo.WebPayOS WHERE reference_no=? UNION ALL SELECT 1 FROM dbo.CounterPayOS WHERE ref=?',ref,ref).fetchone()):
        c.execute('UPDATE dbo.WebPayOS SET review=1 WHERE code=?',code)
        return 'review'
    t=now()
    c.execute('UPDATE dbo.WebPayOS SET received=?,reference_no=?,review=0 WHERE code=?',t,ref,code)
    c.execute("INSERT dbo.WebEvent VALUES(?,'bank_paid',N'payOS',?)",code,t)
    return 'paid'

def reconcile(db,no,event=None):
    if 10**11 <= no < 10**12:
        import counter_payos
        return counter_payos.reconcile(db,no,event)
    with closing(db.connect()) as conn:
        row=conn.cursor().execute('SELECT link,received FROM dbo.WebPayOS WHERE order_no=?',no).fetchone()
        if not row or (event and event['paymentLinkId']!=row[0]):
            return 'unmatched'
        if row[1]:
            return 'duplicate'
        info=api('/v2/payment-requests/'+row[0])['data']
        with transaction(conn) as c:
            return record(c,no,info,event)

def poll(db):
    while True:
        time.sleep(12)
        try:
            with closing(db.connect()) as conn:
                row=conn.cursor().execute("""SELECT TOP 1 p.order_no FROM dbo.WebPayOS p
                JOIN dbo.WebOrder o ON o.code=p.code WHERE received IS NULL AND o.status='pending'
                AND checked_at<? AND review=0 ORDER BY checked_at""",now()-90000).fetchone()
                if row:
                    conn.cursor().execute('UPDATE dbo.WebPayOS SET checked_at=? WHERE order_no=?',now(),row[0])
                pos=conn.cursor().execute("SELECT TOP 1 order_no FROM dbo.CounterPayOS WHERE state='waiting' AND checked<? ORDER BY checked",now()-60000).fetchone()
                if pos:
                    conn.cursor().execute('UPDATE dbo.CounterPayOS SET checked=? WHERE order_no=?',now(),pos[0])
            if row:
                reconcile(db,row[0])
            if pos:
                reconcile(db,pos[0])
        except Exception:
            time.sleep(30)

def attach(app,db):
    def callback(event):
        return reconcile(db,event['orderCode'],event)
    register_webhook(app,read_credentials()['checksum_key'],callback,'/online-api/payos/webhook')
    @app.get('/online-api/payos/return')
    @app.get('/online-api/payos/cancel')
    def finish_payment():
        from flask import request
        from html import escape
        link=request.args.get('id','')
        number=request.args.get('orderCode','')
        title='Kiểm tra thanh toán'
        text='Quay lại thẻ đơn hàng để xem trạng thái mới nhất.'
        refresh=''
        if re.fullmatch('[a-f0-9]{32}',link) and re.fullmatch('[0-9]{13}',number):
            with closing(db.connect()) as conn:
                row=conn.cursor().execute("""SELECT p.code,p.amount,p.received,p.review,o.status,p.expires
                    FROM dbo.WebPayOS p JOIN dbo.WebOrder o ON o.code=p.code
                    WHERE p.link=? AND p.order_no=?""",link,int(number)).fetchone()
            if row:
                code,amount,received,review,status,expires=row
                text='Đơn '+escape(code)+' · '+format(amount,',').replace(',','.')+' ₫'
                if review:
                    title='Cửa hàng đang đối soát'
                    text+='<br>Không chuyển khoản thêm.'
                elif received:
                    title='Đã nhận thanh toán'
                    text+='<br>Bạn có thể đóng thẻ này và quay lại đơn hàng.'
                elif status=='cancelled' or expires<=now():
                    title='Thanh toán đã đóng'
                else:
                    title='Đang chờ xác nhận từ payOS'
                    text+='<br>Nếu đã chuyển khoản, vui lòng không chuyển lại.'
                    if request.path.endswith('/return'):
                        refresh='<meta http-equiv="refresh" content="10">'
        return Response(f'''<!doctype html><html lang="vi"><meta charset="utf-8">
            <meta name="viewport" content="width=device-width">{refresh}<title>{title} · ATINO</title>
            <main style="margin:12vh auto;padding:26px;max-width:460px;font:16px/1.7 Arial;color:#202020">
            <b style="letter-spacing:4px">ATINO</b><h1 style="font-size:26px">{title}</h1>
            <p>{text}</p></main></html>''',headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer'})
