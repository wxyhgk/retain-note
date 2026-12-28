---
name: retainnote-perf-method
description: 改 RetainNote 的性能时先读：说某处慢、卡、要提速，比较改动前后快了多少，写性能测试，或者要防止以后又变慢。讲怎么量基线、定噪声线、交替对比、下结论和守住结果。具体怎么优化看 retainnote-streaming-ui（界面）、retainnote-backend-speed（后端）、retainnote-package-size（安装包、启动）。
---

# 怎么量、怎么证明变快了

> 做法来自读 [acpira](https://github.com/hotic/acpira) 的源码（提交 `6d64d94`，MIT）：这里只写思路，没有搬它的代码；真要搬，先保留它的版权声明。没有运行过它。标「acpira：」的路径在它的仓库里。
> RetainNote 的现状是 2026-12-28 看的，动手前先核对那个函数还是不是这样；做完一条，就把它改到「已经有的」。

## 标准步骤

1. **写清场景和一个主指标**：什么操作、多少数据、什么平台。编辑器和滚动在 WebKit 里量（见 `docs/long-articles.md` 的「规矩」）。
2. **造固定数据**：用测试文章或脚本生成，不用作者的笔记。
3. **量基线**：用打包版、单个 worker、安静的机器。记下提交号、有没有未提交的改动、机器情况。
4. **定噪声线**：同一版跑两遍以上（A/A），看两遍自己差多少。改动带来的差距没超过它，就写「未证实」，不写「快了」。
   （acpira：`scripts/probe/desktop-perf/calibrate.mjs`，取差值的 p95，交互至少 5 轮；只有 5 对时 p95 几乎就是最大值，只能粗筛。）
5. **分段找原因**：拆成「数据到了 → DOM 出现 → 画出来」，看时间花在哪一段，再开 profile。开 profile 的那一轮不算成绩。
6. **一次只改一个原因**。
7. **新旧版交替跑**：AB、BA、AB……至少 5 对，每次用新的数据副本和浏览器配置，这样机器忙闲对两边影响相近。（acpira：`scripts/probe/startup.ts`）
   不要一台机器跑旧版、另一台跑新版；机器忙时数字能差三倍。
8. **判定**：主指标超过噪声线，别的指标没变差，行为测试也都过，才算变快。更快但丢字、错位的一律不收。
9. **补一条不看时间的测试**（见下）。
10. **记录**：按 `docs/dev/` 的格式写前后数字、怎么量的、没量到的、走不通的路。

## 防止退回：断言数量，不断言毫秒

毫秒在 GitHub 的机器上会乱跳。改为断言：请求了几次、解析了几次、存盘写了几条、发了多少字节、旧的行重画了几次、DOM 里有几块。

- 已有的例子：`tests/e2e/fast-pages.spec.ts`（正文请求次数）、`tests/e2e/long-article-webkit.spec.ts`（块数）、`packages/agents/test/agent-sessions.test.mjs` 的「an answer that never pauses」（存盘次数）。
- 写完后撤掉修复跑一次，**确认它会失败**；不失败的测试等于没写。

## 手边的工具

| 量什么 | 用什么 |
|---|---|
| AI 面板：长对话打开、滚动、切换、边回答边打字 | `tests/e2e/webkit-perf.spec.ts`，设了 `PERF_OUT` 才跑，结果**追加**写入，先清空 |
| 打开对话的各段时间 | `tests/e2e/chat-open-timing.spec.ts` |
| 搜索 | `scripts/bench-search.mjs` |
| 服务器卡顿 | `RETAINNOTE_LOOP_PROFILE=1` |
| 固定节奏的长回答，不花模型的钱 | 测试 AI（`tests/e2e/fake-agents/fake-acp.mjs`）发「压测」或「压测 短」 |

```bash
: > /tmp/new.tsv
PERF_OUT=/tmp/new.tsv E2E_ISOLATED=1 E2E_WORKERS=1 npx playwright test -c tests/e2e/playwright.config.ts webkit-perf --browser webkit
```

纯函数先用 Node 单独量（同一段输入跑几十次取中位数），比开浏览器快得多，但结论里要写明「没含渲染」。

## 还没做、值得做

- **`npm run check -- --changed`**：按改动挑检查，几组并行，失败才打印全文（acpira：`scripts/check-changed.mjs`）。要和 `main` 的分叉点比，不是和 `HEAD` 比，否则漏掉已提交的改动。不代替 GitHub 上的整套测试。
- **类型检查用增量缓存**：`tsc --incremental --tsBuildInfoFile node_modules/.cache/tsc.tsbuildinfo`。4 核容器里没改代码时约 7～10 秒降到 3 秒，改过代码后没量。GitHub 上仍跑全量。
- **已知老失败过期提醒**：`tests/known-failures.txt` 里的条目这次通过了，就在 Summary 里提示一句；不判失败。
