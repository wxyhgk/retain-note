# 第三方代码

## ReinAgent

<https://github.com/web3claw/ReinAgent>，MIT License。下面这些文件改写自它（每个文件开头也写着出处）：

| RetainNote 里的文件 | ReinAgent 里的来源 |
|---|---|
| `packages/agents/goal.mjs` | `src/lib/goals/goalState.ts` |
| `packages/agents/test/goal.test.mjs` | `src/lib/goals/goalState.test.mjs` |
| `packages/agents/memory-gate.mjs` | `src/lib/memory/extraction/gating.ts` |
| `packages/agents/test/memory-gate.test.mjs` | `src/lib/memory/extraction/gating.test.mjs` |
| `src/retainnote/ai/automations/schedule-rules.ts` | `src/lib/automations/types.ts` |
| `src/retainnote/server/semantic/chunker.mjs` | `src/lib/knowledge/chunker.ts` |
| `src/retainnote/server/semantic/index-plan.mjs` | `src/lib/knowledge/indexingPlan.ts` |
| `src/retainnote/server/semantic/embedding-client.mjs` | `src/lib/knowledge/embeddingClient.ts` |
| `src/retainnote/server/semantic/semantic-store.mjs` | `src-tauri/src/knowledge_index.rs`（用 Node 重写） |
| `tests/semantic-chunks.test.ts` | `src/lib/knowledge/knowledge.test.mjs` |
| `src/retainnote/server/web/web-article.mjs` | `src-tauri/src/web_clip.rs` |
| `src/retainnote/server/web/web-fetch.mjs` | `src-tauri/src/web_tools.rs` |
| `src/retainnote/server/web/web-search.mjs` | `src-tauri/src/web_tools.rs` |
| `packages/agents/session-importers.mjs` | `src/lib/import/importers.ts`、`types.ts`、`fsApi.ts`（ReinAgent 注明移植自 PI-Desktop） |
| `packages/agents/test/session-import.test.mjs` | `src/lib/import/import.test.mjs`、`importFixtures.test.mjs` |
| `src/retainnote/shell/dialogs/import-groups.ts` | `src/lib/import/importGroups.ts` |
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

| RetainNote 里的文件 | OpenMuse 里的来源 |
|---|---|
| `src/retainnote/server/ai/memory-guards.mjs` | `openmuse/memory/consolidate.py`（整理记忆的检查：改写的一行不添新词、不删作者自己写的、一次最多改五分之一） |
| `packages/agents/quiet.mjs` | `openmuse/prompts.py`（`QUIET_MARKER`、`split_quiet`；告诉 AI 的话照它的 `SURFACING` 写在 `src/retainnote/server/ai/automation-dispatch.mjs`） |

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

<https://github.com/Ciao1019/ArcMD>，MIT License。下面这些文件照它的做法和数值重写（Go 写成网页的；每个文件开头也写着出处）：

| RetainNote 里的文件 | ArcMD 里的来源 |
|---|---|
| `packages/editor-kit/blocks/touches.ts`、`packages/editor-kit/blocks/blocks.css`（待办勾上的弹一下、分隔线吸到等宽和 `50% · 50%` 小标签）、`packages/editor-kit/blocks/columns-block.ts`（分栏拖中缝吸到等宽，每栏至少 48px）、`src/retainnote/editor/editor-touches.ts`、`editor-touches.css`（复制按钮弹一下、拖文件进来的虚线槽和斜着的小卡片、新图片弹开）、`src/retainnote/editor/figure-block.ts`（`welcomeFigures`：新图片的图注接着写）、`src/retainnote/page/retainnote-page.css`、`packages/ui/global.css`（按键画成键帽、行内代码的浅底） | `internal/editor/view.go`（任务框、复制按钮、`paintKeycaps`）、`internal/editor/table.go`（`clampedResizeDelta`、`paintColumnResizePreview`）、`internal/editor/columns.go`、`internal/editor/images.go`（`paintFileDropPreview`、`FocusInsertedImage`）、`internal/app/theme.go`（颜色） |
| `src/retainnote/common/fuzzy-find.ts` | `internal/pinyin/pinyin.go`（`ScoreToken`）、`internal/fuzzy/fuzzy.go`（`Score`、`ScoreWithHint`）；字的读音改用 pinyin-pro |
| `tests/fuzzy-find.test.ts` | `internal/pinyin/pinyin_test.go`、`internal/fuzzy/fuzzy_test.go` |
| `src/retainnote/server/articles/text-index.mjs` | `internal/search/search.go`、`internal/search/cache.go` |
| `src/retainnote/server/articles/text-index.test.mjs` | `internal/search/search_test.go` |
| `src/retainnote/server/articles/passage-search.mjs` | `internal/spacefs/tools.go`（`Search`、`searchTokens`、`splitQueryTerms`、`tokenWeight`） |
| `src/retainnote/server/articles/passage-search.test.mjs` | `internal/spacefs/spacefs_test.go` |
| `packages/document/three-way-merge.ts`、`packages/document/text-diff.ts`、`packages/document/test/three-way-merge.test.ts` | `internal/merge/threeway.go`、`internal/merge/merge_test.go`（三方合并）；`internal/history/history.go`（逐行和逐字的差异，中文、emoji、韩文按字算） |
| `packages/document/note-citations.ts`（AI 回答里的出处 `[文件夹名#L12-L18]`：找出来、说出那几行和所在的标题）、`src/retainnote/server/ai/retainnote-agents.mjs` 的 `CITE_RULE`、`packages/document/source-lines.ts` 的 `shownBlocksOf`、`src/retainnote/ai/panel/CitePeek.tsx`（出处的小标签、悬停卡片、点了跳到那几行） | `internal/agent/space.go`（`Prompt` 里要求每句后面注 `[path#L12-L18]`、`Citations`）、`internal/spacefs/spacefs.go`（`Locate`、`SectionAt`、`Describe`）、`internal/app/qacitations.go`（ArcMD 注明这些出处的样子移植自 [Kokonut UI](https://github.com/kokonut-labs/kokonutui) 的 ai-citations，MIT License，Copyright (c) 2025 kokonutUI） |
| `src/retainnote/reading/bookmarks.ts`、`src/retainnote/reading/bookmark-model.ts`、`src/retainnote/reading/bookmark-list.ts` | `internal/editor/bookmarks.go`（`bookmarkMarks`、`bookmarkSection`、`RevealBlock`、`paintFlash`、`BlockExcerpt`） |
| `src/retainnote/server/articles/reading-bookmarks.mjs`、`src/retainnote/shell/dialogs/BookmarksDialog.tsx` | `internal/space/bookmark.go`、`internal/app/bookmarks.go`（`marksOf`、`syncExcerpts`、`bookmarkResults`） |
| `src/retainnote/reading/focus-mode.ts` | `internal/editor/focus.go`（`paintDim`）、`internal/editor/motion.go`（dimGlow）、`internal/editor/view.go`（打字机） |
| `src/retainnote/reading/glide.ts` | `internal/editor/scrollmotion.go` |
| `src/retainnote/reading/annotations/looks.ts`、`annotation-layer.ts`、`annotation-menu.ts` | `internal/editor/annotate.go`（`annotationLooks`、`annotationBox`、`paintAnnotation`、`roughOffset`、`flattenSVG`、`revealProgress`、`annotationPanel`） |
| `src/retainnote/reading/annotations/remark-annotations.ts` | `internal/editor/mdstyle.go`（`spanTagAndAttrs`） |
| `packages/editor-kit/typing/smart-input.ts`、`smart-typing.ts`、`pipe-table.ts`，`src/retainnote/editor/mention-dates.ts` | `internal/editor/livecompile.go`（`trySmartInput`、`tryLiveInlineMarkdown`、`findInlineOpener/Closer`、`rollbackSmartInput`、`paintTabOutBadge`）、`autopair.go`、`autospace.go`、`complete.go`（`mentionDates`），`internal/document/mathinput.go`（`enterPipeTable`、`splitPipeCellRanges`、`isPipeRuleCell`）：打字时的转换和 ⌫ 撤回、括号引号配对、管道行变表格、`@` 日期 |
| `packages/editor-kit/math/inline/capsule.ts`、`inline/typing.ts`（`planDollarPair`）、`inline/keys.ts`、`display-fence.ts`、`display-math.ts`（离开公式的键） | `internal/editor/inline.go`（行内公式的胶囊：`inlineTokens`、`watchInline`、`buildEditingInlineMath`、`paintInlineMathPopover`）、`internal/editor/autopair.go`、`internal/editor/livecompile.go`（`promoteParagraphToMath`、`mathFenceRollback`、`consumeMathFenceEnter`）、`internal/editor/math.go`（`exitDisplayMath`）、`internal/document/mathinput.go`（`enterMath`、`SingleLineDisplayMath`） |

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

## Opensource UI

<https://github.com/bidyut10/opensourceui>，MIT License。手绘标注的十二种样子（SVG 路径、位置）来自它的 AnnotatedText（经 ArcMD 的移植）：

| RetainNote 里的文件 | Opensource UI 里的来源 |
|---|---|
| `src/retainnote/reading/annotations/looks.ts` | AnnotatedText（`annotationLooks` 里的路径和位置） |

```
MIT License

Copyright (c) 2026 Bidyut Kundu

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

## opencode

<https://github.com/anomalyco/opencode>（原 sst/opencode，commit 092c116），MIT License。AI 面板里下面这些改写自它（每个文件开头也写着出处）：

| RetainNote 里的文件 | opencode 里的来源 |
|---|---|
| `src/retainnote/ai/panel/live-title.ts` | `packages/session-ui/src/timeline/projection.ts`（`reasoningHeading`、`cleanHeading`） |
| `src/retainnote/ai/panel/paced-text.ts` | `packages/session-ui/src/message/paced-text-machine.ts`（加了中文标点作断句处） |
| `src/retainnote/ai/panel/work-label.ts` | `packages/session-ui/src/timeline-next/tools/activity-label.ts`（一段过程按什么排：改文件、运行命令、其他、读和搜） |
| `tests/ai-live-title.test.ts` | `packages/session-ui/src/message/paced-text-machine.test.ts`（分段显示的几条） |
| `src/retainnote/ai/panel/question-keys.ts`（`questionKey`） | `packages/app/src/session/requests/question-keys.ts` |
| `src/retainnote/ai/panel/tool-output.ts`（`stripAnsi`、`linkSegments`） | `packages/session-ui/src/tools/ansi.ts`、`packages/session-ui/src/components/link-segments.ts` |
| `src/retainnote/ai/panel/copy-button.tsx` | `packages/session-ui/src/components/copy-machine.ts`、`packages/session-ui/src/tools/tool-renderer.tsx`（`ConsoleOutput`、`ConsoleCopy`） |
| `src/retainnote/ai/panel/Items.tsx`（`UserText`，长消息折叠） | `packages/session-ui/src/message/message-content.tsx`（`UserMessageFold`）、`components/message-part.css` |
| `src/retainnote/ai/panel/Transcript.tsx`（⌘⌥[ ⌘⌥] 跳到上一句/下一句） | `packages/app/src/session/commands/use-session-commands.tsx`（只借思路） |
| `src/retainnote/ai/panel/TurnChrome.tsx`（`SwitchRow`，换了模型的那条线） | `packages/session-ui/src/timeline-next/separator.tsx`（只借样子） |
| `src/retainnote/ai/panel/TurnChrome.tsx`（`AnswerDetails`，回答下面的 AI · 模型 · 用时 · tok/s） | `packages/session-ui/src/message/message-content.tsx`（只借样子） |
| `src/retainnote/ai/panel/item-base.tsx`（`Diff`：每个文件自己展开、改动上下各一行、行号、新建/删除）、`ai-panel.css` 里的 `.ai-diff*` | `packages/session-ui/src/timeline-next/tools/patch.tsx`、`packages/session-ui/src/components/session-review.css`（只借样子；比对是自己写的，`tool-output.ts` 的 `fileDiff`） |
| `src/retainnote/ai/panel/read-groups.ts`、`ToolItems.tsx`（`ReadGroupRow`，连着读的几个文件并成一行） | `packages/session-ui/src/tools/tool-renderer.tsx`（`CurrentReadToolGroup`） |
| `src/retainnote/ai/panel/Docks.tsx`（等作者答的权限、问题放在输入框上面） | `packages/app/src/session/requests/session-permission-dock.tsx`、`session-question-dock.tsx`（只借思路） |
| `src/retainnote/ai/panel/plan-pill.ts`、`Docks.tsx`（`PlanPill`） | `packages/app/src/session/composer/todo-pill.tsx`、`todos.ts` |
| `src/retainnote/ai/panel/RetryNotice.tsx` | `packages/session-ui/src/components/session-retry.tsx`（只借思路） |

```
MIT License

Copyright (c) 2025 opencode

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

## DeepSeek Harness

<https://github.com/deepseek-ai/deepseek-harness>（commit 4b399c3），MIT License。AI 面板里下面这些改写自它（每个文件开头也写着出处）。界面里不用它的名字和图标（它的 `BRAND_GUIDELINES.md`）。

| RetainNote 里的文件 | DeepSeek Harness 里的来源 |
|---|---|
| `src/retainnote/ai/panel/live-title.ts` | `packages/client/ui-chat/src/client/conversation-nodes/process-activity.ts`（`liveReasoningDetail`、`normalizeLiveToolText`、工具参数的顺序）、`packages/client/ui-chat/src/client/chat/ReasoningRow.tsx`（`latestCompletedParagraphFirstLine`） |
| `src/retainnote/ai/panel/use-stable-title.ts` | `packages/client/ui-chat/src/client/chat/ChatGroupSeat.tsx`（`useStableLiveProcessTitle`） |
| `src/retainnote/ai/panel/Shimmer.tsx`、`src/retainnote/ai/ai-panel.css` 里的 `.ai-shimmer*` | `packages/client/ui-primitives/src/TextShimmer.tsx`、`TextShimmer.module.css` |
| `src/retainnote/ai/panel/Items.tsx` 的 `Thought`、`ai-panel.css` 里的 `.ai-thought-*` | `packages/client/ui-chat/src/client/chat/ReasoningRow.tsx`、`ReasoningRow.module.css` |
| `src/retainnote/ai/panel/use-scroll-edges.ts`、`ai-panel.css` 里的 `[data-more-above]`/`[data-more-below]` | `packages/client/ui-chat/src/client/chat/use-process-scroll.ts`、`ChatGroupSeat.module.css` |
| `src/retainnote/ai/panel/question-keys.ts`（`permissionKey`、`compositionGuard`、`recommended`） | `packages/client/ui-approval/src/client/ApprovalCard.tsx`、`packages/client/ui-primitives/src/keyboard-composition.ts`、`packages/client/ui-user-questions/src/client/QuestionComposer.tsx`（`parseRecommendedLabel`） |
| `src/retainnote/ai/panel/tool-output.ts`（`planChanges`） | `packages/client/ui-tool/src/client/tool/models/todo-diff-model.ts` |
| `src/retainnote/ai/panel/copy-button.tsx` | `packages/client/ui-primitives/src/use-clipboard-copy.ts` |
| `src/retainnote/ai/panel/Transcript.tsx`（`SaidRail`）、`src/retainnote/ai/ai-panel.css`（`.ai-rail*`） | `packages/client/ui-chat/src/client/chat/TurnNavigator.tsx`、`TurnNavigator.module.css` |
| `src/retainnote/ai/ai-panel.css`（旧回答的操作按钮悬停才显示） | `packages/client/ui-chat/src/client/chat/MessageIconActions.module.css` |
| `src/retainnote/ai/panel/ToolItems.tsx`（改动的 +N −M） | `packages/client/ui-tool/src/client/tool/components/ToolRow.tsx`（只借样子） |
| `src/retainnote/ai/panel/turn-words.ts`（`durationParts`、`perSecond`、`shortTokens`、`cacheHitPercent`） | `packages/client/ui-chat/src/client/chat/message-chrome.ts`（`formatRunDuration`、`formatTokensPerSecond`）、`token-format.ts`（`formatTokens`、`formatCacheHitPercent`） |
| `src/retainnote/ai/panel/turn-layout.ts`（一轮的那一行什么时候能整轮收起） | `packages/client/ui-chat/src/client/conversation-nodes/README.md`（Whole-Turn folding 的规则） |
| `src/retainnote/ai/panel/TurnChrome.tsx`（`TurnHeadRow`、`RunningClock`、`UsagePill`）、`ai-panel.css` 里的 `.ai-turn-*`、`.ai-running-clock`、`.ai-usage-*` | `packages/client/ui-chat/src/client/chat/TurnProcessNodeView.tsx`、`RunningStatus.tsx`、`TurnUsagePanel.tsx` 和它们的 `.module.css` |
| `src/retainnote/ai/panel/RetryNotice.tsx`（重试倒计时，从第一次画出来时算起） | `packages/client/ui-chat/src/client/chat/MessageItem.tsx`（`ModelRetryItem`） |

```
MIT License

Copyright (c) 2026 DeepSeek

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

## ansi-regex

<https://github.com/chalk/ansi-regex>（6.3.0），MIT License。`src/retainnote/ai/panel/tool-output.ts` 里去掉终端颜色码的正则取自它（经 opencode 的 `ansi.ts`）。

```
MIT License

Copyright (c) Sindre Sorhus (https://sindresorhus.com)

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

## t3code

<https://github.com/pingdotgg/t3code>（commit 6667f3c0），MIT License。下面这些改写自它（每个文件开头也写着出处）。界面里不用它的名字、标志和外观（它的 `TRADEMARK.md`）。

| RetainNote 里的文件 | t3code 里的来源 |
|---|---|
| `src/retainnote/shell/chat-status.ts`（对话在等你、在做、失败、做完了没看；文件夹的点） | `apps/web/src/components/Sidebar.logic.ts`（`resolveSidebarThreadStatus`、`hasUnseenCompletion`、`resolveSidebarFolderDot`） |
| `src/retainnote/shell/chat-list.ts`（删除、归档后在列表下面撤销） | `apps/web/src/components/sidebar/SidebarThreadUndoNotice.tsx`（只借思路） |
| `src/retainnote/common/chat-drafts.ts`、`src/retainnote/ai/panel/panel-drafts.ts`（每个对话自己的草稿） | `apps/web/src/composerDraftStore.ts`（只借思路） |
| `src/retainnote/ai/panel/reading-place.ts`（`preserveReadingPosition`；再打开停在读到的地方） | `apps/web/src/lib/preserveReadingPosition.ts`；`apps/web/src/components/chat/useTimelinePositionRestore.ts`（只借思路） |
| `src/retainnote/ai/panel/type-to-input.ts`（没东西接的键和粘贴进输入框） | `apps/web/src/components/chat/composerFocusRedirect.ts`、`usePasteToFocusComposer.ts` |
| `src/retainnote/ai/panel/fold.ts`（至少是收起高度的两倍才收起） | `apps/web/src/components/chat/useTallEnoughToFold.ts` |
| `src/retainnote/ai/panel/Composer.tsx`（@ 别的对话、从列表拖进来） | `apps/web/src/lib/threadContextAttachment.ts`、`components/chat/threadContextDrag.ts`（只借思路） |
| `src/retainnote/ai/panel/ToolItems.tsx`（计划「存成页面」） | `apps/web/src/components/chat/ProposedPlanCard.tsx`（只借思路） |
| `src/retainnote/page/early-watch.mjs`（代码的一部分没载入时重新载入一次） | `apps/web/src/lib/chunkReloadGuard.ts` |
| `src/retainnote/ai/panel/chat-find.ts`（`foldForFind`、`occurrencesOf`、`rangesIn`、标出找到的地方） | `packages/shared/src/threadSearch.ts`、`apps/web/src/components/chat/threadFindHighlights.ts` |
| `src/retainnote/ai/panel/FindBar.tsx`（⌘F 在对话里找，去到那一处） | `apps/web/src/components/chat/ThreadFindBar.tsx`、`useThreadFindNavigation.ts`（只借思路） |
| `src/retainnote/ai/panel/selection-copy.ts`、`src/retainnote/ai/ai-markdown.ts`（`listMark`、`tableMarkdown`：选中的一段复制成 Markdown，表格成表格） | `apps/web/src/markdown-clipboard.ts` |
| `src/retainnote/panels/terminal-links.ts`（终端里的路径和网址） | `apps/web/src/terminal-links.ts` |
| `src/retainnote/ai/panel/PictureViewer.tsx`、`picture-gallery.ts`（图片放大、拖动、左右翻） | `apps/web/src/components/chat/ZoomableImage.tsx`、`markdownImageGallery.ts` |
| `packages/agents/redact.mjs`（错误里的钥匙、主目录、登录地址遮掉，留最后 4 KB） | `packages/provider-acp/src/server/stderr.ts` |
| `packages/agents/usage-limits.mjs`（认出额度用完、读出几点恢复、到点该不该接着做） | `packages/client-runtime/src/state/threadExecution.ts`（Claude Code 的额度说法）、`apps/server/src/provider/codexUsageLimits.ts`（`codexMessageResetAt`）、`apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts`（`reset after`）、`packages/provider-muse/src/server/usageLimits.ts`、`apps/server/src/orchestration-v2/UsageLimitRecoveryWorker.ts`（`limitRecoveryCommand`） |
| `packages/agents/agent-sessions.mjs`（`goOnAfterRestart`：重启后接着做，5 分钟里最多 3 次）、`agent-session.mjs` 的 `AFTER_RESTART` | `apps/server/src/orchestration-v2/RestartContinuation.ts`（`CONTINUE_PROMPT`、`MAX_CONTINUATION_CHAIN`、`CONTINUATION_LOOP_WINDOW_MS`；只借思路和说法） |
| `packages/agents/background-work.mjs`、`agent-sessions.mjs` 的 `#tidy`（AI 后台还有活就不停它，最多 4 小时） | `apps/server/src/orchestration-v2/ProviderSessionManager.ts`、`packages/provider-core/src/server/ProviderAdapter.ts`（`hasPendingBackgroundWork`；只借思路） |
| `src/retainnote/ai/panel/Docks.tsx`（`LimitCard`，额度用完的卡片） | `apps/web/src/components/chat/UsageLimitRecoveryBanner.tsx`（只借样子） |

```
MIT License

Copyright (c) 2026 T3 Tools Inc.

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

## codeg

<https://github.com/spacering-net/codeg>（2026-11-29 的 main），Apache License 2.0（<https://www.apache.org/licenses/LICENSE-2.0>）。只借了样子和做法，代码是照 RetainNote 自己的写法重写的，没有搬它的文件；颜色换成 RetainNote 的黑白灰，界面里不用它的名字和标志。

| RetainNote 里的文件 | codeg 里的来源 |
|---|---|
| `src/retainnote/ai/panel/Welcome.tsx`、`src/retainnote/ai/ai-panel.css` 的 `.ai-welcome*`（没说话时的问候、快捷操作的大卡片和一排小条、选 AI 的一排、随机一条小贴士） | `src/components/chat/welcome-hero.tsx`（`WelcomeHero`、`WelcomeTip`）、`src/components/chat/quick-actions.tsx`（`BigCard`、`SkillBar`）；选 AI 的一排照 `docs/images/workspace-light.png` 里的样子（只借样子） |
| `src/retainnote/ai/panel/Transcript.tsx` 的 `workIcon`、`ai-panel.css` 的 `.ai-work`（每段过程收成一个可点的胶囊，前面的图标按做了什么换：思考、命令、改文件、读、计划） | `docs/images/office-light.png` 里「Thought」「Ran 6 commands」的样子（只借样子） |
