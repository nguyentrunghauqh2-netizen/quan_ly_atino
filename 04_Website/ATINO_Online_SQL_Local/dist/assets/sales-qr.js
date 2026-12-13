(() => {
  'use strict';

  let activeDialog;

  function findVariant(products, text) {
    const value = String(text || '').trim().toUpperCase();
    const matches = [];
    for (const product of products) {
      const sizes = product.sizes || [];
      for (const size of sizes) {
        const exact = scanCode(product.code, size).toUpperCase() === value;
        const olderBarcode = sizes.length === 1 && String(product.code).toUpperCase() === value;
        if (exact || olderBarcode) matches.push({product, size});
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function addToSale(variant, lines, inStock) {
    if (!variant) throw new Error('Mã này không khớp duy nhất với màu và cỡ. Hãy thử mã QR trên tem ATINO.');
    const {product, size} = variant;
    const qty = 1 + lines.filter(line => line.code === product.code && line.size === size)
      .reduce((total, line) => total + (Number(line.qty) || 0), 0);
    if (product.active === false || qty > inStock(product.code, size)) {
      throw new Error('Sản phẩm không còn đủ tồn kho cho màu và cỡ này.');
    }
    return {code:product.code, size, qty};
  }

  function decodeFrame(pixels) {
    const qr = window.jsQR(pixels.data, pixels.width, pixels.height);
    if (qr?.data) return qr.data;

    const zxing = window.ZXing;
    if (!zxing) return null;
    const luminance = new Uint8ClampedArray(pixels.width * pixels.height);
    for (let i = 0; i < luminance.length; i++) {
      const offset = i * 4;
      luminance[i] = (pixels.data[offset] + 2 * pixels.data[offset + 1] + pixels.data[offset + 2]) / 4;
    }
    const source = new zxing.RGBLuminanceSource(luminance, pixels.width, pixels.height);
    const bitmap = new zxing.BinaryBitmap(new zxing.HybridBinarizer(source));
    try {
      return new zxing.Code128Reader().decode(bitmap).getText();
    } catch (error) {
      if (error instanceof zxing.NotFoundException || error instanceof zxing.ChecksumException ||
          error instanceof zxing.FormatException) return null;
      throw error;
    }
  }

  function open(trigger, onScan) {
    if (activeDialog) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'atino-qr-dialog';
    if (/Windows NT/i.test(navigator.userAgent) && !/Windows Phone/i.test(navigator.userAgent)) {
      dialog.classList.add('atino-qr-unmirror');
    }
    dialog.setAttribute('aria-labelledby','atino-qr-title');
    dialog.innerHTML = '<header class="atino-qr-head">' +
        '<h2 id="atino-qr-title">Quét mã sản phẩm</h2>' +
        '<button type="button" data-qr-close aria-label="Đóng quét mã">×</button>' +
      '</header>' +
      '<div class="atino-qr-body">' +
        '<div class="atino-qr-view">' +
          '<video autoplay muted playsinline aria-hidden="true"></video>' +
          '<div class="atino-qr-target" aria-hidden="true"><i></i><i></i><i></i><i></i></div>' +
        '</div>' +
        '<p class="atino-qr-result" data-qr-status role="status" aria-atomic="true">Đang mở camera…</p>' +
        '<button class="atino-qr-next" type="button" data-qr-next hidden>OK</button>' +
      '</div>';
    document.body.append(dialog);
    activeDialog = dialog;

    const video = dialog.querySelector('video');
    const status = dialog.querySelector('[data-qr-status]');
    const next = dialog.querySelector('[data-qr-next]');
    const readyText = 'Đưa mã vạch hoặc QR vào vùng ngắm.';
    let stream;
    let timer;
    const audio = new Audio('/assets/scan-silence.wav');
    void audio.play().catch(() => {});

    function playTone() {
      if (!audio.src.endsWith('/assets/scan-tone.wav')) audio.src = '/assets/scan-tone.wav';
      else if (audio.readyState >= 1) audio.currentTime = 0;
      void audio.play().catch(() => {});
    }

    next.addEventListener('click', () => {
      if (next.hidden || !dialog.open) return;
      next.hidden = true;
      dialog.dataset.scanState = '';
      status.textContent = readyText;
      timer = window.setTimeout(scan, 130);
    });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', {willReadFrequently:true});

    function stop() {
      window.clearTimeout(timer);
      stream?.getTracks().forEach(track => track.stop());
      stream = null;
      video.srcObject = null;
    }

    function close() { stop(); if (dialog.open) dialog.close(); }
    dialog.querySelector('[data-qr-close]').addEventListener('click',close);
    dialog.addEventListener('cancel',stop);
    window.addEventListener('pagehide',close);
    dialog.addEventListener('close',() => {
      stop();
      window.removeEventListener('pagehide',close);
      dialog.remove();
      activeDialog = null;
      audio.pause();
      if (trigger.isConnected) trigger.focus();
    },{once:true});
    dialog.showModal();

    function scan() {
      if (!dialog.open || !trigger.isConnected || trigger.closest('[hidden], .hidden')) {
        close();
        return;
      }

      if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        // Đồng bộ vùng đọc mã với phần giữa đang được phóng trên màn hình.
        const edge = Math.min(video.videoWidth, video.videoHeight);
        const resolution = Math.min(1080, edge);
        const left = (video.videoWidth - edge) / 2;
        const top = (video.videoHeight - edge) / 2;
        if (canvas.width !== resolution) canvas.width = resolution;
        if (canvas.height !== resolution) canvas.height = resolution;
        let code;
        try {
          context.drawImage(video, left, top, edge, edge, 0, 0, resolution, resolution);
          code = decodeFrame(context.getImageData(0, 0, resolution, resolution));
        } catch {
          stop();
          dialog.dataset.scanState = 'error';
          status.textContent = 'Không đọc được hình từ camera. Hãy đóng cửa sổ rồi mở Quét mã lại.';
          return;
        }
        if (code) {
          next.hidden = false;
          try {
            const added = onScan(code);
            dialog.dataset.scanState = 'success';
            status.textContent = 'Đã thêm vào hóa đơn · ' + added;
            playTone();
          } catch (error) {
            dialog.dataset.scanState = 'error';
            status.textContent = error.message;
          }
          next.focus({preventScroll: true});
          return;
        }
      }
      timer = window.setTimeout(scan, 130);
    }


    async function start() {
      try {
        if (!window.isSecureContext) {
          dialog.dataset.scanState = 'error';
          status.textContent = 'Hãy mở link ATINO online qua HTTPS để dùng camera.';
          return;
        }
        if (!navigator.mediaDevices?.getUserMedia || !context || typeof window.jsQR !== 'function') throw new Error('Camera');
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: {ideal: 'environment'},
            width: {ideal: 1920},
            height: {ideal: 1080}
          }
        });
        if (!dialog.open) { stop(); return; }
        const track = stream.getVideoTracks()[0];
        const capabilities = track?.getCapabilities?.();
        const constraints = navigator.mediaDevices.getSupportedConstraints?.();
        const focusOptions = [];
        if (capabilities?.focusMode?.includes('continuous')) focusOptions.push({focusMode: 'continuous'});
        if (constraints?.pointsOfInterest) focusOptions.push({pointsOfInterest: [{x: 0.5, y: 0.5}]});
        if (focusOptions.length && track) {
          void track.applyConstraints({advanced: focusOptions}).catch(() => {});
        }
        video.srcObject = stream;
        await video.play();
        if (!dialog.open) return;
        status.textContent = readyText;
        scan();
      } catch (error) {
        stop();
        dialog.dataset.scanState = 'error';
        status.textContent = error.name === 'NotAllowedError'
          ? 'Camera chưa được cấp quyền. Hãy cho phép camera trong Safari rồi thử lại.'
          : 'Không mở được camera. Bạn vẫn có thể chọn sản phẩm trên hóa đơn.';
      }
    }
    void start();
  }

  window.AtinoSalesQR = {open,findVariant,addToSale};
})();
