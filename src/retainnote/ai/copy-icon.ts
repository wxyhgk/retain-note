import { t } from '@blog/i18n/index.mjs';

/** A copy button's icon in an answer (its code's, a drawing's), as markup: copy-button.tsx showCopied swaps it for a check a moment. */
export const COPY_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="butt" stroke-linejoin="miter" aria-hidden="true"><path d="M9 9h11v11H9z"/><path d="M6.5 15H4V4h11v2.5"/></svg>';
/** The words beside an answer's code's copy icon (copy-button.tsx showCopied makes them 已复制 a moment). */
export const copyWords = () => `<span class="ai-copy-words">${t('复制')}</span>`;
