(() => {
  'use strict';
  const manager = window.AtinoManager;
  const escape = manager.esc;
  const time = new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Ho_Chi_Minh',
  });
  const dateInput = name => manager.dateInput(`<input class="field" name="${name}" type="date">`, '');
  const payments = {TIEN_MAT: 'Tiền mặt', CHUYEN_KHOAN: 'Chuyển khoản'};
  const hasComparison = new Set(['invoice_correct', 'invoice_void', 'invoice_customer']);
  const invoiceActions = new Set(['sale', ...hasComparison]);
  const money = value => value == null ? '—' : manager.money(value);
  const quantity = new Intl.NumberFormat('vi-VN');

  function invoiceReference(reference) {
    return reference ? `<button type="button" class="am-text-btn am-code am-activity-invoice"
      data-activity-invoice="${escape(reference)}" aria-haspopup="dialog"
      aria-label="${escape('Mở hóa đơn bán ' + reference)}">${escape(reference)}</button>` : '—';
  }

  function facts(fields) {
    return `<dl class="am-activity-facts">${fields.map(([label, value, changed, linkInvoice]) =>
      `<div${changed ? ' class="am-activity-changed"' : ''}><dt>${escape(label)}</dt>
        <dd>${linkInvoice ? invoiceReference(value) : escape(value == null || value === '' ? '—' : value)}</dd></div>`).join('')}</dl>`;
  }

  function lines(items, title = 'Mặt hàng', changes) {
    const rows = items.map(item => `<tr${changes?.has(item.code) ? ' class="am-activity-item-changed"' : ''}>
      <td><strong>${escape(item.name || item.code)}</strong>
        ${item.name ? `<small>${escape(item.code)}</small>` : ''}</td>
      <td>${escape(item.qty)}</td><td>${escape(money(item.unitPrice))}</td>
    </tr>`).join('');
    return `<h3>${title}</h3>${rows ? `<div class="am-table-wrap"><table class="am-table">
      <thead><tr><th scope="col">Sản phẩm</th><th scope="col">SL</th><th scope="col">Đơn giá</th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : '<p>Không có mặt hàng.</p>'}`;
  }

  function quantitiesByCode(items) {
    const quantities = new Map();
    for (const item of items) {
      quantities.set(item.code, (quantities.get(item.code) || 0) + Number(item.qty));
    }
    return quantities;
  }

  function invoiceItemChanges(before, after) {
    const previous = quantitiesByCode(before);
    const current = quantitiesByCode(after);
    const products = new Map([...before, ...after].map(item => [item.code, item]));
    const changes = new Map();
    for (const [code, item] of products) {
      const oldQty = previous.get(code) || 0;
      const newQty = current.get(code) || 0;
      if (oldQty === newQty) continue;
      const kind = oldQty === 0 ? 'added' : newQty === 0 ? 'removed' : 'quantity';
      changes.set(code, {item, oldQty, newQty, kind});
    }
    return changes;
  }

  function itemChangeSummary(changes, title = 'Thay đổi mặt hàng') {
    const labels = {added: 'Thêm', removed: 'Xóa', quantity: 'Đổi số lượng'};
    const rows = [...changes.values()].map(({item, oldQty, newQty, kind}) => `<li data-item-change="${kind}">
      <span class="am-activity-change-product"><strong>${escape(item.name || item.code)}</strong>
        ${item.name ? `<small>${escape(item.code)}</small>` : ''}</span>
      <span class="am-activity-change-tag">${labels[kind]}</span>
      <span class="am-activity-change-qty" aria-label="${escape(`Số lượng từ ${oldQty} đến ${newQty}`)}">
        ${quantity.format(oldQty)} → ${quantity.format(newQty)}
      </span>
    </li>`).join('');
    return `<section class="am-activity-item-summary"><h3>${title}</h3>
      ${rows ? `<ul>${rows}</ul>` : '<p>Danh sách mặt hàng và số lượng giữ nguyên.</p>'}
    </section>`;
  }

  function invoiceTotalChange(before, after, title = 'Tổng tiền cũ → mới') {
    const difference = Number.isFinite(before) && Number.isFinite(after) ? after - before : null;
    let label = 'Chưa đủ dữ liệu để tính chênh lệch';
    let direction = 'unknown';
    if (difference !== null) {
      direction = difference > 0 ? 'up' : difference < 0 ? 'down' : 'equal';
      label = difference === 0 ? 'Không đổi' : `${difference > 0 ? 'Tăng' : 'Giảm'} ${money(Math.abs(difference))}`;
    }
    return `<section class="am-activity-total">
      <div>
        <h3>${title}</h3>
        <p class="am-activity-total-amounts">
          <span>${escape(money(before))}</span><span aria-hidden="true">→</span><span>${escape(money(after))}</span>
        </p>
      </div>
      <p class="am-activity-total-difference" data-total-direction="${direction}">${escape(label)}</p>
    </section>`;
  }

  function invoiceSnapshot(title, snapshot, other, changes) {
    return `<section class="am-activity-snapshot"><h3>${title}</h3>${facts([
      ['Khách hàng', snapshot.customer, snapshot.customer !== other.customer],
      ['Thanh toán', payments[snapshot.method] || snapshot.method, snapshot.method !== other.method],
      ['Tiền khách đưa', money(snapshot.cash), snapshot.cash !== other.cash],
      ['Làm tròn tiền mặt', money(snapshot.rounding), snapshot.rounding !== other.rounding],
      ['Tổng thanh toán', money(snapshot.total), snapshot.total !== other.total],
    ])}${lines(snapshot.items, 'Mặt hàng', changes)}</section>`;
  }

  function detailContent(data, linkInvoice) {
    const {event, label, comparison, exchangeComparison, document: doc} = data;
    const header = facts([
      ['Thao tác', label],
      ['Người thực hiện', [event.employeeName, event.employeeCode].filter(Boolean).join(' · ')],
      ['Thời điểm', event.when == null ? null : `${manager.date(event.when)} · ${time.format(event.when)}`],
      ['Mã tham chiếu', event.reference, false, linkInvoice && invoiceActions.has(event.action)],
    ]);
    const reason = comparison?.reason || exchangeComparison?.reason || doc?.reason;
    const note = event.detail || reason;
    const explanation = note ? `<p class="am-activity-detail-note"><strong>${reason ? 'Lý do' : 'Chi tiết'}:</strong> <span>${escape(note)}</span></p>` : '';
    if (comparison) {
      const {before, after} = comparison;
      const changes = invoiceItemChanges(before.items, after.items);
      return header + explanation + itemChangeSummary(changes) + invoiceTotalChange(before.total, after.total) +
        `<div class="am-activity-comparison">
        ${invoiceSnapshot('Trước khi thay đổi', before, after, changes)}
        ${invoiceSnapshot('Sau khi thay đổi', after, before, changes)}
      </div><p class="am-muted">Tên sản phẩm hiển thị theo danh mục hiện tại.</p>`;
    }
    if (exchangeComparison) {
      const {before, after} = exchangeComparison;
      const returned = invoiceItemChanges(before.returned, after.returned);
      const replacements = invoiceItemChanges(before.items, after.items);
      const panel = (title, state) => `<section class="am-activity-snapshot">
        <h3>${title}</h3>${facts([['Tiền bù', money(state.total)],
          ['Phương thức thu', payments[state.method] || 'Không thu thêm']])}
        ${lines(state.returned, 'Hàng nhận lại', returned)}
        ${lines(state.items, 'Hàng thay thế', replacements)}</section>`;
      return header + explanation + itemChangeSummary(returned,'Thay đổi hàng nhận lại') +
        itemChangeSummary(replacements,'Thay đổi hàng thay thế') +
        invoiceTotalChange(before.total,after.total,'Tiền bù cũ → mới') +
        `<div class="am-activity-comparison">${panel('Trước điều chỉnh',before)}${panel('Sau điều chỉnh',after)}</div>`;
    }
    if (doc) {
      let related = '';
      if (event.action === 'sale') {
        related = '<h3>Hóa đơn hiện tại</h3>' + facts([
          ['Trạng thái', doc.state === 'HUY' ? 'Đã hủy' : 'Hoàn tất'],
          ['Khách hàng', doc.customer], ['Thanh toán', payments[doc.method] || doc.method],
          ['Tổng thanh toán', money(doc.total)],
        ]);
      } else if (doc.original) {
        related = facts([['Hóa đơn gốc', doc.original, false, linkInvoice]]) + lines(doc.returned, 'Hàng khách trả');
      }
      return header + explanation + related + lines(doc.items, doc.original ? 'Hàng giao thay thế' : 'Mặt hàng');
    }
    if (hasComparison.has(event.action)) {
      return header + explanation + '<p class="am-activity-detail-note">Lần thao tác này chưa có dữ liệu trước và sau để đối chiếu.</p>';
    }
    return header + explanation;
  }

  async function openSalesInvoice(button) {
    const invoice = button.dataset.activityInvoice;
    const dialog = button.closest('dialog');
    button.disabled = true;
    try {
      await manager.refresh();
      if (!manager.isManager || manager.route !== 'activity' || (dialog && !dialog.open)) return;
      dialog?.close();
      manager.go('sales');
      manager.showInvoice(invoice);
    } catch (error) {
      manager.toast(error.message);
    } finally {
      button.disabled = false;
    }
  }

  function openDetail(eventId, {linkInvoice = true} = {}) {
    manager.dialog({
      title: 'Chi tiết thao tác', wide: true, submitLabel: null,
      body: '<div class="am-activity-detail" data-activity-detail aria-live="polite">Đang tải chi tiết…</div>',
      async onOpen(form) {
        const section = form.querySelector('[data-activity-detail]');
        section.addEventListener('click', event => {
          const invoice = event.target.closest('[data-activity-invoice]');
          if (invoice) openSalesInvoice(invoice);
        });
        try {
          const data = await window.AtinoSql.api('activity/' + encodeURIComponent(eventId));
          if (section.isConnected) section.innerHTML = detailContent(data, linkInvoice);
        } catch (error) {
          if (section.isConnected) section.textContent = error.message;
        }
      },
    });
  }

  manager.showActivityDetail = openDetail;

  manager.register('activity', {
    title: 'Nhật kí thao tác',
    render() {
      return `<section class="am-panel am-activity">
        <form class="am-activity-filter" data-activity-filter>
          <label class="am-field am-activity-search">Nhân viên hoặc mã tham chiếu
            <input class="field" name="q" type="search" maxlength="120" autocomplete="off">
          </label>
          <label class="am-field">Thao tác
            <select class="field" name="action"><option value="">Tất cả thao tác</option></select>
          </label>
          <label class="am-field">Từ ngày${dateInput('from')}</label>
          <label class="am-field">Đến ngày${dateInput('to')}</label>
          <div class="am-actions am-activity-actions">
            <button class="am-btn secondary" type="reset">Xóa bộ lọc</button>
            <button class="am-btn" type="submit">Lọc nhật kí</button>
          </div>
        </form>
        <p class="am-activity-status" role="status" data-activity-status></p>
        <div class="am-activity-results" data-activity-results></div>
        <div class="am-actions am-activity-pages" data-activity-pages hidden>
          <button type="button" class="am-btn secondary" data-activity-prev>Trang trước</button>
          <span data-activity-page></span>
          <button type="button" class="am-btn secondary" data-activity-next>Trang sau</button>
        </div>
      </section>`;
    },
    bind(root) {
      const filter = root.querySelector('[data-activity-filter]');
      const status = root.querySelector('[data-activity-status]');
      const results = root.querySelector('[data-activity-results]');
      const pagination = root.querySelector('[data-activity-pages]');
      const previous = root.querySelector('[data-activity-prev]');
      const next = root.querySelector('[data-activity-next]');
      let filters = new URLSearchParams();
      let loading = false;
      let page = 1;

      async function load(requestedPage) {
        loading = true;
        status.textContent = 'Đang tải nhật kí…';
        pagination.hidden = true;
        results.replaceChildren();
        const args = new URLSearchParams(filters);
        args.set('page', requestedPage);
        try {
          const data = await window.AtinoSql.api('activity?' + args);
          if (!root.isConnected) return;
          const labels = Object.fromEntries(data.actions.map(action => [action.code, action.label]));
          if (filter.elements.action.options.length === 1) {
            filter.elements.action.append(...data.actions.map(action => new Option(action.label, action.code)));
          }
          page = data.page;
          status.textContent = '';
          if (!data.records.length) {
            results.innerHTML = manager.empty('Không có thao tác phù hợp');
          } else {
            results.innerHTML = `<div class="am-table-wrap"><table class="am-table am-activity-table" aria-label="Nhật kí thao tác">
              <colgroup><col class="am-activity-col-time"><col class="am-activity-col-person">
                <col class="am-activity-col-action"><col class="am-activity-col-reference"><col></colgroup>
              <thead><tr><th scope="col">Thời điểm</th><th scope="col">Người thực hiện</th>
              <th scope="col">Thao tác</th><th scope="col">Mã tham chiếu</th><th scope="col">Chi tiết</th></tr></thead>
              <tbody>${data.records.map(record => `<tr data-activity-id="${escape(record.id)}">
                <td data-label="Thời điểm">${record.when == null ? '—' : `
                  <time class="am-activity-time" datetime="${new Date(record.when).toISOString()}">
                    <strong>${escape(manager.date(record.when))}</strong><small>${escape(time.format(record.when))}</small>
                  </time>`}</td>
                <td data-label="Người thực hiện"><span class="am-activity-person">
                    <strong>${escape(record.employeeName || 'Chưa ghi nhận')}</strong>
                    ${record.employeeCode ? `<small>${escape(record.employeeCode)}</small>` : ''}
                  </span></td>
                <td data-label="Thao tác"><button type="button" class="am-badge blue am-activity-view"
                  aria-label="${escape('Xem chi tiết ' + (labels[record.action] || record.action) + ' ' + record.reference)}">
                  ${escape(labels[record.action] || record.action)} ${manager.icon('chevron')}</button></td>
                <td data-label="Mã tham chiếu"><span class="am-activity-reference">${invoiceActions.has(record.action)
                  ? invoiceReference(record.reference) : escape(record.reference || '—')}</span></td>
                <td data-label="Chi tiết" class="${record.detail ? '' : 'am-activity-no-detail'}">${escape(record.detail || '—')}</td>
              </tr>`).join('')}</tbody></table></div>`;
          }
          root.querySelector('[data-activity-page]').textContent = 'Trang ' + page;
          previous.disabled = page === 1;
          next.disabled = !data.hasNext;
          pagination.hidden = page === 1 && !data.hasNext;
        } catch (error) {
          if (root.isConnected) status.textContent = error.message;
        } finally {
          loading = false;
        }
      }

      filter.addEventListener('submit', event => {
        event.preventDefault();
        if (loading) return;
        filters = new URLSearchParams(new FormData(filter));
        load(1);
      });
      filter.addEventListener('reset', event => {
        if (loading) { event.preventDefault(); return; }
        filter.querySelectorAll('input[type="date"]').forEach(input => {
          input.value = input.defaultValue;
          input.dispatchEvent(new Event('input', {bubbles: true}));
        });
        filters = new URLSearchParams();
        load(1);
      });
      previous.onclick = () => load(page - 1);
      next.onclick = () => load(page + 1);
      results.addEventListener('click', event => {
        const invoice = event.target.closest('[data-activity-invoice]');
        if (invoice) {
          openSalesInvoice(invoice);
          return;
        }
        const row = event.target.closest('[data-activity-id]');
        if (row) openDetail(row.dataset.activityId);
      });
      load(1);
    },
  });
})();
