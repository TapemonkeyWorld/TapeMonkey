# Signal Realm 链上交割与复核

本游戏的发行、土地和交易均与原官网创世系列隔离。为钱包正式服单独建账。试玩不产生链上凭证。当前交付为可部署工程及本机测试结果，无实网交易记录或审计背书。

## 启动前

在工程根目录运行。Node.js 22.18 以上，建议使用 24。根目录安装 npm 依赖后，合约另有锁文件和本地编译器。

```sh
npm ci
npm run install:contracts
npm run test:contracts
npx tsx contracts/local-smoke.ts
```

最后一条在 Hardhat 临时链 31337 上运行实际部署流程。在系统临时目录写测试清单，通过回环 HTTP 核验服务端签名、交割与回执。不会配置生产网络。合约源位于 `contracts/src`，`test/Fixtures.sol` 仅在测试中实例化。

## 部署参数

请使用仓库外的安全密钥存储，并按部署环境注入。也支持根目录未跟踪的 `.env` 或 `.env.production`，同名值优先使用进程环境，其次为 `.env`。勿向 Web 包、镜像、前端变量或代码库复制私钥。部署脚本通过本地私钥签名，运行即可能花费真实 Gas。

| 变量 | 用途 |
|---|---|
| GAME_URL | 游戏公开 HTTPS 源，须与 SIWE 的域名和页面一致，用于生成元数据 URL |
| XLAYER_NETWORK | 主网 mainnet，测试网 testnet，明确启用旧测试网时为 legacy |
| XLAYER_MAINNET_RPC | 可选，默认 https://rpc.xlayer.tech，链 196 |
| XLAYER_TESTNET_RPC | 可选，默认 https://testrpc.xlayer.tech/terigon，链 1952 |
| XLAYER_LEGACY_RPC | 仅链 195，必须给出可用且已核实的 HTTPS 端点 |
| XLAYER_CONFIRMATIONS | 部署与服务端交割确认深度，默认 2，范围 1–128。实网按运营风险另行设置 |
| DEPLOYER_PRIVATE_KEY | 有 Gas 的部署账户，完成部署后必须从运行环境移除 |
| TRANSACTION_SIGNER_KEY | 单独的游戏结果签名账户，服务端签发 300 秒有效的 EIP-712 授权 |
| TREASURY_ADDRESS | 协议金库地址，主动提取各合约中已记账的收入 |
| MULTISIG_OWNER | 可选，发起七份合约所有权两步移交。多签需逐一执行 acceptOwnership |
| BEM_ADDRESS、USDT_ADDRESS | 该网络经人工核验的 ERC-20。未提供的币种不开放，仅支持精确到款、非重基、非通缩代币。原生 OKB 始终可用 |
| XLAYER_BEM_FEED、XLAYER_OKB_FEED、XLAYER_CRYSTAL_FEED | 可选，仅接受对应单位直兑 USDT 的 AggregatorV3 报价地址。须核实报价方向及单位，不自动把 USD 当作 USDT |
| XLAYER_FEED_TTL_SECONDS | 预言机报价最大有效时长，默认 3600 秒。过期或缺失记为不可用。排行榜只合计可估值的已配置链上同质化余额，不为 NFT 编造报价 |
| ADMIN_WALLETS | 正式服 SIWE 管理员地址，以逗号分隔。合约暂停仍需真正所有者签名 |

[OKX 当前 RPC 文档](https://web3.okx.com/zh-hant/onchainos/dev-docs/xlayer/developer/rpc-endpoints/rpc-endpoints)列明主网 196、测试网 1952。用户要求的 195 作为独立旧网络选择保留。旧网须自行核实可用性。`XLAYER_NETWORK` 必须与部署命令匹配。

```sh
npm run deploy:xlayer:testnet
# 仅在明确使用旧链 195 并核实端点时
npx tsx scripts/deploy-xlayer.ts legacy
# 测试验收后，切换主网变量及账户再执行
npm run deploy:xlayer:mainnet
```

脚本先核验 RPC 网络和资产合约，再按依赖部署七份合约，校验字节码，授权签名人、铸造、入金、代币和金库权限。结果为 `deployments/xlayer-网络名.json`，含所有地址、ABI、字节码摘要、区块号和币种精度。运行容器须只读挂载此目录并重启。游戏服务根据同一个清单提供 `GET /api/chain/config`，前端读取此端点。无需手工复制地址。私有 RPC 不包含在清单中。

已完成的部署不会自动覆盖。若中途失败，保留 `.partial` 文件与交易回执，核对链上交易、环境、权限与源码后再恢复相同命令。若交易发出后程序在收到回执前中断，先核对是否已有新合约，避免重复付费。多签接管前确认全部部署步骤已完成。

## 业务规则与边界

- 游戏角色可铸造独立远征版，同一游戏 ID 仅发行一次，烧毁不恢复名额。免费初始角色不开放铸造。链上买卖、同星融合、属性继承以链上持有人为准，链上版不转移游戏账号或其私人进度。
- 流片后可登记作者自有网表哈希，门数 1–256。官方电路编号字段为 0 代表未绑定，不虚构 TapeOut 认证。租期七天，续租累加，作者得 10%，4% 按交易税分流，余下 86% 补入该币种赛季池。确认后在钱包面板同步授权。
- 市场托管 NFT 或经服务器签章的晶矿包。挂单确认前游戏账户已锁定晶矿。签名中断时可在钱包中恢复挂牌或先上链解锁，再凭已确认的收款人领取。交割回执由链号、市场地址和矿包编号构成，在数据库事务中核销。卖家主动取款。
- 二级交易扣 4%，其中 2.5% 赛季、1% 公会、0.5% 金库。按代币最小单位向下取整，税内舍入差额归金库。每周四 UTC 00:00 切季，按冻结的合资格钱包权重生成确定性 Merkle 证明。首位申请者提交签名根，之后各自领取。每个币种单独结算。没有合资格账号时资金留在原周轮次，未设置任意提走通道。
- 悬赏托管七天，需正式钱包目标，服务端仅验悬赏发布后的真实击杀。猎人点击核验、签名确认即由合约支付。未领取的过期悬赏由发布者退款。偷电记录不能直接兑换链上赏金。
- 土地限 128 块，1–36 商圈、37–116 街区、117–128 前哨。奇数固定价，偶数从双倍价在 48 小时内线性降至半价。初始基价分别为 0.03、0.01、0.02 OKB，均为本次工程取值，实网前须确认。荷兰拍多付部分记入余额。租期 1 小时至 365 天，租户独立设置布局哈希和费率，期间禁止转让。到期恢复原主设置，出售清除布局。服务使用者支付含费总价，当前控制人获 1%–15%，剩余归金库。后端逐笔复核确认深度、付款人、地块、业务 ID、金额和区块归属。
- 钱包通过 EIP-6963 或浏览器注入选择，优先展示 OKX。应用交易逐笔预估 Gas 并请求签署。授权 NFT 使用单只 approve，ERC-20 只批准所需数量。交易确认中保留 OKLink 链接。钱包取消或超时后宜先核对链上状态。暂停、恢复使用合约所有者权限，受单独的管理员界面检查约束。
- 生产前还需独立合约审计、权限和密钥托管复核、版权与经济政策确认、预言机及实际钱包和测试网验证。签名者能授权铸造、结算根和战果，须隔离保护。部署与真实玩家资金托管均不在本地验证范围内。防护参考 [OpenZeppelin 权限与两步移交](https://docs.openzeppelin.com/contracts/5.x/api/access)、[EIP-712](https://docs.openzeppelin.com/contracts/5.x/api/utils/cryptography) 及[报价接口](https://docs.chain.link/data-feeds/api-reference)。

## 本机验证

- 安装合约依赖后运行 npm run test:contracts 验证本地 Hardhat 合约及 HTTP 交割。
- PostgreSQL 并发验证需要本地临时服务器。设置 `PG_BIN` 为可执行文件目录后运行 `npx tsx scripts/postgres-smoke.ts`。脚本创建独立集群并仅在 127.0.0.1 监听，使用随机口令，忽略外部数据库配置。四个连接池竞争相同行，另测真实钱包桥接、回滚、幂等交割和重启后防重。
