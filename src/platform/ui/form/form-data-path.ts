export function getFormDataByPath(source: any, path: string[], rowSource?: any) {
    let result = source
    let partNumber = 0
    for (const p of path) {
        if (!partNumber && p in {row$: 1}) {
            result = rowSource
        } else {
            result = result?.[p]
        }
        partNumber++
    }
    return result;
}

export function getAttributeByPath(source: any, path: any) {
    const obj1 = getDataByPath(source, path.slice(0, -1));
    const key$ = path.at(-1)

    return obj1?.static_fields_$?.[key$] ?? obj1?.metadata_$?.fields_$[key$]
}

export function getDataByPath(source: any, path: string[]) {
    for (const p of path) {
        source = source?.[p]
    }
    return source;
}
