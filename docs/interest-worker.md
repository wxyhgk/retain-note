# 「帮我留意」后台任务

后台任务把发现发到你的手机：先交给这台电脑上开着的 RetainNote（进 RetainNote 左栏的「助手」，再由它绑定的 QQ 发出），RetainNote 没开或它的 QQ 没连上时直接用 QQ 私聊发。每条消息最多收两条发现，附公开来源链接、相关原因和可尝试的下一步。没有合适的结果时保持安静。

## 配置与预览

需要 Node.js 22.13 或更新版本。将关注配置放在代码仓库之外，例如 `~/.config/retainnote/watch.json`。

```json
{
  "at": "09:00",
  "quiet": "22:00-08:00",
  "topics": [
    {
      "name": "显式溶剂与反应能垒",
      "query": "\"explicit solvent\" reaction barrier",
      "until": "2026-12-15"
    }
  ],
  "sources": { "arxiv": true, "web": true }
}
```

允许配置一到三个主题。`until` 可省略，日期当天仍会搜索。时间按运行机器的时区解释。搜索服务收到 `query`，筛选模型收到主题名以及候选的标题和摘要。

在启动环境里设置以下变量。预览只需要前三项。RetainNote 在这台电脑上开着时，QQ 那三项可以不设：发现交给它发；设了，RetainNote 没开时也能直接发 QQ。RetainNote 的地址默认读仓库里的 `.retainnote-cache/server.json`，别处运行时设 `RETAINNOTE_URL`（只能是本机的 `http://localhost:…`）。

| 变量 | 值 |
|---|---|
| `RETAINNOTE_INTEREST_MODEL_URL` | OpenAI 兼容 API 的 HTTPS 基础地址，如 `https://api.deepseek.com` |
| `RETAINNOTE_INTEREST_MODEL_KEY` | 模型 API key |
| `RETAINNOTE_INTEREST_MODEL` | 服务提供的模型 ID |
| `RETAINNOTE_INTEREST_QQ_APP_ID` | 已绑定的 QQ 机器人 AppID |
| `RETAINNOTE_INTEREST_QQ_SECRET` | 该机器人的 AppSecret |
| `RETAINNOTE_INTEREST_QQ_OWNER` | 与该机器人绑定的用户 openid，对应 RetainNote 本机设置中的 `qqBot.owner` |

从仓库根目录预览一轮。预览会请求搜索及模型，结果只输出到终端。

```sh
node bin/retainnote-interest-worker.mjs --config ~/.config/retainnote/watch.json --preview
```

## 独立运行

把持续关注进程交给 macOS launchd 或常在线机器上的服务管理器。启动环境需要同样的变量和绝对路径。

```sh
node bin/retainnote-interest-worker.mjs --config ~/.config/retainnote/watch.json --watch
```

后台启动或更改关注主题时会检查，发现新线索就筛选，有值得看的结果便发给你。arXiv 和普通网页搜索由后台主动查询。检查间隔随新候选的出现退避或重置，通常是 30 分钟到 2 小时。已见过的候选会去重。配置里的 `at` 只适用于每天一次的运行方式，`quiet` 在两种方式下都生效。

每天一次的用法仍可交给定时器。启动环境需要同样的变量和绝对路径。

```sh
node bin/retainnote-interest-worker.mjs --config ~/.config/retainnote/watch.json
```

进程每次检查到期任务和待发消息，处理后退出。首次运行若早于 `at`，会等到当天计划时间。RetainNote 网页可以关闭。运行机器关机期间不会搜索或发消息。若内置论文推荐已经订阅了相同主题，可暂停那项订阅，避免两个任务都推荐同一来源。

状态保存在配置文件旁的 `<配置文件名>.state/`。同一个配置允许一个任务处理投递，状态目录应放在运行机器的本地文件系统。QQ（或 RetainNote）确认发送后记为 `sent`；明确没发出去（QQ 拒绝、RetainNote 没有能发到手机的渠道、发得太勤）间隔一小时重试，同一条用同一个 key，不会重复；结果不明则记为 `unconfirmed` 并保留记录供核对。免打扰期间发现先留在待发队列。更换机器人或收件人时，为新绑定使用单独的配置和状态目录。

首次验收请确认绑定机器人在没有可回复消息时也能主动私聊你。若 QQ 明确拒绝，在手机 QQ 的机器人会话设置里检查「允许主动发送」。目前提供单向 QQ 投递，关注点的管理使用配置文件。
