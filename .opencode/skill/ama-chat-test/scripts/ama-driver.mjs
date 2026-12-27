#!/usr/bin/env node
// AMA chat driver: headless Playwright daemon + compact CLI for live recruiter tests.
// Client commands print one JSON line. The daemon holds one fresh browser context per run.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const DEFAULT_URL = process.env.AMA_URL || 'http://localhost:3000/ama';
const STATE_FILE = process.env.AMA_DRIVER_STATE || '/tmp/opencode/ama-driver.json';
const LOG_FILE = process.env.AMA_DRIVER_LOG || '/tmp/opencode/ama-driver.log';
const TIMEOUT_MS = Number(process.env.AMA_TIMEOUT_MS || 90000);

const SEL = {
  ta: 'textarea[aria-label="Message input"], textarea[placeholder="Ask me anything..."]',
  send: 'button[aria-label="Send message"], button[title="Send message"]',
  cancel: 'button[aria-label="Cancel request"], button[title="Cancel request"]',
  reset: 'button[aria-label="Reset chat"], button[title="Reset chat"]',
  starters: '#chat-starter-messages button',
  user: '[role="user-message"]',
  assistant: '[role="assistant-message"]',
  error: '[role="alert"]',
  completed: 'section[aria-label="Chat messages"] > div > div > div[role="assistant-message"]',
  streaming: 'section[aria-label="Chat messages"] > div > div > div > div > div[role="assistant-message"]',
  last: 'section[aria-label="Chat messages"] > div > div:last-child > div[role="assistant-message"]',
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadChromium() {
  try {
    return (await import('playwright')).chromium;
  } catch {
    const require = createRequire(path.join(process.cwd(), 'package.json'));
    return require('playwright').chromium;
  }
}

// ---------------------------------------------------------------------------
// Daemon (serve)
// ---------------------------------------------------------------------------

let server = null;
let browser = null;
let context = null;
let page = null;
let busy = false;
let shuttingDown = false;

async function ensureBrowser() {
  if (!browser || !browser.isConnected()) {
    const chromium = await loadChromium();
    browser = await chromium.launch({ headless: !process.env.AMA_HEADFUL });
  }
}

async function getStarters() {
  return page.evaluate((sel) =>
    [...document.querySelectorAll(sel.starters)].map((el) => (el.textContent || '').trim()), SEL);
}

async function getState() {
  return page.evaluate((s) => {
    const bubbles = [...document.querySelectorAll('[role="assistant-message"]')];
    const loading = !!document.querySelector(s.cancel);
    const streaming = bubbles.some((el) => !el.matches(s.completed));
    const alertEl = document.querySelector(s.error);
    const errorText = alertEl ? (alertEl.textContent || '').trim() : '';
    return {
      idle: !loading && !streaming && !!document.querySelector(s.send),
      loading,
      streaming,
      users: document.querySelectorAll(s.user).length,
      assistants: bubbles.length,
      error: errorText || null,
      starters: [...document.querySelectorAll(s.starters)].map((el) => (el.textContent || '').trim()),
    };
  }, SEL);
}

async function readLastReply() {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return '';
    const text = (el.innerText || el.textContent || '').trim();
    return text.replace(/^🤖\uFE0F?\s*/, '').trim();
  }, SEL.last);
}

async function waitForCommit(beforeCount, timeout = TIMEOUT_MS) {
  await page.waitForFunction(({ sel, n }) => {
    const bubbles = [...document.querySelectorAll('[role="assistant-message"]')];
    return bubbles.length > n && bubbles.every((el) => el.matches(sel));
  }, { sel: SEL.completed, n: beforeCount }, { timeout, polling: 200 });
}

async function typePrompt(text) {
  await page.evaluate(({ value }) => {
    const el = document.querySelector('textarea[aria-label="Message input"]')
      || document.querySelector('textarea[placeholder="Ask me anything..."]');
    if (!el) throw new Error('message textarea not found');
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, { value: text });
  await page.waitForFunction(() => {
    const btn = document.querySelector('button[aria-label="Send message"], button[title="Send message"]');
    return !!btn && !btn.disabled;
  }, null, { timeout: 5000, polling: 50 });
}

async function newSession(url = DEFAULT_URL) {
  await ensureBrowser();
  if (context) await context.close().catch(() => {});
  context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector(SEL.ta, { timeout: 30000 });
  await page.waitForFunction(() => (
    document.querySelector('#chat-starter-messages button')
    || document.querySelector('[role="user-message"]')
    || document.querySelector('[role="assistant-message"]')
  ), null, { timeout: 30000 });
  let resetApplied = false;
  if ((await page.locator(SEL.starters).count()) === 0) {
    await page.click(SEL.reset);
    await page.waitForSelector(SEL.starters, { timeout: 15000 });
    resetApplied = true;
  }
  return {
    ok: true,
    url: page.url(),
    title: await page.title(),
    starters: await getStarters(),
    resetApplied,
  };
}

async function assertIdle() {
  const st = await getState();
  if (!st.idle) return { ok: false, error: 'response active - wait or reset before sending', state: st };
  return null;
}

async function sendPrompt(text, { timeout = TIMEOUT_MS } = {}) {
  if (!page) return { ok: false, error: 'no active page - run start first' };
  const guard = await assertIdle();
  if (guard) return guard;
  const before = await page.locator(SEL.assistant).count();
  await typePrompt(text);
  const t0 = Date.now();
  await page.click(SEL.send);
  const firstP = page.waitForFunction(
    (n) => document.querySelectorAll('[role="assistant-message"]').length > n,
    before,
    { timeout, polling: 100 },
  ).then(() => Date.now() - t0).catch(() => null);
  await waitForCommit(before, timeout);
  const ms = Date.now() - t0;
  const firstChunkMs = await firstP;
  const reply = await readLastReply();
  const st = await getState();
  return {
    ok: true,
    ms,
    firstChunkMs,
    users: st.users,
    assistants: st.assistants,
    error: st.error,
    reply,
  };
}

async function sendStarter(index = 1) {
  if (!page) return { ok: false, error: 'no active page - run start first' };
  const guard = await assertIdle();
  if (guard) return guard;
  const labels = await getStarters();
  const i = Number(index) - 1;
  if (!labels.length) return { ok: false, error: 'no starters on page (thread not empty?)' };
  if (!Number.isInteger(i) || i < 0 || i >= labels.length) {
    return { ok: false, error: `starter index out of range (1-${labels.length})` };
  }
  const before = await page.locator(SEL.assistant).count();
  const t0 = Date.now();
  await page.locator(SEL.starters).nth(i).click();
  const firstP = page.waitForFunction(
    (n) => document.querySelectorAll('[role="assistant-message"]').length > n,
    before,
    { timeout: TIMEOUT_MS, polling: 100 },
  ).then(() => Date.now() - t0).catch(() => null);
  await waitForCommit(before);
  const ms = Date.now() - t0;
  const firstChunkMs = await firstP;
  const reply = await readLastReply();
  const st = await getState();
  return {
    ok: true,
    prompt: labels[i],
    ms,
    firstChunkMs,
    users: st.users,
    assistants: st.assistants,
    error: st.error,
    reply,
  };
}

async function cancelPrompt(text) {
  if (!page) return { ok: false, error: 'no active page - run start first' };
  const guard = await assertIdle();
  if (guard) return guard;
  const before = await page.locator(SEL.assistant).count();
  await typePrompt(text);
  const t0 = Date.now();
  await page.click(SEL.send);
  await page.waitForSelector(SEL.cancel, { timeout: 5000 });
  const cancelMs = Date.now() - t0;
  await page.click(SEL.cancel);
  await page.waitForFunction((s) => {
    if (document.querySelector(s.cancel)) return false;
    const bubbles = [...document.querySelectorAll('[role="assistant-message"]')];
    return bubbles.every((el) => el.matches(s.completed)) && !!document.querySelector(s.send);
  }, SEL, { timeout: 15000, polling: 100 });
  // Give a cancelled empty bubble a moment to commit (if the UI does commit one).
  await page.waitForFunction(
    (n) => document.querySelectorAll('[role="assistant-message"]').length > n,
    before,
    { timeout: 3000, polling: 100 },
  ).catch(() => {});
  const ms = Date.now() - t0;
  const st = await getState();
  const lastReply = await readLastReply();
  return {
    ok: true,
    cancelled: true,
    cancelMs,
    ms,
    users: st.users,
    assistants: st.assistants,
    emptyBubble: st.assistants > before && !lastReply,
    lastReply,
    error: st.error,
  };
}

async function resetChat() {
  if (!page) return { ok: false, error: 'no active page - run start first' };
  const st0 = await getState();
  if (!st0.idle) return { ok: false, error: 'cannot reset while response active', ...st0, idle: false };
  await page.click(SEL.reset);
  await page.waitForSelector(SEL.starters, { timeout: 15000 });
  const st = await getState();
  return { ok: true, users: st.users, assistants: st.assistants, starters: st.starters };
}

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  try { await context?.close(); } catch {}
  try { await browser?.close(); } catch {}
  try { fs.unlinkSync(STATE_FILE); } catch {}
  try { server?.close(); } catch {}
  process.exit(0);
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return {}; }
}

async function handle(req, res) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const method = req.method || 'GET';
  if (method === 'GET' && url.pathname === '/health') {
    return sendJson(res, 200, { ok: true, busy, url: page?.url() ?? null });
  }
  if (method === 'POST' && url.pathname === '/stop') {
    sendJson(res, 200, { ok: true, stopped: true });
    res.on('finish', () => setTimeout(shutdown, 50));
    return;
  }
  if (method === 'GET' && url.pathname === '/state') {
    if (!page) return sendJson(res, 409, { ok: false, error: 'no active page - run start first' });
    return sendJson(res, 200, { ok: true, ...(await getState()), lastReply: await readLastReply() });
  }
  if (busy) return sendJson(res, 409, { ok: false, error: 'driver busy: wait for the current turn' });
  const body = method === 'POST' ? await readJson(req) : {};
  if (url.pathname === '/new') {
    busy = true;
    try {
      return sendJson(res, 200, await newSession(body.url || DEFAULT_URL));
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: String(err?.message || err) });
    } finally {
      busy = false;
    }
  }
  if (url.pathname === '/reset') {
    busy = true;
    try {
      return sendJson(res, 200, await resetChat());
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: String(err?.message || err) });
    } finally {
      busy = false;
    }
  }
  if (method === 'POST' && ['/send', '/starter', '/cancel'].includes(url.pathname)) {
    busy = true;
    try {
      let out;
      if (url.pathname === '/send') out = await sendPrompt(String(body.text ?? ''));
      else if (url.pathname === '/starter') out = await sendStarter(body.index ?? 1);
      else out = await cancelPrompt(String(body.text ?? ''));
      return sendJson(res, 200, out);
    } catch (err) {
      const name = err?.name || '';
      const message = name === 'TimeoutError' || /Timeout/i.test(String(err?.message || ''))
        ? `timeout after ${TIMEOUT_MS}ms`
        : String(err?.message || err);
      let state = null;
      try { state = page ? await getState() : null; } catch {}
      return sendJson(res, 500, { ok: false, error: message, state });
    } finally {
      busy = false;
    }
  }
  return sendJson(res, 404, { ok: false, error: 'unknown route' });
}

async function serve() {
  server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      try { sendJson(res, 500, { ok: false, error: String(err?.message || err) }); } catch {}
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify({
    port,
    pid: process.pid,
    url: DEFAULT_URL,
    startedAt: Date.now(),
  }));
  console.error(`[ama-driver] listening on 127.0.0.1:${port} pid=${process.pid}`);
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

function readStateFile() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return null; }
}

async function api(method, pathname, body, timeoutMs = 30000) {
  const info = readStateFile();
  if (!info?.port) throw new Error('driver not running - run start first');
  const res = await fetch(`http://127.0.0.1:${info.port}${pathname}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  return data;
}

async function startDriver(url) {
  let healthy = false;
  const info = readStateFile();
  if (info?.port) {
    try {
      const h = await api('GET', '/health', undefined, 1500);
      healthy = !!h.ok;
    } catch {}
  }
  if (!healthy) {
    try { fs.unlinkSync(STATE_FILE); } catch {}
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    const logFd = fs.openSync(LOG_FILE, 'a');
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve'], {
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env: process.env,
    });
    child.unref();
    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) {
      await sleep(150);
      if (readStateFile()?.port) {
        try {
          const h = await api('GET', '/health', undefined, 1000);
          if (h.ok) { healthy = true; break; }
        } catch {}
      }
    }
    if (!healthy) return { ok: false, error: 'driver failed to start', log: LOG_FILE };
  }
  return api('POST', '/new', url ? { url } : {}, 60000);
}

function parseUrlFlag(args) {
  const i = args.findIndex((a) => a.startsWith('--url='));
  return i >= 0 ? args[i].slice('--url='.length) : undefined;
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === 'serve') return serve();
  let out;
  try {
    switch (cmd) {
      case 'start': {
        out = await startDriver(parseUrlFlag(args));
        break;
      }
      case 'send': {
        const text = args.join(' ').trim();
        if (!text) { out = { ok: false, error: 'usage: send "question"' }; break; }
        out = await api('POST', '/send', { text }, 150000);
        break;
      }
      case 'starter': {
        const index = Number(args[0] || 1);
        out = await api('POST', '/starter', { index }, 150000);
        break;
      }
      case 'cancel': {
        const text = args.join(' ').trim();
        if (!text) { out = { ok: false, error: 'usage: cancel "prompt"' }; break; }
        out = await api('POST', '/cancel', { text }, 30000);
        break;
      }
      case 'reset': {
        out = await api('POST', '/reset', {}, 30000);
        break;
      }
      case 'state': {
        out = await api('GET', '/state', undefined, 10000);
        break;
      }
      case 'stop': {
        try {
          out = await api('POST', '/stop', {}, 5000);
        } catch {
          try { fs.unlinkSync(STATE_FILE); } catch {}
          out = { ok: true, stopped: false, note: 'driver was not running' };
        }
        break;
      }
      default:
        out = {
          ok: false,
          error: 'usage: node ama-driver.mjs <start|send|starter|cancel|reset|state|stop> [args]',
        };
    }
  } catch (err) {
    out = { ok: false, error: String(err?.message || err) };
  }
  process.stdout.write(`${JSON.stringify(out)}\n`);
}

main().catch((err) => {
  process.stdout.write(`${JSON.stringify({ ok: false, error: String(err?.message || err) })}\n`);
  process.exitCode = 1;
});
