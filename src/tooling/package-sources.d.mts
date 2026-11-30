import type {BuildOptions, Plugin} from "vite";
export function runtimeBuild(): BuildOptions & {rolldownOptions: {output: import("rolldown").OutputOptions}};
export function staticFrontPage(requestMode: string): Plugin;
export function typeSerSources(options?: {configurator?: boolean}): {
    define: {__IS_DEV__: 0; __DEV_TOKEN__: string};
    build: ReturnType<typeof runtimeBuild>;
    plugins: Plugin[];
    resolve: {
        alias: {'src/platform': string; 'src/auth': string};
        dedupe: string[];
        preserveSymlinks: false;
    };
    optimizeDeps: {exclude: string[]};
};
