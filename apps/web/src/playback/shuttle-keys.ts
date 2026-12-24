interface PressedKey {
	code: string;
	isRepeat: boolean;
}

/**
 * Knows which key is behind the action that runs right now, whatever keys people
 * chose. Needed for two things actions can't see: that the stop key is still
 * down, and that a key only repeats because it is held.
 */
export class ShuttleKeys {
	private pressed: PressedKey | null = null;
	private stopKey: string | null = null;

	/** Listens before the shortcuts do. Call the result to stop. */
	attach(target: EventTarget): () => void {
		const options = { capture: true };
		const down = (event: Event) => {
			const { code, repeat } = event as KeyboardEvent;
			const pressed = { code, isRepeat: repeat };
			this.pressed = pressed;
			setTimeout(() => {
				if (this.pressed === pressed) this.pressed = null;
			});
		};
		const up = (event: Event) => {
			if ((event as KeyboardEvent).code === this.stopKey) this.stopKey = null;
		};
		const blur = () => {
			this.stopKey = null;
		};
		target.addEventListener("keydown", down, options);
		target.addEventListener("keyup", up, options);
		target.addEventListener("blur", blur);
		return () => {
			target.removeEventListener("keydown", down, options);
			target.removeEventListener("keyup", up, options);
			target.removeEventListener("blur", blur);
			blur();
		};
	}

	/** Remembers the key that was just pressed as the one that stops. */
	noteStop(): void {
		this.stopKey = this.pressed?.code ?? null;
	}

	get isStopHeld(): boolean {
		return this.stopKey !== null;
	}

	get isRepeat(): boolean {
		return this.pressed?.isRepeat ?? false;
	}
}

export const shuttleKeys = new ShuttleKeys();
