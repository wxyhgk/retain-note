function checkProgram(name, program) {
	if (program?.name !== name || !program.label || typeof program.command !== 'function'
		|| typeof program.output !== 'string' || !Array.isArray(program.live) || !Array.isArray(program.scratch)) {
		throw new TypeError('Invalid computation program');
	}
	const probe = program.command('input.xyz', program.starter ?? '', 1);
	if (!Array.isArray(probe) || probe[0] !== name || !probe.every((value) => typeof value === 'string')) {
		throw new TypeError('Invalid computation command');
	}
}

export async function applyRelease({ aiProcess, publish, programs, load }, id, version, code) {
	if (!Number.isSafeInteger(version) || version < 0 || (version === 0 ? code !== null : typeof code !== 'string' || !code.trim())) {
		throw new TypeError('Invalid module release');
	}
	if (id === 'agent-host') {
		if (!aiProcess) throw new Error('Agent update requires a dedicated AI process');
		await aiProcess.replace(version, code);
		return;
	}
	if (id === 'server-runtime' || id === 'server-plugin') {
		// A plugin may hold resources at module scope. On rollback the old
		// instance can still be draining, so it must not share that state.
		await publish(id, code === null ? null : await load(code, id === 'server-plugin'));
		return;
	}
	if (id !== 'compute-xtb' && id !== 'compute-crest') throw new Error('Unknown backend module');
	const name = id.slice('compute-'.length);
	if (code === null) programs.delete(name);
	else {
		const program = (await load(code))[name];
		checkProgram(name, program);
		programs.set(name, program);
	}
}
