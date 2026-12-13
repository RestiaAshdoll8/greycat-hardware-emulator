/* W25Q128JV teaching model. Standard SPI mode 0, MSB first, at 100 kHz.
 * Pin wiring drives an actual command/address/response state machine. Large
 * dumps fast-forward after the first 16-byte read block to keep the page usable. */
(function (root) {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.GreyCatEngine;
  const S = typeof module !== 'undefined' && module.exports ? require('./scope-engine.js') : root.GreyCatScopeEngine;
  const SIZE = 16 * 1024 * 1024;
  const PINS = [
    { number: 1, pin: 'CS', label: 'CS#' }, { number: 2, pin: 'DO', label: 'DO / IO1' },
    { number: 3, pin: 'IO2', label: 'WP# / IO2' }, { number: 4, pin: 'GND', label: 'GND' },
    { number: 5, pin: 'DI', label: 'DI / IO0' }, { number: 6, pin: 'CLK', label: 'CLK' },
    { number: 7, pin: 'IO3', label: 'HOLD# / IO3' }, { number: 8, pin: 'VCC', label: 'VCC 3.3V' }
  ];
  const key = (board, pin) => board + ':' + pin;
  const crcTable = Array.from({length:256}, (_, n) => { for (let i=0;i<8;i++) n=n&1?0xedb88320^(n>>>1):n>>>1; return n>>>0; });
  function crc32(bytes) { let crc=0xffffffff; for(const b of bytes) crc=(crc>>>8)^crcTable[(crc^b)&255]; return (crc^0xffffffff)>>>0; }
  function createImage() {
    const bytes = new Uint8Array(SIZE); bytes.fill(0xff);
    const put = (offset, text) => bytes.set(new TextEncoder().encode(text), offset);
    // Deliberately synthetic, editable lesson data. This is not private firmware.
    put(0, 'GREYCAT_SIMULATED_FLASH\nThis is a sample training image, not executable firmware.\n');
    put(0x1000, 'GreyCat AYCEP hardware lab\nFlash keeps these bytes when power is removed.\n');
    put(0x15d9c, 'GREYCAT_LAB_V1\nowner=AYCEP\npet=GreyCat\nunlock=CATNIP-2026\nflag=AYCEP{external_flash_is_not_a_vault}\nEND_GREYCAT_LAB\n');
    return bytes;
  }
  function number(text) {
    if (!/^(?:0x[0-9a-f]+|[0-9]+)$/i.test(String(text).trim())) throw Error('Use decimal or 0x hexadecimal numbers.');
    const value=Number(String(text).trim());if(!Number.isSafeInteger(value))throw Error('Number is too large.');return value;
  }
  function drivers(context, time) {
    const out = { '0:GND':0, '0:VCC':1, '1:GND':0, '1:3V3':1 };
    if(context.armed)Object.assign(out,{'1:GP17':1,'1:GP14':0,'1:GP15':0});
    if(context.drives)Object.assign(out,context.drives);
    if(context.capture && time>=context.capture.at && time<=context.capture.at+context.capture.duration) {
      for(const [pin,edges] of Object.entries(context.capture.channels)) out[pin]=E.valueAt(edges,time-context.capture.at+.000001);
    }
    return out;
  }
  function resolve(context, board, pin, reference, time) {
    const ground=S.net(context.wires,reference,'GND'),net=S.net(context.wires,board,pin),strong=[],weak=[];
    let unreferenced=false;
    for(const point of ground)if(point==='0:VCC'||point==='1:3V3')return {value:null,reason:'GND / 3.3V short'};
    const outputs=drivers(context,time);
    for(const point of net) {
      const origin=Number(point[0]),hasReference=ground.has(key(origin,'GND'));
      if(outputs[point]!==undefined&&outputs[point]!==null){if(hasReference)strong.push(outputs[point]);else unreferenced=true;}
      if(['0:IO2','0:IO3','0:CS'].includes(point)&&hasReference)weak.push(1);
    }
    if(unreferenced)return {value:null,reason:'No common ground'};
    if(strong.includes(0)&&strong.includes(1))return {value:null,reason:'Conflicting drivers'};
    const values=strong.length?strong:weak;
    if(!values.length)return {value:null,reason:'Floating / undriven'};
    return {value:values[0],reason:values[0]?'HIGH · 3.3 V':'LOW · 0 V'};
  }
  function readPin(context, probe, ground, time) {
    if(!probe)return {value:null,reason:'Probe disconnected'};
    if(!ground)return {value:null,reason:'Connect scope GND'};
    return resolve(context,probe.board,probe.pin,ground.board,time);
  }
  function trace(context, probe, ground, times) {
    const edges=[];for(const time of [...new Set(times)].sort((a,b)=>a-b)){
      const value=readPin(context,probe,ground,time).value;
      if(!edges.length||edges.at(-1).value!==value)edges.push({time,value});
    }return edges;
  }
  class FlashLab {
    constructor(){this.memory=createImage();this.wires=[];this.resetHeld=true;this.armed=false;this.capture=null;}
    context(){return {wires:this.wires,armed:this.armed,capture:this.capture};}
    arm(){if(!this.resetHeld)throw Error('Hold Target RESET before enabling the reader.');if(this.short())throw Error('Remove the connection between GND and a power pin.');this.armed=true;}
    release(){this.armed=false;this.capture=null;}
    short(){return [S.net(this.wires,0,'GND'),S.net(this.wires,1,'GND')].some(net=>net.has('0:VCC')||net.has('1:3V3'));}
    transfer(bytes, at=0){
      if(!this.armed)throw Error('ARM first.');
      if(!this.resetHeld)throw Error('Target MCU is running. Hold RESET before reading.');
      const drives={'1:GP17':1,'1:GP14':0,'1:GP15':0,'0:DO':null},channels={};
      for(const [pin,value]of Object.entries(drives))channels[pin]=[{time:0,value}];
      let t=0,selected=false,previousClock=0,phase='command',shift=0,bits=0,address=0,addressBits=0,responseBit=0,responseByte=0,readStart=null,command=null;
      const context={wires:this.wires,armed:true,drives};
      const level=(board,pin,reference=0)=>resolve(context,board,pin,reference,0).value;
      function record(){for(const [pin,value]of Object.entries(drives)){const edges=channels[pin];if(edges.at(-1).value!==value)edges.push({time:t,value});}}
      const updateChip=()=>{
        const cs=level(0,'CS'),clock=level(0,'CLK'),hold=level(0,'IO3');
        if(cs!==0){selected=false;previousClock=clock;drives['0:DO']=null;return;}
        if(!selected){selected=true;phase='command';shift=0;bits=0;address=0;addressBits=0;responseBit=0;responseByte=0;command=null;drives['0:DO']=null;}
        if(hold!==1||clock===null){drives['0:DO']=null;previousClock=clock;return;}
        if(previousClock===1&&clock===0&&(phase==='id'||phase==='read')){
          const byte=phase==='id'?([0xef,0x40,0x18][responseByte]??0xff):this.memory[(address+responseByte)%SIZE];
          drives['0:DO']=(byte>>(7-responseBit))&1;
        }
        if(previousClock===0&&clock===1){
          if(phase==='command'){
            const bit=level(0,'DI');if(bit===null)phase='invalid';else{shift=(shift<<1)|bit;if(++bits===8){command=shift;if(command===0x9f)phase='id';else if(command===0x03)phase='address';else phase='invalid';}}
          }else if(phase==='address'){
            const bit=level(0,'DI');if(bit===null)phase='invalid';else{address=((address<<1)|bit)>>>0;if(++addressBits===24){phase='read';readStart=address;}}
          }else if(phase==='id'||phase==='read'){
            if(++responseBit===8){responseBit=0;responseByte++;}
          }
        }
        previousClock=clock;
      };
      const drive=(pin,value)=>{drives[pin]=value;updateChip();record();};
      t=2;drive('1:GP17',0);const received=[];
      for(const byte of bytes){let incoming=0;for(let bit=7;bit>=0;bit--){drive('1:GP15',(byte>>bit)&1);t+=5;drive('1:GP14',1);incoming=(incoming<<1)|(level(1,'GP12',1)??1);t+=5;drive('1:GP14',0);}received.push(incoming);}
      t+=2;drive('1:GP17',1);
      this.capture={at,duration:t,channels,command,address:readStart};
      return {bytes:Uint8Array.from(received),capture:this.capture,command,address:readStart};
    }
    id(at=0){return this.transfer([0x9f,0,0,0],at).bytes.slice(1);}
    read(offset,length,at=0){
      if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(length)||offset<0||length<1||offset>=SIZE||length>SIZE-offset)throw Error('Read range must stay within the 16 MiB flash.');
      const id=this.id(at);if(id[0]!==0xef||id[1]!==0x40||id[2]!==0x18)throw Error('Need chip ID EF4018. Check the SPI wires and common GND.');
      const count=Math.min(16,length),packet=[3,(offset>>>16)&255,(offset>>>8)&255,offset&255,...new Array(count).fill(0)];
      const tx=this.transfer(packet,at+500);
      if(tx.command!==3||tx.address===null)throw Error('Flash did not receive a valid READ command.');
      const data=new Uint8Array(length);
      // The first block goes through the bit-level device. Continue the same read
      // address progression in bulk; a full 16 MiB transfer would take ~22 min.
      for(let i=0;i<length;i++)data[i]=this.memory[(tx.address+i)%SIZE];
      data.set(tx.bytes.slice(4),0);
      return {data,offset,length,crc:crc32(data),capture:tx.capture};
    }
  }
  const api={FlashLab,SIZE,PINS,crc32,number,readPin,trace};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.GreyCatFlash=api;
})(typeof window!=='undefined'?window:globalThis);
