// From Ramet: packages/web/src/covers.ts (AGPL-3.0, the author agreed to its code being taken in; see THIRD_PARTY_NOTICES.md).
import { t } from '@blog/i18n/index.mjs';

/**
 * The covers that come with the RetainNote (图库): photos given to the public domain (CC0, covers/NOTICE.txt says whose),
 * served as files of the page's code (no network needed). `<name>.webp` is the cover (1920 wide), `<name>.thumb.webp` the
 * picker's small one. A cover picked is copied into the page's img/ (`cover-<name>.webp`): the page keeps it, the blog
 * finds it there, and taking one out of this list leaves the pages using it as they are.
 */
export type CoverPreset = { name: string; title: string; src: string; thumb: string };

const files = import.meta.glob<string>('./covers/*.webp', { eager: true, query: '?url', import: 'default' });

function file(name: string): string {
	return files[`./covers/${name}`] ?? '';
}

/** The covers in the order shown, each with its name as the picker says it. */
export function coverPresets(): CoverPreset[] {
	const titles: Array<[string, string]> = [
		['mountain-reflection', t('山影倒映')],
		['lake-silvaplana', t('席尔瓦普拉纳湖')],
		['dolomites', t('多洛米蒂')],
		['seiser-alm', t('阿尔卑斯草甸')],
		['diablo-lake', t('暗黑湖')],
		['autumn-lake', t('秋日湖畔')],
		['waterfall-valley', t('瀑布山谷')],
		['jokulsarlon', t('冰河湖')],
		['coastline', t('海岸线')],
		['sea-sunset', t('海上日落')],
		['lake-dusk', t('湖畔黄昏')],
		['misty-countryside', t('雾中田野')],
	];
	return titles.map(([name, title]) => ({ name, title, src: file(`${name}.webp`), thumb: file(`${name}.thumb.webp`) })).filter((preset) => preset.src && preset.thumb);
}
