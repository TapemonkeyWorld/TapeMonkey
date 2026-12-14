import { sha256, toUtf8Bytes } from 'ethers'
export const blocks = [
  ['石砖', 'Paving'],
  ['电路地板', 'Lime tile'],
  ['铜轨', 'Rail'],
  ['水晶台阶', 'Steps'],
  ['赛博墙', 'Wall'],
  ['铜柱', 'Column'],
  ['弧形门', 'Arch'],
  ['落地窗', 'Window'],
  ['琉璃顶', 'Roof'],
  ['霓虹灯牌', 'Neon'],
  ['全息广告', 'Hologram'],
  ['迎宾展台', 'Greeter'],
  ['巡逻哨', 'Patrol'],
  ['星泉', 'Fountain'],
  ['雕塑', 'Statue'],
  ['云杉', 'Spruce'],
  ['灯柱', 'Lantern'],
  ['花坛', 'Blooms'],
  ['长椅', 'Bench'],
  ['信号旗', 'Banner'],
  ['修猴站', 'Repair'],
  ['超频台', 'Enhance'],
  ['电池站', 'Battery'],
  ['寄售柜台', 'Consign'],
  ['VIP 撤离门', 'VIP gate'],
  ['天线', 'Antenna'],
  ['时钟', 'Clock'],
  ['萤火池', 'Pool'],
]
export type Block = {
  kind: number
  x: number
  y: number
  rotation: number
  scale: number
  text?: string
  art?: number
  monkey?: string
}
export type Plot = {
  id: number
  owner: string
  tenant: string
  expires: number
  fee: number
  layout: Block[]
  hash: string
  likes: string[]
  visits: number
  comments: string[]
  income: number
  receipts: { time: number; amount: number; kind: number; payer: string; unit: string }[]
  price: number
  rent: number
  unit?: string
}
export function controller(p: Plot, now: number) {
  return p.expires > now && p.tenant ? p.tenant : p.owner
}
export const layoutHash = (layout: Block[]) =>
  sha256(
    toUtf8Bytes(
      JSON.stringify(
        layout.map((b) => [b.kind, b.x, b.y, b.rotation, b.scale, b.text || '', b.art ?? -1, b.monkey || '']),
      ),
    ),
  )
export const plotCost = (id: number, now: number, auction: boolean) =>
  Math.round(
    (id <= 36 ? 1800 : id <= 116 ? 600 : 1300) * (auction ? 2 - ((now % 3600000) / 3600000) * 1.35 : 1),
  )
export const serviceCosts = [50, 0, 25, 10, 30]
export const prosperity = (p: Plot) => p.visits + p.likes.length * 10 + p.income * 5
