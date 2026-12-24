import { toast } from "sonner";

/** Runs a tool and says why when it can't be done. */
export function attempt(run: () => void): boolean {
	try {
		run();
		return true;
	} catch (error) {
		toast.error(error instanceof Error ? error.message : "That didn't work.");
		return false;
	}
}