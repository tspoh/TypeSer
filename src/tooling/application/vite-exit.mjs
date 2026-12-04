import http from 'node:http';
import {createServer} from 'vite';

function closeHttpServer(httpServer) {
    if (!httpServer.listening) return Promise.resolve();
    return new Promise(resolve => {
        httpServer.close(() => resolve());
        httpServer.closeAllConnections?.();
    });
}

// Host Vite on a TypeSer-owned HTTP server in middlewareMode so Vite never registers its own
// SIGTERM / stdin-EOF process.exit() handlers and never removes or interferes with any plugin's listeners.
export async function startOwnedViteServer(config, {host = '127.0.0.1', port = 0} = {}) {
    let vite = null;
    const httpServer = http.createServer((req, res) => {
        if (!vite) {
            res.writeHead(503, {'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '1', Connection: 'close'});
            res.end('Vite dev server is starting');
            return;
        }
        vite.middlewares(req, res);
    });
    await new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, host, () => {
            httpServer.off('error', reject);
            resolve();
        });
    });
    const boundPort = httpServer.address().port;
    try {
        const userServer = config.server ?? {};
        const hmr = userServer.hmr === false
            ? false
            : {...(typeof userServer.hmr === 'object' ? userServer.hmr : {}), server: httpServer};
        vite = await createServer({
            ...config,
            appType: config.appType ?? 'spa',
            server: {
                ...userServer,
                host,
                port: boundPort,
                strictPort: true,
                middlewareMode: {server: httpServer},
                hmr,
            },
        });
    } catch (error) {
        if (vite) {
            try { await vite.close(); } catch { /* Best-effort cleanup after startup error. */ }
        }
        await closeHttpServer(httpServer);
        throw error;
    }
    return {
        vite,
        httpServer,
        port: boundPort,
        async restart(forceOptimize) {
            return await vite.restart(forceOptimize);
        },
        async close() {
            try {
                await vite.close();
            } finally {
                await closeHttpServer(httpServer);
            }
        },
    };
}
