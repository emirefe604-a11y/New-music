// Media lives in IndexedDB, not a service-worker cache or localStorage.
let opening;
function db() {
  if (!opening) opening = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error('IndexedDB kullanılamıyor.'));
    const request = indexedDB.open('sounddeep-library', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('tracks', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Kitaplık başka bir sekmede kilitli.'));
  }).catch(error => { opening = null; throw error; });
  return opening;
}
export async function readLocalTracks() {
  const database = await db();
  return new Promise((resolve, reject) => {
    const request = database.transaction('tracks').objectStore('tracks').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function putTracks(tracks) {
  if (!tracks.length) return;
  const database = await db();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('tracks', 'readwrite');
    transaction.oncomplete = resolve;
    transaction.onabort = transaction.onerror = () => reject(transaction.error || new Error('Dosyalar saklanamadı.'));
    try {
      const store = transaction.objectStore('tracks');
      tracks.forEach(track => store.put(track));
    } catch (error) { transaction.abort(); reject(error); }
  });
}
export function readSetting(key, fallback) {
  try { const data = localStorage.getItem('sounddeep:' + key); return data === null ? fallback : JSON.parse(data); }
  catch { return fallback; }
}
export function writeSetting(key, value) {
  try { localStorage.setItem('sounddeep:' + key, JSON.stringify(value)); } catch {}
}
