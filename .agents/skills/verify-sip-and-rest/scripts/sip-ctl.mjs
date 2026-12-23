#!/usr/bin/env node
/**
 * sip-ctl.mjs — Zero-dependency Electron CDP verification harness for TOONHUB Sip & Rest.
 *
 * Drives the real built Electron desktop app in an isolated --user-data-dir session
 * (safe to run alongside an existing user instance in the system tray).
 *
 * Requires Node.js >= 22 (built-in fetch & WebSocket).
 */

import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// scripts/ -> verify-sip-and-rest/ -> skills/ -> .agents/ -> <repoRoot>
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const VERIFY_BASE_DIR = path.join(os.tmpdir(), 'verify-sip-and-rest');
const SESSIONS_BASE_DIR = path.join(VERIFY_BASE_DIR, 'sessions');
const EVIDENCE_BASE_DIR = path.join(VERIFY_BASE_DIR, 'evidence');

function usage() {
  console.error(`Usage: node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs <command> [options]

Commands:
  launch        Start isolated Electron instance with CDP enabled
                [--run-id <id>] [--port <n>] [--seed <json>] [--session <file>]
  doctor        Read-only health check for a running verification session
                --session <file>
  targets       List open renderer windows (main, toast, overlay, pet)
                --session <file>
  snapshot      Capture accessibility tree + visible text summary
                --session <file> [--target main|toast|overlay|pet] [--out <file>]
  screenshot    Capture PNG screenshot of a window via CDP
                --session <file> [--target main|toast|overlay|pet] --out <file>
  click         Click a visible element using real CDP mouse events
                --session <file> [--target main|toast|overlay|pet]
                (--text <str> | --title <str> | --role <role> --name <str> | --selector <css>)
                [--within <text>] [--exact] [--index <n>]
  fill          Fill an input/textarea/select using React-compatible input events
                --session <file> [--target main|toast|overlay|pet]
                (--label <str> | --placeholder <str> | --selector <css>)
                --value <str> [--index <n>]
  press         Send a keyboard key press via CDP
                --session <file> [--target main|toast|overlay|pet] --key <KeyName>
  wait          Wait for text to appear/disappear or a window to open/close
                --session <file> [--target main|toast|overlay|pet]
                (--text <str> | --gone <str> | --window toast|overlay|pet | --window-gone pet) [--timeout <ms>]
  inspect-state Read-only dump of live RuntimeState + on-disk sip-and-rest-data.json
                --session <file> [--out <file>]
  cleanup       Kill ONLY the spawned PID tree and delete scratch userDataDir (keeps evidence)
                --session <file>
`);
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function fail(msg, details) {
  const payload = { ok: false, error: msg, ...(details ? { details } : {}) };
  console.error(JSON.stringify(payload, null, 2));
  process.exit(1);
}

function ok(payload) {
  console.log(JSON.stringify({ ok: true, ...payload }, null, 2));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 19222;
      srv.close(() => resolve(port));
    });
  });
}

function isPidAlive(pid) {
  if (!pid || typeof pid !== 'number') return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readSession(sessionPath) {
  if (!sessionPath || typeof sessionPath !== 'string') {
    fail('Missing required --session <file> argument.');
  }
  const abs = path.resolve(sessionPath);
  if (!fs.existsSync(abs)) {
    fail(`Session file not found: ${abs}`);
  }
  try {
    const data = JSON.parse(fs.readFileSync(abs, 'utf-8'));
    return { abs, data };
  } catch (err) {
    fail(`Invalid session JSON at ${abs}: ${err.message}`);
  }
}

function normalizeTargetName(url = '') {
  const idx = url.indexOf('#');
  if (idx === -1) return 'main';
  return url.slice(idx + 1) || 'main';
}

async function listCdpTargets(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) {
    throw new Error(`CDP HTTP ${res.status}`);
  }
  const list = await res.json();
  return list
    .filter((t) => t.type === 'page' && t.webSocketDebuggerUrl)
    .map((t) => ({
      id: t.id,
      name: normalizeTargetName(t.url),
      title: t.title,
      url: t.url,
      wsUrl: t.webSocketDebuggerUrl,
    }));
}

async function findTarget(port, targetName = 'main') {
  const targets = await listCdpTargets(port);
  const found = targets.find((t) => t.name === targetName);
  if (!found) {
    const available = targets.map((t) => t.name);
    throw new Error(`Target "#${targetName}" not found. Open targets: [${available.join(', ')}]`);
  }
  return found;
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.ws = null;
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`Timed out connecting to CDP: ${this.wsUrl}`));
      }, 5000);
      ws.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      ws.onerror = (err) => {
        clearTimeout(timer);
        reject(new Error(`CDP WebSocket error: ${err?.message ?? 'connection failed'}`));
      };
      ws.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) {
            rej(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
          } else {
            res(msg.result);
          }
        }
      };
      ws.onclose = () => {
        for (const [, { reject: rej }] of this.pending) {
          rej(new Error('CDP connection closed unexpectedly'));
        }
        this.pending.clear();
      };
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP call timed out: ${method}`));
        }
      }, 10000);
      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJson(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const desc =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'Renderer evaluation exception';
      throw new Error(desc);
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws?.close();
    } catch {}
  }
}

async function withTarget(port, targetName, fn) {
  const target = await findTarget(port, targetName);
  const client = new CdpClient(target.wsUrl);
  await client.connect();
  try {
    return await fn(client, target);
  } finally {
    client.close();
  }
}

function getBuildMtimes() {
  const distIndex = path.join(REPO_ROOT, 'dist', 'index.html');
  const mainCjs = path.join(REPO_ROOT, 'dist-electron', 'main.cjs');
  const preloadCjs = path.join(REPO_ROOT, 'dist-electron', 'preload.cjs');
  return {
    distIndexExists: fs.existsSync(distIndex),
    mainCjsExists: fs.existsSync(mainCjs),
    preloadCjsExists: fs.existsSync(preloadCjs),
    distIndexMtimeMs: fs.existsSync(distIndex) ? fs.statSync(distIndex).mtimeMs : 0,
    mainCjsMtimeMs: fs.existsSync(mainCjs) ? fs.statSync(mainCjs).mtimeMs : 0,
  };
}

function expectedDistFileUrlPrefix() {
  const indexPath = path.join(REPO_ROOT, 'dist', 'index.html').replace(/\\/g, '/');
  return `file:///${indexPath}`.toLowerCase();
}

async function cmdLaunch(args) {
  const build = getBuildMtimes();
  if (!build.distIndexExists || !build.mainCjsExists || !build.preloadCjsExists) {
    fail('Build artifacts missing (dist/index.html or dist-electron/*.cjs). Run `npm run build` first.', build);
  }

  const electronExe = path.join(
    REPO_ROOT,
    'node_modules',
    'electron',
    'dist',
    process.platform === 'win32' ? 'electron.exe' : 'electron'
  );
  if (!fs.existsSync(electronExe)) {
    fail(`Electron binary not found at ${electronExe}. Run \`npm install\` first.`);
  }

  const runId =
    typeof args['run-id'] === 'string' && args['run-id'].trim()
      ? args['run-id'].trim()
      : `run-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;

  const port = args.port ? Number(args.port) : await getFreePort();
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    fail(`Invalid --port: ${args.port}`);
  }

  const sessionDir = path.join(SESSIONS_BASE_DIR, runId);
  const userDataDir = path.join(sessionDir, 'user-data');
  const evidenceDir = path.join(EVIDENCE_BASE_DIR, runId);
  const sessionPath = args.session ? path.resolve(args.session) : path.join(sessionDir, 'session.json');

  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.mkdirSync(path.dirname(sessionPath), { recursive: true });

  if (args.seed) {
    const seedSrc = path.resolve(String(args.seed));
    if (!fs.existsSync(seedSrc)) {
      fail(`Seed file not found: ${seedSrc}`);
    }
    fs.copyFileSync(seedSrc, path.join(userDataDir, 'sip-and-rest-data.json'));
  }

  const env = { ...process.env };
  delete env.VITE_DEV_SERVER;
  delete env.ELECTRON_RUN_AS_NODE;

  const child = spawn(
    electronExe,
    ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
    {
      cwd: REPO_ROOT,
      env,
      detached: true,
      stdio: 'ignore',
    }
  );
  child.unref();

  const session = {
    runId,
    pid: child.pid,
    port,
    repoRoot: REPO_ROOT,
    sessionDir,
    userDataDir,
    evidenceDir,
    sessionPath,
    startedAt: new Date().toISOString(),
    buildMtimeMs: Math.max(build.distIndexMtimeMs, build.mainCjsMtimeMs),
  };
  fs.writeFileSync(sessionPath, JSON.stringify(session, null, 2), 'utf-8');

  // Wait for usable readiness: #main target loaded + sipApi.getState() hydrated + React rendered
  const deadline = Date.now() + 20_000;
  let lastError = 'waiting for CDP';
  let readyInfo = null;

  while (Date.now() < deadline) {
    if (!isPidAlive(child.pid)) {
      lastError = 'Electron process exited prematurely (check single-instance lock or build errors)';
      break;
    }
    try {
      const targets = await listCdpTargets(port);
      const mainTarget = targets.find((t) => t.name === 'main');
      if (mainTarget) {
        const probe = await withTarget(port, 'main', async (client) => {
          return client.evalJson(`(async () => {
            if (!window.sipApi) return { ready: false, reason: 'no sipApi' };
            const state = await window.sipApi.getState();
            const textLen = (document.body?.innerText || '').trim().length;
            const hasNav = document.body?.innerText?.includes('今日陪伴') && document.body?.innerText?.includes('提醒事件');
            return {
              ready: Boolean(state && Array.isArray(state.events) && state.events.length >= 2 && textLen > 20 && hasNav),
              eventsCount: state?.events?.length ?? 0,
              logsCount: state?.eventLogs?.length ?? 0,
              textLen
            };
          })()`);
        });
        if (probe?.ready) {
          readyInfo = probe;
          break;
        }
        lastError = `renderer hydrating (${JSON.stringify(probe)})`;
      }
    } catch (err) {
      lastError = err.message;
    }
    await sleep(300);
  }

  if (!readyInfo) {
    // Cleanup failed launch immediately so we never strand processes
    await performCleanup(session, sessionPath, { silent: true });
    fail(`Electron did not reach usable state within 20s: ${lastError}`, { sessionPath });
  }

  ok({
    runId,
    pid: child.pid,
    port,
    sessionPath,
    userDataDir,
    evidenceDir,
    ready: readyInfo,
  });
}

async function cmdDoctor(args) {
  const { abs, data: session } = readSession(args.session);
  const checks = {
    sessionFile: abs,
    pidAlive: isPidAlive(session.pid),
    port: session.port,
    userDataIsolated:
      typeof session.userDataDir === 'string' &&
      path.resolve(session.userDataDir).startsWith(path.resolve(SESSIONS_BASE_DIR)),
    cdpReachable: false,
    mainMatchesRepoBuild: false,
    staleBuild: false,
    sipApiResponsive: false,
    targets: [],
  };

  const build = getBuildMtimes();
  const latestBuildMtime = Math.max(build.distIndexMtimeMs, build.mainCjsMtimeMs);
  checks.staleBuild = latestBuildMtime > (session.buildMtimeMs || 0);

  if (!checks.pidAlive) {
    fail('Doctor failed: spawned Electron PID is not running.', checks);
  }

  try {
    const targets = await listCdpTargets(session.port);
    checks.cdpReachable = true;
    checks.targets = targets.map((t) => ({ name: t.name, url: t.url }));
    const main = targets.find((t) => t.name === 'main');
    if (main) {
      const normalizedUrl = main.url.replace(/\\/g, '/').toLowerCase();
      const expectedPrefix = expectedDistFileUrlPrefix();
      checks.mainMatchesRepoBuild =
        normalizedUrl.startsWith(expectedPrefix) ||
        normalizedUrl.startsWith(expectedPrefix.replace('file:///', 'file://'));
    }

    const stateSummary = await withTarget(session.port, 'main', async (client) => {
      return client.evalJson(`(async () => {
        if (!window.sipApi) return null;
        const s = await window.sipApi.getState();
        return {
          paused: s.paused,
          eventsCount: s.events.length,
          eventIds: s.events.map(e => e.id),
          logsCount: s.eventLogs.length,
          activeToastEventId: s.activeToast?.eventId ?? null,
          pendingToastCount: s.pendingToastCount,
          overlayActive: s.overlay.active,
          overlayEventId: s.overlay.eventId,
          petEnabled: Boolean(s.settings?.pet?.enabled),
          petSize: s.settings?.pet?.size ?? 'md',
          version: s.update.currentVersion
        };
      })()`);
    });

    if (stateSummary) {
      checks.sipApiResponsive = true;
      checks.runtime = stateSummary;
    }
  } catch (err) {
    fail(`Doctor failed communicating with CDP: ${err.message}`, checks);
  }

  const dataFile = path.join(session.userDataDir, 'sip-and-rest-data.json');
  checks.dataFileExists = fs.existsSync(dataFile);
  checks.evidenceDir = session.evidenceDir;

  const healthy =
    checks.pidAlive &&
    checks.userDataIsolated &&
    checks.cdpReachable &&
    checks.mainMatchesRepoBuild &&
    checks.sipApiResponsive;

  if (!healthy) {
    fail('Doctor detected an unhealthy verification instance.', checks);
  }

  ok({ healthy: true, checks });
}

async function cmdTargets(args) {
  const { data: session } = readSession(args.session);
  const targets = await listCdpTargets(session.port);
  ok({
    targets: targets.map((t) => ({
      name: t.name,
      id: t.id,
      title: t.title,
      url: t.url,
    })),
  });
}

function formatAxTree(nodes) {
  const byId = new Map();
  for (const n of nodes) byId.set(n.nodeId, n);
  const lines = [];
  const skipRoles = new Set(['none', 'generic', 'InlineTextBox', 'StaticText', 'LineBreak']);

  function walk(nodeId, depth) {
    const node = byId.get(nodeId);
    if (!node) return;
    const role = node.role?.value || '';
    const name = (node.name?.value || '').trim();
    const ignored = Boolean(node.ignored);
    const props = {};
    for (const p of node.properties || []) {
      if (['checked', 'disabled', 'expanded', 'focused', 'pressed', 'selected'].includes(p.name)) {
        if (p.value?.value !== undefined && p.value?.value !== false) {
          props[p.name] = p.value.value;
        }
      }
    }
    const val = node.value?.value;

    let nextDepth = depth;
    if (!ignored && !skipRoles.has(role) && (name || val !== undefined || Object.keys(props).length > 0 || role === 'RootWebArea')) {
      const parts = [`${'  '.repeat(depth)}- ${role}`];
      if (name) parts.push(JSON.stringify(name));
      if (val !== undefined && val !== '') parts.push(`value=${JSON.stringify(String(val))}`);
      const propPairs = Object.entries(props).map(([k, v]) => `${k}=${v}`);
      if (propPairs.length) parts.push(`[${propPairs.join(', ')}]`);
      lines.push(parts.join(' '));
      nextDepth = depth + 1;
    }

    for (const childId of node.childIds || []) {
      walk(childId, nextDepth);
    }
  }

  if (nodes.length > 0) {
    walk(nodes[0].nodeId, 0);
  }
  return lines.join('\n');
}

async function cmdSnapshot(args) {
  const { data: session } = readSession(args.session);
  const targetName = typeof args.target === 'string' ? args.target : 'main';

  const result = await withTarget(session.port, targetName, async (client, target) => {
    await client.send('Accessibility.enable');
    const ax = await client.send('Accessibility.getFullAXTree');
    const visibleText = await client.evalJson(`document.body?.innerText || ''`);
    const treeText = formatAxTree(ax.nodes || []);
    return {
      target: target.name,
      url: target.url,
      capturedAt: new Date().toISOString(),
      ariaTree: treeText,
      visibleText: String(visibleText || '').trim(),
    };
  });

  const formatted = [
    `# Target: #${result.target}`,
    `# URL: ${result.url}`,
    `# Captured: ${result.capturedAt}`,
    '',
    '## Accessibility Tree',
    result.ariaTree,
    '',
    '## Visible Text',
    result.visibleText,
    '',
  ].join('\n');

  if (args.out) {
    const outPath = path.resolve(String(args.out));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, formatted, 'utf-8');
    ok({ target: result.target, outPath, bytes: Buffer.byteLength(formatted, 'utf-8') });
  } else {
    console.log(formatted);
  }
}

async function cmdScreenshot(args) {
  const { data: session } = readSession(args.session);
  const targetName = typeof args.target === 'string' ? args.target : 'main';
  if (!args.out || typeof args.out !== 'string') {
    fail('Missing required --out <file> path for screenshot.');
  }
  const outPath = path.resolve(args.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const b64 = await withTarget(session.port, targetName, async (client) => {
    await client.send('Page.enable');
    if (targetName === 'main') {
      try {
        await client.send('Page.bringToFront');
      } catch {}
    }
    // Nudge the compositor so Page.captureScreenshot never stalls on an idle frame
    try {
      await client.evalJson(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    } catch {}
    const res = await client.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    });
    return res.data;
  });

  const buf = Buffer.from(b64, 'base64');
  fs.writeFileSync(outPath, buf);
  ok({ target: targetName, outPath, bytes: buf.length });
}

async function cmdClick(args) {
  const { data: session } = readSession(args.session);
  const targetName = typeof args.target === 'string' ? args.target : 'main';
  const index = args.index !== undefined ? Number(args.index) : 0;

  const query = {
    text: typeof args.text === 'string' ? args.text : null,
    title: typeof args.title === 'string' ? args.title : null,
    role: typeof args.role === 'string' ? args.role : null,
    name: typeof args.name === 'string' ? args.name : null,
    selector: typeof args.selector === 'string' ? args.selector : null,
    within: typeof args.within === 'string' ? args.within : null,
    exact: Boolean(args.exact),
    index,
  };

  if (!query.text && !query.title && !query.selector && !(query.role && query.name)) {
    fail('click requires one of: --text, --title, --selector, or (--role + --name).');
  }

  const clicked = await withTarget(session.port, targetName, async (client) => {
    const loc = await client.evalJson(`(() => {
      const q = ${JSON.stringify(query)};
      const norm = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
      const isVisible = (el) => {
        if (!el) return false;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const clickTargetFor = (el) => {
        // Handle sr-only checkbox inside clickable <label>
        const r = el.getBoundingClientRect();
        if (el.tagName === 'INPUT' && (r.width <= 2 || r.height <= 2)) {
          const lbl = el.closest('label');
          if (lbl) return lbl;
        }
        return el;
      };
      const matchesText = (haystack, needle) => {
        const h = norm(haystack);
        const n = norm(needle);
        return q.exact ? h === n : h.includes(n);
      };

      const findCandidatesIn = (root) => {
        const list = [];
        if (q.selector) {
          for (const el of root.querySelectorAll(q.selector)) {
            const target = clickTargetFor(el);
            if (isVisible(target)) list.push({ el, target, exactMatch: true });
          }
        } else if (q.title) {
          for (const el of root.querySelectorAll('[title]')) {
            const t = el.getAttribute('title');
            if (matchesText(t, q.title)) {
              const target = clickTargetFor(el);
              if (isVisible(target)) list.push({ el, target, exactMatch: norm(t) === norm(q.title) });
            }
          }
        } else {
          const clickableSel = 'button, a, input, label, [role="button"], [role="checkbox"], [role="switch"], [role="tab"], .cursor-pointer';
          for (const el of root.querySelectorAll(clickableSel)) {
            const tag = el.tagName.toLowerCase();
            const inferredRole =
              el.getAttribute('role') ||
              (tag === 'button' ? 'button' :
               tag === 'a' ? 'link' :
               tag === 'input' && el.type === 'checkbox' ? 'checkbox' :
               tag === 'label' ? 'label' : '');
            if (q.role && inferredRole !== q.role) continue;
            const labelCandidates = [
              norm(el.getAttribute('aria-label')),
              norm(el.innerText || el.textContent),
              norm(el.getAttribute('title')),
            ].filter(Boolean);
            const needle = q.name || q.text;
            const matchedLabel = labelCandidates.find((c) => matchesText(c, needle));
            if (!matchedLabel) continue;
            const target = clickTargetFor(el);
            if (isVisible(target)) {
              list.push({
                el,
                target,
                label: matchedLabel,
                exactMatch: labelCandidates.some((c) => c === norm(needle)),
              });
            }
          }
        }
        return list;
      };

      let candidates = [];
      if (q.within) {
        const allBlocks = Array.from(document.querySelectorAll('section, div, article, form, nav, header'));
        const containing = allBlocks.filter((el) => isVisible(el) && norm(el.innerText).includes(norm(q.within)));
        // Prefer the smallest (deepest) container that holds BOTH --within text AND a matching target
        containing.sort((a, b) => norm(a.innerText).length - norm(b.innerText).length);
        for (const container of containing) {
          const found = findCandidatesIn(container);
          if (found.length > 0) {
            candidates = found;
            break;
          }
        }
        if (candidates.length === 0) {
          return { found: false, reason: 'No visible container matching --within ' + JSON.stringify(q.within) + ' contains the target element' };
        }
      } else {
        candidates = findCandidatesIn(document);
      }

      // Prefer exact label matches before partial matches
      candidates.sort((a, b) => Number(b.exactMatch) - Number(a.exactMatch));

      // Deduplicate by target element
      const unique = [];
      const seen = new Set();
      for (const c of candidates) {
        if (!seen.has(c.target)) {
          seen.add(c.target);
          unique.push(c);
        }
      }

      if (unique.length === 0) {
        return { found: false, count: 0, reason: 'No matching visible element found' };
      }
      const picked = unique[q.index];
      if (!picked) {
        return { found: false, count: unique.length, reason: 'Index out of range' };
      }
      picked.target.scrollIntoView({ block: 'center', inline: 'center' });
      const rect = picked.target.getBoundingClientRect();
      return {
        found: true,
        count: unique.length,
        tag: picked.target.tagName.toLowerCase(),
        text: norm(picked.target.innerText || picked.target.getAttribute('title') || picked.target.getAttribute('aria-label')),
        x: Math.round(rect.left + rect.width / 2),
        y: Math.round(rect.top + rect.height / 2),
      };
    })()`);

    if (!loc?.found) {
      throw new Error(`click failed in #${targetName}: ${loc?.reason || 'not found'} (query=${JSON.stringify(query)})`);
    }

    await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: loc.x, y: loc.y });
    await client.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: loc.x,
      y: loc.y,
      button: 'left',
      clickCount: 1,
    });
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: loc.x,
      y: loc.y,
      button: 'left',
      clickCount: 1,
    });
    await sleep(150);
    return loc;
  });

  ok({ target: targetName, clicked });
}

async function cmdFill(args) {
  const { data: session } = readSession(args.session);
  const targetName = typeof args.target === 'string' ? args.target : 'main';
  if (args.value === undefined) {
    fail('fill requires --value <str>.');
  }
  const value = String(args.value);
  const query = {
    label: typeof args.label === 'string' ? args.label : null,
    placeholder: typeof args.placeholder === 'string' ? args.placeholder : null,
    selector: typeof args.selector === 'string' ? args.selector : null,
    index: args.index !== undefined ? Number(args.index) : 0,
    value,
  };

  if (!query.label && !query.placeholder && !query.selector) {
    fail('fill requires one of: --label, --placeholder, or --selector.');
  }

  const filled = await withTarget(session.port, targetName, async (client) => {
    const res = await client.evalJson(`(() => {
      const q = ${JSON.stringify(query)};
      const norm = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
      const isVisible = (el) => {
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };

      const matches = [];
      if (q.selector) {
        for (const el of document.querySelectorAll(q.selector)) {
          if (isVisible(el)) matches.push(el);
        }
      } else if (q.placeholder) {
        for (const el of document.querySelectorAll('input, textarea')) {
          if (isVisible(el) && norm(el.getAttribute('placeholder')).includes(norm(q.placeholder))) {
            matches.push(el);
          }
        }
      } else if (q.label) {
        for (const lbl of document.querySelectorAll('label')) {
          if (!norm(lbl.innerText).includes(norm(q.label))) continue;
          const input = lbl.querySelector('input, textarea, select');
          if (input && isVisible(input)) matches.push(input);
        }
      }

      if (matches.length === 0) {
        return { found: false, reason: 'No matching visible input found' };
      }
      const el = matches[q.index];
      if (!el) return { found: false, reason: 'Index out of range' };

      el.scrollIntoView({ block: 'center', inline: 'center' });
      el.focus();

      const proto =
        el.tagName === 'TEXTAREA'
          ? HTMLTextAreaElement.prototype
          : el.tagName === 'SELECT'
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      let targetValue = q.value;
      if (el.tagName === 'SELECT') {
        const opts = Array.from(el.options || []);
        const byValue = opts.find((o) => o.value === q.value);
        const byLabel = opts.find((o) => norm(o.textContent) === norm(q.value));
        if (!byValue && !byLabel) {
          return {
            found: false,
            reason: 'No matching <option> found for value ' + JSON.stringify(q.value),
          };
        }
        targetValue = (byValue || byLabel).value;
      }
      if (setter) {
        setter.call(el, targetValue);
      } else {
        el.value = targetValue;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));

      return {
        found: true,
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute('type') || (el.tagName === 'SELECT' ? 'select' : 'text'),
        value: el.value,
      };
    })()`);

    if (!res?.found) {
      throw new Error(`fill failed in #${targetName}: ${res?.reason || 'not found'}`);
    }
    await sleep(100);
    return res;
  });

  ok({ target: targetName, filled });
}

async function cmdPress(args) {
  const { data: session } = readSession(args.session);
  const targetName = typeof args.target === 'string' ? args.target : 'main';
  if (!args.key || typeof args.key !== 'string') {
    fail('press requires --key <KeyName>.');
  }
  const key = args.key;
  const keyMap = {
    Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 },
    Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
    Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
    Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32 },
  };
  const spec = keyMap[key] || { key, code: key };

  await withTarget(session.port, targetName, async (client) => {
    await client.send('Input.dispatchKeyEvent', { type: 'keyDown', ...spec });
    await client.send('Input.dispatchKeyEvent', { type: 'keyUp', ...spec });
  });
  ok({ target: targetName, pressed: key });
}

async function cmdWait(args) {
  const { data: session } = readSession(args.session);
  const targetName = typeof args.target === 'string' ? args.target : 'main';
  const timeoutMs = args.timeout ? Number(args.timeout) : 10_000;
  const deadline = Date.now() + timeoutMs;

  if (!args.text && !args.gone && !args.window && !args['window-gone']) {
    fail('wait requires one of: --text <str>, --gone <str>, --window <toast|overlay|pet>, or --window-gone <name>.');
  }

  while (Date.now() < deadline) {
    try {
      if (args['window-gone']) {
        const wanted = String(args['window-gone']);
        const targets = await listCdpTargets(session.port);
        if (!targets.some((t) => t.name === wanted)) {
          ok({ waitedFor: `window-gone:#${wanted}`, gone: true });
          return;
        }
      } else if (args.window) {
        const targets = await listCdpTargets(session.port);
        const found = targets.find((t) => t.name === String(args.window));
        if (found) {
          const probe = await withTarget(session.port, found.name, async (client) => {
            return client.evalJson(`(() => {
              const textLen = (document.body?.innerText || '').trim().length;
              const petMounted = Boolean(document.querySelector('[data-pet-hit="true"] img'));
              return { textLen, petMounted };
            })()`);
          });
          const ready = found.name === 'pet' ? Boolean(probe?.petMounted) : Number(probe?.textLen || 0) > 0;
          if (ready) {
            ok({ waitedFor: `window:#${found.name}`, ready: true, textLen: probe?.textLen ?? 0 });
            return;
          }
        }
      } else {
        const bodyText = await withTarget(session.port, targetName, async (client) => {
          return client.evalJson(`document.body?.innerText || ''`);
        });
        if (args.text && String(bodyText).includes(String(args.text))) {
          ok({ target: targetName, waitedFor: `text:${args.text}`, matched: true });
          return;
        }
        if (args.gone && !String(bodyText).includes(String(args.gone))) {
          ok({ target: targetName, waitedFor: `gone:${args.gone}`, matched: true });
          return;
        }
      }
    } catch {}
    await sleep(200);
  }

  fail(`Timed out after ${timeoutMs}ms waiting for condition`, {
    target: targetName,
    text: args.text,
    gone: args.gone,
    window: args.window,
  });
}

async function cmdInspectState(args) {
  const { data: session } = readSession(args.session);
  const liveState = await withTarget(session.port, 'main', async (client) => {
    return client.evalJson(`window.sipApi.getState()`);
  });

  const dataFile = path.join(session.userDataDir, 'sip-and-rest-data.json');
  const legacyV1BackupFile = path.join(session.userDataDir, 'sip-and-rest-data.v1.bak.json');
  const migrationBackups = fs.existsSync(session.userDataDir)
    ? fs
        .readdirSync(session.userDataDir)
        .filter((name) => /^sip-and-rest-data\.json\.v\d+-.*\.bak$/.test(name))
        .sort()
    : [];
  const hasLegacyV1Backup = fs.existsSync(legacyV1BackupFile);
  const v1BackupExists =
    hasLegacyV1Backup || migrationBackups.some((name) => name.startsWith('sip-and-rest-data.json.v1-'));
  let diskData = null;
  if (fs.existsSync(dataFile)) {
    diskData = JSON.parse(fs.readFileSync(dataFile, 'utf-8'));
  }

  const snapshot = {
    inspectedAt: new Date().toISOString(),
    userDataDir: session.userDataDir,
    dataFile,
    dataFileExists: fs.existsSync(dataFile),
    migrationBackups,
    migrationBackupExists: migrationBackups.length > 0 || hasLegacyV1Backup,
    v1BackupExists,
    liveState,
    diskData,
  };

  if (args.out) {
    const outPath = path.resolve(String(args.out));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2), 'utf-8');
    ok({
      outPath,
      dataFileExists: snapshot.dataFileExists,
      migrationBackupExists: snapshot.migrationBackupExists,
      migrationBackups: snapshot.migrationBackups,
      v1BackupExists: snapshot.v1BackupExists,
      liveEventsCount: liveState?.events?.length ?? 0,
      liveLogsCount: liveState?.eventLogs?.length ?? 0,
      diskLogsCount: diskData?.eventLogs?.length ?? null,
    });
  } else {
    ok(snapshot);
  }
}

async function performCleanup(session, sessionPath, opts = {}) {
  let killed = false;
  if (session.pid && isPidAlive(session.pid)) {
    try {
      if (process.platform === 'win32') {
        execFileSync('taskkill', ['/PID', String(session.pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        process.kill(-session.pid, 'SIGTERM');
      }
      killed = true;
    } catch {}
  }

  // Wait for Windows file handles in userDataDir to close
  for (let i = 0; i < 15; i++) {
    if (!isPidAlive(session.pid)) break;
    await sleep(200);
  }

  // Remove ONLY scratch sessionDir (userDataDir + session.json); NEVER touch evidenceDir!
  let scratchRemoved = false;
  const sessionDir = session.sessionDir ? path.resolve(session.sessionDir) : null;
  if (
    sessionDir &&
    sessionDir.startsWith(path.resolve(SESSIONS_BASE_DIR)) &&
    fs.existsSync(sessionDir)
  ) {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fs.rmSync(sessionDir, { recursive: true, force: true });
        scratchRemoved = !fs.existsSync(sessionDir);
        if (scratchRemoved) break;
      } catch {
        await sleep(300);
      }
    }
  } else if (sessionPath && fs.existsSync(sessionPath)) {
    try {
      fs.unlinkSync(sessionPath);
    } catch {}
  }

  const evidencePreserved = Boolean(session.evidenceDir && fs.existsSync(session.evidenceDir));
  if (!opts.silent) {
    ok({
      pid: session.pid,
      killed,
      pidStillAlive: isPidAlive(session.pid),
      scratchRemoved,
      evidenceDir: session.evidenceDir,
      evidencePreserved,
    });
  }
}

async function cmdCleanup(args) {
  const { abs, data: session } = readSession(args.session);
  await performCleanup(session, abs);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  if (!cmd || cmd === 'help' || args.help) {
    usage();
    process.exit(cmd ? 0 : 1);
  }

  try {
    switch (cmd) {
      case 'launch':
        await cmdLaunch(args);
        break;
      case 'doctor':
        await cmdDoctor(args);
        break;
      case 'targets':
        await cmdTargets(args);
        break;
      case 'snapshot':
        await cmdSnapshot(args);
        break;
      case 'screenshot':
        await cmdScreenshot(args);
        break;
      case 'click':
        await cmdClick(args);
        break;
      case 'fill':
        await cmdFill(args);
        break;
      case 'press':
        await cmdPress(args);
        break;
      case 'wait':
        await cmdWait(args);
        break;
      case 'inspect-state':
        await cmdInspectState(args);
        break;
      case 'cleanup':
        await cmdCleanup(args);
        break;
      default:
        fail(`Unknown command: ${cmd}`);
    }
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}

main();
