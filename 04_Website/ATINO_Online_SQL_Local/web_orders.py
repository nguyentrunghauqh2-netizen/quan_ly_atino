"""Đơn COD dùng chung bộ đếm HD và một tồn vật lý."""
import json, time, re, hmac, hashlib
from contextlib import closing, contextmanager
from flask import request, session, jsonify
from code_policy import CodePolicy

FLOW={'pending':['approved','cancelled'],'approved':['shipping','cancelled'],
      'shipping':['delivered','failed'],'failed':['returned'],'delivered':['paid']}
def now():
    return time.time_ns()//1000000

@contextmanager
def transaction(conn):
    """Khóa luồng đơn online trong phạm vi một giao dịch SQL cục bộ."""
    c=conn.cursor()
    c.execute("""SET XACT_ABORT ON; SET NOCOUNT ON; BEGIN TRAN;
        DECLARE @r int;
        EXEC @r=sp_getapplock @Resource='atino.cod',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=6000;
        IF @r<0 THROW 51002,'Busy',1;""")
    try:
        yield c
        c.execute("COMMIT")
    except Exception:
        c.execute("IF @@TRANCOUNT>0 ROLLBACK")
        raise

class Orders:
    def __init__(self,conn,rows,prices):
        self.conn,self.rows,self.prices=conn,rows,prices

    def read(self,where='',args=(),staff=False):
        """Đọc đầu đơn và dòng hàng cùng phạm vi chủ sở hữu."""
        source=' FROM dbo.WebOrder o '+where
        data=self.rows(self.conn,'SELECT o.code,customer,created,delivery,total,fee,status,paid_at'+source+' ORDER BY created DESC',*args)
        if not data:
            return []
        lookup={}
        for d in data:
            d['delivery']=json.loads(d['delivery'])
            d.update(items=[],history=[],payment='COD',shippingFee=d['fee'],grandTotal=d['total']+d['fee'])
            lookup[d['code']]=d
            del d['customer']
        for pay in self.rows(self.conn,'SELECT p.code,p.link,p.received,p.review,p.expires FROM dbo.WebPayOS p JOIN dbo.WebOrder o ON o.code=p.code '+where,*args):
            order=lookup.get(pay['code'])
            if not order:
                continue
            order.update(payment='payOS',bankPaid=pay['received'],bankReview=bool(pay['review']))
            order['expiresAt']=pay['expires']
            if not staff and not pay['received'] and not pay['review'] and order['status']=='pending' and pay['expires']>now():
                order['checkoutUrl']='https://pay.payos.vn/web/'+pay['link']
        for line in self.rows(self.conn,'SELECT l.* FROM dbo.WebLine l JOIN dbo.WebOrder o ON o.code=l.code '+where,*args):
            d=lookup.get(line.pop('code'))
            line['code']=line.pop('product')
            if not staff:
                del line['variant']
            if d:
                d['items'].append(line)
        for event in self.rows(self.conn,'SELECT e.* FROM dbo.WebEvent e JOIN dbo.WebOrder o ON o.code=e.code '+where+' ORDER BY seq',*args):
            d=lookup.get(event.pop('code'))
            if not staff:
                del event['actor']
            if d:
                d['history'].append(event)
        return data

    def create(self,c,b):
        """Đối chiếu giá, khóa tồn, lưu yêu cầu duy nhất và giữ số lượng."""
        rid=b['requestId']
        if not re.fullmatch('[a-f0-9-]{36}',rid):
            raise ValueError('Yêu cầu không hợp lệ.')
        fp=hashlib.sha256(json.dumps(b,sort_keys=True).encode()).hexdigest()
        old=c.execute('SELECT code,fingerprint FROM dbo.WebOrder WHERE request_id=?',rid).fetchone()
        if old:
            if old[1]!=fp:
                raise ValueError('Yêu cầu đã được sử dụng.')
            return old[0]
        if not 1<=len(b['items'])<=100:
            raise ValueError('Kiểm tra lại giỏ hàng.')
        code=CodePolicy.allocate(c,'HD')
        price=self.prices(self.conn)
        total=0
        lines={}
        for line in b['items']:
            model=line['model']
            matches=c.execute("""SELECT v.MACTSP,v.SLTON,p.TENSP,p.GIABAN FROM dbo.CHI_TIET_SAN_PHAM v WITH(UPDLOCK,HOLDLOCK)
            JOIN dbo.SAN_PHAM p WITH(HOLDLOCK) ON p.MASP=v.MASP JOIN dbo.MAU_SAC m ON m.MAMS=v.MAMS
            JOIN dbo.KICH_CO k ON k.MAKC=v.MAKC WHERE v.MASP=? AND m.TENMS=? AND k.TENKC=?""",
            model,line['color'],line['size']).fetchall()
            if len(matches)!=1:
                raise ValueError('Màu hoặc cỡ đã thay đổi.')
            variant,stock,name,listed=matches[0]
            reserved=c.execute('SELECT reserved FROM dbo.WebReserved WHERE variant=?',variant).fetchone()
            qty=line['qty']
            if variant in lines or type(qty)!=int or not 1<=qty<=stock-(reserved[0] if reserved else 0):
                raise ValueError('Số lượng có thể bán đã thay đổi. Vui lòng kiểm tra giỏ hàng.')
            unit=int(price(model,listed))
            if unit!=line['price']:
                raise ValueError('Giá đã thay đổi.')
            total+=unit*qty
            lines[variant]=(code,variant,line['code'],name,line['color'],line['size'],qty,unit)
        t=now()
        c.execute("""INSERT dbo.WebOrder(code,request_id,fingerprint,customer,created,delivery,total,fee,status)
        VALUES(?,?,?,?,?,?,?,30000,'pending')""",code,rid,fp,b['customer'],t,json.dumps(b['delivery'],ensure_ascii=False),total)
        for values in lines.values():
            c.execute('INSERT dbo.WebLine VALUES(?,?,?,?,?,?,?,?)',*values)
        c.execute("INSERT dbo.WebEvent VALUES(?,'pending',N'Khách hàng',?)",code,t)
        if b.get('payment')=='payOS':
            from payos_live import start
            start(c,code,total)
        return code

    def transition(self,c,code,event,actor,customer=None):
        """Kiểm tra trạng thái trước khi chuyển, xuất hoặc hoàn tồn đúng một lần."""
        row=c.execute('SELECT status,paid_at,customer FROM dbo.WebOrder WITH(UPDLOCK,HOLDLOCK) WHERE code=?',code).fetchone()
        if (not row or row[1]!=None or event not in FLOW.get(row[0],[]) or
            (customer is not None and (row[2]!=customer or row[0]!='pending' or event!='cancelled'))):
            raise ValueError('Không thể thực hiện. Vui lòng tải lại đơn.')
        t=now()
        bank=c.execute('SELECT received,link,review FROM dbo.WebPayOS WHERE code=?',code).fetchone()
        if bank:
            if event=='paid' or bank[2] or (event=='cancelled' and bank[0]) or (event!='cancelled' and not bank[0]):
                raise ValueError('Vui lòng kiểm tra thanh toán payOS trước khi xử lý.')
            if event=='cancelled':
                from payos_live import api
                result=api('/v2/payment-requests/'+bank[1]+'/cancel',{})['data']
                if result.get('id')!=bank[1] or result.get('status')!='CANCELLED' or result.get('amountPaid')!=0:
                    raise ValueError('Chưa xác nhận được việc hủy thanh toán.')
        if event=='paid':
            c.execute('UPDATE dbo.WebOrder SET paid_at=? WHERE code=?',t,code)
        else:
            c.execute('UPDATE dbo.WebOrder SET status=? WHERE code=?',event,code)
            if bank and event=='delivered':
                c.execute('UPDATE dbo.WebOrder SET paid_at=? WHERE code=?',t,code)
            if bank and event=='returned':
                c.execute('UPDATE dbo.WebPayOS SET review=1 WHERE code=?',code)
        if event in ('shipping','returned'):
            sign=-1 if event=='shipping' else 1
            for variant,qty in c.execute('SELECT variant,qty FROM dbo.WebLine WHERE code=? ORDER BY variant',code).fetchall():
                result=c.execute("""UPDATE dbo.CHI_TIET_SAN_PHAM SET SLTON=SLTON+? WHERE MACTSP=? AND SLTON+?>=0;
                SELECT @@ROWCOUNT""",sign*qty,variant,sign*qty).fetchone()
                if result[0]!=1:
                    raise ValueError('Không thể cập nhật tồn kho.')
        c.execute('INSERT dbo.WebEvent VALUES(?,?,?,?)',code,event,actor,t)

    def viewer(self,c,op,b):
        """Chỉ phục vụ backend Viewer đã xác thực."""
        owner=b.get('customer')
        if op=='alias':
            mapping={}
            for alias in b['aliases']:
                if not re.fullmatch('ATN[0-9]{3,12}',alias):
                    raise ValueError('Sai mã cũ.')
                row=c.execute('SELECT code FROM dbo.WebAlias WHERE old_code=?',alias).fetchone()
                if not row:
                    code=CodePolicy.allocate(c,'HD')
                    c.execute('INSERT dbo.WebAlias VALUES(?,?)',alias,code)
                mapping[alias]=row[0] if row else code
            return mapping
        if op=='create':
            code=self.create(c,b)
            return self.read('WHERE o.code=?',(code,))[0]
        if op=='receipt':
            data=self.read('WHERE o.request_id=? AND ISNULL(o.customer,-1)=?',(b['requestId'],owner or -1))
            if not data:
                raise ValueError('Không tìm thấy đơn.')
            result={k:data[0][k] for k in ('code','total','status','shippingFee','grandTotal','payment','bankPaid','bankReview','checkoutUrl','expiresAt') if k in data[0]}
            if result.get('checkoutUrl'):
                from payos_live import receipt_instructions
                receipt_instructions(self.conn,result)
            return result
        if type(owner)!=int or owner<1:
            raise ValueError('Cần đăng nhập.')
        if op=='list':
            return dict(orders=self.read('WHERE o.customer=?',(owner,)))
        if op=='cancel':
            self.transition(c,b['code'],'cancelled','Khách hàng',owner)
            return dict(status='cancelled')
        raise ValueError('Yêu cầu không hợp lệ.')

def attach(app,core,db,rows,prices,secret):
    """Đăng ký hai lối truy cập riêng cho máy chủ Viewer và quản lý."""
    @app.post('/store-display/cod/<op>')
    def bridge(op):
        if (not secret or len(secret)<32 or request.remote_addr!='127.0.0.1' or request.headers.get('Origin')
            or not hmac.compare_digest(request.headers.get('X-Atino-Key',''),secret)):
            return '',403
        with closing(db.connect()) as conn, transaction(conn) as c:
            result=Orders(conn,rows,prices).viewer(c,op,request.get_json())
        return jsonify(result),200,{'Cache-Control':'no-store'}

    @app.get('/online-api/web-orders/version')
    @core.login_required
    def order_version():
        if session['user']['vaitro'] not in ('QUAN_LY','NHAN_VIEN'):
            return '',403
        with closing(db.connect()) as conn:
            seq=conn.cursor().execute('SELECT ISNULL(MAX(seq),0) FROM dbo.WebEvent').fetchval()
            return jsonify(seq=seq),200,{'Cache-Control':'no-store'}

    @app.post('/online-api/web-orders')
    @core.login_required
    def manage_order():
        b=request.get_json()
        user=session['user']
        if user['vaitro'] not in ('QUAN_LY','NHAN_VIEN'):
            return '',403
        with closing(db.connect()) as conn, transaction(conn) as c:
            Orders(conn,rows,prices).transition(c,b['code'],b['event'],user['manv']+' · '+user['tennv'])
        return jsonify(ok=True)

def add_sales(state,documents,conn,rows,manager):
    """Hiện đơn đã duyệt hoặc đã nhận tiền qua payOS. Chỉ tiền hàng đã thu mới là doanh thu."""
    if manager or state.get("user",{}).get("role")=="employee":
        orders=Orders(conn,rows,None).read(staff=True)
        state['webOrders']=orders
        for order in orders:
            approved=next((e for e in order['history'] if e['event']=='approved'),None)
            # Receiving a bank transfer does not approve or dispatch the order.
            bank=order.get('bankPaid')
            if not approved and not bank:
                continue
            paid=bank or order['paid_at']
            review=bool(order.get('bankReview'))
            confirmed=bool(paid and not review)
            items=[dict(code=l['variant'],name=l['name'],size=l['size'],qty=l['qty'],unitPrice=l['price'],
                        lineTotal=l['price']*l['qty'],paidTotal=l['price']*l['qty']) for l in order['items']]
            documents.append(dict(type='sale',id=order['code'],channel='online',method='Chuyển khoản' if order['payment']=='payOS' else 'COD',items=items,
                when=paid or approved['at_ms'],employeeName=approved['actor'] if approved else 'payOS',employeeId='',shiftId='',
                customerName=order['delivery']['name'],total=order['total'] if confirmed else 0,
                collected=order['grandTotal'] if paid else 0,shippingFee=order['fee'],bankReview=review,
                gross=order['total'],discount=0,subtotal=order['total'],cashAdjustment=0,
                paymentStatus='review' if review else 'confirmed' if confirmed else 'unpaid',webStatus=order['status']))
