import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "src/platform/styles/common-preload.css";
import "src/platform/styles/corp-preload.css";
import {configuration} from "../sites/app$/md";
import {forms} from "../sites/app$/md-forms";
import {launchApp} from "./launcher";
import {app_manager} from "src/platform/runtime/app-manager";
import {receiveDemoNotification$} from "../sites/app$/forms/demo_feat_link_notifications";

function launchDemoApplication$() {
    const AppManager = app_manager.Launcher$({system_menu$: true});
    launchApp(context$ => <AppManager application_context$={context$} on_web_socket$={receiveDemoNotification$} classes$={[configuration, ...forms]}/>);
}
launchDemoApplication$();
