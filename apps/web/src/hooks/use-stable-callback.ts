import { useCallback } from "react";
import { useCommittedRef } from "./use-committed-ref";

/** A function that never changes identity but always runs the latest version. */
export function useStableCallback<Args extends unknown[], Result>(
	callback: (...args: Args) => Result,
): (...args: Args) => Result {
	const ref = useCommittedRef(callback);
	return useCallback((...args: Args) => ref.current(...args), [ref]);
}
