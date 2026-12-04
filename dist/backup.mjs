import {names,favorites,songs,save,validSlot} from './library.mjs?v=10';

export function exportBackup(){
  return {format:'pedal-studio-library',version:1,names:[...names],favorites:[...favorites],songs};
}

export function mergeBackup(data){
  const validName=entry=>Array.isArray(entry)&&entry.length===2&&validSlot(entry[0])&&
    typeof entry[1]==='string'&&entry[1].trim()&&entry[1].length<=160;
  const validSong=song=>song&&typeof song.title==='string'&&song.title.trim()&&song.title.length<=160&&
    Array.isArray(song.slots)&&song.slots.length===3&&song.slots.every(slot=>slot===null||validSlot(slot));
  if(data?.format!=='pedal-studio-library'||data.version!==1||
      !Array.isArray(data.names)||!Array.isArray(data.favorites)||!Array.isArray(data.songs)||
      !data.names.every(validName)||!data.favorites.every(validSlot)||!data.songs.every(validSong)){
    throw Error('Este arquivo não é um backup válido do Pedal Studio.');
  }
  const counts={names:0,favorites:0,songs:0};
  for(const [slot,label] of data.names){
    if(names.has(slot)) continue;
    names.set(slot,label);
    counts.names++;
  }
  for(const slot of data.favorites){
    if(favorites.has(slot)) continue;
    favorites.add(slot);
    counts.favorites++;
  }
  const key=song=>JSON.stringify([song.title,song.slots]);
  const known=new Set(songs.map(key));
  for(const song of data.songs){
    if(known.has(key(song))) continue;
    known.add(key(song));
    songs.push({title:song.title,slots:[...song.slots]});
    counts.songs++;
  }
  const persisted=[
    save('pedal.names',[...names]),
    save('pedal.favorites',[...favorites]),
    save('pedal.songs',songs)
  ].every(Boolean);
  return {...counts,persisted};
}
