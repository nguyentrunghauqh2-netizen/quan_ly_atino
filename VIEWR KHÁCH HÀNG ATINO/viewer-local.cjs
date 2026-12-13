
'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const crypto=require('node:crypto');
const scrypt=require('node:util').promisify(crypto.scrypt);
const testing=process.argv.includes('--preview');
const file=path.join(__dirname,testing?'Viewer-preview.html':'ATINO-Viewer.html');
const catalog=JSON.parse(fs.readFileSync(file,'utf8').split('<script type="application/json" id="catalog-data">')[1].split('</script>')[0]);
const samples=JSON.parse(fs.readFileSync(file,'utf8').split('<script type="application/json" id="samples">')[1].split('</script>')[0]);
const db=new DatabaseSync(testing?':memory:':path.join(__dirname,'viewer-customers.sqlite'));
db.exec(`PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS customers (
 id INTEGER PRIMARY KEY, phone TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
 birthday TEXT NOT NULL DEFAULT '', salt TEXT NOT NULL, digest TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY, customer INTEGER NOT NULL REFERENCES customers(id),
 created INTEGER NOT NULL, items TEXT NOT NULL);`);
function contacts(data,register=false){
 const email=String(data.email??'').trim().toLowerCase();
 const raw=String(data.phone??'').trim();
 const phone=raw.replace(/[\s.-]/g,'').replace(/^\+84/,'0');
 if(!raw&&!email)throw Error('Nhập email hoặc số điện thoại.');
 if(raw&&!/^0[35789]\d{8}$/.test(phone))throw Error('Vui lòng nhập số điện thoại di động Việt Nam hợp lệ.');
 const [local,domain]=email.split('@');
 if(email&&(email.length>254||local.length>64||local.startsWith('.')||local.endsWith('.')||local.includes('..')||
 !/^[a-z0-9.!#$%&'*+\/=?^_\x60{|}~-]+@[a-z0-9.-]+$/.test(email)||!domain.includes('.')||
 domain.split('.').some(x=>!/^([a-z0-9]|[a-z0-9][a-z0-9-]{0,61}[a-z0-9])$/.test(x))||/^\d+$/.test(domain.split('.').at(-1))))throw Error('Vui lòng nhập địa chỉ email hợp lệ.');
 if(register&&email&&!email.endsWith('.com'))throw Error('Email đăng ký phải kết thúc bằng .com.');
 return {phone:phone||null,email:email||null};
}
if(!db.prepare("PRAGMA table_info(customers)").all().some(c=>c.name==='email')){
 if(!testing){
  const backup=path.join(__dirname,'Sao-luu-Gmail-1312','viewer-before.sqlite');
  if(fs.existsSync(backup))throw Error('Backup already exists. Check migration first.');
  db.prepare('VACUUM INTO ?').run(backup);
 }
 db.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE');
 try{
  db.exec(`CREATE TABLE customers_next(
   id INTEGER PRIMARY KEY, phone TEXT UNIQUE, name TEXT NOT NULL,
   birthday TEXT NOT NULL DEFAULT '', salt TEXT NOT NULL, digest TEXT NOT NULL,
   email TEXT COLLATE NOCASE UNIQUE, CHECK(phone IS NOT NULL OR email IS NOT NULL));
  INSERT INTO customers_next(id,phone,name,birthday,salt,digest)
   SELECT id,phone,name,birthday,salt,digest FROM customers;`);
  if(db.prepare('SELECT * FROM customers EXCEPT SELECT id,phone,name,birthday,salt,digest FROM customers_next').get())throw Error('Customer migration mismatch');
  db.exec('DROP TABLE customers; ALTER TABLE customers_next RENAME TO customers;');
  if(db.prepare('PRAGMA foreign_key_check').get()||db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Invalid migration');
  db.exec('COMMIT');
 }catch(err){db.exec('ROLLBACK');throw err;}
 finally{db.exec('PRAGMA foreign_keys=ON');}
}
function setupOrders(){
 db.exec(`CREATE TABLE IF NOT EXISTS pending_orders(
 id INTEGER PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL,
 code TEXT UNIQUE NOT NULL, customer INTEGER REFERENCES customers(id),
 created INTEGER NOT NULL, items TEXT NOT NULL, total INTEGER NOT NULL CHECK(total>0),
 delivery TEXT NOT NULL, payment TEXT NOT NULL DEFAULT 'COD', status TEXT NOT NULL DEFAULT 'pending')`);
}
setupOrders();
// Đơn cũ trong orders có số riêng đứng trước các đơn COD.
// Giữ mã gốc để đối chiếu, dùng cùng mã ATN khi xem, đặt lại yêu cầu và hủy.
db.exec(`CREATE TEMP VIEW viewer_orders AS
 SELECT *, CASE WHEN code GLOB 'ATN[0-9]*' THEN code
 ELSE printf('ATN%03d',id+(SELECT coalesce(max(id),0) FROM orders)) END AS public_code
 FROM pending_orders`);
const SHIPPING_FEE=30000;
if(!db.prepare("PRAGMA table_info(pending_orders)").all().some(c=>c.name==='shipping_fee'))
 db.exec('ALTER TABLE pending_orders ADD COLUMN shipping_fee INTEGER CHECK(shipping_fee>=0)');
function amounts(row){
 const shippingFee=row.shipping_fee??null;
 return {shippingFee,grandTotal:shippingFee===null?null:row.total+shippingFee};
}
db.exec(`CREATE TABLE IF NOT EXISTS address_book(
 id INTEGER PRIMARY KEY AUTOINCREMENT,customer INTEGER NOT NULL REFERENCES customers(id),
 delivery TEXT NOT NULL,preferred INTEGER NOT NULL DEFAULT 0 CHECK(preferred IN(0,1)));
 CREATE UNIQUE INDEX IF NOT EXISTS single_preferred ON address_book(customer) WHERE preferred=1;
 CREATE TABLE IF NOT EXISTS cancelled_legacy(order_id INTEGER PRIMARY KEY REFERENCES orders(id),cancelled_at INTEGER NOT NULL);`);


function deliveryData(body){
 const fail=error=>({error});
  const delivery={};
 for(const [k,min,max] of [['name',2,70],['phone',1,22],['email',0,254],['address',3,250],['note',0,600]]){
  const v=body.delivery?.[k]??'';
  if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)return fail('Vui lòng kiểm tra thông tin giao hàng.');
  delivery[k]=v.trim();
 }
 const province=regions.find(x=>x.id===body.delivery.provinceId);
 const district=province?.children.find(x=>x.id===body.delivery.districtId);
 const ward=district?.children.find(x=>x.id===body.delivery.wardId);
 if(!district||(district.children.length?!ward:body.delivery.wardId!=null))return fail('Khu vực giao hàng không hợp lệ. Hãy chọn lại từ danh sách.');
 Object.assign(delivery,{province:province.name,district:district.name,area:ward?.name||'',provinceId:province.id,districtId:district.id,wardId:ward?.id??null});
 try{Object.assign(delivery,contacts(delivery));}catch(e){return fail(e.message)}
 if(!delivery.phone)return fail('Cần số điện thoại giao hàng.');

 return delivery;
}
function addresses(id){
 return db.prepare('SELECT id,preferred,delivery FROM address_book WHERE customer=? ORDER BY preferred DESC,id DESC').all(id)
  .map(row=>({...JSON.parse(row.delivery),id:row.id,preferred:!!row.preferred}));
}
function editAddress(body,owner,send,fail){
 const {op,id}=body;
 if(!['add','edit','default','delete'].includes(op))return fail('Thao tác không hợp lệ.');
 let data;
 if(op==='add'||op==='edit'){
  data=deliveryData(body);
  if(data.error)return fail(data.error);
  delete data.email;delete data.note;
 }
 db.exec('BEGIN IMMEDIATE');
 try{
  const rows=addresses(owner);
  const previous=rows.find(row=>row.id===id);
  if(op!=='add'&&!previous){db.exec('ROLLBACK');return fail('Không tìm thấy địa chỉ.',404)}
  if(op==='delete'){
   db.prepare('DELETE FROM address_book WHERE id=? AND customer=?').run(id,owner);
   if(previous.preferred&&rows.length>1)db.prepare('UPDATE address_book SET preferred=1 WHERE customer=? AND id=?').run(owner,rows.find(x=>x.id!==id).id);
  }else{
   const preferred=Number(!rows.length||op==='default'||body.preferred===true||!!previous?.preferred);
   if(preferred)db.prepare('UPDATE address_book SET preferred=0 WHERE customer=?').run(owner);
   if(op==='add')db.prepare('INSERT INTO address_book(customer,delivery,preferred) VALUES(?,?,?)').run(owner,JSON.stringify(data),preferred);
   if(op==='edit')db.prepare('UPDATE address_book SET delivery=?,preferred=? WHERE customer=? AND id=?').run(JSON.stringify(data),preferred,owner,id);
   if(op==='default')db.prepare('UPDATE address_book SET preferred=1 WHERE customer=? AND id=?').run(owner,id);
  }
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e}
 return send({addresses:addresses(owner)});
}
function cancelOrder(body,owner,send,fail){
 if(body.confirm!==true)return fail('Vui lòng xác nhận hủy đơn.');
 let result;
 if(typeof body.code==='string'&&body.code){
  result=db.prepare("UPDATE pending_orders SET status='cancelled' WHERE id IN (SELECT id FROM viewer_orders WHERE public_code=? OR code=?) AND customer=? AND status='pending'").run(body.code,body.code,owner);
 }else if(Number.isSafeInteger(body.id)){
  result=db.prepare('INSERT OR IGNORE INTO cancelled_legacy(order_id,cancelled_at) SELECT id,? FROM orders WHERE id=? AND customer=?').run(Date.now(),body.id,owner);
 }
 if(!result?.changes)return fail('Không thể hủy đơn này. Vui lòng kiểm tra lại trạng thái.',409);
 return send({status:'cancelled'});
}
const regions=JSON.parse(fs.readFileSync(file,'utf8').split('<script type="application/json" id="vn63">')[1].split('</script>')[0]);
// Liên kết mã giỏ cũ với mẫu thật. Không tái sử dụng mã giỏ cho mẫu khác.
const binding={"SP011":{"code":"SP011","hash":"4F93C040783882E3D19571D2E70FA250AC2D840BAC4E9304382819A91424DA64"},"SP012":{"code":"SP012","hash":"A4478B137AC80C5D866EDD3A5A3A3CD0A35453B0B4BD17C9D4453732DD647BCD"},"SP013":{"code":"SP013","hash":"DF601D6D796C75376B88F22A9C00A0483B10564E6488451863910D18131CCA9E"},"SP028":{"code":"SP006","hash":"6FC1F34C9DD3B1B792852163B8E31922F25EC9261C67F9DBB58CF386D6089E53"},"SP026":{"code":"SP001","hash":"5A207933A56DAC58512EE1E94FAFD9F41D71B9B7D070BFBDB789C2F16D4D6183"},"SP029":{"code":"SP007","hash":"BABA19DB36E1311C8E59C649CD3C12B6D1BBA795BB466DF7C9D356AE0409AA4C"},"SP027":{"code":"SP005","hash":"B9ABF52FD164FA940595CCB432CDFBEB51C4E63A23E3DF87F747033F99ACFAD3"},"SP030":{"code":"SP008","hash":"C1BE3395989FFD58D2F426023C77F14C06064630F056B375E6404DE9D17EF4E4"},"SP014":{"code":"SP014","hash":"609E3613B9DB3958E5197AA6B6082E0B34114A60C373B80EB2659F898C5A00D9"},"SP015":{"code":"SP015","hash":"E5E8B5BA1D37CEB4D628C2CFE691CC75E4F89F584AF0C30A6357F38920E7DE7C"},"SP016":{"code":"SP016","hash":"5AF63F15D8F2043E31D4FC2A31B63B6B5891F0DE60E54787457050660957D431"},"SP017":{"code":"SP017","hash":"53177D6A5A0654466BF9B5D4EFD7BB0AF9E35D1314D5EE270890DDDF843FD7F4"},"SP018":{"code":"SP018","hash":"9CC6E1D06A97000D6ABED0842BF5730F4E6A8A1B6959C34FE854A698D225EBC0"},"SP019":{"code":"SP019","hash":"86F7A98517C7EEE8E959FF55B3DC53A898332580F4F5625C6653762ED9A96DCC"},"SP020":{"code":"SP020","hash":"DEB31F582A6558D73C34B1587BA17BFB842AC285F061DFBAA6FB22A5BD46DB03"},"SP021":{"code":"SP021","hash":"E4D88F53A4E03889B2F1CEB28AB2DF05697C7D629CE434F6FD13B2E1157A49CE"},"SP022":{"code":"SP022","hash":"33C2E4B5DDC1725CA85B4DC617F2CABDD9B3BC7FDE1DF58FC29D9ED41376B27F"},"SP023":{"code":"SP023","hash":"F687F109C44CA1DDE23798F03DEDD1DC9A4281B7A801C9385853A91DF327EA31"},"SP024":{"code":"SP024","hash":"88DD031F0F233C6B487FF5A3BA4827882E2B7A5C377C7906C158D994340653D9"}};
const sizeRank=['XXS','XS','S','M','L','XL','XXL','2XL','3XL','4XL','5XL','Một cỡ'];
const sortSize=(a,b)=>(sizeRank.includes(a)?sizeRank.indexOf(a):100)-(sizeRank.includes(b)?sizeRank.indexOf(b):100)||a.localeCompare(b,'vi',{numeric:true});
const basic=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replaceAll('đ','d');
function groupOf(type){
 const t=basic(type);
 if(/^(quan|vay)/.test(t))return 'quan';
 if(/(khoac|ao ni|len|hoodie|ao am|dai tay|cardigan|ao gio|thu dong)/.test(t))return 'ao-thu-dong';
 return /^(ao|so mi|polo|thun|bo )/.test(t)?'ao-xuan-he':'phu-kien';
}
const backend=testing?'http://127.0.0.1:'+Number(process.env.TEST_COD_PORT):'http://127.0.0.1:5001';
async function cod(action,payload){
 const key=testing?process.env.ATINO_COD_KEY:fs.readFileSync(String.raw`D:\QUẢN LÝ ATINO\04_Website\.cod-key`,'utf8').trim();
 if(!key||key.length<32)throw Error('offline');
 const r=await fetch(backend+'/store-display/cod/'+action,{method:'POST',headers:{'X-Atino-Key':key,'Content-Type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(9000)});
 if(!r.ok)throw Error('order');
 return r.json();
}
async function legacyAliases(){
 const aliases=db.prepare("SELECT printf('ATN%03d',id) AS a FROM orders UNION SELECT public_code FROM viewer_orders").all().map(x=>x.a);
 return aliases.length?cod('alias',{aliases:aliases.sort((a,b)=>Number(a.slice(3))-Number(b.slice(3)))}):{};
}
async function source(route){
 const r=await fetch(backend+'/store-display/'+route,{headers:{'X-Atino-Catalog':'viewer'},redirect:'error',signal:AbortSignal.timeout(4500)});
 if(!r.ok)throw Error('catalog');
 return r;
}
async function liveItems(){
 const {products}=await (await source('catalog')).json();
 const typeLinks=new Map(),out=[];
 for(const row of products){
  const {model,name,category:type,price,listed,variants,image}=row;
  if(!/^SP\d{1,8}$/.test(model)||!Number.isSafeInteger(price)||price<0||!Array.isArray(variants))throw Error('catalog');
  const bindingRow=binding[model],sample=bindingRow&&samples.find(x=>x.code===bindingRow.code);
  const code=sample?.code||'QL-'+model,slug=sample?.slug||model.toLowerCase();
  const group=groupOf(type);
  const sizes=[...new Set(variants.map(v=>v[1]))].sort(sortSize);
  const stock=Object.create(null);
  const colors=[...new Set(variants.map(v=>v[0]))];
  for(const c of [...(sample?Object.keys(sample.stock):[]),...colors])if(colors.includes(c))stock[c]=sizes.map(()=>null);
  for(const [c,z,n] of variants){
   if(!Number.isSafeInteger(n)||n<0||stock[c][sizes.indexOf(z)]!==null)throw Error('variant');
   stock[c][sizes.indexOf(z)]=n;
  }
  if(!colors.length)continue;
  out.push({model,code,name,type,slug,group,sizes,stock,price,was:listed>price?listed:null,
   image:image&&(image!==bindingRow?.hash||sample?.name!==name)?image:'',seed:!!sample&&!!image&&sample.name===name,
   desc:sample?.name===name?sample.desc:type});
 }
 for(const p of [...out].sort((a,b)=>Number(a.code.startsWith('QL-'))-Number(b.code.startsWith('QL-')))){
  const k=p.group+'/'+p.type;if(typeLinks.has(k))p.parent=typeLinks.get(k);else typeLinks.set(k,p.slug);
 }
 return out;
}
const unavailable='Không thể kiểm tra hàng tại cửa hàng. Vui lòng thử lại sau.';

async function saveOrder(body,me,send,fail){
 const customer=me?.id??null;
 if(body.customer!==customer)return fail('Tài khoản đã thay đổi. Vui lòng tải lại trang.',409);
 if(typeof body.requestId!=='string'||!/^[a-f0-9-]{36}$/.test(body.requestId)||!['COD','payOS'].includes(body.payment))return fail('Yêu cầu đặt hàng không hợp lệ.');
 if(!Array.isArray(body.items)||!body.items.length||body.items.length>100)return fail('Hãy kiểm tra giỏ hàng.');
 const delivery=deliveryData(body);if(delivery.error)return fail(delivery.error);
 let available;
 try{available=await liveItems()}catch{return fail(unavailable,503)}
 const items=[];
 let total=0;
 for(const row of body.items){
  const p=available.find(item=>item.code===row?.code);
  if(!p||typeof row.color!=='string'||!Object.hasOwn(p.stock,row.color))return fail('Sản phẩm hoặc màu không còn trong danh mục. Vui lòng chọn lại.');
  if(row.price!==p.price)return fail('Giá bán đã thay đổi. Vui lòng kiểm tra lại giỏ hàng.',409);
  const sizes=p.sizes;
  const index=sizes.indexOf(row.size);
  const limit=p.stock[row.color][index];
  if(index<0||!Number.isInteger(limit)||!Number.isInteger(row.qty)||row.qty<1||row.qty>2147483647)return fail('Vui lòng kiểm tra kích cỡ và số lượng của '+p.name+'.');
  if(items.some(x=>x.code===row.code&&x.color===row.color&&x.size===row.size))return fail('Sản phẩm bị lặp trong giỏ.');
  items.push({code:p.code,name:p.name,color:row.color,size:row.size,price:p.price,qty:row.qty});
  total+=p.price*row.qty;
 }
 const fingerprint=crypto.createHash('sha256').update(JSON.stringify([customer,items,delivery])).digest('hex');
 const existing=db.prepare('SELECT public_code AS code,total,shipping_fee,fingerprint,status FROM viewer_orders WHERE request_id=?').get(body.requestId);
 if(existing){
  if(existing.fingerprint!==fingerprint)return fail('Yêu cầu này đã được ghi nhận với thông tin khác. Vui lòng kiểm tra trước khi đặt lại.',409);
  return send({code:(await legacyAliases())[existing.code],total:existing.total,status:existing.status,...amounts(existing)});
 }
 try{
  const lines=items.map(i=>({...i,model:available.find(p=>p.code===i.code).model}));
  const saved=await cod('create',{requestId:body.requestId,customer,delivery,items:lines,...(body.payment==='payOS'?{payment:'payOS'}:{})});
  return send({code:saved.code,total:saved.total,shippingFee:saved.shippingFee,grandTotal:saved.grandTotal,status:saved.status});
 }catch{return fail('Chưa xác nhận được đơn. Hãy kiểm tra đơn đã đặt, giá và tồn trước khi thử lại.',409)}

}
// Persist only a digest of the cookie. Keep the same 8-hour lifetime across restarts.
db.exec(`CREATE TABLE IF NOT EXISTS customer_sessions(
 token_hash TEXT PRIMARY KEY NOT NULL,
 customer INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS customer_sessions_expiry ON customer_sessions(expires);
CREATE TRIGGER IF NOT EXISTS revoke_customer_sessions AFTER UPDATE OF digest ON customers
BEGIN
 DELETE FROM customer_sessions WHERE customer=NEW.id;
END;`);
const sessionKey=token=>crypto.createHash('sha256').update(token).digest('hex');
const findSession=db.prepare('SELECT customer AS id FROM customer_sessions WHERE token_hash=? AND expires>?');
const dropSession=db.prepare('DELETE FROM customer_sessions WHERE token_hash=?');
function activeSession(token){
 return token && /^[a-f0-9]{64}$/.test(token) ? findSession.get(sessionKey(token),Date.now()) : null;
}
function revoke(token){
 if(token)dropSession.run(sessionKey(token));
}
const attempts=[];
const random=()=>crypto.randomBytes(32).toString('hex');
const cookie='viewer_atino_5002';
function profile(user){
 return user?{id:user.id,name:user.name,email:user.email,phone:user.phone,birthday:user.birthday}:null;
}
function issue(res,id){
 const token=random();
 const now=Date.now();
 db.prepare('DELETE FROM customer_sessions WHERE expires<=?').run(now);
 db.prepare('INSERT INTO customer_sessions(token_hash,customer,expires) VALUES(?,?,?)').run(sessionKey(token),id,now+8*3600000);
 res.setHeader('Set-Cookie',`${cookie}=${token}; HttpOnly; SameSite=Strict; Path=/api/viewer; Max-Age=28800`);
}
function validBirthday(value){
 if(value==='')return true;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'1900-01-01')return false;
 const date=new Date(value+'T00:00:00Z');
 return date.getTime()<=Date.now()+7*3600000 && date.toISOString().slice(0,10)===value;
}
async function api(req,res,action){
 function send(obj,status=200){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(obj));
 }
 const fail=(error,status=400)=>send({error},status);
 const token=(req.headers.cookie||'').split('; ').find(c=>c.startsWith(cookie+'='))?.split('=')[1];
 const session=activeSession(token);
 const byId=db.prepare('SELECT * FROM customers WHERE id=?');
 const me=session?byId.get(session.id):null;
 if(req.method==='GET'&&action==='products'){
  try{return send({products:await liveItems()})}catch{return fail(unavailable,503)}
 }
 if(req.method==='GET' && action==='me')return send({user:profile(me)});
 
 if(req.method==='GET'&&['addresses','orders'].includes(action)&&!me)return fail('Vui lòng đăng nhập lại.',401);
 if(req.method==='GET'&&action==='addresses')return send({addresses:addresses(me.id)});
 if(req.method==='GET' && action==='orders' && me){
  const rows=db.prepare("SELECT id,created,items,CASE WHEN cancelled_at IS NULL THEN 'pending' ELSE 'cancelled' END AS status FROM orders LEFT JOIN cancelled_legacy ON order_id=id WHERE customer=? ORDER BY id DESC").all(me.id);
  const pending=db.prepare('SELECT public_code AS code,created,items,total,status,delivery,payment,shipping_fee FROM viewer_orders WHERE customer=? ORDER BY id DESC').all(me.id);
  const live=await cod('list',{customer:me.id}),map=await legacyAliases();
  const current=live.orders.map(o=>({...o,events:o.history.map(e=>({status:e.event,time:e.at_ms}))}));
  return send({orders:current.concat(pending.concat(rows).map(row=>({...row,...amounts(row),delivery:row.delivery?JSON.parse(row.delivery):null,items:JSON.parse(row.items),legacyCode:row.code||'ATN'+String(row.id).padStart(3,'0'),code:map[row.code||'ATN'+String(row.id).padStart(3,'0')]})))});
 }
 if(req.method!=='POST'||req.headers.origin!=='http://'+req.headers.host||req.headers['content-type']!=='application/json')return fail('Yêu cầu không hợp lệ.',403);
 const chunks=[];
 let len=0;
 for await(const chunk of req){
  len+=chunk.length;
  if(len>24576)return fail('Dữ liệu quá dài.',413);
  chunks.push(chunk);
 }
 let body;
 try{body=JSON.parse(Buffer.concat(chunks).toString());}catch{return fail('Dữ liệu không hợp lệ.');}
 if(!body || typeof body!=='object')return fail('Thiếu thông tin.');
 if(action==='addresses'||action==='cancel-order'){
  if(!me||activeSession(token)?.id!==me.id)return fail('Vui lòng đăng nhập lại.',401);
  if(action==='cancel-order'&&body.confirm===true&&/^HD[0-9]{3,8}$/.test(body.code)){
   const aliases=await legacyAliases();
   const legacy=Object.keys(aliases).find(a=>aliases[a]===body.code);
   if(!legacy){
    try{return send(await cod('cancel',{customer:me.id,code:body.code}))}
    catch{return fail('Không thể hủy. Vui lòng tải lại đơn.',409)}
   }
   if(db.prepare('SELECT id FROM orders WHERE id=? AND customer=?').get(Number(legacy.slice(3)),me.id))
    return cancelOrder({id:Number(legacy.slice(3)),confirm:true},me.id,send,fail);
   body.code=legacy;
  }
  return action==='addresses'?editAddress(body,me.id,send,fail):cancelOrder(body,me.id,send,fail);
 }
 if(action==='logout'){
  revoke(token);
  res.setHeader('Set-Cookie',`${cookie}=; HttpOnly; SameSite=Strict; Path=/api/viewer; Max-Age=0`);
  return send({user:null});
 }
 if(action==='receipt'){
  if(typeof body.requestId!=='string')return fail('Không tìm thấy đơn.',404);
  const receipt=db.prepare('SELECT public_code AS code,total,shipping_fee,status FROM viewer_orders WHERE request_id=? AND customer IS ?').get(body.requestId,me?.id??null);
  if(!receipt){
   try{return send({...await cod('receipt',{requestId:body.requestId,customer:me?.id??null}),member:!!me})}
   catch{return fail('Không tìm thấy đơn.',404)}
  }
  receipt.code=(await legacyAliases())[receipt.code];
  return send({...receipt,...amounts(receipt),member:!!me});
 }
 if(action==='orders')return saveOrder(body,me,send,fail);
 if(!me && !['register','login'].includes(action))return fail('Vui lòng đăng nhập lại.',401);

 if(!['register','login','profile','password'].includes(action))return fail('Không tìm thấy chức năng.',404);
 let email=null,phone=null;
 if(action!=='password'){
  if(['email','phone','name'].some(k=>body[k]!=null&&typeof body[k]!=='string'))return fail('Thông tin không hợp lệ.');
  try{
   const input=action==='profile'?{email:me.email,phone:me.phone,...body}:body;
   ({email,phone}=contacts(input,action==='register'));
  }catch(e){return fail(e.message);}
  if(action==='login'&&email&&phone)return fail('Chỉ nhập một email hoặc số điện thoại để đăng nhập.');
 }
 const name=String(body.name||'').trim().replace(/\s+/g,' ');
 const birthday=String(body.birthday||'');
 const password=action==='profile'?body.current:body.password;
 if(['register','profile'].includes(action)){
  if(name.length<2||name.length>70)return fail('Họ tên cần từ 2 đến 70 ký tự.');
  if(!validBirthday(birthday))return fail('Ngày sinh không hợp lệ.');
 }
 if(action==='profile' && phone===me.phone && email===me.email){
  db.prepare('UPDATE customers SET name=?,birthday=? WHERE id=?').run(name,birthday,me.id);
  return send({user:profile(byId.get(me.id))});
 }
 if(typeof password!=='string'||password.length<8||password.length>128)return fail('Mật khẩu cần từ 8 đến 128 ký tự.');
 while(attempts[0]<Date.now()-60000)attempts.shift();
 if(attempts.length>=20)return fail('Vui lòng chờ một phút rồi thử lại.',429);
 attempts.push(Date.now());
 const byPhone=db.prepare('SELECT * FROM customers WHERE phone=?');
 const byEmail=db.prepare('SELECT * FROM customers WHERE email=?');
 const target=action==='login'?(email?byEmail.get(email):byPhone.get(phone)):me;
 const opts={N:32768,r:8,p:3,maxmem:67108864};
 if(action!=='register'){
  const current=action==='login'?password:body.current;
  if(typeof current!=='string'||current.length>128)return fail('Vui lòng nhập mật khẩu hiện tại.');
  const key=await scrypt(current,target?.salt||random(),64,opts);
  if(!target||!crypto.timingSafeEqual(key,Buffer.from(target.digest,'hex'))||byId.get(target.id).digest!==target.digest)
   return fail(action==='login'?'Email, số điện thoại hoặc mật khẩu ATINO chưa đúng.':'Mật khẩu hiện tại chưa đúng.');
 }
 let id=target?.id;
 if(action==='register'||action==='password'){
  const salt=random();
  const hash=(await scrypt(password,salt,64,opts)).toString('hex');
  if(action==='register'){
   if(byEmail.get(email)||byPhone.get(phone))return fail('Email hoặc số điện thoại đã được sử dụng.',409);
   id=db.prepare('INSERT INTO customers(email,phone,name,birthday,salt,digest) VALUES(?,?,?,?,?,?)').run(email,phone,name,birthday,salt,hash).lastInsertRowid;
  }else{
   if(activeSession(token)?.id!==id)return fail('Vui lòng đăng nhập lại.',401);
   db.prepare('UPDATE customers SET salt=?,digest=? WHERE id=?').run(salt,hash,id);
  }
 }else if(action==='profile'){
  if(activeSession(token)?.id!==id)return fail('Vui lòng đăng nhập lại.',401);
  for(const other of [byEmail.get(email),byPhone.get(phone)]){
   if(other&&other.id!==id)return fail('Email hoặc số điện thoại đã được sử dụng.',409);
  }
  db.prepare('UPDATE customers SET name=?,birthday=?,phone=?,email=? WHERE id=?').run(name,birthday,phone,email,id);
 }
 revoke(token);
 issue(res,id);
 send({user:profile(byId.get(id))});
}
const server=http.createServer((req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('X-Frame-Options','DENY');
 if(req.headers.host!==`127.0.0.1:${server.address().port}` && req.headers.host!==`localhost:${server.address().port}`)return res.writeHead(403).end();
 const route=req.url.split('?')[0];
 if(req.method==='GET'&&/^\/catalog-photo\/SP[0-9]{1,8}$/.test(route)){
  source('photo/'+route.split('/').pop()).then(r=>r.arrayBuffer()).then(bytes=>{
   res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'private,max-age=3600'});res.end(Buffer.from(bytes));
  }).catch(()=>res.writeHead(404).end());return;
 }
 if(route.startsWith('/api/viewer/')){
  api(req,res,route.slice('/api/viewer/'.length)).catch(()=>{if(!res.headersSent)res.writeHead(500);res.end('{"error":"Không thể lưu thay đổi."}');});
  return;
 }
 if(!['/','/ATINO-Viewer.html'].includes(route))return res.writeHead(404).end();
 if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end();
 fs.readFile(file,(error,data)=>{
  if(error)return res.writeHead(500).end();
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
  res.end(data);
 });
});
server.listen(testing?0:5002,'127.0.0.1',()=>{if(testing)console.log(server.address().port);});
