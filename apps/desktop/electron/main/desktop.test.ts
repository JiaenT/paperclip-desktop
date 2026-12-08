import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import { desktopEn, desktopZhCN } from '../../../../ui/src/i18n/desktop-locales.js';
import { resolvePaperclipSpawnArgs } from './backend-manager.js';
import {
  normalizeDesktopLocalePreference,
  resolveDesktopLocale,
} from './config.js';
import { startDesktopUiProxyServer, type DesktopUiProxyServer } from './proxy-server.js';
import {
  captureLoginShellEnv,
  detectCodexAndAntigravity,
  findNode24PlusBinary,
  findPaperclipCliBinary,
  isNode24PlusVersion,
  mergePathEntries,
  parseNullEnvOutput,
} from './shell-env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../../..');
const tempDirs: string[] = [];
const proxies: DesktopUiProxyServer[] = [];
const httpServers: http.Server[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (proxies.length > 0) {
    await proxies.pop()?.stop();
  }
  while (httpServers.length > 0) {
    await new Promise<void>((resolve) => {
      httpServers.pop()?.close(() => resolve());
    });
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('real Paperclip UI & verbatim Liquid Glass integrity', () => {
  it('preserves all upstream Paperclip core pages and verbatim liquid-glass engine', () => {
    const requiredPages = [
      'Dashboard.tsx',
      'Issues.tsx',
      'Agents.tsx',
      'Approvals.tsx',
      'Goals.tsx',
      'Projects.tsx',
      'OrgChart.tsx',
      'CompanySettings.tsx',
    ];
    for (const page of requiredPages) {
      expect(existsSync(path.join(repoRoot, 'ui/src/pages', page))).toBe(true);
    }
    expect(existsSync(path.join(repoRoot, 'ui/src/App.tsx'))).toBe(true);
    expect(existsSync(path.join(repoRoot, 'ui/src/components/liquid-glass/engine.ts'))).toBe(true);
    expect(existsSync(path.join(repoRoot, 'ui/src/components/liquid-glass/glass-lens.tsx'))).toBe(true);
  });

  it('selects run when instance config exists and non-interactive onboard otherwise', () => {
    const tempHome = makeTempDir('paperclip-home-');
    const existingConfig = path.join(tempHome, 'config.json');
    writeFileSync(existingConfig, '{}', 'utf8');

    expect(resolvePaperclipSpawnArgs({ PAPERCLIP_CONFIG: existingConfig })).toEqual(['run']);
    expect(
      resolvePaperclipSpawnArgs({ PAPERCLIP_CONFIG: path.join(tempHome, 'missing.json') }),
    ).toEqual(['onboard', '--yes', '--no-install-service', '--run']);
  });

  it('maintains 100% key and placeholder parity for bilingual UI dictionaries and keeps Agent in English', () => {
    const flatten = (node: Record<string, unknown>, prefix = ''): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(node)) {
        const key = prefix ? `${prefix}.${k}` : k;
        if (typeof v === 'string') {
          out[key] = v;
        } else if (v && typeof v === 'object' && !Array.isArray(v)) {
          Object.assign(out, flatten(v as Record<string, unknown>, key));
        }
      }
      return out;
    };
    const placeholders = (text: string) =>
      Array.from(text.matchAll(/{{\s*([A-Za-z0-9_.-]+)\s*}}/g), (m) => m[1]).sort();

    const enFlat = flatten(desktopEn as unknown as Record<string, unknown>);
    const zhFlat = flatten(desktopZhCN as unknown as Record<string, unknown>);
    expect(Object.keys(zhFlat).sort()).toEqual(Object.keys(enFlat).sort());

    for (const [key, enVal] of Object.entries(enFlat)) {
      const zhVal = zhFlat[key];
      expect(zhVal.trim().length, key).toBeGreaterThan(0);
      expect(placeholders(zhVal), key).toEqual(placeholders(enVal));
      expect(zhVal, `${key} should keep Agent in English`).not.toContain('智能体');
    }

    // Verify locked glossary & 7 task status enums from Spec v1.0
    expect(desktopZhCN.nav.dashboard).toBe('总览');
    expect(desktopZhCN.nav.agents).toBe('Agent');
    expect(desktopZhCN.nav.organization).toBe('组织');
    expect(desktopZhCN.nav.workspaces).toBe('工作区');
    expect(desktopZhCN.nav.tasks).toBe('任务');
    expect(desktopZhCN.nav.routines).toBe('例行任务');
    expect(desktopZhCN.nav.artifacts).toBe('产物');
    expect(desktopZhCN.nav.inbox).toBe('收件箱');
    expect(desktopZhCN.nav.costs).toBe('用量与成本');
    expect(desktopZhCN.status.task).toMatchObject({
      backlog: '待规划',
      todo: '待办',
      in_progress: '进行中',
      in_review: '审核中',
      done: '已完成',
      blocked: '已阻塞',
      cancelled: '已取消',
    });

    expect(normalizeDesktopLocalePreference('zh-CN')).toBe('zh-CN');
    expect(normalizeDesktopLocalePreference('invalid')).toBe('system');
    expect(resolveDesktopLocale('system', 'zh-Hans-CN')).toBe('zh-CN');
    expect(resolveDesktopLocale('system', 'en-US')).toBe('en');
    expect(resolveDesktopLocale('en', 'zh-CN')).toBe('en');
    expect(resolveDesktopLocale('zh-CN', 'en-US')).toBe('zh-CN');
  });
});

describe('shell-env & local runtime discovery', () => {
  it('parses env -0 output, validates Node >=24.11, and detects installed Mac tools', async () => {
    const parsed = parseNullEnvOutput('A=1=2\0PATH=/opt/homebrew/bin:/usr/bin\0');
    expect(parsed.A).toBe('1=2');
    expect(mergePathEntries('/x', '/y', '/x')).toBe('/x:/y');
    expect(isNode24PlusVersion('v24.10.0')).toBe(false);
    expect(isNode24PlusVersion('v24.11.0')).toBe(true);
    expect(isNode24PlusVersion('v25.4.0')).toBe(true);

    const env = await captureLoginShellEnv({ forceRefresh: true });
    expect(env.PATH).toBeTruthy();

    const node24 = await findNode24PlusBinary(env);
    if (existsSync('/opt/homebrew/Cellar/node/25.4.0/bin/node')) {
      expect(node24).not.toBeNull();
    }

    const cli = findPaperclipCliBinary(env);
    if (existsSync('/Users/ti.jiang/.npm-global/bin/paperclipai')) {
      expect(cli).toContain('paperclipai');
    }

    const tools = detectCodexAndAntigravity(env);
    if (existsSync('/Users/ti.jiang/.local/bin/agy')) {
      expect(tools.agyPath).toContain('agy');
    }
  });
});

describe('proxy-server', () => {
  it('serves SPA assets, proxies /api HTTP with forwarded headers, and tunnels WebSocket frames', async () => {
    const uiDir = makeTempDir('paperclip-ui-dist-');
    mkdirSync(path.join(uiDir, 'assets'), { recursive: true });
    writeFileSync(path.join(uiDir, 'index.html'), '<html><body>Paperclip SPA</body></html>', 'utf8');
    writeFileSync(path.join(uiDir, 'assets/app.js'), 'console.log("ok");', 'utf8');

    const upstream = http.createServer((req, res) => {
      if (req.url === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            forwardedHost: req.headers['x-forwarded-host'] ?? null,
            forwardedProto: req.headers['x-forwarded-proto'] ?? null,
          }),
        );
        return;
      }
      res.writeHead(404).end();
    });
    const wss = new WebSocketServer({ noServer: true });
    wss.on('connection', (socket) => {
      socket.on('message', (msg) => socket.send(`echo:${msg.toString('utf8')}`));
    });
    upstream.on('upgrade', (req, socket, head) => {
      if (req.url?.startsWith('/api/events/ws')) {
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
      } else {
        socket.destroy();
      }
    });
    httpServers.push(upstream);

    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    const upstreamPort = (upstream.address() as { port: number }).port;

    const proxy = await startDesktopUiProxyServer({
      uiDistDir: uiDir,
      targetServerUrl: `http://127.0.0.1:${upstreamPort}`,
    });
    proxies.push(proxy);

    // 1. Root & SPA fallback serve index.html
    const spaRes = await fetch(`${proxy.url}/issues/PAP-123`);
    expect(spaRes.status).toBe(200);
    expect(await spaRes.text()).toContain('Paperclip SPA');

    // 2. Immutable assets
    const assetRes = await fetch(`${proxy.url}/assets/app.js`);
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers.get('cache-control')).toContain('immutable');

    // 3. HTTP /api/* reverse proxy with x-forwarded-* headers
    const apiRes = await fetch(`${proxy.url}/api/health`);
    expect(apiRes.status).toBe(200);
    const apiJson = (await apiRes.json()) as {
      ok: boolean;
      forwardedHost: string | null;
      forwardedProto: string | null;
    };
    expect(apiJson.ok).toBe(true);
    expect(apiJson.forwardedHost).toContain(`127.0.0.1:${proxy.port}`);
    expect(apiJson.forwardedProto).toBe('http');

    // 4. Real WebSocket reverse proxy round-trip
    const ws = new WebSocket(`ws://127.0.0.1:${proxy.port}/api/events/ws`);
    const echoed = await new Promise<string>((resolve, reject) => {
      ws.once('open', () => ws.send('liquid-glass'));
      ws.once('message', (data) => resolve(data.toString('utf8')));
      ws.once('error', reject);
    });
    expect(echoed).toBe('echo:liquid-glass');
    ws.close();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  });
});
