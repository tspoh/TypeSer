import {formatStandardPeriod$, resolveStandardPeriod$, shiftStandardPeriod$, sys_standard_period as Period, sys_standard_period_variant as v} from "src/platform/ui/field/field-period/standard-period"
import {formattedString$, formattedStringText$} from "src/platform/ui/field/decoration/Decoration"

export function checkErpControls$() {
    const passed$: string[] = []
    function equal$(actual$: unknown, expected$: unknown, label$: string) {
        if (actual$ !== expected$) throw new Error(label$ + ": expected " + expected$ + ", received " + actual$)
        passed$.push(label$)
    }
    const day$ = (date$: Date | null) => date$?.toISOString().slice(0, 10) ?? ""
    function range$(period$: Period, now$: Date) {
        const {start_date$, end_date$} = resolveStandardPeriod$(period$, now$)
        return day$(start_date$) + "/" + day$(end_date$)
    }
    const now$ = new Date("2024-02-29T23:59:00Z")
    const ranges$ = [
        "/", "2024-02-29/2024-02-29", "2024-02-26/2024-03-03", "2024-02-21/2024-02-29", "2024-02-01/2024-02-29",
        "2024-01-01/2024-03-31", "2024-01-01/2024-06-30", "2024-01-01/2024-12-31", "2024-02-28/2024-02-28",
        "2024-02-19/2024-02-25", "2024-02-11/2024-02-20", "2024-01-01/2024-01-31", "2023-10-01/2023-12-31",
        "2023-07-01/2023-12-31", "2023-01-01/2023-12-31", "2024-03-01/2024-03-01", "2024-03-04/2024-03-10",
        "2024-03-01/2024-03-10", "2024-03-01/2024-03-31", "2024-04-01/2024-06-30", "2024-07-01/2024-12-31",
        "2025-01-01/2025-12-31", "2024-02-26/2024-02-29", "2024-02-21/2024-02-29", "2024-02-01/2024-02-29",
        "2024-01-01/2024-02-29", "2024-01-01/2024-02-29", "2024-01-01/2024-02-29", "2024-02-23/2024-02-29", "2024-01-31/2024-02-29",
    ]
    equal$(Object.values(v.values_$).length, ranges$.length, "standard period variant count")
    for (const variant$ of Object.values(v.values_$)) {
        const period$ = Period.adjust_value$({variant$})
        equal$(range$(period$, now$), ranges$[variant$.id$], variant$.description$)
        const start$ = resolveStandardPeriod$(period$, now$).start_date$
        if (start$) equal$(start$.getUTCHours(), 0, variant$.description$ + " UTC midnight")
    }
    for (const [date$, first$, last$] of [["2025-01-10", "01", "10"], ["2025-01-20", "11", "20"], ["2025-02-28", "21", "28"],
        ["2024-02-29", "21", "29"], ["2025-04-30", "21", "30"], ["2025-12-31", "21", "31"]]) {
        const month$ = date$.slice(0, 8)
        equal$(range$(Period.adjust_value$({variant$: v.this_ten_days$}), new Date(date$)), month$ + first$ + "/" + month$ + last$, "ten days at " + date$)
    }
    equal$(range$(Period.adjust_value$({variant$: v.this_week$}), new Date("2026-01-01")), "2025-12-29/2026-01-04", "ISO week across year")
    const month$ = Period.adjust_value$({variant$: v.this_month$})
    equal$(range$(shiftStandardPeriod$(month$, -1, now$), now$), "2024-01-01/2024-01-31", "previous calendar month")
    equal$(range$(shiftStandardPeriod$(Period.adjust_value$({variant$: v.next_ten_days$}), 1, now$), now$), "2024-03-11/2024-03-20", "shift past named periods")
    let shifted$ = month$
    for (const expected$ of ["March 2024", "April 2024", "May 2024", "June 2024"]) {
        shifted$ = shiftStandardPeriod$(shifted$, 1, now$)
        equal$(formatStandardPeriod$(shifted$, now$), expected$, "successive month shift to " + expected$)
    }
    const chosen$ = Period.adjust_value$({variant$: v.this_quarter$, anchor_date$: new Date("2026-05-20")})
    equal$(formatStandardPeriod$(chosen$, now$), "Q2 2026", "explicit calendar quarter")
    equal$(formatStandardPeriod$(month$, now$), "February 2024", "month caption")
    equal$(formatStandardPeriod$(Period.adjust_value$({variant$: v.this_quarter$}), now$), "Q1 2024", "quarter caption")
    equal$(formatStandardPeriod$(Period.adjust_value$({variant$: v.this_half_year$}), now$), "H1 2024", "half-year caption")
    const open$ = Period.adjust_value$({end_date$: now$})
    equal$(resolveStandardPeriod$(open$).end_date$?.toISOString(), "2024-02-29T00:00:00.000Z", "date-only custom bound")
    equal$(resolveStandardPeriod$(open$).start_date$, null, "unset bound")
    equal$(range$(shiftStandardPeriod$(open$, 1), now$), "/2024-03-01", "shift open bound")
    equal$(range$(shiftStandardPeriod$(Period.adjust_value$({start_date$: new Date("2024-02-28"), end_date$: now$}), 1), now$),
        "2024-03-01/2024-03-02", "inclusive custom shift")
    equal$(formatStandardPeriod$(Period.adjust_value$()), "Empty period", "empty caption")
    equal$(formatStandardPeriod$(Period.adjust_value$(), now$, "All time"), "All time", "report caption")
    equal$(formattedStringText$(formattedString$("Tax ", {text$: "<10%>", font$: {bold$: true}})), "Tax <10%>", "plain formatted caption")
    return passed$
}
