import { useEffect, useLayoutEffect, useRef, type TextareaHTMLAttributes } from 'react';

import { t } from '@blog/i18n/index.mjs';

/** The page title and description wrap at the same width as the document.
 * Resize when a panel is opened, even if the text itself hasn't changed. */
export function useFittedField(value?: string, shown = true) {
	const field = useRef<HTMLTextAreaElement>(null);
	function fit() {
		const node = field.current;
		if (!node) return;
		node.style.height = 'auto';
		node.style.height = `${node.scrollHeight}px`;
	}
	useLayoutEffect(fit, [value, shown]);
	useEffect(() => {
		const node = field.current;
		if (!node) return;
		let width: number | undefined;
		const observer = new ResizeObserver(([entry]) => {
			if (width === entry.contentRect.width) return;
			width = entry.contentRect.width;
			fit();
		});
		observer.observe(node);
		return () => observer.disconnect();
	}, [shown]);
	return field;
}

type Props = Pick<TextareaHTMLAttributes<HTMLTextAreaElement>, 'disabled' | 'onChange' | 'onKeyDown'> & { value: string };

/** Both the workspace and its single-page share use the native title field.
 * A viewer never receives the workspace's edit or navigation handlers. */
export function PageTitle({ value, disabled, onChange, onKeyDown }: Props) {
	const field = useFittedField(value);
	return <textarea
		ref={field}
		id="article-title-input"
		className="article-title-input"
		rows={1}
		aria-label={t('页面标题')}
		placeholder={t('无标题')}
		readOnly={!onChange}
		disabled={disabled}
		value={value}
		onChange={onChange}
		onKeyDown={onKeyDown}
	/>;
}
