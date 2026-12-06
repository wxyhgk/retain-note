import { parseFrontmatter } from '@astrojs/markdown-remark';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { VFile } from 'vfile';
import { rehypePlugins, remarkPlugins } from '../../../plugins/markdown-pipeline.mjs';

/** Run the same Markdown pipeline the blog runs when publishing the article. */
export async function runArticlePipeline(markdownPath, source) {
	let parsed;
	try {
		// Blank lines in place of the properties, so lines count as in the file.
		parsed = parseFrontmatter(source, { frontmatter: 'empty-with-lines' });
	} catch {
		// Properties that cannot be read are reported by articleProblems.
		return null;
	}
	const file = new VFile({ path: markdownPath, value: parsed.content, data: { astro: { frontmatter: parsed.frontmatter } } });
	const processor = unified().use(remarkParse).use(remarkPlugins).use(remarkRehype, { allowDangerousHtml: true }).use(rehypePlugins);
	await processor.run(processor.parse(file), file);
	return file;
}
