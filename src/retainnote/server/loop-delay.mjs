import { appendFileSync, existsSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { monitorEventLoopDelay, PerformanceObserver, performance } from 'node:perf_hooks';

/**
 * How long this process's event loop is held up (docs/plans/agent-process.md, 第 3 期): measured before anything is moved
 * into worker threads, so that it is moved only where it is shown to be needed.
 *
 * - Each minute: the delay's p50/p99/max, how busy the loop was, the time in GC; one line in `file` (JSON lines).
 * - Each stall (the loop held up `stallAt` ms or more): when, how long, what was going on (the requests then, or just
 *   ended: `track`), GC in it, and what `context()` says (conversations answering, tasks running); a line too.
 *
 * The last hour is kept for `describe()` (the runtime status: capabilities/runtime-status.mjs). Read the files with
 * `npm run retainnote:loop-delay`.
 */

/** A minute's measures. */
const WINDOW = 60_000;
/** Kept for describe(): an hour of minutes, the last stalls. */
const WINDOWS_KEPT = 60;
const STALLS_KEPT = 50;
/** Looked at this often: a tick much later than this is a stall. */
const TICK = 50;
/** A file grown past this starts again (the old one kept beside it, `.1`). */
const FILE_MAX = 2 * 1024 * 1024;
/** What began this long before a stall is put down to it; what began earlier and still goes on is a stream left open. */
const RECENT = 10_000;
/** A late tick is a stall if the loop ran code this share of the time. */
const BUSY_STALL = 0.5;

/** The delay histogram's timer: what it records is the time between its ticks, this much more than the delay. */
const RESOLUTION = 10;
const delay = (ns) => Math.max(0, Math.round((ns / 1e6 - RESOLUTION) * 100) / 100);

/** A request's address, said without its pages' and conversations' names: `GET /api/retainnote/conversations/*\/prompt`. */
export function addressLabel(method, url) {
	const pathname = (url ?? '/').split('?', 1)[0];
	const parts = pathname.split('/').filter(Boolean).slice(0, 6).map((part) => (/^[A-Za-z][A-Za-z.-]{0,30}$/u.test(part) ? part : '*'));
	return `${method ?? 'GET'} /${parts.join('/')}`;
}

/**
 * @param {{
 *   name: string,
 *   file?: string | null,
 *   context?: () => Record<string, unknown>,
 *   stallAt?: number,
 *   window?: number,
 *   now?: () => number,
 *   profile?: ReturnType<typeof import('./loop-profile.mjs').cpuSampler> | null,
 * }} options `profile`: the stalls put down to the functions they were spent in too (`where`), written once a minute.
 */
export function watchLoop({ name, file = null, context = () => ({}), stallAt = 100, window = WINDOW, now = Date.now, profile = null }) {
	const since = now();
	const histogram = monitorEventLoopDelay({ resolution: RESOLUTION });
	histogram.enable();
	let utilization = performance.eventLoopUtilization();
	/** What is going on now (`track`), and what ended since the last tick: what a stall is put down to. */
	const going = new Map();
	let ended = [];
	let gc = [];
	const windows = [];
	const stalls = [];
	let windowStalls = 0;
	/** Stalls waiting to be put down to their functions (`profile`), with when each was (performance.now()). */
	let pending = [];

	const write = (entry) => {
		if (!file) return;
		try {
			// Its folder is the server's cache, there as it runs: gone (a test's notes taken away), nothing is made again.
			if (!existsSync(dirname(file))) return;
			try {
				if (statSync(file).size > FILE_MAX) renameSync(file, `${file}.1`);
			} catch {
				// None yet.
			}
			appendFileSync(file, `${JSON.stringify(entry)}\n`);
		} catch {
			// Measuring must never break the server.
		}
	};

	const observer = new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) gc.push({ at: performance.timeOrigin + entry.startTime, ms: Math.round(entry.duration * 10) / 10 });
	});
	try {
		observer.observe({ entryTypes: ['gc'] });
	} catch {
		// Not offered here.
	}

	let last = performance.now();
	let lastUse = performance.eventLoopUtilization();
	/** Ticks late while the loop was idle (the system let the process wait: not its code), this minute. */
	let windowLate = 0;
	const ticking = setInterval(() => {
		const at = performance.now();
		const late = at - last - TICK;
		const previous = last;
		last = at;
		const use = performance.eventLoopUtilization();
		const busyShare = performance.eventLoopUtilization(use, lastUse).utilization;
		lastUse = use;
		// Late while running code: held up by it. Late while idle: the process was not let run (the system busy, or its timers
		// put off: a Mac does so to programs in the background); counted, not put down to anything.
		if (late >= stallAt && busyShare < BUSY_STALL) windowLate += 1;
		else if (late >= stallAt) {
			const end = performance.timeOrigin + at;
			const start = end - late - TICK;
			// What began a little before (not an event stream open for long: there in every stall), or ended in it.
			const recent = [...going.values()].filter((entry) => entry.started >= start - RECENT).map(({ label }) => label);
			const busy = [...new Set([...recent, ...ended])].slice(0, 12);
			const inGc = gc.filter((entry) => entry.at >= start - 5).reduce((sum, entry) => sum + entry.ms, 0);
			const stall = { kind: 'stall', name, pid: process.pid, at: new Date(start).toISOString(), ms: Math.round(late), uptime: Math.round((start - since) / 1000), busyShare: Math.round(busyShare * 100) / 100, busy, gcMs: Math.round(inGc), ...safely(context) };
			stalls.push(stall);
			if (stalls.length > STALLS_KEPT) stalls.shift();
			windowStalls += 1;
			if (profile) pending.push({ stall, range: [previous, at] });
			else write(stall);
		}
		ended = [];
		const old = performance.timeOrigin + at - 2000;
		if (gc.length > 200 || gc[0]?.at < old - window) gc = gc.filter((entry) => entry.at >= old - window);
	}, TICK);
	ticking.unref();

	let windowStart = now();
	const closeWindow = () => {
		const elu = performance.eventLoopUtilization(utilization);
		utilization = performance.eventLoopUtilization();
		const from = performance.timeOrigin + performance.now() - window;
		const gcInWindow = gc.filter((entry) => entry.at >= from);
		if (profile) {
			const found = profile.take(pending.map(({ range }) => range));
			pending.forEach(({ stall }, index) => {
				if (found[index]) stall.where = found[index];
				write(stall);
			});
			pending = [];
			// The samples gone through just now held the loop up: not a stall of the process's own.
			last = performance.now();
			lastUse = performance.eventLoopUtilization();
		}
		const summary = {
			kind: 'minute',
			name,
			pid: process.pid,
			at: new Date(windowStart).toISOString(),
			p50: delay(histogram.percentile(50)),
			p99: delay(histogram.percentile(99)),
			max: delay(histogram.max),
			busy: Math.round(elu.utilization * 1000) / 1000,
			gcMs: Math.round(gcInWindow.reduce((sum, entry) => sum + entry.ms, 0)),
			gcMax: Math.round(Math.max(0, ...gcInWindow.map((entry) => entry.ms))),
			stalls: windowStalls,
			lateIdle: windowLate,
		};
		histogram.reset();
		windowStalls = 0;
		windowLate = 0;
		windowStart = now();
		windows.push(summary);
		if (windows.length > WINDOWS_KEPT) windows.shift();
		write(summary);
	};
	const minutes = setInterval(closeWindow, window);
	minutes.unref();

	let next = 0;
	return {
		/** `label` going on (a request, a job): what a stall in it is put down to. Call what is given back once it ends. */
		track(label) {
			const id = (next += 1);
			going.set(id, { label, started: performance.timeOrigin + performance.now() });
			return () => {
				if (going.delete(id)) ended.push(label);
			};
		},
		/** The last hour's minutes, the last stalls, and the minute so far. */
		describe() {
			return {
				name,
				pid: process.pid,
				since: new Date(since).toISOString(),
				now: { p50: delay(histogram.percentile(50)), p99: delay(histogram.percentile(99)), max: delay(histogram.max), stalls: windowStalls },
				minutes: windows.slice(),
				stalls: stalls.slice(),
			};
		},
		/** The minute so far written down (a test, or the process ending). */
		flush: closeWindow,
		stop() {
			clearInterval(ticking);
			clearInterval(minutes);
			profile?.stop();
			observer.disconnect();
			histogram.disable();
		},
	};
}

function safely(context) {
	try {
		return context() ?? {};
	} catch {
		return {};
	}
}

/** A request followed by `loop` (watchLoop) till its answer ends or it is let go of. */
export function trackRequest(loop, request, response) {
	// A test's stand-in answer may not say when it ends: not followed.
	if (!loop || typeof response?.once !== 'function') return;
	const done = loop.track(addressLabel(request.method, request.url));
	response.once('close', done);
}
