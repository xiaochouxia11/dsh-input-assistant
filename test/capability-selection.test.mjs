import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
const walk = v => Array.isArray(v) ? v.flatMap(walk) : v?.type ? [v, ...walk(v.children)] : [];
const text = v => typeof v === 'string' ? v : Array.isArray(v) ? v.map(text).join(' ') : text(v?.children ?? '');
function harness(options = {}) {
  let loaded,cursor=0,dirty=false,pending=[],nodes=[],capture={start:2,end:5,draftRev:1},accept=true,disposed=false;
  const cells=[],slots=new Map(),listeners=new Map(),sources=[],refs=[],focus=[],opened=[],requests=[],cleanups=[];
  const input={phase:'plain',draft:'alpha beta',draftRev:1,occurrences:[]};let liveScope=true;const facade={focus:()=>focus.push(true),state:{getSnapshot:()=>input}};
  const catalog={skills:[{name:'model',description:'native skill'}],plugins:[{id:'dsh-ffmpeg',label:'FFmpeg',status:'callable',callable:true,tools:[{name:'ffmpeg_health',description:'Read-only health check'}]},{id:'ui',label:'Unmapped',status:'unmapped',callable:false,tools:[]}]};
  const document={querySelector:()=>null,createElement:()=>({dataset:{}}),head:{appendChild(){}},addEventListener:(k,f)=>listeners.set(k,f),removeEventListener:k=>listeners.delete(k)};
  const React={createElement:(type,props,...children)=>({type,props:props??{},children}),useState(init){const i=cursor++;cells[i]??={value:typeof init==='function'?init():init};return [cells[i].value,v=>{const n=typeof v==='function'?v(cells[i].value):v;if(n!==cells[i].value){cells[i].value=n;dirty=true;}}];},useRef(init){const i=cursor++;return cells[i]??={current:init};},useEffect(fn,deps){const i=cursor++;if(!cells[i]||deps.some((v,j)=>v!==cells[i].deps[j])){const prev=cells[i];cells[i]={deps};pending.push(()=>{prev?.off?.();cells[i].off=fn();});}}};
  const actx={bail:(self,event,request)=>{assert.equal(self,actx);assert.equal(event,'slash/input-insert-reference');if(accept){refs.push(request);input.occurrences.push(request.reference);}return accept?true:undefined;}};
  const services={sessions:{binding:()=>({}),scope:()=>liveScope?actx:undefined,subagentAddress:()=>undefined},inputTriggers:{sessionOf:()=>({toggleSource(){}}),registerSource:s=>{sources.push(s);return()=>{disposed=true;};}},conversation:{input:{for:scope=>{assert.equal(scope,actx);return facade;}}},layout:{selectPanel(){}},pluginNavigation:{openBundle:id=>opened.push(id)}};
  const fetcher=async(url,requestOptions)=>{requests.push({url,options:requestOptions});if(requestOptions?.signal?.aborted)throw Error('aborted');if(options.fetchGate)await options.fetchGate;return{ok:true,json:async()=>{if(options.jsonGate)await options.jsonGate;return url.includes('/skills')?{skills:catalog.skills}:{plugins:catalog.plugins};}};};
  vm.runInNewContext(source,{window:{__ModuleLoader__:{load:v=>loaded=v},confirm:()=>true},document,console,AbortController,fetch:fetcher});
  const effect=fn=>{const off=fn();if(typeof off==='function')cleanups.push(off);};
  loaded.factory(()=>React).apply({get:k=>services[k],inject:(keys,fn)=>{if(keys.every(k=>services[k]||k==='commandUi'))fn({...services,effect,commandUi:{register(){}}});},effect,slots:{entries:()=>[{options:{key:'plugins'}}],inject:(_,fn)=>fn(),register:({id},fn)=>{slots.set(id,fn);}}});
  const props={sessionId:'s',useInput:fn=>fn(input),inputActions:{captureInsertion:()=>({...capture}),insertText(){throw Error('plain text fallback forbidden');}}};
  const root={contains:()=>false,querySelector:()=>({focus(){}}),querySelectorAll:()=>[]};
  function render(){let n=0;do{dirty=false;cursor=0;const node=slots.get('dsh-input-recall:add')(props);nodes=walk(node.type(node.props));nodes[0].props.ref.current=root;const q=pending;pending=[];q.forEach(fn=>fn());assert.ok(n++<20);}while(dirty);return nodes;}
  const click=label=>{const all=render();const b=all.find(n=>n.props.role==='option'&&text(n).includes(label))??all.find(n=>n.type==='button'&&text(n).includes(label));assert.ok(b,label);b.props.onClick({detail:0,currentTarget:{}});return render();};
  const open=()=>{const b=render().find(n=>n.props.className==='dsh-input-recall-add');b.props.onMouseDown({button:0,preventDefault(){}});b.props.onClick({detail:1});return render();};
  return{setLiveScope:v=>liveScope=v,facade,sources,refs,focus,opened,requests,catalog,input,props,listeners,render,click,open,setCapture:v=>capture=v,setAccept:v=>accept=v,flush:async()=>{await new Promise(r=>setImmediate(r));return render();},dispose(){cells.forEach(c=>c?.off?.());cleanups.forEach(f=>f());},isDisposed:()=>disposed};
}
test('selection registers an inert source codec and unregisters during HMR disposal',()=>{
  const h=harness();assert.equal(h.sources.length,1);const s=h.sources[0];assert.equal(s.name,'input-assistant-selection');assert.equal(s.trigger,'/');assert.equal(s.onPick(),undefined);h.dispose();assert.equal(h.isDisposed(),true);
});
test('skill inserts one atomic reference at saved span then restores composer focus',async()=>{
  const h=harness();h.open();await h.flush();h.setCapture({start:9,end:9,draftRev:1});h.click('model');assert.equal(h.refs.length,1);assert.deepEqual(JSON.parse(JSON.stringify(h.refs[0].span)),{start:2,end:5,draftRev:1});assert.equal(h.refs[0].reference.source,'input-assistant-selection');assert.equal(h.focus.length,1);assert.equal(h.opened.length,0);assert.equal(h.input.draft,'alpha beta');h.input.phase='sending';assert.equal(await h.sources[0].codec.serialize(h.refs[0].reference.ref,new AbortController().signal),' 使用 /model ');
});
test('plugin reference carries exact tools and serialize revalidates session capability',async()=>{
  const h=harness();h.open();await h.flush();h.click('FFmpeg');assert.equal(h.refs.length,1);const ref=h.refs[0].reference.ref;const value=JSON.parse(ref);assert.equal(value.tools[0].name,'ffmpeg_health');h.input.phase='sending';const out=await h.sources[0].codec.serialize(ref,new AbortController().signal);assert.match(out,/ffmpeg_health/);assert.match(out,/Read-only health check/);assert.equal(h.opened.length,0);assert.ok(h.requests.every(r=>!r.url.includes('/plugins')||r.url.includes('sessionId=s')));h.catalog.plugins[0].callable=false;await assert.rejects(h.sources[0].codec.serialize(ref,new AbortController().signal),/unavailable|失效/);
});
test('unmapped plugin cannot impersonate callable capability and management stays independent',async()=>{
  const h=harness();h.open();await h.flush();const row=h.render().find(n=>n.props.role==='option'&&text(n).includes('Unmapped'));assert.equal(row.props.disabled,true);assert.match(text(row),/not adapted|尚未适配/);h.click('Manage Unmapped');await h.flush();assert.deepEqual(h.opened,['ui']);assert.equal(h.refs.length,0);
});
test('stale revision, failed insert and frozen phase preserve draft and keep errors visible',async()=>{
  const h=harness();h.open();await h.flush();h.setCapture({start:2,end:5,draftRev:2});h.click('model');assert.equal(h.refs.length,0);assert.ok(h.render().some(n=>n.props.role==='alert'));h.open();h.open();await h.flush();h.setAccept(false);h.click('model');assert.equal(h.refs.length,0);assert.equal(h.focus.length,0);assert.ok(h.render().some(n=>n.props.role==='dialog'));h.input.phase='sending';assert.ok(h.render().filter(n=>n.props.role==='option'&&text(n).includes('FFmpeg')).every(n=>n.props.disabled));assert.equal(h.input.draft,'alpha beta');
});
test('serialize rejects canceled, invalid, missing, changed and disposed capabilities without plain fallback',async()=>{
  const h=harness();assert.ok(h.sources[0]?.codec);const codec=h.sources[0].codec;const controller=new AbortController();controller.abort();await assert.rejects(codec.serialize(JSON.stringify({kind:'skill',id:'model',label:'model',sessionId:'s'}),controller.signal));await assert.rejects(codec.serialize('{}',new AbortController().signal));h.open();await h.flush();h.click('FFmpeg');const ref=h.refs[0].reference.ref;h.catalog.plugins[0].tools=[];h.input.phase='sending';await assert.rejects(codec.serialize(ref,new AbortController().signal),/tools unavailable/);h.dispose();await assert.rejects(codec.serialize(ref,new AbortController().signal),/aborted/);assert.equal(h.listeners.size,0);assert.ok(h.requests.slice(0,2).every(r=>r.options.signal.aborted));
});

test('migrated and persisted references reject before querying the old session',async()=>{
  const a=harness();a.open();await a.flush();a.click('FFmpeg');const ref=a.refs[0].reference.ref;
  const requests=a.requests.length;a.input.occurrences=[];a.input.draft='';
  await assert.rejects(a.sources[0].codec.serialize(ref,new AbortController().signal),/owner|所属会话/);assert.equal(a.requests.length,requests);
  const restored=harness();restored.input.phase='sending';restored.input.occurrences=[{source:'input-assistant-selection',ref}];restored.setLiveScope(false);
  await assert.rejects(restored.sources[0].codec.serialize(ref,new AbortController().signal),/owner|所属会话/);assert.equal(restored.requests.length,0);
});
test('same-session restored chip may serialize only during its owner send',async()=>{
  const a=harness();a.open();await a.flush();a.click('FFmpeg');const reference=JSON.parse(JSON.stringify(a.refs[0].reference));
  const restored=harness();restored.input.occurrences=[reference];
  await assert.rejects(restored.sources[0].codec.serialize(reference.ref,new AbortController().signal),/owner|所属会话/);
  restored.input.phase='sending';assert.match(await restored.sources[0].codec.serialize(reference.ref,new AbortController().signal),/ffmpeg_health/);
});
test('catalog awaits recheck owner references, scope generation and abort',async()=>{
  for(const mutation of ['clear','generation','abort']){
    let resolve;const gate=new Promise(r=>resolve=r);const h=harness({fetchGate:gate});
    const ref=JSON.stringify({kind:'plugin',id:'dsh-ffmpeg',label:'FFmpeg',sessionId:'s',tools:[{name:'ffmpeg_health',description:'Read-only health check'}]});
    h.input.phase='sending';h.input.occurrences=[{source:'input-assistant-selection',ref}];const controller=new AbortController();const pending=h.sources[0].codec.serialize(ref,controller.signal);
    await new Promise(r=>setImmediate(r));assert.equal(h.requests.length,1);
    if(mutation==='clear')h.input.occurrences=[];
    if(mutation==='generation')h.setLiveScope(false);
    if(mutation==='abort')controller.abort();
    resolve();await assert.rejects(pending,/owner|所属会话|aborted/);
  }
});

test('host publishes sending after synchronous codec invocation before the microtask resumes',async()=>{
  const h=harness();const ref=JSON.stringify({kind:'skill',id:'model',label:'model',sessionId:'s'});
  h.input.phase='adjudicating';h.input.occurrences=[{source:'input-assistant-selection',ref}];
  const result=h.sources[0].codec.serialize(ref,new AbortController().signal);
  h.input.phase='sending';
  assert.equal(await result,' 使用 /model ');
});

test('owner is rechecked after asynchronous response body decoding',async()=>{
  let release;const jsonGate=new Promise(r=>release=r);
  const h=harness({jsonGate});const ref=JSON.stringify({kind:'skill',id:'model',label:'model',sessionId:'s'});
  h.input.phase='sending';h.input.occurrences=[{source:'input-assistant-selection',ref}];
  const pending=h.sources[0].codec.serialize(ref,new AbortController().signal);
  await new Promise(r=>setImmediate(r));assert.equal(h.requests.length,1);
  h.input.occurrences=[];release();await assert.rejects(pending,/owner/);
});
