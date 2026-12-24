// Public door of the tracking engine: follow a target, steady a shaky camera, line up two recordings.

export { readGrayFrames } from "./gray-frames";
export { findOffset, type SoundOffset } from "./sync-sound";
export {
	analyzeCamera,
	type CameraPath,
	type Correction,
	correctionAt,
	solveStabilization,
	type Stabilization,
} from "./stabilize";
export { type TargetSample, type TargetTrack, trackTarget } from "./track-target";
export type { FractionBox, GrayFrame } from "./types";
