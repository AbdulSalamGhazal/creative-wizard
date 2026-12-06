import { put } from "@vercel/blob";
import { requirePermission } from "@/lib/auth";
import { authFailureStatus } from "@/lib/route-auth";
import { extensionFor, sniffImageType } from "@/lib/image-sniff";

/**
 * Thumbnail upload endpoint. Accepts a single image (multipart `file`), stores
 * it in Vercel Blob, and returns the public URL the caller saves onto the
 * creative's `thumbnailUrl`.
 *
 * The client downscales/compresses before sending (see ThumbnailUpload), so the
 * size cap here is just a safety backstop. Editor-or-admin only.
 */
export const runtime = "nodejs";

const MAX_BYTES = 8 * 1024 * 1024; // 8 MB backstop (client sends ~<300 KB)
const ALLOWED = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

export async function POST(req: Request): Promise<Response> {
  try {
    await requirePermission("creative.edit");
  } catch (err) {
    return Response.json({ error: "Not authorized." }, { status: authFailureStatus(err) });
  }

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return Response.json(
      {
        error:
          "Image storage isn't configured. Create a Vercel Blob store and set BLOB_READ_WRITE_TOKEN.",
      },
      { status: 503 },
    );
  }

  let file: FormDataEntryValue | null = null;
  try {
    const form = await req.formData();
    file = form.get("file");
  } catch {
    return Response.json({ error: "Invalid upload payload." }, { status: 400 });
  }

  if (!(file instanceof File)) {
    return Response.json({ error: "No file provided." }, { status: 400 });
  }
  if (!ALLOWED.has(file.type)) {
    return Response.json(
      { error: "Unsupported image type (use JPG, PNG, WebP, GIF, or AVIF)." },
      { status: 415 },
    );
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ error: "Image too large (8 MB max)." }, { status: 413 });
  }

  // Verify by content: the declared MIME check above is only a fast pre-filter.
  // The stored contentType and extension come from the SNIFFED type, so a file
  // that lies about its type can't be served from the Blob host as an image.
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const sniffed = sniffImageType(head);
  if (!sniffed || !ALLOWED.has(sniffed)) {
    return Response.json(
      { error: "File content is not a supported image (JPG, PNG, WebP, GIF, or AVIF)." },
      { status: 415 },
    );
  }

  const ext = extensionFor(sniffed);
  try {
    const blob = await put(
      `creatives/thumbnails/${crypto.randomUUID()}.${ext}`,
      file,
      {
        access: "public",
        contentType: sniffed,
        addRandomSuffix: false,
        cacheControlMaxAge: 60 * 60 * 24 * 365,
      },
    );
    return Response.json({ url: blob.url });
  } catch (err) {
    // The storage error stays in the logs: its text can name the store and
    // the token's scope, which is nothing a browser needs (audit round 6).
    console.error("Thumbnail upload failed:", err);
    return Response.json({ error: "Upload failed." }, { status: 500 });
  }
}
