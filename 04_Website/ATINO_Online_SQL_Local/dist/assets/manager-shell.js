(() => {
'use strict';
const ERP = window.AtinoERP;
const Search = window.AtinoSearch;
const Reports = window.AtinoReports;
const screens = new Map();
const number = new Intl.NumberFormat('vi-VN');
const currency = new Intl.NumberFormat('vi-VN', {style:'currency', currency:'VND', maximumFractionDigits:0});
const dayFormat = new Intl.DateTimeFormat('vi-VN', {day:'2-digit', month:'2-digit', year:'numeric', timeZone:'Asia/Ho_Chi_Minh'});
const e = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const n = value => Number(value) || 0;
const paths = {
 overview:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
 inventory:'<path d="m3 7 9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5"/>',
 stock:'<path d="M4 8V5h16v3M6 8v13h12V8M3 8h18M9 14h6M12 11v6"/>',
 receipts:'<path d="M4 14v7h16v-7M3 14h5l2 3h4l2-3h5M12 2v10m-4-4 4 4 4-4"/>',
 dispatches:'<path d="M4 14v7h16v-7M3 14h5l2 3h4l2-3h5M12 12V2m-4 4 4-4 4 4"/>',
 suppliers:'<path d="M2 4h13v13H2zM15 9h4l3 4v4h-7"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
 customers:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5"/>',
 employees:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M9 5V3h6v2M13 12h5M13 16h5"/><circle cx="8" cy="12" r="2"/><path d="M5 18a3 3 0 0 1 6 0"/>',
 returns:'<path d="M3 9h12a6 6 0 0 1 0 12h-3M3 9l4-4M3 9l4 4M12 3h8v8"/>',
 sales:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3"/>',
 settings:'<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M10 2h4l1 3 3 1 3 1v4l-2 2 1 3-2 3-3-1-2 2H9l-1-3-3-1-2-3 2-2V8l2-3 3 1z"/>',
 search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>',
 refresh:'<path d="M20 7v5h-5M4 17v-5h5M6 6a8 8 0 0 1 13 3M5 15a8 8 0 0 0 13 3"/>',
 menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',
 logout:'<path d="M10 4H4v16h6M9 12h12m-4-4 4 4-4 4"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6M17 2v6M3 11h18M7 15h3M14 15h3"/>',
 chevron:'<path d="m9 5 7 7-7 7"/>',
 chevronDown:'<path d="m6 9 6 6 6-6"/>',
 wallet:'<path d="M20 7H4V4h15v3M4 7v14h17V7zM16 12h5v5h-5z"/>',
 shopping:'<path d="M5 7h14l2 14H3zM8 8V6a4 4 0 0 1 8 0v2"/>',
 alert:'<path d="m12 3 10 18H2zM12 9v5M12 17h.01"/>',
 edit:'<path d="m15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-5-5L4 14z"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
 tag:'<path d="M3 3h8l10 10-8 8L3 11z"/><circle cx="7" cy="7" r="1"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 backpack:'<path d="M8 5V4a4 4 0 0 1 8 0v1M6 5h12l2 4v12H4V9zM8 12h8v6H8zM4 11H2v7h2M20 11h2v7h-2"/>',
 cap:'<path d="M4 15v-3a8 8 0 0 1 16 0v3M4 15h16l2 3H9l-5-3zM12 4v10"/>',
 shoe:'<path d="M3 13V6l5 2 4 5 7 2a3 3 0 0 1 2 3v2H3v-7zM3 16h7M10 10l-2 2M12 12l-2 2"/>',
 belt:'<rect x="2" y="8" width="7" height="8" rx="2"/><path d="M9 10h13v4H9M5 12h6M16 12h.01M19 12h.01"/>',
 pants:'<path d="M6 3h12l2 18h-7l-1-11-1 11H4zM6 7h12M12 3v7"/>',
 shirt:'<path d="m8 3-6 4 3 5 3-2v11h8V10l3 2 3-5-6-4M8 3q4 5 8 0"/>',
 bank:'<path d="m2 8 10-6 10 6H2M3 21h18M5 10v8M10 10v8M15 10v8M20 10v8"/>',
 gift:'<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8C5 8 5 2 8 3c3 0 4 5 4 5s1-5 4-5c3-1 3 5-4 5"/>'
};
const nav = [
 ['overview','Thống kê sơ bộ','CỬA HÀNG'],['sales','Hóa đơn bán'],['returns','Hóa đơn đổi trả'],['weborders','Đơn hàng online'],['webreturns','Phiếu hàng hoàn'],['promotions','Khuyến mãi'],
 ['inventory','Sản phẩm và tồn kho','HÀNG HÓA'],['receipts','Nhập kho'],['dispatches','Xuất kho'],
  ['employees','Nhân viên và ca làm','QUẢN LÝ'],['activity','Nhật kí thao tác']
];
const employeeRoutes = new Set(['weborders','webreturns','sales','returns','receipts','dispatches','inventory']);
const homeRoute = () => currentUser?.role === 'employee' ? 'sales' : 'overview';
const canOpenRoute = route => currentUser?.role === 'manager' ||
 (currentUser?.role === 'employee' && employeeRoutes.has(route));
const routeStorageKey = user => 'atino:route:' + user.role + ':' + user.code;

function savedRoute(user){
 try{
  const route=sessionStorage.getItem(routeStorageKey(user));
  if(screens.has(route)&&canOpenRoute(route))return route;
 }catch{}
 return homeRoute();
}

let app, view, renderToken = 0, toastTimer;
let checkingOrders=false;
function canSyncOrders(){
 return M.data && !app.hidden && !document.hidden && ['overview','sales','weborders','webreturns'].includes(M.route)
  && !document.querySelector('dialog[open],input:focus,textarea:focus,select:focus,[data-am-refresh]:disabled');
}
async function syncOrders(){
 if(checkingOrders || !canSyncOrders())return;
 checkingOrders=true;
 const previous=M.data;
 try{
  const {seq}=await window.AtinoSql.api('web-orders/version');
  if(previous!==M.data || !canSyncOrders())return;
  const last=(previous.webOrders||[]).reduce((max,o)=>Math.max(max,Number(o.history?.at(-1)?.seq||0)),0);
  if(Number(seq)>last){
   const next=await ERP.snapshot();
   if(previous===M.data && canSyncOrders())await M.refresh(next);
  }
 }catch{/* Retry when the store connection is restored. */}
 finally{checkingOrders=false;}
}
setInterval(syncOrders,8000);
window.addEventListener('focus',syncOrders);
const inventoryFilters = {search:'',category:'',source:''};
let inventoryViewKey, inventoryScrollToRestore = null;
const M = window.AtinoManager = {
 dateInput:vietnameseDateInput, data:null, route:'overview', period:'month', periodValue:ERP.today().slice(0,7), ERP,
 get isManager(){return currentUser?.role === 'manager';},
 revenueNote(docs,revenue){
  const fees=docs.reduce((sum,doc)=>sum+ERP.shippingCollected(doc),0);
  return fees ? 'Phí vận chuyển '+M.money(fees)+' · Sau phí '+M.money(revenue-fees) : 'Gồm tiền bán và tiền bù đổi';
 },
 collectionText(doc){
  return '<strong>'+M.money(ERP.grossReceived(doc))+'</strong>';
 },
 feeText(doc){
  const fee=ERP.shippingCollected(doc);
  return fee ? M.money(fee) : '—';
 },
 esc:e, money:value=>currency.format(n(value)), today:()=>ERP.today(),
 date:value=>{
  if (value === null || value === undefined || value === '') return '—';
  const parsed = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value+'T12:00:00+07:00') : new Date(value);
  return Number.isFinite(parsed.getTime()) ? dayFormat.format(parsed) : '—';
 },
 icon:name=>`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.overview}</svg>`,
 badge:(text,tone='neutral')=>`<span class="am-badge ${['green','amber','red','blue'].includes(tone)?tone:'neutral'}">${e(text)}</span>`,
 empty:(title,description='')=>`<div class="am-empty"><span class="am-empty-icon">${M.icon('inventory')}</span><strong>${e(title)}</strong>${description?`<p>${e(description)}</p>`:''}</div>`,
 invoiceLink:transactionCode,
 showInvoiceList(title,docs,empty,productCode=''){
  M.dialog({title,wide:true,body:transactionTable(docs,empty,false,productCode)});
 },
 register:(route,screen)=>screens.set(route,screen),
 async open(initialData){
  buildShell();
  if(!M.data)M.route=homeRoute();
  renderNavigation();
 const pendingWeb=(M.data?.webOrders||[]).filter(o=>o.status==='pending').length;
 app.querySelector('[data-am-route="weborders"] span').textContent='Đơn hàng online'+(pendingWeb?' ('+pendingWeb+')':'');
 const waitingReturns=(M.data?.webOrders||[]).filter(o=>o.status==='failed').length;
 app.querySelector('[data-am-route="webreturns"] span').textContent='Phiếu hàng hoàn'+(waitingReturns?' ('+waitingReturns+')':'');
  app.hidden=false;
  document.body.classList.add('manager-active');
  await M.refresh(initialData);
 },
 close(){
  ++renderToken;
  document.body.classList.remove('manager-active');
  if(app){app.hidden=true;app.classList.remove('am-nav-open');app.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close());view.replaceChildren();app.querySelector('.am-toast').hidden=true;}
  M.data=null;
 },
 async refresh(initialData){
  const token=++renderToken;
  const refresh=app?.querySelector('[data-am-refresh]');
  if(refresh)refresh.disabled=true;
  try{
   const data=initialData?.user && Array.isArray(initialData.balances) ? initialData : await ERP.snapshot();
   if(token!==renderToken)return;
   const previousUser=M.data?.user;
   currentUser=data.user;
   if(previousUser?.code!==currentUser.code||previousUser?.role!==currentUser.role)M.route=savedRoute(currentUser);
   M.data={...data,stock:ERP.summarizeStock(data.balances)};
   if(!canOpenRoute(M.route))M.route=homeRoute();
   render();
  }catch(error){
   if(!M.data&&view)view.innerHTML=M.empty('Chưa tải được dữ liệu',error.message);
   throw error;
  }finally{if(refresh)refresh.disabled=false;}
 },
 go(route){
  if(!canOpenRoute(route))return;
  if(!screens.has(route)){M.toast('Mục này chưa tải xong. Vui lòng thử lại.');return;}
  M.route=route;
  try{sessionStorage.setItem(routeStorageKey(currentUser),route);}catch{}
  if(app){app.classList.remove('am-nav-open');app.querySelector('[data-am-nav-toggle]')?.setAttribute('aria-expanded','false');}
  render();
  window.scrollTo({top:0,behavior:'instant'});
 },
 toast(message){
  buildShell();
  const box=app.querySelector('.am-toast');
  box.textContent=message;box.hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{box.hidden=true;},4500);
 },
 dialog({title,body,footer='',submitLabel='Lưu',onSubmit,wide=false,accentHeader=false,onOpen,mount}){
  buildShell();
  const dialog=document.createElement('dialog');
  dialog.className='am-dialog'+(wide?' am-dialog-wide':'');
  dialog.classList.toggle('am-dialog-accented',accentHeader);
  dialog.dataset.screen=M.route;
  const headingId='am-dialog-title-'+Math.random().toString(36).slice(2);
  dialog.setAttribute('aria-labelledby',headingId);
  dialog.innerHTML=`<form><header class="am-dialog-head"><h2 id="${headingId}">${e(title)}</h2><button type="button" class="am-icon-btn" data-am-cancel aria-label="Đóng">${M.icon('close')}</button></header><div class="am-dialog-body">${body}<div class="am-error am-dialog-error" role="alert" hidden></div></div><footer class="am-dialog-foot">${footer?`<div class="am-dialog-total">${footer}</div>`:''}<button type="button" class="am-btn secondary" data-am-cancel>Đóng</button>${onSubmit?`<button type="submit" class="am-btn">${e(submitLabel)}</button>`:''}</footer></form>`;
  (mount || app).append(dialog);
  const previousFocus=document.activeElement;
  const form=dialog.querySelector('form');
  let busy=false;
  dialog.querySelectorAll('[data-am-cancel]').forEach(button=>button.addEventListener('click',()=>{if(!busy)dialog.close();}));
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  dialog.addEventListener('close',()=>{dialog.remove();if(previousFocus?.isConnected)previousFocus.focus({preventScroll:true});},{once:true});
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(busy||!onSubmit)return;
   const button=form.querySelector('button[type=submit]');
   const errorBox=dialog.querySelector('.am-dialog-error');
   errorBox.hidden=true;busy=true;
   const oldLabel=button?.textContent;
   if(button){button.disabled=true;button.textContent='Đang lưu…';}
   dialog.querySelectorAll('[data-am-cancel]').forEach(b=>b.disabled=true);
   try{const result=await onSubmit(form);if(result!==false&&dialog.open)dialog.close();}
   catch(error){errorBox.textContent=error.message||'Chưa thể lưu. Vui lòng thử lại.';errorBox.hidden=false;errorBox.scrollIntoView({block:'nearest'});}
   finally{busy=false;if(button){button.disabled=false;if(button.textContent==='Đang lưu…')button.textContent=oldLabel;}dialog.querySelectorAll('[data-am-cancel]').forEach(b=>b.disabled=false);}
  });
  dialog.showModal();
  if(onOpen)onOpen(form);
  return dialog;
 },
 downloadFile(filename, file){
  const url=URL.createObjectURL(file);
  const link=document.createElement('a');
  link.href=url;link.download=filename;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),3000);
 },
 downloadTable(filename,title,rows,button,formats){
  return M.downloadWorkbook(filename+'.xlsx',[Reports.listSheet(title,rows,{formats})],button);
 },
 async downloadWorkbook(filename,sheets,button){
  button.disabled=true;
  try{
   M.downloadFile(filename,await window.AtinoWorkbook.create(sheets));
  }catch(error){
   M.toast('Chưa thể xuất Excel. '+error.message);
  }finally{
   button.disabled=false;
  }
 }
};
function buildShell(){
 if(app)return;
 app=document.createElement('div');app.id='manager-app';app.className='am';app.hidden=true;
 app.innerHTML=`<button type="button" class="am-nav-scrim" data-am-nav-close aria-label="Đóng menu"></button><aside class="am-sidebar"><div class="am-brand"><span class="am-brand-symbol"><svg aria-hidden="true" viewBox="0 0 40 42"><path fill="currentColor" fill-rule="evenodd" d="M17.8 2h4.3L39 40h-6.1L19.2 9.9 13.2 29h10.2l2.1 4.6H11.7L9.6 40H5l2.3-6.4H2l1.8-4.6h5.1z"/></svg></span><div><strong>ATINO</strong><span>Quản lý</span></div></div><nav class="am-navigation" aria-label="Quản lý cửa hàng">${nav.map(([route,title,group])=>`${group?`<div class="am-nav-group">${group}</div>`:''}<button type="button" data-am-route="${route}">${M.icon(({promotions:'tag',weborders:'sales',webreturns:'returns'})[route] || route)}<span>${e(title)}</span></button>`).join('')}</nav><div class="am-sidebar-bottom"><button class="am-logout" type="button" data-am-logout>${M.icon('logout')}<span>Đăng xuất</span></button></div></aside><div class="am-workspace"><header class="am-topbar"><div class="am-topbar-left"><button type="button" class="am-icon-btn am-mobile-menu" data-am-nav-toggle aria-label="Mở menu" aria-expanded="false">${M.icon('menu')}</button><div class="am-breadcrumb"><span>Quản lý cửa hàng</span>${M.icon('chevron')}<strong data-am-breadcrumb>Thống kê sơ bộ</strong></div></div><div class="am-topbar-right"><span class="am-top-date">${M.icon('calendar')}<span>${e(M.date(M.today()))}</span></span><button type="button" class="am-icon-btn" data-am-refresh title="Cập nhật số liệu" aria-label="Cập nhật số liệu">${M.icon('refresh')}</button><div class="am-user"><button type="button" class="am-avatar atino-avatar-button" data-am-avatar aria-label="Tài khoản" title="Tài khoản">QL</button><div><strong data-am-user>Quản lý</strong><span>Quản lý cửa hàng</span></div></div></div></header><main class="am-main"><div class="am-page-heading"><div><h1 data-am-title>Thống kê sơ bộ</h1></div></div><div id="am-content" aria-live="polite"></div><footer class="am-footer"><span>ATINO · Hệ thống quản lý cửa hàng</span><span>Giờ Việt Nam · GMT+7</span></footer></main></div><div class="am-toast" role="status" hidden></div>`;
 document.body.append(app);view=app.querySelector('#am-content');
 app.addEventListener('click',event=>{
  const link=event.target.closest('[data-invoice-id]');
  if(link) M.showDocument(link.dataset.invoiceId,link.dataset.invoiceProduct||'');
 });
 app.querySelectorAll('[data-am-route]').forEach(button=>button.addEventListener('click',()=>{
  M.go(button.dataset.amRoute);
 }));
 app.querySelector('[data-am-avatar]').addEventListener('click',()=>window.AtinoAccount.open());
 app.querySelector('[data-am-logout]').addEventListener('click',()=>document.getElementById('logout')?.click());
 app.querySelector('[data-am-refresh]').addEventListener('click',async()=>{try{await M.refresh();M.toast('Đã cập nhật số liệu.');}catch(error){M.toast(error.message);}});
 const toggle=app.querySelector('[data-am-nav-toggle]');
 toggle.addEventListener('click',()=>{const open=app.classList.toggle('am-nav-open');toggle.setAttribute('aria-expanded',String(open));});
 app.querySelector('[data-am-nav-close]').addEventListener('click',()=>{app.classList.remove('am-nav-open');toggle.setAttribute('aria-expanded','false');});
 app.addEventListener('keydown',event=>{if(event.key==='Escape'){app.classList.remove('am-nav-open');toggle.setAttribute('aria-expanded','false');}});
}
function renderNavigation(){
 const role = M.isManager ? 'Quản lý' : 'Nhân viên';
 const nav = app.querySelector('.am-navigation');
 const description = role + ' cửa hàng';
 app.dataset.role = currentUser?.role || '';
 app.querySelector('.am-brand strong + span').textContent = role;
 app.querySelector('.am-breadcrumb > span').textContent = description;
 app.querySelector('[data-am-user] + span').textContent = description;
 nav.setAttribute('aria-label', description);
 let group;
 for(const item of nav.children){
  if(item.classList.contains('am-nav-group')){
   group=item;
   group.hidden=true;
  }else{
   item.hidden=!canOpenRoute(item.dataset.amRoute);
   if(!item.hidden&&group)group.hidden=false;
  }
 }
}
function render(){
 if(!app||!M.data)return;
 renderNavigation();
 const pendingWeb=(M.data?.webOrders||[]).filter(o=>o.status==='pending').length;
 app.querySelector('[data-am-route="weborders"] span').textContent='Đơn hàng online'+(pendingWeb?' ('+pendingWeb+')':'');
 const waitingReturns=(M.data?.webOrders||[]).filter(o=>o.status==='failed').length;
 app.querySelector('[data-am-route="webreturns"] span').textContent='Phiếu hàng hoàn'+(waitingReturns?' ('+waitingReturns+')':'');
 const screen=screens.get(M.route)||screens.get('overview');
 app.querySelector('[data-am-title]').textContent=screen.title;
 app.querySelector('[data-am-breadcrumb]').textContent=nav.find(row=>row[0]===M.route)?.[1]||screen.title;
 app.querySelector('[data-am-user]').textContent=M.data.user.name;
 window.AtinoAccount?.paintAvatar(app.querySelector('[data-am-avatar]'),M.data.user);
 app.querySelectorAll('[data-am-route]').forEach(button=>{const active=button.dataset.amRoute===M.route;button.classList.toggle('active',active);if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');});
 const fresh=view.cloneNode(false);view.replaceWith(fresh);view=fresh;
 view.dataset.screen=M.route;
 view.innerHTML=screen.render(M);
 app.querySelector('.am-employee-shifts')?.remove();
 if(!M.isManager){
  const dates = (M.data.shifts || []).filter(shift=>shift.date===M.today() && shift.employeeId===M.data.user.code);
  const labels = new Set(dates.map(shift=>{
   const slot = ERP.workSlots.find(slot=>ERP.matchesSlot(shift,slot));
   return shift.fullDay ? 'Cả ngày' : [slot?.name,`${shift.start}–${shift.end}`].filter(Boolean).join(' ');
  }));
  const shifts = document.createElement('p');
  shifts.className = 'am-employee-shifts am-muted';
  shifts.textContent = labels.size ? 'Ca làm hôm nay · '+[...labels].join(' · ') : 'Hôm nay chưa có lịch làm việc';
  app.querySelector('.am-page-heading > div').append(shifts);
 }
 if(screen.bind)screen.bind(view,M);
 view.querySelectorAll('[data-go]').forEach(button=>button.addEventListener('click',()=>M.go(button.dataset.go)));
 view.querySelectorAll('[data-am-create]').forEach(button=>button.addEventListener('click',()=>{
  const actions={receipt:['receipts','[data-op-stock-new="receipt"]'],dispatch:['dispatches','[data-op-stock-new="dispatch"]'],sale:['sales','[data-op-sale-new]']};
  const action=actions[button.dataset.amCreate];if(!action)return;
  M.go(action[0]);
  const target=view.querySelector(action[1]);
  if(target)target.click();else M.toast('Chưa mở được phiếu. Vui lòng chọn lại mục nghiệp vụ.');
 }));
}
function stat(label,value,iconName,description,accent=''){
 return `<article class="am-stat ${accent}"><div class="am-stat-top"><span>${e(label)}</span><span class="am-stat-icon">${M.icon(iconName)}</span></div><strong>${value}</strong>${description?`<p>${description}</p>`:''}</article>`;
}
function employeeRevenueTable(rows) {
 const headings=['Nhân viên','Hóa đơn bán','Phiếu đổi đã lập','Thực thu'];
 return `<section class="am-panel"><div class="am-panel-head"><h2>Doanh thu theo nhân viên</h2></div>${rows.length?`<div class="am-table-wrap"><table class="am-table"><thead><tr>${headings.map(value=>`<th>${value}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr><td><button type="button" class="am-text-btn" data-overview-employee="${e(row.code)}" data-employee-name="${e(row.name)}" aria-haspopup="dialog"><strong>${e(row.name)}</strong></button></td><td><button type="button" class="am-text-btn am-code" data-employee-sales="${e(row.code)}" data-employee-name="${e(row.name)}" aria-label="${e(row.sales)} hóa đơn bán của ${e(row.name)}" aria-haspopup="dialog">${number.format(row.sales)}</button></td><td><button type="button" class="am-text-btn am-code" data-employee-exchanges="${e(row.code)}" data-employee-name="${e(row.name)}" aria-label="${e(row.exchanges)} phiếu đổi của ${e(row.name)}" aria-haspopup="dialog">${number.format(row.exchanges)}</button></td><td>${M.money(row.revenue)}</td></tr>`).join('')}</tbody></table></div>`:M.empty('Chưa có giao dịch trong kỳ')}</section>`;
}
function currentMetrics(){return ERP.metrics(M.data,M.period,M.periodValue);}
function compactMoney(value){const num=n(value);return num>=1e9?number.format(Math.round(num/1e8)/10)+' tỷ':num>=1e6?number.format(Math.round(num/1e5)/10)+' tr':num>=1e3?number.format(Math.round(num/1e3))+'k':number.format(num);}
function revenueChart(buckets){
 const values=buckets||[];const width=780,height=260,top=24,left=78,right=20,bottom=44,plotH=height-top-bottom;
 const highest=Math.max(...values.map(bucket=>n(bucket.value)),0);
 const max=highest>0?highest*1.15:1000000;
 let markup='';
 for(let tick=0;tick<=4;tick++){const y=top+(plotH*tick/4);markup+=`<line x1="${left}" y1="${y}" x2="${width-right}" y2="${y}" stroke="#e9edf5" stroke-dasharray="3 4"/><text x="${left-12}" y="${y+4}" text-anchor="end" fill="#596a80" font-size="16">${e(compactMoney(max*(4-tick)/4))}</text>`;}
 const stride=(width-left-right)/Math.max(values.length,1);
 const floor=top+plotH;
 const points=values.map((bucket,i)=>({
  x:left+stride*(i+.5),y:floor-n(bucket.value)/max*plotH
 }));
 // Keep each cubic between its endpoints, including runs of zero revenue.
 if(points.length){
  const first=points[0],last=points[points.length-1];
  let path=`M${first.x} ${first.y}`;
  for(let i=1;i<points.length;i++){
   const a=points[i-1],b=points[i],mid=(a.x+b.x)/2;
   path+=` C${mid} ${a.y} ${mid} ${b.y} ${b.x} ${b.y}`;
  }
  markup+=`<path d="${path} L${last.x} ${floor} H${first.x} Z" fill="url(#am-wave-fill)"/>
   <path d="${path}" fill="none" stroke="#2779dc" stroke-width="2.6" stroke-linecap="round"/>`;
 }
 const labelStep=values.length>16?Math.ceil(values.length/10):1;
 values.forEach((bucket,i)=>{
  const {x,y}=points[i],value=n(bucket.value);
  const tip=e(bucket.label)+' · '+e(M.money(value));
  markup+=`<g class="am-wave-point" tabindex="0" role="img" aria-label="${tip}"><title>${tip}</title>
   <circle cx="${x}" cy="${y}" r="${value?3.8:0}" stroke="#fff" stroke-width="1.6" fill="#236dd0"/>
   <rect x="${x-stride/2}" y="${top}" width="${stride}" height="${plotH+5}" fill="transparent"/></g>`;
  if(i%labelStep===0||i===values.length-1){let label=String(bucket.label);if(/^\d{4}-\d{2}-\d{2}$/.test(label))label=label.slice(-2);else if(/^\d{4}-\d{2}$/.test(label))label='T'+Number(label.slice(-2));markup+=`<text x="${x}" y="${height-12}" text-anchor="middle" fill="#596a80" font-size="16">${e(label)}</text>`;}
 });
 return `<div class="am-chart"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Biểu đồ doanh thu ${e(M.periodValue)}; tổng ${e(M.money(values.reduce((s,b)=>s+n(b.value),0)))}"><defs><linearGradient id="am-wave-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#439afa" stop-opacity=".32"/><stop offset="1" stop-color="#439afa" stop-opacity=".035"/></linearGradient></defs>${markup}</svg>${!highest?'<span class="am-chart-empty">Chưa có doanh thu trong kỳ này</span>':''}</div>`;
}
function dateFieldText(value, type) {
 return value ? value.split('-').reverse().join('/') : type === 'month' ? 'mm/yyyy' : 'dd/mm/yyyy';
}
function vietnameseDateInput(input, value, type = 'date') {
 return `<span class="op-date-picker am-local-date"><span aria-hidden="true" data-local-date-display>${e(dateFieldText(value,type))}</span>${input}</span>`;
}
document.addEventListener('input', event => {
 const input = event.target;
 if (!input.matches?.('.am-local-date > input:is([type="date"], [type="month"])')) return;
 const display = input.parentElement.querySelector('[data-local-date-display]');
 if (display) display.textContent = dateFieldText(input.value,input.type);
});
function overviewToolbar() {
 const inputType = M.period === 'month' ? 'month' : M.period === 'year' ? 'number' : 'date';
 const periods = [['day','Ngày'],['month','Tháng'],['year','Năm']];
 const input = `<input type="${inputType}" id="am-period-value" aria-label="Chọn kỳ thống kê" value="${e(M.periodValue)}" ${M.period==='year'?'min="2000" max="2100" step="1"':''}>`;
 return `<div class="am-overview-toolbar">
  <div class="am-period-control">
   <div class="am-segment" role="group" aria-label="Kỳ thống kê">
    ${periods.map(([key,label])=>`<button type="button" data-period="${key}" class="${M.period===key?'selected':''}" aria-pressed="${M.period===key}">${label}</button>`).join('')}
   </div>
   <label class="am-period-input">${M.icon('calendar')}${inputType==='number'?input:vietnameseDateInput(input,M.periodValue,inputType)}</label>
  </div>
 </div>`;
}
function overviewCard(label, value, icon, key, summary, featured = false) {
 return `<button type="button" class="am-stat am-overview-card ${featured?'am-stat-wide':''}" data-overview-view="${key}" aria-haspopup="dialog">
  <span class="am-stat-top"><span>${label}</span><span class="am-stat-icon">${M.icon(icon)}</span></span>
  <strong>${value}</strong>
  <span class="am-overview-card-foot"><span>${summary}</span>${M.icon('chevron')}</span>
 </button>`;
}
function transactionCode(id,productCode='') {
 if(!id)return '—';
 return `<button type="button" class="am-text-btn am-code" data-invoice-id="${e(id)}" ${productCode?'data-invoice-product="'+e(productCode)+'"':''} aria-haspopup="dialog">${e(id)}</button>`;
}
function overviewTable(headers, rows, empty) {
 if (!rows.length) return M.empty(empty);
 return `<div class="am-table-wrap"><table class="am-table am-overview-table">
  <thead><tr>${headers.map(header=>`<th scope="col">${header}</th>`).join('')}</tr></thead>
  <tbody>${rows.join('')}</tbody>
 </table></div>`;
}
const transactionTime = new Intl.DateTimeFormat('vi-VN', {dateStyle:'short', timeStyle:'short', timeZone:'Asia/Ho_Chi_Minh'});
function transactionMoment(when) {
 if(when==null || when==='')return 'Chưa ghi nhận';
 const time=new Date(when);
 return Number.isFinite(time.getTime())?transactionTime.format(time):'Chưa ghi nhận';
}
function transactionTable(docs, empty, showSeller = false, productCode = '') {
 return overviewTable(['Mã giao dịch','Ngày giờ lập','Nhân viên','Thanh toán','Doanh thu','Phí vận chuyển','Tình trạng'], docs.map(doc=>`<tr>
  <td>${transactionCode(doc.id,productCode)}</td>
  <td class="am-nowrap">${e(transactionMoment(doc.when))}</td>
  <td>${e(ERP.documentPeople(doc,M.data.staff)[0][1])}</td>
  <td>${e(ERP.paymentMethod(doc))}</td>
  <td class="am-right">${M.collectionText(doc)}</td><td class="am-right am-nowrap">${M.feeText(doc)}</td>
  <td>${M.badge(ERP.transactionStatus(doc),doc.type==='exchange'?'blue':'green')}</td>
 </tr>`), empty);
}
function showEmployeeSales(code, name, type = 'sale') {
 const isExchange = type === 'exchange';
 const label = isExchange ? 'Phiếu đổi hàng' : 'Hóa đơn bán';
 const unit = isExchange ? 'phiếu đổi' : 'hóa đơn';
 const invoices = currentMetrics().transactions.filter(doc=>{
  if (doc.type !== type) return false;
  const owner = ERP.revenueEmployee(doc);
  if (code) return owner.code === code;
  return !owner.code && (owner.name || 'Chưa ghi nhận') === name;
 });
 const total = invoices.reduce((sum,doc)=>sum+ERP.grossReceived(doc),0);
 const period = Reports.periodLabel(M.period,M.periodValue);
 M.dialog({title:label+' · '+name,wide:true,
  body:`<div class="am-figure-summary"><span>${e(period)}</span><strong>${number.format(invoices.length)} ${unit} · ${isExchange?'Thu chênh lệch ':''}${M.money(total)}</strong></div>${transactionTable(invoices,'Nhân viên chưa có '+label.toLocaleLowerCase('vi')+' trong kỳ này',!isExchange)}`
 });
}
function showOverviewTransactions(key) {
 const metrics = currentMetrics();
 const period = Reports.periodLabel(M.period,M.periodValue);
 let title, summary, table;
 if (key === 'sold') {
  title = 'Sản phẩm đã bán';
  summary = number.format(metrics.unitsSold) + ' sản phẩm trên ' + number.format(metrics.orderCount) + ' hóa đơn';
  table = overviewTable(['Hóa đơn','Ngày giờ lập','Sản phẩm','Kích cỡ','Số lượng','Thực trả'], metrics.soldItems.map(item=>`<tr>
   <td>${transactionCode(item.invoiceId,item.code)}</td><td class="am-nowrap">${e(transactionMoment(item.when))}</td>
   <td><strong>${e(item.name || item.code)}</strong><small class="am-unit">${e(item.code)}</small></td><td>${e(item.size)}</td>
   <td class="am-right">${number.format(item.qty)}</td><td class="am-right am-nowrap">${M.money(item.paidTotal)}</td>
  </tr>`), 'Chưa có sản phẩm bán trong kỳ');
 } else if (key === 'orders') {
  title = 'Hóa đơn bán đã thanh toán';
  table = transactionTable(metrics.transactions.filter(doc => doc.type === 'sale'),'Chưa có hóa đơn trong kỳ');
 } else if (key === 'exchange') {
  title = 'Giao dịch đổi hàng';
  summary = number.format(metrics.exchangeCount) + ' phiếu · Thu chênh lệch ' + M.money(metrics.exchangePaid);
  table = transactionTable(metrics.exchanges,'Chưa có giao dịch đổi hàng trong kỳ');
 } else {
  title = 'Chi tiết doanh thu thực thu';
  summary = M.money(metrics.revenue) + ' · ' + number.format(metrics.orderCount) + ' hóa đơn bán · ' + number.format(metrics.exchangeCount) + ' phiếu đổi';
  table = transactionTable(metrics.transactions,'Chưa có giao dịch trong kỳ');
 }
 M.dialog({title,wide:true,
  body:`<div class="am-figure-summary"><span>${e(period)}</span><strong>${e(summary)}</strong></div>${table}`
 });
}
function renderAttention(issues) {
 const emptyCount=issues.warnings.filter(row=>row.status==='Hết hàng').length;
 const missingCount=issues.warnings.filter(row=>row.status==='Hết size').length;
 const lowCount=issues.warnings.length-emptyCount-missingCount;
 const breakdown=[emptyCount+' hết hàng',missingCount+' thiếu size',lowCount+' sắp hết'].join(' · ');
 const entries=[
  ['warnings','Cảnh báo tồn kho',issues.affected,'biến thể màu / size','inventory','amber'],
  ['aging','Hàng bán chậm',issues.aging.length,'biến thể màu / size','clock','pink']
 ];
 return `<section class="am-panel am-task-panel">
  <div class="am-panel-head"><h2>Việc cần chú ý</h2><span class="am-panel-icon">${M.icon('alert')}</span></div>
  ${entries.map(([key,label,count,unit,icon,tone])=>`<button type="button" class="am-attention" data-stock-issue="${key}" aria-haspopup="dialog">
   <span class="am-attention-icon ${tone}">${M.icon(icon)}</span>
   <span><strong>${label}</strong><small>${number.format(count)} ${unit}${key==='aging'?' · Dưới '+issues.saleLimit+' chiếc / '+issues.agingDays+' ngày':' · '+breakdown+' · '+issues.aging.length+' bán chậm'}</small></span>
   ${M.icon('chevron')}
  </button>`).join('')}
  <div class="am-quick-actions">
   <button class="am-btn" type="button" data-am-create="receipt">${M.icon('receipts')} Nhập kho</button>
   <button class="am-btn secondary" type="button" data-am-create="dispatch">${M.icon('dispatches')} Xuất kho</button>
   <button class="am-btn secondary" type="button" data-am-create="sale">${M.icon('sales')} Tạo hóa đơn</button>
  </div>
 </section>`;
}
const warningGroups = [
 {key:'empty', title:'Hết hàng'},
 {key:'missing', title:'Đã hết một số size'},
 {key:'low', title:'Sắp hết'},
 {key:'aging', title:'Bán chậm'}
];
function warningGroup(row) {
 if (row.status === 'Hết hàng') return 'empty';
 if (row.status === 'Hết size') return 'missing';
 return 'low';
}
function warningSizeLines(row) {
 if (row.qty <= 0) return '';
 const empty = row.sizes.filter(size=>size.total <= 0);
 const low = row.sizes.filter(size=>size.total > 0).sort((a,b)=>a.total-b.total);
 let details = '';
 if (empty.length) details += '<p class="am-size-out"><strong>Hết size</strong> '+empty.map(size=>e(size.size)).join(', ')+'</p>';
 if (low.length) {
  const quantities = low.map(size=>e(size.size)+' còn <b>'+number.format(size.total)+'</b>');
  details += '<p class="am-size-low-line"><strong>Size sắp hết</strong> '+quantities.join(' · ')+'</p>';
 }
 return details;
}
function warningDirectory(issues, productLink) {

 const filters = ['<button type="button" data-warning-filter="all" aria-pressed="true">Tất cả ('+number.format(issues.affected)+')</button>'];
 const sections = [];
 for (const group of warningGroups) {
  const isAging = group.key === 'aging';
  const rows = isAging ? issues.aging : issues.warnings.filter(row=>warningGroup(row) === group.key);
  if(isAging&&!rows.length){
   filters.push('<button type="button" data-warning-filter="aging" aria-pressed="false">Bán chậm (0)</button>');
   const examples=[['Áo nỉ cổ tròn',7,35,2],['Quần kaki dáng suông',6,42,0],['Áo polo cổ bẻ',9,30,4]];
   const demo=examples.map(([name,qty,days,sold])=>'<li><div><strong>'+name+'</strong><p class="am-muted">Nhập cách đây '+days+' ngày · Bán '+sold+' chiếc trong 30 ngày</p></div><div class="am-warning-qty">Còn '+qty+' chiếc</div></li>').join('');
   sections.push('<section class="am-warning-group" data-warning-group="aging" data-example hidden><header><h3>Minh họa · 3 mẫu</h3></header><p class="am-note">Chưa có hàng bán chậm. Ví dụ bên dưới không tính vào thống kê.</p><ul>'+demo+'</ul></section>');
   continue;
  }
  if (!rows.length) continue;
  filters.push(`<button type="button" data-warning-filter="${group.key}" aria-pressed="false">${group.title} (${number.format(rows.length)})</button>`);
  const products = rows.map(row=>`<li><div>${productLink(row.product)}${isAging
   ? `<p class="am-muted">${e([row.product.labelInfo?.color,...(row.product.sizes || [])].filter(Boolean).join(' · '))} · Đã bán <b>${number.format(row.sold)}</b> trong ${issues.agingDays} ngày</p>
      <p class="am-muted">Nhập gần nhất ${e(M.date(row.lastReceived))} · ${number.format(row.days)} ngày trước</p>`
   : warningSizeLines(row)}</div>
   <div class="am-warning-qty"><small>Số lượng trong cửa hàng</small><strong>${number.format(row.qty)} ${e(productUnit(row.product))}</strong></div></li>`);
  sections.push(`<section class="am-warning-group" data-warning-group="${group.key}"><header><h3>${group.title}</h3><span>${number.format(rows.length)} mặt hàng</span></header><ul>${products.join('')}</ul></section>`);
 }
 return `<div class="am-warning-filters" role="group" aria-label="Lọc cảnh báo">${filters.join('')}</div>${sections.join('')}`;
}
function showStockIssue(key) {
 const issues = ERP.stockAttention(M.data);
 const productLink = product=>`<button type="button" class="am-text-btn" data-stock-product="${e(product.code)}"><strong>${e(product.name)}</strong><small>${e(product.code)}</small></button>`;
 const rule = `<p class="am-note">Hàng bán chậm là hàng còn tồn, đã qua ít nhất ${issues.agingDays} ngày từ lần nhập gần nhất và bán dưới ${issues.saleLimit} chiếc trong ${issues.agingDays} ngày gần đây.</p>`;
 const listing = warningDirectory(issues,productLink);
 M.dialog({title:'Cảnh báo tồn kho',wide:true,body:rule+listing,onOpen(form){
  const filters = form.querySelectorAll('[data-warning-filter]');
  filters.forEach(button=>button.addEventListener('click',()=>{
   for (const filter of filters) filter.setAttribute('aria-pressed',String(filter===button));
   for (const section of form.querySelectorAll('[data-warning-group]')) {
    section.hidden = button.dataset.warningFilter === 'all' ? section.hasAttribute('data-example') : button.dataset.warningFilter !== section.dataset.warningGroup;
   }
  }));
  if (key === 'aging') form.querySelector('[data-warning-filter="aging"]')?.click();
  form.querySelectorAll('[data-stock-product]').forEach(button=>button.addEventListener('click',()=>showProduct(button.dataset.stockProduct)));
 }});
}
function topProductsPanel(products) {
 return `<section class="am-panel">
  <div class="am-panel-head"><div><h2>Sản phẩm bán tốt</h2></div><button class="am-btn ghost small" type="button" data-top-products aria-haspopup="dialog">Xem chi tiết</button></div>
  ${products.length?`<div class="am-top-products">${products.slice(0,5).map((product,i)=>`<div class="am-top-product"><span class="am-product-rank">${String(i+1).padStart(2,'0')}</span>${productArt(product)}<div><strong>${e(product.name)}</strong><small>${e(product.code)}</small></div><span><strong>${number.format(n(product.qty))} sản phẩm</strong><small>${M.money(product.revenue)}</small></span></div>`).join('')}</div>`:M.empty('Chưa có sản phẩm bán trong kỳ')}
 </section>`;
}
function showTopProducts() {
 const metrics = currentMetrics();
 const products = metrics.topProducts.map((product,index)=>({...product,rank:index+1}));
 const period = Reports.periodLabel(M.period,M.periodValue);
 M.dialog({title:'Chi tiết sản phẩm bán tốt',wide:true,
  body:`<div class="am-bestsellers-toolbar">
   <p class="am-note">${e(period)} · Xếp theo số lượng bán giảm dần</p>
   <label class="am-search">${M.icon('search')}<input type="search" data-top-search aria-label="Tìm sản phẩm bán tốt" placeholder="Tìm mã hoặc tên sản phẩm…"></label>
   <p class="am-note" data-top-count role="status" aria-live="polite"></p>
  </div><div class="am-bestsellers-results" data-top-results role="region" aria-label="Danh sách sản phẩm bán tốt" tabindex="0"></div>`,
  onOpen(form){
   form.closest('dialog').classList.add('am-bestsellers-dialog');
   const query = form.querySelector('[data-top-search]');
   const results = form.querySelector('[data-top-results]');
   const count = form.querySelector('[data-top-count]');
   const draw = ()=>{
    const filtered = products.filter(product=>Search.match([product.code,product.modelCode,product.legacyModelCode,product.name],query.value));
    count.textContent = `${number.format(filtered.length)} / ${number.format(products.length)} mặt hàng`;
    results.innerHTML = overviewTable(['Hạng','Sản phẩm','Số lượng bán','Doanh thu'],filtered.map(product=>`<tr>
     <td>${number.format(product.rank)}</td>
     <td><button type="button" class="am-text-btn" data-product-sales="${e(product.code)}" aria-haspopup="dialog"><strong>${e(product.name)}</strong><small>${e(product.code)}</small></button></td>
     <td class="am-right">${number.format(product.qty)}</td>
     <td class="am-right am-nowrap">${M.money(product.revenue)}</td>
    </tr>`),products.length?'Không tìm thấy sản phẩm phù hợp':'Chưa có sản phẩm bán trong kỳ');
    results.scrollTop = 0;
   };
   const openSales=code=>{
    const product=products.find(row=>row.code===code);
    if(!product)return;
    const invoices=metrics.transactions.filter(doc=>doc.type==='sale' && (doc.items||[]).some(line=>line.code===code));
    M.showInvoiceList('Hóa đơn bán · '+product.name,invoices,'Chưa có hóa đơn bán trong kỳ',code);
   };
   results.addEventListener('click',event=>{
    const link=event.target.closest('[data-product-sales]');
    if(link)openSales(link.dataset.productSales);
   });
   query.addEventListener('input',draw);
   draw();
  }
 });
}
function paymentPanel(cash, bank, cod=0) {
 const total = cash + bank + cod, cashPercent = total ? cash / total * 100 : 0;
 return `<section class="am-panel">
  <div class="am-panel-head"><div><h2>Phương thức thanh toán</h2></div>${M.icon('bank')}</div>
  <div class="am-payment-total"><span>Tổng đã thu</span><strong>${M.money(total)}</strong></div>
  <div class="am-payment-bar" role="img" aria-label="Tiền mặt ${e(M.money(cash))}, chuyển khoản ${e(M.money(bank))}, COD ${e(M.money(cod))}"><i style="width:${cashPercent}%"></i><i style="width:${total?bank/total*100:0}%"></i><i style="background:#186957;width:${total?cod/total*100:0}%"></i></div>
  <div class="am-payment-row"><span><i class="cash"></i>Tiền mặt</span><strong>${M.money(cash)}</strong></div>
  <div class="am-payment-row"><span><i class="bank"></i>Chuyển khoản</span><strong>${M.money(bank)}</strong></div>
  ${cod?'<div class="am-payment-row"><span><i style="background:#186957"></i>COD</span><strong>'+M.money(cod)+'</strong></div>':''}
 </section>`;
}
M.register('overview',{
 title:'Thống kê sơ bộ',
 render(){
  const s=currentMetrics(), stock=M.data.stock.total;
  const issues=ERP.stockAttention(M.data);
  return `${overviewToolbar()}
   <div class="am-stat-grid am-overview-cards">
    ${overviewCard('Doanh thu thực thu',M.money(s.revenue),'wallet','revenue',M.revenueNote(s.transactions,s.revenue),true)}
    ${overviewCard('Hóa đơn bán',number.format(s.orderCount),'sales','orders','Đã thanh toán')}
    ${overviewCard('Phiếu đổi hàng',number.format(s.transactions.filter(d=>d.type==='exchange').length),'returns','exchange','Đã xử lý')}
    ${overviewCard('Sản phẩm đã bán',number.format(s.unitsSold),'shopping','sold','Theo hóa đơn gốc')}
    ${overviewCard('Tổng số mẫu',number.format(modelGroups().length),'inventory','models','Mỗi mẫu tính một lần')}
    ${overviewCard('Tổng số lượng',number.format(stock),'inventory','stock','Cộng tất cả kích cỡ')}
   </div>
   <div class="am-dashboard-main">
    <section class="am-panel am-revenue-panel">
     <div class="am-panel-head"><h2>Biểu đồ doanh thu</h2></div>
     ${revenueChart(s.buckets)}
    </section>
    ${renderAttention(issues)}
   </div>
   <div class="am-grid am-dashboard-lower">${topProductsPanel(s.topProducts)}${paymentPanel(s.cash,s.bank,s.transactions.filter(d=>d.method==='COD').reduce((sum,d)=>sum+ERP.grossReceived(d),0))}</div>
   ${employeeRevenueTable(s.employeeRevenue)}
   <section class="am-panel">
    <div class="am-panel-head"><h2>Giao dịch gần đây</h2><button class="am-btn ghost small" type="button" data-go="sales">Hóa đơn bán</button></div>
    ${transactionTable(s.transactions.slice(0,5),'Chưa có giao dịch trong kỳ')}
   </section>`;
 },
 bind(root){
  root.querySelectorAll('[data-overview-view]').forEach(button=>button.addEventListener('click',()=>{
   const key=button.dataset.overviewView;
   if(key==='stock'||key==='models') showStoreQuantities();
   else showOverviewTransactions(key);
  }));
  root.querySelectorAll('[data-stock-issue]').forEach(button=>button.addEventListener('click',()=>showStockIssue(button.dataset.stockIssue)));
  root.querySelector('[data-top-products]').addEventListener('click',showTopProducts);
  root.querySelectorAll('[data-overview-employee]').forEach(button=>button.addEventListener('click',()=>M.showEmployeeProfile(button.dataset.overviewEmployee,button.dataset.employeeName)));
  root.querySelectorAll('[data-employee-sales]').forEach(button=>button.addEventListener('click',()=>showEmployeeSales(button.dataset.employeeSales,button.dataset.employeeName)));
  root.querySelectorAll('[data-employee-exchanges]').forEach(button=>button.addEventListener('click',()=>showEmployeeSales(button.dataset.employeeExchanges,button.dataset.employeeName,'exchange')));
  root.querySelectorAll('[data-period]').forEach(button=>button.addEventListener('click',()=>{
   M.period=button.dataset.period;M.periodValue=M.today().slice(0,M.period==='year'?4:M.period==='month'?7:10);render();
  }));
  root.querySelector('#am-period-value').addEventListener('change',event=>{if(!event.target.value||!event.target.checkValidity())return;M.periodValue=event.target.value;render();});
 }
});
function productUnit(product){return window.AtinoCatalog?.unitFor(product)||'sản phẩm';}
function productIcon(product){
 const category=String(product?.category||M.data?.products?.find(row=>row.code===product?.code)?.category||'').toLocaleLowerCase('vi');
 if(/balo|túi/.test(category))return 'backpack';
 if(/giày|dép|tất/.test(category))return 'shoe';
 if(/mũ/.test(category))return 'cap';
 if(/dây lưng/.test(category))return 'belt';
 if(/quần/.test(category))return 'pants';
 return 'shirt';
}
function productArt(product, large = false){
 const catalogProduct = M.data.products?.find(row => row.code === product.code);
 const model = product.modelCode || catalogProduct?.modelCode || product.code;
 const imageCode = product.legacyModelCode || catalogProduct?.legacyModelCode || model;
 const seedMatch = /^SP0?(0[1-9]|10)$/.exec(imageCode || '');
 const photo = imageUrl(product.image || catalogProduct?.image) ||
   (seedMatch ? 'assets/products/' + 'SP' + seedMatch[1] + '.webp' : '');
 const content = photo ? `<img src="${e(photo)}" alt="" loading="lazy">` : M.icon(productIcon(product));
 return `<span class="am-product-art${large ? ' large' : ''}">${content}</span>`;
}
const emptyStock = {total:0,sizes:[]};
function productStock(product){return M.data.stock.byProduct.get(product.code) ?? emptyStock;}
function productQuantity(product){return productStock(product).total;}
function sizeNeedsReplenishment(product){
 return ERP.lowStockSizes(M.data, product, product.variants ? modelStock(product) : productStock(product));
}
function modelGroups(){return window.AtinoProductGroups.groups(M.data.products,false);}
function modelStock(product){
 const variants=M.data.products.filter(p=>(p.modelCode||p.code)===(product.modelCode||product.code));
 return {total:variants.reduce((t,p)=>t+productQuantity(p),0),sizes:variants.flatMap(p=>productStock(p).sizes.map(row=>({...row,code:p.code,color:p.labelInfo?.color||''}))).sort((a,b)=>['S','M','L','XL','XXL','2XL','3XL','Một cỡ'].indexOf(a.size)-['S','M','L','XL','XXL','2XL','3XL','Một cỡ'].indexOf(b.size))};
}
function loadInventoryView(){
 const {role,code}=M.data.user;
 const key='atino:inventory-view:'+role+':'+code;
 if(key===inventoryViewKey)return;
 inventoryViewKey=key;
 inventoryScrollToRestore=null;
 Object.assign(inventoryFilters,{search:'',category:'',source:''});
 try{
  const saved=JSON.parse(sessionStorage.getItem(key));
  if(typeof saved?.search==='string')inventoryFilters.search=saved.search;
  if(['viewer','original'].includes(saved?.source))inventoryFilters.source=saved.source;
  if(typeof saved?.category==='string')inventoryFilters.category=saved.category;
  if(Number.isFinite(saved?.scrollY)&&saved.scrollY>=0)inventoryScrollToRestore=saved.scrollY;
 }catch{}
}
function saveInventoryView(){
 if(!M.data||M.route!=='inventory'||!inventoryViewKey)return;
 try{
  sessionStorage.setItem(inventoryViewKey,JSON.stringify({...inventoryFilters,scrollY:window.scrollY}));
 }catch{}
}
window.addEventListener('pagehide',saveInventoryView);

const viewerCatalog = {
 "SP011": {
  "code": "SP011",
  "images": {
   "Kem": "SP011-0.webp",
   "Trắng": "SP011-3.webp",
   "Xanh lam": "SP011-2.webp",
   "Đen": "SP011-1.webp"
  }
 },
 "SP012": {
  "code": "SP012",
  "images": {
   "Kem": "SP012-2.webp",
   "Xanh lam": "SP012-0.webp",
   "Đen": "SP012-1.webp"
  }
 },
 "SP013": {
  "code": "SP013",
  "images": {
   "Kem": "SP013-2.webp",
   "Xanh lam": "SP013-1.webp",
   "Đen": "SP013-0.webp"
  }
 },
 "SP028": {
  "code": "SP006",
  "images": {
   "Kem": "SP006-1.webp",
   "Trắng": "SP006-0.webp",
   "Xanh lam": "SP006-2.webp"
  }
 },
 "SP026": {
  "code": "SP001",
  "images": {
   "Kem": "SP001-2.webp",
   "Xanh lam": "SP001-1.webp",
   "Đen": "SP001-0.webp"
  }
 },
 "SP029": {
  "code": "SP007",
  "images": {
   "Kem": "SP007-2.webp",
   "Xanh lam": "SP007-0.webp",
   "Đen": "SP007-1.webp"
  }
 },
 "SP027": {
  "code": "SP005",
  "images": {
   "Kem": "SP005-2.webp",
   "Xanh lam": "SP005-1.webp",
   "Đen": "SP005-0.webp"
  }
 },
 "SP030": {
  "code": "SP008",
  "images": {
   "Kem": "SP008-2.webp",
   "Xanh lam": "SP008-1.webp",
   "Đen": "SP008-0.webp"
  }
 },
 "SP014": {
  "code": "SP014",
  "images": {
   "Kem": "SP014-2.webp",
   "Xanh lam": "SP014-1.webp",
   "Đen": "SP014-0.webp"
  }
 },
 "SP015": {
  "code": "SP015",
  "images": {
   "Kem": "SP015-0.webp",
   "Xanh lam": "SP015-2.webp",
   "Đen": "SP015-1.webp"
  }
 },
 "SP016": {
  "code": "SP016",
  "images": {
   "Kem": "SP016-2.webp",
   "Xanh lam": "SP016-1.webp",
   "Đen": "SP016-0.webp"
  }
 },
 "SP017": {
  "code": "SP017",
  "images": {
   "Kem": "SP017-2.webp",
   "Xanh lam": "SP017-1.webp",
   "Đen": "SP017-0.webp"
  }
 },
 "SP018": {
  "code": "SP018",
  "images": {
   "Kem": "SP018-0.webp",
   "Xanh lam": "SP018-2.webp",
   "Đen": "SP018-1.webp"
  }
 },
 "SP019": {
  "code": "SP019",
  "images": {
   "Kem": "SP019-2.webp",
   "Xanh lam": "SP019-0.webp",
   "Đen": "SP019-1.webp"
  }
 },
 "SP020": {
  "code": "SP020",
  "images": {
   "Kem": "SP020-1.webp",
   "Trắng": "SP020-0.webp",
   "Xanh lam": "SP020-2.webp"
  }
 },
 "SP021": {
  "code": "SP021",
  "images": {
   "Kem": "SP021-0.webp",
   "Xanh lam": "SP021-2.webp",
   "Đen": "SP021-1.webp"
  }
 },
 "SP022": {
  "code": "SP022",
  "images": {
   "Kem": "SP022-2.webp",
   "Xanh lam": "SP022-1.webp",
   "Đen": "SP022-0.webp"
  }
 },
 "SP023": {
  "code": "SP023",
  "images": {
   "Kem": "SP023-2.webp",
   "Xanh lam": "SP023-1.webp",
   "Đen": "SP023-0.webp"
  }
 },
 "SP024": {
  "code": "SP024",
  "images": {
   "Kem": "SP024-2.webp",
   "Xanh lam": "SP024-0.webp",
   "Đen": "SP024-1.webp"
  }
 }
};
const originalCatalog = new Set(["SP001","SP002","SP003","SP004","SP005","SP006","SP007","SP008","SP009","SP010","SP025"]);
function filteredProducts(){
 const {search,category,source}=inventoryFilters;
 return modelGroups().filter(product=>{
  const viewer=viewerCatalog[product.modelCode];
  if(source==='viewer'&&!viewer)return false;
  if(source==='original'&&!originalCatalog.has(product.modelCode))return false;
  return (!category||product.category===category) && Search.match([product.name,product.modelCode,product.legacyModelCode,product.code,product.category,viewer?.code],search);
 });
}
function viewerImages(product,colors){
 const viewer=viewerCatalog[product.modelCode];
 if(!viewer)return '';
 const images=colors.filter(color=>viewer.images[color]).map(color=>
  '<figure style="margin:0;text-align:center"><img width="76" height="76" style="display:block;border-radius:6px" src="assets/viewer-catalog/'+e(viewer.images[color])+'" alt="'+e(product.name+' · '+color)+'"><figcaption>'+e(color)+'</figcaption></figure>');
 return '<div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin:14px 0"><strong>Mã Viewer '+e(viewer.code)+'</strong>'+images.join('')+'</div>';
}
function goodsProductLink(product){
 return `<button type="button" class="am-product-link" data-product-view="${e(product.code)}" aria-haspopup="dialog">${productArt(product)}<span><strong>${e(product.name)}</strong><small>${e(product.modelCode||product.code)}${viewerCatalog[product.modelCode]?' · Viewer '+e(viewerCatalog[product.modelCode].code):''}</small></span></button>`;
}
function monthlySalesBadge(qty){
 if(qty>30) return M.badge('Bán chạy','green');
 if(qty<5) return M.badge('Bán chậm','amber');
 return M.badge('Bán ổn định','blue');
}
function inventoryMonthlySales(){
 const period=M.data.storeMonth;
 return period ? new Map(Object.entries(period.soldByVariant)) : ERP.monthlyUnitsSold(M.data.movements);
}
function inventoryRows(){
 const products=filteredProducts();
 if(!products.length) return M.empty('Không tìm thấy sản phẩm');
 const sold=inventoryMonthlySales();
 const rows=products.map(product=>{
  const qty=product.variants.reduce((t,p)=>t+(sold.get(p.code)||0),0);
  return `<tr><td>${goodsProductLink(product)}</td><td>${e(product.category)}</td>
   <td class="am-right am-stock-qty"><strong>${number.format(modelStock(product).total)}</strong></td>
   <td class="am-right am-nowrap">${sellingPriceHtml(product)}</td>
   <td>${monthlySalesBadge(qty)}<small class="am-sales-quantity">Đã bán ${number.format(qty)} ${e(productUnit(product))}</small></td></tr>`;
 });
 return `<table class="am-table am-inventory-table"><thead><tr><th>Sản phẩm</th><th>Danh mục</th><th class="am-right">Tồn kho</th><th class="am-right">Giá bán</th><th>Sức bán tháng này</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}
function inventoryFigures(){
 const products=modelGroups();
 const lowSizes=[], empty=[];
 for(const product of products){
  if(product.active===false) continue;
  if(modelStock(product).total<=0) empty.push(product);
  else for(const size of sizeNeedsReplenishment(product)) lowSizes.push({product,size});
 }
 lowSizes.sort((a,b)=>a.size.total-b.size.total || a.product.code.localeCompare(b.product.code));
 return {products,lowSizes,empty};
}
function showStoreQuantities(){
 const products=modelGroups();
 const rows=products.map(product=>`<tr><td><button type="button" class="am-text-btn am-quantity-link" data-quantity-code="${e(product.code)}" aria-haspopup="dialog">${e(product.name)}</button></td><td>${number.format(modelStock(product).total)}</td></tr>`);
 M.dialog({title:'Số lượng trong cửa hàng',body:'<div class="am-quantity-list">'+overviewTable(['Tên sản phẩm','Tổng số lượng'],rows,'Cửa hàng chưa có hàng')+'</div>',onOpen(form){
  form.querySelectorAll('[data-quantity-code]').forEach(button=>button.addEventListener('click',()=>{
   const product=products.find(row=>row.code===button.dataset.quantityCode);
   const stock=modelStock(product);
   const colors=[...new Set(stock.sizes.map(row=>row.color))];
   const sizeNames=[...new Set(stock.sizes.map(row=>row.size))];
   const sizes=sizeNames.map(size=>{const quantities=colors.map(color=>stock.sizes.filter(r=>r.size===size&&r.color===color).reduce((t,r)=>t+r.total,0));return `<tr><td>${e(size)}</td>${quantities.map(q=>`<td>${number.format(q)}</td>`).join('')}<td><strong>${number.format(quantities.reduce((t,q)=>t+q,0))}</strong></td></tr>`;});
   M.dialog({title:product.name,body:`<div class="am-quantity-detail"><div class="am-quantity-summary"><span>${e(product.modelCode||product.code)}</span><strong>Tổng số lượng&nbsp; ${number.format(stock.total)}</strong></div>${overviewTable(['Kích cỡ',...colors,'Tổng'],sizes,'Chưa có kích cỡ')}</div>`});
  }));
 }});
}
function showInventoryFigure(key,figures){
 if(key==='available') return showStoreQuantities();
 const {products,lowSizes,empty}=figures;
 let headers,rows,title,emptyMessage;
 if(key==='low-sizes'){
  title='Kích cỡ cần bổ sung';
  headers=['Sản phẩm','Kích cỡ','Số lượng còn','Tình trạng kích cỡ'];
  rows=lowSizes.map(({product,size})=>`<tr><td>${goodsProductLink(product)}</td><td>${e(size.size)}${size.color?" · "+e(size.color):""}</td><td>${number.format(size.total)}</td>
   <td>${size.total<=0?M.badge('Hết size','red'):M.badge('Sắp hết size','amber')}</td></tr>`);
  emptyMessage='Chưa có kích cỡ cần bổ sung';
 }else{
  const soldOut=key==='sold-out';
  title=soldOut?'Sản phẩm hết hàng':'Sản phẩm';
  headers=['Sản phẩm','Danh mục','Số lượng trong cửa hàng'];
  rows=(soldOut?empty:products).map(product=>`<tr><td>${goodsProductLink(product)}</td>
   <td>${e(product.category)}</td><td>${number.format(modelStock(product).total)}</td></tr>`);
  emptyMessage=soldOut?'Không có sản phẩm hết hàng':'Chưa có sản phẩm';
 }
 M.dialog({title,wide:true,body:overviewTable(headers,rows,emptyMessage),onOpen:bindInventoryRows});
}
function bindInventoryRows(root){
 root.querySelectorAll('[data-product-view]').forEach(button=>button.addEventListener('click',()=>showProduct(button.dataset.productView)));
}
function updateInventoryRows(root){
 const results=root.querySelector('#am-inventory-results');
 results.innerHTML=inventoryRows();
 root.querySelector('#am-inventory-count').textContent=number.format(filteredProducts().length)+' mẫu sản phẩm';
 bindInventoryRows(results);
 saveInventoryView();
}
function editProduct(code,onCreated){
 if(!M.isManager)return;
 const all=M.data.products;
 const product=all.find(p=>p.code===code)||{};
 const modelId=p=>p.modelCode||p.code;
 const models=[...new Map(all.map(p=>[modelId(p),p])).values()];
 const variants=code?all.filter(p=>modelId(p)===modelId(product)):[];
 const unique=values=>[...new Set(values.filter(Boolean))];
 const clothing=value=>/^(?:ao|quan|bo|vay|dam)\b/.test(value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d'));
 const other='__other__';
 const colorTags=[];
 const normalizeColor=value=>value.trim().normalize('NFC').replace(/\s+/g,' ');
 const options=(values,selected)=>values.map(value=>'<option value="'+e(value)+'"'+(value===selected?' selected':'')+'>'+e(value)+'</option>').join('');
 const extraOption='<option value="'+other+'">KHÁC</option>';
 const extraInput=(name,label,limit)=>name==='productColor' && !code ?
   '<div class="am-field" hidden data-extra-field="productColor"><span>Màu sắc</span><div class="am-color-entry"><span data-color-tags></span><input aria-label="Tên màu mới" name="productColorOther" maxlength="80" placeholder="Nhập màu và nhấn Enter" disabled required></div></div>' :
   '<label class="am-field" hidden data-extra-field="'+name+'">'+label+'<input name="'+name+'Other" maxlength="'+limit+'" disabled required></label>';
 const choice=(label,name,values,selected,limit,newLabel,placeholder='')=>
   '<div class="am-attribute-choice"><label class="am-field">'+label+'<select name="'+name+'" required>'+
   (placeholder?'<option value="">'+placeholder+'</option>':'')+options(values,selected)+extraOption+'</select></label>'+
   extraInput(name,newLabel,limit)+'</div>';
 const categories=unique([...Object.keys(window.AtinoCatalog?.prefixes||{}),'Balo','Mũ','Tất',...all.map(p=>p.category)]).sort((a,b)=>a.localeCompare(b,'vi'));
 const units=unique(['Chiếc','Cái',...all.map(p=>p.unit)]);
 const colors=unique((code?variants:all).map(p=>p.labelInfo?.color)).sort((a,b)=>a.localeCompare(b,'vi'));
 const standard=['M','L','XL','2XL'];
 const modelField=code?'<p class="am-muted am-span-2" data-variant-note></p>':onCreated?'':
   '<label class="am-field am-span-2">Mẫu sản phẩm<select name="modelCode"><option value="">Tạo mẫu mới</option>'+
   models.map(p=>'<option value="'+e(modelId(p))+'">'+e(p.name)+' · '+e(modelId(p))+'</option>').join('')+'</select></label>';
 const sizesField='<div class="am-span-2" data-product-size hidden>'+(code?
   '<label class="am-field">Kích cỡ<select name="size" required></select></label>':
   '<fieldset class="op-product-sizes"><legend>Kích cỡ</legend><div class="op-size-options" data-size-options></div></fieldset>')+
   extraInput('size','Kích cỡ mới',40)+'</div>';
 const readChoice=(form,name)=>{const input=form.elements.namedItem(name);return (input.value===other?form.elements.namedItem(name+'Other').value:input.value).trim();};
 M.dialog({title:code?'Chỉnh sửa sản phẩm · '+modelId(product):'Thêm sản phẩm',wide:true,
   body:'<div class="am-form-grid">'+modelField+'<div class="am-form-grid am-span-2" data-model-fields>'+
     '<label class="am-field">Tên sản phẩm<input name="name" maxlength="160" required value="'+e(product.name||'')+'"></label>'+
     choice('Danh mục','category',categories,product.category,80,'Tên danh mục mới','Chọn danh mục')+
     choice('Đơn vị tính','unit',units,product.unit||'Chiếc',30,'Đơn vị tính mới')+
     '<label class="am-field">Giá bán (đ)<input name="price" data-money inputmode="numeric" min="0" max="999999999999999" value="'+e(AtinoMoney.format(product.price))+'" required></label></div>'+
     choice('Màu','productColor',colors,product.labelInfo?.color,80,'Tên màu mới','Chọn màu')+
     '<div class="am-field" data-photo-field><span>Ảnh sản phẩm</span><div class="am-actions"><button type="button" class="am-btn secondary" data-photo-choose>Tải ảnh sản phẩm</button>'+
     '<input hidden name="photoFile" type="file" accept="image/jpeg,image/png,image/webp"><img data-photo-preview hidden width="54" height="54" style="object-fit:contain" alt="Ảnh sản phẩm đã chọn"></div>'+
     '<span data-photo-error role="alert"></span></div>'+sizesField+'</div>',
   onOpen(form){
     const f=form.elements, modelFields=form.querySelector('[data-model-fields]'), sizeGroup=form.querySelector('[data-product-size]');
     const tagList=form.querySelector('[data-color-tags]');
     if(tagList){
       const input=f.productColorOther;
       function renderTags(){
         input.required=!colorTags.length;
         tagList.replaceChildren(...colorTags.map((color,index)=>{
           const chip=document.createElement('span'),remove=document.createElement('button');
           chip.className='am-color-tag';chip.append(color);
           remove.type='button';remove.textContent='×';remove.setAttribute('aria-label','Bỏ màu '+color);
           remove.onclick=()=>{colorTags.splice(index,1);renderTags();input.focus();};
           chip.append(remove);return chip;
         }));
       }
       input.addEventListener('keydown',event=>{
         if(event.key!=='Enter' || event.isComposing || event.keyCode===229)return;
         event.preventDefault();
         const color=normalizeColor(input.value);
         if(color && !colorTags.some(tag=>tag.toLocaleLowerCase('vi')===color.toLocaleLowerCase('vi')))colorTags.push(color);
         input.value='';renderTags();
       });
       f.productColor.addEventListener('change',()=>{if(f.productColor.value===other)queueMicrotask(()=>input.focus());});
     }
     const fileInput=f.photoFile, preview=form.querySelector('[data-photo-preview]'), error=form.querySelector('[data-photo-error]');
     const choose=form.querySelector('[data-photo-choose]');
     choose.onclick=()=>fileInput.click();
     fileInput.onchange=async()=>{
       const file=fileInput.files[0];
       if(!file)return;
       fileInput.setCustomValidity('Ảnh đang được xử lý.');
       choose.disabled=true;
       delete preview.dataset.upload;
       preview.hidden=true;
       error.textContent='';
       try{
         const url=await AtinoImages.thumbnail(file,640);
         if(url.length>360000)throw new Error('Ảnh quá lớn. Hãy chọn ảnh nhỏ hơn.');
         preview.src=url;preview.dataset.upload=url;preview.hidden=false;
       }catch(err){error.textContent=err.message;fileInput.value='';}
       finally{fileInput.setCustomValidity('');choose.disabled=false;}
     };
     const customField=(name,visible)=>{
       const label=form.querySelector('[data-extra-field="'+name+'"]');label.hidden=!visible;label.querySelector('input').disabled=!visible;
     };
     let lastSizeGroup='';
     function update(){
       const model=models.find(p=>modelId(p)===f.modelCode?.value);
       form.querySelector('[data-photo-field]').hidden=Boolean(model);
       modelFields.hidden=Boolean(model);
       modelFields.querySelectorAll('input,select').forEach(input=>input.disabled=Boolean(model));
       for(const name of ['category','unit','productColor']) customField(name,!f[name].disabled && f[name].value===other);
       const category=model?.category || readChoice(form,'category');
       const clothes=clothing(category), sizeMode=category?(clothes?'clothing':'other'):'';
       const currentColor=f.productColor.value;
       const matching=variants.filter(p=>p.labelInfo?.color===currentColor);
       const groupKey=JSON.stringify([sizeMode,code?currentColor:'']);
       if(lastSizeGroup!==groupKey){
         lastSizeGroup=groupKey;
         const known=all.filter(p=>clothing(p.category||'')===clothes).flatMap(p=>p.sizes||[]);
         const sizes=clothes&&!code?standard:unique([...(clothes?standard:['Freesize']),...known,...matching.flatMap(p=>p.sizes||[])]);
         if(code){
           const selection=matching.find(p=>p.code===code)?.sizes?.[0] || matching[0]?.sizes?.[0] || sizes[0];
           f.size.innerHTML=options(sizes,selection)+extraOption;
         }else{
           form.querySelector('[data-size-options]').innerHTML=(clothes?sizes:[...sizes,other]).map(size=>
             '<label><input type="checkbox" name="sizes" value="'+e(size)+'"'+(!clothes&&size==='Freesize'?' checked':'')+'> '+(size===other?'KHÁC':e(size))+'</label>').join('');
         }
       }
       sizeGroup.hidden=!category;
       if(code)f.size.disabled=!category;
       else sizeGroup.querySelector('fieldset').disabled=!category;
       customField('size',Boolean(category) && (code?f.size.value===other:form.querySelector('[name=sizes]:checked[value="__other__"]')!=null));
       if(code){
         const size=readChoice(form,'size'), color=readChoice(form,'productColor');
         const existing=variants.find(p=>p.labelInfo?.color===color && p.sizes.includes(size));
         form.querySelector('[data-variant-note]').textContent=existing?'Mẫu '+modelId(product)+' · Biến thể '+existing.code:'Thêm biến thể vào mẫu '+modelId(product);
       }
     }
     form.addEventListener('change',update);
     form.addEventListener('input',event=>{if(event.target.name?.endsWith('Other'))update();});
     update();
     if(onCreated) f.namedItem('name').focus();
   },
   async onSubmit(form){
     const f=form.elements, data=new FormData(form);
     const fields={modelCode:code?modelId(product):(f.modelCode?.value || ''),color:readChoice(form,'productColor')};
     if(!code && f.productColor.value===other){
       const pending=normalizeColor(f.productColorOther.value);
       const colors=[...colorTags];
       if(pending && !colors.some(c=>c.toLocaleLowerCase('vi')===pending.toLocaleLowerCase('vi'))) colors.push(pending);
       if(!colors.length || colors.length>30) throw new Error('Nhập từ 1 đến 30 màu.');
       fields.colors=colors;fields.color=colors[0];
     }
     const photo=form.querySelector('[data-photo-preview]').dataset.upload;
     if(!f.category.disabled && photo) fields.uploadedPhoto=photo;
     if(!f.category.disabled) Object.assign(fields,{name:f.namedItem('name').value.trim(),category:readChoice(form,'category'),unit:readChoice(form,'unit'),price:AtinoMoney.read(f.price)});
     fields.sizes=code?[readChoice(form,'size')]:data.getAll('sizes').map(size=>size===other?f.sizeOther.value.trim():size);
     const category=fields.category||models.find(p=>modelId(p)===fields.modelCode)?.category||'';
     if(!code&&clothing(category)){
       if(!fields.sizes.length||fields.sizes.some(size=>!standard.includes(size)))throw new Error('Chọn kích cỡ sản phẩm.');
       const colors=fields.colors||[fields.color];
       if(fields.modelCode&&fields.sizes.includes('2XL')&&all.some(p=>modelId(p)===fields.modelCode&&
          colors.some(c=>c.trim().toLowerCase()===p.labelInfo?.color?.trim().toLowerCase())&&
          p.sizes?.some(size=>size.trim().toUpperCase()==='XXL'))){
         throw new Error('Màu này đã có kích cỡ 2XL (XXL). Vui lòng kiểm tra lại.');
       }
     }
     if(!fields.sizes.length || fields.sizes.some(size=>!size))throw new Error('Chọn hoặc nhập kích cỡ.');
     if(code){
       const existing=variants.find(p=>p.labelInfo?.color===fields.color && p.sizes.includes(fields.sizes[0]));
       if(existing)fields.code=existing.code;
       else fields.updateModelDetails=true;
     }
     const saved=await ERP.saveProduct(fields);
     await M.refresh();
     if(onCreated)onCreated(saved.id,saved.ids);
     M.toast(code?'Đã lưu sản phẩm.':'Đã thêm sản phẩm.');
   }
 });
}
M.createReceiptProduct=onCreated=>editProduct(undefined,onCreated);
function productDocumentTable(docs,code){
 const types={receipt:'Nhập kho',dispatch:'Xuất kho',transfer:'Điều chuyển cũ',restock:'Nhập lại hàng',sale:'Bán hàng',exchange:'Đổi hàng'};
 const selected=M.data.products.find(p=>p.code===code);
 const codes=new Set(M.data.products.filter(p=>selected&&(p.modelCode||p.code)===(selected.modelCode||selected.code)).map(p=>p.code));
 const units=items=>(items||[]).reduce((sum,item)=>sum+(codes.has(item.code)?n(item.qty):0),0);
 const rows=docs.map(doc=>{
  const qty=units(doc.items);
  let movement=number.format(qty);
  if(doc.type==='exchange'){
   const returned=units(doc.returnedItems);
   movement=(returned?`<span class="am-flow-in">+${number.format(returned)} nhận lại</span>`:'')+(qty?`<span class="am-flow-out">−${number.format(qty)} giao khách</span>`:'');
  }
  return `<tr><td><button type="button" class="am-text-btn am-code" data-product-document="${e(doc.id)}" aria-haspopup="dialog">${e(doc.id)}</button></td>
   <td>${M.date(doc.when)}</td><td>${e(types[doc.type]||doc.type)}</td><td class="am-right">${movement}</td></tr>`;
 });
 return overviewTable(['Mã chứng từ','Ngày lập','Nghiệp vụ','Số lượng sản phẩm'],rows,'Chưa có chứng từ phù hợp');
}
function sellingPriceHtml(product){
 const price=ERP.salePrice(product,M.data.promotions);
 return price===product.price ? M.money(price) : '<strong>'+M.money(price)+'</strong><br><del class="am-muted">'+M.money(product.price)+'</del>';
}
function showProduct(code){
 const product=M.data.products.find(row=>row.code===code);
 if(!product) return;
 const stock=modelStock(product), unit=productUnit(product);
 const salesByCode=inventoryMonthlySales();
 const variantCodes=new Set(M.data.products.filter(row=>(row.modelCode||row.code)===(product.modelCode||code)).map(row=>row.code));
 const sold=[...variantCodes].reduce((sum,key)=>sum+(salesByCode.get(key)||0),0);
 const docs=M.data.movements.filter(doc=>
  (doc.items||[]).some(item=>variantCodes.has(item.code)) || (doc.returnedItems||[]).some(item=>variantCodes.has(item.code))
 ).sort((a,b)=>n(b.when)-n(a.when));
 const variants=stock.sizes.filter(row=>row.size!=='Chưa phân size'||row.total);
 const colors=[...new Set(variants.map(row=>row.color))];
 const sizeNames=[...new Set(variants.map(row=>row.size))];
 const variantRows=sizeNames.map(size=>{
  const rows=variants.filter(row=>row.size===size);
  const counts=colors.map(color=>rows.filter(row=>row.color===color).reduce((sum,row)=>sum+row.total,0));
  const labels=rows.map(row=>`<button type="button" class="am-btn ghost small" data-label-code="${e(row.code)}" data-label-size="${e(size)}" aria-label="In tem QR ${e(row.color)} cỡ ${e(size)}">${e(row.color)}</button>`).join(' ');
  return `<tr><td><strong>${e(size)}</strong></td>${counts.map(qty=>`<td>${number.format(qty)}</td>`).join('')}<td><strong>${number.format(counts.reduce((sum,qty)=>sum+qty,0))}</strong></td><td>${labels}</td></tr>`;
 });
 const dialog=M.dialog({title:product.name,wide:true,body:`<div class="am-product-detail-head">
  ${productArt(product,true)}<dl class="am-product-facts"><dt>Mã sản phẩm</dt><dd>${e(product.modelCode||code)}</dd><dt>Danh mục</dt><dd>${e(product.category)}</dd><dt>Giá bán</dt><dd>${sellingPriceHtml(product)}</dd></dl>
  ${M.isManager?'<button class="am-btn secondary small" type="button" data-detail-edit>Chỉnh sửa</button>':''}</div>
  ${product.description?`<p>${e(product.description)}</p>`:''}
  <div class="am-product-metrics"><div><span>Tồn kho</span><strong>${number.format(stock.total)} ${e(unit)}</strong></div>
  <div><span>Đã bán trong tháng</span><strong>${number.format(sold)} ${e(unit)}</strong></div>${monthlySalesBadge(sold)}</div>
  ${viewerImages(product,colors)}
  <h3 class="am-subheading">Tồn theo màu và kích cỡ</h3>
  ${overviewTable(['Kích cỡ',...colors,'Tổng','In tem QR theo màu'],variantRows,'Sản phẩm chưa có kích cỡ')}
  <div class="am-product-doc-head"><h3 class="am-subheading">${M.isManager?'Chứng từ gần nhất':'Chứng từ bạn lập'}</h3>
  <select aria-label="Loại chứng từ của sản phẩm" data-doc-type><option value="all">Tất cả chứng từ</option><option value="sale">Hóa đơn bán</option><option value="exchange">Hóa đơn đổi trả</option><option value="receipt">Nhập kho</option><option value="dispatch">Xuất kho</option></select></div>
  <div class="am-product-docs" data-doc-table>${productDocumentTable(docs,code)}</div>`,
  onOpen(form){
   form.querySelector('[data-detail-edit]')?.addEventListener('click',()=>{dialog.close();editProduct(code);});
   const table=form.querySelector('[data-doc-table]');
   form.querySelector('[data-doc-type]').addEventListener('change',event=>{
    const kind=event.target.value;
    const visible=kind==='all'?docs:docs.filter(doc=>doc.type===kind);
    table.innerHTML=productDocumentTable(visible,code);
    table.scrollTop=0;
   });
   table.addEventListener('click',event=>{
    const link=event.target.closest('[data-product-document]');
    if(link) M.showDocument(link.dataset.productDocument,code);
   });
  }
 });
}
M.showStoreQuantities = showStoreQuantities;
M.showProduct = showProduct;
M.register('inventory',{
 title:'Sản phẩm',
 render(){
 loadInventoryView();
 const figures=inventoryFigures();
 const total=M.data.stock.total;
 const cats=[...new Set(M.data.products.map(row=>row.category))];
 if(inventoryFilters.category&&!cats.includes(inventoryFilters.category))inventoryFilters.category='';
 return `<div class="am-stat-grid am-inventory-stats">
  ${overviewCard('Tổng số mẫu',number.format(figures.products.length),'inventory','models','Xem tất cả sản phẩm')}
  ${overviewCard('Tổng số lượng',number.format(total),'stock','available','Theo sản phẩm',true)}
  ${overviewCard('Kích cỡ cần bổ sung',number.format(figures.lowSizes.length),'alert','low-sizes','Còn ít hoặc đã hết')}
  ${overviewCard('Sản phẩm hết hàng',number.format(figures.empty.length),'inventory','sold-out','Hết mọi kích cỡ')}</div>
  <section class="am-panel"><div class="am-panel-head">
   <div class="am-list-title"><h2>Danh mục</h2><span id="am-inventory-count" class="am-muted" role="status">${number.format(filteredProducts().length)} mẫu sản phẩm</span></div>
   <div class="am-actions"><button type="button" class="am-btn secondary" id="am-stock-export">Xuất Excel</button>
    ${M.isManager?`<button type="button" class="am-btn" data-inventory-add>${M.icon('plus')} Thêm sản phẩm</button>`:''}</div>
  </div>
  <div class="am-toolbar am-filterbar">
  <label class="am-search">${M.icon('search')}<input type="search" id="am-stock-search" value="${e(inventoryFilters.search)}" placeholder="Tìm mã hoặc tên sản phẩm…" aria-label="Tìm sản phẩm"></label>
  <select id="am-stock-source" aria-label="Nguồn sản phẩm"><option value="">Tất cả sản phẩm</option><option value="viewer" ${inventoryFilters.source==='viewer'?'selected':''}>Từ Viewer</option><option value="original" ${inventoryFilters.source==='original'?'selected':''}>Hàng cũ</option></select>
  <select id="am-stock-category" aria-label="Danh mục sản phẩm"><option value="">Tất cả danh mục</option>${cats.map(cat=>`<option value="${e(cat)}" ${inventoryFilters.category===cat?'selected':''}>${e(cat)}</option>`).join('')}</select></div>
  <div class="am-table-wrap" id="am-inventory-results">${inventoryRows()}</div></section>`;
},
 bind(root){
 root.querySelectorAll('[data-overview-view]').forEach(button=>button.addEventListener('click',()=>showInventoryFigure(button.dataset.overviewView,inventoryFigures())));
 const input=root.querySelector('#am-stock-search');
 input.addEventListener('input',()=>{inventoryFilters.search=input.value;updateInventoryRows(root);});
 root.querySelector('#am-stock-source').addEventListener('change',event=>{inventoryFilters.source=event.target.value;updateInventoryRows(root);});
 root.querySelector('#am-stock-category').addEventListener('change',event=>{inventoryFilters.category=event.target.value;updateInventoryRows(root);});
 root.querySelector('[data-inventory-add]')?.addEventListener('click',()=>editProduct());
 root.querySelector('#am-stock-export').addEventListener('click',event=>{
  const sheets=Reports.inventorySheets(M.data,filteredProducts().flatMap(p=>p.variants));
  M.downloadWorkbook('Atino-hang-hoa-'+M.today()+'.xlsx',sheets,event.currentTarget);
 });
 bindInventoryRows(root);
 if(inventoryScrollToRestore!==null){
  const top=inventoryScrollToRestore;
  inventoryScrollToRestore=null;
  requestAnimationFrame(()=>{
   if(root.isConnected)window.scrollTo({top,behavior:'instant'});
  });
 }
}
});
})();
