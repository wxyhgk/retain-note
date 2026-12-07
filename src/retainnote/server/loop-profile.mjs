import { Session } from 'node:inspector';
import { relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

/**
 * This process's JavaScript sampled (V8's CPU profiler, every 10 ms), for a stall to be put down to the functions
 * it was spent in (loop-delay.mjs, with RETAINNOTE_LOOP_PROFILE=1): what a request's address does not say (work begun by
 * a timer, a child process's output, a module being loaded).
 *
 * Costs a little all along (a few percent), hence asked for, not always on.
 */

/** Sampled this often: every millisecond would keep the loop near half busy; a stall (≥ 100 ms) still has ten samples. */
const INTERVAL_US = 10_000;

/** `root`: the code's folder; its own frames are said by their path in it. */
export function cpuSampler({ root }) {
	const session = new Session();
	session.connect();
	const post = (method, params) => {
		let answer = null;
		let failure = null;
		// An in-process session answers at once.
		session.post(method, params, (error, result) => {
			failure = error;
			answer = result;
		});
		if (failure) throw failure;
		return answer;
	};
	post('Profiler.enable');
	post('Profiler.setSamplingInterval', { interval: INTERVAL_US });
	post('Profiler.start');
	const rootUrl = `file://${root.endsWith('/') ? root : `${root}/`}`;

	const say = (frame) => {
		const { functionName, url, lineNumber } = frame;
		const name = functionName || '(anonymous)';
		if (!url) return name;
		let where = url;
		if (url.startsWith('file://')) {
			try {
				where = relative(root, fileURLToPath(url));
			} catch {
				// As it is.
			}
		}
		return `${name} (${where}:${lineNumber + 1})`;
	};
	const ours = (url) => url.startsWith(rootUrl) && !url.includes('/node_modules/');
	const packageOf = (url) => /\/node_modules\/((?:@[^/]+\/)?[^/]+)\//u.exec(url)?.[1] ?? null;

	return {
		/**
		 * The samples so far, and sampling begun again: for each range (`[from, to]`, performance.now()'s milliseconds), the
		 * functions it was spent in: `own` (the deepest of RetainNote's own frames: what of ours asked for it), `self` (the
		 * frame itself), `packages` (the deepest package's), each with its milliseconds, the most first.
		 */
		take(ranges) {
			let profile = null;
			try {
				profile = post('Profiler.stop')?.profile ?? null;
			} catch {
				profile = null;
			}
			const stoppedAt = performance.now();
			try {
				post('Profiler.start');
			} catch {
				// Sampling over.
			}
			if (!profile || !ranges.length) return ranges.map(() => null);
			const parent = new Map();
			const byId = new Map();
			for (const node of profile.nodes) {
				byId.set(node.id, node);
				for (const child of node.children ?? []) parent.set(child, node.id);
			}
			// Each node's own frame, self and package, worked out once.
			const known = new Map();
			const describe = (id) => {
				if (known.has(id)) return known.get(id);
				const node = byId.get(id);
				let own = null;
				let packageName = null;
				for (let at = id; at !== undefined && (!own || !packageName); at = parent.get(at)) {
					const url = byId.get(at)?.callFrame.url ?? '';
					if (!own && ours(url)) own = say(byId.get(at).callFrame);
					if (!packageName && url) packageName = packageOf(url);
				}
				const found = { self: say(node.callFrame), own: own ?? '(none of RetainNote’s own)', packageName };
				known.set(id, found);
				return found;
			};
			// Sample times on performance.now()'s clock: the profile's end is when it was stopped.
			const offset = stoppedAt * 1000 - profile.endTime;
			const counts = ranges.map(() => ({ own: new Map(), self: new Map(), packages: new Map() }));
			let time = profile.startTime;
			for (let index = 0; index < profile.samples.length; index += 1) {
				time += profile.timeDeltas[index] ?? 0;
				const at = (time + offset) / 1000;
				const which = ranges.findIndex(([from, to]) => at >= from && at <= to);
				if (which < 0) continue;
				// A sample stands for the time till the next (the system may sample less often than asked).
				const lasted = profile.timeDeltas[index + 1] ?? INTERVAL_US;
				const { self, own, packageName } = describe(profile.samples[index]);
				const count = counts[which];
				count.own.set(own, (count.own.get(own) ?? 0) + lasted);
				count.self.set(self, (count.self.get(self) ?? 0) + lasted);
				if (packageName) count.packages.set(packageName, (count.packages.get(packageName) ?? 0) + lasted);
			}
			const top = (map, many) => [...map].sort((a, b) => b[1] - a[1]).slice(0, many).map(([what, us]) => ({ what, ms: Math.round(us / 1000) }));
			return counts.map((count) => ({ own: top(count.own, 5), self: top(count.self, 5), packages: top(count.packages, 3) }));
		},
		stop() {
			try {
				post('Profiler.stop');
				post('Profiler.disable');
			} catch {
				// Gone already.
			}
			session.disconnect();
		},
	};
}
