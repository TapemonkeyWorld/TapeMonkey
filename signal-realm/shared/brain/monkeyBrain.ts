import { sha256, toUtf8Bytes } from 'ethers';

export type Bit = 0 | 1;
export type Point = { x: number; y: number };
export type Heading = 0 | 1 | 2 | 3;
export type Action = 'wait' | 'forward' | 'left' | 'right';
export type Gate = { op: 'NAND'; a: number; b: number } | { op: 'LATCH'; d: number };
export type BrainConfig = {
  name: string;
  foodPriority: boolean;
  rememberTurns: boolean;
  escapeClock: boolean;
  energyAware: boolean;
  turn: 'left' | 'right';
  explorationInterval: 2 | 4 | 8;
};
export type BrainCircuit = { name: string; nIn: number; nOut: number; records: Gate[] };
export type CompiledBrain = {
  name: string;
  config: BrainConfig | null;
  circuit: BrainCircuit;
  netlistHex: string;
  hash: string;
  gateCount: number;
  latchCount: number;
  source: 'compiled' | 'custom';
};
export type World = {
  seed: string;
  size: 9;
  walls: boolean[];
  start: Point & { heading: Heading };
  exit: Point;
  food: Point[];
  shortestActions: number;
  hash: string;
};
export type AgentState = Point & {
  heading: Heading;
  energy: number;
  remainingFood: number[];
  bump: boolean;
};
export type StopReason = 'exit' | 'energy' | 'tick-limit';
export type Frame = {
  tick: number;
  inputs: Bit[];
  oldState: Bit[];
  newState: Bit[];
  outputs: [Bit, Bit];
  action: Action;
  before: AgentState;
  after: AgentState;
  collision: boolean;
  collected: boolean;
  terminal: StopReason | null;
};
export type TrialRun = {
  rulesVersion: string;
  brain: CompiledBrain;
  map: World;
  frames: Frame[];
  final: AgentState;
  success: boolean;
  foodCollected: number;
  ticks: number;
  score: number;
  reason: StopReason;
};
export type Replay = { format: string; rulesVersion: string; run: TrialRun; hash: string };
export type Verification = { ok: boolean; valid: boolean; error?: string; run?: TrialRun };
export type SuiteSummary = {
  seeds: readonly string[];
  runs: TrialRun[];
  successes: number;
  food: number;
  successfulTicks: number;
  score: number;
};
export type TrainingProgress = { completed: number; total: number; bestScore: number };
export type TrainingResult = {
  brain: CompiledBrain;
  baseline: CompiledBrain;
  candidates: number;
  training: SuiteSummary;
  validation: SuiteSummary;
  baselineTraining: SuiteSummary;
  baselineValidation: SuiteSummary;
  improvedTraining: boolean;
  validationRegressed: boolean;
  selectedOn: 'training-only';
};
export type TrainOptions = {
  maxCandidates?: number;
  onProgress?: (p: TrainingProgress) => void;
  onEvaluation?: (event: { phase: 'training' | 'validation'; seed: string; brainHash: string }) => void;
};
export const RULES_VERSION = 'tapemonkey-monkey-core/1';
export const RULES = Object.freeze({ size: 9, maxTicks: 128, initialEnergy: 96, maxEnergy: 96, foodEnergy: 16, lowEnergy: 24, maxGates: 256, maxState: 16, foodCount: 3 });
export const TRAINING_SEEDS = Object.freeze(Array.from({ length: 8 }, (_, i) => `monkey-training-v1-${i}`));
export const VALIDATION_SEEDS = Object.freeze(Array.from({ length: 8 }, (_, i) => `monkey-validation-v1-${i}`));
export const PRESETS: { id: string; name: string; description: string; config: BrainConfig }[] = [
  { id: 'direct', name: '直觉猴', description: '无状态目标趋向与避障，容易在凹形障碍旁往返。', config: { name: '直觉猴', foodPriority: false, rememberTurns: false, escapeClock: false, energyAware: false, turn: 'right', explorationInterval: 4 } },
  { id: 'memory', name: '记忆猴', description: '用真实 LATCH 保留绕墙模式，脱离重复转向。', config: { name: '记忆猴', foodPriority: false, rememberTurns: true, escapeClock: false, energyAware: false, turn: 'right', explorationInterval: 4 } },
  { id: 'forager', name: '觅食猴', description: '优先感知食物，同时使用绕墙记忆。', config: { name: '觅食猴', foodPriority: true, rememberTurns: true, escapeClock: true, energyAware: true, turn: 'left', explorationInterval: 8 } },
];

const DIRS: Point[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
const ACTIONS: Action[] = ['wait', 'forward', 'left', 'right'];
const MAX_REPLAY_BYTES = 512_000;
const cell = (p: Point) => p.y * 9 + p.x;
const samePoint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const integer = (v: unknown, lo: number, hi: number, label: string): number => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new Error(`${label} 越界`);
  return v;
};
const safeName = (v: unknown): string => {
  if (typeof v !== 'string' || !v.trim() || v.length > 64) throw new Error('名称需要 1–64 个字符');
  return v.trim();
};
function objectShape(value: unknown, keys: readonly string[], label: string): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} 必须是对象`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new Error(`${label} 不是普通数据对象`);
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const actual = Object.keys(descriptors);
  if (actual.length !== keys.length || actual.some(key => !keys.includes(key) || descriptors[key].get || descriptors[key].set)) throw new Error(`${label} 含缺失、额外或动态字段`);
}
function bits(values: unknown, length: number, label: string): void {
  if (!Array.isArray(values) || values.length !== length) throw new Error(`${label} 长度不匹配`);
  for (const value of values) integer(value, 0, 1, label);
}
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(k => `${JSON.stringify(k)}:${stable(record[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
const digest = (value: unknown) => sha256(toUtf8Bytes(stable(value)));

export function validateCircuit(c: BrainCircuit): void {
  objectShape(c, ['name', 'nIn', 'nOut', 'records'], '电路');
  safeName(c.name);
  integer(c.nIn, 0, 12, '输入数量');
  integer(c.nOut, 1, 2, '输出数量');
  if (!Array.isArray(c.records) || c.records.length < c.nOut || c.records.length > RULES.maxGates) throw new Error('电路门数超出 1–256 预算');
  const end = 1 + c.nIn + c.records.length;
  let latches = 0;
  for (let i = 0; i < c.records.length; i++) {
    const g = c.records[i];
    if (!g || typeof g !== 'object') throw new Error('无效门');
    if (g.op === 'NAND') {
      objectShape(g, ['op', 'a', 'b'], 'NAND');
      integer(g.a, 0, 1 + c.nIn + i, 'NAND 输入');
      integer(g.b, 0, 1 + c.nIn + i, 'NAND 输入');
    } else if (g.op === 'LATCH') {
      objectShape(g, ['op', 'd'], 'LATCH');
      integer(g.d, 0, end, 'LATCH 输入');
      latches++;
    } else throw new Error('本地 VM 仅支持 NAND / LATCH，不支持 REF');
  }
  if (latches > RULES.maxState) throw new Error('状态位超过 16 位预算');
}

export function encodeCircuit(c: BrainCircuit): string {
  validateCircuit(c);
  const u24 = (n: number) => n.toString(16).padStart(6, '0');
  return '0x' + c.records.map(g => g.op === 'NAND' ? '00' + u24(g.a) + u24(g.b) : '01' + u24(g.d)).join('');
}

function evaluate(c: BrainCircuit, inputs: readonly number[], state: readonly number[]) {
  const signals: Bit[] = [0, 1, ...inputs as Bit[]];
  let cursor = 0;
  for (const g of c.records) signals.push(g.op === 'NAND' ? (1 - (signals[g.a] & signals[g.b])) as Bit : state[cursor++] as Bit);
  const newState = c.records.filter((g): g is Extract<Gate, { op: 'LATCH' }> => g.op === 'LATCH').map(g => signals[g.d]);
  return { signals, outputs: signals.slice(-c.nOut), newState, nextState: newState };
}

export function stepCircuit(c: BrainCircuit, inputs: readonly number[], state: readonly number[]) {
  validateCircuit(c);
  if (!Array.isArray(inputs) || inputs.length !== c.nIn || !Array.isArray(state) || state.length !== c.records.filter(g => g.op === 'LATCH').length) throw new Error('输入或状态长度不匹配');
  [...inputs, ...state].forEach(v => integer(v, 0, 1, '位值'));
  return evaluate(c, inputs, state);
}

function validateConfig(config: BrainConfig): BrainConfig {
  objectShape(config, ['name', 'foodPriority', 'rememberTurns', 'escapeClock', 'energyAware', 'turn', 'explorationInterval'], '大脑配置');
  const name = safeName(config.name);
  for (const key of ['foodPriority', 'rememberTurns', 'escapeClock', 'energyAware'] as const) if (typeof config[key] !== 'boolean') throw new Error('大脑开关必须是布尔值');
  if (config.turn !== 'left' && config.turn !== 'right') throw new Error('转向无效');
  if (![2, 4, 8].includes(config.explorationInterval)) throw new Error('探索间隔只能是 2、4、8');
  return { name, foodPriority: config.foodPriority, rememberTurns: config.rememberTurns, escapeClock: config.escapeClock, energyAware: config.energyAware, turn: config.turn, explorationInterval: config.explorationInterval };
}

function finishBrain(name: string, records: Gate[], outputs: [number, number], config: BrainConfig | null): CompiledBrain {
  name = safeName(name);
  if (!Array.isArray(records) || records.length > 252 || !Array.isArray(outputs) || outputs.length !== 2) throw new Error('自定义电路最多 252 门，另预留 4 门输出缓冲');
  // Validate the user's original graph before appending buffers, so a LATCH cannot address hidden generated nodes.
  if (records.length) validateCircuit({ name, nIn: 12, nOut: 1, records });
  outputs.forEach(v => integer(v, 0, 13 + records.length, '输出信号'));
  const gates = records.map(g => ({ ...g }));
  const lowInverse = 14 + gates.length;
  gates.push({ op: 'NAND', a: outputs[0], b: outputs[0] });
  const highInverse = 14 + gates.length;
  gates.push({ op: 'NAND', a: outputs[1], b: outputs[1] });
  gates.push({ op: 'NAND', a: lowInverse, b: lowInverse });
  gates.push({ op: 'NAND', a: highInverse, b: highInverse });
  const circuit: BrainCircuit = { name, nIn: 12, nOut: 2, records: gates };
  const netlistHex = encodeCircuit(circuit);
  return { name, config, circuit, netlistHex, hash: digest({ nIn: 12, nOut: 2, netlistHex }), gateCount: gates.length, latchCount: gates.filter(g => g.op === 'LATCH').length, source: config ? 'compiled' : 'custom' };
}

/** Outputs are [bit0, bit1], LSB first: 00 wait, 01 forward, 10 left, 11 right. */
export function makeCustomBrain(name: string, records: Gate[], outputs: [number, number]): CompiledBrain {
  return finishBrain(name, records, outputs, null);
}

export function compileBrain(raw: BrainConfig): CompiledBrain {
  const config = validateConfig(raw);
  const records: Gate[] = [];
  const cache = new Map<string, number>();
  const nand = (a: number, b: number): number => {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    const existing = cache.get(key);
    if (existing !== undefined) return existing;
    const signal = 14 + records.length;
    records.push({ op: 'NAND', a, b });
    cache.set(key, signal);
    return signal;
  };
  const not = (a: number) => nand(a, a);
  const and = (a: number, b: number) => not(nand(a, b));
  const or = (a: number, b: number) => nand(not(a), not(b));
  const xor = (a: number, b: number) => { const t = nand(a, b); return nand(nand(a, t), nand(b, t)); };
  const choose = (condition: number, yes: number, no: number) => nand(nand(condition, yes), nand(not(condition), no));
  const latch = () => { const i = records.length; records.push({ op: 'LATCH', d: 0 }); return { signal: 14 + i, set: (d: number) => { records[i] = { op: 'LATCH', d }; } }; };
  const wallF = 2, wallL = 3, wallR = 4, foodF = 5, foodL = 6, foodR = 7;
  const goalF = 8, goalB = 10, goalL = 11, lowEnergy = 12;
  const preferLeft = config.turn === 'left';
  const goalLeft = or(goalL, preferLeft ? goalB : 0);
  let low = not(goalLeft), high = not(goalF);
  let mode: ReturnType<typeof latch> | null = null;
  let pending: ReturnType<typeof latch> | null = null;
  if (config.rememberTurns) {
    mode = latch();
    pending = latch();
    mode.set(or(mode.signal, and(goalF, wallF)));
    const sideOpen = not(preferLeft ? wallL : wallR);
    const forward = and(not(wallF), or(pending.signal, not(sideOpen)));
    const turnPreferred = and(not(pending.signal), sideOpen);
    const wallLow = preferLeft ? not(turnPreferred) : or(forward, turnPreferred);
    low = choose(mode.signal, wallLow, low);
    high = choose(mode.signal, not(forward), high);
  }
  if (config.escapeClock) {
    const count = Array.from({ length: Math.log2(config.explorationInterval) }, latch);
    let carry = 1;
    for (const bit of count) { bit.set(xor(bit.signal, carry)); carry = and(carry, bit.signal); }
    const pulse = and(carry, mode ? mode.signal : not(goalF));
    low = choose(pulse, preferLeft ? 1 : 0, low);
    high = or(high, pulse);
  }
  if (config.foodPriority || config.energyAware) {
    const foodSeen = or(foodF, or(foodL, foodR));
    const seekFood = and(foodSeen, config.energyAware ? lowEnergy : 1);
    low = choose(seekFood, not(and(not(foodF), foodL)), low);
    high = choose(seekFood, not(foodF), high);
  }
  // Only the compiled gates arbitrate movement. No JavaScript action policy is used by the runner.
  const blockedForward = and(and(low, not(high)), wallF);
  const safeLeft = preferLeft ? not(wallL) : and(wallR, not(wallL));
  low = choose(blockedForward, not(safeLeft), low);
  high = or(high, blockedForward);
  if (pending && mode) pending.set(and(mode.signal, and(high, preferLeft ? not(low) : low)));
  return finishBrain(config.name, records, [low, high], config);
}

function checkedBrain(raw: CompiledBrain): CompiledBrain {
  objectShape(raw, ['name', 'config', 'circuit', 'netlistHex', 'hash', 'gateCount', 'latchCount', 'source'], '大脑');
  if (!raw || typeof raw !== 'object' || !raw.circuit || raw.circuit.nIn !== 12 || raw.circuit.nOut !== 2) throw new Error('比赛需要 12 输入、2 输出的本地电路');
  validateCircuit(raw.circuit);
  const netlistHex = encodeCircuit(raw.circuit);
  const hash = digest({ nIn: 12, nOut: 2, netlistHex });
  const latchCount = raw.circuit.records.filter(g => g.op === 'LATCH').length;
  if (raw.netlistHex !== netlistHex || raw.hash !== hash || raw.gateCount !== raw.circuit.records.length || raw.latchCount !== latchCount) throw new Error('大脑内容、哈希或预算记录不一致');
  if (raw.source !== 'compiled' && raw.source !== 'custom') throw new Error('未知大脑来源');
  safeName(raw.name);
  if (raw.name !== raw.circuit.name) throw new Error('大脑名称不一致');
  if (raw.source === 'compiled') {
    if (!raw.config || raw.config.name !== raw.name || compileBrain(validateConfig(raw.config)).hash !== hash) throw new Error('配置与编译电路不匹配');
  } else if (raw.config !== null) throw new Error('自定义电路不能冒充参数编译结果');
  return copy(raw);
}

function randomFor(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619) >>> 0;
  return () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffled<T>(values: T[], random: () => number): T[] {
  for (let i = values.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [values[i], values[j]] = [values[j], values[i]]; }
  return values;
}
const adjacent = (p: Point, heading: Heading): Point => ({ x: p.x + DIRS[heading].x, y: p.y + DIRS[heading].y });
const inside = (p: Point) => p.x >= 0 && p.y >= 0 && p.x < 9 && p.y < 9;
const clear = (walls: boolean[], p: Point) => inside(p) && !walls[cell(p)];

export function shortestActionPath(walls: boolean[], start: Point & { heading: Heading }, exit: Point): number {
  const queue = [{ ...start, distance: 0 }];
  const visited = new Set<number>([cell(start) * 4 + start.heading]);
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const current = queue[cursor];
    if (samePoint(current, exit)) return current.distance;
    const forward = adjacent(current, current.heading);
    const next = [{ ...current, heading: ((current.heading + 3) % 4) as Heading }, { ...current, heading: ((current.heading + 1) % 4) as Heading }];
    if (clear(walls, forward)) next.push({ ...current, ...forward });
    for (const p of next) { const id = cell(p) * 4 + p.heading; if (!visited.has(id)) { visited.add(id); queue.push({ ...p, distance: current.distance + 1 }); } }
  }
  return Infinity;
}

function mapBody(map: Omit<World, 'hash'> | World) {
  return { seed: map.seed, size: map.size, walls: map.walls, start: map.start, exit: map.exit, food: map.food, shortestActions: map.shortestActions };
}

function validateWorld(map: World): void {
  objectShape(map, ['seed', 'size', 'walls', 'start', 'exit', 'food', 'shortestActions', 'hash'], '地图');
  if (!map || typeof map !== 'object' || typeof map.seed !== 'string' || map.seed.length > 128 || map.size !== 9 || !Array.isArray(map.walls) || map.walls.length !== 81 || map.walls.some(v => typeof v !== 'boolean')) throw new Error('无效 9×9 地图');
  const point = (p: Point, start = false) => { objectShape(p, start ? ['x', 'y', 'heading'] : ['x', 'y'], '地图坐标'); integer(p.x, 1, 7, 'x'); integer(p.y, 1, 7, 'y'); if (!clear(map.walls, p)) throw new Error('坐标在墙内'); };
  for (let n = 0; n < 9; n++) if (!map.walls[n] || !map.walls[72 + n] || !map.walls[n * 9] || !map.walls[n * 9 + 8]) throw new Error('地图需要完整边界');
  point(map.start, true); point(map.exit); integer(map.start.heading, 0, 3, '朝向');
  if (samePoint(map.start, map.exit) || !Array.isArray(map.food) || map.food.length !== 3) throw new Error('地图需要不同起终点与 3 份食物');
  const occupied = new Set([cell(map.start), cell(map.exit)]);
  for (const food of map.food) { point(food); if (occupied.has(cell(food))) throw new Error('食物位置重复'); occupied.add(cell(food)); if (!Number.isFinite(shortestActionPath(map.walls, map.start, food))) throw new Error('食物不可达'); }
  const distance = shortestActionPath(map.walls, map.start, map.exit);
  if (distance > 40 || !Number.isFinite(distance) || map.shortestActions !== distance) throw new Error('地图最短行动路径必须不超过 40');
  if (map.hash !== digest(mapBody(map))) throw new Error('地图哈希不匹配');
}

/** Bounded, seeded maze generation. All randomness is consumed before a run. */
export function generateMap(seedValue: string | number): World {
  if ((typeof seedValue !== 'string' && typeof seedValue !== 'number') || (typeof seedValue === 'number' && !Number.isFinite(seedValue))) throw new Error('地图 seed 无效');
  const seed = String(seedValue);
  if (seed.length < 1 || seed.length > 128) throw new Error('seed 需要 1–128 个字符');
  const random = randomFor(seed);
  const start = { x: 1, y: 1, heading: 1 as Heading }, exit = { x: 7, y: 7 };
  let walls: boolean[] = [], distance = Infinity;
  for (let attempt = 0; attempt < 32; attempt++) {
    walls = Array(81).fill(true);
    const stack: Point[] = [{ x: 1, y: 1 }]; walls[10] = false;
    while (stack.length) {
      const current = stack[stack.length - 1];
      const directions = shuffled([0, 1, 2, 3], random);
      const heading = directions.find(h => { const p = { x: current.x + DIRS[h].x * 2, y: current.y + DIRS[h].y * 2 }; return p.x > 0 && p.y > 0 && p.x < 8 && p.y < 8 && walls[cell(p)]; });
      if (heading === undefined) { stack.pop(); continue; }
      const middle = adjacent(current, heading as Heading), next = adjacent(middle, heading as Heading);
      walls[cell(middle)] = false; walls[cell(next)] = false; stack.push(next);
    }
    const candidates = shuffled(Array.from({ length: 49 }, (_, i) => ({ x: i % 7 + 1, y: Math.floor(i / 7) + 1 })).filter(p => walls[cell(p)]), random);
    for (const p of candidates.slice(0, 7)) walls[cell(p)] = false;
    distance = shortestActionPath(walls, start, exit);
    if (distance <= 40) break;
  }
  if (distance > 40) { walls = Array.from({ length: 81 }, (_, i) => i % 9 === 0 || i % 9 === 8 || i < 9 || i >= 72); distance = shortestActionPath(walls, start, exit); }
  const spots = shuffled(Array.from({ length: 49 }, (_, i) => ({ x: i % 7 + 1, y: Math.floor(i / 7) + 1 })).filter(p => clear(walls, p) && !samePoint(p, start) && !samePoint(p, exit) && Number.isFinite(shortestActionPath(walls, start, p))), random);
  const body: Omit<World, 'hash'> = { seed, size: 9, walls, start, exit, food: spots.slice(0, 3), shortestActions: distance };
  const map = { ...body, hash: digest(body) };
  validateWorld(map);
  return map;
}

export function sense(map: World, state: AgentState): Bit[] {
  const forward = adjacent(state, state.heading), left = adjacent(state, ((state.heading + 3) % 4) as Heading), right = adjacent(state, ((state.heading + 1) % 4) as Heading);
  const bit = (v: boolean): Bit => v ? 1 : 0;
  const dx = map.exit.x - state.x, dy = map.exit.y - state.y;
  const absolute = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 1 : 3) : (dy >= 0 ? 2 : 0);
  const relative = (absolute - state.heading + 4) % 4;
  const food = (p: Point) => inside(p) && state.remainingFood.includes(cell(p));
  return [bit(!clear(map.walls, forward)), bit(!clear(map.walls, left)), bit(!clear(map.walls, right)), bit(food(forward)), bit(food(left)), bit(food(right)), bit(relative === 0), bit(relative === 1), bit(relative === 2), bit(relative === 3), bit(state.energy <= RULES.lowEnergy), bit(state.bump)];
}

export function runTrial(rawBrain: CompiledBrain, rawMap: World): TrialRun {
  const brain = checkedBrain(rawBrain);
  validateWorld(rawMap);
  const map = copy(rawMap);
  let current: AgentState = { x: map.start.x, y: map.start.y, heading: map.start.heading, energy: RULES.initialEnergy, remainingFood: map.food.map(cell), bump: false };
  let memory: Bit[] = Array(brain.latchCount).fill(0), reason: StopReason = 'tick-limit';
  const frames: Frame[] = [];
  for (let tick = 0; tick < RULES.maxTicks; tick++) {
    const before = copy(current), inputs = sense(map, before), oldState = [...memory];
    const result = evaluate(brain.circuit, inputs, memory);
    const outputs = result.outputs as [Bit, Bit], action = ACTIONS[outputs[0] + 2 * outputs[1]];
    let collision = false, collected = false;
    current = { ...before, energy: before.energy - 1, remainingFood: [...before.remainingFood], bump: false };
    if (action === 'left') current.heading = ((current.heading + 3) % 4) as Heading;
    else if (action === 'right') current.heading = ((current.heading + 1) % 4) as Heading;
    else if (action === 'forward') { const next = adjacent(current, current.heading); if (clear(map.walls, next)) Object.assign(current, next); else { collision = true; current.bump = true; } }
    const foodIndex = current.remainingFood.indexOf(cell(current));
    if (foodIndex >= 0) { current.remainingFood.splice(foodIndex, 1); current.energy = Math.min(RULES.maxEnergy, current.energy + RULES.foodEnergy); collected = true; }
    const terminal: StopReason | null = samePoint(current, map.exit) ? 'exit' : current.energy <= 0 ? 'energy' : tick + 1 === RULES.maxTicks ? 'tick-limit' : null;
    memory = [...result.newState];
    frames.push({ tick, inputs, oldState, newState: [...memory], outputs: [...outputs], action, before, after: copy(current), collision, collected, terminal });
    if (terminal) { reason = terminal; break; }
  }
  const success = reason === 'exit', foodCollected = 3 - current.remainingFood.length, ticks = frames.length;
  return { rulesVersion: RULES_VERSION, brain, map, frames, final: current, success, foodCollected, ticks, score: success ? 100_000 + foodCollected * 1_000 + (128 - ticks) : 0, reason };
}

export function compareBrains(brains: CompiledBrain[], map: World): TrialRun[] {
  if (!Array.isArray(brains) || brains.length < 1 || brains.length > 8) throw new Error('同图比较需要 1–8 个大脑');
  return brains.map(brain => runTrial(brain, map));
}

export function buildReplay(run: TrialRun): Replay {
  const body = { format: 'tapemonkey-replay/1', rulesVersion: RULES_VERSION, run: copy(run) };
  return { ...body, hash: digest(body) };
}

export function verifyReplay(value: unknown): Verification {
  try {
    if (typeof value === 'string') { if (value.length > MAX_REPLAY_BYTES) throw new Error('回放文件过大'); value = JSON.parse(value); }
    objectShape(value, ['format', 'rulesVersion', 'run', 'hash'], '回放');
    const replay = value as Replay;
    if (replay.format !== 'tapemonkey-replay/1' || replay.rulesVersion !== RULES_VERSION || !replay.run || !Array.isArray(replay.run.frames) || replay.run.frames.length < 1 || replay.run.frames.length > RULES.maxTicks) throw new Error('回放格式、版本或步数无效');
    objectShape(replay.run, ['rulesVersion', 'brain', 'map', 'frames', 'final', 'success', 'foodCollected', 'ticks', 'score', 'reason'], '游戏记录');
    if (!replay.run.brain?.circuit || !Array.isArray(replay.run.brain.circuit.records) || replay.run.brain.circuit.records.length > RULES.maxGates) throw new Error('回放电路超出预算');
    const brain = checkedBrain(replay.run.brain);
    validateWorld(replay.run.map);
    const state = (agent: AgentState) => {
      objectShape(agent, ['x', 'y', 'heading', 'energy', 'remainingFood', 'bump'], '环境状态');
      integer(agent.x, 1, 7, 'x'); integer(agent.y, 1, 7, 'y'); integer(agent.heading, 0, 3, '朝向'); integer(agent.energy, 0, 96, '能量');
      if (!Array.isArray(agent.remainingFood) || agent.remainingFood.length > 3 || typeof agent.bump !== 'boolean') throw new Error('环境状态无效');
      for (const food of agent.remainingFood) integer(food, 0, 80, '食物格');
    };
    if (replay.run.rulesVersion !== RULES_VERSION || typeof replay.run.success !== 'boolean' || !['exit', 'energy', 'tick-limit'].includes(replay.run.reason)) throw new Error('游戏版本或结果无效');
    integer(replay.run.foodCollected, 0, 3, '采集数'); integer(replay.run.ticks, 1, 128, '拍数'); integer(replay.run.score, 0, 103128, '成绩'); state(replay.run.final);
    for (const frame of replay.run.frames) {
      objectShape(frame, ['tick', 'inputs', 'oldState', 'newState', 'outputs', 'action', 'before', 'after', 'collision', 'collected', 'terminal'], '逐拍记录');
      integer(frame.tick, 0, 127, '帧序号');
      bits(frame.inputs, 12, '感知'); bits(frame.oldState, brain.latchCount, '旧记忆'); bits(frame.newState, brain.latchCount, '新记忆'); bits(frame.outputs, 2, '输出');
      state(frame.before); state(frame.after);
      if (!ACTIONS.includes(frame.action) || typeof frame.collision !== 'boolean' || typeof frame.collected !== 'boolean' || (frame.terminal !== null && !['exit', 'energy', 'tick-limit'].includes(frame.terminal))) throw new Error('动作或终止标记无效');
    }
    const serialized = JSON.stringify(value);
    if (serialized.length > MAX_REPLAY_BYTES) throw new Error('回放文件过大');
    const rerun = runTrial(replay.run.brain, replay.run.map);
    const expected = buildReplay(rerun);
    if (stable(expected) !== stable(replay)) throw new Error('回放内容不一致：输入、记忆、动作、环境或成绩被更改');
    return { ok: true, valid: true, run: rerun };
  } catch (error) { return { ok: false, valid: false, error: error instanceof Error ? error.message : '回放验证失败' }; }
}

function summarize(brain: CompiledBrain, seeds: readonly string[], maps: World[], onEvaluation?: (seed: string) => void): SuiteSummary {
  const runs = maps.map((map, i) => { onEvaluation?.(seeds[i]); return runTrial(brain, map); });
  const successful = runs.filter(run => run.success);
  const food = successful.reduce((n, run) => n + run.foodCollected, 0), successfulTicks = successful.reduce((n, run) => n + run.ticks, 0);
  return { seeds: [...seeds], runs, successes: successful.length, food, successfulTicks, score: successful.length * 1_000_000 + food * 1_000 - successfulTicks };
}

/** Offline bounded parameter search; holdout maps are evaluated only after selection. */
export function trainBrain(raw: BrainConfig, options: TrainOptions = {}): TrainingResult {
  const config = validateConfig(raw), limit = options.maxCandidates ?? 32;
  integer(limit, 1, 64, '训练候选数量');
  const configs: BrainConfig[] = [], seen = new Set<string>();
  const add = (candidate: BrainConfig) => {
    const key = stable({ ...candidate, name: '' });
    if (!seen.has(key) && configs.length < limit) { seen.add(key); configs.push(candidate); }
  };
  add(config);
  // Start with immediate neighbours before the complete deterministic parameter grid.
  for (const key of ['rememberTurns', 'foodPriority', 'escapeClock', 'energyAware'] as const) add({ ...config, [key]: !config[key] });
  add({ ...config, turn: config.turn === 'left' ? 'right' : 'left' });
  for (const interval of [2, 4, 8] as const) add({ ...config, explorationInterval: interval });
  for (let flags = 0; flags < 16; flags++) for (const turn of ['left', 'right'] as const) for (const explorationInterval of [2, 4, 8] as const) add({ ...config, foodPriority: !!(flags & 1), rememberTurns: !!(flags & 2), escapeClock: !!(flags & 4), energyAware: !!(flags & 8), turn, explorationInterval });
  const trainingMaps = TRAINING_SEEDS.map(generateMap);
  const baseline = compileBrain(config);
  let best = baseline, bestSummary: SuiteSummary | null = null, baselineTraining: SuiteSummary | null = null;
  for (let i = 0; i < configs.length; i++) {
    const brain = i === 0 ? baseline : compileBrain({ ...configs[i], name: `${config.name.slice(0, 44)} · 候选${i}` });
    const summary = summarize(brain, TRAINING_SEEDS, trainingMaps, seed => options.onEvaluation?.({ phase: 'training', seed, brainHash: brain.hash }));
    if (i === 0) baselineTraining = summary;
    if (!bestSummary || summary.score > bestSummary.score || (summary.score === bestSummary.score && brain.gateCount < best.gateCount)) { best = brain; bestSummary = summary; }
    options.onProgress?.({ completed: i + 1, total: configs.length, bestScore: bestSummary.score });
  }
  // Deliberately do not generate or inspect this set until the winner is locked.
  const validationMaps = VALIDATION_SEEDS.map(generateMap);
  const validation = summarize(best, VALIDATION_SEEDS, validationMaps, seed => options.onEvaluation?.({ phase: 'validation', seed, brainHash: best.hash }));
  const baselineValidation = best.hash === baseline.hash ? validation : summarize(baseline, VALIDATION_SEEDS, validationMaps, seed => options.onEvaluation?.({ phase: 'validation', seed, brainHash: baseline.hash }));
  return { brain: best, baseline, candidates: configs.length, training: bestSummary!, validation, baselineTraining: baselineTraining!, baselineValidation, improvedTraining: bestSummary!.score > baselineTraining!.score, validationRegressed: validation.score < baselineValidation.score, selectedOn: 'training-only' };
}
