export function read(key,fallback){
  try{return JSON.parse(localStorage.getItem(key))??fallback;}
  catch{return fallback;}
}
export function save(key,data){
  try{localStorage.setItem(key,JSON.stringify(data));}
  catch{/* The current session still works if storage is unavailable. */}
}
export const validSlot=value=>Number.isInteger(value)&&value>=0&&value<150;
export const names=new Map(read('pedal.names',[]).filter?.(
  entry=>Array.isArray(entry)&&validSlot(entry[0])&&typeof entry[1]==='string'
)??[]);
export const favorites=new Set(read('pedal.favorites',[]).filter?.(validSlot)??[]);
export const songs=read('pedal.songs',[]).filter?.(
  item=>item&&typeof item.title==='string'&&Array.isArray(item.slots)&&
    item.slots.length===3&&item.slots.every(value=>value===null||validSlot(value))
)??[];
if(!songs.length) songs.push({title:'Minha primeira música',slots:[null,null,null]});
export const normalize=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
