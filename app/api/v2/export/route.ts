import { z } from "zod";
import { errorResponse } from "@/lib/http";
import { engine, query, readDeck, readImages, targetSchema } from "../shared";
export const runtime = "nodejs";
const types = {pdf: "application/pdf", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", html: "text/html; charset=utf-8"};
export async function GET(request: Request) {
  try {
    const {run, theme, format} = query(request, targetSchema.extend({format: z.enum(["pdf", "pptx", "html"])})), deck = readDeck(run, theme), images = readImages(run, theme);
    const {exportPdf, exportPptx, renderPlayer} = engine();
    const file = format === "pdf" ? await exportPdf(deck, theme, images) : format === "pptx" ? await exportPptx(deck, theme, images) : Buffer.from(renderPlayer(deck, theme, images));
    return new Response(new Uint8Array(file), {headers: {"Content-Type": types[format], "Content-Disposition": `attachment; filename="${run}-${theme}.${format}"`, "Cache-Control": "no-store"}});
  } catch (error) { return errorResponse(error); }
}
