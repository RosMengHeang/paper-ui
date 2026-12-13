/** Right-hand card region used by single-screen beats; captions live in the left third. */
export const REGION = { x: 720, y: 90, w: 1140, h: 900 };
/** Aspect of REGION; camera rects use it so the image fills the card. */
export const RA = REGION.w / REGION.h;
export const rectAt = (x: number, y: number, w: number): [number, number, number, number] => [x, y, w, w / RA];

export const FIXTURE_TAG = "Real app screens · Dec 13 QA run in fixture mode (mocked AI)";
export const LIVE_TAG = "Real app screen · Dec 12 QA run with live models";
