/**
 * Pure TypeScript SVG Chart Geometry & Static SVG Emitter (UNF-SKD-01).
 *
 * ZERO React / DOM / external dependencies — shared safely by both the browser
 * interactive renderer (`chart-renderer.tsx`) and Node/export `output-processor.ts`.
 */
import type {SkdChartData$, SkdChartDatum$} from "./types"

export const SKD_CHART_PALETTE$ = [
    "#2563eb",
    "#0d9488",
    "#f59e0b",
    "#dc2626",
    "#7c3aed",
    "#059669",
    "#ea580c",
    "#0284c7",
] as const

const SAFE_HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const SAFE_NAMED_COLOR_RE = /^[a-z]{3,20}$/i

export function chartSeriesColor$(idx: number, explicit?: string): string {
    const fallback = SKD_CHART_PALETTE$[
        ((idx % SKD_CHART_PALETTE$.length) + SKD_CHART_PALETTE$.length) % SKD_CHART_PALETTE$.length
    ]
    if (typeof explicit !== "string") return fallback
    const raw = explicit.trim()
    if (SAFE_HEX_COLOR_RE.test(raw) || SAFE_NAMED_COLOR_RE.test(raw)) {
        return raw
    }
    return fallback
}

export function formatChartNum$(n: number): string {
    if (!Number.isFinite(n)) return "0"
    if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
    if (Math.abs(n) >= 10_000) return `${(n / 1_000).toFixed(1)}k`
    return Number.isInteger(n) ? String(n) : n.toFixed(2)
}

function escapeXml(text: string): string {
    return String(text ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;")
}

/** Approximate Arial advances for standalone Node exports without a text measuring surface. */
function estimateAxisWidth$(text: string, fontSize: number): number {
    let em = 0
    for (const ch of text) {
        if (/\p{Mark}|[\u200B-\u200D]/u.test(ch)) continue
        if (/[ijl'|]/.test(ch)) em += .222
        else if (/[ Ift.,!:;]/.test(ch)) em += .278
        else if (/[r()]/.test(ch)) em += .333
        else if (/[cksvxyz]/.test(ch)) em += .5
        else if (/[wCDHNU]/.test(ch)) em += .722
        else if (/[mM]/.test(ch)) em += .833
        else if (ch === "W") em += .944
        else if (/…|\p{Script=Han}|\p{Script=Hangul}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Extended_Pictographic}/u.test(ch)) em += 1
        else em += /\p{Uppercase}/u.test(ch) ? .667 : .556
    }
    return em * fontSize
}

/** Fit the category axis in SVG units. Both the plot and text scale with the viewBox. */
function categoryAxis$(chart: SkdChartData$, plotW: number, left: number, top: number, height: number) {
    const fontSize = 10
    const font = `${fontSize}px Arial, sans-serif`
    const step = plotW / Math.max(1, chart.points.length)
    const defaultBottom = chart.showLegend ? 68 : 44
    const baseline = 16
    const hasAxis = chart.chartType !== "pie" && chart.chartType !== "funnel"
    const labels: {x: number; text: string; textLength?: number; transform?: string}[] = []
    function layout$(rotate: boolean, padBottom: number) {
        const plotH = Math.max(hasAxis ? 1 : 100, height - top - padBottom)
        const y = top + plotH + baseline
        const anchor: "end" | "middle" = rotate ? "end" : "middle"
        if (rotate) {
            for (const label of labels) label.transform = `rotate(-45 ${label.x} ${y})`
        }
        return {plotH, padBottom, axis: {font, step, y, anchor, labels}}
    }
    if (!hasAxis) return layout$(false, defaultBottom)

    // One measuring surface per chart, independent of the document and the display zoom.
    const ctx = typeof OffscreenCanvas === "undefined" ? null : new OffscreenCanvas(1, 1).getContext("2d")
    if (ctx) ctx.font = font
    const measure = (text: string) => ctx ? ctx.measureText(text).width : estimateAxisWidth$(text, fontSize)
    const horizontal = step - Math.min(6, step * 0.1)
    for (const [index, point] of chart.points.entries()) {
        const x = left + (index + 0.5) * step
        const text = point.label.replace(/[\t\r\n ]+/g, " ").trim()
        labels.push({x, text})
    }
    if (labels.every(label => measure(label.text) <= horizontal)) return layout$(false, defaultBottom)

    // At 45° the parallel baselines are step / √2 apart. Long labels may span
    // several slots, but must clear the left edge, the legend and the plot.
    const clearance = chart.showLegend ? 40 : 14
    const minPlotH = Math.min(100, Math.max(1, height - top - defaultBottom))
    const verticalLimit = (height - top - minPlotH - baseline - clearance) * Math.SQRT2
    const separation = step * Math.SQRT1_2
    const limit = separation < fontSize + 1 ? Math.min(verticalLimit, separation * 0.9) : verticalLimit
    const ellipsis = measure("…")
    let segmenter: Intl.Segmenter | undefined
    let drawnWidth = 0
    for (const label of labels) {
        const available = Math.max(0, Math.min(limit, (label.x - fontSize - 2) * Math.SQRT2))
        const width = measure(label.text)
        if (width <= available) {
            drawnWidth = Math.max(drawnWidth, width)
            continue
        }
        if (ellipsis >= available) {
            label.text = "…"
            label.textLength = available
            drawnWidth = Math.max(drawnWidth, available)
            continue
        }
        // Keep grapheme clusters intact, including combining marks and joined emoji.
        segmenter ??= new Intl.Segmenter(undefined, {granularity: "grapheme"})
        let prefix = ""
        for (const {segment} of segmenter.segment(label.text)) {
            if (measure(prefix + segment + "…") > available) break
            prefix += segment
        }
        label.text = prefix.trimEnd() + "…"
        drawnWidth = Math.max(drawnWidth, measure(label.text))
    }
    const bottom = Math.ceil(baseline + drawnWidth * Math.SQRT1_2 + clearance)
    return layout$(true, Math.max(defaultBottom, bottom))
}

export interface SkdChartGeometry$ {
    width: number
    height: number
    padLeft: number
    padRight: number
    padTop: number
    padBottom: number
    plotW: number
    plotH: number
    maxVal: number
    minVal: number
    axis: ReturnType<typeof categoryAxis$>["axis"]
    datumMap: Map<string, SkdChartDatum$>
}

export function buildChartGeometry$(chart: SkdChartData$, width = 760, height = 320): SkdChartGeometry$ {
    const padLeft = 64
    const padRight = 24
    const padTop = chart.title ? 38 : 20
    // Category slots must never claim space beyond a narrow SVG's right edge.
    const minPlotW = chart.chartType === "pie" || chart.chartType === "funnel" ? 120 : 1
    const plotW = Math.max(minPlotW, width - padLeft - padRight)
    const {axis, plotH, padBottom} = categoryAxis$(chart, plotW, padLeft, padTop, height)
    const datumMap = new Map<string, SkdChartDatum$>()
    for (const d of chart.data) {
        datumMap.set(`${d.seriesKey}\u001e${d.pointKey}`, d)
    }

    let maxVal = 0
    let minVal = 0
    if (chart.chartType === "stacked_bar") {
        for (const pt of chart.points) {
            let posSum = 0
            let negSum = 0
            for (const s of chart.series) {
                const d = datumMap.get(`${s.key}\u001e${pt.key}`)
                const v = d?.numericValue ?? 0
                if (v >= 0) posSum += v
                else negSum += v
            }
            if (posSum > maxVal) maxVal = posSum
            if (negSum < minVal) minVal = negSum
        }
    } else {
        for (const d of chart.data) {
            if (d.numericValue > maxVal) maxVal = d.numericValue
            if (d.numericValue < minVal) minVal = d.numericValue
        }
    }
    if (maxVal === minVal) maxVal = minVal + 1
    return {width, height, padLeft, padRight, padTop, padBottom, plotW, plotH, maxVal, minVal, datumMap, axis}
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
    const rad = ((angleDeg - 90) * Math.PI) / 180
    return {x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad)}
}

export function describeChartPieSlice$(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
    const sweep = endAngle - startAngle
    if (sweep >= 359.99) {
        return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`
    }
    const start = polarToCartesian(cx, cy, r, endAngle)
    const end = polarToCartesian(cx, cy, r, startAngle)
    const largeArc = sweep > 180 ? 1 : 0
    return `M ${cx} ${cy} L ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)} Z`
}

/**
 * Generates deterministic standalone SVG markup for Print Preview / HTML / embedded image export.
 * Contains ZERO action tokens or internal metadata (safe for export).
 */
export function renderChartSvgString$(chart: SkdChartData$, width = 760, height = 320): string {
    const g = buildChartGeometry$(chart, width, height)
    const parts: string[] = []
    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${g.width}" height="${g.height}" viewBox="0 0 ${g.width} ${g.height}" font-family="system-ui, -apple-system, sans-serif">`)
    parts.push(`<rect x="0" y="0" width="${g.width}" height="${g.height}" fill="#ffffff" stroke="#e2e8f0" stroke-width="1" rx="6"/>`)
    if (chart.title) {
        parts.push(`<text x="${g.width / 2}" y="24" text-anchor="middle" font-size="14" font-weight="600" fill="#0f172a">${escapeXml(chart.title)}</text>`)
    }

    const range = g.maxVal - g.minVal
    const yFor = (val: number) => g.padTop + g.plotH - ((val - g.minVal) / range) * g.plotH
    const zeroY = yFor(0)

    if (chart.chartType === "bar" || chart.chartType === "stacked_bar" || chart.chartType === "line") {
        for (let t = 0; t <= 4; t++) {
            const val = g.minVal + (range * t) / 4
            const y = yFor(val)
            parts.push(`<line x1="${g.padLeft}" y1="${y.toFixed(1)}" x2="${g.padLeft + g.plotW}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="1"/>`)
            parts.push(`<text x="${g.padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="#64748b">${escapeXml(formatChartNum$(val))}</text>`)
        }
        parts.push(`<line x1="${g.padLeft}" y1="${zeroY.toFixed(1)}" x2="${g.padLeft + g.plotW}" y2="${zeroY.toFixed(1)}" stroke="#94a3b8" stroke-width="1.2"/>`)

        const slotW = g.axis.step

        if (chart.chartType === "bar") {
            const nSer = Math.max(1, chart.series.length)
            const groupW = Math.max(12, slotW * 0.72)
            const barW = Math.max(4, groupW / nSer - 2)
            chart.points.forEach((pt, pi) => {
                const gx = g.padLeft + pi * slotW + (slotW - groupW) / 2
                chart.series.forEach((s, si) => {
                    const d = g.datumMap.get(`${s.key}\u001e${pt.key}`)
                    if (!d) return
                    const bx = gx + si * (groupW / nSer) + 1
                    const yTop = Math.min(zeroY, yFor(d.numericValue))
                    const h = Math.max(1, Math.abs(yFor(d.numericValue) - zeroY))
                    parts.push(`<rect x="${bx.toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" fill="${escapeXml(chartSeriesColor$(si, s.color))}" rx="2"/>`)
                    if (chart.showValues) {
                        parts.push(`<text x="${(bx + barW / 2).toFixed(1)}" y="${(yTop - 3).toFixed(1)}" text-anchor="middle" font-size="9" fill="#334155">${escapeXml(formatChartNum$(d.numericValue))}</text>`)
                    }
                })
            })
        } else if (chart.chartType === "stacked_bar") {
            const barW = Math.max(10, Math.min(54, slotW * 0.6))
            chart.points.forEach((pt, pi) => {
                const bx = g.padLeft + pi * slotW + (slotW - barW) / 2
                let posAcc = 0
                let negAcc = 0
                chart.series.forEach((s, si) => {
                    const d = g.datumMap.get(`${s.key}\u001e${pt.key}`)
                    if (!d || d.numericValue === 0) return
                    const v = d.numericValue
                    const y0 = v >= 0 ? yFor(posAcc + v) : yFor(negAcc)
                    const y1 = v >= 0 ? yFor(posAcc) : yFor(negAcc + v)
                    if (v >= 0) posAcc += v
                    else negAcc += v
                    parts.push(`<rect x="${bx.toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(1, Math.abs(y1 - y0)).toFixed(1)}" fill="${escapeXml(chartSeriesColor$(si, s.color))}"/>`)
                })
            })
        } else {
            chart.series.forEach((s, si) => {
                const col = escapeXml(chartSeriesColor$(si, s.color))
                const coords: string[] = []
                chart.points.forEach((pt, pi) => {
                    const d = g.datumMap.get(`${s.key}\u001e${pt.key}`)
                    if (!d) return
                    const cx = g.padLeft + (pi + 0.5) * slotW
                    const cy = yFor(d.numericValue)
                    coords.push(`${cx.toFixed(1)},${cy.toFixed(1)}`)
                })
                if (coords.length > 1) {
                    parts.push(`<polyline fill="none" stroke="${col}" stroke-width="2.2" points="${escapeXml(coords.join(" "))}"/>`)
                }
                chart.points.forEach((pt, pi) => {
                    const d = g.datumMap.get(`${s.key}\u001e${pt.key}`)
                    if (!d) return
                    const cx = g.padLeft + (pi + 0.5) * slotW
                    const cy = yFor(d.numericValue)
                    parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" fill="${col}" stroke="#ffffff" stroke-width="1.5"/>`)
                    if (chart.showValues) {
                        parts.push(`<text x="${cx.toFixed(1)}" y="${(cy - 7).toFixed(1)}" text-anchor="middle" font-size="9" fill="#334155">${escapeXml(formatChartNum$(d.numericValue))}</text>`)
                    }
                })
            })
        }
        for (const {x, text, textLength, transform} of g.axis.labels) {
            const fit = textLength === undefined ? "" : ` textLength="${textLength}" lengthAdjust="spacingAndGlyphs"`
            const rotation = transform ? ` transform="${transform}"` : ""
            parts.push(`<text x="${x}" y="${g.axis.y}" text-anchor="${g.axis.anchor}" style="font: ${g.axis.font}" fill="#334155"${rotation}${fit}>${escapeXml(text)}</text>`)
        }
    } else if (chart.chartType === "pie") {
        const items = chart.data.filter(d => d.numericValue > 0)
        const total = items.reduce((s, d) => s + d.numericValue, 0) || 1
        const cx = g.width * 0.36
        const cy = g.padTop + g.plotH * 0.52
        const r = Math.min(g.plotW * 0.34, g.plotH * 0.44)
        let angle = 0
        items.forEach((d, idx) => {
            const sweep = (d.numericValue / total) * 360
            const path = describeChartPieSlice$(cx, cy, r, angle, angle + sweep)
            const col = escapeXml(chartSeriesColor$(idx))
            parts.push(`<path d="${escapeXml(path)}" fill="${col}" stroke="#ffffff" stroke-width="1.5"/>`)
            const pct = ((d.numericValue / total) * 100).toFixed(1)
            const ly = g.padTop + 18 + idx * 18
            if (ly < g.height - 10) {
                parts.push(`<rect x="${(cx + r + 24).toFixed(1)}" y="${(ly - 9).toFixed(1)}" width="10" height="10" fill="${col}" rx="2"/>`)
                parts.push(`<text x="${(cx + r + 38).toFixed(1)}" y="${ly.toFixed(1)}" font-size="11" fill="#334155">${escapeXml(d.pointLabel)} (${escapeXml(formatChartNum$(d.numericValue))} · ${pct}%)</text>`)
            }
            angle += sweep
        })
    } else if (chart.chartType === "funnel") {
        const items = [...chart.data].filter(d => d.numericValue >= 0).sort((a, b) => b.numericValue - a.numericValue)
        const maxV = Math.max(1, items[0]?.numericValue ?? 1)
        const n = Math.max(1, items.length)
        const stageH = Math.max(18, (g.plotH - 8) / n)
        const centerX = g.padLeft + g.plotW / 2
        const maxW = g.plotW * 0.78
        items.forEach((d, idx) => {
            const topW = Math.max(24, (d.numericValue / maxV) * maxW)
            const nextV = items[idx + 1]?.numericValue ?? d.numericValue * 0.65
            const botW = Math.max(18, (nextV / maxV) * maxW)
            const y0 = g.padTop + idx * stageH
            const y1 = y0 + stageH - 3
            const pts = [
                `${(centerX - topW / 2).toFixed(1)},${y0.toFixed(1)}`,
                `${(centerX + topW / 2).toFixed(1)},${y0.toFixed(1)}`,
                `${(centerX + botW / 2).toFixed(1)},${y1.toFixed(1)}`,
                `${(centerX - botW / 2).toFixed(1)},${y1.toFixed(1)}`,
            ].join(" ")
            parts.push(`<polygon points="${escapeXml(pts)}" fill="${escapeXml(chartSeriesColor$(idx))}" stroke="#ffffff" stroke-width="1"/>`)
            parts.push(`<text x="${centerX.toFixed(1)}" y="${((y0 + y1) / 2 + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="#ffffff">${escapeXml(d.pointLabel)}: ${escapeXml(formatChartNum$(d.numericValue))}</text>`)
        })
    }

    if (chart.showLegend && chart.chartType !== "pie" && chart.chartType !== "funnel") {
        let lx = g.padLeft
        const ly = g.height - 16
        chart.series.forEach((s, si) => {
            const col = escapeXml(chartSeriesColor$(si, s.color))
            parts.push(`<rect x="${lx}" y="${ly - 9}" width="10" height="10" fill="${col}" rx="2"/>`)
            parts.push(`<text x="${lx + 14}" y="${ly}" font-size="11" fill="#334155">${escapeXml(s.label)}</text>`)
            lx += Math.max(76, s.label.length * 7 + 28)
        })
    }

    parts.push("</svg>")
    return parts.join("")
}
