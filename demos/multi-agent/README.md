# 多 agent 群聊 demo

不接 RetainNote 的面板、存储、待看、审批，只看一件事：几个命令行 agent 放进一个群，能不能 @ 着互相转交。做法参考 CopilotKit OpenBot（MIT，只借思路）的群聊和转交。

```sh
node demos/multi-agent/server.mjs          # 起 3 个 pi（经 ACP，和 AI 面板一样），用 pi 在这台机器上的设置
node demos/multi-agent/server.mjs --fake   # 不起 AI，写好的回答，看界面
PORT=4391 node demos/multi-agent/server.mjs
node --test demos/multi-agent/group.test.mjs
```

打开 http://127.0.0.1:4390 。

- 群里有「主持」「计算」「审稿」三个（`server.mjs` 的 `ROLES`），每个是自己的 pi 会话；每次被找时，告诉它群里自它上次说话以后的消息。
- 作者 @ 谁谁答，不 @ 交给主持。
- AI 在回答里单独起一行写 `@名字 要做的事`，就转交过去；对方的回答以它自己的名字回到群里，标着「→ 谁 · 第几手」；托出去的都答完了，托的人再被找一次，拿着答案接着做（通常是汇总）。
- 上限：最多转 3 手、作者的一句话最多 8 次回答，超了拒绝并在群里说，不截断。
- AI 在一个临时文件夹里干活，被告知不要装包、不要改环境；它要做的事一律允许（demo）。

编排在 `group.mjs`（不认识 pi，`ask(text, follow)` 的都行，测试用写好回答的假成员）；`server.mjs` 起 pi、开网页；`index.html` 是页面。
