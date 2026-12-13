(function () {
  'use strict';
  const M = window.AtinoManager;
  const ERP = window.AtinoERP;
  const Money = window.AtinoMoney;
  const Search = window.AtinoSearch;
  if (!M || !ERP) return;

  const stockStates = {receipt:documentFilters(),dispatch:documentFilters()};
  const salesState = documentFilters('month');
  const returnState = documentFilters();
  const savedDocumentViews = {
    sales: {filters:salesState, key:null, scrollToRestore:null},
    returns: {filters:returnState, key:null, scrollToRestore:null},
    receipts: {filters:stockStates.receipt, key:null, scrollToRestore:null},
    dispatches: {filters:stockStates.dispatch, key:null, scrollToRestore:null}
  };
  const standardSizes = ['S', 'M', 'L', 'XL', '2XL', '3XL'];
  const Groups=window.AtinoProductGroups;
  const unitFor = code => window.AtinoCatalog?.unitFor(product(code)) || 'sản phẩm';
  const E = value => M.esc(value == null ? '' : String(value));
  const num = value => Number(value) || 0;
  const sum = (rows, fn) => rows.reduce((total, row) => total + num(fn(row)), 0);
  const uid = prefix => prefix + '-' + (window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2));
  const product = code => (M.data.products || []).find(row => row.code === code);
  const customer = id => (M.data.customers || []).find(row => row.id === id);
  const supplier = id => (M.data.suppliers || []).find(row => row.id === id);
  const dateText = value => value ? M.date(value) : 'Chưa ghi nhận ngày';
  const productName = row => row.name || (M.data && product(row.code))?.name || row.code;
  const itemSearchText = items => (items || []).flatMap(row => [row.code, productName(row), (product(row.code) || {}).category]);
  const itemNames = items => [...new Set((items || []).map(productName).filter(Boolean))].join(', ');
  const quantity = doc => sum(doc.items || [], row => row.qty);
  const rawTotal = doc => sum(doc.items || [], row => row.lineTotal == null ? num(row.qty) * num(row.unitPrice) : row.lineTotal);
  const paidTotal = doc => ERP.documentPaidTotal(doc);
  const paidItems = doc => doc.type === 'sale' ? ERP.salePaidItems(doc) : doc.items;
  const canViewHistory = doc => doc.channel==="online" || M.isManager || ERP.revenueEmployee(doc).code === M.data.user.code;
  const canEditInvoice = doc => doc.channel!=="online" && M.isManager && !ERP.isVoidedSale(doc);
  const newest = list => [...list].sort((a, b) => (new Date(b.when || 0).getTime() || 0) - (new Date(a.when || 0).getTime() || 0));
  const activeProducts = (kind = 'sale') => (M.data.products || []).filter(row => row.active !== false || kind === 'dispatch' && (M.data.balances || []).some(balance => balance.code === row.code && num(balance.total) > 0));
  const invoiceCustomer = doc => doc.customerName || customer(doc.customerId)?.name || 'Khách lẻ';
  const invoiceCustomerPhone = doc => doc.customerPhone || customer(doc.customerId)?.phone || '—';
  const option = (value, label, selected) => '<option value="' + E(value) + '"' + (String(value) === String(selected) ? ' selected' : '') + '>' + E(label) + '</option>';
  const key = row => row.code + '\u0001' + (row.size || 'Chưa phân size');
  function day(value) {
    if (!value) return '';
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
    return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('-');
  }
  function available(code, size) {
    return M.data.stock.byProduct.get(Groups.resolve(M.data.products,code,size))?.sizes.find(row => row.size === size)?.total ?? 0;
  }
  function sizesFor(code, kind, color) {
    return Groups.sizes(M.data.products,code,color);
  }

  function status(doc) {
    if(doc.channel==='online' && doc.bankReview)return M.badge('Cần đối soát','amber');
    if(doc.channel==='online')return M.badge(webLabels[doc.webStatus]+(doc.paymentStatus==='confirmed'?' · Đã thanh toán':' · Chưa thu'),doc.paymentStatus==='confirmed'?'green':'neutral');
    if (ERP.isVoidedSale(doc)) return M.badge('Đã hủy', 'neutral');
    if (doc.type === 'receipt') return M.badge('Nhập kho', 'green');
    if (doc.type === 'dispatch') return M.badge('Xuất kho', 'amber');
    return M.badge(ERP.transactionStatus(doc), doc.type === 'exchange' ? 'blue' : 'green');
  }
  const figureHints = {
  "stock": "Xem số lượng theo sản phẩm",
  "value": "Xem giá trị từng phiếu nhập",
  "docs": "Xem danh sách phiếu kho",
  "profit": "Xem lợi nhuận theo chứng từ",
  "all": "Xem giao dịch trong bộ lọc",
  "sale": "Xem hóa đơn bán hàng",
  "exchange": "Xem các giao dịch đổi hàng",
  "returns": "Xem chi tiết phiếu đổi",
  "paid": "Xem tiền thu thêm theo phiếu",
  "print-queue": "Xem hàng chờ in",
  "items": "Xem số lượng theo mặt hàng"
};
  function stat(label, value, note, receiptView, featured = false) {
    const opening = receiptView ? '<button type="button" class="am-stat am-overview-card'+(featured ? ' am-stat-wide' : '')+'" data-figure-view="'+E(receiptView)+'" aria-haspopup="dialog">' : '<div class="am-stat">';
    return opening + '<div class="am-stat-top"><span>' + E(label) + '</span></div><strong>' + E(value) + '</strong>' + (note ? '<p>' + E(note) + '</p>' : '') + (receiptView ? '<span class="am-overview-card-foot"><span>'+E(figureHints[receiptView])+'</span>'+M.icon('chevron')+'</span></button>' : '</div>');
  }
  function field(label, body, full) {
    return '<label class="am-field' + (full ? ' am-span-2' : '') + '"><span>' + E(label) + '</span>' + body + '</label>';
  }
  function dateField(label, selector, value, type = 'date') {
    const input = '<input type="'+type+'" '+selector+' value="'+E(value)+'">';
    return field(label,M.dateInput(input,value,type));
  }
  function updateDateDisplay(input) {
    const display = input.parentElement.querySelector('[data-local-date-display]');
    if (display) display.textContent = input.value ? input.value.split('-').reverse().join('/') : input.type === 'month' ? 'mm/yyyy' : 'dd/mm/yyyy';
  }
  function filterReset(active) {
    return '<button type="button" class="am-btn secondary small am-filter-reset" data-op-filter-reset'+(active?'':' hidden')+'>Xóa lọc</button>';
  }
  function periodValue(period) {
    const length = {day:10,month:7,year:4}[period];
    return length ? ERP.today().slice(0,length) : '';
  }
  function documentFilters(defaultPeriod = 'all') {
    return {defaultPeriod,period:defaultPeriod,value:periodValue(defaultPeriod),from:'',to:'',search:''};
  }
  function loadDocumentView(route) {
    const view = savedDocumentViews[route];
    const filters = view.filters;
    const {role, code} = M.data.user;
    const employeeSales = route === 'sales' && role === 'employee';
    const key = 'atino:' + route + '-view:' + role + ':' + code + (employeeSales ? ':all-dates' : '');
    if (key === view.key) return;
    view.key = key;
    view.scrollToRestore = null;
    Object.assign(filters,documentFilters(route === 'sales' && !employeeSales ? 'month' : 'all'));
    try {
      const saved = JSON.parse(sessionStorage.getItem(key));
      if (!['day','month','year','custom','all'].includes(saved?.period)) return;
      filters.period = saved.period;
      for (const field of ['value','from','to','search']) {
        if (typeof saved[field] === 'string') filters[field] = saved[field];
      }
      if (Number.isFinite(saved.scrollY) && saved.scrollY >= 0) view.scrollToRestore = saved.scrollY;
    } catch {}
  }
  function saveDocumentView() {
    const view = savedDocumentViews[M.route];
    if (!M.data || !view?.key) return;
    try {
      sessionStorage.setItem(view.key,JSON.stringify({...view.filters,scrollY:window.scrollY}));
    } catch {}
  }
  window.addEventListener('pagehide',saveDocumentView);

  function bindRememberedDocumentView(root,route,renderResults,renderTotals) {
    const view = savedDocumentViews[route];
    bindDocumentFilters(root,view.filters,renderResults,renderTotals,saveDocumentView);
    if (view.scrollToRestore === null) return;
    const top = view.scrollToRestore;
    view.scrollToRestore = null;
    requestAnimationFrame(()=>{
      if (root.isConnected) window.scrollTo({top,behavior:'instant'});
    });
  }

  function inDocumentPeriod(when, {period,value,from,to}) {
    if (period === 'all') return true;
    const date = day(when);
    if (period === 'custom') return (!from && !to) || Boolean(date && (!from || date >= from) && (!to || date <= to));
    return Boolean(value && date && date.slice(0,value.length) === value);
  }
  function documentFilterError({period,value,from,to}) {
    if (period === 'custom') return from && to && from > to ? 'Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.' : '';
    if (period === 'year' && (!/^\d{4}$/.test(value) || Number(value) < 2000 || Number(value) > 2200)) {
      return 'Chọn năm từ 2000 đến 2200.';
    }
    if (!value && (period === 'day' || period === 'month')) return 'Chọn thời gian cho kỳ lọc.';
    return '';
  }
  function reportFilterLabel({period,value,from,to,search}) {
    let time = 'Toàn bộ thời gian';
    if (period === 'custom') {
      if (from && to) time = 'Từ ' + M.date(from) + ' đến ' + M.date(to);
      else if (from) time = 'Từ ' + M.date(from);
      else if (to) time = 'Đến ' + M.date(to);
    } else if (period !== 'all') {
      time = window.AtinoReports.periodLabel(period,value);
    }
    return time + (search.trim() ? ' · Tìm: '+search.trim() : '');
  }
  function documentTimeControl({period,value,from,to}) {
    if (period === 'all') return field('Thời gian','<input value="Mọi ngày" readonly>');
    if (period === 'custom') {
      return '<fieldset class="op-doc-time-range"><legend>Thời gian</legend><div class="op-doc-dates">' +
        dateField('Từ ngày','data-document-part="from"',from) + dateField('Đến ngày','data-document-part="to"',to) +
        '</div></fieldset>';
    }
    if (period === 'year') {
      return field('Thời gian','<input type="number" data-document-part="value" min="2000" max="2200" step="1" value="'+E(value)+'">');
    }
    return dateField('Thời gian','data-document-part="value"',value,period === 'month' ? 'month' : 'date');
  }
  function documentToolbar(state,searchLabel,placeholder) {
    const periods = [['day','Theo ngày'],['month','Theo tháng'],['year','Theo năm'],['custom','Khoảng ngày'],['all','Toàn bộ']];
    return '<div class="am-toolbar am-filterbar op-doc-filters"><div class="op-doc-period">'+
      field('Kỳ lọc','<select data-document-period>'+periods.map(([id,label])=>option(id,label,state.period)).join('')+'</select>')+
      '<div class="op-doc-time" data-document-time>'+documentTimeControl(state)+'</div></div>'+
      (state===salesState?'<select style="max-width:155px" data-channel aria-label="Kênh bán">'+[['','Tất cả kênh'],['desk','Tại quầy'],['online','Online']].map(([k,v])=>option(k,v,state.channel||'')).join('')+'</select>':'')+
      '<label class="am-search">'+M.icon('search')+'<input type="search" data-document-search aria-label="'+E(searchLabel)+
      '" placeholder="'+E(placeholder)+'" value="'+E(state.search)+'"></label>'+
      '<div class="am-actions">'+filterReset(false)+
      '<button type="button" class="am-btn secondary small" data-document-export>Xuất Excel</button></div></div>';
  }
  function bindDocumentFilters(root,state,renderResults,renderTotals,onChange) {
    const period = root.querySelector('[data-document-period]');
    const time = root.querySelector('[data-document-time]');
    const search = root.querySelector('[data-document-search]');
    const reset = root.querySelector('[data-op-filter-reset]');
    const excel = root.querySelector('[data-document-export]');
    const results = root.querySelector('[data-document-results]');
    const totals = root.querySelector('[data-document-totals]');
    function redraw() {
      const error = documentFilterError(state);
      results.innerHTML = error ? '<p class="am-error" role="alert">'+E(error)+'</p>' : renderResults();
      totals.innerHTML = error ? '' : renderTotals();
      excel.disabled = Boolean(error);
      reset.hidden = !state.channel && !state.search && state.period === state.defaultPeriod && state.value === periodValue(state.defaultPeriod);
    }
    const channel=root.querySelector('[data-channel]');
    if(channel){
      channel.onchange=()=>{state.channel=channel.value;filterChanged()};
      reset.addEventListener('click',()=>{state.channel=channel.value=''},true);
    }
    function filterChanged() {
      redraw();
      onChange?.();
    }
    period.addEventListener('change',()=>{
      state.period = period.value;
      state.value = periodValue(state.period);
      time.innerHTML = documentTimeControl(state);
      filterChanged();
    });
    function updateTime(event) {
      const input = event.target;
      const part = input.dataset.documentPart;
      if (!part || state[part] === input.value) return;
      state[part] = input.value;
      updateDateDisplay(input);
      filterChanged();
    }
    time.addEventListener('input',updateTime);
    time.addEventListener('change',updateTime);
    search.addEventListener('input',()=>{
      state.search = search.value;
      filterChanged();
    });
    reset.addEventListener('click',()=>{
      Object.assign(state,documentFilters(state.defaultPeriod));
      period.value = state.period;
      search.value = '';
      time.innerHTML = documentTimeControl(state);
      filterChanged();
      search.focus();
    });
    redraw();
  }

  const otherChoice = '__other__';
  function destinationChoices() {
    return [...new Set([...(M.data.suppliers || []).filter(row => row.active !== false).map(row => row.name), ...(M.data.movements || []).filter(row => row.type === 'dispatch').map(row => row.destination)].map(value => String(value || '').trim()).filter(value => value && value !== otherChoice && !ERP.isInternalDestination(value)))];
  }
  function choiceField(label, name, values, detailLabel, maximum, full) {
    return '<div class="am-stack' + (full ? ' am-span-2' : '') + '">' + field(label, '<select name="' + name + '" required><option value="">Chọn ' + E(label.replace(/\s*\*$/, '').toLocaleLowerCase('vi')) + '</option>' + values.map(value => option(value, value)).join('') + option(otherChoice, 'Khác — ghi rõ') + '</select>') +
      '<label class="am-field" data-choice-other="' + name + '" hidden><span>' + E(detailLabel) + '</span><input name="' + name + 'Other" maxlength="' + maximum + '" disabled placeholder="Nhập nội dung cụ thể"></label></div>';
  }
  function bindChoice(form, name) {
    const select = form.elements[name], detail = form.elements[name + 'Other'];
    const label = form.querySelector('[data-choice-other="' + name + '"]');
    const update = () => { const other = select.value === otherChoice;label.hidden = !other;detail.disabled = !other;detail.required = other; };
    select.addEventListener('change', update);update();
  }
  function choiceValue(form, name, label) {
    const value = String(form.elements[name]?.value || '').trim();
    if (!value) throw new Error('Hãy chọn ' + label + '.');
    if (value !== otherChoice) return value;
    const detail = String(form.elements[name + 'Other']?.value || '').trim();
    if (!detail) throw new Error('Hãy ghi rõ ' + label + ' khi chọn Khác.');
    return detail;
  }
  function kv(label, value) {
    return '<div class="am-kv"><span class="am-muted">' + E(label) + '</span><strong>' + E(value === '' ? '—' : value ?? '—') + '</strong></div>';
  }
  function formContext(entries) {
    return '<div class="op-form-context">' + entries.map(([label,value])=>'<span>'+E(label)+'<strong>'+E(value)+'</strong></span>').join('') + '</div>';
  }
  const operationStyles = document.createElement('style');
  operationStyles.textContent =
    '#manager-app .op-policy-tags{margin:0 0 18px;gap:8px}' +
    '#manager-app .op-policy-bar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:0 24px 20px}' +
    '#manager-app .op-sale-row-actions{display:inline-flex;align-items:center;gap:.35rem;white-space:nowrap}' +
    '#manager-app .op-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1rem;margin-bottom:1.25rem}' +
    '#manager-app .op-doc-title{display:flex;flex-direction:column;gap:.25rem}' +
    '#manager-app .op-sale-mark{position:relative;display:inline-block;align-self:flex-start;padding-bottom:3px}' +
    '#manager-app .op-sale-marked-edited::before,#manager-app .op-sale-marked-exchanged::after{content:"";position:absolute;inset-inline:0;bottom:0;border-bottom:2px solid;pointer-events:none}' +
    '#manager-app .op-sale-marked-edited::before{color:#b42332}' +
    '#manager-app .op-sale-marked-exchanged::after{color:#187541}' +
    '#manager-app .op-sale-marked-edited.op-sale-marked-exchanged{padding-bottom:6px}' +
    '#manager-app .op-sale-marked-edited.op-sale-marked-exchanged::before{bottom:4px}' +
    '#manager-app .op-sales-count{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.5rem 1rem}' +
    '#manager-app .op-sale-mark-key{display:inline-flex;flex-wrap:wrap;gap:.5rem 1rem}' +
    '#manager-app .op-sale-mark-text{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}' +
    '#manager-app .op-exchange-reason{overflow-wrap:anywhere}' +
    '#manager-app .op-line-editor{display:grid;gap:.5rem;margin-top:.875rem}' +
    '#manager-app .op-line-heading,#manager-app .op-editor-footer{display:flex;align-items:center;justify-content:space-between;gap:.5rem;flex-wrap:wrap}' +
    '#manager-app .op-line-heading h3{margin:0;font-size:1rem;line-height:1.4}' +
    '#manager-app .op-line-table{min-width:640px}' +
    '#manager-app .op-line-table select,#manager-app .op-line-table input:not([type=hidden]){font:inherit;font-size:.875rem;border:1px solid var(--am-border,#d8dfeb);border-radius:.5rem;padding:.35rem .5rem;max-width:100%;min-height:2.25rem;background:#fff;color:#182230}' +
    '#manager-app .op-line-table .op-product-select{width:100%;min-width:9rem}' +
    '#manager-app .op-line-table input[type=number]{width:5rem}' +
    '#manager-app .op-line-table td{vertical-align:middle}' +
    '#manager-app .op-line-stock{display:block;margin-top:.125rem;font-size:.8125rem}' +
    '#manager-app .op-line-stock:empty{display:none}' +
    '#manager-app .op-line-total,#manager-app .op-line-price{white-space:nowrap;font-variant-numeric:tabular-nums}' +
    '#manager-app .op-line-content{display:block;line-height:1.4}' +
    '#manager-app .op-line-remove{font-size:1.125rem;line-height:1;min-width:2rem;min-height:2rem;padding:.25rem}' +
    '#manager-app .op-form-context{display:flex;align-items:center;flex-wrap:wrap;gap:.25rem .875rem;margin:0 0 .625rem;color:#53647c;font-size:.875rem}' +
    '#manager-app .op-form-context strong{color:#283a53;font-weight:600;margin-left:.35rem}' +
    '#manager-app .op-edit-fields{grid-template-columns:minmax(0,1.4fr) minmax(0,1fr) minmax(0,1.1fr);align-items:end}' +
    '#manager-app .op-edit-fields .op-payment-check{align-self:end;min-height:2.25rem;align-items:center;overflow-wrap:anywhere}' +
    '#manager-app .op-edit-void{margin:.5rem 0 0;color:#9d2b39}' +
    '#manager-app .op-order-total{font-size:1rem;font-weight:700}' +
    '#manager-app .op-review{padding:.75rem .875rem;border:1px solid #bbd4ca;background:#f1f9f5;border-radius:.65rem;margin-top:.75rem}' +
    '#manager-app .op-review h3{margin:0 0 .5rem;font-size:1rem}' +
    '#manager-app .op-review .am-kv{display:flex;align-items:baseline;justify-content:space-between;gap:1rem;padding:.4rem 0}' +
    '#manager-app .op-review .op-grand-total{border-top:1px solid #cdded5;margin-top:.5rem;padding-top:.8rem;font-size:1.2rem}' +
    '#manager-app .op-payment{margin-top:1rem;padding-top:1rem;border-top:1px solid #d4dfd9}' +
    '#manager-app .op-payment-check{display:flex;gap:.65rem;align-items:flex-start;font-weight:500;font-size:1rem;line-height:1.5}' +
    '#manager-app .op-payment-check input{width:1.15rem;height:1.15rem;margin-top:.15rem;flex:none}' +
    '#manager-app .op-payment-note{margin:.5rem 0 0;font-size:.875rem;color:#4a596b}' +
    '#manager-app .op-return-qty{max-width:95px}' +
    '#manager-app .op-return-item{display:flex;align-items:center;gap:.75rem}' +
    '#manager-app .op-return-item input{width:1.1rem;height:1.1rem;flex:none}' +
    '#manager-app .op-exchange-impact{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:18px 0}' +
    '#manager-app .op-exchange-impact>div{min-width:0;padding:14px;border:1px solid #d7e4dd;border-radius:8px;background:#fff}' +
    '#manager-app .op-exchange-impact span,#manager-app .op-exchange-impact small{display:block;color:#526173;font-size:.875rem;line-height:1.6}' +
    '#manager-app .op-exchange-impact strong{display:block;font-size:1.125rem;line-height:1.5;color:#224735;margin:6px 0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}' +
    '#manager-app .op-exchange-items small{display:block;color:#526173;font-size:.875rem;margin-top:4px}' +
    '#manager-app .op-help{font-size:.875rem;line-height:1.6;color:#526173}' +
    '#manager-app .op-result-count{font-size:.875rem;color:#5b687a;margin:.3rem 1.5rem 1rem}' +
    '#manager-app .op-print-btn{margin-top:1rem}' +
    '#manager-app [hidden]{display:none!important}' +
    '#manager-app .op-summary-sales{grid-template-columns:repeat(4,minmax(0,1fr))}' +
    '@media(max-width:1150px){#manager-app .op-summary-sales{grid-template-columns:repeat(2,minmax(0,1fr))}}' +
    '@media(max-width:700px){#manager-app .op-summary,#manager-app .op-summary-sales,#manager-app .op-exchange-impact,#manager-app .op-edit-fields{grid-template-columns:1fr}#manager-app .op-summary .am-stat{padding:1rem}#manager-app .op-editor-footer{align-items:flex-start}}';
  document.head.append(operationStyles);

  const isStockKind = kind => kind === 'receipt' || kind === 'dispatch';
  const lineSummaryLabels = {
    receipt: ['Tổng thực nhận', 'Tổng giá trị theo giá bán'],
    dispatch: ['Tổng số xuất', 'Tổng giá trị'],
    exchange: ['Tổng số lượng giao thay thế', 'Tổng giá trị hàng giao thay thế'],
    sale: ['Tổng số lượng', 'Tổng tiền'],
  };

  function lineTotalsHtml(kind, count = '', value = '') {
    const labels = lineSummaryLabels[kind];
    return '<dl class="op-stock-totals" data-line-summary aria-live="polite"><div><dt>' + E(labels[0]) +
      '</dt><dd data-stock-count>' + E(count) + '</dd></div><div><dt>' + E(labels[1]) +
      '</dt><dd data-stock-value>' + E(value) + '</dd></div></dl>';
  }

  function lineEditorHtml(id, kind, title, canScan = false) {
    const headings = kind === 'receipt' ? ['Thực nhận', 'Giá bán niêm yết (đ)', 'Ghi chú từng món'] :
      kind === 'dispatch' ? ['Số lượng xuất', 'Giá bán niêm yết', 'Thành tiền', 'Tồn hiện tại', 'Tồn sau xuất', 'Ghi chú từng món'] : ['Số lượng', 'Đơn giá', 'Thành tiền'];
    return '<section class="op-line-editor op-line-editor--summary" data-line-editor="' + E(id) + '"><div class="op-line-heading"><h3>' + E(title) + '</h3>' +
      (kind === 'receipt' && M.isManager ? '<button class="am-btn secondary small" type="button" data-create-product>+ Tạo sản phẩm mới</button>' : '') +
      (canScan ? '<button class="am-btn secondary small" type="button" data-scan-replacement>Quét mã</button>' : '') + '</div>' +
      '<div class="am-table-wrap"><table class="am-table op-line-table"><thead><tr>' + ['Sản phẩm','Màu','Kích cỡ',...headings].map(heading=>'<th scope="col">'+heading+'</th>').join('') +
      '<th scope="col" aria-label="Thao tác"></th></tr></thead><tbody data-line-body></tbody></table></div>' +
      (isStockKind(kind) ? '<p class="op-stock-size-status" data-stock-size-status role="status" hidden></p>' : '') +
      '<div class="op-editor-footer"><button class="am-btn secondary small" type="button" data-line-add>+ Thêm dòng</button>' +
      lineTotalsHtml(kind) + '</div></section>';
  }
  function invoiceUnitPrice(invoice,code,size) {
    const items = invoice?.items || [];
    const exact = items.find(row => row.code === code && (row.size || 'Chưa phân size') === size);
    return exact?.unitPrice ?? items.findLast(row => row.code === code)?.unitPrice ?? ERP.salePrice(product(code), M.data.promotions);
  }
  function setupLines(form, id, kind, changed, invoice, initialLines) {
    const stock = isStockKind(kind);
    const sizePlaceholder = kind === 'receipt' ? 'Size' : kind === 'dispatch' ? 'Chọn size' : 'Chọn kích cỡ';
    const editingSale = kind === 'sale' && Array.isArray(initialLines);
    const savedItems = new Map((editingSale ? initialLines : []).map(row=>[row.code,row]));
    const showEmptyColor = stock || kind === 'exchange';
    const host = form.querySelector('[data-line-editor="' + id + '"]');
    const body = host.querySelector('[data-line-body]');
    let products = Groups.groups(activeProducts(kind),false);
    function productOptions(code) {
      return option('',products.length ? 'Chọn sản phẩm' : 'Chưa có sản phẩm',code) +
        products.map(p=>option(p.code,p.name,code)).join('') +
        (kind === 'receipt' && M.isManager ? option(otherChoice,'Khác') : '');
    }
    const removedLines=[];
    let sequence = 0;
    function read() {
      return [...body.querySelectorAll('[data-line-row]')].map(row => {
        const size=row.querySelector('[data-line-size]').value;
        const line = { code: Groups.resolve(M.data.products,row.querySelector('[data-line-code]').value,size,row.querySelector('[data-line-color]')?.value), size, qty: num(row.querySelector('[data-line-qty]').value) };

        if (stock) line.note = row.querySelector('[data-line-note]').value.trim();
        if (kind === 'receipt') line.sellingPrice = Money.read(row.querySelector('[data-receipt-price]'));
        if (kind === 'dispatch') line.unitPrice = product(line.code)?.price;
        return line;
      });
    }
    function updateStockSizes(changedRow) {
      const choices = [...body.querySelectorAll('[data-line-row]')].map(row => {
        const item = row.querySelector('[data-line-code]');
        const color = row.querySelector('[data-line-color]');
        const size = row.querySelector('[data-line-size]');
        item.title = item.selectedOptions[0]?.text || '';
        color.title = color.selectedOptions[0]?.text || '';
        const key = value => JSON.stringify([Groups.resolve(M.data.products, item.value, value, color.value), value]);
        return {row, size, key};
      });
      const taken = new Map();
      for (const {row, size, key} of choices) {
        if (row !== changedRow && size.value) taken.set(key(size.value), size);
      }
      const changed = choices.find(choice => choice.row === changedRow);
      if (changed?.size.value) {
        const key = changed.key(changed.size.value);
        if (taken.has(key)) changed.size.value = '';
        else taken.set(key, changed.size);
      }
      let needsAnotherSize = false;
      for (const {size, key} of choices) {
        let hasTakenSize = false;
        for (const choice of size.options) {
          if (!choice.value) continue;
          const owner = taken.get(key(choice.value));
          choice.disabled = Boolean(owner && owner !== size);
          choice.text = choice.value + (choice.disabled ? ' · đã có' : '');
          hasTakenSize ||= choice.disabled;
        }
        size.title = size.selectedOptions[0]?.text || '';
        needsAnotherSize ||= !size.value && hasTakenSize;
      }
      const status = host.querySelector('[data-stock-size-status]');
      status.hidden = !needsAnotherSize;
      status.textContent = needsAnotherSize ? 'Mẫu, màu và kích cỡ này đã có trong phiếu. Hãy tăng số lượng ở dòng đã có hoặc chọn biến thể khác.' : '';
    }
    function update(changedRow) {
      if (stock) updateStockSizes(changedRow);
      let count = 0;
      let total = 0;
      for (const row of body.querySelectorAll('[data-line-row]')) {
        const code = row.querySelector('[data-line-code]').value;
        const size = row.querySelector('[data-line-size]').value;
        const qty = num(row.querySelector('[data-line-qty]').value);
        const resolvedCode=Groups.resolve(M.data.products,code,size,row.querySelector('[data-line-color]')?.value);
        let price = 0;
        if (kind === 'receipt') {
          const input = row.querySelector('[data-receipt-price]');
          const variant = size ? resolvedCode : '';
          if (input.dataset.variant !== variant) {
            Money.set(input, product(variant)?.price);
            input.dataset.variant = variant;
          }
          price = Money.read(input);
        } else if (kind === 'dispatch') {
          const listedPrice = code && size ? product(resolvedCode)?.price : null;
          price = listedPrice ?? NaN;
          row.querySelector('[data-list-price]').textContent = listedPrice == null ? '—' : M.money(listedPrice);
          row.querySelector('[data-dispatch-amount]').textContent = listedPrice != null && qty > 0 ? M.money(qty * price) : '—';
          const inStock = code && size ? available(resolvedCode, size) : null;
          row.querySelector('[data-line-price-text]').textContent = inStock ?? '—';
          row.querySelector('[data-line-total]').textContent = inStock === null ? '—' : qty > inStock ? 'Vượt tồn' : inStock - qty;
        } else {
          const saved = savedItems.get(resolvedCode);
          price = kind === 'exchange' ? (product(code)?.price || 0) :
            saved?.paidTotal != null && saved.qty > 0 ? saved.paidTotal / saved.qty : num(invoiceUnitPrice(invoice,resolvedCode,size));
          row.querySelector('[data-line-stock]').textContent = code && size ? 'Tồn: ' + available(resolvedCode, size) + ' ' + unitFor(code) : '';
          row.querySelector('[data-line-price-text]').textContent = code ? M.money(price) : '—';
          row.querySelector('[data-line-total]').textContent = code ? M.money(qty * price) : '—';
        }
        if (code && (!stock || size)) { count += qty; total += qty * price; }
      }
      const summary = host.querySelector('[data-line-summary]');
      if (summary) {
        const amount = Number.isFinite(total) ? M.money(total) : '—';
        summary.querySelector('[data-stock-count]').textContent = count.toLocaleString('vi-VN');
        summary.querySelector('[data-stock-value]').textContent = amount;
      }
    }
    function removedRow(item,reason,undo) {
      const row=document.createElement('tr');
      row.className='op-removed-item';
      row.innerHTML='<td><del>'+E(productName(item))+'</del><br><small>Lý do: '+E(reason)+'</small></td><td>'+E(item.size||'Chưa phân size')+'</td><td>'+item.qty+'</td><td>'+M.money(item.unitPrice)+'</td><td>—</td><td>'+(undo?'<button type="button" class="am-btn secondary small">Hoàn tác</button>':'Đã xóa')+'</td>';
      if(kind === 'sale') row.insertCell(1).textContent=product(item.code)?.labelInfo?.color || '—';
      if(undo)row.querySelector('button').onclick=undo;
      return row;
    }
    function add(initial) {
      const original=invoice&&initial;
      const p = original || products.flatMap(g=>g.variants).find(row => row.code === (initial || {}).code);
      const code = p ? (original ? p.code : products.find(g=>g.variants.some(v=>v.code===p.code))?.code || p.code) : '';
      const selectedColor=p?.labelInfo?.color || product(p?.code)?.labelInfo?.color || Groups.colors(M.data.products,code)[0] || '';
      const options = original ? [initial.size||'Chưa phân size'] : code ? sizesFor(code, kind, selectedColor) : [];
      const selectedSize = initial && initial.size ? initial.size : (kind === 'receipt' ? options[0] : options.find(size => available(code, size) > 0) || options[0]);
      const row = document.createElement('tr');
      row.dataset.lineRow = String(++sequence);
      const itemField = original ? '<strong class="op-line-content">' + E(productName(original)) + '</strong><input type="hidden" data-line-code value="' + E(code) + '">' :
        '<select class="op-product-select" required data-line-code aria-label="Sản phẩm">' +
        productOptions(code) + '</select>';
      const colorField=original ? E(selectedColor)+'<input type="hidden" data-line-color value="'+E(selectedColor)+'">' :
        '<label class="op-color-choice"'+(code || showEmptyColor?'':' hidden')+'>'+
        '<select data-line-color aria-label="Màu sắc"'+(showEmptyColor && !code ? ' disabled' : '')+'>'+
        (showEmptyColor && !code ? option('', 'Chọn màu', '') : Groups.colors(M.data.products,code).map(color=>option(color,color,selectedColor)).join(''))+'</select></label>';
      const sizeField = original ? '<span class="op-line-content">' + E(selectedSize) + '</span><input type="hidden" data-line-size value="' + E(selectedSize) + '">' :
        '<select required data-line-size aria-label="Kích cỡ"' + (code ? '' : ' disabled') + '>' +
        (stock || !options.length ? option('', sizePlaceholder, selectedSize || '') : '') +
        options.map(size => option(size, size, selectedSize)).join('') + '</select>';
      const quantityField = '<td><input data-line-qty type="number" min="1" step="1" max="100000" required value="' +
        E(initial?.qty ?? '') + '" aria-label="' + (kind === 'receipt' ? 'Số thực nhận' : 'Số lượng') + '"></td>';
      const valueFields = kind === 'receipt' ? quantityField + '<td><input data-receipt-price data-money inputmode="numeric" min="1" max="1000000000" required aria-label="Giá bán niêm yết"></td><td><input data-line-note maxlength="350" aria-label="Ghi chú từng món"></td>' :
        quantityField + (kind === 'dispatch' ? '<td class="op-line-price" data-list-price>—</td><td class="op-line-total" data-dispatch-amount>—</td>' : '') + '<td class="op-line-price" data-line-price-text></td><td class="op-line-total" data-line-total></td>' +
        (kind === 'dispatch' ? '<td><input data-line-note maxlength="350" aria-label="Ghi chú từng món"></td>' : '');
      const stockHint = ['sale','exchange'].includes(kind) ? '<small class="am-muted op-line-stock" data-line-stock></small>' : '';
      const productCells = '<td>'+itemField+stockHint+'</td><td>'+colorField+'</td>';
      row.innerHTML = productCells + '<td>' + sizeField + '</td>' + valueFields + '<td><button type="button" class="am-btn ghost small op-line-remove" data-line-remove aria-label="Xóa dòng sản phẩm" title="Xóa dòng">×</button></td>';
      body.appendChild(row);
      row.dataset.selectedProduct = code;
      if(original)row.dataset.originalLine=String(invoice.items.indexOf(original));
      update(row);
      if (changed) changed();
    }
    function createProduct(target) {
      M.createReceiptProduct(code => {
        products = Groups.groups(activeProducts(kind),false);
        const selects = [...body.querySelectorAll('[data-line-code]')];
        for (const select of selects) select.innerHTML = productOptions(select.value);
        const selected = target || selects.find(select => !select.value);
        if (selected) {
          selected.value = products.find(group => group.variants.some(v=>v.code===code)).code;
          selected.dispatchEvent(new Event('change', {bubbles: true}));
        } else {
          add({code});
        }
      });
    }
    host.querySelector('[data-create-product]')?.addEventListener('click', () => createProduct());
    host.querySelector('[data-line-add]').addEventListener('click', () => add());
    body.addEventListener('click', event => {
      const button = event.target.closest('[data-line-remove]');
      if (!button) return;
      const row=button.closest('[data-line-row]');
      const item=invoice?.items[row.dataset.originalLine];
      if(item){
        const exchanges=ERP.saleLineExchanges(M.data,invoice.id,item);
        if(exchanges.length){
          const qty=sum(exchanges,row=>row.qty);
          M.dialog({title:'Mặt hàng đã có phiếu đổi',body:
            '<p><strong>'+E(productName(item))+' · '+E(item.size||'Chưa phân size')+'</strong> đã đổi '+qty+' sản phẩm. Hóa đơn phải giữ ít nhất '+qty+' sản phẩm của dòng này.</p>' +
            '<div class="am-actions">'+exchanges.map(row=>'<button type="button" class="am-btn secondary small" data-removal-exchange="'+E(row.id)+'">Xem phiếu '+E(row.id)+'</button>').join(' ')+'</div>',
            onOpen(dialogForm){
              for(const link of dialogForm.querySelectorAll('[data-removal-exchange]'))link.onclick=()=>{
                const id=link.dataset.removalExchange;
                openReturn(id, '', {navigate:false});
              };
            }
          });
          return;
        }
        M.dialog({title:'Xóa mặt hàng khỏi hóa đơn',submitLabel:'Xác nhận xóa',body:
          '<p>'+E(productName(item))+' · '+E(item.size||'Chưa phân size')+'</p>' +
          field('Lý do xóa','<textarea name="reason" rows="3" maxlength="300" required></textarea>'),
          onOpen(dialogForm){dialogForm.elements.reason.focus();},
          onSubmit(dialogForm){
            const reason=dialogForm.elements.reason.value.trim();
            if(!reason)throw new Error('Nhập lý do xóa mặt hàng.');
            const removal={code:item.code,size:item.size||'Chưa phân size',reason};
            removedLines.push(removal);
            const removed=removedRow(item,reason,()=>{
              removedLines.splice(removedLines.indexOf(removal),1);
              removed.replaceWith(row);update();changed();
            });
            row.replaceWith(removed);update();changed();
          }
        });
        return;
      }
      if (!invoice && !editingSale && body.children.length === 1) { M.toast('Phiếu cần ít nhất một dòng sản phẩm.'); return; }
      row.remove();
      update();
      if (changed) changed();
    });
    body.addEventListener('change', event => {
      const row = event.target.closest('[data-line-row]');
      if (event.target.matches('[data-line-code], [data-line-color]')) {
        const code = row.querySelector('[data-line-code]').value;
        const colorSelect=row.querySelector('[data-line-color]');
        if(event.target.matches('[data-line-code]')){
          if(kind === 'receipt' && M.isManager && code === otherChoice){
            event.target.value=row.dataset.selectedProduct;
            update();
            createProduct(event.target);
            return;
          }
          row.dataset.selectedProduct=code;
          const colors=Groups.colors(M.data.products,code);
          colorSelect.innerHTML=showEmptyColor && !code ? option('', 'Chọn màu', '') : colors.map(c=>option(c,c,colors[0])).join('');
          if (showEmptyColor) colorSelect.disabled = !code;
          else colorSelect.closest('label').hidden=!code;
        }
        const color=colorSelect.value,options=code?sizesFor(code,kind,color):[];
        const selected=options.find(size=>available(Groups.resolve(M.data.products,code,size,color),size)>0)||options[0];
        const placeholder = option('', sizePlaceholder, selected || '');
        const sizes = options.map(size=>option(size,size,selected)).join('');
        row.querySelector('[data-line-size]').innerHTML = (stock || !options.length ? placeholder : '') + sizes;
        row.querySelector('[data-line-size]').disabled=!code;
      }
      update(row);
      if (changed) changed();
    });
    body.addEventListener('input', event => {
      if (event.target.matches('[data-line-code]') || stock && event.target.matches('select')) return;
      update(); if (changed) changed();
    });
    if(invoice){
      invoice.items.forEach(add);
      for(const item of invoice.removedItems||[])body.appendChild(removedRow(item,item.reason));
    } else if (initialLines?.length) {
      initialLines.forEach(add);
    } else add();
    function scanItem(text) {
      const scanner = window.AtinoSalesQR;
      const variant = scanner.findVariant(M.data.products, text);
      const next = scanner.addToSale(variant, read(), (code,size) =>
        M.data.stock.byProduct.get(code)?.sizes.find(row => row.size === size)?.total ?? 0);
      const row = [...body.querySelectorAll('[data-line-row]')].find(line => {
        const size = line.querySelector('[data-line-size]').value;
        const code = Groups.resolve(M.data.products,line.querySelector('[data-line-code]').value,size,line.querySelector('[data-line-color]').value);
        return code === next.code && size === next.size;
      });
      if (row) {
        row.querySelector('[data-line-qty]').value = next.qty;
        update(row);
        if (changed) changed();
      } else {
        const empty = [...body.querySelectorAll('[data-line-row]')].find(line => !line.querySelector('[data-line-code]').value);
        add(next);
        empty?.remove();
        update();
        if (changed) changed();
      }
      return variant.product.name + ' · ' + variant.product.labelInfo.color + ' · ' + next.size + ' × ' + next.qty;
    }
    return { read, removedLines, scanItem };
  }

  function documentItems(items, paid, highlightCode = '') {
    return '<div class="am-table-wrap"><table class="am-table"><thead><tr><th>Sản phẩm</th><th>Kích cỡ</th><th class="am-right">Số lượng</th><th class="am-right">Đơn giá</th><th class="am-right">' + (paid ? 'Giá trị thực trả' : 'Thành tiền') + '</th></tr></thead><tbody>' +
      (items || []).map(row => {
        const knownPrice = Number.isFinite(row.unitPrice) && row.unitPrice > 0;
        const total = paid && row.paidTotal != null ? row.paidTotal : row.lineTotal == null ? num(row.qty) * num(row.unitPrice) : row.lineTotal;
        const traced = highlightCode && row.code === highlightCode;
        const rowTag = traced ? '<tr class="am-traced-product">' : '<tr>';
        const marker = traced ? '<small class="am-trace-label">Sản phẩm đang tra cứu</small>' : '';
        return rowTag + '<td><strong>' + E(productName(row)) + '</strong><br><span class="am-muted">' + E(row.code) + '</span>' + marker + '</td><td>' + E(row.size || 'Chưa phân size') + '</td><td class="am-right">' + E(row.qty) + '<small class="am-unit">' + E(unitFor(row.code)) + '</small></td><td class="am-right">' + (knownPrice ? M.money(row.unitPrice) : '<span class="am-muted">Chưa có giá</span>') + '</td><td class="am-right">' + (knownPrice ? M.money(total) : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function documentPeopleHtml(doc) {
    return ERP.documentPeople(doc, M.data.staff).map(([label, name]) => kv(label, name)).join('');
  }
  const stockTypes = {receipt:'Nhập kho', dispatch:'Xuất kho', transfer:'Điều chuyển cũ', restock:'Nhập lại hàng'};
  M.showDocument = function(id, highlightCode = '') {
    const movements = M.data?.movements || [];
    const reference = String(id);
    const doc = movements.find(row => row.id === reference) ||
      movements.find(row => row.legacyId && String(row.legacyId) === reference);
    if (!doc) {
      const exchange = M.data?.returns?.find(row => row.id === reference);
      if (exchange && canViewHistory(exchange)) return openReturn(exchange.id, highlightCode);
      return M.toast('Không tìm thấy chứng từ này.');
    }
    if (!canViewHistory(doc)) return M.toast('Không tìm thấy chứng từ này.');
    if (doc.type === 'exchange') return openReturn(doc.id, highlightCode);
    if (doc.type === 'sale') return showInvoice(doc.id, highlightCode);
    return showStockDetails(doc.id, highlightCode);
  };
  function openSavedEmployeeDocument(form, id) {
    if (M.isManager || !id) return;
    form.closest('dialog').addEventListener('close', () => M.showDocument(id), {once:true});
  }
  function showStockDetails(id, highlightCode = '') {
    const doc = (M.data.movements || []).find(row => row.id === id);
    if (!doc || !canViewHistory(doc)) return M.toast('Không tìm thấy phiếu này.');
    const pending = doc.receiptStatus === 'pending';
    const itemDetails = window.AtinoDocuments.stockHtml(doc, {...M.data, highlightCode, inDialog:true});
    const dialog = M.dialog({
      title:(doc.type === 'receipt' ? 'Phiếu nhập kho · ' : 'Phiếu xuất kho · ') + doc.id, wide:true, accentHeader:true,
      body:itemDetails + '<div class="am-actions"><button type="button" class="am-btn secondary" data-doc-excel>Xuất Excel</button>' +
        (doc.type === 'receipt' && !pending && doc.items.some(item => item.qty > 0 && item.size && item.size !== 'Chưa phân size') ? '<button type="button" class="am-btn secondary" data-op-labels>In tem QR sản phẩm</button>' : '') + '</div>',
      onOpen(form) {
        form.querySelector('[data-doc-excel]').onclick = event => exportDocument(doc,event.currentTarget);
        form.querySelector('[data-op-labels]')?.addEventListener('click', () => showLabels(doc.items.filter(item => item.qty > 0)));
      }
    });
  }
  function openStock(type) {
    if (type !== 'receipt' && !activeProducts(type).length) {
      M.toast('Chưa có sản phẩm phù hợp để xuất hàng.');
      return;
    }
    const isReceipt = type === 'receipt';
    const reviewLabel = isReceipt ? 'Xem lại phiếu nhập' : 'Xem lại phiếu xuất';
    const requestId = uid(type);
    let editor, reviewedPayload;
    M.dialog({ title: isReceipt ? 'Lập phiếu nhập kho' : 'Xuất hàng về kho tổng', wide: true, accentHeader: true, submitLabel: reviewLabel, body:
      formContext([['Ngày lập', dateText(ERP.today())], ['Nhân viên',M.data.user.name], [isReceipt ? 'Nguồn hàng' : 'Nơi nhận','Kho tổng']]) +
      field('Mã phiếu', '<input type="text" data-stock-code aria-label="Mã phiếu" value="Tự sinh khi lưu" readonly>') +
      (!isReceipt ? field('Lý do xuất *', '<textarea name="reason" rows="2" maxlength="300" required></textarea>', true) : '') +
      lineEditorHtml('stock', type, 'Hàng ' + (isReceipt ? 'nhập' : 'xuất')) +
      '<section class="op-review" data-op-stock-review hidden aria-live="polite"></section>',
      onOpen(form) {
        const dialog = form.closest('dialog');
        dialog.classList.add('op-stock-dialog');
        dialog.dataset.stockKind = type;
        const codeField = form.querySelector('[data-stock-code]');
        ERP.previewStockCode?.(type).then(({code}) => {
          codeField.value = code ?? 'Đã cấp hết mã';
        }).catch(() => {});
        const clearReview = () => {
          if (!reviewedPayload) return;
          reviewedPayload = undefined;
          form.querySelector('[data-op-stock-review]').hidden = true;
          setSubmit(form, reviewLabel);
        };
        editor = setupLines(form, 'stock', type, clearReview);
        form.addEventListener('input', clearReview);
        form.addEventListener('change', clearReview);
      },
      async onSubmit(form) {
        const data = new FormData(form);
        const payload = { requestId, type, lines: editor.read() };
        if (!isReceipt) payload.reason = data.get('reason') || '';
        const fingerprint = JSON.stringify(payload);
        if (reviewedPayload !== fingerprint) {
          const preview = isReceipt ? await ERP.previewReceipt(payload) : await ERP.previewDispatch(payload);
          const review = form.querySelector('[data-op-stock-review]');
          const summary = window.AtinoDocuments.stockSummary({...preview,type});
          review.innerHTML = '<h3>Kiểm tra phiếu</h3><div class="op-stock-review-totals">'+
            kv(isReceipt ? 'Tổng thực nhận' : 'Tổng số xuất',summary.qty)+
            kv(isReceipt ? 'Tổng giá trị theo giá bán' : 'Tổng giá trị',summary.retailTotal == null ? '—' : M.money(summary.retailTotal))+'</div>';
          review.hidden = false;
          reviewedPayload = fingerprint;
          setSubmit(form, isReceipt ? 'Xác nhận nhập kho' : 'Xác nhận xuất kho');
          review.scrollIntoView({block:'nearest'});
          return false;
        }
        const result = await ERP.saveStockDocument(payload);
        await M.refresh();
        const id = result?.id || result?.documentId;
        M.toast((isReceipt ? 'Đã nhập kho' : 'Đã xuất về kho tổng') + (id ? ' · ' + id : '') + '.');
        openSavedEmployeeDocument(form, id);
      }
    });
  }
  function stockSearchText(doc) {
    const s = supplier(doc.supplierId);
    return [doc.id, doc.legacyId, doc.supplierCode, doc.supplierId, doc.employeeId, doc.employeeName, doc.note, doc.destination, doc.reason, s && s.name, doc.supplierName, ...itemSearchText(doc.items),
      ...(doc.type === 'receipt' ? (doc.items || []).map(item => product(item.code)?.modelCode) : [])];
  }
  const stockHeading = kind => kind === 'receipt' ? 'Sổ nhập kho' : 'Sổ xuất kho';
  const stockSearchLabel = kind => kind === 'receipt' ? 'Tìm phiếu nhập kho' : 'Tìm phiếu xuất kho';
  function stockDocs(kind) {
    const state = stockStates[kind];
    return newest((M.data.movements || []).filter(doc => {
      if (doc.type !== kind || !canViewHistory(doc)) return false;
      return inDocumentPeriod(doc.when,state) && Search.match(stockSearchText(doc),state.search);
    }));
  }
  function stockTotals(kind) {
    const docs = stockDocs(kind);
    const availableNow = stat('Số lượng trong cửa hàng', M.data.stock.total + ' sản phẩm', '', 'stock');
    if (kind === 'receipt') {
      const confirmed = docs.filter(doc => doc.receiptStatus !== 'pending');
      return stat('Hàng đã nhập', sum(confirmed, quantity) + ' sản phẩm', confirmed.length + ' phiếu đã xác nhận', 'items', true) +
        stat('Phiếu nhập đã xác nhận', confirmed.length, '', 'docs') + availableNow;
    }
    return stat('Hàng đã xuất', sum(docs, quantity) + ' sản phẩm', '', 'items', true) + stat('Phiếu xuất kho', docs.length, 'Đã xác nhận', 'docs') + availableNow;
  }
  function receiptBreakdown(title, docs, code, kind='receipt') {
    const rows = docs.map(doc=>{
      const qty = code ? sum(doc.items.filter(i=>i.code===code),i=>i.qty) : quantity(doc);
      const amount = doc.receiptStatus === 'pending' ? 'Chờ xác nhận' : 'Đã nhập kho';
      return '<tr><td><button type="button" class="am-text-btn" data-open-receipt="'+E(doc.id)+'">'+E(doc.id)+'</button></td><td>'+E(dateText(doc.when))+'</td><td class="am-right">'+qty+'</td>'+(code||kind==='dispatch'?'':'<td class="am-right">'+E(amount)+'</td>')+'</tr>';
    });
    M.dialog({title,wide:true,body:rows.length?'<div class="am-table-wrap"><table class="am-table"><thead><tr><th>Mã phiếu</th><th>Ngày lập</th><th class="am-right">Số lượng</th>'+(code||kind==='dispatch'?'':'<th class="am-right">Trạng thái</th>')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>':M.empty('Chưa có phiếu nhập phù hợp'),onOpen(form){
      form.querySelectorAll('[data-open-receipt]').forEach(b=>b.onclick=()=>M.showDocument(b.dataset.openReceipt,code));
    }});
  }
  function openReceiptFigure(view,kind) {
    if(view==='stock') return M.showStoreQuantities();
    const docs=stockDocs(kind);
    const direction=kind==='receipt'?'nhập':'xuất';
    if(view==='docs') return receiptBreakdown(kind==='receipt'?'Phiếu nhập đã xác nhận':'Phiếu xuất kho',docs.filter(doc=>doc.receiptStatus!=='pending'),'',kind);
    const products=new Map();
    for(const doc of docs.filter(row => row.receiptStatus !== 'pending')) for(const line of doc.items||[]) {
      if(!products.has(line.code)) products.set(line.code,{name:productName(line),qty:0});
      products.get(line.code).qty+=num(line.qty);
    }
    M.dialog({title:'Hàng đã '+direction,body:products.size?'<label class="am-search"><input type="search" placeholder="Tìm tên hoặc mã hàng" aria-label="Tìm sản phẩm"></label><div class="am-table-wrap"><table class="am-table"><thead><tr><th>Sản phẩm</th><th class="am-right">Tổng lượng '+direction+'</th></tr></thead><tbody></tbody></table></div>':M.empty('Chưa có hàng '+direction+' trong bộ lọc'),onOpen(form){
      const input=form.querySelector('input'); if(!input)return;
      function draw(){
        const rows=[...products].filter(([code,p])=>Search.match([code,p.modelCode,p.legacyModelCode,p.name],input.value));
        form.querySelector('tbody').innerHTML=rows.map(([code,p])=>'<tr><td><button class="am-text-btn" type="button" data-import-code="'+E(code)+'">'+E(p.name)+'<small>'+E(code)+'</small></button></td><td class="am-right">'+p.qty+'</td></tr>').join('')||'<tr><td colspan="2">Không tìm thấy sản phẩm.</td></tr>';
      }
      const openProduct=code=>receiptBreakdown(products.get(code).name,docs.filter(doc=>doc.items.some(i=>i.code===code)),code,kind);
      input.oninput=draw;draw();
      form.addEventListener('click',event=>{
        const button=event.target.closest('[data-import-code]');if(!button)return;
        openProduct(button.dataset.importCode);
      });
    }});
  }
  function stockTable(kind) {
    const docs = stockDocs(kind);
    const receipt = kind === 'receipt';
    if (!docs.length) return M.empty(receipt ? 'Chưa có phiếu nhập kho phù hợp' : 'Chưa có phiếu xuất kho phù hợp', '');
    const headers = receipt ? ['Phiếu nhập', 'Nguồn hàng', 'Số lượng', 'Trạng thái', 'Người xác nhận'] : ['Phiếu xuất', 'Nơi nhận', 'Số lượng xuất', 'Người xuất'];
    return '<p class="op-result-count">' + docs.length + ' phiếu phù hợp</p><div class="am-table-wrap"><table class="am-table"><thead><tr>' + headers.map((label, index) => '<th' + (index === 2 || receipt && index === 3 ? ' class="am-right"' : '') + '>' + E(label) + '</th>').join('') + '<th></th></tr></thead><tbody>' + docs.map(doc => {
      const s = supplier(doc.supplierId);
      const partner = receipt ? s ? s.name : doc.supplierName || 'Chưa ghi nhận' : doc.destination || '—';
      const detail = receipt ? (doc.receiptStatus === 'pending' ? M.badge('Chờ xác nhận', 'amber') : M.badge('Đã nhập kho', 'green')) : '';
      return '<tr><td><div class="op-doc-title">' + ('<button type="button" class="am-text-btn" data-op-stock-detail="'+E(doc.id)+'">'+E(doc.id)+'</button>') + '<span class="am-muted">' + E(dateText(doc.when)) + '</span></div></td><td>' + E(partner) + '</td><td class="am-right">' + quantity(doc) + ' sản phẩm</td>' + (receipt ? '<td class="am-right">' + detail + '</td>' : '') + '<td>' + E(doc.employeeName || '—') + '</td><td><button type="button" class="am-btn secondary small" data-op-stock-detail="' + E(doc.id) + '">Chi tiết</button></td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  function exportItemVariant(item) {
    const color = item.color || item.labelInfo?.color || product(item.code)?.labelInfo?.color || '';
    return [item.code, productName(item), color, item.size];
  }

  function documentSheet(doc){
    const stock=['receipt','dispatch'].includes(doc.type);
    const exchange=doc.type==='exchange';
    const context=M.data;
    let headers,rows,title,meta,formats,totals;
    if(stock){
      const s=window.AtinoDocuments.stockSummary(doc,context);
      const pairs=Object.fromEntries(s.pairs);
      const receipt = doc.type === 'receipt';
      const pending = doc.receiptStatus === 'pending';
      title = receipt ? 'Phiếu nhập kho' : 'Phiếu xuất kho';
      meta = [[['Ngày lập',pairs['Ngày tạo']],['Người xác nhận',doc.employeeName || '—']],
        [[receipt ? 'Nguồn hàng' : 'Nơi nhận','Kho tổng'],['Trạng thái',pending ? 'Chờ xác nhận' : 'Đã xác nhận']]];
      if (!receipt && doc.reason) meta.push([['Lý do xuất',doc.reason]]);
      if (receipt && doc.supplierCode) meta.push([['Số phiếu Kho tổng',doc.supplierCode]]);
      if (receipt) meta.push([['Tổng giá trị theo giá bán',s.retailTotal == null ? '—' : M.money(s.retailTotal)]]);
      headers = ['Mã hàng','Sản phẩm','Màu','Kích cỡ','ĐVT',receipt ? 'Thực nhận' : 'Số lượng xuất','Giá bán niêm yết',...(receipt ? [] : ['Thành tiền']),'Ghi chú'];
      rows = s.rows.map(row => [row.displayCode,row.name,row.color || '',row.size,row.unit,
        pending ? null : row.qty,row.price ?? null,...(receipt ? [] : [row.value]),row.note]);
      formats = receipt ? {5:'integer',6:'money'} : {5:'integer',6:'money',7:'money'};
      totals = !receipt && s.retailTotal != null ? [5,7] : [5];
    }else{
      title=exchange?'Phiếu đổi hàng':'Hóa đơn bán hàng';
      const issuedAt=['Ngày lập',window.AtinoDocuments.dateTime(doc.when)];
      const buyer=['Khách hàng',invoiceCustomer(doc)];
      const employee=['Nhân viên',ERP.documentPeople(doc,context.staff)[0][1]];
      if(exchange){
        meta=[[issuedAt,buyer],[employee,['Hóa đơn gốc',doc.exchangeOf]]];
        meta.push([['Giá trị hàng đem đổi',M.money(doc.credit)],['Giá trị hàng giao thay thế',M.money(doc.replacementTotal??rawTotal(doc))]]);
        if (doc.reason) meta.push([['Lý do đổi', doc.reason]]);
        headers=['Loại dòng','Mã hàng','Sản phẩm','Màu','Kích cỡ','Số lượng','Giá trị dòng'];
        const rowsFor=(items,label)=>(items||[]).map(item=>[
          label,...exportItemVariant(item),item.qty,item.paidTotal??item.lineTotal??item.qty*item.unitPrice]);
        rows=[...rowsFor(doc.returnedItems,'Hàng đem đổi'),...rowsFor(doc.items,'Hàng giao thay thế')];
        formats={5:'integer',6:'money'};
      }else{
        meta=[[buyer,['Số điện thoại',invoiceCustomerPhone(doc)]],[issuedAt,employee]];
        meta.push([['Tổng trước giảm',M.money(rawTotal(doc))],[doc.birthdayPricing?'Giảm sinh nhật':'Khoản giảm',M.money(rawTotal(doc)-paidTotal(doc))]]);
        headers=['Mã hàng','Sản phẩm','Màu','Kích cỡ','Số lượng','Đơn giá bán','Trước giảm','Thực trả'];
        rows=paidItems(doc).map(i=>[...exportItemVariant(i),i.qty,i.unitPrice,i.lineTotal,i.paidTotal]);
        formats={4:'integer',5:'money',6:'money',7:'money'};totals=[4,6,7];
      }
      meta.push([['Thanh toán',methodText(doc)],[exchange?'Chênh lệch đã thu':'Thực thu',M.money(paidTotal(doc))]]);
    }
    const sheet=window.AtinoReports.listSheet(doc.id,[headers,...rows],{formats});
    sheet.title=title+' · '+doc.id;sheet.metadata=meta;sheet.totals=totals;sheet.filter=false;
    const productColumn=sheet.columns.find(column=>column.label==='Sản phẩm');
    productColumn.width=Math.max(28,productColumn.width);
    return sheet;
  }
  function exportDocument(doc,button){return M.downloadWorkbook(doc.id+'.xlsx',[documentSheet(doc)],button);}
  function exportStock(kind, button) {
    const receipt = kind === 'receipt';
    const name = receipt ? 'atino-nhap-kho-' : 'atino-xuat-kho-';
    const {listSheet,localTime}=window.AtinoReports;
    const subtitle=reportFilterLabel(stockStates[kind]);
    const summaries = [], details = [];
    for (const doc of stockDocs(kind)) {
      const pending = doc.receiptStatus === 'pending';
      const s = window.AtinoDocuments.stockSummary(doc,M.data);
      summaries.push([doc.id,localTime(doc.when),'Kho tổng',doc.employeeName,pending ? null : quantity(doc),
        pending ? 'Chờ xác nhận' : 'Đã xác nhận',s.retailTotal,...(receipt ? [] : [doc.reason || ''])]);
      for (const row of s.rows) details.push([doc.id,row.displayCode,row.name,row.color || '',row.size,
        pending ? null : row.qty,row.price ?? null,...(receipt ? [] : [row.value]),row.note]);
    }
    const summaryHeaders = ['Mã phiếu','Ngày giờ lập',receipt?'Nguồn hàng':'Nơi nhận','Người xác nhận','Số lượng','Trạng thái',receipt?'Tổng giá trị theo giá bán':'Tổng giá trị',...(receipt ? [] : ['Lý do xuất'])];
    const detailHeaders = ['Mã phiếu','Mã hàng','Sản phẩm','Màu','Kích cỡ',receipt ? 'Thực nhận' : 'Số lượng xuất','Giá bán niêm yết',...(receipt ? [] : ['Thành tiền']),'Ghi chú'];
    const summary = listSheet(stockHeading(kind),[summaryHeaders,...summaries],{subtitle,formats:{1:'datetime',4:'integer',6:'money'}});
    const detail = listSheet('Chi tiết theo kích cỡ',[detailHeaders,...details],{subtitle,formats:receipt ? {5:'integer',6:'money'} : {5:'integer',6:'money',7:'money'}});
    summary.totals = summaries.every(row=>row[6]!=null) ? [4,6] : [4];
    detail.totals = !receipt && details.every(row=>row[7]!=null) ? [5,7] : [5];
    M.downloadWorkbook(name+ERP.today()+'.xlsx',[summary,detail],button);
  }
  function registerStockPage(kind) {
    const receipt = kind === 'receipt';
    const state = stockStates[kind];
    const route = receipt ? 'receipts' : 'dispatches';
    M.register(route, {
      title: receipt ? 'Nhập kho' : 'Xuất kho', kicker: receipt ? 'TIẾP NHẬN HÀNG HÓA' : 'XUẤT HÀNG KHỎI CỬA HÀNG',
      render() {
        loadDocumentView(route);
        return '<div class="op-summary" data-document-totals>' + stockTotals(kind) + '</div>' +
          '<section class="am-panel"><div class="am-panel-head"><div><h2 data-op-stock-heading>' + stockHeading(kind) + '</h2></div><div class="am-actions">' +
          '<button type="button" class="am-btn" data-op-stock-new="' + kind + '">+ ' + (receipt ? 'Lập phiếu nhập' : 'Xuất về kho tổng') + '</button></div></div>' +
          documentToolbar(state,stockSearchLabel(kind),'Tìm mã phiếu hoặc sản phẩm…') +
          '<div data-document-results>'+stockTable(kind)+'</div></section>';
      },
      bind(root) {
        bindRememberedDocumentView(root,route,()=>stockTable(kind),()=>stockTotals(kind));
        root.addEventListener('click', event => {
          const figure=event.target.closest('[data-figure-view]');
          if(figure) return openReceiptFigure(figure.dataset.figureView,kind);
          const details = event.target.closest('[data-op-stock-detail]');
          if (event.target.closest('[data-op-stock-new]')) openStock(kind);
          if (details) M.showDocument(details.dataset.opStockDetail);
          const exportButton = event.target.closest('[data-document-export]');
          if (exportButton) exportStock(kind, exportButton);
        });
      }
    });
  }
  registerStockPage('receipt');
  registerStockPage('dispatch');

  function setSubmit(form, label) {
    const button = form.querySelector('button[type="submit"]') || (form.parentElement && form.parentElement.querySelector('button[type="submit"]'));
    if (button) button.textContent = label;
  }
  function paymentHtml(total, method, compact = false) {
    if (total <= 0) return '<div class="op-payment"><strong>Không thu thêm</strong></div>';
    if (method === 'Chuyển khoản') return '<div class="op-payment"><label class="op-payment-check"><input type="checkbox" name="transferConfirmed" required data-payment-input><span>' + (compact ? 'Đã nhận đủ tiền chuyển khoản.' : 'Đã kiểm tra và nhận đủ ' + M.money(total) + '.') + '</span></label></div>';
    const cashInput = '<input data-money data-cash-digits inputmode="numeric" name="cashReceived" required min="' + num(total) +
      '" max="100000000000000" placeholder="Nhập số tiền đã nhận" data-payment-input>';
    const localCashInput = location.hostname === '127.0.0.1' || location.hostname === 'localhost'
      ? '<span class="op-money-entry">' + cashInput +
        '<span class="op-money-composition" aria-hidden="true" hidden><span></span><span></span></span></span>'
      : cashInput;
    return '<div class="op-payment"><div class="am-form-grid">' + field('Tiền khách đưa *', localCashInput) + '<label class="am-field"><span>Tiền trả lại khách</span><output class="op-cash-change" data-cash-change aria-live="polite">—</output></label></div></div>';
  }
  function bindPayment(form, total) {
    const input = form.querySelector('[name="cashReceived"]');
    if (!input) return;
    const update = () => {
      const change = form.querySelector('[data-cash-change]');
      const received = Money.read(input);
      change.textContent = !Number.isFinite(received) ? '—' : received < total ? 'Còn thiếu ' + M.money(total - received) : M.money(received - total);
    };
    input.addEventListener('input', update);
    update();
  }
  function readPayment(form, total, method) {
    if (total <= 0) return { cashReceived: 0, transferConfirmed: true };
    if (method === 'Chuyển khoản') {
      const confirmed = !!form.querySelector('[name="transferConfirmed"]')?.checked;
      if (!confirmed) throw new Error('Hãy kiểm tra tài khoản và xác nhận đã nhận đủ tiền chuyển khoản.');
      return { transferConfirmed: true };
    }
    const received = Money.read(form.querySelector('[name="cashReceived"]'));
    if (!Number.isFinite(received) || received < total) throw new Error('Tiền khách đưa chưa đủ để thanh toán.');
    return { cashReceived: received, transferConfirmed: false };
  }
  const counterPost=(action,data)=>window.AtinoSql.post('counter/'+action,data);
  function counterPanel(form,box,order,back,onCancel){
    const dialog=form.closest('dialog');
    const submit=form.querySelector('button[type=submit]');
    const ref={requestId:order.requestId};
    let busy=false, stopped=false, timer;
    submit.hidden=true;submit.style.display='none';
    box.innerHTML=`<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:16px 30px;padding:12px 0;border-top:1px solid #ddd">
      <img data-qr alt="QR chuyển khoản payOS" style="width:min(248px,72vw);height:auto">
      <div style="flex:1 1 220px;max-width:380px">
        <span>Chuyển khoản tại quầy</span>
        <strong style="display:block;font-size:26px;margin:5px 0 12px">${M.money(order.total)}</strong>
        <p data-counter-state role="status" style="font-weight:600"></p>
        <p data-expiry style="margin:5px 0 15px;color:#525866;font-size:14px"></p>
        <button type="button" class="am-btn secondary" data-check>Kiểm tra thanh toán</button>
      </div></div>`;
    const img=box.querySelector('[data-qr]'), label=box.querySelector('[data-counter-state]');
    const check=box.querySelector('[data-check]'),expiry=box.querySelector('[data-expiry]');
    if(order.qr)img.src=order.qr;
    function stop(){
      clearTimeout(timer);stopped=true;submit.hidden=false;submit.style.display='';
    }
    dialog.addEventListener('close',stop,{once:true});
    function paint(r){
      const waiting=r.state==='waiting';
      const expired=Date.now()>=r.expires;
      img.hidden=!waiting||expired||!order.qr;
      expiry.textContent=waiting&&!expired?'Quét bằng ứng dụng ngân hàng · Hết hạn lúc '+new Date(r.expires).toLocaleTimeString('vi-VN'):'';
      label.textContent=waiting?(expired?'Đã hết giờ quét. Đang kiểm tra…':'Đang chờ khách chuyển khoản…'):
        r.state==='paid'?r.message:r.state==='review'?'Cần đối soát giao dịch. Không thu lại.':'Đã nhận tiền';
      back.hidden=!waiting;
      check.hidden=r.state==='review';
      if(['review','paid'].includes(r.state)&&!box.querySelector('[data-new-cash]')){
        const cash=document.createElement('button');
        cash.type='button';cash.className='am-btn secondary';cash.dataset.newCash='1';
        cash.textContent='Tạo hóa đơn tiền mặt khác';
        cash.onclick=()=>{dialog.close();saleDialog()};
        label.after(cash);
      }
      check.textContent=r.state==='paid'?'Thử lưu lại hóa đơn':'Kiểm tra thanh toán';
    }
    async function update(action){
      if(busy||stopped||!dialog.open)return;
      clearTimeout(timer);busy=check.disabled=back.disabled=true;
      try{
        const r=await counterPost(action,ref);
        if(stopped)return;
        if(r.state==='done'){
          stop();
          openSavedEmployeeDocument(form,r.id);
          dialog.close();
          M.toast('Đã thanh toán hóa đơn '+r.id+' · '+M.money(r.total));
          await M.refresh();
          return;
        }
        if(r.state==='cancelled'){
          stop();back.disabled=false;
          onCancel();
          M.toast('Mã QR đã hủy hoặc hết hạn.');
          return;
        }
        paint(r);
        if(r.state!=='waiting')return;
      }catch(e){
        label.textContent='Chưa kiểm tra được giao dịch. Không thu lại.';
      }finally{busy=check.disabled=back.disabled=false;}
      if(!stopped)timer=setTimeout(()=>update('status'),3500);
    }
    back.textContent='Hủy QR và quay lại';
    back.onclick=()=>{if(confirm('Hủy mã QR này? Chỉ tiếp tục nếu khách chưa chuyển tiền.'))update('cancel')};
    check.onclick=()=>update('status');
    paint(order);
    if(order.state==='waiting')timer=setTimeout(()=>update('status'),3500);
  }

  function resumeCounter(order){
    if(order.state==='done'){
      M.toast('Đã thanh toán hóa đơn '+order.id);
      return M.refresh();
    }
    M.dialog({title:'Chuyển khoản tại quầy',wide:true,
      body:(order.items?window.AtinoDocuments.paymentTableHtml(order.items,{products:M.data.products}):'')+
        '<section data-counter></section><button type="button" class="am-btn secondary" data-cancel-counter>Hủy QR</button>',
      onSubmit:()=>false,
      onOpen(form){
        const dialog=form.closest('dialog');
        counterPanel(form,form.querySelector('[data-counter]'),order,form.querySelector('[data-cancel-counter]'),()=>{dialog.close();saleDialog()});
      }});
  }

  let loadingSale=false;
  async function openSale() {
    if (!activeProducts().length) {
      M.toast('Chưa có sản phẩm đang kinh doanh để tạo hóa đơn.');
      if (M.isManager) M.go('inventory');
      return;
    }
    if (!M.isManager) {
      if(loadingSale)return;
      const owner=M.data.user.code;
      loadingSale=true;
      try {
        const choices=await ERP.checkoutData();
        if (M.data?.user?.code!==owner || choices.user?.code!==owner || M.route!=='sales')return;
        M.data.customers=choices.customers;
      } catch {
        M.toast('Không tải được danh sách khách hàng. Vui lòng thử lại.');
        return;
      } finally { loadingSale=false; }
    }
    try{
      const previous=await counterPost('resume',{});
      if(!['empty','cancelled'].includes(previous.state))return resumeCounter(previous);
    }catch(e){M.toast(e.message);return}
    saleDialog();
  }

  async function editInvoice(doc) {
    if (!canEditInvoice(doc)) return;
    try {
      const access = await ERP.invoiceCorrection(doc.id);
      saleDialog({...doc,...access.invoice},access);
    } catch (error) {
      M.toast(error.message);
    }
  }

  function buyerField(doc) {
    window.AtinoCustomers.setCustomers(M.data.customers);
    return window.AtinoCustomers.fields(doc);
  }

  function correctionHistory(entries) {
    if (!entries.length) return '';
    return '<details class="op-correction-history"><summary>Lịch sử điều chỉnh</summary><ul>'+
      entries.map(row=>'<li><strong>'+E(row.actorName)+'</strong> · '+
        E(window.AtinoDocuments.dateTime(row.at))+'<br>'+E(row.reason)+'</li>').join('')+'</ul></details>';
  }

  function closedShiftReview(closing) {
    const input = (name,amount) => '<input name="'+name+'" data-money inputmode="numeric" required min="0" max="999999999999999" value="'+
      Money.format(amount)+'">';
    return '<section class="op-closed-reconcile" aria-label="Đối chiếu ca">'+
      '<h3>Đối chiếu ca sau điều chỉnh</h3><div class="am-form-grid">'+
      '<div><p>Theo hệ thống · Tiền mặt <strong>'+M.money(closing.cash)+'</strong></p>'+
      field('Tiền mặt thực nhận của ca',input('shiftCashActual',closing.cashActual))+'</div>'+
      '<div><p>Theo hệ thống · Chuyển khoản <strong>'+M.money(closing.bank)+'</strong></p>'+
      field('Chuyển khoản thực nhận của ca',input('shiftBankActual',closing.bankActual))+'</div></div>'+
      '<p class="op-help" data-closed-difference aria-live="polite"></p></section>';
  }

  function lockedSaleLines(doc, note) {
    const items = doc.items.map(row=>({
      ...row, unitPrice: row.qty && row.paidTotal != null ? row.paidTotal / row.qty : row.unitPrice,
      lineTotal: row.paidTotal ?? row.lineTotal,
    }));
    return '<p class="op-help">'+E(note)+'</p><section class="op-line-editor op-line-editor--summary">' +
      '<div class="op-line-heading"><h3>Mặt hàng</h3></div>' +
      window.AtinoDocuments.paymentTableHtml(items,{products:M.data.products}) +
      '<div class="op-editor-footer">' +
      lineTotalsHtml('sale',sum(items,i=>i.qty).toLocaleString('vi-VN'),M.money(sum(items,i=>i.lineTotal))) +
      '</div></section>';
  }

  function bindClosedShiftReview(form,closing) {
    const update = () => {
      const cash = Money.read(form.elements.shiftCashActual), bank = Money.read(form.elements.shiftBankActual);
      form.querySelector('[data-closed-difference]').textContent = Number.isFinite(cash) && Number.isFinite(bank) ?
        'Chênh lệch tiền mặt '+M.money(cash-closing.cash)+' · Chuyển khoản '+M.money(bank-closing.bank) : '';
    };
    form.querySelector('.op-closed-reconcile').addEventListener('input',update);
    update();
  }

  function saleDialog(doc, access) {
    const editing = Boolean(doc);
    const closedShift = access?.closedShift;
    const title = closedShift ? 'Điều chỉnh hóa đơn' : editing ? 'Sửa hóa đơn' : 'Tạo hóa đơn';
    let requestId = uid('sale');
    const canEditLines = !editing || access.canChangeItems;
    let editor, draft, review, back, heading, body, footerClose;
    let quote = null;

    function updateVoidDraft(form) {
      const voiding = editing && editor?.read().length === 0;
      form.querySelector('[data-sale-void-hint]').hidden = !voiding;
      form.noValidate = voiding;
      if (editing) {
        form.querySelector('[data-invoice-edit-reason]').hidden = voiding;
        form.elements.reason.disabled = voiding;
      }
      setSubmit(form,voiding ? 'Kiểm tra hủy hóa đơn' : 'Tiếp tục');
    }

    function inputs(form) {
      return { lines:editor?.read() ?? null, shiftSlot:form.elements.shiftSlot?.value || '',
        ...window.AtinoCheckout.readBuyer(form), method:form.elements.method.value,
        ...(editing ? {revision:access.revision, reason:form.elements.reason.value.trim()} : {}) };
    }

    M.dialog({title,wide:true,accentHeader:true,submitLabel:'Tiếp tục',
      footer:'<button class="am-btn secondary" type="button" data-sale-back hidden>Quay lại sửa</button>',
      body:'<div class="op-checkout-draft" data-sale-draft>'+
        (editing ? '<p class="op-checkout-meta">Hóa đơn '+E(doc.id)+
          (closedShift ? ' · Ca đã chốt '+E(window.AtinoDocuments.dateTime(closedShift.closedAt)) : '')+'</p>' : '')+
        '<div class="am-form-grid op-checkout-fields">'+buyerField(doc)+
        field('Phương thức', '<select name="method">'+['Tiền mặt','Chuyển khoản'].map(value=>option(value,value,doc?.method)).join('')+'</select>')+
        (editing ? '' : '<div class="am-actions"><button type="button" class="am-btn secondary" data-scan-sale-qr>Quét mã</button></div>'+
          M.shiftField(ERP.today(),M.data.shifts,M.data.user.code))+'</div>'+
        (canEditLines ? lineEditorHtml('sale','sale','Mặt hàng') : lockedSaleLines(doc,access.note))+
        '<p class="op-edit-void" data-sale-void-hint hidden>Đã bỏ hết mặt hàng. Kiểm tra hủy hóa đơn hoặc thêm mặt hàng để tiếp tục sửa.</p>'+
        (editing ? '<div data-invoice-edit-reason>' +
          field('Lý do sửa hóa đơn *','<textarea name="reason" rows="2" maxlength="400" required></textarea>') +
          '</div>' : '') +
        (closedShift ? correctionHistory(access.history) : '')+
        '</div><section class="op-checkout-review" data-sale-review hidden></section>',
      onOpen(form) {
        const dialog = form.closest('dialog');
        window.AtinoCustomers.bind(form);
        dialog.classList.add('op-checkout-dialog');
        if (editing) dialog.classList.add('op-correction-dialog');
        draft = form.querySelector('[data-sale-draft]');
        review = form.querySelector('[data-sale-review]');
        back = form.querySelector('[data-sale-back]');
        heading = form.querySelector('.am-dialog-head h2');
        heading.tabIndex = -1;
        body = form.querySelector('.am-dialog-body');
        footerClose = form.querySelector('.am-dialog-foot [data-am-cancel]');
        if (canEditLines) editor = setupLines(form,'sale','sale',()=>updateVoidDraft(form),undefined,doc?.items);
        form.querySelector('[data-scan-sale-qr]')?.addEventListener('click', event => {
          window.AtinoSalesQR.open(event.currentTarget,editor.scanItem);
        });
        const editDraft = () => {
          back.textContent='Quay lại sửa';
          back.onclick=editDraft;
          if (form.querySelector('[type="submit"]').disabled) return;
          quote = null;
          review.hidden = true;
          review.replaceChildren();
          form.querySelector('.am-dialog-error').hidden = true;
          draft.hidden = false;
          back.hidden = true;
          footerClose.hidden = false;
          heading.textContent = title;
          updateVoidDraft(form);
          body.scrollTop = 0;
          heading.focus({preventScroll:true});
        };
        back.onclick=editDraft;
      },
      async onSubmit(form) {
        if(review.querySelector('[data-counter]'))return false;
        const input = inputs(form);
        if (!quote) {
          if (!editing && M.data?.user?.role !== 'manager' && !input.shiftSlot) throw new Error('Chọn ca đang mở trước khi thanh toán.');
          if (editing && input.lines?.length !== 0 && !input.reason) throw new Error('Nhập lý do sửa hóa đơn.');
          const result = editing ? await ERP.quoteInvoiceCorrection(doc.id,input) : await ERP.quoteSale(input);
          if (JSON.stringify(input) !== JSON.stringify(inputs(form))) return false;
          const bank=!editing && input.method==='Chuyển khoản' && result.total>0;
          const order=bank?await counterPost('start',{...input,requestId,expectedTotal:result.total}):null;
          if(bank && order.state!=='waiting'){
            if(order.state==='cancelled'){requestId=uid('sale');throw Error('QR hết hạn. Vui lòng thử lại.')}
            form.closest('dialog').close();resumeCounter(order);return false;
          }
          quote = result;
          draft.hidden = footerClose.hidden = true;
          back.hidden = review.hidden = false;
          heading.textContent = result.void ? 'Kiểm tra hủy hóa đơn' : editing ? 'Kiểm tra chỉnh sửa' : 'Thanh toán';
          review.innerHTML = result.void ?
            '<div class="op-review"><p>Hóa đơn '+E(doc.id)+' sẽ chuyển sang Đã hủy. '+E(result.quantity)+' sản phẩm được trả về tồn kho.</p>'+
            '<p>Giá trị hóa đơn trước khi hủy: <strong>'+M.money(result.previousTotal)+'</strong></p></div>'+
            field('Lý do hủy *','<textarea name="voidReason" rows="2" maxlength="400" required></textarea>')+
            (result.closing ? closedShiftReview(result.closing) : '') :
             '<p class="op-checkout-meta">'+E([result.customerName || 'Khách lẻ',result.customerPhone].filter(Boolean).join(' · '))+' <span aria-hidden="true">·</span> '+E(input.method)+'</p>'+
             (editing ? '<div class="op-review">'+kv('Lý do sửa hóa đơn',input.reason)+'</div>' : '')+
            '<div class="op-payment-layout">'+window.AtinoDocuments.paymentTableHtml(result.items,{products:M.data.products})+
            '<div class="op-payment-summary">'+(result.cashAdjustment ?
              '<dl class="op-payment-breakdown"><div><dt>Tiền hàng sau giảm</dt><dd>'+M.money(result.subtotal)+'</dd></div>'+
              '<div><dt>Làm tròn tiền mặt</dt><dd>'+(result.cashAdjustment > 0 ? '+' : '')+M.money(result.cashAdjustment)+'</dd></div></dl>' : '')+
            '<div class="op-checkout-due"><span>Tổng thanh toán</span><strong>'+M.money(result.total)+'</strong></div></div></div>'+
            (bank?'<section data-counter></section>':paymentHtml(result.total,input.method,true))+(result.closing ? closedShiftReview(result.closing) : '');
          if(bank){
            const editDraft=back.onclick;
            review.querySelector('.op-payment-summary').remove();
            review.querySelector('.op-payment-layout').style.display='block';
            counterPanel(form,review.querySelector('[data-counter]'),order,back,()=>{requestId=uid('sale');editDraft()});
            body.scrollTop=0;return false;
          }
          const cash = review.querySelector('[name="cashReceived"]');
          if (cash && doc?.cashReceived != null) Money.set(cash, doc.cashReceived);
          bindPayment(form,result.total);
          if (result.closing) bindClosedShiftReview(form,result.closing);
          setSubmit(form,result.void ? 'Xác nhận hủy hóa đơn' : closedShift ? 'Lưu điều chỉnh' : editing ? 'Lưu chỉnh sửa' : 'Xác nhận thanh toán');
          body.scrollTop = 0;
          heading.focus({preventScroll:true});
          return false;
        }
        const payment = quote.void ? {} : readPayment(form,quote.total,input.method);
        const data = {...input,...payment,requestId,expectedTotal:quote.total};
        if (quote.void) {
          data.reason = form.elements.voidReason.value.trim();
          if (!data.reason) throw new Error('Nhập lý do hủy hóa đơn.');
          data.confirmVoid = true;
        }
        if (closedShift) {
          data.shiftCashActual = Money.read(form.elements.shiftCashActual);
          data.shiftBankActual = Money.read(form.elements.shiftBankActual);
        }
        const result = editing ? await ERP.saveInvoiceCorrection(doc.id,data) : await ERP.saveSale(data);
        await M.refresh();
        M.toast(result.voided ? 'Đã hủy hóa đơn '+result.id+'.' :
          editing ? 'Đã lưu hóa đơn '+result.id+'.' : 'Đã thanh toán hóa đơn '+result.id+' · '+M.money(result.total)+'.');
        openSavedEmployeeDocument(form, result.id);
      }
    });
  }

  const methodText = ERP.paymentMethod;
  function canPrintAtCounter() {
    const {hostname, port} = window.location;
    return M.isManager && port === '5001' &&
      (hostname === '127.0.0.1' || hostname === 'localhost') &&
      !/iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent);
  }
  async function printInvoice(id, trackPending = false, type = 'sale') {
    if (!canPrintAtCounter()) return;
    const popup = window.open('', '_blank', 'width=420,height=800');
    if (!popup) {
      M.toast('Trình duyệt đang chặn cửa sổ in. Hãy cho phép mở cửa sổ rồi thử lại.');
      return;
    }
    try {
      const code = encodeURIComponent(id);
      const exchange = type === 'exchange';
      const endpoint = exchange ? 'exchanges/' : 'invoices/';
      const {document: printable} = await window.AtinoSql.post(endpoint+code+'/print',{});
      let printTitle;
      if (trackPending && !popup.closed) {
        try {
          const attempt = await window.AtinoSql.post('print-queue/'+code+'/start',{});
          printTitle = attempt.ticket;
        } catch (error) {
          // Hóa đơn cũ hoặc đã in vẫn có thể mở bản in.
          if (error.status !== 409) throw error;
        }
      }
      if (exchange) {
        const sale = M.data.movements.find(row => row.type === 'sale' && row.id === printable.exchangeOf);
        printable.customerName = exchangeCustomer(printable, sale);
      }
      const print = exchange ? window.AtinoDocuments.printExchange : window.AtinoDocuments.printSale;
      if (!popup.closed) print(printable, {
        staff:M.data.staff, customers:M.data.customers, products:M.data.products, printTitle
      }, popup);
    } catch (error) {
      popup.close();
      M.toast(error.message);
    }
  }

  function goToDocumentSection(route) {
    if (M.route === route) return;
    for (const popup of document.querySelectorAll('#manager-app .am-dialog[open]')) popup.close();
    M.go(route);
  }
  function invoiceHistoryPanel(showHeading = true) {
    return '<section class="am-invoice-history" aria-label="Lịch sử chỉnh sửa" data-invoice-history>'+
      (showHeading ? '<h3>Lịch sử chỉnh sửa</h3>' : '')+
      '<p role="status" data-invoice-history-status>Đang tải lịch sử…</p>'+
      '<ol data-invoice-history-list></ol>'+
      '<button type="button" class="am-btn secondary small" data-invoice-history-more hidden>Xem thêm</button></section>';
  }

  function bindInvoiceHistory(panel, reference, resource = 'invoices') {
    const status = panel.querySelector('[data-invoice-history-status]');
    const list = panel.querySelector('[data-invoice-history-list]');
    const more = panel.querySelector('[data-invoice-history-more]');
    const heading = panel.querySelector('h3');
    const displayed = new Set();
    const exchange = resource === 'exchange';
    let page = 1;

    async function load() {
      status.textContent = 'Đang tải lịch sử…';
      more.disabled = true;
      try {
        const data = await window.AtinoSql.api(resource + '/' + encodeURIComponent(reference) + '/history?page=' + page);
        if (!panel.isConnected) return;
        const firstLabel = data.records[0]?.label;
        const sharedLabel = page === 1 && firstLabel && (exchange ||
          (!data.hasNext && data.records.every(record => record.label === firstLabel)));
        if (heading && sharedLabel) heading.textContent = 'Lịch sử chỉnh sửa: ' + firstLabel;
        const showRowLabel = !exchange && !sharedLabel;
        for (const record of data.records) {
          if (displayed.has(record.id)) continue;
          displayed.add(record.id);
          const entry = document.createElement('li');
          const who = record.employeeName || 'Chưa ghi nhận';
          const when = window.AtinoDocuments.dateTime(record.when,true);
          const reason = record.reason || 'Chưa lưu lý do cho lần này.';
          const [date, clock] = when.split(' ');
          entry.innerHTML = '<div>'+(showRowLabel ? '<strong>'+E(record.label)+'</strong>' : '')+
            '<div class="am-invoice-history-summary"><p class="am-invoice-history-meta">'+E(who)+'</p>'+
            '<p class="am-invoice-history-time"><strong>Thời gian</strong><time><span>'+E(date)+'</span>'+
            (clock ? ' <span>'+E(clock)+'</span>' : '')+'</time></p>'+
            '<p class="am-invoice-history-reason"><strong>Lý do sửa</strong> · '+E(reason)+'</p></div></div>'+
            '<button type="button" class="am-btn secondary small" aria-haspopup="dialog" data-invoice-history-event="'+
            E(record.id)+'">'+(record.hasComparison ? 'Xem trước và sau' : 'Xem chi tiết')+'</button>';
          list.append(entry);
        }
        status.textContent = displayed.size ? '' : 'Chứng từ này chưa có lần chỉnh sửa nào.';
        more.hidden = !data.hasNext;
        more.textContent = 'Xem thêm';
        page++;
      } catch (error) {
        if (!panel.isConnected) return;
        status.textContent = error.message;
        more.hidden = false;
        more.textContent = 'Thử lại';
      } finally {
        more.disabled = false;
      }
    }

    list.addEventListener('click', event => {
      const button = event.target.closest('[data-invoice-history-event]');
      if (button) M.showActivityDetail(button.dataset.invoiceHistoryEvent, {linkInvoice: false});
    });
    more.addEventListener('click', load);
    load();
  }

  function openExchangeHistory(reference) {
    return M.dialog({
      title: 'Lịch sử chỉnh sửa · Phiếu đổi hàng ' + reference, wide: true, accentHeader: true,
      body: invoiceHistoryPanel(false),
      onOpen(form) {
        bindInvoiceHistory(form.querySelector('[data-invoice-history]'), reference, 'exchange');
      },
    });
  }

  function historyCountButton(doc) {
    if (!M.isManager || !(doc.correctionCount > 0)) return '';
    const summary = 'Đã điều chỉnh · ' + doc.correctionCount + ' lần';
    return '<button type="button" class="am-badge blue am-invoice-edit-count" data-op-invoice-history="'+E(doc.id)+
      '" aria-haspopup="dialog" aria-label="'+E('Phiếu đổi hàng '+doc.id+'. '+summary+'. Mở lịch sử chỉnh sửa')+'">'+E(summary)+'</button>';
  }

  function showInvoice(id, highlightCode = '') {
    const doc = M.data.movements.find(row => row.type === 'sale' && [row.id,row.legacyId].includes(String(id)));
    if (!doc) {
      if (exchangeDocuments().some(row => String(row.id) === String(id))) return openReturn(id, highlightCode);
      return M.dialog({title:'Tra cứu hóa đơn',body:M.empty('Không tìm thấy hóa đơn '+id)});
    }
    if(doc.channel==='online')return webDetail(doc.id);
    if (M.route === 'returns') goToDocumentSection('sales');
    const canExport = canViewHistory(doc);
    const visibleExchanges = new Set(exchangeDocuments().filter(canViewHistory).map(row => row.id));
    const linked = ERP.linkedExchangeIds(M.data, doc.id).filter(id => visibleExchanges.has(id));
    const exchangeLinks = '<p>Hóa đơn đổi trả liên quan</p><div class="am-actions">' +
      linked.map(id => '<button type="button" class="am-btn secondary small" data-linked-return="' + E(id) + '">' + E(id) + '</button>').join(' ');
    const paper = window.AtinoDocuments;
    const invoiceMeta = '<div class="op-invoice-meta">' +
      kv('Khách hàng',invoiceCustomer(doc)) + kv('Số điện thoại',invoiceCustomerPhone(doc)) +
      kv('Ngày lập',dateText(doc.when)) + documentPeopleHtml(doc) + kv('Thanh toán',methodText(doc)) + '</div>';
    M.dialog({ title: 'Hóa đơn bán ' + doc.id, wide: true, accentHeader: true, body:
      (paper ? '<div class="op-receipt-paper">' + paper.saleReceiptHtml(doc, {staff: M.data.staff, customers: M.data.customers, products: M.data.products, detail:true, showRemovalReasons:true}) + '</div>' : '') + invoiceMeta +
      (paper ? '' : documentItems(paidItems(doc), true, highlightCode) + '<div class="op-exchange-totals">' + kv('Đã thanh toán',M.money(paidTotal(doc))) + '</div>' +
      (doc.cashReceived != null ? '<p class="op-help">Tiền khách đưa: ' + M.money(doc.cashReceived) + ' · Tiền trả lại: ' + M.money(Math.max(0, num(doc.cashReceived) - paidTotal(doc))) + '</p>' : '')) +
      (doc.voidInfo?.reason ? '<div class="op-invoice-meta">' +
        kv('Người hủy',doc.voidInfo.actorName) + kv('Thời gian hủy',window.AtinoDocuments.dateTime(doc.voidInfo.at)) +
        kv('Lý do hủy',doc.voidInfo.reason) + '</div>' : '')+
       (linked.length ? exchangeLinks + '</div>' : '') + (M.isManager ? invoiceHistoryPanel() : '') + '<div class="am-actions">' +
      (canEditInvoice(doc) ? '<button type="button" class="am-btn" data-edit-sale>Sửa hóa đơn</button>' : '') +
      (canExport ? '<button type="button" class="am-btn secondary" data-doc-excel>Xuất Excel</button>' : '') + '</div>',
      onOpen(form) {
         const history = form.querySelector('[data-invoice-history]');
         if (history) bindInvoiceHistory(history, doc.id);
        for (const button of form.querySelectorAll('[data-linked-return]')) {
          button.onclick = () => M.showDocument(button.dataset.linkedReturn);
        }
        form.querySelector('[data-edit-sale]')?.addEventListener('click',async event=>{
          const button=event.currentTarget;
          button.disabled=true;
          try {
            await M.refresh();
            if(!form.closest('dialog')?.open)return;
            form.closest('dialog').close();
            const fresh=M.data.movements.find(row=>row.id===id);
            if(!fresh)showInvoice(id);
            else editInvoice(fresh);
          } catch(error){M.toast(error.message);} finally{button.disabled=false;}
        });
        form.querySelector('[data-doc-excel]')?.addEventListener('click',event=>exportDocument(doc,event.currentTarget));
      }
    });
  }
  M.showInvoice = showInvoice;

  const webLabels={pending:'Chờ duyệt',approved:'Chờ giao',shipping:'Đang giao',delivered:'Đã giao',failed:'Giao thất bại',returned:'Đã nhận hàng hoàn',cancelled:'Đã hủy',bank_paid:'Đã nhận chuyển khoản',paid:'Đã thu COD'};
  const webActions={approved:'Duyệt đơn',shipping:'Bàn giao vận chuyển',delivered:'Xác nhận đã giao',failed:'Báo giao thất bại',returned:'Đã nhận lại hàng',paid:'Xác nhận đã thu COD',cancelled:'Hủy đơn'};
  const webFlow={pending:['approved','cancelled'],approved:['shipping','cancelled'],shipping:['delivered','failed'],delivered:['paid']};
  const webTime=t=>new Date(t).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
  let webFilter='', webSearch='';
  function webDetail(code){
    const o=M.data.webOrders.find(x=>x.code===code);
    if(!o)return M.toast('Vui lòng tải lại danh sách.');
    const d=o.delivery;
    const actions=(o.paid_at||o.bankReview?[]:webFlow[o.status]||[]).filter(a=>o.payment!=='payOS'||(o.bankPaid?a!=='cancelled'&&a!=='paid':a==='cancelled'));
    const address=[d.address,d.area,d.district,d.province].filter(Boolean).join(', ');
    const items=o.items.map(x=>`
      <tr><td><strong>${E(x.name)}</strong><small>${E([x.color,x.size].filter(Boolean).join(' · '))}</small></td>
      <td>${E(x.qty)}</td><td>${M.money(x.price)}</td><td><strong>${M.money(x.qty*x.price)}</strong></td></tr>`).join('');
    const history=o.history.map(e=>`<li><strong>${E(webLabels[e.event]||e.event)}</strong> · ${E(e.actor)}<small>${E(webTime(e.at_ms))}</small></li>`).join('');
    M.dialog({wide:true,title:'Đơn online · '+code,body:`
      <div class="wo-detail">
        <div class="wo-recipient">
          <section><h3>Người nhận</h3><strong>${E(d.name)}</strong>
            <div>${E(d.phone)}</div>${d.email?'<div>'+E(d.email)+'</div>':''}</section>
          <section><h3>Địa chỉ giao hàng</h3>${E(address)}
            ${d.note?'<div class="wo-note"><strong>Ghi chú</strong> · '+E(d.note)+'</div>':''}</section>
        </div>
        <div class="wo-lines"><table aria-label="Sản phẩm trong đơn">
          <thead><tr><th>Sản phẩm</th><th>SL</th><th>Đơn giá</th><th>Thành tiền</th></tr></thead>
          <tbody>${items}</tbody></table></div>
        <div class="wo-bottom">
          <details><summary>Lịch sử xử lý (${o.history.length})</summary><ol>${history}</ol></details>
          <dl><div><dt>Tiền hàng</dt><dd>${M.money(o.total)}</dd></div>
            <div><dt>Phí vận chuyển</dt><dd>${M.money(o.fee)}</dd></div>
          </dl>
        </div>
      </div>`,
     onOpen(form){
      form.closest('dialog').classList.add('wo-dialog');
      const footer=form.querySelector('.am-dialog-foot');
      const head=form.querySelector('.am-dialog-head');
      const heading=head.querySelector('h2');
      heading.insertAdjacentHTML('afterend',`<span class="wo-state">${E(webLabels[o.status])}</span><time>${E(webTime(o.created))}</time>`);
      heading.tabIndex=-1;
      heading.focus({preventScroll:true});
      if(actions.length)footer.querySelector('[data-am-cancel]').remove();
      footer.insertAdjacentHTML('afterbegin',`<div class="wo-total"><span>${o.payment==='payOS'?(o.bankReview?'payOS · Cần kiểm tra':o.bankPaid?'payOS · Đã thanh toán':'payOS · Chưa thu'):o.paid_at?'Đã thu COD':'Tổng COD · Chưa thu'}</span><strong>${M.money(o.grandTotal)}</strong></div>`);
      actions.forEach((a,i)=>{
        const button=document.createElement('button');
        button.type='button';
        button.className=i?'am-btn secondary':'am-btn';
        button.dataset.webAction=a;
        button.textContent=webActions[a];
        footer.insertBefore(button,footer.querySelector('[data-web-action]'));
      });
      form.querySelectorAll('[data-web-action]').forEach(btn=>btn.onclick=async()=>{
       const event=btn.dataset.webAction;
       if(!confirm(webActions[event]+' · '+code+(event==='paid'?' · '+M.money(o.grandTotal):'')+'?'))return;
       const controls=form.querySelectorAll('[data-web-action]');
       controls.forEach(b=>b.disabled=true);
       try{
        await window.AtinoSql.post('web-orders',{code,event});
        form.closest('dialog').close();
        await M.refresh();
        M.toast(code+' · '+(event==='failed'?'Đã chuyển sang Phiếu hàng hoàn':webLabels[event]));
       }catch(err){M.toast(err.message);controls.forEach(b=>b.disabled=false)}
      });
     }});
  }
  const isReturn = status => status === 'failed' || status === 'returned';
  // One full receipt per order. The persisted returned event supplies date and author.
  const returnCode = o => 'PHH-' + o.code;
  const returnEvent = o => o.history.find(e => e.event === o.status);
  let receiptStatus = 'failed', receiptSearch = '';
  function returnDialog(code) {
    const o = M.data.webOrders.find(x => x.code === code && isReturn(x.status));
    if (!o) return M.toast('Vui lòng tải lại danh sách.');
    const pending = o.status === 'failed';
    const event = returnEvent(o);
    const quantity = o.items.reduce((n,x)=>n+Number(x.qty),0);
    M.dialog({
      wide:true, title:pending ? 'Lập phiếu hàng hoàn' : 'Phiếu hàng hoàn · '+returnCode(o),
      body:'<p>Đơn gốc <strong>'+E(code)+'</strong> · '+E(o.delivery.name)+' · '+E(o.delivery.phone)+'</p>'+
        '<p>'+(pending?'Giao thất bại':'Đã nhập lại kho')+(event?' · '+E(webTime(event.at_ms))+' · '+E(event.actor):'')+'</p>'+
        '<div class="am-table-wrap"><table class="am-table"><thead><tr><th>Sản phẩm</th><th>Mã biến thể</th><th>Màu</th><th>Size</th><th>SL</th></tr></thead><tbody>'+
        o.items.map(x=>'<tr>'+[x.name,x.variant,x.color,x.size,x.qty].map(v=>'<td>'+E(String(v??''))+'</td>').join('')+'</tr>').join('')+
        '</tbody></table></div>'+(pending?'<p>Chỉ xác nhận khi đã nhận đủ hàng. Nếu thiếu hoặc hỏng, chưa nhập kho.</p>':''),
      footer:quantity+' sản phẩm',submitLabel:'Lập phiếu và nhập kho',
      onSubmit:pending ? async()=>{
        if(!confirm('Đã nhận đủ '+quantity+' sản phẩm của đơn '+code+' và nhập lại kho?'))return false;
        await window.AtinoSql.post('web-orders',{code,event:'returned'});
        receiptStatus='returned';
        receiptSearch='';
        try { await M.refresh(); M.toast('Đã lập phiếu '+returnCode(o)); }
        catch { M.toast('Đã lập phiếu. Vui lòng tải lại danh sách.'); }
      } : undefined
    });
  }
  function receiptTable(){
    const pending=receiptStatus==='failed';
    const rows=M.data.webOrders.filter(o=>o.status===receiptStatus &&
      (!receiptSearch||Search.match([o.code,pending?'':returnCode(o),o.delivery.name,o.delivery.phone],receiptSearch)))
      .sort((a,b)=>(returnEvent(b)?.at_ms||0)-(returnEvent(a)?.at_ms||0));
    if(!rows.length)return M.empty(receiptSearch?'Không có kết quả':pending?'Chưa có đơn chờ lập phiếu':'Chưa có phiếu hàng hoàn');
    return '<div class="am-table-wrap"><table class="am-table"><thead><tr>'+(pending?'':'<th>Mã phiếu</th>')+
      '<th>Đơn gốc</th><th>Khách hàng</th><th>'+(pending?'Ngày giao thất bại':'Ngày nhập lại')+'</th>'+(pending?'':'<th>Người nhận</th>')+'<th></th></tr></thead><tbody>'+
      rows.map(o=>{
        const ev=returnEvent(o);
        return '<tr>'+(pending?'':'<td><strong>'+E(returnCode(o))+'</strong></td>')+
          '<td>'+E(o.code)+'</td><td>'+E(o.delivery.name)+'</td><td>'+(ev?E(webTime(ev.at_ms)):'—')+'</td>'+
          (pending?'':'<td>'+E(ev?.actor||'—')+'</td>')+
          '<td><button type="button" class="am-btn small '+(pending?'':'secondary')+'" data-phh="'+E(o.code)+'">'+(pending?'Lập phiếu':'Xem phiếu')+'</button></td></tr>';
      }).join('')+'</tbody></table></div>';
  }
  M.register('webreturns',{title:'Phiếu hàng hoàn',render(){
    const tab=(key,label)=>'<button type="button" class="am-btn '+(receiptStatus===key?'':'secondary')+'" aria-pressed="'+(receiptStatus===key)+'" data-phh-tab="'+key+'">'+label+' ('+M.data.webOrders.filter(o=>o.status===key).length+')</button>';
    return '<section class="am-panel"><div class="am-toolbar am-filterbar" style="display:flex;flex-wrap:wrap">'+
      tab('failed','Chờ lập phiếu')+tab('returned','Đã lập phiếu')+
      '<input type="search" aria-label="Tìm hàng hoàn" placeholder="Mã đơn, mã phiếu, tên, điện thoại" data-phh-search value="'+E(receiptSearch)+'">'+
      '<button type="button" class="am-btn secondary" data-phh-refresh>Làm mới</button></div><div data-phh-list>'+receiptTable()+'</div></section>';
  },bind(root){
    root.querySelector('[data-phh-search]').oninput=e=>{receiptSearch=e.target.value;root.querySelector('[data-phh-list]').innerHTML=receiptTable()};
    root.querySelector('[data-phh-refresh]').onclick=()=>M.refresh().catch(e=>M.toast(e.message));
    root.querySelectorAll('[data-phh-tab]').forEach(btn=>btn.onclick=()=>{
      receiptStatus=btn.dataset.phhTab;receiptSearch='';M.go('webreturns');
    });
    root.onclick=e=>{const btn=e.target.closest('[data-phh]');if(btn)returnDialog(btn.dataset.phh)};
  }});

  function webTable(){
    const docs=M.data.webOrders.filter(o=>!isReturn(o.status)&&(!webFilter||webFilter===o.status)&&(!webSearch||Search.match([o.code,o.delivery.name,o.delivery.phone],webSearch)));
    if(!docs.length)return M.empty('Không có đơn phù hợp');
    return '<div class="am-table-wrap"><table class="am-table"><thead><tr><th>Đơn hàng</th><th>Khách hàng</th><th>Tổng tiền</th><th>Giao hàng</th><th>Thanh toán</th><th></th></tr></thead><tbody>'+docs.map(o=>
      '<tr><td><strong>'+E(o.code)+'</strong><br><small>'+webTime(o.created)+'</small></td><td>'+E(o.delivery.name)+'</td><td>'+M.money(o.grandTotal)+'</td><td>'+M.badge(webLabels[o.status],o.status==='pending'?'amber':'neutral')+'</td><td>'+(o.payment==='payOS'?(o.bankReview?'Cần kiểm tra':o.bankPaid?'Đã thu · payOS':'Chờ chuyển khoản'):o.paid_at?'Đã thu':'Chưa thu')+'</td><td><button type="button" class="am-btn secondary small" data-web-id="'+E(o.code)+'">Chi tiết</button></td></tr>').join('')+'</tbody></table></div>';
  }
  M.register('weborders',{title:'Đơn hàng online',render(){
    return '<section class="am-panel"><div class="am-panel-head"><h2>'+M.data.webOrders.filter(o=>o.status==='pending').length+' đơn chờ duyệt</h2><button type="button" class="am-btn secondary" data-web-refresh>Làm mới</button></div>'+
    '<div class="am-toolbar am-filterbar" style="display:flex;flex-wrap:wrap"><select aria-label="Giao hàng" data-web-filter>'+option('','Tất cả trạng thái',webFilter)+Object.keys(webLabels).filter(k=>k!=='paid'&&!isReturn(k)).map(k=>option(k,webLabels[k],webFilter)).join('')+'</select><input type="search" style="max-width:100%" placeholder="Mã đơn, tên, điện thoại" data-web-search value="'+E(webSearch)+'"></div><div data-web-list>'+webTable()+'</div></section>';
  },bind(root){
    function redraw(){root.querySelector('[data-web-list]').innerHTML=webTable()}
    root.querySelector('[data-web-filter]').onchange=e=>{webFilter=e.target.value;redraw()};
    root.querySelector('[data-web-search]').oninput=e=>{webSearch=e.target.value;redraw()};
    root.querySelector('[data-web-refresh]').onclick=()=>M.refresh().catch(e=>M.toast(e.message));
    root.onclick=e=>{const btn=e.target.closest('[data-web-id]');if(btn)webDetail(btn.dataset.webId)};
  }});
  function salesSearchText(doc) {
    const c = customer(doc.customerId);
    return [doc.id, doc.legacyId, doc.exchangeOf, doc.employeeName, invoiceCustomer(doc), c?.name, c?.phone, doc.customerPhone,
      ...itemSearchText(doc.items), ...itemSearchText(doc.removedItems), ...itemSearchText(doc.returnedItems)];
  }
  function salesDocs({includeExchanges = false} = {}) {
    return newest((M.data.movements || []).filter(doc => {
      if (!canViewHistory(doc) || doc.type !== 'sale' && !(includeExchanges && doc.type === 'exchange')) return false;
      if(salesState.channel && (doc.channel||'desk')!==salesState.channel)return false;
      return inDocumentPeriod(doc.when,salesState) && (!salesState.search || Search.match(salesSearchText(doc),salesState.search));
    }));
  }
  function readPrintQueue(history=false) {
    if (!M.isManager) return window.AtinoSql.api('my-print-queue');
    return window.AtinoSql.post(history?'print-queue?history=1':'print-queue',{});
  }
  async function loadPrintQueueCount(root) {
    try {
      const {documents} = await readPrintQueue();
      const counter = root.querySelector('[data-figure-view="print-queue"] strong, [data-return-queue] strong');
      if (counter) counter.textContent = documents.length;
    } catch {
      const counter = root.querySelector('[data-figure-view="print-queue"] strong, [data-return-queue] strong');
      if (counter) counter.textContent = '—';
    }
  }

  function watchPrintQueue(root) {
    async function update() {
      if (!root.isConnected) return;
      await loadPrintQueueCount(root);
      if (root.isConnected) window.setTimeout(update, 10000);
    }
    void update();
  }

  function openPrintQueue(root) {
    const canPrint = canPrintAtCounter();
    M.dialog({title:M.isManager?'Hóa đơn chờ':'Hóa đơn chờ · Chứng từ của tôi', wide:true, submitLabel:null,
      body:'<div class="am-actions"><button type="button" class="am-btn secondary" data-queue-refresh>Làm mới</button></div>' +
        (canPrint ? '' : '<p class="op-help">Quản lý in chứng từ trên máy tính tại quầy.</p>') +
        '<div data-print-queue-results aria-live="polite">Đang tải…</div>' +
        '<details style="margin-top:1.25rem"><summary style="cursor:pointer;padding:0.5rem 0;font-weight:600">Lịch sử đã in</summary><div data-printed-history>Đang tải…</div></details>',
      onOpen(form) {
        const result = form.querySelector('[data-print-queue-results]');
        const history = form.querySelector('[data-printed-history]');
        const dialog = form.closest('dialog');
        let busy = false;
        let lastState;
        let timer;
        async function refresh() {
          if (busy || !form.isConnected) return;
          busy = true;
          try {
            const queue = await readPrintQueue(true);
            const state = JSON.stringify(queue);
            if (state === lastState) return;
            lastState = state;
            const {documents,history:printed} = queue;
            const counter = root.querySelector('[data-figure-view="print-queue"] strong, [data-return-queue] strong');
            if (counter) counter.textContent = documents.length;
            result.innerHTML = documents.length ? '<div class="am-table-wrap"><table class="am-table"><thead>' +
              '<tr><th>Hóa đơn</th><th>Khách hàng</th><th>Nhân viên gửi</th><th>Đã gửi lúc</th>' +
              (canPrint ? '<th>Thao tác</th>' : '') + '</tr></thead><tbody>' +
              documents.map(doc => '<tr><td>'+E(doc.id)+(doc.type === 'exchange' ? '<br><small>Phiếu đổi hàng</small>' : '')+'</td><td>'+E(doc.customer||'Khách lẻ')+
                '</td><td>'+E(doc.staff)+'</td><td>'+E(window.AtinoDocuments.dateTime(doc.queued))+'</td>'+(canPrint ?
                  '<td><button type="button" class="am-btn secondary" data-queue-print="'+E(doc.id)+
                  '" data-print-type="'+E(doc.type)+'">'+(doc.type === 'exchange' ? 'In phiếu đổi' : 'In hóa đơn')+'</button></td>' : '')+'</tr>').join('')+
              '</tbody></table></div>' : M.empty('Chưa có hóa đơn chờ in.');
            history.innerHTML = printed.length ? '<div class="am-table-wrap"><table class="am-table"><thead>' +
              '<tr><th>Hóa đơn</th><th>Khách hàng</th><th>Nhân viên gửi</th><th>Đã gửi lúc</th><th>Đã in lúc</th>' +
              (canPrint ? '<th>Thao tác</th>' : '') + '</tr></thead><tbody>' +
              printed.map(doc => '<tr><td>'+E(doc.id)+(doc.type === 'exchange' ? '<br><small>Phiếu đổi hàng</small>' : '')+'</td><td>'+E(doc.customer||'Khách lẻ')+
                '</td><td>'+E(doc.staff)+'</td><td>'+E(window.AtinoDocuments.dateTime(doc.queued))+
                '</td><td>'+E(window.AtinoDocuments.dateTime(doc.printed))+'</td>'+(canPrint ?
                  '<td><button type="button" class="am-btn secondary" data-reprint="'+E(doc.id)+
                  '" data-print-type="'+E(doc.type)+'">In lại</button></td>' : '')+'</tr>').join('') +
              '</tbody></table></div>' : M.empty('Chưa có hóa đơn đã in.');
          } catch (error) {
            lastState = undefined;
            result.textContent = error.message;
            history.textContent = 'Chưa tải được lịch sử.';
          } finally {
            busy = false;
          }
        }
        async function poll() {
          await refresh();
          if (dialog.open && form.isConnected) timer = window.setTimeout(poll,3000);
        }
        form.querySelector('[data-queue-refresh]').addEventListener('click',refresh);
        dialog.addEventListener('close',() => window.clearTimeout(timer),{once:true});
        history.addEventListener('click', event => {
          const button = event.target.closest('[data-reprint]');
          if (canPrint && button) void printInvoice(button.dataset.reprint, false, button.dataset.printType);
        });
        result.addEventListener('click', async event => {
          const print = event.target.closest('[data-queue-print]');
          if (!canPrint || !print || print.disabled) return;
          print.disabled = true;
          try {
            await printInvoice(print.dataset.queuePrint, true, print.dataset.printType);
          } finally {
            print.disabled = false;
            await refresh();
          }
        });

        void poll();
      }});
  }

  function salesTotals() {
    const transactions = salesDocs({includeExchanges:true}).filter(ERP.isCompletedTransaction);
    const sales = transactions.filter(doc => doc.type === 'sale');
    const label = M.isManager ? 'Doanh thu thực thu' : 'Thực thu · Quầy của bạn và online';
    const month = M.data.storeMonth;
    const storeTotal = !M.isManager && month ? stat('Doanh thu cửa hàng', M.money(month.revenue), month.shippingFees ? 'Phí vận chuyển '+M.money(month.shippingFees) : 'Tháng ' + month.period.split('-').reverse().join('/')) : '';
    const revenue=sum(transactions, ERP.grossReceived);
    return storeTotal + stat(label, M.money(revenue), M.revenueNote(transactions,revenue), 'all', true) +
      stat('Hóa đơn chờ', '—', M.isManager?'Chờ in tại quầy':'Phiếu bạn gửi tại quầy', 'print-queue') +
      stat('Hóa đơn bán hàng', sales.length, 'Đã thanh toán', 'sale') +
      stat('Sản phẩm đã bán', sum(sales, quantity), 'Từ hóa đơn bán gốc', 'sale');
  }
  function salesTable() {
    const docs = salesDocs();
    if (!docs.length) return M.empty('Chưa có hóa đơn bán phù hợp');
    const exchangedInvoices = new Set(exchangeDocuments()
      .filter(doc => canViewHistory(doc) && ERP.isCompletedTransaction(doc))
      .map(doc => String(doc.exchangeOf)));
    const legend = '<span class="op-sale-mark-key">' +
      (M.isManager ? '<span class="op-sale-mark op-sale-marked-edited">Đã sửa</span>' : '') +
      '<span class="op-sale-mark op-sale-marked-exchanged">Đã đổi trả</span></span>';
    return '<p class="op-result-count op-sales-count"><span>' + docs.length + ' hóa đơn bán phù hợp</span>' +
      legend + '</p><div class="am-table-wrap"><table class="am-table"><thead><tr><th>Hóa đơn</th><th>Kênh</th><th>Khách hàng</th><th>Doanh thu</th><th title="Đã bao gồm trong doanh thu">Phí vận chuyển</th><th>Thanh toán</th><th>Tình trạng</th><th></th></tr></thead><tbody>' + docs.map(doc => {
      const edit = canEditInvoice(doc) ? ' <button type="button" class="am-btn secondary small" data-op-edit-invoice="'+E(doc.id)+'" aria-label="Sửa hóa đơn '+E(doc.id)+'">Sửa</button>' : '';
      const invoice = markedSaleLink(doc, exchangedInvoices.has(String(doc.id)));
      const view = '<button type="button" class="am-btn secondary small" data-op-sale-detail="'+E(doc.id)+'" aria-label="Xem hóa đơn '+E(doc.id)+'">Xem</button>';
      const print = doc.channel!=='online' && canPrintAtCounter() && ERP.isCompletedTransaction(doc) ?
        ' <button type="button" class="am-btn secondary small" data-op-print-sale="'+E(doc.id)+'" aria-label="In hóa đơn '+E(doc.id)+'">In</button>' : '';
      const actions = '<div class="op-sale-row-actions">'+view+edit+print+'</div>';
      return '<tr><td><div class="op-doc-title">' + invoice + '<span class="am-muted">' + E(dateText(doc.when)) + '</span></div></td><td>'+(doc.channel==='online'?'Online':'Tại quầy')+'</td><td>' + E(invoiceCustomer(doc)) + '</td><td>' + M.collectionText(doc) + '</td><td class="am-nowrap">' + M.feeText(doc) + '</td><td>' + E(methodText(doc)) + '</td><td>' + status(doc) + '</td><td>' + actions + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  }

  function markedSaleLink(doc, exchanged) {
    const link = M.invoiceLink(doc.id);
    const classes = [];
    const labels = [];
    if (M.isManager && doc.correctionCount > 0) {
      classes.push('op-sale-marked-edited');
      labels.push('Đã sửa');
    }
    if (exchanged) {
      classes.push('op-sale-marked-exchanged');
      labels.push('Đã đổi trả');
    }
    if (!labels.length) return link;
    const summary = labels.join(' · ');
    return '<span class="op-sale-mark '+classes.join(' ')+'" title="'+E(summary)+'">'+link+
      '<span class="op-sale-mark-text">'+E(summary)+'</span></span>';
  }
  function filteredSalesSheets() {
    const subtitle=reportFilterLabel(salesState)+' · Giờ Việt Nam';
    const docs=salesDocs({includeExchanges:true});
    const reports=window.AtinoReports;
    const sales=docs.filter(doc=>doc.type==='sale');
    const exchanges=docs.filter(doc=>doc.type==='exchange' && ERP.isCompletedTransaction(doc));
    const sheets=[reports.salesSummarySheet(docs,subtitle),reports.transactionsSheet(M.data,sales,subtitle,{salesOnly:true})];
    if(exchanges.length) sheets.push(reports.exchangeSheet(exchanges,subtitle));
    return sheets;
  }
  M.register('sales', {
    title: 'Hóa đơn bán', kicker: 'GIAO DỊCH BÁN HÀNG',
    render() {
      loadDocumentView('sales');
      const customers = M.isManager ? '<button type="button" class="am-btn secondary" data-op-customers>Khách hàng</button>' : '';
      return '<div class="op-summary'+(M.isManager||M.data.storeMonth?' op-summary-sales':'')+'" data-document-totals>' + salesTotals() + '</div><section class="am-panel"><div class="am-panel-head"><div><h2>Danh sách hóa đơn</h2></div><div class="am-actions">' + customers + '<button type="button" class="am-btn" data-op-sale-new>+ Tạo hóa đơn</button></div></div>' +
        documentToolbar(salesState,'Tìm hóa đơn','Tìm hóa đơn, khách hàng, sản phẩm…') +
        '<div data-document-results>'+salesTable()+'</div></section>';
    },
    bind(root) {
      bindRememberedDocumentView(root,'sales',salesTable,() => {
        queueMicrotask(() => loadPrintQueueCount(root));
        return salesTotals();
      });
      watchPrintQueue(root);
      root.addEventListener('click', event => {
        const figure=event.target.closest('[data-figure-view]');
        if(figure){
          if (figure.dataset.figureView === 'print-queue') return openPrintQueue(root);
          const includeExchanges=figure.dataset.figureView==='all';
          const docs=salesDocs({includeExchanges}).filter(ERP.isCompletedTransaction);
          M.showInvoiceList(figure.querySelector('.am-stat-top').textContent,docs,
            includeExchanges?'Chưa có giao dịch trong kỳ':'Chưa có hóa đơn bán đã thanh toán');
        }
        if (event.target.closest('[data-op-sale-new]')) openSale();
        if (M.isManager && event.target.closest('[data-op-customers]')) window.AtinoCustomers.showList();
        const edit=event.target.closest('[data-op-edit-invoice]');
        if(edit && M.isManager){const doc=M.data.movements.find(d=>d.type==='sale' && d.id===edit.dataset.opEditInvoice);if(doc)editInvoice(doc);else M.toast('Không tìm thấy hóa đơn gốc.');return;}
        const print = event.target.closest('[data-op-print-sale]');
        if (print) {
          if (canPrintAtCounter() && !print.disabled) {
            print.disabled = true;
            void printInvoice(print.dataset.opPrintSale, true).finally(() => {
              print.disabled = false;
              if (root.isConnected) void loadPrintQueueCount(root);
            });
          }
          return;
        }
        const detail = event.target.closest('[data-op-sale-detail]');
        if (detail) M.showDocument(detail.dataset.opSaleDetail);
        const exportExcel = event.target.closest('[data-document-export]');
        if (exportExcel) {
          const sheets = filteredSalesSheets();
          const filename = 'Atino-hoa-don-ban-' + ERP.today();
          M.downloadWorkbook(filename + '.xlsx', sheets, exportExcel);
        }
      });
    }
  });

  function invoiceRemainder(invoice, exchanges = exchangeDocuments()) {
    const bought = new Map();
    for (const item of ERP.salePaidItems(invoice)) {
      const id = key(item);
      const previous = bought.get(id) || {
        code: item.code, name: productName(item),
        color: item.color || product(item.code)?.labelInfo?.color,
        size: item.size || 'Chưa phân size', qty: 0, paid: 0, returned: 0
      };
      previous.qty += num(item.qty);
      previous.paid += num(item.paidTotal == null ? item.lineTotal == null ? num(item.unitPrice) * num(item.qty) : item.lineTotal : item.paidTotal);
      bought.set(id, previous);
    }
    for (const returned of exchanges.filter(row => row.exchangeOf === invoice.id)) for (const item of returned.returnedItems) {
      const match = bought.get(key(item));
      if (match) match.returned += num(item.qty);
    }
    return [...bought.values()].map(item => ({ ...item, remaining: Math.max(0, item.qty - item.returned), paidUnit: item.qty ? item.paid / item.qty : 0 }));
  }
  function eligibleInvoices() {
    const now = Date.parse(ERP.today() + 'T00:00:00+07:00');
    const exchanges = exchangeDocuments();
    return newest((M.data.movements || []).filter(doc => {
      if (doc.type !== 'sale' || (doc.channel==='online' && (doc.webStatus!=='delivered' || !ERP.isCompletedTransaction(doc))) || ERP.isVoidedSale(doc) || !day(doc.when)) return false;
      const age = (now - Date.parse(day(doc.when) + 'T00:00:00+07:00')) / 86400000;
      return age >= 0 && age <= 30 && invoiceRemainder(doc,exchanges).some(row => row.remaining > 0);
    }));
  }
  function returnSelectionHtml(invoice) {
    if (!invoice) return '';
    const rows = M.isManager ? invoiceRemainder(invoice) : invoice.items.map(item => ({
      ...item, remaining: item.available, returned: item.qty - item.available,
      paidUnit: item.qty ? item.paidTotal / item.qty : 0,
      color: product(item.code)?.labelInfo?.color,
    }));
    return returnRowsHtml(rows);
  }

  function returnRowsHtml(rows, selected = new Map()) {
    const headings = ['Sản phẩm', 'Màu', 'Kích cỡ', 'Đơn giá thực trả', 'Đã mua', 'Đã đổi', 'Còn được đổi', 'Số lượng đổi'];
    const body = rows.map(row => {
      const variantLabel = E([row.name, row.color, row.size].filter(Boolean).join(' · '));
      const chosen = selected.get(row.code)?.qty || 0;
      return '<tr data-return-row data-code="' + E(row.code) + '" data-size="' + E(row.size) + '">' +
        '<td><label class="op-return-item"><input type="checkbox" data-return-choose' +
        (row.remaining <= 0 ? ' disabled' : chosen ? ' checked' : '') + ' aria-label="Chọn đổi ' + variantLabel + '">' +
        '<span><strong>' + E(row.name) + '</strong><br><span class="am-muted">' + E(row.code) + '</span></span></label></td>' +
        '<td>' + E(row.color || '—') + '</td><td>' + E(row.size) + '</td><td>' + M.money(row.paidUnit) + '</td>' +
        '<td>' + row.qty + '</td><td>' + row.returned + '</td><td>' + row.remaining + '</td>' +
        '<td><label class="am-field"><input class="op-return-qty" type="number" data-return-qty min="1" max="' +
        row.remaining + '" step="1" value="' + (chosen || 1) + '"' + (chosen ? ' required' : ' disabled') +
        ' aria-label="Số lượng đổi ' + variantLabel + '"></label></td></tr>';
    });
    return '<div class="am-table-wrap"><table class="am-table op-return-table"><thead><tr>' +
      headings.map(heading => '<th scope="col">' + heading + '</th>').join('') +
      '</tr></thead><tbody>' + body.join('') + '</tbody></table></div>';
  }
  function readReturnedLines(form) {
    return [...form.querySelectorAll('[data-return-row]')].filter(row => row.querySelector('[data-return-choose]').checked)
      .map(row => ({ code: row.dataset.code, size: row.dataset.size, qty: num(row.querySelector('[data-return-qty]').value) }));
  }

  function exchangeInputs(form, editor) {
    const reason = form.elements.reason.value;
    return {
      invoiceId: form.elements.invoiceId.value,
      shiftSlot:form.elements.shiftSlot?.value || '',
      items: readReturnedLines(form),
      replacements: editor.read(),
      condition: 'resellable',
      reason,
      otherReason: reason === 'other' ? form.elements.otherReason.value.trim() : '',
      method: form.elements.method.value
    };
  }

  function groupedExchangeItems(items) {
    const byCode = new Map();
    for (const entry of items) {
      const current = byCode.get(entry.code);
      if (current) {
        current.qty += entry.qty;
        current.available += entry.available || 0;
        current.paidTotal += entry.paidTotal || 0;
      } else {
        byCode.set(entry.code, {...entry, available: entry.available || 0, paidTotal: entry.paidTotal || 0});
      }
    }
    return byCode;
  }

  function exchangeAdjustmentReview(review) {
    const difference = review.after.total - review.before.total;
    const movement = difference === 0 ? 'Không đổi' : (difference > 0 ? 'Tăng ' : 'Giảm ') + M.money(Math.abs(difference));
    return '<h3>Đối chiếu điều chỉnh</h3>' +
      kv('Tiền bù cũ → mới', M.money(review.before.total)+' → '+M.money(review.after.total)) +
      kv('Mức thay đổi', movement) +
      '<h4>Hàng nhận lại sau điều chỉnh</h4>'+documentItems(review.after.returned,true) +
      '<h4>Hàng thay thế sau điều chỉnh</h4>'+documentItems(review.after.items,false) +
      (review.paymentChanged ? '<label class="op-payment-check"><input type="checkbox" name="paymentConfirmed" required>'+
        '<span>Đã đối soát khoản tiền bù thực tế sau điều chỉnh.</span></label>' : '') +
      (review.closing ? closedShiftReview(review.closing) : '');
  }

  async function openExchangeAdjustment(doc, detailsDialog) {
    const path = 'exchange/'+encodeURIComponent(doc.id)+'/correction';
    const original = await window.AtinoSql.api(path);
    if (!detailsDialog.open || !M.isManager) return;
    detailsDialog.close();
    const rows = [...groupedExchangeItems(original.sold).values()].map(item => ({
      ...item, remaining: item.available, returned: item.qty - item.available,
      paidUnit: item.qty ? item.paidTotal / item.qty : 0, color: product(item.code)?.labelInfo?.color,
    }));
    let editor, review, reviewedInput;
    M.dialog({title:'Điều chỉnh phiếu đổi hàng · '+doc.id, wide:true, accentHeader:true, submitLabel:'Tính lại phiếu',
      body:'<p class="op-checkout-meta">Hóa đơn gốc '+E(original.invoiceId)+'</p>'+
        '<section class="op-exchange-return"><h3>Hàng khách đem đổi</h3>'+
        returnRowsHtml(rows, groupedExchangeItems(original.before.returned))+'</section>'+
        lineEditorHtml('adjust-exchange','exchange','Hàng giao thay thế')+
        '<div class="am-form-grid" data-exchange-adjust-meta>'+
        field('Lý do điều chỉnh *','<textarea name="reason" rows="2" maxlength="400" required></textarea>')+
        field('Phương thức thu tiền bù','<select name="method">'+
          ['Tiền mặt','Chuyển khoản'].map(name=>option(name,name,doc.method)).join('')+'</select>')+
        '</div><section class="op-review" data-exchange-adjust-review hidden aria-live="polite"></section>',
      onOpen(form) {
        form.closest('dialog').classList.add('op-exchange-dialog');
        const panel = form.querySelector('[data-exchange-adjust-review]');
        const invalidate = () => {
          review = null;
          panel.hidden = true;
          panel.replaceChildren();
          setSubmit(form,'Tính lại phiếu');
        };
        editor = setupLines(form,'adjust-exchange','exchange',invalidate,undefined,
                            [...groupedExchangeItems(original.before.items).values()]);
        form.addEventListener('change', event => {
          if (!event.target.hasAttribute('data-return-choose')) return;
          const field = event.target.closest('[data-return-row]').querySelector('[data-return-qty]');
          field.disabled = !event.target.checked;
          field.required = event.target.checked;
          invalidate();
        });
        form.addEventListener('input', event => {
          if (event.target.closest('[data-exchange-adjust-meta],[data-return-row]')) invalidate();
        });
      },
      async onSubmit(form) {
        const input = {revision:original.revision, reason:form.elements.reason.value.trim(),
          method:form.elements.method.value, condition:'resellable',
          items:readReturnedLines(form), replacements:editor.read()};
        if (!input.reason) throw new Error('Nhập lý do điều chỉnh phiếu đổi.');
        const key = JSON.stringify(input);
        if (!review || reviewedInput !== key) {
          review = await window.AtinoSql.post(path+'/quote',input);
          reviewedInput = key;
          const panel = form.querySelector('[data-exchange-adjust-review]');
          panel.innerHTML = exchangeAdjustmentReview(review);
          panel.hidden = false;
          if (review.closing) bindClosedShiftReview(form,review.closing);
          setSubmit(form,'Lưu điều chỉnh');
          panel.scrollIntoView({block:'nearest'});
          return false;
        }
        const cash = review.closing ? {shiftCashActual:Money.read(form.elements.shiftCashActual),
          shiftBankActual:Money.read(form.elements.shiftBankActual)} : {};
        const result = await window.AtinoSql.post(path+'/save',{...input,...cash,
          quoteId:review.quoteId,paymentConfirmed:form.elements.paymentConfirmed?.checked === true});
        await M.refresh();
        form.closest('dialog').addEventListener('close',()=>openReturn(result.id),{once:true});
        M.toast('Đã điều chỉnh phiếu đổi '+result.id+'.');
      },
    });
  }
  function exchangeReasonHtml(reason) {
    return reason ? kv('Lý do đổi', reason) : '';
  }
  function exchangeImpact(doc, saved) {
    const returned = sum(doc.items || [], row => row.qty);
    const given = sum(doc.replacements || [], row => row.qty);
    const extra = num(doc.extraPaid);
    return '<div class="op-exchange-impact" aria-label="' + (saved ? 'Cập nhật đã ghi nhận' : 'Cập nhật khi xác nhận phiếu') + '"><div><span>Hàng đem đổi</span><strong>+' + returned + ' sản phẩm</strong><small>' + (doc.condition === 'damaged' ? 'Phiếu cũ · Không cộng vào số lượng trong cửa hàng' : 'Cộng vào số lượng trong cửa hàng') + '</small></div><div><span>Hàng giao thay thế</span><strong>−' + given + ' sản phẩm</strong><small>Trừ số lượng hàng</small></div><div><span>Doanh thu tăng</span><strong>' + (extra > 0 ? '+' : '') + M.money(extra) + '</strong><small>' + (extra > 0 ? (saved ? 'Đã ghi nhận' : 'Chờ xác nhận') : 'Không thu thêm') + '</small></div></div>';
  }
  function openExchange() {
    const isManager = M.isManager;
    const invoices = isManager ? eligibleInvoices() : [];
    if (isManager && !invoices.length) {
      M.dialog({ title: 'Chưa có hóa đơn đủ điều kiện đổi', body: '<p>Không có hóa đơn trong 30 ngày còn sản phẩm được đổi.</p>' });
      return;
    }
    if (!activeProducts().length) { M.toast('Chưa có sản phẩm đang kinh doanh để đổi hàng.'); return; }
    const requestId = uid('exchange');
    const hasOpenShift = isManager || M.tradeShifts(ERP.today(),M.data.shifts,M.data.user.code).length > 0;
    const shiftField = M.shiftField(ERP.today(),M.data.shifts,M.data.user.code);
    const invoiceField = isManager
      ? '<select name="invoiceId" required><option value="">Chọn hóa đơn cần đổi</option>' +
        invoices.map(doc => option(doc.id, doc.id + ' · ' + dateText(doc.when) + ' · ' + invoiceCustomer(doc) + ' · ' + M.money(paidTotal(doc)))).join('') + '</select>'
      : '<input name="invoiceLookup" maxlength="10" required autocomplete="off">' +
        '<input type="hidden" name="invoiceId"><button type="button" class="am-btn secondary small" data-invoice-lookup>Tra hóa đơn</button>';
    let editor;
    let original;
    let quote = null;
    let quotedInput = '';
    let currentForm;
    function invalidate() {
      quote = null;
      quotedInput = '';
      if (!currentForm) return;
      const review = currentForm.querySelector('[data-exchange-review]');
      review.hidden = true;
      review.innerHTML = '';
      setSubmit(currentForm, 'Kiểm tra đổi hàng');
    }
    M.dialog({ title: 'Lập phiếu đổi hàng', wide: true, accentHeader: true, submitLabel: 'Kiểm tra đổi hàng', body:
      '<div class="am-form-grid op-exchange-top">' + field('Hóa đơn gốc *', invoiceField) + shiftField + '</div>' +
      '<div class="am-actions" style="margin-top:10px"><button type="button" class="am-btn secondary small" data-view-original disabled>Xem hóa đơn gốc</button></div>'+
      '<section class="op-exchange-return"><h3>Hàng khách đem đổi</h3><div data-return-selection><p class="op-exchange-empty">Chọn hóa đơn gốc để xem và chọn hàng đem đổi.</p></div></section>' +
      '<div class="am-form-grid">' + '<div class="am-span-2"><p class="op-help">Đổi ngang giá hoặc cao hơn số tiền đã trả. Thu phần chênh lệch, không hoàn tiền.</p></div>' +
      field('Lý do đổi *', '<select name="reason" required>' + option('', 'Chọn lý do đổi') + ERP.exchangeReasons.map(reason => option(reason, reason)).join('') + option('other', 'Khác') + '</select>') +
      field('Cách thu tiền chênh lệch', '<select name="method">' + option('Tiền mặt', 'Tiền mặt') + option('Chuyển khoản', 'Chuyển khoản') + '</select>') +
      '<div class="am-span-2" data-other-reason hidden>' + field('Lý do khác *', '<textarea name="otherReason" rows="2" maxlength="300" disabled></textarea>') + '</div></div>' +
      lineEditorHtml('exchange', 'exchange', 'Hàng giao thay thế', true) + '<section class="op-review" data-exchange-review hidden aria-live="polite"></section>',
      onOpen(form) {
        currentForm = form;
        const dialog = form.closest('dialog');
        dialog.classList.add('op-exchange-dialog');
        const heading = form.querySelector('.am-dialog-head h2');
        heading.tabIndex = -1;
        heading.focus({preventScroll:true});
        form.querySelector('button[type=submit]').disabled = !hasOpenShift;
        editor = setupLines(form, 'exchange', 'exchange', invalidate);
        form.querySelector('[data-scan-replacement]').onclick = event =>
          window.AtinoSalesQR.open(event.currentTarget, editor.scanItem);
        const otherReason = form.elements.otherReason;
        form.elements.reason.addEventListener('change', () => {
          const isOther = form.elements.reason.value === 'other';
          form.querySelector('[data-other-reason]').hidden = !isOther;
          otherReason.disabled = !isOther;
          otherReason.required = isOther;
        });
        const viewOriginal = form.querySelector('[data-view-original]');
        viewOriginal.onclick = () => {
          if (!original) return;
          const documents = window.AtinoDocuments;
          const context = {staff:M.data.staff,customers:M.data.customers,products:M.data.products,detail:true};
          const recorded = M.data.movements.find(doc => doc.id === original.id && doc.type === 'sale');
          const body = documents.saleReceiptHtml(recorded || original, context);
          M.dialog({title:'Hóa đơn gốc '+original.id,wide:true,accentHeader:true,body});
        };
        const selectOriginal = invoice => {
          original = invoice;
          viewOriginal.disabled = !invoice;
          form.querySelector('[data-return-selection]').innerHTML = returnSelectionHtml(invoice);
          invalidate();
        };
        if (isManager) {
          form.elements.invoiceId.addEventListener('change', () =>
            selectOriginal(invoices.find(row => row.id === form.elements.invoiceId.value)));
        } else {
          const lookup = form.elements.invoiceLookup;
          const invoice = form.elements.invoiceId;
          const lookupButton = form.querySelector('[data-invoice-lookup]');
          const error = form.querySelector('.am-dialog-error');
          lookup.addEventListener('input', () => {
            invoice.value = '';
            error.hidden = true;
            selectOriginal(null);
          });
          const suggestions=document.createElement('datalist');
          suggestions.id='my-exchange-invoices';
          const own=eligibleInvoices().filter(canViewHistory);
          for(const sale of own) suggestions.append(new Option(invoiceCustomer(sale)+' · '+dateText(sale.when),sale.id));
          lookup.after(suggestions);
          lookup.setAttribute('list',suggestions.id);
          lookup.placeholder='Chọn hoặc nhập mã hóa đơn';
          lookup.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();lookupButton.click()}});
          lookupButton.onclick = async () => {
            const code = lookup.value.trim();
            if (!code) { lookup.reportValidity(); return; }
            lookupButton.disabled = true;
            error.hidden = true;
            try {
              const result = await ERP.exchangeInvoice(code);
              if (lookup.value.trim() !== code || !dialog.open) return;
              invoice.value = result.id;
              selectOriginal(result);
            } catch (failure) {
              if (lookup.value.trim() !== code || !dialog.open) return;
              error.textContent = failure.message;
              error.hidden = false;
            } finally {
              lookupButton.disabled = false;
            }
          };
        }
        form.addEventListener('change', event => {
          if (event.target.matches('[data-payment-input]')) return;
          if (event.target.matches('[data-return-choose]')) {
            const input = event.target.closest('[data-return-row]').querySelector('[data-return-qty]');
            input.disabled = !event.target.checked;
            input.required = event.target.checked;
          }
          invalidate();
        });
        form.addEventListener('input', event => { if (!event.target.matches('[data-payment-input]')) invalidate(); });
      },
      async onSubmit(form) {
        if (!hasOpenShift) throw new Error('Cần mở ca cửa hàng trước khi đổi hàng.');
        if (!original) throw new Error('Tra hóa đơn gốc trước khi chọn hàng đổi.');
        const input = exchangeInputs(form, editor);
        if (!input.items.length) throw new Error('Chọn ít nhất một sản phẩm từ hóa đơn gốc để đổi.');
        const fingerprint = JSON.stringify(input);
        if (!quote || fingerprint !== quotedInput) {
          const result = await ERP.quoteExchange(input);
          quote = result;
          quotedInput = fingerprint;
          const review = form.querySelector('[data-exchange-review]');
          review.hidden = false;
          review.innerHTML = '<h3>Đối chiếu phiếu đổi hàng</h3>' + exchangeReasonHtml(result.reason) + kv('Giá trị thực trả của hàng đem đổi', M.money(result.credit)) + kv('Giá trị hàng giao thay thế', M.money(result.replacementTotal)) + '<div class="am-kv op-grand-total"><span>Chênh lệch cần thu</span><strong>' + M.money(result.extraPaid) + '</strong></div>' + exchangeImpact(result, false) +
            (result.extraPaid ? paymentHtml(num(result.extraPaid), input.method) : '<p>Không thu thêm tiền.</p>');
          if (result.extraPaid) bindPayment(form, num(result.extraPaid));
          setSubmit(form, 'Xác nhận đổi hàng');
          review.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          return false;
        }
        const payment = quote.extraPaid ? readPayment(form, num(quote.extraPaid), input.method) : {};
        const result = await ERP.saveExchange({ ...input, ...payment, requestId, expectedExtraPaid: num(quote.extraPaid) });
        await M.refresh();
        M.toast('Đã lưu phiếu ' + result.id + ' và cập nhật số lượng hàng. ' + (num(result.extraPaid) > 0 ? 'Doanh thu tăng ' + M.money(result.extraPaid) : 'Đổi ngang giá, không tăng doanh thu') + '.');
        openSavedEmployeeDocument(form, result.id);
      }
    });
  }
  function returnSearchText(doc) {
    return [doc.id, doc.legacyId, doc.exchangeOf, doc.customerName, doc.reason, doc.employeeName, ...itemSearchText(doc.returnedItems), ...itemSearchText(doc.items)];
  }
  function returnDocs() {
    return exchangeDocuments().filter(doc =>
      canViewHistory(doc) && inDocumentPeriod(doc.when,returnState) && Search.match(returnSearchText(doc),returnState.search));
  }
  function exchangeCustomer(doc, original) {
    const clean = value => typeof value === 'string' ? value.trim().replace(/\s*[·|,(-]?\s*(?:\+?84|0)(?:[\s.-]*\d){8,10}.*$/, '').trim() : '';
    const names = [clean(doc.customerName), clean(original?.customerName)];
    const name = names.find(value => value && value !== 'Khách lẻ');
    if (name) return name;
    const id = original?.customerId || doc.customerId;
    if (id) return clean(customer(id)?.name) || '—';
    return names.includes('Khách lẻ') ? 'Khách lẻ' : '—';
  }
  function exchangeDocuments() {
    const sales = new Map();
    const byId = new Map();
    for (const record of M.data.returns || []) {
      byId.set(record.id, {
        ...record, type:'exchange', exchangeOf:record.invoiceId, returnedItems:record.items || [],
        items:record.replacements || [], gross:record.replacementTotal
      });
    }
    for (const movement of M.data.movements || []) {
      if (movement.type === 'sale') sales.set(String(movement.id), movement);
      if (movement.type !== 'exchange') continue;
      const record = byId.get(movement.id);
      byId.set(movement.id, {
        ...record, ...movement,
        exchangeOf:movement.exchangeOf || record?.exchangeOf,
        returnedItems:movement.returnedItems ?? record?.returnedItems ?? [],
        items:movement.items ?? record?.items ?? []
      });
    }
    for (const doc of byId.values()) {
      doc.customerName = exchangeCustomer(doc, sales.get(String(doc.exchangeOf)));
    }
    return newest([...byId.values()]);
  }
  function returnTable(docs = returnDocs()) {
    if (!docs.length) return M.empty('Chưa có phiếu đổi phù hợp');
    return '<p class="op-result-count">' + docs.length + ' phiếu</p><div class="am-table-wrap"><table class="am-table"><thead><tr>' +
      '<th>Phiếu đổi</th><th>Ngày</th><th>HĐ gốc</th><th>Khách hàng</th><th class="am-right">Chênh lệch</th><th></th></tr></thead><tbody>' +
      docs.map(doc => '<tr><td><strong>' + E(doc.id) + '</strong></td><td>' + E(dateText(doc.when)) +
        '</td><td>' + M.invoiceLink(doc.exchangeOf) + '</td><td style="min-width:9em;white-space:normal;overflow-wrap:anywhere">' + E(doc.customerName) + '</td><td class="am-right"><strong>' + M.money(paidTotal(doc)) +
        '</strong></td><td><div style="display:flex;gap:6px;white-space:nowrap"><button type="button" class="am-btn secondary small" data-op-return-detail="' + E(doc.id) +
        '">Chi tiết</button>' +
        (canPrintAtCounter() && doc.paymentStatus === 'confirmed' ?
          '<button type="button" class="am-btn secondary small" data-op-print-return="' + E(doc.id) + '">In</button>' : '') +
        '</div></td></tr>').join('') + '</tbody></table></div>';
  }
  function openReturn(id, highlightCode = '', {navigate = true} = {}) {
    const doc = exchangeDocuments().find(row => String(row.id) === String(id));
    if (!doc || !canViewHistory(doc)) return M.toast('Không tìm thấy phiếu đổi hàng này.');
    if (navigate) goToDocumentSection('returns');
    const docs = window.AtinoDocuments;
    const ctx = {...M.data, highlightCode, inDialog:true, linkOriginal:M.data.movements.some(row => row.id === doc.exchangeOf && row.type === 'sale')};
    M.dialog({title:'Hóa đơn đổi trả · '+doc.id,wide:true,accentHeader:true,
      body:docs.exchangeHtml(doc,ctx)+
        '<div class="am-actions">'+M.badge(doc.condition==='damaged'?'Phiếu cũ':'Đã nhập vào kho',doc.condition==='damaged'?'neutral':'green')+
        '<span>'+(paidTotal(doc)>0?'Chênh lệch đã ghi nhận':'Đổi ngang giá')+'</span>'+
        (M.isManager && doc.correctionCount>0?'<span>Đã sửa '+E(doc.correctionCount)+' lần</span>':'')+'</div>'+
        (M.isManager ? invoiceHistoryPanel() : '')+
        '<div class="am-actions"><button type="button" class="am-btn secondary" data-doc-excel>Xuất Excel</button>'+
        (M.isManager && doc.condition !== 'damaged' ?
          '<button type="button" class="am-btn" data-adjust-exchange>Điều chỉnh phiếu</button>' : '')+'</div>',
      onOpen(form) {
        form.querySelector('[data-doc-excel]').onclick=event=>exportDocument(doc,event.currentTarget);
        const history = form.querySelector('[data-invoice-history]');
        if (history) bindInvoiceHistory(history,doc.id,'exchange');
        form.querySelector('[data-adjust-exchange]')?.addEventListener('click',async event=>{
          const button = event.currentTarget;
          button.disabled = true;
          try { await openExchangeAdjustment(doc,form.closest('dialog')); }
          catch (error) { M.toast(error.message); }
          finally { button.disabled = false; }
        });
      }
    });
  }
  M.showReturn = openReturn;
  function handleReturnRowClick(event) {
    const print = event.target.closest('[data-op-print-return]');
    if (print) {
      if (canPrintAtCounter() && !print.disabled) {
        print.disabled = true;
        void printInvoice(print.dataset.opPrintReturn, true, 'exchange').finally(() => { print.disabled = false; });
      }
      return;
    }
    const history = event.target.closest('[data-op-invoice-history]');
    if (history && M.isManager) {
      openExchangeHistory(history.dataset.opInvoiceHistory);
      return;
    }
    const detail = event.target.closest('[data-op-return-detail]');
    if (detail) M.showDocument(detail.dataset.opReturnDetail);
  }

  M.showReturnList = function(title, docs) {
    M.dialog({title,wide:true,body:returnTable(docs),onOpen(form){
      form.addEventListener('click', handleReturnRowClick);
    }});
  };
  function returnTotals(docs) {
    return stat('Phiếu đổi đã xử lý', docs.length, '', 'returns') +
      stat('Tiền bù đổi hàng', M.money(sum(docs,paidTotal)), '', 'paid', true) +
      stat('Hàng đem đổi đã nhận', sum(docs,doc=>sum(doc.returnedItems,row=>row.qty)) + ' sản phẩm', '', 'items');
  }
  M.register('returns', {
    title: 'Hóa đơn đổi trả', kicker: 'CHĂM SÓC SAU BÁN HÀNG',
    render() {
      loadDocumentView('returns');
      return '<div class="op-summary" data-document-totals>' + returnTotals(returnDocs()) + '</div>' +
        '<section class="am-panel"><div class="am-panel-head"><div><h2>Danh sách hóa đơn đổi trả</h2></div><div style="display:flex;flex-wrap:wrap;gap:8px">' +
        '<button type="button" class="am-btn secondary" data-return-queue>Hóa đơn chờ <strong></strong></button>' +
        '<button type="button" class="am-btn" data-op-return-new>+ Lập phiếu đổi hàng</button></div></div>' +
        documentToolbar(returnState,'Tìm phiếu đổi hàng','Tìm phiếu, hóa đơn, khách hàng, sản phẩm…') +
        '<div data-document-results>'+returnTable()+'</div></section>';
    },
    bind(root) {
      const queue = root.querySelector('[data-return-queue]');
      if (queue) {
        queue.onclick = () => openPrintQueue(root);
        void loadPrintQueueCount(root);
      }
      bindRememberedDocumentView(root,'returns',returnTable,()=>returnTotals(returnDocs()));
      root.querySelector('[data-document-export]').onclick=event=>{
        const sheet=window.AtinoReports.exchangeSheet(returnDocs(),reportFilterLabel(returnState));
        M.downloadWorkbook('Atino-so-doi-hang-'+ERP.today()+'.xlsx',[sheet],event.currentTarget);
      };
      root.addEventListener('click', event => {
        const figure=event.target.closest('[data-figure-view]');
        if(figure){
          const docs=returnDocs().filter(d=>figure.dataset.figureView!=='paid'||paidTotal(d)>0);
          M.showReturnList(figure.querySelector('.am-stat-top').textContent,docs);
        }
        if (event.target.closest('[data-op-return-new]')) openExchange();
        handleReturnRowClick(event);
      });
    }
  });
})();
