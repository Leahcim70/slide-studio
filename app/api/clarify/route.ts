import { errorResponse } from "@/lib/http";
import { clarify } from "../shared";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try { return await clarify(request); }
  catch (error) { return errorResponse(error); }
}
