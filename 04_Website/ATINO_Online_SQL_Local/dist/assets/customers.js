(() => {
  'use strict';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let customers = [];

  function buyerInputs(name, phone) {
    return '<label>Tên khách<input class="field" name="buyerName" maxlength="120" autocomplete="off" value="'+escape(name)+'"></label>' +
      '<label>Số điện thoại<input class="field" name="buyerPhone" type="tel" inputmode="tel" maxlength="30" autocomplete="off" value="'+escape(phone)+'"></label>';
  }

  function fields(doc = {}) {
    const id = doc.customerId || '';
    const name = doc.customerName === 'Khách lẻ' ? '' : doc.customerName || '';

    const selected = customers?.find(customer => String(customer.id) === String(id));
    const adding = !id && Boolean(name || doc.customerPhone);
    return '<div class="am-field atino-customer-fields" data-customer-picker>' +
      '<label>Khách hàng<input class="field" type="search" data-buyer-search autocomplete="off" maxlength="120" ' +
      'placeholder="Gõ tên, số điện thoại hoặc mã khách" value="'+escape(selected ? [selected.name, selected.phone].filter(Boolean).join(' · ') : name || doc.customerPhone)+'" required></label>' +
      '<input type="hidden" name="customerId" value="'+escape(adding ? 'other' : id)+'">' +
      '<div class="atino-buyer-results" data-buyer-results role="group" aria-label="Khách hàng phù hợp" hidden></div>' +
      '<div data-customer-manual'+(adding?'':' hidden')+'>'+buyerInputs(name, doc.customerPhone)+'</div></div>';
  }

  function bind(root) {
    const picker = root.querySelector('[data-customer-picker]');
    if (!picker) return;
    const query = picker.querySelector('[data-buyer-search]');
    const id = picker.querySelector('[name=customerId]');
    const manual = picker.querySelector('[data-customer-manual]');
    const results = picker.querySelector('[data-buyer-results]');
    let matches = [];

    function syncSelection() {
      const adding = id.value === 'other';
      query.required = !adding;
      query.setCustomValidity(!id.value && query.value.trim()
        ? 'Chọn một khách hàng hoặc bấm Tạo khách hàng mới.' : '');
      manual.hidden = !adding;
      for (const input of manual.querySelectorAll('input')) {
        input.disabled = !adding;
        input.required = adding;
      }
    }

    function renderMatches() {
      const term = query.value.trim();
      if (id.value || !customers) {
        results.hidden = true;
        return;
      }
      matches = term ? customers.filter(c => window.AtinoSearch.match([c.code,c.name,c.phone],term)) : customers;
      results.hidden = !term && matches.length === 0;
      if (results.hidden) return;
      results.innerHTML = matches.length ? matches.map((c,index) =>
        '<button type="button" data-buyer-choice="'+index+'"><strong>'+escape(c.name)+'</strong>' +
        '<small>'+escape([c.code,c.phone].filter(Boolean).join(' · '))+'</small></button>'
      ).join('') : '<button type="button" data-buyer-create>+ Tạo khách hàng mới</button>';
    }

    query.addEventListener('input', () => {
      id.value = '';
      syncSelection();
      renderMatches();
    });
    query.addEventListener('focus', renderMatches);
    query.addEventListener('click', () => { if (results.hidden) renderMatches(); });
    query.addEventListener('keydown', event => {
      if (results.hidden) return;
      const first = results.querySelector('button');
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        results.hidden = true;
      } else if (first && (event.key === 'ArrowDown' || event.key === 'Enter')) {
        event.preventDefault();
        if (event.key === 'Enter' && matches.length <= 1) first.click();
        else first.focus();
      }
    });
    picker.addEventListener('focusout', event => {
      if (event.relatedTarget && !picker.contains(event.relatedTarget)) results.hidden = true;
    });
    results.addEventListener('click', event => {
      const choice = event.target.closest('[data-buyer-choice]');
      if (choice) {
        const person = matches[Number(choice.dataset.buyerChoice)];
        if (!person) return;
        id.value = String(person.id);
        query.value = [person.name, person.phone].filter(Boolean).join(' · ');
        syncSelection();
        results.hidden = true;
        if (event.detail === 0) query.focus();
        return;
      }
      if (!event.target.closest('[data-buyer-create]')) return;
      const term = query.value.trim();
      const phone = /^[+0-9\s().-]+$/.test(term);
      const nameInput = manual.querySelector('[name=buyerName]');
      const phoneInput = manual.querySelector('[name=buyerPhone]');
      id.value = 'other';
      nameInput.value = phone ? '' : term;
      phoneInput.value = phone ? term : '';
      syncSelection();
      results.hidden = true;
      (phone ? nameInput : phoneInput).focus();
    });
    syncSelection();
    return () => {
      if (document.activeElement === query || !results.hidden) renderMatches();
    };
  }

  function read(root) {
    const selected = root.querySelector('[name=customerId]')?.value || '';
    if (selected === 'other') return {
      customerId:'', buyerName:root.querySelector('[name=buyerName]').value.trim(),
      buyerPhone:root.querySelector('[name=buyerPhone]').value.trim()
    };
    return {customerId:selected,buyerName:'',buyerPhone:''};
  }

  function setCustomers(list) { customers = Array.isArray(list) ? list : null; }

  function showList() {
    const M = window.AtinoManager;
    const people = M.data.customers || [];
    const returning = people.filter(c=>c.purchases >= 2).length;
    M.dialog({title:'Khách hàng',wide:true,submitLabel:null,
      body:'<p>'+people.length+' khách hàng · '+returning+' khách đã mua từ 2 lần</p>'+
        '<label class="am-field">Tìm khách hàng<input class="field" data-customer-search placeholder="Mã, tên hoặc số điện thoại"></label>'+
        '<div style="overflow:auto"><table class="am-table"><thead><tr><th>Mã</th><th>Khách hàng</th><th>Số điện thoại</th>'+
        '<th>Số lần mua</th><th>Lần mua gần nhất</th><th>Tổng thanh toán</th></tr></thead><tbody data-customer-results></tbody></table></div>',
      onOpen(form) {
        function render() {
          const term = form.querySelector('[data-customer-search]').value.trim().toLocaleLowerCase('vi');
          const found = people.filter(c=>[c.code,c.name,c.phone].join(' ').toLocaleLowerCase('vi').includes(term));
          form.querySelector('[data-customer-results]').innerHTML = found.map(c=>'<tr><td>'+escape(c.code||'—')+'</td><td>'+escape(c.name)+
            (c.purchases>=2?'<small>Khách quay lại</small>':'')+'</td><td>'+escape(c.phone)+'</td><td>'+c.purchases+
            '</td><td>'+escape(c.lastpurchase ? new Date(c.lastpurchase).toLocaleDateString('vi-VN') : '—')+
            '</td><td>'+M.money(c.spent)+'</td></tr>').join('') ||
            '<tr><td colspan="6">Chưa có khách hàng phù hợp.</td></tr>';
        }
        form.querySelector('[data-customer-search]').addEventListener('input',render);
        render();
      }
    });
  }
  window.AtinoCustomers = {fields,bind,read,setCustomers,showList};
})();
