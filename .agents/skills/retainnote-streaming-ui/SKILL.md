---
name: retainnote-streaming-ui
description: 改 AI 面板的回答显示、流式输出、长对话、代码高亮、入场动画，或者用户说「回答越长越卡」「边回答边打字卡」「滚动掉帧」时用。讲怎么让每来一点新字只做一点点工作。只管只读的回答，不适用于正文编辑器（ProseMirror）。
---

# 流式回答和长对话怎么不卡

> 做法来自读 [acpira](https://github.com/hotic/acpira) 的源码（提交 `6d64d94`，MIT）：这里只写思路，没有搬它的代码；真要搬，先保留它的版权声明。没有运行过它。标「acpira：」的路径在它的仓库里。
> RetainNote 的现状是 2026-12-28 看的，动手前先核对那个函数还是不是这样；做完一条，就把它改到「已经有的」。

原则：**来一个字，只为这个字干活。** 已经画好的不重新解析、不重新画。先按 `retainnote-perf-method` 量基线。

## 按价值从高到低

### 1. 只解析还在变的末尾
- **现状**：`src/retainnote/ai/ai-streamdown.tsx` 的 `split` 每次文字变化都调 `displayBlocks`（`packages/answer-text/display-blocks.ts`），整篇重新解析。Node 单独量：8 千字约 24 毫秒，2 万字约 60 毫秒，超过一帧（不含渲染，合成文本）。
- **做法**：记住已经定型的前缀，新字只从那里往后解析；最后两块永远算没定型；只在空行之后、下一块明显是新起头时推进前缀。（acpira：`packages/ui/markdown/Prose.tsx` 的 `createLiveBlocks`）
- **必须退回整篇解析**：新字里有 `[^`（脚注）、`]:`（链接定义）、`\r`，或者文字不是在原来后面接着加的。
- **我们多出来的坑**：列表是按条拆块的，带序号和 `lastItem`；链接定义会附到每块后面；表格里的公式有掩码；`metas` 要和块一一对应。
- **测试**：拿各种回答逐字喂进去，每一步都和整篇解析的结果比，必须完全相同。没有这个测试不要合。

### 2. 旧的行一次都不重画
- **现状**：普通条目已改读 `PanelContext`（`panel/item-base.tsx`），但 `ReplyView` 的 `memo` 不起作用，有四个原因：
  - `activity/ActivityTimeline.tsx` 仍读 `ItemsContext`，里面的 `items` 每个字都变；
  - `turn-layout.ts` 每次新建 reply 对象；
  - `Transcript.tsx` 传的 `onToggle` 是现写的函数，`pictures` 每次可能是新数组；
  - `activity/model.ts` 每次新建 step。
- **做法**：四处一起改，只改一处看不到效果。按源条目的引用复用 reply 和 step，回调固定下来。（acpira：`packages/shared/reuse.ts`，内容相同就把旧对象还回去）
- **坑**：权限请求、委派、相对时间变了，仍要重画。
- **测试**：流式期间数旧行画了几次，应为 0。

### 3. 整份快照到达时，和旧的合并
- **现状**：`panel/panel-events.ts` 收到 `all`（重连）和 `session` 时，换掉所有对象，整列重画。
- **做法**：按 id 对齐，深比较，相同的沿用旧对象。只用在这两类事件，不能放进逐字的路径。先数一数它们多久来一次。

### 4. 收尾时不要整篇重画
- **现状**：入场动画对整篇开着，回答结束那一刻每块的插件表都换了，全部块重画一次。
- **做法**：只给最后两块动画，前面的块用固定的插件表。（acpira：同在 `Prose.tsx`）
- **坑**：streamdown 按插件函数的名字缓存处理器，不能给每块新造一个名字。

### 5. 代码高亮不要每个字重算
- **现状**：`code-highlight.ts` 在主线程对整段代码重算。Node 单独量：5 千字约 4 毫秒，2.9 万字约 22 毫秒。
- **做法**：同一时间只跑一趟；跑完隔 120 毫秒再跑下一趟；已完整的行沿用；没着色的尾巴先显示纯文字。还不够再放进 worker。

### 6. 显示的节奏和到达的节奏分开
- **做法**：按测到的速度匀着放字，约每秒 15 次；积压多了加速，结束后很快放完；不把一个字（表情、组合字符）切成两半；页面隐藏时停下。（acpira：`packages/ui/markdown/streamMotion.ts`）
- **代价**：显示会晚约半秒。复制、朗读、折叠要用全文，不能用已显示的部分。先做第 1 条，还不够再做这条。

### 7. 装饰动画
- 循环动画只动 `transform` 和 `opacity`；`ai-panel.css` 的 `.activity-shimmer` 还在动 `background-position`。
- 窗口看得见但没有焦点时，暂停纯装饰的动画，「还在工作」的提示留着。焦点进 iframe 也会触发 `blur`，要稍后再查 `document.hasFocus()`。

## 已经有的，不要再做一套

长对话虚拟化（react-virtuoso）、跟到末尾（`panel/stick-to-end.ts`）、收起的回合不挂步骤、按追加发送新字。再加一套滚动锚定会互相打架；`content-visibility` 会干扰行高测量。
