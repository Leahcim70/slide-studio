import { Fragment, type ReactNode } from "react";
import type { Slide, SlideOf, SlideType } from "./schema";
import { barsSvg, columnsSvg, donutSvg, trendSvg, type ChartCtx } from "./charts";
import { withUnit } from "./theme";

// One template per slide type. Templates own the whole layout; the spec only carries content.
// Every element with text carries data-qa="<field>" so the DOM lint can find and name it.
export type Ctx = ChartCtx & {
  bgClass: "a" | "b" | "hl";
  backdrop: string[];                       // colours the lint assumes behind text on this slide
  illustration: (name: string) => string;   // inline SVG markup
  icon: (name: string) => string;           // inline SVG markup
  image?: string;                           // generated image (data URI) replacing the illustration
};

const Raw = ({html, className}: {html: string; className?: string}) => <div className={className} dangerouslySetInnerHTML={{__html: html}}/>;
// Big figures use the largest scale step their length allows (hero 120 → title 64 → kpi 40).
const big = (v: string) => v.length <= 4 ? "big-hero" : v.length <= 9 ? "big-title" : "big-kpi";

// Shares that add up to less than 100 % get a neutral rest segment, so 59 % fills 59 % of the ring or bar. 0 % stays in the legend only.
type Share = {label: string; value: number; category: string};
const withRest = (data: Share[], unit: string): Share[] => {
  const sum = data.reduce((n, d) => n + d.value, 0);
  return unit === "%" && sum < 99.5 ? [...data, {label: "Rest", value: Math.round((100 - sum) * 10) / 10, category: "Rest"}] : data;
};

function Frame({slide, ctx, titleClass = "", sourceNote = "", children}: {slide: Slide; ctx: Ctx; titleClass?: string; sourceNote?: string; children: ReactNode}) {
  return <section className={`slide t-${slide.type} v-${slide.variant} bg-${ctx.bgClass}`} data-slide-id={slide.id} data-bg={ctx.backdrop.join(" ")}>
    <header className="head">
      <div className="eyebrow" data-qa="eyebrow">{slide.eyebrow}</div>
      <h1 className={`title ${titleClass}`} data-qa="title">{slide.title}</h1>
    </header>
    <div className="body">{children}</div>
    <footer className="source" data-qa="source">{[slide.source, sourceNote].filter(Boolean).join(" · ")}</footer>
  </section>;
}
function Highlight({value, text, field, ctx}: {value: string; text: string; field: string; ctx: Ctx}) {
  return <div className="hl" data-bg={`${ctx.theme.highlightFrom} ${ctx.theme.highlightTo}`}>
    <div className="kpi" data-qa={`${field}.value`}>{value}</div>
    <div className="hl-text" data-qa={`${field}.text`}>{text}</div>
  </div>;
}

export const templates: {[T in SlideType]: (slide: SlideOf<T>, ctx: Ctx) => ReactNode} = {
  title(s, ctx) {
    // Hero size only when the title is short and has no word that would not fit the text column.
    const hero = s.title.length <= 36 && Math.max(...s.title.split(/\s+/).map(w => w.length)) <= 11;
    return <Frame slide={s} ctx={ctx} titleClass={hero ? "big-hero" : "big-title"}>
      {s.subtitle && <p className="subtitle" data-qa="subtitle">{s.subtitle}</p>}
      {s.pills.length > 0 && <div className="pills">{s.pills.map((p, i) => <span className="pill" key={i} data-qa={`pills.${i}`}>{p}</span>)}</div>}
      {ctx.image ? <div className="illustration"><img src={ctx.image} alt=""/></div> : <Raw className="illustration" html={ctx.illustration(s.illustration)}/>}
    </Frame>;
  },
  donut(s, ctx) {
    const data = withRest(s.data, s.unit);
    return <Frame slide={s} ctx={ctx}>
      <div className="split">
        <div className="donut">
          <Raw className="chart" html={donutSvg(data.filter(d => d.value > 0), ctx, 540)}/>
          <div className="donut-center">
            <div className={big(s.center.value)} data-qa="center.value">{s.center.value}</div>
            {s.center.label && <div className="muted" data-qa="center.label">{s.center.label}</div>}
          </div>
        </div>
        <div className="grow col">
          <div className="legend">{data.map((d, i) => <Fragment key={i}>
            <span className="swatch" style={{background: ctx.color(d.category)}}/>
            <span data-qa={`data.${i}.label`}>{d.label}</span>
            <span className="legend-value" data-qa={`data.${i}.value`}>{withUnit(d.value, s.unit)}</span>
          </Fragment>)}</div>
          {s.highlight && <Highlight {...s.highlight} field="highlight" ctx={ctx}/>}
        </div>
      </div>
    </Frame>;
  },
  bars(s, ctx) {
    const width = s.heroFactor ? 1128 : 1664, height = Math.min(556, s.items.length * (s.items.length <= 4 ? 136 : 100));
    return <Frame slide={s} ctx={ctx}>
      <div className="split">
        <Raw className="chart" html={barsSvg(s.items, s.unit, ctx, width, height)}/>
        {s.heroFactor && <div className="factor card">
          <div className={big(s.heroFactor.value)} style={{color: "var(--accent)"}} data-qa="heroFactor.value">{s.heroFactor.value}</div>
          <div className="muted" data-qa="heroFactor.text">{s.heroFactor.text}</div>
        </div>}
      </div>
    </Frame>;
  },
  trend(s, ctx) {
    const width = s.delta ? 1128 : 1664;
    return <Frame slide={s} ctx={ctx}>
      <div className="split">
        <Raw className="chart" html={trendSvg(s.series, s.unit, ctx, width, 556)}/>
        {s.delta && <div className="factor card">
          <div className={big(s.delta.value)} style={{color: "var(--accent)"}} data-qa="delta.value">{s.delta.value}</div>
          <div className="muted" data-qa="delta.text">{s.delta.text}</div>
        </div>}
      </div>
    </Frame>;
  },
  columns(s, ctx) {
    return <Frame slide={s} ctx={ctx}>
      <div className="split">
        <Raw className="chart" html={columnsSvg(s.groups, s.unit, {actual: s.actualLabel, forecast: s.forecastLabel}, ctx, s.highlight ? 1128 : 1664, 556)}/>
        {s.highlight && <div className="factor card">
          <div className={big(s.highlight.value)} style={{color: "var(--accent)"}} data-qa="highlight.value">{s.highlight.value}</div>
          <div className="muted" data-qa="highlight.text">{s.highlight.text}</div>
        </div>}
      </div>
    </Frame>;
  },
  hero(s, ctx) {
    const max = Math.max(...s.support.map(i => i.value), 0);
    return <Frame slide={s} ctx={ctx}>
      <div className="split">
        <div className={`grow col hero-main ${s.support.length ? "" : "solo"}`}>
          <div className={big(s.value)} style={{color: "var(--accent)"}} data-qa="value">{s.value}</div>
          <div className="hero-text" data-qa="text">{s.text}</div>
        </div>
        {s.support.length > 0 && <div className="support card">{s.support.map((i, k) => <div className="support-row" key={k}>
          <span data-qa={`support.${k}.label`}>{i.label}</span>
          <span className="legend-value" data-qa={`support.${k}.value`}>{withUnit(i.value, s.unit)}</span>
          <span className="track"><span style={{width: `${i.value > 0 ? Math.max(1, i.value / max * 100) : 0}%`, background: ctx.color(i.category)}}/></span>
        </div>)}</div>}
      </div>
    </Frame>;
  },
  circles(s, ctx) {
    // Area is proportional to the value: radius = sqrt(value), the largest circle is 420 px wide.
    const max = Math.max(...s.items.map(i => i.value));
    return <Frame slide={s} ctx={ctx} sourceNote="Kreisflächen maßstabsgetreu">
      <div className="circles">{s.items.map((i, k) => {
        const d = Math.max(12, Math.round(420 * Math.sqrt(i.value / max)));
        return <div className="circle-item" key={k}>
          <div className="circle" style={{width: d, height: d, background: ctx.color(i.category)}}/>
          <div className="kpi" data-qa={`items.${k}.value`}>{withUnit(i.value, i.unit)}</div>
          <div className="muted" data-qa={`items.${k}.label`}>{i.label}</div>
        </div>;
      })}</div>
    </Frame>;
  },
  dots(s, ctx) {
    const total = s.items.reduce((n, i) => n + i.count, 0), size = total <= 40 ? 44 : total <= 70 ? 36 : 28;
    return <Frame slide={s} ctx={ctx}>
      <div className="dot-rows">{s.items.map((i, k) => <div className="dot-row" key={k}>
        <div className="kpi" data-qa={`items.${k}.count`}>{i.count}</div>
        <div data-qa={`items.${k}.label`}>{i.label}</div>
        <div className="dots">{Array.from({length: i.count}, (_, n) => <span key={n} style={{width: size, height: size, background: ctx.color(i.category)}}/>)}</div>
      </div>)}</div>
    </Frame>;
  },
  kpis(s, ctx) {
    // Values take the title size when all of them fit their card, otherwise the kpi size.
    const inner = (1664 - (s.cards.length - 1) * 32) / s.cards.length - 84;
    const size = s.cards.every(c => c.value.length * 64 * .62 <= inner) ? "big-title" : "big-kpi"; // one size for all cards
    return <Frame slide={s} ctx={ctx}>
      <div className="cards">{s.cards.map((c, k) => {
        const hl = s.variant === "b" && k === 0;
        return <div className={`card kcard ${hl ? "card-hl" : ""}`} key={k} data-bg={hl ? `${ctx.theme.highlightFrom} ${ctx.theme.highlightTo}` : undefined}>
          <Raw className="icon" html={ctx.icon(c.icon)}/>
          <div className={size} data-qa={`cards.${k}.value`}>{c.value}</div>
          <div className="muted" data-qa={`cards.${k}.text`}>{c.text}</div>
        </div>;
      })}</div>
    </Frame>;
  },
  timeline(s, ctx) {
    return <Frame slide={s} ctx={ctx}>
      <div className="timeline">{s.steps.map((st, k) => <div className={`step ${st.done ? "done" : "planned"} ${s.steps[k + 1]?.done ? "seg-done" : ""}`} key={k}>
        <div className="step-date" data-qa={`steps.${k}.date`}>{st.date}</div>
        <div className="step-mark"/>
        <div className="step-text" data-qa={`steps.${k}.text`}>{st.text}</div>
      </div>)}</div>
    </Frame>;
  },
  table(s, ctx) {
    return <Frame slide={s} ctx={ctx}>
      <table className="table">
        <thead><tr>{s.columns.map((c, k) => <th key={k} className={c.align === "right" ? "r" : ""} data-qa={`columns.${k}`}>{c.label}</th>)}</tr></thead>
        <tbody>{s.rows.map((row, r) => <tr key={r} className={r === s.highlightRow ? "hi" : ""}>
          {row.map((cell, c) => <td key={c} className={s.columns[c]?.align === "right" ? "r" : ""} data-qa={`rows.${r}.${c}`}>{cell}</td>)}
        </tr>)}</tbody>
      </table>
    </Frame>;
  },
  compare(s, ctx) {
    return <Frame slide={s} ctx={ctx}>
      <div className="compare">
        {(["left", "right"] as const).map(key => <div className={`card side ${s.variant === "b" && key === "right" ? "side-hi" : ""}`} key={key}>
          <div className="kpi" data-qa={`${key}.title`}>{s[key].title}</div>
          <ul>{s[key].points.map((p, k) => <li key={k} data-qa={`${key}.points.${k}`}>{p}</li>)}</ul>
        </div>)}
      </div>
      {s.verdict && <div className="hl verdict" data-bg={`${ctx.theme.highlightFrom} ${ctx.theme.highlightTo}`}><div className="hl-text" data-qa="verdict">{s.verdict}</div></div>}
    </Frame>;
  },
  stack(s, ctx) {
    const data = withRest(s.data, s.unit);
    return <Frame slide={s} ctx={ctx}>
      <div className="stack-bar">{data.filter(d => d.value > 0).map((d, i) => <span key={i} style={{flex: `${d.value} 0 0`, background: ctx.color(d.category)}}/>)}</div>
      <div className="stack-legend">{data.map((d, i) => <div className="stack-item" key={i}>
        <span className="swatch" style={{background: ctx.color(d.category)}}/>
        <div className="kpi" data-qa={`data.${i}.value`}>{withUnit(d.value, s.unit)}</div>
        <div className="muted" data-qa={`data.${i}.label`}>{d.label}</div>
      </div>)}</div>
      {s.highlight && <Highlight {...s.highlight} field="highlight" ctx={ctx}/>}
    </Frame>;
  },
  groups(s, ctx) {
    const max = Math.max(...s.groups.flatMap(g => g.items.map(i => i.value)), 0); // one scale for all groups
    return <Frame slide={s} ctx={ctx}>
      <div className="groups">{s.groups.map((g, k) => <div className="card group" key={k}>
        <div className="kpi" data-qa={`groups.${k}.title`}>{g.title}</div>
        {g.items.map((i, n) => <div className="support-row" key={n}>
          <span data-qa={`groups.${k}.items.${n}.label`}>{i.label}</span>
          <span className="legend-value" data-qa={`groups.${k}.items.${n}.value`}>{withUnit(i.value, s.unit)}</span>
          <span className="track"><span style={{width: `${i.value > 0 ? Math.max(1, i.value / max * 100) : 0}%`, background: ctx.color(g.category)}}/></span>
        </div>)}
      </div>)}</div>
      {s.verdict && <div className="hl verdict" data-bg={`${ctx.theme.highlightFrom} ${ctx.theme.highlightTo}`}><div className="hl-text" data-qa="verdict">{s.verdict}</div></div>}
    </Frame>;
  },
  conclusion(s, ctx) {
    return <Frame slide={s} ctx={ctx}>
      <div className="cards3">{s.cards.map((c, k) => <div className="ccard" key={k}>
        <Raw className="icon" html={ctx.icon(c.icon)}/>
        <div className="kpi" data-qa={`cards.${k}.title`}>{c.title}</div>
        <div className="ccard-text">
          <div className="ccard-proof" data-qa={`cards.${k}.proof`}>{c.proof}</div>
          {c.action && <div className="ccard-action" data-qa={`cards.${k}.action`}>{c.action}</div>}
        </div>
      </div>)}</div>
    </Frame>;
  },
  sources(s, ctx) {
    return <Frame slide={s} ctx={ctx}>
      <div className="sources">
        {s.methodNotes.length > 0 && <div>
          <h2 data-qa="methodNotes.heading">Methodik</h2>
          <ul>{s.methodNotes.map((n, k) => <li key={k} data-qa={`methodNotes.${k}`}>{n}</li>)}</ul>
        </div>}
        <div>
          <h2 data-qa="sources.heading">Quellen</h2>
          <ul>{s.sources.map((n, k) => <li key={k} data-qa={`sources.${k}`}>{n}</li>)}</ul>
        </div>
      </div>
    </Frame>;
  },
};

export function SlideView({slide, ctx}: {slide: Slide; ctx: Ctx}) {
  return (templates[slide.type] as (s: Slide, c: Ctx) => ReactNode)(slide, ctx);
}
