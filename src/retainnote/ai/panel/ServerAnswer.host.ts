/** Dependencies shared with the built-in view. Dynamic imports use these same instances. */
export { COPY_ICON, copyWords, isWhole, TableCopy, wholeOf } from '../ai-streamdown';
export { checkCited } from '../cited-lines';
export { indexOf, linkPageTitles, type PageRef } from '../ai-markdown';
export { highlightCodeElement } from '../code-highlight';
export { Drawing, drawsPicture } from '../drawings/Drawings';
export { RETAINNOTE_MARKDOWN_DRAG_TYPE } from '../../files/article-files';
export { blocksReady, codeBlockPreview, drawsLanguage } from '../../plugins';
export { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../ui/dropdown-menu';
export { Markdown, useItems } from './item-base';
export { useRenderedAnswer, type KeptAnswer } from './rendered-answers';
export { copyAs, htmlOfSelection } from './selection-copy';
export { copyBlock, prepareBlockCopy } from './block-copy';
