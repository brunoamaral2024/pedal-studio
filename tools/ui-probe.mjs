// harness de UI via CDP: abre a página, executa JS e devolve o resultado
import { spawn } from 'node:child_process';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9333;
const url = process.argv[2] || 'http://localhost:8125/';
const script = process.argv[3] || 'document.title';

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--disable-extensions',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${process.env.TEMP}\\cdp-${Date.now()}`,
    '--window-size=1280,900',
    url,
  ],
  { stdio: 'ignore' },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function targets() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch {}
    await sleep(250);
  }
  throw Error('não achei a página no CDP');
}

const page = await targets();
await sleep(1500);

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
await new Promise((r) => ws.addEventListener('open', r));

function send(method, params = {}) {
  const mid = ++id;
  return new Promise((resolve) => {
    pending.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
}

await send('Runtime.enable');
await send('Log.enable');

const mode = process.argv[4];
if (mode === 'mobile') {
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await sleep(300);
}

const logs = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === 'Runtime.consoleAPICalled') {
    logs.push(
      'console: ' + msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' '),
    );
  }
  if (msg.method === 'Log.entryAdded') {
    logs.push(`${msg.params.entry.level}: ${msg.params.entry.text}`);
  }
});

await sleep(1200);
const result = await send('Runtime.evaluate', {
  expression: script,
  awaitPromise: true,
  returnByValue: true,
});

console.log('RESULT:', JSON.stringify(result.result?.result?.value ?? result.result, null, 2));
if (logs.length) console.log('LOGS:\n' + logs.join('\n'));

const shot = process.argv[5];
if (shot) {
  const png = await send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(shot, Buffer.from(png.result.data, 'base64'));
  console.log('screenshot:', shot);
}

ws.close();
chrome.kill();
process.exit(0);
