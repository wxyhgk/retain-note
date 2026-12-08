# 设计稿

Sketch 源文件不进仓库，只留导出的图和几行标注。

* 源文件放本机，在这里记下：哪个文件、对应哪些画板、最后导出时间。
* 一个模块一个文件夹（和 `src/retainnote/` 的模块对上，如 `shell/`、`editor/`、`ai-panel/`），里面放：
  * `*.png` / `*.svg`：Sketch 里 Export 选中的画板，进 git，给开发和 AI 看；
  * `notes.md`：尺寸、间距、颜色，三五行就行。

```text
design/
  shell/
    xxx.png
    notes.md
  editor/
  ai-panel/
```
