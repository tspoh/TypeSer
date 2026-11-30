import {md_memory_object, md_trigger, sys_trigger_type, type Md_root} from "src/platform/metadata/metadata";
import {md_api_operation, md_api_resource, md_api_service} from "src/platform/metadata/api-service";

/** Services and their members are configuration-owned predefined metadata values. */
export function validateApiServices$(root$: Md_root, requireHandler$ = false): void {
    const services$ = new Set<md_api_service>();
    const resources$ = new Set<md_api_resource>();
    const operations$: md_api_operation[] = [];
    const names$ = new Set<string>();
    const classes$: Md_root[] = [root$];
    for (let index$ = 0; index$ < classes$.length; index$++) {
        const group$ = classes$[index$];
        classes$.push(...Object.values(group$.children));
        for (const value$ of Object.values(group$.values_$ ?? {})) {
            if (value$ instanceof md_trigger && value$.trigger_type$ === sys_trigger_type.api$)
                throw new Error(`API operation ${value$.predefined_name$} must belong to API services, not Triggers`);
            if (!(value$ instanceof md_api_service || value$ instanceof md_api_resource || value$ instanceof md_api_operation)) continue;
            if (group$.parent_$ !== root$) throw new Error(`API metadata ${value$.predefined_name$} requires a direct configuration container`);
            if (value$ instanceof md_api_service) services$.add(value$);
            else if (value$ instanceof md_api_resource) resources$.add(value$);
            else operations$.push(value$);
        }
    }
    for (const value$ of [...resources$, ...operations$]) {
        if (!services$.has(value$.service$)) throw new Error(`API member ${value$.predefined_name$} requires a service from this configuration`);
    }
    for (const operation$ of operations$) {
        if (names$.has(operation$.predefined_name$)) throw new Error(`Duplicate API operation ${operation$.predefined_name$}`);
        names$.add(operation$.predefined_name$);
        for (const type$ of [operation$.in_type$, operation$.out_type$]) {
            if (typeof type$ !== "function" || !(type$.prototype instanceof md_memory_object) || type$.parent_$ !== root$)
                throw new Error(`API operation ${operation$.predefined_name$} input and output must be direct configuration Memory Objects`);
        }
        if (operation$.ui_resource$ !== md_api_resource.empty_value_$ &&
            (!resources$.has(operation$.ui_resource$) || operation$.ui_resource$.service$ !== operation$.service$))
            throw new Error(`API operation ${operation$.predefined_name$} UI resource must belong to the same service`);
        if (requireHandler$ && !operation$.handler$?.trim()) throw new Error(`API operation ${operation$.predefined_name$} handler is missing`);
    }
}
