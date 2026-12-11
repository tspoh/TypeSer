// Verify that asset imports in TypeScript and TSX sources resolve to files in the checkout.
import {access, readdir, readFile} from "node:fs/promises"
import * as path from "node:path"
import {parse} from "@babel/parser"

async function checkAssetImports() {
    const projectRoot = process.cwd()
    const sourceRoot = path.join(projectRoot, "src")
    const sourceExtensions = new Set([".ts", ".tsx", ".mts", ".cts"])
    const assetExtensions = new Set([
        ".css", ".scss", ".sass", ".less", ".styl", ".stylus",
        ".sql", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico",
        ".woff", ".woff2", ".ttf", ".eot", ".wasm", ".txt",
    ])
    const sourceFiles = []
    const missingImports = []

    async function collectSourceFiles(directory) {
        for (const entry of await readdir(directory, {withFileTypes: true})) {
            if (entry.name === "node_modules" || entry.name === "old-src" || entry.name.startsWith('.')) continue
            const entryPath = path.join(directory, entry.name)
            if (entry.isDirectory()) {
                await collectSourceFiles(entryPath)
            } else if (entry.isFile() && sourceExtensions.has(path.extname(entry.name))) {
                sourceFiles.push(entryPath)
            }
        }
    }

    await collectSourceFiles(sourceRoot)
    await collectSourceFiles(path.join(projectRoot, "solutions.demo"))

    for (const sourceFilePath of sourceFiles) {
        const sourceText = await readFile(sourceFilePath, "utf8")
        const isDeclaration = /\.d\.[cm]?ts$/i.test(sourceFilePath)
        const typescriptPlugin = isDeclaration ? ["typescript", {dts: true}] : "typescript"
        const sourceFile = parse(sourceText, {
            sourceType: "module",
            plugins: sourceFilePath.endsWith("x") ? [typescriptPlugin, "jsx"] : [typescriptPlugin],
        })

        for (const statement of sourceFile.program.body) {
            if (statement.type !== "ImportDeclaration" && statement.type !== "ExportNamedDeclaration" &&
                statement.type !== "ExportAllDeclaration") continue
            const moduleSpecifier = statement.source
            if (!moduleSpecifier) continue

            const specifier = moduleSpecifier.value
            if (!specifier.startsWith(".") && !specifier.startsWith("src/")) continue

            const queryStart = specifier.search(/[?#]/)
            const resourceSpecifier = queryStart === -1 ? specifier : specifier.slice(0, queryStart)
            if (!assetExtensions.has(path.extname(resourceSpecifier).toLowerCase())) continue

            const resolvedPath = specifier.startsWith("src/")
                ? path.resolve(projectRoot, resourceSpecifier)
                : path.resolve(path.dirname(sourceFilePath), resourceSpecifier)
            try {
                await access(resolvedPath)
            } catch {
                missingImports.push({
                    sourceFilePath: path.relative(projectRoot, sourceFilePath).replaceAll("\\", "/"),
                    line: moduleSpecifier.loc?.start.line ?? 1,
                    character: (moduleSpecifier.loc?.start.column ?? 0) + 1,
                    specifier,
                    resolvedPath: path.relative(projectRoot, resolvedPath).replaceAll("\\", "/"),
                })
            }
        }
    }

    if (!missingImports.length) return

    for (const missingImport of missingImports) {
        console.error(`${missingImport.sourceFilePath}(${missingImport.line},${missingImport.character}): error ASSET001: ` +
            `Cannot resolve asset import '${missingImport.specifier}' (expected '${missingImport.resolvedPath}').`)
    }
    throw new Error(`Found ${missingImports.length} missing asset import${missingImports.length === 1 ? "" : "s"}`)
}

checkAssetImports().catch(error => {
    console.error(error.message)
    process.exitCode = 1
})
