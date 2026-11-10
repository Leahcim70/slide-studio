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
