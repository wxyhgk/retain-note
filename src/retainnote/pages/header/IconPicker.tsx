import { lazy, Suspense, useState, type ReactNode, type RefObject } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { Popover, PopoverAnchor, PopoverContent } from '@retainnote/ui/popover';
import { retainnoteRoot } from '../../common/page-errors';
import { firstEmoji } from './emoji-search';

/**
 * A picker floating under `anchor` (the icon's or the cover's button): Escape or a click elsewhere closes it, the keys
 * back on the button.
 */
export function Picker({ anchor, className, onClose, children }: { anchor: RefObject<HTMLElement | null>; className: string; onClose(): void; children: ReactNode }) {
	return (
		<Popover open onOpenChange={(open) => !open && onClose()}>
			<PopoverAnchor virtualRef={anchor as RefObject<HTMLElement>} />
			<PopoverContent
				role="dialog"
				align="start"
				// Kept off the window's edges (a phone is hardly wider than the pickers).
				collisionPadding={8}
				className={`page-popover ${className} w-auto p-2`}
				onInteractOutside={(event) => {
					// Its own button again: that click closes it (or opens it again), not this.
					if (anchor.current?.contains(event.target as Node)) event.preventDefault();
				}}
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					anchor.current?.focus();
				}}
			>
				{children}
			</PopoverContent>
		</Popover>
	);
}

/** The emoji picker (emoji-mart and its data): loaded only when the icon's picker is first opened. */
const EmojiPicker = lazy(() => import('./EmojiPicker'));

/**
 * The page's icon: an emoji typed or pasted (Enter), or picked from the emoji picker under it (searched in English or
 * Chinese, by category, 最近使用 first); 移除 takes it off.
 */
export function IconPicker({ current, onPick }: { current: string; onPick(icon: string): void }) {
	const [own, setOwn] = useState('');
	return (
		<>
			<div className="icon-picker-top">
				<input
					type="text"
					placeholder={t('输入或粘贴一个 emoji，回车')}
					aria-label={t('自己的图标')}
					value={own}
					onChange={(event) => setOwn(event.target.value)}
					onKeyDown={(event) => {
						if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
						const emoji = firstEmoji(own);
						if (!emoji) return;
						event.preventDefault();
						onPick(emoji);
					}}
				/>
				{current && (
					<button type="button" onClick={() => onPick('')}>
						{t('移除')}
					</button>
				)}
			</div>
			<Suspense fallback={<p className="icon-picker-loading">{t('正在载入表情…')}</p>}>
				<EmojiPicker onPick={onPick} />
			</Suspense>
		</>
	);
}

/** The same picker asked for from the text (a callout's icon): under `anchor`, one emoji given to `pick`; `closed`, once it is gone. */
export function pickIcon(anchor: HTMLElement, { pick, closed }: { pick(emoji: string): void; closed(): void }): void {
	const root = retainnoteRoot(document.createElement('div'), 'icon-picker');
	const close = () =>
		queueMicrotask(() => {
			root.unmount();
			closed();
		});
	root.render(
		<Picker anchor={{ current: anchor }} className="icon-picker" onClose={close}>
			<IconPicker
				current=""
				onPick={(emoji) => {
					pick(emoji);
					close();
				}}
			/>
		</Picker>,
	);
}
