/* End-to-end participant flow. Set LAB_URL to run these checks against Pages. */
const {chromium}=require(process.env.RUNTIME_NODE_MODULES?process.env.RUNTIME_NODE_MODULES+'/playwright':'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'}),page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));let checks=0;
 const check=(v,message)=>{assert.ok(v,message);checks++;};
 const text=()=>page.locator('#badge-console').textContent();
 const waitText=async s=>{await page.waitForFunction(s=>document.getElementById('badge-console').textContent.includes(s),s,{timeout:4500});checks++;};
 async function press(i,name,ms=90){const c=page.getByRole('button',{name:`Badge ${i+1} ${name}`,exact:true}),box=await c.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.waitForTimeout(ms);await page.mouse.up();await page.waitForTimeout(70);}
 async function rx(baud,data,parity,stop){for(const [id,value]of Object.entries({baud,data,parity,stop}))await page.locator('#console-'+id).selectOption(String(value));await page.locator('#console-apply').click();await page.locator('#console-clear').click();}
 async function command(s){await page.locator('#console-command').fill(s);await page.locator('#console-form button').click();}
 try{
  await page.goto(process.env.LAB_URL||'http://127.0.0.1:49688/');check(await page.locator('#panel-badges').isVisible(),'badges are the landing tab');check(await page.locator('.contact').count()===48,'two 2x6 connectors per badge');
  await page.locator('#console-connect').click();await waitText('Choose the badge');
  await page.locator('#board-role-0').selectOption('target');await page.locator('#board-role-1').selectOption('reader');await page.locator('#console-board').selectOption('1');await page.locator('#console-connect').click();await rx(9600,8,'N',1);
  await page.locator('#contact-0-0-1-1').click();await page.locator('#contact-1-0-1-0').click();await press(0,'A');await page.waitForTimeout(150);check(await text()==='','TX/RX alone does not work without common ground');
  await page.locator('#contact-0-0-0-4').click();await page.locator('#contact-1-0-0-4').click();await press(0,'A');await waitText('A');check(await text()==='A','bridge forwards a raw A, without an invented newline');
  await rx(115200,8,'N',1);await press(0,'A');check((await text())!=='A','wrong baud does not recover A');
  await rx(38400,7,'E',1);await press(0,'B');await page.waitForTimeout(550);await waitText('MEOW');check((await text()).includes('MEOW\n'),'7E1 message keeps its line ending');
  await rx(115200,8,'O',2);await press(0,'B');await page.waitForTimeout(550);await waitText('Now_I_Know_My_UART');check(await page.evaluate(()=>BadgeSimulation.states[0].test)===2,'receiver settings do not change target test');
  await page.locator('#wire-list button').first().click();await page.locator('#console-clear').click();await press(0,'A');check(await text()==='','removing the signal wire stops output');
  await page.locator('#console-board').selectOption('0');await page.locator('#console-baud').selectOption('38400');await page.locator('#console-connect').click();await waitText('=== GreyCat');check((await text()).includes('Mode: UART lab'),'Target native USB banner ignores UART settings');
  await command('mode pet');await page.waitForTimeout(320);await press(0,'A',1200);check(await page.evaluate(()=>BadgeSimulation.states[0].latches[0])===true,'holding A latches the left eye');check(await page.locator('#board-0-eye-left').getAttribute('class').then(x=>x.includes('on')),'left button operates left eye');
  await command('mode reaction');await page.waitForTimeout(530);await press(0,'A');await press(0,'B');await waitText('Too early!');
  await command('mode uart');await page.waitForTimeout(1000);await press(0,'MODE');check(await page.evaluate(()=>BadgeSimulation.states[0].mode)===4,'UART MODE enters menu');await page.waitForTimeout(1150);await press(0,'MODE');check(await page.evaluate(()=>BadgeSimulation.states[0].mode)===0,'menu MODE wraps to LED pet');
  await page.locator('#tab-gpio').click();await page.locator('#blue-pin').selectOption('9');await page.locator('#orange-pin').selectOption('4');check(await page.locator('#scope-svg').textContent().then(s=>s.includes('GP4')&&s.includes('GP9')),'orange and blue scope channels select independently');
  await page.locator('#tab-uart').click();check(await page.locator('#panel-uart').isVisible(),'shortcut tab remains available');await page.locator('#tab-badges').click();
  await page.screenshot({path:'.firmware-web/final-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:'.firmware-web/final-mobile.png',fullPage:true});check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile has no page overflow');check(errors.length===0,'no JavaScript exceptions: '+errors.join(', '));
  console.log(`PASS ${checks} browser checks at ${process.env.LAB_URL||'local preview'}`);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
