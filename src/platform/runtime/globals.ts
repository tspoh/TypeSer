import {console_log} from "src/platform/auth/pre-helpers";

export var gAllOpenForms = new Set<any>

let timer$: any = 0
export function invalidateUI() {
    if (!timer$) {
        timer$ = 1;
        queueMicrotask(() => {
            timer$ = 0;

            gAllOpenForms.forEach(f => {
                try {
                    f.doRender_$()
                } catch (error$) {
                    f.report_render_error_$(error$)
                }
            })
        })
    }
}
