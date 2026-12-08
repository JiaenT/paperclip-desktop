import { existsSync, statSync } from 'node:fs';
import { createReadStream } from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import https from 'node:https';
import type { Duplex } from 'node:stream';
import path from 'node:path';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

export interface DesktopUiProxyServer {
  port: number;
  url: string;
  getTargetServerUrl(): string;
  setTargetServerUrl(nextUrl: string): void;
  stop(): Promise<void>;
}

function buildForwardHeaders(
  incomingHeaders: IncomingMessage['headers'],
  targetUrl: URL,
  preserveUpgrade: boolean,
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [key, value] of Object.entries(incomingHeaders)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (!preserveUpgrade && HOP_BY_HOP_HEADERS.has(lower)) continue;
    if (lower === 'host') continue;
    out[key] = value;
  }

  out.host = targetUrl.host;
  if (incomingHeaders.host) {
    out['x-forwarded-host'] = incomingHeaders.host;
  }
  out['x-forwarded-proto'] = 'http';
  return out;
}

function serveStaticFile(uiDistDir: string, reqPath: string, res: ServerResponse): void {
  const decoded = decodeURIComponent(reqPath.split('?')[0] || '/');
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const resolvedRoot = path.resolve(uiDistDir);
  let targetFile = path.resolve(resolvedRoot, relative);

  if (targetFile !== resolvedRoot && !targetFile.startsWith(`${resolvedRoot}${path.sep}`)) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  const isFile = (filePath: string) => {
    try {
      return existsSync(filePath) && statSync(filePath).isFile();
    } catch {
      return false;
    }
  };

  if (!isFile(targetFile)) {
    // SPA fallback for Paperclip client-side routes (/dashboard, /issues/*, /agents/*, etc.)
    targetFile = path.join(resolvedRoot, 'index.html');
  }

  if (!isFile(targetFile)) {
    res.writeHead(404).end('UI assets not staged');
    return;
  }

  const ext = path.extname(targetFile).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  const isImmutableAsset =
    targetFile.includes(`${path.sep}assets${path.sep}`) && ext !== '.html';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': isImmutableAsset
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
  });
  createReadStream(targetFile).pipe(res);
}

/**
 * Serves the Liquid-Glass-styled Paperclip UI (`uiDistDir`) on 127.0.0.1 and
 * reverse-proxies `/api/*` HTTP + WebSocket upgrades to the target Paperclip Server
 * (either local `paperclipai` or remote Route 2 Cloud Server backed by Supabase).
 */
export async function startDesktopUiProxyServer(options: {
  uiDistDir: string;
  targetServerUrl: string;
  port?: number;
}): Promise<DesktopUiProxyServer> {
  let targetUrl = new URL(options.targetServerUrl);

  const proxyHttp = (req: IncomingMessage, res: ServerResponse) => {
    const reqUrl = req.url || '/';
    const client = targetUrl.protocol === 'https:' ? https : http;
    const proxyReq = client.request(
      {
        protocol: targetUrl.protocol,
        hostname: targetUrl.hostname,
        port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
        method: req.method,
        path: reqUrl,
        headers: buildForwardHeaders(req.headers, targetUrl, false),
      },
      (proxyRes) => {
        let headers = proxyRes.headers;
        const isRemoteTarget =
          targetUrl.hostname !== '127.0.0.1' && targetUrl.hostname !== 'localhost';
        if (isRemoteTarget && headers['set-cookie']) {
          const rewritten = Array.isArray(headers['set-cookie'])
            ? headers['set-cookie'].map((c) => c.replace(/;\s*Domain=[^;]+/gi, ''))
            : [String(headers['set-cookie']).replace(/;\s*Domain=[^;]+/gi, '')];
          headers = { ...headers, 'set-cookie': rewritten };
        }
        res.writeHead(proxyRes.statusCode ?? 502, headers);
        proxyRes.pipe(res);
      },
    );

    proxyReq.on('error', (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
      }
      res.end(
        JSON.stringify({
          error: `Paperclip server unreachable at ${targetUrl.origin}: ${err.message}`,
        }),
      );
    });

    req.pipe(proxyReq);
  };

  const server = http.createServer((req, res) => {
    const urlPath = req.url || '/';
    if (urlPath === '/api' || urlPath.startsWith('/api/') || urlPath.startsWith('/api?')) {
      proxyHttp(req, res);
      return;
    }
    serveStaticFile(options.uiDistDir, urlPath, res);
  });

  server.on('upgrade', (req: IncomingMessage, clientSocket: Duplex, head: Buffer) => {
    const reqUrl = req.url || '/';
    const client = targetUrl.protocol === 'https:' ? https : http;
    const upstreamReq = client.request({
      protocol: targetUrl.protocol,
      hostname: targetUrl.hostname,
      port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
      method: req.method || 'GET',
      path: reqUrl,
      headers: buildForwardHeaders(req.headers, targetUrl, true),
    });

    upstreamReq.on('upgrade', (upstreamRes, upstreamSocket, upstreamHead) => {
      const statusLine = `HTTP/${upstreamRes.httpVersion} ${upstreamRes.statusCode ?? 101} ${upstreamRes.statusMessage ?? 'Switching Protocols'}\r\n`;
      const headerLines = Object.entries(upstreamRes.headers)
        .flatMap(([k, v]) =>
          Array.isArray(v) ? v.map((item) => `${k}: ${item}`) : v !== undefined ? [`${k}: ${v}`] : [],
        )
        .join('\r\n');
      clientSocket.write(`${statusLine}${headerLines}\r\n\r\n`);
      if (upstreamHead.length > 0) clientSocket.write(upstreamHead);
      if (head.length > 0) upstreamSocket.write(head);

      upstreamSocket.pipe(clientSocket);
      clientSocket.pipe(upstreamSocket);

      const closeBoth = () => {
        if (!clientSocket.destroyed) clientSocket.destroy();
        if (!upstreamSocket.destroyed) upstreamSocket.destroy();
      };
      clientSocket.on('error', closeBoth);
      upstreamSocket.on('error', closeBoth);
    });

    upstreamReq.on('response', (res) => {
      // Upstream rejected WebSocket upgrade with an ordinary HTTP response
      clientSocket.write(
        `HTTP/${res.httpVersion} ${res.statusCode ?? 502} ${res.statusMessage ?? 'Bad Gateway'}\r\n\r\n`,
      );
      clientSocket.destroy();
    });

    upstreamReq.on('error', () => {
      if (!clientSocket.destroyed) {
        clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        clientSocket.destroy();
      }
    });

    upstreamReq.end();
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : (options.port ?? 0);

  return {
    port,
    url: `http://127.0.0.1:${port}`,
    getTargetServerUrl() {
      return targetUrl.origin;
    },
    setTargetServerUrl(nextUrl: string) {
      targetUrl = new URL(nextUrl);
    },
    stop() {
      return new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}
