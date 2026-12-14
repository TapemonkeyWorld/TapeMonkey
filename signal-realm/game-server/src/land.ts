import { formatEther } from 'ethers'
import { z } from 'zod'
import { PLOTS, distance, type Frame } from '../../shared/world'
import { controller, layoutHash, plotCost, serviceCosts, type Plot } from '../../shared/land'
import { money } from '../../shared/rules'
import type { Player } from '../../shared/model'
import { check, member, credit, DAY, notify, time, type State } from './domain'
import { list } from './market'
import { repair, tune } from './actions'
import { expireLeases, stationed } from './domain'
import { readLands, readLandIncome, verifyLandService } from './chain-land'
const integer = z.number().int().nonnegative()
const line = z
  .string()
  .trim()
  .max(32)
  .regex(/^[^<>\x00-\x1f]*$/)
const block = z.object({
  kind: integer.max(27),
  x: integer.max(7),
  y: integer.max(7),
  rotation: integer.max(3),
  scale: z.union([z.literal(0.75), z.literal(1), z.literal(1.25)]),
  text: line.optional(),
  art: integer.max(1047).optional(),
  monkey: z.string().uuid().optional(),
})
const schema = z.object({
  id: integer.min(1).max(128),
  op: z.enum([
    'inspect',
    'buy',
    'list',
    'lease',
    'rent',
    'cancel',
    'save',
    'rate',
    'like',
    'visit',
    'comment',
    'use',
  ]),
  layout: z.array(block).max(64).optional(),
  text: line.optional(),
  price: integer.min(1).max(1e7).optional(),
  fee: integer.min(1).max(15).optional(),
  kind: integer.min(20).max(24).optional(),
  nonce: z.string().uuid().optional(),
  tx: z
    .string()
    .regex(/^0x[a-f0-9]{64}$/i)
    .optional(),
})
export function landArgs(raw: unknown) {
  const parsed = schema.safeParse(raw)
  check(parsed.success, '土地参数无效 / Invalid plot command')
  return parsed.data
}
type Request = z.infer<typeof schema>
export const serviceId = (id: number, k: number, address: string, n: string) => [id, k, address, n].join('/')
type ChainProof = Awaited<ReturnType<typeof prepareLand>>
export async function prepareLand(a: Request, p: Player) {
  if (!p.official) return
  const [info] = await readLands([a.id])
  const income = a.op === 'inspect' ? await readLandIncome(p.id) : undefined
  let payment
  if (a.op === 'use') {
    check(a.tx && a.nonce && a.kind)
    payment = await verifyLandService(
      a.tx,
      p.id,
      a.id,
      String(BigInt(a.kind) * 1000000000000n),
      serviceId(a.id, a.kind, p.id, a.nonce),
    )
  }
  return { info, income, payment }
}
const blank = (id: number, owner: string): Plot => ({
  id,
  owner,
  fee: 5,
  tenant: '',
  expires: 0,
  layout: [],
  hash: '',
  likes: [],
  visits: 0,
  comments: [],
  income: 0,
  receipts: [],
  price: 0,
  rent: 0,
})
export function land(s: State, p: Player, a: Request, f: Frame, proof?: ChainProof) {
  const now = time(),
    point = PLOTS[a.id - 1],
    self = f.entities.find((e) => e.id === p.id)
  const near = !!self && f.zone === point.zone && distance(self, point) <= (a.kind === 24 ? 2.8 : 3)
  expireLeases(s, now)
  let plot = s.plots.find((x) => x.id === a.id)
  if (s.official) {
    check(proof)
    const info = proof.info
    if(a.op==='use'&&proof.payment)check(!s.settled[proof.payment.receipt],'该回执已结算 / Receipt already settled')
    if (info.minted) {
      if (!plot) {
        plot = blank(a.id, info.owner)
        s.plots.push(plot)
      }
      if (!plot.tenant && info.tenant)
        s.beforeLease[plot.id] = { layout: plot.layout, hash: plot.hash, fee: plot.fee }
      if (!info.tenant) delete s.beforeLease[plot.id]
      if (plot.hash !== info.layoutHash) {
        if (plot.hash && plot.layout.length) s.layouts[plot.hash] = plot.layout
        plot.layout = s.layouts[info.layoutHash] || []
      }
      Object.assign(plot, {
        owner: info.owner,
        tenant: info.tenant,
        expires: info.expires,
        fee: info.fee,
        hash: info.layoutHash,
        unit: 'OKB',
      })
    }
    check(!['buy', 'rent', 'list', 'lease', 'cancel'].includes(a.op), '请在钱包操作 / Wallet required')
  }
  if (a.op === 'inspect') return { info: proof?.info, income: proof?.income }
  if (a.op === 'buy') {
    check(!s.official)
    const price = plot ? plot.price : plotCost(a.id, now, a.id % 2 === 0)
    check(
      price > 0 && plot?.owner !== p.id && !plot?.tenant && a.price && price <= a.price,
      '地价已变动或未挂牌 / Listing changed',
    )
    credit(p, 'crystal', -price)
    if (plot) {
      credit(member(s, plot.owner), 'crystal', price)
      Object.assign(plot, { owner: p.id, price: 0, rent: 0, layout: [], hash: '', fee: 5 })
    } else s.plots.push(blank(a.id, p.id))
    return { price }
  }
  check(plot, '地块尚未售出 / Plot unclaimed')
  if (a.op === 'rent') {
    check(!s.official && plot.owner !== p.id && !plot.tenant && plot.rent && plot.rent === a.price)
    credit(p, 'crystal', -plot.rent)
    credit(member(s, plot.owner), 'crystal', plot.rent)
    const { layout, hash, fee } = plot
    s.beforeLease[plot.id] = { layout, hash, fee }
    Object.assign(plot, { layout: [], hash: '', fee: 5, tenant: p.id, expires: now + DAY, rent: 0, price: 0 })
    return {}
  }
  const host = controller(plot, now)
  if (['list', 'lease', 'cancel'].includes(a.op)) {
    check(plot.owner === p.id && !plot.tenant && !s.official)
    plot.price = a.op === 'list' ? a.price || 0 : 0
    plot.rent = a.op === 'lease' ? a.price || 0 : 0
    return {}
  }
  if (a.op === 'rate') {
    check(host === p.id && a.fee && (!s.official || proof?.info.fee === a.fee))
    plot.fee = a.fee
    return {}
  }
  check(near, '请先走到这块土地 / Walk to this plot first')
  if (a.op === 'save') {
    check(host === p.id && a.layout)
    const cells = new Set<number>(),
      assigned = new Set<string>()
    for (const b of a.layout) {
      check(!cells.has(b.y * 8 + b.x))
      cells.add(b.y * 8 + b.x)
      if (b.kind === 24) check(point.zone === 'red', 'VIP 门仅限红区 / Red outposts only')
      if (b.kind === 11 || b.kind === 12) {
        check(
          b.monkey && !assigned.has(b.monkey) && p.monkeys.some((m) => m.id === b.monkey && m.art === b.art),
        )
        check(!stationed(s, b.monkey, plot.id), '此猴已派驻 / Already stationed')
        assigned.add(b.monkey)
      } else check(!b.monkey && b.art === undefined)
    }
    const hash = layoutHash(a.layout)
    check(!s.official || hash === proof?.info.layoutHash, '链上哈希不符 / Layout hash mismatch')
    plot.layout = a.layout
    plot.hash = hash
    s.layouts[hash] = a.layout
    return { hash }
  }
  if (a.op === 'visit') {
    const key = p.id + ':' + a.id
    if (host !== p.id && now - (s.visits[key] || 0) > 60000) {
      plot.visits++
      s.visits[key] = now
    }
  } else if (a.op === 'like') {
    check(!plot.likes.includes(p.id) && host !== p.id, '已点赞 / Already liked')
    plot.likes.push(p.id)
  } else if (a.op === 'comment') {
    check(a.text)
    plot.comments.unshift(p.name + ' · ' + a.text)
    plot.comments.length = Math.min(plot.comments.length, 16)
  } else if (a.op === 'use') {
    const k = a.kind
    check(k && host !== p.id && plot.layout.some((b) => b.kind === k), '需使用他人设施 / Visit another host')
    const cost = k === 21 ? (p.weapon + 1) * 20 : serviceCosts[k - 20]
    const recipient = s.players[host]
    let amount = money((cost * plot.fee) / 100)
    if (s.official) {
      const pay = proof?.payment
      check(pay && pay.beneficiary === host && pay.fee === plot.fee, '费率或经营者已变更，请保留回执 / Terms changed. Keep the receipt.')
      s.settled[pay.receipt] = true
      amount = Number(formatEther(pay.wei))
    } else {
      check(recipient)
      credit(p, 'crystal', -cost)
      credit(recipient, 'crystal', amount)
      s.treasury.crystal = money(s.treasury.crystal + cost - amount)
    }
    if (k === 20) repair(p, true)
    if (k === 21) tune(p, 'weapon', false, true)
    if (k === 22) p.battery++
    if (k === 23) list(s, p, 'part', 1, a.price || 10, 'crystal', '', false)
    if (k === 24) check(f.zone === 'red' && !self.channel)
    plot.income = Number((plot.income + amount).toFixed(16))
    const unit = s.official ? 'OKB' : 'crystal'
    plot.receipts.unshift({ amount, unit, kind: k, payer: p.name, time: now })
    if (plot.receipts.length > 100) plot.receipts.pop()
    if (recipient)
      notify(
        recipient,
        '领地 #' + a.id + ' 收入 +' + amount + ' ' + unit,
        'Plot #' + a.id + ' earned ' + amount + ' ' + unit,
        'income',
      )
    return { amount, vip: k === 24 }
  }
  return {}
}
