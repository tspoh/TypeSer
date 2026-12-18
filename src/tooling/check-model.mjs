import {realpathSync} from 'node:fs';
import path from 'node:path';
import {configurationTarget} from './configuration-target.mjs';
import {readConfigurationPackageRegistry} from './configuration-packages.ts';
import {planModelSources} from './model-sources.mjs';

function parseTarget(args, packaged) {
    let solution;
    if (!packaged && args[0] === '--solution') {
        solution = args[1];
        if (!/^[a-z0-9][a-z0-9_-]*$/.test(solution ?? '')) return;
        args = args.slice(2);
    }
    const [action, environment, schema, ...flags] = args;
    if (action !== 'check-model' || !/^[a-z][a-z0-9_.-]*$/.test(environment ?? '') ||
        !/^[a-z][a-z0-9_]{0,62}$/.test(schema ?? '') ||
        flags.length > 1 || flags.length && flags[0] !== '--json') return;
    return {environment, schema, solution};
}

function selectedSources(root, {environment, schema, solution}, packaged) {
    if (!packaged && !solution && process.env.TYPESER_APPS_FILE) {
        // AppCatalog checks physical containment. Only the project-level .local directory
        // can hold an explicit registry under a hidden path (for example, a test fixture).
        const file = path.resolve(root, process.env.TYPESER_APPS_FILE);
        const parts = path.relative(root, file).toLowerCase().split(path.sep);
        if (parts.some((part, index) => part === 'secrets' || part === 'node_modules' ||
                (part.startsWith('.') && !(index === 0 && part === '.local')))) throw new Error('Invalid registry path');
    }
    const {sourcePath, bundledDemo} = configurationTarget(root, environment, schema, solution, packaged);
    if (packaged && sourcePath.startsWith('node_modules/')) {
        if (!bundledDemo && readConfigurationPackageRegistry(root, sourcePath).schema !== schema)
            throw new Error('Installed schema mismatch');
    } else if (!(packaged && sourcePath === '.') && !/^solutions(?:\.demo)?\/[a-z0-9][a-z0-9_-]*$/.test(sourcePath) &&
        !/^src(?:\/[a-zA-Z0-9_-]+)+$/.test(sourcePath)) throw new Error('Invalid configuration root');
    return sourcePath;
}

function analyze(root, args, packaged) {
    const result = {format: 1, operation: 'check-model', environment: null, schema: null, sourcePath: null,
        status: 'failed', checks: ['metadata-identities', 'managed-imports'], diagnostics: []};
    const target = parseTarget(args, packaged);
    if (!target) {
        result.diagnostics.push({code: 'ARGUMENTS', message: 'Invalid model check arguments.',
            next: 'Use typeser check-model <environment> <registered schema> [--json].'});
        return result;
    }
    result.environment = target.environment;
    result.schema = target.schema;
    try {
        root = realpathSync(root);
        result.sourcePath = selectedSources(root, target, packaged);
    } catch {
        result.diagnostics.push({code: 'TARGET', message: 'Cannot resolve the registered configuration. Analysis did not run.',
            next: 'Check the project root, registry, environment, schema and installed configuration packages.'});
        return result;
    }
    result.readOnly = result.sourcePath.startsWith('node_modules/');
    const upstream = 'Correct the source project of the installed package and update the dependency.';
    try {
        const {sources, drafts, imports} = planModelSources(root, result.sourcePath);
        result.files = sources.size;
        const cli = packaged ? 'npm exec -- typeser' : 'node scripts/typeser.mjs' + (target.solution ? ' --solution ' + target.solution : '');
        const save = [cli, 'save-to-ts', target.environment, target.schema].join(' ');
        const next = result.readOnly ? upstream :
            'Review the changes. With the authoring host running, complete the sources using ' + save + ' and check again.';
        for (const position of drafts) result.diagnostics.push({code: 'DRAFT_CODE', ...position, value: 0,
            message: position.entity + ' has a draft code$ of 0.', next});
        for (const file of imports) result.diagnostics.push({code: 'MANAGED_IMPORTS', file,
            message: 'Managed imports need normalization.', next});
        result.status = result.diagnostics.length ? 'needs_completion' : 'ok';
    } catch (error) {
        const issue = error.diagnostic$;
        if (!issue || issue.code === 'SOURCE_PATH') {
            result.diagnostics.push(issue ? {...issue, next: 'Check physical paths within the selected source tree.'} :
                {code: 'ANALYSIS_FAILED', message: 'Source analysis did not finish.', next: 'Check local file access and the TypeSer installation.'});
            return result;
        }
        result.status = 'invalid';
        const messages = {
            DUPLICATE_CODE: error.message,
            INVALID_CODE: error.message,
            IDENTITY_RANGE_EXHAUSTED: 'Metadata identity range exhausted.',
            INVALID_DECLARATION: 'Invalid metadata declaration or managed import. Check literal code$ values and source blocks.',
            SYNTAX_ERROR: 'Invalid TypeScript syntax.',
        };
        result.diagnostics.push({...issue, message: issue.message ?? messages[issue.code],
            next: result.readOnly ? upstream : issue.next ?? (issue.code === 'MISSING_SOURCE' ? 'Restore the required file or correct its import.' :
                issue.code === 'SYNTAX_ERROR' ? 'Fix the syntax at the reported location and check again.' :
                'Correct the source declaration. Preserve existing IDs and use code$ 0 only for new drafts.')});
    }
    return result;
}

export function runCheckModel(root, args, packaged = false) {
    const result = analyze(root, args, packaged);
    if (result.status !== 'ok') process.exitCode = 1;
    if (args.includes('--json')) {
        console.log(JSON.stringify(result));
        return;
    }
    const where = item => item.file ? item.file + (item.line ? ':' + item.line : '') : '';
    console.log(['check-model', result.environment, result.schema, result.status].filter(Boolean).join(' ') +
        ' (' + result.checks.join(', ') + ')');
    for (const item of result.diagnostics) {
        console.log([item.code, where(item), item.message, item.target, item.related && where(item.related)].filter(Boolean).join(' '));
        console.log(item.next);
    }
}

// The packaged entry is bundled separately so it has no dependency on Vite or the authoring runtime.
if (import.meta.main) runCheckModel(process.cwd(), process.argv.slice(2), true);
