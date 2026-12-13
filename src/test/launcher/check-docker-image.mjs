// Run via "docker compose exec -T -w /var/lib/postgresql/my-app dev node --input-type=module - VERSION HOST".
import assert from 'node:assert/strict';
import {lookup} from 'node:dns/promises';
import {readFileSync} from 'node:fs';
import {hostname} from 'node:os';

const [version, host] = process.argv.slice(2);
const read = file => JSON.parse(readFileSync(file, 'utf8'));
assert.equal(read('.local/create-typeser.json').ready, true);
assert.equal(process.env.TYPESER_VERSION, version);
assert.equal(read('node_modules/typeser/package.json').version, version);
assert.equal(read('node_modules/@typeser/java-host/package.json').version, host);
const {applications} = read('typeser-apps.json');
assert.equal(Object.keys(applications).length, 9);
assert.equal(applications['demo_typeser.dba'].targets.dev.entryPointId + 1, 19551);
assert.equal(applications['demo_typeser.app'].targets.dev.entryPointId + 1, 19571);
// Go through the Docker interface, including the forwarding layer. Vite accepts IP literals.
const {address} = await lookup(hostname(), {family: 4});
for (const [site, app] of Object.entries(applications)) {
    const base = app.targets.dev.entryPointId;
    for (const path of [base + '/@vite/client', (base + 1) + '/@vite/client', (base + 1) + '/']) {
        const response = await fetch('http://' + address + ':' + path, {signal: AbortSignal.timeout(15000)});
        assert.equal(response.status, 200, site + ' ' + path);
        assert.match(response.headers.get('content-type'), path.endsWith('/') ? /html/ : /javascript/);
        await response.body.cancel();
    }
    console.log(site, base, base + 1, 'OK');
}
