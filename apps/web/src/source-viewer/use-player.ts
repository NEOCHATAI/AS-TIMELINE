import { type RefObject, useEffect, useRef, useState } from "react";
import { frameAt, lastFrameOf, secondsOfFrame } from "./frames";

const MAX_SPEED = 8;

export interface Player {
	ref: RefObject<HTMLVideoElement | null>;
	/** The frame on screen. */
	frame: number;
	lastFrame: number;
	isPlaying: boolean;
	speed: number;
	hasFailed: boolean;
	seek: (frame: number) => void;
	toggle: () => void;
	/** Plays, and faster with every call. */
	faster: () => void;
	pause: () => void;
	/** For the video or audio element. */
	events: {
		onPlay: () => void;
		onPause: () => void;
		onSeeked: () => void;
		onError: () => void;
	};
}

/** Plays one file frame by frame, apart from the timeline. */
export function usePlayer({ seconds, fps }: { seconds: number; fps: number }): Player {
	const ref = useRef<HTMLVideoElement>(null);
	const wantedRef = useRef<number | null>(null);
	const [frame, setFrame] = useState(0);
	const [isPlaying, setIsPlaying] = useState(false);
	const [speed, setSpeed] = useState(1);
	const [hasFailed, setHasFailed] = useState(false);
	const lastFrame = lastFrameOf({ seconds, fps });

	useEffect(() => {
		if (!isPlaying) return;
		let request = 0;
		const follow = () => {
			const element = ref.current;
			if (element && !element.seeking) setFrame(Math.min(lastFrame, frameAt({ seconds: element.currentTime, fps })));
			request = requestAnimationFrame(follow);
		};
		follow();
		return () => cancelAnimationFrame(request);
	}, [isPlaying, lastFrame, fps]);

	const seek = (wanted: number) => {
		const next = Math.max(0, Math.min(lastFrame, wanted));
		setFrame(next);
		const element = ref.current;
		if (!element) return;
		// One jump at a time; only the last place asked for matters.
		if (element.seeking) wantedRef.current = next;
		else element.currentTime = secondsOfFrame({ frame: next, fps });
	};

	const play = (rate: number) => {
		const element = ref.current;
		if (!element) return;
		if (frame >= lastFrame) seek(0);
		element.playbackRate = rate;
		setSpeed(rate);
		// Closing the viewer while it starts ends up here too, so nothing is said.
		element.play().catch(() => setIsPlaying(false));
	};

	return {
		ref,
		frame,
		lastFrame,
		isPlaying,
		speed,
		hasFailed,
		seek,
		toggle: () => (isPlaying ? ref.current?.pause() : play(1)),
		faster: () => play(isPlaying ? Math.min(MAX_SPEED, speed * 2) : 1),
		pause: () => ref.current?.pause(),
		events: {
			onPlay: () => setIsPlaying(true),
			onPause: () => {
				setIsPlaying(false);
				const element = ref.current;
				if (element && !element.seeking) setFrame(Math.min(lastFrame, frameAt({ seconds: element.currentTime, fps })));
			},
			onSeeked: () => {
				const wanted = wantedRef.current;
				wantedRef.current = null;
				if (wanted !== null && ref.current) ref.current.currentTime = secondsOfFrame({ frame: wanted, fps });
			},
			onError: () => setHasFailed(true),
		},
	};
}
