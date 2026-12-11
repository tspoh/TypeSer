export const MCP_DISABLED_MESSAGE: string;
export const MCP_PACKAGES: string[];

export interface ProjectMcpOptions {
    profile?: string;
}

export interface RegisteredApplicationLike {
    schema?: string;
    siteId?: number;
    requestMode?: string;
    mcp?: boolean;
}

export function mcpPackageName(id: string): string | undefined;
export function isMcpPackageInstalled(fromFile: string, pkg: string): boolean;
export function areMcpPackagesInstalled(projectRoot: string): boolean;
export function isProjectMcpEnabled(projectRoot: string, env?: NodeJS.ProcessEnv, options?: ProjectMcpOptions): boolean;
export function isMcpApplication(appKey: string | undefined, app: RegisteredApplicationLike | undefined, platformRoot?: string): boolean;
export function mcpDisabledHtml(): string;
