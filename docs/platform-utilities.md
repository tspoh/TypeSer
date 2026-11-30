# Platform utilities

## Classes, errors and events

Use `isSubtype$(type, base)` when the base class itself is a valid match. It accepts an unknown or missing candidate. `isRegisterClass$` recognizes information, independent information, accumulation and turnover register classes, including their subclasses. Importing `typeser/utils` has no runtime dependencies.

```ts
import {md_catalog} from "typeser"
import {errorMessage$, isRegisterClass$, isSubtype$, listen$, stopEvent$} from "typeser/utils"

export function listKind(type: unknown) {
    if (isRegisterClass$(type)) return "Register"
    if (isSubtype$(type, md_catalog)) return "Catalog"
    return "Other"
}

export function bindCancel(button: HTMLButtonElement, cancel: () => void) {
    return listen$(button, "click", event => {
        stopEvent$(event)
        cancel()
    })
}

export function loadError(error: unknown) {
    return errorMessage$(error, "Could not load the document.")
}
```

Call the function returned by `listen$` when the control unmounts. It also accepts native listener options, including `signal`. `stopEvent$` prevents the default action and stops propagation for native and React events. `errorMessage$` returns an Error’s message, the supplied fallback for other thrown values, or their string representation when the fallback is omitted.

## Typed references

```ts
import type {md_persistent} from "typeser"
import {isEmptyRef$, refGuid$, sameRef$, type Ref} from "typeser/ref"

export function changedOwner(previous: Ref<md_persistent>, next?: Ref<md_persistent>) {
    if (isEmptyRef$(next) || sameRef$(previous, next)) return
    return refGuid$(next)
}
```

The helpers accept a reference or a persistent object, including a predefined value. `isEmptyRef$` accepts both absence and the empty reference of a specific type. `sameRef$` compares type and UUID. Two absent values compare equal. A typed empty reference keeps its own identity. `refGuid$` preserves its type-specific UUID and returns `undefined` for an absent value.

## Form commands

```ts
import {confirmObjectAction$, formCommand$, standardObjectCommand$, withObjectCommandErrors$} from "typeser/commands"

export function documentCommands(owner: object, post: () => Promise<void>, close: () => void) {
    const postCommand = formCommand$("Post", () => withObjectCommandErrors$(owner, async () => {
        if (await confirmObjectAction$(owner, "Post this document?", "Post document")) await post()
    }), {modifies_stored_data$: true})
    return [postCommand, standardObjectCommand$("Close", close, "Escape")]
}
```

Pass the returned command to a button’s `command$`. `formCommand$` materializes its title, action and typed options. `standardObjectCommand$` also accepts a shortcut string and an optional fourth argument to place the command only in **All actions**. `withObjectCommandErrors$` returns the action’s result on success. On rejection it opens a dialog owned by the form and returns `false`. [Configuration commands and shortcuts](commands-and-shortcuts.md)
