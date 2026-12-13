/* Keep existing login and employee workflows connected to the management data. */
(() => {
'use strict';
const ERP=window.AtinoERP;
let priceDay = ERP.today();
function refreshDailyPrices() {
 const day = ERP.today();
 if (day === priceDay) return;
 priceDay = day;
 if (currentUser?.role === 'employee' && movementType === 'sale') updateTotal();
 const manager = window.AtinoManager;
 if (manager?.data && ['inventory','promotions'].includes(manager.route)) manager.go(manager.route);
}
document.addEventListener('visibilitychange', refreshDailyPrices);
setInterval(refreshDailyPrices, 30000);
byId('search').placeholder='Gõ tên hoặc mã, ví dụ: áo / ao…';
const buyerFields=window.AtinoCustomers.fields();
function readBuyer(root) {
 return window.AtinoCustomers.read(root);
}
const customerPanel=document.createElement('section');
customerPanel.id='checkout-customer';customerPanel.hidden=true;customerPanel.className='rounded-xl bg-slate-50 border border-slate-200 p-4';
customerPanel.innerHTML=`${buyerFields}<div id="checkout-shift"></div><p id="checkout-customer-error" class="text-sm text-red-700 mt-3" role="alert" hidden></p>`;
let refreshBuyerChoices = window.AtinoCustomers.bind(customerPanel);
byId('sale-total').before(customerPanel);
const paymentExtra=document.createElement('div');paymentExtra.id='checkout-payment-extra';paymentExtra.className='space-y-3 my-3';byId('payment-total').closest('.op-payment-layout').after(paymentExtra);
let loadSequence=0;

const stockFields=document.createElement('section');
stockFields.className='grid sm:grid-cols-2 gap-3';
stockFields.hidden=true;
stockFields.innerHTML='<p>Nơi nhận hàng <strong>Kho tổng</strong></p><label>Lý do xuất <textarea id="employee-export-reason" class="field" maxlength="300" rows="2" disabled></textarea></label>';
byId('supplier-field').after(stockFields);
function updateExportChoices() {
 const reason = byId('employee-export-reason');
 reason.disabled = movementType !== 'transfer';
 reason.required = movementType === 'transfer';
}
const baseStart=startMovement;
startMovement = function(type) {
 baseStart(type);
 if (type === 'sale') {
  window.AtinoCustomers.setCustomers(null);
  customerPanel.querySelector('.atino-customer-fields').outerHTML = buyerFields;
  refreshBuyerChoices = window.AtinoCustomers.bind(customerPanel);
 }
 byId('checkout-shift').replaceChildren();
 customerPanel.hidden = type !== 'sale';
 stockFields.hidden = type !== 'transfer';
 updateExportChoices();
 paymentExtra.replaceChildren();
 loadCustomers();
};
async function loadCustomers({throwOnError=false}={}){
 const stamp=++loadSequence;
 try{
  const data=await ERP.checkoutData();if(stamp!==loadSequence||!currentUser)return false;
  window.AtinoCustomers.setCustomers(data.customers);
  refreshBuyerChoices();
  if (movementType === 'sale') {
   const shift = byId('checkout-shift');
   const selected = shift.querySelector('select')?.value || '';
   shift.innerHTML = window.AtinoManager.shiftField(ERP.today(),data.shifts,currentUser.code);
   const field = shift.querySelector('select');
   if (field && [...field.options].some(option => option.value === selected)) field.value = selected;
  }
  state.promotions=data.promotions||[];
  if(movementType==='sale') updateTotal();
  byId('checkout-customer-error').hidden=true;
  return true;
 }catch(error){if(stamp===loadSequence){byId('checkout-customer-error').textContent=error.message;byId('checkout-customer-error').hidden=false;}if(throwOnError)throw error;return false;}
}
openPayment=async function(method,lines){
 const input={lines,method,shiftSlot:byId('checkout-shift').querySelector('select')?.value || '',...readBuyer(customerPanel)};
 const q=await ERP.quoteSale(input);pendingSale={lines,method,total:q.total,erpInput:input,requestId:requestId()};
 byId('payment-title').textContent='Thanh toán '+method.toLowerCase();
 byId('payment-items').innerHTML=window.AtinoDocuments.paymentTableHtml(q.items,{products:state.products});
 byId('payment-total').querySelector('strong').textContent=money.format(q.total);
 const breakdown=byId('payment-breakdown');
 breakdown.hidden=!q.cashAdjustment;
 breakdown.innerHTML=q.cashAdjustment ? `
   <div><dt>Tiền hàng sau giảm</dt><dd>${money.format(q.subtotal)}</dd></div>
   <div><dt>Làm tròn tiền mặt</dt><dd>${q.cashAdjustment > 0 ? '+' : ''}${money.format(q.cashAdjustment)}</dd></div>` : '';
 paymentExtra.innerHTML=`<p>Khách hàng: <strong>${escapeHtml([q.customerName,q.customerPhone].filter(Boolean).join(' · '))}</strong></p>${method==='Tiền mặt'?`<div class="ae-cash-fields"><label>Tiền khách đưa<input id="checkout-cash" class="field" data-money data-cash-digits inputmode="numeric" min="${q.total}" max="100000000000000" value="${AtinoMoney.format(q.total)}"></label><label>Tiền trả lại khách<output id="checkout-change" class="field" aria-live="polite">0 ₫</output></label></div>`:`<label class="block"><input id="checkout-transfer-confirmed" type="checkbox"> Tôi đã kiểm tra và nhận đủ tiền chuyển khoản</label>`}`;
 const cash=byId('checkout-cash');if(cash)cash.addEventListener('input',()=>{
   const received=AtinoMoney.read(cash);
   byId('checkout-change').textContent=!Number.isFinite(received)?'—':received<q.total?'Còn thiếu '+money.format(q.total-received):money.format(received-q.total);
 });
 byId('payment-error').textContent='';byId('confirm-sale').textContent='Xác nhận · Lưu hóa đơn';byId('confirm-sale').disabled=false;
 const showTransferQr=method==='Chuyển khoản'&&q.total>0&&Boolean(transferAccount);
 byId('transfer-qr-panel').hidden=!showTransferQr;byId('payment-qr').hidden=true;
 if(showTransferQr){byId('payment-account').textContent=transferAccount.number+' '+transferAccount.bank;try{drawQr(byId('payment-qr'),transferPayload(q.total));byId('payment-qr').hidden=false;}catch(error){byId('payment-error').textContent='Chưa tạo được QR. Kiểm tra thông tin chuyển khoản và xác nhận thủ công.';}}
 paymentDialog.showModal();byId('payment-title').focus();
};
window.AtinoCheckout={buyerFields,readBuyer,reloadChoices:()=>loadCustomers({throwOnError:true}),async save(draft){
 const cash=byId('checkout-cash');if(cash&&(cash.value===''||!cash.checkValidity()))throw new Error('Nhập đủ số tiền khách đưa.');
 const payload={...draft.erpInput,requestId:draft.requestId,expectedTotal:draft.total};if(cash)payload.cashReceived=AtinoMoney.read(cash);else payload.transferConfirmed=!!byId('checkout-transfer-confirmed')?.checked;
 const result=await ERP.saveSale(payload);await refreshStore();return state.movements.find(d=>d.id===result.id);
}};
const originalPersist=persistDocument;
persistDocument=async function(type,lines,extra={}){
 if(!currentUser||!['receipt','transfer'].includes(type))return originalPersist(type,lines,extra);
 const payload={type:type==='receipt'?'receipt':'dispatch',
   lines:lines.map(({code,size,qty,unitPrice,sellingPrice,note})=>({code,size,qty,...(type==='receipt'?{sellingPrice}:{unitPrice}),note}))};
 if(type==='transfer'){payload.reason=byId('employee-export-reason').value.trim();}
 const signature=JSON.stringify(payload);if(saveAttempt?.signature!==signature)saveAttempt={signature,key:requestId()};
 const result=await ERP.saveStockDocument({...payload,requestId:saveAttempt.key});await refreshStore();saveAttempt=null;return state.movements.find(d=>d.id===result.id);
};
const previousSignOut=signOutView;
signOutView=function(message=''){loadSequence++;window.AtinoCustomers.setCustomers(null);customerPanel.hidden=true;previousSignOut(message);};
const oldShow=show;
show=function(id){if(currentUser?.role==='manager'&&['home','staff'].includes(id)&&window.AtinoManager){window.AtinoManager.open().then(()=>window.AtinoManager.go(id==='staff'?'employees':'overview')).catch(error=>notify(error.message));return;}oldShow(id);};
})();
