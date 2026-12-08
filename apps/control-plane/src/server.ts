import http from 'node:http';
import express from 'express';
import { createAuthVerifier } from './auth.js';
import { loadControlPlaneConfig, type ControlPlaneConfig } from './config.js';
import { NodeHub } from './node-hub.js';
import { createApiRouter } from './routes.js';
import { createArtifactStorage, RunLogArchiveService } from './storage.js';
import { createStore, type ControlPlaneStore } from './store.js';

export interface ControlPlaneServer {
  config: ControlPlaneConfig;
  app: express.Express;
  server: http.Server;
  store: ControlPlaneStore;
  logArchive: RunLogArchiveService;
  nodeHub: NodeHub;
  start(): Promise<{ url: string; wsUrl: string; port: number }>;
  stop(): Promise<void>;
}

export function createControlPlaneServer(
  overrides: Partial<ControlPlaneConfig> = {},
): ControlPlaneServer {
  const config = loadControlPlaneConfig(overrides);
  const store = createStore(config);
  const storage = createArtifactStorage(config);
  const logArchive = new RunLogArchiveService(storage);
  const verifyToken = createAuthVerifier(config);
  const nodeHub = new NodeHub(store, logArchive, verifyToken);

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use('/api', createApiRouter({ config, store, logArchive, nodeHub, verifyToken }));

  const server = http.createServer(app);
  server.on('upgrade', (req, socket, head) => {
    void nodeHub.handleUpgrade(req, socket, head).then((handled) => {
      if (!handled) {
        socket.destroy();
      }
    });
  });

  return {
    config,
    app,
    server,
    store,
    logArchive,
    nodeHub,
    async start() {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, config.host, () => {
          server.removeListener('error', reject);
          resolve();
        });
      });
      const address = server.address();
      const boundPort = typeof address === 'object' && address ? address.port : config.port;
      const baseHost = config.host === '0.0.0.0' ? '127.0.0.1' : config.host;
      return {
        url: `http://${baseHost}:${boundPort}`,
        wsUrl: `ws://${baseHost}:${boundPort}`,
        port: boundPort,
      };
    },
    async stop() {
      await nodeHub.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      await store.close();
    },
  };
}
