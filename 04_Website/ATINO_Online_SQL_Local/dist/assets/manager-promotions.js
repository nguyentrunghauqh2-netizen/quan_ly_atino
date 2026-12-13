(() => {
  'use strict';
  const M = window.AtinoManager;
  const ERP = window.AtinoERP;
  const e = M.esc;
  let query = '';
  const statusLabels = {
    scheduled:['Sắp diễn ra','blue'], active:['Đang áp dụng','green'],
    ended:['Đã kết thúc','neutral'], disabled:['Đã tạm dừng','amber']
  };

  function models(promotion) {
    if (Array.isArray(promotion.details)) return promotion.details;
    return M.data.products.filter(product => (promotion.productCodes || []).includes(product.code) ||
      (promotion.categories || []).includes(product.category)
    ).map(product => ({productCode:product.code,percent:promotion.percent}));
  }

  function isLocked(promotion) {
    return ERP.promotionUsed(M.data.movements,promotion);
  }

  function openPromotion(promotion, {copy = false, readOnly = false} = {}) {
    const previous = promotion ? models(promotion) : [];
    const rates = new Map(previous.map(row => [row.productCode,row.percent]));
    const locked = promotion && isLocked(promotion);
    const edit = !readOnly && (copy || !locked);
    const today = ERP.today();
    const afterPrevious = copy && promotion.endDate >= today && promotion.active !== false
      ? new Date(Date.parse(promotion.endDate + 'T00:00:00Z') + 86400000).toISOString().slice(0,10)
      : today;
    const startDate = copy ? afterPrevious : promotion?.startDate || today;
    const endDate = copy ? afterPrevious : promotion?.endDate || today;
    const name = copy ? promotion.name.slice(0,108) + ' (mức mới)' : promotion?.name;
    const products = [...new Map(M.data.products.filter(product => product.active !== false || rates.has(product.modelCode || product.code))
      .map(product => [product.modelCode || product.code, {code:product.modelCode || product.code, name:product.name}])).values()];
    const modelRows = (edit ? products : products.filter(product => rates.has(product.code))).map(product => {
      const percent = rates.get(product.code);
      return '<tr data-promotion-model><td>' + (edit ? '<label class="am-check"><input type="checkbox" data-model value="' + e(product.code) +
        '"' + (percent === undefined ? '' : ' checked') + '> ' : '') + e(product.name) + ' · ' + e(product.code) +
        (edit ? '</label>' : '') + '</td><td class="am-promotion-rate">' + (edit ?
          '<input type="number" min="0" max="100" step="0.01" aria-label="Tỷ lệ giảm ' + e(product.code) +
          '" data-rate value="' + e(percent) + '" placeholder="—"' + (percent === undefined ? '' : ' required') + '>' : e(percent) + '%') + '</td></tr>';
    }).join('');
    const dateField = (label, name, value) => '<label class="am-field">'+label+M.dateInput(
      '<input name="'+name+'" type="date" required value="'+e(value)+'"'+(edit?'':' readonly')+'>',value)+'</label>';
    const dialog = M.dialog({
      title:copy ? 'Khuyến mãi với tỷ lệ mới' : promotion ? (readOnly ? 'Chi tiết khuyến mãi · ' : 'Sửa khuyến mãi · ') + promotion.id + ' · ' + promotion.name : 'Tạo khuyến mãi',
      wide:true,
      submitLabel:edit?'Lưu khuyến mãi':'Lưu tên chương trình',
      body:'<div class="am-form-grid"><label class="am-field am-span-2">Tên chương trình<input name="name" maxlength="120" required value="' +
        e(name) + '"' + (readOnly ? ' readonly' : '') + '></label>' +
        dateField('Từ ngày','startDate',startDate) + dateField('Đến ngày','endDate',endDate) + '</div>' +
        (copy ? '<p class="am-note">Nếu hai chương trình trùng ngày, ATINO áp dụng mức giảm cao nhất cho từng mẫu.</p>' : '') +
        (edit ? '<div class="am-toolbar"><label class="am-search">'+M.icon('search')+'<input type="search" data-model-search placeholder="Tìm mã hoặc tên mẫu…" aria-label="Tìm mẫu sản phẩm"></label></div>' :
          locked ? '<div class="am-note am-promotion-locked"><span>Tỷ lệ đã ghi trên hóa đơn được giữ lại.</span>'+
            (!readOnly ? '<button type="button" class="am-btn secondary" data-promotion-copy>Tạo mức giảm mới</button>' : '')+'</div>' : '') +
        '<div class="am-table-wrap"><table class="am-table"><thead><tr><th>Mẫu sản phẩm</th><th>Tỷ lệ giảm (%)</th></tr></thead><tbody>' + modelRows +
        '<tr data-model-empty'+(modelRows?' hidden':'')+'><td colspan="2">Không tìm thấy mẫu sản phẩm.</td></tr></tbody></table></div>',
      onOpen(form) {
        if (!edit) {
          form.querySelector('[data-promotion-copy]')?.addEventListener('click', () => {
            dialog.close();
            openPromotion(promotion,{copy:true});
          });
          return;
        }
        form.querySelector('[data-model-search]').oninput = event => {
          let hasMatch = false;
          for (const row of form.querySelectorAll('[data-promotion-model]')) {
            row.hidden = !window.AtinoSearch.match(row.cells[0].textContent,event.target.value);
            hasMatch ||= !row.hidden;
          }
          form.querySelector('[data-model-empty]').hidden = hasMatch;
        };
        form.addEventListener('change',event => {
          const selected = event.target;
          if (!selected.matches('[data-model]')) return;
          const rate = selected.closest('tr').querySelector('[data-rate]');
          rate.required = selected.checked;
          if (!selected.checked) rate.value = '';
        });
        form.addEventListener('input',event => {
          const rate = event.target;
          if (!rate.matches('[data-rate]') || rate.value === '') return;
          rate.closest('tr').querySelector('[data-model]').checked = true;
          rate.required = true;
        });
      },
      onSubmit:!readOnly ? async form => {
        const details = edit ? [...form.querySelectorAll('[data-model]:checked')].map(input => ({
          productCode:input.value, percent:input.closest('tr').querySelector('[data-rate]').value
        })) : previous;
        await ERP.savePromotion({id:copy ? undefined : promotion?.id,name:form.elements.name.value,
          startDate:form.elements.startDate.value,endDate:form.elements.endDate.value,details});
        await M.refresh();
        M.toast('Đã lưu khuyến mãi.');
      } : undefined
    });
  }

  function confirmPromotionDeletion(promotion) {
    M.dialog({title:'Xóa khuyến mãi',submitLabel:'Xóa vĩnh viễn',
      body:'<p><strong>'+e(promotion.name)+'</strong> · '+e(promotion.id)+'</p>'+
        '<p>Chương trình và toàn bộ mức giảm của chương trình sẽ bị xóa. Thao tác này không thể hoàn tác.</p>',
      async onSubmit() {
        await ERP.deletePromotion(promotion.id);
        await M.refresh();
        M.toast('Đã xóa khuyến mãi.');
      }
    });
  }

  const filtered = () => M.data.promotions.filter(promotion => window.AtinoSearch.match([promotion.id,promotion.name],query));
  function promotionActions(promotion, index) {
    const menuId = 'promotion-actions-' + index;
    const locked = isLocked(promotion);
    return '<button type="button" class="am-btn secondary small am-promotion-more" popovertarget="'+menuId+
      '" aria-label="Thao tác cho '+e(promotion.name)+'"><span aria-hidden="true">⋯</span></button>'+
      '<div id="'+menuId+'" class="am-promotion-actions" popover role="group" aria-label="Thao tác khuyến mãi">'+
      '<button type="button" data-promotion-action="details" autofocus>Chi tiết</button>'+
      '<button type="button" data-promotion-action="edit">Chỉnh sửa</button>'+
      '<button type="button" data-promotion-action="delete"'+
      (locked ? ' disabled title="Khuyến mãi đã dùng trên hóa đơn" aria-label="Xóa – đã dùng trên hóa đơn"' : '')+'>Xóa</button></div>';
  }
  function promotionTable(promotions) {
    if (!promotions.length) return M.empty(query.trim()?'Không tìm thấy chương trình':'Chưa có chương trình khuyến mãi');
    const rows = promotions.map((promotion,index) => '<tr><td><button type="button" class="am-text-btn" data-promotion="' +
        e(promotion.id) + '">' + e(promotion.name) + '</button><br><small>' + e(promotion.id) + '</small></td><td>' +
        M.date(promotion.startDate) + ' – ' + M.date(promotion.endDate) + '</td><td class="am-right">' + models(promotion).length +
        '</td><td>' + M.badge(...statusLabels[ERP.promotionStatus(promotion)]) +
        '</td><td class="am-right">'+promotionActions(promotion,index)+'</td></tr>').join('');
    return '<div class="am-table-wrap"><table class="am-table"><thead><tr><th>Khuyến mãi</th><th>Ngày áp dụng</th><th class="am-right">Số mẫu</th><th>Trạng thái</th><th scope="col" class="am-right">Thao tác</th></tr></thead><tbody>' +
      rows + '</tbody></table></div>';
  }
  M.register('promotions', {
    title:'Khuyến mãi',
    render() {
      const promotions = filtered();
      return '<section class="am-panel"><div class="am-panel-head"><div class="am-list-title"><h2>Chương trình</h2>' +
        '<span class="am-muted" data-promotion-count role="status">' + promotions.length + ' chương trình</span></div>' +
        '<div class="am-actions"><button type="button" class="am-btn" data-km-add>' + M.icon('plus') + ' Tạo khuyến mãi</button></div></div>' +
        '<div class="am-toolbar am-filterbar"><label class="am-search">' + M.icon('search') +
        '<input type="search" data-promotion-search value="' + e(query) + '" placeholder="Tìm mã hoặc tên chương trình…" aria-label="Tìm khuyến mãi"></label></div>' +
        '<div data-promotion-results>' + promotionTable(promotions) + '</div></section>';
    },
    bind(root) {
      root.querySelector('[data-promotion-search]').addEventListener('input',event => {
        query = event.target.value;
        const promotions = filtered();
        root.querySelector('[data-promotion-results]').innerHTML = promotionTable(promotions);
        root.querySelector('[data-promotion-count]').textContent = promotions.length + ' chương trình';
      });
      root.addEventListener('beforetoggle',event => {
        const popup = event.target;
        if (event.newState !== 'open' || !popup.matches('.am-promotion-actions')) return;
        const bounds = popup.previousElementSibling.getBoundingClientRect();
        popup.style.left = Math.max(8,bounds.right - 152)+'px';
        const openAbove = window.innerHeight - bounds.bottom < 132 && bounds.top > 132;
        popup.style.top = openAbove ? 'auto' : bounds.bottom + 5 + 'px';
        popup.style.bottom = openAbove ? window.innerHeight - bounds.top + 5 + 'px' : 'auto';
      },true);
      root.addEventListener('click',event => {
        const button = event.target.closest('button');
        if (!button) return;
        if (button.hasAttribute('data-km-add')) return openPromotion();
        const code = button.closest('tr')?.querySelector('[data-promotion]')?.dataset.promotion;
        const promotion = M.data.promotions.find(row => row.id === code);
        if (!promotion) return;
        const action = button.dataset.promotionAction;
        if (action) button.closest('[popover]').hidePopover();
        if (action === 'delete') confirmPromotionDeletion(promotion);
        else if (action === 'edit') openPromotion(promotion);
        else if (action === 'details' || button.hasAttribute('data-promotion')) openPromotion(promotion,{readOnly:true});
      });
    }
  });
})();
