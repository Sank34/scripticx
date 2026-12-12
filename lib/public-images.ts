export const PUBLIC_IMAGE_BUCKETS = new Set([
  "avatars", "posts", "reward-assets", "badge-icons", "announcement-images",
  "study-group-media", "study-group-stickers",
]);

export const PUBLIC_IMAGE_WIDTHS = [64, 128, 256, 384, 640, 960, 1280, 1600] as const;

export function isPublicImagePath(bucket: string, parts: string[]) {
  return PUBLIC_IMAGE_BUCKETS.has(bucket) && parts.length > 0 &&
    parts.join("/").length <= 1024 &&
    parts.every((part) => part.length > 0 && part !== "." && part !== ".." && !/[\\/\u0000-\u001f\u007f%]/.test(part)) &&
    /\.(?:png|jpe?g|webp)$/i.test(parts.at(-1) || "");
}

function parsePublicImage(source: string) {
  try {
    const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "").origin;
    const url = new URL(source);
    if (url.origin !== origin || url.username || url.password || url.search) return null;
    const prefix = "/storage/v1/object/public/";
    if (!url.pathname.startsWith(prefix)) return null;
    const [bucket, ...parts] = url.pathname.slice(prefix.length).split("/").map(decodeURIComponent);
    return isPublicImagePath(bucket, parts) ? { bucket, parts } : null;
  } catch {
    return null;
  }
}

export function publicImageProps(source: string, { width = 960, responsive = true, square = false } = {}) {
  const image = parsePublicImage(source);
  if (!image) return { src: source, srcSet: undefined };
  const selectedWidth = PUBLIC_IMAGE_WIDTHS.find((size) => size >= width) || 1600;
  const path = [image.bucket, ...image.parts].map(encodeURIComponent).join("/");
  const url = (size: number) => `/api/images/${size}/${path}.webp${square ? "?square=1" : ""}`;
  return {
    src: url(selectedWidth),
    srcSet: responsive
      ? PUBLIC_IMAGE_WIDTHS.filter((size) => size <= selectedWidth).map((size) => `${url(size)} ${size}w`).join(", ")
      : undefined,
  };
}
