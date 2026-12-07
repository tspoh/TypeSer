import {attr_ref, attr_scalar, attr_table, md_boolean, md_memory_object, md_number, md_string, md_site, sys_uuid, type Md_memory_object} from "src/platform/metadata/metadata";
import {isRef$, persistentGuid$, refTarget$} from "src/platform/runtime/impl-ref";
import type {Ref} from "src/platform/runtime/impl-ref";
import {md_dynamic_view} from "src/platform/query/dynamic-view";

type ApiMemoryObjectContract$ = {
    schema: {type: string; properties: Record<string, Record<string, unknown>>; required: string[]; additionalProperties: false};
    fields: Record<string, string>;
    collections?: Record<string, ApiMemoryObjectContract$>;
};

/** A public UI resource identifies an API bundle, never an arbitrary remote URL or inline script. */
export function apiUiResourceContract$(value$: {uri: string; description: string; embed$?: {site$: Ref<md_site>; path$: string; view$?: Ref<md_dynamic_view>}} | null) {
    if (value$ === null) return null;
    if (Object.keys(value$).length !== (value$.embed$ === undefined ? 2 : 3) || typeof value$.uri !== "string" ||
        !/^ui:\/\/[a-z0-9][a-z0-9/-]*\.html$/.test(value$.uri) || value$.uri.length > 200 ||
        typeof value$.description !== "string" || !value$.description.trim() || value$.description.length > 200)
        throw new Error("Invalid API UI resource metadata");
    if (value$.embed$ === undefined) return {uri: value$.uri, description: value$.description};
    const embed$ = value$.embed$;
    if (!embed$ || Object.keys(embed$).length !== (embed$.view$ === undefined ? 2 : 3) || !isRef$(embed$.site$) || !(refTarget$(embed$.site$) instanceof md_site) ||
        typeof embed$.path$ !== "string" || !/^\/[a-z0-9][a-z0-9/?.=&_-]*$/.test(embed$.path$) || embed$.path$.includes("..") || embed$.path$.length > 300 ||
        (embed$.view$ !== undefined && (!isRef$(embed$.view$) || !(refTarget$(embed$.view$) instanceof md_dynamic_view))))
        throw new Error("Invalid API UI resource embedding metadata");
    return {uri: value$.uri, description: value$.description, frameSite: persistentGuid$(embed$.site$), framePath: embed$.path$,
        ...(embed$.view$ === undefined ? {} : {frameView: persistentGuid$(embed$.view$)})};
}

/** Closed scalar/ref objects and bounded homogeneous Memory Object tables. */
export function apiMemoryObjectContract$(type$: Md_memory_object, attributes$: readonly {readonly id: string | number; readonly new_name: string}[],
    rowAttributes$?: (type$: Md_memory_object) => readonly {readonly id: string | number; readonly new_name: string}[]) {
    function build$(type$: Md_memory_object, attributes$: readonly {readonly id: string | number; readonly new_name: string}[], ancestors$: readonly Md_memory_object[]): ApiMemoryObjectContract$ {
            if (ancestors$.includes(type$) || ancestors$.length > 2) throw new Error("API table contract must be acyclic and at most two table levels deep");
            const properties$: Record<string, Record<string, unknown>> = {};
            const fields$: Record<string, string> = {};
            const collections$: Record<string, ReturnType<typeof build$>> = {};
            for (const attribute$ of attributes$) {
                const descriptor$ = type$.fields_$[attribute$.new_name as keyof typeof type$.fields_$];
                if (!descriptor$) throw new Error(`API field ${attribute$.new_name} has no descriptor`);
                const name$ = attribute$.new_name.endsWith("$") ? attribute$.new_name.slice(0, -1) : attribute$.new_name;
                if (!/^[a-z][a-z0-9_]*$/.test(name$) || Object.hasOwn(properties$, name$)) throw new Error(`Invalid or duplicate API field ${name$}`);
                const valueType$ = descriptor$.value_type$;
                let schema$: Record<string, unknown>;
                if (descriptor$ instanceof attr_ref) {
                    schema$ = {type: "string", pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"};
                } else if (descriptor$ instanceof attr_table) {
                    if (typeof valueType$ !== "function" || !(valueType$.prototype instanceof md_memory_object) || !rowAttributes$)
                        throw new Error(`API table ${name$} requires a published Memory Object row contract`);
                    const row$ = build$(valueType$ as Md_memory_object, rowAttributes$(valueType$ as Md_memory_object), [...ancestors$, type$]);
                    collections$[name$] = row$;
                    schema$ = {type: "array", maxItems: 10, items: row$.schema};
                } else if (!(descriptor$ instanceof attr_scalar) || typeof valueType$ !== "function") {
                    throw new Error(`Unsupported API field ${name$}: only scalar, typed reference and Memory Object table fields are supported`);
                } else if (valueType$.prototype instanceof md_boolean) {
                    schema$ = {type: "boolean"};
                } else if (valueType$ === sys_uuid) {
                    schema$ = {type: "string", maxLength: 36, pattern: sys_uuid.regexp$};
                } else if (valueType$.prototype instanceof md_string) {
                    const stringType$ = valueType$ as typeof md_string;
                    if (stringType$.regexp$ || stringType$.fixed_char$) throw new Error(`Unsupported API string qualifiers for ${name$}`);
                    schema$ = {type: "string", maxLength: stringType$.length$ || 1000};
                } else if (valueType$.prototype instanceof md_number) {
                    const numberType$ = valueType$ as typeof md_number;
                    schema$ = {type: numberType$.digit_count$ && numberType$.precision$ ? "number" : "integer"};
                    if (numberType$.min_value$ != null) schema$.minimum = numberType$.min_value$;
                    if (numberType$.max_value$ != null) schema$.maximum = numberType$.max_value$;
                } else {
                    throw new Error(`Unsupported API scalar type for ${name$}`);
                }
                if (descriptor$.description$) schema$.description = descriptor$.description$;
                properties$[name$] = schema$;
                fields$[name$] = String(attribute$.id);
            }
            if (!Object.keys(properties$).length || Object.keys(properties$).length > 32) throw new Error("API contract requires 1–32 fields");
            return {schema: {type: "object", properties: properties$, required: Object.keys(properties$), additionalProperties: false}, fields: fields$,
                ...(Object.keys(collections$).length ? {collections: collections$} : {})};
    }
    return build$(type$, attributes$, []);
}

/** HTTP envelope uses normal configuration Memory Objects and their allocated field IDs. */
export function siteHttpContract$(type$: Md_memory_object, attributes$: readonly {readonly id: string | number; readonly new_name: string}[], response$: boolean): Readonly<Record<string, string>> {
    const expected$ = response$ ? ["status$", "headers$", "body$", "cookies$"] : ["method$", "path$", "query$", "origin$", "headers$", "body$"];
    if (attributes$.length !== expected$.length) throw new Error("HTTP CustomTrigger requires the complete typed HTTP envelope");
    const fields$: Record<string, string> = {};
    for (const name$ of expected$) {
        const attribute$ = attributes$.find(attribute$ => attribute$.new_name === name$);
        const descriptor$ = type$.fields_$[name$ as keyof typeof type$.fields_$];
        const valueType$ = descriptor$?.value_type$;
        if (!attribute$ || !(descriptor$ instanceof attr_scalar) || typeof valueType$ !== "function" ||
            !(valueType$.prototype instanceof (name$ === "status$" ? md_number : md_string))) {
            throw new Error(`HTTP CustomTrigger has an invalid ${name$} descriptor`);
        }
        if (name$ !== "status$" && ((valueType$ as typeof md_string).length$ || (valueType$ as typeof md_string).regexp$ || (valueType$ as typeof md_string).fixed_char$))
            throw new Error(`HTTP CustomTrigger ${name$} requires unrestricted text; transport bounds apply before dispatch`);
        if (name$ === "status$" && (valueType$ as typeof md_number).digit_count$ && (valueType$ as typeof md_number).precision$) throw new Error("HTTP status requires an integer");
        fields$[name$.slice(0, -1)] = String(attribute$.id);
    }
    return fields$;
}
