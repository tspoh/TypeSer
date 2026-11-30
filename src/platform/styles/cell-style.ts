/** The same declaration grammar is used by authoring, previews and runtime rules. */
export function cellStyleDeclarations(source: string): string {
    const declarations: string[] = []
    for (const item of source.split(";")) {
        if (!item.trim()) continue
        const colon = item.indexOf(":")
        const property = item.slice(0, colon).trim().toLowerCase()
        const value = item.slice(colon + 1).trim()
        const visual = /^(?:color|background-color|opacity|font-(?:family|size|style|variant|weight)|text-(?:align|decoration(?:-color|-line|-style|-thickness)?)|letter-spacing|border(?:-(?:top|right|bottom|left))?(?:-(?:color|style|width))?|border-(?:(?:top|bottom)-(?:left|right)-)?radius|outline(?:-(?:color|style|width|offset))?)$/
        if (colon < 1 || (!visual.test(property) && !(property === "border-image" && value === "initial")) || !value || /[{}@\\;\x00-\x1f]|\/\*/.test(value))
            throw Error("Invalid cell style declaration: " + property)
        for (const match of value.matchAll(/([\w-]+)\s*\(/g))
            if (!/^(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|var|calc|min|max|clamp)$/i.test(match[1]))
                throw Error("Unsupported cell style function: " + match[1])
        declarations.push(property + ": " + value)
    }
    return declarations.join("; ")
}

export function readCellStyle(source: string, name: string): string {
    for (const match of source.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.([a-z][a-z0-9_]*)\s*\{([^{}]*)\}/g))
        if (match[1] === name) return cellStyleDeclarations(match[2])
    throw Error("Missing style in md-styles.module.css: " + name)
}
