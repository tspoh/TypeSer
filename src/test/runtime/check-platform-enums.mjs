import assert from "node:assert/strict"
import path from "node:path"
import {fileURLToPath} from "node:url"
import vm from "node:vm"
import {build} from "vite"
import {runtimeBuild, runtimePropertyNames} from "../../tooling/package-sources.mjs"
import {createFixtureBrowserContext} from "../fixtures/browser-context.mjs"

const root = fileURLToPath(new URL("../../../",import.meta.url))
const entry = path.join(root,"src/test/runtime/enum-consumer-fixture.ts")
const modules = [
    "metadata/metadata", "query/query-metadata", "query/dynamic-view",
    "ui/model/ui-enums", "ui/map/Map", "spreadsheet/enums",
]
const source = modules.map((module,index)=>"import * as group"+index+" from 'src/platform/"+module+"';").join("\n") + `
    import {initMetadata} from "src/platform/metadata/metadata-init";
    import {configuration} from "solutions.demo/empty_template/md";
    export function inspect() {
        initMetadata(configuration, false, []);
        const enums = {};
        for (const group of [${modules.map((_,i)=>"group"+i).join(",")}]) {
            for (const [name,type] of Object.entries(group)) {
                if (typeof type !== "function" || !(type.prototype instanceof group0.sys_enum || type.prototype instanceof group0.md_enum)) continue;
                const values = Object.values(type.values_$ ?? {}).map(value=>[value.id$ ?? value.ref_guid_$,value.description$]);
                enums[name] = {description:type.description$,values};
            }
        }
        return {enums, fieldCaption:group3.ui_enum_form_field_type.sys_ui_f_field_geographical_schema$.description$,
            dragMode:group3.ui_enum_file_drag_mode.description$, periodCaption:group0.sys_codes_periodicity.non_periodical$.description$};
    }
`
async function readCaptions(development) {
    const output = await build({
        root,configFile:false,envFile:false,logLevel:"error",
        plugins:[runtimePropertyNames(),{name:"enum-consumer", resolveId:id=>path.normalize(id)===path.normalize(entry)?entry:null, load:id=>path.normalize(id)===path.normalize(entry)?source:null}],
        resolve:{alias:{src:path.join(root,"src"),"solutions.demo":path.join(root,"solutions.demo")}},
        define:{__IS_DEV__:development?"1":"0",__DEV_TOKEN__:'""',"process.env.NODE_ENV":'"production"'},
        build:{write:false,minify:development?false:"terser",terserOptions:runtimeBuild().terserOptions,target:"esnext",
            lib:{entry,name:"EnumConsumer",formats:["iife"]}},
    })
    const script = [output].flat().flatMap(r=>r.output).find(file=>file.isEntry).code
    const context = createFixtureBrowserContext()
    vm.runInContext(script,context)
    return JSON.parse(JSON.stringify(context.EnumConsumer.inspect()))
}
const development = await readCaptions(true)
const production = await readCaptions(false)
assert.deepEqual(production,development,"Production configuration code can read all declared platform enum captions")
assert.ok(Object.keys(production.enums).length >= 136)
assert.equal(production.fieldCaption,"Geographical schema field")
assert.equal(production.dragMode,"FileDragMode")
assert.equal(production.periodCaption,"NonPeriodical")
console.log("PASS production and development captions for",Object.keys(production.enums).length,"platform enumerations and",
    Object.values(production.enums).reduce((n,type)=>n+type.values.length,0),"members")
