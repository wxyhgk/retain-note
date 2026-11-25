import { useEffect, useRef, useState } from 'react';

/**
 * A row's title while it is going on, each one shown at least `TITLE_LEAST_MS`: through tool calls quick one after
 * another it does not flicker; of those that came meanwhile only the newest is shown next. Not going: as it is.
 *
 * Ported from DeepSeek Harness (MIT, Copyright (c) 2026 DeepSeek): `useStableLiveProcessTitle` of
 * packages/client/ui-chat/src/client/chat/ChatGroupSeat.tsx. See THIRD_PARTY_NOTICES.md.
 */
export const TITLE_LEAST_MS = 150;

export function useStableTitle(desired: string, going: boolean): string {
	const [shown, setShown] = useState(desired);
	const shownNow = useRef(shown);
	const wanted = useRef(desired);
	const shownAt = useRef(Date.now());
	useEffect(() => {
		wanted.current = desired;
		if (!going || shownNow.current === desired) return;
		const left = TITLE_LEAST_MS - (Date.now() - shownAt.current);
		const commit = () => {
			shownNow.current = wanted.current;
			shownAt.current = Date.now();
			setShown(wanted.current);
		};
		if (left <= 0) return commit();
		const timer = setTimeout(commit, left);
		return () => clearTimeout(timer);
	}, [going, desired]);
	// Not going: what it is (and, going again, from there).
	useEffect(() => {
		if (going) return;
		shownNow.current = desired;
		shownAt.current = 0;
	}, [going, desired]);
	return going ? shown : desired;
}
