import { t } from '@blog/i18n/index.mjs';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import type { PanelActions } from './panel-state';

/** How full its context is getting near: past this, it is said, with /compact (where it has it) to make room. */
const NEARLY_FULL = 0.8;
/** Past this, the ring amber (HeaderContextUsage.tsx's tones: muted, then amber, then red). */
const FILLING = 0.6;

/**
 * How much of its context is used, as a ring and a percentage under the input; the numbers (and what it cost) said
 * as the pointer rests on it. Nearly full, the ring red and, clicked, /compact in the input.
 */
// From OpenChamber: packages/ui/src/components/layout/HeaderContextUsage.tsx (adapted: the RetainNote's usage, /compact).
function Usage({ used, canCompact, onCompact }: { used: NonNullable<Conversation['usage']>; canCompact: boolean; onCompact(): void }) {
	const share = Math.min(1, used.used / used.size);
	const full = share >= NEARLY_FULL;
	const size = (tokens: number) => (tokens >= 1_000_000 ? `${+(tokens / 1_000_000).toFixed(1)}M` : `${Math.round(tokens / 1000)}k`);
	const detail = [
		t('上下文用了 {used} / {size}（{share}%）', { used: size(used.used), size: size(used.size), share: Math.round(share * 100) }),
		used.cost ? t('这次对话花了 ${amount}', { amount: used.cost.amount.toFixed(2) }) : '',
		full ? (canCompact ? t('快满了：点一下用 /compact 压缩') : t('快满了：可以新开一个对话')) : '',
	].filter(Boolean).join('\n');
	const ring = 2 * Math.PI * 6;
	return (
		<button type="button" className={cn('ai-usage-ring', full && 'is-full')} data-tone={full ? 'critical' : share >= FILLING ? 'warn' : 'safe'} title={detail} aria-label={detail} onClick={() => full && canCompact && onCompact()}>
			<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
				<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" />
				<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={`${share * ring} ${ring}`} transform="rotate(-90 8 8)" />
			</svg>
			<span>{Math.round(share * 100)}%</span>
		</button>
	);
}

/** Under the input, once the conversation has said how much it used. */
export function ContextUsage({ conversation, actions }: { conversation: Conversation | null | undefined; actions: PanelActions }) {
	const used = conversation?.usage;
	if (!conversation || !used || used.size <= 0) return null;
	return <Usage used={used} canCompact={conversation.commands.some((entry) => entry.name === 'compact')} onCompact={() => actions.ask('/compact')} />;
}
