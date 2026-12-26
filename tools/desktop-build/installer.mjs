/** Native installers consume only the complete, already staged app on each platform. */
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const platforms = { win32: 'win', darwin: 'mac', linux: 'linux' };

export function packageVersion(tag) {
	if (!tag || tag === 'main') return '0.1.0.0';
	if (!/^v?\d{1,4}(?:\.\d{1,5}){2,3}$/u.test(tag)) throw new Error('Expected a release version like v2026.12.26.2');
	const parts = tag.replace(/^v/u, '').split('.').map(Number);
	if (parts.some(n => n > 65535)) throw new Error('Version component outside 0..65535');
	if (parts.length === 3) parts.push(0);
	return parts.join('.');
}

function run(command, args, cwd) {
	const result = spawnSync(command, args, { cwd, windowsHide: true, stdio: 'inherit' });
	if (result.error) throw result.error;
	if (result.status !== 0) throw new Error(command + ' exited ' + result.status);
}

// Uninstall by inventory. Keep files created by the user or by the running server.
// Windows installers cannot assume permission to create symbolic links. Expand
// internal workspace links and never follow a link outside this build.
export function windowsInventory(root) {
	const base = realpathSync(root);
	const install = [], remove = [];
	const quote = value => {
		if (/["\r\n]/u.test(value) || value.includes('$' + '{') || value.includes('$(')) throw new Error('Invalid NSIS path');
		return value.replaceAll('$', () => '$$').split(sep).join('\\');
	};
	function visit(dir, ancestors) {
		const real = realpathSync(dir);
		if (ancestors.includes(real)) throw new Error('Recursive directory link: ' + dir);
		const suffix = dir === base ? '' : '\\' + quote(relative(base, dir));
		install.push('SetOutPath "$INSTDIR' + suffix + '"');
		remove.push('RMDir "$INSTDIR' + suffix + '"');
		const subdirs = [];
		for (const item of readdirSync(dir, { withFileTypes: true })) {
			const path = join(dir, item.name);
			// The fake agent home contains very long session names. NSIS can
			// exceed MAX_PATH at build or install time, including via @blog.
			if (item.name === 'test' && relative(base, real) === join('resources', 'retainnote', 'packages', 'agents')) continue;
			if (['.retainnote-cache', '.retainnote-local.json', '.retainnote-settings.json'].includes(item.name)) {
				throw new Error('Refusing to package runtime data: ' + relative(base, path));
			}
			let entry = item;
			if (item.isSymbolicLink()) {
				const link = relative(base, realpathSync(path));
				if (isAbsolute(link) || link === '..' || link.startsWith('..' + sep)) throw new Error('External link: ' + path);
				entry = statSync(path);
			}
			if (entry.isDirectory()) subdirs.push(path);
			else if (entry.isFile()) {
				const local = quote(relative(base, path));
				// The source is a compiler path. Only the runtime destination
				// interprets NSIS variables (e.g. Milkdown's $command.ts).
				const source = relative(base, path).split(sep).join('\\');
				install.push('File "/oname=' + quote(item.name) + '" "' + source + '"');
				remove.push('Delete "$INSTDIR\\' + local + '"');
			} else throw new Error('Unexpected file type: ' + path);
		}
		for (const child of subdirs) visit(child, [...ancestors, real]);
	}
	visit(base, []);
	return { install: install.join('\n'), remove: remove.reverse().join('\n') };
}

export function compileWindowsUpgrade(scratch) {
	const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
	const exe = join(scratch, 'WindowsUpgrade.exe');
	run(compiler, ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/reference:System.Runtime.Serialization.dll',
		'/out:' + exe, join(here, 'WindowsUpgrade.cs')], scratch);
	return exe;
}

function windows(app, out, version, scratch) {
	const output = join(out, 'RetainNote-Setup.exe');
	compileWindowsUpgrade(scratch);
	const inventory = windowsInventory(app);
	for (const [name, content] of Object.entries(inventory)) {
		writeFileSync(join(scratch, name + '.nsh'), '\ufeff' + content + '\n');
	}
	run(process.env.MAKENSIS || 'makensis.exe', [
		'/V2', '/NOCD', '/INPUTCHARSET', 'UTF8', '/DVERSION=' + version, '/DOUTPUT=' + output, '/DSCRIPTS=' + scratch,
		'/DICON=' + join(app, 'resources', 'retainnote', 'public', 'favicon.ico'), join(here, 'windows.nsi'),
	], app);
	return output;
}

function mac(app, out, version, scratch) {
	const output = join(out, 'RetainNote-mac.pkg');
	// Preserve the ad-hoc signed bundle and its framework symlinks as a unit.
	const root = join(scratch, 'payload');
	mkdirSync(root);
	run('ditto', [app, join(root, 'RetainNote.app')]);
	const plist = join(scratch, 'components.plist');
	writeFileSync(plist, '<plist version="1.0"><array><dict>' +
		'<key>RootRelativeBundlePath</key><string>RetainNote.app</string>' +
		'<key>BundleIsRelocatable</key><false/><key>BundleIsVersionChecked</key><false/>' +
		'<key>BundleOverwriteAction</key><string>upgrade</string>' +
		'</dict></array></plist>');
	run('plutil', ['-lint', plist]);
	run('pkgbuild', ['--root', root, '--component-plist', plist, '--install-location', '/Applications',
		'--identifier', 'blog.retainnote.app.pkg', '--version', version, '--ownership', 'recommended', output]);
	return output;
}

function linux(app, out, version, scratch) {
	const arch = { x64: 'amd64', arm64: 'arm64' }[process.arch];
	if (!arch) throw new Error('Unsupported Linux architecture: ' + process.arch);
	const output = join(out, 'RetainNote-linux-' + arch + '.deb');
	const payload = join(scratch, 'opt', 'retainnote');
	mkdirSync(join(scratch, 'DEBIAN'));
	cpSync(app, payload, { recursive: true, verbatimSymlinks: true });
	const sandbox = join(payload, 'chrome-sandbox');
	if (existsSync(sandbox)) chmodSync(sandbox, 0o4755);
	chmodSync(join(payload, 'RetainNote'), 0o755);
	const desktop = join(scratch, 'usr/share/applications');
	const icons = join(scratch, 'usr/share/icons/hicolor/512x512/apps');
	mkdirSync(desktop, { recursive: true });
	mkdirSync(icons, { recursive: true });
	copyFileSync(join(payload, 'resources/retainnote/public/retainnote-512.png'), join(icons, 'retainnote.png'));
	writeFileSync(join(desktop, 'retainnote.desktop'), [
		'[Desktop Entry]', 'Type=Application', 'Name=RetainNote', 'Exec=/opt/retainnote/RetainNote',
		'Icon=retainnote', 'Terminal=false', 'Categories=Office;TextEditor;', 'StartupWMClass=RetainNote', '',
	].join('\n'));
	writeFileSync(join(scratch, 'DEBIAN/control'), [
		'Package: retainnote', 'Version: ' + version, 'Architecture: ' + arch,
		'Section: editors', 'Priority: optional', 'Maintainer: RetainNote contributors <noreply@github.com>',
		'Depends: libgtk-3-0 | libgtk-3-0t64, libnotify4, libnss3, libxss1, libxtst6, libatspi2.0-0 | libatspi2.0-0t64, libdrm2, libgbm1, libasound2 | libasound2t64, libxkbcommon0, libx11-xcb1, libsecret-1-0, xdg-utils',
		'Description: RetainNote desktop Markdown editor', '',
	].join('\n'));
	// mkdtemp creates the package root with permissions 0700.
	chmodSync(scratch, 0o755);
	run('dpkg-deb', ['--root-owner-group', '-Zxz', '-z3', '--build', scratch, output]);
	return output;
}

export function buildInstaller({ target, out, version }) {
	if (!target || platforms[process.platform] !== target) throw new Error('Build an installer on its target platform');
	const folder = resolve(out);
	const app = join(folder, target === 'mac' ? 'RetainNote.app' : 'RetainNote');
	const resources = join(app, target === 'mac' ? 'Contents/Resources' : 'resources');
	const stage = join(resources, 'retainnote');
	for (const required of [join(resources, target === 'win' ? 'node.exe' : 'node'), join(stage, 'server.mjs'),
		join(stage, 'agent-host.mjs'), join(stage, 'client'), join(resources, 'app.asar')]) {
		if (!existsSync(required)) throw new Error('Incomplete desktop build: ' + required);
	}
	for (const local of ['.retainnote-cache', '.retainnote-local.json', '.retainnote-settings.json']) {
		if (existsSync(join(stage, local))) throw new Error('Installers require a fresh build without user data');
	}
	const scratch = mkdtempSync(join(tmpdir(), 'retainnote-installer-'));
	try {
		const file = { mac, win: windows, linux }[target](app, folder, packageVersion(version), scratch);
		if (!statSync(file).size) throw new Error('Empty installer');
		console.log('[installer]', file);
		return file;
	} finally {
		rmSync(scratch, { recursive: true, force: true, maxRetries: 4 });
	}
}
