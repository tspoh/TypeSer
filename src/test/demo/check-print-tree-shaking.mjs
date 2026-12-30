import assert from "node:assert/strict"
import path from "node:path"
import {fileURLToPath} from "node:url"
import {build} from "vite"

const root = fileURLToPath(new URL("../../../",import.meta.url))
const registry = path.join(root,"common-resources/typeser-demo-apps.json")
process.env.TYPESER_APPS_FILE = registry
process.env.TYPESER_ENVIRONMENT = "dev"
process.env.TYPESER_PUBLISH = "0"
for (const [key,directory] of [
    ["empty_template.app","solutions.demo/empty_template/app"],
    ["demo_typeser.integration","solutions.demo/demo_typeser/shared-ui/integration"],
    ["demo_typeser.app","solutions.demo/demo_typeser/app"],
]) {
    process.env.TYPESER_APPLICATION = key
    process.chdir(path.join(root,directory))
    const output = await build({configFile:path.join(root,"vite.config.ts"),logLevel:"error",build:{write:false}})
    const chunks = [output].flat().flatMap(group=>group.output).filter(chunk=>chunk.type==="chunk")
    if (key === "empty_template.app") {
        assert.equal(chunks.filter(chunk=>/^launcher-.*\.mjs$/.test(chunk.fileName)).length,1,"Corporate login entry")
        assert.equal(chunks.filter(chunk=>/^main-.*\.mjs$/.test(chunk.fileName)).length,1,"One protected main module for the deploy manifest")
    }
    const included = chunks.flatMap(chunk=>Object.entries(chunk.modules)
        .filter(([,info])=>info.renderedLength>0).map(([id])=>id.replaceAll("\\","/")))
    assert.ok(included.some(id=>id.includes("/src/platform/metadata/")),key+" has a platform runtime")
    const printing = included.filter(id=>id.includes("/src/platform/spreadsheet/")||id.includes("/node_modules/qrcode/"))
    const reports = included.filter(id=>id.endsWith("/src/platform/skd/report-form.tsx"))
    if (key === "demo_typeser.app") {
        assert.equal(reports.length,1,key+" needs the report form")
        assert.ok(printing.some(id=>id.endsWith("/spreadsheet/xlsx.ts")),key+" needs Excel export")
        console.log("PASS",key,"includes report form and spreadsheet export")
        continue
    }
    assert.deepEqual(reports,[],key+" includes the unused report form")
    assert.deepEqual(printing,[],key+" includes print-only modules")
    console.log("PASS",key,included.length,"rendered modules, no spreadsheet or QR engine")
}
