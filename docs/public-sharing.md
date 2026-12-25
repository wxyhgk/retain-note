# 在服务器上部署单页共享

访客只需要浏览器和有效邀请链接。所有者仍从本机打开工作区，创建邀请和管理权限。公网服务只提供访客页面和协作连接，**不要把工作区 4321、设备配对 4343 或局域网共享 4344 转发到公网**。

以下地址用于演示。请替换成自己控制的公网 IP、域名和相应端口。先按 [README](../README.md) 安装并配置笔记目录。正式部署用 `RETAINNOTE_NOTES_DIR` 指定笔记目录。`RETAINNOTE_BLOG_DIR` 专供测试，会把访客服务限制在回环地址和临时端口。

## 直接使用公网 IP

1. 保持 RetainNote 运行。打开笔记，点「共享 → 公网」。输入 `203.0.113.27`，默认生成 `https://203.0.113.27:4345/` 开头的邀请。支持 IPv6，带端口时写成 `[2001:db8::10]:4345`。
2. 选择最少需要的权限和有效期，点「创建公网链接」。确认公网地址准确后复制链接或展示二维码。请保留 `#` 后的邀请凭据，不要公开粘贴到工单、日志或截图中。
3. 直连需要访客可达服务器的 TCP 4345。若云平台做了端口映射，例如外部 8443 转到服务器 4345，请填写 `203.0.113.27:8443`。只填 IP 或域名会用监听端口，完整 HTTPS 地址不写端口则使用 443。点击创建不会自动更改防火墙、安全组、DNS 或路由器。
4. 未提供证书时，直连模式使用自签名证书。打开「核对公网 HTTPS 证书」，通过可信渠道核对 SHA-256 指纹。指纹不符请勿继续。正式对外部署建议使用浏览器信任的证书或下方反向代理。

同一服务同时使用一个公网地址。更改地址前，请撤销各页使用旧地址的公网链接。访客加入、编辑和撤销的操作见[功能说明](features/page-sharing.md)。

## 固定对外地址和证书

如果服务器没有图形界面，可通过 SSH 本地端口转发管理工作区。以下示例假设管理端、服务器的 4321 均可用。将 `notes.example.com` 替换成 SSH 配置中的目标。

```sh
ssh -N -L 127.0.0.1:4321:127.0.0.1:4321 notes.example.com
```

在服务器端启动应用时让工作区只监听 127.0.0.1。在管理端浏览器打开 `http://127.0.0.1:4321/retainnote`。这条隧道能管理整个工作区，只供所有者使用。访客使用单独的 HTTPS 链接。

在运行 RetainNote 的服务环境中设置下列变量，启动或重启后生效。下面示例使用已有的证书链和配套 PEM 私钥。只使用自签名证书时去掉两行 TLS 配置。

```sh
export RETAINNOTE_SHARE_PUBLIC_URL=https://share.example.com:4345
export RETAINNOTE_SHARE_TLS_CERT="$CERT_CHAIN_FILE"
export RETAINNOTE_SHARE_TLS_KEY="$PRIVATE_KEY_FILE"
npm run retainnote:serve -- --host 127.0.0.1
```

| 环境变量 | 含义 |
|---|---|
| `RETAINNOTE_SHARE_PUBLIC_URL` | 固定为唯一允许生成邀请的外部地址，支持 IP 和域名。只能使用 HTTPS 根地址，不接受账号、路径、查询或片段。留空时可在本机界面指定直连地址。 |
| `RETAINNOTE_SHARE_PUBLIC_PORT` | 访客服务实际监听的 TCP 端口，默认 4345。外部端口可不同。直连 IPv4 和域名时监听 IPv4，使用 IPv6 地址时监听 IPv6。 |
| `RETAINNOTE_SHARE_PUBLIC_MODE` | 默认 `direct` 使用 HTTPS 直连。选 `proxy` 必须配置公网 URL，仅在 127.0.0.1 接收同机代理的 HTTP 请求。选 `off` 禁止公网邀请并停用公网入口，局域网功能独立。 |
| `RETAINNOTE_SHARE_TLS_CERT` 与 `RETAINNOTE_SHARE_TLS_KEY` | 直连自有证书链和私钥文件路径。两项与固定 URL 一起设置。地址要与证书匹配。换证后需重启服务或重新开启公网监听。私钥放在仓库及笔记目录之外。 |

仅配置地址不会开启公网监听。创建第一条公网邀请后启动，最后一条失效后自动关闭。重启时只恢复与当前地址、接入方式和地址来源匹配的有效邀请。禁用入口会暂停访问，如需永久失效请撤销邀请。

## Nginx 终止 HTTPS

适合已有域名、证书和 443 端口的服务器。仅将公网流量转给同机的访客端口。RetainNote 和 Nginx 需能共享同一回环网络。

```sh
export RETAINNOTE_SHARE_PUBLIC_URL=https://share.example.com
export RETAINNOTE_SHARE_PUBLIC_MODE=proxy
npm run retainnote:serve -- --host 127.0.0.1
```

把下面的 `location` 放进 `share.example.com` 专用的 HTTPS 虚拟主机。服务器上的证书和私钥由 Nginx 管理。使用独立域名的根路径，保留外部 Host、Origin 和 WebSocket 升级头。不要给访客代理任何工作区路由。

```nginx
location / {
    proxy_pass http://127.0.0.1:4345;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 90s;
}
```

配置说明见 [Nginx WebSocket 代理文档](https://nginx.org/en/docs/http/websocket.html)。公网服务在首条邀请创建之前没有监听，代理这时可能返回 502。先创建短时只读邀请，再打开完整链接检查。若页面能打开但一直重连，请检查 `/socket` 是否成功升级，以及 Host、端口和 HTTPS 来源是否与配置一致。
