import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "typeser/styles/common.css";
import "typeser/styles/corp.css";
import {configuration, skd_accounts, skd_ledger} from "../md";
import {forms} from "../md-forms";
import {launchApp} from "typeser/launcher";
import {app_manager} from "typeser/app-manager";

function launchSkdApp$() {
    // This fixture shares the configuration module with the DBA. Project the
    // accounting metadata for the site before the launcher initializes it.
    const accounts = skd_accounts.spec_$.values$!();
    skd_accounts.spec_$ = {...skd_accounts.spec_$, values$: () => ({
        goods$: {ref$: accounts.goods$!.ref$},
        supplier$: {ref$: accounts.supplier$!.ref$},
    })};
    skd_ledger.spec_$ = {...skd_ledger.spec_$, static$: () => ({
        accounting_layout_$: {dimensions$: [], resources$: [[1]], slots$: []},
    })};
    const AppManager = app_manager.Launcher$();
    launchApp(context$ => <AppManager application_context$={context$} classes$={[configuration, ...forms]}/>);
}
launchSkdApp$();
