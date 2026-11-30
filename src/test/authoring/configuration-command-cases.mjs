import assert from "node:assert/strict"

// Extend the existing two-site fixture so command round trips share its builds and typechecks.
export function commandFixture(source) {
    const basisCommands = [
        ["cmd_request_from_request", "request", "request"],
        ["cmd_user_from_user", "app_user", "app_user"],
        ["cmd_user_from_request", "request", "app_user"],
        ["cmd_request_from_user", "app_user", "request"],
        ["cmd_hidden_basis", "hidden_catalog", "request"],
        ["cmd_hidden_destination", "request", "hidden_catalog"],
    ];
    const basisCommandTypes = basisCommands.map(([name, sourceType, targetType]) => `
export class ${name} extends md_command {
    static spec_$: MdModelClassSpec<typeof ${name}> = {staticFieldValues$: () => ({
        code$: 0, sites$: [app_site.app$, app_site.portal$], group$: sys_command_group.create_based_on$,
        parameter_types$: [${sourceType}], creation_target$: ${targetType}
    } as const)};
    static execute$() {}
}`).join("\n");
    return source.replace("/*<<MD*/", `import {hiddenHandler} from "./command-private";
/*<<MD*/
import {type CommandHandler$, md_command, md_command_group, sys_command_group, sys_command_group_category, sys_command_parameter_usage_mode, md_persistent} from "src/platform/metadata/metadata";
import type {attr_type_list_wrapper} from "src/platform/metadata/tree-wrappers";
import {standardAttributeIds} from "src/platform/core/constants";`)
        .replace("children$: () => [app_site,", `children$: () => [action_groups, cmd_overview, cmd_many, cmd_related, cmd_common_print, cmd_hidden, cmd_trigger, ${basisCommands.map(([name]) => name).join(", ")}, app_site,`)
        .replace("static spec_$: MdModelClassSpec<Request> = {", "static spec_$: MdModelClassSpec<Request> = {children$: () => [request$inspect],")
        .replace("/*MD>>*/", `
export class action_groups extends md_command_group {
    declare static readonly batch$: action_groups;
    declare static readonly unused$: action_groups;
    static spec_$: any = {staticFieldValues$: () => ({code$: 0}), values$: () => ({
        batch$: {description$: "Batch", category$: sys_command_group_category.form_command_bar$},
        unused$: {description$: "Unpublished group", category$: sys_command_group_category.form_command_bar$}
    })};
}
export class cmd_overview extends md_command {
    static spec_$: any = {staticFieldValues$: () => ({code$: 0, sites$: [app_site.app$],
        group$: sys_command_group.service$, list_target$: request})};
}
export class cmd_many extends md_command {
    declare static readonly parameter_types$: attr_type_list_wrapper<typeof request | typeof app_user>;
    declare static readonly parameter_usage_mode$: typeof sys_command_parameter_usage_mode.multi_row$;
    static spec_$: any = {staticFieldValues$: () => ({code$: 0, sites$: [app_site.app$, app_site.portal$],
        group$: action_groups.batch$, parameter_types$: [request, app_user], parameter_usage_mode$: sys_command_parameter_usage_mode.multi_row$})};
    static execute$: CommandHandler$<typeof cmd_many> = (refs$, context$) => {
        for (const ref$ of refs$) void ref$.description$;
        if (context$.form$.lifetime_signal_$.aborted) {
            // @ts-expect-error A multi-row command receives a readonly array.
            refs$.push(refs$[0]);
        }
    };
}
export class request$inspect extends md_command {
    declare static readonly parameter_types$: attr_type_list_wrapper<typeof request>;
    declare static readonly parameter_usage_mode$: typeof sys_command_parameter_usage_mode.single_row$;
    static spec_$: any = {staticFieldValues$: () => ({code$: 0, sites$: [app_site.app$], modifies_data$: true, group$: sys_command_group.print$})};
    static execute$: CommandHandler$<typeof request$inspect> = ref$ => {
        const selected$: Ref<request> = ref$;
        // @ts-expect-error A request reference has no user alias.
        void selected$.display_alias$;
    };
}
export class cmd_related extends md_command {
    static spec_$: any = {staticFieldValues$: () => ({code$: 0, sites$: [app_site.app$],
        parameter_types$: [request], group$: sys_command_group.go_to$, list_target$: request, filter_field_id$: standardAttributeIds.ref$})};
}
export class cmd_common_print extends md_command {
    static spec_$: any = {staticFieldValues$: () => ({code$: 0, sites$: [app_site.app$],
        parameter_types$: [md_persistent], group$: sys_command_group.print$})};
    static execute$() {}
}
export class cmd_hidden extends md_command {
    static spec_$: any = {staticFieldValues$: () => ({code$: 0, sites$: [app_site.app$, app_site.portal$],
        parameter_types$: [hidden_catalog], group$: sys_command_group.reports$})};
    static execute$ = hiddenHandler;
}
export class cmd_trigger extends md_command {
    static spec_$: any = {staticFieldValues$: () => ({code$: 0, sites$: [app_site.app$],
        custom_trigger$: trigger.lookup$, group$: sys_command_group.service$})};
}
${basisCommandTypes}
/*MD>>*/`);
}

// Runs against materialized types from the emitted site and uses its real Ref objects.
export const runtimeCommandChecks = `{
    const form$ = {layout_states_$: {}, parameters$: {}, Form$: {}, lifetime_signal_$: {aborted:false}};
    const manager$ = {parameters$: {classes$: [md$.configuration]}};
    form$.layout_states_$.manager$ = manager$;
    const command$ = md$.request$inspect, ref$ = md$.request.getRef$(1), other$ = md$.app_user.getRef$(2);
    const context$ = {form$, application$: {can_write_command_$: (c$, refs$) => c$ === command$ && refs$.length === 1 && refs$[0] === ref$}};
    if (commandTypes$(command$)[0] !== md$.request || !configurationCommands$(md$.configuration).includes(command$)) throw Error("Implicit command owner lost");
    if (!commandAvailable$(command$, context$, [ref$]) || commandAvailable$(command$, {form$}, [ref$]) ||
        commandAvailable$(command$, context$, [other$]) || commandAvailable$(command$, context$, [])) throw Error("Write grant or parameter mismatch");
    form$.Form$.read_only$ = true;
    if (commandAvailable$(command$, context$, [ref$])) throw Error("Read-only command granted");
    form$.Form$.read_only$ = false;
    if (!commandAvailable$(md$.cmd_overview, context$, []) || commandAvailable$(md$.cmd_overview, context$, [ref$]) ||
        !commandAvailable$(md$.cmd_many, context$, [ref$, other$]) || commandAvailable$(md$.cmd_many, context$, [])) throw Error("Command usage mode mismatch");
    form$.parameters$.main$ = md$.request.adjust_value$({ref$: ref$});
    const formGroups$ = objectCommandGroups$(form$);
    const basis$ = formGroups$.find(group$ => group$.title$ === "Create based on");
    const basisCodes$ = new Set(basis$?.options$.filter(option$ => !option$.disabled$).map(option$ => option$.key$));
    if (basisCodes$.size !== 2 || !basisCodes$.has(String(md$.cmd_request_from_request.code$)) ||
        !basisCodes$.has(String(md$.cmd_user_from_request.code$)))
        throw Error("Unexpected Create based on destinations for a request");
    const goTo$ = formGroups$.find(group$ => group$.title$ === "Go to");
    const action$ = goTo$?.options$.find(option$ => option$.key$ === String(md$.cmd_related.code$));
    if (!formGroups$.some(group$ => group$.title$ === "Print") || !action$ || action$.disabled$)
        throw Error("The object command bar must offer actions and related lists together");
    let opened$;
    manager$.form_class_$ = {standard_forms_$: {sys_ui_default_list: {open_$: options$ => {opened$ = options$}}}};
    await action$.command$.action$();
    if (opened$?.list_class$ !== md$.request || opened$.reference_filter_$?.refs$[0] !== ref$ ||
        opened$.reference_filter_$.field$ !== md$.request.fields_$.ref$) throw Error("Related list lost the object filter");
    const groups$ = configurationCommandGroups$(form$, md$.app_user, () => [other$]);
    if (!groups$.some(g$ => g$.options$.some(o$ => o$.key$ === String(md$.cmd_common_print.code$))) ||
        groups$.some(g$ => g$.options$.some(o$ => o$.key$ === String(command$.code$)))) throw Error("Common/owned type matching failed");
}`;

export function verifyCommandProjection(canonical, app, portal, payload) {
    for (const source of [canonical, app]) {
        assert.match(source, /class request extends md_catalog \{[^]*?children\$: \(\) => \(\[\s*request\$inspect,/);
        assert.match(source, /class request\$inspect extends md_command[\s\S]*?parameter_types\$: attr_type_list_wrapper<typeof request>/);
        assert.match(source, /class cmd_many extends md_command[\s\S]*?refs\$\.push/);
    }
    assert.match(canonical, /hiddenHandler/);
    for (const source of [app, portal]) {
        assert.doesNotMatch(source, /cmd_hidden|command-private|hiddenHandler|Unpublished group/);
        assert.match(source, /action_groups\.batch\$/);
    }
    const commandCode = name => codeInCanonical(canonical, name)
    const sites = name => payload.capability_commands.filter(row => row.code === commandCode(name)).map(row => row.site)
    assert.match(canonical, /class cmd_hidden_destination extends md_command/);
    assert.match(canonical, /class cmd_hidden_basis extends md_command/);
    for (const source of [app, portal]) {
        assert.match(source, /class cmd_request_from_request extends md_command/);
        // A reference carried by the lookup DTO does not publish a command source or destination.
        assert.doesNotMatch(source, /cmd_hidden_destination|cmd_hidden_basis/);
    }
    for (const name of ["cmd_request_from_request", "cmd_user_from_request", "cmd_request_from_user", "cmd_user_from_user"])
        assert.deepEqual(sites(name), sites("cmd_many"));
    assert.deepEqual(sites("cmd_hidden_basis"), []);
    assert.deepEqual(sites("cmd_hidden_destination"), []);
    assert.equal(sites("cmd_many").length,2)
    assert.equal(sites("cmd_overview").length,1)
    assert.ok(sites("cmd_many").includes(sites("cmd_overview")[0]))
    assert.deepEqual(sites("cmd_trigger"),sites("cmd_overview"))
    assert.deepEqual(sites("request$inspect"),sites("cmd_overview"))
    assert.equal(payload.capability_commands.find(row => row.code === commandCode("request$inspect")).modifies_data,true)
    assert.deepEqual(sites("cmd_hidden"),[])
    assert.match(app, /cmd_overview/);
    assert.match(app, /custom_trigger\$: trigger\.lookup\$/);
    assert.doesNotMatch(portal, /cmd_overview|request\$inspect|cmd_trigger|cmd_related/);
    assert.ok(payload.types.every(type => !["cmd_many","cmd_trigger","cmd_related","request$inspect","action_groups","cmd_hidden","cmd_common_print","cmd_overview"].includes(type.new_name)));
}

function codeInCanonical(canonical, name) {
    const start = canonical.indexOf("export class " + name + " extends md_command");
    assert.ok(start >= 0, name);
    return Number(canonical.slice(start).match(/code\$:\s*(\d+)/)[1]);
}

export function verifyBasisSiteEdit(canonical, app, portal, payload) {
    const sites = name => payload.capability_commands.filter(row => row.code === codeInCanonical(canonical, name)).map(row => row.site);
    const appSite = sites("cmd_overview");
    assert.equal(appSite.length, 1);
    assert.match(app, /class request extends md_catalog/);
    assert.doesNotMatch(portal, /\b(?:request|Request)\b/, "The portal's generated module still mentions the excluded type");
    for (const name of ["cmd_request_from_request", "cmd_user_from_request", "cmd_request_from_user"]) {
        assert.ok(app.includes("export class " + name));
        assert.ok(!portal.includes(name), name);
        assert.deepEqual(sites(name), appSite);
    }
    assert.match(portal, /class cmd_user_from_user extends md_command/);
    assert.equal(sites("cmd_user_from_user").length, 2);
}
