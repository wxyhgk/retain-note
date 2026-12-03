import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import type { CodexCatalog, CodexCatalogModel } from '../../api/client';
import { timeAgo } from '../../common/time-ago';
import { StateIcon } from './settings-parts';

// Codex's model list of a service (模型列表来源), on Codex's page of 设置 › AI: Codex's own catalog (Codex 内置: a relay
// reselling OpenAI's models) or the service's `/models` made into one Codex takes (从供应商获取: a Codex-native catalog
// used as it is, an OpenAI list given the settings of the official model nearest each id). The server builds and writes
// the list (model_catalog_json); this says which and how it went. The choice, its two names and the words for a list's
// shape follow codeg's Codex provider editor (third_party/codeg, src/components/settings/codex-catalog-source.tsx and
// its zh-CN `catalogSource`, Apache-2.0); drawn here anew.

export type CodexSource = CodexCatalog['source'];

/**
 * The source a Codex service begins on before the server has said (a new one): Codex's own for OpenAI (its models are
 * Codex's), the service's list for everyone else (Codex's own would offer models they do not have).
 */
export const codexDefaultSource = (preset: string): CodexSource => (preset === 'openai' ? 'builtin' : 'provider');

/** The two as the page names them. */
export const codexSourceName = (source: CodexSource): string => (source === 'builtin' ? t('Codex 内置') : t('从供应商获取'));

/** The shape a service's list came back in, as the page names it. */
const formatName = (format: CodexCatalog['format']): string => (format === 'native' ? t('Codex 原生目录') : format === 'openai' ? t('OpenAI 列表') : '');

/** Where a service's Codex list stands, in a line: 「Codex 内置 · 14 个」「从供应商获取 · 3 个（OpenAI 列表）」. */
export function codexSummary(catalog: CodexCatalog): string {
	const count = catalog.models.length;
	if (catalog.source === 'builtin') return t('Codex 内置 · {count} 个', { count });
	const format = formatName(catalog.format);
	return format ? t('从供应商获取 · {count} 个（{format}）', { count, format }) : t('从供应商获取 · {count} 个', { count });
}

/** Why a list was not got, in a word (the codes of a failed listing, server/ai/service-probe.mjs, and Codex refusing it). */
export function codexFailureReason(code: NonNullable<CodexCatalog['error']>['code']): string {
	switch (code) {
		case 'unauthorized':
			return t('不认这个 key');
		case 'unsupported':
			return t('这家没有模型列表接口');
		case 'network_error':
			return t('连不上');
		case 'http_error':
			return t('它回了错误');
		case 'invalid_response':
			return t('回的不是模型列表');
		case 'response_too_large':
			return t('列表太大');
		case 'catalog_rejected':
			return t('Codex 用不了这份列表');
		default:
			return t('出错');
	}
}

/** The last refresh failed: why, and that the list before it is still the one Codex lists (or that there is none). */
export function CodexCatalogError({ catalog, className }: { catalog: CodexCatalog; className?: string }) {
	if (!catalog.error) return null;
	const kept = catalog.models.length;
	return (
		<p data-codex-catalog-error={catalog.error.code} className={cn('flex min-w-0 items-start gap-1.5 text-(length:--retainnote-fs-caption) text-destructive', className)}>
			<StateIcon tone="error" className="mt-0.5" />
			<span className="min-w-0 [overflow-wrap:anywhere]">
				{t('没更新成（{reason}）：{why}', { reason: codexFailureReason(catalog.error.code), why: catalog.error.why })}
				<span className="text-muted-foreground">{kept ? t('。Codex 还用上次的 {count} 个。', { count: kept }) : t('。Codex 还没有这家能用的列表。')}</span>
			</span>
		</p>
	);
}

/** A model of the list, what it is: Codex's own, of the service's own catalog, or an id given an official one's settings. */
export function codexModelNote(model: CodexCatalogModel): string {
	if (model.from === 'official') return t('Codex 官方');
	if (model.from === 'native') return t('供应商的目录');
	return model.like ? t('参数照 {model}', { model: model.like }) : t('通用参数');
}

/** When the list Codex lists was last written, in a few words. */
export const codexPublished = (catalog: CodexCatalog): string => (catalog.publishedAt ? t('{time}更新', { time: timeAgo(Date.parse(catalog.publishedAt)) }) : t('还没写好'));

/** 「模型列表来源」: the two, as a pair of radio buttons, with a line on the one chosen; `fallback` (the one a service of its kind begins on) marked 「默认」. */
export function CodexSourceChoice({ value, fallback, disabled, onChange }: { value: CodexSource; fallback: CodexSource; disabled?: boolean; onChange(next: CodexSource): void }) {
	const hint = value === 'builtin' ? t('用 Codex 自带的官方模型（gpt-5.5 这些）：适合转卖 OpenAI 模型的中转。这家没有的模型会用不了。') : t('问这家的 /models，整理成 Codex 认的列表：Codex 原生目录原样用；OpenAI 列表里的每个模型，参数照最接近的官方模型。');
	return (
		<div className="grid gap-1.5" data-codex-source={value}>
			<div className="flex min-w-0 flex-wrap items-center gap-1.5" role="radiogroup" aria-label={t('模型列表来源')}>
				<span className="ai-sheet-label m-0 mr-1">{t('模型列表来源')}</span>
				{(['builtin', 'provider'] as CodexSource[]).map((source) => (
					<Button key={source} type="button" size="xs" variant={source === value ? 'secondary' : 'ghost'} role="radio" aria-checked={source === value} disabled={disabled} className={cn('border border-border', source === value && 'border-foreground/40')} onClick={() => source !== value && onChange(source)}>
						{codexSourceName(source)}
						{source === fallback && <span className="text-muted-foreground">{t('（默认）')}</span>}
					</Button>
				))}
			</div>
			<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{hint}</span>
		</div>
	);
}
