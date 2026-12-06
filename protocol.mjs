// Wire format: github.com/Builty/TonexOneController, source/main/usb_tonex.c.
export function crc(bytes) {
  let value=65535;
  for(const byte of bytes){
    value^=byte;
    for(let bit=0;bit<8;bit++) value=(value>>>1)^(value&1?0x8408:0);
  }
  return value^65535;
}
export function frame(bytes){
  const sum=crc(bytes), wire=[126];
  for(const byte of [...bytes,sum&255,sum>>>8]){
    if(byte===125||byte===126) wire.push(125,byte^32);
    else wire.push(byte);
  }
  return Uint8Array.from([...wire,126]);
}
export class Decoder {
  bytes=null;
  escaped=false;
  feed(chunk,receive){
    for(const byte of chunk){
      if(byte===126){
        const packet=this.bytes, valid=!this.escaped;
        this.bytes=[];
        this.escaped=false;
        if(valid&&packet?.length>=5){
          const high=packet.pop(), low=packet.pop();
          if(crc(packet)===(high<<8|low)) receive(Uint8Array.from(packet));
        }
      } else if(this.bytes){
        if(this.bytes.length>=65536) this.bytes=null;
        else if(this.escaped){this.bytes.push(byte^32);this.escaped=false;}
        else if(byte===125) this.escaped=true;
        else this.bytes.push(byte);
      }
    }
  }
}
const address=index=>index<128?[index]:[128,index];
export const hello=[185,3,0,130,4,0,128,16,1,185,2,2,16];
export const state=[185,3,0,130,6,0,128,16,3,185,2,129,1,2,16];
export const select=index=>[185,3,129,1,2,130,4,0,128,16,3,185,2,...address(index),0];
export const details=(index,full=0)=>[185,3,129,0,2,130,6,0,128,16,3,185,4,16,1,...address(index),full?1:0];
export function scanStrings(bytes,min=3){
  const out=[];let start=-1;const dec=new TextDecoder();
  for(let i=0;i<=bytes.length;i++){
    const b=bytes[i];
    const printable=i<bytes.length&&b>=32&&b<=126;
    if(printable){ if(start<0) start=i; }
    else if(start>=0){
      if(i-start>=min) out.push({o:start,s:dec.decode(bytes.subarray(start,i))});
      start=-1;
    }
  }
  return out;
}
export function toHex(bytes,max=4096){
  const head=bytes.subarray(0,Math.min(max,bytes.length));
  return Array.from(head,(b)=>b.toString(16).padStart(2,'0')).join(' ');
}
export function stringsOf(bytes,min=4){const out=[];let cur=[];const dec=new TextDecoder();for(const b of bytes){if(b>=32&&b<=126){cur.push(b);}else{if(cur.length>=min)out.push(dec.decode(Uint8Array.from(cur)));cur=[];}}if(cur.length>=min)out.push(dec.decode(Uint8Array.from(cur)));return out;}
export function parameter(index,value){
  const number=new DataView(new ArrayBuffer(4));
  number.setFloat32(0,value,true);
  return [185,3,129,7,2,130,10,0,128,16,3,185,4,2,0,index,136,...new Uint8Array(number.buffer)];
}
export function parsePreset(bytes){
  function after(marker){
    const offset=bytes.findIndex((_,pos)=>marker.every((byte,i)=>bytes[pos+i]===byte));
    return offset<0?-1:offset+marker.length;
  }
  const start=after([185,4,185,2,188,33]);
  const name=start<0?'':new TextDecoder().decode(bytes.slice(start,start+32)).split('\0')[0].trim();
  const values=[], view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  for(let pos=after([186,3,186,109]);pos>=0&&pos+5<=bytes.length&&bytes[pos]===136;pos+=5){
    values.push(view.getFloat32(pos+1,true));
  }
  return {name,values};
}
