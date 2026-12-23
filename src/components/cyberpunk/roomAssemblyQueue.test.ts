import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assembleInOrder } from './roomAssemblyQueue';

test('地板独占，后续有限并发、有序挂载；慢包不遮挡已就绪分片',async()=>{
  const starts:string[]=[], visible:string[]=[];
  const resolves=new Map<string,(v:string)=>void>();
  const running=assembleInOrder(['floor','wall','desk','bed'],key=>{
    starts.push(key);
    return new Promise<string>(resolve=>resolves.set(key,resolve));
  },(_,v)=>visible.push(v),()=>assert.fail(),new AbortController().signal);
  const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
  await tick();
  assert.deepEqual(starts,['floor']);
  resolves.get('floor')!('floor'); await tick();
  assert.deepEqual(visible,['floor']); assert.deepEqual(starts,['floor','wall','desk']);
  resolves.get('desk')!('desk'); await tick(); assert.deepEqual(visible,['floor']);
  resolves.get('wall')!('wall'); await tick(); assert.deepEqual(visible,['floor','wall','desk']);
  resolves.get('bed')!('bed'); await running; assert.equal(visible.at(-1),'bed');
});
test('失败保留先前分片并继续；取消不再挂载',async()=>{
  const events:string[]=[];
  const ac=new AbortController();
  await assembleInOrder(['floor','wall','desk','stop'],async key=>{
    if(key==='wall') throw new Error('network');
    return key;
  },(_,v)=>{ events.push(v); if(v==='desk') ac.abort(); },(k)=>events.push('failed:'+k),ac.signal);
  assert.deepEqual(events,['floor','failed:wall','desk']);
});
