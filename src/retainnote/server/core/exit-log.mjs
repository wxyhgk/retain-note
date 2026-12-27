/**
 * Why the server ends, said where its output goes (.retainnote-cache/server.log, for RetainNote.app): who called `process.exit` (its
 * stack), the app gone (its stdin closed), an error nothing caught, its exit code. Said only: nothing is changed.
 */
let toldWhyItEnds = false;
export function sayWhyItEnds() {
	if (toldWhyItEnds) return;
	toldWhyItEnds = true;
	const say = (what) => process.stderr.write(`[retainnote] ${new Date().toISOString()} 服务器要退出：${what}\n`); // i18n-ignore: developer log
	const exit = process.exit.bind(process);
	process.exit = (code) => {
		say(`process.exit(${code ?? ''})，调用它的是：\n${new Error('exit').stack?.split('\n').slice(2, 12).join('\n')}`); // i18n-ignore: developer log
		return exit(code);
	};
	// Listened to only where listening changes nothing: a listener for a signal, or for a rejection, would change how
	// the process ends (Node's own way, and tasks.mjs's, which looks at how many listen).
	process.stdin.prependListener?.('end', () => say('stdin 关了（RetainNote.app 退出了？）')); // i18n-ignore: developer log
	process.on('uncaughtExceptionMonitor', (error) => say(`没接住的错误：${error?.stack ?? error}`)); // i18n-ignore: developer log
	process.once('exit', (code) => say(`退出码 ${code}`)); // i18n-ignore: developer log
}
