import {md_catalog, attr_standard, attr_scalar, sys_string100, sys_bool, sys_integer, sys_include_in_interface} from "src/platform/metadata/metadata";
import type {MdModelClassSpec, SpecStaticValues, SpecFields, SpecValues} from "src/platform/types/types";
import type {Ref} from "src/platform/runtime/impl-ref";

// Isolated metadata tokens for type assertions; no application root or registration.
export type Test_choice_owners = typeof test_choice_owners
export class test_choice_owners extends md_catalog {
    declare description$: string
    declare active$: boolean
    declare static readonly north$: test_choice_owners
    declare static readonly south$: test_choice_owners
    declare static readonly empty$: test_choice_owners
    declare static readonly inactive$: test_choice_owners
    static spec_$: MdModelClassSpec<Test_choice_owners> = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sites$: [], code$: 696, description$: "Choice test owners"} as const satisfies SpecStaticValues<Test_choice_owners>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, included_in_representation$: true}, active$: {role: attr_scalar, type: sys_bool, code$: 1}} as const satisfies SpecFields<Test_choice_owners>),
        values$: () => ({north$: {ref$: 1, description$: "North - large set", active$: true}, south$: {ref$: 2, description$: "South - small set", active$: true}, empty$: {ref$: 3, description$: "Empty - no dependents", active$: true}, inactive$: {ref$: 4, description$: "Inactive owner"}} as const satisfies SpecValues<Test_choice_owners>),
    } as const satisfies MdModelClassSpec<Test_choice_owners>
}

export type Test_choice_dependents = typeof test_choice_dependents
export class test_choice_dependents extends md_catalog {
    declare description$: string
    declare owner$: Ref<test_choice_owners>
    declare active$: boolean
    declare ordinal$: number
    declare category$: string
    declare static readonly north_special$: test_choice_dependents
    declare static readonly south_special$: test_choice_dependents
    declare static readonly unowned_special$: test_choice_dependents
    static spec_$: MdModelClassSpec<Test_choice_dependents> = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sites$: [], code$: 697, description$: "Choice test dependents"} as const satisfies SpecStaticValues<Test_choice_dependents>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, included_in_representation$: true}, owner$: {role: attr_standard, type: test_choice_owners, description$: "Owner"}, active$: {role: attr_scalar, type: sys_bool, code$: 1}, ordinal$: {role: attr_scalar, type: sys_integer, code$: 2}, category$: {role: attr_scalar, type: sys_string100, code$: 3}} as const satisfies SpecFields<Test_choice_dependents>),
        values$: () => ({north_special$: {ref$: 1, description$: "North predefined", owner$: test_choice_owners.north$, active$: true, category$: "Standard"}, south_special$: {ref$: 2, description$: "South predefined", owner$: test_choice_owners.south$, active$: true, category$: "Premium"}, unowned_special$: {ref$: 3, description$: "Unowned predefined", active$: true, category$: "Standard"}} as const satisfies SpecValues<Test_choice_dependents>),
    } as const satisfies MdModelClassSpec<Test_choice_dependents>
}

