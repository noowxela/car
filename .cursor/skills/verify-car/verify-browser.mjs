#!/usr/bin/env node
// verify-browser: zero-dependency headless-Chrome driver for verification runs (Node 22+).
// Talks CDP over the built-in WebSocket. One Chrome per verification run, kept alive between commands.
//
//   verify-browser start                 launch headless Chrome (isolated profile) and open a blank tab
//   verify-browser goto URL              navigate and wait for load (+ network idle, best effort)
//   verify-browser eval 'JS'             evaluate JS in the page (awaited), print JSON
//   verify-browser click SELECTOR        real mouse click at the centre of the first match
//   verify-browser click-text TEXT       real mouse click on the visible button/label/a/[role] whose text equals TEXT
//   verify-browser click-at X Y          real mouse click at viewport coordinates (canvas)
//   verify-browser drag X1 Y1 X2 Y2      press, move in steps, release
//   verify-browser wheel X Y DY          mouse wheel at a point
//   verify-browser fill SELECTOR VALUE   focus, select all, insert text, fire input/change
//   verify-browser select SELECTOR VALUE choose an <option> value and fire input/change
//   verify-browser check SELECTOR on|off set a checkbox/radio through a real click
//   verify-browser press KEY             Enter Escape Tab Space ArrowUp/Down/Left/Right or a single character
//   verify-browser keydown CODE / keyup CODE   hold/release a key by KeyboardEvent.code (e.g. KeyW)
//   verify-browser upload SELECTOR FILE  set a file input's files
//   verify-browser text [SELECTOR]       visible innerText
//   verify-browser aria [SELECTOR]       outline of interactive elements: tag/role, name, state
//   verify-browser shot NAME.png         screenshot into the evidence dir
//   verify-browser save NAME.json 'JS'   evaluate JS and write the JSON result into the evidence dir
//   verify-browser log                   console errors/warnings, page errors, HTTP >= 400 and failed requests since start
//   verify-browser viewport W H          resize the viewport
//   verify-browser stop                  close this run's Chrome and remove its profile
//
// Environment: VERIFY_RUN (state dir, default /tmp/verify-browser-run), VERIFY_EVIDENCE (default $VERIFY_RUN/evidence),
// CHROME (default: google-chrome / chromium on PATH, or the macOS Google Chrome path).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';

const RUN = process.env.VERIFY_RUN || '/tmp/verify-browser-run';
const EVID = process.env.VERIFY_EVIDENCE || path.join(RUN, 'evidence');
const STATE = path.join(RUN, 'chrome.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  for (const c of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    try { return execSync('command -v ' + c, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch {}
  }
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (fs.existsSync(mac)) return mac;
  throw new Error('no Chrome found; set CHROME=/path/to/chrome');
}

async function start() {
  if (fs.existsSync(STATE)) {
    const s = JSON.parse(fs.readFileSync(STATE, 'utf8'));
    try { process.kill(s.pid, 0); console.log('already started, pid ' + s.pid); return; } catch {}
  }
  fs.mkdirSync(RUN, { recursive: true });
  fs.mkdirSync(EVID, { recursive: true });
  const profile = fs.mkdtempSync(path.join(RUN, 'profile-'));
  const child = spawn(chromePath(), [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, '--window-size=1280,800',
    '--no-first-run', '--no-default-browser-check', 'about:blank',
  ], { stdio: 'ignore', detached: true });
  child.unref();
  const portFile = path.join(profile, 'DevToolsActivePort');
  let port = null;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    if (fs.existsSync(portFile)) port = fs.readFileSync(portFile, 'utf8').split('\n')[0].trim();
  }
  if (!port) { try { process.kill(child.pid); } catch {} throw new Error('Chrome did not expose DevTools'); }
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    target = list.find((t) => t.type === 'page');
    if (!target) await sleep(100);
  }
  fs.writeFileSync(STATE, JSON.stringify({ pid: child.pid, port: Number(port), ws: target.webSocketDebuggerUrl, profile }));
  fs.writeFileSync(path.join(RUN, 'events.jsonl'), '');
  console.log('chrome started pid ' + child.pid + ' devtools port ' + port);
}

class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); this.handlers = []; }
  open() {
    return new Promise((res, rej) => {
      this.ws = new WebSocket(this.url);
      this.ws.onopen = () => res();
      this.ws.onerror = (e) => rej(new Error('CDP connect failed'));
      this.ws.onmessage = (m) => {
        const msg = JSON.parse(m.data);
        if (msg.id && this.pending.has(msg.id)) { const p = this.pending.get(msg.id); this.pending.delete(msg.id); msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result); }
        else if (msg.method) for (const h of this.handlers) h(msg);
      };
    });
  }
  send(method, params = {}) { const id = ++this.id; this.ws.send(JSON.stringify({ id, method, params })); return new Promise((res, rej) => this.pending.set(id, { res, rej })); }
  close() { try { this.ws.close(); } catch {} }
}

async function connect() {
  if (!fs.existsSync(STATE)) throw new Error('browser not started; run: verify-browser start');
  const s = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const c = new CDP(s.ws);
  await c.open();
  const evFile = path.join(RUN, 'events.jsonl');
  const requests = new Map();
  const rec = (o) => fs.appendFileSync(evFile, JSON.stringify(o) + '\n');
  c.handlers.push((m) => {
    const p = m.params;
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(p.type)) rec({ kind: 'console.' + p.type, text: p.args.map((a) => a.value !== undefined ? String(a.value) : a.description || '').join(' ').slice(0, 300) });
    if (m.method === 'Runtime.exceptionThrown') rec({ kind: 'pageerror', text: (p.exceptionDetails.exception?.description || p.exceptionDetails.text || '').slice(0, 300) });
    if (m.method === 'Log.entryAdded' && ['error', 'warning'].includes(p.entry.level) && !/favicon\.ico/.test(p.entry.url || '')) rec({ kind: 'log.' + p.entry.level, text: (p.entry.text + ' ' + (p.entry.url || '')).slice(0, 300) });
    if (m.method === 'Network.requestWillBeSent') requests.set(p.requestId, p.request.url);
    if (m.method === 'Network.responseReceived' && p.response.status >= 400 && !/favicon\.ico/.test(p.response.url)) rec({ kind: 'http' + p.response.status, text: p.response.url });
    if (m.method === 'Network.loadingFailed' && !p.canceled) rec({ kind: 'requestfailed', text: (requests.get(p.requestId) || '') + ' ' + p.errorText });
  });
  await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Network.enable'); await c.send('Page.enable');
  return c;
}

async function evaluate(c, expr) {
  const r = await c.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
}

async function centre(c, selector) {
  const box = await evaluate(c, '(() => { const el = document.querySelector(' + JSON.stringify(selector) + '); if (!el) return null; el.scrollIntoView({ block: "center", inline: "center" }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()');
  if (!box) throw new Error('no element matches ' + selector);
  if (!box.w || !box.h) throw new Error('element has no size (hidden?): ' + selector);
  return box;
}

async function mouseClick(c, x, y) {
  await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

const KEYS = {
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
  Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
};

async function keyEvent(c, type, k) {
  await c.send('Input.dispatchKeyEvent', { type: type === 'down' && k.text ? 'keyDown' : type === 'down' ? 'rawKeyDown' : 'keyUp', ...k });
}

async function main() {
  const [cmd, ...a] = process.argv.slice(2);
  if (cmd === 'start') return start();
  if (cmd === 'stop') {
    if (!fs.existsSync(STATE)) { console.log('browser not running'); return; }
    const s = JSON.parse(fs.readFileSync(STATE, 'utf8'));
    try { process.kill(s.pid, 'SIGTERM'); } catch {}
    for (let i = 0; i < 30; i++) { try { process.kill(s.pid, 0); await sleep(100); } catch { break; } }
    try { process.kill(s.pid, 'SIGKILL'); } catch {}
    fs.rmSync(s.profile, { recursive: true, force: true });
    fs.rmSync(STATE, { force: true });
    console.log('chrome stopped pid ' + s.pid);
    return;
  }
  const c = await connect();
  try {
    switch (cmd) {
      case 'goto': {
        let loaded = false;
        c.handlers.push((m) => { if (m.method === 'Page.loadEventFired') loaded = true; });
        fs.writeFileSync(path.join(RUN, 'events.jsonl'), '');
        await sleep(200);
        await c.send('Page.navigate', { url: a[0] });
        for (let i = 0; i < 300 && !loaded; i++) await sleep(100);
        await sleep(Number(process.env.VERIFY_SETTLE_MS || 1500));
        console.log('loaded ' + (await evaluate(c, 'location.href')) + ' title=' + JSON.stringify(await evaluate(c, 'document.title')));
        break;
      }
      case 'eval': console.log(JSON.stringify(await evaluate(c, a[0]), null, 1)); break;
      case 'click': { const b = await centre(c, a[0]); await mouseClick(c, b.x, b.y); await sleep(300); console.log('clicked ' + a[0]); break; }
      case 'click-text': {
        const sel = 'button, a, label, summary, [role=tab], [role=option], [role=button], input[type=radio]';
        const box = await evaluate(c, '(() => { const t = ' + JSON.stringify(a[0]) + '; const els = [...document.querySelectorAll(' + JSON.stringify(sel) + ')].filter(e => e.offsetParent !== null || e.getClientRects().length); const el = els.find(e => (e.innerText || e.value || "").trim() === t) || els.find(e => (e.getAttribute("aria-label") || e.title || "").trim() === t); if (!el) return null; el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
        if (!box) throw new Error('no visible control named ' + JSON.stringify(a[0]));
        await mouseClick(c, box.x, box.y); await sleep(300); console.log('clicked text ' + JSON.stringify(a[0])); break;
      }
      case 'click-at': await mouseClick(c, Number(a[0]), Number(a[1])); await sleep(300); console.log('clicked at ' + a[0] + ',' + a[1]); break;
      case 'drag': {
        const [x1, y1, x2, y2] = a.map(Number);
        await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1 });
        await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', clickCount: 1 });
        for (let i = 1; i <= 12; i++) { await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1 + (x2 - x1) * i / 12, y: y1 + (y2 - y1) * i / 12, button: 'left' }); await sleep(30); }
        await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1 });
        await sleep(500); console.log('dragged'); break;
      }
      case 'wheel': await c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Number(a[0]), y: Number(a[1]), deltaX: 0, deltaY: Number(a[2]) }); await sleep(400); console.log('wheel'); break;
      case 'fill': {
        await centre(c, a[0]);
        await evaluate(c, '(() => { const el = document.querySelector(' + JSON.stringify(a[0]) + '); el.focus(); if (el.select) el.select(); })()');
        await c.send('Input.insertText', { text: a[1] ?? '' });
        await evaluate(c, '(() => { const el = document.querySelector(' + JSON.stringify(a[0]) + '); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); })()');
        await sleep(400); console.log('filled ' + a[0]); break;
      }
      case 'select': {
        const ok = await evaluate(c, '(() => { const el = document.querySelector(' + JSON.stringify(a[0]) + '); if (!el) return false; el.value = ' + JSON.stringify(a[1]) + '; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); return el.value === ' + JSON.stringify(a[1]) + '; })()');
        if (!ok) throw new Error('could not select ' + a[1] + ' in ' + a[0]);
        await sleep(400); console.log('selected ' + a[1]); break;
      }
      case 'check': {
        const want = a[1] !== 'off';
        const cur = await evaluate(c, 'document.querySelector(' + JSON.stringify(a[0]) + ')?.checked');
        if (cur === undefined) throw new Error('no checkbox ' + a[0]);
        if (cur !== want) { const b = await centre(c, a[0]); await mouseClick(c, b.x, b.y); await sleep(300); }
        console.log(a[0] + ' checked=' + (await evaluate(c, 'document.querySelector(' + JSON.stringify(a[0]) + ').checked'))); break;
      }
      case 'press': {
        const k = KEYS[a[0]] || (a[0].length === 1 ? { key: a[0], code: 'Key' + a[0].toUpperCase(), text: a[0] } : null);
        if (!k) throw new Error('unknown key ' + a[0]);
        await keyEvent(c, 'down', k); await keyEvent(c, 'up', k); await sleep(300); console.log('pressed ' + a[0]); break;
      }
      case 'keydown': case 'keyup': {
        const code = a[0];
        const key = code.startsWith('Key') ? code.slice(3).toLowerCase() : code.startsWith('Arrow') ? code : code === 'ShiftLeft' ? 'Shift' : code;
        await c.send('Input.dispatchKeyEvent', { type: cmd === 'keydown' ? 'rawKeyDown' : 'keyUp', code, key });
        console.log(cmd + ' ' + code); break;
      }
      case 'upload': {
        const doc = await c.send('DOM.getDocument');
        const n = await c.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: a[0] });
        if (!n.nodeId) throw new Error('no file input ' + a[0]);
        await c.send('DOM.setFileInputFiles', { nodeId: n.nodeId, files: a.slice(1).map((f) => path.resolve(f)) });
        await sleep(500); console.log('uploaded ' + a.slice(1).join(',')); break;
      }
      case 'text': console.log(await evaluate(c, '(document.querySelector(' + JSON.stringify(a[0] || 'body') + ') || {}).innerText || ""')); break;
      case 'aria': {
        console.log(await evaluate(c, '(() => { const root = document.querySelector(' + JSON.stringify(a[0] || 'body') + '); const out = []; for (const el of root.querySelectorAll("h1,h2,h3,button,a,input,select,summary,label,[role],[aria-pressed],[aria-selected]")) { if (!(el.offsetParent !== null || el.getClientRects().length)) continue; const role = el.getAttribute("role") || el.tagName.toLowerCase(); const name = (el.getAttribute("aria-label") || el.innerText || el.value || el.placeholder || el.title || "").trim().replace(/\\s+/g, " ").slice(0, 80); const st = []; for (const at of ["aria-pressed","aria-selected","aria-expanded","aria-checked"]) if (el.hasAttribute(at)) st.push(at + "=" + el.getAttribute(at)); if (el.tagName === "INPUT" && ["checkbox","radio","range"].includes(el.type)) st.push(el.type === "range" ? "value=" + el.value : "checked=" + el.checked); if (el.tagName === "SELECT") st.push("value=" + el.value); if (el.id) st.push("#" + el.id); out.push(role + " " + JSON.stringify(name) + (st.length ? " [" + st.join(" ") + "]" : "")); } return out.join("\\n"); })()'));
        break;
      }
      case 'shot': { fs.mkdirSync(EVID, { recursive: true }); const r = await c.send('Page.captureScreenshot', { format: 'png' }); const f = path.join(EVID, a[0]); fs.writeFileSync(f, Buffer.from(r.data, 'base64')); console.log('screenshot ' + f); break; }
      case 'save': { fs.mkdirSync(EVID, { recursive: true }); const v = await evaluate(c, a[1]); const f = path.join(EVID, a[0]); fs.writeFileSync(f, JSON.stringify(v, null, 1) + '\n'); console.log('saved ' + f); break; }
      case 'log': { const f = path.join(RUN, 'events.jsonl'); const lines = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : ''; console.log(lines || '(no console errors, page errors or failed requests recorded)'); break; }
      case 'viewport': await c.send('Emulation.setDeviceMetricsOverride', { width: Number(a[0]), height: Number(a[1]), deviceScaleFactor: 1, mobile: Number(a[0]) < 600 }); console.log('viewport ' + a[0] + 'x' + a[1]); break;
      default: console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).join('\n'));
    }
  } finally { c.close(); }
}
main().catch((e) => { console.error('verify-browser: ' + e.message); process.exit(1); });
