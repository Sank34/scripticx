import { afterEach, describe, expect, it, vi } from "vitest";
import { isPublicImagePath, publicImageProps } from "./public-images";

afterEach(() => vi.unstubAllEnvs());

describe("public image variants", () => {
  it("creates bounded responsive variants for this instance's public images", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.com");
    const image = publicImageProps("https://supabase.example.com/storage/v1/object/public/posts/user/foto%20nou%C4%83.png", { width: 9999 });
    expect(image.src).toBe("/api/images/1600/posts/user/foto%20nou%C4%83.png.webp");
    expect(image.srcSet).toContain(" 640w");
    expect(image.srcSet).not.toContain(" 3840w");
  });

  it.each([
    "https://supabase.example.com/storage/v1/object/sign/workspace-note-images/private.png?token=secret",
    "https://supabase.example.com/storage/v1/object/public/workspace-note-images/private.png",
    "https://supabase.example.com/storage/v1/object/public/avatars/photo.png?token=secret",
    "https://other.example.com/storage/v1/object/public/avatars/photo.png",
    "https://supabase.example.com/storage/v1/object/public/avatars/animated.gif",
    "https://supabase.example.com/storage/v1/object/public/avatars/vector.svg",
    "blob:https://example.com/image",
    "/avatars/default-pfp.svg",
  ])("keeps private, external and animated sources unchanged: %s", (source) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.com");
    expect(publicImageProps(source)).toEqual({ src: source, srcSet: undefined });
  });

  it("rejects traversal and ambiguous encoded paths", () => {
    for (const part of ["..", "a/b.png", "a\\b.png", "%2e%2e", "a\u0000.png"]) {
      expect(isPublicImagePath("avatars", [part, "photo.png"])).toBe(false);
    }
  });
});
