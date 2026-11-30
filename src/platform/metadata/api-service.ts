import {attr_memory, attr_ref, attr_ref_list, attr_scalar, attr_type, md_memory_object, md_object_with_empty, md_site, registerType, sys_bool, sys_integer, sys_pg_name_dollar, sys_string, sys_string100} from "src/platform/metadata/metadata";
import type {MdModelClassSpec, SpecFields, SpecStatic} from "src/platform/types/types";
import type {attr_list_wrapper} from "src/platform/metadata/tree-wrappers";
import type {Ref} from "src/platform/runtime/impl-ref";
import {md_dynamic_view} from "src/platform/query/dynamic-view";
import api from "@iconify-icons/mdi/api";
import functionVariant from "@iconify-icons/mdi/function-variant";
import web from "@iconify-icons/mdi/web";

export type Md_api_service = typeof md_api_service;
export class md_api_service extends md_object_with_empty {
    declare static readonly empty_value_$: md_api_service;
    declare predefined_name$: string;
    declare description$: string;
    declare sites$: attr_list_wrapper<typeof md_site>;

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -66, description$: __IS_DEV__ ? "API service" : "", icon$: __IS_DEV__ ? api : undefined} as const satisfies SpecStatic<Md_api_service>),
        instanceFields$: () => ({
            predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar},
            description$: {role: attr_scalar, type: sys_string100},
            sites$: {role: attr_ref_list, type: md_site},
        } as const satisfies SpecFields<Md_api_service>),
    } as const satisfies MdModelClassSpec<Md_api_service>);
}

export type Md_api_resource = typeof md_api_resource;
export class md_api_resource extends md_object_with_empty {
    declare static readonly empty_value_$: md_api_resource;
    declare predefined_name$: string;
    declare description$: string;
    declare service$: md_api_service;
    declare uri$: string;
    declare embed_site$: Ref<md_site>;
    declare embed_path$: string;
    declare embed_view$: Ref<md_dynamic_view>;

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -67, description$: __IS_DEV__ ? "UI resource" : "", icon$: __IS_DEV__ ? web : undefined} as const satisfies SpecStatic<Md_api_resource>),
        instanceFields$: () => ({
            predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar},
            description$: {role: attr_scalar, type: sys_string},
            service$: {role: attr_memory, type: md_api_service},
            uri$: {role: attr_scalar, type: sys_string},
            embed_site$: {role: attr_ref, type: md_site},
            embed_path$: {role: attr_scalar, type: sys_string},
            embed_view$: {role: attr_ref, type: md_dynamic_view},
        } as const satisfies SpecFields<Md_api_resource>),
    } as const satisfies MdModelClassSpec<Md_api_resource>);
}

export type Md_api_operation = typeof md_api_operation;
export class md_api_operation extends md_object_with_empty {
    declare static readonly empty_value_$: md_api_operation;
    declare predefined_name$: string;
    declare code$: number;
    declare description$: string;
    declare service$: md_api_service;
    declare in_type$: typeof md_memory_object | null;
    declare out_type$: typeof md_memory_object | null;
    declare handler$: string;
    declare annotations_enabled$: boolean;
    declare read_only$: boolean;
    declare destructive$: boolean;
    declare idempotent$: boolean;
    declare open_world$: boolean;
    declare app_only$: boolean;
    declare ui_resource$: md_api_resource;

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -68, description$: __IS_DEV__ ? "Operation" : "", icon$: __IS_DEV__ ? functionVariant : undefined} as const satisfies SpecStatic<Md_api_operation>),
        instanceFields$: () => ({
            predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar},
            code$: {role: attr_scalar, type: sys_integer},
            description$: {role: attr_scalar, type: sys_string100},
            service$: {role: attr_memory, type: md_api_service},
            in_type$: {role: attr_type, type: md_memory_object},
            out_type$: {role: attr_type, type: md_memory_object},
            handler$: {role: attr_scalar, type: sys_string},
            annotations_enabled$: {role: attr_scalar, type: sys_bool, ...(__IS_DEV__ ? {description$: "Publish annotations"} : {})},
            read_only$: {role: attr_scalar, type: sys_bool, ...(__IS_DEV__ ? {description$: "Read only hint"} : {})},
            destructive$: {role: attr_scalar, type: sys_bool, ...(__IS_DEV__ ? {description$: "Destructive hint"} : {})},
            idempotent$: {role: attr_scalar, type: sys_bool, ...(__IS_DEV__ ? {description$: "Idempotent hint"} : {})},
            open_world$: {role: attr_scalar, type: sys_bool, ...(__IS_DEV__ ? {description$: "Open world hint"} : {})},
            app_only$: {role: attr_scalar, type: sys_bool, ...(__IS_DEV__ ? {description$: "App only"} : {})},
            ui_resource$: {role: attr_memory, type: md_api_resource},
        } as const satisfies SpecFields<Md_api_operation>),
    } as const satisfies MdModelClassSpec<Md_api_operation>);
}
