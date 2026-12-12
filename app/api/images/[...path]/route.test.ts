import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const fetchMock = vi.fn();
function request(path = ["128", "avatars", "user", "photo.png.webp"], query = "", headers = {}) {
  return GET(new Request(`https://platform.example.com/api/images/${path.join("/")}${query}`, { headers }), { params: Promise.resolve({ path }) });
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.com");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "public-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "must-never-be-used");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("public image CDN endpoint", () => {
  it("requests deterministic WebP using only public credentials and caches the result", async () => {
    fetchMock.mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "image/webp", "Cache-Control": "no-cache" } }));
    const response = await request(undefined, "?square=1", { Cookie: "session=secret", Authorization: "Bearer user-token" });
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://supabase.example.com/storage/v1/render/image/public/avatars/user/photo.png?width=128&quality=75&height=128&resize=cover");
    expect(options.headers).toEqual({ apikey: "public-key", Accept: "image/webp" });
    expect(options.redirect).toBe("error");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=86400");
    expect(response.headers.has("Vary")).toBe(false);
    expect(response.headers.has("Set-Cookie")).toBe(false);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it.each([
    ["128", "workspace-note-images", "private.png.webp"],
    ["128", "study-group-attachments", "private.png.webp"],
    ["128", "avatars", "..", "photo.png.webp"],
    ["128", "avatars", "https://internal/photo.png.webp"],
    ["3840", "avatars", "photo.png.webp"],
    ["128", "avatars", "photo.svg.webp"],
  ])("rejects private buckets and invalid paths without contacting Storage: %j", async (...path) => {
    const response = await request(path);
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects arbitrary source and token parameters", async () => {
    const response = await request(undefined, "?url=http://localhost&token=secret");
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([401, 403, 404, 500])("does not cache upstream errors (%i)", async (status) => {
    fetchMock.mockResolvedValue(new Response(null, { status }));
    const response = await request();
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each<Record<string, string>>([
    { "Content-Type": "text/html" },
    { "Content-Type": "image/webp", "Set-Cookie": "session=secret" },
    { "Content-Type": "image/webp", "Content-Length": String(9 * 1024 * 1024) },
  ])("rejects unexpected or oversized responses: %j", async (headers) => {
    fetchMock.mockResolvedValue(new Response("unexpected", { headers }));
    const response = await request();
    expect(response.status).toBe(502);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("bounds chunked responses even without a Content-Length header", async () => {
    const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(9 * 1024 * 1024)); controller.close(); } });
    fetchMock.mockResolvedValue(new Response(body, { headers: { "Content-Type": "image/webp" } }));
    expect((await request()).status).toBe(502);
  });

  it("returns an uncached error on timeout so clients can use the original", async () => {
    fetchMock.mockRejectedValue(new DOMException("timeout", "TimeoutError"));
    const response = await request();
    expect(response.status).toBe(502);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
