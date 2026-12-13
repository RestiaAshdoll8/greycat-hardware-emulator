const {test}=require('node:test'),assert=require('node:assert/strict');
const {Badge}=require('../badge-model.js');
const make=()=>new Badge(()=>0);
function press(b,name,t){b.setButton(name,true,t);b.tick(t+25);b.setButton(name,false,t+30);b.tick(t+55);}
test('no-screen boot and UART repeat/select timings match the firmware',()=>{
 const b=make();assert.equal(b.mode,3);b.tick(499);assert.equal(b.drain().length,0);b.tick(500);assert.deepEqual(b.drain(),[{kind:'uart',test:0}]);b.tick(2499);assert.equal(b.drain().length,0);b.tick(2500);assert.equal(b.drain()[0].test,0);
 press(b,'B',2600);assert.equal(b.test,1);b.drain();b.tick(3125);assert.equal(b.drain()[0].test,1);press(b,'A',3200);assert.ok(b.drain().some(e=>e.kind==='uart'&&e.test===1));
 press(b,'B',3300);press(b,'B',3400);assert.equal(b.test,0);
});
test('MODE order is pet, reaction, memory, UART, menu with 90/120ms identifier blinks',()=>{
 const b=make();for(const m of [4,0,1,2,3]){const now=b.now+2000;press(b,'MODE',now);assert.equal(b.mode,m);const start=b.blinkStart;b.tick(start+50);assert.deepEqual(b.eyes,[1,1]);b.tick(start+100);assert.deepEqual(b.eyes,[0,0]);assert.equal(b.blinkEnd-start,(m+1)*210);b.tick(b.blinkEnd+26);}
});
test('button debounce rejects a pulse shorter than 25ms',()=>{const b=make();b.setButton('B',true,0);b.tick(20);b.setButton('B',false,21);b.tick(50);assert.equal(b.test,0);});
test('pet hold toggles once, latch survives mode changes, both buttons suppress latch toggles',()=>{
 const b=make();b.selectMode(0,0);b.tick(250);b.setButton('A',true,300);b.tick(325);assert.deepEqual(b.eyes,[1,0]);b.tick(1325);assert.equal(b.latches[0],true);b.tick(2325);assert.equal(b.latches[0],true);b.setButton('A',false,2330);b.tick(2355);assert.deepEqual(b.eyes,[1,0]);b.selectMode(3,2400);b.tick(3300);b.selectMode(0,3400);b.tick(3650);assert.deepEqual(b.eyes,[1,0]);
 b.setButton('A',true,3700);b.setButton('B',true,3700);b.tick(3725);b.tick(6000);assert.deepEqual(b.latches,[true,false]);assert.ok(b.drain().some(e=>e.kind==='meow'));b.reset(7000);assert.deepEqual(b.latches,[false,false]);
});
test('reaction rejects early B and prints timed result and best to USB',()=>{
 const b=make();b.selectMode(1);b.tick(500);press(b,'A',600);assert.equal(b.game,'waiting');press(b,'B',700);assert.equal(b.game,'idle');assert.ok(b.drain().some(e=>e.text?.includes('Too early')));
 press(b,'A',800);b.tick(2325);assert.equal(b.game,'go');assert.deepEqual(b.eyes,[1,1]);press(b,'B',2500);assert.equal(b.best,200);assert.ok(b.drain().some(e=>e.text?.includes('Reaction 200 ms; best 200 ms')));
});
test('memory shows the sequence, accepts one press per release and prints the score',()=>{
 const b=make();b.selectMode(2);b.tick(700);press(b,'A',800);b.tick(1325);assert.deepEqual(b.eyes,[1,0]);b.tick(1775);assert.equal(b.game,'input');press(b,'A',1800);b.tick(2025);assert.equal(b.sequence.length,2);b.tick(2725);b.tick(3175);b.tick(3425);b.tick(3875);assert.equal(b.game,'input');press(b,'B',3900);assert.equal(b.game,'idle');assert.ok(b.drain().some(e=>e.text?.includes('Wrong eye. Score 1.')));
});
test('bridge pauses apps, MODE returns to the existing mode, menu A/B launches selections',()=>{
 const b=make();b.enterBridge();b.tick(3000);assert.equal(b.drain().length,0);press(b,'MODE',3100);assert.equal(b.tool,'');assert.equal(b.mode,3);b.selectMode(4,4000);b.tick(5100);press(b,'A',5200);assert.equal(b.menuIndex,1);press(b,'B',5300);assert.equal(b.mode,1);
});
