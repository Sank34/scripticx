"use client";

import { useState, type ComponentProps } from "react";
import { publicImageProps } from "@/lib/public-images";

type StorageImageProps = Omit<ComponentProps<"img">, "src" | "alt"> & {
  src: string;
  alt: string;
  imageWidth?: number;
};

export function StorageImage({ src, alt, imageWidth = 1280, sizes = "100vw", loading = "lazy", decoding = "async", onError, ...props }: StorageImageProps) {
  const [failedSource, setFailedSource] = useState<string>();
  const image = failedSource === src ? { src, srcSet: undefined } : publicImageProps(src, { width: imageWidth });
  return (
    // Storage performs the transformation; next/image would process the result again.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...props}
      {...image}
      alt={alt}
      sizes={image.srcSet ? sizes : undefined}
      loading={loading}
      decoding={decoding}
      onError={(event) => {
        if (image.src !== src) setFailedSource(src);
        else onError?.(event);
      }}
    />
  );
}
