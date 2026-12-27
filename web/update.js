const build = document.querySelector('meta[name="sounddeep-build"]')?.content || 'dev';
export function setupUpdates({ beforeReload = () => {}, isPlaying = () => false, toast = () => {} } = {}) {
  const banner = document.getElementById('updateBanner'), message = document.getElementById('updateMessage');
  const apply = document.getElementById('applyUpdate'), status = document.getElementById('updateStatus');
  document.getElementById('versionLabel').textContent = 'Sürüm ' + build;
  let registration, pendingVersion = null, reloadReady = false, applying = false, dismissed = false, checking = false;
  let lastCheck = 0, timeout = null;
  const supported = 'serviceWorker' in navigator && location.protocol !== 'file:';
  const report = (text, manual) => { status.textContent = text; if (manual) toast(text); };
  function show() {
    if (dismissed) return;
    message.textContent = isPlaying() ? 'Güncellenince oynatma duraklatılır; konumun kaydedilir.' : 'Şarkıların ve ayarların korunur.';
    banner.hidden = false;
  }
  function watch(reg) {
    if (reg.waiting && (navigator.serviceWorker.controller || reg.active)) show();
    reg.addEventListener('updatefound', () => {
      const installing = reg.installing;
      if (!installing) return;
      const hadController = Boolean(navigator.serviceWorker.controller || reg.active);
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && hadController) {
          dismissed = false; show(); report('Yeni sürüm hazır.', false);
        }
      });
    });
  }
  function controllerVersion() {
    return new Promise(resolve => {
      const worker = navigator.serviceWorker.controller;
      if (!worker) return resolve(null);
      const channel = new MessageChannel();
      const timer = setTimeout(() => { channel.port1.close(); resolve(null); }, 1500);
      channel.port1.onmessage = event => { clearTimeout(timer); channel.port1.close(); resolve(event.data?.version || null); };
      try { worker.postMessage({type:'GET_BUILD'}, [channel.port2]); }
      catch { clearTimeout(timer); channel.port1.close(); resolve(null); }
    });
  }
  let ready = Promise.resolve();
  if (supported) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Initial installation or another tab updating must never force a reload.
      if (applying) { clearTimeout(timeout); beforeReload(); location.reload(); }
      else controllerVersion().then(version => {
        if (version && version !== build) { reloadReady = true; dismissed = false; show(); report('Yeni sürüm hazır.', false); }
      });
    });
    ready = navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
      .then(reg => { registration = reg; watch(reg); })
      .catch(() => { registration = null; });
  }
  async function check(manual = false) {
    if (checking) return;
    if (!manual && (document.hidden || Date.now() - lastCheck < 60000)) return;
    checking = true; lastCheck = Date.now();
    if (manual) { dismissed = false; report('Sürüm kontrol ediliyor…', false); }
    try {
      await ready;
      if (registration) await registration.update();
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 8000);
      let version;
      try {
        const response = await fetch('./version.json', { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error('Sürüm bilgisi alınamadı.');
        version = (await response.json()).version;
      } finally { clearTimeout(timer); }
      if (typeof version !== 'string' || !version) throw new Error('Sürüm bilgisi geçersiz.');
      if (registration?.waiting || reloadReady) {
        show(); report('Yeni sürüm hazır.', manual);
      } else if (version !== build) {
        pendingVersion = version;
        // The manifest can propagate before the worker. Wait for an installed worker
        // rather than reloading the old cached shell.
        if (!registration) { show(); report('Yeni sürüm hazır.', manual); }
        else if (await controllerVersion() === version) { reloadReady = true; show(); report('Yeni sürüm hazır.', manual); }
        else report('Yeni sürüm hazırlanıyor. Biraz sonra tekrar kontrol et.', manual);
      } else {
        pendingVersion = null; report('Uygulama güncel.', manual);
      }
    } catch {
      if (registration?.waiting) { show(); report('Yeni sürüm hazır.', manual); }
      else report('Güncelleme kontrolü yapılamadı. Bağlantını kontrol et.', manual);
    } finally { checking = false; }
  }
  async function activate() {
    if (applying) return;
    await ready;
    if (isPlaying() && !confirm('Güncellemek için oynatma duraklatılacak. Konumun kaydedilecek. Devam edilsin mi?')) return;
    if (reloadReady) { beforeReload(); location.reload(); } else if (registration?.waiting) {
      applying = true; apply.disabled = true; apply.textContent = 'Yükleniyor…';
      registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      timeout = setTimeout(() => {
        applying = false; apply.disabled = false; apply.textContent = 'Güncelle';
        report('Güncelleme tamamlanamadı. Tekrar kontrol et.', true);
      }, 12000);
    } else if (!registration && pendingVersion) {
      beforeReload(); location.reload();
    } else {
      banner.hidden = true; await check(true);
    }
  }
  apply.onclick = activate;
  document.getElementById('dismissUpdate').onclick = () => { dismissed = true; banner.hidden = true; };
  document.getElementById('checkUpdate').onclick = () => check(true);
  document.getElementById('libraryUpdate').onclick = () => check(true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  window.addEventListener('online', () => check());
  setInterval(() => check(), 5 * 60 * 1000);
  ready.then(() => check());
  return { updatePlaybackMessage: () => {
    if (!banner.hidden) show();
  }};
}
