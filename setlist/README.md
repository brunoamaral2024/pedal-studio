# Pedal Studio · TONEX Pedal

App para o **IK Multimedia TONEX Pedal** (o modelo grande, 3 footswitches, 150 presets), feito para
usar no celular e no desktop.

Duas partes:

| Página | O que faz | Transporte |
| --- | --- | --- |
| `index.html` | **Setlists / palco** — organiza músicas, manda preset pro pedal, tap tempo, volume | MIDI (Web MIDI) |
| `editor.html` | **Editor** — lê o preset do pedal (nome + 109 parâmetros), troca preset, edita efeitos | USB (WebUSB) |

> Projeto independente. TONEX® e TONEX Pedal são marcas da IK Multimedia Production Srl.
> Sem vínculo, endosso ou patrocínio da IK Multimedia.

## Estado

O **protocolo do pedal grande é diferente do TONEX ONE** e foi levantado do
[Builty/TonexOneController](https://github.com/Builty/TonexOneController) (Apache-2.0):

| | TONEX ONE | TONEX Pedal (grande) |
| --- | --- | --- |
| USB | VID `0x1963` / PID `0x00d1` | VID `0x1963` / **PID `0x0068`** |
| Byte de sessão | `0x0b` | **`0x10`** |
| Estado | blob grande (`0x0306`): slots A/B/C, cores, bypass, tempo | **1 byte** (`0x0201`): preset atual |
| Presets | 20 | **150** (50 bancos × A/B/C) |
| Globais | dentro do estado | blob separado (`0x0206`, ~3,5 KB) |
| Troca de preset | reescrever o estado | comando dedicado `b9 03 81 01 …` |
| Parâmetros | 109 floats | **iguais**: 109 floats, mesmo marcador `BA 03 BA 6D` |

Consequência prática: o editor lê e escreve **nome, 109 parâmetros e preset atual**; o que o pedal
grande não expõe no estado (cores por preset, bypass, tempo no pacote de estado) ainda não tem UI.

O relatório completo do protocolo (com `arquivo:linha` de cada conclusão) está em
[`.research/PROTOCOL-TONEX-PEDAL.md`](../.research/PROTOCOL-TONEX-PEDAL.md).

## Rodar

```bash
node tools/serve.mjs     # http://localhost:8123  (setlist) e /editor.html
npm test                 # 43 testes (setlist, MIDI e protocolo USB)
```

WebUSB e Web MIDI exigem contexto seguro: `localhost` ou `https://`. No Android, Chrome.

## Como conectar

**Editor (USB):** celular → cabo USB-C de dados → TONEX Pedal. Feche o TONEX Editor do PC antes
(o sistema pode ser o dono da interface). Toque em *Conectar pedal*.

**Setlist (MIDI):** celular → adaptador USB-C → MIDI (classe-compliant) → cabo MIDI 5 pinos no
**MIDI IN** do pedal. Aí o app manda Program Change.

## Estrutura

```
index.html            setlist / palco (PWA, tabs embaixo)
editor.html           editor USB
src/core.js           regras de setlist, presets e bancos
src/midi.js           Web MIDI (CC/PC) + log
src/store.js          persistência (localStorage)
src/app.js            UI do setlist
src/tonex/protocol.js framing HDLC + CRC16 + comandos/respostas do pedal grande
src/tonex/usb.js      driver WebUSB (CDC-ACM, handshake, fila)
src/tonex/parameters.js  os 109 parâmetros (nomes, faixas, padrões)
src/tonex/labels.js   índices 0-based → "07B"
src/editor.js         UI do editor
assets/style.css      tema base
assets/editor.css     estilos do editor
tests/                node:test
tools/serve.mjs       servidor estático
tools/make_icons.py   ícones
```

## Créditos

- [yvr-vibe/txone-studio](https://github.com/yvr-vibe/txone-studio) — MIT — framing, driver WebUSB e tabela de parâmetros
- [Builty/TonexOneController](https://github.com/Builty/TonexOneController) — Apache-2.0 — protocolo do pedal grande e mapa de CC
- [acf1210/TUSB](https://github.com/acf1210/TUSB) — MIT — framing HDLC original
- [vit3k/tonex_controller](https://github.com/vit3k/tonex_controller) — engenharia reversa do USB do TONEX

Licenças em [LICENSE](./LICENSE) e [THIRD_PARTY_LICENSES.txt](./THIRD_PARTY_LICENSES.txt).

## Próximos passos

- [ ] Validar com o pedal na mão: dump do `0x0201` e do preset 0/129 (base 0-based e prefixo `0x80`)
- [ ] Ler a lista dos 150 nomes de uma vez (cache local) e mostrar no navegador de presets
- [ ] Globais (`0x0206`): tempo, input trim, tuning, cab bypass — **com backup antes de escrever**
- [ ] UI de bancos A/B/C por banco, como no pedal
- [ ] Deploy no GitHub Pages
