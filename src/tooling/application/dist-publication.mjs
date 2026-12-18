import {createHash} from 'node:crypto';
import {copyFileSync, cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync} from 'node:fs';
import path from 'node:path';

const invalidWindowsName = /[. ]$|[<>"|?*\x00-\x1f]|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

function validRelative(rel) {
    return typeof rel === 'string' && !path.isAbsolute(rel) && !rel.includes('\\') &&
        !rel.includes(':') && rel.split('/').every(part => part && part !== '.' && part !== '..' &&
            (process.platform !== 'win32' || !invalidWindowsName.test(part)));
}

function physicalDirectory(dir) {
    const st = lstatSync(dir, {throwIfNoEntry: false});
    if (st && (st.isSymbolicLink() || !st.isDirectory())) {
        throw new Error('Expected a physical directory: ' + dir);
    }
    if (!st) mkdirSync(dir);
}

export function buildScratchDirectory(root) {
    const dir = path.join(root, '.local');
    physicalDirectory(dir);
    return dir;
}

function listFiles(dir, prefix = '', files = []) {
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
        const rel = prefix + entry.name;
        if (!validRelative(rel)) throw new Error('Invalid build output path: ' + rel);
        if (entry.isDirectory()) listFiles(path.join(dir, entry.name), rel + '/', files);
        else if (entry.isFile()) files.push(rel);
        else throw new Error('Expected a regular site resource: ' + rel);
    }
    return files;
}

// Inspect each existing component before accessing the next one. During planning, resolve
// the directory's actual spelling only for names that the filesystem itself accepts.
function inspect(dist, rel, names) {
    const parts = rel.split('/');
    const rootStat = lstatSync(dist, {throwIfNoEntry: false});
    if (rootStat && (!rootStat.isDirectory() || rootStat.isSymbolicLink())) {
        throw new Error('Refusing to overwrite unmanaged dist path: ' + dist);
    }
    let actual = '';
    for (const [i, part] of parts.entries()) {
        const parent = path.join(dist, actual);
        const requested = path.join(parent, part);
        const st = lstatSync(requested, {bigint: true, throwIfNoEntry: false});
        if (!st) return {};
        if (st.isSymbolicLink() || (!st.isFile() && !st.isDirectory())) {
            throw new Error('Refusing to overwrite unmanaged path in dist: dist/' + parts.slice(0, i + 1).join('/'));
        }
        let spelling = part;
        if (names) {
            if (!names.has(parent)) names.set(parent, new Set(readdirSync(parent)));
            const entries = names.get(parent);
            if (!entries.has(part)) {
                const matches = [...entries].filter(name => {
                    const entry = lstatSync(path.join(parent, name), {bigint: true});
                    return st.ino !== 0n && entry.ino === st.ino && entry.dev === st.dev;
                });
                // Hard links can share an inode. Use the opened entry's native spelling to disambiguate.
                spelling = matches.length === 1 ? matches[0] : path.basename(realpathSync.native(requested));
                if (!matches.includes(spelling)) throw new Error('Cannot establish the owner of dist/' + rel);
            }
        }
        actual = actual ? actual + '/' + spelling : spelling;
        if (i === parts.length - 1) return {actual, stat: st};
        if (!st.isDirectory()) return {blocker: actual};
    }
}

function readManifest(file) {
    const st = lstatSync(file, {throwIfNoEntry: false});
    if (!st) return;
    if (!st.isFile()) throw new Error('Expected a physical dist manifest: ' + file);
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    const paths = value => Array.isArray(value) && value.every(validRelative);
    if (![1, 2].includes(manifest.version) || !paths(manifest.files) || !paths(manifest.shared ?? []) ||
        (manifest.version === 2 && !paths(manifest.directories))) {
        throw new Error('Invalid dist ownership manifest: ' + file);
    }
    return manifest;
}

// Keep the setup hint as conservative as the standalone initializer. Version 1
// is still supported by the publisher, but cannot authorize initial setup.
export function onlyBuildManifest(root) {
    const local = path.join(root, '.local');
    const entries = readdirSync(local);
    if (entries.length !== 1 || entries[0] !== 'typeser-dist-files.json') return false;
    try {
        const file = path.join(local, entries[0]);
        const registry = path.join(root, 'typeser-apps.json');
        if (!lstatSync(registry).isFile() || lstatSync(file).nlink !== 1) return false;
        const manifest = readManifest(file);
        if (manifest?.version !== 2 || typeof manifest.application !== 'string' || manifest.shared === null ||
            Object.keys(manifest).some(key => !['version', 'application', 'files', 'directories', 'shared'].includes(key))) return false;
        const apps = JSON.parse(readFileSync(registry, 'utf8'));
        const app = apps.applications[manifest.application];
        return apps.version === 1 && Object.hasOwn(apps.applications, manifest.application) && !!app?.targets?.dev &&
            !!apps.schemas?.[app.schema]?.targets?.dev && ['dev', 'corp', 'www'].includes(app.requestMode);
    } catch {
        return false;
    }
}

function ancestors(rel) {
    const result = [];
    for (let parent = path.posix.dirname(rel); parent !== '.'; parent = path.posix.dirname(parent)) result.push(parent);
    return result;
}

// Public assets from the published 2.0.7 and 2.0.8 archives. Verify the old
// filenames even when the next release has moved or renamed an asset.
const demoIcons = ['apple-touch-icon.png', 'favicon.ico', 'favicon.svg', 'icon-192.png', 'icon-512.png', 'site.webmanifest'];
const legacyDemoPublic = new Map([
    ['demo_typeser.app', {
        files: [...demoIcons, 'assets/configurator-register-read-policy.webp', 'assets/configurator-sku.webp',
            'assets/configurator-stock-quantity.webp', 'assets/postgres-sku.webp', 'assets/typeser-mark.webp',
            'assets/warehouse-logo.png', 'configurator-register-read-policy.png', 'configurator-sku.png',
            'configurator-stock-quantity.png', 'landing.html', 'llms.txt', 'og-typeser.png', 'philosophy.html',
            'postgres-sku.png', 'robots.txt', 'sitemap.xml', 'typeser-mark.png', 'typeser-theme.js',
            'typeser-v2.css', 'warehouse-links.js'].sort(),
        hashes: ['7c1258cbbee5f21dd416c379d7dbb9e6b749d0d1a6f1a6f751617f49c7607ca3',
            '0627a2da2f6745e05a913f11d4b02389cbdb2f4a77469a6c1c12562f1f83b108'],
    }],
    ['demo_typeser.warehouse', {files: demoIcons, hashes: ['02293f0d64d1a8bff7a5692f7d7f6654b9b66102a22aaf965109e17a563f5067']}],
    ['demo_typeser.integration', {files: demoIcons, hashes: ['0fe906ec87d3d0c9d44ecf3426e82ce3b31d832887512b88bbb2ff4e48759749']}],
]);

function matchingDemoPublic(dist, generated, names, appKey) {
    const legacy = legacyDemoPublic.get(appKey);
    if (!generated || !legacy) return [];
    const hash = createHash('sha256');
    for (const rel of legacy.files) {
        const {actual, stat} = inspect(dist, rel, names);
        if (actual !== rel || !stat?.isFile()) return [];
        const digest = createHash('sha256').update(readFileSync(path.join(dist, rel))).digest();
        hash.update(rel).update('\0').update(digest);
    }
    if (!legacy.hashes.includes(hash.digest('hex'))) return [];
    return legacy.files.filter(rel => !generated.has(rel));
}

// Vite's content hashes have a fixed width. Only their positions in references to
// actual bundle outputs may differ. All other text, including public URLs, is literal.
function matchesLegacyPage(before, after, bundleFiles, dist, names) {
    if (before === after) return true;
    if (before.length !== after.length || !bundleFiles?.size || !/<script\b[^>]*\btype="module"/i.test(before)) return false;
    const reference = /\b(?:src|href)="(?:\.?\/)?([\w./-]+-)([\w-]{8})(\.(?:m?js|css))"/dg;
    let cursor = 0;
    for (const match of after.matchAll(reference)) {
        const [, stem, hash, ext] = match;
        if (!validRelative(stem + hash + ext) || !bundleFiles.has(stem + hash + ext)) continue;
        const [start, end] = match.indices[2];
        const oldHash = before.slice(start, end);
        if (before.slice(cursor, start) !== after.slice(cursor, start) || !/^[\w-]{8}$/.test(oldHash)) return false;
        if (!inspect(dist, stem + oldHash + ext, names).stat?.isFile()) return false;
        cursor = end;
    }
    return before.slice(cursor) === after.slice(cursor);
}

function legacySite(dist, stage, nextFiles, names, appKey, bundleFiles) {
    const files = [], shared = [];
    if (!nextFiles.includes('index.html') || !inspect(dist, 'index.html', names).stat?.isFile()) return {files, shared};
    const before = readFileSync(path.join(dist, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
    const after = readFileSync(path.join(stage, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
    if (!matchesLegacyPage(before, after, bundleFiles, dist, names)) return {files, shared};
    files.push('index.html', ...matchingDemoPublic(dist, bundleFiles, names, appKey));
    for (const rel of nextFiles) {
        if (files.includes(rel) || !inspect(dist, rel, names).stat?.isFile()) continue;
        if (readFileSync(path.join(dist, rel)).equals(readFileSync(path.join(stage, rel)))) {
            (bundleFiles?.has(rel) ? files : shared).push(rel);
        } else if (bundleFiles?.has(rel)) {
            throw new Error('Refusing to adopt modified legacy site resource: dist/' + rel);
        }
    }
    return {files, shared};
}

function publicationPlan(dist, stage, next, manifest, appKey, generated) {
    const names = new Map();
    const previous = manifest ?? legacySite(dist, stage, next, names, appKey, generated);
    const owned = new Set(), previousDirs = new Set(), shared = new Set();
    for (const rel of previous.files) {
        const {actual, stat, blocker} = inspect(dist, rel, names);
        if (blocker || (stat && !stat.isFile())) throw new Error('Previous site file conflicts with dist/' + (blocker || rel));
        if (stat?.isFile()) {
            // Version 1 could claim public URLs shaped like content-named JS/CSS.
            const ambiguous = manifest?.version === 1 && /-[\w-]{8}\.(?:m?js|css)$/.test(rel) && !generated?.has(rel);
            (ambiguous ? shared : owned).add(actual);
        }
    }
    for (const rel of manifest?.version === 2 ? manifest.directories : []) {
        const {actual, stat, blocker} = inspect(dist, rel, names);
        if (blocker || (stat && !stat.isDirectory())) throw new Error('Previous site directory conflicts with dist/' + (blocker || rel));
        if (stat) previousDirs.add(actual);
    }
    for (const rel of previous.shared ?? []) {
        const {actual, stat} = inspect(dist, rel, names);
        if (stat?.isFile()) shared.add(actual);
    }
    const removeFirst = new Set(), replaceDirs = new Set(), retained = new Set();
    const install = [], sharedNext = [], conflicts = [];
    function checkDirectory(rel) {
        if (replaceDirs.has(rel)) return;
        if (!previousDirs.has(rel)) { conflicts.push('dist/' + rel); return; }
        for (const name of readdirSync(path.join(dist, rel))) {
            const child = inspect(dist, rel + '/' + name, names);
            if (child.stat?.isDirectory()) checkDirectory(child.actual);
            else if (owned.has(child.actual)) removeFirst.add(child.actual);
            else conflicts.push('dist/' + rel + '/' + name);
        }
        replaceDirs.add(rel);
    }
    for (const rel of next) {
        for (const parent of ancestors(rel)) {
            const dir = inspect(dist, parent, names);
            if (dir.stat?.isDirectory() && dir.actual !== parent) checkDirectory(dir.actual);
        }
        const {actual, stat, blocker} = inspect(dist, rel, names);
        if (blocker) {
            if (owned.has(blocker)) removeFirst.add(blocker);
            else conflicts.push('dist/' + blocker);
        } else if (stat?.isDirectory()) {
            checkDirectory(actual);
        } else if (stat?.isFile()) {
            const copiedPublic = generated && !generated.has(rel) && !owned.has(actual);
            if (actual === rel && (copiedPublic || shared.has(actual)) &&
                readFileSync(path.join(dist, actual)).equals(readFileSync(path.join(stage, rel)))) {
                sharedNext.push(rel);
                continue;
            }
            if (!owned.has(actual)) conflicts.push('dist/' + rel);
            else if (actual !== rel) removeFirst.add(actual);
            else retained.add(actual);
        }
        install.push(rel);
    }
    if (conflicts.length) throw new Error('Refusing to overwrite unmanaged path(s) in dist: ' + [...new Set(conflicts)].join(', '));
    return {install, sharedNext, owned, retained, removeFirst, replaceDirs, previousDirs};
}

function publish(root, local, appKey, stage, {copyFile = cpSync, restoreFile = copyFileSync, commitManifest = renameSync, generated}) {
    const dist = path.join(root, 'dist'), manifestPath = path.join(local, 'typeser-dist-files.json');
    if (!lstatSync(stage).isDirectory()) throw new Error('Expected a physical staging directory: ' + stage);
    const next = listFiles(stage).sort();
    const manifest = readManifest(manifestPath);
    const plan = publicationPlan(dist, stage, next, manifest, appKey, generated);
    physicalDirectory(dist);
    const backup = mkdtempSync(path.join(local, 'vite-backup-'));
    const originals = path.join(backup, 'files'), pending = path.join(backup, 'next');
    const changed = new Set(), installed = [], createdDirs = new Set(), removedDirs = new Set();
    let keepBackup = false;
    function ensureParents(rel) {
        for (const parent of ancestors(rel).reverse()) {
            const {stat, blocker} = inspect(dist, parent);
            if (stat?.isDirectory()) continue;
            if (stat || blocker) throw new Error('Cannot create dist/' + parent);
            mkdirSync(path.join(dist, parent));
            createdDirs.add(parent);
        }
    }
    function removeFile(rel) {
        const {stat} = inspect(dist, rel);
        if (!stat?.isFile()) throw new Error('Expected previous site file dist/' + rel);
        unlinkSync(path.join(dist, rel));
        changed.add(rel);
    }
    function removeDir(rel, required) {
        if (!inspect(dist, rel).stat?.isDirectory()) return;
        try { rmdirSync(path.join(dist, rel)); removedDirs.add(rel); }
        catch (error) { if (required || !['ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error; }
    }
    try {
        // Prepare all file contents before changing the live site.
        if (manifest) copyFileSync(manifestPath, path.join(backup, 'previous-manifest.json'));
        for (const rel of plan.owned) {
            const dest = path.join(originals, rel);
            if (!inspect(dist, rel).stat?.isFile()) throw new Error('Expected previous site file dist/' + rel);
            mkdirSync(path.dirname(dest), {recursive: true});
            copyFileSync(path.join(dist, rel), dest);
        }
        for (const rel of plan.install) {
            const dest = path.join(pending, rel);
            mkdirSync(path.dirname(dest), {recursive: true});
            copyFile(path.join(stage, rel), dest, {force: true});
        }
        for (const rel of plan.removeFirst) removeFile(rel);
        for (const rel of [...plan.replaceDirs].sort((a, b) => b.length - a.length)) removeDir(rel, true);
        // Switch index.html after its resources are installed. Obsolete resources remain until then.
        const resourcesFirst = plan.install.filter(rel => rel !== 'index.html');
        if (plan.install.includes('index.html')) resourcesFirst.push('index.html');
        for (const rel of resourcesFirst) {
            ensureParents(rel);
            const {stat} = inspect(dist, rel);
            if (stat && !(stat.isFile() && plan.retained.has(rel))) throw new Error('Unexpected existing dist/' + rel);
            renameSync(path.join(pending, rel), path.join(dist, rel));
            installed.push(rel);
            if (stat) changed.add(rel);
        }
        for (const rel of plan.owned) if (!plan.retained.has(rel) && !plan.removeFirst.has(rel)) removeFile(rel);
        const neededDirs = new Set(next.flatMap(ancestors));
        for (const rel of [...plan.previousDirs].sort((a, b) => b.length - a.length)) {
            if (!neededDirs.has(rel) && !removedDirs.has(rel)) removeDir(rel, false);
        }
        const directories = [...new Set([...plan.previousDirs, ...createdDirs])].filter(dir => neededDirs.has(dir)).sort();
        const nextManifest = path.join(backup, 'manifest.json');
        writeFileSync(nextManifest, JSON.stringify({version: 2, application: appKey, files: plan.install, directories,
            ...(plan.sharedNext.length && {shared: plan.sharedNext})}, null, 2) + '\n');
        commitManifest(nextManifest, manifestPath);
    } catch (cause) {
        const failures = [];
        const recover = (rel, action) => {
            try { action(); }
            catch (error) { failures.push(new Error('dist/' + rel + ': ' + error.message, {cause: error})); }
        };
        for (const rel of installed.reverse()) recover(rel, () => {
            const {stat, blocker} = inspect(dist, rel);
            if (blocker || (stat && !stat.isFile())) throw new Error('Unexpected entry while removing dist/' + rel);
            if (stat) unlinkSync(path.join(dist, rel));
        });
        for (const rel of [...createdDirs].reverse()) recover(rel, () => removeDir(rel, true));
        for (const rel of [...removedDirs].filter(dir => !createdDirs.has(dir)).sort((a, b) => a.length - b.length)) recover(rel, () => {
            const {stat} = inspect(dist, rel);
            if (!stat) mkdirSync(path.join(dist, rel));
            else if (!stat.isDirectory()) throw new Error('Cannot restore dist/' + rel);
        });
        for (const rel of changed) recover(rel, () => {
            ensureParents(rel);
            if (inspect(dist, rel).stat) throw new Error('Unexpected entry while restoring dist/' + rel);
            restoreFile(path.join(originals, rel), path.join(dist, rel));
        });
        if (failures.length) {
            keepBackup = true;
            throw new AggregateError([cause, ...failures], cause.message + '. Dist recovery incomplete: ' +
                failures.map(error => error.message).join(', ') + '. Previous site files retained at ' + originals, {cause});
        }
        throw cause;
    } finally {
        if (!keepBackup) rmSync(backup, {recursive: true, force: true});
    }
}

export function publishStagedDist(root, appKey, stagingDir, options = {}) {
    const local = buildScratchDirectory(root);
    const lock = path.join(local, 'typeser-dist-publish.lock');
    try { mkdirSync(lock); }
    catch (error) {
        if (error.code !== 'EEXIST') throw error;
        throw new Error('Another or interrupted dist publication holds ' + lock);
    }
    try { publish(root, local, appKey, stagingDir, options); }
    finally { rmdirSync(lock); }
}
