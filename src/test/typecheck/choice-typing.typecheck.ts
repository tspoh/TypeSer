import {path} from "src/platform/metadata/metadata-path";
import {test_choice_dependents, type Test_choice_dependents, test_choice_owners} from "src/test/fixtures/choice-metadata";
import type {ChoiceFixedInput$, ChoiceLinkInput$} from "src/platform/types/choice-parameters";

// Cross-level compatibility is checked at runtime. Existing path typing checks local field names.
function choiceDeclarationsTypecheck$() {
    const parameter$ = {field$: {root_type$: test_choice_dependents, path$: path<Test_choice_dependents>().owner$}}
    const fixed$ = {parameter$, value$: test_choice_owners.north$} satisfies ChoiceFixedInput$
    const list$ = {parameter$, values$: [test_choice_owners.north$], list$: true} satisfies ChoiceFixedInput$
    const source$: unknown = path<Test_choice_dependents>().owner$
    const link$ = {parameter$, source$, change_mode$: "Clear"} satisfies ChoiceLinkInput$
    // @ts-expect-error Local metadata path names remain checked.
    path<Test_choice_dependents>().missing$
    // @ts-expect-error The declaration cannot contain both scalar and list payloads.
    const mixed$ = {parameter$, value$: true, values$: [true], list$: true} satisfies ChoiceFixedInput$
    // @ts-expect-error Only supported change modes are accepted.
    const wrongMode$ = {parameter$, source$, change_mode$: "Maybe"} satisfies ChoiceLinkInput$
}
