import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, parseCatalog, makeIndex, searchIndex, formatTime, localTrack } from '../web/core.js';
const items = [
  {id:'1',title:'Işık Gibi',artist:'Çağrı Öztürk',album:'Güneş',genre:'Türkçe'},
  {id:'2',title:'Gölge',artist:'Işık Kaya',album:'Gece',genre:'Pop'},
  {id:'3',title:'İstanbul',artist:'Deniz',album:'Şehir',genre:'Türkçe'},
];
const index = makeIndex(items);
test('Turkish accents, uppercase and multi-token search', () => {
  assert.equal(normalize('IŞIK, ÇaĞrı İSTANBUL'), 'isik cagri istanbul');
  assert.deepEqual(searchIndex(index,'ISIK cagri').map(t=>t.id),['1']);
  assert.deepEqual(searchIndex(index,'istanbul').map(t=>t.id),['3']);
  assert.deepEqual(searchIndex(index,'gunes').map(t=>t.id),['1']);
});
test('empty result, ranking, genre and favorite filters', () => {
  assert.deepEqual(searchIndex(index,'yok'),[]);
  assert.deepEqual(searchIndex(index,'isik').map(t=>t.id),['1','2']);
  assert.deepEqual(searchIndex(index,'',{genre:'Turkce',favorites:new Set(['3'])}).map(t=>t.id),['3']);
  assert.deepEqual(searchIndex(index,'').map(t=>t.id),['1','2','3']);
});
test('catalog sanitizes schemes and deduplicates ids, Pages-relative paths', () => {
  const out=parseCatalog({tracks:[
    {id:'1',title:'A',audioUrl:'media/a.wav'}, {id:'1',title:'Duplicate',audioUrl:'media/b.wav'},
    {title:'Bad',audioUrl:'javascript:alert(1)'}, {title:'Bad',audioUrl:'http://evil.invalid/foo'},
    {title:'B',audioUrl:'https://example.invalid/a',thumb:'javascript:alert(1)'}
  ]},'https://example.github.io/project/catalog.json');
  assert.equal(out.length,2); assert.equal(out[0].url,'https://example.github.io/project/media/a.wav');
  assert.equal(out[1].thumb,'./assets/icon-512.png');
  assert.throws(()=>parseCatalog({},'https://example.invalid/'));
});
test('local track derives metadata from file name; time handles nonfinite', () => {
  const f=new File(['a'],'Çağrı - Işık.mp3',{type:'audio/mpeg',lastModified:42});
  const t=localTrack(f); assert.equal(t.artist,'Çağrı'); assert.equal(t.title,'Işık');
  assert.equal(t.id,localTrack(f).id);
  assert.equal(formatTime(Infinity),'--:--'); assert.equal(formatTime(3671),'1:01:11');
});
