import { errorResponse } from "@/lib/http";
import { revise } from "../shared";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try { return await revise(request); }
  catch (error) { return errorResponse(error); }
}
