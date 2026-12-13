(() => {
  'use strict';

  const integer = new Intl.NumberFormat('vi-VN', {useGrouping: 'always', maximumFractionDigits: 0});
  const format = value => Number.isSafeInteger(value) ? integer.format(value) : '';

  function read(input) {
    const value = input?.value.trim();
    if (!value || !/^\d[\d.]*$/.test(value)) return NaN;
    const amount = Number(value.replaceAll('.', ''));
    return Number.isSafeInteger(amount) ? amount : NaN;
  }

  function set(input, amount) {
    input.value = format(amount);
    validate(input);
  }

  function validate(input) {
    const amount = read(input);
    const min = Number(input.getAttribute('min') ?? 0);
    const max = Number(input.getAttribute('max') ?? Number.MAX_SAFE_INTEGER);
    let error = '';
    if (input.value && !Number.isSafeInteger(amount)) error = 'Nhập số tiền bằng đồng, ví dụ 100.000.';
    else if (amount < min) error = 'Số tiền tối thiểu là ' + format(min) + ' đ.';
    else if (amount > max) error = 'Số tiền tối đa là ' + format(max) + ' đ.';
    input.setCustomValidity(error);
  }

  function formatInput(input) {
    const amount = read(input);
    if (Number.isSafeInteger(amount)) {
      const before=input.value;
      const start=input.selectionStart ?? before.length,end=input.selectionEnd ?? start;
      const left=before.slice(0,start).replace(/\D/g,'').length;
      const right=before.slice(0,end).replace(/\D/g,'').length;
      const direction=input.selectionDirection || 'none';
      const next=format(amount);
      if(next!==before){
        input.value=next;
        const position=count=>{
          if(count===0)return 0;
          let digits=0;for(let index=0;index<next.length;index++)if(/\d/.test(next[index])&&++digits===count)return index+1;
          return next.length;
        };
        if(document.activeElement===input)input.setSelectionRange(start===before.length?next.length:position(left),end===before.length?next.length:position(right),direction);
      }
    }
    validate(input);
  }

  // Changing the native input value during IME composition cancels it in Edge.
  // Show the formatted amount over the field until the IME commits its digits.
  function showComposition(input, active) {
    const display = input.nextElementSibling;
    if (!display?.classList.contains('op-money-composition')) return;
    const amount = active ? read(input) : NaN;
    const visible = Number.isSafeInteger(amount);
    input.classList.toggle('op-money-is-composing', visible);
    display.hidden = !visible;
    if (!visible) return;

    const style = getComputedStyle(input);
    display.style.font = style.font;
    display.style.color = style.color;
    display.style.padding = style.padding;
    display.style.borderWidth = style.borderWidth;
    const formatted = format(amount);
    const nativeCaret = input.selectionDirection === 'backward' ? input.selectionStart : input.selectionEnd;
    const digitsAfterCaret = input.value.slice(nativeCaret ?? input.value.length).replace(/\D/g, '').length;
    let caret = formatted.length;
    for (let remaining = digitsAfterCaret; caret > 0 && remaining > 0;) {
      if (/\d/.test(formatted[--caret])) remaining--;
    }
    display.firstElementChild.textContent = formatted.slice(0, caret);
    display.lastElementChild.textContent = formatted.slice(caret);
  }

  const composing=new WeakSet();
  // Some IME and autofill edits cannot be cancelled before the value changes.
  const cashBeforeEdit = new WeakMap();
  function rememberCash(input) {
    if (input.matches?.('[data-cash-digits]') && /^[\d.]*$/.test(input.value)) {
      cashBeforeEdit.set(input,{value:input.value,start:input.selectionStart,end:input.selectionEnd});
    }
  }
  function restoreCashIfInvalid(input) {
    if (!input.matches('[data-cash-digits]') || /^[\d.]*$/.test(input.value)) return;
    const old = cashBeforeEdit.get(input);
    input.value = old?.value ?? '';
    input.setSelectionRange(old?.start ?? 0,old?.end ?? 0);
  }
  document.addEventListener('beforeinput',event=>{
    if (!event.target.matches?.('[data-cash-digits]')) return;
    rememberCash(event.target);
    if (event.cancelable && event.data && /[^\d.]/.test(event.data)) event.preventDefault();
  },true);
  document.addEventListener('paste',event=>{
    if (event.target.matches?.('[data-cash-digits]') && /[^\d.]/.test(event.clipboardData?.getData('text/plain') ?? '')) event.preventDefault();
  },true);
  document.addEventListener('compositionstart',event=>{
    if(event.target.matches?.('[data-money]'))composing.add(event.target);
  },true);
  document.addEventListener('focusin',event=>{
    if(event.target.matches?.('[data-money]'))formatInput(event.target);
    rememberCash(event.target);
  });
  document.addEventListener('input',event=>{
    const input=event.target;
    if (!input.matches?.('[data-money]')) return;
    restoreCashIfInvalid(input);
    if (event.isComposing || composing.has(input)) {
      showComposition(input, true);
      validate(input);
      return;
    }
    showComposition(input, false);
    formatInput(input);
    rememberCash(input);
  },true);
  document.addEventListener('compositionend',event=>{
    const input=event.target;
    if(!input.matches?.('[data-money]'))return;
    composing.delete(input);
    restoreCashIfInvalid(input);
    showComposition(input, false);
    formatInput(input);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  },true);

  document.addEventListener('focusout', event => {
    const input = event.target;
    if (!input.matches?.('[data-money]')) return;
    composing.delete(input);
    showComposition(input, false);
    formatInput(input);
  });
  document.addEventListener('reset', event => {
    for (const input of event.target.querySelectorAll('[data-money]')) input.setCustomValidity('');
  });

  window.AtinoMoney = {format, read, set};
})();
