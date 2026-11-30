import library$ from "src/platform/integrations/mcp/mcp.sql?raw";
import finalizeLibrary$ from "src/platform/integrations/mcp/mcp-embedded-finalize.sql?raw";

/** Optional configuration protocol adapter, installed through its own metadata handler. */
export function mcpSource$(source$: string): string {
    const marker$ = "--MD>>";
    const end$ = source$.indexOf(marker$);
    if (end$ < 0) throw new Error("MCP installation requires a managed trigger header");
    return source$.slice(0, end$ + marker$.length) + "\n" + library$ + source$.slice(end$ + marker$.length);
}

/** Metadata-dependent session binding is installed after API dispatchers exist. */
export function mcpFinalizeSource$(source$: string): string {
    const marker$ = "--MD>>";
    const end$ = source$.indexOf(marker$);
    if (end$ < 0) throw new Error("MCP finalization requires a managed trigger header");
    return source$.slice(0, end$ + marker$.length) + "\n" + finalizeLibrary$ + source$.slice(end$ + marker$.length);
}
