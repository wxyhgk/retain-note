let pending = 0;
const waiting: Array<() => void> = [];

/**
 * Lets disk comparisons wait for an article API response and the session's resulting revision update.
 */
export async function trackWrite<T>(task: () => Promise<T>): Promise<T> {
	pending += 1;
	try {
		return await task();
	} finally {
		pending -= 1;
		if (pending === 0) for (const resolve of waiting.splice(0)) resolve();
	}
}

/** Resolves once no write of the RetainNote's own is under way. */
export function writesSettled(): Promise<void> {
	return pending === 0 ? Promise.resolve() : new Promise((resolve) => waiting.push(resolve));
}
