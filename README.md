# Pedal Studio · TONEX Pedal

Editor no navegador para o **IK Multimedia TONEX Pedal** (o modelo grande, 3 footswitches,
50 bancos × A/B/C = 150 presets), feito para usar no **celular** e no desktop.

> Projeto independente. TONEX® e TONEX Pedal são marcas da IK Multimedia Production Srl.
> Este projeto não tem vínculo, endosso ou patrocínio da IK Multimedia.

## O que faz

**Editor**
- Banco (01–50) e slots A/B/C, com os nomes lidos do próprio pedal
- Cadeia do timbre com a ordem real dos blocos: Gate, Compressor, EQ, Modulação, Amplificador,
  Gabinete (VIR), Delay, Reverb
- 109 parâmetros com faixa e valor exato (Ganho, Volume, Presença, Profundidade, mics do VIR…)
- **Aplicar na pedaleira**, **Desfazer ajustes pendentes**, comparação **A · Original / B · Ajustado**
- **Salvar preset** em `.json` e **Abrir preset** (volta como ajustes pendentes)
- **Ouvir ao editar**: manda o parâmetro na hora

**Biblioteca**
- **Ler os 150 presets** com barra de progresso e cache local dos nomes
- Favoritos e músicas (setlists)
- **Exportar / Importar backup** (nomes, favoritos, músicas)

**Palco** · ordem das músicas, próximo/anterior
**Chocolate Plus** · planejador do footswitch M-Vave Chocolate Plus

## Como usar no celular

1. Chrome no Android → abrir o endereço do app → menu ⋮ → **Adicionar à tela inicial**
2. Pedal ligado, cabo **USB-C de dados**
3. **Conectar (USB)** → permitir → escolher a TONEX

No **Windows** o driver do pedal segura a interface USB, então use **Conectar (COM)**
(Web Serial). Feche o TONEX Editor antes: ele também ocupa a porta.

Requisitos: página em `https://` (ou `localhost`) e Chrome/Edge. WebUSB e Web Serial
não existem no Safari/iOS.

## Protocolo

TONEX Pedal (grande) ≠ TONEX ONE:

| | TONEX ONE | TONEX Pedal |
|---|---|---|
| USB | `0x1963:0x00d1` | **`0x1963:0x0068`** |
| Byte de sessão | `0x0b` | **`0x10`** |
| Estado | blob `0x0306` | **1 byte** `0x0201` — preset atual |
| Presets | 20 | **150** |
| Preset ≥ 128 | — | prefixo `0x80` antes do índice |

Transporte: CDC-ACM, framing HDLC (`0x7e`, escape `0x7d ^ 0x20`), CRC16 polinômio `0x8408`.
Comandos: `hello` (`B9 03 00 82 04 00 80 10 01 B9 02 02 10`), estado, `select` (`B9 02 <idx> 00`),
`details`, `parameter` (`… B9 04 02 00 <idx> 88 <float32 LE>`).

## Estrutura

```
index.html          shell do app (4 telas)
app.mjs             estado, telas, editor, biblioteca, palco
protocol.mjs        framing HDLC/CRC + comandos e parsers
usb.mjs             WebUSB + Web Serial (descobre as interfaces pelos descritores)
parameters.mjs      os 109 parâmetros e os grupos da cadeia
library.mjs         nomes, favoritos, músicas (localStorage)
midi.mjs            mapa de CC
chocolate.mjs       planejador do Chocolate Plus
backup.mjs          exportar / importar backup
monitor.mjs         monitor MIDI
sw.js               cache offline (network-first)
manifest.webmanifest
setlist/            app auxiliar: setlist + palco por MIDI CC (PWA separada)
tools/              servidor local + sonda de UI (CDP)
tests/              testes (node:test)
```

## Desenvolvimento

```bash
node tools/serve.mjs      # http://localhost:8125
node --test tests/        # testes
```

`tools/ui-probe.mjs` abre a página no Chrome headless via CDP e executa um script —
serve para testar cliques sem abrir o navegador na mão:

```bash
node tools/ui-probe.mjs http://localhost:8125/ "document.title"
```

## Créditos

- [Builty/TonexOneController](https://github.com/Builty/TonexOneController) — Apache-2.0 —
  protocolo do pedal grande e tabela de parâmetros (`tonex_params`)
- [acf1210/TUSB](https://github.com/acf1210/TUSB) — MIT — framing HDLC original
- [vit3k/tonex_controller](https://github.com/vit3k/tonex_controller) — engenharia reversa do USB
- [yvr-vibe/txone-studio](https://github.com/yvr-vibe/txone-studio) — MIT — referência de UX do editor
  do TONEX ONE (usado como inspiração; o app de `setlist/` reaproveita a camada de protocolo)

Licenças em [LICENSE](./LICENSE) e [THIRD_PARTY_LICENSES.txt](./THIRD_PARTY_LICENSES.txt).
