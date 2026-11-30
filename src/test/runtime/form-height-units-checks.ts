import {resolveFormHeight$, type FormHeightRole$} from "src/platform/ui/form/form-height-units"
import {resolveFormItemLayout$, groupContentStyle$} from "src/platform/ui/group/group-usual/group-layout"
import {ui_enum_form_item_spacing as spacing} from "src/platform/ui/model/ui-enums"

export function checkFormHeightUnits$() {
    const steps = [1, 2, 3, 5, 10]
    const samples: [FormHeightRole$, number[], number[]][] = [
        ["input", [25, 55, 85, 145, 295], [31, 67, 103, 175, 355]],
        ["label", [18, 34, 50, 82, 162], [22, 42, 62, 102, 202]],
        ["button", [27, 41, 57, 89, 169], [34, 51, 71, 111, 211]],
        ["picture", [20, 47, 74, 128, 263], [25, 59, 93, 161, 331]],
        ["group", [16, 32, 48, 80, 160], [20, 40, 60, 100, 200]],
        ["table", [38, 63, 93, 153, 303], [46, 75, 111, 183, 363]],
    ]
    for (const [role, at100, at125] of samples) {
        for (const [i, rows] of steps.entries()) {
            if (resolveFormHeight$(rows, 100, role) !== at100[i] || resolveFormHeight$(rows, 125, role) !== at125[i]) throw Error("Height mismatch: " + role + " " + rows)
        }
        if (resolveFormHeight$(0, 125, role) !== undefined || resolveFormHeight$(undefined, 100, role) !== undefined) throw Error("Auto height: " + role)
        const item = {width$: 12, height$: 3, vertical_stretch$: true, max_height$: 5, auto_max_height$: false}
        const column = {axis$: "vertical"} as const
        if (resolveFormItemLayout$({...item, class_name$: "custom"}, column, 125, role) !== undefined) throw Error("Authored layout: " + role)
        const style = resolveFormItemLayout$(item, column, 125, role)
        if (style?.flexGrow !== 3 || style.maxHeight !== at125[3]) throw Error("Weight or maximum: " + role)
    }
    for (const bad of [-1, Infinity, NaN]) {
        let rejected = false
        try { resolveFormHeight$(bad, 100) } catch { rejected = true }
        if (!rejected) throw Error("Invalid height accepted")
    }
    if (resolveFormHeight$(2, 125, "input", 1.4) !== 92 || resolveFormHeight$(2, 100, "input", 1.4) !== 76) throw Error("Custom input font height")
    if (groupContentStyle$({horizontal_spacing$: spacing.none$, vertical_spacing$: spacing.single$}, "horizontal", "stretch", 125).rowGap !== 13) throw Error("Scaled spacing")
    return samples.map(([role]) => "Measured form heights, scaling and CSS ownership: " + role)
}
