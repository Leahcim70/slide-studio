import { checkSlide, exportSchema } from "@/lib/schema";
import { boundedRequest, errorResponse, HttpError } from "@/lib/http";
import { createPptx } from "@/lib/pptx";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const input = await boundedRequest(request, 256 * 1024);
    const {deck, sources} = exportSchema.parse(await input.json());
    const errors = deck.slides.flatMap((slide, i) => checkSlide(slide).errors.map(e => `Folie ${i + 1}: ${e}`));
    if (errors.length) throw new HttpError(`Diese Folien lassen sich so nicht zeichnen: ${errors.join("; ")}`);
    const buffer = await createPptx(deck, sources);
    return new Response(new Uint8Array(buffer), {headers: {"Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation", "Content-Disposition": 'attachment; filename="slide-studio.pptx"', "Cache-Control": "no-store"}});
  } catch (error) { return errorResponse(error); }
}
