# Public image delivery

`publicImageProps` generates responsive URLs for raster images in the allowlisted
public Supabase buckets. Avatars, post images and profile banners use these URLs.
Signed URLs, private buckets, external providers, SVGs and animated GIFs keep
their existing delivery path.

`GET /api/images/{width}/{bucket}/{object}.webp` calls the existing Supabase Storage
image-transformation API. Storage uses the internal imgproxy service. No new
container or image-processing dependency is required on the application server.

The endpoint fixes upstream `Accept` to `image/webp`, uses only the anonymous
public key and never forwards user cookies or authorization. Successful WebP
responses are public-cacheable for one hour in browsers and one day on a shared
CDN, including Vercel. Errors are `no-store`. Widths are restricted to eight
presets, redirects are rejected and transformed responses are limited to 8 MiB.
Image components retry the original source once if a transformation fails.

## Deploy and verify

Deploy the application normally, retaining its existing Supabase environment
variables. No new secrets or DNS changes are required.

1. Open a public avatar or post and inspect its selected `/api/images/` URL.
2. Verify `Content-Type: image/webp` and the public cache headers.
3. Request the same URL again and inspect `x-vercel-cache` for a cache hit.
4. Verify a private attachment still uses a signed Storage URL and the image
   endpoint rejects its bucket without an upstream request.

If Cloudflare also proxies the application domain, these `.webp` responses have
a fixed representation and are eligible for its ordinary image caching. Keep
the complete path and query in the cache key. Do not apply a blanket cache rule
to `/api`, authenticated Storage routes or signed URLs.

Public object names should be versioned on replacement (the upload flows already
use unique names). To force an immediate refresh of an overwritten public path,
purge that path from the CDN and browser caches, or publish a new object name.

The Supabase imgproxy container must stay internal. Do not expose it directly or
replace it with an unrestricted remote-URL proxy.
