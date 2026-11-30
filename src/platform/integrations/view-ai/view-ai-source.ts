import library$ from "src/platform/integrations/view-ai/view-ai.sql?raw";

/** Publish the shared configuration library before the caller's own SQL body. */
export function viewAiSource$(source$: string): string {
    const marker$ = "--MD>>";
    const end$ = source$.indexOf(marker$);
    if (end$ < 0) throw new Error("View AI installation requires a managed trigger header");
    return source$.slice(0, end$ + marker$.length) + "\n" + library$ + source$.slice(end$ + marker$.length);
}
