const {test}=require('node:test'),assert=require('node:assert/strict');
const D=require('../dump-engine.js');
// Fake reader implementing the firmware protocol.
function fake({flash,id='ID EF4018',flip=false}){
  const q=[],log=[],clocks=[];let armed=false,reads=0;
  return {log,clocks,get reads(){return reads;},
    async writeLine(s){log.push(s);
      if(s==='\x1d'||s==='reader'){if(s==='reader')q.push('OK READER');return;}
      if(s==='STATUS')q.push('READER 1.1 BITBANG 50000');
      else if(s.startsWith('CLOCK ')){const hz=Number(s.slice(6));clocks.push(hz);q.push(hz>=5000&&hz<=100000?'OK CLOCK '+hz:'ERR CLOCK');}
      else if(s==='ARM'){armed=true;q.push('OK ARMED');}
      else if(s==='ID')q.push(id);
      else if(s==='RELEASE'){armed=false;q.push('OK RELEASED');}
      else if(s.startsWith('READ')){const[,o,l]=s.split(' ').map(Number);reads++;const d=Uint8Array.from(flash.slice(o,o+l));if(flip&&reads===2)d[1]^=1;
        q.push(`BEGIN ${o.toString(16).toUpperCase().padStart(8,'0')} ${l}`);
        for(let i=0;i<l;i+=32){const r=d.slice(i,i+32);q.push(`@${(o+i).toString(16).toUpperCase().padStart(8,'0')} ${[...r].map(b=>b.toString(16).padStart(2,'0')).join('').toUpperCase()}`);}
        q.push('END '+D.crc32(flip&&reads===2?Uint8Array.from(flash.slice(o,o+l)):d).toString(16).toUpperCase().padStart(8,'0'));}
    },
    async readLine(){if(!q.length)throw new Error('timeout');return q.shift();},
    get armed(){return armed;}};
}
const img=n=>Uint8Array.from({length:n},(_,i)=>(i*7+3)&255);
test('crc32 known vector',()=>assert.equal(D.crc32(new TextEncoder().encode('123456789')),0xCBF43926));
test('dumps data across chunk boundary and releases',async()=>{
  const flash=img(D.CHUNK+100),p=fake({flash});const r=await D.dumpFlash(p,{length:flash.length});
  assert.deepEqual(r.data,flash);assert.equal(r.id,'EF4018');assert.equal(p.log.at(-1),'RELEASE');assert.equal(p.armed,false);
});
test('wrong chip ID is rejected and still releases',async()=>{
  const p=fake({flash:img(64),id:'ID FFFFFF'});await assert.rejects(D.dumpFlash(p,{length:64}),/EF4018/);assert.equal(p.log.at(-1),'RELEASE');
});
test('disagreeing reads are rejected',async()=>{
  const flash=img(64),p=fake({flash,flip:true});await assert.rejects(D.dumpFlash(p,{length:64}),/disagree|CRC/);
});
test('range outside 16 MiB rejected',async()=>assert.rejects(D.dumpFlash(fake({flash:img(1)}),{offset:D.FLASH_SIZE,length:1}),/16 MiB/));

test('clock is sent before ARM and a rejected clock aborts and releases',async()=>{
  const p=fake({flash:img(64)});await D.dumpFlash(p,{length:64,clock:100000});
  assert.deepEqual(p.clocks,[100000]);assert.ok(p.log.indexOf('CLOCK 100000')<p.log.indexOf('ARM'));
  const bad=fake({flash:img(64)});await assert.rejects(D.dumpFlash(bad,{length:64,clock:999}),/clock/);assert.equal(bad.log.at(-1),'RELEASE');
});
test('verify:false reads each chunk once, default reads twice',async()=>{
  const a=fake({flash:img(64)});await D.dumpFlash(a,{length:64,verify:false});assert.equal(a.reads,1);
  const b=fake({flash:img(64)});await D.dumpFlash(b,{length:64});assert.equal(b.reads,2);
});
test('checkId reports the ID, releases and consumes the reply',async()=>{
  const p=fake({flash:img(64)});const r=await D.checkId(p,{clock:20000});
  assert.deepEqual([r.id,r.ok],['EF4018',true]);assert.equal(p.log.at(-1),'RELEASE');assert.equal(await p.readLine().catch(()=>'empty'),'empty');
  const bad=fake({flash:img(64),id:'ID FFFFFF'});const b=await D.checkId(bad);assert.deepEqual([b.id,b.ok],['FFFFFF',false]);
});
