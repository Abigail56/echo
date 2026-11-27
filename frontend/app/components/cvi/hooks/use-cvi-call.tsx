'use client';

import { useCallback, useRef } from 'react';
import { useDaily } from '@daily-co/daily-react';

export const useCVICall = (): {
	joinCall: (props: { url: string; audioSource?: MediaStreamTrack }) => Promise<void>;
	leaveCall: () => Promise<void>;
} => {
	const daily = useDaily();
	const operationRef = useRef<Promise<void>>(Promise.resolve());
	const activeUrlRef = useRef<string | null>(null);

	const queueOperation = useCallback((operation: () => Promise<void>) => {
		const queued = operationRef.current.catch(() => undefined).then(operation);
		operationRef.current = queued;
		return queued;
	}, []);

	const joinCall = useCallback(
		({ url, audioSource }: { url: string; audioSource?: MediaStreamTrack }) =>
			queueOperation(async () => {
				if (!daily) throw new Error('Tavus media connection is not initialized.');
				if (activeUrlRef.current === url) return;
				if (activeUrlRef.current !== null) {
					await daily.leave();
					activeUrlRef.current = null;
				}
				activeUrlRef.current = url;
				try {
					await daily.join({
						url,
						videoSource: false,
						...(audioSource ? { audioSource } : {}),
					});
				} catch (cause) {
					try {
						await daily.leave();
						activeUrlRef.current = null;
					} catch (cleanupError) {
						throw new Error(
							`Tavus join failed: ${cause instanceof Error ? cause.message : 'unknown error'}. `
							+ `Call cleanup failed: ${cleanupError instanceof Error ? cleanupError.message : 'unknown error'}`,
						);
					}
					throw cause;
				}
			}),
		[daily, queueOperation]
	);

	const leaveCall = useCallback(
		() => queueOperation(async () => {
			if (!daily || activeUrlRef.current === null) return;
			await daily.leave();
			activeUrlRef.current = null;
		}),
		[daily, queueOperation]
	);

	return { joinCall, leaveCall };
};
