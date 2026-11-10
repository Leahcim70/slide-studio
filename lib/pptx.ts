import pptxgen from "pptxgenjs";
import { crc32, deflateSync } from "node:zlib";
import { colorFor, fmt, type Deck, type Slide, type Source } from "./schema";

// Design system (dark agency look). Only five type sizes: 60 hero · 32 title · 20 figure · 14 text · 12 caption (+48 on the title slide).
const C = {bg: "0B1020", glow: "1A2550", card: "121A36", border: "26315A", head: "EEF1F8", body: "E3E7F5", muted: "A3ADC8", source: "8A94B0", eyebrow: "3DD6B5", hl1: "3B2FA0", hl2: "1B3A8C"};
const HEAD = "Sora", BODY = "Inter";
const W = 13.333, M = 0.9, CW = W - 2 * M, TOP = 2.45, BOTTOM = 6.4;
type Box = {x: number; y: number; w: number; h: number};
type Pptx = InstanceType<typeof pptxgen>;
type PSlide = ReturnType<Pptx["addSlide"]>;

const withUnit = (v: number, unit: string) => unit ? `${fmt(v)} ${unit}` : fmt(v);
// Chart labels are formatted by PowerPoint (locale decides the separators). Short units (%, GW) go into
// the label as a quoted literal; long ones ("Mrd. $") would wrap, so they move to a caption above the chart.
// Bar labels sit next to the bar end where width is scarce: numbers only, unit in the caption.
const shortUnit = (unit: string) => unit.length <= 3 ? unit : "";
const labelFormat = (values: number[], unit: string) => `${values.every(Number.isInteger) ? "#,##0" : "#,##0.0"}${shortUnit(unit) ? `" ${unit}"` : ""}`;
const unitCaption = (s: PSlide, unit: string, box: Box, always = false) => { if (unit && (always || !shortUnit(unit))) txt(s, `in ${unit}`, box, {fontSize: 12, color: C.muted}); };
// Pick the largest allowed size at which every value fits the width (rough average glyph width 0.6 em).
const fitSize = (texts: string[], width: number, sizes = [32, 20, 14]) => sizes.find(sz => texts.every(t => t.length * sz * .6 / 72 <= width)) ?? sizes.at(-1)!;
const rgb = (hex: string) => [0, 2, 4].map(k => parseInt(hex.slice(k, k + 2), 16));
const mix = (a: string, b: string, t: number) => rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, "0")).join("").toUpperCase();

// Gradients are not available as shape fills in pptxgenjs, so they are rendered as small PNGs (stdlib zlib only).
function png(w: number, h: number, pixel: (x: number, y: number) => number[]) {
  const row = w * 4 + 1, raw = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * row + 1 + x * 4);
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), data.length + 8);
    return out;
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return "image/png;base64," + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}
const cache = new Map<string, string>();
const cached = (key: string, make: () => string) => cache.get(key) ?? (cache.set(key, make()), cache.get(key)!);
// Soft radial glow from one corner: 0 = top right, 1 = bottom left.
const background = (corner: number) => cached(`bg${corner}`, () => {
  const w = 800, h = 450, [cx, cy] = corner ? [0, h] : [w, 0], a = rgb(C.bg), b = rgb(C.glow);
  return png(w, h, (x, y) => { const k = (1 - Math.min(1, Math.hypot(x - cx, y - cy) / (w * 0.8))) ** 2; return [...a.map((v, i) => Math.round(v + (b[i] - v) * k)), 255]; });
});
const gradientCard = (wIn: number, hIn: number) => cached(`card${wIn}x${hIn}`, () => {
  const s = 100, w = Math.round(wIn * s), h = Math.round(hIn * s), r = 0.15 * s, a = rgb(C.hl1), b = rgb(C.hl2);
  return png(w, h, (x, y) => {
    const dx = Math.max(r - x, x - (w - 1 - r), 0), dy = Math.max(r - y, y - (h - 1 - r), 0);
    const alpha = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(dx, dy))), t = (x / w + y / h) / 2;
    return [...a.map((v, i) => Math.round(v + (b[i] - v) * t)), Math.round(alpha * 255)];
  });
});
const glow = (color: string) => cached(`glow${color}`, () => {
  const n = 400, c = rgb(color);
  return png(n, n, (x, y) => [...c, Math.round(150 * (1 - Math.min(1, Math.hypot(x - n / 2, y - n / 2) / (n / 2))) ** 2)]);
});

function txt(s: PSlide, text: string | pptxgen.TextProps[], box: Box, o: pptxgen.TextPropsOptions = {}) {
  s.addText(text, {lang: "de-DE", margin: 0, fontFace: BODY, fontSize: 14, color: C.body, valign: "top", ...box, ...o});
}
const card = (p: Pptx, s: PSlide, box: Box) => s.addShape(p.ShapeType.roundRect, {...box, fill: {color: C.card}, line: {color: C.border, width: 1}, rectRadius: 0.15});
function highlight(s: PSlide, box: Box, value: string, text: string) {
  if (box.h < .8 || box.w < 1) return; // no room left on this layout: the value stays in the notes
  s.addImage({data: gradientCard(box.w, box.h), ...box});
  txt(s, value, {x: box.x + .3, y: box.y + .25, w: box.w - .6, h: .6}, {fontFace: HEAD, fontSize: 32, bold: true, color: "FFFFFF"});
  txt(s, text, {x: box.x + .3, y: box.y + .95, w: box.w - .6, h: Math.max(.3, box.h - 1.1)}, {color: "FFFFFF"});
}
const transparent = {fill: {color: C.bg, transparency: 100}};
const chartBase = {
  showLegend: false, showTitle: false, valAxisHidden: true, valGridLine: {style: "none" as const}, catGridLine: {style: "none" as const},
  catAxisLineShow: false, catAxisLabelColor: C.muted, catAxisLabelFontFace: BODY, catAxisLabelFontSize: 14,
  chartArea: transparent, plotArea: transparent, showValue: true, dataLabelColor: C.body, dataLabelFontFace: HEAD, dataLabelFontSize: 14,
};

// --- one renderer per catalogue type -------------------------------------------------------------
const renderers: Record<Slide["type"], (p: Pptx, s: PSlide, d: Slide) => void> = {
  anteile(p, s, d) { // B: donut with hero in the middle, legend with values, highlight card
    const colors = d.categories.map((c, i) => colorFor(c.label, i));
    s.addChart(p.ChartType.doughnut, [{name: d.title, labels: d.categories.map(c => c.label), values: d.categories.map(c => c.values[0])}],
      {...chartBase, x: M - .1, y: TOP - .3, w: 4.4, h: 4.3, holeSize: 78, firstSliceAng: 0, chartColors: colors, showValue: false, dataBorder: {pt: 2, color: C.bg}});
    txt(s, d.hero.value, {x: M, y: TOP + 1.2, w: 4.2, h: .9}, {fontFace: HEAD, fontSize: fitSize([d.hero.value], 2.6, [60, 32]), bold: true, color: C.head, align: "center", valign: "middle"});
    txt(s, d.hero.label, {x: M + .7, y: TOP + 2.1, w: 2.8, h: .35}, {color: C.muted, align: "center"});
    const x = M + 4.9, hasHighlight = Boolean(d.highlight.value || d.highlight.text);
    const row = Math.min(.52, (BOTTOM - TOP - (hasHighlight ? 1.7 : 0)) / d.categories.length); // legend shrinks for many segments
    d.categories.forEach((c, i) => {
      const y = TOP + .1 + i * row;
      s.addShape(p.ShapeType.rect, {x, y: y + row / 2 - .1, w: .2, h: .2, fill: {color: colors[i]}, line: {color: colors[i], width: 0}});
      txt(s, c.label, {x: x + .4, y, w: 3.6, h: row}, {valign: "middle"});
      txt(s, withUnit(c.values[0], d.unit), {x: x + 4.0, y, w: 2.6, h: row}, {fontFace: HEAD, fontSize: row < .4 ? 14 : 20, bold: true, color: C.head, align: "right", valign: "middle"});
    });
    const y = TOP + .3 + d.categories.length * row;
    if (hasHighlight) highlight(s, {x, y, w: 6.6, h: Math.min(1.5, BOTTOM - y)}, d.highlight.value, d.highlight.text);
  },
  entwicklung(p, s, d) { // C: lines labelled at the points, leading series with area fill, delta card right
    const colors = d.categories.map((c, i) => colorFor(c.label, i));
    const data = d.categories.map(c => ({name: c.label, labels: d.periods, values: c.values}));
    const lead = d.categories.reduce((best, c, i) => c.values.at(-1)! > d.categories[best].values.at(-1)! ? i : best, 0);
    const all = d.categories.flatMap(c => c.values), max = Math.max(...all) * 1.2;
    const axis = {valAxisMinVal: 0, valAxisMaxVal: max};
    s.addChart([
      {type: p.ChartType.area, data: [data[lead]], options: {...axis, chartColors: [colors[lead]], chartColorsOpacity: 22, showValue: false}},
      {type: p.ChartType.line, data, options: {...axis, chartColors: colors, lineSize: 3, lineDataSymbol: "circle", lineDataSymbolSize: 10, showValue: true, dataLabelPosition: "t", dataLabelFormatCode: labelFormat(all, d.unit)}},
    ] as never, {...chartBase, ...axis, x: M, y: TOP - .1, w: 8.0, h: 3.55} as never);
    unitCaption(s, d.unit, {x: M, y: TOP - .2, w: 3, h: .25});
    d.categories.forEach((c, i) => { // direct series key under the chart (no legend box)
      const x = M + .3 + i * 2.2;
      s.addShape(p.ShapeType.ellipse, {x, y: TOP + 3.62, w: .16, h: .16, fill: {color: colors[i]}, line: {color: colors[i], width: 0}});
      txt(s, c.label, {x: x + .25, y: TOP + 3.55, w: 1.9, h: .3}, {color: C.muted, valign: "middle"});
    });
    if (d.highlight.value || d.highlight.text) highlight(s, {x: M + 8.4, y: TOP + .2, w: CW - 8.4, h: 2.6}, d.highlight.value, d.highlight.text);
  },
  prognose(p, s, d) { // D: today filled, forecast as lighter bars on the same scale
    const colors = d.categories.map((c, i) => colorFor(c.label, i)), all = d.categories.flatMap(c => c.values);
    d.periods.slice(0, 2).forEach((period, k) => {
      const x = M + k * 4.2;
      txt(s, k || !d.unit ? period : `${period} · in ${d.unit}`, {x, y: TOP, w: 4.0, h: .3}, {color: C.muted, align: "center"});
      s.addChart(p.ChartType.bar, [{name: period, labels: d.categories.map(c => c.label), values: d.categories.map(c => c.values[k])}], {
        ...chartBase, x, y: TOP + .35, w: 4.0, h: 3.6, barDir: "col", barGapWidthPct: 60, valAxisMinVal: 0, valAxisMaxVal: Math.max(...all) * 1.2,
        chartColors: k ? colors.map(c => mix(c, C.card, .55)) : colors, dataLabelPosition: "outEnd", dataLabelFontSize: 20, dataLabelFormatCode: labelFormat(all, ""),
        ...(k ? {dataBorder: {pt: 1, color: C.muted}} : {}),
      });
    });
    if (d.highlight.value || d.highlight.text) highlight(s, {x: M + 8.6, y: TOP + .35, w: CW - 8.6, h: 2.6}, d.highlight.value, d.highlight.text);
  },
  groessen(p, s, d) { // E: two circles with area proportional to value, second comparison as bars
    const [a, b] = d.categories, big = Math.max(a.values[0], b.values[0]), R = 1.55, cy = TOP + 1.85;
    const ra = R * Math.sqrt(a.values[0] / big), rb = R * Math.sqrt(b.values[0] / big), cxa = M + ra, cxb = cxa + ra + .6 + rb;
    [[a, ra, cxa], [b, rb, cxb]].forEach(([c, r, cx], i) => {
      const cat = c as Slide["categories"][number], rad = r as number, x = cx as number, color = colorFor(cat.label, i);
      s.addShape(p.ShapeType.ellipse, {x: x - rad, y: cy - rad, w: rad * 2, h: rad * 2, fill: {color}, line: {color, width: 0}});
      const value = withUnit(cat.values[0], d.unit);
      if (rad >= .6) txt(s, value, {x: x - rad, y: cy - .25, w: rad * 2, h: .5}, {fontFace: HEAD, fontSize: 20, bold: true, color: C.bg, align: "center", valign: "middle"});
      else txt(s, value, {x: x - 1.2, y: cy - rad - .5, w: 2.4, h: .4}, {fontFace: HEAD, fontSize: 20, bold: true, color: C.head, align: "center", valign: "bottom"});
      txt(s, cat.label, {x: x - 1.3, y: cy + R + .15, w: 2.6, h: .35}, {color: C.muted, align: "center"});
    });
    const x = M + 6.4, w = CW - 6.4;
    let y = TOP;
    if (d.compare.items.length) {
      txt(s, `${d.compare.title}${d.compare.unit ? ` · ${d.compare.unit}` : ""}`, {x, y, w, h: .3}, {color: C.muted});
      const items = [...d.compare.items].reverse();
      s.addChart(p.ChartType.bar, [{name: d.compare.title, labels: items.map(i => i.label), values: items.map(i => i.value)}], {
        ...chartBase, x, y: y + .35, w, h: .55 * items.length + .4, barDir: "bar", barGapWidthPct: 50, valAxisMinVal: 0,
        valAxisMaxVal: Math.max(...items.map(i => i.value)) * 1.6, chartColors: items.map((it, i) => colorFor(it.label, i)),
        dataLabelPosition: "outEnd", dataLabelFontSize: 20, dataLabelFormatCode: labelFormat(items.map(i => i.value), ""),
      });
      y += .55 * items.length + 1.0;
    }
    if (d.highlight.value || d.highlight.text) highlight(s, {x, y, w, h: Math.min(1.8, BOTTOM - y)}, d.highlight.value, d.highlight.text);
  },
  faktor(p, s, d) { // F: dominant factor as hero on a gradient card, horizontal bars right
    highlight(s, {x: M, y: TOP, w: 4.4, h: 3.7}, "", "");
    txt(s, d.hero.value, {x: M + .2, y: TOP + .9, w: 4.0, h: 1.2}, {fontFace: HEAD, fontSize: 60, bold: true, color: "FFFFFF", align: "center", valign: "middle"});
    txt(s, d.hero.label, {x: M + .3, y: TOP + 2.15, w: 3.8, h: .7}, {color: "FFFFFF", align: "center"});
    const cats = [...d.categories].reverse(), values = cats.map(c => c.values[0]);
    unitCaption(s, d.unit, {x: M + 4.9, y: TOP - .2, w: 3, h: .25}, true);
    s.addChart(p.ChartType.bar, [{name: d.title, labels: cats.map(c => c.label), values}], {
      ...chartBase, x: M + 4.9, y: TOP - .05, w: CW - 4.9, h: 3.8, barDir: "bar", barGapWidthPct: 45, valAxisMinVal: 0, valAxisMaxVal: Math.max(...values) * 1.3,
      chartColors: cats.map((c, i) => colorFor(c.label, cats.length - 1 - i)), dataLabelPosition: "outEnd", dataLabelFontSize: 20, dataLabelFormatCode: labelFormat(values, ""),
    });
  },
  mengen(p, s, d) { // G: one dot per unit, rows per category, total large on the right
    const labelW = 2.1, pitch = .24, dot = .17, perRow = Math.floor(6.0 / pitch);
    let y = TOP + .05;
    d.categories.forEach((c, i) => {
      const color = colorFor(c.label, i), v = c.values[0], rows = Math.max(1, Math.ceil(v / perRow));
      txt(s, c.label, {x: M, y, w: labelW - .2, h: .3}, {color: C.muted});
      txt(s, withUnit(v, ""), {x: M, y: y + .3, w: labelW - .2, h: .4}, {fontFace: HEAD, fontSize: 20, bold: true, color: C.head});
      for (let k = 0; k < v; k++) s.addShape(p.ShapeType.ellipse, {x: M + labelW + (k % perRow) * pitch, y: y + .06 + Math.floor(k / perRow) * pitch, w: dot, h: dot, fill: {color}, line: {color, width: 0}});
      y += Math.max(.8, rows * pitch + .35);
    });
    const total = d.hero.value || fmt(d.categories.reduce((sum, c) => sum + c.values[0], 0));
    txt(s, total, {x: M + 8.3, y: TOP + .8, w: CW - 8.3, h: 1.0}, {fontFace: HEAD, fontSize: fitSize([total], CW - 8.3, [60, 32]), bold: true, color: C.head, align: "right"});
    txt(s, d.hero.label || d.unit, {x: M + 8.3, y: TOP + 1.85, w: CW - 8.3, h: .7}, {color: C.muted, align: "right"});
  },
  massnahmen(p, s, d) { // H: KPI tiles and a horizontal timeline
    const n = d.cards.length, gap = .25, cw = (CW - gap * (n - 1)) / n, size = fitSize(d.cards.map(c => c.value), cw - .6);
    d.cards.forEach((c, i) => {
      const x = M + i * (cw + gap);
      card(p, s, {x, y: TOP, w: cw, h: 2.0});
      s.addShape(p.ShapeType.roundRect, {x: x + .3, y: TOP + .28, w: .36, h: .06, fill: {color: C.eyebrow}, line: {color: C.eyebrow, width: 0}, rectRadius: .03});
      txt(s, c.value, {x: x + .3, y: TOP + .45, w: cw - .6, h: .6}, {fontFace: HEAD, fontSize: size, bold: true, color: C.head, valign: "middle"});
      txt(s, c.title, {x: x + .3, y: TOP + 1.07, w: cw - .6, h: .3}, {bold: true, color: C.head});
      txt(s, c.text, {x: x + .3, y: TOP + 1.37, w: cw - .6, h: .5}, {fontSize: 12, color: C.muted});
    });
    const m = d.timeline.length, lineY = TOP + 2.9, step = m > 1 ? (CW - .22) / (m - 1) : 0;
    s.addShape(p.ShapeType.line, {x: M, y: lineY, w: CW, h: 0, line: {color: C.border, width: 2}});
    d.timeline.forEach((t, i) => {
      // Outer labels align to the margins so nothing leaves the grid.
      const x = M + .11 + i * step, align = i === 0 ? "left" : i === m - 1 && m > 1 ? "right" : "center";
      const box = {x: align === "left" ? M : align === "right" ? M + CW - 2.6 : x - 1.3, w: 2.6};
      s.addShape(p.ShapeType.ellipse, {x: x - .11, y: lineY - .11, w: .22, h: .22, fill: {color: C.eyebrow}, line: {color: C.bg, width: 2}});
      txt(s, t.date, {...box, y: lineY - .5, h: .3}, {fontFace: HEAD, bold: true, color: C.eyebrow, align});
      txt(s, t.text, {...box, y: lineY + .25, h: .6}, {align});
    });
  },
  fazit(p, s, d) { // I: cards side by side with a large digit
    const n = d.cards.length, gap = .3, cw = (CW - gap * (n - 1)) / n, size = fitSize(d.cards.map((c, i) => c.value || String(i + 1)), cw - .7, [60, 32]);
    d.cards.forEach((c, i) => {
      const x = M + i * (cw + gap);
      card(p, s, {x, y: TOP, w: cw, h: 3.75});
      txt(s, c.value || String(i + 1), {x: x + .35, y: TOP + .3, w: cw - .7, h: 1.0}, {fontFace: HEAD, fontSize: size, bold: true, color: C.eyebrow, valign: "middle"});
      txt(s, c.title, {x: x + .35, y: TOP + 1.45, w: cw - .7, h: .95}, {fontFace: HEAD, fontSize: 20, bold: true, color: C.head});
      txt(s, c.text, {x: x + .35, y: TOP + 2.45, w: cw - .7, h: 1.1});
    });
  },
  text(p, s, d) { // exception: bullets in one card
    card(p, s, {x: M, y: TOP, w: CW, h: 3.75});
    txt(s, d.bullets.filter(b => b.trim()).map(b => ({text: b, options: {bullet: {indent: 22}, breakLine: true, paraSpaceAfter: 10}})), {x: M + .4, y: TOP + .35, w: CW - .8, h: 3.1}, {fontSize: 20});
  },
};

function frame(p: Pptx, index: number, eyebrow: string, title: string) {
  const s = p.addSlide();
  s.background = {data: background(index % 2)};
  // Eyebrow and title sit at exactly the same position on every slide.
  txt(s, eyebrow.toUpperCase(), {x: M, y: M, w: CW, h: .25}, {fontSize: 12, bold: true, color: C.eyebrow, charSpacing: 3});
  txt(s, title, {x: M, y: M + .3, w: CW, h: 1.05}, {fontFace: HEAD, fontSize: 32, bold: true, color: C.head});
  return s;
}
const sourceLine = (s: PSlide, text: string) => txt(s, text, {x: M, y: 6.8, w: CW, h: .3}, {fontSize: 12, color: C.source, valign: "bottom"});

function titleSlide(p: Pptx, deck: Deck) { // A
  const s = p.addSlide();
  s.background = {data: background(0)};
  txt(s, deck.title, {x: M, y: 1.9, w: 6.9, h: 2.3}, {fontFace: HEAD, fontSize: 48, bold: true, color: C.head, valign: "bottom"});
  txt(s, deck.subtitle, {x: M, y: 4.4, w: 6.6, h: .9}, {fontSize: 20, color: C.muted});
  let x = M;
  for (const topic of deck.topics.filter(Boolean)) {
    const w = .5 + topic.length * .11;
    s.addShape(p.ShapeType.roundRect, {x, y: 5.6, w, h: .42, fill: {color: C.card}, line: {color: C.border, width: 1}, rectRadius: .21});
    txt(s, topic, {x, y: 5.6, w, h: .42}, {fontSize: 12, color: C.eyebrow, align: "center", valign: "middle"});
    x += w + .2;
  }
  // Abstract chip with traces and glow.
  const cx = 10.3, cy = 3.75, size = 2.0;
  s.addImage({data: glow(C.hl1), x: cx - 2.6, y: cy - 2.6, w: 5.2, h: 5.2});
  s.addImage({data: glow(C.eyebrow), x: cx - 1.5, y: cy - 1.5, w: 3.0, h: 3.0});
  for (let i = 0; i < 5; i++) {
    const o = -0.8 + i * .4;
    for (const [dx, dy, horizontal] of [[-1, 0, true], [1, 0, true], [0, -1, false], [0, 1, false]] as const) {
      const len = .55 + ((i * 7 + (dx + 2) * 3 + (dy + 2)) % 4) * .25;
      const sx = horizontal ? cx + dx * (size / 2) : cx + o, sy = horizontal ? cy + o : cy + dy * (size / 2);
      const ex = horizontal ? sx + dx * len : sx, ey = horizontal ? sy : sy + dy * len;
      s.addShape(p.ShapeType.line, {x: Math.min(sx, ex), y: Math.min(sy, ey), w: Math.abs(ex - sx), h: Math.abs(ey - sy), line: {color: i % 2 ? "5B8CFF" : C.eyebrow, width: 1.25, transparency: 20}});
      s.addShape(p.ShapeType.ellipse, {x: ex - .06, y: ey - .06, w: .12, h: .12, fill: {color: C.bg}, line: {color: i % 2 ? "5B8CFF" : C.eyebrow, width: 1.25}});
    }
  }
  s.addShape(p.ShapeType.roundRect, {x: cx - size / 2, y: cy - size / 2, w: size, h: size, fill: {color: C.card}, line: {color: C.eyebrow, width: 1.5}, rectRadius: .2});
  s.addShape(p.ShapeType.roundRect, {x: cx - .55, y: cy - .55, w: 1.1, h: 1.1, fill: {color: C.glow}, line: {color: C.border, width: 1}, rectRadius: .12});
  txt(s, "AI", {x: cx - .55, y: cy - .55, w: 1.1, h: 1.1}, {fontFace: HEAD, fontSize: 32, bold: true, color: C.head, align: "center", valign: "middle"});
}

function sourcesSlides(p: Pptx, deck: Deck, sources: Source[], index: number) { // J
  const refs = [...deck.references.filter(Boolean), ...sources.map(s => `[${s.id}] ${s.title}${s.url ? " – " + s.url : ""}`)];
  if (!refs.length && !deck.method) return;
  const perSlide = 16;
  for (let i = 0; i === 0 || i < refs.length; i += perSlide) {
    const s = frame(p, index, "Quellen · Methodik", "Quellen und Methodik");
    if (i === 0 && deck.method) {
      txt(s, "Methodik", {x: M, y: TOP, w: 5.4, h: .3}, {bold: true, color: C.head});
      txt(s, deck.method, {x: M, y: TOP + .4, w: 5.4, h: 3.5}, {fontSize: 12, color: C.muted});
    }
    txt(s, "Quellen", {x: M + 5.9, y: TOP, w: CW - 5.9, h: .3}, {bold: true, color: C.head});
    txt(s, refs.slice(i, i + perSlide).map(r => ({text: r, options: {breakLine: true, paraSpaceAfter: 3}})), {x: M + 5.9, y: TOP + .4, w: CW - 5.9, h: 3.6}, {fontSize: 12, color: C.muted});
  }
}

export async function createPptx(deck: Deck, sources: Source[]) {
  const p = new pptxgen();
  p.layout = "LAYOUT_WIDE";
  p.author = "Slide Studio"; p.subject = deck.subtitle; p.title = deck.title; p.company = "Local workspace";
  p.theme = {headFontFace: HEAD, bodyFontFace: BODY};
  titleSlide(p, deck);
  deck.slides.forEach((item, i) => {
    const s = frame(p, i + 1, item.eyebrow, item.title);
    renderers[item.type](p, s, item);
    if (item.sourceLine) sourceLine(s, item.sourceLine);
    const refs = sources.filter(src => item.sourceIds.includes(src.id)).map(src => `[${src.id}] ${src.title}${src.url ? " – " + src.url : ""}`);
    s.addNotes([item.notes, ...refs].filter(Boolean).join("\n\n"));
  });
  sourcesSlides(p, deck, sources, deck.slides.length + 1);
  return await p.write({outputType: "nodebuffer"}) as Buffer;
}
