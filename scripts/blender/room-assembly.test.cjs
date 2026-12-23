const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createHash } = require('node:crypto');

const base = resolve(__dirname, '../../public/models/room-pilot/v1');
const source = readFileSync(resolve(base, 'room.glb'));
const original = JSON.parse(readFileSync(resolve(base, 'manifest.json')));
const plan = JSON.parse(readFileSync(resolve(base, 'assembly/manifest.json')));
const digest = b => 'sha256-' + createHash('sha256').update(b).digest('base64');
function glb(b) {
  assert.equal(b.readUInt32LE(0), 0x46546c67);
  assert.equal(b.readUInt32LE(8), b.length);
  const n = b.readUInt32LE(12);
  return [JSON.parse(b.subarray(20, 20+n)), b.subarray(28+n)];
}
function view(j,bin,i) {
  const v=j.bufferViews[i], start=v.byteOffset ?? 0;
  return bin.subarray(start,start+v.byteLength);
}
function asset(a) {
  const data=readFileSync(resolve(base,'assembly',a.file));
  assert.equal(data.length,a.bytes);
  assert.equal(digest(data),a.integrity);
  return data;
}
function inspect(j,bin,all,parents) {
  const children=new Map();
  for (const parent of j.nodes) for (const child of parent.children ?? []) children.set(child,parent.name);
  function acc(index) {
    const {bufferView,...spec}=j.accessors[index];
    const v=j.bufferViews[bufferView];
    return {spec,stride:v.byteStride ?? 0,bytes:digest(view(j,bin,bufferView))};
  }
  j.nodes.forEach((n,i)=>{
    if(n.name==='assembly_shell_anchor') return;
    assert(!all.has(n.name),'分片不可重复对象 '+n.name);
    const parent=children.get(i);
    parents.set(n.name,parent==='assembly_shell_anchor'?'room_root':parent);
    const {mesh,children:ignored,...transform}=n;
    void ignored;
    const geometry=mesh==null?[]:j.meshes[mesh].primitives.map(p=>({
      attrs:Object.fromEntries(Object.entries(p.attributes).map(([k,v])=>[k,acc(v)])),
      indices:acc(p.indices),material:j.materials[p.material].name,mode:p.mode ?? 4
    }));
    all.set(n.name,{transform,geometry});
  });
}
test('分片、共享贴图、版本与首个零贴图地板资源预算',()=>{
  assert.equal(plan.sourceIntegrity,digest(source));
  assert.equal(plan.parts[0].id,'floor');
  assert.deepEqual(plan.parts[0].images,[]);
  assert(plan.parts[0].bytes < 64*1024);
  const [j,bin]=glb(source);
  const originals=new Set(j.images.map(im=>digest(view(j,bin,im.bufferView))));
  assert.equal(originals.size,Object.keys(plan.images).length);
  const used=new Set();
  for(const f of plan.parts) {
    const [doc]=glb(asset(f));
    assert.deepEqual((doc.images ?? []).map(im=>im.uri),f.images);
    for(const key of f.images){assert(key in plan.images);used.add(key);}
  }
  assert.equal(used.size,Object.keys(plan.images).length);
  for(const a of Object.values(plan.images)) assert(originals.has(digest(asset(a))));
});
test('每个原节点、局部变换、层级、材质名、索引和所有顶点属性（含 UV1）都完全匹配',()=>{
  const a=new Map(),b=new Map(),pa=new Map(),pb=new Map();
  const [j,bin]=glb(source); inspect(j,bin,a,pa);
  for(const p of plan.parts) {
    const [doc,data]=glb(asset(p));
    const anchor=doc.nodes.find(n=>n.name==='assembly_shell_anchor');
    if(anchor) {
      const root=j.nodes.find(n=>n.name==='room_root');
      for(const k of ['matrix','translation','rotation','scale']) assert.deepEqual(anchor[k],root[k]);
    }
    inspect(doc,data,b,pb);
  }
  assert.equal(b.size,original.stats.nodes);
  assert.deepEqual(b,a);
  assert.deepEqual(pb,pa);
  for(const [name,mat] of Object.entries(original.receivers)) {
    assert(b.get(name).geometry.some(p=>p.material===mat && p.attrs.TEXCOORD_1),name);
  }
});
