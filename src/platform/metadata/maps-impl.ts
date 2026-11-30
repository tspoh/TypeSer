import {attr_list_wrapper, attr_table_wrapper, attr_tree_wrapper} from "src/platform/metadata/tree-wrappers";
import {md_boolean, md_memory_object, md_number, md_persistent, md_string, md_temporal} from "src/platform/metadata/metadata";
import {Ref} from "src/platform/runtime/impl-ref";

export const AttributeFormMap = {
    list:attr_list_wrapper,
    tree:attr_tree_wrapper,
    table:attr_table_wrapper,
    ref:Ref,
    path:undefined,
    type:1,
    unknown:null
    //all include unions-  undefined
} as const;

export const ScalarTypeMap = {
    type_boolean_$: {typeof:"boolean", class:md_boolean},
    type_number_$: {typeof:"number", class:md_number},
    type_string_$: {typeof:"string", class:md_string},
    type_temporal_$: {typeof:"object", class:md_temporal},
    type_memory_object_$: {typeof:"object", class:md_memory_object, array:true},
    types_refs_$: {typeof:"object", class:md_persistent, array:true}, // Reference entries have the shape {ref:"guid"}.
} as const;
