import {parse} from "@babel/parser";


/** The application source projection contains no authored Dynamic View SQL. */
export function projectClientSql$(source$) {
    if (!source$.includes("query_text$")) return source$;
    const ast$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]});
    const edits$ = [];
    const visit$ = (value$) => {
        if (!value$ || typeof value$ !== "object") return;
        if (Array.isArray(value$)) {value$.forEach(visit$); return;}
        const node$ = value$;
        if (node$.type === "ObjectProperty" && !node$.computed &&
            (node$.key.type === "Identifier" ? node$.key.name : node$.key.type === "StringLiteral" ? node$.key.value : null) === "query_text$" &&
            (node$.value.type === "StringLiteral" || node$.value.type === "TemplateLiteral")) {
            edits$.push({start$: node$.value.start, end$: node$.value.end});
            return;
        }
        for (const child$ of Object.values(value$)) visit$(child$);
    };
    visit$(ast$.program);
    for (const edit$ of edits$.sort((a$, b$) => b$.start$ - a$.start$))
        source$ = source$.slice(0, edit$.start$) + '""' + source$.slice(edit$.end$);
    return source$;
}

export function configurationSqlBoundary(configurator = false) {
    return {
        name: 'configuration-sql-boundary',
        enforce: 'pre',
        load(id) {
            // Only the declared configurator entry compiles SQL for Save to PG.
            // Runtime development entries can share metadata sources, but never SQL payloads.
            if (!configurator && /\.sql(?:[?#]|$)/i.test(id)) return 'export default "";'
        },
        transform(source, id) {
            if (configurator || !/\.[cm]?[jt]sx?(?:[?#]|$)/i.test(id)) return
            const projected = projectClientSql$(source)
            if (projected === source) return
            return {code: projected, map: {version: 3, sources: [id], sourcesContent: [projected], names: [], mappings: ''}}
        },
        configureServer(server) {
            if (configurator) return
            server.middlewares.use((req, res, next) => {
                let pathname
                try { pathname = decodeURIComponent((req.url ?? '').split(/[?#]/, 1)[0]) }
                catch { res.statusCode = 400; return res.end('Bad Request') }
                if (!/\.sql(?:[?#]|$)/i.test(pathname)) return next()
                res.setHeader('Content-Type', 'application/javascript')
                res.end('export default "";')
            })
        },
    };
}
