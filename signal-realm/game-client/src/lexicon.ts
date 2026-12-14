import type { Family, Zone, Station, SideAction, Loot } from '../../shared/battle-types'
import type { Board, Item } from '../../shared/model'

export const phrases = (en: boolean) => (zh: string, english: string) => (en ? english : zh)
export const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 })
export const short = (s: string) => (s.length > 18 ? s.slice(0, 9) + '…' + s.slice(-6) : s)
export const timer = (s: number) =>
  [Math.floor(Math.max(0, s) / 60), Math.max(0, Math.floor(s) % 60)]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
export const at = (time: number, en: boolean) =>
  new Date(time).toLocaleString(en ? 'en-US' : 'zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
export const stationText: Record<Station, [string, string, string, string]> = {
  expedition: [
    '远征传送门',
    'Expedition',
    '风暴没有脚印。看门上的绿灯，它比指南针靠谱。',
    'The storm leaves no tracks. Trust the green gate over the compass.',
  ],
  market: [
    '自由交易行',
    'Market',
    '你出矿，我出价。先说好，算盘上的灰尘也归我。',
    'Your ore, my quote. Even the dust on this abacus is mine.',
  ],
  forge: [
    '流片工坊',
    'Forge',
    '第 257 个门？请在我退休以后再来排队。',
    'A 257th gate? Come back after I retire.',
  ],
  fusion: [
    '合宠祭坛',
    'Fusion',
    '再小的火花也记得自己最初落在哪块晶圆。',
    'Even a spark remembers its first wafer.',
  ],
  summon: [
    '招募厅',
    'Summon',
    '八条频带，千种回声。听见谁在敲门了？',
    'Eight bands. A thousand echoes. Who’s knocking?',
  ],
  guild: [
    '公会与城战',
    'Guilds',
    '旗帜交给我，三座塔和王座交给你。',
    'I’ll hold the banner. Take the towers and the throne.',
  ],
  honor: [
    '荣耀广场',
    'Hall of fame',
    '今天的铜像，昨天还在这里问路。',
    'Yesterday that statue was asking me for directions.',
  ],
  base: [
    '私人基地',
    'Home base',
    '电量少了？先看看窗户外头有没有香蕉皮。',
    'Charge missing? Check for peels under your window.',
  ],
  tower: [
    '无尽信号塔',
    'Spire',
    '每十层换一把锁，带两把会思考的钥匙吧。',
    'A new lock every ten floors. Bring two keys that can think.',
  ],
  pass: [
    '赛季通行证',
    'Season pass',
    '七昼夜走完一圈，故事从来不会清零。',
    'A seven-day orbit. Your story lives on.',
  ],
  collection: [
    '猴族图鉴',
    'Archive',
    '电路会留指纹。每次相逢都算数。',
    'Circuits leave fingerprints. Every encounter counts.',
  ],
  bounty: ['悬赏公告板', 'Bounties', '赊账可以，赊仇不行。', 'I lend coins. Grudges are cash only.'],
}
export const stationName = (s: Station, en: boolean) => stationText[s][+en]
export const zones: Record<Zone, [string, string, string]> = {
  city: ['信号之城', 'Signal City', '#beff53'],
  green: ['新手信号谷', 'Signal Vale', '#7fe79f'],
  yellow: ['脉冲荒原', 'Pulse Steppe', '#ffc550'],
  red: ['高压裂谷', 'Voltage Rift', '#ff776c'],
  black: ['核心硅渊', 'Silicon Abyss', '#cea0ff'],
  tower: ['无尽信号塔', 'Signal Spire', '#b2d6ff'],
  siege: ['八族王座争夺战', 'Throne War', '#ffcf77'],
  vault: ['失落晶圆厂', 'Lost Foundry', '#60ffe0'],
}
export const zoneName = (z: Zone, en: boolean) => zones[z][+en]
export const ranks: Record<Board, [string, string]> = {
  power: ['战力巅峰', 'Power'],
  profit: ['撤离收益', 'Extraction'],
  wealth: ['信号富豪', 'Wealth'],
  kills: ['红区猎杀', 'Rift kills'],
  design: ['电路设计', 'Design'],
  tower: ['无尽信号塔', 'Spire'],
}
export const actions: Record<SideAction, [string, string]> = {
  attack: ['进攻', 'Strike'],
  focus: ['集火', 'Focus'],
  kite: ['拉远', 'Kite'],
  shield: ['护主', 'Shield'],
  loot: ['拾取', 'Collect'],
  retreat: ['撤退', 'Retreat'],
  follow: ['跟随', 'Follow'],
}
export const goods: Record<Item, [string, string]> = {
  crystal: ['晶矿', 'Crystal'],
  part: ['电路元件', 'Components'],
  blueprint: ['蓝图', 'Blueprint'],
  core: ['神话核', 'Mythic core'],
  shard: ['SSR 碎片', 'SSR shards'],
  key: ['门禁卡', 'Keycard'],
  skin: ['限定皮肤', 'Skin'],
  voucher: ['奖池凭证', 'Voucher'],
  trophy: ['宿敌印记', 'Trophy'],
  battery: ['信号电池', 'Battery'],
  protector: ['稳压保护芯', 'Stabilizer'],
  monkey: ['猴子', 'Monkey'],
  chip: ['流片芯片', 'Taped chip'],
}
export const goodsName = (key: string, en: boolean) => goods[key as Item]?.[+en] || key
export const lootText = (bag: Loot, en: boolean) =>
  Object.entries(bag)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => goodsName(k, en) + ' × ' + fmt(n))
    .join(' · ') || '—'
export const lore: Record<Family, [string, string, string, string, string, string, string]> = {
  NAND: [
    '关关',
    '铜闸守门人，普攻叠印引爆。',
    'Copper gatekeeper. Stack marks and detonate.',
    '门开了，跟紧！',
    'Through the gate!',
    '信号收讫。',
    'Message received.',
  ],
  CMP: [
    '比比',
    '雾中猎手，专攻生命低于 35% 的敌人。',
    'Fog hunter. Execute targets under 35% HP.',
    '比你快一拍。',
    'One tick ahead.',
    '比较结果，差一点。',
    'Close. By a bit.',
  ],
  LATCH: [
    '念念',
    '档案馆守护者，用护盾记住伤害并反击。',
    'Archivist. Stores blows for a counter.',
    '借一层盾？',
    'Need a shield?',
    '这笔记下了。',
    'Logged forever.',
  ],
  SHIFT: [
    '溜溜',
    '快递跑者，闪避后爆发。',
    'Express courier. Dodge, then strike.',
    '好风，借过！',
    'Tailwind!',
    '签收吧。',
    'Signed for.',
  ],
  COUNTER: [
    '数数',
    '雷暴观测员，第四次攻击触发连锁。',
    'Storm observer. Chain lightning on every fourth hit.',
    '一、二、三……',
    'One, two, three…',
    '四！',
    'Four!',
  ],
  DIVIDER: [
    '拍拍',
    '节拍指挥，减慢对手的节奏。',
    'Conductor. Slows hostile actions.',
    '跟着我打拍子。',
    'Count with me.',
    '停拍。',
    'Rest.',
  ],
  MUX: [
    '岔岔',
    '双轨行者，随血量切换攻守。',
    'Twin-track envoy. Changes stance with HP.',
    '走另一条。',
    'Switch lanes.',
    '出口在左。',
    'Exit left.',
  ],
  DECODER: [
    '谜谜',
    '晶圆解谜师，破甲并提高全队战利品率。',
    'Wafer sleuth. Breaks armor and improves loot.',
    '我找到破绽了！',
    'Found a gap!',
    '谜底揭晓。',
    'Solved.',
  ],
}
export const voice = (family: Family, kill: boolean, en: boolean) => lore[family][(kill ? 5 : 3) + Number(en)]
