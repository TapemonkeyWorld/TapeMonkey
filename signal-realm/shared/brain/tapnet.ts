import { sha256 } from 'ethers';
import type { Gate } from './monkeyBrain';

/** File-format support for the pinned Draft proposal, not NFT L0/L1 conformance. */
export const TAPNET_FORMAT = 'tapnet/1';
export const TAPNET_SPEC_COMMIT = 'dc63897970cb5e89ad273e024c27e98da01cf0e1';
export const TAPNET_SPEC_URL = `https://github.com/BruceLanLan/TAPs/blob/${TAPNET_SPEC_COMMIT}/TAPs/TAP-draft-netlist-bound-nft.md`;
/** Pin bounds are TAP-02 bounds. Gates, state and bytes are this application's resource limits. */
export const TAPNET_LIMITS = Object.freeze({ maxInputs: 65_536, maxOutputs: 65_536, maxGates: 256, maxState: 16, maxBytes: 16 + 7 * 256 });

export type TapnetProgram = { nIn: number; nOut: number; records: readonly Gate[] };
export type DecodedTapnet = { nIn: number; nOut: number; records: Gate[]; gateCount: number; nandCount: number; latchCount: number; sha256: string };

const MAGIC = [0x54, 0x41, 0x50, 0x4e, 0x45, 0x54] as const;

function integer(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Error(`${label} 越界`);
  return value;
}

/** Read data properties only; never call a user-supplied getter or serializer. */
function dataObject(value: unknown, required: readonly string[], exact: boolean, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} 必须是静态对象`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new Error(`${label} 必须是普通对象`);
  const fields = Object.getOwnPropertyDescriptors(value);
  const keys = Reflect.ownKeys(fields);
  if (keys.some(key => typeof key !== 'string' || !('value' in fields[key]) || (exact && !required.includes(key))) || required.some(key => !Object.hasOwn(fields, key))) throw new Error(`${label} 含缺失、额外或动态字段`);
  return Object.fromEntries(required.map(key => [key, fields[key].value]));
}

function checkedProgram(raw: TapnetProgram): { nIn: number; nOut: number; records: Gate[]; latchCount: number } {
  const data = dataObject(raw, ['nIn', 'nOut', 'records'], false, 'TAPNET 程序');
  const nIn = integer(data.nIn, 0, TAPNET_LIMITS.maxInputs, 'TAPNET 输入数量');
  const nOut = integer(data.nOut, 1, TAPNET_LIMITS.maxOutputs, 'TAPNET 输出数量');
  if (!Array.isArray(data.records) || Object.getPrototypeOf(data.records) !== Array.prototype) throw new Error('TAPNET 记录必须是静态数组');
  const length = data.records.length;
  if (length < 1 || length > TAPNET_LIMITS.maxGates) throw new Error('TAPNET 门数超出本地 1–256 预算');
  if (nOut > length) throw new Error('TAPNET 输出数量不能超过记录产生的信号数量');
  const descriptors = Object.getOwnPropertyDescriptors(data.records);
  if (Reflect.ownKeys(descriptors).length !== length + 1) throw new Error('TAPNET 记录含空位或额外字段');
  let latchCount = 0;
  const records: Gate[] = [];
  const lastSignal = 1 + nIn + length;
  for (let i = 0; i < length; i++) {
    const descriptor = descriptors[String(i)];
    if (!descriptor || !('value' in descriptor)) throw new Error('TAPNET 记录含空位或动态字段');
    const rawGate = descriptor.value;
    const op = dataObject(rawGate, ['op'], false, 'TAPNET 记录').op;
    if (op === 'NAND') {
      const gate = dataObject(rawGate, ['op', 'a', 'b'], true, 'TAPNET NAND');
      records.push({ op: 'NAND', a: integer(gate.a, 0, 1 + nIn + i, 'TAPNET NAND 输入'), b: integer(gate.b, 0, 1 + nIn + i, 'TAPNET NAND 输入') });
    } else if (op === 'LATCH') {
      if (++latchCount > TAPNET_LIMITS.maxState) throw new Error('TAPNET 状态位超过本地 16 位预算');
      const gate = dataObject(rawGate, ['op', 'd'], true, 'TAPNET LATCH');
      records.push({ op: 'LATCH', d: integer(gate.d, 0, lastSignal, 'TAPNET LATCH 输入') });
    } else throw new Error('TAPNET/1 只允许 NAND / LATCH，REF 和未知操作码不可用');
  }
  return { nIn, nOut, records, latchCount };
}

/** Encode the complete 16-byte header plus REF-free TAP-02 records. */
export function encodeTapnet(program: TapnetProgram): Uint8Array {
  const { nIn, nOut, records, latchCount } = checkedProgram(program);
  const bytes = new Uint8Array(16 + 7 * (records.length - latchCount) + 4 * latchCount);
  bytes.set(MAGIC); bytes[6] = 1; // Byte 7 remains reserved zero.
  const view = new DataView(bytes.buffer);
  view.setUint32(8, nIn, false); view.setUint32(12, nOut, false);
  let cursor = 16;
  const writeU24 = (value: number) => { bytes[cursor++] = value >>> 16; bytes[cursor++] = value >>> 8; bytes[cursor++] = value; };
  for (const gate of records) {
    if (gate.op === 'NAND') { bytes[cursor++] = 0; writeU24(gate.a); writeU24(gate.b); }
    else { bytes[cursor++] = 1; writeU24(gate.d); }
  }
  return bytes;
}

/** Bounded static decoder. Valid files with larger circuits may exceed our local budget. */
export function decodeTapnet(raw: Uint8Array): DecodedTapnet {
  if (!(raw instanceof Uint8Array)) throw new Error('TAPNET 文件必须是字节数组');
  // Intrinsic access avoids an overridden iterator / length / slice on a supplied array.
  const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype);
  const byteLength = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'byteLength')!.get!.call(raw) as number;
  if (byteLength < 16) throw new Error('TAPNET 文件头不足 16 字节');
  if (byteLength > TAPNET_LIMITS.maxBytes) throw new Error('TAPNET 文件超过本地字节预算');
  const buffer = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'buffer')!.get!.call(raw) as ArrayBufferLike;
  const byteOffset = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'byteOffset')!.get!.call(raw) as number;
  const bytes = new Uint8Array(byteLength);
  bytes.set(new Uint8Array(buffer, byteOffset, byteLength));
  if (MAGIC.some((value, index) => bytes[index] !== value)) throw new Error('TAPNET 文件标记不匹配');
  if (bytes[6] !== 1) throw new Error('仅支持 TAPNET 格式版本 1');
  if (bytes[7] !== 0) throw new Error('TAPNET 保留字节必须为 0');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nIn = integer(view.getUint32(8, false), 0, TAPNET_LIMITS.maxInputs, 'TAPNET 输入数量');
  const nOut = integer(view.getUint32(12, false), 1, TAPNET_LIMITS.maxOutputs, 'TAPNET 输出数量');
  const records: Gate[] = [];
  let cursor = 16, latchCount = 0;
  const readU24 = () => { const value = bytes[cursor] * 65_536 + bytes[cursor + 1] * 256 + bytes[cursor + 2]; cursor += 3; return value; };
  while (cursor < byteLength) {
    if (records.length >= TAPNET_LIMITS.maxGates) throw new Error('TAPNET 门数超过本地 256 门预算');
    const opcode = bytes[cursor];
    if (opcode !== 0 && opcode !== 1) throw new Error('TAPNET/1 只允许 NAND / LATCH，REF 和未知操作码不可用');
    const recordLength = opcode === 0 ? 7 : 4;
    if (byteLength - cursor < recordLength) throw new Error('TAPNET 记录被截断或含尾随字节');
    cursor++;
    if (opcode === 0) records.push({ op: 'NAND', a: readU24(), b: readU24() });
    else {
      if (++latchCount > TAPNET_LIMITS.maxState) throw new Error('TAPNET 状态位超过本地 16 位预算');
      records.push({ op: 'LATCH', d: readU24() });
    }
  }
  const checked = checkedProgram({ nIn, nOut, records });
  return { nIn, nOut, records: checked.records, gateCount: records.length, nandCount: records.length - latchCount, latchCount, sha256: sha256(bytes) };
}
