import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "src/platform/styles/common-preload.css";
import "src/platform/styles/corp-preload.css";
import {configuration} from "#typeser/configuration";
import {forms} from "#typeser/forms";
import {launchApp} from "typeser/launcher";
import {md_root} from "src/platform/metadata/metadata";
import {initMetadata} from "src/platform/metadata/metadata-init";
import {dba_root_layout} from "src/platform/configurator/root-layout";
import {dba_app_manager} from "src/platform/runtime/app-manager";
import "src/platform/query/query-metadata";

function launchEmptyConfigurator$() {
    void md_root;
    initMetadata(dba_root_layout, false);
    initMetadata(configuration, true, forms);
    const AppManager = dba_app_manager.Launcher$();
    launchApp(context$ => <AppManager application_context$={context$}
        title$={String(configuration.description$)} root_form$={dba_root_layout}
        root_parameters$={{configuration, source_authoring_allowed$: context$.init$.source_authoring_allowed === true} satisfies dba_root_layout["parameters$"]}/>);
}
launchEmptyConfigurator$();
