/* Browser wiring and USB/UART adapter around the testable badge state machine. */
(() => {
  'use strict';
  const ui=window.BadgeBench,E=window.GreyCatEngine,M=window.GreyCatBadge;
  const states=[new M.Badge(),new M.Badge()],settings=[{},{}],assigned=[false,false];
  const transmissions=[null,null];
  let last=performance.now(),time=0,audio;
  const standard=()=>({baud:115200,data:8,parity:'N',stop:1});settings[0]=standard();settings[1]=standard();
  const key=(i,p)=>i+':'+p;
  function net(i,p){const visited=new Set([key(i,p)]),pending=[key(i,p)];while(pending.length){const n=pending.pop();for(const w of ui.wires){const a=key(w.a.board,w.a.pin),b=key(w.b.board,w.b.pin);const next=a===n?b:b===n?a:null;if(next&&!visited.has(next)){visited.add(next);pending.push(next);}}}return visited;}
  const connected=(i,p,j,q)=>net(i,p).has(key(j,q));
  function badNet(n){
    const pins=[...n];return pins.some(p=>p.endsWith(':GND'))&&pins.some(p=>p.endsWith(':3V3'));
  }
  function canTransmit(from,to){
    if(!assigned[from]||!assigned[to]||from===to)return false;
    if(!connected(from,'GND',to,'GND')||!connected(from,'GP4',to,'GP5'))return false;
    const signalNet=net(from,'GP4');
    // Digital model: reject a power short or a second driver on TX.
    return !badNet(net(from,'GND'))&&!badNet(signalNet)&&![...signalNet].some(p=>p.endsWith(':GND')||p.endsWith(':3V3')||p===key(to,'GP4'));
  }
  function meow(){
    try{audio??=new(window.AudioContext||window.webkitAudioContext)();audio.resume();const start=audio.currentTime;
      const osc=audio.createOscillator(),gain=audio.createGain(),filter=audio.createBiquadFilter();osc.type='sawtooth';osc.frequency.setValueAtTime(520,start);osc.frequency.exponentialRampToValueAtTime(950,start+.12);osc.frequency.exponentialRampToValueAtTime(310,start+.5);filter.type='lowpass';filter.frequency.value=1700;gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(.07,start+.03);gain.gain.exponentialRampToValueAtTime(.001,start+.55);osc.connect(filter).connect(gain).connect(audio.destination);osc.start(start);osc.stop(start+.56);
    }catch{}
  }
  function transmit(from,profile){
    const signal=E.waveform(profile);
    transmissions[from]={signal,at:time*1000};
    window.BadgeScope?.transmission(from,signal,time*1000);
    for(let to=0;to<2;to++)if(canTransmit(from,to)){
      const receiver=states[to],rx=receiver.tool==='bridge'?settings[to]:(receiver.mode===3?E.PROFILES[receiver.test]:standard());
      const decoded=E.decode(signal,rx);
      if(receiver.tool==='bridge'){
        // Bytes are forwarded, not reprinted as a message with extra newlines.
        const text=decoded.bytes.map(b=>b===10?'\n':b===13?'':b>=32&&b<=126?String.fromCharCode(b):b===9?'\t':'�').join('');ui.emit(to,text);
        if(ui.port===to&&decoded.text===profile.message){const test=E.PROFILES.findIndex(p=>p.message===profile.message);if(test>=0)window.GreyCatLab.recordUART(test);}
        window.BadgeSimulation.lastReception={from,to,text,framing:decoded.framing,parity:decoded.parity};
      }else if(!receiver.tool){
        const commands=(decoded.text||'').split(/[\r\n]+/).filter(Boolean);
        if(/[\r\n]/.test(decoded.text))for(const command of commands){
          // UART replies travel back over the reverse wire, not Target USB.
          const before=receiver.events.length;receiver.command(command);
          const replies=receiver.events.splice(before).filter(e=>e.kind==='usb').map(e=>e.text).join('');
          if(replies&&canTransmit(to,from)&&states[from].tool==='bridge')transmit(to,{...rx,message:replies});
        }
      }
    }
  }
  function flush(){
    for(let i=0;i<2;i++)for(const event of states[i].drain()){
      if(event.kind==='usb')ui.emit(i,event.text);
      else if(event.kind==='uart')transmit(i,E.PROFILES[event.test]);
      else if(event.kind==='uart-command')transmit(i,{...settings[i],message:event.text});
      else if(event.kind==='meow')meow();
      else if(event.kind==='speech'&&'speechSynthesis'in window){speechSynthesis.cancel();const speech=new SpeechSynthesisUtterance(event.text);speech.lang='en-SG';speechSynthesis.speak(speech);}
    }
  }
  function update(){
    states.forEach((b,i)=>{
      ui.eyes(i,...(assigned[i]?b.eyes:[0,0]));
      if(!assigned[i])ui.status(i,'Choose Target or Reader');
      else if(b.tool==='bridge')ui.status(i,'Reader · USB ↔ UART bridge');
      else if(b.tool==='flash')ui.status(i,'Flash reader · see Flash tab');
      else ui.status(i,M.names[b.mode]+(b.mode===3?` · test ${b.test+1}/3`:b.mode===4?` · ${M.menuItems[b.menuIndex]}`:''));
      const role=b.tool==='bridge'?'reader':'target';if(assigned[i]&&ui.boards[i].role!==role){ui.boards[i].role=role;document.getElementById('board-role-'+i).value=role;}
    });
  }
  const runtime={
    assign(i,role){assigned[i]=!!role;states[i].reset(time);transmissions[i]=null;states[i].role=role;settings[i]=standard();if(role==='reader')states[i].enterBridge();flush();update();window.BadgeScope?.changed();},
    reset(i){if(!assigned[i])return;const bridge=states[i].tool==='bridge';states[i].reset(time);transmissions[i]=null;if(bridge)states[i].enterBridge();else if(ui.port===i)states[i].open();flush();update();window.BadgeScope?.changed();},
    button(i,name,down){if(!assigned[i])return;states[i].setButton(name,down,time);},
    open(i){if(states[i].tool==='bridge')settings[i]={...ui.settings()};states[i].open();flush();update();},
    settingsChanged(){if(ui.port===null){ui.log('Open a port first.\n');return;}if(states[ui.port].tool==='bridge')settings[ui.port]={...ui.settings()};},
    command(i,text){if(!assigned[i])return;states[i].command(text);if(states[i].tool==='bridge'&&ui.port===i)settings[i]={...ui.settings()};flush();update();},
    wiringChanged(){
      if(ui.wires.some(w=>badNet(net(w.a.board,w.a.pin))))document.getElementById('wire-status').textContent='3.3V is connected to GND. Remove that wire.';
      window.BadgeScope?.changed();
    }
  };
  document.getElementById('badge-console').addEventListener('keydown',e=>{if(e.ctrlKey&&e.key===']'&&ui.port!==null){e.preventDefault();states[ui.port].leaveTool();flush();update();}});
  window.BadgeRuntime=runtime;
  // Read-only diagnostics used by browser regression tests; no participation grading depends on it.
  window.BadgeSimulation={states,settings,canTransmit,lastReception:null,get time(){return time;},scopeContext:()=>({wires:ui.wires,boards:states.map((b,i)=>({powered:assigned[i],eyes:b.eyes,raw:b.raw,tx:transmissions[i]}))})};
  function tick(now){time+=Math.min(100,now-last);last=now;states.forEach((b,i)=>{if(assigned[i])b.tick(time);});flush();update();window.BadgeScope?.sample(time*1000);requestAnimationFrame(tick);}
  update();requestAnimationFrame(tick);
})();
