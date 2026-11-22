# 第三方代码

## ReinAgent

<https://github.com/web3claw/ReinAgent>，MIT License。下面这些文件改写自它（每个文件开头也写着出处）：

| Studio 里的文件 | ReinAgent 里的来源 |
|---|---|
| `packages/agents/goal.mjs` | `src/lib/goals/goalState.ts` |
| `packages/agents/test/goal.test.mjs` | `src/lib/goals/goalState.test.mjs` |
| `packages/agents/memory-gate.mjs` | `src/lib/memory/extraction/gating.ts` |
| `packages/agents/test/memory-gate.test.mjs` | `src/lib/memory/extraction/gating.test.mjs` |
| `src/studio/ai/automations/schedule-rules.ts` | `src/lib/automations/types.ts` |
| `src/studio/server/semantic/chunker.mjs` | `src/lib/knowledge/chunker.ts` |
| `src/studio/server/semantic/index-plan.mjs` | `src/lib/knowledge/indexingPlan.ts` |
| `src/studio/server/semantic/embedding-client.mjs` | `src/lib/knowledge/embeddingClient.ts` |
| `src/studio/server/semantic/semantic-store.mjs` | `src-tauri/src/knowledge_index.rs`（用 Node 重写） |
| `tests/semantic-chunks.test.ts` | `src/lib/knowledge/knowledge.test.mjs` |
| `src/studio/server/web/web-article.mjs` | `src-tauri/src/web_clip.rs` |
| `src/studio/server/web/web-fetch.mjs` | `src-tauri/src/web_tools.rs` |
| `src/studio/server/web/web-search.mjs` | `src-tauri/src/web_tools.rs` |
| `packages/agents/session-importers.mjs` | `src/lib/import/importers.ts`、`types.ts`、`fsApi.ts`（ReinAgent 注明移植自 PI-Desktop） |
| `packages/agents/test/session-import.test.mjs` | `src/lib/import/import.test.mjs`、`importFixtures.test.mjs` |
| `src/studio/shell/dialogs/import-groups.ts` | `src/lib/import/importGroups.ts` |
| `tests/import-groups.test.ts` | `src/lib/import/import.test.mjs` |
| `packages/agents/test/fixtures/session-home/` | `src/lib/import/fixtures/home/`：编出来的会话样本；ReinAgent 注明来自 Wake 仓库的 `crates/wake-core/tests/fixtures` |

```
MIT License

Copyright (c) 2026 ReinAgent Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## OpenMuse

<https://github.com/OpenMuseAgent/OpenMuse>，MIT License。下面这些文件改写自它（每个文件开头也写着出处）：

| Studio 里的文件 | OpenMuse 里的来源 |
|---|---|
| `src/studio/server/ai/memory-guards.mjs` | `openmuse/memory/consolidate.py`（整理记忆的检查：改写的一行不添新词、不删作者自己写的、一次最多改五分之一） |
| `packages/agents/quiet.mjs` | `openmuse/prompts.py`（`QUIET_MARKER`、`split_quiet`；告诉 AI 的话照它的 `SURFACING` 写在 `src/studio/server/ai/automation-dispatch.mjs`） |

```
MIT License

Copyright (c) 2026 OpenMuse Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## ArcMD

<https://github.com/Ciao1019/ArcMD>，MIT License（Go 写的，算法和常数改写成 JS）。下面这些文件改写自它（每个文件开头也写着出处）：

| Studio 里的文件 | ArcMD 里的来源 |
|---|---|
| `src/studio/common/fuzzy-find.ts` | `internal/pinyin/pinyin.go`（`ScoreToken`）、`internal/fuzzy/fuzzy.go`（`Score`、`ScoreWithHint`）；字的读音改用 pinyin-pro |
| `tests/fuzzy-find.test.ts` | `internal/pinyin/pinyin_test.go`、`internal/fuzzy/fuzzy_test.go` |
| `src/studio/server/articles/text-index.mjs` | `internal/search/search.go`、`internal/search/cache.go` |
| `src/studio/server/articles/text-index.test.mjs` | `internal/search/search_test.go` |
| `src/studio/server/articles/passage-search.mjs` | `internal/spacefs/tools.go`（`Search`、`searchTokens`、`splitQueryTerms`、`tokenWeight`） |
| `src/studio/server/articles/passage-search.test.mjs` | `internal/spacefs/spacefs_test.go` |

```
MIT License

Copyright (c) 2026 ArcMD contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
