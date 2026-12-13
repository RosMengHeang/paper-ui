import { loadFont as loadCaveat } from "@remotion/google-fonts/Caveat";
import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";

export const WIDTH = 1920;
export const HEIGHT = 1080;
export const FPS = 30;
export const TOTAL_FRAMES = 1800;

export const PAPER = "#F6F1E7";
export const INK = "#17161A";
export const RED = "#D93A2B";
export const YELLOW = "#F5C518";
export const CARD_BORDER = "#E5DFD2";
export const SHADOW = "0 12px 40px rgba(23,22,26,.18)";

const inter = loadInter("normal", { weights: ["400", "500", "600", "800"], subsets: ["latin"] });
const caveat = loadCaveat("normal", { weights: ["500", "700"], subsets: ["latin"] });
const mono = loadMono("normal", { weights: ["400", "600"], subsets: ["latin"] });

export const SANS = `${inter.fontFamily}, "Segoe UI", sans-serif`;
export const HAND = `${caveat.fontFamily}, cursive`;
export const MONO = `${mono.fontFamily}, Consolas, monospace`;

/** Seconds to frames. */
export const s = (sec: number) => Math.round(sec * FPS);
