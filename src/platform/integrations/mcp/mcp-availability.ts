export const MCP_DISABLED_MESSAGE$ = "MCP is disabled for this project.";

export function mcpEnabled$(): boolean {
    return import.meta.env?.TYPESER_MCP_ENABLED !== false;
}
