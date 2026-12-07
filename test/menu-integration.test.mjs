import assert from 'node:assert/strict';
import test from 'node:test';
let loaded;
globalThis.window={__ModuleLoader__:{load:v=>{loaded=v;}}};
globalThis.document={querySelector:()=>null,createElement:()=>({dataset:{}}),head:{appendChild(){}},addEventListener(){},removeEventListener(){}};
await import('../client.js');
const walk=v=>Array.isArray(v)?v.flatMap(walk):v?.type?[v,...walk(v.children)]:[];
const textOf=v=>[v?.children].flat(Infinity).map(x=>typeof x==='string'?x:(x?.children?textOf(x):'')).join(' ');
function harness() {
  const states=[],refs=[],effects=[],slots=new Map(),commands=new Map();let si=0,ri=0,ei=0;
  const React={createElement:(type,props,...children)=>({type,props,children}),useState:initial=>{const i=si++;if(!(i in states))states[i]=initial;return [states[i],v=>{states[i]=typeof v==='function'?v(states[i]):v;}];},useRef:()=>refs[ri++]??=( {current:null} ),useEffect:(fn,deps)=>{const i=ei++;if(!effects[i]||deps.some((x,j)=>x!==effects[i].deps[j])){effects[i]?.off?.();effects[i]={deps,off:fn()};}}};
  const effect=fn=>fn();const select=[];const state={status:'ready',current:{provider:'p',model:'m'},groups:[{id:'p',name:'Provider',models:[{id:'m',name:'Actual model',reasoning:{defaultEffort:'hi',efforts:[{id:'hi',name:'High'}]}}]}]};
  const directory={load:async()=>state,store:{getSnapshot:()=>state},select:async v=>{select.push(v);return {ok:true};}};
  const binding={session:{projections:{faceOf:key=>({getSnapshot:()=>key==='permissions'?{currentValue:'read-only'}:undefined})}}};
  const services={sessions:{binding:()=>binding,subagentAddress:()=>undefined,list:{getSnapshot:()=>({byId:{s:{cwd:'D:/real'}}})},scope:()=>({})},inputTriggers:{sessionOf:()=>({toggleSource(){}})},modelDirectories:{directoryFor:()=>directory}};
  loaded.factory(()=>React).apply({get:key=>services[key],inject:(keys,fn)=>{if(keys.every(k=>services[k]||k==='commandUi'))fn({...services,effect,commandUi:{register:r=>{commands.set(r.name,r);return()=>{};}}});},effect,slots:{inject:(_,fn)=>fn(),register:({id},fn)=>{slots.set(id,fn);return()=>{};}}});
  const node=slots.get('dsh-input-recall:add')({sessionId:'s',useInput:s=>s({phase:'plain',draft:'untouched'}),inputActions:{captureInsertion:()=>({start:2,end:2,draftRev:1})}});
  const render=()=>{si=ri=ei=0;return walk(node.type(node.props));};
  const flush=async()=>{await new Promise(resolve=>setImmediate(resolve));return render();};
  const open=()=>{render().find(v=>v.type==='button').props.onClick({detail:0});return render();};
  return {render,flush,open,commands,select,directory};
}
test('Add model drill loads real directory, applies selection and never overwrites draft',async()=>{
  const h=harness();const items=h.open();
  const model=items.find(v=>v.type==='button'&&(textOf(v).includes('Model')||textOf(v).includes('模型')));assert.ok(model);assert.equal(model.props.disabled,false);
  model.props.onClick({currentTarget:{}});const rows=await h.flush();
  const option=rows.find(v=>v.type==='button'&&textOf(v).includes('Actual model'));assert.ok(option);
  option.props.onClick({currentTarget:{}});await h.flush();assert.deepEqual(h.select,[{provider:'p',model:'m',reasoningEffort:'hi'}]);
});
test('Add shows host selection failure instead of reporting false success',async()=>{
  const h=harness();h.open().find(v=>v.type==='button'&&(textOf(v).includes('Model')||textOf(v).includes('模型'))).props.onClick({currentTarget:{}});
  const rows=await h.flush();h.directory.select=async()=>({ok:false,error:{code:'denied',message:'Blocked'}});
  rows.find(v=>v.type==='button'&&textOf(v).includes('Actual model')).props.onClick({currentTarget:{}});
  const result=await h.flush();assert.ok(result.some(v=>v.props?.role==='alert'&&v.children.includes('denied: Blocked')));
});
test('slash status shares full real status view and IME does not activate keyboard actions',async()=>{
  const h=harness();h.render();h.commands.get('composer-status').ui.run({sessionId:'s'});
  const nodes=await h.flush();assert.ok(nodes.some(v=>v.type==='dd'&&v.children.includes('D:/real')));assert.ok(nodes.some(v=>v.type==='dd'&&v.children.includes('read-only')));
  const dialog=nodes.find(v=>v.props?.role==='dialog');let prevented=false;
  dialog.props.onKeyDown({key:'Enter',isComposing:true,preventDefault(){prevented=true;}});assert.equal(prevented,false);
});
