import { errorResponse } from "@/lib/http";
import { engine, query, readDeck, readImages, targetSchema } from "../shared";
export const runtime = "nodejs";
// A real URL (not a blob), so the player can open its presenter window with P.
export async function GET(request: Request) {
  try {
    const {run, theme} = query(request, targetSchema);
    return new Response(engine().renderPlayer(readDeck(run, theme), theme, readImages(run, theme)), {headers: {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"}});
  } catch (error) { return errorResponse(error); }
}
