# 《信号纪元》X Layer 上线手册

适用于游戏独立域名的首次发布和后续升级。所有命令都从仓库根目录运行。**合约部署会花费 Gas，命令行使用部署人私钥逐笔自动签名，不会弹出浏览器确认框。** 先用隔离账户、独立数据库和测试域名演练。部署时确认链和金库，正式开放前完成合约审计、经济参数与权限复核。

## 最短发布路径

1. 安装 Node.js 24、npm 和带 Compose 的 Docker 引擎，Windows 选择 Linux 容器。执行 `npm ci` 和 `npm run install:contracts`。确认 [自检](#发布前自检) 成功。准备下文的域名、环境和资金账户。
2. 把 [.env.production.example](.env.production.example) 复制为未跟踪的 `.env.production`。填写两处域名、数据库口令、JWT、网络、部署人、权威签名人和金库。部署人与权威签名人使用不同账户。**演练时请先把默认 `mainnet` 改为 `testnet`。**
3. 在隔离的部署机执行 `npm run deploy:xlayer:testnet`。主网首次发行时换成主网专属环境和 `npm run deploy:xlayer:mainnet`，两条命令只选当前网络的一条。完成后将生成的 `deployments/xlayer-网络名.json` 送至应用主机同一相对路径，核对文件摘要。部署机与应用主机为同机时直接读取生成文件。提名多签后逐份接受所有权。
4. 在应用主机确认部署人私钥已移除，确认配置及清单匹配。首次启动和更新应用都用以下命令。

```sh
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build --wait
```

5. 完成 [上线验收](#上线验收)，再发布旧官网入口。普通应用升级只需第 4、5 步，保留清单、数据库和持久卷。**不重复发行合约。**

## 发布前自检

开发或 CI 使用干净目录，避免读入正式环境和凭据。已包含客户端资源的工作区可直接执行以下命令。Windows 若 PowerShell 限制 npm 脚本，使用 `npm.cmd` 和 `npx.cmd`。浏览器测试在 Windows 使用 Edge，在其他系统先执行 `npx playwright install chromium`。

```sh
npm ci
npm run install:contracts
npm run build:all
npm run test:shared
npm run test:server
npm run test:contracts
npx tsx contracts/local-smoke.ts
npm run test:sim
npm run test:e2e
node scripts/check-infra.mjs --built
```

- 本机体验用 `npm run dev:game`，浏览器打开 `http://127.0.0.1:5179/`。API 与 WebSocket 由开发服务器代理至回环 8787。未配置 `DATABASE_URL` 时，应用自动创建 `game-server/data/realm.sqlite`。单纯切换连接字符串**不会搬迁旧数据**。
- 合约演练用临时 Hardhat 链 31337，验证部署、签名和交割。`test:sim` 使用 1,000 局验证数值分布，浏览器冒烟默认创建独立本机实例。`check-infra` 验证构建文件和容器配置，缺少 Docker 或 Caddy 命令时报告跳过。它不启动容器。
- 可选 `npx tsx scripts/postgres-smoke.ts` 验证真正的 PostgreSQL 事务锁、并发和回滚。先将进程变量 `PG_BIN` 指向含 `initdb`、`postgres`、`pg_ctl` 的绝对目录。脚本创建本机临时集群。须用可运行 `initdb` 的非特权用户，不能指向数据目录。
- 仓库已包含打包所需的全部运行素材，无需访问美术原始工程。

## 填写环境

首次复制时选择当前操作系统对应的命令，已有文件请直接在受控环境检查，避免覆盖。

```powershell
if (-not (Test-Path -LiteralPath .env.production)) {
  Copy-Item -LiteralPath .env.production.example -Destination .env.production
}
```

```sh
umask 077
test -e .env.production || cp .env.production.example .env.production
```

模板包含中文注释。部署脚本及旧站入口依次读取进程环境、`.env`、`.env.production`，同名值保留首个。Compose 命令显式选定 `.env.production`，同名进程变量优先。裸机后端默认读取 `.env`，也可使用 `node --env-file=.env.production game-server/dist/index.mjs`。不要保留互相冲突的旧配置。参考 [Compose 变量展开规则](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/)。

| 字段 | 用法 |
| --- | --- |
| `GAME_DOMAIN`、`GAME_URL` | 前者填独立游戏域名，后者填完整 HTTPS 源，二者只相差 `https://`。禁止子路径、用户信息、参数和片段。Compose 从前者派生服务公开源。部署脚本以后一项生成 NFT 元数据地址。要长期保留该域名及元数据路由。 |
| `JWT_SECRET`、`POSTGRES_PASSWORD` | 各自独立随机值。JWT 至少 32 字符。内部数据库口令自动拼入 URL，建议分别由密钥管理器生成 32 字节十六进制随机值。 |
| `DATABASE_URL` | Compose 默认留空，使用 `postgres:5432` 的 `realm` 库。填入托管连接 URI 则应用改连外部 PostgreSQL。注意下文两种部署差异。 |
| `BOT_COUNT`、`ADMIN_WALLETS` | 新世界初始机器人 0–40，默认 32。运营钱包地址逗号分隔，可留空。运营权限与合约所有权彼此独立。 |
| `XLAYER_NETWORK`、`XLAYER_MAINNET_RPC`、`XLAYER_TESTNET_RPC`、`XLAYER_LEGACY_RPC` | 按下一节选链。服务端使用安全 HTTPS RPC。钱包只收到公开网络配置，私有 RPC 凭据不得交给前端。 |
| `XLAYER_CONFIRMATIONS` | 等待确认深度，1–128，默认 2。结合结算风险和网络最终性另行评估，不能把默认值视作最终性承诺。 |
| `DEPLOYER_PRIVATE_KEY` | 仅部署命令使用。部署账户持有对应网络 Gas 资产，直至多签接受前仍为所有者。可让受控签名环境在执行时临时注入变量。 |
| `TRANSACTION_SIGNER_KEY` | 部署和正式服务使用同一结果签名账户，须与部署人、多签分离。服务端用它签发有效期 300 秒、带 nonce 的 EIP-712 授权，能影响发行及结算。 |
| `TREASURY_ADDRESS`、`MULTISIG_OWNER` | 前者必须是真实可提款的协议金库。后者选填，提交两步所有权移交请求。两项均填地址，绝不填私钥。 |
| `BEM_ADDRESS`、`USDT_ADDRESS` | 按链核实币种、发行方、精度及转账规则。留空对应币种不开放。原生 OKB 无需地址。仅支持精确转账、不重基代币。 |
| `XLAYER_BEM_FEED`、`XLAYER_OKB_FEED`、`XLAYER_CRYSTAL_FEED`、`XLAYER_FEED_TTL_SECONDS` | 可选同链 AggregatorV3 报价须表示每单位资产折合多少 USDT。不能默认把 USD 计为 USDT。最大有效秒数 1–86400，默认 3600。缺少可靠来源请留空。榜单仅聚合能估价的余额，缺价不参与估值。 |
| `NODE_ENV`、`HOST`、`PORT`、`CLIENT_PORT`、`GAME_DB`、`REALM_TEST` | 裸机生产指定 `NODE_ENV=production`、HTTPS 源、数据库及 JWT。开发默认回环 8787 和 5179，`GAME_DB` 仅控制 SQLite。`REALM_TEST=1` 仅限本机非生产测试。禁止把开发服或 QA 配置暴露给玩家。 |
| `PG_BIN`、`SMOKE_URL`、`EVIDENCE`、`SUITES`、`REALM_BROWSER` | 工具进程变量。依次控制 PostgreSQL 本地测试程序目录、冒烟测试服务、证据目录、逗号分隔的测试场景、建筑素材渲染浏览器。测试目标不能指向生产。 |

应用主机仅保留运行时必需项。`.gitignore` 和 `.dockerignore` 排除真实环境文件。部署人私钥不会透传给容器，但当前 Compose 会向后端注入 JWT、数据库连接与结果签名私钥等环境变量。限制宿主和 Docker 管理权限，禁止把 `docker compose config` 的展开值、进程环境、授权头、数据库和浏览器存储发到日志或工单。检查配置使用 `config --quiet`。本版本使用本地 ethers 钱包，未集成远程签名硬件。原生 Docker Secrets 文件需要配合读取逻辑才可接入，参见 [Docker 密钥管理](https://docs.docker.com/compose/how-tos/use-secrets/)。

## 部署七份合约

[OKX 官方 RPC 端点](https://web3.okx.com/zh-hant/onchainos/dev-docs/xlayer/developer/rpc-endpoints/rpc-endpoints)当前列出主网 **196**、测试网 **1952**。原需求中的 **195** 保留为显式旧网，需另行核实端点、钱包预配置及浏览器支持。不能用其他链冒充旧网。

| 网络 | 链 ID | 默认 RPC | 部署命令 |
| --- | --- | --- | --- |
| `testnet` | 1952 | `https://testrpc.xlayer.tech/terigon` | `npm run deploy:xlayer:testnet` |
| `mainnet` | 196 | `https://rpc.xlayer.tech` | `npm run deploy:xlayer:mainnet` |
| `legacy` | 195 | 自行验证 `XLAYER_LEGACY_RPC` | 先 `npm --prefix contracts run compile`，再 `npx tsx scripts/deploy-xlayer.ts legacy` |

发布前核实 OKB 余额及 Gas 预算。确认商业区、街区、前哨的土地初始基价 0.03、0.01、0.02 OKB 是本次工程参数。**土地的 48 小时拍卖时钟从合约创建区块开始。金库配置后交易可直接在链上发起，网站是否开放不影响合约。** 奇数地块固定价，偶数从两倍基价线性降到半价。变更这些参数需在部署前修改 Solidity 并重测，不能靠环境变量改价。核对 [合约交割规则](CHAIN.md) 中 4% 二级交易税、服务费、赛季权重、退款及提现规则。

[scripts/deploy-xlayer.ts](scripts/deploy-xlayer.ts) 先验证链 ID、代币代码及精度，按下面顺序部署，之后配置 `setSigner`、`setMinter`、`setCurrency`、`setFunder`、`setTreasury` 等权限。

| 顺序 | 合约 | 核验重点 |
| --- | --- | --- |
| 1 | SignalMonkeyNFT | 远征角色发行与融合，结果签名人拥有 minter 权限 |
| 2 | SeasonPrizeVault | 赛季池，市场、芯片、土地可入金 |
| 3 | GuildSiegeTreasury | 公会池，核对与赛季池不同的地址及三项入金授权 |
| 4 | SignalMarketplace | 角色、晶矿包托管，核对 NFT、双池和金库 |
| 5 | TapeChipRegistry | 网表哈希登记、租赁分账，核对双池和金库 |
| 6 | BountyEscrow | 悬赏托管、真实击杀凭证、过期退款 |
| 7 | SignalLandNFT | 128 份地契，发行、转让、租赁、布局哈希、1%–15% 服务费与提款 |

若填 `MULTISIG_OWNER`，待整个脚本完成后核对七份 `pendingOwner()`，由提名的多签逐份执行 `acceptOwnership()`，核对各自 `owner()` 和事件。详见 [OpenZeppelin 两步移交](https://docs.openzeppelin.com/contracts/5.x/api/access)。后台的管理员白名单无法代替多签执行。保留部署回执、编译器设置及构建输入，核对 [OKLink 主网](https://www.oklink.com/xlayer) 或 [测试网](https://www.oklink.com/x-layer-testnet) 的链、区块及代码。浏览器源码验证需另行提交。

成功后写入 `deployments/xlayer-mainnet.json`、`xlayer-testnet.json` 或 `xlayer-legacy.json`，包含网络、ABI、字节码摘要、部署区块、币种精度、权威签名地址和金库。复制至应用主机的 `deployments/` 并保持对容器 `node` 用户可读。校验用 PowerShell `Get-FileHash -Algorithm SHA256 -LiteralPath deployments/xlayer-mainnet.json` 或 Linux `sha256sum deployments/xlayer-mainnet.json`。开发与生产网络各自独立存放。

中断时封存 `.partial`、可能存在的 `.next` 和交易回执。先对账部署人 nonce、已发未确认交易、新合约地址、代码摘要、权限和环境。确认无重复部署风险后才用相同代码和环境恢复。已完成的正式清单不能自动覆盖。完成前不要让新所有者接管，否则恢复时原部署人不再有权限。


## 生产服务和数据

1. 独立域名把 A/AAAA 指向实际发布主机。核实 IPv4、IPv6 都能到达。让 Caddy 独占 TCP 80、443，HTTP/3 另用 UDP 443。宿主上已有反向代理时先协调端口与 TLS 终止。保留证书卷，允许出站签证和 RPC 流量。参考 [Caddy 自动 HTTPS](https://caddyserver.com/docs/automatic-https)。
2. 在应用主机运行下列检查和启动命令。为已有生产环境更新前先完成备份。在测试网与主网分设主机或独立项目、端口、域名和存储，避免与默认 `signal-realm` 项目互相重建。

```sh
docker compose --env-file .env.production -f docker-compose.prod.yml config --quiet
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build --wait
docker compose --env-file .env.production -f docker-compose.prod.yml ps
docker compose --env-file .env.production -f docker-compose.prod.yml logs --tail 80 game-server caddy
```

[Dockerfile](Dockerfile) 先构建静态客户端与 Node 服务。Caddy 镜像内的 `/srv/realm` 含客户端产物，不另开 Vite 容器。[Caddyfile](Caddyfile) 转发 `/api`、`/api/*`、`/ws`、`/health`，其余使用静态文件和 SPA 回退。数据库与游戏端口没有发布到宿主。`game-server` 在启动时读取只读挂载的部署清单，浏览器请求同源 `/api/chain/config`。更新清单后要重启后端，只有文件内容改变时可执行以下命令。若同时改了环境变量，使用前面的 `up` 命令重建相应容器。

```sh
docker compose --env-file .env.production -f docker-compose.prod.yml restart game-server
```

**数据库选项**

- 默认 Compose 采用 `postgres:17-alpine`，数据在 `postgres_data` 持久卷。服务启动时执行 `CREATE TABLE IF NOT EXISTS signal_realm_v1`。试玩和正式记录按 `demo`、`wallet-链号` 分行。更新采用事务与 `SELECT ... FOR UPDATE`，异常回滚。现有卷不会因修改 `POSTGRES_PASSWORD` 自动重置数据库用户口令。
- 托管 PostgreSQL 需要可达的网络、按服务商要求验证证书的 TLS 配置、正确编码的连接 URI、建表及读写权限。**原样 Compose 即使填写外部 `DATABASE_URL`，仍要求 `POSTGRES_PASSWORD` 并启动内部 postgres**。此时内部库不是业务数据源，必须备份实际托管库。若只希望使用托管库，应在独立部署配置移除内部数据库及关联健康依赖，或单独托管应用与静态文件。
- 裸机部署先 `npm run build:all`，保留正式依赖及 `deployments/`，前端发布 `game-client/dist/`。在配置中启用 `NODE_ENV=production`，指定托管数据库、回环监听和服务域名，再启动 `node --env-file=.env.production game-server/dist/index.mjs`。自管反代需按真实路径修改静态根目录与上游地址，保持 HTTPS 同源、单层可信代理、WebSocket 升级和应用进程托管。裸机没有 Compose 自动拼接内部数据库地址的行为。
- **同一世界只运行一个游戏后端实例。** 世界模拟、会话挑战、在线状态和帧广播保存在进程内。数据库行锁不能同步多个模拟器。容量上线前另做真实连接、数据库延迟及 RPC 限流压测。1,000 局数值模拟不能替代并发容量测试。

## 上线验收

以下检查在应用主机读取 `.env.production` 中的公开源，验证服务版本、链号与部署清单。缺少清单时系统仍可启动，但链上配置会返回 `manifest: null`，不能判定正式服验收成功。

```sh
node --env-file=.env.production --input-type=module -e "import assert from 'node:assert/strict'; import fs from 'node:fs'; const n=process.env.XLAYER_NETWORK,u=process.env.GAME_URL; const read=async path=>{const r=await fetch(u+path);assert.equal(r.status,200);return r.json()}; const h=await read('/health'),c=await read('/api/chain/config');assert.equal(h.healthy,true);assert.equal(h.hz,20);assert.equal(h.network,n);assert.equal(c.network,n);assert.equal(c.manifest?.chainId,{mainnet:196,testnet:1952,legacy:195}[n]);assert.equal(Object.keys(c.manifest.contracts).length,7);assert.deepEqual(c.manifest,JSON.parse(fs.readFileSync('deployments/xlayer-'+n+'.json','utf8')));console.log('OK',n,h.hz,Object.keys(c.manifest.contracts))"
```

上线前以真实测试钱包和测试网逐项核对。主网仅执行经过批准的受控交易，避免把冒烟数据、赠送资源或模拟撮合带入正式账本。

- [ ] HTTPS 有效，中文和 `/?lang=en` 可访问。图片、高清资源和 JS 正确返回，`/ws` 完成 101 升级、鉴权和连续游戏帧。刷新和重新连接可恢复账户。
- [ ] 访客登录与 OKX Wallet 或兼容 EIP-6963 钱包 SIWE 登录互相隔离。签名域名、URI、链号正确。签名挑战一次有效 5 分钟。钱包会话 4 小时，试玩会话 30 天。切换账户、拒签、错误网络都给出明确提示。
- [ ] 正式钱包打开链上面板成功。该请求还会验证 RPC 链号、七份合约代码及签名人。`/health` 和公开配置只证明进程和静态清单可读。核对交易前 Gas、币种与授权金额，确认后查回执及 OKLink。
- [ ] 测试网两账号完成非初始猴发行、同星融合、芯片登记和租用、角色与晶矿挂单及交割、悬赏与赛季证明。核对未到期单、拒签恢复、重复领款拦截、4% 税与卖家可提款余额。没有合格战果或到期赛季时不要制造假凭证。
- [ ] 地契固定价及荷兰拍、转售、出租、布局和服务费真实收款及核销。核对租期内控制人、租期结束后权限与重复回执拒绝。
- [ ] 管理员钱包签名进入后台，核对正式与试玩切换、在线数、奖池与税收、机器人、世界 Boss 及国战。未授权钱包不能进入。**助威池参与仅限试玩晶矿**，正式服可观战与发弹幕，不开放真实资产助威。
- [ ] 可观测性覆盖代理错误、WebSocket 中断、数据库延迟与卷空间、RPC 错误、签名拒绝、预言机时效、交易确认和金库对账。执行一次隔离恢复演练。保存版本、清单摘要和不含凭据的核验记录。

## 备份、升级和应急

使用内部数据库时，可在项目外的受控备份目录保存 PostgreSQL 自定义格式归档。以下命令用容器内文件避免 Windows 终端对二进制流重新编码。`../realm-backups` 需提前创建并限制访问，每次使用唯一归档名。备份完成后按安全策略加密、异地留存并核对摘要。外部托管库使用其快照、时间点恢复或针对真实外部库的备份流程。

```sh
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres pg_dump -U realm -d realm -Fc -f /tmp/realm.dump
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres pg_restore --list /tmp/realm.dump
docker compose --env-file .env.production -f docker-compose.prod.yml cp postgres:/tmp/realm.dump ../realm-backups/realm-release.dump
```

仅在全新隔离的恢复环境中运行后续命令，使用独立数据库名，不连接生产应用。`pg_restore --list` 仅检查目录，成功导入并核对记录才算恢复演练。参考 [PostgreSQL 备份](https://www.postgresql.org/docs/17/app-pgdump.html) 和 [恢复](https://www.postgresql.org/docs/17/app-pgrestore.html) 文档。

```sh
docker compose --env-file .env.production -f docker-compose.prod.yml cp ../realm-backups/realm-release.dump postgres:/tmp/rehearsal.dump
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres createdb -U realm realm_rehearsal
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres pg_restore -U realm -d realm_rehearsal --no-owner --exit-on-error /tmp/rehearsal.dump
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres psql -U realm -d realm_rehearsal -c "SELECT domain,revision,octet_length(state) FROM signal_realm_v1"
```

- 更新前记录旧版本、镜像摘要、持久卷、证书、数据库版本及完整部署清单。证书私钥和签名密钥按独立密钥管理流程备份。先暂停接入或安排短维护窗口，再让后端收到 SIGTERM 并完成写入。避免强制终止和删除持久卷。
- 发现风险时先限制业务入口，记录链号、区块、交易哈希及账本版本。停服务无法阻止外部直接调用合约。如需暂停，由每份受影响合约的实际所有者签署 `pause()` 并核验 `paused()`，必要时联动双池和市场。暂停也会影响相关提款。复核后逐一 `unpause()`。
- 权威签名人泄露时，隔离服务并暂停相关合约。所有者为七份合约分别 `setSigner`，在猴 NFT 取消旧 `setMinter` 授权并授予新签名人。核验链上状态后更新清单 `signer` 和 `TRANSACTION_SIGNER_KEY`，保留旧清单审计副本，重建应用并复测。JWT 泄露需轮换 `JWT_SECRET`、重启后端并强制重新登录。
- 应用回滚用已核验的前一版本及兼容数据结构。链上历史不可随数据库回退。恢复业务前逐笔对账备份点后的晶矿锁单、交割收据、土地服务、授权和赛季结算，防止重复发放。不能以重部署合约代替事故处理。

