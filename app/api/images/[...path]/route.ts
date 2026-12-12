import { isPublicImagePath, PUBLIC_IMAGE_WIDTHS } from "@/lib/public-images";

export const runtime = "nodejs";
const MAX_BYTES = 8 * 1024 * 1024;

function failure(status: number) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const [widthText, bucket, ...encodedParts] = (await params).path;
  const width = Number(widthText);
  const last = encodedParts.at(-1);
  if (!last?.endsWith(".webp") || !PUBLIC_IMAGE_WIDTHS.some((value) => value === width) || String(width) !== widthText) return failure(400);
  const parts = [...encodedParts.slice(0, -1), last.slice(0, -5)];
  if (!isPublicImagePath(bucket, parts)) return failure(404);
  const query = new URL(request.url).searchParams;
  if ([...query.keys()].length > 1 || [...query.keys()].some((key) => key !== "square") || (query.has("square") && query.get("square") !== "1")) return failure(400);
  const origin = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!origin || !key) return failure(503);

  try {
    const url = new URL(`/storage/v1/render/image/public/${[bucket, ...parts].map(encodeURIComponent).join("/")}`, origin);
    url.searchParams.set("width", String(width));
    url.searchParams.set("quality", "75");
    if (query.get("square") === "1") {
      url.searchParams.set("height", String(width));
      url.searchParams.set("resize", "cover");
    }
    // Use only the public key. Cookies and caller authorization never reach Storage.
    const response = await fetch(url, {
      headers: { apikey: key, Accept: "image/webp" },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return failure(response.status === 404 ? 404 : 502);
    if (response.headers.has("set-cookie")) return failure(502);
    const type = response.headers.get("content-type")?.split(";")[0];
    if (type !== "image/webp" || !response.body) return failure(502);
    if (Number(response.headers.get("content-length")) > MAX_BYTES) {
      await response.body.cancel();
      return failure(502);
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BYTES) {
        await reader.cancel();
        return failure(502);
      }
      chunks.push(value);
    }
    if (!length) return failure(502);
    return new Response(new Blob(chunks as BlobPart[], { type }), {
      headers: {
        "Content-Type": type,
        "Content-Length": String(length),
        "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return failure(502);
  }
}
