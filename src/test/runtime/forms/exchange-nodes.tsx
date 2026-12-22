import "src/platform/styles/common-preload.css"
import "src/platform/styles/corp-preload.css"
import {rootReact} from "src/platform/auth/pre-helpers"
import {browserRuntimeRequest$} from "src/platform/auth/browser-request"
import {app_manager} from "src/platform/runtime/app-manager"
import {configuration} from "../../postgres/exchange/model/md"
import "src/platform/query/query-metadata"

import {md_form} from "src/platform/metadata/metadata"

class NodeHome$ extends md_form {
    static spec_$ = {
        staticFieldValues$: () => ({code$: 31002, description$: "Test home", main_home_form$: true}),
    }
    static render_form_$() {
        return () => <div>Test home</div>
    }
}

async function startNodes$() {
    const init$ = await (await browserRuntimeRequest$("runtime/init", {method: "POST", body: "{}"})).json()
    const Manager$ = app_manager.Launcher$()
    rootReact.render(<Manager$ system_menu$={true} application_context$={{
        init$,
        request_$: browserRuntimeRequest$,
        authenticate_$: () => {throw Error("Unexpected authentication")},
    }} classes$={[configuration, NodeHome$]}/>)
}
void startNodes$()
