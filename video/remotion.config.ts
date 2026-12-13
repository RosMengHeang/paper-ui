import { Config } from "@remotion/cli/config";

Config.setVideoImageFormat("jpeg");
Config.setJpegQuality(95);
Config.setPixelFormat("yuv420p");
// Limited-range BT.709 so the MP4 is tagged yuv420p (tv) rather than full-range yuvj420p.
Config.setColorSpace("bt709");
Config.setOverwriteOutput(true);
