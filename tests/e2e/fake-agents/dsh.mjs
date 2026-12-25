// Run through the test server's Node executable on every platform.
if (process.argv[2] === 'web') {
	process.argv.splice(2, 1);
	await import('./fake-dsh-web.mjs');
} else {
	await import('./fake-acp.mjs');
}
