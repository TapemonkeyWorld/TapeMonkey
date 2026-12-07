import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {keccak256, AbiCoder} from 'ethers';
import {encodeTapnet,decodeTapnet} from './tapnet.ts';
import {stepCircuit} from './monkeyBrain.ts';
const snapshot=JSON.parse(readFileSync(new URL('./test1-snapshot.json',import.meta.url),'utf8'));
const gate={name:'NAND',nIn:2,nOut:1,records:[{op:'NAND',a:2,b:3}]};
const encoded=encodeTapnet({nIn:gate.nIn,nOut:gate.nOut,records:gate.records});
assert.deepEqual(decodeTapnet(encoded).records,gate.records);
const results=[[0,0],[0,1],[1,0],[1,1]].map(input=>stepCircuit(gate,input,[]).outputs[0]);
assert.deepEqual(results,[1,1,1,0]);
const latch={name:'Memory',nIn:1,nOut:1,records:[{op:'LATCH',d:2}]};
const first=stepCircuit(latch,[1],[0]);
assert.deepEqual(first.outputs,[0]);assert.deepEqual(stepCircuit(latch,[0],first.newState).outputs,[1]);
console.log('Local TAPNET/1 round-trip, NAND truth table and one-tick LATCH replay passed.');
const live=process.argv.includes('--live');
async function read(row,id){
  if(!live)return row.result;
  const r=await fetch(snapshot.rpc,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id,method:row.method,params:row.params}),signal:AbortSignal.timeout(18000)});
  if(!r.ok)throw Error('RPC HTTP '+r.status);
  const response=await r.json();
  if(response.error)throw Error(response.error.message);
  assert.equal(response.result.toLowerCase(),row.result.toLowerCase(),row.method);
  return response.result;
}
const [chain,bytecode,name,supply]=await Promise.all(snapshot.calls.map((r,i)=>read(r,i+1)));
assert.equal(Number(BigInt(chain)),196);
assert.equal(keccak256(bytecode),snapshot.runtimeCodeHash);
assert.equal(AbiCoder.defaultAbiCoder().decode(['string'],name)[0],'TapeCode-Test1');
assert.equal(BigInt(supply),10000n);
console.log(live?'Live archival RPC matched.':'Recorded RPC fixture matched.',snapshot.address,'block',snapshot.block,'chain',Number(BigInt(chain)));
