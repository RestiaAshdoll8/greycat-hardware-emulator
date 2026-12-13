const {test}=require('node:test'),assert=require('node:assert/strict');
const F=require('../flash-engine.js'),E=require('../engine.js');
function setup(){const lab=new F.FlashLab();for(const[a,b]of [['CS','GP17'],['CLK','GP14'],['DI','GP15'],['DO','GP12'],['GND','GND']])lab.wires.push({a:{board:0,pin:a},b:{board:1,pin:b}});lab.arm();return lab;}
test('five correctly mapped wires identify EF4018 and perform a real 03/address/read transaction',()=>{
 const lab=setup();assert.deepEqual([...lab.id()],[0xef,0x40,0x18]);const r=lab.read(0,256);assert.deepEqual(r.data,lab.memory.slice(0,256));assert.equal(r.capture.command,3);assert.equal(r.capture.address,0);assert.equal(new TextDecoder().decode(r.data.slice(0,23)),'GREYCAT_SIMULATED_FLASH');
});
test('missing CS, CLK, MOSI, MISO or ground cannot produce a valid chip ID',()=>{
 const lab=setup();const correct=[...lab.wires];for(const missing of ['CS','CLK','DI','DO','GND']){lab.wires=correct.filter(w=>w.a.pin!==missing);assert.notDeepEqual([...lab.id()],[0xef,0x40,0x18],missing);assert.throws(()=>lab.read(0,256),/chip ID/);}
 lab.wires=correct;assert.deepEqual([...lab.id()],[0xef,0x40,0x18]);
});
test('a repeated all-FF response is consistent but rejected as a valid chip ID',()=>{
 const lab=setup();lab.wires=lab.wires.filter(w=>w.a.pin!=='DO');assert.deepEqual([...lab.id()],[255,255,255]);assert.deepEqual([...lab.id()],[255,255,255]);assert.throws(()=>lab.read(0,256),/chip ID/);
});
test('wrong SPI pins and HOLD low affect the device, while write protection does not block reads',()=>{
 const lab=setup(),miso=lab.wires.find(w=>w.a.pin==='DO');miso.b.pin='GP13';assert.notDeepEqual([...lab.id()],[0xef,0x40,0x18]);miso.b.pin='GP12';
 lab.wires.push({a:{board:0,pin:'IO3'},b:{board:1,pin:'GND'}});assert.notDeepEqual([...lab.id()],[0xef,0x40,0x18]);lab.wires.pop();
 lab.wires.push({a:{board:0,pin:'IO2'},b:{board:1,pin:'GND'}});assert.deepEqual([...lab.id()],[0xef,0x40,0x18]);
});
test('reset ownership, release and power shorts are checked',()=>{
 const lab=setup();lab.release();assert.throws(()=>lab.id(),/ARM/);lab.resetHeld=false;assert.throws(()=>lab.arm(),/RESET/);lab.resetHeld=true;
 lab.wires.push({a:{board:0,pin:'GND'},b:{board:1,pin:'3V3'}});assert.throws(()=>lab.arm(),/power pin/);
});
test('range parsing rejects malformed or overflowing reads, and supports the last flash byte',()=>{
 assert.equal(F.number('0x40000'),262144);assert.equal(F.number('256'),256);for(const text of ['12x','-1','1.5','Infinity',''])assert.throws(()=>F.number(text));
 const lab=setup();for(const [o,n]of [[-1,1],[0,0],[0,1.5],[F.SIZE,1],[F.SIZE-1,2]])assert.throws(()=>lab.read(o,n),/range/);
 assert.equal(lab.read(F.SIZE-1,1).data[0],255);
});
test('full-chip download is 16 MiB and repeated ranges compare byte-for-byte',()=>{
 const lab=setup(),a=lab.read(0,262144),b=lab.read(0,262144);assert.deepEqual(a.data,b.data);assert.equal(a.crc,b.crc);
 assert.equal(F.crc32(new TextEncoder().encode('123456789')),0xcbf43926);
 lab.memory[0x1234]^=1;const changed=lab.read(0,262144);assert.notEqual(changed.crc,a.crc);assert.notDeepEqual(changed.data,a.data);
 const full=lab.read(0,F.SIZE);assert.equal(full.data.length,16777216);assert.deepEqual(full.data,lab.memory);
});
test('scope sees a 100 kHz clock and EF4018 on DO, independent of terminal settings',()=>{
 const lab=setup();lab.id(1000000);const capture=lab.capture,clock=capture.channels['1:GP14'];
 const rises=clock.filter((edge,i)=>i&&clock[i-1].value===0&&edge.value===1);assert.equal(rises.length,32);assert.equal(rises[1].time-rises[0].time,10);
 const bits=rises.map(edge=>F.readPin(lab.context(),{board:0,pin:'DO'},{board:1,pin:'GND'},capture.at+edge.time+.001).value??1);
 const bytes=[];for(let i=0;i<bits.length;i+=8)bytes.push(bits.slice(i,i+8).reduce((a,b)=>(a<<1)|b,0));assert.deepEqual(bytes.slice(1),[0xef,0x40,0x18]);
 const times=[capture.at,...clock.map(e=>capture.at+e.time)];assert.ok(F.trace(lab.context(),{board:1,pin:'GP14'},null,times).every(e=>e.value===null));
 assert.equal(E.valueAt(capture.channels['1:GP17'],0),1);
});
