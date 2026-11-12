import { errorResponse } from "@/lib/http";
import { generate } from "../shared";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try { return await generate(request); }
  catch (error) { return errorResponse(error); }
}
