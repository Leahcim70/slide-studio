import { errorResponse } from "@/lib/http";
import { body, engine, readImages, renderSchema } from "../shared";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const {deck, theme, run} = await body(request, renderSchema);
    const {renderSlides, styles} = engine();
    return Response.json({styles: styles(theme), slides: renderSlides(deck, theme, run ? readImages(run, theme) : {})});
  } catch (error) { return errorResponse(error); }
}
