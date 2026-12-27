/**
 * What an operation refused says besides why: what to do about it (`hint`), and what may have been meant
 * (`candidates`: blocks with the ids they have now, pages). For the ways out that give an error as data.
 */
export function errorDetail(error) {
	return {
		...(typeof error?.hint === 'string' && error.hint ? { hint: error.hint } : {}),
		...(Array.isArray(error?.candidates) && error.candidates.length ? { candidates: error.candidates } : {}),
	};
}

/** The same in the error's words, for the ways out that keep only those (a tool of pi, the control tree). */
export async function saidWhole(run) {
	try {
		return await run();
	} catch (error) {
		const { hint, candidates } = errorDetail(error);
		if (error instanceof Error && (hint || candidates)) {
			throw Object.assign(new Error([error.message, hint, candidates && `candidates: ${JSON.stringify(candidates)}`].filter(Boolean).join('\n')), { code: error.code, statusCode: error.statusCode ?? 400 });
		}
		throw error;
	}
}
