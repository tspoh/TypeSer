// Run a registered Vite development server as a child of the local launcher.
// Explicit own-package path: a missing local Vite must never execute a parent installation.
import {createServer} from '../../node_modules/vite/dist/node/index.js';
import type {ViteDevServer} from '../../node_modules/vite/dist/node/index.js';
import {fileURLToPath} from 'node:url';
import {LauncherPaths} from './launcher-paths.ts';
import {AppCatalog} from './app-catalog.ts';
import { resolveApplication} from './app-registry.ts';

export async function viteWorker(): Promise<void> {
    const paths = new LauncherPaths(fileURLToPath(new URL('../../', import.meta.url)));
    const [runId, key] = process.argv.slice(2);
    if (!process.send || !/^[a-f0-9-]{36}$/.test(runId) || !key || process.env.TYPESER_MANAGED_RUN !== runId) throw new Error('private_worker_invocation_required');
    paths.dependencyPaths();
    const catalog = new AppCatalog(paths);
    const registry = catalog.combined.registry;
    const app = resolveApplication(registry, 'dev', key);
    if (!app.app.actions.includes('start') || process.cwd() !== paths.file(app.app.sourcePath)
        || process.env.TYPESER_APPS_FILE !== paths.file(catalog.applications.get(key)!.file) || process.env.TYPESER_APPLICATION !== key
        || process.env.TYPESER_ENVIRONMENT !== 'dev' || process.env.TYPESER_PUBLISH !== '0') throw new Error('worker_registry_mismatch');
    paths.mkdir('.local/vite-cache/' + app.target.entryPointId);
    paths.file(app.app.assets.publicDir);
    const state: {server: ViteDevServer | null} = {server:null};
    let closing: Promise<void> | null = null;
    let startup: Promise<void>;
    const emit = (event: string) => {
        if (process.connected) process.send!({event, runId, root:paths.root, application:key, port:app.target.entryPointId});
    };
    const close = () => {
        if (closing) return closing;
        closing = (async () => {
            try { await startup; } catch { /* Close any partially created server below. */ }
            if (state.server !== null) await state.server.close();
            emit('closed');
            process.off('message', onMessage); process.off('disconnect', onDisconnect);
            process.off('SIGINT', onSignal); process.off('SIGTERM', onSignal);
            if (process.connected) process.disconnect!();
        })();
        return closing;
    };
    const onMessage = (message: unknown) => {
        if (!message || typeof message !== 'object') return;
        const input = message as {command?: unknown; root?: unknown; runId?: unknown};
        if (input.command === 'stop' && input.runId === runId && input.root === paths.root) void close().catch(failed);
    };
    const onDisconnect = () => { void close().catch(failed); };
    const onSignal = () => { void close().catch(failed); };
    const failed = () => { process.exitCode = 1; emit('close_failed'); };
    process.on('message', onMessage); process.on('disconnect', onDisconnect);
    process.on('SIGINT', onSignal); process.on('SIGTERM', onSignal);
    startup = (async () => {
        state.server = await createServer({configFile:paths.file('vite.config.ts'), mode:'development'});
        await state.server.listen();
    })();
    try {
        await startup;
        if (closing !== null) { await closing; return; }
        if (!process.connected) { await close(); return; }
        emit('ready');
    } catch {
        process.exitCode = 1;
        if (state.server !== null) await state.server.close();
        emit('startup_failed');
        process.off('message', onMessage); process.off('disconnect', onDisconnect);
        process.off('SIGINT', onSignal); process.off('SIGTERM', onSignal);
        if (process.connected) process.disconnect!();
    }
}

void viteWorker().catch(() => { process.exitCode = 1; if (process.connected) process.disconnect!(); });
