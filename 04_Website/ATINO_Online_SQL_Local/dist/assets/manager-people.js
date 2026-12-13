(() => {
  'use strict';
  const M = window.AtinoManager;
  const E = window.AtinoERP;
  const Search = window.AtinoSearch;
  const ui = {staffQuery:'', staffStatus:'all', workDate:''};
  const esc = value => M.esc(value == null ? '' : value);
  const cash = value => M.money(Number(value) || 0);
  const arr = (data,key) => Array.isArray(data[key]) ? data[key] : [];
  const val = (form,key) => String(form.elements[key]?.value || '').trim();
  const selected = (a,b) => a === b ? ' selected' : '';
  const checked = value => value ? ' checked' : '';
  const dateOnly = value => {
    if (!value) return 'Chưa cập nhật';
    const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : M.date(value);
  };
  const stat = (key,label,value) => `<button type="button" class="am-stat am-overview-card" data-figure="${key}" aria-haspopup="dialog"><span class="am-stat-top"><span>${esc(label)}</span></span><strong>${esc(value)}</strong></button>`;
  const field = (label,name,value='',attrs='',type='text') => `<label class="am-field">${esc(label)}<input name="${esc(name)}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
  const selectField = (label,name,options,value,attrs='') => `<label class="am-field">${esc(label)}<select name="${esc(name)}" ${attrs}>${options.map(([v,t])=>`<option value="${esc(v)}"${selected(value,v)}>${esc(t)}</option>`).join('')}</select></label>`;
  // Provincial units in Decision 19/2025/QD-TTg, effective 1 July 2025.
  const provinces = window.AtinoProvinces;
  function addressField(value = '') {
    const options = [['','Chọn tỉnh / thành phố'], ...provinces.map(name=>[name,name])];
    if (value && !provinces.includes(value)) options.splice(1,0,[value,'Địa chỉ đã lưu · '+value]);
    return selectField('Tỉnh / Thành phố','address',options,value);
  }
  const activeField = (active,disabled) => `<div class="am-field amp-employee-status">
    <span>Trạng thái</span>
    <label class="am-check"><input name="active" type="checkbox"${checked(active)}${disabled?' disabled':''}><span>Đang hoạt động</span></label>
  </div>`;
  const refreshSaved = async message => { await M.refresh(); M.toast(message); };
  const staffSearchText = s => [s.code, s.name, s.username, s.phone];
  const staffFiltered = () => arr(M.data,'staff').filter(s=>Search.match(staffSearchText(s),ui.staffQuery)&&(ui.staffStatus==='all'||(ui.staffStatus==='active'?s.active!==false:s.active===false)));
  M.showEmployeeProfile = function(code, fallbackName = '') {
    const person = arr(M.data,'staff').find(row=>row.code===code);
    const details = person || {code,name:fallbackName};
    const dialog = M.dialog({title:'Thông tin nhân viên',body:
      '<dl class="am-kv">' +
      [['Mã nhân viên',details.code],['Họ tên',details.name],['Số điện thoại',details.phone],['Địa chỉ',details.address]].map(([label,value])=>
        '<div><dt>'+esc(label)+'</dt><dd>'+esc(value||'Chưa cập nhật')+'</dd></div>'
      ).join('') + '</dl>' +
      (person?'<div class="am-actions am-subheading"><button type="button" class="am-btn secondary" data-profile-edit>Sửa thông tin</button></div>':''),
      onOpen(form){
        form.querySelector('[data-profile-edit]')?.addEventListener('click',()=>{dialog.close();employeeForm(person);});
      }
    });
  };
  function employeeForm(person=null){
    const p=person||{};const isSelf=p.code===M.data.user?.code;
    const phoneAttrs = 'inputmode="numeric" autocomplete="tel-national" maxlength="10" pattern="[0-9]{10}" title="Nhập đúng 10 chữ số"';
    M.dialog({
      title:p.code?'Sửa nhân viên · '+p.code:'Thêm nhân viên',
      submitLabel:p.code?'Lưu thông tin':'Tạo nhân viên',
      body:`<div class="am-form-grid">
        ${p.code ? '' : '<p class="am-muted am-span-2">Hệ thống tự cấp mã nhân viên NV + 3 chữ số.</p>'}
        ${field('Họ và tên *','name',p.name,'required maxlength="100"')}
        ${field('Số điện thoại','phone',p.phone,phoneAttrs,'tel')}
        <div class="am-span-2">${addressField(p.address)}</div>
      </div>
      <section class="amp-employee-account">
        <h3>Tài khoản đăng nhập</h3>
        <div class="am-form-grid">
          ${field('Tên đăng nhập *','username',p.username,'required minlength="3" maxlength="80" autocomplete="off" autocapitalize="none" spellcheck="false"')}
          ${selectField('Quyền tài khoản','role',[['employee','Nhân viên'],['manager','Quản lý']],p.role||'employee',isSelf?'disabled':'')}
          <div class="am-field">
            <label for="amp-employee-password">${p.code?'Mật khẩu mới (bỏ trống để giữ)':'Mật khẩu (từ 8 ký tự) *'}</label>
            <div class="amp-password-wrap">
              <input id="amp-employee-password" name="password" type="password" ${p.code?'':'required'} minlength="8" maxlength="256" autocomplete="new-password">
              <button class="amp-reveal" type="button" aria-controls="amp-employee-password" aria-label="Hiện mật khẩu" aria-pressed="false" title="Hiện mật khẩu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="al-slash" d="m3 3 18 18"/></svg></button>
            </div>
          </div>
          ${activeField(p.active!==false,isSelf)}
        </div>
      </section>`,
      onOpen(form){
        form.closest('dialog').classList.add('amp-employee-dialog');
        const password=form.elements.password;
        const reveal=form.querySelector('.amp-reveal');
        reveal.onclick=()=>{
          const visible=password.type==='password';
          password.type=visible?'text':'password';
          reveal.title=visible?'Ẩn mật khẩu':'Hiện mật khẩu';
          reveal.setAttribute('aria-label',reveal.title);
          reveal.setAttribute('aria-pressed',String(visible));
        };
        const phone = form.elements.phone;
        phone.oninput = () => { phone.value = phone.value.replace(/[^0-9]/g,''); };
        phone.onpaste = event => {
          const digits = event.clipboardData.getData('text').replace(/[^0-9]/g,'');
          event.preventDefault();
          const start = phone.selectionStart;
          const end = phone.selectionEnd;
          const limit = Math.max(0, phone.maxLength - phone.value.length + end - start);
          phone.setRangeText(digits.slice(0,limit),start,end,'end');
        };
      },
      async onSubmit(form){
        await E.saveEmployee({code:p.code,name:val(form,'name'),phone:val(form,'phone'),address:val(form,'address'),username:val(form,'username'),password:form.elements.password.value,role:form.elements.role.value,active:form.elements.active.checked});
        await refreshSaved(p.code?'Đã cập nhật nhân viên.':'Đã tạo hồ sơ và tài khoản nhân viên.');
      }
    });
  }
  function employeeTable(people){
    if(!people.length)return M.empty('Không tìm thấy nhân viên');
    return `<div class="am-table-wrap"><table class="am-table">
      <thead><tr><th>Nhân viên</th><th>Tài khoản</th><th class="am-right">Thao tác</th></tr></thead>
      <tbody>${people.map(p=>`<tr>
       <td><button type="button" class="am-text-btn" data-profile="${esc(p.code)}" aria-haspopup="dialog">${esc(p.name)}</button>
        <small class="am-unit">${esc(p.code)}${p.phone?' · '+esc(p.phone):''}</small></td>
       <td>${M.badge(p.active===false?'Đã khóa':'Đang hoạt động',p.active===false?'neutral':'green')}
        <small class="am-unit">${esc(p.username)} · ${p.role==='manager'?'Quản lý':'Nhân viên'}</small></td>
       <td class="am-right"><button type="button" class="am-btn secondary small" data-employee-edit="${esc(p.code)}"
        aria-label="Sửa ${esc(p.name)}" aria-haspopup="dialog">Sửa</button></td></tr>`).join('')}</tbody></table></div>`;
  }
  function workingNow(now=new Date()){
    const time=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
    const slot=E.workSlots.find(s=>s.start<=time && time<s.end);
    const day=E.today(now);
    const activeShifts=M.data.shifts.filter(s=>s.date===day && s.status!=='completed' && (s.fullDay ? Boolean(slot) : s.start<=time && time<s.end));
    const ids=new Set(activeShifts.map(s=>s.employeeId));
    return M.data.staff.filter(p=>p.active!==false && ids.has(p.code));
  }
  function dayStaff(slot,date=ui.workDate){
    const ids=new Set(arr(M.data,'shifts').filter(s=>s.date===date && (!slot || E.matchesSlot(s,slot))).map(s=>s.employeeId));
    return M.data.staff.filter(p=>ids.has(p.code));
  }
  function lookupRoster(){
    M.dialog({title:'Tra cứu ca làm',body:field('Ngày làm việc','lookupDate',ui.workDate || M.today(),'required','date')+
      '<div data-roster-results aria-live="polite"></div>',onOpen(form){
      const input=form.elements.lookupDate;
      const render=()=>{
        const date=input.value;
        const slots=[...E.workSlots];
        const evening=arr(M.data,'shifts').find(s=>s.date===date && s.slot==='evening');
        if(evening)slots.push({key:'evening',name:'Ca tối',start:evening.start,end:evening.end});
        form.querySelector('[data-roster-results]').innerHTML=date?slots.map(slot=>{
          const staff=dayStaff(slot,date);
          return '<section class="am-roster-result"><h3>'+esc(slot.name)+' <small>'+esc(slot.start)+'–'+esc(slot.end)+'</small></h3>'+
            (staff.length?'<ul>'+staff.map(p=>'<li>'+esc(p.name)+' <small>· '+esc(p.code)+'</small></li>').join('')+'</ul>':'<p>Chưa phân công</p>')+'</section>';
        }).join(''):M.empty('Chọn ngày làm việc');
      };
      input.addEventListener('input',render);render();
    }});
  }
  function editRoster(){
    const date=ui.workDate;
    const assigned=new Set(dayStaff().map(p=>p.code));
    const people=M.data.staff.filter(p=>p.active!==false || assigned.has(p.code));
    const assignments=E.workSlots.map(slot=>{
      const roster=new Set(dayStaff(slot).map(p=>p.code));
      return '<fieldset class="amp-roster-slot"><legend>'+slot.name+' · '+slot.start+'–'+slot.end+'</legend>'+people.map(p=>
      '<label class="am-check"><input type="checkbox" name="working" data-slot="'+slot.key+'" value="'+esc(p.code)+'" '+(roster.has(p.code)?'checked':'')+'>'+esc(p.name)+' · '+esc(p.code)+'</label>').join('')+'</fieldset>';
    }).join('');
    M.dialog({title:'Phân ca · '+dateOnly(date),wide:true,submitLabel:'Lưu lịch',body:'<div class="am-form-grid">'+assignments+'</div>',
      async onSubmit(form) {
        const changes = [...form.querySelectorAll('[name="working"]')]
          .filter(box => box.checked !== box.defaultChecked)
          .map(box => ({code:box.value,slot:box.dataset.slot,working:box.checked}));
        if (changes.length) await E.updateWorkDay({date,changes});
        await refreshSaved('Đã lưu lịch làm việc.');
      }
    });
  }
  function peopleFigure(button) {
    const key = button.dataset.figure;
    const title = button.querySelector('.am-stat-top').textContent;
    const people = key === 'working' ? workingNow() : M.data.staff;
    const rows = people.map(person => [person.code,person.name,person.code]);
    const open = M.showEmployeeProfile;
    M.dialog({title,body:rows.length ? '<div class="am-table-wrap"><table class="am-table"><tbody>'+rows.map(([id,name,value])=>
      '<tr><td><button type="button" class="am-text-btn" data-record="'+esc(id)+'">'+esc(name)+'</button></td><td>'+esc(value)+'</td></tr>').join('')+'</tbody></table></div>' : M.empty('Chưa có dữ liệu'),
      onOpen(form){form.querySelectorAll('[data-record]').forEach(b=>b.onclick=()=>open(b.dataset.record));}});
  }
  M.tradeShifts = function(date, shifts, code) {
    const manager = M.data?.user?.role === 'manager' && M.data.user.code === code;
    return (manager ? M.data.openTradeShifts || [] : shifts).filter(row =>
      row.date === date && row.status === 'assigned' && (manager || row.employeeId === code));
  };
  M.shiftField = function(date, shifts, code) {
    if (M.data?.user?.role === 'manager' && M.data.user.code === code) return '';
    const labels = {morning:'Ca sáng', afternoon:'Ca chiều', evening:'Ca tối'};
    const active = M.tradeShifts(date, shifts, code);
    if (!active.length) return '<p class="op-help">'+(M.data?.user?.role === 'manager' ?
      'Cửa hàng chưa có ca đang mở hôm nay.' : 'Bạn chưa có ca đang mở hôm nay. Hãy nhờ quản lý phân ca.')+'</p>';
    return '<label class="am-field">Ca làm<select name="shiftSlot" required>' +
      (active.length > 1 ? '<option value="">Chọn ca</option>' : '') +
      active.map(row => '<option value="'+esc(row.id)+'">'+esc(labels[row.slot] || row.slot)+'</option>').join('') +
      '</select></label>';
  };
  M.openShiftClosing = function(date, slots, refresh, mount) {
    if (!slots.length) return;
    let reviewed;
    M.dialog({
      title:'Chốt ca · ' + dateOnly(date), mount, submitLabel:'Đối chiếu',
      body:selectField('Ca làm','slot',slots.map(slot => [slot.key,slot.name+' · '+slot.start+'–'+slot.end]),slots[0].key) +
        '<section data-shift-reconcile aria-live="polite"></section>',
      onOpen(form) {
        form.elements.slot.onchange = () => {
          reviewed = undefined;
          form.querySelector('[data-shift-reconcile]').replaceChildren();
          const submit=form.querySelector('[type="submit"]');
          submit.hidden=false;
          submit.textContent='Đối chiếu';
        };
      },
      async onSubmit(form) {
        const slot = form.elements.slot.value;
        const target = form.querySelector('[data-shift-reconcile]');
        if (!reviewed) {
          const row = await E.getShiftSummary({date,slot});
          if (form.elements.slot.value !== slot) return false;
          const saved = row.closing;
          target.innerHTML = '<p>Ghi nhận trên hệ thống</p><dl class="am-kv"><div><dt>Tiền mặt</dt><dd>' +
            cash(saved?.cash ?? row.cash) + '</dd></div><div><dt>Chuyển khoản</dt><dd>' + cash(saved?.bank ?? row.bank) + '</dd></div></dl>';
          if (saved) {
            target.innerHTML += '<p>Đã chốt ' + esc(M.date(saved.closedAt)) + '</p><dl class="am-kv"><div><dt>Tiền mặt thực tế</dt><dd>' +
              cash(saved.cashActual) + '</dd></div><div><dt>Chuyển khoản thực tế</dt><dd>' + cash(saved.bankActual) + '</dd></div></dl>';
            form.querySelector('[type="submit"]').hidden = true;
            return false;
          }
          reviewed = row;
          target.innerHTML += '<div class="am-form-grid">' + field('Tiền mặt thực tế (đ)','cashActual','','required data-money inputmode="numeric" min="0" max="100000000000000"') +
            field('Chuyển khoản thực tế (đ)','bankActual','','required data-money inputmode="numeric" min="0" max="100000000000000"') +
            '</div><p class="am-muted" data-shift-difference>Nhập số tiền thực tế để đối chiếu.</p>';
          target.oninput = () => {
            const {cashActual,bankActual} = form.elements;
            const difference = target.querySelector('[data-shift-difference]');
            const receivedCash = window.AtinoMoney.read(cashActual);
            const receivedBank = window.AtinoMoney.read(bankActual);
            difference.textContent = Number.isFinite(receivedCash) && Number.isFinite(receivedBank) ?
              'Chênh lệch tiền mặt ' + cash(receivedCash-row.cash) + ' · Chuyển khoản ' + cash(receivedBank-row.bank) :
              'Nhập số tiền thực tế để đối chiếu.';
          };
          form.querySelector('[type="submit"]').textContent = 'Chốt ca';
          return false;
        }
        try {
          await E.closeShift({date,slot,...reviewed,cashActual:window.AtinoMoney.read(form.elements.cashActual),bankActual:window.AtinoMoney.read(form.elements.bankActual)});
        } catch(error) {
          if (error.status === 409) form.elements.slot.onchange();
          throw error;
        }
        await refresh();
      }
    });
  };
  M.register('employees',{title:'Nhân viên và ca làm',render(){
    ui.workDate ||= M.today();
    const people=staffFiltered();
    const statuses=[['all','Tất cả trạng thái'],['active','Đang hoạt động'],['inactive','Đã khóa']];
    return `<div class="am-stat-grid amp-employee-stats">${stat('working','Đang trong ca',workingNow().length)}${stat('employees','Tổng nhân viên',M.data.staff.length)}<button type="button" class="am-stat am-overview-card am-roster-lookup" data-roster-lookup aria-haspopup="dialog"><span class="am-stat-top"><span>Tra cứu ca làm</span></span><span>${M.icon('calendar')} Xem theo ngày</span></button></div>
      <section class="am-panel"><div class="am-panel-head">
       <div class="am-list-title"><h2>Danh sách nhân viên</h2><span class="am-muted" data-staff-count role="status">${people.length} nhân viên</span></div>
       <div class="am-actions"><button class="am-btn secondary" type="button" data-roster>Phân ca</button>
        <button class="am-btn secondary" type="button" data-close-shift>Chốt ca</button>
        <button class="am-btn" type="button" data-employee-add>${M.icon('plus')} Thêm nhân viên</button></div></div>
      <div class="am-toolbar am-filterbar">
       <label class="am-search">${M.icon('search')}<input type="search" data-staff-query aria-label="Tìm nhân viên" placeholder="Tìm tên, mã, tài khoản, số điện thoại…" value="${esc(ui.staffQuery)}"></label>
       <select data-status aria-label="Trạng thái">${statuses.map(([v,t])=>'<option value="'+v+'"'+selected(ui.staffStatus,v)+'>'+t+'</option>').join('')}</select>
       <label class="am-field">Ngày làm việc ${M.dateInput('<input type="date" data-work-date value="'+esc(ui.workDate)+'">',ui.workDate)}</label>
      </div><div data-list>${employeeTable(people)}</div></section>`;
  },bind(root){
    const update=()=>{
      const people=staffFiltered();
      root.querySelector('[data-list]').innerHTML=employeeTable(people);
      root.querySelector('[data-staff-count]').textContent=people.length+' nhân viên';
    };
    root.querySelector('[data-work-date]').onchange=e=>{ui.workDate=e.target.value||M.today();M.go('employees');};
    root.querySelector('[data-status]').onchange=e=>{ui.staffStatus=e.target.value;update();};
    root.querySelector('[data-staff-query]').oninput=e=>{ui.staffQuery=e.target.value;update();};
    root.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.dataset.figure)peopleFigure(b);
      if(b.hasAttribute('data-roster-lookup'))lookupRoster();
      if(b.dataset.profile)M.showEmployeeProfile(b.dataset.profile);
      if(b.hasAttribute('data-roster'))editRoster();
      if (b.hasAttribute('data-close-shift')) {
        const slots = E.workSlots.filter(slot => dayStaff(slot).length);
        if (slots.length) M.openShiftClosing(ui.workDate,slots,() => refreshSaved('Đã lưu chốt ca.'));
        else M.toast('Chưa có ca được phân công vào ngày này.');
      }
      if(b.hasAttribute('data-employee-add'))employeeForm();
      if(b.dataset.employeeEdit)employeeForm(M.data.staff.find(p=>p.code===b.dataset.employeeEdit));
    };
  }});
})();
