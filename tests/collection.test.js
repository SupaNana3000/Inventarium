const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const api = {};
vm.runInNewContext(fs.readFileSync('collection.js','utf8'),api);

test('Numéros globaux stables à dates égales',()=>{
  const items = [{created:3},{created:1},{created:1}];
  assert.deepEqual(items.map(api.numberSpecs(items)),['003','001','002']);
});

test('Pagination et récupération sélective des versions', async()=>{
  const rows=Array.from({length:1101},(_,i)=>({
    id:String(i).padStart(4,'0'),updated_at:'2026-01-02',deleted:i===700,data:{i}
  }));
  const fetched=[];
  const sb={from(){
    let result=rows;
    return {
      select(){return this},eq(k,v){if(k==='deleted')result=result.filter(r=>!r.deleted);return this},
      order(){return this},limit(n){this.n=n;return this},
      gt(k,v){result=result.filter(r=>r.id>v);return this},
      in(k,ids){fetched.push(...ids);return {data:result.filter(r=>ids.includes(r.id))}},
      then(resolve){resolve({data:result.slice(0,this.n)})}
    };
  }};
  const local=new Map(rows.map(r=>[r.id,Date.parse(r.updated_at)]));
  local.set('0100',0);
  local.delete('1100');
  const changes=await api.readFiches(sb,'user',local);
  assert.deepEqual(fetched,['0100','1100']);
  assert.ok(changes.some(r=>r.id==='0700'&&r.deleted));
  assert.equal((await api.readFiches(sb,'user')).length,1100);
  assert.equal((await api.readFiches(sb,'user',new Map())).length,1101);
});
