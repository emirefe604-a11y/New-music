import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseId3, readAudioMetadata } from '../web/metadata.js';
import { localTrack } from '../web/core.js';
test('MP3 ID3v2 titles, artists and albums are searchable metadata',async()=>{
  const frames=[];
  for (const [key,value] of [['TIT2','Işık'],['TPE1','Çağrı'],['TALB','Güneş']]) {
    const data=Buffer.concat([Buffer.from([3]),Buffer.from(value,'utf8')]);
    const frame=Buffer.alloc(10);frame.write(key);frame.writeUInt32BE(data.length,4);frames.push(frame,data);
  }
  const body=Buffer.concat(frames),header=Buffer.alloc(10);header.write('ID3');header[3]=3;
  header[8]=(body.length>>7)&127;header[9]=body.length&127;
  const tag=Buffer.concat([header,body]);
  assert.deepEqual(parseId3(tag),{title:'Işık',artist:'Çağrı',album:'Güneş'});
  const file=new File([tag],'unknown.mp3',{type:'audio/mpeg'});
  const track=localTrack(file,await readAudioMetadata(file));
  assert.equal(track.title,'Işık');assert.equal(track.artist,'Çağrı');
});
test('malformed tags fall back safely',()=>{
  assert.deepEqual(parseId3(new Uint8Array([1,2,3])),{});
  assert.deepEqual(parseId3(Buffer.from('ID3\x03\x00\x80\x00\x00\x00\x00')),{});
});
