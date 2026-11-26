/**
 * A code block's language between a Markdown fence and Notion, which takes only the languages it knows. One it does
 * not know (a structure, `xyz`; a computation, `job`; a ```database block) goes as plain text with its fence's name as
 * the caption, so that it comes back as it was.
 */

const NOTION_LANGUAGES = new Set([
	'abap', 'agda', 'arduino', 'ascii art', 'assembly', 'bash', 'basic', 'bnf', 'c', 'c#', 'c++', 'clojure', 'coffeescript', 'coq', 'css', 'dart', 'dhall', 'diff', 'docker', 'ebnf', 'elixir', 'elm', 'erlang', 'f#', 'flow', 'fortran', 'gherkin', 'glsl', 'go', 'graphql', 'groovy', 'haskell', 'hcl', 'html', 'idris', 'java', 'javascript', 'json', 'julia', 'kotlin', 'latex', 'less', 'lisp', 'livescript', 'llvm ir', 'lua', 'makefile', 'markdown', 'markup', 'matlab', 'mathematica', 'mermaid', 'nix', 'notion formula', 'objective-c', 'ocaml', 'pascal', 'perl', 'php', 'plain text', 'powershell', 'prolog', 'protobuf', 'purescript', 'python', 'r', 'racket', 'reason', 'ruby', 'rust', 'sass', 'scala', 'scheme', 'scss', 'shell', 'smalltalk', 'solidity', 'sql', 'swift', 'toml', 'typescript', 'vb.net', 'verilog', 'vhdl', 'visual basic', 'webassembly', 'xml', 'yaml', 'java/c/c++/c#',
]);

const TO_NOTION = {
	js: 'javascript', mjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', python3: 'python',
	sh: 'shell', zsh: 'shell', console: 'shell', cpp: 'c++', cxx: 'c++', 'c++': 'c++', cs: 'c#', csharp: 'c#', fsharp: 'f#',
	yml: 'yaml', tex: 'latex', md: 'markdown', rb: 'ruby', rs: 'rust', kt: 'kotlin', dockerfile: 'docker', objc: 'objective-c',
	f90: 'fortran', f: 'fortran', vb: 'visual basic', wasm: 'webassembly', text: 'plain text', txt: 'plain text', plaintext: 'plain text',
};

const FROM_NOTION = { 'plain text': '', 'c++': 'cpp', 'c#': 'csharp', 'f#': 'fsharp', 'objective-c': 'objc', 'visual basic': 'vb', 'vb.net': 'vb', 'java/c/c++/c#': 'java', docker: 'dockerfile' };

/** A fence's language as Notion has it, and the caption that keeps one it does not have. */
export function notionLanguage(fence) {
	const lang = String(fence ?? '').trim().toLowerCase();
	if (!lang) return { language: 'plain text', caption: '' };
	const known = TO_NOTION[lang] ?? (NOTION_LANGUAGES.has(lang) ? lang : null);
	return known ? { language: known, caption: '' } : { language: 'plain text', caption: lang };
}

/** A Notion code block's language (and caption) as a fence's. */
export function fenceOfNotion(language, caption = '') {
	const kept = caption.trim();
	if (language === 'plain text' && /^[\w+#.-]+$/u.test(kept)) return kept;
	const lang = String(language ?? '').toLowerCase();
	return lang in FROM_NOTION ? FROM_NOTION[lang] : lang;
}
