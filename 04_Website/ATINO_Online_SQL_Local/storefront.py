"""Customer storefront and role-aware sign-in on the ATINO server."""
import base64, hashlib
from functools import lru_cache
import re
import customer_shop
from flask import request, session, jsonify, Response, send_from_directory, redirect, current_app

VIEWER = customer_shop.ROOT
PREFIX = '/online-api/shop'
COOKIE = 'atino_shop'
ACTIONS = {'me','products','addresses','orders','register','login','profile','password','logout','cancel-order','receipt'}

def shop_response(action, catalog, order, payload=None):
    try:
        data, val = customer_shop.handle(action, request.cookies.get(COOKIE,''), payload, catalog, order)
    except customer_shop.Invalid as exc:
        return jsonify(error=str(exc)), exc.status
    except Exception:
        current_app.logger.exception('Customer request failed: %s',action)
        return jsonify(error='Chưa kết nối được với cửa hàng. Vui lòng thử lại.'),503
    # Keep the catalog color order used by saved product links.
    response = Response(customer_shop.encode(data), mimetype="application/json")
    if val is not None:
        response.set_cookie(COOKIE, val, path=PREFIX, max_age=customer_shop.SESSION_SECONDS if val else 0,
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

def attach(app,dist,login,core,catalog,order):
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
        response = app.make_response(shop_response('me',catalog,order))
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
            return shop_response(action,catalog,order)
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
        return shop_response(action,catalog,order,data)
