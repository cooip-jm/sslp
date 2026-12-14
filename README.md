# SSLP — SideStore Loopback for OpenWrt

[![Build OpenWrt IPK and APK](https://github.com/cooip-jm/sslp/actions/workflows/build.yml/badge.svg)](https://github.com/cooip-jm/sslp/actions/workflows/build.yml)

一个带 LuCI 页面的 SideStore Loopback 插件。它让连接到 OpenWrt 局域网的 iPhone / iPad 在**不开启 StosVPN、LocalDevVPN 或 SideStore WireGuard 隧道**的情况下安装和刷新 SideStore 应用。

> 本插件只处理 SideStore 的 Loopback 网络通道，不签名 IPA、不保存 Apple ID，也不提供 Anisette 服务。

## 功能

- 使用 nftables 对调 SideStore 数据包的源 / 目的 IPv4 地址，无用户态转发进程。
- 默认仅允许 `lan`，可选择一个或多个 OpenWrt 网络，避免 WAN 侧触发。
- 默认虚拟地址 `10.7.0.1`，可按需修改。
- LuCI 中显示规则状态、网络设备、命中包数、回环流量、开机启动状态和版本。
- LuCI 中查看 Loopback 记录，支持 IP / 协议筛选及每 5 秒自动刷新最近 500 行。
- 规则通过单个 nft 事务原子替换，失败时保留旧规则。
- 日志限速采样，只写入内存系统日志，不持续写闪存。
- 同一个软件包支持所有路由器架构（`PKGARCH := all`）。
- GitHub Actions 同时构建传统 `ipk` 和新版 OpenWrt `apk`，附简体中文语言包。

## 系统要求

- OpenWrt 22.03 或更新版本，使用 **fw4 + nftables**。
- 已安装 LuCI。
- iOS 设备通过 Wi-Fi 连接到该 OpenWrt 路由器，并与路由器处于同一二层网络。
- 默认 LAN 防火墙策略可用；如果自定义了访客网络，需允许该网络的同区域转发。
- AP / 无线客户端隔离必须关闭，否则反射数据包无法回到 iOS 设备。

不支持老式 iptables-only 固件。OpenWrt 25.12+ 使用 APK，24.10 及更早版本通常使用 OPKG / IPK。

## 下载与安装

在 [Releases](https://github.com/cooip-jm/sslp/releases) 下载对应包管理器的文件。每次构建包含：

| 文件 | 作用 |
| --- | --- |
| `luci-app-sidestore-loopback` | 主程序、LuCI 页面和服务 |
| `luci-i18n-sidestore-loopback-zh-cn` | 简体中文语言包 |

### OpenWrt 25.12+（APK）

把两个 `.apk` 上传到路由器 `/tmp`，然后执行：

```sh
apk add --allow-untrusted /tmp/luci-app-sidestore-loopback-*.apk
apk add --allow-untrusted /tmp/luci-i18n-sidestore-loopback-zh-cn-*.apk
```

### OpenWrt 24.10 及更早版本（IPK）

把两个 `.ipk` 上传到路由器 `/tmp`，然后执行：

```sh
opkg update
opkg install /tmp/luci-app-sidestore-loopback_*_all.ipk
opkg install /tmp/luci-i18n-sidestore-loopback-zh-cn_*_all.ipk
```

安装后默认启用并设为开机启动。刷新 LuCI，在 **服务 → SideStore Loopback** 中配置。

## SideStore 使用步骤

1. 将 iPhone / iPad 连接到路由器的 LAN Wi-Fi。
2. 在 SideStore 的 **Connection Config** 中关闭 **Use Local VPN**。
3. 关闭 iOS 上的 **StosVPN、LocalDevVPN、SideStore WireGuard** 等同类隧道，避免抢占 `10.7.0.0/24` 路由。
4. 确认插件中“规则状态”为“已启用”，默认地址为 `10.7.0.1`，允许网络包含设备所在的 `lan`。
5. 打开 SideStore，安装或刷新应用。
6. 如有问题，在插件的 **Loopback 记录** 区域查看自动刷新的记录，或点击“刷新记录”。

离开此局域网后，路由器无法代替 iOS 本机 VPN；外出时仍需使用 SideStore 支持的其他通道。

## Loopback 记录说明

记录来自 nftables 的限速内核日志，包含时间、入接口、源 / 目的地址、协议和端口等数据包头信息，不记录数据载荷。默认每分钟最多 30 条，可在页面调整为 1–1000，或完全关闭。

记录只用于诊断：

- 采用采样限速，不是每个数据包都有独立日志。
- 重启后消失，系统日志环形缓冲区覆盖后也会消失。
- 不记录 Apple ID、应用内容或 IPA 数据。

也可以在 SSH 中查看：

```sh
/usr/sbin/sidestore-loopback status
/usr/sbin/sidestore-loopback logs 200
/usr/sbin/sidestore-loopback rules
logread -e 'sslp IN='
```

## 工作原理

SideStore 刷新时会让 iOS 连接虚拟电脑地址 `10.7.0.1`。插件在路由器 PREROUTING 阶段拦截数据包：

```text
修改前：SRC=10.0.1.50  DST=10.7.0.1
修改后：SRC=10.7.0.1  DST=10.0.1.50
```

随后数据包被路由回原来的 iOS 设备，使 iOS 与 SideStore 提供的本机服务完成通信。规则设置 `notrack`，避免连接跟踪把回送流量错误关联。该思路与 StosVPN 和 `xddxdd/sidestore-vpn` 相同。

## GitHub Actions 构建

无需在本机安装 OpenWrt SDK。工作流使用官方 SDK：

| 格式 | OpenWrt SDK | 构建目标 |
| --- | --- | --- |
| IPK | 24.10.4 | `x86/64`（产物为 `all` 架构） |
| APK | 25.12.6 | `armsr/armv8`（产物为 `all` 架构） |

- push、pull request 或手动运行：在 Actions 页面下载 `openwrt-ipk` / `openwrt-apk` 构建产物。
- 推送 `v*` 标签：自动把全部软件包和 `SHA256SUMS` 附加到对应 GitHub Release。

```sh
git tag v1.0.0
git push origin v1.0.0
```

普通构建只需要 GitHub Actions 默认权限；标签发布由工作流的 release job 使用 `contents: write` 权限完成。

## 源码结构

```text
luci-app-sidestore-loopback/
├── Makefile
├── htdocs/luci-static/resources/view/sidestore-loopback.js
├── po/zh_Hans/sidestore-loopback.po
└── root/
    ├── etc/config/sidestore_loopback
    ├── etc/init.d/sidestore-loopback
    ├── etc/uci-defaults/99-sidestore-loopback
    ├── usr/sbin/sidestore-loopback
    └── usr/share/{luci,rpcd}/...
scripts/build-sdk.sh
.github/workflows/build.yml
```

## 卸载

APK：

```sh
apk del luci-i18n-sidestore-loopback-zh-cn luci-app-sidestore-loopback
```

IPK：

```sh
opkg remove luci-i18n-sidestore-loopback-zh-cn luci-app-sidestore-loopback
```

卸载脚本会停止并删除 nftables 表。UCI 配置按包管理器规则处理；手动清理可执行 `rm /etc/config/sidestore_loopback`。

## 致谢与许可

- [SideStore / StosVPN](https://github.com/SideStore/StosVPN)：Loopback 数据包反射思路。
- [xddxdd/sidestore-vpn](https://github.com/xddxdd/sidestore-vpn)：Linux 与 nftables 实现参考。
- [LitchiCherry/loopbackviawifi](https://github.com/LitchiCherry/loopbackviawifi)：原子规则替换、统计和 SideStore 配置参考。

本项目使用 [MIT License](LICENSE)。
