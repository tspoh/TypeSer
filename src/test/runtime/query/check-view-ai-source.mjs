import assert from "node:assert/strict";
import {readFileSync, readdirSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";

// Independent source/composition smoke; no PG connection, publication or provider call.
function check$() {
    const library$ = readFileSync("src/platform/integrations/view-ai/view-ai.sql", "utf8");
    const source$ = readFileSync("src/platform/integrations/view-ai/view-ai-source.ts", "utf8")
        .replace(/^import library\$[^\n]*\n/, "").replace("export function", "function");
    const compose$ = new Function("library$", stripTypeScriptTypes(source$) + "; return viewAiSource$;")(library$);
    for (const [schema$, handler$] of [["fixture_a", "fixture_ai_prepare"], ["public", "view_ai_install"]]) {
        const header$ = `--<<MD\n-- Trigger type: on_configuration_pre_policies\n-- Trigger OnConfigurationPrePolicies: ${schema$}.${handler$}\n--MD>>`;
        const body$ = `\nSELECT '${schema$}';`;
        assert.equal(compose$(header$ + body$), header$ + "\n" + library$ + body$);
    }
    assert.throws(() => compose$("SELECT 1;"), /managed trigger header/);
    const names$ = [...library$.matchAll(/CREATE OR REPLACE (?:FUNCTION|PROCEDURE) (\w+)/g)].map(match$ => match$[1]);
    assert.equal(new Set(names$).size, names$.length, "One definition per shared AI routine");
    assert.equal((library$.match(/\$\$/g) ?? []).length, names$.length * 2, "Complete SQL routine delimiters");
    assert.doesNotMatch(library$, /\bshow\.|show_solution_|show_ai_|\bpublic\./, "Library has no consumer/schema dependency");
    for (const file$ of readdirSync("src/sql/runtime").filter(file$ => file$.endsWith(".sql"))) {
        assert.doesNotMatch(readFileSync("src/sql/runtime/" + file$, "utf8"),
            /a_view_ai_|a_view_clarification|propose_view_settings|api\.openai\.com/, "Platform init owns no AI implementation: " + file$);
    }
    assert.match(readFileSync("src/sql/runtime/3400-mode-www-view.sql", "utf8"), /a_view_snapshot\(view_ctx\)/);
    assert.doesNotMatch(readFileSync("src/sql/runtime/0700-runtime-types.sql", "utf8"), /a_view_text_command|a_view_ai_/);
    console.log("PASS: shared SQL composition for independent schema fixtures, malformed header rejection, complete unique routine definitions, platform/configuration ownership");
}
check$();
