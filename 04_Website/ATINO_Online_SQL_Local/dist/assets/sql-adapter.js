/* Same-origin SQL transport for the ATINO v25 screens. */
(() => {
  'use strict';
  let csrf = null;
  const ERP = window.AtinoERP;

  async function api(path, options = {}) {
    const server = path === 'logout' ? '/api/logout' : '/online-api/' + path;
    const response = await fetch(server, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.body ? {'Content-Type': 'application/json'} : {}),
        ...(csrf ? {'X-CSRF-Token': csrf} : {}),
      },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || 'Yêu cầu này chưa được nối với SQL Server.');
      error.status = response.status;
      throw error;
    }
    if (path === 'session' || path === 'login' || path === 'logout') csrf = data.csrf_token || null;
    return data;
  }

  const post = (path, data) => api(path, {method: 'POST', body: JSON.stringify(data)});
  window.AtinoSql = {api, post};

  const unavailable = async () => {
    throw new Error('Mục này cần được quản lý từ bản ATINO SQL cục bộ tại cổng 5000.');
  };
  for (const name of ['editSale', 'saveStockNote',
    'saveSupplier', 'saveCustomer', 'saveShift', 'deleteShift',
    'saveSettings',
    'completeReceiptCost']) {
    ERP[name] = unavailable;
  }
  ERP.snapshot = () => api('state');
  ERP.checkoutData = () => api('catalog');
  ERP.saveEmployee = (data) => post('employee', data);
  ERP.updateWorkDay = (data) => post('roster', data);
  ERP.getShiftSummary = ({date, slot}) => api('shift/summary?' + new URLSearchParams({date, slot}));
  ERP.closeShift = ({date, slot, id, cash, bank, cashActual, bankActual}) =>
    post('shift/close', {date, slot, id, cash, bank, cashActual, bankActual});
  ERP.previewStockCode = (kind) => api('stock-code/' + encodeURIComponent(kind));
  ERP.previewReceipt = (data) => post('receipt/quote', {...data, type: 'receipt'});
  ERP.previewDispatch = (data) => post('dispatch/quote', {...data, type: 'dispatch'});
  ERP.saveStockDocument = (data) => post(data.type + '/save', data);
  ERP.saveProduct = (data) => post('product', data);
  ERP.savePromotion = (data) => post('promotion', data);
  ERP.deletePromotion = (code) => api('promotion/' + encodeURIComponent(code), {method:'DELETE'});
  ERP.promotionUsed = (_movements, promotion) => promotion.locked === true;
  ERP.updateInvoiceCustomer = (data) => post('invoice/customer', data);
  const correctionPath = (code) => 'invoice/' + encodeURIComponent(code) + '/correction';
  ERP.invoiceCorrection = (code) => api(correctionPath(code));
  ERP.quoteInvoiceCorrection = (code, data) => post(correctionPath(code) + '/quote', data);
  ERP.saveInvoiceCorrection = (code, data) => post(correctionPath(code) + '/save', data);
  ERP.salePrice = (product, promotions = [], day = ERP.today()) => {
    if (!product) return 0;
    const code = product.modelCode || product.code;
    const rates = promotions.filter(p => ERP.promotionStatus(p, day) === 'active')
      .map(p => p.details?.find(row => row.productCode === code)?.percent || 0);
    const percentBasisPoints = Math.round(Math.max(0, ...rates) * 100);
    if (!percentBasisPoints) return product.price;
    const adjusted = BigInt(product.price) * BigInt(10000-percentBasisPoints);
    return Number((adjusted + 5000n) / 10000n);
  };
  ERP.quoteSale = (data) => post('sale/quote', data);
  ERP.saveSale = (data) => post('sale/save', data);
  ERP.exchangeInvoice = (code) => api('invoice/' + encodeURIComponent(code));
  ERP.quoteExchange = (data) => post('exchange/quote', data);
  ERP.saveExchange = (data) => post('exchange/save', data);
})();
