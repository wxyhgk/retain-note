import { useEffect, useMemo, useState } from 'react';

import { Hourglass } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { NoticeRetry } from '@blog/agent-protocol/conversation.ts';
import { Shimmer } from './Shimmer';

/** Whole seconds left till `deadline`, at least 1 (0 only once it is past: trying now). */
function secondsTo(deadline: number): number {
	const left = deadline - Date.now();
	return left <= 0 ? 0 : Math.max(1, Math.ceil(left / 1000));
}

/**
 * The model tried again (pi's auto retry), counting down, as DeepSeek Harness shows it (packages/client/ui-chat/src/
 * client/chat/MessageItem.tsx ModelRetryItem; opencode's session-retry.tsx alike; MIT, THIRD_PARTY_NOTICES.md):
 * 「等待重试（2/5）· 8 秒」, a quarter of a second at a time; opened, after how long and why. The time counted from when
 * it is first drawn here (where pi runs and where this is seen may keep different clocks: the iPad).
 */
// From OpenChamber: packages/ui/src/components/chat/message/parts/WorkingPlaceholder.tsx's retry line, in its StatusRow
// pill (adapted: the RetainNote's count and its details opened under it; its look in composer.css).
export function RetryNotice({ retry, why }: { retry: NoticeRetry; why: string }) {
	const deadline = useMemo(() => Date.now() + retry.delayMs, [retry.delayMs, retry.at]);
	const [seconds, setSeconds] = useState(() => secondsTo(deadline));
	useEffect(() => {
		setSeconds(secondsTo(deadline));
		const timer = setInterval(() => {
			const left = secondsTo(deadline);
			setSeconds(left);
			if (!left) clearInterval(timer);
		}, 250);
		return () => clearInterval(timer);
	}, [deadline]);
	const words = seconds ? t('等待重试（{attempt}/{max}）· {seconds} 秒', { attempt: retry.attempt, max: retry.max, seconds }) : t('正在重试（{attempt}/{max}）', { attempt: retry.attempt, max: retry.max });
	return (
		<details className="ai-retry">
			<summary className="ai-retry-row" role="status">
				<Hourglass className="ai-retry-icon" aria-hidden />
				<Shimmer className="ai-retry-text" text={words} active />
			</summary>
			<dl className="ai-retry-detail">
				<dt>{t('等多久')}</dt>
				<dd>{t('{seconds} 秒', { seconds: Math.round(retry.delayMs / 100) / 10 })}</dd>
				{why && (
					<>
						<dt>{t('为什么')}</dt>
						<dd>{why}</dd>
					</>
				)}
			</dl>
		</details>
	);
}
