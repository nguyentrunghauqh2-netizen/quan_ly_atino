"""In-store bank payments. Only the authenticated cashier can finalize a paid cart."""
import json, re, hmac, secrets, time, base64
from uuid import UUID
from contextlib import closing
from flask import session,jsonify
from payos_setup import crypt
from web_orders import now,transaction
import payos_live as pay

def qr_image(value):
    from reportlab.graphics.barcode.qrencoder import QRCode,QRErrorCorrectLevel
    qr=QRCode(None,QRErrorCorrectLevel.M)
    qr.addData(value)
    qr.make()
    size=len(qr.modules)+8
    dots=''.join(f'M{x+4} {y+4}h1v1h-1z' for y,row in enumerate(qr.modules) for x,on in enumerate(row) if on)
    svg=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="{dots}"/></svg>'
    return 'data:image/svg+xml;base64,'+base64.b64encode(svg.encode()).decode()

def new_link(amount):
    if not pay.READY.exists():
        raise ValueError('payOS chưa sẵn sàng.')
    key=pay.read_credentials()['checksum_key']
    no=secrets.randbelow(8*10**11)+10**11
    fields=dict(orderCode=no,amount=amount,description='ATINO Q'+str(no),
                cancelUrl=pay.BASE+'/cancel',returnUrl=pay.BASE+'/return')
    expires=int(time.time())+900
    fields.update(signature=pay.sign(fields,key),expiredAt=expires)
    response=pay.api('/v2/payment-requests',fields)
    data=response['data']
    if (not hmac.compare_digest(pay.sign(data,key),response['signature'])
        or data['orderCode']!=no or data['amount']!=amount or data['currency']!='VND'
        or data['status']!='PENDING' or not re.fullmatch('[a-f0-9]{32}',data['paymentLinkId'])
        or not data['qrCode']):
        raise ValueError('Không xác minh được mã QR.')
    return no,data['paymentLinkId'],expires*1000,data['qrCode']

def record(c,no,info,event=None):
    row=c.execute('SELECT link,amount,state FROM dbo.CounterPayOS WITH(UPDLOCK,HOLDLOCK) WHERE order_no=?',no).fetchone()
    if not row or (event and (event['paymentLinkId']!=row[0] or event['orderCode']!=no)):
        return 'unmatched'
    link,amount,state=row
    if info.get('id')!=link or info.get('orderCode')!=no or info.get('amount')!=amount:
        raise ValueError('Sai mã hoặc số tiền tại quầy.')
    if state in ('paid','done'):
        return 'duplicate'
    status=info.get('status')
    if info.get('amountPaid')==0 and status!='PAID':
        if event:
            raise RuntimeError('Awaiting settlement')
        if status in ('CANCELLED','EXPIRED') and state=='waiting':
            c.execute("UPDATE dbo.CounterPayOS SET state='cancelled' WHERE order_no=?",no)
        return 'unmatched'
    tx=info.get('transactions')
    ref=tx[0].get('reference') if isinstance(tx,list) and len(tx)==1 else None
    if (state!='waiting' or status!='PAID' or info.get('amountPaid')!=amount or info.get('amountRemaining')!=0
        or not isinstance(ref,str) or not re.fullmatch(r'[a-zA-Z0-9._:/-]{1,128}',ref)
        or tx[0].get('amount')!=amount or (event and (event['amount']!=amount or event['reference']!=ref))
        or c.execute('SELECT 1 FROM dbo.CounterPayOS WHERE ref=? UNION ALL SELECT 1 FROM dbo.WebPayOS WHERE reference_no=?',ref,ref).fetchone()):
        c.execute("UPDATE dbo.CounterPayOS SET state='review' WHERE order_no=?",no)
        return 'review'
    c.execute("UPDATE dbo.CounterPayOS SET state='paid',received=?,ref=? WHERE order_no=?",now(),ref,no)
    return 'paid'

def reconcile(db,no,event=None,cancel=False):
    with closing(db.connect()) as conn:
        row=conn.cursor().execute('SELECT link,state FROM dbo.CounterPayOS WHERE order_no=?',no).fetchone()
        if not row or (event and event['paymentLinkId']!=row[0]):
            return 'unmatched'
        if row[1] in ('paid','done'):
            return 'duplicate'
        path='/v2/payment-requests/'+row[0]
        info=pay.api(path)['data']
        if cancel and info.get('status')=='PENDING' and info.get('amountPaid')==0:
            pay.api(path+'/cancel',{})
            info=pay.api(path)['data']
        with transaction(conn) as c:
            return record(c,no,info,event)

def guard(c,data,who,total,number):
    row=c.execute("""SELECT amount,state,payload FROM dbo.CounterPayOS WITH(UPDLOCK,HOLDLOCK)
        WHERE order_no=? AND staff=? AND request_id=?""",number,who,data['requestId']).fetchone() if number else None
    if not row or row[0]!=total or row[1]!='paid' or json.loads(crypt(row[2],True))['sale']!=data:
        raise ValueError('Chưa có giao dịch payOS hợp lệ cho hóa đơn này.')

def attach(app,core,db,quote,shift,trade):
    @app.post('/online-api/counter/<action>')
    @core.login_required
    def counter(action):
        if action not in ('start','status','cancel','resume'):
            return '',404
        who=session['user']['manv']
        data=core.payload()
        rid=data.get('requestId','')
        if action!='resume':
            if not isinstance(rid,str) or not re.fullmatch('sale-[a-f0-9-]{36}',rid):
                raise ValueError('Mã yêu cầu không hợp lệ.')
            UUID(rid[5:])
        with closing(db.connect()) as conn:
            with transaction(conn) as c:
                if action=='resume':
                    row=c.execute("""SELECT TOP 1 request_id FROM dbo.CounterPayOS WHERE staff=?
                        AND state IN ('paid','waiting','review') ORDER BY expires""",who).fetchone()
                    if not row:
                        return jsonify(state='empty')
                    rid=row[0]
                current=c.execute('SELECT order_no,state,checked FROM dbo.CounterPayOS WHERE request_id=? AND staff=?',rid,who).fetchone()
                if not current:
                    if action!='start' or data.get('method')!='Chuyển khoản':
                        raise ValueError('Không tìm thấy yêu cầu chuyển khoản.')
                    if c.execute("SELECT 1 FROM dbo.CounterPayOS WHERE staff=? AND state IN ('waiting','paid','review')",who).fetchone():
                        raise ValueError('Mở lại mục Tạo hóa đơn để xử lý giao dịch trước.')
                    shift(conn,data)
                    result,_=quote(conn,data)
                    amount=int(result['total'])
                    if amount<=0 or amount!=data.get('expectedTotal'):
                        raise ValueError('Vui lòng kiểm tra tổng thanh toán.')
                    no,link,expires,qr=new_link(amount)
                    payload=crypt(json.dumps(dict(qr=qr,sale=data,items=result['items'])).encode())
                    c.execute("""INSERT dbo.CounterPayOS(request_id,staff,order_no,link,amount,payload,expires,state,checked)
                        VALUES(?,?,?,?,?,?,?,'waiting',?)""",rid,who,no,link,amount,payload,expires,now())
                elif current[1]=='waiting' and (action=='cancel' or current[2]<now()-15000):
                    c.execute('UPDATE dbo.CounterPayOS SET checked=? WHERE request_id=?',now(),rid)
                else:
                    current=None
            if current:
                reconcile(db,current[0],cancel=action=='cancel')
            row=conn.cursor().execute("""SELECT order_no,state,invoice,amount,payload,expires FROM dbo.CounterPayOS
                WHERE request_id=? AND staff=?""",rid,who).fetchone()
            no,state,invoice,amount,blob,expires=row
            out=dict(state=state,requestId=rid,total=amount,id=invoice,expires=expires)
            if state=='paid':
                try:
                    saved=trade(json.loads(crypt(blob,True))['sale'],'sale',counter_no=no)
                    out.update(state='done',id=saved['id'])
                except Exception:
                    out.update(state='paid',message='Đã nhận tiền. Chưa lưu được hóa đơn. Kiểm tra ca, giá và tồn kho. Không thu lại.')
            elif state=='waiting' and action in ('start','resume'):
                saved=json.loads(crypt(blob,True))
                out.update(qr=qr_image(saved['qr']),items=saved['items'])
            return jsonify(out)
