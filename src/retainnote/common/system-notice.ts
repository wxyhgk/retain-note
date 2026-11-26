/**
 * Says something in the Mac's Notification Center, in RetainNote.app: its page (a WKWebView) has no web notifications, so
 * it asks the app, going to `retainnote-action://notify?…` in a frame of its own (the app does that itself, the frame goes
 * nowhere; tools/retainnote-app/src/notice.rs). The app says it only while none of its windows is the one in front. In a
 * browser, nothing: there the page's own tab title and message say it.
 */
export function systemNotice(title: string, body = ''): void {
	if (!('__TAURI_INTERNALS__' in window)) return;
	const frame = document.createElement('iframe');
	frame.hidden = true;
	frame.dataset.notice = '';
	frame.src = `retainnote-action://notify?${new URLSearchParams({ title, body })}`;
	document.body.append(frame);
	setTimeout(() => frame.remove(), 2000);
}
