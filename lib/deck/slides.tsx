import { Fragment, type ReactNode } from "react";
import type { Slide, SlideOf, SlideType } from "./schema";
import { barsSvg, donutSvg, type ChartCtx } from "./charts";
import { withUnit } from "./theme";

// One template per slide type. Templates own the whole layout; the spec only carries content.
// Every element with text carries data-qa="<field>" so the DOM lint can find and name it.
export type Ctx = ChartCtx & {
  bgClass: "a" | "b" | "hl";
  backdrop: string[];                       // colours the lint assumes behind text on this slide
  illustration: (name: string) => string;   // inline SVG markup
  image?: string;                           // generated image (data URI) replacing the illustration
};

const Raw = ({html, className}: {html: string; className?: string}) => <div className={className} dangerouslySetInnerHTML={{__html: html}}/>;
// Big figures use the largest scale step their length allows (hero 120 → title 64 → kpi 40).
const big = (v: string) => v.length <= 4 ? "big-hero" : v.length <= 9 ? "big-title" : "big-kpi";

function Frame({slide, ctx, titleClass = "", children}: {slide: Slide; ctx: Ctx; titleClass?: string; children: ReactNode}) {
  return <section className={`slide t-${slide.type} v-${slide.variant} bg-${ctx.bgClass}`} data-slide-id={slide.id} data-bg={ctx.backdrop.join(" ")}>
    <header className="head">
      <div className="eyebrow" data-qa="eyebrow">{slide.eyebrow}</div>
      <h1 className={`title ${titleClass}`} data-qa="title">{slide.title}</h1>
    </header>
    <div className="body">{children}</div>
    <footer className="source" data-qa="source">{slide.source}</footer>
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
    return <Frame slide={s} ctx={ctx}>
      <div className="split">
        <div className="donut">
          <Raw className="chart" html={donutSvg(s.data, ctx, 540)}/>
          <div className="donut-center">
            <div className={big(s.center.value)} data-qa="center.value">{s.center.value}</div>
            {s.center.label && <div className="muted" data-qa="center.label">{s.center.label}</div>}
          </div>
        </div>
        <div className="grow col">
          <div className="legend">{s.data.map((d, i) => <Fragment key={i}>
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
};

export function SlideView({slide, ctx}: {slide: Slide; ctx: Ctx}) {
  return (templates[slide.type] as (s: Slide, c: Ctx) => ReactNode)(slide, ctx);
}
