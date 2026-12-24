import { useRef, type ReactNode } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import type { ArticleIssue } from '../../types';
import { Actions, Frame } from './Frame';

/** A list of what to know before saying yes: each line marked at its left, red for what stops it. */
function Notes({ id, children }: { id: string; children: ReactNode }) {
	return (
		<ul id={id} className="grid max-h-[min(50vh,360px)] gap-1.5 overflow-y-auto">
			{children}
		</ul>
	);
}
const noteLook = 'publish-check-item grid gap-2 rounded-sm border-l-[3px] border-l-muted-foreground bg-(--retainnote-card) px-2.5 py-[7px] text-(length:--retainnote-fs-caption) leading-[1.55] [overflow-wrap:anywhere]';

/** What the check before publishing found, and what the author decides (`done`: publish all the same, or not). */
export type PublishCheckAsk = { issues: ArticleIssue[]; done(publish: boolean): void };

/**
 * 发布前检查: what would stop the blog's build blocks publishing; what the page would only show broken may be published
 * all the same.
 */
export function PublishCheckDialog({ issues, done, onClose }: PublishCheckAsk & { onClose(): void }) {
	const cancel = useRef<HTMLButtonElement>(null);
	const errors = issues.filter((issue) => issue.severity === 'error').length;
	const answer = (publish: boolean) => {
		done(publish);
		onClose();
	};
	return (
		<Frame
			id="publish-check-dialog"
			title={t('发布前检查')}
			description={<span id="publish-check-summary">{errors ? t('{count} 处问题会让博客构建失败（整个网站都发布不了），修好后再发布', { count: errors }) : t('{count} 处问题会在页面上显示出错，可以先修好，也可以照样发布', { count: issues.length })}</span>}
			className="sm:max-w-[560px]"
			onClose={() => answer(false)}
			focus={() => cancel.current}
		>
			<Notes id="publish-check-list">
				{issues.map((issue, at) => (
					<li key={at} className={cn(noteLook, `is-${issue.severity}`, 'grid-cols-[52px_minmax(0,1fr)]', issue.severity === 'error' && 'border-l-destructive')}>
						<span className="pt-px text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">{issue.line ? t('第 {line} 行', { line: issue.line }) : t('属性')}</span>
						{issue.message}
					</li>
				))}
			</Notes>
			<Actions>
				<Button id="publish-check-cancel" ref={cancel} type="button" variant="outline" size="sm" onClick={() => answer(false)}>
					{errors ? t('知道了') : t('先不发布')}
				</Button>
				{!errors && (
					<Button id="publish-anyway" type="button" size="sm" onClick={() => answer(true)}>
						{t('仍然发布')}
					</Button>
				)}
			</Actions>
		</Frame>
	);
}

/** Pages to delete: `all` (with the pages under them), `lift` (they go up), or `cancel`. */
export type DeletePageChoice = 'all' | 'lift' | 'cancel';
export type DeletePageAsk = { title: string; summary: string; notes: string[]; deleteLabel: string; canLift: boolean; done(choice: DeletePageChoice): void };

/** Deleting pages: what goes with them, what links to them, and whether the pages under them go too. */
export function DeletePageDialog({ title, summary, notes, deleteLabel, canLift, done, onClose }: DeletePageAsk & { onClose(): void }) {
	const answer = (choice: DeletePageChoice) => {
		done(choice);
		onClose();
	};
	return (
		<Frame id="delete-page-dialog" title={<span id="delete-page-title">{title}</span>} description={<span id="delete-page-summary">{summary}</span>} className="sm:max-w-[560px]" onClose={() => answer('cancel')}>
			<Notes id="delete-page-notes">
				{notes.map((note) => (
					<li key={note} className={noteLook}>
						{note}
					</li>
				))}
			</Notes>
			<Actions>
				<Button type="button" variant="outline" size="sm" onClick={() => answer('cancel')}>
					{t('取消')}
				</Button>
				{canLift && (
					<Button id="delete-page-lift" type="button" variant="outline" size="sm" onClick={() => answer('lift')}>
						{t('只删这一篇，下面的移到上一级')}
					</Button>
				)}
				<Button id="delete-page-all" type="button" variant="destructive" size="sm" onClick={() => answer('all')}>
					{deleteLabel}
				</Button>
			</Actions>
		</Frame>
	);
}

/** Going back: with the files changed since (`files`), as they are (`talk`), or not (`cancel`). */
export type RewindChoice = 'files' | 'talk' | 'cancel';
export type RewindAsk = { turns: number; files: string[]; done(choice: RewindChoice): void };

/**
 * 回到这里，改一改再问: what goes (this and what came after), what was said there back in the input; the files the
 * AI changed since put back as they were, or left as they are.
 */
export function RewindDialog({ turns, files, done, onClose }: RewindAsk & { onClose(): void }) {
	const first = useRef<HTMLButtonElement>(null);
	const answer = (choice: RewindChoice) => {
		done(choice);
		onClose();
	};
	return (
		<Frame
			id="rewind-dialog"
			title={t('回到这句话之前')}
			description={turns > 1 ? t('这句话和它之后的 {count} 轮都会从对话里去掉，AI 也不再记得；这句话放回输入框，改了再发。', { count: turns - 1 }) : t('这句话和 AI 的回答会从对话里去掉，AI 也不再记得；这句话放回输入框，改了再发。')}
			className="sm:max-w-[520px]"
			onClose={() => answer('cancel')}
			focus={() => first.current}
		>
			<p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{files.length ? t('只退对话时，发送改问之前可以撤销。一起退回文件会立即生效。') : t('发送改问之前可以撤销，原对话和草稿会保留。')}</p>
			{files.length > 0 && (
				<>
					<p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('这之后 AI 改过 {count} 个文件：', { count: files.length })}</p>
					<Notes id="rewind-files">
						{files.map((path) => (
							<li key={path} className={noteLook}>
								{path}
							</li>
						))}
					</Notes>
				</>
			)}
			<Actions>
				<Button type="button" variant="outline" size="sm" onClick={() => answer('cancel')}>
					{t('取消')}
				</Button>
				{files.length > 0 && (
					<Button id="rewind-talk" type="button" variant="outline" size="sm" onClick={() => answer('talk')}>
						{t('只退对话，文件不动')}
					</Button>
				)}
				<Button id="rewind-go" ref={first} type="button" size="sm" onClick={() => answer(files.length ? 'files' : 'talk')}>
					{files.length ? t('对话和文件一起退回') : t('回到这里')}
				</Button>
			</Actions>
		</Frame>
	);
}
