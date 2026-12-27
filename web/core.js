// Pure catalog/search functions; no provider scraping or media resolution.
export const FALLBACK_ART = './assets/icon-512.png';
export const PAGE_SIZE = 40;
export function normalize(value = '') {
  return String(value).toLocaleLowerCase('tr').normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
export function trackKey(track) { return track.id; }
function safeUrl(value, base, allowData = false) {
  if (!value || typeof value !== 'string') return '';
  try {
    const url = new URL(value, base);
    const same = url.origin === new URL(base).origin;
    if (url.protocol === 'https:' || (same && url.protocol === 'http:') ||
      (allowData && /^data:image\/(png|jpeg|webp);base64,/i.test(value))) return url.href;
  } catch {}
  return '';
}
export function parseCatalog(input, base, prefix = 'catalog', absoluteOnly = false) {
  const rows = Array.isArray(input) ? input : input?.tracks;
  if (!Array.isArray(rows)) throw new Error('Katalog bir tracks dizisi içermeli.');
  if (rows.length > 20000) throw new Error('Katalog en fazla 20.000 parça içerebilir.');
  const result = [], ids = new Set();
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const path = raw.audioUrl || raw.url;
    if (absoluteOnly && !/^https?:\/\//i.test(path || '')) continue;
    const url = safeUrl(path, base);
    const title = String(raw.title || '').trim().slice(0, 300);
    if (!url || !title) continue;
    const id = prefix + ':' + String(raw.id || url).slice(0, 1500);
    if (ids.has(id)) continue;
    ids.add(id);
    result.push({
      id, title, artist: String(raw.artist || 'Bilinmeyen sanatçı').slice(0, 300),
      album: String(raw.album || '').slice(0, 300), genre: String(raw.genre || '').slice(0, 100),
      url, thumb: safeUrl(raw.artwork || raw.thumb, base, true) || FALLBACK_ART,
      lyrics: typeof raw.lyrics === 'string' ? raw.lyrics.slice(0, 40000) : '',
      kind: 'remote'
    });
  }
  return result;
}
export function localTrack(file, metadata = {}) {
  const name = file.name.replace(/\.[^.]+$/, '').trim();
  const parts = name.split(/\s+-\s+/);
  return {
    id: 'local:' + JSON.stringify([file.name, file.size, file.lastModified]),
    title: metadata.title || (parts.length > 1 ? parts.slice(1).join(' - ') : name || 'İsimsiz kayıt'),
    artist: metadata.artist || (parts.length > 1 ? parts[0] : 'Yerel kayıt'), album: metadata.album || '', genre: metadata.genre || '',
    thumb: FALLBACK_ART, kind: 'local', blob: file
  };
}
export function makeIndex(tracks) {
  return tracks.map(track => {
    const title = normalize(track.title), artist = normalize(track.artist), album = normalize(track.album);
    return { track, title, artist, album, genre: normalize(track.genre), text: [title, artist, album, normalize(track.genre)].join(' ') };
  });
}
export function searchIndex(index, query = '', { genre = '', favorites = null } = {}) {
  const q = normalize(query), g = normalize(genre), tokens = q.split(' ').filter(Boolean);
  const matches = [];
  for (const row of index) {
    if ((g && row.genre !== g) || (favorites && !favorites.has(row.track.id))) continue;
    if (!tokens.every(t => row.text.includes(t))) continue;
    let score = 0;
    if (q) {
      if (row.title === q) score += 160;
      else if (row.title.startsWith(q)) score += 85;
      else if (row.title.includes(q)) score += 55;
      if (row.artist === q) score += 100;
      else if (row.artist.startsWith(q)) score += 50;
      else if (row.artist.includes(q)) score += 35;
      for (const token of tokens) score += row.title.includes(token) ? 8 : row.artist.includes(token) ? 6 : 2;
    }
    matches.push({ track: row.track, score });
  }
  if (q) matches.sort((a,b) => b.score - a.score);
  return matches.map(row => row.track);
}
export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  const whole = Math.floor(seconds), s = whole % 60, m = Math.floor(whole / 60) % 60, h = Math.floor(whole / 3600);
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(s).padStart(2, '0');
}
