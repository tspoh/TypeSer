import {spawnSync} from 'node:child_process';
import {closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {binaryHost} from './binary-host.mjs';
import {binaryHostArgs, javaModules, SOURCE_ARGS_PREFIX} from './java-launch.mjs';

const PLATFORM_ROOT = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));
const MCP_RESOLVE_PREFIX = 'TYPESER_MCP_RESOLVE:';
const MCP_RESOLVE_MARKER = Buffer.from('BOOT-INF/classes/p/root/McpResolveEntry.class', 'ascii');
const jarCapabilityCache = new Map();

export const MCP_DISABLED_MESSAGE = 'MCP is disabled for this project.';
export const MCP_PACKAGES = [
    '@modelcontextprotocol/client',
    '@modelcontextprotocol/core',
    '@modelcontextprotocol/ext-apps',
];

export function mcpPackageName(id) {
    return MCP_PACKAGES.find(pkg => id === pkg || id.startsWith(pkg + '/'));
}

export function isMcpPackageInstalled(fromFile, pkg) {
    try {
        createRequire(fromFile).resolve(pkg);
        return true;
    } catch (error) {
        if (error.code !== 'MODULE_NOT_FOUND') throw error;
        return false;
    }
}

export function areMcpPackagesInstalled(projectRoot) {
    const fromFile = path.join(projectRoot, 'package.json');
    return MCP_PACKAGES.every(pkg => isMcpPackageInstalled(fromFile, pkg));
}

function parseStrictBoolean(name, raw) {
    const normalized = String(raw).trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
    throw new Error(`Expected boolean ${name}, got: ${raw}`);
}

function unquoteScalar(value) {
    const trimmed = value.trim();
    if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
        return trimmed.slice(1, -1);
    }
    return trimmed;
}

function stripYamlComment(line) {
    let quote = null;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quote) {
            if (ch === quote && line[i - 1] !== '\\') quote = null;
            continue;
        }
        if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
    }
    return line;
}

function splitYamlFlowList(raw) {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return null;
    const inner = trimmed.slice(1, -1).trim();
    if (!inner) return [];
    const items = [];
    let current = '';
    let quote = null;
    for (let i = 0; i < inner.length; i++) {
        const ch = inner[i];
        if (quote) {
            if (ch === quote && inner[i - 1] !== '\\') quote = null;
            current += ch;
        } else if (ch === '"' || ch === "'") {
            quote = ch;
            current += ch;
        } else if (ch === ',') {
            const item = unquoteScalar(current);
            if (item !== '') items.push(item);
            current = '';
        } else {
            current += ch;
        }
    }
    const last = unquoteScalar(current);
    if (last !== '') items.push(last);
    return items;
}

function splitTopLevelCommaList(text) {
    const items = [];
    let current = '';
    let placeholderDepth = 0;
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '$' && text[i + 1] === '{') {
            placeholderDepth++;
            current += '${';
            i++;
            continue;
        }
        if (text[i] === '}' && placeholderDepth > 0) {
            placeholderDepth--;
            current += '}';
            continue;
        }
        if (text[i] === ',' && placeholderDepth === 0) {
            const trimmed = current.trim();
            if (trimmed) items.push(trimmed);
            current = '';
            continue;
        }
        current += text[i];
    }
    const last = current.trim();
    if (last) items.push(last);
    return items;
}

function collectListValues(props, baseKey) {
    const results = [];
    if (props.has(baseKey)) {
        const val = props.get(baseKey);
        if (Array.isArray(val)) {
            for (const entry of val) {
                for (const item of splitTopLevelCommaList(String(entry))) results.push(item);
            }
        } else if (val !== undefined && val !== null) {
            for (const item of splitTopLevelCommaList(String(val))) results.push(item);
        }
    }
    const indexed = [];
    const prefix = baseKey + '[';
    for (const [k, v] of props) {
        if (!k.startsWith(prefix) || !k.endsWith(']')) continue;
        const idxStr = k.slice(prefix.length, -1);
        if (!/^\d+$/.test(idxStr)) continue;
        indexed.push([Number(idxStr), v]);
    }
    indexed.sort((a, b) => a[0] - b[0]);
    for (const [, val] of indexed) {
        if (Array.isArray(val)) {
            for (const entry of val) {
                for (const item of splitTopLevelCommaList(String(entry))) results.push(item);
            }
        } else if (val !== undefined && val !== null) {
            for (const item of splitTopLevelCommaList(String(val))) results.push(item);
        }
    }
    return results;
}

function tokenizeProfileExpression(expr) {
    const tokens = [];
    let i = 0;
    while (i < expr.length) {
        const ch = expr[i];
        if (/\s/.test(ch)) { i++; continue; }
        if (ch === '(' || ch === ')' || ch === '!' || ch === '&' || ch === '|' || ch === ',') {
            tokens.push(ch);
            i++;
            continue;
        }
        let start = i;
        while (i < expr.length && !/[\s()!&|,]/.test(expr[i])) i++;
        tokens.push(expr.slice(start, i));
    }
    return tokens;
}

function matchesSpringProfileExpression(activation, activeProfiles) {
    if (activation === undefined || activation === null) return true;
    if (Array.isArray(activation)) {
        if (activation.length === 0) return false;
        return activation.some(entry => matchesSpringProfileExpression(entry, activeProfiles));
    }
    const text = String(activation).trim();
    if (!text) return true;
    const tokens = tokenizeProfileExpression(text);
    if (tokens.length === 0) return true;
    let pos = 0;
    function parseOr() {
        let left = parseAnd();
        while (pos < tokens.length && (tokens[pos] === '|' || tokens[pos] === ',')) {
            pos++;
            const right = parseAnd();
            left = left || right;
        }
        return left;
    }
    function parseAnd() {
        let left = parseUnary();
        while (pos < tokens.length && tokens[pos] === '&') {
            pos++;
            const right = parseUnary();
            left = left && right;
        }
        return left;
    }
    function parseUnary() {
        if (pos < tokens.length && tokens[pos] === '!') {
            pos++;
            return !parseUnary();
        }
        if (pos < tokens.length && tokens[pos] === '(') {
            pos++;
            const value = parseOr();
            if (pos < tokens.length && tokens[pos] === ')') pos++;
            return value;
        }
        if (pos >= tokens.length) return false;
        const name = unquoteScalar(tokens[pos++]);
        if (name === 'default') return activeProfiles.size === 0;
        return activeProfiles.has(name);
    }
    return parseOr();
}

function documentActivation(docProps) {
    const value = docProps.get('spring.config.activate.on-profile')
        ?? docProps.get('spring.config.activate.onProfile')
        ?? docProps.get('spring.profiles');
    if (value === undefined || value === null) return null;
    if (Array.isArray(value)) return value.length ? value : null;
    const trimmed = String(value).trim();
    return trimmed ? trimmed : null;
}

function parsePropertiesDocument(lines) {
    const props = new Map();
    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#') || line.startsWith('!')) continue;
        const match = /^([^:=\s]+)\s*[:=]?\s*(.*)$/.exec(line);
        if (!match) continue;
        props.set(match[1], match[2].trim());
    }
    return props;
}

function parsePropertiesFileDocs(content) {
    const docLinesList = [[]];
    for (const rawLine of content.split(/\r?\n/)) {
        const trimmed = rawLine.trim();
        if (trimmed === '#---' || trimmed === '!---') {
            docLinesList.push([]);
            continue;
        }
        docLinesList[docLinesList.length - 1].push(rawLine);
    }
    return docLinesList.map(lines => {
        const props = parsePropertiesDocument(lines);
        return {props, activation: documentActivation(props)};
    });
}

function parseYamlDocument(lines) {
    const props = new Map();
    const stack = [];
    for (const rawLine of lines) {
        const cleaned = stripYamlComment(rawLine).replace(/\s+$/, '');
        if (!cleaned.trim()) continue;
        if (/^\.\.\.\s*$/.test(cleaned.trim())) break;
        const indent = cleaned.length - cleaned.trimStart().length;
        const body = cleaned.trimStart();
        if (body === '-' || body.startsWith('- ') || body.startsWith('-\t')) {
            const itemRaw = body.slice(1).trim();
            if (!itemRaw) continue;
            while (stack.length && stack[stack.length - 1].indent > indent) stack.pop();
            if (!stack.length) continue;
            const listKey = stack.map(entry => entry.key).join('.');
            const existing = props.get(listKey);
            const item = unquoteScalar(itemRaw);
            if (Array.isArray(existing)) existing.push(item);
            else props.set(listKey, [item]);
            continue;
        }
        const colon = body.indexOf(':');
        if (colon <= 0) continue;
        const key = unquoteScalar(body.slice(0, colon));
        const rest = body.slice(colon + 1).trim();
        while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
        const fullKey = [...stack.map(entry => entry.key), key].join('.');
        if (rest === '') {
            stack.push({indent, key});
        } else {
            const flowList = splitYamlFlowList(rest);
            props.set(fullKey, flowList ?? unquoteScalar(rest));
        }
    }
    return props;
}

function parseYamlFileDocs(content) {
    const docLinesList = [[]];
    for (const rawLine of content.split(/\r?\n/)) {
        const cleaned = stripYamlComment(rawLine).trim();
        if (/^---$/.test(cleaned)) {
            docLinesList.push([]);
            continue;
        }
        docLinesList[docLinesList.length - 1].push(rawLine);
    }
    return docLinesList.map(lines => {
        const props = parseYamlDocument(lines);
        return {props, activation: documentActivation(props)};
    });
}

function parseConfigFileDocs(filePath) {
    const content = readFileSync(filePath, 'utf8');
    return filePath.endsWith('.properties')
        ? parsePropertiesFileDocs(content)
        : parseYamlFileDocs(content);
}

function lookupSpringPlaceholder(key, springProps, env) {
    if (env && Object.prototype.hasOwnProperty.call(env, key) && env[key] !== undefined) {
        return String(env[key]);
    }
    const relaxed = key.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    if (env && Object.prototype.hasOwnProperty.call(env, relaxed) && env[relaxed] !== undefined) {
        return String(env[relaxed]);
    }
    if (springProps.has(key)) {
        const val = springProps.get(key);
        if (val !== undefined && val !== null && !Array.isArray(val)) return String(val);
    }
    return undefined;
}

function resolveSpringPlaceholders(raw, springProps, env, seen = new Set()) {
    const text = String(raw);
    let out = '';
    let i = 0;
    while (i < text.length) {
        if (text[i] === '$' && text[i + 1] === '{') {
            let depth = 1;
            let j = i + 2;
            let colonIndex = -1;
            while (j < text.length && depth > 0) {
                if (text[j] === '$' && text[j + 1] === '{') {
                    depth++;
                    j += 2;
                    continue;
                }
                if (text[j] === '}') {
                    depth--;
                    if (depth === 0) break;
                } else if (text[j] === ':' && depth === 1 && colonIndex === -1) {
                    colonIndex = j;
                }
                j++;
            }
            if (depth !== 0) {
                out += text.slice(i);
                break;
            }
            const rawName = (colonIndex === -1 ? text.slice(i + 2, j) : text.slice(i + 2, colonIndex)).trim();
            const hasDefault = colonIndex !== -1;
            const defaultValue = hasDefault ? text.slice(colonIndex + 1, j) : undefined;
            const name = rawName.includes('${')
                ? resolveSpringPlaceholders(rawName, springProps, env, seen).trim()
                : rawName;
            if (name && !seen.has(name)) {
                const lookedUp = lookupSpringPlaceholder(name, springProps, env);
                if (lookedUp !== undefined) {
                    const nextSeen = new Set(seen);
                    nextSeen.add(name);
                    out += resolveSpringPlaceholders(lookedUp, springProps, env, nextSeen);
                } else if (hasDefault) {
                    const nextSeen = new Set(seen);
                    nextSeen.add(name);
                    out += resolveSpringPlaceholders(defaultValue, springProps, env, nextSeen);
                } else {
                    out += text.slice(i, j + 1);
                }
            } else {
                out += text.slice(i, j + 1);
            }
            i = j + 1;
            continue;
        }
        out += text[i++];
    }
    return out;
}

function resolveLocalImportTarget(rawSpec, importingDir, projectRoot) {
    let spec = String(rawSpec).trim();
    if (!spec) return null;
    let optional = false;
    if (spec.startsWith('optional:')) {
        optional = true;
        spec = spec.slice('optional:'.length).trim();
    }
    if (!spec) return null;
    if (spec.startsWith('file:')) {
        spec = spec.slice('file:'.length).trim();
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(spec) && !/^[a-z]:[\\/]/i.test(spec)) {
        // Non-filesystem Spring Config Data locations (for example classpath:) are skipped by Node.
        return null;
    }
    const isDirHint = spec.endsWith('/') || spec.endsWith('\\');
    let candidate = path.isAbsolute(spec) ? spec : path.resolve(importingDir, spec);
    if (!existsSync(candidate) && !path.isAbsolute(spec)) {
        const fromRoot = path.resolve(projectRoot, spec);
        if (existsSync(fromRoot)) candidate = fromRoot;
    }
    if (existsSync(candidate)) {
        if (statSync(candidate).isDirectory()) return {kind: 'dir', dir: candidate};
        return {kind: 'file', file: candidate};
    }
    if (!isDirHint && !/\.(properties|yml|yaml)$/i.test(candidate)) {
        for (const ext of ['.properties', '.yml', '.yaml']) {
            if (existsSync(candidate + ext) && !statSync(candidate + ext).isDirectory()) {
                return {kind: 'file', file: candidate + ext};
            }
        }
    }
    if (optional) return null;
    throw new Error(`Imported Spring configuration location not found: ${rawSpec}`);
}

function extractProfileGroups(props, env) {
    const groups = new Map();
    const indexedGroups = new Map();
    const addMembers = (groupName, rawValue) => {
        const resolved = resolveSpringPlaceholders(rawValue, props, env);
        const list = groups.get(groupName) ?? [];
        for (const item of splitTopLevelCommaList(resolved)) {
            if (item) list.push(item);
        }
        groups.set(groupName, list);
    };
    for (const [key, val] of props) {
        const match = /^spring\.profiles\.group\.([^\[\]]+)(?:\[(\d+)\])?$/.exec(key);
        if (!match) continue;
        const groupName = match[1].trim();
        if (!groupName) continue;
        if (match[2] !== undefined) {
            const entries = indexedGroups.get(groupName) ?? [];
            entries.push([Number(match[2]), val]);
            indexedGroups.set(groupName, entries);
        } else if (Array.isArray(val)) {
            for (const entry of val) addMembers(groupName, entry);
        } else if (val !== undefined && val !== null) {
            addMembers(groupName, val);
        }
    }
    for (const [groupName, entries] of indexedGroups) {
        entries.sort((a, b) => a[0] - b[0]);
        for (const [, val] of entries) {
            if (Array.isArray(val)) {
                for (const entry of val) addMembers(groupName, entry);
            } else if (val !== undefined && val !== null) {
                addMembers(groupName, val);
            }
        }
    }
    if (env) {
        for (const [key, val] of Object.entries(env)) {
            if (!key.startsWith('SPRING_PROFILES_GROUP_') || val === undefined) continue;
            const groupName = key.slice('SPRING_PROFILES_GROUP_'.length).toLowerCase();
            if (!groupName) continue;
            const resolved = resolveSpringPlaceholders(val, props, env);
            const envList = splitTopLevelCommaList(resolved).filter(Boolean);
            groups.set(groupName, envList);
        }
    }
    return groups;
}

function expandProfileGroups(initialProfiles, groups, extraIncluded = []) {
    const out = [];
    const seen = new Set();
    const visit = (profile) => {
        const name = String(profile).trim();
        if (!name || seen.has(name)) return;
        seen.add(name);
        out.push(name);
        const members = groups.get(name);
        if (members) {
            for (const member of members) visit(member);
        }
    };
    // Spring Boot places spring.profiles.include before explicitly active profiles so active profiles override included ones.
    for (const p of extraIncluded) visit(p);
    for (const p of initialProfiles) visit(p);
    return out;
}

function profileVariantFile(filePath, prof) {
    const ext = path.extname(filePath);
    if (!ext) return null;
    const base = filePath.slice(0, -ext.length);
    return `${base}-${prof}${ext}`;
}

function loadSpringPropertiesPass(projectRoot, effectiveProfiles, env) {
    const activeSet = new Set(effectiveProfiles);
    const merged = new Map();
    const deferredProfileDocs = [];
    const deferredImportFiles = [];
    const deferredImportDirs = [];
    const exts = ['yaml', 'yml', 'properties'];

    const applyProps = (props) => {
        for (const [k, v] of props) merged.set(k, v);
    };

    const expandImports = (docProps, importingFile, phase, stack) => {
        const imports = collectListValues(docProps, 'spring.config.import');
        const importingDir = path.dirname(importingFile);
        for (const rawImport of imports) {
            const resolvedImport = resolveSpringPlaceholders(rawImport, merged, env);
            for (const spec of splitTopLevelCommaList(resolvedImport)) {
                const target = resolveLocalImportTarget(spec, importingDir, projectRoot);
                if (!target) continue;
                if (target.kind === 'file') {
                    loadFile(target.file, phase, stack);
                    if (phase === 'unconditional') deferredImportFiles.push(target.file);
                } else if (target.kind === 'dir') {
                    if (phase === 'unconditional') {
                        loadDirectoryUnconditional(target.dir, stack);
                        deferredImportDirs.push(target.dir);
                    } else {
                        loadDirectoryActive(target.dir, stack);
                    }
                }
            }
        }
    };

    const loadFile = (filePath, phase, stack) => {
        let canonical;
        try { canonical = realpathSync(filePath); } catch { canonical = path.resolve(filePath); }
        if (stack.has(canonical)) return;
        const nextStack = new Set(stack);
        nextStack.add(canonical);
        const docs = parseConfigFileDocs(filePath);
        for (const doc of docs) {
            if (phase === 'unconditional') {
                if (doc.activation === null) {
                    applyProps(doc.props);
                    expandImports(doc.props, filePath, 'unconditional', nextStack);
                } else {
                    deferredProfileDocs.push({doc, filePath, stack: nextStack});
                }
            } else if (matchesSpringProfileExpression(doc.activation, activeSet)) {
                applyProps(doc.props);
                expandImports(doc.props, filePath, 'active', nextStack);
            }
        }
    };

    const loadDirectoryUnconditional = (dirPath, stack) => {
        for (const ext of exts) {
            const file = path.join(dirPath, `application.${ext}`);
            if (existsSync(file) && !statSync(file).isDirectory()) loadFile(file, 'unconditional', stack);
        }
    };

    const loadDirectoryActive = (dirPath, stack) => {
        for (const ext of exts) {
            const file = path.join(dirPath, `application.${ext}`);
            if (existsSync(file) && !statSync(file).isDirectory()) loadFile(file, 'active', stack);
        }
        for (const prof of effectiveProfiles) {
            for (const ext of exts) {
                const file = path.join(dirPath, `application-${prof}.${ext}`);
                if (existsSync(file) && !statSync(file).isDirectory()) loadFile(file, 'active', stack);
            }
        }
    };

    // Layer 1: base unconditional configuration files (root then config/, yaml -> yml -> properties).
    for (const dir of ['', 'config']) {
        loadDirectoryUnconditional(path.join(projectRoot, dir), new Set());
    }

    // Layer 2a: profile-specific documents collected from base and imported files.
    for (const item of deferredProfileDocs) {
        if (!matchesSpringProfileExpression(item.doc.activation, activeSet)) continue;
        applyProps(item.doc.props);
        expandImports(item.doc.props, item.filePath, 'active', item.stack);
    }

    // Layer 2b: profile-specific variants of explicitly imported files, imported dirs, then root and config/.
    for (const importedFile of deferredImportFiles) {
        for (const prof of effectiveProfiles) {
            const variant = profileVariantFile(importedFile, prof);
            if (variant && existsSync(variant) && !statSync(variant).isDirectory()) {
                loadFile(variant, 'active', new Set());
            }
        }
    }
    for (const importedDir of deferredImportDirs) {
        for (const prof of effectiveProfiles) {
            for (const ext of exts) {
                const file = path.join(importedDir, `application-${prof}.${ext}`);
                if (existsSync(file) && !statSync(file).isDirectory()) loadFile(file, 'active', new Set());
            }
        }
    }
    for (const prof of effectiveProfiles) {
        for (const dir of ['', 'config']) {
            for (const ext of exts) {
                const file = path.join(projectRoot, dir, `application-${prof}.${ext}`);
                if (existsSync(file) && !statSync(file).isDirectory()) loadFile(file, 'active', new Set());
            }
        }
    }

    return merged;
}

function readSpringMcpSetting(projectRoot, initialProfiles, env) {
    let effectiveProfiles = [...initialProfiles];
    let merged = new Map();
    for (let round = 0; round < 16; round++) {
        merged = loadSpringPropertiesPass(projectRoot, effectiveProfiles, env);
        const groups = extractProfileGroups(merged, env);
        const included = collectListValues(merged, 'spring.profiles.include')
            .flatMap(entry => splitTopLevelCommaList(resolveSpringPlaceholders(entry, merged, env)));
        let baseProfiles = initialProfiles;
        if (baseProfiles.length === 0) {
            const configuredActive = collectListValues(merged, 'spring.profiles.active')
                .flatMap(entry => splitTopLevelCommaList(resolveSpringPlaceholders(entry, merged, env)));
            if (configuredActive.length > 0) baseProfiles = configuredActive;
        }
        const nextProfiles = expandProfileGroups(baseProfiles, groups, included);
        if (nextProfiles.length === effectiveProfiles.length && nextProfiles.every((p, idx) => p === effectiveProfiles[idx])) {
            break;
        }
        effectiveProfiles = nextProfiles;
    }
    if (!merged.has('typeser.mcp.enabled')) return null;
    const candidate = merged.get('typeser.mcp.enabled');
    if (candidate === undefined || candidate === null || Array.isArray(candidate) || String(candidate).trim() === '') {
        return null;
    }
    const resolved = resolveSpringPlaceholders(String(candidate), merged, env);
    return parseStrictBoolean('typeser.mcp.enabled', resolved);
}

function readProjectManifestMcpSetting(projectRoot, manifest) {
    const configured = manifest.typeser?.mcp;
    if (configured !== undefined && configured !== null) {
        if (typeof configured !== 'boolean') throw new Error('Expected boolean typeser.mcp in package.json');
        return configured;
    }
    const planPath = path.join(projectRoot, '.local/create-typeser.json');
    if (existsSync(planPath)) {
        const plan = JSON.parse(readFileSync(planPath, 'utf8'));
        const withMcp = plan['with-mcp'];
        if (withMcp !== undefined && withMcp !== null) {
            if (typeof withMcp !== 'boolean') throw new Error('Expected boolean with-mcp in .local/create-typeser.json');
            return withMcp;
        }
    }
    return null;
}

function dirHasSpringConfig(dir) {
    if (!existsSync(dir)) return false;
    let entries;
    try { entries = readdirSync(dir, {withFileTypes: true}); } catch { return false; }
    for (const entry of entries) {
        if (entry.isFile() && /^application(?:-[^.]+)?\.(?:properties|ya?ml)$/i.test(entry.name)) return true;
    }
    return false;
}

function hasSpringConfigInputs(projectRoot, env) {
    if (dirHasSpringConfig(projectRoot)) return true;
    const configDir = path.join(projectRoot, 'config');
    if (dirHasSpringConfig(configDir)) return true;
    if (existsSync(configDir)) {
        try {
            for (const entry of readdirSync(configDir, {withFileTypes: true})) {
                if (entry.isDirectory() && dirHasSpringConfig(path.join(configDir, entry.name))) return true;
            }
        } catch { /* ignore unreadable config subdirs */ }
    }
    if (env) {
        for (const [name, v] of Object.entries(env)) {
            if (v === undefined || String(v).trim() === '') continue;
            const k = name.replaceAll('.', '_').toUpperCase();
            if (k === 'SPRING_CONFIG_IMPORT'
                || k === 'SPRING_CONFIG_LOCATION' || k === 'SPRING_CONFIG_ADDITIONAL_LOCATION'
                || k === 'SPRING_CONFIG_NAME'
                || k === 'SPRING_PROFILES_INCLUDE' || k.startsWith('SPRING_PROFILES_GROUP_')) {
                return true;
            }
        }
    }
    return false;
}

function jarSupportsMcpResolve(jarPath) {
    let st;
    try { st = statSync(jarPath); } catch { return false; }
    if (!st.isFile() || st.size < 22) return false;
    const cacheKey = `${jarPath}:${st.size}:${st.mtimeMs}`;
    if (jarCapabilityCache.has(cacheKey)) return jarCapabilityCache.get(cacheKey);
    let supported = false;
    let fd = -1;
    try {
        fd = openSync(jarPath, 'r');
        const head = Buffer.alloc(4);
        if (readSync(fd, head, 0, 4, 0) === 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) {
            const tailLen = Math.min(st.size, 65557);
            const tail = Buffer.alloc(tailLen);
            readSync(fd, tail, 0, tailLen, st.size - tailLen);
            let eocdPos = -1;
            for (let i = tailLen - 22; i >= 0; i--) {
                if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) {
                    eocdPos = i;
                    break;
                }
            }
            if (eocdPos >= 0) {
                const cdSize = tail.readUInt32LE(eocdPos + 12);
                const cdOffset = tail.readUInt32LE(eocdPos + 16);
                if (cdSize > 0 && cdSize < 32 * 1024 * 1024 && cdOffset + cdSize <= st.size) {
                    const cdBuf = Buffer.alloc(cdSize);
                    readSync(fd, cdBuf, 0, cdSize, cdOffset);
                    supported = cdBuf.includes(MCP_RESOLVE_MARKER);
                }
            }
        }
    } catch {
        supported = false;
    } finally {
        if (fd !== -1) closeSync(fd);
    }
    jarCapabilityCache.set(cacheKey, supported);
    return supported;
}

function findSpringMcpResolveJar(projectRoot) {
    const manifest = JSON.parse(readFileSync(path.join(PLATFORM_ROOT, 'package.json'), 'utf8'));
    const checkout = manifest.private === true;
    const directory = checkout ? path.join(PLATFORM_ROOT, 'dist') : path.join(projectRoot, 'node_modules/@typeser/java-host');
    if (!existsSync(path.join(directory, 'typeser-host.jar'))) return null;
    const jar = binaryHost(projectRoot, PLATFORM_ROOT, manifest.typeserHost, checkout);
    return jarSupportsMcpResolve(jar) ? jar : null;
}

function sourceLaunchArgs(projectRoot, modules, env) {
    const {typeserHost} = JSON.parse(readFileSync(path.join(PLATFORM_ROOT, 'package.json'), 'utf8'));
    const helper = fileURLToPath(new URL('./java-launch.mjs', import.meta.url));
    const result = spawnSync(process.execPath, [helper, projectRoot, PLATFORM_ROOT, typeserHost, ...modules], {
        cwd: projectRoot, env, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024,
    });
    const line = result.stdout?.split(/\r?\n/).findLast(line => line.startsWith(SOURCE_ARGS_PREFIX));
    const reply = line && JSON.parse(line.slice(SOURCE_ARGS_PREFIX.length));
    if (result.status === 0 && Array.isArray(reply?.args)) return reply.args;
    throw new Error('Cannot resolve MCP configuration with the source Java host: ' +
        (reply?.error || result.error?.message || 'classpath preparation exited with status ' + result.status));
}

function resolveMcpViaSpringHost(projectRoot, profiles, env, sourceHost, modules) {
    const javaHome = env?.JAVA_HOME || process.env.JAVA_HOME;
    const javaExe = javaHome
        ? path.join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java')
        : 'java';
    const childEnv = env === process.env ? {...process.env} : {};
    if (env !== process.env) {
        for (const baseKey of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'PATH', 'Path', 'JAVA_HOME']) {
            if (process.env[baseKey] !== undefined) childEnv[baseKey] = process.env[baseKey];
        }
        if (env) {
            for (const [k, v] of Object.entries(env)) {
                if (v !== undefined) childEnv[k] = String(v);
            }
        }
    }
    const args = [
        '-Dorg.springframework.boot.logging.LoggingSystem=none',
        '-Dtypeser.mcp.resolve=true',
        '-Dtypeser.project-root=' + projectRoot,
        '-Dtypeser.platform-root=' + PLATFORM_ROOT,
    ];
    if (profiles.length > 0) {
        args.push('-Dspring.profiles.active=' + profiles.join(','));
    }
    const jar = sourceHost ? null : findSpringMcpResolveJar(projectRoot);
    if (!sourceHost && !jar) return null;
    args.push(...(sourceHost
        ? sourceLaunchArgs(projectRoot, modules, childEnv)
        : binaryHostArgs(jar, modules)));
    const res = spawnSync(javaExe, args, {
        cwd: projectRoot,
        env: childEnv,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 30000,
    });
    if (res.error) throw new Error('Cannot start the Spring MCP resolver: ' + res.error.message);
    const lines = String(res.stdout ?? '').split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i].trim();
        if (!line.startsWith(MCP_RESOLVE_PREFIX)) continue;
        const parsed = JSON.parse(line.slice(MCP_RESOLVE_PREFIX.length));
        if (res.status === 0 && parsed.ok === true && typeof parsed.mcpEnabled === 'boolean') return parsed.mcpEnabled;
        throw new Error(parsed.error || 'Failed to resolve typeser.mcp.enabled via Spring');
    }
    throw new Error('The Spring MCP resolver exited without a result (status ' + (res.signal || res.status) + ')');
}

export function isProjectMcpEnabled(projectRoot, env = process.env, {profile} = {}) {
    const flagName = process.platform === 'win32'
        ? Object.keys(env ?? {}).find(name => name.toUpperCase() === 'TYPESER_MCP_ENABLED')
        : 'TYPESER_MCP_ENABLED';
    const explicit = flagName && env?.[flagName];
    const hasExplicit = String(explicit ?? '').trim() !== '';
    const springOverride = Object.entries(env ?? {}).some(([name, value]) => {
        if (!String(value ?? '').trim()) return false;
        const key = name.replaceAll('.', '_').toUpperCase();
        if (key === 'SPRING_APPLICATION_JSON' || (key === 'TYPESER_MCP_ENABLED' && name !== flagName)) return true;
        if (!['JAVA_TOOL_OPTIONS', 'JDK_JAVA_OPTIONS', '_JAVA_OPTIONS'].includes(key)) return false;
        const options = String(value).replace(/['"]/g, '').split(/\s+/);
        return options.some(option => {
            // Agents, launcher argument files and classpath overrides can install property sources.
            if (/^(?:@|-javaagent:|-agent(?:lib|path):|-XX:VMOptionsFile=|-Xbootclasspath|--(?:class|module)-path\b|-classpath\b|-cp\b|-Djava\.class\.path\b)/.test(option)) return true;
            if (/^-D(?:spring[._]application[._]json|typeser[._]mcp[._]enabled)(?:=|$)/i.test(option)) return true;
            // Config Data is below the explicit environment flag in Spring's property sources.
            return !hasExplicit && /^-D(?:spring[._]|typeser[._]|loader[._])/i.test(option);
        });
    });
    if (!springOverride && hasExplicit) {
        return parseStrictBoolean('TYPESER_MCP_ENABLED', explicit);
    }
    const file = path.join(projectRoot, 'package.json');
    const manifest = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    const profiles = String(profile || env?.SPRING_PROFILES_ACTIVE || '').split(',').map(p => p.trim()).filter(Boolean);
    let modules = [];
    if (Object.values(manifest.typeser?.javaModules ?? {}).some(group => !Array.isArray(group) || group.length)) {
        const registryFile = path.join(projectRoot, 'typeser-apps.json');
        if (!existsSync(registryFile)) throw new Error('Registered Java modules require typeser-apps.json in the application root');
        const registry = JSON.parse(readFileSync(registryFile, 'utf8'));
        if (!profiles.length) profiles.push('dev');
        const matches = Object.entries(registry.environments).filter(([, entry]) =>
            profiles.includes(entry.authoringProfile) || profiles.includes(entry.runtimeProfile));
        if (matches.length !== 1) throw new Error('Expected one registered Spring environment for Java modules: ' + profiles.join(','));
        modules = javaModules(projectRoot, manifest, matches[0][0]);
    }
    // Maven determines a source host's resources. A binary host can load configuration
    // from any registered module as well. Both use the same classpath as the host.
    const sourceHost = manifest.typeser?.javaHost === 'source';
    const classpathConfig = sourceHost || modules.length > 0;
    if (!springOverride && !classpathConfig && !hasSpringConfigInputs(projectRoot, env)) {
        return readProjectManifestMcpSetting(projectRoot, manifest) ?? true;
    }
    // Resolve Spring Config Data with the same host as the application.
    const effective = resolveMcpViaSpringHost(realpathSync.native(projectRoot), profiles, env, sourceHost, modules);
    if (effective !== null) return effective;
    if (springOverride || classpathConfig || Object.keys(env ?? {}).some(key =>
        key.replaceAll('.', '_').toUpperCase() === 'SPRING_CONFIG_NAME' && String(env[key] ?? '').trim())) {
        throw new Error('Resolving this MCP configuration requires the matching TypeSer Java host with Spring Config Data support');
    }
    const projectSetting = readProjectManifestMcpSetting(projectRoot, manifest);
    const springSetting = readSpringMcpSetting(projectRoot, profiles, env);
    if (springSetting !== null) {
        if (projectSetting !== null && projectSetting !== springSetting) {
            throw new Error(
                `Conflicting MCP setting: Spring property typeser.mcp.enabled=${springSetting} differs from project manifest typeser.mcp=${projectSetting}. `
                + 'Set TYPESER_MCP_ENABLED for both host and build, or align package.json and Spring configuration.',
            );
        }
        return springSetting;
    }
    return projectSetting ?? true;
}

export function isMcpApplication(appKey, app, platformRoot) {
    if (typeof app?.mcp === 'boolean') return app.mcp;
    if (!app || !appKey || !platformRoot) return false;
    const defaultsPath = path.join(platformRoot, 'common-resources/typeser-demo-apps.json');
    if (!existsSync(defaultsPath)) return false;
    const defaults = JSON.parse(readFileSync(defaultsPath, 'utf8'));
    const bundled = defaults.applications?.[appKey];
    return Boolean(
        bundled?.mcp === true
        && bundled.schema === app.schema
        && bundled.siteId === app.siteId
        && bundled.requestMode === app.requestMode,
    );
}

export function mcpDisabledHtml() {
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>MCP disabled</title></head>' +
        '<body><main><p role="alert">' + MCP_DISABLED_MESSAGE + '</p></main></body></html>\n';
}
