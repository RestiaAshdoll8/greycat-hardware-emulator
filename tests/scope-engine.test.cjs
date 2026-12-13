const {test}=require('node:test'),assert=require('node:assert/strict');
const S=require('../scope-engine.js'),E=require('../engine.js');
const badge=()=>({powered:true,eyes:[0,0],raw:0,tx:null});
const context=()=>({boards:[badge(),badge()],wires:[]});
const p=(board,pin)=>({board,pin});
const wire=(c,a,b)=>c.wires.push({a,b});
test('scope needs an explicit reference and does not fabricate a floating RX waveform',()=>{
 const c=context();assert.equal(S.readPin(c,p(0,'GP4'),null,0).value,null);
 assert.equal(S.readPin(c,p(0,'GP4'),p(0,'GND'),0).value,1);
 assert.equal(S.readPin(c,p(0,'GP5'),p(0,'GND'),0).value,null);
 assert.equal(S.readPin(c,p(1,'GP4'),p(0,'GND'),0).value,null);
 wire(c,p(0,'GND'),p(1,'GND'));assert.equal(S.readPin(c,p(1,'GP4'),p(0,'GND'),0).value,1);
});
test('either badge TX can be probed directly, at the real bit intervals for every UART test',()=>{
 for(const board of [0,1])for(const profile of E.PROFILES){
  const c=context(),signal=E.waveform(profile),at=1000000;c.boards[board].tx={signal,at};
  const times=[at,...signal.edges.map(e=>at+e.time),at+signal.duration];
  const edges=S.trace(c,p(board,'GP4'),p(board,'GND'),times).map(e=>({time:e.time-at,value:e.value}));
  assert.equal(E.decode({edges,duration:signal.duration},profile).text,profile.message);
 }
});
test('a probe follows the connected net, even if a participant chose the wrong UART RX pin',()=>{
 const c=context();c.boards[0].tx={at:0,signal:E.waveform(E.PROFILES[0])};
 wire(c,p(0,'GP4'),p(1,'GP3'));wire(c,p(0,'GND'),p(1,'GND'));
 const low=2.5e6/9600;assert.equal(S.readPin(c,p(1,'GP3'),p(1,'GND'),low).value,0);
 assert.equal(S.readPin(c,p(1,'GP5'),p(1,'GND'),low).value,null);
 c.wires.shift();assert.equal(S.readPin(c,p(1,'GP3'),p(1,'GND'),low).value,null);
});
test('ground reference is evaluated at the driver, and passive probes do not supply a missing return wire',()=>{
 const c=context();wire(c,p(0,'GP4'),p(1,'GP5'));
 assert.equal(S.readPin(c,p(1,'GP5'),p(0,'GND'),0).value,1);
 assert.equal(S.readPin(c,p(1,'GP5'),p(1,'GND'),0).value,null);
 assert.equal(S.net(c.wires,0,'GND').has('1:GND'),false);
});
test('static power, active-low buttons, LEDs and conflicting drivers have meaningful levels',()=>{
 const c=context(),ground=p(0,'GND');assert.equal(S.readPin(c,p(0,'GND'),ground,0).value,0);
 assert.equal(S.readPin(c,p(0,'3V3'),ground,0).value,1);
 assert.equal(S.readPin(c,p(0,'GP19'),ground,0).value,1);c.boards[0].raw=1;assert.equal(S.readPin(c,p(0,'GP19'),ground,0).value,0);
 c.boards[0].eyes=[1,0];assert.equal(S.readPin(c,p(0,'GP1'),ground,0).value,1);
 wire(c,p(0,'GP4'),p(0,'GND'));assert.equal(S.readPin(c,p(0,'GP4'),ground,0).value,null);
 wire(c,p(0,'3V3'),p(0,'GND'));assert.match(S.readPin(c,p(0,'GP4'),ground,0).reason,/short/);
});
