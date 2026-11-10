import pptxgen from "pptxgenjs";
import type { Deck } from "./deck/schema";
import { renderDocument } from "./deck/render";
import type { ThemeName } from "./deck/theme";
import { slidePngs, withPage } from "./qa";

type Images = Record<string, string>;

/** PDF with one 1920×1080 px page per slide. */
export const exportPdf = (deck: Deck, themeName: ThemeName, images: Images = {}): Promise<Buffer> =>
  withPage(renderDocument(deck, themeName, images), page => page.pdf({width: "1920px", height: "1080px", printBackground: true, preferCSSPageSize: true}));

/** Stage 1: every slide as a full-bleed 2× screenshot on a 16:9 slide, speaker notes as real PowerPoint notes. Not editable. */
export async function exportPptx(deck: Deck, themeName: ThemeName, images: Images = {}): Promise<Buffer> {
  const pngs = await withPage(renderDocument(deck, themeName, images), slidePngs, 2);
  const p = new pptxgen();
  p.layout = "LAYOUT_WIDE"; // 13.333 × 7.5 in
  p.author = "Slide Studio"; p.title = deck.slides[0].title;
  deck.slides.forEach((slide, i) => {
    const s = p.addSlide();
    s.addImage({data: `image/png;base64,${pngs[i].toString("base64")}`, x: 0, y: 0, w: 13.333, h: 7.5});
    s.addNotes(slide.notes);
  });
  return await p.write({outputType: "nodebuffer"}) as Buffer;
}

// Stage 2 (interface only): hybrid export from DOM measurements, so text stays editable in PowerPoint.
export type MeasuredElement = {
  name: string; // data-qa
  kind: "text" | "shape" | "chart" | "image";
  rect: {x: number; y: number; width: number; height: number}; // getBoundingClientRect relative to the slide, px
  text: string;
  style: {fontFamily: string; fontSize: number; fontWeight: number; color: string; background: string; textAlign: string};
};
export type MeasuredSlide = {slideId: string; elements: MeasuredElement[]};
export async function exportPptxNative(_deck: Deck, _themeName: ThemeName, _measured: MeasuredSlide[]): Promise<Buffer> {
  throw new Error("Der native PPTX-Export (Stufe 2) ist noch nicht implementiert.");
}
