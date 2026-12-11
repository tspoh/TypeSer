/** Origin-local presentation preference; no account, token or application data. */
export function readGuideSkipped$() {
    try { return window.localStorage.getItem("typeser:hide-navigation-guide:v1") === "1"; }
    catch { return false; }
}

export function writeGuideSkipped$(skipped$: boolean) {
    if (skipped$) window.localStorage.setItem("typeser:hide-navigation-guide:v1", "1");
    else window.localStorage.removeItem("typeser:hide-navigation-guide:v1");
}
