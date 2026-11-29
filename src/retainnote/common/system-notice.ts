/**
 * Says something in the desktop Notification Center: the app page has no web notifications, so
 * it asks the app, going to `retainnote-action://notify?…` in a frame of its own (the app does that itself, the frame goes
 * nowhere; tools/retainnote-app/src/notice.rs). The app says it only while none of its windows is the one in front. In a
 * browser, nothing: there the page's own tab title and message say it.
 */
import { notifyDesktop } from './desktop-bridge';

export function systemNotice(title: string, body = ''): void {
	notifyDesktop(title, body);
}
