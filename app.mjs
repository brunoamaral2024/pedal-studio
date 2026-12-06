import {hello,state,select,details,parameter,parsePreset,stringsOf,scanStrings,toHex} from './protocol.mjs?v=10';
import {openTransport,Connection,ReplyTimeout} from './usb.mjs?v=10';
import {groups,parameters} from './parameters.mjs?v=11';
import {names,favorites,songs,save,read,normalize,validSlot} from './library.mjs?v=10';
import {midiGroups,midiCommands} from './midi.mjs?v=10';
import {initChocolatePlanner} from './chocolate.mjs?v=10';
import {exportBackup,mergeBackup} from './backup.mjs?v=10';
import {initMidiMonitor} from './monitor.mjs?v=10';
const $=id=>document.getElementById(id);
let selectedGroup='Timbre';
const demo=['Clean de estúdio','Crunch vintage','Lead aberto'];
const changed=new Map();
let comparison=null,view='editor',songIndex=0,scanning=false,stopScan=false;
const assignments=['Clean','Base','Solo'];
const views=['editor','library','stage','chocolate'];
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
  $('mode').textContent=(connection?'USB experimental':'Demonstração')+(models.has(index)?' · '+models.get(index):'');
  $('connect').textContent=connection?'Desconectar':'Conectar (USB)';
  $('connect-serial').disabled=!!connection||busy;
  $('connect').disabled=$('bank').disabled=$('reload').disabled=busy;
  $('scan').disabled=busy||!connection;
  if(view==='editor') renderControls();
  if(view==='library') renderLibrary();
  if(view==='stage') renderStage();
}
function currentValue(id){
  return changed.get(id)??(connection?loaded[id]:parameters[id][3]);
}
function renderActions(){
  $('live-edit').disabled=busy||!connection||active!==index||comparison?.side==='A';
  $('pending').textContent=changed.size
    ? changed.size+(changed.size===1?' ajuste pendente':' ajustes pendentes')
    : 'Nenhum ajuste pendente';
  const ready=!busy&&connection&&active===index;
  $('apply').disabled=!ready||!changed.size||comparison?.side==='A';
  $('undo').disabled=busy||!changed.size;
  for(const side of ['A','B']){
    const button=$('compare-'+side.toLowerCase());
    button.disabled=!ready||!comparison||Boolean(changed.size)||comparison.side===side;
    button.setAttribute('aria-pressed',String(comparison?.side===side));
  }
}
function edit(id,value){
  const previous=connection?loaded[id]:parameters[id][3];
  if(Math.abs(previous-value)<.0001) changed.delete(id);
  else changed.set(id,value);
  renderActions();
}
function renderControls(){
  renderActions();
  renderRig();
  $('block-title').textContent=selectedGroup==='Timbre'?'Amplificador':selectedGroup==='VIR'?'Gabinete e microfones':selectedGroup;
  $('controls').replaceChildren();
  const group=groups[selectedGroup];
  if(!group){$('controls').textContent='Bloco indisponivel: '+selectedGroup;return;}
  const ids=[...group.main,...(group.models?.[currentValue(group.type)]??[])].filter(id=>parameters[id]);
  for(const id of ids){
    const [label,min,max,defaultValue,choices]=parameters[id];
    const box=document.createElement('div');
    const input=document.createElement(choices?'select':'input');
    const caption=document.createElement('label');
    const exact=document.createElement('input');
    box.className='control';
    input.id='param-'+id;
    const raw=currentValue(id);
    const available=Number.isFinite(raw)&&raw>=min-.0001&&raw<=max+.0001&&(!choices||Number.isInteger(raw));
    const editable=(!connection||(available&&active===index))&&comparison?.side!=='A';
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
      exact.type='number';
      exact.inputMode='decimal';
      exact.min=min;
      exact.max=max;
      exact.step=.1;
      exact.value=editable?input.value:'';
      exact.placeholder='—';
      exact.setAttribute('aria-label',label+' · valor exato');
      exact.disabled=busy||!editable;
      exact.onchange=()=>{
        const value=exact.valueAsNumber;
        if(Number.isFinite(value)&&value>=min&&value<=max){
          input.value=value;
          edit(id,Number(input.value));
        }
        exact.value=input.value;
        applyLive();
      };

    }
    input.disabled=busy||!editable;
    caption.htmlFor=input.id;
    caption.prepend(document.createTextNode(label));
    input.oninput=()=>{
      if(!choices) exact.value=input.value;
      edit(id,Number(input.value));
      if(group.type===id){
        renderControls();
        $(input.id).focus();
      }else if(choices) renderRig();
      if(choices) applyLive();
    };
    if(!choices) input.onchange=applyLive;
    const heading=document.createElement('div');
    heading.className='control-heading';
    heading.append(caption);
    if(!choices) heading.append(exact);
    box.append(heading,input);
    $('controls').append(box);
  }
}
const groupArt={
  Timbre:['#d0ff6d','amp'], EQ:['#91d7ff','eq'], Gate:['#b5a5ff','gate'],
  Compressor:['#ffc485','compressor'], VIR:['#a8dfaa','cab'], Reverb:['#e6a4ff','reverb'],
  'Modulação':['#ffa5b4','mod'], Delay:['#ffdc77','delay']
};
function groupDrawing(title){
  const [color,kind]=groupArt[title];
  const template=document.createElement('span');
  template.className='group-drawing';
  template.setAttribute('aria-hidden','true');
  if(kind==='amp'||kind==='cab'){
    const panel=kind==='amp'
      ? '<path d="M11 15h50v11H11z" fill="#32392e"/><circle cx="17" cy="20" r="2"/><circle cx="24" cy="20" r="2"/><circle cx="31" cy="20" r="2"/><path d="M48 20h7" stroke="currentColor"/>'
      : '';
    template.innerHTML='<svg viewBox="0 0 72 58" style="color:'+color+'"><rect x="6" y="10" width="60" height="43" rx="6" fill="#141714" stroke="currentColor" stroke-width="2"/><rect x="11" y="'+(kind==='amp'?29:15)+'" width="50" height="'+(kind==='amp'?19:33)+'" rx="3" fill="#32392e"/><path d="M14 33h44m-44 5h44m-44 5h44" stroke="currentColor" opacity=".55"/>'+panel+'<path d="M27 9V5h18v4M15 53v3m42-3v3" stroke="currentColor" stroke-width="2" fill="none"/></svg>';
  }else{
    const marks={
      eq:'M25 28v8m7-11v14m8-10v9m7-14v13',gate:'M24 34h9v-9h14v9',
      compressor:'M24 35l11-10h13',reverb:'M25 32q6-13 11 0t11 0',
      mod:'M24 33q5-12 10 0t12 0',delay:'M24 30h4m3 2h4m3 2h4m3 2h4'
    };
    template.innerHTML='<svg viewBox="0 0 72 58" style="color:'+color+'"><rect x="18" y="4" width="36" height="50" rx="6" fill="#141714" stroke="currentColor" stroke-width="2"/><path d="M22 10h28v12H22z" fill="currentColor" opacity=".2"/><circle cx="27" cy="16" r="4" fill="currentColor"/><circle cx="36" cy="16" r="4" fill="currentColor"/><circle cx="45" cy="16" r="4" fill="currentColor"/><path d="'+marks[kind]+'" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="36" cy="46" r="4" fill="#32392e" stroke="currentColor"/></svg>';
  }
  return template;
}
// These positions describe the routing choices exposed by stock TONEX firmware.
const rigBlocks=[
  ['Gate',0,1],['Compressor',5,6],['EQ',10,null],['Modulação',63,64],
  ['Delay',94,95],['Timbre',null,18],['VIR',null,24],['Reverb',36,37]
].map(([title,position,enable])=>{
  const button=document.createElement('button');
  const indicator=document.createElement('small');
  const display=title==='Timbre'?'Amplificador':title==='VIR'?'Gabinete':title;
  button.type='button';
  button.dataset.group=title;
  button.append(groupDrawing(title),document.createTextNode(display),indicator);
  button.onclick=()=>{selectedGroup=title;renderControls();document.querySelector('.rig-parameters')?.scrollIntoView({behavior:'smooth',block:'start'});};
  return {title,position,enable,button,indicator};
});
function rigZone(block){
  if(block.position===null) return 'amp';
  const position=currentValue(block.position);
  if(position!==0&&position!==1) return 'unknown';
  if(block.title==='Reverb') return position===1?'last':'after';
  return position===1?'after':'before';
}
function renderRig(){
  const zones={before:[],amp:[],after:[],last:[],unknown:[]};
  for(const block of rigBlocks){
    const {button,indicator,title,enable}=block;
    const value=enable===null?null:currentValue(enable);
    const valid=enable===null||Number.isFinite(value);
    const bypass=valid&&enable!==null&&(title==='VIR'?value===2:value===0);
    const model=groups[title].type;
    const modelName=model===undefined?'':parameters[model][4]?.[currentValue(model)];
    indicator.textContent=enable===null?'EQ':!valid?'Sem leitura':bypass?'Desligado':modelName||'Ligado';
    button.classList.toggle('rig-bypass',bypass);
    button.setAttribute('aria-pressed',String(title===selectedGroup));
    button.disabled=busy;
    zones[rigZone(block)].push(button);
  }
  for(const [zone,buttons] of Object.entries(zones)){
    const container=$('rig-'+zone);
    if(buttons.length!==container.children.length||buttons.some((button,i)=>container.children[i]!==button)){
      container.replaceChildren(...buttons);
    }
  }
  $('rig-unknown-zone').hidden=!zones.unknown.length;
}
function applyLive(){
  if($('live-edit').checked&&!$('apply').disabled) return $('apply').onclick();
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
  if(result.name){
    names.set(value,result.name);
    save('pedal.names',[...names]);
  }
  return result;
}
async function load(value,activate){
  $('live-edit').checked=false;
  active=null;
  index=value;
  $('bank').value=Math.floor(index/3);
  changed.clear();
  comparison=null;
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
async function connect(mode='usb'){
  if(connection){await connection.close();return;}
  const transport=await openTransport(mode);
  const current=new Connection(transport,()=>{
    active=null;
    comparison=null;
    status('O estado da pedaleira mudou. Recarregue o preset para conferir.');
    if(!busy) render();
  },closed=>{
    if(connection!==closed) return;
    connection=null;
    active=null;
    loaded=[];
    comparison=null;
    changed.clear();
    status('Modo demonstração · conexão USB encerrada.');
    render();
  });
  connection=current;
  installSniffer(current.transport);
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
setTimeout(()=>{try{initModelProbe();seedDefaultNames();seedDefaultModels();initFamilies();initModelCatalog();initSniffer();}catch(error){console.error('init extra',error);}},0);
$('connect').onclick=()=>run(()=>connect('usb'));
$('connect-serial').onclick=()=>run(()=>connect('serial'));
$('reload').onclick=()=>run(reload);
$('bank').onchange=render;
$('scan').onclick=()=>run(async()=>{
  const first=Number($('bank').value)*3;
  for(let value=first;value<first+3;value++) await readPreset(value);
  status('Consulta dos nomes do banco concluída.');
});
async function sendAdjustments(settings){
  try{await writeAdjustments(settings);}
  catch(error){active=null;comparison=null;throw error;}
}
async function writeAdjustments(settings){
  if(await readIndex()!==index||active!==index){
    active=null;
    comparison=null;
    throw Error('O preset ativo mudou. Recarregue antes de aplicar.');
  }
  for(const [id,value] of [...settings].sort(([a],[b])=>a-b)){
    if(active!==index) throw Error('O estado da pedaleira mudou durante o envio. Recarregue para conferir.');
    await connection.send(parameter(id,value));
  }
  const result=await readPreset(index);
  loaded=result.values;
  if(active!==index||![...settings].every(([id,value])=>Math.abs(loaded[id]-value)<.06)){
    active=null;
    comparison=null;
    throw Error('A TONEX não confirmou todos os ajustes. Recarregue e confira o som antes de gravar.');
  }
}
$('apply').onclick=()=>run(async()=>{
  const original=new Map(comparison?.original);
  const adjusted=new Map(comparison?.adjusted);
  for(const [id,value] of changed){
    if(!original.has(id)) original.set(id,loaded[id]);
    adjusted.set(id,value);
  }
  await sendAdjustments(changed);
  comparison={original,adjusted,side:'B'};
  changed.clear();
  status('Ajustes conferidos. Compare A e B antes de gravar na TONEX.');
});
$('undo').onclick=()=>{changed.clear();renderControls();};
for(const side of ['A','B']){
  $('compare-'+side.toLowerCase()).onclick=()=>run(async()=>{
    const pair=comparison;
    await sendAdjustments(side==='A'?pair.original:pair.adjusted);
    pair.side=side;
    status(side==='A'?'A · Ajustes originais na TONEX.':'B · Ajustes novos na TONEX. Segure PRESET para gravar.');
  });
}

const slotCode=value=>bank(value)+slot(value);
let refreshChocolatePresets;
const modelData=[];
let liveTap=null;
async function seedDefaultNames(){
  if(names.size) return;
  try{
    const res=await fetch('./library-default.json',{cache:'no-cache'});
    if(!res.ok) return;
    const data=await res.json();
    if(!Array.isArray(data?.names)) return;
    for(const entry of data.names){
      if(Array.isArray(entry)&&validSlot(entry[0])&&typeof entry[1]==='string'&&entry[1].trim()){
        names.set(entry[0],entry[1].trim());
      }
    }
    if(names.size) save('pedal.names',[...names]);
    render();
    fillFamilyOptions();
  }catch{}
}
function renderModelList(){
  const list=$('model-list');
  if(!list) return;
  list.replaceChildren();
  for(const entry of modelData){
    const li=document.createElement('li');
    const strong=document.createElement('strong');
    strong.textContent=entry.slot+' - '+entry.preset;
    li.append(strong);
    const small=document.createElement('div');
    small.textContent=entry.strings.length?entry.strings.map(x=>x.s).join(' | '):'(nenhuma string encontrada)';
    small.style.opacity='.75';
    li.append(small);
    list.append(li);
  }
}
const MODIFIERS=new Set(('clean crunch edge lead drive drv od od1 od2 od3 od5 dimed cl bal cab cab2 bri thn di ir da ch ch1 ch2 ch3 solo push push1 push2 80s warm wrm 808 gain full fat thin bright dark new ok on off').split(' '));
function familyOf(label){
  const tokens=String(label).replace(/[^A-Za-z0-9+\- ]/g,' ').trim().split(/\s+/).filter(Boolean);
  const kept=[];
  for(const token of tokens){
    if(MODIFIERS.has(token.toLowerCase())) continue;
    kept.push(token);
    if(kept.length>=2) break;
  }
  return (kept.length?kept.join(' '):label).trim();
}
function families(){
  const map=new Map();
  for(let i=0;i<150;i++){
    const label=names.get(i)||('Preset '+(i+1));
    const key=familyOf(label);
    if(!map.has(key)) map.set(key,[]);
    map.get(key).push(i);
  }
  return [...map.entries()].sort((a,b)=>b[1].length-a[1].length);
}
function renderFamilies(){
  const box=$('family-list');
  if(!box) return;
  const key=$('family-select').value;
  box.replaceChildren();
  const entry=families().find(([k])=>k===key);
  if(!entry) return;
  for(const value of entry[1]){
    const li=document.createElement('li');
    const button=document.createElement('button');
    button.textContent=slotCode(value)+' - '+(names.get(value)||('Preset '+(value+1)));
    button.onclick=()=>run(async()=>{await load(value,true);switchView('editor');});
    li.append(button);
    box.append(li);
  }
}
function fillFamilyOptions(){
  const select=$('family-select');
  if(!select) return;
  const current=select.value;
  select.replaceChildren();
  for(const [key,values] of families()) select.add(new Option(key+' ('+values.length+')',key));
  if(current) select.value=current;
  renderFamilies();
}
function initFamilies(){
  if($('family-panel')) return;
  if(models.size) return; // ja temos o modelo real, a deducao nao e necessaria
  const panel=document.createElement('section');
  panel.className='panel';
  panel.id='family-panel';
  panel.innerHTML='<h2>Modelos (deduzido do nome)</h2>'+
    '<p>O pedal nao informa o tone model no resumo do preset. Esta lista agrupa os 150 presets pela familia deduzida do nome (ex.: MTCH HD30, TRCK OD50). Use como atalho para achar timbres parecidos.</p>'+
    '<label for="family-select">Familia</label><select id="family-select"></select><ul id="family-list"></ul>';
  $('library-view').append(panel);
  $('family-select').onchange=renderFamilies;
  fillFamilyOptions();
}
const MODEL_ALLOWED=/^[A-Za-z0-9 ().+\-/&']+$/;
const validModelText=text=>!!text&&text!=='None'&&text.length>=4&&text.length<=60&&/[A-Za-z]{2}/.test(text)&&MODEL_ALLOWED.test(text);
const models=new Map((read('pedal.models',[])||[]).filter(entry=>Array.isArray(entry)&&validSlot(entry[0])&&typeof entry[1]==='string'&&validModelText(entry[1])));
let catalogScanning=false,catalogStop=false;
const modelDebug=[];
const cleanText=value=>String(value).replace(/^[^A-Za-z0-9]+/,'').trim();
// O nome do tone model fica em offset fixo no preset completo: 2284 (nome)
// e 2240 (mesmo nome com o marcador). Os campos anteriores (instrumento,
// corpo, captador, None x N) tem tamanho fixo, entao o offset nao varia.
function modelOf(frame){
  const list=scanStrings(frame,3).map(item=>({o:item.o,text:cleanText(item.s)}));
  const at=(lo,hi)=>{
    for(const item of list){
      if(item.o>=lo&&item.o<=hi&&validModelText(item.text)) return item.text;
    }
    return '';
  };
  return at(2280,2292)||at(2236,2250);
}
function saveModels(){ save('pedal.models',[...models]); }
function toBase64(bytes){
  let binary='';
  const chunk=0x8000;
  for(let i=0;i<bytes.length;i+=chunk){
    binary+=String.fromCharCode.apply(null,bytes.subarray(i,i+chunk));
  }
  return btoa(binary);
}
async function readPresetModel(value){
  const frame=await connection.request(details(value,1),0x303,30000);
  const model=modelOf(frame);
  if(model) models.set(value,model);
  else if(modelDebug.length<6) modelDebug.push({preset:value+1,slot:slotCode(value),strings:scanStrings(frame,3).slice(0,80)});
  return model;
}
function catalogGroups(){
  const map=new Map();
  for(const [slot,model] of models){
    if(!map.has(model)) map.set(model,[]);
    map.get(model).push(slot);
  }
  return [...map.entries()].sort((a,b)=>b[1].length-a[1].length);
}
function renderCatalog(){
  const select=$('catalog-select');
  const list=$('catalog-list');
  if(!select||!list) return;
  const current=select.value;
  select.replaceChildren();
  const groups=catalogGroups();
  for(const [model,slots] of groups) select.add(new Option(model+' ('+slots.length+')',model));
  if(current&&groups.some(([m])=>m===current)) select.value=current;
  list.replaceChildren();
  const chosen=groups.find(([m])=>m===select.value);
  if(!chosen) return;
  for(const value of chosen[1]){
    const li=document.createElement('li');
    const button=document.createElement('button');
    button.textContent=slotCode(value)+' - '+(names.get(value)||('Preset '+(value+1)));
    button.onclick=()=>run(async()=>{await load(value,true);switchView('editor');});
    li.append(button);
    list.append(li);
  }
}
async function seedDefaultModels(){
  if(models.size) return;
  try{
    const res=await fetch('./models-default.json',{cache:'no-cache'});
    if(!res.ok) return;
    const data=await res.json();
    if(!Array.isArray(data?.models)) return;
    for(const entry of data.models){
      if(Array.isArray(entry)&&validSlot(entry[0])&&typeof entry[1]==='string'&&validModelText(entry[1])){
        models.set(entry[0],entry[1]);
      }
    }
    if(models.size){ saveModels(); renderCatalog(); render(); document.getElementById('family-panel')?.remove(); }
  }catch{}
}
let sniffer=null;
function installSniffer(transport){
  if(transport.__sniffed) return;
  transport.__sniffed=true;
  const originalRead=transport.read.bind(transport);
  const originalWrite=transport.write.bind(transport);
  transport.read=async()=>{
    const chunk=await originalRead();
    if(sniffer&&chunk&&chunk.length) sniffer.push({dir:'in',t:Date.now(),bytes:Array.from(chunk)});
    return chunk;
  };
  transport.write=async(bytes)=>{
    if(sniffer) sniffer.push({dir:'out',t:Date.now(),bytes:Array.from(bytes)});
    return originalWrite(bytes);
  };
}
function initSniffer(){
  if($('sniff-panel')) return;
  const panel=document.createElement('section');
  panel.className='panel';
  panel.id='sniff-panel';
  panel.innerHTML='<h2>Sniffer USB</h2>'+
    '<p>Grava tudo que passa pelo cabo USB enquanto voce usa o app. Serve para descobrir o comando que grava um preset inteiro (o que ainda nao sabemos).</p>'+
    '<div class="actions"><button id="sniff-start">Iniciar captura</button><button id="sniff-stop">Parar</button><button id="sniff-export" disabled>Exportar captura</button><button id="sniff-clear">Limpar</button></div>'+
    '<p id="sniff-status">Parado.</p>';
  $('library-view').append(panel);

  const update=()=>{
    const n=sniffer?sniffer.length:0;
    const bytes=sniffer?sniffer.reduce((sum,item)=>sum+item.bytes.length,0):0;
    $('sniff-status').textContent=sniffer?('Gravando: '+n+' pacotes, '+(bytes/1024).toFixed(1)+' KB'):(n?('Parado com '+n+' pacotes gravados.'):'Parado.');
    $('sniff-export').disabled=!n;
    $('sniff-stop').disabled=!sniffer;
    $('sniff-start').disabled=!!sniffer||!connection;
  };

  $('sniff-start').onclick=()=>{
    if(!connection) return;
    installSniffer(connection.transport);
    sniffer=[];
    update();
  };
  $('sniff-stop').onclick=()=>{
    const captured=sniffer;
    sniffer=null;
    window.__sniffLast=captured||[];
    update();
  };
  $('sniff-clear').onclick=()=>{
    if(sniffer) sniffer.length=0; else window.__sniffLast=[];
    update();
  };
  $('sniff-export').onclick=()=>{
    const data=sniffer||window.__sniffLast||[];
    const file={geradoEm:new Date().toISOString(),pacotes:data.map(item=>({dir:item.dir,t:item.t,n:item.bytes.length,hex:item.bytes.map(b=>b.toString(16).padStart(2,'0')).join('')}))};
    const blob=new Blob([JSON.stringify(file)],{type:'application/json'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download='pedal-studio-sniffer.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };
  setInterval(update,1000);
}
function initModelCatalog(){
  if($('catalog-panel')) return;
  const panel=document.createElement('section');
  panel.className='panel';
  panel.id='catalog-panel';
  panel.innerHTML='<h2>Modelos (lido do pedal) - build 9</h2>'+
    '<p>Agora sim: le o preset completo (30 KB) e extrai o tone model de verdade. Cada leitura leva ~2 s.</p>'+
    '<div class="actions"><button id="catalog-export">Exportar modelos</button><button id="catalog-save-full">Salvar preset completo</button><button id="catalog-one">Ler modelo do preset atual</button><button id="catalog-bank">Ler modelo do banco</button><button id="catalog-all">Ler os 150 modelos</button><button id="catalog-stop" hidden>Parar</button></div>'+
    '<p id="catalog-status" aria-live="polite"></p><label for="catalog-select">Modelo</label><select id="catalog-select"></select><ul id="catalog-list"></ul>';
  $('library-view').append(panel);
  $('catalog-select').onchange=renderCatalog;

  $('catalog-one').onclick=()=>run(async()=>{
    if(!connection) throw Error('Conecte a pedaleira primeiro.');
    $('catalog-status').textContent='Lendo preset '+(index+1)+'...';
    const model=await readPresetModel(index);
    saveModels();
    $('catalog-status').textContent=model?('Preset '+(index+1)+': '+model):'Este preset nao trouxe nome de modelo.';
    renderCatalog();
  });

  $('catalog-bank').onclick=()=>run(async()=>{
    if(!connection) throw Error('Conecte a pedaleira primeiro.');
    const first=Number($('bank').value)*3;
    for(let i=first;i<first+3;i++){
      $('catalog-status').textContent='Lendo '+(i-first+1)+'/3...';
      await readPresetModel(i);
    }
    saveModels();
    $('catalog-status').textContent='Banco lido.';
    renderCatalog();
  });

  $('catalog-all').onclick=()=>run(async()=>{
    if(!connection) throw Error('Conecte a pedaleira primeiro.');
    if(catalogScanning) throw Error('Ja esta lendo.');
    catalogScanning=true;catalogStop=false;
    $('catalog-all').disabled=true;$('catalog-stop').hidden=false;
    let done=0;
    try{
      for(let i=0;i<150;i++){
        if(catalogStop) break;
        await readPresetModel(i);
        done++;
        if(i%3===2||i===149){ saveModels(); renderCatalog(); }
        $('catalog-status').textContent='Lendo '+(i+1)+'/150... ('+models.size+' modelos)';
      }
    }finally{
      catalogScanning=false;
      $('catalog-all').disabled=false;$('catalog-stop').hidden=true;
      saveModels();renderCatalog();
      $('catalog-status').textContent='Leitura encerrada: '+done+' presets, '+models.size+' modelos.';
    }
  });

  $('catalog-save-full').onclick=()=>run(async()=>{
    if(!connection) throw Error('Conecte a pedaleira primeiro.');
    $('catalog-status').textContent='Lendo preset completo para backup...';
    const frame=await connection.request(details(index,1),0x303,30000);
    const data={
      format:'pedal-studio-full-preset',
      version:1,
      preset:index+1,
      slot:slotCode(index),
      name:name(index),
      model:models.get(index)||'',
      bytes:frame.length,
      readAt:new Date().toISOString(),
      base64:toBase64(frame)
    };
    const blob=new Blob([JSON.stringify(data)],{type:'application/json'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download='preset-completo-'+String(index+1).padStart(3,'0')+'-'+slotCode(index)+'.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    $('catalog-status').textContent='Backup completo salvo: '+frame.length+' bytes ('+(models.get(index)||'modelo desconhecido')+').';
  });

  $('catalog-stop').onclick=()=>{catalogStop=true;};
  $('catalog-export').onclick=()=>{
    const data={geradoEm:new Date().toISOString(),build:9,modelos:[...models],debug:modelDebug};
    const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download='pedal-studio-modelos.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };
  renderCatalog();
}
function initModelProbe(){
  if($('model-panel')) return;
  const panel=document.createElement('section');
  panel.className='panel';
  panel.id='model-panel';
  panel.innerHTML='<h2>Tone models (beta) - build 9</h2>'+
    '<p>O pedal nao tem lista de modelos: cada preset carrega o modelo dentro. Esta sonda le os detalhes de um preset e mostra as strings que vem junto, para descobrirmos o nome do tone model.</p>'+
    '<div class="actions"><button id="model-bank">Ler strings do banco</button><button id="model-full">Ler detalhes completos (30 KB)</button><button id="model-export">Exportar diagnostico</button></div>'+
    '<p id="model-status"></p><ul id="model-list"></ul>';
  $('library-view').append(panel);

  $('model-bank').onclick=()=>run(async()=>{
    if(!connection) throw Error('Conecte a pedaleira primeiro.');
    const first=Number($('bank').value)*3;
    modelData.length=0;
    for(let i=first;i<first+3;i++){
      $('model-status').textContent='Lendo preset '+(i+1)+'...';
      const frame=await connection.request(details(i),0x304);
      modelData.push({preset:i+1,slot:slotCode(i),bytes:frame.length,strings:scanStrings(frame,3),hex:toHex(frame,1024)});
    }
    $('model-status').textContent='Lido. Compare as strings com o nome que aparece no display do pedal.';
    renderModelList();
  });

  $('model-full').onclick=()=>run(async()=>{
    if(!connection) throw Error('Conecte a pedaleira primeiro.');
    const tap={bytes:[],total:0};
    liveTap=tap;
    const original=connection.transport.read.bind(connection.transport);
    connection.transport.read=async()=>{
      const chunk=await original();
      if(chunk&&chunk.length){
        tap.total+=chunk.length;
        for(const byte of chunk){ if(tap.bytes.length<40000) tap.bytes.push(byte); }
      }
      return chunk;
    };
    const before=connection.received;
    const timer=setInterval(()=>{
      const kb=((connection.received-before)/1024).toFixed(1);
      $('model-status').textContent='Lendo detalhes completos... '+kb+' KB recebidos';
    },400);
    let frame=null, error=null;
    try{
      try{
        frame=await connection.request(details(index,1),0x303,30000);
      }catch(first){
        if(!(first instanceof ReplyTimeout)) throw first;
        error='sem resposta como 0x303';
        try{
          frame=await connection.request(details(index,1),0x304,20000);
          error=null;
        }catch(second){
          if(!(second instanceof ReplyTimeout)) throw second;
          error+=' e nem como 0x304';
        }
      }
    }finally{
      clearInterval(timer);
      connection.transport.read=original;
      liveTap=null;
    }
    const delims=tap.bytes.filter(byte=>byte===126).length;
    const strings=frame?scanStrings(frame,3):[];
    modelData.length=0;
    modelData.push({
      preset:index+1,
      slot:slotCode(index),
      bytes:tap.total,
      error,
      delimitadores:tap.bytes.length?delims:null,
      strings,
      hexHead:tap.bytes.length?toHex(Uint8Array.from(tap.bytes.slice(0,2048))):null,
      hexTail:tap.bytes.length?toHex(Uint8Array.from(tap.bytes.slice(-2048))):null
    });
    $('model-status').textContent=frame
      ? 'Detalhes completos: '+frame.length+' bytes, '+strings.length+' strings (offset e hex no export).'
      : 'Falhou ('+error+'): '+tap.total+' bytes, '+delims+' marcadores 0x7e. Exporte o diagnostico.';
    renderModelList();
  });
  $('model-export').onclick=()=>{
    const live=liveTap?{
      capturaAoVivo:true,
      bytes:liveTap.total,
      hexHead:liveTap.bytes.length?toHex(Uint8Array.from(liveTap.bytes.slice(0,2048))):null,
      hexTail:liveTap.bytes.length?toHex(Uint8Array.from(liveTap.bytes.slice(-2048))):null,
      marcadores7e:liveTap.bytes.filter(byte=>byte===126).length
    }:null;
    const blob=new Blob([JSON.stringify({geradoEm:new Date().toISOString(),aoVivo:live,dados:modelData},null,2)],{type:'application/json'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download='pedal-studio-tone-models.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };
}
function switchView(next){
  view=next;
  if(view==='chocolate'){
    refreshChocolatePresets ??= initChocolatePlanner(value=>slotCode(value)+' · '+(names.get(value)||'Preset '+(value+1)));
    refreshChocolatePresets();
    const frame=$('chocolate-frame');
    if(!frame.hasAttribute('src')) frame.setAttribute('src',frame.dataset.src);
  }
  for(const id of views){
    $(id+'-view').hidden=id!==view;
    $('view-'+id).setAttribute('aria-pressed',String(id===view));
  }
  render();
}
for(const id of views) $('view-'+id).onclick=()=>switchView(id);

function renderLibrary(){
  const search=normalize($('search').value);
  const list=$('library-list');
  list.replaceChildren();
  $('scan-all').disabled=busy||!connection;
  $('stop-scan').hidden=!scanning;
  for(let i=0;i<150;i++){
    const modelText=models.get(i)||'';
    if(($('favorites-only').checked&&!favorites.has(i))||
      !normalize(slotCode(i)+' '+name(i)+' '+modelText).includes(search)) continue;
    const row=document.createElement('li');
    const open=document.createElement('button');
    open.textContent=slotCode(i)+' · '+name(i)+((models.get(i))?'  —  '+models.get(i):'');
    open.disabled=busy;
    open.onclick=()=>run(async()=>{await load(i,true);switchView('editor');});
    const star=document.createElement('button');
    star.textContent=favorites.has(i)?'★':'☆';
    star.setAttribute('aria-label','Favorito '+slotCode(i));
    star.setAttribute('aria-pressed',String(favorites.has(i)));
    star.onclick=()=>{
      if(favorites.has(i)) favorites.delete(i);
      else favorites.add(i);
      save('pedal.favorites',[...favorites]);
      star.textContent=favorites.has(i)?'★':'☆';
      star.setAttribute('aria-pressed',String(favorites.has(i)));
      if($('favorites-only').checked) renderLibrary();
    };
    row.append(open,star);
    list.append(row);
  }
  if(!list.children.length){
    const empty=document.createElement('li');
    empty.textContent='Nenhum preset encontrado.';
    list.append(empty);
  }
  if(!scanning) $('library-progress').textContent=names.size+' de 150 nomes no celular.';
}
$('search').oninput=$('favorites-only').onchange=renderLibrary;
$('stop-scan').onclick=()=>{stopScan=true;};
$('scan-all').onclick=()=>run(async()=>{
  scanning=true;
  stopScan=false;
  try{
    for(let i=0;i<150&&!stopScan;i++){
      $('library-progress').textContent='Lendo '+(i+1)+' de 150 · '+slotCode(i);
      await readPreset(i);
    }
    status(stopScan?'Leitura interrompida. Os nomes já lidos foram guardados.':'Leitura da biblioteca concluída.');
  }finally{scanning=false;$('stop-scan').hidden=true;}
});

function renderStage(){
  const song=songs[songIndex];
  $('song').replaceChildren(...songs.map((item,i)=>new Option(item.title,i)));
  $('song').value=songIndex;
  $('stage-active').textContent=active===null?'Nenhum slot confirmado na TONEX.':'Ativo · '+slotCode(active)+' · '+name(active);
  $('stage-pads').replaceChildren();
  $('stage-assign').replaceChildren();
  for(const [i,label] of assignments.entries()){
    const value=song.slots[i];
    const button=document.createElement('button');
    const title=document.createElement('strong');
    const detail=document.createElement('span');
    title.textContent=label;
    detail.textContent=value===null?'Sem preset':slotCode(value)+' · '+name(value);
    button.disabled=busy||!connection||value===null;
    button.setAttribute('aria-pressed',String(active!==null&&active===value));
    button.append(title,detail);
    button.onclick=()=>run(()=>load(value,true));
    $('stage-pads').append(button);
    const field=document.createElement('label');
    const choices=document.createElement('select');
    field.textContent=label;
    choices.add(new Option('Sem preset',''));
    for(let j=0;j<150;j++) choices.add(new Option(slotCode(j)+' · '+name(j),j));
    choices.value=value??'';
    choices.disabled=busy;
    choices.onchange=()=>{
      song.slots[i]=choices.value===''?null:Number(choices.value);
      save('pedal.songs',songs);
      renderStage();
    };
    field.append(choices);
    $('stage-assign').append(field);
  }
}
$('song').onchange=()=>{songIndex=Number($('song').value);renderStage();};
$('new-song').onclick=()=>{
  const title=prompt('Nome da música')?.trim();
  if(!title) return;
  songIndex=songs.push({title,slots:[null,null,null]})-1;
  save('pedal.songs',songs);
  $('stage-config').open=true;
  renderStage();
};
$('rename-song').onclick=()=>{
  const title=prompt('Nome da música',songs[songIndex].title)?.trim();
  if(!title) return;
  songs[songIndex].title=title;
  save('pedal.songs',songs);
  renderStage();
};

function renderMidi(){
  const query=normalize($('midi-search').value);
  const group=$('midi-group').value;
  const rows=$('midi-rows');
  rows.replaceChildren();
  const number=query.match(/^(?:cc\s*)?(\d+)$/);
  let count=0;
  for(const command of midiCommands){
    if(group&&group!==command.group) continue;
    const matches=number
      ? command.cc===Number(number[1])
      : normalize(command.name+' '+command.group).includes(query);
    if(!matches) continue;
    const row=document.createElement('tr');
    for(const value of [command.cc,command.name,command.value]){
      const cell=document.createElement('td');
      cell.textContent=value;
      row.append(cell);
    }
    rows.append(row);
    count++;
  }
  $('midi-count').textContent=count===0?'Nenhum comando encontrado.':count+(count===1?' comando CC':' comandos CC');
}
for(const group of Object.keys(midiGroups)) $('midi-group').add(new Option(group,group));
$('midi-search').oninput=$('midi-group').onchange=renderMidi;
$('midi-reference').ontoggle=()=>{if($('midi-reference').open) renderMidi();};

function presetSnapshot(){
  const values=[];
  for(let id=0;id<109;id++) values.push(id in parameters?Number(currentValue(id)):null);
  return {format:'pedal-studio-preset',version:2,preset:index,name:name(index),model:models.get(index)||'',savedAt:new Date().toISOString(),values};
}
function downloadPreset(){
  const file=new Blob([JSON.stringify(presetSnapshot(),null,2)+'\n'],{type:'application/json'});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(file);
  link.download='preset-'+String(index+1).padStart(3,'0')+'-'+name(index).replace(/[^\w\-]+/g,'_').slice(0,40)+'.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  status('Preset salvo em arquivo ('+index+1+'/'+name(index)+').');
}
async function openPreset(file){
  const data=JSON.parse(await file.text());
  const ok=data&&data.format==='pedal-studio-preset'&&Array.isArray(data.values)&&data.values.length===109;
  if(!ok) throw Error('Este arquivo nao e um preset do TONEX Pedal Editor.');
  let n=0;
  data.values.forEach((value,id)=>{
    if(!parameters[id]||!Number.isFinite(value)) return;
    const [label,min,max]=parameters[id];
    if(value<min-.0001||value>max+.0001) return;
    edit(id,value);
    n++;
  });
  renderControls();
  status(n+' parametros carregados do arquivo. Confira e use Aplicar na pedaleira.');
}
function downloadBackup(){
  const file=new Blob([JSON.stringify(exportBackup(),null,2)+'\n'],{type:'application/json'});
  const url=URL.createObjectURL(file);
  const link=document.createElement('a');
  link.href=url;
  link.download='pedal-studio-backup-'+new Date().toISOString().slice(0,10)+'.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  $('backup-status').textContent='Backup exportado.';
}
$('save-preset').onclick=()=>run(async()=>downloadPreset());
$('open-preset').onclick=()=>$('preset-file').click();
$('preset-file').onchange=()=>run(async()=>{const file=$('preset-file').files[0];if(file)await openPreset(file);$('preset-file').value='';});
$('backup-export').onclick=downloadBackup;
$('backup-import').onclick=()=>$('backup-file').click();
$('backup-file').onchange=async()=>{
  const file=$('backup-file').files[0];
  if(!file) return;
  try{
    if(file.size>2_000_000) throw Error('O arquivo de backup é grande demais (máximo de 2 MB).');
    let data;
    try{data=JSON.parse(await file.text());}
    catch{throw Error('Não foi possível ler o arquivo JSON.');}
    const result=mergeBackup(data);
    $('backup-status').textContent='Adicionados '+result.names+' nomes, '+result.favorites+' favoritos e '+result.songs+' músicas.'+
      (result.persisted?'':' O navegador não conseguiu persistir todos os dados.');
    render();
  }catch(error){$('backup-status').textContent=error.message;}
  finally{$('backup-file').value='';}
};
initMidiMonitor();

let installation;
window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  installation=event;
  $('install').hidden=false;
});
window.addEventListener('appinstalled',()=>{$('install').hidden=true;});
$('install').onclick=async()=>{
  if(!installation) return;
  const promptEvent=installation;
  installation=null;
  $('install').hidden=true;
  await promptEvent.prompt();
};
if('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(()=>{});
render();

window.__pedalStudio={modelOf,validModelText};
