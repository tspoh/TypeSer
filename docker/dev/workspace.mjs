import {readFileSync} from 'node:fs';

export function workspaceReady(plan, requested) {
    const entries = Object.entries(plan.configurationPackages ?? {});
    const saved = entries.length === 1 && !plan.withDemo ? entries[0].join('@') : null;
    if (requested && requested !== saved && !(entries.length === 1 && requested === entries[0][0] && saved === requested + '@latest')) {
        throw new Error('This volume already uses ' + (saved ?? 'Warehouse') +
            '. To choose another demo, stop this project and use docker compose -p <new-name> up -d --wait.');
    }
    return plan.ready === true;
}

export function sitePorts(plan, {schemas, applications}) {
    const names = Object.keys(plan.configurationPackages ?? {});
    const extra = Object.keys(schemas).filter(key => key !== 'my_app');
    const schema = extra[0];
    const demos = Object.values(applications).filter(app => app.schema === schema);
    const ports = Object.values(applications).map(app => app.targets.dev.entryPointId).sort((a, b) => a - b);
    const published = [19500, 19510, 19520, 19550, 19560, 19570, 19580, 19590, 19600];
    const port = key => applications[key]?.targets.dev.entryPointId;
    if (extra.length !== 1 || (names.length
        ? names.length !== 1 || plan.withDemo || schema === 'demo_typeser' || schemas[schema].sourcePath !== 'node_modules/' + names[0]
        : schema !== 'demo_typeser' || demos.length !== 6)) {
        throw new Error('The Docker workspace must contain my_app and the selected demo.');
    }
    if (demos.length > 6) throw new Error('Docker publishes up to six demo sites. Use npm create typeser for this package.');
    if (ports.length !== demos.length + 3 || ports.some((base, i) => base !== published[i]) ||
        port('my_app.dba') !== 19500 || port('my_app.auth') !== 19510 || port('my_app.app') !== 19520 ||
        demos.find(app => app.requestMode === 'dba')?.targets.dev.entryPointId !== 19550 ||
        demos.find(app => app.requestMode === 'auth')?.targets.dev.entryPointId !== 19560 ||
        port(schemas[schema].primaryApplication ?? schema + '.app') !== 19570) {
        throw new Error('The dev registry does not match the published Docker ports: ' + ports.join());
    }
    return ports;
}

if (import.meta.main) {
    const plan = JSON.parse(readFileSync('my-app/.local/create-typeser.json', 'utf8'));
    console.log(workspaceReady(plan, process.env.TYPESER_DEMO_PACKAGE));
}
