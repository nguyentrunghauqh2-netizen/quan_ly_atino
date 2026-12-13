"""Customer storefront and role-aware sign-in on the ATINO server."""
from pathlib import Path
import http.client, base64, hashlib
from functools import lru_cache
import json
import re
import subprocess
import threading
import time
from contextlib import closing
from flask import request, session, jsonify, Response, send_from_directory, redirect

VIEWER = Path(r'D:\VIEWR KHÁCH HÀNG ATINO')
PREFIX = '/online-api/shop'
COOKIE = 'atino_shop'
ACTIONS = {'me','products','addresses','orders','register','login','profile','password','logout','cancel-order','receipt'}
lock = threading.Lock()
worker = None

def connect():
    global worker
    with lock:
        for attempt in range(25):
            conn = http.client.HTTPConnection('127.0.0.1',5002,timeout=16)
            try:
                conn.connect()
                return conn
            except ConnectionRefusedError:
                conn.close()
                if not attempt and (worker is None or worker.poll() is not None):
                    worker = subprocess.Popen([r'C:\Program Files\nodejs\node.exe','viewer-local.cjs'],
                        cwd=VIEWER,creationflags=subprocess.CREATE_NO_WINDOW,
                        stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
                time.sleep(.1)
    raise ConnectionError()

def forward(path, payload=None):
    headers = {'Origin':'http://127.0.0.1:5002','Content-Type':'application/json'}
    token = request.cookies.get(COOKIE,'')
    if re.fullmatch('[a-zA-Z0-9_-]{20,160}',token):
        headers['Cookie']='viewer_atino_5002='+token
    try:
        with closing(connect()) as conn:
            conn.request(request.method,path,payload,headers)
            res=conn.getresponse()
            response=Response(res.read(),status=res.status,content_type=res.getheader('Content-Type','application/json'))
            cookie=res.getheader('Set-Cookie')
            if cookie and cookie.startswith('viewer_atino_5002='):
                val=cookie.split(';')[0].split('=',1)[1]
                response.set_cookie(COOKIE,val,path=PREFIX,max_age=28800 if val else 0,
                    httponly=True,samesite='Strict',secure=request.is_secure)
            if res.status==200 and path in ('/api/viewer/login','/api/viewer/register'):
                session.clear()
            response.headers['Cache-Control']='no-store'
            return response
    except (OSError,http.client.HTTPException):
        return jsonify(error='Chưa kết nối được với cửa hàng. Vui lòng thử lại.'),503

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

    @app.get(PREFIX+'/photo/<model>')
    def shop_photo(model):
        if not re.fullmatch('SP[0-9]{1,8}',model):
            return '',404
        return forward('/catalog-photo/'+model)

    @app.route(PREFIX+'/<action>',methods=['GET','POST'])
    def shop_action(action):
        if action not in ACTIONS:
            return '',404
        if request.method=='GET':
            return forward('/api/viewer/'+action)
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
                    response=jsonify(work=True)
                    response.delete_cookie(COOKIE,path=PREFIX)
                    return response
                if result.status_code!=401:
                    return result
            if '@' not in name and not re.fullmatch(r'[+0-9 .()-]+',name):
                return jsonify(error='Tài khoản hoặc mật khẩu không đúng.'),401
            data={'email' if '@' in name else 'phone':name,'password':data['password']}
        return forward('/api/viewer/'+action,json.dumps(data,ensure_ascii=False).encode())
