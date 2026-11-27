import { createServer } from 'node:http';

/**
 * A stand-in for the web, on this machine, for the tests (web/web.test.mjs, tests/e2e/web-clip.spec.ts): an article with
 * a site's name in its title, a menu, a picture loaded late, formulas of KaTeX's, a table and code; a page made by its
 * JavaScript (nothing to read over HTTP); one that redirects, one not there, a JSON one; DuckDuckGo's results page.
 * `hits` counts what was asked of each path.
 */

const PARAGRAPH = '密度泛函理论（DFT）把多电子体系的基态能量写成电子密度的泛函，这让大体系的计算变得可行，也是计算化学里最常用的方法之一。'; // i18n-ignore: a page of the tests

export const ARTICLE = `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><title>DFT 入门：从 Hohenberg–Kohn 定理说起 | 计算化学站</title>
<meta property="og:title" content="og 里的标题"><meta property="og:site_name" content="计算化学站"></head>
<body>
<header><nav><a href="/">首页</a><a href="/about">关于</a></nav></header>
<article>
<h1>DFT 入门：从 Hohenberg–Kohn 定理说起 - 计算化学站</h1>
<p>${PARAGRAPH}${PARAGRAPH}见<a href="/posts/basis">基组的选择</a>。</p>
<h2>能量泛函</h2>
<p>总能量 <span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>E</mi></mrow><annotation encoding="application/x-tex">E[\\rho] = T[\\rho] + V[\\rho]</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">E[ρ]=T[ρ]+V[ρ]</span></span> 是密度的泛函。</p>
<span class="katex-display"><span class="katex"><span class="katex-mathml"><math display="block"><semantics><mrow></mrow><annotation encoding="application/x-tex">\\rho(\\mathbf{r}) = \\sum_i |\\phi_i(\\mathbf{r})|^2</annotation></semantics></math></span></span></span>
<p><img data-src="/img/density.png" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="电子密度"></p>
<table><thead><tr><th>泛函</th><th>误差 (kcal/mol)</th></tr></thead><tbody><tr><td>B3LYP</td><td>4.2</td></tr><tr><td>ωB97X-D</td><td>2.1</td></tr></tbody></table>
<pre><code class="language-python">from pyscf import gto, dft
mol = gto.M(atom="O 0 0 0; H 0 0 1; H 0 1 0")
</code></pre>
<ul><li>交换相关泛函</li><li>基组</li></ul>
</article>
<aside>相关文章：广告</aside>
<footer>版权所有</footer>
<script>console.log('统计')</script>
</body></html>`; // i18n-ignore: a page of the tests

/** A page its JavaScript makes: over HTTP, a shell with nothing to read. */
export const SCRIPTED = `<!doctype html><html><head><title>加载中</title></head><body><div id="app"></div>
<script>document.getElementById('app').innerHTML = '<article><h1>脚本写出的文章</h1><p>' + '${PARAGRAPH}'.repeat(5) + '</p></article>';</script>
</body></html>`; // i18n-ignore: a page of the tests

/** DuckDuckGo's results page (html.duckduckgo.com/html/), as it is: an ad, two results by its redirect, one direct. */
export const DDG_RESULTS = `<!doctype html><html><body><div id="links" class="results">
<div class="result results_links results_links_deep result--ad">
<div class="links_main links_deep result__body"><h2 class="result__title"><a rel="nofollow" class="result__a" href="https://duckduckgo.com/y.js?ad_domain=ads.example&amp;ad_provider=bing">便宜的服务器 - 广告</a></h2>
<a class="result__snippet" href="https://duckduckgo.com/y.js?ad_domain=ads.example">广告的摘要</a></div></div>
<div class="result results_links results_links_deep web-result">
<div class="links_main links_deep result__body"><h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fen.wikipedia.org%2Fwiki%2FDensity_functional_theory&amp;rut=abc">Density functional theory - <b>Wikipedia</b></a></h2>
<a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fen.wikipedia.org%2Fwiki%2FDensity_functional_theory&amp;rut=abc"><b>Density</b>-functional theory (DFT) is a computational quantum mechanical modelling method &amp; more.</a></div></div>
<div class="result results_links results_links_deep web-result">
<div class="links_main links_deep result__body"><h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fpyscf.org%2Fuser%2Fdft.html&amp;rut=def">Density functional theory — PySCF</a></h2>
<a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fpyscf.org%2Fuser%2Fdft.html&amp;rut=def">Kohn-Sham DFT in PySCF.</a></div></div>
<div class="result results_links results_links_deep web-result">
<div class="links_main links_deep result__body"><h2 class="result__title"><a rel="nofollow" class="result__a" href="https://www.chem.example.org/dft">DFT notes</a></h2>
</div></div>
</div></body></html>`;

/**
 * Serves the pages on 127.0.0.1 (a port of the system's): /article, /scripted, /moved (→ /article), /missing (404),
 * /data.json, /pdf, /html/?q= (DuckDuckGo's). Resolves with its address, `hits`, and `close`.
 */
export async function startFakeWeb() {
	/** @type {Map<string, number>} */
	const hits = new Map();
	const server = createServer((request, response) => {
		const { pathname } = new URL(request.url ?? '/', 'http://localhost');
		hits.set(pathname, (hits.get(pathname) ?? 0) + 1);
		const send = (status, type, body, headers = {}) => {
			response.writeHead(status, { 'content-type': type, ...headers });
			response.end(body);
		};
		if (pathname === '/article') return send(200, 'text/html; charset=utf-8', ARTICLE);
		if (pathname === '/scripted') return send(200, 'text/html; charset=utf-8', SCRIPTED);
		if (pathname === '/moved') return send(302, 'text/plain', '', { location: '/article' });
		if (pathname === '/data.json') return send(200, 'application/json', JSON.stringify({ energy: -76.4 }));
		if (pathname === '/pdf') return send(200, 'application/pdf', '%PDF-1.4');
		if (pathname === '/html/') return send(200, 'text/html; charset=utf-8', DDG_RESULTS);
		if (pathname === '/img/density.png') return send(200, 'image/png', Buffer.alloc(8));
		return send(404, 'text/html', '<h1>Not found</h1>');
	});
	await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
	const address = /** @type {import('node:net').AddressInfo} */ (server.address());
	return { base: `http://127.0.0.1:${address.port}`, hits, close: () => new Promise((done) => server.close(() => done(undefined))) };
}
