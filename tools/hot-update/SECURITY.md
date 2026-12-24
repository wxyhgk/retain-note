# 模块签名和分发

模块会在界面、服务或 AI 进程中运行。持有发布私钥的人能让安装了对应公钥的客户端执行代码。只签发经过审核的构建产物。签名只确认发布者和内容完整性，无法隔离模块权限或保证代码没有缺陷。

## 首次启用

1. 在发布机上运行 `npm run hot:keys -- <新目录>`。指定 Git 仓库外、父目录已经存在的新目录。工具生成 Ed25519 密钥，已有目录不会被覆盖。[实现](keys.mjs)使用 [Node.js 密钥生成 API](https://nodejs.org/api/crypto.html#cryptogeneratekeypairsynctype-options)。
2. `private.pem` 是未加密的 PKCS#8 私钥，只保存在受控签名环境中。限制操作系统访问权限并离线备份。在 Windows 上用账户权限和 ACL 保护它。不要放进仓库、桌面包、笔记、日志或分发站点。
3. 桌面构建命令加 `--update-key <public.pem>`，只固定 SPKI 公钥。要自动拉取，再加 `--update-feed <HTTPS地址>`，地址不能带凭据、查询串或片段。构建写入 `update-publisher.json`。没有发布配置的安装包不会启动此更新服务。
4. 在一台隔离测试机上确认版本切换、回退和重启恢复，再进行分发。测试用独立密钥，另设 `RETAINNOTE_UPDATE_DIR`。命令行的 `--dir` 应与测试进程的这个目录一致。

## 发布

- 运行 `npm run hot -- list` 查看安装版支持的模块。模块使用固定 API。改变宿主接口、原生依赖或 Electron 时，重新构建完整应用，必要时更换发布公钥或分发地址来区分不兼容版本。
- 本机发布可用 `npm run hot -- publish ai-answer --key <private.pem>`。只在受控开发或发布环境中使用。用 `npm run hot -- status --key <public.pem>` 查看该机的版本状态。
- 分发到多台设备时，运行 `npm run hot -- publish ai-answer --key <private.pem> --version 42 --out <feed.json>`。例中的 42 要换成该模块从未用过且更高的整数。命令只导出文件，不上传，也不在发布机上启用。另行记录每个模块的最高发布序号。
- 在受控 HTTPS 地址原子替换 JSON 数组文件。一个文件最多 64 项、解压后总计 16 MiB。每个模块只列希望安装的版本。若替换整个数组时删除其他模块的条目，尚未下载那些条目的设备就无法再从此地址取得它们。每个模块独立切换，多个更新之间要兼容。
- 客户端启动后首次拉取，之后每轮结束再等 5 分钟。单次下载限时 20 秒，禁止重定向，不带认证凭据。不可达或响应超限时保留当前版本，下一轮重试。模块按顺序提交验签。
- 建议分发站点返回 [ETag](https://www.rfc-editor.org/rfc/rfc9110.html#section-8.8.3)，文件变化时更新它。客户端完整接收一批更新后，在本次运行的后续请求中带上 [If-None-Match](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.2)。站点返回 304 时跳过下载。下载或接收失败后下一轮重新获取整批内容。版本和签名仍由本机独立检查。

## 验证和回退

每个模块包含 `id`、`version`、`api`、`code`、`signature` 五项。签名覆盖固定的用途标识和前四项。[store.mjs](../../src/retainnote/server/updates/store.mjs) 以固定顺序编码，使用 Node.js 的 [sign](https://nodejs.org/api/crypto.html#cryptosignalgorithm-data-key-callback) 和 [verify](https://nodejs.org/api/crypto.html#cryptoverifyalgorithm-data-key-signature-callback)。API 1 的普通模块用 UTF-8 源码，`agent-host` 用 gzip 后的 Base64 文本。两者的 `code` 都不能超过 8 MiB。AI 宿主源码上限 32 MiB，验签并核对模块身份后才按该上限解压。

客户端在本机应用数据目录下按公钥指纹分库存储。SQLite 事务分别记录暂存和启用，读取代码时再次验签。未启用的相同暂存包可以重试。激活、拒绝或回退后，旧版本号都不能再次安装。运行时可以沿已启用的历史回退。手动 `rollback` 和 `restore` 会用更高序号重新签发上一版代码或恢复内置版的指令。

保护本机配置和数据库。保留历史版本会占用磁盘，删除该数据库也会删除最高版本记录。防重放依赖本机记录，无法识别首次安装时被延迟投递的有效旧包，也无法抵抗本机数据库整体被恢复到旧备份。换密钥时旧更新不会沿用。

如私钥泄露，先停止分发，使用 `RETAINNOTE_UPDATES_DISABLED=1` 启动以跳过已安装的模块和网络检查。通过可信的整包发布渠道换发固定新公钥的安装包，不接受由旧密钥自行指定的新公钥。
