"use client";

/* eslint-disable @next/next/no-img-element -- R2 이미지는 next/image 대신 Cloudflare 변환본 srcSet 을 붙인 <img> 로 그린다. */
import Image, { type ImageProps } from "next/image";
import type { CSSProperties } from "react";
import { resolveCdnImageAttributes } from "@/features/media/model/cloudflare-image-loader";

const FILL_STYLE: CSSProperties = {
  position: "absolute",
  height: "100%",
  width: "100%",
  inset: 0,
  color: "transparent",
};

const toNumber = (value: ImageProps["width"]): number | undefined =>
  value === undefined ? undefined : Number(value);

/**
 * next/image 와 같은 props 를 받는 이미지 컴포넌트. `next/image` 대신 이것을 쓴다.
 *
 * vinext 는 next.config 의 images.loaderFile(Cloudflare 변환 로더)을 무시하므로, R2 이미지는
 * 여기서 Next 의 전역 로더와 같은 변환 URL·srcSet 으로 `<img>` 를 그린다. 변환 대상이 아니거나
 * `unoptimized` 인 이미지(로컬 /public, 구글 프로필)는 next/image 로 원본을 그대로 쓴다.
 */
export function AppImage(props: ImageProps) {
  const {
    src,
    alt,
    width,
    height,
    fill,
    sizes,
    quality,
    priority,
    loading,
    unoptimized,
    style,
    // next/image 전용 props 는 <img> 로 넘기지 않는다.
    placeholder: _placeholder,
    blurDataURL: _blurDataURL,
    loader: _loader,
    overrideSrc: _overrideSrc,
    onLoadingComplete: _onLoadingComplete,
    ...rest
  } = props;
  void [_placeholder, _blurDataURL, _loader, _overrideSrc, _onLoadingComplete];

  const attributes =
    typeof src === "string" && !unoptimized
      ? resolveCdnImageAttributes(
          {
            src,
            width: toNumber(width),
            sizes,
            fill,
            quality: toNumber(quality),
          },
          process.env.NEXT_PUBLIC_IMAGE_CDN_BASE_URL,
        )
      : null;

  if (!attributes) {
    return <Image {...props} alt={alt} />;
  }

  return (
    <img
      {...rest}
      alt={alt}
      src={attributes.src}
      srcSet={attributes.srcSet}
      sizes={attributes.sizes}
      width={fill ? undefined : width}
      height={fill ? undefined : height}
      loading={priority ? "eager" : (loading ?? "lazy")}
      fetchPriority={priority ? "high" : rest.fetchPriority}
      decoding="async"
      style={fill ? { ...FILL_STYLE, ...style } : { color: "transparent", ...style }}
    />
  );
}
