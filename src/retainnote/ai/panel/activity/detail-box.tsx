import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, Copy } from '../../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { COPIED_FOR } from '../copy-button';
import { useItems } from '../item-base';

/**
 * The one container every row's detail goes in: a tinted, rounded panel whose body scrolls past a fixed height (faded
 * at an edge with more beyond it), with a header (the file a read or an edit is about) and a footer (a line count at
 * its start, copy actions at its end), both staying put while the body scrolls. `anchor="end"` opens it at its bottom
 * and keeps it there as more comes (a failure's error is at its end). `tone="danger"`: a failure's, light red.
 *
 * After codeg's src/components/message/activity/detail-box.tsx (`DetailBox`, `CopyAction`) and result-body.tsx
 * (`ResultBody`), Apache-2.0; THIRD_PARTY_NOTICES.md. A plain scrolling element for its OverlayScrollbars.
 */
export function DetailBox({ children, tone = 'neutral', anchor = 'start', header, footer, actions, className }: { children: ReactNode; tone?: 'neutral' | 'danger'; anchor?: 'start' | 'end'; header?: ReactNode; footer?: ReactNode; actions?: ReactNode; className?: string }) {
	const body = useRef<HTMLDivElement>(null);
	const stick = useRef(anchor === 'end');
	const measure = useCallback(() => {
		const node = body.current;
		if (!node) return;
		const above = node.scrollTop > 1;
		const below = node.scrollTop + node.clientHeight < node.scrollHeight - 1;
		const overflow = above && below ? 'both' : above ? 'start' : below ? 'end' : null;
		if (overflow) node.dataset.overflow = overflow;
		else delete node.dataset.overflow;
	}, []);
	useLayoutEffect(() => {
		if (body.current && stick.current) body.current.scrollTop = body.current.scrollHeight;
		measure();
	});
	useEffect(() => {
		const node = body.current;
		if (!node) return;
		const observer = new ResizeObserver(() => {
			if (stick.current) node.scrollTop = node.scrollHeight;
			measure();
		});
		observer.observe(node);
		if (node.firstElementChild) observer.observe(node.firstElementChild);
		return () => observer.disconnect();
	}, [measure]);
	return (
		<div className={cn('activity-box', className)} data-tone={tone}>
			{header ? <div className="activity-box-head">{header}</div> : null}
			<div
				ref={body}
				className="activity-box-body"
				onScroll={() => {
					const node = body.current;
					if (node && anchor === 'end') stick.current = node.scrollTop + node.clientHeight >= node.scrollHeight - 4;
					measure();
				}}
			>
				{children}
			</div>
			{footer || actions ? (
				<div className="activity-box-foot">
					<span className="activity-box-foot-words">{footer}</span>
					{actions ? <span className="activity-box-actions">{actions}</span> : null}
				</div>
			) : null}
		</div>
	);
}

/** A footer action that copies text, a check a moment once it has. */
export function CopyAction({ text, label }: { text: string | (() => string); label: string }) {
	const { actions } = useItems();
	const [copied, setCopied] = useState(false);
	const timer = useRef(0);
	useEffect(() => () => window.clearTimeout(timer.current), []);
	return (
		<button
			type="button"
			className="activity-copy"
			onClick={async () => {
				const done = await actions.copy(typeof text === 'function' ? text() : text, null);
				if (!done) return;
				setCopied(true);
				window.clearTimeout(timer.current);
				timer.current = window.setTimeout(() => setCopied(false), COPIED_FOR);
			}}
		>
			{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
			{copied ? t('已复制') : label}
		</button>
	);
}

/** Longest result shown whole; past it, its start. */
const MAX_RESULT_CHARS = 60_000;

/** A tool's result as what reads best: JSON printed, anything else as it came, in the code face. */
export function ResultBody({ text, tone = 'neutral' }: { text: string; tone?: 'neutral' | 'danger' }) {
	const body = useMemo(() => {
		const cut = text.length > MAX_RESULT_CHARS ? text.slice(0, MAX_RESULT_CHARS) : text;
		const fenced = /^\s*(`{3,}|~{3,})[^\n`]*\n([\s\S]*?)\n?\1\s*$/u.exec(cut);
		const inside = fenced ? fenced[2]! : cut;
		const trimmed = inside.trimStart();
		if ((trimmed.startsWith('{') || trimmed.startsWith('[')) && inside.length <= 4000) {
			try {
				return JSON.stringify(JSON.parse(trimmed), null, 2);
			} catch {
				return inside;
			}
		}
		return inside;
	}, [text]);
	return <pre className={cn('activity-result', tone === 'danger' && 'is-danger')}>{body}</pre>;
}
