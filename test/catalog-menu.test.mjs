import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
const walk = v => Array.isArray(v) ? v.flatMap(walk) : v?.type ? [v, ...walk(v.children)] : [];
const text = v => typeof v === 'string' ? v : Array.isArray(v) ? v.map(text).join(' ') : text(v?.children ?? '');
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => {resolve=a;reject=b;}); return {promise,resolve,reject}; };
const skills = Array.from({length:7}, (_,i) => ({name:`skill-${i}`,description:i===6?'hidden description':'description'}));
const plugins = Array.from({length:7}, (_,i) => ({id:`pkg-${i}`,label:`Plugin ${i}`,description:'plugin description',status:'callable',callable:true,tools:[{name:'ffmpeg_health',description:'health'}]}));
function harness(fetcher = async url => ({ok:true,json:async()=>url.includes('/skills')?{skills}:{plugins}})) {
  let loaded, cursor=0, dirty=false, nodes=[], pending=[]; const cells=[], listeners=new Map(), slots=new Map(), commands=new Map(), requests=[], inserts=[], scrolls=[];
  const document={querySelector:()=>null,createElement:()=>({dataset:{}}),head:{appendChild(){}},addEventListener:(k,f)=>listeners.set(k,f),removeEventListener:k=>listeners.delete(k)};
  const React={createElement:(type,props,...children)=>({type,props:props??{},children}),useState(init){const i=cursor++;cells[i]??={value:typeof init==='function'?init():init};return [cells[i].value,v=>{const n=typeof v==='function'?v(cells[i].value):v;if(n!==cells[i].value){cells[i].value=n;dirty=true;}}];},useRef(init){const i=cursor++;return cells[i]??={current:init};},useEffect(fn,deps){const i=cursor++;if(!cells[i]||deps.some((v,j)=>v!==cells[i].deps[j])){const previous=cells[i];cells[i]={deps};pending.push(()=>{previous?.off?.();cells[i].off=fn();});}}};
  const context={window:{__ModuleLoader__:{load:v=>loaded=v},confirm:()=>true},document,console,AbortController,fetch:(url,options)=>{requests.push({url,options});return fetcher(url,options);}};
  vm.runInNewContext(source,context);
  const sources=[];const refs=[];const focus=[];const actx={bail:(_self,_event,req)=>{const accepted=props.inputActions.insertText(req.reference.clipboardText,req.span);if(accepted)refs.push(req);return accepted?true:undefined;}};const facade={focus:()=>focus.push(true),state:{getSnapshot:()=>input}};const binding={};const services={sessions:{binding:()=>binding,subagentAddress:()=>undefined,scope:()=>actx},conversation:{input:{for:()=>facade}},inputTriggers:{registerSource:s=>{sources.push(s);return()=>{};},sessionOf:()=>({toggleSource(){}})},layout:{selectPanel(){}},pluginNavigation:{openBundle:async()=>true}};
  const effect=fn=>fn();loaded.factory(()=>React).apply({get:k=>services[k],inject:(keys,fn)=>{if(keys.every(k=>services[k]||k==='commandUi'))fn({...services,effect,commandUi:{register:r=>{commands.set(r.name,r);}}});},effect,slots:{entries:()=>[{options:{key:'plugins'}}],inject:(_,fn)=>fn(),register:({id},fn)=>{slots.set(id,fn);}}});
  const input={phase:'plain',draft:'alpha beta',draftRev:1};let capture={start:2,end:5,draftRev:1};
  const props={sessionId:'s',useInput:fn=>fn(input),inputActions:{captureInsertion:()=>({...capture}),insertText:(...args)=>{inserts.push(args);return true;}}};
  const root={contains:()=>false,querySelector:()=>({focus(){}}),querySelectorAll:()=>nodes.filter(n=>n.props.role==='option').map(n=>({scrollIntoView:o=>scrolls.push([text(n),o])}))};
  function render(){let count=0;do{dirty=false;cursor=0;const node=slots.get('dsh-input-recall:add')(props);nodes=walk(node.type(node.props));if(nodes[0]?.props.ref)nodes[0].props.ref.current=root;const effects=pending;pending=[];effects.forEach(fn=>fn());assert.ok(count++<20,'render stabilizes');}while(dirty);return nodes;}
  const flush=async()=>{await new Promise(r=>setImmediate(r));return render();};
  const button=label=>render().find(n=>n.type==='button'&&text(n).includes(label));
  const click=label=>{const b=render().find(n=>n.props.role==='option'&&text(n).includes(label))??button(label);assert.ok(b,`button ${label}`);b.props.onClick({detail:0,currentTarget:{}});return render();};
  const open=()=>{const b=render().find(n=>n.props.className==='dsh-input-recall-add');b.props.onMouseDown({button:0,preventDefault(){}});b.props.onClick({detail:1});return render();};
  const query=value=>{render().find(n=>n.type==='input').props.onChange({target:{value}});return render();};
  const key=key=>{render().find(n=>n.props.role==='dialog').props.onKeyDown({key,preventDefault(){},stopPropagation(){}});return render();};
  return {render,flush,open,click,query,key,props,input,requests,inserts,refs,focus,sources,scrolls,services,listeners,commands,setCapture:v=>capture=v,options:()=>render().filter(n=>n.props.role==='option')};
}
test('native skill chip preserves selection across positions and whitespace boundaries',async()=>{
  for (const [draft,start,end,expected] of [['alpha beta',2,5,' /skill-0 '],['alpha beta',6,6,'/skill-0 '],['alpha',0,0,'Use /skill-0 '],['alpha',5,5,' /skill-0 '],['alpha\n',6,6,'Use /skill-0 '],['replace all',0,11,'Use /skill-0 ']]) {
    const h=harness();h.input.draft=draft;h.setCapture({start,end,draftRev:1});h.open();await h.flush();h.click('skill-0');
    assert.equal(h.inserts[0][0],'/skill-0');assert.equal(JSON.parse(h.refs[0].reference.ref).kind,'skill');assert.equal(h.inserts[0][1].start,start);assert.equal(h.inserts[0][1].end,end);
  }
});
test('command-name skill at beginning is protected by ordinary text',async()=>{
  const h=harness(async url=>({ok:true,json:async()=>url.includes('/skills')?{skills:[{name:'model'}]}:{plugins:[]}}));h.input.draft='';h.setCapture({start:0,end:0,draftRev:1});h.open();await h.flush();h.click('model');assert.equal(h.inserts[0][0],'/model');h.input.phase='sending';h.input.occurrences=[h.refs[0].reference];assert.equal(await h.sources[0].codec.serialize(h.refs[0].reference.ref,new AbortController().signal),' 使用 /model ');
});
test('plugin ids colliding with action names insert atomic capabilities without navigation',async()=>{
  for (const id of ['status','reference','model','reasoning','skills','plugins']) {
    const h=harness(async url=>({ok:true,json:async()=>url.includes('/skills')?{skills:[]}:{plugins:[{id,label:'PACKAGE',status:'callable',callable:true,tools:[{name:'ffmpeg_health',description:'health'}]}]}}));const opened=[];h.services.pluginNavigation.openBundle=id=>opened.push(id);h.open();await h.flush();h.click('PACKAGE');await h.flush();assert.deepEqual(opened,[]);assert.equal(JSON.parse(h.refs[0].reference.ref).id,id);
  }
});
test('invalid skill names cannot become native commands',async()=>{
  const h=harness(async url=>({ok:true,json:async()=>url.includes('/skills')?{skills:[{name:'bad/name',description:'invalid'}]}:{plugins:[]}}));
  h.open();await h.flush();h.click('bad/name');assert.equal(h.inserts.length,0);assert.ok(h.render().some(n=>n.props.role==='alert'));
});
test('failed insert keeps menu and draft intact',async()=>{
  const h=harness();h.props.inputActions.insertText=()=>false;h.open();await h.flush();h.click('skill-0');
  assert.equal(h.input.draft,'alpha beta');assert.ok(h.render().some(n=>n.props.role==='alert'));assert.ok(h.render().some(n=>n.props.role==='dialog'));
});
test('plugin navigation success closes only after resolution',async()=>{
  const gate=deferred();const h=harness();h.services.pluginNavigation.openBundle=()=>gate.promise;h.open();await h.flush();h.click('Manage Plugin 0');
  assert.ok(h.render().some(n=>n.props.role==='dialog'));gate.resolve();await h.flush();assert.ok(!h.render().some(n=>n.props.role==='dialog'));
});
test('HTTP and malformed catalogs stay visible as errors, including drill requests',async()=>{
  for (const response of [{ok:false,status:503,json:async()=>({error:'catalog unavailable'})},{ok:true,json:async()=>({skills:null})}]) {
    const h=harness(async url=>url.includes('/skills')?response:{ok:true,json:async()=>({plugins:[]})});h.open();await h.flush();
    assert.ok(h.render().some(n=>n.props.role==='alert'));h.click('Skills');await h.flush();assert.ok(h.render().some(n=>n.type==='p'&&n.props.role==='alert'));
  }
});
test('keyboard skips disabled entries and does not select busy rows',async()=>{
  const gate=deferred();const h=harness();h.open();await h.flush();h.query('');
  const before=h.scrolls.length;h.key('ArrowDown');assert.ok(h.scrolls.length>before);assert.ok(h.options().filter(n=>n.props['aria-selected']).every(n=>!n.props.disabled));
  h.services.pluginNavigation.openBundle=()=>gate.promise;h.click('Manage Plugin 0');assert.ok(h.options().every(n=>!n.props['aria-selected']));gate.resolve();await h.flush();
});
test('opening fetches full catalogs; blank previews four and search includes every name, description and id',async()=>{
  const h=harness();h.open();await h.flush();assert.ok(h.requests.every(r=>!r.url.includes('limit=')));
  assert.equal(h.options().filter(n=>text(n).includes('skill-')).length,4);
  assert.equal(h.query('hidden description').filter(n=>n.props.role==='option').length,1);
  assert.ok(text(h.query('skill-6')).includes('skill-6'));assert.ok(text(h.query('pkg-6')).includes('Plugin 6'));
});
test('catalog loading, failure, retry and successful empty are distinct',async()=>{
  const gate=deferred();let failed=true;const h=harness(async url=>{if(url.includes('skills')){await gate.promise;if(failed)throw Error('catalog offline');return {ok:true,json:async()=>({skills:[]})};}return {ok:true,json:async()=>({plugins:[]})};});
  assert.match(text(h.open()),/Loading|读取/);gate.resolve();await h.flush();assert.match(text(h.render()),/catalog offline/);failed=false;h.click('Retry');await h.flush();assert.match(text(h.render()),/No skills|没有.*技能/);assert.doesNotMatch(text(h.render()),/catalog offline/);
});
test('session replacement clears old catalog immediately and ignores stale responses',async()=>{
  const gate=deferred();const h=harness(url=>url.includes('sessionId=s&')||url.endsWith('sessionId=s')?gate.promise:Promise.resolve({ok:true,json:async()=>url.includes('skills')?{skills:[]}:{plugins:[]}}));
  h.open();h.props.sessionId='other';h.render();h.open();await h.flush();gate.resolve({ok:true,json:async()=>({skills})});await h.flush();assert.doesNotMatch(text(h.render()),/skill-0/);assert.ok(h.requests[0].options.signal.aborted);
});
test('skill uses pre-menu insertion, checks revision and refuses nonplain or failed insertion without closing',async()=>{
  const h=harness();h.open();await h.flush();h.setCapture({start:9,end:9,draftRev:1});h.click('skill-0');assert.equal(h.inserts.length,1);assert.equal(h.inserts[0][1].start,2);assert.equal(h.inserts[0][1].end,5);
  h.open();await h.flush();h.setCapture({start:9,end:9,draftRev:2});h.click('skill-1');assert.equal(h.inserts.length,1);assert.ok(h.render().some(n=>n.props.role==='alert'));assert.ok(h.render().some(n=>n.props.role==='dialog'));
  h.input.phase='editing';assert.ok(h.options().filter(n=>text(n).includes('skill-')).every(n=>n.props.disabled));
});
test('plugin is management navigation, awaits success and keeps rejection visible',async()=>{
  const gate=deferred();const h=harness();h.services.pluginNavigation.openBundle=()=>gate.promise;h.open();await h.flush();assert.match(text(h.render()),/manag|管理/i);h.click('Manage Plugin 0');assert.ok(h.render().some(n=>n.props.role==='dialog'));gate.reject(Error('navigation denied'));await h.flush();assert.ok(h.render().some(n=>n.props.role==='alert'&&text(n).includes('navigation denied')));
});
test('outside close invalidates pending action so old completion cannot close reopened menu',async()=>{
  const gate=deferred();const h=harness();h.services.pluginNavigation.openBundle=()=>gate.promise;h.open();await h.flush();h.click('Manage Plugin 0');h.listeners.get('pointerdown')({target:{}});h.render();h.open();await h.flush();gate.resolve();await h.flush();assert.ok(h.render().some(n=>n.props.role==='dialog'));
});
test('keyboard selection remains enabled after filter/phase changes and arrows scroll selected item',async()=>{
  const h=harness();h.open();await h.flush();h.key('ArrowDown');assert.ok(h.scrolls.length>0);h.query('skill-');h.input.phase='editing';h.render();assert.ok(h.options().every(n=>!n.props['aria-selected']));h.input.phase='plain';h.query('skill-6');const selected=h.options().find(n=>n.props['aria-selected']);assert.ok(selected);assert.equal(selected.props.disabled,false);h.key('Enter');assert.equal(h.inserts.length,1);
});
