/// <reference path="./platform/globals.d.ts" />
declare module '*.css';
declare module '*.module.css?raw' { const source: string; export default source }
declare module '*.sql?raw' {
    const source$: string;
    export default source$;
}
declare module '*.tsdoc.json?raw' {
    const source: string;
    export default source;
}
declare module '*.skd.json?raw' {
    const source: string;
    export default source;
}
// Vite resolves this virtual import to the manifest selected for the application.
declare module 'typeser-apps.json' {
    const registry: import('./tooling/app-registry').AppRegistry;
    export default registry;
}
