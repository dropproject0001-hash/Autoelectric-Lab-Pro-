import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { ViteDevServer } from 'vite';

const rootDir = process.cwd();

function getCliArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const matched = process.argv.find((arg) => arg.startsWith(prefix));
  return matched ? matched.slice(prefix.length) : undefined;
}

function resolveListenPort(): number {
  const cliPort = getCliArgValue('--port');
  if (cliPort) {
    const parsedCli = Number(cliPort);
    if (Number.isFinite(parsedCli) && parsedCli > 0) {
      return parsedCli;
    }
  }

  const rawPort = process.env.PORT;
  const nginxPort = process.env.NGINX_PORT;
  const defaultAppPort = Number(process.env.DEFAULT_APP_PORT) || 3000;

  if (!rawPort) {
    return defaultAppPort;
  }
  // In the AI Studio container, NGINX_PORT is 8080 and nginx owns :8080;
  // always bind the app server to DEFAULT_APP_PORT (3000) in that environment.
  if (nginxPort && rawPort === nginxPort) {
    return defaultAppPort;
  }
  const parsed = Number(rawPort);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultAppPort;
}

function resolveListenHost(): string {
  return getCliArgValue('--host') || '0.0.0.0';
}

async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';
  const port = resolveListenPort();
  const host = resolveListenHost();

  let activeRequestHandler: http.RequestListener | null = null;
  let viteInstance: ViteDevServer | null = null;
  let liveVoiceWs: { closeAll: () => void } | null = null;

  const httpServer = http.createServer((req, res) => {
    if (activeRequestHandler) {
      activeRequestHandler(req, res);
      return;
    }
    bootstrapPromise
      .then((handler) => {
        handler(req, res);
      })
      .catch((err) => {
        console.error('Request failed during server bootstrap:', err);
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end('Internal Server Error during startup');
        }
      });
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; shutting down Autoelectric Lab server...`);
    const forceExitTimer = setTimeout(() => process.exit(0), 500);
    forceExitTimer.unref();

    try {
      liveVoiceWs?.closeAll();
    } catch {
      // Ignore WebSocket shutdown errors
    }
    httpServer.closeIdleConnections?.();
    httpServer.closeAllConnections?.();
    httpServer.close(() => {
      Promise.race([
        Promise.resolve(viteInstance?.close()).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 300)),
      ]).finally(() => process.exit(0));
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGHUP', () => shutdown('SIGHUP'));

  const maxBindAttempts = 10;
  let bindAttempt = 0;

  const attemptListen = () => {
    bindAttempt += 1;
    httpServer.listen(port, host);
  };

  httpServer.on('listening', () => {
    console.log(
      `Autoelectric Lab server listening on http://${host}:${port} [${isProduction ? 'PROD' : 'DEV'}]`
    );
  });

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE' && bindAttempt < maxBindAttempts && !shuttingDown) {
      console.warn(
        `Port ${port} is temporarily in use (attempt ${bindAttempt}/${maxBindAttempts}); retrying in 300ms...`
      );
      setTimeout(attemptListen, 300);
      return;
    }
    console.error(`Server failed to bind http://${host}:${port}:`, err.message);
    process.exit(1);
  });

  // Bind port 3000 immediately (<100ms) so container readiness checks never time out
  attemptListen();

  const bootstrapPromise = (async (): Promise<http.RequestListener> => {
    const dotenvMod = await import('dotenv');
    dotenvMod.default.config({ quiet: true } as Parameters<typeof dotenvMod.default.config>[0]);

    const [
      expressMod,
      { createAutoelectricApiApp },
      { logFirebaseAuthStartupDiagnostics },
      { attachGeminiLiveVoiceWebSocket },
    ] = await Promise.all([
      import('express'),
      import('./src/server/createApiApp'),
      import('./src/server/services/firebaseAuthMiddleware'),
      import('./src/server/services/geminiLiveVoiceServer'),
    ]);

    const express = expressMod.default;
    logFirebaseAuthStartupDiagnostics();
    const app = createAutoelectricApiApp();
    liveVoiceWs = attachGeminiLiveVoiceWebSocket(httpServer);

    // Ensure Service Worker and Web App Manifest headers are always served with compliant MIME & cache policies
    app.use((req, res, next) => {
      if (req.path === '/sw.js') {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Service-Worker-Allowed', '/');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        if (!isProduction) {
          const swSourcePath = path.resolve(rootDir, 'src/sw.js');
          if (fs.existsSync(swSourcePath)) {
            res.sendFile(swSourcePath);
            return;
          }
        }
      } else if (req.path === '/manifest.webmanifest' || req.path === '/manifest.json') {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
      }
      next();
    });

    if (!isProduction) {
      // Disable standalone HMR WebSocket server in AI Studio container (or when DISABLE_HMR=true)
      // to prevent port 24678 conflicts and file-watcher overhead during dev server restarts.
      const disableHmr =
        process.env.DISABLE_HMR === 'true' || Boolean(process.env.NGINX_PORT);
      if (disableHmr) {
        process.env.DISABLE_HMR = 'true';
      }

      const { createServer: createViteServer } = await import('vite');
      const vitePromise = createViteServer({
        server: {
          middlewareMode: true,
          ws: disableHmr ? false : undefined,
          hmr: disableHmr ? false : { server: httpServer },
          watch: disableHmr ? null : {},
        },
        appType: 'custom',
      });

      vitePromise.then(
        (server) => {
          viteInstance = server;
        },
        (err) => {
          console.error('Vite middleware initialization failed:', err);
        }
      );

      app.use(async (req, res, next) => {
        try {
          const vite = await vitePromise;
          vite.middlewares(req, res, next);
        } catch (err) {
          next(err);
        }
      });

      // Serve HTML with Vite dev transform for script loading
      app.use(async (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        const url = req.originalUrl;
        try {
          const vite = await vitePromise;
          const indexPath = path.resolve(rootDir, 'index.html');
          let template = fs.readFileSync(indexPath, 'utf-8');
          template = await vite.transformIndexHtml(url, template);
          res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(template);
        } catch (e) {
          try {
            const vite = await vitePromise;
            vite.ssrFixStacktrace(e as Error);
          } catch {
            // Ignore stacktrace fix failure if vite failed to initialize
          }
          next(e);
        }
      });
    } else {
      // Production mode: serve built assets from dist
      const distPath = path.resolve(rootDir, 'dist');
      app.use(express.static(distPath));

      app.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }

    activeRequestHandler = app;
    return app;
  })();

  bootstrapPromise.catch((err) => {
    console.error('Failed to bootstrap Express/Vite application:', err);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
