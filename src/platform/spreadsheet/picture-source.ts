/** Only public images and the platform's admitted blob route may be embedded. */
export function checkPictureSource(source: string): string {
    if (!source || /^data:image\/(?:png|jpeg|gif|webp|svg\+xml)[;,]/i.test(source)) return source
    const origin = typeof location === "undefined" ? "http://localhost" : location.origin
    const absolute = /^https?:\/\//i.test(source)
    const url = new URL(source, origin)
    if (url.username || url.password || /[\\\x00-\x1f]/.test(source)) throw Error("Invalid spreadsheet picture source")
    if (absolute && url.origin !== origin) return url.href
    if ((absolute || /^\/(?!\/)/.test(source)) && url.origin === origin && /^\/(?:assets\/[^/]|api\/blob\/[^/])/.test(url.pathname))
        return source
    throw Error("Invalid spreadsheet picture source")
}
