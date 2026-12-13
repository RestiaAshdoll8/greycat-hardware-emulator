/* Behaviour model of GreyCat oled-target 4f3d723 (13 Dec 2026).
 * Time is injected in milliseconds so games can be checked without a browser.
 * This implements the no-OLED badge, not an RP2350 instruction emulator. */
(function(root){
  'use strict';
  const names=['LED pet','Reaction','Memory','UART lab','Menu'];
  const menuItems=['LED pet','Reaction','Memory','UART lab','UART bridge','Flash reader','Pong','Rotate','Image'];
  class Badge {
    constructor(random=Math.random){this.random=random;this.reset(0);}
    reset(now=0){
      this.mode=3;this.tool='';this.test=0;this.eyes=[0,0];this.raw=0;this.held=0;this.changed=now;this.events=[];this.now=now;this.game='idle';this.best=99999;this.sequence=[];this.position=0;this.next=now+500;this.nextTx=now+500;this.latches=[false,false];this.petStart=[null,null];this.petFired=0;this.petBlocked=3;this.blinkStart=now;this.blinkEnd=now;this.menuIndex=0;this.menuScreen='list';this.rotated=true;this.menuStart=now;this.role='';
    }
    usb(text){this.events.push({kind:'usb',text});}
    controls(){return ['Press A/B: light each eye. Hold 1s: toggle its latch. A+B: meow.','A: start/retry. B: react when BOTH eyes light.','A: start/retry. Then repeat flashes: A=left, B=right.','A: repeat UART test. B: select next test.','A: next item. B: select.'][this.mode]+'\nMODE: switch application.\n';}
    status(){const configs=['9600 baud, 8N1','38400 baud, 7E1','115200 baud, 8O2'];return `Application: ${names[this.mode]}\nOLED: not found\n`+(this.mode===3?`UART test ${this.test+1}/3: ${configs[this.test]}; TX=GP4, RX=GP5.\n`:'');}
    open(){if(!this.tool)this.usb(`\n=== GreyCat AYCEP | BADGE + READER ===\nMode: ${names[this.mode]}\nOLED: not found\n\n${this.controls()}\nType help for commands.\n> `);}
    selectMode(mode,now=this.now){
      this.mode=mode;this.game='idle';this.eyes=[0,0];this.blinkStart=now;this.blinkEnd=now+(mode+1)*210;this.tool='';
      if(mode===0){this.petStart=[null,null];this.petFired=0;this.petBlocked=3;}
      if(mode===3)this.nextTx=now+500;
      if(mode===4){this.menuScreen='list';this.menuStart=now;this.usb(`Menu: A next item, B select. Now: ${menuItems[this.menuIndex]}\n`);}
      this.usb(this.status()+this.controls());
    }
    selectTest(index){this.test=(index+3)%3;this.nextTx=this.now+500;}
    transmit(){this.events.push({kind:'uart',test:this.test});this.nextTx=this.now+2000;}
    enterBridge(){this.tool='bridge';this.game='idle';}
    leaveTool(){this.tool='';this.game='idle';if(this.mode===3)this.nextTx=this.now+500;this.usb('Returned to badge.\n'+this.controls());}
    setButton(name,down,now){const bit={A:1,B:2,MODE:4}[name];const next=down?this.raw|bit:this.raw&~bit;if(next!==this.raw){this.raw=next;this.changed=now;}}
    // Mirrors the firmware's 25 ms debounce and non-blocking game updates.
    tick(now){
      this.now=now;
      if(now<this.blinkEnd){const phase=now-this.blinkStart;const on=phase%210<90;this.eyes=[+on,+on];return;}
      if(this.blinkEnd>0){this.eyes=[0,0];this.blinkEnd=0;}
      let pressed=0;if(this.raw!==this.held&&now-this.changed>=25){pressed=this.raw&~this.held;this.held=this.raw;}
      if(this.tool){if(pressed&4)this.leaveTool();return;}
      if(pressed&4){this.selectMode((this.mode+1)%5,now);return;}
      if(this.mode===3){if(pressed&2){this.selectTest(this.test+1);this.usb(this.status());}else if(pressed&1)this.transmit();if(now>=this.nextTx)this.transmit();this.eyes=[0,0];}
      else if(this.mode===0)this.pet(pressed,now);
      else if(this.mode===1)this.reaction(pressed,now);
      else if(this.mode===2)this.memory(pressed,now);
      else this.menu(pressed,now);
    }
    pet(pressed,now){
      const held=this.held&3;
      if(held===3){if(pressed&3)this.events.push({kind:'meow'});this.petBlocked=3;this.petStart=[null,null];this.petFired=0;}
      else for(let i=0;i<2;i++){const bit=1<<i;if(!(held&bit)){this.petStart[i]=null;this.petFired&=~bit;this.petBlocked&=~bit;}else if(!(this.petBlocked&bit)){if(this.petStart[i]===null)this.petStart[i]=now;if(!(this.petFired&bit)&&now-this.petStart[i]>=1000){this.latches[i]=!this.latches[i];this.petFired|=bit;}}}
      this.eyes=this.latches.map((v,i)=>+(v||!!(held&(1<<i))));
    }
    reaction(pressed,now){
      if(this.game==='idle'&&(pressed&1)){this.eyes=[0,0];this.next=now+1500+Math.floor(this.random()*2500);this.game='waiting';this.usb('Wait for both eyes...\n');}
      if(this.game==='waiting'&&(pressed&2)){this.game='idle';this.usb('Too early! A to retry.\n');}
      if(this.game==='waiting'&&now>=this.next){this.eyes=[1,1];this.go=now;this.game='go';}
      else if(this.game==='go'&&(pressed&2)){const ms=Math.floor(now-this.go);this.best=Math.min(this.best,ms);this.usb(`Reaction ${ms} ms; best ${this.best} ms. A to retry.\n`);this.eyes=[0,0];this.game='idle';}
      else if(this.game==='go'&&now-this.go>10000){this.eyes=[0,0];this.game='idle';this.usb('Timed out. A to retry.\n');}
    }
    memory(pressed,now){
      if(this.game==='idle'&&(pressed&1)){this.sequence=[Math.floor(this.random()*2)];this.position=0;this.game='show';this.next=now+500;}
      if(this.game==='show'&&now>=this.next){this.eyes=[+(this.sequence[this.position]===0),+(this.sequence[this.position]===1)];this.next=now+450;this.game='gap';}
      else if(this.game==='gap'&&now>=this.next){this.eyes=[0,0];this.next=now+250;if(++this.position===this.sequence.length){this.position=0;this.game='input';this.usb(`Repeat ${this.sequence.length} flashes.\n`);}else this.game='show';}
      else if(this.game==='input'&&(pressed&3)){
        if((pressed&3)===3||((pressed&2)?1:0)!==this.sequence[this.position]){this.usb(`Wrong eye. Score ${this.sequence.length-1}. A to restart.\n`);this.game='idle';this.eyes=[0,0];}
        else{this.eyes=[+(!!(pressed&1)),+(!!(pressed&2))];this.next=now+200;this.game='feedback';}
      }else if(this.game==='feedback'&&now>=this.next){this.eyes=[0,0];if(++this.position===this.sequence.length){if(this.sequence.length===32){this.usb('Perfect! 32 rounds completed.\n');this.game='idle';}else{this.sequence.push(Math.floor(this.random()*2));this.position=0;this.game='show';this.next=now+700;}}else this.game='input';}
    }
    menu(pressed,now){
      if(this.menuScreen==='list'){
        if(pressed&1){this.menuIndex=(this.menuIndex+1)%9;this.usb(`Menu > ${menuItems[this.menuIndex]}\n`);}
        else if(pressed&2){
          if(this.menuIndex<4){this.selectMode(this.menuIndex,now);return;}
          if(this.menuIndex===4){this.enterBridge();this.usb('OK BRIDGE; Ctrl-] or MODE exits\n');return;}
          if(this.menuIndex===5){this.tool='flash';this.usb('Open the Flash extraction tab for this exercise. MODE exits.\n');return;}
          if(this.menuIndex===6){const w=this.rotated?64:128,h=this.rotated?128:64;this.menuScreen='pong';this.pongStart=now;this.pongTick=now;this.pong={py:Math.floor((h-14)/2),cy:Math.floor((h-14)/2),x:w/2,y:h/2,dx:-2,dy:1,ps:0,cs:0};this.usb('Pong started. Hold A/B to move, A+B to quit.\n');}
          if(this.menuIndex===7){this.rotated=!this.rotated;this.usb(`Menu: display ${this.rotated?'portrait':'landscape'}\n`);}
          if(this.menuIndex===8){this.menuScreen='image';this.usb('Menu: animated image. B for menu.\n');}
        }
      }else if(this.menuScreen==='pong'){
        if((this.held&3)===3){this.menuScreen='list';this.usb('Pong stopped.\n');}
        else{const left=Math.floor((now-this.pongStart)/500)%2===0;this.eyes=[+left,+!left];if(now-this.pongTick>=40){this.pongTick=now;this.updatePong();}return;}
      }else if(pressed&2)this.menuScreen='list';
      const phase=(now-this.menuStart)%2000,x=(phase<=1000?phase:2000-phase)/1000;const level=x*x*(3-2*x);this.eyes=[level,level];
    }
    updatePong(){
      const p=this.pong,w=this.rotated?64:128,h=this.rotated?128:64;
      p.py=Math.max(0,Math.min(h-14,p.py+((this.held&1)?2:0)-((this.held&2)?2:0)));
      if(this.random()<1/16)p.cy+=[-2,0,2][Math.floor(this.random()*3)];else if(p.cy+7<p.y+1-2)p.cy++;else if(p.cy+7>p.y+1+2)p.cy--;
      p.cy=Math.max(0,Math.min(h-14,p.cy));p.x+=p.dx;p.y+=p.dy;if(p.y<=0){p.y=0;p.dy=Math.abs(p.dy);}else if(p.y>=h-3){p.y=h-3;p.dy=-Math.abs(p.dy);}
      if(p.dx<0&&p.x<=3&&p.x+3>=1&&p.y+3>p.py&&p.y<p.py+14){p.dx=Math.abs(p.dx);p.x=3;}if(p.dx>0&&p.x+3>=w-3&&p.x<=w-3&&p.y+3>p.cy&&p.y<p.cy+14){p.dx=-Math.abs(p.dx);p.x=w-6;}
      if(p.x+3<0||p.x>=w){const missedLeft=p.x+3<0;if(missedLeft)p.cs++;else p.ps++;this.usb(`Pong ${p.ps} - ${p.cs}\n`);p.x=w/2;p.y=h/2;p.dx=missedLeft?2:-2;p.dy=1;if(p.ps>=5||p.cs>=5){this.menuScreen='result';this.eyes=[0,0];this.usb(`Pong: ${p.ps>=5?'you win':'CPU wins'} ${p.ps} - ${p.cs}. B for menu.\n`);}}
    }
    command(text){
      const command=text.trim();if(this.tool==='bridge'){if(command==='\x1d')this.leaveTool();else this.events.push({kind:'uart-command',text:text+'\r\n'});return;}
      if(this.tool==='flash'){if(/^(EXIT|RELEASE)$/i.test(command))this.leaveTool();else this.usb('Open the Flash extraction tab. MODE or EXIT leaves.\n');return;}
      this.usb(command+'\n');
      if(command==='help')this.usb('help, status, mode [pet|reaction|memory|uart|menu], next, repeat, reset, meow, say <text>, bridge\n'+this.controls());
      else if(command==='status')this.usb(this.status()+this.controls());
      else if(command==='mode')this.selectMode((this.mode+1)%5);
      else if(command.startsWith('mode ')){const n=['pet','reaction','memory','uart','menu'].indexOf(command.slice(5).toLowerCase());if(n>=0)this.selectMode(n);else this.usb('Usage: mode <pet|reaction|memory|uart|menu>\n');}
      else if(command==='next'&&this.mode===3){this.selectTest(this.test+1);this.usb(this.status());}
      else if(command==='repeat'&&this.mode===3)this.transmit();
      else if(command==='reset'){this.game='idle';this.eyes=[0,0];this.usb('Game state reset.\n'+this.controls());}
      else if(command==='bridge'){this.enterBridge();this.usb('OK BRIDGE; Ctrl-] or MODE exits\n');}
      else if(command==='reader'){this.tool='flash';this.usb('Open the Flash extraction tab for this exercise. MODE exits.\n');}
      else if(command==='meow'){this.events.push({kind:'meow'});this.usb('Meow!\n');}
      else if(command==='say'||command.startsWith('say ')){const phrase=command.slice(4)||'Hello. I am Grey Cat.';this.events.push({kind:'speech',text:phrase});this.usb('Speaking: '+phrase+'\n');}
      else if(command==='info')this.usb('RP2350 GreyCat; 2 LEDs; 3 buttons; external SPI NOR; OLED not found.\n');
      else if(command==='oled')this.usb('OLED: not found.\n');
      else if(command==='clocks')this.usb('This webpage models behaviour; no MCU clocks are running here.\n');
      else this.usb('Unknown command. Try help.\n');
      this.usb('> ');
    }
    drain(){const e=this.events;this.events=[];return e;}
  }
  const api={Badge,names,menuItems};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.GreyCatBadge=api;
})(typeof window!=='undefined'?window:globalThis);
