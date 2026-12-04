// Minimal Chrome DevTools Protocol driver for headless Edge: open pages, run JS, collect errors.
import { spawn } from 'child_process';
import fs from 'fs';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROFILE = process.env.TEMP + '/cdp-profile-' + Date.now();

export async function launch(width = 1280, height = 900) {
  const proc = spawn(EDGE, ['--headless=new', '--disable-gpu', '--remote-debugging-port=9333', `--user-data-dir=${PROFILE}`,
    `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' });
  let targets;
  for (let i = 0; i < 50; i++) {
    try { targets = await (await fetch('http://127.0.0.1:9333/json')).json(); if (targets.length) break; } catch {}
    await new Promise(r => setTimeout(r, 200));
  }
  const page = targets.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split('\n')[0]);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error ' + m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 200));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push('log ' + m.params.entry.text.slice(0, 160) + ' ' + (m.params.entry.url || ''));
    if (m.method === 'Page.javascriptDialogOpening') { errors.push('DIALOG ' + m.params.message.slice(0, 80)); send('Page.handleJavaScriptDialog', { accept: true }); }
  };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
  const api = {
    errors,
    async goto(url, wait = 6000) { errors.length = 0; await send('Page.navigate', { url }); await new Promise(r => setTimeout(r, wait)); },
    async js(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, replMode: true });
      if (r.result?.exceptionDetails) return { __error: r.result.exceptionDetails.exception?.description?.split('\n')[0] || r.result.exceptionDetails.text };
      return r.result?.result?.value;
    },
    async shot(path) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path, Buffer.from(r.result.data, 'base64')); },
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    async close() { ws.close(); proc.kill(); },
  };
  return api;
}
