(() => {
 const selector='select[data-line-color]:not(:is(.op-stock-dialog,.op-exchange-dialog) *),select[data-color],select[name="color"]';
 const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function mount(select){
  if(select.dataset.picker)return;
  select.dataset.picker='true';select.hidden=true;
  const menu=document.createElement('details');menu.className='atino-color-menu';
  menu.innerHTML='<summary></summary><div class="atino-color-options" popover="manual"></div>';select.after(menu);
  const summary=menu.querySelector('summary'),options=menu.querySelector('div');
  menu.addEventListener('toggle',()=>{if(menu.open){const r=summary.getBoundingClientRect();Object.assign(options.style,{position:'fixed',left:r.left+'px',top:(r.bottom+5)+'px',width:r.width+'px',minWidth:'180px',margin:'0',right:'auto',bottom:'auto'});options.showPopover();}else options.hidePopover();});
  function draw(){summary.textContent=select.value||'Chọn màu';options.innerHTML=[...select.options].map(o=>'<button type="button" data-color-value="'+e(o.value)+'" aria-pressed="'+(o.value===select.value)+'">'+e(o.textContent)+(o.value===select.value?' ✓':'')+'</button>').join('');}
  options.addEventListener('click',event=>{const b=event.target.closest('button');if(!b)return;event.preventDefault();select.value=b.dataset.colorValue;select.dispatchEvent(new Event('change',{bubbles:true}));menu.open=false;});
  select.addEventListener('change',draw);new MutationObserver(draw).observe(select,{childList:true,subtree:true});draw();
 }
 function scan(){document.querySelectorAll(selector).forEach(mount);}
 new MutationObserver(scan).observe(document.documentElement,{childList:true,subtree:true});scan();
 document.addEventListener('click',event=>document.querySelectorAll('.atino-color-menu[open]').forEach(menu=>{if(!menu.contains(event.target))menu.open=false;}));
})();
