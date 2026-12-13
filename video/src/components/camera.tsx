import React from "react";
import { Easing, Img, interpolate } from "remotion";
import type { Asset } from "../assets";

/** [x, y, w, h] in source-image pixels. */
export type Rect = [number, number, number, number];
export type CamKey = { f: number; r: Rect };

const ease = Easing.inOut(Easing.cubic);

export const camAt = (frame: number, keys: CamKey[]): Rect => {
  if (frame <= keys[0].f) return keys[0].r;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (frame <= b.f) {
      const t = interpolate(frame, [a.f, b.f], [0, 1], { easing: ease });
      return a.r.map((v, k) => v + (b.r[k] - v) * t) as Rect;
    }
  }
  return keys[keys.length - 1].r;
};

const fit = (r: Rect, W: number, H: number) => Math.min(W / r[2], H / r[3]);

/** Maps a point in image space to the shot's local pixel space. */
export const project = (
  pt: [number, number],
  r: Rect,
  W: number,
  H: number,
  rot = 0,
): [number, number] => {
  const sc = fit(r, W, H);
  const cx = r[0] + r[2] / 2;
  const cy = r[1] + r[3] / 2;
  const dx = pt[0] - cx;
  const dy = pt[1] - cy;
  const a = (rot * Math.PI) / 180;
  return [
    W / 2 + sc * (dx * Math.cos(a) - dy * Math.sin(a)),
    H / 2 + sc * (dx * Math.sin(a) + dy * Math.cos(a)),
  ];
};

/**
 * A camera over one screenshot: the rect is fitted into W x H and centered.
 * Children are drawn in image space, so overlays track zoom and rotation.
 */
export const Shot: React.FC<{
  asset: Asset;
  W: number;
  H: number;
  rect: Rect;
  rot?: number;
  background?: string;
  children?: React.ReactNode;
  image?: React.ReactNode;
}> = ({ asset, W, H, rect, rot = 0, background = "#fff", children, image }) => {
  const sc = fit(rect, W, H);
  const cx = rect[0] + rect[2] / 2;
  const cy = rect[1] + rect[3] / 2;
  return (
    <div style={{ position: "absolute", inset: 0, width: W, height: H, overflow: "hidden", background }}>
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: asset.w,
          height: asset.h,
          transformOrigin: "0 0",
          transform: `translate(${W / 2}px, ${H / 2}px) scale(${sc}) rotate(${rot}deg) translate(${-cx}px, ${-cy}px)`,
        }}
      >
        {image ?? <Img src={asset.src} style={{ width: asset.w, height: asset.h, display: "block" }} />}
        {children}
      </div>
    </div>
  );
};
