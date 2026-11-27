/**
 * The AI panel floating (显示方式 › 悬浮, as Notion's floating AI chat): a box over the RetainNote, at its bottom right at
 * first, moved by the panel's bar, sized from any edge or corner, where it was left the next time.
 */
import { floatingBox, type FloatingBox } from '../common/floating-box';

/** The box `box` (holding the panel when it floats), moved by `handle()` (the panel's bar) and sized from its grips. */
export function aiFloatingBox(box: HTMLElement, handle: () => HTMLElement | null): { place(): void } {
	const floating: FloatingBox = floatingBox(box, { key: 'retainnote.ai.float', smallest: { width: 320, height: 280 }, margin: 12, handle, grip: 'ai-float-grip', moving: 'is-moving' });
	window.addEventListener('resize', () => {
		if (!box.hidden) floating.fit();
	});
	return {
		/** Put where it was left (or where it starts: the window's bottom right), fitted to the window as it is now. */
		place() {
			const width = 420;
			const height = Math.min(640, innerHeight - 120);
			floating.place({ left: innerWidth - width - 24, top: innerHeight - height - 24, width, height });
		},
	};
}
