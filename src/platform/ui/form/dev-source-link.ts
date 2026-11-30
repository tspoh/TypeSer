export function devSourceLink$(location$: string): string {
    return `/api/dev/open-file?${location$}&token=codex`
}
