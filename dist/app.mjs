import {hello,state,select,details,parameter,parsePreset} from './protocol.mjs?v=5';
import {openTransport,Connection,ReplyTimeout} from './usb.mjs?v=5';
import {groups,parameters} from './parameters.mjs?v=5';
const $=id=>document.getElementById(id);
let selectedGroup='Timbre';
const demo=['Clean de estúdio','Crunch vintage','Lead aberto'];
const names=new Map(), changed=new Map();
let connection,busy=false,index=0,active=null,loaded=[];
const status=message=>{$('status').textContent=message;};
const slot=value=>'ABC'[value%3];
const bank=value=>String(Math.floor(value/3)+1).padStart(2,'0');
const name=value=>names.get(value)||(!connection&&demo[value])||'Preset '+(value+1);
for(let i=0;i<50;i++) $('bank').add(new Option(bank(i*3),i));
function render(){
  $('slots').replaceChildren();
  const first=Number($('bank').value)*3;
  for(let value=first;value<first+3;value++){
    const button=document.createElement('button');
    button.textContent=slot(value)+' · '+name(value);
    button.setAttribute('aria-pressed',String(value===index));
    button.disabled=busy;
    button.onclick=()=>run(()=>load(value,true));
    $('slots').append(button);
  }
  $('position').textContent='BANCO '+bank(index)+' / '+slot(index);
  $('name').textContent=name(index);
  $('mode').textContent=connection?'USB experimental':'Demonstração';
  $('connect').textContent=connection?'Desconectar':'Conectar pedaleira';
  $('connect').disabled=$('bank').disabled=$('reload').disabled=busy;
  $('scan').disabled=busy||!connection;
  renderControls();
}
function currentValue(id){
  return changed.get(id)??(connection?loaded[id]:parameters[id][3]);
}
function renderActions(){
  $('pending').textContent=changed.size
    ? changed.size+(changed.size===1?' ajuste pendente':' ajustes pendentes')
    : 'Nenhum ajuste pendente';
  $('apply').disabled=busy||!connection||active!==index||!changed.size;
}
function edit(id,value){
  const previous=connection?loaded[id]:parameters[id][3];
  if(Math.abs(previous-value)<.0001) changed.delete(id);
  else changed.set(id,value);
  renderActions();
}
function renderControls(){
  renderActions();
  for(const button of $('groups').children){
    button.setAttribute('aria-pressed',String(button.textContent===selectedGroup));
    button.disabled=busy;
  }
  $('controls').replaceChildren();
  const group=groups[selectedGroup];
  const ids=[...group.main,...(group.models?.[currentValue(group.type)]??[])];
  for(const id of ids){
    const [label,min,max,defaultValue,choices]=parameters[id];
    const box=document.createElement('div');
    const input=document.createElement(choices?'select':'input');
    const caption=document.createElement('label');
    const output=document.createElement('output');
    box.className='control';
    input.id='param-'+id;
    const raw=currentValue(id);
    const available=Number.isFinite(raw)&&raw>=min-.0001&&raw<=max+.0001&&(!choices||Number.isInteger(raw));
    const editable=!connection||(available&&active===index);
    if(choices){
      for(const [value,text] of choices.entries()) input.add(new Option(text,value));
      if(!available) input.add(new Option('Indisponível',''));
      input.value=available?raw:'';
    } else {
      input.type='range';
      input.min=min;
      input.max=max;
      input.step=.1;
      input.value=available?raw:defaultValue;
      output.textContent=editable?input.value:'—';
      caption.append(output);
    }
    input.disabled=busy||!editable;
    caption.htmlFor=input.id;
    caption.prepend(document.createTextNode(label));
    input.oninput=()=>{
      if(!choices) output.textContent=input.value;
      edit(id,Number(input.value));
      if(group.type===id){
        renderControls();
        $(input.id).focus();
      }
    };
    box.append(caption,input);
    $('controls').append(box);
  }
}
for(const title of Object.keys(groups)){
  const button=document.createElement('button');
  button.type='button';
  button.textContent=title;
  button.onclick=()=>{selectedGroup=title;renderControls();};
  $('groups').append(button);
}
async function run(action){
  if(busy) return;
  busy=true;
  try{const task=action();render();await task;}
  catch(error){status(error.name==='NotFoundError'?'Nenhuma pedaleira selecionada.':error.message);}
  finally{busy=false;render();}
}
async function readIndex(){
  const reply=await connection.request(state,0x301);
  if(!Number.isInteger(reply[9])||reply[9]>=150) throw Error('Número de preset inesperado na resposta da TONEX.');
  return reply[9];
}
async function readPreset(value){
  const result=parsePreset(await connection.request(details(value),0x304));
  if(result.name) names.set(value,result.name);
  return result;
}
async function load(value,activate){
  active=null;
  index=value;
  $('bank').value=Math.floor(index/3);
  changed.clear();
  loaded=[];
  if(!connection) return;
  if(activate&&await readIndex()!==value){
    await connection.send(select(value));
    await new Promise(resolve=>setTimeout(resolve,400));
    if(await readIndex()!==value) throw Error('A TONEX ainda não confirmou a seleção. Recarregue o preset.');
  }
  loaded=(await readPreset(value)).values;
  active=value;
  status(loaded.length?'Preset lido da TONEX.':'Preset consultado. Os parâmetros deste firmware não foram reconhecidos.');
}
async function reload(){await load(connection?await readIndex():index,false);}
async function connect(){
  if(connection){await connection.close();return;}
  const transport=await openTransport();
  const current=new Connection(transport,()=>{
    active=null;
    status('O estado da pedaleira mudou. Recarregue o preset para conferir.');
    if(!busy) render();
  },closed=>{
    if(connection!==closed) return;
    connection=null;
    active=null;
    loaded=[];
    names.clear();
    changed.clear();
    status('Modo demonstração · conexão USB encerrada.');
    render();
  });
  connection=current;
  try{
    status('USB aberto. Identificando a TONEX…');
    await new Promise(resolve=>setTimeout(resolve,500));
    try{
      await current.request(hello,2);
    }catch(error){
      if(!(error instanceof ReplyTimeout)) throw error;
      status('Repetindo a identificação USB…');
      await current.request(hello,2,5000);
    }
    status('TONEX identificada. Consultando o preset ativo…');
    await reload();
  }catch(error){await current.close();throw error;}
}
$('connect').onclick=()=>run(connect);
$('reload').onclick=()=>run(reload);
$('bank').onchange=render;
$('scan').onclick=()=>run(async()=>{
  const first=Number($('bank').value)*3;
  for(let value=first;value<first+3;value++) await readPreset(value);
  status('Consulta dos nomes do banco concluída.');
});
$('apply').onclick=()=>run(async()=>{
  if(await readIndex()!==index||active!==index){
    active=null;
    throw Error('O preset ativo mudou. Recarregue antes de aplicar.');
  }
  for(const [id,value] of [...changed].sort(([a],[b])=>a-b)){
    if(active!==index) throw Error('O estado da pedaleira mudou durante o envio. Recarregue para conferir.');
    await connection.send(parameter(id,value));
  }
  const result=await readPreset(index);
  const verified=[...changed].every(([id,value])=>Math.abs(result.values[id]-value)<.06);
  loaded=result.values;
  if(verified){
    changed.clear();
    status('Ajustes conferidos na TONEX. Segure PRESET na pedaleira para gravar.');
  }else status('Ajustes enviados. Confira o som e os controles na TONEX antes de gravar.');
});
render();
