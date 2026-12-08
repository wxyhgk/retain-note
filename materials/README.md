# 素材库

设计配图、外部素材、参考资料放这里。代码引用的静态文件不在这里：

* 网页直接服务的放 `public/`；
* 代码里 import 的放各包自己的目录；
* 笔记里的文章配图随文章放（`blog/<篇>/img/`、`assets/`）。

## 目录

```text
materials/
  design/       设计稿导出的图和标注（Sketch 源文件不进仓库）
  external/     第三方素材，每个带来源和授权说明
  references/   参考资料（竞品截图、论文图）；只放自己截的图和链接，不放有版权的 PDF 原件
```

## 规矩

* `.sketch` 源文件不进仓库，放本机（比如 Sketch 默认位置或 iCloud），在 `design/README.md` 记下画板和导出时间。
* 导出的图尽量小：一张 PNG/SVG 够说明就行，别丢整套 2x 切图。
* `external/` 每个素材写清来源和授权（能商用/仅学习），放到 `external/README.md`。
* 不写本机路径、用户名、主机名、密钥（仓库以后可能公开）。
