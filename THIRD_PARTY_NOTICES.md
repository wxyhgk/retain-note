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
| `tests/ai-live-title.test.ts` | `packages/session-ui/src/message/paced-text-machine.test.ts`（分段显示的几条） |
| `src/retainnote/ai/panel/question-keys.ts`（`questionKey`） | `packages/app/src/session/requests/question-keys.ts` |
| `src/retainnote/ai/panel/tool-output.ts`（`stripAnsi`、`linkSegments`） | `packages/session-ui/src/tools/ansi.ts`、`packages/session-ui/src/components/link-segments.ts` |
| `src/retainnote/ai/panel/copy-button.tsx` | `packages/session-ui/src/components/copy-machine.ts` |
| `src/retainnote/ai/panel/Items.tsx`（`UserText`，长消息折叠） | `packages/session-ui/src/message/message-content.tsx`（`UserMessageFold`）、`components/message-part.css` |
| `src/retainnote/ai/panel/Transcript.tsx`（⌘⌥[ ⌘⌥] 跳到上一句/下一句） | `packages/app/src/session/commands/use-session-commands.tsx`（只借思路） |
| `src/retainnote/ai/panel/TurnChrome.tsx`（`SwitchRow`，换了模型的那条线） | `packages/session-ui/src/timeline-next/separator.tsx`（只借样子） |
| `src/retainnote/ai/panel/TurnChrome.tsx`（`AnswerDetails`，回答下面的 AI · 模型 · 用时 · tok/s） | `packages/session-ui/src/message/message-content.tsx`（只借样子） |
| `src/retainnote/ai/panel/item-base.tsx`（`Diff`：每个文件自己展开、改动上下各一行、行号、新建/删除）、`ai-panel.css` 里的 `.ai-diff*` | `packages/session-ui/src/timeline-next/tools/patch.tsx`、`packages/session-ui/src/components/session-review.css`（只借样子；比对是自己写的，`tool-output.ts` 的 `fileDiff`） |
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
| `src/retainnote/ai/panel/Shimmer.tsx`、`src/retainnote/ai/ai-panel.css` 里的 `.ai-shimmer*` | `packages/client/ui-primitives/src/TextShimmer.tsx`、`TextShimmer.module.css` |
| `src/retainnote/ai/panel/activity/rows.tsx` 的 `ThoughtRow`（打开的思考：一段自己的高度，在里面滚）、`ai-panel.css` 里的 `.ai-thought-*` | `packages/client/ui-chat/src/client/chat/ReasoningRow.tsx`、`ReasoningRow.module.css` |
| `src/retainnote/ai/panel/question-keys.ts`（`permissionKey`、`compositionGuard`、`recommended`） | `packages/client/ui-approval/src/client/ApprovalCard.tsx`、`packages/client/ui-primitives/src/keyboard-composition.ts`、`packages/client/ui-user-questions/src/client/QuestionComposer.tsx`（`parseRecommendedLabel`） |
| `src/retainnote/ai/panel/tool-output.ts`（`planChanges`） | `packages/client/ui-tool/src/client/tool/models/todo-diff-model.ts` |
| `src/retainnote/ai/panel/copy-button.tsx` | `packages/client/ui-primitives/src/use-clipboard-copy.ts` |
| `src/retainnote/ai/panel/Transcript.tsx`（`SaidRail`）、`src/retainnote/ai/ai-panel.css`（`.ai-rail*`） | `packages/client/ui-chat/src/client/chat/TurnNavigator.tsx`、`TurnNavigator.module.css` |
| `src/retainnote/ai/ai-panel.css`（旧回答的操作按钮悬停才显示） | `packages/client/ui-chat/src/client/chat/MessageIconActions.module.css` |
| `src/retainnote/ai/panel/turn-words.ts`（`durationParts`、`perSecond`、`shortTokens`、`cacheHitPercent`） | `packages/client/ui-chat/src/client/chat/message-chrome.ts`（`formatRunDuration`、`formatTokensPerSecond`）、`token-format.ts`（`formatTokens`、`formatCacheHitPercent`） |
| `src/retainnote/ai/panel/TurnChrome.tsx`（`RunningClock`、`UsagePill`）、`ai-panel.css` 里的 `.ai-turn-number`、`.ai-running-clock`、`.ai-usage-*` | `packages/client/ui-chat/src/client/chat/TurnProcessNodeView.tsx`、`RunningStatus.tsx`、`TurnUsagePanel.tsx` 和它们的 `.module.css` |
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

## Tailwind CSS Typography

<https://github.com/tailwindlabs/tailwindcss-typography>（`@tailwindcss/typography`），MIT License。`src/retainnote/ai/ai-prose.css`（AI 回答的排版）的字号、行高和各种间距照它的 `prose-sm`（侧栏）和 `prose`（「AI 问答」整页）的默认值：段落之间、列表的缩进和项之间、标题上下的空、行内代码的大小、表格格子的内边距；颜色、字重、圆角用 RetainNote 自己的。没有用这个包本身。

```
MIT License

Copyright (c) Tailwind Labs, Inc.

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

<https://github.com/spacering-net/codeg>（2026-11-29 的 main），Apache License 2.0（<https://www.apache.org/licenses/LICENSE-2.0>）。`agent-panel-layout.tsx` 和 AI 面板的执行过程时间线（`src/retainnote/ai/panel/activity/`）是搬过来改的（文件开头写着出处），各家 AI 的图标是原样搬来的；其余只借了样子和做法，照 RetainNote 自己的写法重写。颜色换成 RetainNote 的黑白灰，界面里不用它的名字和标志。许可全文在本节末尾。

| RetainNote 里的文件 | codeg 里的来源 |
|---|---|
| `src/retainnote/ai/panel/Welcome.tsx`、`src/retainnote/ai/ai-panel.css` 的 `.ai-welcome*`（没说话时的问候、快捷操作的大卡片和一排小条、选 AI 的一排、随机一条小贴士） | `src/components/chat/welcome-hero.tsx`（`WelcomeHero`、`WelcomeTip`）、`src/components/chat/quick-actions.tsx`（`BigCard`、`SkillBar`）；选 AI 的一排照 `docs/images/workspace-light.png` 里的样子（只借样子） |
| `src/retainnote/ai/logos/agents/*.svg`、`agent-logos.ts`（各家 AI 程序的图标：pi、OpenCode、Gemini、Cline、Kimi、Grok、Cursor……；`LICENSE` 是 codeg 的） | `docs/images/agents/*.svg`（原样搬来） |
| `src/retainnote/shell/dialogs/agent-panel-layout.tsx`（设置里每家 AI 一张卡片：`AgentPanelGroup`、`AgentPanelCard`、`AgentPanelSaveBar`），用在 `ModelsSettings.tsx`、`DeepSeekAccountSettings.tsx` | `src/components/settings/agent-panel-layout.tsx`（搬过来改的） |
| `src/retainnote/ai/panel/activity/model.ts`（每一步的状态、做了什么、对着什么；连着的读和搜索、连着的命令合成一行；一轮的步数、失败和后来重做成功的、中断；思考的标题） | `src/lib/activity/status.ts`、`group.ts`（`groupActivitySteps`）、`summarize.ts`（`summarizeActivity`、`retrySignature`）、`thought.ts`（`thoughtTitle`、`thoughtBodyWithoutTitle`）、`exit-meaning.ts`、`describe-tool-call.ts`（照着改写，用 RetainNote 的对话条目） |
| `src/retainnote/ai/panel/activity/ActivityTimeline.tsx`（`ReplyView`：一轮的胶囊、时间线、收起的脚、「N 次失败」链到第一个失败）、`src/retainnote/ai/panel/turn-layout.ts`（一轮一个回复；最新一轮开着，说下一句时以前的都收起；步骤后面没有回答的不能收；中间说的话在时间线上，最后的回答在下面） | `src/components/message/activity/activity-timeline.tsx`（`ActivityTimeline`、`StepView`、`ToolStepView`）、`src/components/message/completed-turn-content.tsx`（`CompletedTurnContent`）、`src/components/message/message-list-view.tsx`（`advanceReplyFold`，只借规则） |
| `src/retainnote/ai/panel/activity/activity-row.tsx`、`activity-header.tsx`、`timeline-foot.tsx`、`rail-icon.tsx`、`detail-box.tsx`、`step-visuals.tsx`、`disclosure-store.ts`、`use-live-elapsed.ts`、`activity-context.ts` | `src/components/message/activity/` 里的同名文件（`ActivityRow`、`RowChevron`、`RowFigure`、`ActivityMembers`、`ActivityHeader`、`TimelineFoot`、`RailIcon`、`TurningRing`、`RailDot`、`DetailBox`、`CopyAction`、`toolIcon`、`StatusFigure`、`ToolFigure`、`DiffFigure`、`ApprovalChip`、`useDisclosure`、`useLiveElapsed`），`result-body.tsx`（`ResultBody`）、`fold-back.ts`（`useFoldBack`）；搬过来改的：Tailwind 的类换成 `ai-panel.css` 里的类，next-intl 换成 `t()`，OverlayScrollbars 换成普通的滚动 |
| `src/retainnote/ai/panel/activity/rows.tsx`（思考、步骤之间说的话、读取/搜索/抓取和它们的「查看」组、命令和「运行了 N 条命令」组、改文件、其他工具、计划、挂在时间线上的卡片） | `src/components/message/activity/rows/thought-row.tsx`、`hosted-row.tsx`（`HostedRow`、`NoteRow`）、`explore-rows.tsx`、`command-rows.tsx`、`edit-row.tsx`、`generic-row.tsx`、`plan-row.tsx`（搬过来改的） |
| `src/retainnote/ai/ai-panel.css` 的 `.activity-*`、`.rail-*`、`.turning-ring*`（时间线的竖线、圆环、间距、虚线、详情框、胶囊） | `src/app/globals.css` 的「Activity timeline」一节和它的颜色变量（照着改成 RetainNote 的变量） |
| 时间线上的字（执行过程、进行中、{count} 步、{count} 次失败，已恢复、{count} 次中断、思考、查看、读取、抓取、命令、运行了 {count} 条命令、全部通过、编辑、新建、更新了计划、收起、已批准一次、等你处理、无匹配、命令不存在……） | `src/i18n/messages/zh-CN.json` 的 `Folder.chat.activity` |
| `src/retainnote/ai/ai-prose.css` 的 `.ai-code.is-headed`、`.ai-code-head`，`ai-streamdown.tsx` 的 `Code`（回答里的代码块是一张卡片：顶上一条，左边语言、右边复制，代码贴在下面）；`.ai-table-scroll`（表格是一张圆角卡片，表头淡底、行之间细线）；行内代码折行时每段各自带圆角（`box-decoration-break: clone`） | `src/app/globals.css` 的 Streamdown 部分（`[data-streamdown="code-block"]`、`code-block-header`、`table-wrapper`、`inline-code`；只借样子和做法） |
| `src/retainnote/ai/panel/TeamCard.tsx`、`team.ts`、`ai-panel.css` 的 `.ai-team*`（子 AI 卡片：每个子 AI 一行，状态、正在做的那一步、用时、用量，打开它的对话、停下它，等你批准时去批准，出错时说出了什么事、重试） | `src/components/message/activity/rows/delegation-rows.tsx`（`DelegationRow`）、`src/components/message/delegation-status-badge.tsx`（只借样子和状态的分法，照 RetainNote 的写法重写） |
| `src/retainnote/server/ai/delegation-tools.mjs` 的 `get_delegation_status` 的 `waitMs`（等到有一个结束、或在等作者处理时返回，最多 60 秒）、`packages/agents/delegation-manager.mjs` 的 `wait` | `src-tauri/src/acp/delegation/tool_schema.json` 的 `wait_ms`（只借做法） |
| `src/retainnote/shell/ChatList.tsx` 的 `nestDelegated`、`TeamUnder`（子 AI 的对话收在发起它的对话下面） | 侧栏里子会话嵌在父会话下面的做法（只借做法） |
| `src/retainnote/ai/panel/FileView.tsx`、`file-view-state.ts`、`ai-panel.css` 的 `.ai-file-*`（对话里点文件：在对话所在的地方只读地打开，自己的 ← 历史；源码带行号高亮、要看的那一行滚到中间；改过的文件看改动；头上文件名醒目、文件夹淡、先截文件夹）；`activity/rows.tsx` 的 `PathLabel`（步骤里的路径能点） | `src/components/files/file-viewer-drawer.tsx`（`FileViewerDrawer`、`FileViewerBody` 的历史）、`file-document-view.tsx`（`SourceView`：行号、滚到第几行；太大的不画）、`src/components/message/activity/file-header.tsx`（`FileHeader`）、`src/lib/activity/format.ts`（`splitPathForDisplay`）；只借做法和样子，照 RetainNote 的写法重写（读文件走 RetainNote 自己的服务器：`server/ai/chat-file-view.mjs`） |

```
                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright [yyyy] [name of copyright owner]

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
```

## Open Vetta

<https://github.com/openvetta/open-vetta>（2026-11-27 的 main，`b542bf7`），Apache License 2.0（<https://www.apache.org/licenses/LICENSE-2.0>，全文见上面 codeg 一节末尾）。`ThinkingWindow.tsx` 是搬过来改的（Tailwind 的类换成我们的 CSS，只放思考的最后一段）；其余只借了样子和做法（还有设置页的做法），照 RetainNote 自己的写法重写，颜色用 RetainNote 的（只加了绿和黄）。每个文件开头写着出处。

| RetainNote 里的文件 | Open Vetta 里的来源 |
|---|---|
| `src/retainnote/ai/panel/ThinkingWindow.tsx`、`ai-panel.css` 的 `.ai-thinking*`（正在思考时三行高的小窗，跟到最新、上下渐隐） | `packages/theme-ui/src/chat/LiveThinkingView.tsx`（搬过来改的） |
| `src/retainnote/ai/panel/Items.tsx` 的 `TroubleIcon`、`ai-panel.css` 的 `.ai-failed-icon`（出错的卡片：一类错一个图标，不用红块） | `apps/desktop/src/renderer/domains/conversation/components/blocks/ErrorBlock.tsx`（`ICON_BY_KIND`）、`packages/theme-ui/src/chat/MessageBlockSegmentsView.tsx`（`ErrorBlockView`） |
| `src/retainnote/ai/panel/ToolItems.tsx` 的 `Plan` 每项前的图标 | `packages/theme-ui/src/chat/ProgressGroupView.tsx`（`ProgressGroupRowStatus`） |
| `src/retainnote/design.css` 的 `--success`、`--warning`（状态只用绿、黄、红三种颜色） | `apps/desktop/DESIGN.md` §1.3（只借做法） |
| `src/retainnote/shell/dialogs/settings-registry.ts`（设置的几页和每张卡片登记在一处：卡片属于哪一页、叫什么、搜什么词能找到；旧的设置名字落在哪一页的哪张卡片） | `apps/desktop/src/renderer/domains/settings/registry.ts`（`SETTINGS_TABS`、`SETTINGS_SECTIONS`：一个标签页和它里面的各节，⌘K 搜到一节、`/settings/$tab?section=<id>` 打开到那一节） |
| `src/retainnote/shell/dialogs/settings-parts.tsx` 的 `SettingRow`、`SettingsGroup`（设置里的一行：左边图标和短名字、右边开关；几行放在一个圆角框里，中间一条细线） | `packages/theme-ui/src/settings/SettingChrome.tsx`（`SettingRow`、`SettingSection`，只借了样子和做法；说明改放在名字旁的 ⓘ 里） |
| `src/retainnote/shell/dialogs/SettingsDialog.tsx` 的 `usePointedCard`（打开到某张卡片时滚过去、框一下） | `apps/desktop/src/renderer/domains/settings/components/settings-highlight.css`（`.setting-section-breathe`，只借了做法） |
| `src/retainnote/ai/panel/FileView.tsx`（面板宽时文件开在对话旁边一栏、窄时盖在对话上；头上一行：文件名、在 Finder 中显示、关上） | `apps/desktop/src/renderer/shared/hooks/useRendererMarkdownModel.ts`（`onOpenFile`：宽屏开在右边的内嵌预览、窄屏弹层）、`packages/theme-ui/src/file-preview/FilePreviewView.tsx`（头上一行的按钮；只借做法） |

Open Vetta 的 NOTICE：

```
Open Vetta
Copyright 2026 Vetta

This product includes software developed at Vetta (https://www.openvetta.com).
```

## TextFold

<https://github.com/chenxiachan/textfold>（2026-11-29 的 main，`a6fc690`），Apache License 2.0（<https://www.apache.org/licenses/LICENSE-2.0>，全文见上面 codeg 一节末尾）。AI 面板的「回答折叠」照它做：把一条回答按层级折短，看到的永远是 AI 的原话（规则折）或标明「AI 概括」（模型折）。每个文件开头写着出处。

| RetainNote 里的文件 | TextFold 里的来源 |
|---|---|
| `packages/answer-text/fold.ts`、`sentences.ts`、`rules.ts` 的客套话两条（切块、断句、`worthFolding`、五个层级；中文的「最像结论的一句」、按标点在字数预算内截要点、主题、目录行和脚注、开头的虚词和序数） | `plugins/textfold/hooks/fold.ts`（搬过来改的：切块换成我们自己的 Markdown 解析）、`textfold/ladder.py`（`local`、`_claim_sentence`、`cjk_takeaway`、`cjk_topic_span`、`is_apparatus`、`head_words`、`BUDGET`、`CJK_BUDGET`，用 TypeScript 重写） |
| `packages/answer-text/test/fold.test.ts` | `plugins/textfold/tests/fold.test.ts`（层级换成我们的）、`tests/test_cjk.py` |
| `packages/answer-text/fold-model.ts`、`src/retainnote/server/ai/answer-folds.mjs`（问便宜的模型：每段编号的句子、要回的 JSON、提示词里的规则；读回来的检查） | `textfold/ladder.py`（`prompt_for`、`SCHEMA`、`assemble`、`clean`、`locate`，用 TypeScript 重写，从论文的一节改成 AI 的一条回答） |
| `src/retainnote/ai/panel/AnswerFold.tsx`、`answer-fold-state.ts`、`chat-find.ts`（`foldedPartOf`）、`FindBar.tsx`、`ai-panel.css` 的 `.ai-fold-*`（点一段原地展开、点标题展开一节；每条回答下面的分段层级条和跟着走的 thumb；⌘ / Ctrl 加滚轮、双指捏合围绕指针连续缩放、停下吸附到近的一级；换级时留下的块从原位置滑过去、新的淡入、没了的原地淡出、高度跟着变；⌘F 跳到折掉的原文时那一段原地展开） | `textfold/web/reader.js`（`toggleUnit`、`localLevel`、点击段落的处理、`zoombar` 和 `zthumb`、`posAt`、`zoomBy`、`release`、`settle`、gesture 事件、`stepTo` 里找到折掉的字时展开那一段；按块重写，不是按词）、`textfold/web/reader.css`（`.zoombar`、`.zthumb`、`.u.local-open` 的样子）、`plugins/textfold/hooks/register.tsx`（回答下面的那行）、`plugins/pi-textfold/extension/level.ts`（Alt+1…5，只借做法） |

TextFold 的 NOTICE：

```
TextFold (formerly PaperFold)
Copyright 2026 Xia Chen

This product includes software developed by Xia Chen
(https://github.com/chenxiachan/textfold), licensed under the Apache License,
Version 2.0 (see LICENSE).

It includes the fonts Inter and Source Serif 4 (SIL Open Font License 1.1, in web/vendor/fonts), KaTeX
(MIT License, in web/vendor/katex), Mermaid (MIT License, in web/vendor/mermaid) and PDF.js (Apache License 2.0,
in web/vendor/pdfjs; its decoders in web/vendor/pdfjs/wasm, each with its licenses there: JBIG2 from PDFium, BSD;
OpenJPEG, BSD 2-Clause; qcms, MIT), kept with TextFold so that its pages ask no other server for anything.

Its browser extension includes Defuddle (MIT License, with temml and mathml-to-latex, MIT License; changed as
tools/defuddle/build.mjs says, in extension/vendor/defuddle) and Readability (Apache License 2.0, in
extension/vendor/readability).


Papers and their licenses

The license covers TextFold's source code only. Papers read with TextFold, and the levels, links,
translations and pages made from them, remain under the licenses their authors chose. Whoever stores,
shares or publishes that content is responsible for respecting those licenses.
```

## Ramet

<https://github.com/nsjsv/Ramet>（2026-11-12 的 main，`abdad24`），GNU Affero General Public License v3.0（<https://www.gnu.org/licenses/agpl-3.0.html>）。作者允许把它的代码拿进 RetainNote。下面这些是照它的代码改写的（每个文件、函数旁写着 `From Ramet: <它里面的路径>`），按 RetainNote 的编辑器、Markdown 读写和界面重写。

| RetainNote 里的文件 | Ramet 里的来源 |
|---|---|
| `packages/markdown/plugins/note-colors.mjs`（九种颜色、写进 Markdown 的浅色色值） | `packages/shared/src/md-dialect/colors.ts` |
| `packages/markdown/plugins/remark-inline-marks.mjs` 的 `==…==`（`splitEquals`、`pairEquals`） | `packages/shared/src/md-dialect/inline.ts`（`pairEqualsHighlight`） |
| `packages/editor-kit/color-marks.ts`、`inline-marks.ts` 的 `text_color`（文字颜色、背景颜色） | `packages/web/src/editor/color-marks.ts` |
| `packages/editor-kit/typing/smart-input.ts` 的 `==` | `packages/web/src/editor/color-marks.ts`（`highlightInputRule`） |
| `packages/editor-kit/blocks/toc-block.ts`（`[TOC]` 目录块） | `packages/web/src/editor/toc.ts` |
| `plugins/embed/embed.mjs`（`embedTarget`：链接是网页、网站的播放器还是音视频文件） | `packages/web/src/editor/embed-url.ts`、`packages/web/src/editor/embed.ts` |
| `src/retainnote/common/shortcuts.ts`（快捷键列表和绑定用同一份名字） | `packages/web/src/editor/shortcuts.ts`（只借做法） |
| `src/retainnote/pages/header/PageCover.tsx`（封面：图库 / 本页图片 / 链接，调整位置、保存位置）、`src/retainnote/pages/header/cover-position.ts`（`draggedY`） | `packages/web/src/PageCover.tsx` |
| `src/retainnote/pages/header/covers.ts`（图库的名字） | `packages/web/src/covers.ts` |
| `src/retainnote/pages/header/covers/`（12 张封面和缩略图，原样复制；`NOTICE.txt` 写着每张的作者和出处，都是 CC0 1.0，见下） | `packages/web/public/covers/` |
| `src/retainnote/pages/header/EmojiPicker.tsx`（emoji-mart 选择器：按需载入、颜色跟着弹层；改用系统 emoji 字体，不用 Twemoji 的图） | `packages/web/src/EmojiPicker.tsx` |
| `src/retainnote/pages/header/emoji-search.ts`（`hexKey`、`suffixes`、`addZhKeywords`：中文搜 emoji） | `packages/web/src/emoji-search.ts` |
| `src/retainnote/pages/header/emoji-zh.json`（emoji 的中文名和标签，原样复制，见下） | `packages/web/src/emoji-zh.json`（Ramet 的 `scripts/build-emoji-zh.mjs` 从 emojibase-data 17.0.0 的 `zh/compact.json` 生成） |
| `tests/page-look.test.ts` 的中文搜索部分 | `packages/web/src/emoji-search.test.ts` |
| `src/retainnote/shell/sidebar-edge.ts`、`shell/sidebar-sizes.ts`、`page/retainnote-page.css` 的 `.sidebar-resizer`、`.sidebar-zone`、`.sidebar-peek`（左栏拖动改宽、折起后从左边缘滑出、⌘\） | `packages/web/src/App.tsx`（`SIDEBAR_WIDTH_KEY`、`startSidebarResize`、悬停预览）、`packages/web/src/styles/sidebar.css` |
| `src/retainnote/state/recent-pages.ts` 的 `recentAmong`、`renameRecent`，`shell/dialogs/QuickFindDialog.tsx` 的「最近打开」 | `packages/web/src/recent-pages.ts`、`packages/web/src/editor/mention-sources.ts` |
| `src/retainnote/shell/dialogs/TemplatePicker.tsx`（从模板新建：「我的模板」「内置模板」两组，每行名字和一句说明，忙着时别的行不能点，出错写在下面；搜索、预览、复制为我的模板是 RetainNote 加的） | `packages/web/src/TemplatePicker.tsx` |
| `src/retainnote/server/articles/templates.mjs` 的内置模板、`builtin-templates/`（周报、读书笔记、项目计划照它改写，其余三个是 RetainNote 写的） | `packages/web/src/templates-builtin.ts` |
| `src/retainnote/pages/tree/PageTree.tsx` 的双击改名 | `packages/web/src/PageTree.tsx`（`renamingId`、`rename-input`；只借做法，改名走 RetainNote 改页头标题的那条路） |
| `src/retainnote/server/articles/ai-columns.mjs`（数据库的 AI 列：告诉 AI 的话、给它一行的哪些东西、回答压成一行、模型拒绝时不再问后面的行） | `packages/server/src/ai-prop.ts` |
| `src/retainnote/editor/database/database-ai.tsx` 的 `AiColumnSettings`（AI 列的设置：要求、填空白行、全部重新生成、自动更新） | `packages/web/src/collection/ai-prop-settings.tsx` |
| `src/retainnote/editor/move-blocks.ts`（把块移到另一页：先写进那一页、再从这一页拿走；页面块不进它自己的页；落点的页面块框起来）、`src/retainnote/wiring/move-blocks.ts`（`createBlockMoves`）、`src/retainnote/common/block-drop.ts`（页面树问有没有块在拖、那一页收不收） | `packages/web/src/editor/page-drop.ts`（`moveBlockToPage`、`blockDragTarget`、`setPageRefHighlight`；Ramet 搬的是 Yjs 文档里的节点，这里搬的是 Markdown，连同用到的文件） |
| `src/retainnote/editor/touch-handles.ts`（触屏的块手柄：点开菜单，按住约半秒后拖；拖之前手指动了就不算；监听挂在 window 的捕获阶段、不捕获指针；手指下面跟着块的副本；拖完不弹菜单）、`src/retainnote/common/touch-gestures.ts`（`LONG_PRESS_MS`、`MOVE_CANCEL_PX`） | `packages/web/src/editor/block-touch.ts`（Ramet 自己搬块；这里把手指的移动变成拖放事件，交给鼠标拖动那一套） |
| `packages/editor-kit/blocks/table-edges.ts`、`blocks.css` 的 `.is-bleeding`（宽表格的滚动层伸到编辑区两边、表格左边和正文对齐） | `packages/web/src/editor/bleed.ts`（`trackBleed`）、`packages/web/src/editor/table-scroll.ts`、`packages/web/src/styles/table.css` 的 `.table-scroll` |
| `packages/editor-kit/blocks/table-grow.ts`（表格底边、右边的「+」条：点一下加一行 / 一列，拖动加多行 / 多列、往回收末尾的空行空列，拖动时的预览；`growRows`、`growCols`、`shrinkableRows`、`shrinkableCols`；最后一格 Tab 加一行）、`blocks.css` 的 `.table-grow-*` | `packages/web/src/editor/table-grow.ts`、`packages/web/src/editor/table-ops.ts`、`packages/web/src/editor/table-nav.ts`、`packages/web/src/styles/table.css` |
| `src/retainnote/editor/code-wrap.ts`（代码块的「换行」：按钮、`aria-pressed`、只读时只改这一眼；这里存成围栏上的 `wrap`） | `packages/web/src/editor/code-view.ts`（`wrap` 属性） |
| `src/retainnote/common/keyboard-inset.ts`（`keyboardInset`、`trackKeyboardInset`：屏幕键盘的高度写成 `--kb`，键盘收起后把页面滚回去；放大时不算键盘是这里加的）、`tests/touch.test.ts` 的键盘部分 | `packages/web/src/viewport.ts`、`packages/web/src/viewport.test.ts` |
| `src/retainnote/page/touch.css`（页面高度减 `--kb`；输入框 16px；放大命中区、不放大图标；悬停才有的按钮在触屏上常显）、`src/retainnote/editor/database/database.css` 末尾的触屏部分 | `packages/web/src/styles/mobile.css` 和各样式表里的 `@media (hover: none)` |
| `public/retainnote.webmanifest`（添加到主屏幕；没有照搬它的 `sw.js`） | `packages/web/public/manifest.webmanifest` |
| `packages/markdown/callouts/callouts.mjs`（Obsidian 的提示块种类和别名、`+` / `-` 折叠标记、标记那一行的标题）、`packages/editor-kit/blocks/callout-block.ts`（提示块的头：图标换种类、标题在原处改、能折叠的箭头；折叠只在本机）、`packages/markdown/plugins/remark-callouts.mjs` | `packages/web/src/editor/callout.ts`、`packages/web/src/editor/fold-state.ts`（Ramet 按块 id 记在 localStorage；RetainNote 的块没有 id，按种类和标题记，和标题折叠记在一处） |
| `plugins/bookmark/link-mention.ts`（提及：行内的网站图标加标题、一次访问里只问一次、粘贴网址时的「提及」）、`plugins/bookmark/preview.mjs` 的 `createLinkMeta`、`pageIcon`（读网页的图标、读到的存一天读不到的存十分钟、每次跳转重新查地址） | `packages/web/src/editor/link-mention.ts`、`link-meta.ts`、`link-paste.ts`，`packages/server/src/link-preview.ts`（Ramet 存的是 `<a data-mention>`，这里是带 title 的普通 Markdown 链接，标题写进链接的字；图标由服务器读成 `data:` 地址） |
| `packages/editor-kit/blocks/list-drop.ts`（拖到列表项那一行：上三分之一前面、下三分之一后面、中间下一级；自己的线，下一级时缩进；一步撤销） | `packages/web/src/editor/list-drag.ts`（Ramet 的列表顶层每项一块；这里是普通的 Markdown 列表，图片这类块放进那一项自己的内容） |
| 点最后一块下面接着写（RetainNote 已有：`packages/editor-kit/blocks/block-keys.ts` 的 `writeAtEnd`） | `packages/web/src/editor/blank-click.ts`（对照过，没有搬代码） |

封面图（`src/retainnote/pages/header/covers/`）：照片来自 Wikimedia Commons（最初发布在 Unsplash），作者以 CC0 1.0 Universal（<https://creativecommons.org/publicdomain/zero/1.0/>）放弃了权利；Ramet 缩放并转成了 WebP。每张的作者和原图地址在同一文件夹的 `NOTICE.txt` 里。

emoji 的中文词（`src/retainnote/pages/header/emoji-zh.json`）取自 emojibase-data（<https://github.com/milesj/emojibase>，MIT License，Copyright (c) Miles Johnson），它的中文名和标签来自 Unicode CLDR（Unicode License v3，<https://www.unicode.org/license.txt>）。

emoji 选择器用 npm 包 emoji-mart 5.6.0 和 @emoji-mart/data 1.2.1（<https://github.com/missive/emoji-mart>，MIT License，Copyright (c) Missive），随 RetainNote 安装，不从网上取；emoji 用系统字体画，没有用 Twemoji 的图。

## Kettu

<https://github.com/KettuAI/Kettu>（2026-12-05 的 main，`c60518f7`），Copyright (C) 2026 Amigoer，GNU Affero General Public License v3.0（<https://www.gnu.org/licenses/agpl-3.0.html>）。作者允许把它的代码拿进 RetainNote（它 `src/renderer/src/components/affect/` 下的 affectUI 另有许可，没有拿）。下面这些是照它的代码改写的（旁边写着 `From Kettu: <它里面的路径>`）。

| RetainNote 里的文件 | Kettu 里的来源 |
|---|---|
| `src/retainnote/ai/panel/tool-output.ts` 的 `ansiRuns`（命令输出按颜色分段：六种颜色、粗、暗，别的转义丢掉）、`src/retainnote/ai/panel/activity/rows.tsx` 的 `Printed`（按段画成主题里的颜色） | `src/renderer/src/features/session/entries/shell.ts`（`ansiRuns`；Kettu 只留红、绿、暗、粗）、`entries/shell-block.tsx`（`Printed`） |
| `src/retainnote/ai/panel/word-diff.ts`（改动里一行改成另一行时标出改了的词） | 照 `src/renderer/src/features/session/markdown/diff-impl.tsx` 的样子（它用 @pierre/diffs 的 `lineDiffType: 'word'`）；配对和标记是 RetainNote 自己写的，没有搬代码 |
| `packages/answer-text/cjk-autolink.ts`（网址后面的 `**`、`)`、`~~` 在中文前面不算网址的） | `src/renderer/src/features/session/markdown/cjk-autolink.ts`（它又改自 micromark-extension-gfm-autolink-literal，MIT License，Copyright (c) 2020 Titus Wormer，许可写在文件开头） |
| `packages/answer-text/cjk-links.ts`（网址到中文标点、到粘着下一个网址的汉字断开；`trimLink`） | `src/renderer/src/features/session/markdown/glued-links.ts`、`cjk-plugin.ts` 的做法，`composer/chips.ts` 的 `trimLink`、`linkParts`（Kettu 到中文标点断开靠 `@streamdown/cjk`，这里没用它，自己断） |
| `packages/answer-text/inline-svg.ts`（直接写的 `<svg>` 变成代码块，边收边改） | `src/renderer/src/features/session/markdown/inline-svg.ts`、`code-fence.ts` |
| `src/retainnote/ai/drawings/svg-picture.ts`、`Drawings.tsx` 的 `SvgBlock`（SVG 画成 `<img>`、暗色下的白纸） | `src/renderer/src/features/session/markdown/svg-block.tsx` |
| `packages/ui/mermaid-render.ts`、`src/retainnote/ai/drawings/Drawings.tsx` 的 `MermaidBlock`（按需加载、strict、颜色、一张一张画、有上限的缓存、写到一半的占位、画不出时显示源码） | `src/renderer/src/features/session/markdown/mermaid-render.ts`、`mermaid-block.tsx`，分派照 `code-frame.tsx`（Kettu 用 `@streamdown/mermaid`，这里直接用 mermaid） |
| `src/retainnote/pages/visits.ts`（‹ › 能去的页面、最近的在前、删掉的跳过，一步跳到列表里的一页）、`src/retainnote/wiring/pages.ts` 的 `visited`（按页面现在的名字列出） | `src/renderer/src/app/history.ts`（`historyPlaces`、`goToPlace`）、`src/renderer/src/features/shell/place-title.ts`（名字跟着改名变：这里跟着页面列表） |
| `src/retainnote/shell/TopBar.tsx` 的 `HistoryButton`、`showPlaces`（按住约半秒、右键或 ↓ 列出页面，最后「全部历史…」；松手不再多走一步） | `src/renderer/src/features/shell/back-forward.tsx` |
| `src/retainnote/shell/dialogs/VisitsDialog.tsx`（全部历史：› 能去的、现在这页、‹ 能去的，打字筛） | `src/renderer/src/features/shell/history-dialog.tsx` |
| `src/retainnote/shell/dialogs/ShortcutsDialog.tsx`、`src/retainnote/common/shortcuts.ts` 的 `filterShortcuts`（快捷键一览：分组排成几栏，按名字或按键筛；表是 RetainNote 自己的 `shortcutGroups`，键是 ⇧⌘/） | `src/renderer/src/features/shell/shortcuts-dialog.tsx`、`src/renderer/src/features/shell/shortcuts.ts` |
| `src/retainnote/common/attention-notices.ts`（`clipMergedTitle`、`withNotice`、`attentionContent`：几个对话的提醒并成一条，名字按宽度截短）、`src/retainnote/wiring/ai-chat.ts` 的 `tell` | `src/renderer/src/app/attention-notices.ts` |
| `packages/office/bytes.ts`（认出 OLE2、有密码的 Office 文件） | `src/renderer/src/features/files/office-bytes.ts` |
| `packages/office/sheet-data.ts`、`sheet-layout.ts`、`sheet-parse.ts`、`sheet-worker.ts`（表格在 worker 里读成紧凑的数组；合并单元格、列宽行高、隐藏的表）、`src/retainnote/ai/panel/SheetView.tsx`（只画看得见的行列的表格、工作表的页签） | `src/renderer/src/features/files/sheet-data.ts`、`sheet-layout.ts`、`sheet-worker.ts`、`sheet-viewer.tsx`、`sheet-viewer.css`（图表没有搬；CSV、TSV 按 UTF-8 文本读是这里加的） |
| `packages/office/word.ts`（Word 画进 shadow root、字体的退路、文档里的链接）、`src/retainnote/ai/panel/WordView.tsx`（适应宽度、⌘ 加滚轮缩放） | `src/renderer/src/features/files/word-viewer.tsx`、`word-viewer.css`、`word-document.css`（缩放按钮没有搬） |
| `src/retainnote/ai/panel/file-peek-model.ts`（悬停卡片显示文件的哪一段、滚到哪里、读过的留一会儿）、`src/retainnote/ai/panel/FilePeek.tsx`（悬停在路径上的卡片） | `src/renderer/src/features/files/file-hover-model.ts`、`file-hover-cache.ts`、`file-hover-preview.tsx`（用 RetainNote 的 AnchoredCard 和代码着色；文件夹列出里面的文件是这里加的） |
| `src/retainnote/shell/dialogs/usage/model.ts`（本地的天、小时、周、月；趋势的柱子按 AI / 模型叠起来；热力图的四分位、连续天数、最多的星期几；一天里的小时、最忙的 9 小时） | `src/renderer/src/features/usage/model.ts`、`series.ts`（Kettu 按天汇总主机的行，这里用服务器按小时分好的用量） |
| `src/retainnote/shell/dialogs/usage/Trend.tsx`（趋势图：手写 SVG、图例开关、平均线、周末底色、「现在」线、悬停和方向键） | `src/renderer/src/features/usage/trend.tsx` |
| `src/retainnote/shell/dialogs/usage/plot.ts`、`chart.tsx`（量尺寸、刻度、圆顶的柱子；悬停框：Kettu 用 Base UI 的 Tooltip，这里是自己的固定定位框） | `src/renderer/src/features/usage/plot.ts`、`chart.tsx` |
| `src/retainnote/shell/dialogs/usage/Activity.tsx`（近 53 周的热力图和下面的几项） | `src/renderer/src/features/usage/activity.tsx` |
| `src/retainnote/shell/dialogs/usage/TimeOfDay.tsx`（一天里各小时的柱子） | `src/renderer/src/features/usage/time-of-day.tsx` |
| `src/retainnote/shell/dialogs/usage/text.ts`（时段、日子、小时的说法） | `src/renderer/src/features/usage/text.ts` |
| `src/retainnote/shell/dialogs/usage/export.ts`（导出 CSV、JSON，CSV 的转义和防公式注入；Kettu 用桌面的保存框，这里由浏览器下载） | `src/renderer/src/features/usage/export.ts` |
| `src/retainnote/shell/dialogs/usage/usage.css`（图、图例、热力图、小时图的样式，换成 RetainNote 的颜色和尺寸） | `src/renderer/src/features/usage/usage.css` |
| `tests/usage-charts.test.ts` | 照上面这些写的测试（Kettu 不测界面） |
| `src/retainnote/ai/panel/queue-undo.ts`（排队的话 × 删掉后几秒内能撤销、⌘Z 也行、放回原来的位置；过了时间才放掉它的图片） | `src/renderer/src/features/session/queue-undo.ts`（Kettu 的队列在主机上，这里在面板里） |
| `src/retainnote/ai/panel/ComposerGrip.tsx`、`composer-size.ts`（拖输入框上沿改高度、↑↓ 一步、Home 或双击恢复自动、记在浏览器里；和「展开」一起用） | `src/renderer/src/features/session/composer/resize-grip.tsx`、`composer/box-height.ts`、`src/renderer/src/stores/composer-height.ts` |
| `src/retainnote/ai/panel/ColumnGrips.tsx`、`column-width.ts`、`ai-panel.css` 的 `.ai-column-grip`（AI 问答里对话那一栏两边的把手，拖一边另一边对称跟着，双击恢复，记在浏览器里） | `src/renderer/src/features/session/thread-width-grips.tsx`、`src/renderer/src/stores/thread-width.ts`、`src/renderer/src/styles/session.css` 开头 |
| `src/retainnote/ai/panel/message-time.ts`（说话的时间：刚刚、12 分钟前、10月3日 14:05；一个每半分钟走一次的钟） | `src/renderer/src/features/session/entries/message-actions.tsx`（`Came`，只借了想法）、`src/renderer/src/lib/use-now.ts`（`makeClock`） |
| `src/retainnote/ai/panel/plan-diff.ts` 的 `planDiff`（两版计划逐行比，没改的行数一数）、`PlanCard.tsx`（批准计划的卡片：先看改了什么、整个计划、复制、按 AI 给的选项走） | `src/renderer/src/features/session/entries/plan-diff.ts`（原样）、`entries/plan-card.tsx`（逻辑；卡片的样子没用 affectUI 的 ApprovalCard） |

`word-diff.ts` 用 npm 包 diff 8.0.4（jsdiff，<https://github.com/kpdecker/jsdiff>，BSD 3-Clause License，Copyright (c) 2009-2015, Kevin Decker）的 `diffArrays` 比较两行的词。

2026-12-24 的另一组功能参考 [Kettu `712ca393`](https://github.com/KettuAI/Kettu/tree/712ca393160ecd07994de581984d8ad3b295f76a) 的行为和算法，沿用 RetainNote 的本地接口和界面。[逐项对照](docs/plans/kettu-reuse.md)列有上游文件、这里的实现和测试。该版本的许可证及例外见 [LICENSE](third_party/kettu/LICENSE) 和 [LICENSE-EXCEPTION](third_party/kettu/LICENSE-EXCEPTION)。未使用 affectUI。

| RetainNote 的功能 | Kettu 中对应的源文件（相对于 `src/`） |
|---|---|
| 只读文本解码、表格缩放、附件引用 | `agent-host/text-encoding/{decode,detect}.ts`、`shared/sheet-zoom.ts`、`renderer/src/features/files/{sheet-viewer.tsx,file-quote.ts}` |
| 会话查找、暂存草稿、阅读位置 | `renderer/src/features/session/find/{find-schedule,find-occurrences}.ts`、`shared/prompt-stash.ts`、`renderer/src/features/session/{reading-block,reading-position}.ts` |
| 子任务改动提示、下轮模型、交叉复核 | `shared/workflow.ts`、`agent-host/sessions.ts`、`agent-host/workflow/{engine,picks}.ts` |
| 发送回执、缓存命中率提示、终端查找 | `agent-host/sends.ts`、`shared/prompt-cache.ts`、`renderer/src/features/terminal/terminal-search.ts` |

第二轮参考同一版 Kettu `712ca393`，对应关系和行为差异见[第二轮移植记录](docs/plans/kettu-next.md)。未引入 affectUI。

| RetainNote 的功能 | Kettu 中对应的源文件（相对于 `src/`） |
|---|---|
| 附件版本核对、文本换行和外部编辑器 | `renderer/src/stores/files.ts`、`agent-host/files.ts`、`shared/editor-text.ts`、`renderer/src/features/files/code-editor-line-breaks.ts`、`renderer/src/features/files/open-in-editor-menu.tsx`、`main/editors.ts` |
| 表格公式、展开与搜索、提问筛选 | `shared/markdown-table-math.ts`、`renderer/src/features/session/markdown/maths.ts`、`shared/markdown-table-columns.ts`、`renderer/src/features/session/outline/filter.ts` |
| 多处批注与定位 | `shared/artifact-comments.ts`、`shared/artifact-document-anchors.ts`、`renderer/src/features/session/passage-range.ts`、`renderer/src/features/session/entries/reply-quote.ts`、`renderer/src/stores/file-reviews.ts` |
| 恢复文字队列、分工、撤销改问、上下文溢出 | `agent-host/sessions.ts`、`agent-host/roles/format.ts`、`renderer/src/app/actions.ts`、`agent-host/context-overflow.ts` |
| 运行时间预览、文件夹用量 | `shared/schedule.ts`、`renderer/src/features/usage/model.ts` |
| 工作表内嵌图表 | `shared/xlsx-preview.ts`、`shared/xlsx-read.ts`、`shared/artifact-sheet.ts`、`renderer/src/features/files/sheet-viewer.tsx` |
| 终端解析确认、命令标记与跳转 | `terminal-host/flow.ts`、`renderer/src/features/terminal/xterm-registry.ts`、`renderer/src/features/terminal/shell-integration.ts`、`shared/terminal-keys.ts` |

AI 问答工作区参考同一版 Kettu 的 `features/sidebar/activity-sidebar.tsx`、`features/session/session-view.tsx`、`features/shell/side-panel-area.tsx` 和 `features/split/split-view.tsx` 的交互方式。导航、消息、辅助面板和分屏均以 RetainNote 原有组件及本地接口实现，未引入 affectUI。

## OpenChamber

<https://github.com/openchamber/openchamber>（2026-12-07 的 main，`90d5c41`），MIT License，Copyright (c) 2025 Bohdan Triapitsyn。AI 部分（左栏的对话列表、面板里的对话、输入框和上方的卡片、面板顶栏）照它的 `packages/ui/src/components/session`、`components/chat` 画（2026-12-08，作者：「前端的 AI 部分直接抄 … openchamber」）：搬它组件的结构、Tailwind 类（换成 RetainNote 的 CSS 和颜色）、交互和小的纯函数，数据仍是 RetainNote 自己的（`@blog/agent-protocol/conversation.ts`），没有搬它的 OpenCode 客户端、store 和服务器。图标是 lucide 里最接近的。旁边写着 `From OpenChamber: packages/ui/src/<路径>`。

| RetainNote 里的文件 | OpenChamber 里的来源 |
|---|---|
| `src/retainnote/shell/ChatList.tsx`（左栏的对话列表：搜索框、＋、「…」显示方式；会折叠的分区和它们的标题、一行的样子、悬停时的「归档」（按住 ⇧ 是「删除」）、等你的标记放在悬停按钮旁边、选中的描边；置顶的文件夹就地展开、「显示更多」；空的时候） | `components/session/SessionSidebar.tsx`、`session/sidebar/SessionSidebarRows.tsx`、`sidebar/sessions/SessionNodeItem.tsx`、`SessionTimelineRowBody.tsx`、`SessionRowActions.tsx`、`sessionRowLayout.ts`、`components/session/SessionFolderItem.tsx`、`sidebar/shell/SidebarHeader.tsx`、`SidebarSearchEmptyState.tsx`、`sidebar/projects/SessionGroupSection.tsx`（Show more）（项目、工作树、GitHub、空间、定时任务这些 RetainNote 没有，没有搬；虚拟滚动没有搬，列表本来就短） |
| `src/retainnote/shell/chat-row-parts.tsx`（在做、失败、做完了没看的标记，等你批准、等你回答的标记，置顶的图钉，做了多久，快速归档，分区标题，日期标题，「显示更多」，搜索框） | `components/session/SessionActivityIndicator.tsx`、`SessionActivityDuration.tsx`、`SessionSearchInput.tsx`、`sidebar/sessions/sessionRowMarks.tsx`、`QuickSessionAction.tsx`、`collapsedActivityIndicator.tsx`、`sidebar/sessionSidebarHeaderPresentation.tsx`、`hooks/useShiftKeyHeld.ts`、`hooks/useDurationTicker.ts` |
| `src/retainnote/shell/chat-days.ts`（今天、昨天、日期的标题；几分钟前、几小时前；做了几分几秒） | `components/session/sidebar/timelineDates.ts`、`sidebar/utils.tsx`（`formatSessionCompactDateLabel`）、`components/session/sessionActivityDurationFormat.ts` |
| `src/retainnote/shell/chat-status.ts` 的 `activityOf`（折起来时显示最要紧的那个） | `components/session/sidebar/sessions/collapsedActivityState.ts` |
| `src/retainnote/shell/chat-seen.ts` 的 `markUnseen`、`chat-ui.tsx` 的「标为已读 / 标为未读」 | `components/session/SessionReadMenuItem.tsx`、`sessionReadActions.ts` |
| `src/retainnote/shell/shell.css` 的 `oc-actions-mask`、`oc-title-rest`、`oc-group-label` | `src/index.css` |
| `tests/chat-days.test.ts` | 照上面这些写的测试 |
| `src/retainnote/ai/panel/activity/activity-row.tsx`（一步一行：图标的位置鼠标移上去换成 ›、展开的那块左边一条能收起的细竖线）、`activity/rail-icon.tsx` 的 `RailIcon`、`activity/step-visuals.tsx`（各类步骤的图标）、`ai-panel.css` 的 `.activity-*` | `components/chat/message/parts/toolRow/ToolPartContent.tsx`、`toolRow/toolRowStyles.ts`、`message/parts/BlockLine.tsx`、`message/parts/toolPresentation.tsx`（`getToolIconName`）、`lib/theme/cssGenerator.ts` 的 tools 颜色 |
| `src/retainnote/ai/panel/activity/rail-icon.tsx` 的 `BusyDots` | `components/ui/busy-dots.tsx`、`busyDotPhase.ts` |
| `src/retainnote/ai/panel/activity/activity-header.tsx`（一轮的那一行）、`activity/timeline-foot.tsx`（还在做时的转圈） | `components/chat/engine/native/rows/turnFold.ts`、`rows/foldLine.ts` |
| `src/retainnote/ai/panel/activity/rows.tsx` 的 `ThoughtRow`（思考那一行） | `components/chat/message/parts/ReasoningPart.tsx`、`ReasoningBody.tsx` |
| `src/retainnote/ai/panel/PromptNavigator.tsx`（`PromptNavigatorRail` 右上角的跳转、`ScrollToBottomButton` ↓ 胶囊）、`ai-panel.css` 的 `.ai-rail*`、`.ai-latest*` | `components/chat/components/PromptNavigatorRail.tsx`、`components/ScrollToBottomButton.tsx`、`styles/typography.css`（`.oc-prompt-navigator`） |
| `src/retainnote/ai/panel/TurnChrome.tsx` 的 `RunningClock`（状态胶囊）、`AnswerDetails`（回答下面先说谁答的） | `components/chat/StatusRow.tsx`、`message/parts/WorkingPlaceholder.tsx`、`message/body/AssistantTurnFooter.tsx` |
| `src/retainnote/ai/panel/Items.tsx` 的 `User`、`SaidAt`（你说的话：右边的气泡，下面时间、回退、复制）、`Failed`（出错的卡片）、`Compaction` 和提示、停下的那一行；`ai-panel.css` 的 `.ai-bubble`、`.ai-user-actions`、`.ai-failed`、`.ai-notice`、`.ai-stop`、`.ai-compaction` | `components/chat/ChatMessage.tsx`、`message/body/UserMessageBody.tsx`、`SessionErrorNotice.tsx`、`engine/native/rows/timelineNotice.ts` |
| `src/retainnote/ai/panel/Composer.tsx`、`composer.css`（AI 面板的输入框：一个凸起的框，框顶的行（状态、目标、排队），附带的东西（标签、引用），输入，底栏左边附件、右边 AI / 模型 / 思考强度和圆形发送键；@ 和 / 的列表） | `components/chat/ChatInput.tsx`、`chat/composer/input/renderComposerForm.tsx`、`chat/composer/ui/ComposerFooter.tsx`、`ComposerActionButtons.tsx`、`ComposerAttachmentControls.tsx`、`ComposerContextRows.tsx`、`ComposerFloatingPanel.tsx`、`GlassPopupMotion.tsx`、`chat/ComposerStatusStrip.tsx`、`QueuedMessagesStrip.tsx`、`SessionGoalRow.tsx`、`CommandAutocomplete.tsx`、`FileMentionAutocomplete.tsx`、`FileAttachment.tsx`（`ActiveEditorFileSuggestion`）；样式照 `styles/design-system.css`（`.oc-surface-floating`、`.oc-composer-surface`、`.oc-action-disc`、`.oc-glass-popover`、`.oc-composer-row`、`.oc-tile`） |
| `src/retainnote/ai/panel/Docks.tsx`（`DockPanel`）、`AskingItems.tsx`（输入框上方的「需要权限」「AI 问你」）、`PlanCard.tsx`（放进它的面板） | `components/chat/PermissionDock.tsx`、`PermissionCard.tsx`（`PermissionActions`）、`FormDock.tsx`、`FormFieldControl.tsx`、`chat/composer/ui/ComposerFloatingPanel.tsx` |
| `src/retainnote/ai/panel/ModelMenu.tsx`（`EffortMenu`、模型按钮和选模型的框）、`AskAlso.tsx`（选 AI 的按钮） | `components/chat/ModelControls.tsx`、`components/model-picker/ModelPickerList.tsx` |
| `src/retainnote/ai/panel/AiPanel.tsx`（面板顶栏：标题和下面一行灰字、右边的图标按钮、用了多少上下文的圆圈） | `components/layout/Header.tsx`、`HeaderSessionActionsMenuItems.tsx`、`HeaderContextUsage.tsx`、`headerIconButtonClass.ts` |
| `src/retainnote/ai/panel/Welcome.tsx`（还没说话时） | `components/chat/ChatEmptyState.tsx`、`DraftPresetChips.tsx` |
| `src/retainnote/ai/panel/RetryNotice.tsx`（等待重试） | `components/chat/StatusRow.tsx`、`message/parts/WorkingPlaceholder.tsx` 的重试那一行 |

```
MIT License

Copyright (c) 2025 Bohdan Triapitsyn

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
