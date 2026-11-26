/** Where the RetainNote serves a file of the article: `img/a.png` → `/api/retainnote/articles/<slug>/files/img/a.png`. */
export function retainnoteFileUrl(slug, path) {
	return `/api/retainnote/articles/${encodeURIComponent(slug)}/files/${path.split('/').map(encodeURIComponent).join('/')}`;
}
