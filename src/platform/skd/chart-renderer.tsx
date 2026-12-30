/**
 * Built-in Platform SVG Chart Renderer for SKD Reports (UNF-SKD-01).
 *
 * ZERO external dependencies (pure React + inline SVG).
 * Clicking any bar/slice/point dispatches its server-minted `SkdCellActionRef$` token
 * to `on_detail_processing$` / `DetailsProcess`.
 */
import {useMemo, useRef, useState, type MouseEvent, type ReactNode} from "react"
import type {DetailMenuAnchor$} from "src/platform/spreadsheet/viewer"
import {
    buildChartGeometry$,
    chartSeriesColor$,
    describeChartPieSlice$,
    formatChartNum$,
    renderChartSvgString$,
} from "./chart-svg"
import type {SkdCellActionRef$, SkdChartData$, SkdChartDatum$} from "./types"

export {renderChartSvgString$}

export function SkdChartView$({
    chart,
    actions,
    onDatumClick,
}: {
    chart: SkdChartData$
    actions?: Record<string, SkdCellActionRef$>
    onDatumClick?: (datum: SkdChartDatum$, action: SkdCellActionRef$ | undefined, anchor: DetailMenuAnchor$) => void
}): ReactNode {
    const [hovered, setHovered] = useState<SkdChartDatum$ | null>(null)
    const g = useMemo(() => buildChartGeometry$(chart), [chart])
    const slotW = g.axis.step
    const range = g.maxVal - g.minVal
    const yFor = (val: number) => g.padTop + g.plotH - ((val - g.minVal) / range) * g.plotH
    const zeroY = yFor(0)

    const container = useRef<HTMLDivElement>(null)
    const clickDatum = (d: SkdChartDatum$, event: MouseEvent<SVGElement>) => {
        const anchor$ = container.current
        if (!anchor$) return
        onDatumClick?.(d, actions?.[d.actionKey], {
            anchor$, returnFocus$: anchor$, point$: {x: event.clientX, y: event.clientY},
        })
    }

    return (
        <div
            ref={container} tabIndex={-1}
            data-testid="skd-chart-container"
            data-chart-type={chart.chartType}
            style={{position: "relative"}}
        >
            <svg
                data-testid="skd-chart-svg"
                data-chart-type={chart.chartType}
                viewBox={`0 0 ${g.width} ${g.height}`}
                style={{width: "100%", maxWidth: `${g.width}px`, height: "auto", display: "block"}}
                role="img"
                aria-label={chart.title || `SKD ${chart.chartType} chart`}
            >
                <rect x={0} y={0} width={g.width} height={g.height} fill="#ffffff" stroke="#e2e8f0" strokeWidth={1} rx={6}/>
                {chart.title && (
                    <text x={g.width / 2} y={24} textAnchor="middle" fontSize={14} fontWeight={600} fill="#0f172a">
                        {chart.title}
                    </text>
                )}

                {(chart.chartType === "bar" || chart.chartType === "stacked_bar" || chart.chartType === "line") && (
                    <>
                        {[0, 1, 2, 3, 4].map(t => {
                            const val = g.minVal + (range * t) / 4
                            const y = yFor(val)
                            return (
                                <g key={t}>
                                    <line x1={g.padLeft} y1={y} x2={g.padLeft + g.plotW} y2={y} stroke="#e2e8f0" strokeWidth={1}/>
                                    <text x={g.padLeft - 8} y={y + 4} textAnchor="end" fontSize={10} fill="#64748b">
                                        {formatChartNum$(val)}
                                    </text>
                                </g>
                            )
                        })}
                        <line x1={g.padLeft} y1={zeroY} x2={g.padLeft + g.plotW} y2={zeroY} stroke="#94a3b8" strokeWidth={1.2}/>
                    </>
                )}

                {chart.chartType === "bar" && (() => {
                    const nSer = Math.max(1, chart.series.length)
                    const groupW = Math.max(12, slotW * 0.72)
                    const barW = Math.max(4, groupW / nSer - 2)
                    return chart.points.map((pt, pi) => {
                        const gx = g.padLeft + pi * slotW + (slotW - groupW) / 2
                        return (
                            <g key={pt.key}>
                                {chart.series.map((s, si) => {
                                    const d = g.datumMap.get(`${s.key}\u001e${pt.key}`)
                                    if (!d) return null
                                    const bx = gx + si * (groupW / nSer) + 1
                                    const yTop = Math.min(zeroY, yFor(d.numericValue))
                                    const h = Math.max(2, Math.abs(yFor(d.numericValue) - zeroY))
                                    const act = actions?.[d.actionKey]
                                    return (
                                        <g key={d.actionKey}>
                                            <rect
                                                x={bx}
                                                y={yTop}
                                                width={barW}
                                                height={h}
                                                rx={2}
                                                fill={chartSeriesColor$(si, s.color)}
                                                opacity={hovered && hovered.actionKey !== d.actionKey ? 0.65 : 1}
                                                style={{cursor: act ? "pointer" : "default"}}
                                                data-testid="skd-chart-datum"
                                                data-series={d.seriesLabel}
                                                data-point={d.pointLabel}
                                                data-action-token={act?.token ?? ""}
                                                onMouseEnter={() => setHovered(d)}
                                                onMouseLeave={() => setHovered(null)}
                                                onClick={event => clickDatum(d, event)}
                                            />
                                            {chart.showValues && (
                                                <text x={bx + barW / 2} y={yTop - 3} textAnchor="middle" fontSize={9} fill="#334155">
                                                    {formatChartNum$(d.numericValue)}
                                                </text>
                                            )}
                                        </g>
                                    )
                                })}
                            </g>
                        )
                    })
                })()}

                {chart.chartType === "stacked_bar" && (() => {
                    const barW = Math.max(10, Math.min(54, slotW * 0.6))
                    return chart.points.map((pt, pi) => {
                        const bx = g.padLeft + pi * slotW + (slotW - barW) / 2
                        let posAcc = 0
                        let negAcc = 0
                        return (
                            <g key={pt.key}>
                                {chart.series.map((s, si) => {
                                    const d = g.datumMap.get(`${s.key}\u001e${pt.key}`)
                                    if (!d || d.numericValue === 0) return null
                                    const v = d.numericValue
                                    const y0 = v >= 0 ? yFor(posAcc + v) : yFor(negAcc)
                                    const y1 = v >= 0 ? yFor(posAcc) : yFor(negAcc + v)
                                    if (v >= 0) posAcc += v
                                    else negAcc += v
                                    const act = actions?.[d.actionKey]
                                    return (
                                        <rect
                                            key={d.actionKey}
                                            x={bx}
                                            y={Math.min(y0, y1)}
                                            width={barW}
                                            height={Math.max(2, Math.abs(y1 - y0))}
                                            fill={chartSeriesColor$(si, s.color)}
                                            style={{cursor: act ? "pointer" : "default"}}
                                            data-testid="skd-chart-datum"
                                            data-series={d.seriesLabel}
                                            data-point={d.pointLabel}
                                            data-action-token={act?.token ?? ""}
                                            onMouseEnter={() => setHovered(d)}
                                            onMouseLeave={() => setHovered(null)}
                                            onClick={event => clickDatum(d, event)}
                                        />
                                    )
                                })}
                            </g>
                        )
                    })
                })()}

                {chart.chartType === "line" && chart.series.map((s, si) => {
                    const col = chartSeriesColor$(si, s.color)
                    const ptsList: {d: SkdChartDatum$; cx: number; cy: number}[] = []
                    chart.points.forEach((pt, pi) => {
                        const d = g.datumMap.get(`${s.key}\u001e${pt.key}`)
                        if (!d) return
                        ptsList.push({d, cx: g.padLeft + (pi + 0.5) * slotW, cy: yFor(d.numericValue)})
                    })
                    return (
                        <g key={s.key}>
                            {ptsList.length > 1 && (
                                <polyline
                                    fill="none"
                                    stroke={col}
                                    strokeWidth={2.2}
                                    points={ptsList.map(p => `${p.cx},${p.cy}`).join(" ")}
                                />
                            )}
                            {ptsList.map(({d, cx, cy}) => {
                                const act = actions?.[d.actionKey]
                                return (
                                    <g key={d.actionKey}>
                                        <circle
                                            cx={cx}
                                            cy={cy}
                                            r={hovered?.actionKey === d.actionKey ? 6 : 4.5}
                                            fill={col}
                                            stroke="#ffffff"
                                            strokeWidth={1.5}
                                            style={{cursor: act ? "pointer" : "default"}}
                                            data-testid="skd-chart-datum"
                                            data-series={d.seriesLabel}
                                            data-point={d.pointLabel}
                                            data-action-token={act?.token ?? ""}
                                            onMouseEnter={() => setHovered(d)}
                                            onMouseLeave={() => setHovered(null)}
                                            onClick={event => clickDatum(d, event)}
                                        />
                                        {chart.showValues && (
                                            <text x={cx} y={cy - 8} textAnchor="middle" fontSize={9} fill="#334155">
                                                {formatChartNum$(d.numericValue)}
                                            </text>
                                        )}
                                    </g>
                                )
                            })}
                        </g>
                    )
                })}

                {g.axis.labels.map(({x, text, textLength, transform}, i) => (
                    <text key={chart.points[i].key} x={x} y={g.axis.y} textAnchor={g.axis.anchor} transform={transform} fill="#334155"
                          style={{font: g.axis.font}} textLength={textLength} lengthAdjust="spacingAndGlyphs"
                          aria-label={chart.points[i].label}>
                        {text}
                    </text>
                ))}

                {chart.chartType === "pie" && (() => {
                    const items = chart.data.filter(d => d.numericValue > 0)
                    const total = items.reduce((s, d) => s + d.numericValue, 0) || 1
                    const cx = g.width * 0.36
                    const cy = g.padTop + g.plotH * 0.52
                    const r = Math.min(g.plotW * 0.34, g.plotH * 0.44)
                    let angle = 0
                    return items.map((d, idx) => {
                        const sweep = (d.numericValue / total) * 360
                        const path = describeChartPieSlice$(cx, cy, r, angle, angle + sweep)
                        angle += sweep
                        const col = chartSeriesColor$(idx)
                        const pct = ((d.numericValue / total) * 100).toFixed(1)
                        const ly = g.padTop + 18 + idx * 18
                        const act = actions?.[d.actionKey]
                        return (
                            <g key={d.actionKey}>
                                <path
                                    d={path}
                                    fill={col}
                                    stroke="#ffffff"
                                    strokeWidth={1.5}
                                    style={{cursor: act ? "pointer" : "default"}}
                                    data-testid="skd-chart-datum"
                                    data-series={d.seriesLabel}
                                    data-point={d.pointLabel}
                                    data-action-token={act?.token ?? ""}
                                    onMouseEnter={() => setHovered(d)}
                                    onMouseLeave={() => setHovered(null)}
                                    onClick={event => clickDatum(d, event)}
                                />
                                {ly < g.height - 10 && (
                                    <g>
                                        <rect x={cx + r + 24} y={ly - 9} width={10} height={10} fill={col} rx={2}/>
                                        <text x={cx + r + 38} y={ly} fontSize={11} fill="#334155">
                                            {d.pointLabel} ({formatChartNum$(d.numericValue)} · {pct}%)
                                        </text>
                                    </g>
                                )}
                            </g>
                        )
                    })
                })()}

                {chart.chartType === "funnel" && (() => {
                    const items = [...chart.data].filter(d => d.numericValue >= 0).sort((a, b) => b.numericValue - a.numericValue)
                    const maxV = Math.max(1, items[0]?.numericValue ?? 1)
                    const n = Math.max(1, items.length)
                    const stageH = Math.max(18, (g.plotH - 8) / n)
                    const centerX = g.padLeft + g.plotW / 2
                    const maxW = g.plotW * 0.78
                    return items.map((d, idx) => {
                        const topW = Math.max(24, (d.numericValue / maxV) * maxW)
                        const nextV = items[idx + 1]?.numericValue ?? d.numericValue * 0.65
                        const botW = Math.max(18, (nextV / maxV) * maxW)
                        const y0 = g.padTop + idx * stageH
                        const y1 = y0 + stageH - 3
                        const pts = [
                            `${centerX - topW / 2},${y0}`,
                            `${centerX + topW / 2},${y0}`,
                            `${centerX + botW / 2},${y1}`,
                            `${centerX - botW / 2},${y1}`,
                        ].join(" ")
                        const act = actions?.[d.actionKey]
                        return (
                            <g key={d.actionKey}>
                                <polygon
                                    points={pts}
                                    fill={chartSeriesColor$(idx)}
                                    stroke="#ffffff"
                                    strokeWidth={1}
                                    style={{cursor: act ? "pointer" : "default"}}
                                    data-testid="skd-chart-datum"
                                    data-series={d.seriesLabel}
                                    data-point={d.pointLabel}
                                    data-action-token={act?.token ?? ""}
                                    onMouseEnter={() => setHovered(d)}
                                    onMouseLeave={() => setHovered(null)}
                                    onClick={event => clickDatum(d, event)}
                                />
                                <text x={centerX} y={(y0 + y1) / 2 + 4} textAnchor="middle" fontSize={11} fontWeight={600} fill="#ffffff" pointerEvents="none">
                                    {d.pointLabel}: {formatChartNum$(d.numericValue)}
                                </text>
                            </g>
                        )
                    })
                })()}

                {chart.showLegend && chart.chartType !== "pie" && chart.chartType !== "funnel" && (() => {
                    let lx = g.padLeft
                    const ly = g.height - 16
                    return chart.series.map((s, si) => {
                        const x = lx
                        lx += Math.max(76, s.label.length * 7 + 28)
                        return (
                            <g key={s.key}>
                                <rect x={x} y={ly - 9} width={10} height={10} fill={chartSeriesColor$(si, s.color)} rx={2}/>
                                <text x={x + 14} y={ly} fontSize={11} fill="#334155">{s.label}</text>
                            </g>
                        )
                    })
                })()}
            </svg>
            {hovered && (
                <div
                    data-testid="skd-chart-tooltip"
                    style={{
                        position: "absolute",
                        bottom: "0.25rem",
                        right: "0.25rem",
                        pointerEvents: "none",
                        fontSize: "0.82em",
                        color: "#0f172a",
                        background: "#f8fafc",
                        border: "1px solid #cbd5e1",
                        borderRadius: "4px",
                        padding: "0.2rem 0.5rem",
                        display: "inline-block",
                    }}
                >
                    <strong>{hovered.seriesLabel}</strong> · {hovered.pointLabel}: {formatChartNum$(hovered.numericValue)}
                </div>
            )}
        </div>
    )
}
