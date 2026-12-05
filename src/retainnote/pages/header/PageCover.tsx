// From Ramet: packages/web/src/PageCover.tsx (AGPL-3.0; see THIRD_PARTY_NOTICES.md): the gallery, the link, and moving
// the picture up and down (调整位置 → 保存位置). Rewritten for the RetainNote: the cover is a file of the page (`heroImage:`),
// where it shows from `heroImagePosition:`.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { HeaderActions } from './header-state';
import { coverPresets, type CoverPreset } from './covers';
import { draggedY, isWebAddress, presetFileName } from './cover-position';

/**
 * The cover across the top of the page, shown from `y` (0 its top, 100 its bottom). On it, as the pointer is over it:
 * 更换封面, 调整位置, 移除. 调整位置: the picture is dragged up and down, 保存位置 keeps where it is (取消, Escape: as it was).
 */
export function PageCover({ cover, y, shownAt, actions, changeButton, onChange }: { cover: string; y: number; shownAt: number; actions: HeaderActions; changeButton: RefObject<HTMLButtonElement | null>; onChange(): void }) {
	// Not null: being moved (where it shows from now).
	const [moving, setMoving] = useState<number | null>(null);
	const image = useRef<HTMLImageElement>(null);
	const drag = useRef<{ from: number; start: number } | null>(null);
	// Another page, another cover: not moving it any more.
	useEffect(() => setMoving(null), [shownAt, cover]);
	useEffect(() => {
		if (moving === null) return;
		const cancel = (event: KeyboardEvent) => {
			if (event.key === 'Escape') setMoving(null);
		};
		document.addEventListener('keydown', cancel);
		return () => document.removeEventListener('keydown', cancel);
	}, [moving === null]);

	const shown = moving ?? y;
	function onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
		if (moving === null || event.button !== 0) return;
		if ((event.target as Element).closest('button')) return;
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		drag.current = { from: event.clientY, start: moving };
	}
	function onPointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
		const started = drag.current;
		const picture = image.current;
		if (!started || !picture) return;
		const next = draggedY(started.start, event.clientY - started.from, { width: picture.naturalWidth, height: picture.naturalHeight }, { width: picture.clientWidth, height: picture.clientHeight });
		setMoving(next);
	}
	function onPointerUp(): void {
		drag.current = null;
	}

	return (
		<div
			id="page-cover"
			className={`page-cover${moving === null ? '' : ' is-moving'}`}
			hidden={!cover}
			data-cover-y={Math.round(shown * 10) / 10}
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerUp}
			onPointerCancel={onPointerUp}
		>
			<img ref={image} alt="" draggable={false} src={cover ? actions.host.fileUrl(cover) : undefined} style={{ objectPosition: `center ${shown}%` }} />
			{moving !== null && <div className="page-cover-hint">{t('上下拖动图片，选要显示的部分')}</div>}
			<div className="page-cover-actions">
				{moving === null ? (
					<>
						<button ref={changeButton} id="change-cover" type="button" onClick={onChange}>
							{t('更换封面')}
						</button>
						<button id="move-cover" type="button" onClick={() => setMoving(y)}>
							{t('调整位置')}
						</button>
						<button id="remove-cover" type="button" onClick={() => actions.edit({ cover: '', coverY: 50 })}>
							{t('移除')}
						</button>
					</>
				) : (
					<>
						<button
							id="save-cover-position"
							type="button"
							onClick={() => {
								actions.edit({ coverY: Math.round(moving * 10) / 10 });
								setMoving(null);
							}}
						>
							{t('保存位置')}
						</button>
						<button id="cancel-cover-position" type="button" onClick={() => setMoving(null)}>
							{t('取消')}
						</button>
					</>
				)}
			</div>
		</div>
	);
}

type Tab = 'gallery' | 'page' | 'link';

/**
 * Where a cover is picked from: 图库 (the covers that come with the RetainNote, copied into the page's img/ when picked),
 * 本页图片 (one uploaded, or one already in img/), 链接 (a picture on the web, downloaded into img/). The cover is always
 * a file of the page: it is there without the network, and the blog (Astro's `image()`) takes no other.
 */
export function CoverPicker({ actions, onPick }: { actions: HeaderActions; onPick(cover: string): void }) {
	const [tab, setTab] = useState<Tab>('gallery');
	const [pictures, setPictures] = useState<string[] | null>(null);
	const [failed, setFailed] = useState(false);
	const [busy, setBusy] = useState<string | null>(null);
	const [error, setError] = useState('');
	const [link, setLink] = useState('');
	const file = useRef<HTMLInputElement>(null);
	useEffect(() => {
		actions.host.pictures().then(setPictures, () => setFailed(true));
	}, []);

	/** `make` gives the cover's path (a file put into the page); while it works, `what` is said. */
	async function take(what: string, make: () => Promise<string>): Promise<void> {
		setBusy(what);
		setError('');
		try {
			onPick(await make());
		} catch (failure) {
			setBusy(null);
			setError(failure instanceof Error && failure.message ? failure.message : t('没能设成封面'));
		}
	}

	/** A cover of the gallery: the copy in img/ when the page has it already, else copied in. */
	function pickPreset(preset: CoverPreset): void {
		const name = presetFileName(preset.name);
		void take(t('正在放进页面…'), async () => {
			const kept = (pictures ?? (await actions.host.pictures().catch(() => []))).find((picture) => picture === `./img/${name}`);
			if (kept) return kept;
			const response = await fetch(preset.src);
			if (!response.ok) throw new Error(t('读不到这张封面'));
			return actions.host.upload(new File([await response.blob()], name, { type: 'image/webp' }));
		});
	}

	function submitLink(): void {
		const address = link.trim();
		if (!isWebAddress(address)) {
			setError(t('要一个 http(s) 开头的图片链接'));
			return;
		}
		void take(t('正在下载…'), () => actions.host.webPicture(address));
	}

	const tabs: Array<[Tab, string]> = [
		['gallery', t('图库')],
		['page', t('本页图片')],
		['link', t('链接')],
	];
	return (
		<>
			<div className="cover-picker-tabs" role="tablist" aria-label={t('封面从哪里来')}>
				{tabs.map(([key, label]) => (
					<button
						key={key}
						type="button"
						role="tab"
						aria-selected={tab === key}
						onClick={() => {
							setTab(key);
							setError('');
						}}
					>
						{label}
					</button>
				))}
			</div>
			{tab === 'gallery' && (
				<div className="cover-picker-grid cover-picker-gallery">
					{coverPresets().map((preset) => (
						<button key={preset.name} type="button" title={preset.title} aria-label={t('图库封面 {title}', { title: preset.title })} disabled={Boolean(busy)} onClick={() => pickPreset(preset)}>
							<img src={preset.thumb} alt="" loading="lazy" decoding="async" />
						</button>
					))}
				</div>
			)}
			{tab === 'page' && (
				<>
					<button type="button" className="cover-picker-upload" disabled={Boolean(busy)} onClick={() => file.current?.click()}>
						{t('上传图片…')}
					</button>
					<input
						ref={file}
						type="file"
						accept="image/*"
						hidden
						onChange={(event) => {
							const picked = event.target.files?.[0];
							event.target.value = '';
							if (picked) void take(t('正在上传…'), () => actions.host.upload(picked));
						}}
					/>
					<p className="cover-picker-note">{failed ? t('读不到页面的图片') : pictures && !pictures.length ? t('页面的 img/ 里还没有图片。') : t('或者用页面 img/ 里的图片：')}</p>
					<div className="cover-picker-grid">
						{pictures?.map((picture) => (
							<button key={picture} type="button" title={picture} aria-label={t('封面 {picture}', { picture })} disabled={Boolean(busy)} onClick={() => onPick(picture)}>
								<img src={actions.host.fileUrl(picture)} alt="" />
							</button>
						))}
					</div>
				</>
			)}
			{tab === 'link' && (
				<>
					<div className="cover-picker-link">
						<input
							type="url"
							autoFocus
							spellCheck={false}
							placeholder={t('粘贴图片链接 https://…')}
							aria-label={t('图片链接')}
							value={link}
							disabled={Boolean(busy)}
							onChange={(event) => setLink(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
									event.preventDefault();
									submitLink();
								}
							}}
						/>
						<button type="button" disabled={Boolean(busy) || !link.trim()} onClick={submitLink}>
							{t('使用')}
						</button>
					</div>
					<p className="cover-picker-note">{t('图片会下载到页面的 img/ 里，没有网也能看到，博客也用得上。')}</p>
				</>
			)}
			{(busy || error) && (
				<p className={`cover-picker-status${error ? ' is-error' : ''}`} role={error ? 'alert' : 'status'}>
					{error || busy}
				</p>
			)}
		</>
	);
}
