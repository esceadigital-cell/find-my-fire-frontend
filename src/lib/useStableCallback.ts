import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * A function that keeps the same identity between renders but always calls the latest version.
 * Lets memo'd components (e.g. ResultGrid) skip re-rendering when only a callback was re-created.
 */
export function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R) {
    const latest = useRef(fn);
    useLayoutEffect(() => {
        latest.current = fn;
    });
    return useCallback((...args: A) => latest.current(...args), []);
}
