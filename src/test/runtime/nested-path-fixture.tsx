import {attr_memory, attr_scalar, attr_table, md_form, md_memory_object, sys_string100} from "src/platform/metadata/metadata"
import type {attr_table_wrapper} from "src/platform/metadata/tree-wrappers"
import type {MdModelClassSpec} from "src/platform/types/types"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import {sys_ui_f_field_input, sys_ui_f_table_view} from "src/platform/ui/model/ui-items"

export class note_detail extends md_memory_object {
    declare nested_note$: string
    static spec_$: MdModelClassSpec<typeof note_detail> = {
        staticFieldValues$: () => ({code$: 63923}),
        instanceFields$: () => ({nested_note$: {role: attr_scalar, type: sys_string100, code$: 1}}),
    }
}

export class note_fields extends md_memory_object {
    declare nested_note$: string
    declare title$: string
    declare current_data$: note_detail
    static spec_$: MdModelClassSpec<typeof note_fields> = {
        staticFieldValues$: () => ({code$: 63919}),
        instanceFields$: () => ({
            nested_note$: {role: attr_scalar, type: sys_string100, code$: 1},
            title$: {role: attr_scalar, type: sys_string100, code$: 2},
            current_data$: {role: attr_memory, type: note_detail, code$: 3},
        }),
    }
}

export class note_group extends md_memory_object {
    declare Text$: note_fields
    static spec_$: MdModelClassSpec<typeof note_group> = {
        staticFieldValues$: () => ({code$: 63920}),
        instanceFields$: () => ({Text$: {role: attr_memory, type: note_fields, code$: 1}}),
    }
}

export class note_record extends md_memory_object {
    declare items$: note_group
    static spec_$: MdModelClassSpec<typeof note_record> = {
        staticFieldValues$: () => ({code$: 63921}),
        instanceFields$: () => ({items$: {role: attr_memory, type: note_group, code$: 1}}),
    }
}

export class note_editor extends md_form {
    declare parameters$: Sys_ui_form_parameters & {main$: note_record, sameName$: boolean, editTitle$?: boolean, editCurrent$?: boolean}
    static spec_$: MdModelClassSpec<typeof note_editor> = {
        static$: () => ({owner$: note_record}),
        staticFieldValues$: () => ({code$: 63922, main_object_form$: true}),
    }
    static render_form_$(form$: FForm<typeof note_editor>) {
        const inputs$ = form$.createMaterializedItems_$(sys_ui_f_field_input)
        // Accessing either property registers that control, even when it is never rendered.
        const Input$ = form$.parameters$.sameName$ ? inputs$.Text$ : inputs$.NoteInput$
        const fields$ = form$.path_$.items$.Text$
        const path$ = form$.parameters$.editCurrent$ ? fields$.current_data$.nested_note$
            : form$.parameters$.editTitle$ ? fields$.title$ : fields$.nested_note$
        return <form$.Form$><Input$ title$="Control" data_path$={path$}/></form$.Form$>
    }
}

export class note_grid extends md_form {
    declare rows$: attr_table_wrapper<note_record>
    static spec_$: MdModelClassSpec<typeof note_grid> = {
        staticFieldValues$: () => ({code$: 63924}),
        instanceFields$: () => ({rows$: {role: attr_table, type: note_record, code$: 1, stored_data$: true}}),
    }
    static render_form_$(form$: FForm<typeof note_grid>) {
        const {Grid$} = form$.createMaterializedItems_$(sys_ui_f_table_view<typeof form$.rows$>)
        const {Title$, Text$} = form$.createMaterializedItems_$(sys_ui_f_field_input)
        return <form$.Form$>
            <Grid$ data_path$={form$.path_$.rows$}>
                <Title$ data_path$={Grid$.rowPath_$.items$.Text$.title$}/>
            </Grid$>
            <Text$ data_path$={Grid$.path$.current_data$!.items$.Text$.current_data$.nested_note$}/>
        </form$.Form$>
    }
}
