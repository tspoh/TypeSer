import {parse, parseExpression} from "@babel/parser"

// AST shapes are confined to the source tool; no runtime metadata is reconstructed here.
type Node$ = {type: string, start: number, end: number, [key: string]: any}
type Edit$ = {start: number, end: number, text: string}

function ast$(source$: string, tokens$ = false): Node$ {
    const parsed$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"], errorRecovery: true, tokens: tokens$})
    const errors$ = parsed$.errors?.filter(error$ => error$.reasonCode !== "VarRedeclaration")
    if (errors$?.length) throw errors$[0]
    return parsed$ as unknown as Node$
}

/** Strict final syntax check; duplicate imports are tolerated only while reconciling a draft. */
export function validateSourceSyntax$(source$: string) {
    parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]})
}

/** Only parser-recognized comments delimit managed source, never strings, regexps or JSX text. */
function sourceBlocks$(source$: string, comments$: readonly Node$[] = ast$(source$).comments) {
    const result$: {start: number, end: number, contentStart$: number, contentEnd$: number}[] = []
    let opening$: Node$ | undefined
    for (const comment$ of comments$) {
        if (comment$.type !== "CommentBlock") continue
        if (comment$.value === "<<MD") {
            if (opening$) throw new Error("Nested TypeScript MD block markers")
            opening$ = comment$
        } else if (comment$.value === "MD>>") {
            if (!opening$) throw new Error("Unmatched TypeScript MD block end")
            result$.push({start: opening$.start, end: comment$.end, contentStart$: opening$.end, contentEnd$: comment$.start})
            opening$ = undefined
        }
    }
    if (opening$) throw new Error("Unmatched TypeScript MD block start")
    return result$
}

export function sourceMdBlockContents$(source$: string, expectedCount$?: number) {
    const blocks$ = sourceBlocks$(source$)
    if (expectedCount$ !== undefined && blocks$.length !== expectedCount$) {
        throw new Error(`Source must contain exactly ${expectedCount$} MD blocks, got ${blocks$.length}`)
    }
    return blocks$.map(block$ => {
        let content$ = source$.slice(block$.contentStart$, block$.contentEnd$)
        if (content$.startsWith("\r\n")) content$ = content$.slice(2)
        else if (content$.startsWith("\n")) content$ = content$.slice(1)
        if (content$.endsWith("\r\n")) content$ = content$.slice(0, -2)
        else if (content$.endsWith("\n")) content$ = content$.slice(0, -1)
        return content$
    })
}

export function sourceOutsideMdBlocks$(source$: string) {
    return apply$(source$, sourceBlocks$(source$).map(block$ => ({start: block$.start, end: block$.end, text: ""})))
}

function formMetadataBlock$(source$: string, file$: string, syntax$: Node$) {
    const blocks$ = sourceBlocks$(source$, syntax$.comments)
    if (blocks$.length !== 1) throw new Error(`${file$}: expected exactly one form metadata block, got ${blocks$.length}`)
    const [block$] = blocks$
    const statements$ = syntax$.program.body as Node$[]
    if (statements$.some(node$ => node$.type === "ImportDeclaration" && node$.end > block$.start)) {
        throw new Error(`${file$}: put all form imports before the metadata block`)
    }
    const body$ = statements$.filter(node$ => node$.start < block$.end && node$.end > block$.start)
    if (body$.some(node$ => node$.start < block$.contentStart$ || node$.end > block$.contentEnd$) ||
        !body$.some(node$ => (node$.type === "ExportNamedDeclaration" ? node$.declaration : node$)?.type === "ClassDeclaration")) {
        throw new Error(`${file$}: the metadata block must enclose the form class`)
    }
    return block$
}

export function formMetadataSource$(source$: string, file$: string) {
    const block$ = formMetadataBlock$(source$, file$, ast$(source$))
    return source$.slice(block$.contentStart$, block$.contentEnd$).replace(/^\r?\n|\r?\n$/g, "")
}

export type SourceReferenceAnalysis$ = {
    readonly values$: ReadonlySet<string>
    readonly types$: ReadonlySet<string>
    readonly topLevelValues$: ReadonlyMap<string, "local" | "exported" | "imported">
}

function analyzeSourceReferences$(roots$: readonly {readonly syntax$: Node$, readonly omitted$?: ReturnType<typeof sourceBlocks$>}[]) {
    type Scope$ = {parent$?: Scope$, varScope$: boolean, values$: Set<string>, types$: Set<string>}
    const scope$ = (parent$?: Scope$, varScope$ = false): Scope$ => ({parent$, varScope$, values$: new Set(), types$: new Set()})
    const bindings$ = new WeakSet<Node$>()
    const references$: {name$: string, scope$: Scope$, lookup$: "value" | "type" | "any", erased$: boolean}[] = []
    const topLevelValues$ = new Map<string, "local" | "exported" | "imported">()
    const omittedTypes$ = new Set<string>()
    const isFunction$ = (candidate$?: Node$) => !!candidate$ && [
        "FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression",
        "ObjectMethod", "ClassMethod", "ClassPrivateMethod",
        "TSDeclareFunction", "TSDeclareMethod", "TSFunctionType", "TSConstructorType",
        "TSMethodSignature", "TSCallSignatureDeclaration", "TSConstructSignatureDeclaration",
    ].includes(candidate$.type)
    const collectPatternNames$ = (node$: Node$ | undefined, out$: string[]): void => {
        if (!node$) return
        if (node$.type === "Identifier") out$.push(node$.name)
        else if (node$.type === "ObjectPattern") {
            for (const property$ of node$.properties) collectPatternNames$(property$.type === "RestElement" ? property$.argument : property$.value, out$)
        } else if (node$.type === "ArrayPattern") {
            for (const element$ of node$.elements) collectPatternNames$(element$, out$)
        } else if (node$.type === "AssignmentPattern") collectPatternNames$(node$.left, out$)
        else if (node$.type === "RestElement") collectPatternNames$(node$.argument, out$)
        else if (node$.type === "TSParameterProperty") collectPatternNames$(node$.parameter, out$)
    }
    const bind$ = (node$: Node$ | undefined, owner$: Scope$, type$ = false, value$ = true): void => {
        if (!node$) return
        if (node$.type === "Identifier") {
            bindings$.add(node$)
            if (value$) owner$.values$.add(node$.name)
            if (type$) owner$.types$.add(node$.name)
        } else if (node$.type === "ObjectPattern") {
            for (const property$ of node$.properties) bind$(property$.type === "RestElement" ? property$.argument : property$.value, owner$)
        } else if (node$.type === "ArrayPattern") {
            for (const element$ of node$.elements) bind$(element$, owner$)
        } else if (node$.type === "AssignmentPattern") bind$(node$.left, owner$)
        else if (node$.type === "RestElement") bind$(node$.argument, owner$)
        else if (node$.type === "TSParameterProperty") bind$(node$.parameter, owner$)
    }
    for (const {syntax$, omitted$} of roots$) {
        if (!omitted$?.length) continue
        for (const statement$ of syntax$.program.body as Node$[]) {
            if (!omitted$.some(block$ => statement$.start >= block$.contentStart$ && statement$.end <= block$.contentEnd$)) continue
            const declaration$ = statement$.type === "ExportNamedDeclaration" && !statement$.source || statement$.type === "ExportDefaultDeclaration"
                ? statement$.declaration : statement$
            if (!declaration$) continue
            if (["TSTypeAliasDeclaration", "TSInterfaceDeclaration", "ClassDeclaration", "TSEnumDeclaration", "TSModuleDeclaration"].includes(declaration$.type) &&
                declaration$.id?.type === "Identifier") {
                omittedTypes$.add(declaration$.id.name)
            }
        }
    }
    const rootScope$ = scope$(undefined, true)
    for (const {syntax$, omitted$} of roots$) {
        for (const statement$ of syntax$.program.body as Node$[]) {
            if (omitted$?.some(block$ => statement$.start >= block$.contentStart$ && statement$.end <= block$.contentEnd$)) continue
            if (statement$.type === "ImportDeclaration" && statement$.importKind !== "type") {
                for (const specifier$ of statement$.specifiers as Node$[]) {
                    if (specifier$.importKind !== "type" && specifier$.local?.type === "Identifier") {
                        topLevelValues$.set(specifier$.local.name, "imported")
                    }
                }
                continue
            }
            const exported$ = statement$.type === "ExportNamedDeclaration" && !statement$.source
            const declaration$ = exported$ || statement$.type === "ExportDefaultDeclaration" ? statement$.declaration : statement$
            if (!declaration$) continue
            if (declaration$.type === "TSImportEqualsDeclaration" && declaration$.importKind !== "type") {
                if (declaration$.id?.type === "Identifier") topLevelValues$.set(declaration$.id.name, exported$ ? "exported" : "imported")
                continue
            }
            const names$: string[] = []
            if (declaration$.type === "VariableDeclaration") {
                for (const declarator$ of declaration$.declarations) collectPatternNames$(declarator$.id, names$)
            } else if (["FunctionDeclaration", "TSDeclareFunction", "ClassDeclaration", "TSEnumDeclaration", "TSModuleDeclaration"].includes(declaration$.type)) {
                if (declaration$.id?.type === "Identifier") names$.push(declaration$.id.name)
            }
            for (const name$ of names$) topLevelValues$.set(name$, exported$ ? "exported" : "local")
        }
        const visit$ = (node$: Node$, owner$: Scope$, parent$?: Node$, key$ = "", lookup$: "value" | "type" | "any" = "value", erased$ = false): void => {
            if (omitted$?.some(block$ => node$.start >= block$.contentStart$ && node$.end <= block$.contentEnd$)) return
            if (node$.type === "ImportDeclaration" || node$.type === "TSImportEqualsDeclaration" ||
                (node$.type === "ExportNamedDeclaration" && node$.source)) return
            if (["ClassDeclaration", "TSEnumDeclaration", "TSModuleDeclaration"].includes(node$.type)) bind$(node$.id, owner$, true)
            if (["FunctionDeclaration", "TSDeclareFunction"].includes(node$.type)) bind$(node$.id, owner$)
            if (["TSTypeAliasDeclaration", "TSInterfaceDeclaration"].includes(node$.type)) bind$(node$.id, owner$, true, false)
            const function$ = isFunction$(node$)
            const functionBody$ = node$.type === "BlockStatement" && key$ === "body" && isFunction$(parent$)
            const outerScope$ = owner$
            if (function$ || ["ClassDeclaration", "ClassExpression", "BlockStatement", "StaticBlock", "CatchClause", "ForStatement", "ForInStatement", "ForOfStatement", "SwitchStatement", "TSTypeAliasDeclaration", "TSInterfaceDeclaration", "TSMappedType", "TSEnumDeclaration", "TSModuleDeclaration"].includes(node$.type)) {
                owner$ = scope$(owner$, functionBody$ || node$.type === "StaticBlock" || node$.type === "TSModuleDeclaration")
            }
            if (node$.type === "TSEnumDeclaration") {
                for (const member$ of (node$.body?.members ?? node$.members ?? []) as Node$[]) {
                    if (member$.type !== "TSEnumMember") continue
                    if (member$.id?.type === "Identifier" && !member$.computed) bind$(member$.id, owner$, true, true)
                    else if (member$.id?.type === "StringLiteral") {
                        owner$.values$.add(member$.id.value)
                        owner$.types$.add(member$.id.value)
                    }
                }
            }
            if (node$.type === "FunctionExpression") bind$(node$.id, owner$)
            if (node$.type === "ClassExpression") bind$(node$.id, owner$, true)
            if (function$) for (const parameter$ of node$.params ?? node$.parameters ?? []) bind$(parameter$, owner$)
            if (node$.type === "CatchClause") bind$(node$.param, owner$)
            if (node$.type === "VariableDeclarator") {
                let declarationScope$ = owner$
                if (parent$?.kind === "var") while (!declarationScope$.varScope$ && declarationScope$.parent$) declarationScope$ = declarationScope$.parent$
                bind$(node$.id, declarationScope$)
            }
            for (const parameter$ of node$.typeParameters?.type === "TSTypeParameterDeclaration" ? node$.typeParameters.params : node$.type === "TSMappedType" ? [node$.typeParameter] : []) {
                if (typeof parameter$.name === "string") owner$.types$.add(parameter$.name)
                else bind$(parameter$.name, owner$, true, false)
            }
            if (node$.type === "Identifier" || node$.type === "JSXIdentifier") {
                const property$ = key$ === "key" && !parent$?.computed ||
                    key$ === "property" && !parent$?.computed ||
                    parent$?.type === "TSQualifiedName" && key$ === "right" ||
                    parent$?.type === "TSImportType" && key$ === "qualifier" ||
                    key$ === "label" || key$ === "exported" ||
                    parent$?.type === "TSTypeParameter" && key$ === "name"
                const jsxReference$ = node$.type !== "JSXIdentifier" ||
                    parent$?.type === "JSXMemberExpression" && key$ === "object" ||
                    ["JSXOpeningElement", "JSXClosingElement"].includes(parent$?.type ?? "") && /^[A-Z_$]/.test(node$.name)
                if (!bindings$.has(node$) && !property$ && jsxReference$) {
                    if (parent$?.type === "ExportSpecifier" && key$ === "local") {
                        if (erased$) {
                            references$.push({name$: node$.name, scope$: owner$, lookup$: omittedTypes$.has(node$.name) ? "type" : "any", erased$: true})
                        } else {
                            references$.push({name$: node$.name, scope$: owner$, lookup$: "value", erased$: false})
                            if (omittedTypes$.has(node$.name)) references$.push({name$: node$.name, scope$: owner$, lookup$: "type", erased$: true})
                        }
                    } else {
                        references$.push({name$: node$.name, scope$: owner$, lookup$, erased$})
                    }
                }
            }
            for (const [childKey$, child$] of Object.entries(node$)) {
                if (["loc", "comments", "leadingComments", "trailingComments", "innerComments", "tokens", "errors"].includes(childKey$)) continue
                const childLookup$: "value" | "type" | "any" =
                    (node$.type === "TSTypeQuery" && childKey$ === "exprName" ||
                        node$.type === "TSTypePredicate" && childKey$ === "parameterName") ? "value"
                    : (node$.type === "ExportNamedDeclaration" && node$.exportKind === "type" ||
                        node$.type === "ExportSpecifier" && node$.exportKind === "type") ? "any"
                    : (["typeAnnotation", "returnType", "typeParameters", "typeArguments", "superTypeParameters", "superTypeArguments", "implements"].includes(childKey$) ||
                        ["TSTypeReference", "TSExpressionWithTypeArguments", "TSClassImplements", "TSInterfaceHeritage", "TSInterfaceBody", "TSTypeAnnotation", "TSTypeAliasDeclaration", "TSInterfaceDeclaration"].includes(node$.type)) ? "type"
                    : lookup$
                const childErased$ = erased$ || childLookup$ !== "value" ||
                    node$.type === "TSTypeQuery" ||
                    node$.type === "TSTypePredicate" ||
                    node$.type === "TSDeclareFunction" ||
                    node$.type === "TSDeclareMethod" ||
                    node$.declare === true
                const childOwner$ = (function$ && childKey$ === "key" ||
                    node$.type === "SwitchStatement" && childKey$ === "discriminant" ||
                    childKey$ === "decorators") ? outerScope$ : owner$
                for (const item$ of Array.isArray(child$) ? child$ : [child$]) {
                    if (item$ && typeof item$ === "object" && typeof item$.type === "string") visit$(item$ as Node$, childOwner$, node$, childKey$, childLookup$, childErased$)
                }
            }
        }
        visit$(syntax$, rootScope$)
    }
    const values$ = new Set<string>()
    const types$ = new Set<string>()
    for (const reference$ of references$) {
        let bound$ = false
        for (let owner$: Scope$ | undefined = reference$.scope$; owner$; owner$ = owner$.parent$) {
            const matched$ = reference$.lookup$ === "any"
                ? owner$.types$.has(reference$.name$) || owner$.values$.has(reference$.name$)
                : (reference$.lookup$ === "type" ? owner$.types$ : owner$.values$).has(reference$.name$)
            if (matched$) {
                bound$ = true
                break
            }
        }
        if (!bound$) (reference$.erased$ ? types$ : values$).add(reference$.name$)
    }
    return {values$, types$, topLevelValues$, declaredTypes$: rootScope$.types$}
}

/** External identifier references split into runtime value references and type-only erased references. */
export function sourceReferenceKinds$(source$: string, region$: "all" | "outside-md" = "all"): SourceReferenceAnalysis$ {
    const syntax$ = ast$(source$)
    // Parse a complete module so an authored export can reference a binding in a generated block.
    const omitted$ = region$ === "outside-md" ? sourceBlocks$(source$, syntax$.comments) : undefined
    return analyzeSourceReferences$([{syntax$, omitted$}])
}

/** Resolve references across a projected site module combining its managed block and preserved outside-MD source. */
export function projectedSourceReferences$(source$: string, managedBlock$: string): SourceReferenceAnalysis$ {
    const sourceSyntax$ = ast$(source$)
    const omitted$ = sourceBlocks$(source$, sourceSyntax$.comments)
    return analyzeSourceReferences$([
        {syntax$: ast$(managedBlock$)},
        {syntax$: sourceSyntax$, omitted$},
    ])
}

/** External identifier references, including TS types and JSX expressions, never literal text. */
export function sourceReferences$(source$: string, region$: "all" | "outside-md" = "all"): ReadonlySet<string> {
    const {values$, types$} = sourceReferenceKinds$(source$, region$)
    return new Set([...values$, ...types$])
}

function text$(source$: string, node$: Node$) { return source$.slice(node$.start, node$.end) }
function apply$(source$: string, edits$: Edit$[]) {
    let boundary$ = source$.length + 1
    for (const edit$ of edits$.sort((a$, b$) => b$.start - a$.start)) {
        if (edit$.end > boundary$) throw new Error("Overlapping source edits")
        source$ = source$.slice(0, edit$.start) + edit$.text + source$.slice(edit$.end)
        boundary$ = edit$.start
    }
    return source$
}
function unwrap$(node$: Node$): Node$ {
    while (["TSAsExpression", "TSSatisfiesExpression", "TSNonNullExpression", "ParenthesizedExpression"].includes(node$.type)) node$ = node$.expression
    return node$
}
function object$(node$: Node$): Node$ {
    node$ = unwrap$(node$)
    if (["ArrowFunctionExpression", "FunctionExpression"].includes(node$.type)) {
        node$ = node$.body
        if (node$.type === "BlockStatement") {
            const returns$ = node$.body.filter((item$: Node$) => item$.type === "ReturnStatement")
            if (returns$.length !== 1) throw new Error("Source hook must have one direct object return")
            node$ = returns$[0].argument
        }
        node$ = unwrap$(node$)
    }
    if (node$.type !== "ObjectExpression") throw new Error("Expected a statically declared metadata object")
    if (node$.properties.some((item$: Node$) => item$.type !== "ObjectProperty" || item$.computed)) {
        throw new Error("Computed/spread metadata declarations require explicit source repair")
    }
    return node$
}
function key$(node$: Node$): string { return node$.key?.name ?? node$.key?.value ?? "" }
function properties$(node$: Node$): Map<string, Node$> {
    const result$ = new Map<string, Node$>()
    for (const item$ of object$(node$).properties) {
        if (result$.has(key$(item$))) throw new Error(`Duplicate metadata property ${key$(item$)}`)
        result$.set(key$(item$), item$)
    }
    return result$
}
function classes$(source$: string | Node$[]): Node$[] {
    const statements$: Node$[] = typeof source$ === "string" ? ast$(source$).program.body : source$
    return statements$.flatMap((node$: Node$) => {
        const declaration$ = node$.type === "ExportNamedDeclaration" ? node$.declaration : node$
        return declaration$?.type === "ClassDeclaration" ? [declaration$ as Node$] : []
    })
}

export function omittedClassReferences$(source$: string, omitted$: ReadonlySet<string>): ReadonlySet<string> | undefined {
    if (!omitted$.size) return
    const declarations$ = classes$(source$).filter(node$ => omitted$.has(node$.id.name))
    return sourceReferences$(declarations$.map(node$ => text$(source$, node$)).join("\n"))
}

function appendBeforeClosingBrace$(source$: string, brace$: number, members$: string[], separator$: string): Edit$ {
    const lineStart$ = source$.lastIndexOf("\n", brace$ - 1) + 1
    const prefix$ = source$.slice(lineStart$, brace$)
    const ownLine$ = /^[ \t]*$/.test(prefix$)
    const indent$ = prefix$.match(/^[ \t]*/)![0]
    const at$ = ownLine$ ? lineStart$ : brace$
    const body$ = members$.map(member$ => indent$ + "    " + member$).join(separator$ + "\n")
    return {start: at$, end: at$, text: (ownLine$ ? "" : "\n") + body$ + "\n" + (ownLine$ ? "" : indent$)}
}

export type ExchangeSourceEntry$ = {name$: string, auto$: boolean}
export type ExchangeSourceBinding$ = {
    isNew$: boolean
    original$: readonly ExchangeSourceEntry$[]
    content$: readonly ExchangeSourceEntry$[]
}

function exchangeMethod$(class$: Node$, aliases$: ReadonlySet<string>) {
    const methods$: Node$[] = class$.body.body.filter((item$: Node$) =>
        item$.static && key$(item$) === "exchange_plan_binding_$")
    if (methods$.length !== 1) throw new Error(class$.id.name + ".exchange_plan_binding_$: expected one method")
    const method$ = methods$[0]
    const statements$ = method$.body?.body
    if (method$.type !== "ClassMethod" || method$.computed || method$.kind !== "method" || method$.async ||
        method$.generator || method$.params.length || method$.decorators?.length || method$.body?.directives?.length ||
        statements$?.length !== 1 || statements$[0].type !== "ReturnStatement" || !statements$[0].argument) return
    const result$ = unwrap$(statements$[0].argument)
    if (result$.type !== "ObjectExpression" || result$.properties.length !== 1) return
    const property$ = result$.properties[0]
    if (property$.type !== "ObjectProperty" || property$.computed || key$(property$) !== "content$") return
    const array$ = unwrap$(property$.value)
    if (array$.type !== "ArrayExpression") return
    const entries$: ExchangeSourceEntry$[] = []
    for (const member$ of array$.elements as Node$[]) {
        if (!member$ || member$.type !== "ObjectExpression" || member$.properties.length !== 2 ||
            member$.properties.some((item$: Node$) => item$.type !== "ObjectProperty" || item$.computed)) return
        const properties = properties$(member$)
        const type$ = properties.get("type$")?.value, mode$ = properties.get("auto_record$")?.value
        if (type$?.type !== "Identifier" || mode$?.type !== "MemberExpression" || mode$.computed ||
            mode$.object.type !== "Identifier" || !aliases$.has(mode$.object.name) ||
            !["allow$", "deny$"].includes(mode$.property.name)) return
        entries$.push({name$: type$.name, auto$: mode$.property.name === "allow$"})
    }
    return {method$, array$, entries$}
}

function exchangeImports$(syntax$: Node$, imported$: string) {
    const result$ = new Set<string>()
    for (const statement$ of syntax$.program.body) {
        if (statement$.type !== "ImportDeclaration" ||
            !["typeser", "src/platform/metadata/metadata", "src/platform/metadata/exchange-plan"].includes(statement$.source.value)) continue
        for (const item$ of statement$.specifiers) {
            const symbol$ = binding$(statement$, item$)
            if (symbol$.imported === imported$ && (imported$ !== "sys_auto_change_record" || !symbol$.type))
                result$.add(symbol$.local)
        }
    }
    return result$
}

function sameContent$(one$: readonly ExchangeSourceEntry$[], two$: readonly ExchangeSourceEntry$[]) {
    return one$.length === two$.length && one$.every((item$, index$) =>
        item$.name$ === two$[index$].name$ && item$.auto$ === two$[index$].auto$)
}

/** Only direct, literal class bindings belong to the editor. Never evaluate the source here. */
export function exchangeSourceEditable$(source$: string, name$: string, original$: readonly ExchangeSourceEntry$[]) {
    const syntax$ = ast$(source$)
    const owner$ = classes$(syntax$.program.body).find(node$ => node$.id.name === name$)
    if (!owner$) throw new Error(name$ + ": source class not found")
    const literal$ = exchangeMethod$(owner$, exchangeImports$(syntax$, "sys_auto_change_record"))
    if (!literal$) return false
    if (!sameContent$(original$, literal$.entries$)) throw new Error(name$ + ": content differs from source. Reload the configuration.")
    return true
}

function exchangeAuthoring$(source$: string, generated$: string, oldNames$: ReadonlyMap<string, string>,
    bindings$: ReadonlyMap<string, ExchangeSourceBinding$>) {
    const syntax$ = ast$(source$)
    const previous$ = new Map(classes$(syntax$.program.body).map(node$ => [node$.id.name, node$]))
    const aliases$ = exchangeImports$(syntax$, "sys_auto_change_record")
    const mode$ = [...aliases$][0] ?? "sys_auto_change_record"
    const binding$ = [...exchangeImports$(syntax$, "ExchangePlanBinding$")][0] ?? "ExchangePlanBinding$"
    const literals$ = new Set<string>()
    const edits$: Edit$[] = [], added$: Edit$[] = []
    for (const owner$ of classes$(generated$)) {
        const name$: string = owner$.id.name
        const plan$ = bindings$.get(name$)
        if (!plan$) continue
        const old$ = previous$.get(oldNames$.get(name$) ?? name$)
        const entries$ = plan$.content$.map(entry$ =>
            `            {type$: ${entry$.name$}, auto_record$: ${mode$}.${entry$.auto$ ? "allow$" : "deny$"}},`)
        const content$ = (rows$: string[]) => rows$.length ? "[\n" + rows$.join("\n") + "\n        ]" : "[]"
        if (plan$.isNew$) {
            if (old$) throw new Error(name$ + ": a source class already exists")
            const method$ = `static exchange_plan_binding_$(): ${binding$} {\n        return {content$: ${content$(entries$)}}\n    }`
            added$.push(appendBeforeClosingBrace$(generated$, owner$.body.end - 1, [method$], ""))
            continue
        }
        if (!old$) throw new Error(name$ + ": missing exchange plan source")
        const literal$ = exchangeMethod$(old$, aliases$)
        const changed$ = !sameContent$(plan$.original$, plan$.content$)
        if (!literal$) {
            if (changed$) throw new Error(name$ + ": computed exchange content requires source editing")
            continue
        }
        literals$.add(name$)
        if (!sameContent$(plan$.original$, literal$.entries$)) throw new Error(name$ + ": exchange content changed externally. Reload before saving.")
        if (!changed$) continue
        const array$ = literal$.array$
        const comments$ = (syntax$.comments as Node$[]).filter(c$ => array$.start < c$.start && c$.end < array$.end)
        edits$.push({start: array$.start, end: array$.end,
            text: content$([...comments$.map(c$ => "            " + text$(source$, c$)), ...entries$])})
    }
    return {previous$: apply$(source$, edits$), generated$: apply$(generated$, added$), literals$}
}

const accountingHooks$ = new Set(["accounting_binding_$", "accounting_flags_$", "ext_dimension_accounting_flags_$"])

// Only replace declarations the editor can round-trip. A hand-written computation
// must stay in the source until the author converts it to a field list.
function declarativeAccountingValue$(node$: Node$): boolean {
    if (!node$ || node$.leadingComments || node$.trailingComments || node$.innerComments) return false
    node$ = unwrap$(node$)
    switch (node$.type) {
        case "BooleanLiteral": case "StringLiteral": return true
        case "ArrowFunctionExpression":
            return !node$.params.length && !node$.async && declarativeAccountingValue$(node$.body)
        case "ObjectExpression":
            return node$.properties.every((p$: Node$) => p$.type === "ObjectProperty" && !p$.computed &&
                !p$.leadingComments && !p$.trailingComments && declarativeAccountingValue$(p$.value))
        case "ArrayExpression":
            return node$.elements.every(declarativeAccountingValue$)
        case "MemberExpression": {
            const fields$ = unwrap$(node$.object)
            return !node$.computed && fields$.type === "MemberExpression" && !fields$.computed &&
                fields$.property.name === "fields_$" && fields$.object.type === "Identifier"
        }
        default: return false
    }
}

function assertPostingDeclaration$(member$: Node$, owner$: string) {
    const expression$ = member$.value && unwrap$(member$.value)
    const method$ = member$.type === "ClassMethod" && member$.kind === "method"
    const body$ = method$ ? member$.body : expression$?.body
    const literal$ = body$?.type === "BlockStatement" && body$.body.length === 1 &&
        body$.body[0].type === "ReturnStatement" ? body$.body[0].argument : body$
    const list$ = literal$ && unwrap$(literal$)
    if ((!method$ && expression$?.type !== "ArrowFunctionExpression") || (method$ ? member$ : expression$).params.length ||
        list$?.type !== "ArrayExpression" || !list$.elements.every((e$: Node$) => e$?.type === "Identifier") ||
        member$.leadingComments || member$.trailingComments || member$.computed)
        throw new Error(owner$ + ".posting_registers_$ must be a literal list of register classes before it can be edited")
}

/** Preserve authored members and hooks while replacing the metadata-owned declarations. */
export function preserveClassExtensions$(previous$: string, generated$: string, oldNames$ = new Map<string, string>(),
    excludedHooks$?: ReadonlySet<string>, generatedOnly$?: ReadonlySet<string>,
    exchange$?: ReadonlyMap<string, ExchangeSourceBinding$>, managePosting$ = false) {
    let literals$: ReadonlySet<string> | undefined
    if (exchange$?.size) {
        const result$ = exchangeAuthoring$(previous$, generated$, oldNames$, exchange$)
        previous$ = result$.previous$
        generated$ = result$.generated$
        literals$ = result$.literals$
    }
    const previousClasses$ = new Map(classes$(previous$).map(node$ => [node$.id.name as string, node$]))
    const edits$: Edit$[] = []
    const authored$ = (node$: Node$) => {
        const start$ = node$.leadingComments?.[0]?.start ?? node$.start
        return {start$, text$: previous$.slice(start$, node$.end)}
    }
    for (const nextClass$ of classes$(generated$)) {
        if (generatedOnly$?.has(nextClass$.id.name)) continue
        const oldClass$ = previousClasses$.get(oldNames$.get(nextClass$.id.name) ?? nextClass$.id.name)
        if (!oldClass$) continue
        const document$ = managePosting$ && nextClass$.superClass?.name === "md_document"
        const excludedStaticHooks$ = document$ ? new Set(["posting_registers_$"]) : excludedHooks$
        const oldSpec$ = oldClass$.body.body.find((node$: Node$) => key$(node$) === "spec_$")
        const nextSpec$ = nextClass$.body.body.find((node$: Node$) => key$(node$) === "spec_$")
        if (!oldSpec$ || !nextSpec$) throw new Error(`${nextClass$.id.name}: spec_$ must be authored directly`)
        const oldParts$ = properties$(oldSpec$.value), nextParts$ = properties$(nextSpec$.value)
        const owned$ = new Set(["spec_$", "folder_$", "templates_$", "types$", "owner$", "render_form_$", "in_type$", "out_type$"])
        for (const group$ of ["instanceFields$", "staticFieldValues$", "values$"]) {
            const part$ = oldParts$.get(group$)
            if (part$) for (const name$ of properties$(part$.value).keys()) owned$.add(name$)
        }
        if (nextClass$.superClass?.name === "md_command") {
            owned$.add("parameter_types$")
            owned$.add("parameter_usage_mode$")
        }
        const nextMembers$ = new Set(nextClass$.body.body.map(key$))
        if (nextClass$.superClass?.name === "md_report" && nextMembers$.has("schema_json$")) {
            owned$.add("schema_json$")
        }
        for (const member$ of oldClass$.body.body) {
            if (key$(member$) === "templates_$" && member$.static && member$.kind === "get") continue
            if (key$(member$) === "schema_json$" && nextClass$.superClass?.name === "md_report" && nextMembers$.has("schema_json$")) continue
            if (owned$.has(key$(member$)) && member$.type.includes("Method")) throw new Error(nextClass$.id.name + '.' + key$(member$) + ': authored method overrides metadata')
        }
        if (document$) {
            const member$ = oldClass$.body.body.find((node$: Node$) => node$.static && key$(node$) === "posting_registers_$")
            if (member$) assertPostingDeclaration$(member$, oldClass$.id.name)
        }
        const members$ = oldClass$.body.body.filter((node$: Node$) => !owned$.has(key$(node$)) &&
            !(node$.static && excludedStaticHooks$?.has(key$(node$))))
        for (const member$ of members$) {
            if (nextMembers$.has(key$(member$))) throw new Error(`${nextClass$.id.name}.${key$(member$)} conflicts with generated metadata`)
        }
        if (members$.length) edits$.push(appendBeforeClosingBrace$(generated$, nextClass$.body.end - 1,
            members$.map((node$: Node$) => authored$(node$).text$), ""))
        const missing$: string[] = []
        let authoredStatic$ = oldParts$.has("static$")
        for (const name$ of ["static$", "instance$"]) {
            const oldPart$ = oldParts$.get(name$)
            if (!oldPart$) continue
            const nextPart$ = nextParts$.get(name$)
            let retained$ = authored$(oldPart$).text$
            if (nextPart$ || name$ === "static$" && excludedStaticHooks$?.size) {
                const oldObject$ = object$(oldPart$.value)
                const required$ = nextPart$ ? properties$(nextPart$.value) : new Map<string, Node$>()
                if (name$ === "static$") {
                    if (document$) {
                        const posting$ = oldObject$.properties.find((p$: Node$) => key$(p$) === "posting_registers_$")
                        if (posting$) {
                            assertPostingDeclaration$(posting$, oldClass$.id.name)
                            if (oldObject$.properties.length === 1) authoredStatic$ = false
                        }
                    }
                    const bindings$ = oldObject$.properties.filter((p$: Node$) =>
                        required$.has(key$(p$)) && accountingHooks$.has(key$(p$)))
                    for (const p$ of bindings$) {
                        if (p$.leadingComments || p$.trailingComments || !declarativeAccountingValue$(p$.value))
                            throw new Error(nextClass$.id.name + "." + key$(p$) + " contains authored code or comments. Edit the binding in source.")
                    }
                    if (bindings$.length && bindings$.length === oldObject$.properties.length &&
                        declarativeAccountingValue$(oldPart$.value)) authoredStatic$ = false
                }
                const retainedMembers$ = oldObject$.properties.filter((node$: Node$) =>
                    !required$.has(key$(node$)) && !(name$ === "static$" && excludedStaticHooks$?.has(key$(node$))))
                if (!nextPart$ && retainedMembers$.length === oldObject$.properties.length) {
                    missing$.push(retained$)
                    continue
                }
                if (!nextPart$ && !retainedMembers$.length) continue
                const merged$ = retainedMembers$
                    .map((node$: Node$) => text$(previous$, node$))
                merged$.push(...[...required$.values()].map(node$ => text$(generated$, node$)))
                retained$ = apply$(retained$, [{start: oldObject$.start - authored$(oldPart$).start$, end: oldObject$.end - authored$(oldPart$).start$,
                    text: `{${merged$.join(", ")}}`}])
                if (nextPart$) edits$.push({start: nextPart$.start, end: nextPart$.end, text: retained$})
                else missing$.push(retained$)
            } else missing$.push(retained$)
        }
        if (missing$.length) {
            const objectNode$ = object$(nextSpec$.value), boundary$ = objectNode$.end - 1
            const last$ = objectNode$.properties.at(-1) as Node$ | undefined
            const separator$ = !!last$ && objectNode$.extra?.trailingComma === undefined
            const edit$ = appendBeforeClosingBrace$(generated$, boundary$, missing$, ",")
            if (separator$) {
                if (last$.end === edit$.start) edit$.text = "," + edit$.text
                else edits$.push({start: last$.end, end: last$.end, text: ","})
            }
            edits$.push(edit$)
        }
        for (const name$ of oldParts$.keys()) {
            if (!["static$", "instance$", "staticFieldValues$", "instanceFields$", "values$", "commands$", "types$", "children$"].includes(name$)) {
                throw new Error(`${nextClass$.id.name}: unsupported spec_$ extension ${name$}`)
            }
        }
        const authoredMembers$ = members$.some((member$: Node$) =>
            !(literals$?.has(nextClass$.id.name) && member$.static && key$(member$) === "exchange_plan_binding_$"))
        if (oldClass$.id.name !== nextClass$.id.name && (authoredMembers$ || authoredStatic$ || oldParts$.has("instance$"))) {
            throw new Error(`${oldClass$.id.name}: rename with authored members requires explicit source repair`)
        }
    }
    return apply$(generated$, edits$)
}

function resolvedImportPath$(module$: string, file$: string) {
    if (!module$.startsWith(".")) return module$
    const parts$ = file$.replace(/\\/g, "/").split("/"); parts$.pop()
    for (const part$ of module$.split("/")) {
        if (part$ === "..") parts$.pop(); else if (part$ !== ".") parts$.push(part$)
    }
    return parts$.join("/")
}

/** Both spellings address the very same classes in a linked checkout or an installed package. */
function packageImport$(module$: string) {
    switch (module$) {
        case "src/platform/metadata/metadata": return "typeser"
        case "src/platform/types/types": return "typeser/types"
        case "src/platform/ui/contracts/types-ui": return "typeser/ui"
        case "src/platform/ui/field/decoration/Decoration": return "typeser/ui/decoration"
        case "src/platform/runtime/impl-ref": return "typeser/ref"
        case "src/platform/query/dynamic-view": return "typeser/query/dynamic-view"
        case "src/platform/metadata/metadata-path": return "typeser/metadata/path"
        case "src/platform/metadata/tree-wrappers": return "typeser/tree-wrappers"
        case "src/platform/core/key-names": return "typeser/key-names"
        case "src/platform/ui/model/ui-items": return "typeser/ui-items"
        case "src/platform/ui/model/ui-enums": return "typeser/ui-enums"
        case "src/platform/runtime/app-manager": return "typeser/app-manager"
        default: return module$
    }
}

function moduleKey$(module$: string, file$: string) {
    return packageImport$(resolvedImportPath$(module$, file$).replace(/\.(tsx?|jsx?)$/, ""))
}

export function relativeImportPath$(fromFile$: string, target$: string) {
    const from$ = fromFile$.replace(/\\/g, "/").split("/").slice(0, -1)
    const to$ = target$.replace(/\\/g, "/").split("/")
    let shared$ = 0
    while (shared$ < from$.length && shared$ < to$.length && from$[shared$] === to$[shared$]) shared$++
    const path$ = [...from$.slice(shared$).map(() => ".."), ...to$.slice(shared$)].join("/")
    return path$.startsWith("../") ? path$ : "./" + path$
}

/** Preserve a relative module's actual target when projecting a canonical file into a site directory. */
export function relocateSourceImports$(source$: string, from$: string, to$: string) {
    const edits$: Edit$[] = []
    for (const node$ of ast$(source$).program.body) {
        if (!["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration"].includes(node$.type)) continue
        const specifier$ = node$.source?.value
        if (typeof specifier$ !== "string" || !specifier$.startsWith(".")) continue
        const relative$ = relativeImportPath$(to$, resolvedImportPath$(specifier$, from$))
        if (relative$ !== specifier$) edits$.push({start: node$.source.start, end: node$.source.end, text: JSON.stringify(relative$)})
    }
    return apply$(source$, edits$)
}
function imports$(source$: string) {
    return ast$(source$).program.body.filter((node$: Node$) => node$.type === "ImportDeclaration") as Node$[]
}
function binding$(declaration$: Node$, item$: Node$) {
    return {module: declaration$.source.value as string, local: item$.local.name as string,
        imported: (item$.type === "ImportSpecifier" ? item$.imported.name ?? item$.imported.value :
            item$.type === "ImportDefaultSpecifier" ? "default" : "*") as string,
        namespace: item$.type === "ImportNamespaceSpecifier",
        type: declaration$.importKind === "type" || item$.importKind === "type"}
}
type ImportBinding$ = ReturnType<typeof binding$>

export type SiteFormImportTarget$ = {
    readonly name$: string
    readonly canonicalPath$: string
    readonly siteModule$?: string
}

function isTypeOnlyModuleDeclaration$(node$: Node$) {
    if (node$.type === "ImportDeclaration") {
        if (node$.importKind === "type") return true
        return node$.specifiers.length > 0 && node$.specifiers.every((item$: Node$) => item$.importKind === "type")
    }
    if (node$.type === "ExportNamedDeclaration") {
        if (node$.exportKind === "type") return true
        return node$.specifiers.length > 0 && node$.specifiers.every((item$: Node$) => item$.exportKind === "type")
    }
    if (node$.type === "ExportAllDeclaration") {
        return node$.exportKind === "type"
    }
    return false
}

/** Form dependencies come from the selected site and declared imports, not from its message/JSX text. */
export function projectSiteFormImports$(source$: string, file$: string, mainFile$: string, siteModule$: string,
    siteClasses$: readonly string[], formTargets$: readonly SiteFormImportTarget$[] = [], omittedClasses$: ReadonlySet<string> = new Set()) {
    const syntax$ = ast$(source$)
    formMetadataBlock$(source$, file$, syntax$)
    const omitted$: ImportBinding$[] = []
    const edits$: Edit$[] = []
    const missingForms$: string[] = []
    const seenMissingForms$ = new Set<string>()
    const typeOnlyFormBindings$ = new Set<string>()
    const mainKey$ = moduleKey$(mainFile$, file$)
    const formsByKey$ = new Map<string, SiteFormImportTarget$>()
    for (const target$ of formTargets$) {
        formsByKey$.set(moduleKey$(target$.canonicalPath$, file$), target$)
    }
    for (const node$ of syntax$.program.body) {
        if (!["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration"].includes(node$.type)) continue
        const specifier$ = node$.source?.value
        if (typeof specifier$ !== "string") continue
        const key$ = moduleKey$(specifier$, file$)
        if (key$ === mainKey$) {
            edits$.push({start: node$.source.start, end: node$.source.end, text: JSON.stringify(siteModule$)})
            if (node$.type === "ImportDeclaration") for (const item$ of node$.specifiers) {
                const binding = binding$(node$, item$)
                if (omittedClasses$.has(binding.imported)) omitted$.push({...binding, module: siteModule$})
            }
            continue
        }
        const formTarget$ = formsByKey$.get(key$)
        if (formTarget$) {
            if (formTarget$.siteModule$) {
                edits$.push({start: node$.source.start, end: node$.source.end, text: JSON.stringify(formTarget$.siteModule$)})
            } else if (isTypeOnlyModuleDeclaration$(node$)) {
                if (node$.type === "ImportDeclaration") {
                    for (const item$ of node$.specifiers) {
                        const imported$ = binding$(node$, item$)
                        typeOnlyFormBindings$.add(imported$.local)
                        if (!imported$.namespace && imported$.imported !== "default") typeOnlyFormBindings$.add(imported$.imported)
                    }
                }
            } else if (!seenMissingForms$.has(formTarget$.name$)) {
                seenMissingForms$.add(formTarget$.name$)
                missingForms$.push(formTarget$.name$)
            }
        }
    }
    const imports$ = siteClasses$.length ? `import {${[...new Set(siteClasses$)].sort().join(", ")}} from ${JSON.stringify(siteModule$)};` : ""
    return {source$: apply$(source$, edits$), imports$, obsoleteImports$: importLines$(omitted$, false).lines$.join("\n"), missingForms$, typeOnlyFormBindings$}
}

function isCompatibleWrapperTypeAlias$(canonical$: ReturnType<typeof binding$>, candidate$: ReturnType<typeof binding$>, file$: string) {
    return candidate$.type &&
        canonical$.imported === candidate$.imported &&
        canonical$.imported in {
            attr_list_wrapper: 1, attr_table_wrapper: 1, attr_tree_wrapper: 1, attr_type_list_wrapper: 1,
            Attr_list_item: 1, Attr_list_value: 1, Attr_list_wrapper: 1, Attr_table_wrapper: 1, Attr_tree_wrapper: 1,
        } &&
        moduleKey$(canonical$.module, file$) === "typeser/tree-wrappers" &&
        moduleKey$(candidate$.module, file$) === "typeser/types"
}

// Dynamic View publicly re-exports this one query enum. The other exports belong to distinct modules.
function formImportModule$(binding$: ImportBinding$, file$: string) {
    return binding$.imported === "q_dynamic_query_language" &&
        moduleKey$(binding$.module, file$) === "src/platform/query/query-metadata"
        ? "src/platform/query/dynamic-view" : binding$.module
}

function sameManagedImport$(owner$: ReturnType<typeof binding$>, candidate$: ReturnType<typeof binding$>, file$: string) {
    return owner$.imported === candidate$.imported && owner$.namespace === candidate$.namespace && (
        moduleKey$(formImportModule$(owner$, file$), file$) === moduleKey$(formImportModule$(candidate$, file$), file$) ||
        isCompatibleWrapperTypeAlias$(owner$, candidate$, file$)
    )
}

function requiredImportBindings$(requiredImports$: string, file$: string, authoredOwner$?: (name$: string) => ImportBinding$ | undefined) {
    const required$ = new Map<string, ImportBinding$>()
    for (const declaration$ of imports$(requiredImports$)) for (const item$ of declaration$.specifiers) {
        const value$ = binding$(declaration$, item$), old$ = required$.get(value$.local)
        value$.module = formImportModule$(value$, file$)
        if (old$) {
            if (isCompatibleWrapperTypeAlias$(old$, value$, file$)) {
                required$.set(value$.local, {...old$, type: value$.type && old$.type})
                continue
            }
            if (isCompatibleWrapperTypeAlias$(value$, old$, file$)) {
                required$.set(value$.local, {...value$, type: value$.type && old$.type})
                continue
            }
            if (!sameManagedImport$(old$, value$, file$)) {
                // Name-based suggestions for handwritten code can include unrelated classes.
                // Only the actual module binding may resolve that ambiguity.
                const owner$ = authoredOwner$?.(value$.local)
                if (owner$ && sameManagedImport$(old$, owner$, file$)) continue
                if (owner$ && sameManagedImport$(value$, owner$, file$)) {
                    required$.set(value$.local, value$)
                    continue
                }
                throw new Error(`${file$}: incompatible generated import ${value$.local}`)
            }
        }
        required$.set(value$.local, {...value$, type: value$.type && (old$?.type ?? true)})
    }
    return required$
}

function publicImportStyle$(declarations$: readonly Node$[]) {
    return import.meta.env?.TYPESER_PACKAGE_IMPORTS === "true" ||
        declarations$.some(node$ => node$.source.value === "typeser" || node$.source.value.startsWith("typeser/"))
}

function importSpecifierText$(binding$: ImportBinding$) {
    const exported$ = /^[A-Za-z_$][\w$]*$/.test(binding$.imported) ? binding$.imported : JSON.stringify(binding$.imported)
    return binding$.imported === binding$.local ? exported$ : `${exported$} as ${binding$.local}`
}

function importLines$(bindings$: Iterable<ImportBinding$>, publicStyle$: boolean) {
    const lines$: string[] = [], modules$: string[] = []
    const groups$ = new Map<string, {prefix$: string, module$: string, names$: string[], index$: number}>()
    for (const binding$ of bindings$) {
        const module$ = publicStyle$ ? packageImport$(binding$.module) : binding$.module
        const prefix$ = binding$.type ? "import type " : "import "
        if (binding$.namespace || binding$.imported === "default") {
            lines$.push(`${prefix$}${binding$.namespace ? "* as " : ""}${binding$.local} from ${JSON.stringify(module$)};`)
            modules$.push(module$)
            continue
        }
        const key$ = prefix$ + module$
        let group$ = groups$.get(key$)
        if (!group$) {
            group$ = {prefix$, module$, names$: [], index$: lines$.length}
            groups$.set(key$, group$)
            lines$.push("")
            modules$.push(module$)
        }
        group$.names$.push(importSpecifierText$(binding$))
    }
    for (const group$ of groups$.values()) {
        lines$[group$.index$] = `${group$.prefix$}{${group$.names$.join(", ")}} from ${JSON.stringify(group$.module$)};`
    }
    return {lines$, modules$}
}

/** Edit tokens in a mixed clause so comments, retained bindings and import attributes survive. */
function editFormImport$(source$: string, syntax$: Node$, declaration$: Node$, removed$: Set<Node$>, promoted$: Set<Node$>, edits$: Edit$[]) {
    if (!removed$.size && !promoted$.size) return
    const items$ = declaration$.specifiers as Node$[]
    const kept$ = items$.filter(item$ => !removed$.has(item$))
    const tokens$ = (syntax$.tokens as Node$[]).filter(token$ =>
        token$.start >= declaration$.start && token$.end <= declaration$.end && typeof token$.type === "object")
    if (!kept$.length && !syntax$.comments.some((comment$: Node$) => comment$.start > declaration$.start && comment$.end < declaration$.end)) {
        const lineStart$ = source$.lastIndexOf("\n", declaration$.start - 1) + 1
        const lineEnd$ = /^[ \t]*\r?\n/.exec(source$.slice(declaration$.end))
        const wholeLine$ = lineEnd$ && /^[ \t]*$/.test(source$.slice(lineStart$, declaration$.start))
        edits$.push({start: wholeLine$ ? lineStart$ : declaration$.start, end: declaration$.end + (wholeLine$ ? lineEnd$[0].length : 0), text: ""})
        return
    }
    const hasNamed$ = kept$.some(item$ => item$.type === "ImportSpecifier")
    const promoteClause$ = promoted$.size > 0 && declaration$.importKind === "type"
    for (const token$ of tokens$) {
        const item$ = items$.find(item$ => item$.start <= token$.start && item$.end >= token$.end)
        let remove$ = !kept$.length
        if (item$) {
            remove$ = removed$.has(item$) || promoted$.has(item$) && item$.importKind === "type" && token$.start === item$.start
        } else if (kept$.length && token$.end <= declaration$.source.start) {
            const tokenText$ = text$(source$, token$)
            if (tokenText$ === ",") {
                const previous$ = items$.findLast(item$ => item$.end <= token$.start)!
                remove$ = removed$.has(previous$) || previous$.type === "ImportDefaultSpecifier" && kept$.length === 1 ||
                    previous$.type === "ImportSpecifier" && items$.some(item$ => item$.start >= token$.end) && !kept$.some(item$ => item$.start > token$.start)
            } else if (tokenText$ === "{" || tokenText$ === "}") remove$ = !hasNamed$
            else if (tokenText$ === "type") remove$ = promoteClause$
        }
        if (remove$) {
            const spaces$ = /^[ \t]*/.exec(source$.slice(token$.end))![0].length
            edits$.push({start: token$.start, end: token$.end + spaces$, text: ""})
        }
    }
    if (promoteClause$) for (const item$ of kept$) {
        if (!promoted$.has(item$)) edits$.push({start: item$.start, end: item$.start, text: "type "})
    }
}

/** Reconcile only generated bindings, keeping the first existing value import at its evaluation position. */
export function normalizeFormImports$(source$: string, requiredImports$: string, file$: string, obsoleteImports$ = "") {
    const syntax$ = ast$(source$, true)
    const block$ = formMetadataBlock$(source$, file$, syntax$)
    const declarations$ = (syntax$.program.body as Node$[]).filter(node$ => node$.type === "ImportDeclaration")
    const obsolete$ = requiredImportBindings$(obsoleteImports$, file$)
    const {values$, types$, topLevelValues$, declaredTypes$} = analyzeSourceReferences$([{syntax$}])
    let metadataRefs$: ReadonlySet<string> | undefined
    const usedByMetadata$ = (name$: string) => {
        metadataRefs$ ??= sourceReferences$(source$.slice(block$.contentStart$, block$.contentEnd$))
        return metadataRefs$.has(name$)
    }
    const required$ = requiredImportBindings$(requiredImports$, file$, name$ => {
        if (usedByMetadata$(name$)) return
        for (const node$ of declarations$) for (const item$ of node$.specifiers) {
            if (item$.local.name === name$) return binding$(node$, item$)
        }
    })
    const owners$ = new Map<string, {item$: Node$, type$: boolean}>()
    const movedFrom$ = new Map<string, Node$>()
    const firstRuntime$ = new Map<string, Node$>()
    for (const node$ of syntax$.program.body) {
        if (!node$.source || !["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration"].includes(node$.type) ||
            isTypeOnlyModuleDeclaration$(node$)) continue
        const module$ = moduleKey$(node$.source.value, file$)
        if (!firstRuntime$.has(module$)) firstRuntime$.set(module$, node$)
    }
    for (const node$ of declarations$) for (const item$ of node$.specifiers) {
        const binding = binding$(node$, item$), wanted$ = required$.get(binding.local)
        if (!wanted$) continue
        if (!sameManagedImport$(wanted$, binding, file$)) {
            // The previous form metadata can identify a binding whose target module was renamed.
            const previous$ = obsolete$.get(binding.local)
            if (previous$ && previous$.imported === wanted$.imported && previous$.namespace === wanted$.namespace &&
                sameManagedImport$(previous$, binding, file$)) {
                if (!movedFrom$.has(binding.local) && !binding.type) movedFrom$.set(binding.local, node$)
                continue
            }
            // Site exports and JSX-based suggestions cannot claim an author's existing local name.
            if (!usedByMetadata$(binding.local)) {
                required$.delete(binding.local)
                continue
            }
            throw new Error(`${file$}: ${binding.local} imports ${binding.imported} from ${binding.module}; expected ${wanted$.imported} from ${wanted$.module}`)
        }
        const owner$ = owners$.get(binding.local)
        if (!owner$ || owner$.type$ && !binding.type) owners$.set(binding.local, {item$, type$: binding.type})
    }
    const edits$: Edit$[] = []
    const missing$ = new Map(required$)
    const namedClauses$ = new Map<string, Node$>()
    const vacantClauses$ = new Map<string, Node$>()
    const changes$ = new Map<Node$, {removed$: Set<Node$>, promoted$: Set<Node$>}>()
    for (const node$ of declarations$) {
        const removed$ = new Set<Node$>(), promoted$ = new Set<Node$>()
        for (const item$ of node$.specifiers) {
            const binding = binding$(node$, item$), wanted$ = required$.get(binding.local)
            if (!wanted$) {
                const old$ = obsolete$.get(binding.local)
                if (old$ && sameManagedImport$(old$, binding, file$) && !values$.has(binding.local) && !types$.has(binding.local)) removed$.add(item$)
                continue
            }
            if (owners$.get(binding.local)?.item$ !== item$) {
                removed$.add(item$)
                continue
            }
            if (binding.type && !wanted$.type && values$.has(binding.local)) {
                const runtime$ = firstRuntime$.get(moduleKey$(wanted$.module, file$))
                if (isCompatibleWrapperTypeAlias$(wanted$, binding, file$) || runtime$ && node$.start < runtime$.start) {
                    removed$.add(item$)
                    continue
                }
                promoted$.add(item$)
            }
            missing$.delete(binding.local)
        }
        if (removed$.size || promoted$.size) changes$.set(node$, {removed$, promoted$})
        if (node$.attributes?.length) continue
        if (node$.importKind !== "type" && isTypeOnlyModuleDeclaration$(node$) && !promoted$.size) continue
        const names$ = (node$.specifiers as Node$[]).filter(item$ => item$.type === "ImportSpecifier")
        const lastNamed$ = names$.findLast(item$ => !removed$.has(item$))
        const prefix$ = node$.importKind === "type" && !promoted$.size ? "type " : "value "
        const key$ = prefix$ + moduleKey$(node$.source.value, file$)
        if (lastNamed$ && !namedClauses$.has(key$)) namedClauses$.set(key$, lastNamed$)
        else if (!lastNamed$ && names$.length && !vacantClauses$.has(key$)) vacantClauses$.set(key$, names$[0])
    }
    const additions$ = new Map<Node$, string[]>()
    const newBindings$ = new Map<Node$ | undefined, ImportBinding$[]>()
    const lastImport$ = declarations$.at(-1)
    for (const binding of missing$.values()) {
        const existing$ = topLevelValues$.get(binding.local)
        if ((declaredTypes$.has(binding.local) || existing$ && existing$ !== "imported") && !usedByMetadata$(binding.local)) continue
        const type$ = binding.type || !values$.has(binding.local) && types$.has(binding.local)
        const module$ = moduleKey$(binding.module, file$)
        const typeClause$ = type$ && (namedClauses$.get("type " + module$) ?? vacantClauses$.get("type " + module$))
        const clause$ = typeClause$ || namedClauses$.get("value " + module$) || vacantClauses$.get("value " + module$)
        if (!clause$ || binding.namespace || binding.imported === "default") {
            const runtime$ = firstRuntime$.get(module$)
            const anchor$ = runtime$ && runtime$.end <= block$.start ? runtime$ : movedFrom$.get(binding.local) ?? lastImport$
            const group$ = newBindings$.get(anchor$) ?? []
            group$.push({...binding, type: type$})
            newBindings$.set(anchor$, group$)
        } else {
            const names$ = additions$.get(clause$) ?? []
            names$.push((type$ && !typeClause$ ? "type " : "") + importSpecifierText$(binding))
            additions$.set(clause$, names$)
        }
    }
    for (const [node$, {removed$, promoted$}] of changes$) {
        // Reuse the position of a disappearing metadata clause for its new bindings.
        for (const item$ of removed$) {
            const names$ = additions$.get(item$)
            if (!names$) continue
            removed$.delete(item$)
            additions$.delete(item$)
            edits$.push({start: item$.start, end: item$.end, text: names$.join(", ")})
        }
        editFormImport$(source$, syntax$, node$, removed$, promoted$, edits$)
    }
    for (const [item$, names$] of additions$) edits$.push({start: item$.end, end: item$.end, text: ", " + names$.join(", ")})
    for (const [anchor$, bindings$] of newBindings$) {
        const eol$ = source$.includes("\r\n") ? "\r\n" : "\n"
        const lines$ = importLines$(bindings$, publicImportStyle$(declarations$)).lines$.join(eol$)
        // Insert after the import's trailing comment, leaving file headers and directives first.
        if (!anchor$) {
            const at$ = Math.min(syntax$.program.body[0]?.start ?? block$.start, block$.start)
            edits$.push({start: at$, end: at$, text: lines$ + eol$ + eol$})
            continue
        }
        let at$ = anchor$.end
        for (const comment$ of anchor$.trailingComments ?? []) {
            if (comment$.start === block$.start || !/^[ \t]*$/.test(source$.slice(at$, comment$.start))) break
            at$ = comment$.end
        }
        const newline$ = /^[ \t]*\r?\n/.exec(source$.slice(at$))
        if (newline$) at$ += newline$[0].length
        edits$.push({start: at$, end: at$, text: (newline$ ? "" : eol$) + lines$ + eol$})
    }
    const result$ = apply$(source$, edits$)
    validateSourceSyntax$(result$)
    return result$
}

/** Metadata imports have one owner; unrelated manual bindings and side-effect imports keep their position. */
export function normalizeManagedImports$(source$: string, requiredImports$: string, file$: string, blockIndex$ = 0, previousSource$ = source$, preservePreviousSideEffects$ = true, omittedBindings$?: ReadonlySet<string>) {
    const block$ = sourceBlocks$(source$)[blockIndex$]
    if (!block$) throw new Error(`${file$}: managed import block is missing`)
    const start$ = block$.start, end$ = block$.contentEnd$
    const sourceImports$ = imports$(source$)
    const required$ = requiredImportBindings$(requiredImports$, file$)
    const used$ = sourceReferences$(source$)
    // A previous auto block can contain authoring-tool-managed helper imports.
    // Keep their exact bindings when generated classes or preserved custom code use them.
    const previousBlock$ = sourceBlocks$(previousSource$)[blockIndex$]
    const previousStart$ = previousBlock$?.start ?? -1, previousEnd$ = previousBlock$?.contentEnd$ ?? -1
    const previousImports$ = imports$(previousSource$)
    for (const declaration$ of previousImports$) for (const item$ of declaration$.specifiers) {
        const value$ = binding$(declaration$, item$)
        if (declaration$.start > previousStart$ && declaration$.end <= previousEnd$ && used$.has(value$.local) && !required$.has(value$.local)) required$.set(value$.local, value$)
    }
    const edits$: Edit$[] = []
    for (const declaration$ of sourceImports$) {
        if (declaration$.start > start$ && declaration$.end <= end$) {
            for (const item$ of declaration$.specifiers) {
                const value$ = binding$(declaration$, item$), owner$ = required$.get(value$.local)
                if (owner$ && !sameManagedImport$(owner$, value$, file$))
                    throw new Error(`${file$}: incompatible managed import ${value$.local}`)
                if (owner$ && !value$.type && owner$.imported === value$.imported && moduleKey$(owner$.module, file$) === moduleKey$(value$.module, file$)) owner$.type = false
            }
            continue
        }
        const retained$: Node$[] = []
        for (const item$ of declaration$.specifiers) {
            const value$ = binding$(declaration$, item$), owner$ = required$.get(value$.local)
            if (!owner$) {
                if (!omittedBindings$?.has(value$.local) || used$.has(value$.local)) retained$.push(item$)
                continue
            }
            if (!sameManagedImport$(owner$, value$, file$)) {
                throw new Error(`${file$}: ${value$.local} imports ${value$.imported} from ${value$.module}; expected ${owner$.imported} from ${owner$.module}`)
            }
            if (!value$.type && sourceImports$.some(candidate$ => !candidate$.specifiers.length &&
                    (candidate$.start > end$ && candidate$.start < declaration$.start || candidate$.start < start$ && candidate$.start > declaration$.start)) &&
                !previousImports$.some(candidate$ => candidate$.start > previousStart$ && candidate$.end <= previousEnd$ &&
                    moduleKey$(candidate$.source.value, file$) === moduleKey$(value$.module, file$) &&
                    (!candidate$.specifiers.length || candidate$.specifiers.some((item$: Node$) => !binding$(candidate$, item$).type))))
                throw new Error(`${file$}: moving ${value$.local} would cross a side-effect import; resolve import order before saving`)
            if (!value$.type) owner$.type = false
        }
        if (retained$.length === declaration$.specifiers.length) continue
        const named$ = retained$.filter(item$ => item$.type === "ImportSpecifier")
        const other$ = retained$.filter(item$ => item$.type !== "ImportSpecifier").map(item$ => text$(source$, item$))
        if (named$.length) other$.push(`{${named$.map(item$ => text$(source$, item$)).join(", ")}}`)
        edits$.push({start: declaration$.start, end: declaration$.end, text: retained$.length
            ? `import ${declaration$.importKind === "type" ? "type " : ""}${other$.join(", ")} from ${JSON.stringify(declaration$.source.value)};` : ""})
    }
    // An older generator wrote this single managed type import from the
    // package even in source checkouts. Keep authored imports and aliases.
    const mixed$ = previousImports$.some(node$ => node$.source.value.startsWith("src/platform/"))
    const styleImports$ = mixed$ ? previousImports$.filter(node$ => {
        if (node$.start <= previousStart$ || node$.end > previousEnd$ || node$.source.value !== "typeser" ||
            node$.importKind !== "type" || node$.specifiers.length !== 1) return true
        const named$ = binding$(node$, node$.specifiers[0])
        return named$.imported !== "ExchangePlanBinding$" || named$.local !== named$.imported
    }) : previousImports$
    const {lines$, modules$} = importLines$(required$.values(), publicImportStyle$(styleImports$))
    const sideEffects$ = new Set<string>()
    for (const [ownerSource$, declarations$, blockStart$, blockEnd$] of [
        [source$, sourceImports$, start$, end$],
        [previousSource$, preservePreviousSideEffects$ ? previousImports$ : [], previousStart$, previousEnd$],
    ] as const) for (const declaration$ of declarations$) {
        if (declaration$.specifiers.length || declaration$.start <= blockStart$ || declaration$.end > blockEnd$) continue
        const key$ = moduleKey$(declaration$.source.value, file$)
        if (sideEffects$.has(key$)) continue
        sideEffects$.add(key$)
        lines$.push(text$(ownerSource$, declaration$)); modules$.push(declaration$.source.value)
    }
    const order$ = new Map<string, number>()
    for (const declaration$ of previousImports$) {
        const key$ = moduleKey$(declaration$.source.value, file$)
        if (!order$.has(key$)) order$.set(key$, order$.size)
    }
    const orderedLines$ = lines$.map((text$, index$) => ({text$, index$, order$: order$.get(moduleKey$(modules$[index$], file$)) ?? Infinity}))
        .sort((a$, b$) => a$.order$ - b$.order$ || a$.index$ - b$.index$).map(line$ => line$.text$)
    const inner$ = source$.slice(block$.contentStart$, end$)
    const remainder$ = apply$(inner$, imports$(inner$).map(node$ => ({start: node$.start, end: node$.end, text: ""}))).trim()
    edits$.push({start: block$.contentStart$, end: end$, text: "\n" + orderedLines$.join("\n") + (remainder$ ? "\n\n" + remainder$ : "") + "\n"})
    const normalized$ = apply$(source$, edits$)
    validateSourceSyntax$(normalized$)
    return normalized$
}

export function replaceSourceBlocks$(source$: string, replacements$: readonly string[]) {
    const blocks$ = sourceBlocks$(source$)
    if (blocks$.length !== replacements$.length) throw new Error("Wrong number of managed source blocks")
    const result$ = apply$(source$, blocks$.map((block$, index$) => ({start: block$.contentStart$,
        end: block$.contentEnd$, text: "\n" + replacements$[index$] + "\n"})))
    ast$(result$)
    return result$
}

/** Replace the actual top-level initializer declaration; nested braces and literal text are opaque. */
export function replaceSourceFunction$(source$: string, name$: string, replacement$: string) {
    const declarations$ = ast$(source$).program.body.flatMap((node$: Node$) => {
        const declaration$ = node$.type === "ExportNamedDeclaration" ? node$.declaration : node$
        return declaration$?.type === "FunctionDeclaration" && declaration$.id?.name === name$ ? [declaration$ as Node$] : []
    })
    if (declarations$.length !== 1) throw new Error(`Initializer ${name$} must have exactly one declaration in the controlled block`)
    const declaration$ = declarations$[0]
    if (declaration$.params.length || declaration$.async || declaration$.generator) throw new Error(`Initializer ${name$} must be a synchronous function without parameters`)
    const next$ = ast$(replacement$).program.body
    if (next$.length !== 1 || next$[0].type !== "FunctionDeclaration" || next$[0].id?.name !== name$) throw new Error(`Invalid replacement initializer ${name$}`)
    return apply$(source$, [{start: declaration$.start, end: declaration$.end, text: replacement$}])
}

/** Resolve property-name literals in the typed Dynamic View row shape, not matching text in SQL/messages. */
export function dynamicViewFieldsSource$(source$: string, fields$: readonly {field$: string, source_field$?: string}[]) {
    const rows$: Map<string, Node$>[] = []
    const collect$ = (node$: Node$) => {
        const array$ = unwrap$(node$)
        if (array$.type !== "ArrayExpression") throw new Error("Dynamic View fields must serialize to an ordered row array")
        for (const element$ of array$.elements) {
            const row$ = properties$(element$)
            rows$.push(row$)
            const children$ = row$.get("_r")
            if (children$) collect$(children$.value)
        }
    }
    collect$(parseExpression(source$, {plugins: ["typescript", "jsx"]}) as unknown as Node$)
    if (rows$.length !== fields$.length) throw new Error("Dynamic View serialization must contain every result-field row")
    const edits$: Edit$[] = []
    fields$.forEach((field$, index$) => {
        if (!field$.field$) return
        const row$ = rows$[index$].get("field$")
        if (!row$) throw new Error(`Dynamic View result field ${field$.field$} is missing its serialized row`)
        const fieldProperties$ = properties$(row$.value)
        for (const property$ of ["field$", "source_field$"] as const) {
            const name$ = field$[property$]
            if (!name$) continue
            if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name$)) throw new Error(`Dynamic View result field ${JSON.stringify(name$)} is not a TypeScript property name`)
            const value$ = fieldProperties$.get(property$)?.value as Node$ | undefined
            if (value$?.type !== "StringLiteral" || value$.value !== name$) {
                throw new Error(`Dynamic View result field ${name$} is missing ${property$} from its TypeScript serialization`)
            }
            edits$.push({start: value$.start, end: value$.end, text: `keyNames$.${name$} as ${JSON.stringify(name$)}`})
        }
    })
    return apply$(source$, edits$)
}

type IdentityEntry$<T> = {key$: T, name$: string, code$: number, reserved$?: number, file$?: string, line$?: number}
type SourcePosition$ = {file: string, line: number, entity: string}

type IdentityLocation$ = Pick<IdentityEntry$<unknown>, "name$" | "file$" | "line$">

function identityError$(message$: string, code: string, entry$: IdentityLocation$, value?: number, related$?: IdentityLocation$) {
    const position$ = (item$: IdentityLocation$) => ({entity: item$.name$, file: item$.file$, line: item$.line$})
    return Object.assign(new Error(message$), {diagnostic$: {code, ...position$(entry$), value,
        related: related$ && position$(related$)}})
}

export function planIdentityCodes$<T>(entries$: readonly IdentityEntry$<T>[], floor$: number, limit$: number, blocked$ = new Set<number>()) {
    const used$ = new Map<number, IdentityEntry$<T>>(), assignments$ = new Map<T, number>()
    let maximum$ = floor$
    for (const entry$ of entries$) {
        const code$ = entry$.code$ || entry$.reserved$ || 0
        if (!Number.isInteger(code$) || (code$ < 0 && entry$.reserved$ !== code$) || Math.abs(code$) > limit$ || entry$.reserved$ !== undefined && code$ !== entry$.reserved$ ||
            floor$ === 100 && code$ === 1 && entry$.reserved$ !== 1)
            throw identityError$(`${entry$.name$}: invalid code$ ${code$}`, "INVALID_CODE", entry$, code$)
        if (!code$) continue
        const previous$ = used$.get(code$)
        if (previous$) throw identityError$(`${entry$.name$} and ${previous$.name$} duplicate code$ ${code$}`, "DUPLICATE_CODE", entry$, code$, previous$)
        used$.set(code$, entry$); maximum$ = Math.max(maximum$, code$)
        if (!entry$.code$) assignments$.set(entry$.key$, code$)
    }
    for (const entry$ of entries$) {
        if (entry$.code$ || assignments$.has(entry$.key$)) continue
        do maximum$++; while (used$.has(maximum$) || blocked$.has(maximum$))
        if (maximum$ > limit$) throw identityError$("Metadata identity range exhausted", "IDENTITY_RANGE_EXHAUSTED", entry$)
        assignments$.set(entry$.key$, maximum$); used$.set(maximum$, entry$)
    }
    return assignments$
}

// Only follow literal lists in the forms registry and children$ hooks. Leave computed
// registrations to materialization, without evaluating any application code.
function registrationItems$(value$: Node$): Node$[] {
    let list$ = unwrap$(value$)
    if (list$.type === "ArrowFunctionExpression" || list$.type === "FunctionExpression") {
        list$ = list$.body
        if (list$.type === "BlockStatement") {
            const returns$ = list$.body.filter((item$: Node$) => item$.type === "ReturnStatement")
            if (returns$.length !== 1 || !returns$[0].argument) return []
            list$ = returns$[0].argument
        }
        list$ = unwrap$(list$)
    }
    return list$.type === "ArrayExpression" ? list$.elements.filter(Boolean).map(unwrap$) : []
}

type ModelReference$ = {name$: string, module$?: string}
type ModelIndex$ = {
    imports$: ReadonlyMap<string, ReadonlyMap<string, string>>
    exports$: Map<string, ReturnType<typeof modelExports$>>
}

function modelReference$(node$: Node$, bindings$: ReadonlyMap<string, ImportBinding$>): ModelReference$ | undefined {
    if (node$.type === "Identifier") {
        const binding$ = bindings$.get(node$.name)
        if (!binding$?.type && !binding$?.namespace) return {module$: binding$?.module, name$: binding$?.imported ?? node$.name}
    } else if (node$.type === "MemberExpression" && !node$.computed && node$.object.type === "Identifier") {
        const binding$ = bindings$.get(node$.object.name)
        if (binding$?.namespace && !binding$.type) return {module$: binding$.module, name$: node$.property.name}
    }
}

function modelExports$(statements$: Node$[], bindings$: ReadonlyMap<string, ImportBinding$>) {
    const named$ = new Map<string, ModelReference$>(), stars$: string[] = []
    for (const statement$ of statements$) {
        if (statement$.exportKind === "type") continue
        if (statement$.type === "ExportAllDeclaration") stars$.push(statement$.source.value)
        if (statement$.type !== "ExportNamedDeclaration") continue
        const declaration$ = statement$.declaration
        // Explicit value exports shadow a star even when they are not classes.
        if (declaration$?.type === "ClassDeclaration" || declaration$?.type === "FunctionDeclaration") {
            const name$ = declaration$.id.name
            named$.set(name$, {name$})
        } else if (declaration$?.type === "VariableDeclaration") {
            for (const item$ of declaration$.declarations) if (item$.id.type === "Identifier")
                named$.set(item$.id.name, {name$: item$.id.name})
        }
        for (const item$ of statement$.specifiers) {
            if (item$.type !== "ExportSpecifier" || item$.exportKind === "type") continue
            const ref$ = statement$.source
                ? {module$: statement$.source.value, name$: item$.local.name ?? item$.local.value}
                : modelReference$(item$.local, bindings$)
            if (ref$) named$.set(item$.exported.name ?? item$.exported.value, ref$)
        }
    }
    return {named$, stars$, classes$: new Set<string>(classes$(statements$).map(node$ => node$.id.name))}
}

// Follow only the local edges already checked by the source walker. A named export
// takes precedence over stars. Multiple paths must agree on the same declaration.
function registeredClass$(start$: {file$: string, ref$: ModelReference$}, {imports$, exports$}: ModelIndex$) {
    const pending$ = [start$], seen$ = new Map<string, Set<string>>()
    let found$: {file$: string, name$: string} | undefined
    for (const {file$, ref$} of pending$) {
        const {name$, module$} = ref$
        if (!module$) {
            if (found$ && (found$.file$ !== file$ || found$.name$ !== name$)) return
            found$ = {file$, name$}
            continue
        }
        const target$ = imports$.get(file$)?.get(module$)
        if (!target$) continue
        const names$ = seen$.get(target$) ?? new Set<string>()
        if (names$.has(name$)) continue
        names$.add(name$)
        seen$.set(target$, names$)
        const moduleExports$ = exports$.get(target$)
        if (!moduleExports$) continue
        const next$ = moduleExports$.named$.get(name$)
        if (next$) pending$.push({file$: target$, ref$: next$})
        else if (name$ !== "default") for (const source$ of moduleExports$.stars$)
            pending$.push({file$: target$, ref$: {module$: source$, name$}})
    }
    if (found$ && exports$.get(found$.file$)?.classes$.has(found$.name$)) return found$
}

/** Plan literal code$ edits over the complete current configuration source set, never stale runtime metadata. */
export function completeSourceIdentities$(sources$: ReadonlyMap<string, string>, observe$?: {
    draft$: (position$: SourcePosition$) => void, declaration$: (position$: SourcePosition$) => void
    model$?: ModelIndex$ & {forms$: string}
    checkDeclarations$?: boolean
}) {
    const records$: {file$: string, name$: string, base$: string, spec$: Map<string, Node$>, code$: Node$, codeValue$: number, sourceOnly$: boolean}[] = []
    const edits$ = new Map<string, Edit$[]>()
    const aliases$ = new Map<string, Map<string, string>>()
    const model$ = observe$?.model$
    const checkDeclarations$ = !!model$ && observe$?.checkDeclarations$ !== false
    const registrations$: {file$: string, ref$: ModelReference$}[] = []
    const required$ = new Map<string, Set<string>>()
    const requireClass$ = (file$: string, name$: string) => {
        const names$ = required$.get(file$) ?? new Set<string>()
        names$.add(name$)
        required$.set(file$, names$)
    }
    const incomplete$: {file$: string, class$: Node$, field$?: Node$}[] = []
    for (const [file$, source$] of sources$) {
        const statements$: Node$[] = ast$(source$).program.body
        const importNodes$ = statements$.filter(node$ => node$.type === "ImportDeclaration")
        const imported$ = new Map<string, string>()
        const bindings$ = new Map<string, ImportBinding$>()
        for (const declaration$ of importNodes$) for (const item$ of declaration$.specifiers) {
            const alias$ = binding$(declaration$, item$)
            imported$.set(alias$.local, alias$.imported)
            if (!alias$.type || !bindings$.has(alias$.local)) bindings$.set(alias$.local, alias$)
        }
        aliases$.set(file$, imported$)
        if (model$) model$.exports$.set(file$, modelExports$(statements$, bindings$))
        const register$ = (value$: Node$) => {
            for (const item$ of registrationItems$(value$)) {
                const ref$ = modelReference$(item$, bindings$)
                if (ref$) registrations$.push({file$, ref$})
            }
        }
        if (checkDeclarations$ && file$ === model$.forms$) for (const statement$ of statements$) {
            const node$ = statement$.type === "ExportNamedDeclaration" ? statement$.declaration : statement$
            if (node$?.type === "VariableDeclaration") for (const item$ of node$.declarations)
                if (item$.id.name === "forms" && item$.init) register$(item$.init)
        }
        for (const class$ of classes$(statements$)) {
            const base$ = imported$.get(class$.superClass?.name) ?? class$.superClass?.name
            const declaration$ = class$.body.body.find((node$: Node$) => key$(node$) === "spec_$" &&
                (!checkDeclarations$ || !node$.computed || node$.key.type === "StringLiteral"))
            if (checkDeclarations$ && (!declaration$ || !declaration$.static || declaration$.type !== "ClassProperty")) {
                const parent$ = class$.superClass && modelReference$(class$.superClass, bindings$)
                if (parent$?.name$ === "md_metadata" && parent$.module$ && moduleKey$(parent$.module$, file$) === "typeser")
                    requireClass$(file$, class$.id.name)
                incomplete$.push({file$, class$, field$: declaration$})
                continue
            }
            if (!declaration$) continue
            observe$?.declaration$({file: file$, line: declaration$.loc.start.line, entity: class$.id.name})
            const invalid$ = (message$: string, node$ = declaration$) => identityError$(message$, "INVALID_DECLARATION",
                {file$, line$: node$.loc.start.line, name$: class$.id.name})
            if (!declaration$.value) throw invalid$(`${file$}: ${class$.id.name} requires a literal spec_$`)
            let specNode$ = unwrap$(declaration$.value)
            const sourceOnly$ = specNode$.type === "CallExpression" && importNodes$.some(node$ =>
                packageImport$(node$.source.value) === "typeser" && node$.specifiers.some((item$: Node$) => {
                    const b$ = binding$(node$, item$)
                    return !b$.type && b$.imported === "registerType" && b$.local === specNode$.callee.name
                }))
            if (sourceOnly$) {
                if (specNode$.arguments.length !== 2 || specNode$.arguments[0].type !== "ThisExpression" ||
                    unwrap$(specNode$.arguments[1]).type !== "ObjectExpression") {
                    throw invalid$(`${file$}: ${class$.id.name} requires registerType(this, literal spec)`)
                }
                specNode$ = specNode$.arguments[1]
            }
            if (checkDeclarations$ && unwrap$(specNode$).type !== "ObjectExpression")
                throw invalid$(class$.id.name + " requires a literal spec_$")
            const spec$ = properties$(specNode$), static$ = spec$.get("staticFieldValues$")
            const children$ = spec$.get("children$")
            if (checkDeclarations$ && children$) register$(children$.value)
            // Runtime wrappers (for example Decoration) inherit their platform
            // identity. A retained registerType spec without an own code$ is not
            // a configuration draft and must never enter the identity planner.
            if (sourceOnly$ && (!static$ || !properties$(static$.value).has("code$"))) continue
            if (!static$) throw invalid$(`${file$}: ${class$.id.name} has no staticFieldValues$`)
            const expression$ = properties$(static$.value).get("code$")?.value
            const code$ = expression$ && unwrap$(expression$)
            const sharedScalar$ = sourceOnly$ && base$ === "md_scalars" && class$.body.body.some((item$: Node$) =>
                item$.static && key$(item$) === "shared_domain_$" && item$.value?.type === "BooleanLiteral" && item$.value.value === true)
            const negative$ = sharedScalar$ && code$?.type === "UnaryExpression" && code$.operator === "-" && code$.argument.type === "NumericLiteral"
            if (!code$ || (!negative$ && code$.type !== "NumericLiteral")) throw invalid$(`${file$}: ${class$.id.name}.code$ must be a literal (0 for a draft)`, code$ ?? static$)
            const codeValue$ = negative$ ? -code$.argument.value : code$.value
            if (sourceOnly$ && !codeValue$) throw invalid$(`${file$}: ${class$.id.name} requires an explicit source-only identity`, code$)
            records$.push({file$, name$: class$.id.name, base$, spec$, code$, codeValue$, sourceOnly$})
        }
    }
    // Registration may follow the declaration, even in another module or a cycle.
    if (checkDeclarations$ && incomplete$.length) for (const entry$ of registrations$) {
        const target$ = registeredClass$(entry$, model$)
        if (target$) requireClass$(target$.file$, target$.name$)
    }
    for (const {file$, class$, field$} of incomplete$) {
        const entity = class$.id.name
        if (!required$.get(file$)?.has(entity)) continue
        const line = (field$ ?? class$).loc.start.line
        const message = entity + (field$ && !field$.static ? ".spec_$ is not static." : " is missing its own static spec_$ field.")
        throw Object.assign(new Error(message), {diagnostic$: {code: "INVALID_DECLARATION", file: file$, line, entity, message,
            next: "Declare static spec_$ on this class with its own literal metadata object. Preserve existing IDs."}})
    }
    type SourceEntry$ = IdentityEntry$<Node$> & {file$: string}
    const assign$ = (entries$: SourceEntry$[], floor$: number, limit$: number) => {
        const assignments$ = planIdentityCodes$(entries$.map(entry$ => ({...entry$, line$: entry$.key$.loc.start.line})), floor$, limit$)
        for (const {file$, key$: node$, name$} of entries$) {
            const code$ = assignments$.get(node$)
            if (code$ === undefined) continue
            observe$?.draft$({file: file$, line: node$.loc.start.line, entity: name$})
            const list$ = edits$.get(file$) ?? []; edits$.set(file$, list$)
            list$.push({start: node$.start, end: node$.end, text: String(code$)})
        }
        return assignments$
    }
    const classPlan$ = assign$(records$.map(record$ => ({key$: record$.code$, file$: record$.file$, name$: record$.name$, code$: record$.codeValue$,
        reserved$: record$.codeValue$ < 0 ? record$.codeValue$ : record$.name$ === "app_user" && record$.base$ === "md_catalog" ? 1 : undefined})), 100, 0xFEFF)
    const sourceName$ = (file$: string, local$: string) => aliases$.get(file$)?.get(local$) ?? local$
    type SourceClass$ = typeof records$[number]
    const inspect$ = (record$: SourceClass$) => observe$?.declaration$({
        file: record$.file$, line: record$.code$.loc.start.line, entity: record$.name$
    })
    const byName$ = new Map(records$.map(record$ => [record$.name$, record$]))
    const ancestry$ = (record$: SourceClass$): SourceClass$[] => {
        const chain$: SourceClass$[] = []
        for (let current$: SourceClass$ | undefined = record$; current$; current$ = byName$.get(current$.base$)) {
            if (chain$.includes(current$)) throw new Error("Cyclic source inheritance: " + current$.name$)
            chain$.push(current$)
        }
        return chain$
    }
    const property$ = (chain$: SourceClass$[], section$: string, name$: string) => {
        for (const owner$ of chain$) {
            const sectionNode$ = owner$.spec$.get(section$)
            const value$ = sectionNode$ && properties$(sectionNode$.value).get(name$)?.value
            if (value$) return {file$: owner$.file$, node$: unwrap$(value$)}
        }
    }
    // Compare the effective fields, including inherited declarations and import aliases.
    for (const record$ of records$) {
        inspect$(record$)
        const chain$ = ancestry$(record$)
        if (!chain$.some(owner$ => owner$.base$ === "md_document")) continue
        const period$ = property$(chain$, "staticFieldValues$", "codes_periodicity$")
        if (period$?.node$.type !== "MemberExpression" || !period$.node$.object.name) continue
        const containerName$ = sourceName$(period$.file$, period$.node$.object.name)
        if (containerName$ === "sys_codes_periodicity") continue
        const container$ = byName$.get(containerName$)
        const containers$ = container$ ? ancestry$(container$) : []
        const memberName$ = period$.node$.property.name ?? period$.node$.property.value
        const member$ = property$(containers$, "values$", memberName$)
        const name$ = containerName$ + "." + memberName$
        if (!member$ || !containers$.some(type$ => type$.base$ === "md_document_numerator"))
            throw new Error(record$.name$ + ": document numerator " + name$ + " is unavailable")
        const sourceType$ = properties$(member$.node$).get("code_type$")?.value
        const code$ = property$(chain$, "instanceFields$", "code$")
        const field$ = code$?.node$
        const fieldType$ = field$ && properties$(field$.type === "CallExpression" ? field$.arguments[0] : field$).get("type")?.value
        const expected$ = sourceType$?.name && sourceName$(member$.file$, sourceType$.name)
        const actual$ = code$ && fieldType$?.name && sourceName$(code$.file$, fieldType$.name)
        if (!expected$ || actual$ !== expected$) throw new Error(record$.name$ + ": document numerator " + name$ +
            " requires " + (expected$ || "<missing>") + ", document code$ has type " + (actual$ || "<missing>"))
    }
    const persistent$ = (record$: SourceClass$) => ancestry$(record$).some(owner$ =>
        ["md_persistent", "md_catalog", "md_document", "md_enum", "md_characteristic_type_plan", "md_exchange_plan", "md_chart_of_accounts"].includes(owner$.base$))
    const predefined$ = new Map<string, string>()
    for (const record$ of records$) {
        inspect$(record$)
        const part$ = record$.spec$.get("values$")
        if (record$.base$ === "md_settings" && part$ && properties$(part$.value).size !== 1) {
            throw new Error(`${record$.name$}: Settings requires exactly one value`)
        }
        if (!part$ || !persistent$(record$)) continue
        const type$ = record$.codeValue$ || classPlan$.get(record$.code$)!
        for (const [name$, value$] of properties$(part$.value)) {
            const ref$ = properties$(value$.value).get("ref$")?.value
            if (!ref$) throw new Error(`${record$.name$}.${name$}: missing predefined ref$`)
            let number$: number | undefined, guid$: string | undefined
            if (ref$.type === "NumericLiteral") number$ = ref$.value
            else if (ref$.type === "StringLiteral" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(ref$.value)) {
                const hex$ = ref$.value.replaceAll("-", "")
                if (!record$.codeValue$) throw new Error(`${record$.name$}.${name$}: draft type requires a compact numeric ref$`)
                if (parseInt(hex$.slice(-4), 16) !== type$) throw new Error(`${record$.name$}.${name$}: invalid typed predefined ref$`)
                if (hex$.startsWith("0".repeat(23))) number$ = parseInt(hex$.slice(23, 28), 16)
                else guid$ = hex$
            } else throw new Error(`${record$.name$}.${name$}: ref$ must be a compact number or literal typed GUID`)
            if (number$ !== undefined && (!Number.isInteger(number$) || number$ < 0 || number$ > 0xFFFFF)) throw new Error(`Invalid predefined ref$: ${record$.name$}.${name$}`)
            const id$ = guid$ ?? type$ + ":" + number$
            if (predefined$.has(id$)) throw new Error(`Duplicate predefined ref$: ${predefined$.get(id$)} / ${record$.name$}.${name$}`)
            predefined$.set(id$, record$.name$ + "." + name$)
        }
    }
    const operationCodes$: SourceEntry$[] = []
    for (const record$ of records$) {
        inspect$(record$)
        if (record$.sourceOnly$) continue
        for (const group$ of ["instanceFields$", ...(["md_trigger", "md_api_operation", "md_document_numerator"].includes(record$.base$) ? ["values$"] : [])]) {
            const part$ = record$.spec$.get(group$); if (!part$) continue
            const entries$ = [...properties$(part$.value)].flatMap(([name$, property$]) => {
                let value$ = unwrap$(property$.value)
                if (group$ === "instanceFields$") {
                    if (value$.type === "CallExpression") {
                        if (sourceName$(record$.file$, value$.callee.object?.name) === "attr_standard") return []
                        value$ = value$.arguments[0]
                    } else if (sourceName$(record$.file$, properties$(value$).get("role")?.value.name) === "attr_standard") return []
                }
                const code$ = properties$(value$).get("code$")?.value
                const name = `${record$.name$}.${name$}`
                if (!code$ || unwrap$(code$).type !== "NumericLiteral") throw identityError$(`${name}.code$ must be a literal`, "INVALID_DECLARATION",
                    {name$: name, file$: record$.file$, line$: (code$ ?? property$).loc.start.line})
                return [{key$: unwrap$(code$), file$: record$.file$, name$: name, code$: unwrap$(code$).value as number}]
            })
            if (group$ === "values$") operationCodes$.push(...entries$)
            else assign$(entries$, 0, 0x7FFFFFFF)
        }
    }
    assign$(operationCodes$, 0, 0x7FFFFFFF)
    return new Map([...sources$].map(([file$, source$]) => [file$, apply$(source$, edits$.get(file$) ?? [])]))
}

export function sourceModulePaths$(source$: string) { return imports$(source$).map(node$ => node$.source.value as string) }
export function sourceModuleReferences$(source$: string): {module: string, line: number}[] {
    return ast$(source$).program.body.flatMap((node$: Node$) =>
        ["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration"].includes(node$.type) && node$.source
            ? [{module: node$.source.value, line: node$.source.loc.start.line}] : [])
}
export function normalizeAuthoringImports$(source$: string, file$: string, sources$: ReadonlyMap<string, string>, model$?: ModelIndex$) {
    const block$ = sourceMdBlockContents$(source$)[0]
    const form$ = /^(.*\/)?forms\/[^/]+\.tsx?$/.exec(file$.replaceAll("\\", "/"))
    if (block$ === undefined) {
        // A helper beside a form may have no markers. An indexed form must have its class block.
        if (form$) {
            const indexPath$ = (form$[1] ?? "") + "md-forms.tsx"
            const indexSource$ = sources$.get(indexPath$)
            if (indexSource$ && sourceModulePaths$(indexSource$).some(module$ => moduleKey$(module$, indexPath$) === moduleKey$(file$, file$))) {
                formMetadataSource$(source$, file$)
            }
        }
        return source$
    }
    const managed$ = form$ ? [] : imports$(block$)
    const required$ = managed$.map(node$ => text$(block$, node$))
    const own$ = new Set(classes$(source$).map(node$ => node$.id.name))
    const names$ = sourceReferences$(source$)
    const catalog$ = new Map<string, string>()
    for (const [module$, text$] of sources$) {
        const classNames$ = model$?.exports$.get(module$)?.classes$ ?? classes$(text$).map(node$ => node$.id.name)
        for (const name$ of classNames$) catalog$.set(name$, module$)
    }
    // A verified import is already in the managed block. A name-only catalog
    // lookup must not add a second import from the implementation or a namesake.
    const resolved$ = new Set<string>()
    if (model$) for (const node$ of managed$) for (const item$ of node$.specifiers) {
        const b$ = binding$(node$, item$)
        if (b$.type || b$.namespace || !model$.imports$.get(file$)?.has(b$.module)) continue
        if (registeredClass$({file$, ref$: {module$: b$.module, name$: b$.imported}}, model$)) resolved$.add(b$.local)
    }
    for (const [name$, module$] of catalog$) {
        if (module$ !== file$ && names$.has(name$) && !own$.has(name$) && !resolved$.has(name$)) required$.push(`import {${name$}} from "${relativeImportPath$(file$, module$.replace(/\.tsx?$/, ""))}";`)
    }
    if (form$) return normalizeFormImports$(source$, required$.join("\n"), file$)
    for (const node$ of imports$(source$)) {
        for (const item$ of node$.specifiers) {
            const b$ = binding$(node$, item$), module$ = catalog$.get(b$.imported)
            if (module$ && !resolved$.has(b$.local)) {
                required$.push(`import ${b$.type ? "type " : ""}{${importSpecifierText$(b$)}} from "${relativeImportPath$(file$, module$.replace(/\.tsx?$/, ""))}";`)
            }
        }
        if (/^src\/platform\/(?:(?:types\/types|ui\/contracts\/types-ui|metadata\/metadata|metadata\/tree-wrappers|runtime\/impl-ref)(?:\.tsx?)?$|query\/)/.test(node$.source.value)) required$.push(text$(source$, node$))
    }
    return normalizeManagedImports$(source$, required$.join("\n"), file$)
}
