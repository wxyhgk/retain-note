# Gaussian 日志在 Windows 下漏读任务行

## 怎么重现？

Windows 上用 CRLF 检出测试数据，运行 `node --experimental-strip-types --test packages/compute/test/qc.test.ts`。旧版有 7 个 Gaussian 样例未通过，计算类型、优化步骤和频率等信息会缺失。

## 为什么发生？

任务行两侧是横线。起始横线后只匹配 LF，遇到 CRLF 就找不到任务行。多行合并也只按 LF 切分。

## 改了哪里？

在 `packages/compute/parsers/qc/gaussian.mjs` 里让任务行匹配两种换行，合并时复用已有的 `linesOf`。仅处理任务行，保留原日志和测试样例。

## 如何验证？

原 7 个样例全部通过。新增了同一条多行任务分别以 LF 和 CRLF 读取的测试。
