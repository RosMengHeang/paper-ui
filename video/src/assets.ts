import { staticFile } from "remotion";

/** Real QA captures copied from ../verify-output (see NOTES.md for provenance). */
export const A = {
  deskSheet1: { src: staticFile("assets/01-desk-sheet1-qr.png"), w: 1280, h: 1366 },
  sheet1Clean: { src: staticFile("assets/p1-wrong54-sheet.png"), w: 1588, h: 2246 },
  photo54: { src: staticFile("assets/p1-wrong54-photo.jpg"), w: 1592, h: 2183 },
  review54: { src: staticFile("assets/08-desk-review-54.png"), w: 1280, h: 1366 },
  sheet2Graded: { src: staticFile("assets/09-desk-sheet2-graded.png"), w: 1280, h: 1366 },
  phoneReady: { src: staticFile("assets/04-phone-capture-ready.png"), w: 780, h: 1688 },
  phoneSent: { src: staticFile("assets/07-phone-sent.png"), w: 780, h: 1688 },
  sheet3Level2: { src: staticFile("assets/11-desk-sheet3-level2.png"), w: 1280, h: 1366 },
  trail: { src: staticFile("assets/b-09-trail-sheet1.png"), w: 1280, h: 1346 },
} as const;

export type Asset = (typeof A)[keyof typeof A];

/** The phone photo is rotated ~1.8 deg counter-clockwise; this flattens it. */
export const PHOTO_TILT = 1.8;
