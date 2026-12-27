import { Mods, modsRoot } from '../mods/mods.mjs';
import { createModsCapability } from '../mods/mods-capability.mjs';
import { modsRoutes } from '../routes/mods.mjs';

export const modsModule = {
	name: 'mods',
	handoff: { version: 1, forward: ['mods'], methods: {} },
	requires: ['projectRoot', 'capabilities', 'warn'],
	provides: ['mods'],
	install: installMods,
	routes: [
		{ register: modsRoutes, requires: ['mods', 'capabilities', 'aiSide'] },
	],
};

function installMods({ projectRoot, capabilities, warn }, life) {
	// 改装: changes to the RetainNote itself (by an AI of its panel, or by hand), kept beside its code, out of git
	// (RETAINNOTE_MODS_DIR elsewhere: the browser tests' are their own root's); each change a version, undoable.
	const { mods } = life.resource('files', (owner, previous) => {
		const mods = new Mods({ root: modsRoot(projectRoot), warn });
		mods.adopt(previous?.mods);
		const unfollowMods = mods.follow();
		owner.onClose(() => unfollowMods.then(stop => stop()));
		return { mods };
	});
	const slot = life.keep('registration', () => ({ version: 0 }), slot => slot.remove?.());
	const definition = createModsCapability({ mods });
	if (definition.id !== 'mods') throw new Error('Unexpected mods capability');
	life.onReplace(() => {
		const version = Math.max(slot.version + 1, definition.version);
		slot.remove = capabilities.register({ ...definition, version });
		slot.version = version;
	});
	return { mods };
}
