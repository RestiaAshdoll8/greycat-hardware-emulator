/* Fixed flash-extraction bench. Wiring, chip transactions and scope probes share
 * the same model; the dump viewer only shows bytes obtained by a successful read. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id), F = window.GreyCatFlash;
  const lab = new F.FlashLab(), NS = 'http://www.w3.org/2000/svg';
  let selected = null, scope, validID = false, busy = false, dump = null, view = 0, searchPosition = -1, searchText = '', lastScopeShape = '';
  const cards = [], contacts = [];
  const hex = (n, width = 8) => n.toString(16).toUpperCase().padStart(width, '0');
  const pinLabel = (board, pin) => board === 1 ? `Reader · ${pin}` : `Target · ${F.PINS.find(p => p.pin === pin)?.number} ${F.PINS.find(p => p.pin === pin)?.label || pin}`;
  const log = text => { const el = $('flash-console'); el.textContent = (el.textContent + text + '\n').slice(-9000); el.scrollTop = el.scrollHeight; };
  function svg(tag, attrs, parent, text) { const node = document.createElementNS(NS, tag); for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,v); if (text !== undefined) node.textContent = text; parent.append(node); return node; }
  function status(text) { $('flash-result').textContent = text; }
  function buttons() {
    $('flash-id').disabled = busy || !lab.resetHeld;
    $('flash-read').disabled = busy || !validID || !lab.resetHeld;
    $('flash-save').disabled = busy || !dump;
    $('flash-compare').disabled = busy || !dump || !lab.resetHeld;
  }
  function createBadge(title) {
    const card = document.createElement('div'); card.className = 'flash-card';
    const heading = document.createElement('h2'); heading.textContent = title; card.append(heading);
    const board = svg('svg', {class:'badge',viewBox:'0 80 420 410',role:'group','aria-label':title+' badge'}, card);
    const original = $('badge-svg');
    [...original.querySelectorAll(':scope > path')].slice(0,4).forEach(n => board.append(n.cloneNode(true)));
    [...original.querySelectorAll(':scope > rect')].slice(0,2).forEach(n => board.append(n.cloneNode(true)));
    $('flash-boards').append(card); cards.push({card,svg:board}); return board;
  }
  function contact(node, info) {
    node.classList.add('flash-contact'); node.id = info.id;
    node.setAttribute('data-board',info.board); node.setAttribute('data-pin',info.pin);
    node.setAttribute('role','button'); node.setAttribute('tabindex','0');
    node.setAttribute('aria-label',pinLabel(info.board,info.pin));
    node.onclick = () => clickPin(info);
    node.onkeydown = event => { if (event.key==='Enter'||event.key===' ') {event.preventDefault();clickPin(info);} };
    const title = document.createElementNS(NS,'title'); title.textContent = pinLabel(info.board,info.pin);node.append(title);
    contacts.push(info);
  }
  const target = createBadge('Target · U6 flash');
  svg('rect',{x:160,y:218,width:100,height:126,rx:5,fill:'#0b1118',stroke:'#8995a4','stroke-width':2},target);
  svg('circle',{cx:171,cy:231,r:4,fill:'#b6c2d0'},target);
  svg('text',{x:210,y:270,'text-anchor':'middle',class:'badge-label',style:'font-size:13px'},target,'Winbond');
  svg('text',{x:210,y:288,'text-anchor':'middle',class:'badge-label',style:'font-size:11px'},target,'W25Q128JV');
  svg('text',{x:210,y:308,'text-anchor':'middle',class:'badge-label',style:'font-size:11px'},target,'16 MiB');
  F.PINS.forEach(pin => {
    const left = pin.number <= 4, row = left ? pin.number-1 : 8-pin.number, x = left ? 145 : 275, y = 239+28*row;
    svg('line',{x1:left?151:260,x2:left?160:269,y1:y,y2:y,stroke:'#adb8c6','stroke-width':5},target);
    const pad = svg('rect',{x:x-7,y:y-7,width:14,height:14,rx:2},target);
    contact(pad,{board:0,pin:pin.pin,id:'flash-target-'+pin.number});
    svg('text',{x:left?132:288,y:y+4,'text-anchor':left?'end':'start',class:'badge-label',style:'font-size:14px'},target,`${pin.number} ${pin.label}`);
  });
  svg('text',{x:210,y:395,'text-anchor':'middle',class:'badge-label',style:'font-size:12px'},target,'USB-powered');
  const resetLabel = document.createElement('p');resetLabel.id='flash-target-state';resetLabel.className='small';resetLabel.textContent='MCU held in RESET';cards[0].card.append(resetLabel);
  const reader = createBadge('Reader · GPIO headers');
  svg('text',{x:210,y:265,'text-anchor':'middle',class:'badge-label',style:'font-size:15px'},reader,'SPI1 reader');
  svg('text',{x:210,y:286,'text-anchor':'middle',class:'badge-label',style:'font-size:11px'},reader,'USB-powered');
  window.BadgeBench.boards[1].svg.querySelectorAll('.gpio-header').forEach((header,h) => {
    const clone = header.cloneNode(true); reader.append(clone);
    clone.querySelectorAll('.contact').forEach((pad,index) => {
      const pin=pad.getAttribute('data-pin');pad.classList.remove('contact','wired','chosen');pad.querySelectorAll('title').forEach(n=>n.remove());
      contact(pad,{board:1,pin,id:`flash-reader-${h}-${index}`});
    });
  });
  const zoom = document.createElement('button');zoom.textContent='Zoom headers';zoom.className='flash-zoom';zoom.setAttribute('aria-pressed','false');
  zoom.onclick=()=>{const on=zoom.getAttribute('aria-pressed')!=='true';zoom.setAttribute('aria-pressed',String(on));zoom.textContent=on?'Whole badge':'Zoom headers';reader.setAttribute('viewBox',on?'85 355 250 110':'0 80 420 410');drawWires();};cards[1].card.append(zoom);

  function drawWires() {
    const layer=$('flash-wire-layer'),box=$('flash-badge-bench').getBoundingClientRect();layer.replaceChildren();if(!box.width)return;
    layer.setAttribute('viewBox',`0 0 ${box.width} ${box.height}`);
    lab.wires.forEach((wire,index)=>{const a=$(wire.a.id).getBoundingClientRect(),b=$(wire.b.id).getBoundingClientRect();
      const x=a.x+a.width/2-box.x,y=a.y+a.height/2-box.y,u=b.x+b.width/2-box.x,v=b.y+b.height/2-box.y;
      svg('path',{d:`M${x} ${y} C${x} ${Math.max(y,v)+40+index*5},${u} ${Math.max(y,v)+40+index*5},${u} ${v}`,fill:'none',stroke:wire.a.pin==='GND'&&wire.b.pin==='GND'?'#a7b3c2':['#ffc16b','#75d2e3','#b396e3','#90c998'][index%4],'stroke-width':3},layer);
    });
  }
  function wireUpdate(changed=true) {
    for(const info of contacts){const node=$(info.id);node.classList.toggle('chosen',selected?.id===info.id);node.classList.toggle('wired',lab.wires.some(w=>w.a.id===info.id||w.b.id===info.id));}
    $('flash-wire-list').replaceChildren();lab.wires.forEach((w,i)=>{const button=document.createElement('button');button.textContent=`${w.a.pin} ↔ ${w.b.pin} ×`;button.setAttribute('aria-label','Remove flash wire '+(i+1));button.onclick=()=>{lab.wires.splice(i,1);selected=null;wireUpdate();};$('flash-wire-list').append(button);});
    $('flash-wire-status').textContent=selected?`${pinLabel(selected.board,selected.pin)} selected. Click a pin on the other badge.`:`${lab.wires.length} wire${lab.wires.length===1?'':'s'} connected.`;
    if(changed){validID=false;status('Wiring changed. Check the chip ID before reading.');scope?.changed();}
    drawWires();buttons();
  }
  function connect(a,b) {
    if(a.board===b.board)return;
    if(a.pin==='NC'||b.pin==='NC'){selected=null;wireUpdate(false);status('NC is not connected. Choose another pin.');return;}
    if((a.board===0&&a.pin==='VCC')||(b.board===0&&b.pin==='VCC')){selected=null;wireUpdate(false);status('Both badges already have USB power. Leave Target VCC unwired.');return;}
    if(!lab.wires.some(w=>w.a.id===a.id&&w.b.id===b.id||w.a.id===b.id&&w.b.id===a.id))lab.wires.push({a,b});
    selected=null;wireUpdate();
  }
  function clickPin(info) {
    if(scope?.takePin(info))return;
    if(!selected){selected=info;wireUpdate(false);return;}
    if(selected.board===info.board){selected=selected.id===info.id?null:info;wireUpdate(false);return;}
    connect(selected,info);
  }
  const wiringHelp=$('panel-flash').querySelector('.flash-help');
  const wireForm=document.createElement('form');wireForm.id='flash-connect-form';wireForm.className='flash-connect-form';
  wireForm.innerHTML='<label>Target pin<select id="flash-connect-target"></select></label><label>Reader pin<select id="flash-connect-reader"></select></label><button>Connect</button>';
  for(const [id,board]of [['flash-connect-target',0],['flash-connect-reader',1]]){
    const seen=new Set();for(const info of contacts.filter(p=>p.board===board)){if(seen.has(info.pin)||info.pin==='NC')continue;seen.add(info.pin);const o=document.createElement('option');o.value=info.id;o.textContent=pinLabel(board,info.pin);wireForm.querySelector('#'+id).append(o);}
  }
  wireForm.onsubmit=event=>{event.preventDefault();connect(contacts.find(p=>p.id===$('flash-connect-target').value),contacts.find(p=>p.id===$('flash-connect-reader').value));};wiringHelp.append(wireForm);
  $('flash-clear-wires').onclick=()=>{lab.wires.length=0;selected=null;lab.release();wireUpdate();};
  $('flash-hold-reset').onchange=event=>{lab.release();lab.resetHeld=event.target.checked;validID=false;resetLabel.textContent=lab.resetHeld?'MCU held in RESET':'MCU running';log(lab.resetHeld?'Target RESET held.':'OK RELEASED; Target MCU running.');status(lab.resetHeld?'Check the chip ID before reading.':'Hold Target RESET to read its flash.');scope.changed();buttons();};

  // Reuse the main scope controls with independent probes and capture history.
  const scopeElement=$('bench-scope').cloneNode(true);
  scopeElement.querySelector('#bench-scope-svg').replaceChildren();
  [scopeElement,...scopeElement.querySelectorAll('[id]')].forEach(n=>{if(n.id)n.id='flash-'+n.id;});
  scopeElement.querySelectorAll('label[for]').forEach(n=>n.htmlFor='flash-'+n.htmlFor);
  scopeElement.setAttribute('aria-label','Flash extraction oscilloscope');$('flash-scope-mount').append(scopeElement);
  const simulation={scopeContext:()=>lab.context(),get time(){return performance.now();}};
  scope=window.createBadgeScope({prefix:'flash-',bench:{boards:cards,cancelPin(){selected=null;wireUpdate(false);}},simulation,readPin:F.readPin,trace:F.trace,
    pinOptions:(board,ground)=>ground?['GND']:board===0?F.PINS.map(p=>p.pin):[...Array.from({length:16},(_,i)=>'GP'+(i+2)),'GND','3V3'],
    label:p=>pinLabel(p.board,p.pin),contactSelector:'.flash-contact',filename:'greycat-flash-spi.vcd'});
  $('flash-bench-timebase').value='50';$('flash-bench-timebase').dispatchEvent(new Event('change'));
  function recordCapture(){const c=lab.capture;if(!c)return;const times=[c.at-.001,c.at,c.at+c.duration];for(const edges of Object.values(c.channels))for(const edge of edges)times.push(c.at+edge.time);scope.recordEdges(times,c.at,c.duration);const shape=c.command+':'+c.duration;if(scope.getState().mode!=='stopped'&&shape!==lastScopeShape){$('flash-bench-scope-fit').click();lastScopeShape=shape;}}
  function checkID(autoArm=true){
    if(autoArm&&!lab.armed){lab.arm();log('OK ARMED');}
    const id=lab.id(performance.now()*1000),code=Array.from(id,b=>hex(b,2)).join('');recordCapture();log('ID '+code);validID=code==='EF4018';
    status(validID?'EF4018 · Winbond W25Q128JV · 16 MiB. Ready to read.':'ID '+code+'. Check the SPI wires and common GND.');buttons();return validID;
  }
  const catchError=error=>{log('ERR '+error.message);status(error.message);buttons();};
  $('flash-id').onclick=()=>{try{checkID();}catch(error){catchError(error);}};
  $('flash-size').onchange=()=>{$('flash-custom-wrap').hidden=$('flash-size').value!=='custom';};
  function range(){return {offset:F.number($('flash-offset').value),length:F.number($('flash-size').value==='custom'?$('flash-custom').value:$('flash-size').value)};}
  async function readFlash(compare=false,explicit=null){
    if(busy)return;const previous=dump;busy=true;buttons();status(compare?'Reading the same range again...':'Reading flash...');
    try{
      await new Promise(requestAnimationFrame);
      if(!lab.armed){lab.arm();log('OK ARMED');}
      const r=explicit||(compare&&previous?{offset:previous.offset,length:previous.length}:range());
      const result=lab.read(r.offset,r.length,performance.now()*1000);recordCapture();validID=true;
      log(`BEGIN ${hex(r.offset)} ${r.length}`);log(`END ${hex(result.crc)} · CRC32`);
      if(compare&&previous){let different=-1;for(let i=0;i<result.data.length;i++)if(result.data[i]!==previous.data[i]){different=i;break;}
        status(different<0?`Both reads match · ${result.length.toLocaleString()} bytes. Check the ID and contents too.`:`Reads differ at 0x${hex(result.offset+different,6)}. Check the setup before trusting this dump.`);
      }else status(`Read ${result.length.toLocaleString()} bytes. Save the dump or inspect it below.`);
      let digest='';if(window.crypto?.subtle){const hash=await crypto.subtle.digest('SHA-256',result.data);digest=Array.from(new Uint8Array(hash),b=>hex(b,2)).join('').toLowerCase();}
      dump={...result,sha256:digest};view=0;searchPosition=-1;searchText='';$('flash-search-status').textContent='';renderDump();
    }catch(error){recordCapture();catchError(error);}finally{busy=false;buttons();}
  }
  $('flash-read').onclick=()=>readFlash();$('flash-compare').onclick=()=>readFlash(true);
  $('flash-save').onclick=()=>{if(!dump)return;const url=URL.createObjectURL(new Blob([dump.data],{type:'application/octet-stream'})),a=document.createElement('a');a.href=url;a.download=`greycat-flash-${hex(dump.offset,6)}-${hex(dump.length,6)}.bin`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  function renderDump(){
    if(!dump)return;view=Math.max(0,Math.min(Math.floor(view/256)*256,Math.floor((dump.length-1)/256)*256));
    const lines=['Offset    Hex bytes                                         ASCII'];
    for(let row=view;row<Math.min(view+256,dump.length);row+=16){const bytes=dump.data.slice(row,Math.min(row+16,dump.length));lines.push(`${hex(dump.offset+row)}  ${Array.from(bytes,b=>hex(b,2)).join(' ').padEnd(47)}  |${Array.from(bytes,b=>b>=32&&b<=126?String.fromCharCode(b):'.').join('')}|`);}
    $('flash-hex').textContent=lines.join('\n');$('flash-view-offset').value='0x'+hex(dump.offset+view,6);$('flash-dump-summary').textContent=`· ${dump.length.toLocaleString()} bytes`; 
    $('flash-hash').textContent=`CRC32 ${hex(dump.crc)}${dump.sha256?' · SHA-256 '+dump.sha256:''}`;
  }
  $('flash-view-go').onclick=()=>{if(!dump)return;try{const address=F.number($('flash-view-offset').value);if(address<dump.offset||address>=dump.offset+dump.length)throw Error('That offset is outside this dump.');view=address-dump.offset;renderDump();}catch(error){$('flash-search-status').textContent=error.message;}};
  $('flash-view-prev').onclick=()=>{view-=256;renderDump();};$('flash-view-next').onclick=()=>{view+=256;renderDump();};
  $('flash-find').onclick=()=>{
    if(!dump){$('flash-search-status').textContent='Read the flash first.';return;}
    const text=$('flash-search').value,needle=new TextEncoder().encode(text);if(!needle.length)return;
    if(text!==searchText){searchText=text;searchPosition=-1;}
    function find(start,end){let at=start;while((at=dump.data.indexOf(needle[0],at))>=0&&at<end){let match=at+needle.length<=dump.length;for(let i=1;match&&i<needle.length;i++)if(dump.data[at+i]!==needle[i])match=false;if(match)return at;at++;}return -1;}
    let found=find(searchPosition+1,dump.length);if(found<0&&searchPosition>=0)found=find(0,searchPosition+1);
    if(found<0){$('flash-search-status').textContent='Text not found in the bytes you read.';return;}
    searchPosition=found;view=found;renderDump();$('flash-search-status').textContent=`Found at flash offset 0x${hex(dump.offset+found,6)}.`;
  };
  $('flash-command-form').onsubmit=event=>{event.preventDefault();const command=$('flash-command').value.trim();$('flash-command').value='';if(busy)return;log('> '+command);
    try{const parts=command.split(/\s+/);if(command==='HELP')log('ARM | ID | READ <offset> <bytes> | RELEASE | STATUS\nNumbers may be decimal or 0x hexadecimal. No write or erase commands.');
      else if(command==='STATUS')log(`READER SPI1 100000 MODE0 CS17 CLK14 MOSI15 MISO12 ARMED=${+lab.armed}`);
      else if(command==='ARM'){lab.arm();log('OK ARMED');}
      else if(command==='RELEASE'){lab.release();validID=false;scope.changed();log('OK RELEASED');}
      else if(command==='ID')checkID(false);
      else if(parts[0]==='READ'&&parts.length===3)readFlash(false,{offset:F.number(parts[1]),length:F.number(parts[2])});
      else log('ERR unknown command; HELP');buttons();
    }catch(error){catchError(error);}
  };
  new ResizeObserver(drawWires).observe($('flash-badge-bench'));document.querySelectorAll('[role=tab]').forEach(tab=>tab.addEventListener('click',()=>requestAnimationFrame(drawWires)));
  function tick(time){scope.sample(time*1000);requestAnimationFrame(tick);}requestAnimationFrame(tick);
  window.GreyCatFlashLab={lab,scope,get dump(){return dump;}};
  wireUpdate(false);buttons();
})();
