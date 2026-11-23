# @blog/process

RetainNote 替作者运行的程序：后台任务、在作者的登录 shell 里跑的命令、跟着服务器一起结束的进程组。

| 导出（`tasks.mjs`） | 内容 |
|---|---|
| `Tasks` | 后台任务：每个一份日志，跟着它的页面（右下角的任务托盘）能看到进度和结果，能停下 |
| `runProgram(argv, { cwd, env, log, signal })` | 在作者的登录 shell 里运行一个程序（PATH 和终端里一样），进程组单独一组，停下时连它启动的子进程一起停 |
| `endWithServer(group)` | 别处启动的进程组（AI 的适配器、运行块、小程序的开发服务器）登记一下：服务器不管怎么结束（Ctrl+C、信号、正常退出），它们都一起结束。返回「它已经结束了，取消登记」的函数 |
| `stopAllPrograms()` | 立刻结束所有登记的进程组 |
| `loginShell(shell)` | 能用 `exec "$@"` 的登录 shell（fish 这类换成 `/bin/sh`） |
| `commandWords(line)` | 一行命令拆成参数（引号里的算一个） |

规矩：只引用 `node:*` 和 `@blog/i18n`。插件要在服务器上起进程，也用这里的 `endWithServer`，不要只 `spawn` 不登记（RetainNote 停下时会留下孤儿进程）。

测试：`test/`，`npm run test:server` 会跑。
