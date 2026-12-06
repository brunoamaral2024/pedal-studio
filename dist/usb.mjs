import {Decoder,frame} from './protocol.mjs?v=10';
const filter={vendorId:0x1963,productId:0x0068};
export class ReplyTimeout extends Error {}
const stages=new Map([[2,'identificação'],[0x301,'estado da pedaleira'],[0x304,'leitura do preset']]);

export async function openTransport(){
  if(navigator.usb&&(/Android/i.test(navigator.userAgent)||!navigator.serial)){
    const usb=await navigator.usb.requestDevice({filters:[filter]});
    try{
      await usb.open();
      if(!usb.configuration) await usb.selectConfiguration(1);
      const data=usb.configuration.interfaces.find(({alternate})=>['in','out'].every(direction=>alternate.endpoints.some(ep=>ep.direction===direction&&ep.endpointNumber===7&&ep.type==='bulk')));
      if(!data) throw Error('Interface de controle da TONEX não encontrada.');
      const input=data.alternate.endpoints.find(ep=>ep.direction==='in'&&ep.endpointNumber===7);
      await usb.claimInterface(0);
      if(data.interfaceNumber!==0) await usb.claimInterface(data.interfaceNumber);
      const setup={requestType:'class',recipient:'interface',value:0,index:0};
      const coding=await usb.controlTransferOut({...setup,request:32},Uint8Array.of(0,194,1,0,0,0,8));
      const lines=await usb.controlTransferOut({...setup,request:34,value:3});
      if(coding.status!=='ok'||lines.status!=='ok') throw Error('A TONEX recusou a configuração USB.');
      return {
        label:'WebUSB',
        async read(){
          const result=await usb.transferIn(input.endpointNumber,input.packetSize);
          if(result.status!=='ok') throw Error('Falha na leitura USB.');
          return new Uint8Array(result.data.buffer,result.data.byteOffset,result.data.byteLength);
        },
        async write(bytes){
          const result=await usb.transferOut(7,bytes);
          if(result.status!=='ok'||result.bytesWritten!==bytes.length) throw Error('Falha no envio USB.');
        },
        close:()=>usb.close()
      };
    }catch(error){await usb.close().catch(()=>{});throw error;}
  }
  if(navigator.serial){
    const port=await navigator.serial.requestPort({filters:[{usbVendorId:filter.vendorId,usbProductId:filter.productId}]});
    try {
      await port.open({baudRate:115200});
      await port.setSignals({dataTerminalReady:true,requestToSend:true});
      const reader=port.readable.getReader(), writer=port.writable.getWriter();
      return {
        label:'Web Serial',
        read:async()=>(await reader.read()).value,
        write:bytes=>writer.write(bytes),
        async close(){
          await reader.cancel().catch(()=>{});
          reader.releaseLock();
          writer.releaseLock();
          await port.close();
        }
      };
    }catch(error){await port.close().catch(()=>{});throw error;}
  }
  throw Error('Este navegador não oferece acesso USB. Experimente o Chrome no Android ou no computador.');
}
export class Connection {
  constructor(transport,onChange,onClose){
    this.transport=transport;
    this.onChange=onChange;
    this.received=0;
    this.frames=0;
    this.lastType=null;
    this.onClose=onClose;
    this.readLoop();
  }
  async readLoop(){
    const decoder=new Decoder();
    try{
      while(!this.closed){
        const chunk=await this.transport.read();
        if(!chunk) break;
        this.received+=chunk.length;
        decoder.feed(chunk,bytes=>{
          this.frames++;
          if(bytes[0]!==185||bytes[1]!==3) return;
          const tag=bytes[2];
          const wireType=tag===129||tag===130 ? bytes[3]|(bytes[4]<<8) : tag===128 ? bytes[3] : tag;
          // TONEX firmware variants use both tags for the same reply payload.
          const type=wireType===0x201||wireType===0x204 ? wireType+0x100 : wireType;
          this.lastType=wireType;
          if(this.pending?.type===type){
            const {resolve}=this.pending;
            this.pending=null;
            resolve(bytes);
          } else if(type===0x301||type===0x304) this.onChange();
        });
      }
    }catch(error){this.readError=error;}
    finally{await this.close();}
  }
  send(bytes){return this.transport.write(frame(bytes));}
  async request(bytes,type,timeout=3000){
    if(this.closed) throw this.readError??Error('Conexão USB encerrada.');
    const received=this.received;
    const frames=this.frames;
    let timer;
    const reply=new Promise((resolve,reject)=>{
      this.pending={type,resolve,reject};
      timer=setTimeout(()=>{
        const count=this.received-received;
        const valid=this.frames-frames;
        const last=valid&&this.lastType!==null?' · tipo 0x'+this.lastType.toString(16):'';
        reject(new ReplyTimeout('Sem resposta esperada na etapa de '+(stages.get(type)??'comunicação')+
          ' ('+this.transport.label+' · '+count+' bytes · '+valid+' quadros válidos'+last+').'));
      },timeout);
    });
    reply.catch(()=>{});
    try{await this.send(bytes);return await reply;}
    finally{clearTimeout(timer);this.pending=null;}
  }
  async close(){
    if(this.closed) return;
    this.closed=true;
    this.pending?.reject(this.readError??Error('Conexão USB encerrada.'));
    await this.transport.close().catch(()=>{});
    this.onClose(this);
  }
}
