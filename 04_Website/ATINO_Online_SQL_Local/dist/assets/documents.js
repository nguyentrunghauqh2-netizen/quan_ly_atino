/*
 * documents.js — Dựng nội dung chứng từ theo mẫu của cửa hàng.
 *  - Hóa đơn Nhập / Hóa đơn Xuất (chuyển kho): thông tin chung + bảng chi tiết dòng hàng.
 *  - Hóa đơn bán hàng: bản in nhiệt khổ hẹp (có QR, chính sách đổi hàng 30 ngày).
 * Chỉ nhận dữ liệu và trả về chuỗi HTML, không tự ghi dữ liệu.
 */
(() => {
  'use strict';

  // Thông tin cửa hàng in trên chứng từ.
  const STORE = Object.freeze({
    name: 'ATINO',
    address: '42 Bến Nghé, Huế',
    branchCode: 'MT_CH16',
    hotline: '096.728.4444',
    complaintHotline: '0979.81.8888',
    warehouse: 'Kho tổng — Công ty TNHH Thời Trang Minh AM',
    storeWarehouse: 'KHO CỬA HÀNG'
  });

  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const number = new Intl.NumberFormat('vi-VN');
  const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;
  const money = value => number.format(Math.round(num(value)));
  const vietnamTime = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });

  // Đầu vào: mili giây. Đầu ra: "dd/mm/yyyy hh:mm" (thêm giây nếu withSeconds = true).
  function dateTime(when, withSeconds = false) {
    const d = new Date(Number(when));
    if (!Number.isFinite(d.getTime()) || !when) return '—';
    const parts = Object.fromEntries(vietnamTime.formatToParts(d).map(part => [part.type, part.value]));
    const {day, month, year, hour, minute, second} = parts;
    return `${day}/${month}/${year} ${hour}:${minute}` + (withSeconds ? `:${second}` : '');
  }

  // "Mã - Tên" của một người; ưu tiên tên đã lưu trên chứng từ.
  function person(code, savedName, staff = []) {
    const name = savedName || staff.find(row => row.code === code)?.name || '';
    return [code, name].filter(Boolean).join(' - ') || 'Chưa ghi nhận';
  }

  function productOf(code, ctx) {
    return (ctx.products || []).find(row => row.code === code);
  }

  function detailRows(items, ctx) {
    return (items || []).map((item, index) => {
      const product = productOf(item.code, ctx);
      return {index:index + 1, name:item.name || product?.name || item.code,
        code:item.code, modelCode:product?.modelCode, color:item.color || item.labelInfo?.color || product?.labelInfo?.color, size:item.size,
        unit:product?.unit || 'Cái', qty:num(item.qty),
        note:item.note || '',
        price:item.unitPrice, value:item.paidTotal ?? item.lineTotal ?? num(item.qty) * num(item.unitPrice)};
    });
  }

  function paymentTableHtml(items, ctx = {}) {
    const rows = detailRows(items, ctx).map((row,index) =>
      '<tr><td><strong>'+esc(row.name)+'</strong><small>'+esc(row.code)+'</small></td>'+
      '<td>'+esc(row.color || '—')+'</td><td>'+esc(row.size || '—')+'</td>'+
      '<td>'+units(row.qty)+'</td><td>'+currency(row.price)+'</td><td>'+
      currency(items[index].lineTotal ?? row.qty * num(row.price))+'</td></tr>'
    ).join('');
    const headings = ['Sản phẩm','Màu','Kích cỡ','Số lượng','Đơn giá','Thành tiền'];
    return '<div class="op-checkout-table-wrap" tabindex="0" role="region" aria-label="Mặt hàng trên hóa đơn">'+
      '<table class="op-checkout-table"><thead><tr>'+
      headings.map(label=>'<th scope="col">'+label+'</th>').join('')+
      '</tr></thead><tbody>'+rows+'</tbody></table></div>';
  }

  function stockSummary(doc, ctx = {}) {
    const receipt = doc.type === 'receipt';
    const pending = doc.receiptStatus === 'pending';
    const rows = detailRows(doc.items, ctx);
    rows.forEach((row, index) => {
      if (receipt) row.price = doc.items[index].sellingPrice;
      row.displayCode = (receipt && row.modelCode) || row.code;
      row.value = pending || row.price == null ? null : row.qty * row.price;
    });
    const store = `${STORE.address} · ${STORE.branchCode}`;
    const pairs = [
      ['Kho xuất', receipt ? doc.supplierName || STORE.warehouse : store],
      ['Kho nhập', receipt ? store : doc.destination || STORE.warehouse],
      ['Người tạo', person(doc.employeeId, doc.employeeName, ctx.staff)],
      ['Ngày tạo', dateTime(doc.createdAt || doc.when)],
      ['Trạng thái', pending ? 'Chờ xác nhận' : 'Đã xác nhận'],
    ];
    if (doc.confirmedAt) pairs.push(['Ngày xác nhận', dateTime(doc.confirmedAt)]);
    if (doc.fromReceiptId) pairs.push(['Từ phiếu nhập', doc.fromReceiptId]);
    if (receipt && doc.supplierCode) pairs.push(['Số phiếu Kho tổng', doc.supplierCode]);
    if (!receipt && doc.reason) pairs.push(['Lý do xuất', doc.reason]);
    return {title: receipt ? 'Phiếu nhập kho' : 'Phiếu xuất kho', rows,
            qty: pending ? null : rows.reduce((sum, row) => sum + row.qty, 0),
            retailTotal: !pending && rows.every(row => row.value != null)
              ? rows.reduce((sum,row) => sum + row.value, 0) : null, pairs};
  }

  const DOCUMENT_STYLE = `<style>
    .dv-document{color:#22344a;font-size:.9rem;line-height:1.4}
    #manager-app .am-dialog:has(.dv-document) .am-dialog-head{padding:.7rem 1.15rem}
    #manager-app .am-dialog:has(.dv-document) .am-dialog-body{padding:.8rem 1.15rem 1rem}
    #manager-app .am-dialog:has(.dv-document) .am-dialog-foot{padding:.55rem 1.15rem}
    .dv-document h3,.dv-document h4{margin:0;color:#213852;font-weight:650}
    .dv-document h3{font-size:1.1rem;margin-bottom:.65rem;overflow-wrap:anywhere}
    .dv-document h4{font-size:.9rem;margin:0 0 .4rem}
    .dv-meta{display:grid;grid-template-columns:1.12fr 1fr .9fr;gap:.5rem 1.2rem;padding:.12rem 0 .8rem;margin:0 0 .7rem;border-bottom:1px solid #dce5ee}
    .dv-meta dl{margin:0;min-width:0;line-height:1.35;display:grid;gap:.35rem;align-content:start}
    .dv-meta dl>div{display:flex;flex-wrap:wrap;align-items:baseline;gap:.05rem .4rem}
    .dv-meta dt{font-size:.86rem;color:#526981}.dv-meta dt::after{content:':'}
    .dv-meta dd{margin:0;font-weight:550;overflow-wrap:anywhere}
    .dv-meta .dv-metric{padding-left:.8rem;border-left:1px solid #e1e8ef}
    .dv-metric strong{color:#214968;font-variant-numeric:tabular-nums}
    .dv-stock-meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 1.6rem;margin:0}
    .dv-stock-meta>div{display:grid;grid-template-columns:7.5em minmax(0,1fr);gap:.65rem;align-items:baseline;padding:.45rem 0;border-bottom:1px solid #e3eaf2}
    .dv-stock-meta dt{color:#526981}.dv-stock-meta dd{margin:0;font-weight:550;overflow-wrap:anywhere}
    .dv-stock-totals{display:flex;flex-wrap:wrap;gap:.4rem 2rem;padding:.85rem 0 1rem}
    .dv-document .dv-stock-total{display:flex;align-items:baseline;gap:.55rem;margin:0;font-weight:600}
    .dv-stock-total strong{font-variant-numeric:tabular-nums}
    @media(max-width:640px){.dv-stock-meta{grid-template-columns:minmax(0,1fr)}}
    .dv-link{background:none;border:0;color:#215c92;padding:0;cursor:pointer;font:inherit;text-align:left;text-decoration:underline;text-underline-offset:2px}
    .dv-section+.dv-section{margin-top:.9rem}
    .dv-wrap{overflow-x:auto;border:1px solid #d6e2ee;border-radius:6px}.dv-table{width:100%;border-collapse:collapse;font-size:.86rem}
    .dv-table th,.dv-table td{border-bottom:1px solid #dde7f0;padding:.42rem .5rem;vertical-align:middle;text-align:left}
    .dv-table :is(th,td)+:is(th,td){border-left:1px solid #e1eaf2}
    .dv-table th{background:#edf3f8;color:#274562;white-space:normal}.dv-table tbody tr:nth-child(even){background:#f9fbfd}
    .dv-table .dv-r{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
    .dv-table th.dv-r{white-space:normal}
    .dv-table .dv-prod{min-width:9rem}.dv-table .dv-code{overflow-wrap:anywhere;min-width:5rem;font-family:ui-monospace,monospace}
    .dv-table .dv-note{min-width:7rem;overflow-wrap:anywhere}.dv-table small{display:block;color:#556e88}
    .dv-table tfoot td{font-weight:650;background:#f2f6fa;border-bottom:0}
    .dv-table .dv-traced{background:#fff1ce}
    @media(max-width:760px){.dv-meta{grid-template-columns:repeat(2,minmax(0,1fr))}.dv-meta .dv-metric{grid-column:1/-1;border-left:0;padding:.2rem 0 0;grid-template-columns:repeat(auto-fit,minmax(8rem,1fr))}}
    @media(max-width:420px){.dv-meta{grid-template-columns:1fr}.dv-meta .dv-metric{grid-template-columns:1fr}}
    @media print{.dv-wrap{overflow:visible}.dv-table tr{break-inside:avoid}}
  </style>`;

  const units = value => value == null ? '—' : number.format(value);
  const currency = value => value == null ? '—' : money(value) + ' ₫';
  const sumRows = (rows, key) => rows.reduce((sum,row)=>sum+num(row[key]),0);
  const col = (label, render, css = '') => ({label, render, css});
  const baseColumns = [
    col('#',row=>row.index,'dv-r'),
    col('Sản phẩm',row=>'<strong>'+esc(row.name)+'</strong>','dv-prod'),
    col('Màu',row=>esc(row.color || '—')),
    col('Kích cỡ',row=>esc(row.size || '—')),
    col('Mã hàng',row=>esc(row.displayCode || row.code),'dv-code'),
  ];

  function detailTable(title, rows, columns, totals, highlight, showTitle = true) {
    const cells = (tag, values) => values.map(([value,css]) =>
      '<'+tag+(tag==='th'?' scope="col"':'')+(css?' class="'+css+'"':'')+'>'+value+'</'+tag+'>').join('');
    const body = rows.map(row => '<tr'+(highlight === row.code ? ' class="dv-traced"' : '')+'>'+
      cells('td',columns.map(column=>[column.render(row),column.css]))+'</tr>').join('');
    return `<section class="dv-section">${showTitle?'<h4>'+esc(title)+'</h4>':''}<div class="dv-wrap" tabindex="0" role="region" aria-label="${esc(title)}">
      <table class="dv-table"><thead><tr>${cells('th',columns.map(column=>[esc(column.label),column.css]))}</tr></thead>
      <tbody>${body || '<tr><td colspan="'+columns.length+'">Chưa có mặt hàng.</td></tr>'}</tbody>
      <tfoot><tr><td colspan="${columns.length - totals.length}">Tổng cộng</td>${cells('td',totals)}</tr></tfoot></table></div></section>`;
  }

  function detailHtml(doc, title, meta, tables, ctx) {
    return `${DOCUMENT_STYLE}<section class="dv-document">
      ${ctx.inDialog?'':'<h3>'+esc(title)+' · '+esc(doc.id)+'</h3>'}
      ${meta}${tables}</section>`;
  }

  function stockHtml(doc, ctx = {}) {
    const summary = stockSummary(doc, ctx);
    const receipt = doc.type === 'receipt';
    const fields = Object.fromEntries(summary.pairs);
    const labels = ['Kho xuất','Kho nhập','Người tạo','Ngày tạo','Trạng thái','Ngày xác nhận'];
    if (doc.fromReceiptId) labels.push('Từ phiếu nhập');
    if (!receipt && doc.reason) labels.push('Lý do xuất');
    const meta = '<dl class="dv-stock-meta">'+labels.map(label=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(fields[label] || '—')+'</dd></div>').join('')+'</dl>'+
      '<div class="dv-stock-totals"><p class="dv-stock-total"><span>'+(receipt?'Tổng thực nhận':'Tổng số xuất')+':</span><strong>'+units(summary.qty)+'</strong></p>'+
      '<p class="dv-stock-total"><span>'+(receipt?'Tổng giá trị theo giá bán':'Tổng giá trị')+':</span><strong>'+currency(summary.retailTotal)+'</strong></p></div>';
    const cols = [...baseColumns,
      col(receipt?'Thực nhận':'Số lượng xuất',row=>units(summary.qty == null ? null : row.qty),'dv-r'),
      col('ĐVT',row=>esc(row.unit)),
      col('Giá bán niêm yết',row=>currency(row.price),'dv-r'),
      ...(!receipt ? [col('Thành tiền',row=>currency(row.value),'dv-r')] : []),
      col('Ghi chú từng món',row=>esc(receipt ? row.note : row.note || '—'),'dv-note'),
    ];
    const totals = [[units(summary.qty),'dv-r'],['',''],['',''],...(!receipt ? [[currency(summary.retailTotal),'dv-r']] : []),['','']];
    return detailHtml(doc,summary.title,meta,
      detailTable(receipt?'Hàng nhập':'Hàng xuất',summary.rows,cols,totals,ctx.highlightCode,false),ctx);
  }

  function exchangeHtml(doc, ctx = {}) {
    const oldRows = detailRows(doc.returnedItems,ctx), newRows = detailRows(doc.items,ctx);
    const original = doc.exchangeOf && ctx.linkOriginal
      ? '<button type="button" class="dv-link" data-dv-original="'+esc(doc.exchangeOf)+'">'+esc(doc.exchangeOf)+'</button>'
      : esc(doc.exchangeOf || '—');
    const left = [['Hóa đơn gốc',original],['Khách hàng',esc(doc.customerName || 'Khách lẻ')],
      ['Lý do đổi',esc(doc.reason || '—')]];
    const delta = doc.extraPaid ?? doc.total ?? 0;
    const actor = (ctx.staff || []).find(row=>row.code === doc.employeeId);
    const performedBy = person(doc.employeeId,doc.employeeName,ctx.staff) + (actor?.role === 'manager' ? ' · Quản lý' : '');
    const middle = [['Người thực hiện',esc(performedBy)],
      ['Ngày đổi',esc(dateTime(doc.when))],['Thanh toán',esc(delta > 0 ? doc.method || '—' : 'Không thu thêm')]];
    const metrics = [['Giá trị hàng nhận lại','<strong>'+currency(doc.credit ?? sumRows(oldRows,'value'))+'</strong>'],
      ['Giá trị hàng giao','<strong>'+currency(doc.replacementTotal ?? doc.gross ?? sumRows(newRows,'value'))+'</strong>'],
      ['Tiền bù đã thu','<strong>'+currency(delta)+'</strong>']];
    const cols = [...baseColumns,
      col('Số lượng',row=>units(row.qty),'dv-r'),
      col('ĐVT',row=>esc(row.unit)),
      col('Giá trị dòng',row=>currency(row.value),'dv-r'),
    ];
    const table = (title,rows) => detailTable(title,rows,cols,
      [[units(sumRows(rows,'qty')),'dv-r'],['',''],[currency(sumRows(rows,'value')),'dv-r']],ctx.highlightCode);
    const column = (rows, className = '') => '<dl'+(className ? ' class="'+className+'"' : '')+'>'+
      rows.map(([label,value]) => '<div><dt>'+esc(label)+'</dt><dd>'+value+'</dd></div>').join('')+'</dl>';
    const meta = '<div class="dv-meta">'+column(left)+column(middle)+column(metrics,'dv-metric')+'</div>';
    return detailHtml(doc,'Hóa đơn đổi trả',meta,
      table('Hàng đem đổi',oldRows)+table('Hàng giao thay thế',newRows),ctx);
  }

  document.addEventListener('click', event => {
    const source = event.target.closest('.dv-document [data-dv-original]');
    if (source) window.AtinoManager?.showDocument(source.dataset.dvOriginal);
  });

  function stockPairs(doc, ctx = {}) {
    return stockSummary(doc,ctx).pairs.filter(([label])=>label!=='Người tạo' && label!=='Ngày tạo');
  }

  // ---------- Hóa đơn bán hàng ----------

  // Vẽ QR thành SVG từ ma trận của AtinoLabels / createLabelQr; trả '' nếu chưa có thư viện.
  function qrSvg(text) {
    if (typeof window.createLabelQr !== 'function') return '';
    let matrix;
    try { matrix = window.createLabelQr(text); } catch { return ''; }
    if (!Array.isArray(matrix)) return '';
    const quiet = 2, size = matrix.length + quiet * 2;
    let cells = '';
    matrix.forEach((row, y) => row.forEach((on, x) => { if (on) cells += `<rect x="${x + quiet}" y="${y + quiet}" width="1" height="1"/>`; }));
    return `<svg viewBox="0 0 ${size} ${size}" width="150" height="150" role="img" aria-label="Mã QR hóa đơn" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><g fill="#000">${cells}</g></svg>`;
  }

  const POLICY = [
    'Chính sách đổi hàng được áp dụng trong thời gian 30 ngày kể từ ngày mua hàng.',
    'Quý khách vui lòng mang theo hóa đơn bán lẻ.',
    'Sản phẩm phải còn nguyên tem nhãn mác.',
    'Sản phẩm còn mới như ban đầu (chưa giặt, chưa qua sử dụng, chưa qua sửa chữa, không bị rách hoặc hư hại).',
    'Vì lý do sức khỏe, đồ lót, phụ kiện, mũ, túi xách và quà tặng không được đổi hàng.',
    'Quý khách được đổi hàng tại tất cả các cửa hàng trên toàn hệ thống.',
    'Sản phẩm sau khi đổi sẽ áp dụng giá bán tại thời điểm đổi hàng.',
    'Hóa đơn sau khi đổi phải có giá trị bằng hoặc cao hơn tổng giá trị sản phẩm trước khi đổi.'
  ];

  const RECEIPT_STYLE = `<style>
    .dv-receipt{box-sizing:border-box;width:302px;max-width:100%;margin:0 auto;padding:8px;font:13px/1.45 Arial,sans-serif;color:#000;background:#fff}
    .dv-receipt h1{margin:0;text-align:center;font:700 26px Georgia,serif;letter-spacing:2px}
    .dv-receipt h2{margin:10px 0 0;text-align:center;font-size:15px}
    .dv-receipt p{margin:2px 0}.dv-receipt .c{text-align:center}.dv-receipt .small{font-size:11px}
    .dv-receipt hr{border:0;border-top:1px dashed #000;margin:6px 0}
    .dv-receipt table{width:100%;border-collapse:collapse;font-size:12px}
    .dv-receipt th{text-align:left;font-weight:700;padding:3px 2px}.dv-receipt td{padding:3px 2px;vertical-align:top}
    .dv-receipt .dv-thermal-items{table-layout:fixed;font-size:10.5px;line-height:1.3}
    .dv-receipt .dv-thermal-items :is(th,td){overflow-wrap:anywhere;white-space:normal}
    .dv-thermal-items th:nth-child(1){width:30%}
    .dv-thermal-items th:nth-child(2){width:16%}
    .dv-thermal-items th:nth-child(3){width:12%}
    .dv-thermal-items th:nth-child(4){width:8%}
    .dv-thermal-items th:nth-child(5){width:15%}
    .dv-thermal-items th:nth-child(6){width:19%}
    .dv-thermal-items abbr{text-decoration:none}
    .dv-receipt .r{text-align:right}.dv-receipt .sum{display:flex;justify-content:space-between;gap:8px}
    .dv-receipt .big{font-size:16px;font-weight:700}.dv-receipt svg{display:block;margin:6px auto}
    .dv-receipt ul{margin:2px 0 0;padding-left:14px;font-size:11px}
    .dv-receipt.dv-sale-detail{width:100%;padding:16px;font-size:.9rem}
    .dv-sale-detail .dv-buyer{display:flex;flex-wrap:wrap;gap:0 1.5rem}
    .dv-receipt:not(.dv-sale-detail) .dv-buyer{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:8px}
    .dv-receipt:not(.dv-sale-detail) .dv-buyer strong{display:block;overflow-wrap:anywhere}
    .dv-sale-detail .dv-wrap{overflow-x:auto;border:1px solid #d6e2ee;border-radius:6px}
    .dv-sale-detail .dv-wrap table{min-width:560px;font-size:.875rem}
    .dv-sale-detail .dv-wrap :is(th,td){padding:.45rem .55rem}
    .dv-sale-detail .dv-wrap th{background:#edf3f8;color:#274562}
    .dv-sale-detail .dv-wrap td{border-top:1px solid #dde7f0}
    #manager-app .op-receipt-paper:has(>.dv-sale-detail),
    #employee-app .ae-dialog .ae-receipt-paper:has(>.dv-sale-detail),
    .sale-receipt-preview:has(>.dv-sale-detail){max-width:none}
    #employee-app .ae-dialog:has(.dv-sale-detail){width:min(96vw,62rem)}
  </style>`;

  // Dựng bản in hoặc bản xem chi tiết hóa đơn bán hàng.
  function saleReceiptHtml(doc, ctx = {}) {
    const items = doc.items || [];
    const customer = (ctx.customers || []).find(row => row.id === doc.customerId);
    const customerName = doc.customerName || customer?.name || 'Khách lẻ';
    const customerPhone = doc.customerPhone || customer?.phone || '';
    const employee = window.AtinoERP.documentPeople(doc,ctx.staff)[0][1];
    const gross = items.reduce((sum, item) => sum + num(item.qty) * num(item.unitPrice), 0);
    const paid = doc.total != null ? num(doc.total) : items.reduce((sum, item) => sum + num(item.paidTotal ?? item.qty * item.unitPrice), 0);
    const adjustment = num(doc.cashAdjustment);
    const subtotal = paid - adjustment;
    const discount = Math.max(0, gross - subtotal);
    const method = doc.method || (/chuyển khoản/i.test(doc.note || '') ? 'Chuyển khoản' : 'Tiền mặt');
    const methodLabel = method === 'Chuyển khoản' ? 'chuyển khoản' : 'tiền mặt';
    const variantCells = item => {
      const color = item.color || item.labelInfo?.color || productOf(item.code,ctx)?.labelInfo?.color;
      const size = item.size === 'Chưa phân size' && !ctx.detail ? '—' : item.size;
      return '<td>'+esc(color || '—')+'</td><td>'+esc(size || '—')+'</td>';
    };
    const rows = items.map(item => {
      const line = num(item.paidTotal ?? item.qty * item.unitPrice);
      const off = Math.max(0, num(item.qty) * num(item.unitPrice) - line);
      return `<tr><td>${esc(item.name || item.code)}<br>${money(item.unitPrice)}</td>${variantCells(item)}<td class="r">${number.format(num(item.qty))}</td><td class="r">${off ? money(off) : ''}</td><td class="r">${money(line)}</td></tr>`;
    }).join('');
    const voided = doc.paymentStatus === 'voided';
    const qr = voided ? '' : qrSvg([STORE.branchCode, doc.id, paid].join('|'));
    const removed = (doc.removedItems || []).map(item => {
      const reason = ctx.showRemovalReasons && item.reason ? `<br><small>Lý do: ${esc(item.reason)}</small>` : '';
      return `<tr style="color:#a32130"><td><del>${esc(item.name || item.code)}</del>${reason}</td>${variantCells(item)}<td class="r">${number.format(num(item.qty))}</td><td></td><td class="r">Đã xóa</td></tr>`;
    }).join('');
    const itemTable = `<table class="${ctx.detail ? 'dv-table' : 'dv-thermal-items'}"><thead><tr><th scope="col">Sản phẩm</th><th scope="col">Màu</th><th scope="col">Kích cỡ</th><th scope="col" class="r">${ctx.detail ? 'Số lượng' : '<abbr title="Số lượng">SL</abbr>'}</th><th scope="col" class="r">Chiết khấu</th><th scope="col" class="r">Thành tiền</th></tr></thead><tbody>${rows}${removed}</tbody></table>`;
    return `${RECEIPT_STYLE}<div class="dv-receipt${ctx.detail ? ' dv-sale-detail' : ''}">
      <h1>${esc(STORE.name)}</h1>
      <p>Cửa hàng: ${esc(STORE.address)}, ${esc(STORE.branchCode)}</p>
      <p>Hotline: <strong>${esc(STORE.hotline)}</strong></p>
      <p>Thời gian mua hàng: <strong>${esc(dateTime(doc.when, true))}</strong></p>
      <h2>${voided ? 'HÓA ĐƠN ĐÃ HỦY' : 'HOÁ ĐƠN BÁN HÀNG'}</h2><p class="c">ID: <strong>${esc(doc.id)}</strong></p>
      <div class="dv-buyer"><p>Khách hàng: <strong>${esc(customerName)}</strong></p>
      <p>Số điện thoại: <strong>${esc(customerPhone || '—')}</strong></p></div>
      <p><em>Nhân viên: ${esc(employee)}</em></p>
      <hr>${ctx.detail ? '<div class="dv-wrap" tabindex="0" role="region" aria-label="Mặt hàng hóa đơn bán">'+itemTable+'</div>' : itemTable}<hr>
      <p class="sum"><strong>Tổng SL sản phẩm</strong><strong>${number.format(items.reduce((sum, item) => sum + num(item.qty), 0))}</strong></p>
      <p class="sum"><span>Chiết khấu:</span><span>${discount ? money(discount) : ''}</span></p>
      ${adjustment ? `<p class="sum"><span>Tiền hàng sau giảm:</span><span>${money(subtotal)}</span></p>
      <p class="sum"><span>Làm tròn tiền mặt:</span><span>${adjustment > 0 ? '+' : ''}${money(adjustment)}</span></p>` : ''}
      <p class="sum big"><span>Tổng thanh toán:</span><span>${money(paid)}</span></p>
      ${voided ? '' : `<p class="sum"><strong>Đã thanh toán:</strong><span class="small">(+ ${methodLabel}: ${money(paid)})</span></p>`}
      ${doc.cashReceived != null ? `<p class="sum small"><span>Tiền khách đưa: ${money(doc.cashReceived)}</span><span>Tiền trả lại: ${money(Math.max(0, num(doc.cashReceived) - paid))}</span></p>` : ''}
      ${qr ? `<p class="c">Mã QR tham chiếu nội bộ</p>${qr}` : ''}
      <p class="c"><em>Cảm ơn Quý khách đã tin tưởng và lựa chọn sản phẩm <strong>${esc(STORE.name)}</strong>!</em></p>
      <p class="small">Để đảm bảo quyền lợi đổi hàng cũng như số tiền thanh toán, Quý khách vui lòng kiểm tra kỹ thông tin trên hóa đơn gồm: thời gian mua hàng, thông tin sản phẩm, số lượng sản phẩm, tổng tiền và thông tin cá nhân.</p>
      <p class="small">Nếu thông tin trên hóa đơn cần điều chỉnh, Quý khách vui lòng liên hệ hotline ${esc(STORE.complaintHotline)}.</p>
      <hr><p><strong><u>CHÍNH SÁCH 30 NGÀY ĐỔI HÀNG:</u></strong></p>
      <ul>${POLICY.map(line => `<li>${esc(line)}</li>`).join('')}</ul></div>`;
  }

  // Mở cửa sổ in hóa đơn bán hàng. Trả về false nếu trình duyệt chặn cửa sổ.
  function printSale(doc, ctx = {}, popup = window.open('', '_blank', 'width=420,height=800')) {
    if (!popup) return false;
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="vi"><head><meta charset="UTF-8"><title>${esc(ctx.printTitle || doc.id + ' · ATINO')}</title><style>body{margin:0;background:#fff}@media print{body{margin:0}}</style></head><body>${saleReceiptHtml(doc, ctx)}<style>.dv-receipt h1,.dv-receipt h2{color:#203657}.dv-receipt th{background:#233655;color:white;padding:6px 3px}.dv-receipt tr:nth-child(even),.dv-receipt .big{background:#edf3fc}.dv-receipt td{border-bottom:1px solid #d4deed}.dv-receipt .big{padding:6px 3px}@media print{thead{display:table-header-group}tr{break-inside:avoid}}</style></body></html>`);
    popup.document.close();
    popup.focus();
    popup.print();
    return true;
  }

  function printExchange(doc, ctx, popup) {
    if (!popup || popup.closed) return false;
    const title = esc(ctx.printTitle || doc.id + ' · ATINO');
    popup.document.open();
    popup.document.write('<!doctype html><html lang="vi"><head><meta charset="UTF-8"><title>' + title +
      '</title><style>body{margin:12px}@media print{thead{display:table-header-group}tr{break-inside:avoid}.dv-table-scroll{overflow:visible}}</style></head><body>' +
      exchangeHtml(doc, ctx) + '</body></html>');
    popup.document.close();
    popup.focus();
    popup.print();
    return true;
  }

  window.AtinoDocuments = Object.freeze({STORE, stockSummary, stockHtml, exchangeHtml, stockPairs, saleReceiptHtml, paymentTableHtml, printSale, printExchange, dateTime, person});
})();
