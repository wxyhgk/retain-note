import { JobPrograms } from '@blog/compute/programs.mjs';
import { created } from '@blog/kernel/routes.mjs';

import { ComputeHosts, detectHost, readHost } from './server/compute-hosts.mjs';
import { JobShell } from './server/job-shell.mjs';
import { JobRuns } from './server/job-runs.mjs';
import { runNotice } from './server/run-notice.mjs';

/**
 * The RetainNote's dev server: the machines jobs run on (计算机器, kept in the
 * RetainNote's settings), and the runs going on them, taken up again from where
 * the last server left them (`.retainnote-jobs.json`). Under
 * /api/retainnote/plugins/job/:
 *
 *     GET  hosts                                    the machines
 *     PUT  hosts                                    kept as given
 *     POST hosts/detect                             what one of them has
 *     GET  articles/:slug/jobs/:id/runs             a job's runs, newest first
 *     POST articles/:slug/jobs/:id/runs             a new run
 *     POST articles/:slug/jobs/:id/runs/:run/cancel one stopped
 *     GET  programs                                 the programs there are (ctx.jobs: plugins/xtb, plugins/crest…)
 */
export const name = 'server-job';
export const inject = ['server', 'routes', 'capabilities'];

export async function apply(ctx) {
	await ctx.plugin(JobPrograms);
	const { server } = ctx;
	const registered = ctx.get('jobs');
	const resolveProgram = server.jobProgram ?? ((program) => program);
	const programs = {
		get: (name) => resolveProgram(registered.get(name)),
		list: () => registered.list().map(resolveProgram),
	};
	const hosts = new ComputeHosts(server.settingsFile);
	// Each run seen to end told the author where they are (the RetainNote's notifier: away from the Mac, their QQ), if the
	// RetainNote has one to tell them by.
	const ended = server.notify
		? (slug, record, folder, program) =>
				void (async () => {
					const article = (await server.articleTitle?.(slug).catch(() => null)) ?? null;
					await server.notify(await runNotice({ slug, article, record, folder, program: program ?? programs.get(record.program) }));
				})().catch((error) => server.logger.warn(`[job] ${error instanceof Error ? error.message : error}`))
		: null;
	const stateFile = server.privateFile('.retainnote-jobs.json');
	const runs = new JobRuns(server.files, { programs, hosts, stateFile, ended });
	ctx.capabilities.register({
		id: 'compute-jobs',
		version: 1,
		nodes: { '/tasks/jobs': { read: 'active', schema: { type: 'array', items: { type: 'object' } }, select: (value) => value } },
		operations: {
			active: {
				access: 'read', description: 'Read the state of tracked computation runs.', inputSchema: { type: 'object', additionalProperties: false },
				execute: () => runs.active(),
			},
		},
	});
	ctx.effect(() => {
		void runs.resume();
		return () => runs.close();
	}, 'job runs');

	ctx.routes.get('/job/hosts', async () => ({ hosts: await hosts.list() }));
	ctx.routes.put('/job/hosts', async ({ json }) => ({ hosts: await hosts.save((await json()).hosts) }));
	ctx.routes.post('/job/hosts/detect', async ({ json }) => detectHost(new JobShell(readHost((await json()).host)), programs.list()));
	ctx.routes.get('/job/programs', () => ({ programs: programs.list().map(({ name, label }) => ({ name, label })) }));
	ctx.routes.get('/job/articles/:slug/jobs/:id/runs', async ({ params }) => ({ runs: await runs.list(params.slug, params.id) }));
	ctx.routes.post('/job/articles/:slug/jobs/:id/runs', async ({ params, json }) => created({ run: await runs.start(params.slug, { ...(await json()), id: params.id }) }));
	ctx.routes.post('/job/articles/:slug/jobs/:id/runs/:run/cancel', async ({ params }) => ({ run: await runs.cancel(params.slug, params.id, params.run) }));
}
