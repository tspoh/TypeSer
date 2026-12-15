import {lookup} from 'node:dns/promises';
import {readFileSync} from 'node:fs';
import {connect, createServer} from 'node:net';
import {hostname} from 'node:os';
import {isMainThread} from 'node:worker_threads';
import {sitePorts} from './workspace.mjs';

// Java and Vite both listen on container loopback. Relay only the registered
// site pairs on the Docker interface, preserving HTTP and WebSocket traffic.
if (isMainThread) {
    const {address} = await lookup(hostname(), {family: 4});
    const plan = JSON.parse(readFileSync('.local/create-typeser.json', 'utf8'));
    const bases = sitePorts(plan, JSON.parse(readFileSync('typeser-apps.json', 'utf8')));
    for (const base of bases) {
        for (const port of [base, base + 1]) {
            const server = createServer(client => {
                const local = connect(port, '127.0.0.1');
                client.on('error', () => local.destroy()).on('close', () => local.destroy());
                local.on('error', () => client.destroy()).on('close', () => client.destroy());
                client.pipe(local).pipe(client);
                client.unref();
                local.unref();
            });
            server.listen(port, address, () => server.unref());
        }
    }
}
