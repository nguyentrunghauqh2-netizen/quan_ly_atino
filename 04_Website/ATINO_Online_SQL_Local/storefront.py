"""Customer storefront and role-aware sign-in on the ATINO server."""
from pathlib import Path
import base64, hashlib
from functools import lru_cache
import json
import re
import subprocess
import threading
import uuid
from concurrent.futures import Future
from flask import request, session, jsonify, Response, send_from_directory, redirect

VIEWER = Path(r'D:\VIEWR KHÁCH HÀNG ATINO')
PREFIX = '/online-api/shop'
COOKIE = 'atino_shop'
ACTIONS = {'me','products','addresses','orders','register','login','profile','password','logout','cancel-order','receipt'}
lock = threading.Lock()
worker = None

class ShopWorker:
    """One private child per server, with a separate reply for each request."""
    def __init__(self):
        self.process = subprocess.Popen(
            [r'C:\Program Files\nodejs\node.exe', 'viewer-local.cjs', '--stdio'],
            cwd=VIEWER, creationflags=subprocess.CREATE_NO_WINDOW,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        self.pending = {}
        self.guard = threading.Lock()
        self.write_lock = threading.Lock()
        threading.Thread(target=self.read_replies, daemon=True).start()

    def read_replies(self):
        try:
            for line in self.process.stdout:
                reply = json.loads(line)
                with self.guard:
                    waiting = self.pending.pop(reply['id'], None)
                if waiting:
                    waiting.set_result(reply)
        finally:
            if self.process.poll() is None:
                self.process.terminate()
            with self.guard:
                for waiting in self.pending.values():
                    waiting.set_exception(ConnectionError())
                self.pending.clear()

    def call(self, message):
        key = uuid.uuid4().hex
        line = json.dumps(dict(message, id=key), allow_nan=False).encode() + b'\n'
        waiting = Future()
        with self.guard:
            self.pending[key] = waiting
        try:
            with self.write_lock:
                self.process.stdin.write(line)
                self.process.stdin.flush()
            return waiting.result(timeout=25)
        finally:
            # Never replay an interrupted purchase.
            with self.guard:
                self.pending.pop(key, None)


def forward(action, payload=None):
    global worker
    token = request.cookies.get(COOKIE, '')
    if not re.fullmatch('[a-zA-Z0-9_-]{20,160}', token):
        token = ''
    try:
        with lock:
            if worker is None or worker.process.poll() is not None:
                worker = ShopWorker()
            current = worker
        reply = current.call(dict(method=request.method, action=action, token=token, body=payload))
    except (OSError, TimeoutError, ValueError):
        return jsonify(error='Chưa kết nối được với cửa hàng. Vui lòng thử lại.'), 503
    response = jsonify(reply['data'])
    response.status_code = reply['status']
    if 'newToken' in reply:
        val = reply['newToken']
        response.set_cookie(COOKIE, val, path=PREFIX, max_age=28800 if val else 0,
                            httponly=True, samesite='Strict', secure=request.is_secure)
    # The hosted proxy folds multiple Set-Cookie headers into one. Never
    # combine a new session with an expiry for the other role.
    if response.status_code == 200 and action in ('login', 'register') and session:
        response.status_code = 303
        response.headers['Location'] = PREFIX + '/finish-customer'
    response.headers['Cache-Control'] = 'no-store'
    return response

@lru_cache(maxsize=1)
def storefront_content(version):
    assets={}
    def extract(match):
        raw=base64.b64decode(match[1],validate=True)
        name=hashlib.sha256(raw).hexdigest()+'.png'
        assets[name]=raw
        return '/assets/shop/'+name
    html=(VIEWER/'ATINO-Viewer.html').read_text('utf8')
    return re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]{100000,})',extract,html),assets

def content():
    return storefront_content((VIEWER/'ATINO-Viewer.html').stat().st_mtime_ns)

def attach(app,dist,login,core):
    @app.get('/assets/shop/<name>')
    def storefront_image(name):
        raw=content()[1].get(name)
        if not raw:
            return '',404
        return Response(raw,mimetype='image/png',headers={'Cache-Control':'public,max-age=604800,immutable'})

    def home():
        if request.args.get('work')=='1':
            core.refresh_user()
            if session.get('user',{}).get('vaitro') not in ('QUAN_LY','NHAN_VIEN'):
                return redirect('/#/dang-nhap')
            response=send_from_directory(dist,'index.html')
        else:
            response=Response(content()[0],mimetype='text/html')
        response.headers['Cache-Control']='private, no-store'
        return response
    app.view_functions['index']=home

    @app.get(PREFIX+'/finish-customer')
    def finish_customer():
        response = app.make_response(forward('me'))
        if response.status_code == 200 and response.get_json().get('user'):
            session.clear()
            return response
        return jsonify(error='Không thể xác nhận phiên khách hàng. Vui lòng thử lại.'), 503

    @app.get(PREFIX+'/finish-work')
    def finish_work():
        if not session.get('user'):
            return jsonify(error='Không thể xác nhận phiên làm việc.'), 401
        response = jsonify(work=True)
        response.delete_cookie(COOKIE, path=PREFIX)
        response.headers['Cache-Control'] = 'no-store'
        return response

    @app.route(PREFIX+'/<action>',methods=['GET','POST'])
    def shop_action(action):
        if action not in ACTIONS:
            return '',404
        if request.method=='GET':
            return forward(action)
        if not request.is_json or not request.content_length or request.content_length>24576:
            return jsonify(error='Dữ liệu không hợp lệ.'),400
        if request.headers.get('Origin') and request.headers['Origin'] not in (
            'http://127.0.0.1:5001','http://localhost:5001','https://htqlatinohue.dvfbnth-9878.chatgpt.site'):
            return '',403
        data=request.get_json()
        if not isinstance(data,dict):
            return '',400
        if action=='login':
            name=data.get('username')
            if not isinstance(name,str) or not name.strip() or not isinstance(data.get('password'),str):
                return jsonify(error='Vui lòng nhập tài khoản và mật khẩu.'),400
            name=name.strip()
            if len(name)<=80:
                result=app.make_response(login())
                if result.status_code==200:
                    if request.cookies.get(COOKIE):
                        return redirect(PREFIX+'/finish-work', code=303)
                    return jsonify(work=True)
                if result.status_code!=401:
                    return result
            if '@' not in name and not re.fullmatch(r'[+0-9 .()-]+',name):
                return jsonify(error='Tài khoản hoặc mật khẩu không đúng.'),401
            data={'email' if '@' in name else 'phone':name,'password':data['password']}
        return forward(action,data)
