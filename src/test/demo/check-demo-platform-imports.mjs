import assert from 'node:assert/strict';
import {parse} from '@babel/parser';
import {readdirSync, readFileSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const DEMO_DIR = 'solutions.demo/demo_typeser';
const SCANNED_DIRS = ['forms', 'shared-ui'];
const POLICY_PATH = fileURLToPath(new URL('./demo-platform-imports.json', import.meta.url));

function assertInside(absPath, rootDir) {
    const real = realpathSync(absPath);
    const rel = path.relative(rootDir, real);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new Error(`Resolved path escapes repository root: ${absPath}`);
    }
    return real;
}

function collectDemoSources(root) {
    const baseDir = assertInside(path.join(root, DEMO_DIR), root);
    const filesMap = new Map();

    function walk(relDir) {
        const absDir = assertInside(path.join(baseDir, relDir), baseDir);
        for (const entry of readdirSync(absDir, {withFileTypes: true})) {
            if (entry.isSymbolicLink()) {
                throw new Error(`Symbolic link is not allowed in demo sources: ${DEMO_DIR}/${relDir}/${entry.name}`);
            }
            const relPath = `${relDir}/${entry.name}`;
            if (entry.isDirectory()) {
                walk(relPath);
            } else if (entry.isFile() && /\.tsx?$/.test(entry.name)) {
                const absFile = assertInside(path.join(baseDir, relPath), baseDir);
                filesMap.set(relPath, readFileSync(absFile, 'utf8'));
            }
        }
    }

    for (const dir of SCANNED_DIRS) {
        walk(dir);
    }
    return new Map([...filesMap.entries()].sort((a, b) => a[0].localeCompare(b[0])));
}

function collectStaticPlatformDependencies(file, sourceText) {
    const ast = parse(sourceText, {
        sourceType: 'module',
        plugins: ['typescript', 'jsx', 'decorators-legacy'],
        sourceFilename: `${DEMO_DIR}/${file}`,
    });
    const deps = [];

    function add(node, kind, source = node.source) {
        if (source?.type === 'StringLiteral' && source.value.startsWith('src/platform/')) {
            deps.push({line: node.loc.start.line, kind, module: source.value});
        }
    }

    // A type-level import can occur anywhere in a declaration, including another import's type arguments.
    function visitImportTypes(node) {
        if (!node?.type) return;
        if (node.type === 'TSImportType') add(node, 'import-type');
        for (const child of Object.values(node)) {
            if (Array.isArray(child)) child.forEach(visitImportTypes);
            else if (child?.type) visitImportTypes(child);
        }
    }

    for (const node of ast.program.body) {
        if (node.type === 'ImportDeclaration') {
            add(node, node.specifiers.length > 0 ? 'import' : 'side-effect');
        } else if (node.type === 'ExportNamedDeclaration') {
            add(node, 'export-named');
        } else if (node.type === 'ExportAllDeclaration') {
            add(node, 'export-all');
        } else if (
            node.type === 'TSImportEqualsDeclaration' &&
            node.moduleReference?.type === 'TSExternalModuleReference'
        ) {
            add(node, 'import-equals', node.moduleReference.expression);
        }
        visitImportTypes(node);
    }
    return deps;
}

export function validateDemoPlatformImports(filesMap, policy) {
    const migrated = policy?.migratedModules ?? {};
    const allowed = policy?.allowedInternal ?? {};

    for (const [file, kinds] of Object.entries(allowed)) {
        for (const [kind, modules] of Object.entries(kinds ?? {})) {
            for (const mod of Object.keys(modules ?? {})) {
                if (Object.prototype.hasOwnProperty.call(migrated, mod)) {
                    throw new Error(`Policy lists migrated module "${mod}" under allowedInternal["${file}"]["${kind}"]`);
                }
            }
        }
    }

    const violations = [];
    const counts = {import: 0, 'side-effect': 0, 'export-named': 0, 'export-all': 0, 'import-equals': 0, 'import-type': 0};

    for (const [file, text] of filesMap) {
        const deps = collectStaticPlatformDependencies(file, text);
        const seen = new Map();
        const filePolicy = allowed[file];

        for (const dep of deps) {
            counts[dep.kind] = (counts[dep.kind] ?? 0) + 1;

            if (Object.prototype.hasOwnProperty.call(migrated, dep.module)) {
                violations.push(
                    `${DEMO_DIR}/${file}:${dep.line}: migrated platform module "${dep.module}" must use public export "${migrated[dep.module]}"`,
                );
                continue;
            }

            const key = `${dep.kind}\0${dep.module}`;
            const count = (seen.get(key) ?? 0) + 1;
            seen.set(key, count);

            const maxAllowed = filePolicy?.[dep.kind]?.[dep.module] ?? 0;
            if (maxAllowed === 0) {
                violations.push(
                    `${DEMO_DIR}/${file}:${dep.line}: disallowed internal platform ${dep.kind} "${dep.module}"`,
                );
            } else if (count > maxAllowed) {
                violations.push(
                    `${DEMO_DIR}/${file}:${dep.line}: internal platform ${dep.kind} "${dep.module}" appears ${count} times (allowed ${maxAllowed})`,
                );
            }
        }
    }

    if (violations.length > 0) {
        throw new Error(`Demo platform import check failed:\n${violations.join('\n')}`);
    }

    return {
        filesChecked: filesMap.size,
        counts,
    };
}

export function verifyDemoPlatformImportGuardSelfTests() {
    const file = 'shared-ui/example.ts';
    const newFile = 'forms/example.tsx';
    const allowed = 'src/platform/example/allowed';
    const other = 'src/platform/example/other';
    const migrated = 'src/platform/ui/model/ui-items';
    const policy = {
        migratedModules: {[migrated]: 'typeser/ui-items'},
        allowedInternal: {[file]: {import: {[allowed]: 1}}},
    };

    function validate(name, text) {
        return validateDemoPlatformImports(new Map([[name, text]]), policy);
    }

    const allowedImport = `import {value} from "${allowed}";`;
    const migration = `migrated platform module "${migrated}" must use public export "typeser/ui-items"`;
    const negativeCases = [
        [file, 1, `import {sys_ui_f_button} from "${migrated}";`, migration],
        [file, 1, `import {value} from "${other}";`, `disallowed internal platform import "${other}"`],
        [file, 2, `${allowedImport}\nimport {value as second} from "${allowed}";`,
            `internal platform import "${allowed}" appears 2 times (allowed 1)`],
        [newFile, 1, allowedImport, `disallowed internal platform import "${allowed}"`],
        [file, 1, `export type Example = import("${migrated}").sys_ui_f_button;`, migration],
        [file, 1, `export type Example2 = typeof import("${migrated}").sys_ui_f_button;`, migration],
        [file, 2, `export type Composite = {\n    buttons: Array<typeof import("${migrated}").sys_ui_f_button>;\n};`, migration],
        [file, 2, `export type Nested = {\n    field: import("${other}").Field;\n};`,
            `disallowed internal platform import-type "${other}"`],
        [file, 1, `export type Value = typeof import("${allowed}").value;`,
            `disallowed internal platform import-type "${allowed}"`],
    ];
    for (const [name, line, text, reason] of negativeCases) {
        assert.throws(
            () => validate(name, text),
            {message: `Demo platform import check failed:\n${DEMO_DIR}/${name}:${line}: ${reason}`},
            text,
        );
    }

    const positiveCases = [
        [file, `${allowedImport}\nexport const ok = 1;`, 1],
        [file, 'export const ok = 1;', 0],
        [newFile, 'import {sys_ui_f_button} from "typeser/ui-items";', 0],
        [newFile, `// ${allowedImport}\n/* type Button = import("${migrated}").sys_ui_f_button; */`, 0],
        [newFile, 'export type Example = import("typeser/ui-items").sys_ui_f_button;', 0],
        [newFile, 'export type Example2 = typeof import("typeser/ui-items").sys_ui_f_button;', 0],
        [newFile, `const text = 'typeof import("${migrated}").sys_ui_f_button';`, 0],
    ];
    for (const [name, text, expectedImports] of positiveCases) {
        assert.equal(validate(name, text).counts.import, expectedImports, text);
    }
    return {negativeCases: negativeCases.length, positiveCases: positiveCases.length};
}

export async function checkDemoPlatformImports(root = realpathSync(process.cwd())) {
    const policy = JSON.parse(readFileSync(POLICY_PATH, 'utf8'));
    const filesMap = collectDemoSources(root);
    const summary = validateDemoPlatformImports(filesMap, policy);
    const selfTests = verifyDemoPlatformImportGuardSelfTests();
    return {...summary, selfTests};
}

const isEntrypoint = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isEntrypoint) {
    const result = await checkDemoPlatformImports();
    console.log(JSON.stringify({status: 'PASS', ...result}));
}
