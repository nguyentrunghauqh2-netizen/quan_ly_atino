(() => {
  'use strict';
  const ERP = window.AtinoERP;
  const M = window.AtinoManager;
  const e = M.esc;
  const format = new Intl.NumberFormat('vi-VN');
  function stock(host, data) {
    const products = new Map(data.products.map(row => [row.code,row]));
    host.innerHTML = '<div class="ae-history-toolbar"><label class="ae-query">Tìm tồn kho<input type="search" placeholder="Tên, mã, màu hoặc kích cỡ"></label></div>' +
      '<div class="ae-table-wrap"><table class="ae-table"><thead><tr><th>Sản phẩm</th><th>Màu</th><th>Kích cỡ</th><th class="ae-numeric">Tồn chi nhánh</th></tr></thead>' +
      '<tbody></tbody></table></div>';
    const input = host.querySelector('input');
    const body = host.querySelector('tbody');
    function draw() {
      body.innerHTML = data.balances.filter(row => {
        const product = products.get(row.code);
        return product && window.AtinoSearch.match([row.code,product.modelCode,product.legacyModelCode,product.name,product.labelInfo?.color,row.size],input.value);
      }).map(row => {
        const product = products.get(row.code);
        return '<tr><td>' + e(product.name) + '<br><small>' + e(product.modelCode || row.code) + '</small></td><td>' +
          e(product.labelInfo?.color || '—') + '</td><td>' + e(row.size) + '</td><td class="ae-numeric">' + format.format(row.total) + '</td></tr>';
      }).join('') || '<tr><td colspan="4">Chưa có biến thể phù hợp.</td></tr>';
    }
    input.addEventListener('input',draw);
    draw();
  }

  function exchange(host, data) {
    host.innerHTML = '<form class="ae-task-form ae-lookup"><label>Mã hóa đơn gốc<input class="field" name="invoiceId" maxlength="40" required></label>' +
      '<button type="submit" class="ae-btn">Tra hóa đơn</button><p role="alert" data-lookup-error hidden></p></form><section data-exchange-card></section>';
    const lookup = host.querySelector('form');
    const card = host.querySelector('[data-exchange-card]');
    lookup.onsubmit = async event => {
      event.preventDefault();
      const error = lookup.querySelector('[data-lookup-error]');
      const button = lookup.querySelector('button');
      button.disabled = true;
      error.hidden = true;
      card.replaceChildren();
      try {
        renderExchange(card,await ERP.exchangeInvoice(lookup.elements.invoiceId.value),data);
      } catch (failure) {
        error.textContent = failure.message;
        error.hidden = false;
      } finally { button.disabled = false; }
    };
  }

  function renderExchange(card, invoice, data) {
    const available = invoice.items.filter(item => item.available > 0);
    if (!available.length) {card.textContent='Hóa đơn không còn sản phẩm để đổi.';return;}
    card.innerHTML = '<form class="ae-task-form"><h2>Hóa đơn ' + e(invoice.id) + '</h2>' +
      '<button type="button" class="ae-btn secondary" data-view-original>Xem hóa đơn gốc</button>' +
      '<fieldset class="ae-task-group"><legend>Hàng khách đem đổi</legend><div class="ae-return-items">' +
      available.map((item,index) => '<label><span><strong>' + e(item.name) + '</strong><small>' + e(item.code + ' · ' + item.size) +
        ' · Đơn giá thực trả ' + e(ERP.money(item.paidTotal / item.qty)) + ' · Đổi tối đa ' + item.available + '</small></span><input class="field" data-return="' + index + '" type="number" min="0" max="' + item.available + '" step="1" value="0"></label>').join('') +
      '</div></fieldset><fieldset class="ae-task-group"><legend>Hàng giao thay thế</legend><div data-replacements></div>' +
      '<div class="ae-task-actions"><button type="button" class="ae-btn secondary" data-add>Thêm hàng giao</button>' +
      '<button type="button" class="ae-btn secondary" data-scan-replacement>Quét mã</button></div></fieldset>' +
      '<div class="ae-exchange-fields"><label>Lý do đổi<select name="reason" class="field">' + ERP.exchangeReasons.map(reason => '<option>' + e(reason) + '</option>').join('') +
      '<option value="other">Khác</option></select></label><label data-other hidden>Ghi rõ lý do<input name="otherReason" class="field" maxlength="300"></label>' +
      M.shiftField(ERP.today(),data.shifts,data.user.code) +
      '<label>Phương thức thu nếu có tiền bù<select name="method" class="field"><option>Tiền mặt</option><option>Chuyển khoản</option></select></label>' +
      '</div>' +
      '<p role="alert" data-exchange-error hidden></p><div class="ae-task-actions"><div data-exchange-payment hidden aria-live="polite"></div>' +
      '<button class="ae-btn" type="submit">Tính tiền bù</button></div></form>';
    const form = card.querySelector('form');
    form.querySelector('[data-view-original]').onclick = () => {
      const original = state.movements.find(doc=>doc.type==='sale' && doc.id===invoice.id);
      const documents = window.AtinoDocuments;
      const preview = original
        ? documents.saleReceiptHtml(original,{staff:state.staff,products:state.products,detail:true})
        : documents.paymentTableHtml(invoice.items,{products:state.products});
      const dialog = document.createElement('dialog');
      dialog.className='ae-dialog';
      dialog.setAttribute('aria-label','Hóa đơn gốc '+invoice.id);
      dialog.innerHTML='<header><h2>Hóa đơn gốc '+e(invoice.id)+'</h2></header><div class="ae-dialog-body">'+
        preview+
        '</div><footer><button type="button" class="ae-btn secondary">Đóng</button></footer>';
      document.querySelector('#employee-app').append(dialog);
      dialog.querySelector('button').onclick=()=>dialog.close();
      dialog.addEventListener('close',()=>dialog.remove(),{once:true});
      dialog.showModal();
    };
    const targets = form.querySelector('[data-replacements]');
    const submit = form.querySelector('[type=submit]');
    const payment = form.querySelector('[data-exchange-payment]');
    let review;
    const id = crypto.randomUUID();
    function invalidate(event) {
      if (event && payment.contains(event.target)) return;
      review = undefined;
      payment.hidden = true;
      payment.replaceChildren();
      submit.textContent='Tính tiền bù';
    }
    const groups = window.AtinoProductGroups;
    const models = groups.groups(data.products,false);
    function readReplacement(row) {
      const product = row.querySelector('[data-product]').value;
      const size = row.querySelector('[data-size]').value;
      const color = row.querySelector('[data-color]').value;
      const qty = row.querySelector('[data-qty]').valueAsNumber;
      return {code:groups.resolve(data.products,product,size,color),size,qty};
    }
    function addLine() {
      const row = document.createElement('div');
      row.className='ae-task-line';
      row.innerHTML='<label>Mẫu và màu<select class="field" data-product required><option value="">Chọn sản phẩm</option>' +
        models.map(product => '<option value="' + e(product.code) + '">' +
          e(product.name) + '</option>').join('') +
        '</select><span class="ae-color-choice" hidden>Màu<select class="field" data-color aria-label="Màu sắc"></select></span></label><label>Size<select class="field" data-size required></select></label>' +
        '<label>Số lượng<input class="field" data-qty type="number" required min="1" max="100000" step="1" value="1"></label>' +
        '<button type="button" class="ae-btn secondary" data-remove>Xóa dòng</button>';
      const colorSelect=row.querySelector('[data-color]');
      function fillSizes(){const code=row.querySelector('[data-product]').value;row.querySelector('[data-size]').replaceChildren(...window.AtinoProductGroups.sizes(data.products,code,colorSelect.value).map(size=>new Option(size)));}
      row.querySelector('[data-product]').onchange = event => {
        const colors=window.AtinoProductGroups.colors(data.products,event.target.value);
        colorSelect.replaceChildren(...colors.map(color=>new Option(color)));
        colorSelect.parentElement.hidden=!event.target.value;
        fillSizes();
      };
      colorSelect.onchange=fillSizes;
      row.querySelector('[data-remove]').onclick = () => {if (targets.children.length > 1) {row.remove();invalidate();}};
      targets.append(row);
      invalidate();
      return row;
    }
    form.querySelector('[data-add]').onclick=addLine;
    form.querySelector('[data-scan-replacement]').onclick = event => {
      if (submit.disabled) return;
      const scanner = window.AtinoSalesQR;
      scanner.open(event.currentTarget, text => {
        const variant = scanner.findVariant(data.products, text);
        const rows = [...targets.children];
        const next = scanner.addToSale(variant, rows.map(readReplacement), (code,size) =>
          data.balances.find(row => row.code === code && row.size === size)?.total ?? 0);
        let row = rows.find(row => {
          const item = readReplacement(row);
          return item.code === next.code && item.size === next.size;
        });
        if (!row) {
          row = rows.find(row => !row.querySelector('[data-product]').value) || addLine();
          const model = row.querySelector('[data-product]');
          const color = row.querySelector('[data-color]');
          model.value = models.find(product => groups.model(product) === groups.model(variant.product)).code;
          model.onchange({target:model});
          color.value = variant.product.labelInfo?.color || '';
          color.onchange();
          row.querySelector('[data-size]').value = next.size;
        }
        row.querySelector('[data-qty]').value = next.qty;
        invalidate();
        return variant.product.name + ' · ' + (variant.product.labelInfo?.color || '—') + ' · ' + next.size + ' × ' + next.qty;
      });
    };
    form.addEventListener('input',invalidate);
    form.addEventListener('change',event=>{
      if (event.target===form.elements.reason) {
        const other = form.elements.reason.value === 'other';
        form.querySelector('[data-other]').hidden=!other;
        form.elements.otherReason.required=other;
      }
    });
    addLine();
    form.onsubmit=async event=>{
      event.preventDefault();
      const error = form.querySelector('[data-exchange-error]');
      error.hidden=true;
      submit.disabled=true;
      try {
        const draft={invoiceId:invoice.id,condition:'resellable',
          items:[...form.querySelectorAll('[data-return]')].filter(input=>input.valueAsNumber>0).map(input=>{
            const item=available[Number(input.dataset.return)];return {code:item.code,size:item.size,qty:input.valueAsNumber};
          }),replacements:[...targets.children].map(readReplacement),
          reason:form.elements.reason.value,otherReason:form.elements.otherReason.value,
          shiftSlot:form.elements.shiftSlot?.value || '',method:form.elements.method.value};
        if (!review) {
          review = await ERP.quoteExchange(draft);
          payment.innerHTML='<p><strong>Tiền bù ' + e(ERP.money(review.extraPaid)) + '</strong></p>' +
            (review.extraPaid===0 ? '' : draft.method==='Tiền mặt' ?
              '<label>Khách đưa<input class="field" name="cashReceived" type="number" required min="' + review.extraPaid + '" value="' + review.extraPaid + '"></label>' :
              '<label class="ae-task-check"><input name="transferConfirmed" type="checkbox" required> Đã nhận đủ chuyển khoản</label>');
          payment.hidden = false;
          submit.textContent='Xác nhận đổi hàng';
          return;
        }
        const result=await ERP.saveExchange({...draft,requestId:id,expectedExtraPaid:review.extraPaid,
          cashReceived:form.elements.cashReceived?.value,transferConfirmed:form.elements.transferConfirmed?.checked});
        card.innerHTML='<p role="status">Đã lưu phiếu ' + e(result.id) + ' · Tiền bù ' + e(ERP.money(result.extraPaid)) + '</p>';
        await refreshStore();
      } catch (failure) {
        error.textContent=failure.message;
        error.hidden=false;
      } finally {submit.disabled=false;}
    };
  }

  window.AtinoEmployeeTasks = {async render(host,route) {
    const code = currentUser?.code;
    const stamp = crypto.randomUUID();
    host.dataset.loadStamp = stamp;
    host.textContent='Đang tải…';
    try {
      const data = await ERP.checkoutData();
      if (host.hidden || code!==currentUser?.code || host.dataset.loadStamp!==stamp) return;
      if (route === 'stock') stock(host,{...data,products:state.products});
      else exchange(host,data);
    } catch (error) {if (host.dataset.loadStamp===stamp) host.textContent=error.message;}
  }};
})();
