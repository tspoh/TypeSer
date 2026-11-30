/** Reading-pause settings and URLs share the same integer value, without a duration range. */
export function readShowReadingPauseOverride$(url$: string = window.location.href) {
    const wire$ = new URL(url$).searchParams.get("reading_pause_ms");
    const value$ = wire$ !== null && /^-?\d+(?:e[+-]?\d+)?$/i.test(wire$) ? Number(wire$) : undefined;
    return value$ !== undefined && Number.isInteger(value$) ? value$ : undefined;
}
