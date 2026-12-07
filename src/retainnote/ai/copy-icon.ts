import { t } from '@blog/i18n/index.mjs';

/** A copy button's icon in an answer (its code's, a drawing's), as markup: copy-button.tsx showCopied swaps it for a check a moment. */
export const COPY_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
/** The words beside an answer's code's copy icon (copy-button.tsx showCopied makes them 已复制 a moment). */
export const copyWords = () => `<span class="ai-copy-words">${t('复制')}</span>`;
