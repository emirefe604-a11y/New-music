import { FALLBACK_ART, PAGE_SIZE, parseCatalog, localTrack, makeIndex, searchIndex, formatTime, normalize } from './core.js';
import { readLocalTracks, putTracks, readSetting, writeSetting } from './library.js';
import { Player } from './player.js';
import { readAudioMetadata } from './metadata.js';
import { setupUpdates } from './update.js';

const $ = id => document.getElementById(id);
const icons = {
  search:'<circle cx="11" cy="11" r="7"/><path d="m16 16 4 4"/>',
  music:'<path d="M9 18V5l11-2v13M9 8l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="16" rx="3" ry="2"/>',
  people:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 4v2"/>',
  library:'<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M7 3h10M8 9h8m-8 4h8m-8 4h4"/>',
  update:'<path d="M3 12a9 9 0 1 1 2.5 6M3 12V5m0 7h7"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  list:'<path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1"/>',
  play:'<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
  pause:'<path d="M6 5h4v14H6zm8 0h4v14h-4z" fill="currentColor" stroke="none"/>',
  next:'<path d="m5 5 12 7-12 7zM18 5h2v14h-2z" fill="currentColor" stroke="none"/>',
  prev:'<path d="m19 5-12 7 12 7zM4 5h2v14H4z" fill="currentColor" stroke="none"/>',
  down:'<path d="m5 9 7 7 7-7"/>',
  lyrics:'<path d="M4 4h16v13h-7l-4 4v-4H4zM8 8h8m-8 4h6"/>',
  heart:'<path d="M20.7 4.9a5 5 0 0 0-7.1 0L12 6.5l-1.6-1.6a5 5 0 0 0-7.1 7.1L12 20.7l8.7-8.7a5 5 0 0 0 0-7.1z"/>',
  shuffle:'<path d="M3 7h2c5 0 9 10 14 10h2m-3-3 3 3-3 3M3 17h2c2 0 4-2 6-5m2-3c2-2 4-2 6-2h2m-3-3 3 3-3 3"/>',
  repeat:'<path d="M3 11V8a4 4 0 0 1 4-4h13m-3-3 3 3-3 3M21 13v3a4 4 0 0 1-4 4H4m3 3-3-3 3-3"/>'
};
function svg(name) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (icons[name] || '') + '</svg>'; }
function setIcon(element, name) { const span = element.querySelector('[data-icon]'); if (span && span.dataset.icon !== name) { span.dataset.icon = name; span.innerHTML = svg(name); } }
document.querySelectorAll('[data-icon]').forEach(el => el.innerHTML = svg(el.dataset.icon));
let toastTimer;
function toast(message) {
  clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false;
  toastTimer = setTimeout(() => $('toast').hidden = true, 3200);
}
const safeArray = value => Array.isArray(value) ? value : [];
const savedFavorites = safeArray(readSetting('favorites', []));
const favorites = new Set(savedFavorites);
let local = [], imported = [], catalog = [], tracks = [], index = [], results = [];
let activeGenre = '', onlyFavorites = false, limit = PAGE_SIZE, searchTimer, visibleTab = 'discover';
let lastSaved = 0, dragging = false, fullVisible = false;
let initialSession = readSetting('session', null), restored = false, catalogGeneration = 0, pendingQueueRestore = null;
let localLoaded = false, catalogLoaded = false, importingFiles = false;
let updateManager;
let audio = $('audioEngine');
let trackMap = new Map(), renderedRows = new Map(), selectedRow = null;
const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
const allowPreload = track => {
  if (ios || document.hidden) return false;
  if (track.kind==='local') return true;
  const connection=navigator.connection;
  return !connection?.saveData && !/^(slow-2g|2g|3g)$/.test(connection?.effectiveType||'') && navigator.onLine!==false;
};
function artwork(el, url) {
  el.decoding='async'; el.fetchPriority='low';
  el.onerror = () => { el.onerror = null; el.src = FALLBACK_ART; };
  el.src = url || FALLBACK_ART;
}
function updateFavoriteButton(count = false) {
  const liked = !!player.track && favorites.has(player.track.id);
  $('likeBtn').setAttribute('aria-pressed', String(liked)); $('likeBtn').setAttribute('aria-label', liked ? 'Beğeniyi kaldır' : 'Beğen');
  if(count)$('favoritesCount').textContent = tracks.filter(t => favorites.has(t.id)).length + ' şarkı';
}
function saveSession(force = false) {
  if (!player.track) return;
  const now = Date.now(); if (!force && now - lastSaved < 4000) return;
  lastSaved = now;
  writeSetting('session', { trackId: player.track.id, queue: player.queue.slice(Math.max(0, player.index - 25), player.index + 100).map(t => t.id), position: player.position() });
}
function mediaHandlers() {
  if (!('mediaSession' in navigator)) return;
  const handlers = { play: () => player.state === 'error' ? player.retry() : player.play(), pause: () => player.pause(), stop: () => player.pause(), previoustrack: () => player.prev(), nexttrack: () => player.next(), seekto: details => player.seek(details.seekTime), seekbackward: details => player.seek(audio.currentTime - (details.seekOffset || 10)), seekforward: details => player.seek(audio.currentTime + (details.seekOffset || 10)) };
  for (const [name, handler] of Object.entries(handlers)) try { navigator.mediaSession.setActionHandler(name, handler); } catch {}
}
function mediaMetadata(track) {
  if (!('mediaSession' in navigator) || !('MediaMetadata' in window)) return;
  try { navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: track.artist, album: track.album || 'Sounddeep', artwork: [{src: new URL(track.thumb || FALLBACK_ART, location.href).href}] }); } catch {}
}
function updateProgress(position, duration) {
  const known = Number.isFinite(duration) && duration > 0;
  const progress = known ? Math.min(1, Math.max(0, position / duration)) : 0;
  if (!document.hidden) {
    $('miniProgressBar').style.transform = 'scaleX(' + progress + ')';
    $('seekSlider').disabled = !known;
    if (!dragging) {
      $('seekSlider').value = Math.round(progress * 1000);
      $('currentTime').textContent = formatTime(position);
    }
    $('totalDuration').textContent = formatTime(duration);
  }
  if (known && 'mediaSession' in navigator) try {
    navigator.mediaSession.setPositionState?.({duration, position: Math.min(Math.max(0,position),duration), playbackRate: audio.playbackRate});
  } catch {}
  saveSession();
}
function updateRows() {
  const row=renderedRows.get(player.track?.id)||null;
  if(selectedRow && selectedRow!==row){
    selectedRow.classList.remove('selected');selectedRow.setAttribute('aria-current','false');
    const end=selectedRow.querySelector('.track-end');
    if(end && end.dataset.icon!=='play'){end.dataset.icon='play';end.innerHTML=svg('play');}
  }
  selectedRow=row;
  if(row){
    row.classList.add('selected');row.setAttribute('aria-current','true');
    const end=row.querySelector('.track-end'),name=player.intent?'pause':'play';
    if(end&&end.dataset.icon!==name){end.dataset.icon=name;end.innerHTML=svg(name);}
  }
}
const player = new Player(audio, {
  createStandby: ios ? null : () => {const element=new Audio();element.preload='none';element.playsInline=true;return element;},
  allowPreload,
  onAudioChange(element){ audio=element; },
  resolveTrack(track){return trackMap.get(track.id)||track;},

  onState(state, message) {
    const playing = player.intent;
    for (const id of ['miniPlayBtn', 'fullPlayBtn']) {
      setIcon($(id), playing ? 'pause' : 'play'); $(id).setAttribute('aria-label', playing ? 'Duraklat' : 'Çal');
    }
    const labels = { idle:'Hazır', loading:'Yükleniyor', playing:'Çalıyor', buffering:'Bağlanıyor', paused:'Duraklatıldı', ended:'Sıra bitti', error:'Ses hatası' };
    $('audioStatus').dataset.state = state; $('audioStatus').textContent = labels[state] || 'Hazır';
    $('fullStatus').textContent = message; $('retryPlayback').hidden = state !== 'error';
    if ('mediaSession' in navigator) try { navigator.mediaSession.playbackState = state === 'playing' ? 'playing' : player.track ? 'paused' : 'none'; } catch {}
    updateRows(); updateManager?.updatePlaybackMessage();
    if (['paused','ended','error'].includes(state)) saveSession(true);
    if (state === 'error') toast(message);
  },
  onTrack(track) {
    for (const prefix of ['mini','full']) {
      $(prefix + 'Title').textContent = track.title; $(prefix + 'Artist').textContent = track.artist;
      artwork($(prefix + 'Thumb'), track.thumb);
    }
    $('miniPlayer').hidden = false; $('lyricsLines').textContent = track.lyrics || 'Bu kayıt için şarkı sözü eklenmemiş.';
    updateFavoriteButton(); mediaMetadata(track); updateRows();
  },
  onQueue() { saveSession(true); },
  onProgress: updateProgress
});
navigator.connection?.addEventListener?.('change',()=>{if(player.prepared&&!allowPreload(player.prepared.track))player.dropPrepared();});
mediaHandlers();
const savedOptions = readSetting('playerOptions', {}) || {};
player.setShuffle(!!savedOptions.shuffle); player.setRepeat(savedOptions.repeat);
function renderOptions() {
  $('shuffleBtn').setAttribute('aria-pressed', String(player.shuffle));
  $('repeatBtn').setAttribute('aria-pressed', String(player.repeat !== 0));
  $('repeatBtn').setAttribute('aria-label', ['Tekrar kapalı','Bir şarkıyı tekrarla','Tüm sırayı tekrarla'][player.repeat]);
  $('repeatOne').hidden = player.repeat !== 1;
  writeSetting('playerOptions', {shuffle:player.shuffle, repeat:player.repeat});
}
renderOptions();
function showTab(tab) {
  if (!['discover','friends','library'].includes(tab)) return;
  visibleTab = tab;
  for (const name of ['discover','friends','library']) $('tab-' + name).hidden = name !== tab;
  document.querySelectorAll('.nav-tab').forEach(btn => {
    const active = btn.dataset.tab === tab; btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current','page'); else btn.removeAttribute('aria-current');
  });
  $('mainScroll').scrollTop = 0;
}
document.querySelectorAll('.nav-tab').forEach(btn => btn.onclick = () => showTab(btn.dataset.tab));
document.querySelector('.brand').onclick = event => { event.preventDefault(); showTab('discover'); };
function renderGenres() {
  const genres = new Map([['','Tümü']]);
  for (const track of tracks) { const label = track.genre.trim(); if (label && !genres.has(normalize(label))) genres.set(normalize(label), label); }
  if (!genres.has(activeGenre)) activeGenre = '';
  const fragment = document.createDocumentFragment();
  genres.forEach((label, value) => {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label; button.dataset.genre = value;
    button.classList.toggle('active', value === activeGenre); button.setAttribute('aria-pressed', String(value === activeGenre));
    fragment.append(button);
  });
  $('genres').replaceChildren(fragment);
}
$('genres').onclick = event => {
  const btn = event.target.closest('button[data-genre]'); if (!btn) return;
  activeGenre = btn.dataset.genre; renderGenres(); performSearch();
};
function rebuild() {
  const unique = new Map();
  for (const track of [...catalog,...imported,...local]) unique.set(track.id,track);
  trackMap=unique; tracks = [...unique.values()]; index = makeIndex(tracks);
  $('libraryCount').textContent = tracks.length + ' şarkı'; updateFavoriteButton(true); renderGenres(); performSearch();
  if (!restored && (localLoaded || catalogLoaded)) {
    const selected=unique.get(initialSession?.trackId);
    if(!selected && !player.track && !(localLoaded&&catalogLoaded))return;
    restored = true;
    if (!player.track && initialSession?.trackId) {
      if (selected) {
        const queue = safeArray(initialSession.queue).map(id => unique.get(id)).filter(Boolean);
        if (!queue.some(t => t.id === selected.id)) queue.push(selected);
        player.playList(queue, queue.findIndex(t => t.id === selected.id), false, Number(initialSession.position) || 0);
        const ids=safeArray(initialSession.queue);
        if(!localLoaded||!catalogLoaded)pendingQueueRestore={ids,queue:player.queue,trackId:selected.id};
      }
    }
    initialSession = null;
  }
  if(pendingQueueRestore&&localLoaded&&catalogLoaded){
    const pending=pendingQueueRestore;pendingQueueRestore=null;
    if(player.queue===pending.queue&&player.track?.id===pending.trackId&&!player.intent){
      const queue=pending.ids.map(id=>unique.get(id)).filter(Boolean);
      if(!queue.some(t=>t.id===pending.trackId))queue.push(player.track);
      player.dropPrepared();player.queue=queue;player.index=queue.findIndex(t=>t.id===pending.trackId);
      player.shuffleHistory=[];player.shuffleRemaining=[];saveSession(true);
    }
  }
}
function createRow(track) {
  const row = document.createElement('button'); row.className = 'track'; row.type = 'button'; row.dataset.id = track.id;
  const image = document.createElement('img'); image.alt = ''; image.width = 44; image.height = 44; image.loading = 'lazy'; image.decoding = 'async'; artwork(image, track.thumb);
  const info = document.createElement('span'); info.className = 'track-text';
  const title = document.createElement('strong'); title.textContent = track.title;
  const artist = document.createElement('small'); artist.textContent = track.artist + (track.album ? ' · ' + track.album : '');
  info.append(title, artist);
  const end = document.createElement('span'); end.className = 'track-end'; end.dataset.icon = 'play'; end.innerHTML = svg('play');
  row.append(image, info, end); return row;
}
function renderResults(append = false) {
  const start = append ? $('songsList').children.length : 0;
  const fragment = document.createDocumentFragment();
  if(!append){renderedRows=new Map();selectedRow=null;}
  for (const track of results.slice(start,limit)){const row=createRow(track);renderedRows.set(track.id,row);fragment.append(row);}
  if (append) $('songsList').append(fragment); else $('songsList').replaceChildren(fragment);
  $('moreResults').hidden = results.length <= limit;
  $('moreResults').textContent = 'Daha fazla göster (' + Math.max(0,results.length - limit) + ' kaldı)';
  $('songCountBadge').textContent = results.length + ' şarkı';
  $('listTitle').textContent = onlyFavorites ? 'Beğenilen şarkılar' : $('searchInput').value.trim() ? 'Arama sonuçları' : 'Şarkılar';
  $('emptyState').hidden = results.length > 0 || !localLoaded || !catalogLoaded;
  const filtered = !!$('searchInput').value.trim() || !!activeGenre || onlyFavorites;
  $('emptyTitle').textContent = filtered ? 'Eşleşen şarkı bulunamadı' : 'Müzik kitaplığını oluştur';
  $('emptyText').textContent = filtered ? 'Başka bir şarkı, sanatçı veya albüm adı dene.' : 'Telefonundaki veya bilgisayarındaki ses dosyalarını ekle. Şarkıların burada görünecek.';
  $('emptyImport').hidden = filtered;
  $('clearSearch').hidden = !filtered;
  updateRows();
}
function performSearch() {
  clearTimeout(searchTimer); limit = PAGE_SIZE;
  results = searchIndex(index, $('searchInput').value, {genre:activeGenre, favorites:onlyFavorites ? favorites : null});
  renderResults();
}
$('searchForm').onsubmit = event => { event.preventDefault(); performSearch(); };
$('searchInput').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(performSearch, 180); });
$('clearSearch').onclick = () => { onlyFavorites = false; activeGenre = ''; $('searchInput').value = ''; renderGenres(); performSearch(); };
$('moreResults').onclick = () => { limit += PAGE_SIZE; renderResults(true); };
$('songsList').onclick = event => {
  const row = event.target.closest('button[data-id]'); if (!row) return;
  if (row.dataset.id === player.track?.id) { player.toggle(); return; }
  const clicked = results.findIndex(t => t.id === row.dataset.id);
  if (clicked >= 0) player.playList(results, clicked);
};
$('showFavorites').onclick = () => { onlyFavorites = true; activeGenre = ''; $('searchInput').value = ''; showTab('discover'); renderGenres(); performSearch(); };
$('showAll').onclick = () => { onlyFavorites = false; activeGenre = ''; $('searchInput').value = ''; showTab('discover'); renderGenres(); performSearch(); };
function showPlayer(show) {
  fullVisible = show; $('fullPlayer').hidden = !show;
  $('openPlayer').setAttribute('aria-expanded', String(show));
  if (show) $('closeFullPlayerBtn').focus({preventScroll:true}); else $('openPlayer').focus({preventScroll:true});
}
$('openPlayer').onclick = () => showPlayer(true);
$('closeFullPlayerBtn').onclick = () => showPlayer(false);
document.addEventListener('keydown', event => { if (event.key === 'Escape' && fullVisible) showPlayer(false); });
$('toggleLyricsBtn').onclick = () => {
  const visible = $('lyricsContainer').hidden;
  $('lyricsContainer').hidden = !visible; $('coverContainer').hidden = visible;
  $('toggleLyricsBtn').setAttribute('aria-pressed', String(visible));
};
$('miniPlayBtn').onclick = $('fullPlayBtn').onclick = () => player.toggle();
$('miniNextBtn').onclick = $('nextBtn').onclick = () => player.next();
$('prevBtn').onclick = () => player.prev();
$('retryPlayback').onclick = () => player.retry();
$('shuffleBtn').onclick = () => { player.setShuffle(!player.shuffle); renderOptions(); };
$('repeatBtn').onclick = () => { player.setRepeat((player.repeat + 1) % 3); renderOptions(); };
$('likeBtn').onclick = () => {
  if (!player.track) return;
  if (favorites.has(player.track.id)) favorites.delete(player.track.id); else favorites.add(player.track.id);
  writeSetting('favorites',[...favorites]); updateFavoriteButton(true); if (onlyFavorites) performSearch();
};
$('seekSlider').addEventListener('input', () => {
  dragging = true;
  if (Number.isFinite(audio.duration)) $('currentTime').textContent = formatTime(audio.duration * Number($('seekSlider').value) / 1000);
});
const commitSeek = () => {
  if (!dragging) return; dragging = false; player.seek(audio.duration * Number($('seekSlider').value) / 1000); saveSession(true);
};
$('seekSlider').addEventListener('change', commitSeek);
$('seekSlider').addEventListener('pointercancel', () => { dragging = false; player.progress(true); });
$('seekSlider').addEventListener('blur', commitSeek);
function openFiles() { $('fileInput').click(); }
$('emptyImport').onclick = $('importBtn').onclick = openFiles;
$('fileInput').onchange = async () => {
  const files = Array.from($('fileInput').files || []).filter(f => f.size && (f.type.startsWith('audio/') || /\.(mp3|m4a|aac|wav|flac|ogg|opus|webm|aiff)$/i.test(f.name)));
  $('fileInput').value = '';
  if (!files.length) { toast('Geçerli bir ses dosyası seç.'); return; }
  if (importingFiles) { toast('Önce mevcut dosya ekleme işleminin bitmesini bekle.'); return; }
  importingFiles = true;
  const existing = new Set(local.map(t => t.id)), pending = [];
  for (const file of files) {
    const basic = localTrack(file);
    if (!existing.has(basic.id)) { existing.add(basic.id); pending.push(file); }
  }
  if (!pending.length) { importingFiles = false; toast('Bu dosyalar zaten kitaplıkta.'); return; }
  const fresh = [];
  toast('Dosyalar ve şarkı bilgileri okunuyor…');
  for (let i = 0; i < pending.length; i += 8) {
    fresh.push(...await Promise.all(pending.slice(i, i + 8).map(async file => localTrack(file, await readAudioMetadata(file)))));
  }
  let saved = true;
  try { await putTracks(fresh); }
  catch { saved = false; $('storageNote').textContent = 'Tarayıcı depolaması dolu veya kapalı. Yeni dosyalar yalnızca bu oturumda bulunacak.'; }
  const freshIds = new Set(fresh.map(t => t.id));
  local = [...local.filter(t => !freshIds.has(t.id)),...fresh];
  importingFiles = false;
  rebuild(); onlyFavorites = false; activeGenre = ''; $('searchInput').value = ''; renderGenres(); performSearch(); showTab('discover');
  toast(fresh.length + ' şarkı eklendi' + (saved ? '.' : ' (yalnızca bu oturum).'));
};
$('importCatalogBtn').onclick = () => $('catalogInput').click();
$('catalogInput').onchange = async () => {
  const file = $('catalogInput').files?.[0]; $('catalogInput').value = ''; if (!file) return;
  try {
    if (file.size > 8 * 1024 * 1024) throw new Error('Katalog çok büyük.');
    const parsed = parseCatalog(JSON.parse(await file.text()), location.href, 'import', true);
    if (!parsed.length) throw new Error('Geçerli HTTPS ses bağlantısı bulunamadı.');
    const persist = parsed.map(t => ({...t})); await putTracks(persist);
    imported = [...imported.filter(t => !persist.some(p => p.id === t.id)), ...persist]; rebuild(); toast(parsed.length + ' katalog kaydı eklendi.');
  } catch (error) { toast(error.message || 'Katalog içe aktarılamadı.'); }
};
async function fetchCatalog(manual = false) {
  const generation = ++catalogGeneration;
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 8000);
  if (manual) { $('catalogStatus').hidden = false; $('catalogStatus').textContent = 'Katalog yenileniyor…'; }
  try {
    const response = await fetch('./catalog.json', {cache:'no-store',signal:controller.signal});
    if (!response.ok) throw new Error('Katalog okunamadı.');
    const parsed = parseCatalog(await response.json(), response.url);
    if (generation !== catalogGeneration) return;
    catalog = parsed; $('catalogStatus').hidden = true;
    if (manual) toast('Katalog güncellendi. ' + parsed.length + ' şarkı.');
  } catch {
    if (generation !== catalogGeneration) return;
    $('catalogStatus').hidden = false; $('catalogStatus').textContent = 'Yayınlanan katalog alınamadı. Yerel kitaplığını kullanmaya devam edebilirsin.';
    if (manual) toast('Katalog yenilenemedi.');
  } finally {
    clearTimeout(timeout);
    if (generation === catalogGeneration) { catalogLoaded = true; rebuild(); }
  }
}
$('refreshCatalog').onclick = () => fetchCatalog(true);
readLocalTracks().then(rows => {
  local = [...new Map([...rows.filter(t => t.kind === 'local' && t.blob), ...local].map(t => [t.id,t])).values()];
  imported = [...imported, ...rows.filter(t => t.kind === 'remote')];
}).catch(() => { $('storageNote').textContent = 'Tarayıcı depolaması kullanılamıyor. Dosyalar geçici olarak eklenebilir.'; })
  .finally(() => { localLoaded = true; rebuild(); });
fetchCatalog();
window.addEventListener('pagehide', () => saveSession(true));
document.addEventListener('visibilitychange', () => {
  if (document.hidden){saveSession(true);player.dropPrepared();} else {player.progress(true);player.lastPreloadCheck=0;player.maybePrepare();}
});
updateManager = setupUpdates({ beforeReload: () => { saveSession(true); player.pause(); }, isPlaying: () => player.intent, toast });
