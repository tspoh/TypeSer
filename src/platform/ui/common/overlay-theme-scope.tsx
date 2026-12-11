import {createContext, useContext, type ReactNode} from "react"

export const OverlayThemeScopeContext$ = createContext<string>("")

export function mergeThemeClassNames$(...names$: (string | undefined | null)[]): string {
    const seen$ = new Set<string>()
    const tokens$: string[] = []
    for (const name$ of names$) {
        if (!name$) continue
        for (const token$ of name$.trim().split(/\s+/)) {
            if (!token$ || seen$.has(token$)) continue
            seen$.add(token$)
            tokens$.push(token$)
        }
    }
    return tokens$.join(" ")
}

export function useOverlayThemeScope$(localClassName$?: string): string {
    const parent$ = useContext(OverlayThemeScopeContext$)
    return mergeThemeClassNames$(parent$, localClassName$)
}

export function OverlayThemeScope$({class_name$, children}: {readonly class_name$?: string, readonly children?: ReactNode}) {
    const merged$ = useOverlayThemeScope$(class_name$)
    return <OverlayThemeScopeContext$.Provider value={merged$}>{children}</OverlayThemeScopeContext$.Provider>
}
