import { t } from '@blog/i18n/index.mjs';

import { copy } from '@blog/icons/actions.ts';
import { markup } from '@blog/icons/draw.ts';

/** A copy button's icon in an answer (its code's, a drawing's), as markup: copy-button.tsx showCopied swaps it for a check a moment. */
export const COPY_ICON = markup(copy, { size: 14 });
/** The words beside an answer's code's copy icon (copy-button.tsx showCopied makes them 已复制 a moment). */
export const copyWords = () => `<span class="ai-copy-words">${t('复制')}</span>`;
