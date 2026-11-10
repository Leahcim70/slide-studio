import { errorResponse } from "@/lib/http";
import { body, engine, renderSchema } from "../shared";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const {deck, theme} = await body(request, renderSchema);
    const {renderSlides, styles} = engine();
    return Response.json({styles: styles(theme), slides: renderSlides(deck, theme)});
  } catch (error) { return errorResponse(error); }
}
