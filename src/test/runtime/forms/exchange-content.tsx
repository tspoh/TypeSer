import "src/platform/styles/common-preload.css"
import "src/platform/styles/corp-preload.css"
import {rootReact} from "src/platform/auth/pre-helpers"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {dba_root_layout} from "src/platform/configurator/root-layout"
import {dba_app_manager} from "src/platform/runtime/app-manager"
import {configuration} from "../../postgres/exchange/model/md"
import {forms} from "../../postgres/exchange/model/md-forms"
import "src/platform/query/query-metadata"

function mountExchangeConfigurator$() {
    initMetadata(dba_root_layout, false)
    initMetadata(configuration, true, forms)
    const Manager$ = dba_app_manager.Launcher$()
    const writable$ = location.pathname !== "/view"
    rootReact.render(<Manager$ application_context$={{
        init$: {
            configuration_schema: "fixture", site_ref: "site", real_user_ref: "user", requested_user$: "user",
            configuration_version: 1, email: null, name: null, picture: null, real_email: null, real_name: null,
            impersonated: false, debug_auth_allowed: false, source_authoring_allowed: writable$, application_sites: [],
        },
        authenticate_$: () => {throw Error("Unexpected authentication")},
        request_$: async () => {throw Error("Unexpected runtime request")},
    }} title$="Exchange fixture" root_form$={dba_root_layout}
        root_parameters$={{configuration, source_authoring_allowed$: writable$}}/>)
}
mountExchangeConfigurator$()
