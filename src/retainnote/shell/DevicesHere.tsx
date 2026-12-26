import { FileText, Laptop, MessageCircle, Tablet } from '../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { useActions, useShell, type PageElsewhere } from './shell-state';

/** Those listed at most (the ones used last); more said as a count. */
const SHOWN = 3;

/** Who it is: the device's name as paired, the machine's, or another window of this one (wiring/devices-here.ts). */
const whoOf = (page: PageElsewhere) => page.label ?? page.device ?? t('另一个窗口');

/** What it looks at, in words: 《the page》, 「the conversation」, or nothing to open. */
function lookingAt(page: PageElsewhere): string {
	if (page.view.kind === 'article') return t('在看《{title}》', { title: page.view.title || page.view.slug });
	if (page.view.kind === 'chat') return t('在聊「{title}」', { title: page.view.title || t('新对话') });
	return t('开着');
}

/**
 * The other pages that have the RetainNote open (another device of the author's, another window here: wiring/devices-here.ts),
 * at the left column's foot: who, what each looks at, a dot when it is in front; clicked, the same opened here (接力).
 * Nothing when there are none.
 */
export function DevicesHere() {
	const { elsewhere } = useShell();
	const act = useActions();
	if (!elsewhere.length) return null;
	const shown = elsewhere.slice(0, SHOWN);
	const open = (page: PageElsewhere) => {
		if (page.view.kind === 'article') act.openPage(page.view.slug);
		else if (page.view.kind === 'chat') act.openChat(page.view.id);
	};
	return (
		<section className="grid gap-0.5 px-2 pb-1" aria-label={t('其他设备')} data-devices-here>
			{shown.map((page) => {
				// Another device a tablet; this machine (from there, or another window here) a laptop.
				const Icon = page.device ? Tablet : Laptop;
				const What = page.view.kind === 'chat' ? MessageCircle : FileText;
				const openable = page.view.kind !== 'other';
				return (
					<button
						key={page.client}
						type="button"
						disabled={!openable}
						data-device-page={page.client}
						title={openable ? t('在这里打开{who}正在看的', { who: whoOf(page) }) : whoOf(page)}
						className={cn('flex h-7 min-w-0 items-center gap-2 rounded-md px-2 text-left text-(length:--retainnote-fs-caption) text-muted-foreground transition-colors duration-(--retainnote-dur-fast)', openable && 'hover:bg-(--retainnote-hover) hover:text-foreground')}
						onClick={() => open(page)}
					>
						<span className="relative flex-none">
							<Icon aria-hidden className="size-3.5" />
							<span aria-hidden className={cn('absolute -right-0.5 -bottom-0.5 size-[6px] rounded-full ring-2 ring-(--retainnote-sidebar)', page.active ? 'bg-(--success)' : 'bg-muted-foreground/50')} />
						</span>
						<span className="flex-none font-medium text-foreground" data-device-name>
							{whoOf(page)}
						</span>
						{openable && <What aria-hidden className="size-3 flex-none" />}
						<span className="min-w-0 truncate" data-device-view>
							{lookingAt(page)}
						</span>
					</button>
				);
			})}
			{elsewhere.length > SHOWN && <p className="m-0 px-2 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('还有 {count} 个', { count: elsewhere.length - SHOWN })}</p>}
		</section>
	);
}
