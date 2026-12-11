import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "src/platform/styles/common-preload.css";
import "src/platform/styles/corp-preload.css";
import {configuration} from "../../sites/integration$/md";
import {forms} from "../../sites/integration$/md-forms";
import {launchApp} from "./launcher";
import {app_manager} from "src/platform/runtime/app-manager";
import {rootReact} from "src/platform/auth/pre-helpers";
import {MCP_DISABLED_MESSAGE$, mcpEnabled$} from "src/platform/integrations/mcp/mcp-availability";
import {openRequestWidget$} from "./request-widget";

function launchDemoIntegration$() {
    if (!mcpEnabled$()) {
        rootReact.render(<p role="alert">{MCP_DISABLED_MESSAGE$}</p>);
        throw new Error(MCP_DISABLED_MESSAGE$);
    }
    if (window.parent !== window) {
        const EmbeddedManager = app_manager.Launcher$({show_form_tabs$: false, replace_primary_page$: true,
            object_forms_fullscreen$: true, shell_factory$: () => ({Frame$: ({children}) => <>{children}</>})});
        rootReact.render(<p role="status">Connecting your request window…</p>);
        void openRequestWidget$().then(({context$, route$}) => {
            rootReact.render(<EmbeddedManager application_context$={context$} initial_route$={route$}
                classes$={[configuration, ...forms]}/>);
        }).catch(error$ => rootReact.render(<p role="alert">{error$ instanceof Error ? error$.message : "Could not open the request window."}</p>));
        return;
    }
    const AppManager = app_manager.Launcher$();
    launchApp(context$ => <AppManager application_context$={context$} classes$={[configuration, ...forms]}/>);
}
launchDemoIntegration$();
