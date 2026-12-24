// Follows one target through frames that come in one at a time, forwards or backwards.

import { findFeatures } from "./features";
import { followPoints } from "./optical-flow";
import { BLOCK_MATCHES, MOST_BLOCKS, Patch } from "./patch";
import { searchPatch } from "./patch-search";
import { buildPyramid, type Pyramid } from "./pyramid";
import { apply, degreesOf, fitRobustSimilarity, invert, scaleOf, type Similarity } from "./similarity";
import type { FractionBox, GrayFrame } from "./types";

export interface TargetSample {
	/** Source seconds. */
	time: number;
	/** Middle of the target, in 0..1 fractions of the picture. */
	x: number;
	y: number;
	/** 1 at the anchor. */
	scale: number;
	/** Degrees, clockwise on screen, 0 at the anchor. Keeps counting past a full turn. */
	rotation: number;
	/** How much it still looks like the target, 0..1. */
	confidence: number;
}

const FEATURES = 70;
const RESEED_FRAMES = 12;
/**
 * How much of a feature's error is taken back per frame. Little, or features on the background would be
 * dragged along instead of falling behind and being dropped.
 */
const REALIGN = 0.05;
const SMALLEST_BOX = 10;
/** Grey levels. An even wall can't be followed. */
const LEAST_CONTRAST = 1.5;
/** With less of the target than this to be seen, it is lost. */
const LEAST_PRESENCE = 0.4;
/**
 * Enough by itself. Unrelated pictures can reach 0.45 once shifted, turned and zoomed to fit, so below this
 * some features must have moved along as well.
 */
const SURE_PRESENCE = 0.65;
const LEAST_FOLLOWED_SHARE = 0.2;
/** From here on the first look alone decides, and nothing can drift. */
const STRONG_PRESENCE = 0.8;
/** Under this the look has changed enough to take a new one. */
const FADING_PRESENCE = 0.85;
/** After this long without a trace it isn't coming back; reading on would only cost time. */
const GIVE_UP_SECONDS = 4;

interface Match {
	pose: Similarity;
	/** See `Inspection`. */
	presence: number;
	/** Every part of the newest look can still be recognised, so nothing is in front of it. */
	isWhole: boolean;
}

interface Look {
	fine: Patch;
	coarse: Patch;
}

interface Feature {
	/** Place on the target. */
	px: number;
	py: number;
	/** Place in the last picture. */
	x: number;
	y: number;
	/** Frames it has moved with the target. */
	age: number;
}

const ramp = (value: number, from: number, to: number) => Math.min(1, Math.max(0, (value - from) / (to - from)));

export class TargetFollower {
	/** Times at which it was lost, in the order they came. */
	readonly lostAt: number[] = [];
	readonly first: TargetSample;
	private readonly size: { width: number; height: number };
	private readonly picture: { width: number; height: number };
	private readonly original: Look;
	private readonly searchPatch: Patch;
	/** A newer look, for a target that slowly turns into something the first look no longer resembles. */
	private recent: Look | null = null;
	private previous: Pyramid;
	private pose: Similarity;
	private shift = { x: 0, y: 0 };
	private features: Feature[] = [];
	private sinceSeeding = 0;
	private rotation = 0;
	private lastTime: number;
	private lostSince: number | null = null;

	constructor({ frame, box }: { frame: GrayFrame; box: FractionBox }) {
		const { width, height } = frame;
		this.picture = { width, height };
		const left = Math.max(0, Math.min(1, box.x)) * width;
		const top = Math.max(0, Math.min(1, box.y)) * height;
		const right = Math.max(0, Math.min(1, box.x + box.width)) * width;
		const bottom = Math.max(0, Math.min(1, box.y + box.height)) * height;
		this.size = {
			width: Math.max(SMALLEST_BOX, right - left),
			height: Math.max(SMALLEST_BOX, bottom - top),
		};
		// Pixel positions count from the middle of the first pixel, half a pixel in from the picture's edge.
		this.pose = { a: 1, b: 0, tx: (left + right) / 2 - 0.5, ty: (top + bottom) / 2 - 0.5 };
		this.previous = buildPyramid({ data: frame.gray, width, height });
		this.lastTime = frame.time;

		this.original = this.takeLook(this.previous);
		this.searchPatch = new Patch({
			pyramid: this.previous,
			pose: this.pose,
			...this.size,
			spacing: Math.max(1, Math.min(this.size.width, this.size.height) / 10),
		});
		this.first = this.sample({ time: frame.time, confidence: 1 });
		if (this.original.fine.contrast < LEAST_CONTRAST) this.lose(frame.time);
		else this.seedFeatures(this.previous);
	}

	/** It has been gone for so long that there is no point in looking further. */
	get hasGivenUp(): boolean {
		return this.lostSince !== null && Math.abs(this.lastTime - this.lostSince) > GIVE_UP_SECONDS;
	}

	/** Where the target is in the next frame, or null when it can't be found there. */
	next(frame: GrayFrame): TargetSample | null {
		const pyramid = buildPyramid({ data: frame.gray, width: frame.width, height: frame.height });
		const match = this.lostSince === null ? this.follow(pyramid) : this.findAgain({ pyramid, time: frame.time });
		this.previous = pyramid;
		this.lastTime = frame.time;
		if (!match) {
			if (this.lostSince === null) this.lose(frame.time);
			return null;
		}
		this.lostSince = null;
		return this.sample({ time: frame.time, confidence: Math.min(1, match.presence) });
	}

	private lose(time: number): void {
		this.lostSince = time;
		this.lostAt.push(time);
		this.features = [];
		this.shift = { x: 0, y: 0 };
	}

	private follow(pyramid: Pyramid): Match | null {
		const before = this.pose;
		const moved = this.moveWithFeatures(pyramid);
		let match: Match | null = this.checkLook({ pyramid, pose: moved.pose });
		const followed = this.featuresNear({ pose: match.pose, features: moved.features });
		const isFollowed =
			match.presence >= SURE_PRESENCE ||
			(match.presence >= LEAST_PRESENCE && followed.length >= this.features.length * LEAST_FOLLOWED_SHARE);
		if (!isFollowed) {
			const size = Math.max(this.size.width, this.size.height) * scaleOf(before);
			match = this.search({ pyramid, reach: size + 2 * Math.hypot(this.shift.x, this.shift.y) });
			if (!match) return null;
		}
		this.pose = match.pose;
		this.shift = { x: match.pose.tx - before.tx, y: match.pose.ty - before.ty };
		if (isFollowed) {
			this.features = followed;
			// A new look is only taken while all of the target is in sight. Otherwise whatever slides in
			// front of it would become part of it, and be followed instead.
			if (match.presence < FADING_PRESENCE && match.isWhole) this.recent = this.takeLook(pyramid);
		} else {
			this.features = [];
		}
		this.sinceSeeding++;
		if (this.features.length < this.featureLimit() * 0.6 || this.sinceSeeding >= RESEED_FRAMES) {
			this.seedFeatures(pyramid);
		}
		return match;
	}

	private takeLook(pyramid: Pyramid): Look {
		const spacing = Math.max(1, Math.sqrt((this.size.width * this.size.height) / 2500));
		const remember = (distance: number) =>
			new Patch({ pyramid, pose: this.pose, ...this.size, spacing: distance });
		return { fine: remember(spacing), coarse: remember(spacing * 2) };
	}

	/** First guess of the new pose: what most features inside the box did. */
	private moveWithFeatures(pyramid: Pyramid): { pose: Similarity; features: Feature[] } {
		const points = this.features.flatMap(({ x, y }) => [x, y]);
		const smallest = Math.min(this.size.width, this.size.height) * scaleOf(this.pose);
		const radius = Math.round(Math.min(7, Math.max(4, smallest / 8)));
		const run = (guess: { x: number; y: number }) => {
			const { points: to, ok } = followPoints({ from: this.previous, to: pyramid, points, guess, radius });
			return this.features.flatMap((feature, i) =>
				ok[i] ? [{ feature, moved: { ...feature, x: to[i * 2], y: to[i * 2 + 1] } }] : [],
			);
		};
		let kept = run(this.shift);
		if (kept.length < this.features.length * 0.4 && Math.hypot(this.shift.x, this.shift.y) > 1) {
			// It stopped or turned around: start from standing still instead.
			const again = run({ x: 0, y: 0 });
			if (again.length > kept.length) kept = again;
		}
		const features = kept.map(({ moved }) => moved);
		const coasting = { ...this.pose, tx: this.pose.tx + this.shift.x, ty: this.pose.ty + this.shift.y };
		if (kept.length === 0) return { pose: coasting, features };

		// Fitting places on the target (not the last positions) means a feature on the background, which
		// drifts away from the target bit by bit, ends up disagreeing and is dropped.
		const fit = fitRobustSimilarity({
			from: features.flatMap(({ px, py }) => [px, py]),
			to: features.flatMap(({ x, y }) => [x, y]),
			weights: features.map((feature) => this.trust(feature)),
			tolerance: this.tolerance(),
		});
		if (fit && fit.inlierCount >= 6) {
			const growth = Math.abs(Math.log(scaleOf(fit.similarity) / scaleOf(this.pose)));
			const turn = Math.abs(wrapDegrees(degreesOf(fit.similarity) - degreesOf(this.pose)));
			if (growth < 0.2 && turn < 20) return { pose: fit.similarity, features };
		}
		const middle = (values: number[]) => values.sort((one, other) => one - other)[values.length >> 1];
		return {
			pose: {
				...this.pose,
				tx: this.pose.tx + middle(kept.map(({ feature, moved }) => moved.x - feature.x)),
				ty: this.pose.ty + middle(kept.map(({ feature, moved }) => moved.y - feature.y)),
			},
			features,
		};
	}

	/**
	 * Fits the remembered looks onto the picture near `pose`. As long as the first look fits it has the last
	 * word, so errors can't add up; while it fades, the newer look gradually takes over.
	 */
	private checkLook({ pyramid, pose }: { pyramid: Pyramid; pose: Similarity }): Match {
		const first = this.fitLook({ look: this.original, pyramid, pose });
		if (first.presence >= STRONG_PRESENCE || !this.recent) return first;
		const newer = this.fitLook({ look: this.recent, pyramid, pose });
		if (newer.presence < LEAST_PRESENCE) return first;
		return {
			pose: mix(newer.pose, first.pose, ramp(first.presence, LEAST_PRESENCE, STRONG_PRESENCE)),
			presence: Math.max(first.presence, newer.presence),
			isWhole: newer.isWhole,
		};
	}

	private fitLook({ look: { fine, coarse }, pyramid, pose }: { look: Look; pyramid: Pyramid; pose: Similarity }): Match {
		let start = pose;
		let inspection = coarse.inspect({ pyramid, pose });
		if (inspection.presence < STRONG_PRESENCE) {
			// The guess may be a few pixels off. Try to do better, first with what can be recognised already.
			for (const blocks of [inspection.blocks, undefined]) {
				const nudged = this.staysNear({ pose: coarse.align({ pyramid, pose, blocks }), start: pose });
				const again = coarse.inspect({ pyramid, pose: nudged });
				if (again.presence <= inspection.presence) continue;
				start = nudged;
				inspection = again;
			}
		}
		const aligned = this.staysNear({ pose: fine.align({ pyramid, pose: start, blocks: inspection.blocks }), start });
		const { presence, blocks } = coarse.inspect({ pyramid, pose: aligned });
		return { pose: aligned, presence, isWhole: blocks.every((match) => match > BLOCK_MATCHES) };
	}

	/** Refuses to be pulled far away: that would be something else that looks a bit alike. */
	private staysNear({ pose, start }: { pose: Similarity; start: Similarity }): Similarity {
		const size = Math.min(this.size.width, this.size.height) * scaleOf(start);
		const isNear =
			Math.hypot(pose.tx - start.tx, pose.ty - start.ty) < Math.max(4, size * 0.25) &&
			Math.abs(Math.log(scaleOf(pose) / scaleOf(start))) < 0.2 &&
			Math.abs(wrapDegrees(degreesOf(pose) - degreesOf(start))) < 20;
		return isNear ? pose : start;
	}

	private findAgain({ pyramid, time }: { pyramid: Pyramid; time: number }): Match | null {
		const gone = Math.abs(time - (this.lostSince ?? time));
		if (gone > GIVE_UP_SECONDS) return null;
		const size = Math.max(this.size.width, this.size.height) * scaleOf(this.pose);
		// The longer it is gone, the further it can have got.
		const reach = size * 1.5 + gone * Math.max(this.picture.width, this.picture.height) * 0.5;
		const match = this.search({ pyramid, reach });
		if (!match) return null;
		this.pose = match.pose;
		this.seedFeatures(pyramid);
		return match;
	}

	/** Looks around for the target. Only answers when one place clearly stands out. */
	private search({ pyramid, reach }: { pyramid: Pyramid; reach: number }): Match | null {
		const looks = this.recent ? [this.original, this.recent] : [this.original];
		const matches = searchPatch({ patch: this.searchPatch, pyramid, pose: this.pose, reach })
			.flatMap((pose) => looks.map((look) => this.fitLook({ look, pyramid, pose })))
			.sort((one, other) => other.presence - one.presence);
		const best = matches[0];
		// A small target has few details to tell it apart, so it has to match better.
		const needed = SURE_PRESENCE + 0.2 * (1 - this.original.coarse.blockCount / MOST_BLOCKS);
		if (!best || best.presence < needed) return null;
		const apart = (Math.min(this.size.width, this.size.height) * scaleOf(best.pose)) / 3;
		const rival = matches.find(({ pose }) => Math.hypot(pose.tx - best.pose.tx, pose.ty - best.pose.ty) > apart);
		return rival && rival.presence > best.presence - 0.1 ? null : best;
	}

	/** The features that moved with the target, with their places on it pulled slightly in line. */
	private featuresNear({ pose, features }: { pose: Similarity; features: Feature[] }): Feature[] {
		const back = invert(pose);
		const tolerance = this.tolerance();
		return features.flatMap((feature) => {
			const expected = apply(pose, feature.px, feature.py);
			if (Math.hypot(expected.x - feature.x, expected.y - feature.y) > tolerance) return [];
			const place = apply(back, feature.x, feature.y);
			return [
				{
					...feature,
					age: feature.age + 1,
					px: feature.px + REALIGN * (place.x - feature.px),
					py: feature.py + REALIGN * (place.y - feature.py),
				},
			];
		});
	}

	private seedFeatures(pyramid: Pyramid): void {
		this.sinceSeeding = 0;
		const missing = this.featureLimit() - this.features.length;
		if (missing <= 0) return;
		const halfWidth = this.size.width / 2;
		const halfHeight = this.size.height / 2;
		const corners = [-1, 1].flatMap((sx) =>
			[-1, 1].map((sy) => apply(this.pose, sx * halfWidth, sy * halfHeight)),
		);
		// Large targets don't need full size to choose good spots.
		const scale = scaleOf(this.pose);
		const level = Math.min(halfWidth, halfHeight) * scale > 60 && pyramid.length > 1 ? 1 : 0;
		const shrink = 2 ** level;
		const xs = corners.map(({ x }) => x / shrink);
		const ys = corners.map(({ y }) => y / shrink);
		const spots = findFeatures({
			image: pyramid[level],
			region: {
				left: Math.max(5, Math.min(...xs)),
				top: Math.max(5, Math.min(...ys)),
				right: Math.min(pyramid[level].width - 5, Math.max(...xs)),
				bottom: Math.min(pyramid[level].height - 5, Math.max(...ys)),
			},
			limit: missing,
			distance: this.featureDistance() / shrink,
			taken: this.features.flatMap(({ x, y }) => [x / shrink, y / shrink]),
		});
		const back = invert(this.pose);
		for (let i = 0; i < spots.length; i += 2) {
			const x = spots[i] * shrink;
			const y = spots[i + 1] * shrink;
			const place = apply(back, x, y);
			if (Math.abs(place.x) > halfWidth || Math.abs(place.y) > halfHeight) continue;
			this.features.push({ px: place.x, py: place.y, x, y, age: 0 });
		}
	}

	private featureDistance(): number {
		const area = this.size.width * this.size.height * scaleOf(this.pose) ** 2;
		return Math.min(12, Math.max(3, Math.sqrt(area / FEATURES) * 0.7));
	}

	private featureLimit(): number {
		const area = this.size.width * this.size.height * scaleOf(this.pose) ** 2;
		return Math.min(FEATURES, Math.max(8, Math.round(area / 30)));
	}

	/** Features near the middle and those that have proven themselves count the most. */
	private trust({ px, py, age }: Feature): number {
		const u = (2 * px) / this.size.width;
		const v = (2 * py) / this.size.height;
		return Math.exp(-(u * u) - v * v) * (0.3 + 0.7 * Math.min(1, age / 8));
	}

	/** How far, in pixels, a feature may be from where the target says it should be. */
	private tolerance(): number {
		return 1 + 0.006 * Math.max(this.size.width, this.size.height) * scaleOf(this.pose);
	}

	private sample({ time, confidence }: { time: number; confidence: number }): TargetSample {
		this.rotation += wrapDegrees(degreesOf(this.pose) - this.rotation);
		return {
			time,
			x: (this.pose.tx + 0.5) / this.picture.width,
			y: (this.pose.ty + 0.5) / this.picture.height,
			scale: scaleOf(this.pose),
			rotation: this.rotation,
			confidence,
		};
	}
}

/** The same angle between -180 and 180. */
function wrapDegrees(degrees: number): number {
	return degrees - 360 * Math.round(degrees / 360);
}

function mix(one: Similarity, other: Similarity, share: number): Similarity {
	const blend = (key: keyof Similarity) => one[key] + (other[key] - one[key]) * share;
	return { a: blend("a"), b: blend("b"), tx: blend("tx"), ty: blend("ty") };
}
