# 后台运行时与设备访问

| 子系统 | 状态 | 记录 |
|---|---|---|
| 后台任务与计算进程 | 已有；任务历史在当前后端实现中可持久化，中断任务不自动重跑 | [tasks-and-automation.md](tasks-and-automation.md) |
| 定时自动化、通知和消息盒 | 已有，外部通道各有配置和在线条件 | [tasks-and-automation.md](tasks-and-automation.md) |
| 远程设备访问 | 已有，默认关闭，需配对 | [remote-and-browser.md](remote-and-browser.md) |
| 内置浏览器 | 已有桌面集成；控制能力依宿主及 Electron 接线 | [remote-and-browser.md](remote-and-browser.md) |

## 不要混同

- 后台任务的状态保留与自动续跑是两项能力。
- 远程访问的 TLS/配对与能力权限校验是不同边界。
- 页面里的浏览器、桌面原生浏览器和 Agent 可控制的浏览器不是同一个能力范围。
