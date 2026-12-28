import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { CodeXml, Image as ImageIcon, Sun } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { useCodeTokens } from '../code-highlight';
import { COPY_ICON, copyWords } from '../copy-icon';
import { getCachedMermaidPicture, mermaidCacheKey, mermaidThemeKey, mermaidVariables, readTokens, requestMermaidPicture, type MermaidRenderResult } from '@blog/ui/mermaid-render.ts';
import { pictureOf } from './svg-picture';

/**
 * The code blocks of an AI's answer drawn as pictures, not shown as code: ```svg (SvgBlock) and ```mermaid
 * (MermaidBlock), each its source a click away. Streamdown's Code (ai-streamdown.tsx) draws them; on an answer the
 * server drew, ServerAnswer.tsx puts them in place of the code card it gave. A plugin that draws the same language
 * (plugins.ts drawsLanguage) comes first.
 */

// From Kettu: src/renderer/src/features/session/markdown/svg-block.tsx, mermaid-block.tsx, and the routing of
// code-frame.tsx (adapted: RetainNote's code card and its delegated copy button, lucide icons, its light and dark).

const DRAWN = new Set(['svg', 'mermaid']);

/** Whether a code block in `language` is drawn as a picture here. */
export const drawsPicture = (language: string): boolean => DRAWN.has(language.toLowerCase());

/** A code block drawn as a picture; `incomplete`: its fence not closed yet (the answer still being written). */
export function Drawing({ language, code, incomplete = false }: { language: string; code: string; incomplete?: boolean }) {
	return language.toLowerCase() === 'mermaid' ? <MermaidBlock code={code} incomplete={incomplete} /> : <SvgBlock code={code} incomplete={incomplete} />;
}

/** The RetainNote's light or dark (common/theme.ts tells it by `themechange`). */
function useDark(): boolean {
	return useSyncExternalStore(
		(changed) => {
			window.addEventListener('themechange', changed);
			return () => window.removeEventListener('themechange', changed);
		},
		() => document.documentElement.dataset.theme === 'dark',
		() => false,
	);
}

/** Whether `ref` has come near the screen (once it has, it stays so); at once where nothing can tell. */
function useNearView(ref: RefObject<Element | null>, watching: boolean): boolean {
	const [near, setNear] = useState(false);
	useEffect(() => {
		const node = ref.current;
		if (!watching || near || !node) return;
		if (typeof IntersectionObserver !== 'function') {
			setNear(true);
			return;
		}
		const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setNear(true), { rootMargin: '600px 0px' });
		observer.observe(node);
		return () => observer.disconnect();
	}, [ref, watching, near]);
	return near;
}

/** A copy button: clicked, the conversation copies `code` (Transcript.tsx, delegated, as a code card's). */
function CopyButton({ code, worded = false }: { code: string; worded?: boolean }) {
	const label = t('复制代码');
	return <button type="button" className="ai-copy" data-copy={code} title={label} aria-label={label} dangerouslySetInnerHTML={{ __html: worded ? COPY_ICON + copyWords() : COPY_ICON }} />;
}

/** A button in a drawing's bar or a source card's head: its icon, its name as its tooltip (or beside it). */
function Tool({ label, onClick, pressed, children, worded = false }: { label: string; onClick(): void; pressed?: boolean; children: ReactNode; worded?: boolean }) {
	return (
		<button type="button" className="ai-drawing-tool" title={label} aria-label={label} aria-pressed={pressed} onClick={onClick}>
			{children}
			{worded && <span className="ai-copy-words">{label}</span>}
		</button>
	);
}

/** A drawing's source, as an answer's code is shown: its language, the tools, 复制; its code in its colours. */
function SourceCard({ language, code, tools, note }: { language: string; code: string; tools?: ReactNode; note?: ReactNode }) {
	const tokens = useCodeTokens(language === 'svg' ? 'xml' : language, code);
	return (
		<div className="ai-code is-headed ai-drawing-source" data-language={language}>
			<div className="ai-code-head">
				<span className="ai-code-language">{language}</span>
				<span className="ai-drawing-head-tools">
					{tools}
					<CopyButton code={code} worded />
				</span>
			</div>
			{note}
			<pre>
				<code className={`language-${language}`}>{tokens ? tokens.map(([words, classes], at) => (classes ? <span key={at} className={classes}>{words}</span> : words)) : code}</code>
			</pre>
		</div>
	);
}

/** Where a drawing will be while it is written (or drawn): no jump when it comes; its source a click away. */
function Pending({ language, code, words, holder }: { language: string; code: string; words: string; holder?: RefObject<HTMLDivElement | null> }) {
	const [peek, setPeek] = useState(false);
	if (peek) {
		return (
			<div ref={holder}>
				<SourceCard language={language} code={code} tools={<Tool label={t('收起源码')} onClick={() => setPeek(false)} worded><ImageIcon aria-hidden /></Tool>} />
			</div>
		);
	}
	return (
		<div ref={holder} className="ai-drawing-pending" data-language={language}>
			<span className="ai-drawing-pending-words">{words}</span>
			<button type="button" className="ai-drawing-peek" onClick={() => setPeek(true)}>
				{t('看源码')}
			</button>
		</div>
	);
}

/** How small a wide picture is made to fit the answer at most; past that it scrolls across (clicked: shown whole, large). */
const LEAST_SCALE = 0.7;

/**
 * A drawing shown: the picture (clicked: large, PictureViewer.tsx, as an answer's pictures), its tools over it on
 * hover. A wide one (a Mermaid flowchart across) is made smaller to fit, but not so small its words cannot be read.
 */
function Picture({ language, src, alt, width, paper, tools, onError }: { language: string; src: string; alt: string; width?: number; paper?: boolean; tools: ReactNode; onError?(): void }) {
	const [natural, setNatural] = useState(width ?? 0);
	return (
		<figure className="ai-drawing" data-language={language} data-paper={paper ? '' : undefined}>
			<div className="ai-drawing-scroll">
				<img
					className="ai-drawing-picture"
					src={src}
					alt={alt}
					width={width}
					decoding="async"
					draggable={false}
					style={natural > 0 ? { minWidth: `${Math.round(natural * LEAST_SCALE)}px` } : undefined}
					onLoad={(event) => setNatural(event.currentTarget.naturalWidth)}
					onError={onError}
				/>
			</div>
			<div className="ai-drawing-tools">{tools}</div>
		</figure>
	);
}

/**
 * An ```svg block as its picture. In the dark, one in dark ink on nothing gets a light sheet (a button turns it on
 * or off). Its first `<svg>` not read as a picture (none, a broken one): shown as code.
 */
export function SvgBlock({ code, incomplete = false }: { code: string; incomplete?: boolean }) {
	const dark = useDark();
	const [source, setSource] = useState(false);
	const [paper, setPaper] = useState<boolean | null>(null);
	// The words that failed: other words are tried again.
	const [failed, setFailed] = useState<string | null>(null);
	const picture = useMemo(() => (incomplete || failed === code ? null : pictureOf(code)), [code, incomplete, failed]);
	if (incomplete) return <Pending language="svg" code={code} words={t('正在画 SVG…')} />;
	if (!picture) return <SourceCard language="svg" code={code} />;
	const toPicture = <Tool label={t('看图')} onClick={() => setSource(false)} worded><ImageIcon aria-hidden /></Tool>;
	if (source) return <SourceCard language="svg" code={code} tools={toPicture} />;
	const papered = dark && (paper ?? picture.needsPaper);
	return (
		<Picture
			language="svg"
			src={papered ? picture.paperUrl : picture.url}
			alt={picture.title ?? t('SVG 图')}
			paper={papered}
			onError={() => setFailed(code)}
			tools={
				<>
					{dark && (
						<Tool label={t('浅色底')} pressed={papered} onClick={() => setPaper(!papered)}>
							<Sun aria-hidden />
						</Tool>
					)}
					<Tool label={t('看源码')} onClick={() => setSource(true)}>
						<CodeXml aria-hidden />
					</Tool>
					<CopyButton code={code} />
				</>
			}
		/>
	);
}

/**
 * A ```mermaid block as its diagram, in the RetainNote's colours where it is (drawn again in the other theme's), once
 * near the screen; one Mermaid cannot read: the reason, and its source. Mermaid is loaded only then (mermaid-render.ts).
 */
export function MermaidBlock({ code, incomplete = false }: { code: string; incomplete?: boolean }) {
	const dark = useDark();
	const holder = useRef<HTMLDivElement>(null);
	const [source, setSource] = useState(false);
	const [drawn, setDrawn] = useState<{ key: string; result: MermaidRenderResult } | null>(null);
	// The colours where it is: read once it is in the page (the side panel's ground is not a floating one's).
	const [themeKey, setThemeKey] = useState<string | null>(null);
	const [variables, setVariables] = useState<Record<string, string> | null>(null);
	useEffect(() => {
		if (incomplete) return;
		const found = mermaidVariables(readTokens(holder.current));
		setVariables(found);
		setThemeKey(mermaidThemeKey(found));
	}, [incomplete, dark]);
	const cached = !incomplete && themeKey ? getCachedMermaidPicture(code, themeKey) : undefined;
	const result: MermaidRenderResult | null = cached ?? (drawn && themeKey && drawn.key === mermaidCacheKey(code, themeKey) ? drawn.result : null);
	const near = useNearView(holder, !incomplete && !result);
	useEffect(() => {
		if (incomplete || result || !near || !themeKey || !variables) return;
		let current = true;
		const key = mermaidCacheKey(code, themeKey);
		const handle = requestMermaidPicture({ code, themeKey, variables });
		void handle.promise.then((settled) => current && setDrawn({ key, result: settled }));
		return () => {
			current = false;
			handle.cancel();
		};
	}, [incomplete, result, near, themeKey, variables, code]);

	if (incomplete || !result) return <Pending language="mermaid" code={code} words={incomplete ? t('正在写图…') : t('正在画图…')} holder={holder} />;
	if ('error' in result) {
		return (
			<div ref={holder}>
				<SourceCard
					language="mermaid"
					code={code}
					note={
						<p className="ai-drawing-error" role="status">
							{t('这张图画不出来：{reason}', { reason: result.error.split('\n')[0] || t('读不懂') })}
						</p>
					}
				/>
			</div>
		);
	}
	if (source) {
		return (
			<div ref={holder}>
				<SourceCard language="mermaid" code={code} tools={<Tool label={t('看图')} onClick={() => setSource(false)} worded><ImageIcon aria-hidden /></Tool>} />
			</div>
		);
	}
	return (
		<div ref={holder}>
			<Picture
				language="mermaid"
				src={result.url}
				alt={t('Mermaid 图')}
				width={result.width}
				tools={
					<>
						<Tool label={t('看源码')} onClick={() => setSource(true)}>
							<CodeXml aria-hidden />
						</Tool>
						<CopyButton code={code} />
					</>
				}
			/>
		</div>
	);
}
