# 媒体块：图片、视频、音频、文件、PDF、书签、嵌入、链接预览 / 提及

核对日期：2026-12-27

标记的意思见 [README](README.md)。来源链接是打开读过的页面；没有在真的 Notion 里动手试过。Notion 帮助页同一个菜单项在不同页写法不一（`Paste as bookmark`、`Create bookmark`……），下面照各页原样记。

目录：[媒体块共有的](#媒体块共有的) · [图片](#图片) · [视频](#视频) · [音频](#音频) · [文件](#文件) · [PDF](#pdf) · [网页书签](#网页书签) · [嵌入](#嵌入) · [链接预览和链接提及](#链接预览和链接提及) · [来源之间对不上的](#来源之间对不上的) · [先去真的 Notion 里试](#先去真的-notion-里试)

---

## 媒体块共有的

后面各块只写自己不同的。帮助页写「image, file or media block」的，这里当作几种媒体都有；只写 image 的，放在[图片](#图片)里。

### 1. 是什么、能放什么

- 音频、书签、嵌入、文件、图片、链接预览、PDF、视频都不在「能有下级块」的名单里。【官方】[API 块][api-block]
- 都能拖动换位置，也能拖进分栏。【官方】[图片帮助页][help-media]、[嵌入帮助页][help-embed]
- 能不能缩进到列表项、折叠块、提示块、表格格子里：【未证实】

### 2. 怎么插入

| 办法 | 图片 | 视频 | 音频 | 文件 | PDF | 书签 | 嵌入 |
|---|---|---|---|---|---|---|---|
| 斜杠 | `/image` | `/video` | `/audio` | `/file` | `/pdf` | `/book`、`/bookmark`、`/web bookmark` | `/embed` |
| 左边的 ＋ | 有 | 有 | 有 | 有 | 有 | 有 | 有 |
| 从电脑拖进来 | 有 | 有 | 有 | 有 | 没查到变成哪种块 | 无此说法 | 无此说法 |
| 粘贴 | 复制的图片 | 网址 → 菜单 | 网址 → 菜单 | 没查到 | 网址 → 菜单（第三方） | 网址 → 菜单 | 网址 → 菜单 |

- 斜杠名字来自[快捷键页][help-keys]和[图片帮助页][help-media]；＋、拖入来自[图片帮助页][help-media]，PDF 的 ＋ 和「粘贴复制的图片」来自[嵌入帮助页][help-embed]。【官方】
- PDF 网址粘贴后可选嵌入。【第三方】[Super：PDF][super-pdf]
- 没有 Markdown 快捷输入：帮助页的 Markdown 一节没列图片、媒体。【官方】[快捷键页][help-keys]。打 `![](…)` 会不会变成图片：【未证实】

### 3. 按键

先分清两种状态：整块选中，和光标在图注里。官方只写了前一种。

| 键 | 整块选中时 | 可信度 |
|---|---|---|
| 空格 | 图片全屏；再按一次退出 | 【官方】[快捷键页][help-keys] |
| ⌘/Ctrl ↩ | 图片、嵌入全屏 | 【官方】[快捷键页][help-keys] |
| ⌫ / ⌦ | 删掉选中的块 | 【官方】[快捷键页][help-keys] |
| 方向键 | 选到别的块 | 【官方】[快捷键页][help-keys] |
| ⇧↑ / ⇧↓ | 往上、往下多选 | 【官方】[快捷键页][help-keys] |
| ⌘/Ctrl ⇧ 方向键 | 移动选中的块 | 【官方】[快捷键页][help-keys] |
| ⌘/Ctrl D | 复制一份 | 【官方】[快捷键页][help-keys] |
| ⌘/Ctrl / | 打开选中块的操作菜单，可打字找动作 | 【官方】[快捷键页][help-keys] |
| Esc | 取消选中 | 【官方】[快捷键页][help-keys] |
| ↩ | 通则是「编辑选中块里的文字」；媒体块上是进图注、打开还是新建一行，没说 | 通则【官方】[快捷键页][help-keys]；媒体块上【未证实】 |
| ⇧↩、Tab / ⇧Tab、⌘A | 没有媒体块专门的说明 | 【未证实】 |

光标在图注里的 ↩、⇧↩、⌫（开头、空的时候）、⌦、↑↓、⌘A，以及从上下段落用 ↑↓ / ⌫ 碰到媒体块时：【未证实】，全部要实测。

### 4. 菜单和选项

悬停时出现的：

| 按钮 | 做什么 | 可信度 |
|---|---|---|
| 评论（气泡） | 评论这一块；••• 里也有 | 【官方】[图片帮助页][help-media] |
| 对齐 | 左、中、右 | 【官方】[图片帮助页][help-media] |
| 图注 | 块下面出现灰字，接着打；能像正文一样设样式 | 【官方】[图片帮助页][help-media] |
| 下载 | 在右上角 | 【官方】[图片帮助页][help-media] |
| Original | 新标签页打开原图、原文件；嵌入则去来源网站 | 【官方】[图片帮助页][help-media]、[嵌入帮助页][help-embed] |
| ••• | 替换、评论、删除……（图片还有全屏、裁剪、替代文字、加链接） | 【官方】[图片帮助页][help-media] |

- **改宽**：悬停时左右两边各出现一条黑色竖条，拖哪条都行。【官方】[图片帮助页][help-media]
- **对齐按钮有时不出现**：块和正文一样宽，或已经到最大宽度时藏起来。【官方】[图片帮助页][help-media]
- **对齐也在块菜单里**：点 ⋮⋮ 能选；图片、视频、PDF 和其他嵌入都能对齐（2022-08 加的）。【官方】[2022-08-11 更新][rel-2208]
- **替换**：••• › Replace，再上传或填链接。【官方】[图片帮助页][help-media]
- **删除**：•••、⋮⋮ 或在块上点右键。【官方】[图片帮助页][help-media]
- **外链的媒体也能下载**（例如从 Unsplash 加的图）。【官方】[2022-08-11 更新][rel-2208]
- **手机**：点 ••• › View original，再长按存到相册。【官方】[图片帮助页][help-media]。手机上不能改图片大小。【第三方】[Alphr][alphr]（较旧，可能过时）
- 替换后图注、宽度、对齐留不留：【未证实】

### 5. 样子

- 图注是媒体下面的灰字。【官方】[图片帮助页][help-media]
- 仿制渲染器 react-notion-x 的图注：14px、行高 1.4、上下内边距 6px。这是**它的** CSS，不是 Notion 的数值。【第三方】[react-notion-x 样式][rnx-css]
- 圆角、间距、竖条粗细、按钮排法、占位块高度的 Notion 真实数值：【未证实】

### 上传、大小、失败

| 套餐 | 单个文件 | 工作区总量 |
|---|---|---|
| Free | 5 MB | 512 MB |
| Plus | 5 GB | 256 GB，每加一个成员多 5 GB |
| Business | 5 GB | 512 GB，每加一个成员多 10 GB |
| Enterprise | 5 GB | 另定 |

- 单个上限【官方】[图片帮助页][help-media]；总量【官方】[存储上限][help-storage]。开发者文档写成 5 MiB / 5 GiB，并说和应用里一样。【官方】[API 文件指南][api-files]
- 总量限制和 2026-11-23 之后建的工作区有关（原文是「可能适用」）。【官方】[存储上限][help-storage]
- 同一个文件在一个工作区用两次只算一次；被替换掉的旧文件、回收站里的不算。【官方】[存储上限][help-storage]
- 用到 80% 出警告条和用量表；满了只停新上传，已有的照样看、改、下载。【官方】[存储上限][help-storage]
- 图片报「太大，显示不了」时，官方建议改成文件块上传。【官方】[图片帮助页][help-media]
- 上传 PDF 时，块的底部显示进度百分比。【第三方】[Simple.ink][simple-pdf]。其他类型是否一样：【未证实】
- 断网、中途取消、重试按钮、失败时的字样：【未证实】

### API 里的共同字段

- `type` 是 `file`（Notion 存的）、`external`（外链）或 `file_upload`（API 上传）。【官方】[文件对象][api-file]
- `file.url` 一小时后过期，过期时间在 `expiry_time`，要用就重新取；`external.url` 不过期。【官方】[文件对象][api-file]
- `file_upload` 挂上以后，文件块读回来是 `file`。【官方】[API 块][api-block]
- `caption` 是富文本数组。文件、PDF、书签的字段表里写着；视频在旧更新日志的例子里有；图片、音频的现行说明没列。【官方】[API 块][api-block]、[历史更新日志][api-hist]
- 一段富文本最多 2000 字符，一个数组最多 100 项，网址最多 2000 字符。【官方】[请求限制][api-limits]
- 公开文档的媒体块里没有宽度、对齐、裁剪、替代文字这些字段。【官方】[API 块][api-block]（按「读过全文没看到」算）
- 非官方类型定义里，内部数据有 `block_width`、`block_height`、`block_alignment`、`block_full_width`、`block_page_width`、`block_aspect_ratio`、`block_preserve_scale`、`caption`、`alt_text`。【第三方】[react-notion-x 类型][rnx-types]

---

## 图片

### 1. 是什么、能放什么

- 显示一张图；没有下级块（见[共有的](#媒体块共有的)）。
- 应用支持 HEIC、ICO、JPEG/JPG、PNG、TIF/TIFF、GIF、SVG、WEBP。【官方】[图片帮助页][help-media]
- API 上传还多 BMP、AVIF、APNG。【官方】[API 文件指南][api-files]

### 2. 怎么插入

- `/image` 或 ＋ › Image，↩ 后弹出选择框。【官方】[图片帮助页][help-media]
- 来源：上传、图片网址、Unsplash。【官方】[图片帮助页][help-media]
- 弹窗里有四栏：Upload（默认打开）、Embed link、Unsplash、GIPHY。后两个打关键词搜，点一张就插入。【第三方】[Super：图片][super-img]；Giphy 一栏另见 [Thomas Frank][tf-media]。官方页没提 GIPHY。
- 把图片文件拖进页面。【官方】[图片帮助页][help-media]
- 直接粘贴复制的图片。【官方】[嵌入帮助页][help-embed]
- 用 `/file` 传图片得到的是附件，要点开才看见；`/image` 才直接显示。【第三方】[Thomas Frank][tf-media]
- 一次选多张、拖多张怎么排：【未证实】

### 3. 按键

- 整块选中时按空格看大图，再按退出。【官方】[快捷键页][help-keys]
- 双击图片也能看大图。【第三方】[Thomas Frank][tf-media]
- 替代文字框里按 ↩ 是写完。【官方】[图片帮助页][help-media]
- 其余见[共有的按键](#3-按键)。

### 4. 菜单和选项

- **裁剪**：••• › Crop image，改完点 Save。【官方】[图片帮助页][help-media]。2024-04 加的。【官方】[2024-04-30 更新][rel-2404]
- **裁剪的比例**：默认 Freeform；有方、长方、圆的预设，选了比例就锁定，能切横竖。【第三方】[Super：裁剪][super-crop]
- **按形状裁（Mask）**：裁剪框左上角的形状图标。【官方】[图片帮助页][help-media]
- **裁完能再改**：再点一次 Crop image 接着调。【第三方】[Super：裁剪][super-crop]
- **只有上传的图能裁**，外链图要先下载再传。【第三方】[Super：裁剪][super-crop]；官方没写这条限制。
- **裁剪按钮也在悬停工具条上**，不用进 •••。【第三方】[Super：裁剪][super-crop]、[Thomas Frank][tf-media]
- **改宽时比例不变**。【第三方】[Super：改大小][super-resize]
- **替代文字**：••• › Alt text。填了以后图角上有 `ALT`，悬停看内容。【官方】[图片帮助页][help-media]。标志在右下角。【第三方】[Super：替代文字][super-alt]
- **加链接**：••• 或 ⋮⋮ › Add link，填网址或选一个 Notion 页面；链到页面**不会**产生反向链接。【官方】[图片帮助页][help-media]
- **全屏**：••• › Full screen，或选中后按空格。【官方】[图片帮助页][help-media]
- 加了链接以后，单击是跳走还是选中：官方说「点了会过去」，编辑时怎么选中它【未证实】。

### 5. 样子

- 空的占位块长什么样、写什么字：【未证实】
- 图注：灰字，在图下面。【官方】[图片帮助页][help-media]
- 新图默认多宽、最窄多窄、能不能宽过正文：【未证实】。只知道有「最大宽度」这回事（到了就藏对齐按钮）。【官方】[图片帮助页][help-media]

### 6. 和 RetainNote 有关的

- Notion 的 Markdown 接口：`![图注](网址)`；要带颜色写成 `<image source="…" color="…">图注</image>`。方括号里放的是**图注**，不是替代文字。【官方】[Notion Markdown][api-nmd]
- 图片要单独成块，前后空一行。【官方】[Notion Markdown][api-nmd]
- 应用里导出 HTML 时，图片在压缩包里单独存；导出 PDF 可以选不带文件和图片。【官方】[导出][help-export]
- 导出 Markdown 时宽度、对齐、裁剪留不留：【未证实】
- RetainNote 已经有：对齐、图注、竖条改宽（写成 `{width=60% align=left}`）、看大图、下载、换图，见[编辑器功能](../features/editor.md)。那里没写的：裁剪、替代文字、给图加链接、空占位块、Unsplash / GIPHY。

### 7. 没查到的

占位块的字和样子；图注里的 ↩ / ⌫；裁剪后下载的是原图还是裁过的（Super 说是裁过的，官方没写）；多张一起拖；默认宽度。

---

## 视频

### 1. 是什么、能放什么

- 放上传的视频，或 YouTube、Vimeo 这类网站的播放器。【官方】[图片帮助页][help-media]
- 应用页只列 MP4，并说有些 MP4 的压缩方式不支持。【官方】[图片帮助页][help-media]
- API 列得多：MOV、MKV、AVI、WEBM、WMV 等。【官方】[API 文件指南][api-files]
- 能存不等于能放：要看浏览器和系统支不支持。【官方】[图片帮助页][help-media]

### 2. 怎么插入

- `/video` 或 ＋ › Video，再选 Embed link（按钮 Embed video）或 Upload。【官方】[图片帮助页][help-media]
- 直接粘贴视频网址，弹出的菜单选 Create embed。【官方】[图片帮助页][help-media]
- 从电脑拖进来，自动变成 Notion 的播放器。【官方】[图片帮助页][help-media]

### 3. 按键

见[共有的按键](#3-按键)。选中视频时空格是全屏还是播放：【未证实】（官方只说图片）。

### 4. 菜单和选项

- 改宽、对齐、图注、下载、Original、替换、评论见[共有的](#4-菜单和选项)。
- 上传后不能剪。【第三方】[Thomas Frank][tf-media]
- 自动播放、循环、封面、字幕、倍速：【未证实】

### 5. 样子

- 用 Notion 自己的播放器。【官方】[图片帮助页][help-media]。控件排法、默认宽度：【未证实】

### 6. 和 RetainNote 有关的

- Markdown 接口：`<video source="网址">图注</video>`。【官方】[Markdown 指南][api-md]
- API 的 `video` 块收 YouTube 的 `watch` / `embed` 链接，不收 Vimeo；Vimeo 要用 `embed` 块。【官方】[API 块][api-block]
- RetainNote 的视频块见[插件功能](../features/plugins.md)。

### 7. 没查到的

播放器有哪些控件；格式放不了时块里写什么；上传后要不要转码、要等多久。

---

## 音频

### 1. 是什么、能放什么

- 放上传的录音，或 Spotify、SoundCloud 这类的播放器。【官方】[快捷键页][help-keys]
- 应用页列 MP3、WAV、OGG。【官方】[图片帮助页][help-media]；API 外链还列 OGA、M4A。【官方】[API 块][api-block]
- API 上传还多 AAC、FLAC、OPUS、MIDI、WMA 等。【官方】[API 文件指南][api-files]

### 2. 怎么插入

- `/audio` 或 ＋ › Audio，再选 Embed link 或 Upload。【官方】[图片帮助页][help-media]
- 粘贴曲目、歌单网址，选 Create embed。【官方】[图片帮助页][help-media]
- 从电脑拖进来，自动变成 Notion 的音频播放器。【官方】[图片帮助页][help-media]

### 3. 按键

见[共有的按键](#3-按键)。空格是否播放：【未证实】

### 4. 菜单和选项

- 见[共有的](#4-菜单和选项)。上传后不能剪。【第三方】[Thomas Frank][tf-media]
- Spotify 嵌入出来的框能改大小。【第三方】[MakeUseOf][muo]。上传的录音能不能改宽：【未证实】

### 5. 样子

- Notion 自己的播放器【官方】[图片帮助页][help-media]；有没有波形、文件名、倍速：【未证实】

### 6. 和 RetainNote 有关的

- Markdown 接口：`<audio source="网址">图注</audio>`。【官方】[Markdown 指南][api-md]
- RetainNote 用「嵌入」块放音频文件，没有单独的音频块，见[插件功能](../features/plugins.md)。

### 7. 没查到的

播放器样子；能不能在块里直接录音（AI 会议记录是另一种块）。

---

## 文件

### 1. 是什么、能放什么

- 任意文件的附件，放在页面里存着、下载。【官方】[图片帮助页][help-media]
- API 能收文档、表格、压缩包、代码、CAD / 3D 等；CAD 和 3D 挂成文件块。【官方】[API 文件指南][api-files]

### 2. 怎么插入

- `/file` 或 ＋ › File，选 Upload 或 Embed link。【官方】[图片帮助页][help-media]
- 从桌面、文件夹拖进来。【官方】[图片帮助页][help-media]
- 从访达 / 资源管理器复制文件再粘贴：【未证实】

### 3. 按键

见[共有的按键](#3-按键)。选中后 ↩ 是打开还是别的：【未证实】

### 4. 菜单和选项

- 图注、评论、下载、替换、删除见[共有的](#4-菜单和选项)。
- 用文件块存的图片，点了才打开。【第三方】[Thomas Frank][tf-media]
- 改名在哪里：【未证实】。API 有单独的 `name`，界面可能自动补 `.pdf` 这类后缀。【官方】[API 块][api-block]

### 5. 样子

- 仿制渲染器画成一行：图标、文件名、灰色小字的大小；悬停整行有底色。【第三方】[react-notion-x 样式][rnx-css]。它是照公开页面仿的，真的要对一遍。
- 内部数据存着 `title` 和 `size`。【第三方】[react-notion-x 类型][rnx-types]
- 图标随类型变不变：【未证实】

### 6. 和 RetainNote 有关的

- Markdown 接口：`<file source="网址">图注</file>`。【官方】[Markdown 指南][api-md]
- RetainNote 里是普通 Markdown 链接，单独一行时画成卡片，见[编辑器功能](../features/editor.md)。

### 7. 没查到的

单击是预览还是下载；空占位块的字；改名的入口；拖进 PDF、Word 时各变成哪种块。

---

## PDF

### 1. 是什么、能放什么

- 把 PDF 直接显示在页面里。【官方】[快捷键页][help-keys]
- 没有下级块；API 里只收 `.pdf`。【官方】[API 块][api-block]
- 另有两条路：文件块只存不显示【第三方】[Simple.ink][simple-pdf]；导入则把 PDF 变成 Notion 内容（2024-04 起）【官方】[2024-04-30 更新][rel-2404]。

### 2. 怎么插入

- `/pdf`，上传或填网址。`/embed` 传 PDF 效果一样。【第三方】[Simple.ink][simple-pdf]、[Super：PDF][super-pdf]；官方确认 `/pdf` 能填网址、`/embed` 能上传文件。【官方】[快捷键页][help-keys]、[嵌入帮助页][help-embed]
- 网址必须公开。【第三方】[Super：PDF][super-pdf]
- 粘贴 Google Drive 里 PDF 的分享链接，菜单有四项：link、mention、preview、embed。【第三方】[Simple.ink][simple-pdf]

### 3. 按键

见[共有的按键](#3-按键)。在 PDF 里翻页、查找、复制文字的键：【未证实】

### 4. 菜单和选项

- 两边有竖条能拖。【第三方】[Simple.ink][simple-pdf]
- 能左、中、右对齐。【官方】[2022-08-11 更新][rel-2208]
- 其余见[共有的](#4-菜单和选项)。

### 5. 样子

- 是一个能滚动、能改大小的预览框，可以拉到装下整份。【第三方】[MakeUseOf][muo]
- 上传时进度百分比在块底部。【第三方】[Simple.ink][simple-pdf]
- 默认高度、页码、缩放按钮、底色：【未证实】

### 6. 和 RetainNote 有关的

- Markdown 接口：`<pdf source="网址">图注</pdf>`。【官方】[Markdown 指南][api-md]
- 上传到工作区的 PDF 能被搜到（2025-05 起）。【官方】[2025-05-13 更新][rel-2505]
- RetainNote 拖进来的 PDF 是链接，单独一行画成卡片，正文里不直接显示页面，见[编辑器功能](../features/editor.md)。

### 7. 没查到的

有没有底边竖向的拖条；翻页是滚动还是按钮；全屏时的样子；加密或坏掉的 PDF 显示什么。

---

## 网页书签

### 1. 是什么、能放什么

- 一张链接卡片，独占一块，显示标题、简介、网址。【官方】[嵌入帮助页][help-embed]
- 没有下级块。【官方】[API 块][api-block]

### 2. 怎么插入

- `/bookmark`、`/web bookmark` 或 ＋ › Web Bookmark，填网址按 ↩。【官方】[图片帮助页][help-media]
- 粘贴网址，菜单选 Paste as bookmark。【官方】[嵌入帮助页][help-embed]
- 手机上粘贴后选 Create bookmark。【官方】[图片帮助页][help-media]

### 3. 按键

- 填网址的框里按 ↩ 就生成。【官方】[图片帮助页][help-media]
- 其余见[共有的按键](#3-按键)。选中后 ↩ 是否打开网页：【未证实】

### 4. 菜单和选项

- 块菜单有两项复制：复制这一块的链接、复制原网址。【官方】[2022-01-19 更新][rel-2201]
- 右键可以在书签和提及之间互转。【第三方】[Thomas Frank：链接][tf-links]
- 能写图注（API 有 `caption`）。【官方】[API 块][api-block]
- 改标题、改简介、换图、重新抓取：【未证实】

### 5. 样子

- 除标题和网址外还有一张较大的封面图。【第三方】[Thomas Frank：链接][tf-links]
- 内部数据存着标题、简介、网站图标、封面。【第三方】[react-notion-x 类型][rnx-types]
- 仿制渲染器的做法（**不是** Notion 的数值）：1px 边框、圆角；左边标题一行、简介两行高、下面是网站图标加网址，超出省略；右边是封面；没标题时用网址，标题本身是网址就只写域名；在分栏里不显示封面。【第三方】[react-notion-x 样式][rnx-css]、[渲染代码][rnx-block]
- 抓取中、抓不到时的样子：【未证实】

### 6. 和 RetainNote 有关的

- Markdown 接口：`<bookmark source="网址" />`。【官方】[Markdown 指南][api-md]。有图注时写成 `<bookmark source="网址">图注</bookmark>`。【官方】[Notion Markdown][api-nmd]
- API 只给 `url` 和 `caption`，不给标题、简介、封面。【官方】[API 块][api-block]。从 API 导入时要自己再抓一次。
- RetainNote 已有书签块，见[插件功能](../features/plugins.md)。

### 7. 没查到的

封面在窄屏、分栏里怎么变；网页内容变了会不会更新；没有简介、没有图时的排法。

---

## 嵌入

### 1. 是什么、能放什么

- 在页面里直接显示别的网站：视频、地图、画板、代码……经 Iframely 支持 1900 多个域名。【官方】[嵌入帮助页][help-embed]（快捷键页仍写 500 多个）
- 也能上传自己的图片、音频、视频、文件。【官方】[嵌入帮助页][help-embed]
- 上传 `.html` 得到 HTML 块：在沙盒 iframe 里能交互；应用里是 `/html`。【官方】[API 块][api-block]
- 要在外站登录的嵌入，在桌面版和手机版里用不了。【官方】[嵌入帮助页][help-embed]

### 2. 怎么插入

- `/embed` 或 ＋ › Embed，填网址或选 Upload。【官方】[嵌入帮助页][help-embed]
- 常用网站有自己的命令，例如 `/tweet`、`/maps`、`/drive`。【官方】[嵌入帮助页][help-embed]
- 粘贴网址，能嵌入的一般会认出来；菜单项叫 Create embed。【官方】[嵌入帮助页][help-embed]、[图片帮助页][help-media]
- 要给 `https` 开头的网址，不能贴 `<iframe` 代码。【官方】[嵌入帮助页][help-embed]

### 3. 按键

- 选中后 ⌘/Ctrl ↩ 全屏。【官方】[快捷键页][help-keys]
- 点进嵌入的网页后，键盘归谁、怎么用键盘出来：【未证实】

### 4. 菜单和选项

- **改宽**：拖两边的黑条；官方说「大多数」嵌入能改，不是全部。【官方】[嵌入帮助页][help-embed]
- **改高**：官方只写了两边的黑条，没提底边。【官方】[嵌入帮助页][help-embed]。内部数据有 `block_height`，说明高度是单独存的。【第三方】[react-notion-x 类型][rnx-types]。底边、角上有没有拖条：【未证实】
- **去来源**：悬停点 Original，或 ⋮⋮ / ••• › View Original。【官方】[嵌入帮助页][help-embed]
- **替换**：⋮⋮ / ••• › Replace，再选 Embed link 或 Upload。【官方】[嵌入帮助页][help-embed]
- **图注**：悬停点 Caption，能加粗、斜体、上色。【第三方】[McGill 指南][mcgill]
- 来源变了，这里也跟着变。【官方】[嵌入帮助页][help-embed]

### 5. 样子

- 对方不让嵌时显示 `Failed to Load`。【官方】[嵌入帮助页][help-embed]
- 载入中的样子、默认高度、边框：【未证实】

### 6. 和 RetainNote 有关的

- Markdown 接口：`<embed source="网址" />`；有图注时把字放在标签中间。【官方】[Markdown 指南][api-md]、[Notion Markdown][api-nmd]
- API 的 `embed` 给 `url` 或 `file_upload` 之一；读回来总是 `url`，是上传文件时这个网址会过期。【官方】[API 块][api-block]
- 应用会先问 Iframely，可能因此**换成别的块类型**；API 不问，所以两边样子可能不同。【官方】[API 块][api-block]
- 隐私：看的人的 IP 可能给到 Iframely 和被嵌的网站。【官方】[嵌入帮助页][help-embed]
- RetainNote 的嵌入用「调高度」按钮一档档改，不能拖，见[插件功能](../features/plugins.md)。

### 7. 没查到的

改高的办法；各网站的默认比例；失败后块里有没有重试、改成书签的按钮。

---

## 链接预览和链接提及

三样容易混：

| | 是什么 | 要不要登录那个服务 |
|---|---|---|
| 链接提及（普通网页） | 行内：图标、来源、标题 | 不用；公开网页效果最好 |
| 链接预览 › 提及 | 行内：GitHub、Jira、Slack 等的精简版 | 要 |
| 链接预览 › 预览 | 单独一块，内容跟着来源更新 | 要 |

【官方】[链接和反向链接][help-links]、[链接预览][help-preview]

### 1. 是什么、能放什么

- 提及能放在句子中间，和别的字排在一起。【官方】[链接预览][help-preview]
- 预览是单独一块，没有下级块。【官方】[API 块][api-block]
- 评论、页面标题、数据库文字列里不能放链接预览。【官方】[链接预览指南][guide-preview]
- 支持 GitHub、GitLab、Jira、Slack、Figma、Linear、Asana、Trello、Zoom、Dropbox 等二十来家。【官方】[链接预览][help-preview]

### 2. 怎么插入：粘贴网址后的菜单

| 粘贴的是 | 菜单里有 | 可信度 |
|---|---|---|
| 普通网页 | URL、Mention、Bookmark、Embed | 【第三方】[Thomas Frank：链接][tf-links]；mention、bookmark 两项【官方】[嵌入帮助页][help-embed] |
| 视频、音频网址 | 有 Create embed | 【官方】[图片帮助页][help-media] |
| 支持预览的服务 | preview、mention、link | 【官方】[链接预览指南][guide-preview] |
| Google Drive 的 PDF | link、mention、preview、embed | 【第三方】[Simple.ink][simple-pdf] |

- 选中文字再粘贴网址：不出新块，文字变成链接。【官方】[快捷键页][help-keys]
- 菜单里的先后、默认停在哪项、↩ / Esc / 接着打字各做什么、在句子中间粘贴时少哪几项：【未证实】

### 3. 按键

光标经过提及、⌫ 一次删整个还是先选中、复制出来是什么：【未证实】

### 4. 菜单和选项

- 悬停在普通网页的提及上，出一个快速预览。【官方】[链接和反向链接][help-links]
- 悬停在服务的提及上，出详细预览；右上角 ••• 能重新载入、变成整块、复制原网址。【官方】[2022-07-20 更新][rel-2207]
- 第一次粘贴某个服务的链接，块里先是一个「连接」按钮，授权后才显示内容。【官方】[链接预览][help-preview]
- 授权以后，看得到页面的人都看得到预览的内容。【官方】[链接预览][help-preview]

### 5. 样子

- 提及：网站图标、来源（或作者）、网页标题。【官方】[链接和反向链接][help-links]、[2024-06-11 更新][rel-2406]
- 出错时：`Access denied`、`Content not found`、`Can't load preview`。【官方】[链接预览][help-preview]
- 停用的服务：预览留着但不再更新，带 `No longer updates` 标志，也连不回来。【官方】[链接预览][help-preview]
- 浏览器禁了 cookie 时提及可能显示不对。【官方】[链接和反向链接][help-links]

### 6. 和 RetainNote 有关的

- API 的 `link_preview` 块只有 `url`，只能读，不能新建。【官方】[API 块][api-block]
- 行内是 `mention` 里的 `link_preview`，也只有 `url`；`plain_text` 就是网址，没有标题。【官方】[富文本][api-rich]
- API 页列的提及类型是 `database`、`date`、`link_preview`、`page`、`template_mention`、`user`，没有 `link_mention`。普通网页的提及读出来是哪种：【未证实】。【官方】[富文本][api-rich]
- Markdown 有两种说法：一页写预览块读出来是 `<unknown … />`，另一页写有只读的 `<link-preview url="…" source="…" />`。【官方】[Markdown 指南][api-md]、[Notion Markdown][api-nmd]
- RetainNote 的提及写成 `[标题](网址 "mention")`，见[插件功能](../features/plugins.md)。

### 7. 没查到的

粘贴菜单的按键和默认项；提及的悬停延时和卡片排法；标题能不能手改。

---

## 来源之间对不上的

| 问题 | 说法 | 怎么办 |
|---|---|---|
| 「把网址变成嵌入」最后点什么 | 嵌入帮助页那一节写 Paste as bookmark；图片帮助页写 Create embed。都是【官方】 | 多半是前者写错了【未证实】，看真的菜单 |
| 替代文字平时看不看得到 | 官方：悬停 `ALT` 能看。Super：只在图片载入失败时出现【第三方】 | 以官方为准 |
| 图注入口 | 官方：点图注按钮才出灰字。Super：一悬停图片就有图注栏【第三方】[Super：替代文字][super-alt] | 实测 |
| 总存储量 | Thomas Frank：不限【第三方】。官方：Free 512 MB | 以官方为准，是新规定 |

## 先去真的 Notion 里试

对手感影响最大、又没有公开资料的，按顺序：

1. 图注里 ↩、空图注 ⌫、图注开头 ⌫、从图注按 ↑↓。
2. 图片整块选中后按 ↩；图片下面那段开头按 ⌫。
3. 粘贴网址的菜单：默认项、↩、Esc、接着打字、⌘Z。
4. 空占位块：字、高度，按 ⌫ / Esc 后留不留。
5. 上传中的样子，断网和超过大小时的提示。
6. 嵌入、PDF 有没有底边的拖条；宽度的最小值、最大值、吸附。
7. 拖进 PDF、多张图片时各变成什么。

<!-- 官方 -->
[help-media]: https://www.notion.com/help/images-files-and-media
[help-embed]: https://www.notion.com/help/embed-and-connect-other-apps
[help-keys]: https://www.notion.com/help/keyboard-shortcuts
[help-storage]: https://www.notion.com/help/file-storage-limits-in-notion
[help-links]: https://www.notion.com/help/create-links-and-backlinks
[help-preview]: https://www.notion.com/help/link-previews
[help-export]: https://www.notion.com/help/export-your-content
[guide-preview]: https://www.notion.com/guides/notion-api-link-previews-feature
[rel-2201]: https://www.notion.com/releases/2022-01-19
[rel-2207]: https://www.notion.com/releases/2022-07-20
[rel-2208]: https://www.notion.com/releases/2022-08-11
[rel-2404]: https://www.notion.com/releases/2024-04-30
[rel-2406]: https://www.notion.com/releases/2024-06-11
[rel-2505]: https://www.notion.com/releases/2025-05-13
[api-block]: https://developers.notion.com/reference/block
[api-file]: https://developers.notion.com/reference/file-object
[api-rich]: https://developers.notion.com/reference/rich-text
[api-limits]: https://developers.notion.com/reference/request-limits
[api-files]: https://developers.notion.com/guides/data-apis/working-with-files-and-media
[api-md]: https://developers.notion.com/guides/data-apis/working-with-markdown-content
[api-nmd]: https://developers.notion.com/guides/data-apis/notion-flavored-markdown
[api-hist]: https://developers.notion.com/docs/historical-changelog

<!-- 第三方 -->
[tf-media]: https://thomasjfrank.com/learn-notion/images-videos-and-files/
[tf-links]: https://thomasjfrank.com/learn-notion/external-links-mentions-bookmarks-embeds/
[super-img]: https://super.so/blog/notion-images
[super-crop]: https://super.so/blog/crop-images-in-notion
[super-resize]: https://super.so/blog/resize-notion-images
[super-alt]: https://super.so/blog/add-alt-text-to-notion
[super-pdf]: https://super.so/blog/how-to-embed-a-pdf-in-notion-super
[simple-pdf]: https://simple.ink/guides/how-to-embed-pdf-notion
[alphr]: https://www.alphr.com/add-photos-notion/
[muo]: https://www.makeuseof.com/use-notion-embeds/
[mcgill]: https://classroom-physicists.physics.mcgill.ca/documentation/notes/quick-guide-to-using-notion/embeds
[rnx-types]: https://github.com/NotionX/react-notion-x/blob/master/packages/notion-types/src/block.ts
[rnx-css]: https://github.com/NotionX/react-notion-x/blob/master/packages/react-notion-x/src/styles.css
[rnx-block]: https://github.com/NotionX/react-notion-x/blob/master/packages/react-notion-x/src/block.tsx
