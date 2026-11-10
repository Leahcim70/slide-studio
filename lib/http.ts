export class HttpError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export function requireLocal(request: Request) {
  const host = new URL(request.url).hostname;
  if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) throw new HttpError("Nur lokaler Zugriff ist erlaubt.", 403);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) throw new HttpError("Fremder Ursprung ist nicht erlaubt.", 403);
  if (request.headers.get("sec-fetch-site") === "cross-site") throw new HttpError("Fremder Ursprung ist nicht erlaubt.", 403);
}
export async function boundedRequest(request: Request, limit: number): Promise<Request> {
  requireLocal(request);
  if (Number(request.headers.get("content-length")) > limit) throw new HttpError("Die Anfrage ist zu groß.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError("Die Anfrage ist leer.");
  const chunks: Uint8Array[] = []; let size = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); throw new HttpError("Die Anfrage ist zu groß.", 413); }
    chunks.push(value);
  }
  return new Request(request.url, {method: "POST", headers: request.headers, body: Buffer.concat(chunks)});
}
export function errorResponse(error: unknown) {
  if (error instanceof HttpError) return Response.json({error: error.message}, {status: error.status});
  if (error instanceof Error && error.name === "ZodError") return Response.json({error: "Ungültige Eingaben. Bitte Textlängen, Folienzahl und Pflichtfelder prüfen."}, {status: 400});
  return Response.json({error: error instanceof Error ? error.message : "Unbekannter Fehler."}, {status: 500});
}
