# TapeMonkey · Signal Realm ｜ 信号纪元

[进入官方网站试玩](https://tapemonkey.world/realm/) · [English](https://tapemonkey.world/realm/?lang=en)

在信号之城组建一主两副的猴子小队，带入芯片，穿越战区并携带战利品撤离。公开试玩使用游客账户。试玩进度和道具仅用于测试，不代表链上资产。

## 本地联机

请在包含此文件的游戏子目录执行命令。需要 Node.js 22.18 或以上版本，推荐 Node.js 24。

```sh
npm ci
npm run dev:game
```

打开 [本地游戏](http://127.0.0.1:5179/?lang=zh)。Vite 将 API 和 WebSocket 转发到同机 8787 端口。用普通窗口和隐私窗口分别创建游客账户，在同一主城验证联机。开发数据保存在 `game-server/data/`。无需部署合约或提供私钥。游戏已包含运行时美术素材与角色目录。

## 验证

```sh
npm run build:all
npm run test:infra
npm run test:shared
npm run test:server
npm run test:client
npm run test:sim
```

先完成上述构建，再按需要运行本地浏览器和合约测试。浏览器测试使用 Playwright，合约测试使用本地 Hardhat 网络。

```sh
npx playwright install chromium
npm run test:e2e
npm run test:visual
npm run install:contracts
npm run test:contracts
```

## 部署与素材

- 游戏需要持续运行的 Node.js 服务、持久化数据库和 WebSocket 代理。构建产物位于 `game-client/dist/` 与 `game-server/dist/`。仅发布静态网页无法联机。
- 独立域名部署请参考 [部署说明](DEPLOY_XLAYER.md) 和 [链上交割说明](CHAIN.md)。[环境模板](.env.production.example) 未包含任何账户凭据。真实部署与签名需要单独配置，切勿将密钥、会话文件、数据库或交易回执提交到仓库。
- [第三方声明](THIRD_PARTY_NOTICES.txt) 记录依赖许可，合约以文件内的 SPDX 声明为准。第三方依赖许可不授予 TapeMonkey 品牌、角色或美术素材的使用权。
