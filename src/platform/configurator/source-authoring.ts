import {parse, parseExpression} from "@babel/parser"

// AST shapes are confined to the source tool; no runtime metadata is reconstructed here.
type Node$ = {type: string, start: number, end: number, [key: string]: any}
type Edit$ = {start: number, end: number, text: string}

function ast$(source$: string): Node$ {
    const parsed$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"], errorRecovery: true})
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

export type SourceReferenceAnalysis$ = {
    readonly values$: ReadonlySet<string>
    readonly types$: ReadonlySet<string>
    readonly topLevelValues$: ReadonlyMap<string, "local" | "exported" | "imported">
}

function analyzeSourceReferences$(roots$: readonly {readonly syntax$: Node$, readonly omitted$?: ReturnType<typeof sourceBlocks$>}[]): SourceReferenceAnalysis$ {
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
    return {values$, types$, topLevelValues$}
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
function classes$(source$: string): Node$[] {
    return ast$(source$).program.body.flatMap((node$: Node$) => {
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

/** Preserve authored members and hooks while replacing the metadata-owned declarations. */
export function preserveClassExtensions$(previous$: string, generated$: string, oldNames$ = new Map<string, string>(),
    excludedStaticHooks$?: ReadonlySet<string>, generatedOnly$?: ReadonlySet<string>) {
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
        for (const member$ of oldClass$.body.body) {
            if (key$(member$) === "templates_$" && member$.static && member$.kind === "get") continue
            if (owned$.has(key$(member$)) && member$.type.includes("Method")) throw new Error(nextClass$.id.name + '.' + key$(member$) + ': authored method overrides metadata')
        }
        const members$ = oldClass$.body.body.filter((node$: Node$) => !owned$.has(key$(node$)))
        for (const member$ of members$) {
            if (nextMembers$.has(key$(member$))) throw new Error(`${nextClass$.id.name}.${key$(member$)} conflicts with generated metadata`)
        }
        if (members$.length) edits$.push(appendBeforeClosingBrace$(generated$, nextClass$.body.end - 1,
            members$.map((node$: Node$) => authored$(node$).text$), ""))
        const missing$: string[] = []
        for (const name$ of ["static$", "instance$"]) {
            const oldPart$ = oldParts$.get(name$)
            if (!oldPart$) continue
            const nextPart$ = nextParts$.get(name$)
            let retained$ = authored$(oldPart$).text$
            if (nextPart$ || name$ === "static$" && excludedStaticHooks$?.size) {
                const oldObject$ = object$(oldPart$.value)
                const required$ = nextPart$ ? properties$(nextPart$.value) : new Map<string, Node$>()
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
        if (oldClass$.id.name !== nextClass$.id.name && (members$.length || oldParts$.has("static$") || oldParts$.has("instance$"))) {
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
        imported: item$.type === "ImportSpecifier" ? item$.imported.name ?? item$.imported.value : item$.type,
        type: declaration$.importKind === "type" || item$.importKind === "type"}
}

/** Form dependencies come from the selected site and declared imports, not from its message/JSX text. */
export function projectSiteFormImports$(source$: string, file$: string, mainFile$: string, siteModule$: string,
    siteClasses$: readonly string[], generatedImports$: string) {
    const block$ = sourceBlocks$(source$)[0]
    if (!block$) throw new Error(`${file$}: managed import block is missing`)
    const required$ = [generatedImports$]
    const edits$: Edit$[] = []
    for (const declaration$ of imports$(source$)) {
        if (moduleKey$(declaration$.source.value, file$) === moduleKey$(mainFile$, file$)) {
            edits$.push({start: declaration$.source.start, end: declaration$.source.end, text: JSON.stringify(siteModule$)})
        } else if (declaration$.start >= block$.contentStart$ && declaration$.end <= block$.contentEnd$ && declaration$.specifiers.length) {
            required$.push(text$(source$, declaration$))
        }
    }
    if (siteClasses$.length) required$.push(`import {${[...new Set(siteClasses$)].sort().join(", ")}} from ${JSON.stringify(siteModule$)};`)
    // Retained aliases/types and any genuinely missing imports must also resolve against the site.
    return {source$: apply$(source$, edits$), imports$: required$.join("\n")}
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

function sameManagedImport$(owner$: ReturnType<typeof binding$>, candidate$: ReturnType<typeof binding$>, file$: string) {
    return owner$.imported === candidate$.imported && (
        moduleKey$(owner$.module, file$) === moduleKey$(candidate$.module, file$) ||
        isCompatibleWrapperTypeAlias$(owner$, candidate$, file$)
    )
}

/** Metadata imports have one owner; unrelated manual bindings and side-effect imports keep their position. */
export function normalizeManagedImports$(source$: string, requiredImports$: string, file$: string, blockIndex$ = 0, previousSource$ = source$, preservePreviousSideEffects$ = true, omittedBindings$?: ReadonlySet<string>) {
    const block$ = sourceBlocks$(source$)[blockIndex$]
    if (!block$) throw new Error(`${file$}: managed import block is missing`)
    const start$ = block$.start, end$ = block$.contentEnd$
    const sourceImports$ = imports$(source$)
    const required$ = new Map<string, ReturnType<typeof binding$>>()
    for (const declaration$ of imports$(requiredImports$)) for (const item$ of declaration$.specifiers) {
        const value$ = binding$(declaration$, item$), old$ = required$.get(value$.local)
        if (old$) {
            if (isCompatibleWrapperTypeAlias$(old$, value$, file$)) {
                required$.set(value$.local, {...old$, type: value$.type && old$.type})
                continue
            }
            if (isCompatibleWrapperTypeAlias$(value$, old$, file$)) {
                required$.set(value$.local, {...value$, type: value$.type && old$.type})
                continue
            }
            if (moduleKey$(old$.module, file$) !== moduleKey$(value$.module, file$) || old$.imported !== value$.imported) {
                throw new Error(`${file$}: incompatible generated import ${value$.local}`)
            }
        }
        required$.set(value$.local, {...value$, type: value$.type && (old$?.type ?? true)})
    }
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
    const groups$ = new Map<string, {module$: string, type$: boolean, names$: string[], index$: number}>()
    const lines$: string[] = []
    const modules$: string[] = []
    const publicImports$ = import.meta.env?.TYPESER_PACKAGE_IMPORTS === "true" ||
        previousImports$.some(node$ => node$.source.value === "typeser" || node$.source.value.startsWith("typeser/"))
    for (const value$ of required$.values()) {
        if (publicImports$) value$.module = packageImport$(value$.module)
        if (value$.imported.startsWith("Import")) {
            const name$ = value$.imported === "ImportDefaultSpecifier" ? value$.local : '* as ' + value$.local
            lines$.push('import ' + (value$.type ? 'type ' : '') + name$ + ' from ' + JSON.stringify(value$.module) + ';')
            modules$.push(value$.module)
            continue
        }
        const id$ = value$.module + ':' + value$.type
        let group$ = groups$.get(id$)
        if (!group$) { group$ = {module$: value$.module, type$: value$.type, names$: [], index$: lines$.length}; groups$.set(id$, group$); lines$.push(""); modules$.push(value$.module) }
        group$.names$.push(value$.imported + (value$.imported === value$.local ? '' : ' as ' + value$.local))
    }
    for (const group$ of groups$.values()) lines$[group$.index$] = 'import ' + (group$.type$ ? 'type ' : '') + '{' + group$.names$.join(', ') + '} from ' + JSON.stringify(group$.module$) + ';'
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

export function planIdentityCodes$<T>(entries$: readonly {key$: T, name$: string, code$: number, reserved$?: number}[], floor$: number, limit$: number, blocked$ = new Set<number>()) {
    const used$ = new Map<number, string>(), assignments$ = new Map<T, number>()
    let maximum$ = floor$
    for (const entry$ of entries$) {
        const code$ = entry$.code$ || entry$.reserved$ || 0
        if (!Number.isInteger(code$) || (code$ < 0 && entry$.reserved$ !== code$) || Math.abs(code$) > limit$ || entry$.reserved$ !== undefined && code$ !== entry$.reserved$ ||
            floor$ === 100 && code$ === 1 && entry$.reserved$ !== 1) throw new Error(`${entry$.name$}: invalid code$ ${code$}`)
        if (!code$) continue
        if (used$.has(code$)) throw new Error(`${entry$.name$} and ${used$.get(code$)} duplicate code$ ${code$}`)
        used$.set(code$, entry$.name$); maximum$ = Math.max(maximum$, code$)
        if (!entry$.code$) assignments$.set(entry$.key$, code$)
    }
    for (const entry$ of entries$) {
        if (entry$.code$ || assignments$.has(entry$.key$)) continue
        do maximum$++; while (used$.has(maximum$) || blocked$.has(maximum$))
        if (maximum$ > limit$) throw new Error("Metadata identity range exhausted")
        assignments$.set(entry$.key$, maximum$); used$.set(maximum$, entry$.name$)
    }
    return assignments$
}

/** Plan literal code$ edits over the complete current configuration source set, never stale runtime metadata. */
export function completeSourceIdentities$(sources$: ReadonlyMap<string, string>) {
    const records$: {file$: string, name$: string, base$: string, spec$: Map<string, Node$>, code$: Node$, codeValue$: number, sourceOnly$: boolean}[] = []
    const edits$ = new Map<string, Edit$[]>()
    const aliases$ = new Map<string, Map<string, string>>()
    for (const [file$, source$] of sources$) {
        const importNodes$ = imports$(source$)
        const imported$ = new Map<string, string>()
        for (const declaration$ of importNodes$) for (const item$ of declaration$.specifiers) {
            const alias$ = binding$(declaration$, item$)
            imported$.set(alias$.local, alias$.imported)
        }
        aliases$.set(file$, imported$)
        for (const class$ of classes$(source$)) {
            const declaration$ = class$.body.body.find((node$: Node$) => key$(node$) === "spec_$")
            if (!declaration$) continue
            let specNode$ = unwrap$(declaration$.value)
            const sourceOnly$ = specNode$.type === "CallExpression" && importNodes$.some(node$ =>
                packageImport$(node$.source.value) === "typeser" && node$.specifiers.some((item$: Node$) => {
                    const b$ = binding$(node$, item$)
                    return !b$.type && b$.imported === "registerType" && b$.local === specNode$.callee.name
                }))
            if (sourceOnly$) {
                if (specNode$.arguments.length !== 2 || specNode$.arguments[0].type !== "ThisExpression" ||
                    unwrap$(specNode$.arguments[1]).type !== "ObjectExpression") {
                    throw new Error(`${file$}: ${class$.id.name} requires registerType(this, literal spec)`)
                }
                specNode$ = specNode$.arguments[1]
            }
            const spec$ = properties$(specNode$), static$ = spec$.get("staticFieldValues$")
            // Runtime wrappers (for example Decoration) inherit their platform
            // identity. A retained registerType spec without an own code$ is not
            // a configuration draft and must never enter the identity planner.
            if (sourceOnly$ && (!static$ || !properties$(static$.value).has("code$"))) continue
            if (!static$) throw new Error(`${file$}: ${class$.id.name} has no staticFieldValues$`)
            const expression$ = properties$(static$.value).get("code$")?.value
            const code$ = expression$ && unwrap$(expression$)
            const base$ = imported$.get(class$.superClass?.name) ?? class$.superClass?.name
            const sharedScalar$ = sourceOnly$ && base$ === "md_scalars" && class$.body.body.some((item$: Node$) =>
                item$.static && key$(item$) === "shared_domain_$" && item$.value?.type === "BooleanLiteral" && item$.value.value === true)
            const negative$ = sharedScalar$ && code$?.type === "UnaryExpression" && code$.operator === "-" && code$.argument.type === "NumericLiteral"
            if (!code$ || (!negative$ && code$.type !== "NumericLiteral")) throw new Error(`${file$}: ${class$.id.name}.code$ must be a literal (0 for a draft)`)
            const codeValue$ = negative$ ? -code$.argument.value : code$.value
            if (sourceOnly$ && !codeValue$) throw new Error(`${file$}: ${class$.id.name} requires an explicit source-only identity`)
            records$.push({file$, name$: class$.id.name, base$, spec$, code$, codeValue$, sourceOnly$})
        }
    }
    const assign$ = <T extends Node$>(file$: string, entries$: {key$: T, name$: string, code$: number, reserved$?: number}[], floor$: number, limit$: number) => {
        for (const [node$, code$] of planIdentityCodes$(entries$, floor$, limit$)) {
            const list$ = edits$.get(file$) ?? []; edits$.set(file$, list$)
            list$.push({start: node$.start, end: node$.end, text: String(code$)})
        }
    }
    const classPlan$ = planIdentityCodes$(records$.map(record$ => ({key$: record$, name$: record$.name$, code$: record$.codeValue$,
        reserved$: record$.codeValue$ < 0 ? record$.codeValue$ : record$.name$ === "app_user" && record$.base$ === "md_catalog" ? 1 : undefined})), 100, 0xFEFF)
    for (const [record$, code$] of classPlan$) {
        const list$ = edits$.get(record$.file$) ?? []; edits$.set(record$.file$, list$)
        list$.push({start: record$.code$.start, end: record$.code$.end, text: String(code$)})
    }
    const sourceName$ = (file$: string, local$: string) => aliases$.get(file$)?.get(local$) ?? local$
    type SourceClass$ = typeof records$[number]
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
        ["md_persistent", "md_catalog", "md_document", "md_enum", "md_characteristic_type_plan"].includes(owner$.base$))
    const predefined$ = new Map<string, string>()
    for (const record$ of records$) {
        const part$ = record$.spec$.get("values$")
        if (record$.base$ === "md_settings" && part$ && properties$(part$.value).size !== 1) {
            throw new Error(`${record$.name$}: Settings requires exactly one value`)
        }
        if (!part$ || !persistent$(record$)) continue
        const type$ = record$.codeValue$ || classPlan$.get(record$)!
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
    const operationCodes$: {key$: Node$, file$: string, name$: string, code$: number}[] = []
    for (const record$ of records$) {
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
                if (!code$ || unwrap$(code$).type !== "NumericLiteral") throw new Error(`${record$.name$}.${name$}.code$ must be a literal`)
                return [{key$: unwrap$(code$), name$: `${record$.name$}.${name$}`, code$: unwrap$(code$).value as number}]
            })
            if (group$ === "values$") operationCodes$.push(...entries$.map(entry$ => ({...entry$, file$: record$.file$})))
            else assign$(record$.file$, entries$, 0, 0x7FFFFFFF)
        }
    }
    for (const [node$, code$] of planIdentityCodes$(operationCodes$, 0, 0x7FFFFFFF)) {
        const file$ = operationCodes$.find(entry$ => entry$.key$ === node$)!.file$
        const list$ = edits$.get(file$) ?? []; edits$.set(file$, list$)
        list$.push({start: node$.start, end: node$.end, text: String(code$)})
    }
    return new Map([...sources$].map(([file$, source$]) => [file$, apply$(source$, edits$.get(file$) ?? [])]))
}

export function sourceModulePaths$(source$: string) { return imports$(source$).map(node$ => node$.source.value as string) }
export function normalizeAuthoringImports$(source$: string, file$: string, sources$: ReadonlyMap<string, string>) {
    const block$ = sourceMdBlockContents$(source$)[0]
    if (block$ === undefined) return source$
    const required$ = imports$(block$).map(node$ => text$(block$, node$))
    const own$ = new Set(classes$(source$).map(node$ => node$.id.name))
    const names$ = sourceReferences$(source$)
    const catalog$ = new Map<string, string>()
    for (const [module$, text$] of sources$) for (const class$ of classes$(text$)) catalog$.set(class$.id.name, module$)
    for (const [name$, module$] of catalog$) {
        if (module$ !== file$ && names$.has(name$) && !own$.has(name$)) required$.push(`import {${name$}} from "${relativeImportPath$(file$, module$.replace(/\.tsx?$/, ""))}";`)
    }
    for (const node$ of imports$(source$)) {
        for (const item$ of node$.specifiers) {
            const b$ = binding$(node$, item$), module$ = catalog$.get(b$.imported)
            if (module$) required$.push(`import ${b$.type ? "type " : ""}{${b$.imported}${b$.local === b$.imported ? "" : " as " + b$.local}} from "${relativeImportPath$(file$, module$.replace(/\.tsx?$/, ""))}";`)
        }
        if (/^src\/platform\/(?:(?:types\/types|ui\/contracts\/types-ui|metadata\/metadata|metadata\/tree-wrappers|runtime\/impl-ref)(?:\.tsx?)?$|query\/)/.test(node$.source.value)) required$.push(text$(source$, node$))
    }
    return normalizeManagedImports$(source$, required$.join("\n"), file$)
}
