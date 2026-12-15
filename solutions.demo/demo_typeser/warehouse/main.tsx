import "@fontsource/roboto/400.css"
import "@fontsource/roboto/500.css"
import "src/platform/styles/common-preload.css"
import "src/platform/styles/corp-preload.css"
import {launchApp} from "typeser/launcher"
import {app_manager} from "typeser/app-manager"
import {configuration} from "../sites/warehouse$/md"
import {forms} from "../sites/warehouse$/md-forms"
import styles from "../shared-ui/warehouse-portal.module.css"

const Portal = app_manager.Launcher$({show_unavailable_commands$: true, replace_primary_page$: true, show_form_tabs$: false,
    shell_factory$: () => ({Frame$: ({children}) => <main className={styles.frame}>{children}</main>, host_class_name$: styles.host})})
launchApp(context => <Portal application_context$={context} classes$={[configuration,...forms]}/>)
