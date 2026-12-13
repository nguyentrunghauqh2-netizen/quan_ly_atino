(() => {
  'use strict';
  const images = window.AtinoImages;
  const safe = value => escapeHtml(String(value ?? ''));
  const valueOf = (form, name) => form.elements.namedItem(name).value;

  function dialog(title, contents, submitLabel, onSubmit) {
    const element = document.createElement('dialog');
    element.className = 'atino-account-dialog';
    element.setAttribute('aria-label', title);
    element.innerHTML = `<form>
      <header><h2>${safe(title)}</h2></header>
      <div class="atino-account-fields">${contents}</div>
      <p class="atino-account-error" role="alert" hidden></p>
      <footer><button type="button" class="secondary" data-close>Đóng</button>
      <button type="submit" class="primary">${safe(submitLabel)}</button></footer>
    </form>`;
    const form = element.querySelector('form');
    const close = form.querySelector('[data-close]');
    const submit = form.querySelector('button[type="submit"]');
    const previous = document.activeElement;
    let busy = false;
    close.addEventListener('click', () => element.close());
    element.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    element.addEventListener('close', () => { element.remove(); if (previous?.isConnected) previous.focus(); });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy) return;
      const error = form.querySelector('[role="alert"]');
      error.hidden = true;
      busy = close.disabled = submit.disabled = true;
      try {
        if (await onSubmit(form) !== false && element.open) element.close();
      } catch (failure) {
        error.textContent = failure.message;
        error.hidden = false;
      } finally {
        busy = close.disabled = submit.disabled = false;
      }
    });
    document.body.append(element);
    element.showModal();
    return element;
  }

  function field(label, name, value = '', type = 'text', attributes = '') {
    return `<label>${safe(label)}<input class="field" type="${type}" name="${name}" value="${safe(value)}" ${attributes}></label>`;
  }

  function paintAvatar(element, user) {
    if (!element) return;
    element.textContent = (user?.name || 'Atino').trim().split(/\s+/).slice(-2).map(word => word[0]).join('').toUpperCase();
  }

  function setMessage(message) {
    if (window.AtinoManager?.data) window.AtinoManager.toast(message);
    else notify(message);
  }

  async function open() {
    try {
      const {profile} = await api('account');
      const contents = `<div class="atino-account-summary"><div class="atino-profile-avatar"></div><div><strong>${safe(profile.username)}</strong>
        <small>${profile.role === 'manager' ? 'Quản lý' : 'Nhân viên'} · ${safe(profile.code)}</small></div></div>
        <div class="atino-account-grid">
          ${field('Họ tên', 'name', profile.name, 'text', 'required maxlength="120"')}
          ${field('Số điện thoại', 'phone', profile.phone, 'tel', 'maxlength="25"')}
          <label>Tỉnh / Thành phố<select class="field" name="address"><option value="">Chọn tỉnh / thành phố</option>${(profile.address && !window.AtinoProvinces.includes(profile.address) ? [profile.address] : []).concat(window.AtinoProvinces).map(name=>`<option value="${safe(name)}"${name===profile.address?' selected':''}>${safe(name)}</option>`).join('')}</select></label>
        </div>
        <div class="atino-account-actions">
          <button type="button" class="secondary" data-account-password>Đổi mật khẩu</button>
          <button type="button" class="secondary" data-account-feedback>Báo lỗi</button>
        </div>`;
      const element = dialog('Tài khoản', contents, 'Lưu hồ sơ', async form => {
        const data = Object.fromEntries(['name', 'phone', 'address'].map(key => [key, valueOf(form, key)]));
        await writeApi('account/profile', data, 'PATCH');
        await refreshStore();
        if (window.AtinoManager?.data) await window.AtinoManager.refresh();
        setMessage('Đã lưu hồ sơ tài khoản.');
      });
      paintAvatar(element.querySelector('.atino-profile-avatar'), profile);
      element.querySelector('[data-account-password]').addEventListener('click', () => { element.close(); changePassword(); });
      element.querySelector('[data-account-feedback]').addEventListener('click', () => {
        element.close();
        openDraft({title: 'Báo lỗi phần mềm', subject: 'Atino · Báo lỗi phần mềm'});
      });
    } catch (error) {
      setMessage(error.message);
    }
  }

  function passwordInput(label, name, attributes) {
    return field(label, name, '', 'password', 'required maxlength="256" ' + attributes);
  }
  function matchingPassword(form) {
    const password = valueOf(form, 'newPassword');
    if (password !== valueOf(form, 'confirmation')) throw new Error('Hai lần nhập mật khẩu mới cần giống nhau.');
    return password;
  }
  function newPasswordFields() {
    return passwordInput('Mật khẩu mới', 'newPassword', 'minlength="8" autocomplete="new-password"') +
      passwordInput('Nhập lại mật khẩu mới', 'confirmation', 'minlength="8" autocomplete="new-password"');
  }

  function changePassword() {
    dialog('Đổi mật khẩu', passwordInput('Mật khẩu hiện tại', 'password', 'autocomplete="current-password"') + newPasswordFields(),
      'Lưu mật khẩu', async form => {
        await writeApi('account/password', {password: valueOf(form, 'password'), newPassword: matchingPassword(form)});
        setMessage('Đã đổi mật khẩu.');
      });
  }

  function forgotPassword() {
    const status = byId('login-status');
    status.dataset.error = 'false';
    status.textContent = 'Liên hệ quản lý cửa hàng để đặt lại mật khẩu trong ATINO SQL.';
  }

  function base64(value) {
    return btoa(String.fromCharCode(...new TextEncoder().encode(value)));
  }
  const wrapBase64 = value => value.match(/.{1,76}/g)?.join('\r\n') || '';

  function emailDraft({to, subject, body, attachment}) {
    const encodedSubject = (subject.match(/.{1,11}/gu) || []).map(text => '=?UTF-8?B?' + base64(text) + '?=').join('\r\n ');
    const headers = ['X-Unsent: 1', 'To: ' + to, 'Subject: ' + encodedSubject, 'MIME-Version: 1.0'];
    const textPart = ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrapBase64(base64(body))];
    if (!attachment) return [...headers, ...textPart, ''].join('\r\n');
    const boundary = 'atino-' + crypto.randomUUID();
    const filename = 'anh-dinh-kem.' + images.extensions[attachment.type];
    return [...headers, 'Content-Type: multipart/mixed; boundary="' + boundary + '"', '',
      '--' + boundary, ...textPart, '',
      '--' + boundary, 'Content-Type: ' + attachment.type,
      'Content-Transfer-Encoding: base64', 'Content-Disposition: attachment; filename="' + filename + '"', '',
      wrapBase64(attachment.base64), '--' + boundary + '--', ''
    ].join('\r\n');
  }

  function openDraft({title, subject, recipient = '', filename = 'Atino-email.eml'}) {
    dialog(title, field('Email người nhận', 'email', recipient, 'email', 'required maxlength="150"') +
      field('Tiêu đề', 'subject', subject, 'text', 'required maxlength="150"') +
      '<label>Nội dung<textarea class="field" name="body" rows="5" maxlength="4000" required></textarea></label>' +
      '<label>Ảnh đính kèm (tối đa 5 MB)<input class="field" type="file" name="attachment" accept="image/jpeg,image/png,image/webp"></label>',
    'Tải bản nháp email', async form => {
      const to = valueOf(form, 'email').trim();
      const subject = valueOf(form, 'subject').trim();
      const body = valueOf(form, 'body').trim();
      if (!/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9.-]+\.[a-zA-Z0-9-]+$/.test(to)) {
        throw new Error('Email người nhận chưa hợp lệ.');
      }
      if (!subject || !body) throw new Error('Nhập tiêu đề và nội dung email.');
      const file = form.elements.attachment.files[0];
      let attachment;
      if (file) attachment = {type: file.type, base64: (await images.read(file)).split(',')[1]};
      const message = emailDraft({to, subject, body, attachment});
      window.AtinoManager.downloadFile(filename, new Blob([message], {type:'message/rfc822'}));
      setMessage('Đã tải bản nháp. Mở tệp bằng ứng dụng email để gửi.');
    });
  }

  byId('forgot-password').addEventListener('click', forgotPassword);
  window.AtinoAccount = {open, paintAvatar, openDraft};
})();
