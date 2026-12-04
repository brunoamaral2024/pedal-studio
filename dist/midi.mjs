// IK Multimedia TONEX Pedal user manual, MIDI specifications (pp. 35–40).
const range='0–127';
const power='0 desligado · 127 ligado';
const position='0 antes do amp · 127 depois do amp';
const sync='0 desligado · 127 sincronizado';
const trigger='Disparo (Toggle no manual)';
const microphones='0 condensador · 1 dinâmico · 2 de fita';

const numbered=(first,names)=>names.map((name,i)=>[first+i,name]);

export const midiGroups={
  'Presets e bancos':[
    [0,'Banco MIDI (Bank Select)','0: primeiros 128 slots · 1: últimos 22 slots'],
    [12,'Ativar ou fazer bypass do preset',power],
    [86,'Preset anterior',trigger],[87,'Próximo preset',trigger],
    [89,'Banco anterior',trigger],[90,'Próximo banco',trigger]
  ],
  'Execução':[
    [9,'Afinador',trigger],[10,'Tap tempo',trigger],
    [11,'Pedal de expressão'],[88,'BPM']
  ],
  'Timbre':[[102,'Ganho'],[103,'Volume do modelo'],[104,'Mistura do modelo'],[106,'Presença'],[107,'Profundidade']],
  'Gate':[[13,'Posição do gate','0 primeiro · 127 depois do amp'],[14,'Noise gate',power],...numbered(15,['Limiar','Release','Atenuação'])],
  'Compressor':[[18,'Compressor',power],...numbered(19,['Limiar','Ganho','Ataque','Posição'])],
  'EQ':numbered(23,['Graves','Frequência dos graves','Médios','Q dos médios','Frequência dos médios','Agudos','Frequência dos agudos','Posição']),
  'VIR':[
    [108,'Ressonância'],[109,'Microfone 1',microphones],
    [110,'Microfone 1 X'],[111,'Microfone 1 Z'],[112,'Microfone 2',microphones],
    [113,'Microfone 2 X'],[114,'Microfone 2 Z'],[115,'Mistura dos microfones']
  ],
  'Modulação':[
    [31,'Posição da modulação',position],[32,'Modulação',power],
    [33,'Tipo de modulação','0 Chorus · 1 Tremolo · 2 Phaser · 3 Flanger · 4 Rotary'],
    ...[
      [34,'Chorus',['Velocidade / divisão','Profundidade','Nível']],
      [38,'Tremolo',['Velocidade / divisão','Forma','Abertura','Nível']],
      [43,'Phaser',['Velocidade / divisão','Profundidade','Nível']],
      [47,'Flanger',['Velocidade / divisão','Profundidade','Feedback','Nível']],
      [52,'Rotary',['Velocidade / divisão','Raio','Abertura','Nível']]
    ].flatMap(([cc,label,params])=>[
      [cc,label+' · Sync',sync],
      ...numbered(cc+1,params.map(param=>label+' · '+param))
    ])
  ],
  'Delay':[
    [1,'Posição do delay',position],[2,'Delay',power],[3,'Tipo de delay','0 Digital · 1 Tape'],
    ...[[4,'Digital'],[91,'Tape']].flatMap(([cc,label])=>[
      [cc,label+' · Sync',sync],[cc+1,label+' · Tempo / divisão'],
      [cc+2,label+' · Feedback'],[cc+3,label+' · Modo','0 normal · 64 ping-pong'],
      [cc+4,label+' · Mistura']
    ])
  ],
  'Reverb':[
    [75,'Reverb',power],[84,'Posição do reverb','0 depois do amp · 127 último'],
    [85,'Tipo de reverb','0 Spring 1 · 1 Spring 2 · 2 Spring 3 · 3 Spring 4 · 4 Room · 5 Plate'],
    ...[[59,'Spring 1'],[63,'Spring 2'],[67,'Spring 3'],[80,'Spring 4'],[71,'Room'],[76,'Plate']].flatMap(([cc,label])=>
      numbered(cc,['Tempo','Pré-delay','Cor','Mistura'].map(param=>label+' · '+param))
    )
  ]
};
export const midiCommands=Object.entries(midiGroups).flatMap(([group,entries])=>
  entries.map(([cc,name,value=range])=>({cc,name,value,group}))
);
