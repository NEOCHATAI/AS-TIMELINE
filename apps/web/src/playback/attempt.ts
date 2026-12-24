import { toast } from "sonner";

/** Runs an edit from a button or a shortcut. What went wrong is said in one short message. */
export function attempt(action: () => void): void {
	try {
		action();
	} catch (error) {
		toast(error instanceof Error ? error.message : "That didn't work.", { id: "shortcut-hint", duration: 2400 });
	}
}
