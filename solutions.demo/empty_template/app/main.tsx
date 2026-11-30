import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "typeser/styles/common.css";
import "typeser/styles/corp.css";
import {configuration} from "../md";
import {forms} from "../md-forms";
import {launchApp} from "typeser/launcher";
import {app_manager} from "typeser/app-manager";

function launchEmptyApplication$() {
    const AppManager = app_manager.Launcher$();
    launchApp(context$ => <AppManager application_context$={context$} classes$={[configuration, ...forms]}/>);
}
launchEmptyApplication$();
