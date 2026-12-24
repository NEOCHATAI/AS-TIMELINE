import { isAppleDevice } from "@/utils/platform";
import { explainMicrophoneError, type MicrophoneAccess, type MicrophoneProblem } from "./problems";

/** The part of the desktop shell this needs (see shell/src/preload.cjs). Absent in a browser. */
interface MicrophoneHost {
	status(): Promise<MicrophoneAccess>;
	openSettings(): Promise<void>;
}

function microphoneHost(): MicrophoneHost | null {
	return (window as Window & { asHost?: { microphone?: MicrophoneHost } }).asHost?.microphone ?? null;
}

export function openMicrophoneSettings(): void {
	void microphoneHost()?.openSettings();
}

export async function describeMicrophoneError({ error }: { error: unknown }): Promise<MicrophoneProblem> {
	const access = await microphoneHost()?.status().catch(() => undefined);
	return explainMicrophoneError({
		errorName: error instanceof Error ? error.name : "",
		access: access ?? "unknown",
		isMac: isAppleDevice(),
	});
}
