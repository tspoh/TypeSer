import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {runInNewContext} from "node:vm";
import {minify} from "terser";

async function main$() {
    const runtime$ = readFileSync("src/platform/ui/form/form-browser-settings.ts", "utf8")
        .replace(/^import[^\n]*\n/gm, "").replace(/export /g, "");
    const checks$ = readFileSync("src/test/runtime/browser-settings-checks.ts", "utf8")
        .replace(/^import \{[\s\S]*?\} from [^\n]*\n/, "").replace(/export /g, "");
    const source$ = stripTypeScriptTypes(`${runtime$}\n${checks$}\ncheckBrowserSettings$();`, {mode: "transform"});
    const plain$ = runInNewContext(source$, {DOMException});
    const built$ = await minify(source$, {mangle: {properties: {regex: /\$$/}}});
    const mangled$ = runInNewContext(built$.code, {DOMException});
    if (plain$.length !== mangled$.length || JSON.stringify(plain$) !== JSON.stringify(mangled$)) {
        throw new Error("Browser-settings scenarios differ after production property mangling");
    }
    console.log(`PASS: ${plain$.length} browser-settings scenarios in ordinary and production-mangled code, including literal legacy wire, query/group payloads, reset generations and invalid/storage cases`);
}

await main$();
