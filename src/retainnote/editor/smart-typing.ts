import { SchemaReady, prosePluginsCtx } from '@milkdown/kit/core';
import type { MilkdownPlugin } from '@milkdown/ctx';
import { $prose } from '@milkdown/utils';

import { autoPairsPlugin, smartBackspacePlugin, smartRulesPlugin, type SmartTypingOptions } from '@blog/editor-kit/typing/smart-typing.ts';
import { typingSettings } from '../common/typing-settings';

const options: SmartTypingOptions = {
	pairs: () => typingSettings().pairs,
	autoSpace: () => typingSettings().autoSpace,
};

/** ⌫ right after a conversion or in an empty pair: first of the editor's plugins, ahead of the keys at a block's edge. */
const smartBackspace: MilkdownPlugin = (ctx) => async () => {
	await ctx.wait(SchemaReady);
	const plugin = smartBackspacePlugin();
	ctx.update(prosePluginsCtx, (plugins) => [plugin, ...plugins]);
	return () => ctx.update(prosePluginsCtx, (plugins) => plugins.filter((item) => item !== plugin));
};

/**
 * The article editor's smart typing (@blog/editor-kit/typing/smart-typing.ts, after ArcMD): delimiters taken as they
 * close, dashes, ellipses, dividers, pipe rows made tables, brackets and quotes paired, ⌫ right after any of it
 * taking it back. Put before the block keys (block-key-plugins.ts): the pairs first, then the conversions.
 */
export const smartTyping: MilkdownPlugin[] = [smartBackspace, $prose(() => autoPairsPlugin(options)), $prose(() => smartRulesPlugin(options))];
