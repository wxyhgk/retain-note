import { PUBLISHED_FOLDERS } from '@blog/markdown/articles/rules.mjs';
import { fileKind } from '@blog/markdown/files/file-kinds.mjs';
import { officeKind } from '@blog/office/kinds.mjs';

/**
 * Which files a page has attached, by name alone: said in an AI's context (routes/conversations.mjs), whose process
 * need not load what reads them (page-files.mjs).
 */

export const kindOf = (path) => (officeKind(path) === 'sheet' ? 'table' : fileKind(path));

/** What a page has attached, in a few words for the AI's context: pictures only counted, they are seen in its text. */
export function filesSaid(paths, most = 5) {
	const pictures = paths.filter((path) => kindOf(path) === 'image').length;
	const others = paths.filter((path) => kindOf(path) !== 'image');
	const said = [];
	if (others.length) said.push(others.slice(0, most).join('、'));
	if (others.length > most) said.push(`共 ${paths.length} 个，用 list_files 看`); // i18n-ignore: for the AI
	else if (pictures) said.push(`${pictures} 张图片`); // i18n-ignore: for the AI
	return said.join('；');
}

/** The paths of a page's attached files (`FileRepository.list`), the ones that are not pictures first. */
export async function attachedPaths(files, slug) {
	const listed = await files.list(slug);
	const paths = PUBLISHED_FOLDERS.flatMap((folder) => listed[folder].filter((path) => !path.split('/').some((name) => name.startsWith('.'))).map((path) => `${folder}/${path}`));
	const picture = (path) => Number(kindOf(path) === 'image');
	return paths.sort((left, right) => picture(left) - picture(right) || left.localeCompare(right, 'zh-CN', { numeric: true }));
}
