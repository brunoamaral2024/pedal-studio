import {midiCommands} from './midi.mjs?v=10';

const ccNames=new Map(midiCommands.map(({cc,name})=>[cc,name]));
const serviceId='03b80e5a-ede8-4b33-a751-6ce34ec4c700';
const characteristicId='7772e5db-3868-4112-a1a9-f2669d106bf3';
const messageSize=status=>{
  if(status<0x80||status>=0xf0) return 0;
  return (status&0xe0)===0xc0?2:3;
};

export function describeMidi(bytes){
  const [status,number,value]=bytes;
  const type=status&0xf0;
  const channel='Canal '+((status&15)+1);
  if(status===0xf8) return null; // Clock can arrive dozens of times per second.
  if(!messageSize(status)||bytes.length<messageSize(status)) return null;
  if(type===0xb0){
    return channel+' · CC '+number+' · valor '+value+(ccNames.has(number)?' · '+ccNames.get(number):'');
  }
  if(type===0xc0) return channel+' · Program Change · PC '+number;
  if(type===0x80||type===0x90) return channel+' · Nota '+number+' · '+(type===0x80||value===0?'solta':'velocidade '+value);
  if(type===0xe0) return channel+' · Pitch bend · '+((value<<7|number)-8192);
  if(type===0xd0) return channel+' · Pressão do canal · '+number;
  if(type===0xa0) return channel+' · Pressão da nota '+number+' · valor '+value;
  return null;
}

// BLE MIDI channel messages carry timestamp bytes between messages.
export function parseBleMidi(data){
  const messages=[];
  if(data.length<3||(data[0]&0xc0)!==0x80) return messages;
  let running=0;
  for(let cursor=1;cursor<data.length;){
    if(data[cursor]<0x80) break;
    cursor++;
    let status=running;
    if(data[cursor]>=0x80){
      status=data[cursor++];
      if(status>=0xf8) continue;
      if(status>=0xf0) break; // Ignore system messages and vendor configuration payloads.
      running=status;
    }
    const size=messageSize(status);
    const end=cursor+size-1;
    if(!size||end>data.length) break;
    const payload=data.slice(cursor,end);
    if(payload.some(byte=>byte>=0x80)) break;
    messages.push([status,...payload]);
    cursor=end;
  }
  return messages;
}

export function initMidiMonitor(){
  const $=id=>document.getElementById(id);
  let access,device,characteristic,pending=false;
  const history=[];
  const usbInputs=new Map();
  const status=text=>{$('monitor-status').textContent=text;};
  function render(){
    $('monitor-last').textContent=history[0]??'Nenhum comando recebido.';
    $('monitor-history').replaceChildren(...history.slice(1).map(text=>{
      const item=document.createElement('li');
      item.textContent=text;
      return item;
    }));
    $('monitor-usb').disabled=pending||Boolean(access||device);
    $('monitor-ble').disabled=pending||Boolean(access||device);
    $('monitor-stop').disabled=pending||!access&&!device;
  }
  function receive(bytes){
    const text=describeMidi(bytes);
    if(!text) return;
    history.unshift(text);
    if(history.length>12) history.pop();
    render();
  }
  function onMidi(event){receive(event.data);}
  function syncInputs(){
    for(const port of usbInputs.values()) port.removeEventListener('midimessage',onMidi);
    usbInputs.clear();
    for(const input of access.inputs.values()){
      if(input.state==='disconnected') continue;
      input.addEventListener('midimessage',onMidi);
      usbInputs.set(input.id,input);
    }
    status(usbInputs.size?'Ouvindo '+usbInputs.size+' entrada(s) MIDI. Pise no botão para testar.':'Nenhuma entrada MIDI. Conecte o controlador por USB ou use Bluetooth.');
  }
  function onBle(event){
    const value=event.target.value;
    const bytes=new Uint8Array(value.buffer,value.byteOffset,value.byteLength);
    for(const message of parseBleMidi(bytes)) receive(message);
  }
  function resetBle(){
    characteristic?.removeEventListener('characteristicvaluechanged',onBle);
    device?.removeEventListener('gattserverdisconnected',onDisconnect);
    if(device?.gatt.connected) device.gatt.disconnect();
    characteristic=null;
    device=null;
  }
  function onDisconnect(){resetBle();status('Controlador Bluetooth desconectado.');render();}
  async function start(connect){
    if(pending||access||device) return;
    pending=true;
    render();
    try{await connect();}
    catch(error){
      resetBle();
      status(error.name==='NotFoundError'?'Nenhum dispositivo selecionado.':error.message);
    }finally{pending=false;render();}
  }
  $('monitor-usb').onclick=()=>start(async()=>{
    if(!navigator.requestMIDIAccess) throw Error('Web MIDI não está disponível neste navegador.');
    access=await navigator.requestMIDIAccess();
    access.addEventListener('statechange',syncInputs);
    syncInputs();
  });
  $('monitor-ble').onclick=()=>start(async()=>{
    if(!navigator.bluetooth) throw Error('Web Bluetooth não está disponível. Abra o site diretamente no Chrome do Android.');
    device=await navigator.bluetooth.requestDevice({filters:[{services:[serviceId]},{namePrefix:'FootCtrl'},{namePrefix:'CHOCOLATE'},{namePrefix:'Chocolate'}],optionalServices:[serviceId]});
    device.addEventListener('gattserverdisconnected',onDisconnect);
    const server=await device.gatt.connect();
    const service=await server.getPrimaryService(serviceId);
    characteristic=await service.getCharacteristic(characteristicId);
    characteristic.addEventListener('characteristicvaluechanged',onBle);
    await characteristic.startNotifications();
    status('Ouvindo '+(device.name||'controlador Bluetooth')+'. Pise no botão para testar.');
  });
  $('monitor-stop').onclick=()=>{
    if(access){
      access.removeEventListener('statechange',syncInputs);
      for(const input of usbInputs.values()) input.removeEventListener('midimessage',onMidi);
      usbInputs.clear();
      access=null;
    }
    resetBle();
    status('Monitor desligado.');
    render();
  };
  $('monitor-clear').onclick=()=>{history.length=0;render();};
  render();
}
