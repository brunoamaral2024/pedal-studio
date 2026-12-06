import {read,save,validSlot} from './library.mjs?v=10';
import {midiCommands} from './midi.mjs?v=10';

const key='pedal.chocolate-plan';
const buttons=['A','B','C','D'];
const ccByNumber=new Map(midiCommands.map(command=>[command.cc,command]));
const defaults=[{type:'cc',number:90,value:127},{type:'cc',number:89,value:127},null,null];
const inRange=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;

export function loadPlan(){
  const stored=read(key,null);
  return {
    channel:inRange(stored?.channel,1,16)?stored.channel:1,
    slots:defaults.map((fallback,index)=>{
      const item=stored?.slots?.[index];
      if(item===null) return null;
      if(item?.type==='pc'&&validSlot(item.number)) return item;
      if(item?.type==='cc'&&ccByNumber.has(item.number)&&inRange(item.value,0,item.number===0?1:127)) return item;
      return fallback;
    })
  };
}

export function describe(item,channel){
  if(!item) return 'Sem mensagem';
  if(item.type==='cc') return 'Canal '+channel+' · CC '+item.number+' · valor '+item.value;
  const patchBank=Math.floor(item.number/128);
  const program=item.number%128;
  return 'Canal '+channel+' · 1) CC 0 valor '+patchBank+' · 2) PC '+program;
}

export function initChocolatePlanner(presetLabel){
  const byId=id=>document.getElementById(id);
  const plan=loadPlan();
  const channel=byId('chocolate-channel');
  const presetOptions=[];
  for(let i=1;i<=16;i++) channel.add(new Option(String(i),i));
  channel.value=plan.channel;
  function update(){
    save(key,plan);
    const lines=plan.slots.map((item,index)=>{
      const summary=describe(item,plan.channel);
      byId('chocolate-message-'+index).textContent=summary;
      return buttons[index]+' · '+summary;
    });
    byId('chocolate-summary').value=lines.join('\n');
  }
  channel.onchange=()=>{plan.channel=Number(channel.value);update();};

  for(const [index,letter] of buttons.entries()){
    const card=document.createElement('fieldset');
    const legend=document.createElement('legend');
    legend.textContent='Botão '+letter;
    const assignment=document.createElement('select');
    assignment.setAttribute('aria-label','Comando do botão '+letter);
    assignment.add(new Option('Sem mensagem',''));
    const commands=document.createElement('optgroup');
    commands.label='Comandos CC';
    for(const {cc,name} of midiCommands){
      commands.append(new Option(name+' · CC '+cc,'cc:'+cc));
    }
    const presets=document.createElement('optgroup');
    presets.label='Presets da TONEX';
    for(let slot=0;slot<150;slot++){
      const option=new Option(presetLabel(slot),'pc:'+slot);
      presets.append(option);
      presetOptions.push({slot,option});
    }
    assignment.append(commands,presets);
    const valueLabel=document.createElement('label');
    valueLabel.textContent='Valor MIDI';
    const valueInput=document.createElement('input');
    valueInput.type='number';
    valueInput.min=0;
    valueInput.step=1;
    valueInput.inputMode='numeric';
    const hint=document.createElement('small');
    const message=document.createElement('p');
    message.id='chocolate-message-'+index;
    valueLabel.append(valueInput,hint);
    card.append(legend,assignment,valueLabel,message);
    byId('chocolate-buttons').append(card);

    function syncFields(){
      const item=plan.slots[index];
      assignment.value=item?item.type+':'+item.number:'';
      valueLabel.hidden=item?.type!=='cc';
      if(item?.type==='cc'){
        valueInput.max=item.number===0?1:127;
        valueInput.value=item.value;
        hint.textContent=ccByNumber.get(item.number).value;
      }
    }
    assignment.onchange=()=>{
      const [type,raw]=assignment.value.split(':');
      const number=Number(raw);
      if(type==='pc') plan.slots[index]={type,number};
      else if(type==='cc'){
        const command=ccByNumber.get(number);
        const value=/Disparo|127 ligado/.test(command.value)?127:0;
        plan.slots[index]={type,number,value};
      }else plan.slots[index]=null;
      syncFields();
      update();
    };
    valueInput.onchange=()=>{
      const item=plan.slots[index];
      const value=valueInput.valueAsNumber;
      if(inRange(value,0,Number(valueInput.max))) item.value=value;
      syncFields();
      update();
    };
    syncFields();
  }
  const summary=byId('chocolate-summary');
  byId('chocolate-copy').onclick=async()=>{
    try{
      await navigator.clipboard.writeText(summary.value);
      byId('chocolate-copy-status').textContent='Configuração copiada.';
    }catch{
      summary.closest('details').open=true;
      summary.focus();
      summary.select();
      byId('chocolate-copy-status').textContent='Texto selecionado. Use Copiar no seu navegador.';
    }
  };
  update();
  return ()=>{
    for(const {slot,option} of presetOptions) option.textContent=presetLabel(slot);
  };
}
