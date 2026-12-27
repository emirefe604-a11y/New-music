// Read bounded MP3 tags without decoding or uploading any media.
const CAP = 256 * 1024;
const syncSafe = (v, i) => ((v[i]&127)<<21)|((v[i+1]&127)<<14)|((v[i+2]&127)<<7)|(v[i+3]&127);
const uint32 = (v,i) => new DataView(v.buffer,v.byteOffset,v.byteLength).getUint32(i);
const ascii = (v,start,end) => String.fromCharCode(...v.subarray(start,end));
function text(bytes) {
  if (bytes.length < 2) return '';
  const encoding = bytes[0], data=bytes.subarray(1);
  let label = ['windows-1252','utf-16le','utf-16be','utf-8'][encoding];
  if (!label) return '';
  if (encoding===1 && data[0]===0xfe && data[1]===0xff) label='utf-16be';
  try { return new TextDecoder(label).decode(data).split('\0')[0].trim().slice(0,300); } catch { return ''; }
}
export function parseId3(bytes) {
  if (bytes.length < 10 || ascii(bytes,0,3)!=='ID3' || ![2,3,4].includes(bytes[3])) return {};
  const version=bytes[3], flags=bytes[5];
  // Unsynchronized/compressed tags require extra transforms. Keep filename fallback.
  if (flags&0x80 || (version===2 && flags&0x40)) return {};
  const end=Math.min(bytes.length,10+syncSafe(bytes,6)); let pos=10;
  if (version>=3 && flags&0x40 && pos+4<=end) {
    pos+=version===3?4+uint32(bytes,pos):syncSafe(bytes,pos);
  }
  const names={TT2:'title',TIT2:'title',TP1:'artist',TPE1:'artist',TAL:'album',TALB:'album',TCO:'genre',TCON:'genre'};
  const result={};
  while(pos+(version===2?6:10)<=end) {
    const length=version===2?3:4, id=ascii(bytes,pos,pos+length); if(!/^[A-Z0-9]+$/.test(id)) break;
    const size=version===2?(bytes[pos+3]<<16)|(bytes[pos+4]<<8)|bytes[pos+5]:version===3?uint32(bytes,pos+4):syncSafe(bytes,pos+4);
    const frameHeader=version===2?6:10;
    const frameFlags=version===2?0:bytes[pos+9];
    pos+=frameHeader;
    if(size<=0||pos+size>end)break;
    if(names[id] && !frameFlags) {const value=text(bytes.subarray(pos,pos+size));if(value)result[names[id]]=value;}
    pos+=size;
  }
  return result;
}
export async function readAudioMetadata(file) {
  if (!/\.mp3$/i.test(file.name) && file.type !== 'audio/mpeg') return {};
  try {
    const head=new Uint8Array(await file.slice(0,Math.min(CAP,file.size)).arrayBuffer());
    const tags=parseId3(head);
    if (tags.title && tags.artist) return tags;
    if(file.size>=128) {
      const tail=new Uint8Array(await file.slice(file.size-128).arrayBuffer());
      if (ascii(tail,0,3)==='TAG') {
        const decoder=new TextDecoder('windows-1252');
        for(const [key,start,end] of [['title',3,33],['artist',33,63],['album',63,93]]) {
          const value=decoder.decode(tail.subarray(start,end)).replace(/\0/g,'').trim();
          if(!tags[key]&&value)tags[key]=value;
        }
      }
    }
    return tags;
  } catch { return {}; }
}
