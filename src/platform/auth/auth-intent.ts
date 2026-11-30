/** A local Debug identity is an account intent, never a role or credential. */
export function normalizeDevelopmentAccount$(input$: string): string {
    const account$ = input$.trim().replace(/@localhost$/, "");
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(account$))
        throw new Error("Enter a local account identifier, optionally followed by @localhost.");
    return account$;
}

/** Show only public API failures; debug messages can contain server diagnostics. */
export function authFailureMessage$(response$: {er?: string, msg?: readonly string[]}, fallback$: string): string {
    const messages$ = response$.msg?.flatMap(message$ => {
        if (!message$.startsWith("e:")) return [];
        const text$ = message$.slice(2);
        if (!text$.startsWith("{")) return text$ ? [text$] : [];
        try {
            const payload$: unknown = JSON.parse(text$);
            if (payload$ && typeof payload$ === "object" && "v" in payload$ && payload$.v === 1 &&
                "text" in payload$ && typeof payload$.text === "string") return [payload$.text];
        } catch { /* Malformed structured diagnostics are not user-facing text. */ }
        return [];
    }) ?? [];
    const detail$ = messages$.join("\n") || response$.er;
    return detail$ ? `${fallback$}: ${detail$}` : `${fallback$}.`;
}

export function avatarInitials$(name$: string | undefined, email$: string | undefined): string {
    const displayName$ = name$?.trim();
    const source$ = displayName$ && displayName$ !== "<undefined>" ? displayName$ :
        email$ && email$ !== "<undefined>" ? email$.split("@", 1)[0] : "";
    const words$ = source$.match(/[\p{L}\p{N}]+/gu) ?? [];
    return [words$[0], words$.length > 1 ? words$[words$.length - 1] : undefined]
        .filter((word$): word$ is string => !!word$)
        .map(word$ => Array.from(Array.from(word$)[0].toUpperCase())[0]).join("");
}

export function avatarPicture$(name$: string, email$: string, picture$?: string) {
    const initials$ = avatarInitials$(name$, email$);
    if (!initials$) return undefined;
    const escape$ = (value$: string) => value$.replace(/[&<>"']/g, character$ =>
        ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"}[character$]!));
    const photo$ = picture$ && /^(https?:\/\/|\/)/.test(picture$)
        ? `<image href="${escape$(picture$)}" width="32" height="32" preserveAspectRatio="xMidYMid slice"/>` : "";
    return {width: 32, height: 32,
        body: `<text x="16" y="17" fill="currentColor" font-family="sans-serif" font-size="14" font-weight="600" text-anchor="middle" dominant-baseline="middle">${escape$(initials$)}</text>${photo$}`};
}

export function authPopupIntent$(data$: unknown, state$: string, origin$: string,
                                source$: unknown, expectedOrigin$: string, expectedSource$: unknown): "login" | "logout" | undefined {
    if (origin$ !== expectedOrigin$ || !expectedSource$ || source$ !== expectedSource$) return undefined;
    if (!data$ || typeof data$ !== "object") return undefined;
    const message$ = data$ as Record<string, unknown>;
    if (message$.state !== state$ || message$.ok !== 1) return undefined;
    if (message$.kind === "r1-auth-logout") return "logout";
    if (message$.kind === "r1-auth-result" && typeof message$.session_id === "string" &&
        /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(message$.session_id) &&
        typeof message$.secret === "string" && /^[A-Za-z0-9_-]{16,128}$/.test(message$.secret)) return "login";
    return undefined;
}
