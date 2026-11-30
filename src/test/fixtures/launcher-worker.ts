import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {LauncherCoordinator, activeRun, controlRun, assertPortsFree, safeFailure} from '../../tooling/quick-start.ts';

function stdinWorker(paths: LauncherPaths, runId: string, behavior: string): void {
    if (!['retry','late'].includes(behavior)) throw new Error('fixture_behavior_invalid');
    const input = createInterface({input:process.stdin});
    let capability: string | null = null;
    let attempts = 0;
    let previousRequest: string | null = null;
    const emit = (event: string, details: Record<string, unknown>) => process.stdout.write('TYPESER_CONTROL ' + JSON.stringify({event,runId,root:paths.root,...details}) + '\n');
    const finish = (requestId: string) => {
        emit('stop_result',{requestId,complete:true,reason:'fixture_complete',journalComplete:true});
        input.close(); process.stdin.destroy();
    };
    input.on('line',line => {
        const fields = line.split('\t');
        if (fields.length === 3 && fields[0] === 'HELLO' && fields[1] === runId && /^[a-f0-9]{64}$/.test(fields[2])) {
            capability = fields[2]; emit('ready',{}); return;
        }
        if (fields.length !== 3 || fields[0] !== 'STOP' || fields[1] !== capability || !/^[a-f0-9-]{36}$/.test(fields[2])) return;
        const requestId = fields[2]; attempts++;
        emit('attempt_received',{requestId,attempt:attempts});
        if (attempts === 1) {
            previousRequest = requestId;
            if (behavior === 'retry') emit('stop_result',{requestId,complete:false,reason:'fixture_busy',journalComplete:false});
        } else if (behavior === 'late') {
            emit('stop_result',{requestId:previousRequest,complete:false,reason:'late_previous_attempt',journalComplete:false});
            setTimeout(() => finish(requestId),150);
        } else finish(requestId);
    });
}

/** Standalone child fixture: no database, platform metadata or imported consumer configuration. */
async function main(): Promise<void> {
    const paths = new LauncherPaths(fileURLToPath(new URL('../../../', import.meta.url)));
    const [mode, runId, portText, behavior] = process.argv.slice(2);
    if (mode === 'stdin') { stdinWorker(paths,runId,portText); return; }
    const port = Number(portText);
    if (!process.send || !Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error('fixture_invocation_invalid');
    if (mode === 'coordinator') {
        let text = '';
        for await (const chunk of process.stdin) { text += chunk; if (text.length > 1024) throw new Error('fixture_input_invalid'); }
        const input = JSON.parse(text);
        const active = await activeRun(paths);
        if (active) {
            const status = await controlRun(paths, active, input.capability, 'start');
            process.send({reused:true, ...status}, () => process.disconnect!());
            return;
        }
        const coordinator = new LauncherCoordinator(paths, input.capability);
        try {
            await coordinator.listen();
            await assertPortsFree(paths,[port]);
            await coordinator.add({label:'fixture-http', executable:process.execPath,
                args:[paths.file('src/test/fixtures/launcher-worker.ts'),'http',coordinator.runId,String(port),'normal'],
                cwd:paths.root, env:{SystemRoot:process.env.SystemRoot, WINDIR:process.env.WINDIR, PATH:process.env.PATH}, protocol:'ipc'});
            coordinator.phase = 'running'; coordinator.save();
            process.send({reused:false, ...coordinator.snapshot()});
        } catch (error) {
            coordinator.phase = 'failed'; coordinator.detail = safeFailure(error);
            if (coordinator.identity) { coordinator.save(); await coordinator.finish(); }
            process.send({ok:false, code:safeFailure(error)}, () => process.disconnect!());
        }
        return;
    }
    if (mode !== 'http' || !/^[a-f0-9-]{36}$/.test(runId)) throw new Error('fixture_invocation_invalid');
    const server = createServer((_request, response) => { response.end('owned-lifecycle-fixture'); });
    let closing: Promise<void> | null = null;
    const close = () => {
        if (closing) return closing;
        closing = new Promise<void>((resolve, reject) => server.close(error => {
            if (error) { reject(error); return; }
            if (process.connected) process.send!({event:'closed', root:paths.root, runId}, () => process.disconnect!());
            process.off('disconnect', disconnected); resolve();
        }));
        return closing;
    };
    const disconnected = () => { void close(); };
    process.on('disconnect', disconnected);
    process.on('message', message => {
        if (!message || typeof message !== 'object') return;
        const input = message as {command?: unknown; root?: unknown; runId?: unknown};
        if (input.root !== paths.root || input.runId !== runId) return;
        if (input.command === 'release' || input.command === 'stop' && behavior !== 'hang') void close();
    });
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(port,'127.0.0.1',resolve); });
    process.send({event:'ready', root:paths.root, runId, port});
}

void main().catch(() => { process.exitCode = 1; if (process.connected) process.disconnect!(); });
