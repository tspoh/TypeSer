import path from "node:path"
import {createHash} from "node:crypto"
import {parse} from "@babel/parser"
import {originalPositionFor, TraceMap} from "@jridgewell/trace-mapping"
import type {SourceMapInput} from "@jridgewell/trace-mapping"
import type {Plugin} from "vite"

const supportedExtension = /\.(?:[cm]?[jt]sx?)$/

type DevClassSourceOptions = {
    sourceRoot: string
    ideaProject: string
    platformRoot?: string
}

export function devClassSourcePlugin({sourceRoot, ideaProject, platformRoot}: DevClassSourceOptions) {
    const normalizedRoot = path.resolve(sourceRoot)
    const platformSources = platformRoot && path.resolve(platformRoot, "src/platform") + path.sep
    const cssLocations$ = new Map<string, {name: string, path: string}>()
    const generateScopedName = (name: string, filename: string, css: string) => {
        const moduleName$ = path.basename(filename, path.extname(filename)).replaceAll(/[^A-Za-z0-9_-]/g, "-")
        const scopedName$ = `${name}-${moduleName$}-${createHash("sha256").update(filename).update(css).digest("base64url").slice(0, 3)}`
        const relativePath$ = path.relative(normalizedRoot, filename)
        if (!relativePath$.startsWith("..") && !path.isAbsolute(relativePath$) && !cssLocations$.has(scopedName$)) {
            const escapedName$ = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
            const position$ = css.search(new RegExp(`\\.${escapedName$}(?![A-Za-z0-9_-])`))
            const line$ = position$ < 0 ? 1 : css.slice(0, position$).split("\n").length
            cssLocations$.set(scopedName$, {
                name,
                path: `project=${ideaProject}&path=${relativePath$.replaceAll(path.sep, "/")}:${line$}`,
            })
        }
        return scopedName$
    }

    const plugin: Plugin = {
        name: "dev-class-source",
        enforce: "pre",
        configureServer(server) {
            server.middlewares.use("/api/dev/css-locations", (request, response) => {
                const parameters$ = new URL(request.url ?? "", "http://localhost").searchParams
                const classes$ = parameters$.get("classes")?.split(/\s+/).filter(Boolean) ?? []
                response.setHeader("Content-Type", "application/json")
                response.end(JSON.stringify({locations$: classes$.map(className$ => cssLocations$.get(className$)).filter(Boolean)}))
            })
            server.middlewares.use("/__dev/source-location", async (request, response, next) => {
                try {
                    const parameters = new URL(request.url ?? "", "http://localhost").searchParams
                    const moduleUrl = parameters.get("module")
                    const line = Number(parameters.get("line"))
                    const column = Number(parameters.get("column"))
                    if (!moduleUrl || !Number.isInteger(line) || !Number.isInteger(column)) return next()
                    const transformed = await server.transformRequest(moduleUrl)
                    if (!transformed?.map) return next()
                    const original = originalPositionFor(new TraceMap(transformed.map as unknown as SourceMapInput), {
                        line,
                        column: column - 1,
                    })
                    if (!original.source || original.line == null) return next()
                    const modulePath = decodeURIComponent(moduleUrl.split("?", 1)[0].replace(/^\/@fs\//, ""))
                    const sourcePath = original.source.startsWith("/") && !path.isAbsolute(original.source)
                        ? path.resolve(normalizedRoot, `.${original.source}`)
                        : path.isAbsolute(original.source)
                            ? original.source
                            : path.resolve(path.dirname(modulePath), original.source)
                    const relativePath = path.relative(normalizedRoot, sourcePath)
                    if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) return next()
                    response.setHeader("Content-Type", "application/json")
                    response.end(JSON.stringify({
                        location$: `project=${ideaProject}&path=${relativePath.replaceAll(path.sep, "/")}:${original.line}`,
                    }))
                } catch (error) {
                    next(error)
                }
            })
        },
        transform(code, rawId) {
            const id = rawId.split("?", 1)[0]
            if (!supportedExtension.test(id) || id.endsWith(".d.ts")) return
            const absoluteId = path.resolve(id)
            const platformFile = platformSources && absoluteId.startsWith(platformSources)
            if (!platformFile && id.includes("node_modules")) return
            const relativeId = platformFile ? path.join("src/platform", path.relative(platformSources!, absoluteId)) : path.relative(normalizedRoot, absoluteId)
            if (relativeId.startsWith("..") || path.isAbsolute(relativeId)) return

            const sourceFile = parse(code, {
                sourceType: "module",
                plugins: absoluteId.endsWith("x") ? ["typescript", "jsx"] : ["typescript"],
            })
            const insertions: {position: number, text: string}[] = []
            const sourcePath = `project=${ideaProject}&path=${relativeId.replaceAll(path.sep, "/")}`
            const inlineMaterializedAliases = new Set<string>()
            const materializedItems = new Set<string>(["Form$"])
            for (const statement of sourceFile.program.body) {
                if (statement.type !== "ImportDeclaration" ||
                    !statement.source.value.endsWith("/3-types/d-ui-items")) continue
                for (const specifier of statement.specifiers) {
                    if (specifier.type === "ImportSpecifier" && specifier.imported.type === "Identifier" &&
                        specifier.imported.name.startsWith("Form")) inlineMaterializedAliases.add(specifier.local.name)
                }
            }

            const isCreateMaterializedItemsCall = (node: unknown) => {
                if (!node || typeof node !== "object" || !("type" in node) || node.type !== "CallExpression" ||
                    !("callee" in node) || !node.callee || typeof node.callee !== "object" || !("type" in node.callee)) return false
                if (node.callee.type === "Identifier") return "name" in node.callee && node.callee.name === "createMaterializedItems_$"
                return node.callee.type === "MemberExpression" && "property" in node.callee && !!node.callee.property &&
                    typeof node.callee.property === "object" && "type" in node.callee.property &&
                    node.callee.property.type === "Identifier" && "name" in node.callee.property &&
                    node.callee.property.name === "createMaterializedItems_$"
            }
            const collectMaterializedItems = (node: unknown): void => {
                if (!node || typeof node !== "object") return
                if ("type" in node && node.type === "VariableDeclarator" && "id" in node && "init" in node) {
                    const directCall = isCreateMaterializedItemsCall(node.init)
                    const indexedCall = !!node.init && typeof node.init === "object" && "type" in node.init &&
                        node.init.type === "MemberExpression" && "object" in node.init && isCreateMaterializedItemsCall(node.init.object)
                    if (directCall && node.id && typeof node.id === "object" && "type" in node.id && node.id.type === "ObjectPattern" &&
                        "properties" in node.id && Array.isArray(node.id.properties)) {
                        for (const property of node.id.properties) {
                            if (property.type !== "ObjectProperty") continue
                            const value = property.value.type === "AssignmentPattern" ? property.value.left : property.value
                            if (value.type === "Identifier") materializedItems.add(value.name)
                        }
                    } else if (indexedCall && node.id && typeof node.id === "object" && "type" in node.id &&
                        node.id.type === "Identifier" && "name" in node.id) {
                        materializedItems.add(node.id.name as string)
                    }
                }
                for (const value of Object.values(node)) {
                    if (Array.isArray(value)) {
                        for (const child of value) collectMaterializedItems(child)
                    } else if (value && typeof value === "object") {
                        collectMaterializedItems(value)
                    }
                }
            }
            collectMaterializedItems(sourceFile.program)

            const addClass = (node: unknown) => {
                if (!node || typeof node !== "object" || !("type" in node) || node.type !== "ClassDeclaration") return
                if (!("id" in node) || !node.id || typeof node.id !== "object" || !("name" in node.id) || typeof node.id.name !== "string") return
                if (!("end" in node) || typeof node.end !== "number") return
                if (!("loc" in node) || !node.loc || typeof node.loc !== "object" || !("start" in node.loc)) return
                const start = node.loc.start
                if (!start || typeof start !== "object" || !("line" in start) || typeof start.line !== "number") return
                insertions.push({
                    position: node.end,
                    text: ` Object.defineProperty(${node.id.name}, "src_path_$", {value: ${JSON.stringify(`${sourcePath}:${start.line}`)}, writable: true, configurable: true, enumerable: true});`,
                })
            }
            for (const statement of sourceFile.program.body) {
                if (statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration") {
                    if (statement.declaration) addClass(statement.declaration)
                } else {
                    addClass(statement)
                }
            }

            const addMaterializedSource = (node: unknown): void => {
                if (!node || typeof node !== "object") return
                if ("type" in node && node.type === "JSXOpeningElement" &&
                    "name" in node && node.name && typeof node.name === "object" &&
                    "type" in node.name && node.name.type === "JSXIdentifier" &&
                    "name" in node.name && typeof node.name.name === "string" &&
                    (materializedItems.has(node.name.name) || inlineMaterializedAliases.has(node.name.name)) &&
                    "end" in node && typeof node.end === "number" &&
                    "selfClosing" in node && typeof node.selfClosing === "boolean" &&
                    "loc" in node && node.loc && typeof node.loc === "object" && "start" in node.loc &&
                    node.loc.start && typeof node.loc.start === "object" && "line" in node.loc.start &&
                    typeof node.loc.start.line === "number") {
                    insertions.push({
                        position: node.end - (node.selfClosing ? 2 : 1),
                        text: ` data-dev-jsx-module-location=${JSON.stringify(`${sourcePath}:${node.loc.start.line}`)}`,
                    })
                }
                for (const value of Object.values(node)) {
                    if (Array.isArray(value)) {
                        for (const child of value) addMaterializedSource(child)
                    } else if (value && typeof value === "object") {
                        addMaterializedSource(value)
                    }
                }
            }
            addMaterializedSource(sourceFile.program)
            if (!insertions.length) return

            // Slice the original once. Repeated splicing copies large generated
            // metadata modules for every class and JSX source location.
            const parts: string[] = []
            let end = code.length
            for (const {position, text} of insertions.sort((a, b) => b.position - a.position)) {
                parts.push(code.slice(position, end), text)
                end = position
            }
            parts.push(code.slice(0, end))
            return {code: parts.reverse().join(""), map: null}
        },
    }
    return {plugin, generateScopedName}
}
