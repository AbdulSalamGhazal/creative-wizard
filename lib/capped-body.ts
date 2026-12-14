/**
 * A request body read once as text, or null when it is over `maxBytes`. For the
 * endpoints that parse a body before (or without) knowing who sent it: a schema
 * checks every element of an oversized list and keeps an issue for each, so the
 * size has to be refused before the parse, not by the schema.
 */
export async function readCappedBody(req: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  const body = await req.text();
  return new TextEncoder().encode(body).byteLength > maxBytes ? null : body;
}
