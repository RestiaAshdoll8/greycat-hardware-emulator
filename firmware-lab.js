/* Two physical badge views and a USB-terminal front end. The runtime lives in badge-runtime.js. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const layouts=[[[9,8,7,6,'GND','3V3'],[5,4,3,2,'GND','NC']],[[13,12,11,10,'GND','NC'],[17,16,15,14,'GND','3V3']]];
  const NS='http://www.w3.org/2000/svg', wires=[];let chosen=null,port=null;
  const boards=[];
  function el(tag,attrs,parent){const n=document.createElementNS(NS,tag);for(const [k,v]of Object.entries(attrs))n.setAttribute(k,v);parent.append(n);return n;}
  function log(text){const out=$('badge-console');out.textContent=(out.textContent+text).slice(-18000);out.scrollTop=out.scrollHeight;}
  function drawWires(){
    const layer=$('wire-layer'),rect=$('badge-bench').getBoundingClientRect();layer.replaceChildren();layer.setAttribute('viewBox',`0 0 ${rect.width} ${rect.height}`);
    for(const [i,w]of wires.entries()){
      const a=$(w.a.id).getBoundingClientRect(),b=$(w.b.id).getBoundingClientRect();let x=a.x+a.width/2-rect.x,y=a.y+a.height/2-rect.y,u=b.x+b.width/2-rect.x,v=b.y+b.height/2-rect.y;
      el('path',{d:`M${x} ${y} C${x} ${Math.max(y,v)+45+i*8},${u} ${Math.max(y,v)+45+i*8},${u} ${v}`,stroke:w.a.pin==='GND'&&w.b.pin==='GND'?'#9ca9b6':['#ffc16b','#75d2e3','#b396e3','#90c998'][i%4]},layer);
    }
  }
  function wireUpdate(){
    document.querySelectorAll('.contact').forEach(p=>p.classList.toggle('wired',wires.some(w=>w.a.id===p.id||w.b.id===p.id)));
    $('wire-list').replaceChildren();wires.forEach((w,i)=>{const b=document.createElement('button');b.textContent=`${w.a.board+1}: ${w.a.pin} ↔ ${w.b.board+1}: ${w.b.pin} ×`;b.ariaLabel='Remove wire '+(i+1);b.onclick=()=>{wires.splice(i,1);wireUpdate();};$('wire-list').append(b);});
    $('wire-status').textContent=chosen?`Badge ${chosen.board+1}: ${chosen.pin} selected. Click a pin on the other badge.`:wires.length?`${wires.length} wire${wires.length===1?'':'s'} connected. Click a wire label to remove it.`:'No wires connected.';
    document.querySelectorAll('.contact').forEach(p=>p.classList.toggle('chosen',p.id===chosen?.id));drawWires();window.BadgeRuntime?.wiringChanged();
  }
  function pinClick(contact){
    if(window.BadgeScope?.takePin(contact))return;
    if(contact.pin==='NC'){$('wire-status').textContent='NC means not connected. Pick another pin.';return;}
    if(!chosen){chosen=contact;wireUpdate();return;}
    if(chosen.board===contact.board){chosen=chosen.id===contact.id?null:contact;wireUpdate();return;}
    if(!wires.some(w=>w.a.id===chosen.id&&w.b.id===contact.id||w.b.id===chosen.id&&w.a.id===contact.id))wires.push({a:chosen,b:contact});chosen=null;wireUpdate();
  }
  const template=$('badge-svg');
  for(let i=0;i<2;i++){
    const card=document.createElement('div');card.className='lab-board';card.innerHTML=`<h2>Badge ${i+1}</h2><label class="screen-reader" for="board-role-${i}">Badge ${i+1} role</label><select id="board-role-${i}"><option value="">Assign a role</option><option value="target">Target</option><option value="reader">Reader</option></select>`;
    const svg=template.cloneNode(true);svg.removeAttribute('id');svg.setAttribute('viewBox','0 80 420 410');svg.setAttribute('aria-label',`Badge ${i+1}, button side`);svg.querySelectorAll('[id]').forEach(n=>{n.id=`board-${i}-${n.id}`;n.classList.remove('selected');n.removeAttribute('role');n.removeAttribute('tabindex');n.removeAttribute('aria-label');});svg.querySelectorAll('.gpio-header').forEach(n=>n.remove());
    svg.querySelectorAll('text').forEach(n=>{if(/GreyCat|NUS Greyhats/.test(n.textContent))n.remove();});
    for(const [name,x,y]of [['MODE',210,311],['A',182,344],['B',238,344]]){
      const g=el('g',{class:'badge-control'},svg),c=el('circle',{cx:x,cy:y,r:13,class:'badge-button',role:'button',tabindex:0,'aria-label':`Badge ${i+1} ${name}`},g);
      el('text',{x,y:y+4,'text-anchor':'middle',fill:'#eef2f7','font-family':'Arial','font-size':name==='MODE'?7:11,'pointer-events':'none'},g).textContent=name;
      const press=value=>{c.classList.toggle('held',value);window.BadgeRuntime?.button(i,name,value);};c.onpointerdown=e=>{e.preventDefault();c.setPointerCapture(e.pointerId);press(true);};c.onpointerup=c.onpointercancel=()=>press(false);c.onlostpointercapture=()=>press(false);c.onkeydown=e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();if(!e.repeat)press(true);}};c.onkeyup=e=>{if([' ','Enter'].includes(e.key))press(false);};c.onblur=()=>press(false);
    }
    layouts.forEach((cols,h)=>{const x=125+h*120;const g=el('g',{class:'gpio-header'},svg);el('rect',{x,y:365,width:52,height:89,rx:3,fill:'#111720',stroke:'#697889'},g);
      for(let col=0;col<2;col++)for(let row=0;row<6;row++){
        const cx=x+14+24*col,y=375+14*row,n=cols[col][row],pin=typeof n==='number'?'GP'+n:n,id=`contact-${i}-${h}-${col}-${row}`;
        const contact=el('rect',{id,x:cx-5,y:y-5,width:10,height:10,rx:1,class:'contact',role:'button',tabindex:0,'aria-label':`Badge ${i+1} ${pin}`, 'data-pin':pin,'data-board':i},g);const info={board:i,pin,id};contact.onclick=()=>pinClick(info);contact.onkeydown=e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();pinClick(info);}};
        el('title',{},contact).textContent=`Badge ${i+1}: ${pin}`;
        el('text',{x:cx+(col===0?-10:10),y:y+3,'text-anchor':col===0?'end':'start',class:'badge-label',style:'font-size:10px','pointer-events':'none'},g).textContent=pin;
      }
    });
    card.append(svg);const app=document.createElement('span');app.id=`board-app-${i}`;app.className='board-app';app.textContent='Choose Target or Reader';card.append(app);
    const actions=document.createElement('div');actions.className='board-actions';const reboot=document.createElement('button');reboot.textContent='Reset';reboot.onclick=()=>window.BadgeRuntime?.reset(i);actions.append(reboot);const zoom=document.createElement('button');zoom.textContent='Zoom pins';zoom.setAttribute('aria-pressed','false');zoom.onclick=()=>{const on=zoom.getAttribute('aria-pressed')!=='true';zoom.setAttribute('aria-pressed',String(on));zoom.textContent=on?'Whole badge':'Zoom pins';svg.setAttribute('viewBox',on?'85 355 250 110':'0 80 420 410');drawWires();};actions.append(zoom);card.append(actions);$('lab-boards').append(card);boards.push({card,svg,role:''});
    $(`board-role-${i}`).onchange=e=>{const role=e.target.value;boards[i].role=role;window.BadgeRuntime?.assign(i,role);if(port!==null)closePort();};
  }
  function closePort(){port=null;$('console-connect').textContent='Open port';$('console-state').textContent='Port closed';}
  $('console-connect').onclick=()=>{if(port!==null){closePort();return;}const v=$('console-board').value;if(v===''){log('Choose the badge connected by USB first.\n');return;}const i=Number(v);if(!boards[i].role){log('Assign this badge a role first.\n');return;}port=i;$('console-connect').textContent='Close port';$('console-state').textContent=`USB → Badge ${i+1} (${boards[i].role})`;window.BadgeRuntime?.open(i);};
  $('console-board').onchange=closePort;$('console-clear').onclick=()=>$('badge-console').textContent='';$('console-apply').onclick=()=>{window.BadgeRuntime?.settingsChanged();};
  $('console-form').onsubmit=e=>{e.preventDefault();if(port===null){log('Open a port first.\n');return;}window.BadgeRuntime?.command(port,$('console-command').value);$('console-command').value='';};
  $('undo-wire').onclick=()=>{chosen=null;wires.pop();wireUpdate();};$('reset-badges').onclick=()=>{boards.forEach((_,i)=>window.BadgeRuntime?.reset(i));};
  new ResizeObserver(drawWires).observe($('badge-bench'));document.querySelectorAll('[role=tab]').forEach(n=>n.addEventListener('click',()=>requestAnimationFrame(drawWires)));
  window.BadgeBench={boards,wires,cancelPin(){chosen=null;wireUpdate();},get port(){return port;},log,emit(i,text){if(port===i)log(text);},settings:()=>({baud:Number($('console-baud').value),data:Number($('console-data').value),parity:$('console-parity').value,stop:Number($('console-stop').value)}),eyes(i,left,right){for(const [name,on]of [['left',left],['right',right]]){const e=$(`board-${i}-eye-${name}`);e.classList.toggle('on',!!on);e.style.fill=on?'#ff334c':'#41262f';e.style.filter=on?'drop-shadow(0 0 '+(6*Number(on))+'px #ff334c)':'none';e.style.opacity=on?String(.25+.75*Number(on)):'1';}},status(i,text){$(`board-app-${i}`).textContent=text;}};
  wireUpdate();
})();
