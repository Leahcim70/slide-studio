import * as echarts from "echarts";
import { scale, withUnit, type Theme } from "./theme";

// ECharts draws static SVG on the server (SSR mode): no script in the slide, no animation, sharp in PDF.
// Colours are passed as hex values because var() does not resolve in SVG presentation attributes.
export type ChartCtx = {theme: Theme; color: (category: string) => string; bg: string};
type Datum = {label: string; value: number; category: string};

function svg(width: number, height: number, ctx: ChartCtx, option: echarts.EChartsCoreOption) {
  const chart = echarts.init(null, null, {renderer: "svg", ssr: true, width, height});
  chart.setOption({animation: false, textStyle: {fontFamily: ctx.theme.body}, ...option});
  const out = chart.renderToSVGString();
  chart.dispose();
  return out;
}

export function donutSvg(data: Datum[], ctx: ChartCtx, size: number) {
  return svg(size, size, ctx, {series: [{
    type: "pie", radius: ["70%", "98%"], startAngle: 90, silent: true, label: {show: false}, labelLine: {show: false},
    itemStyle: {borderColor: ctx.bg, borderWidth: 6},
    data: data.map(d => ({value: d.value, name: d.label, itemStyle: {color: ctx.color(d.category)}})),
  }]});
}

// Horizontal bars, sorted descending. The value stands at the bar end, the optional badge under the label:
// each text is anchored on its own, so nothing depends on the estimated width of another text.
export function barsSvg(items: (Datum & {badge: string | null})[], unit: string, ctx: ChartCtx, width: number, height: number) {
  const sorted = [...items].sort((a, b) => b.value - a.value), t = ctx.theme;
  // Text widths are estimated (no canvas on the server); the DOM lint measures the real result.
  const labelW = Math.min(480, Math.max(...sorted.map(i => Math.max(i.label.length * scale.text, (i.badge ?? "").length * scale.caption))) * 0.6 + 8);
  const valueW = withUnit(sorted[0].value, unit).length * scale.kpi * 0.6 + 28;
  return svg(width, height, ctx, {
    grid: {left: labelW + 24, right: valueW, top: 0, bottom: 0},
    xAxis: {type: "value", show: false, max: sorted[0].value},
    yAxis: {type: "category", inverse: true, data: sorted.map(i => i.label), axisLine: {show: false}, axisTick: {show: false},
      axisLabel: {margin: 24, formatter: (_: string, i: number) => `{n|${sorted[i].label}}${sorted[i].badge ? `\n{b|${sorted[i].badge}}` : ""}`,
        rich: {n: {fontSize: scale.text, color: t.text, lineHeight: 36}, b: {fontSize: scale.caption, color: t.muted, lineHeight: 32}}}},
    series: [{
      type: "bar", silent: true, barWidth: Math.min(72, height / sorted.length * 0.5), barMinHeight: 6,
      data: sorted.map(i => ({value: i.value, itemStyle: {color: ctx.color(i.category), borderRadius: [0, 10, 10, 0]}})),
      label: {show: true, position: "right", distance: 20, fontSize: scale.kpi, fontWeight: 700, fontFamily: t.head, color: t.text,
        formatter: (p: {dataIndex: number}) => withUnit(sorted[p.dataIndex].value, unit)},
    }],
  });
}

const alpha = (hex: string, a: number) => `rgba(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(",")},${a})`;

// Moves label positions apart until they are at least `gap` px from each other, staying inside [lo, hi].
function spread(ys: number[], gap: number, lo: number, hi: number) {
  const order = ys.map((y, i) => ({y, i})).sort((a, b) => a.y - b.y);
  order.forEach((o, k) => { o.y = Math.max(o.y, k ? order[k - 1].y + gap : lo); });
  for (let k = order.length - 1; k >= 0; k--) order[k].y = Math.min(order[k].y, k === order.length - 1 ? hi : order[k + 1].y - gap);
  const out: number[] = [];
  order.forEach(o => { out[o.i] = o.y; });
  return out;
}

// Lines with the values at both ends instead of a legend; the leading series gets an area fill.
// Every label is a single text in one style, so its position never depends on an estimated width.
// The y scale is fixed here so label positions can be computed and close values moved apart.
export function trendSvg(series: {label: string; category: string; points: {x: string; y: number}[]}[], unit: string, ctx: ChartCtx, width: number, height: number) {
  const t = ctx.theme, n = series[0].points.length - 1, top = 28, bottom = 64;
  const lead = series.reduce((a, b) => b.points[n].y > a.points[n].y ? b : a);
  const max = Math.max(...series.flatMap(s => s.points.map(p => p.y))) * 1.04 || 1;
  const px = (v: number) => top + (1 - v / max) * (height - top - bottom);
  const offsets = (k: number) => { const ys = series.map(s => px(s.points[k].y)); return spread(ys, scale.text * 1.4, top, height - bottom).map((y, i) => y - ys[i]); };
  const startOff = offsets(0), endOff = offsets(n);
  const endW = Math.max(...series.map(s => `${s.label} ${withUnit(s.points[n].y, unit)}`.length)) * scale.text * 0.62 + 32;
  const startW = Math.max(...series.map(s => withUnit(s.points[0].y, unit).length)) * scale.text * 0.6 + 32;
  return svg(width, height, ctx, {
    grid: {left: startW, right: endW, top, bottom},
    xAxis: {type: "category", data: series[0].points.map(p => p.x), boundaryGap: false, axisTick: {show: false},
      axisLine: {lineStyle: {color: t.cardBorder, width: 2}}, axisLabel: {fontSize: scale.caption, color: t.muted, margin: 24}},
    yAxis: {type: "value", min: 0, max, show: false},
    series: series.map((s, si) => {
      const color = ctx.color(s.category);
      return {
        type: "line", silent: true, symbol: "circle", symbolSize: 16, lineStyle: {width: 5, color}, itemStyle: {color},
        areaStyle: s === lead ? {color, opacity: .16} : undefined,
        data: s.points.map((p, i) => ({value: p.y, label:
          i === 0 ? {show: true, position: "left", distance: 18, offset: [0, startOff[si]], fontSize: scale.text, color: t.muted, formatter: withUnit(p.y, unit)}
          : i === n ? {show: true, position: "right", distance: 18, offset: [0, endOff[si]], fontSize: scale.text, fontWeight: 700, color: t.text, formatter: `${s.label} ${withUnit(p.y, unit)}`}
          : {show: false}})),
      };
    }),
  });
}

// Actual vs. forecast columns per group; the forecast is translucent with an outline.
export function columnsSvg(groups: {label: string; category: string; actual: number; forecast: number | null}[], unit: string, periods: {actual: string; forecast: string}, ctx: ChartCtx, width: number, height: number) {
  const t = ctx.theme, forecast = groups.some(g => g.forecast !== null);
  const label = (period: string, values: (number | null)[]) => ({
    show: true, position: "top", distance: 12,
    formatter: (p: {dataIndex: number}) => `${period ? `{p|${period}}\n` : ""}{v|${withUnit(values[p.dataIndex] ?? 0, unit)}}`,
    rich: {v: {fontSize: scale.text, fontWeight: 700, fontFamily: t.head, color: t.text, lineHeight: 38}, p: {fontSize: scale.caption, color: t.muted, lineHeight: 30}},
  });
  const bar = {type: "bar", silent: true, barMinHeight: 8, barMaxWidth: 120, barGap: "18%", barCategoryGap: "32%"};
  return svg(width, height, ctx, {
    grid: {left: 0, right: 0, top: 92, bottom: 64},
    xAxis: {type: "category", data: groups.map(g => g.label), axisTick: {show: false}, axisLine: {lineStyle: {color: t.cardBorder, width: 2}}, axisLabel: {fontSize: scale.text, color: t.text, margin: 22}},
    yAxis: {type: "value", min: 0, show: false},
    series: [
      {...bar, label: label(forecast ? periods.actual : "", groups.map(g => g.actual)), data: groups.map(g => ({value: g.actual, itemStyle: {color: ctx.color(g.category), borderRadius: [10, 10, 0, 0]}}))},
      ...(forecast ? [{...bar, label: label(periods.forecast, groups.map(g => g.forecast)), data: groups.map(g => ({value: g.forecast ?? "-", itemStyle: {color: alpha(ctx.color(g.category), .2), borderColor: ctx.color(g.category), borderWidth: 4, borderRadius: [10, 10, 0, 0]}}))}] : []),
    ],
  });
}
