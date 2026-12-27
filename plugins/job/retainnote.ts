import { JOB_LANGUAGE, jobFenceMeta, newJobId, parseJobFence } from '@blog/compute/job-fence.mjs';
import { JobPrograms as Programs } from '@blog/compute/programs.mjs';
import { t } from '@blog/i18n/index.mjs';
import type { Context } from '@blog/kernel/index.mjs';
import type { RetainNoteBlock } from '@blog/kernel/retainnote.ts';

import { jobApi } from './retainnote/api.ts';
import { createComputeHostsDialog } from './retainnote/hosts-dialog.ts';
import { insertJob, jobBlockPlugins, jobFilesChanged, jobProgramsChanged, revealJob, setJobHost, type JobPrograms } from './retainnote/job-block.ts';
import { watchJobEnds } from './retainnote/job-watch.ts';

const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" class="lucide lucide-job" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M7 1.75L17 1.75L17 4.25L15.5 4.25L15.5 8.75L21.75 19L20 22.25L4 22.25L2.25 19L8.5 8.75L8.5 4.25L7 4.25zM10.88 19.65L10.88 16.16L9.89 17.15L8.3 15.56L12 11.85L15.7 15.56L14.11 17.15L13.13 16.16L13.13 19.65z" fill="currentColor" stroke="none" fill-rule="evenodd"/></svg>';

/**
 * The RetainNote: ```job blocks in the editor (retainnote/job-block.ts), in the
 * slash menu as 计算, run through the article open on the machines of
 * 计算机器 (retainnote/hosts-dialog.ts), their molecules built in the RetainNote's
 * molecule editor (`ctx.molecules`), their sheets open to other plugins'
 * tabs (`ctx.sheetTabs`, as block-job). The programs are plugins of their
 * own (plugins/xtb, plugins/crest) in `ctx.jobs`, which this one provides.
 * A run that ends while the author looks elsewhere is said (retainnote/job-watch.ts).
 */
export const name = 'block-job';
export const description = t('计算块（```job）：在笔记里搭分子、跑计算（程序是各自的插件，如 xtb、CREST），每次运行都留着；计算机器在块的窗口里设置。');
export const inject = ['retainnote', 'blocks', 'molecules', 'sheetTabs'];

export async function apply(ctx: Context): Promise<void> {
	await ctx.plugin(Programs);
	const programs = ctx.get('jobs') as Programs;
	const api = jobApi(ctx.retainnote.api);
	const dialog = createComputeHostsDialog(api, () => programs.list());
	ctx.effect(() => {
		setJobHost({
			slug: () => ctx.retainnote.slug(),
			hosts: api.hosts,
			runs: (id) => {
				const slug = ctx.retainnote.slug();
				return slug ? api.runs(slug, id) : Promise.resolve([]);
			},
			start: (id, job) => {
				const slug = ctx.retainnote.slug();
				return slug ? api.start(slug, id, job) : Promise.reject(new Error(t('页面尚未载入')));
			},
			cancel: (id, run) => {
				const slug = ctx.retainnote.slug();
				return slug ? api.cancel(slug, id, run) : Promise.reject(new Error(t('页面尚未载入')));
			},
			manageHosts: () => dialog.open(),
			programs: () => programs.list() as JobPrograms[],
			program: (program) => programs.get(program) as JobPrograms | null,
			moleculeEditor: () => ctx.molecules.editor(),
			extraTabs: (detail) => ctx.sheetTabs.for(name, detail),
			askAI: (text) => ctx.retainnote.askAI(text),
			fileUrl: (slug, path) => ctx.retainnote.fileUrl(slug, path),
		});
		return () => {
			setJobHost(null);
			dialog.dispose();
		};
	}, 'job host');
	// The files of a job's runs changed on disk: its block looks again.
	ctx.on('retainnote/files-changed', (slug, paths) => jobFilesChanged(slug, paths));
	// A run that ended on any page, said to an author looking elsewhere (the Mac's notice, or a message with 去看看).
	const ends = watchJobEnds(ctx.retainnote, (id) => revealJob(ctx.retainnote.editor.view(), id));
	ctx.on('retainnote/disk-changed', (changes) => ends.changed(changes));
	ctx.effect(() => () => ends.dispose(), 'job ends');
	// A program's plugin loaded again (or turned off, or on): the blocks are drawn with the programs there are now.
	ctx.on('retainnote/plugins-changed', () => jobProgramsChanged());
	ctx.blocks.register({
		name,
		fence: JOB_LANGUAGE,
		milkdown: jobBlockPlugins,
		// Pasted, a calculation of its own: another id (its runs are kept under its id, `assets/jobs/<id>/`), none of the
		// copied one's runs shown. In a table's cell, its title.
		clipboard: {
			text(node) {
				const job = parseJobFence(node.attrs.meta, '');
				return job.title || job.id || t('计算');
			},
			adopt(node, doc) {
				const { rest, structure: _structure, ...job } = parseJobFence(node.attrs.meta, '');
				const taken: string[] = [];
				doc.descendants((other) => {
					if (other.type === node.type) taken.push(parseJobFence(other.attrs.meta, '').id);
				});
				return node.type.create({ ...node.attrs, meta: jobFenceMeta({ ...job, id: newJobId(taken), run: '', rest }) }, node.content, node.marks);
			},
		},
		menu: {
			key: 'job',
			// Read when the menu is made: the programs there are then.
			get label() {
				const labels = programs.list().map((program) => program.label);
				return labels.length ? t('计算（{programs}）', { programs: labels.join(' / ') }) : t('计算');
			},
			description: t('在本机或服务器上跑一个计算'),
			hint: '```job',
			icon: ICON,
			keywords: ['job', 'compute', 'calculation', 'xtb', 'crest', 'run', 'jisuan'],
			insert: insertJob,
		},
	} satisfies RetainNoteBlock);
}
