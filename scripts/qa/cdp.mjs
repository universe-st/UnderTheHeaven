#!/usr/bin/env node
/**
 * 零依赖 CDP 截图/交互小工具（配合无头 Chrome 使用）。
 *
 * 使用前先启动一个隔离的 Chrome：
 *   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
 *     --headless=new --remote-debugging-port=9222 --disable-gpu \
 *     --hide-scrollbars --mute-audio --window-size=2400,1080 \
 *     --user-data-dir=/tmp/uth-chrome-cdp about:blank
 *
 * CLI：
 *   node scripts/qa/cdp.mjs shot <url> <out.png> [waitMs=9000] [width=2400] [height=1080]
 *   node scripts/qa/cdp.mjs eval <url> "<js expression>" [waitMs=9000] [width] [height]
 *   node scripts/qa/cdp.mjs run <scenario.mjs>   # 场景文件 export default async (ctx) => {}
 *
 * 场景脚本 ctx 提供： goto / wait / shot / click / drag / type / key / evaluate / logs / sleep / close
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const HOST = process.env.CDP_HOST || 'http://127.0.0.1:9222';

class CDPPage {
  constructor(wsUrl, targetId) {
    this.wsUrl = wsUrl;
    this.targetId = targetId;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.consoleLogs = [];
    this.exceptions = [];
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${msg.error.message || 'CDP error'} (${JSON.stringify(msg.error)})`));
        else p.resolve(msg.result);
        return;
      }
      const handler = this.listeners.get(msg.method);
      if (handler) handler(msg.params);
    });
    await this.send('Runtime.enable');
    await this.send('Page.enable');
    await this.send('Log.enable');
    this.on('Runtime.consoleAPICalled', (params) => {
      const text = (params.args || []).map((a) => a.value ?? a.description ?? a.type).join(' ');
      this.consoleLogs.push({ type: params.type, text });
    });
    this.on('Runtime.exceptionThrown', (params) => {
      const d = params.exceptionDetails || {};
      this.exceptions.push({
        text: d.text || '',
        description: d.exception?.description || '',
        url: d.url || '',
        line: d.lineNumber,
      });
    });
    this.on('Log.entryAdded', (params) => {
      const e = params.entry || {};
      if (e.level === 'error') this.consoleLogs.push({ type: 'log-error', text: e.text || '' });
    });
  }

  on(method, handler) {
    this.listeners.set(method, handler);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async close() {
    try {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.close();
    } catch { /* ignore */ }
    try {
      await fetch(`${HOST}/json/close/${this.targetId}`);
    } catch { /* ignore */ }
  }
}

async function openPage({ width = 2400, height = 1080 } = {}) {
  const res = await fetch(`${HOST}/json/new?about:blank`, { method: 'PUT' });
  if (!res.ok) throw new Error(`无法创建 CDP 页面：${res.status} ${await res.text()}`);
  const target = await res.json();
  const page = new CDPPage(target.webSocketDebuggerUrl, target.id);
  await page.connect();
  await page.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
    screenWidth: width, screenHeight: height,
  });
  return page;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function makeContext(page) {
  const ctx = {
    async goto(url, waitMs = 0) {
      await page.send('Page.navigate', { url });
      await sleep(waitMs);
    },
    sleep,
    async wait(ms) { await sleep(ms); },
    async shot(outPath, opts = {}) {
      const abs = path.resolve(outPath);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      const params = { format: 'png', captureBeyondViewport: false, fromSurface: true, ...opts };
      const { data } = await page.send('Page.captureScreenshot', params);
      await fs.writeFile(abs, Buffer.from(data, 'base64'));
      return abs;
    },
    async click(x, y, opts = {}) {
      const { button = 'left', clickCount = 1, holdMs = 40 } = opts;
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
      await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons: button === 'left' ? 1 : 2, clickCount });
      await sleep(holdMs);
      await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount });
    },
    async move(x, y) {
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
    },
    async drag(x1, y1, x2, y2, steps = 12, holdMs = 60) {
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1, button: 'none', buttons: 0 });
      await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', buttons: 1, clickCount: 1 });
      await sleep(holdMs);
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        await page.send('Input.dispatchMouseEvent', {
          type: 'mouseMoved', x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t, button: 'left', buttons: 1,
        });
        await sleep(16);
      }
      await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', buttons: 0, clickCount: 1 });
    },
    async wheel(x, y, deltaY) {
      await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY });
    },
    async type(text) {
      await page.send('Input.insertText', { text });
    },
    async key(key, code = '', modifiers = 0) {
      const vk = key.length === 1 ? key.toUpperCase().charCodeAt(0) : ({ Enter: 13, Escape: 27, Tab: 9, Space: 32 }[key] || 0);
      await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, modifiers });
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers });
    },
    async evaluate(expression, { awaitPromise = true } = {}) {
      const result = await page.send('Runtime.evaluate', {
        expression, returnByValue: true, awaitPromise, userGesture: true,
      });
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'evaluate failed');
      }
      return result.result?.value;
    },
    async setStorage(key, value) {
      await ctx.evaluate(`localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(value)})`);
    },
    async clearStorage() {
      await ctx.evaluate('localStorage.clear()');
    },
    logs() {
      return { console: [...page.consoleLogs], exceptions: [...page.exceptions] };
    },
    clearLogs() {
      page.consoleLogs.length = 0;
      page.exceptions.length = 0;
    },
    raw: page,
    close: () => page.close(),
  };
  return ctx;
}

async function runCli() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === '--help' || command === '-h') {
    console.log('Usage: node scripts/qa/cdp.mjs shot <url> <out.png> [waitMs] [width] [height]');
    console.log('       node scripts/qa/cdp.mjs eval <url> "<js>" [waitMs] [width] [height]');
    console.log('       node scripts/qa/cdp.mjs run <scenario.mjs>');
    return;
  }

  if (command === 'shot') {
    const [url, out, waitMs = '9000', width = '2400', height = '1080'] = args;
    if (!url || !out) throw new Error('shot 需要 <url> <out.png>');
    const page = await openPage({ width: Number(width), height: Number(height) });
    const ctx = makeContext(page);
    try {
      await ctx.goto(url, Number(waitMs));
      await ctx.shot(out);
      const logs = ctx.logs();
      console.log(JSON.stringify({ out: path.resolve(out), console: logs.console.slice(-20), exceptions: logs.exceptions }, null, 2));
    } finally {
      await ctx.close();
    }
    return;
  }

  if (command === 'eval') {
    const [url, expression, waitMs = '9000', width = '2400', height = '1080'] = args;
    if (!url || !expression) throw new Error('eval 需要 <url> <js>');
    const page = await openPage({ width: Number(width), height: Number(height) });
    const ctx = makeContext(page);
    try {
      await ctx.goto(url, Number(waitMs));
      const value = await ctx.evaluate(expression);
      console.log(JSON.stringify({ value, logs: ctx.logs() }, null, 2));
    } finally {
      await ctx.close();
    }
    return;
  }

  if (command === 'run') {
    const [scenarioPath] = args;
    if (!scenarioPath) throw new Error('run 需要 <scenario.mjs>');
    const mod = await import(pathToFileURL(path.resolve(scenarioPath)).href);
    const scenario = mod.default;
    if (typeof scenario !== 'function') throw new Error('场景文件必须 export default async (ctx) => {}');
    // 场景可通过 export const meta = { width, height } 指定视口
    const page = await openPage({ width: mod.meta?.width ?? 2400, height: mod.meta?.height ?? 1080 });
    const ctx = makeContext(page);
    try {
      const result = await scenario(ctx);
      const logs = ctx.logs();
      console.log(JSON.stringify({ result, console: logs.console.slice(-30), exceptions: logs.exceptions }, null, 2));
    } finally {
      await ctx.close();
    }
    return;
  }

  throw new Error(`未知命令：${command}`);
}

runCli().catch((err) => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
