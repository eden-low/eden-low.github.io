'use strict';
// The local journal keeps unsent entries, including edits made offline. Only
// the signed-in app on the cloud origin has access to the sync endpoint.
(() => {
const uuid=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
const bytes=v=>new TextEncoder().encode(JSON.stringify(v)).length;
const MAX_BYTES=635000;
const empty=(extra={})=>({title:'',html:'',folder:'',star:false,pin:false,archive:false,trash:false,tags:[],cover:'',created:Date.now(),updated:Date.now(),...extra});
const demo=()=>{
  const examples={}, day=86400000, start=Date.parse('2026-07-18T16:32:00+08:00');
  ['生活随记','工作计划','旅行日记','灵感收集','阅读笔记'].forEach((name,i)=>examples['f-'+i]={name,color:[2,0,3,1,4][i],created:start-30*day+i});
  function add(i,title,f,html,options={}){
    const date=start-i*day;
    examples['n-'+i]=empty({title,html,folder:'f-'+f,updated:date,created:date-1200000,...options});
  }
  add(0,'镰仓，海风与电车',2,'<p>从镰仓高校前站出来，沿着坡道慢慢往下走。还没看见海，就先闻到了风里淡淡的咸味。</p><p>平交道的铃声响起，<mark>绿色的江之电从海面前驶过</mark>，车窗里一闪一闪的，全是午后的光。原本只打算拍一张照片，结果在路口等了三趟车。</p><h2>下次还想做的事</h2><p data-task="1">坐一次靠海那侧的江之电</p><p data-task="0">在七里滨等一场完整的日落</p><p data-task="0">给未来的自己寄一张明信片</p><blockquote>相机里有三张几乎一样的照片，每一张都舍不得删。</blockquote>',{pin:true,star:true,cover:'coast',tags:['旅行','夏天']});
  add(1,'这周的小目标',1,'<p>把大任务拆开，每天只专注做好一件事。</p><h2>本周清单</h2><p data-task="1">整理上周的会议记录</p><p data-task="0">把作品集的首页改好</p><p data-task="0">周五留半小时回顾这一周</p>',{pin:true,tags:['计划']});
  add(2,'周末的咖啡地图',0,'<p>想找几家有窗边座位的小店，带上一本书，慢慢坐到下午。</p><h2>选店的小标准</h2><ul><li>走路能到，附近有树荫。</li><li>有手冲和好吃的柠檬蛋糕。</li><li>可以安安静静看一会儿书。</li></ul>',{tags:['周末','咖啡']});
  add(3,'一些零碎的灵感',3,'<p>把每天拍到的天空拼成一张色卡。</p><p>同一扇窗，同一个时间，记录下每天傍晚五点的云。月底把它们拼成一张只属于这个月的日历。</p>',{star:true,tags:['摄影'],cover:'sky'});
  add(4,'《小王子》读书摘记',4,'<p>重读的时候，最喜欢的变成了点灯人。</p><p>小的时候觉得他一定很累。现在才发觉，在所有只想着自己事情的大人里，他还在认真照亮那颗小星球。</p>',{tags:['阅读']});
  add(5,'夏日采购清单',0,'<p>冰箱里只剩下半颗柠檬，傍晚记得去一趟超市。</p><p data-task="1">气泡水</p><p data-task="0">青柠、薄荷叶、西瓜</p><p data-task="0">牛奶与酸奶</p>',{tags:['清单']});
  add(6,'下一站，京都',2,'<p>这次少排几个景点，留一个下午在鸭川边散步。</p><ol><li>清晨的岚山</li><li>午后的旧书店</li><li>黄昏的河堤</li></ol>',{tags:['旅行']});
  add(7,'工作室改造想法',1,'<p>先把书桌移近窗户，试一试下午的自然光。</p><p>墙上留一块空白，钉上每个月的新草稿和明信片。</p>');
  add(8,'五月回顾',0,'<p>这月重新捡起了散步的习惯。沿着住处附近的小路走了一圈，遇到了几只常来晒太阳的猫。</p>',{archive:true});
  return examples;
};
// Only read the local visitor partition. Signed-in partitions are never
// considered import candidates, even if several accounts share the device.
function guestDrafts(){
  const prefix='eden.notes.v1.local.',folders=demo(), drafts=[];
  try{
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i);
      if(!key?.startsWith(prefix))continue;
      const r=JSON.parse(localStorage.getItem(key));
      if(!r || prefix+r.id!==key || !/^[nf]-[A-Za-z0-9_-]{1,70}$/.test(r.id) || !/^[a-zA-Z0-9_-]{12,80}$/.test(r.op))continue;
      const d=r.data;
      if(r.id.startsWith('f-')){folders[r.id]=d;continue}
      if(!d||d.trash||typeof d.title!=='string'||typeof d.html!=='string'||(!d.title&&!d.html&&!d.cover))continue;
      drafts.push({id:r.id,op:r.op,note:d});
    }
  }catch{}
  return drafts.map(r=>({...r,folder:folders[r.note.folder]})).sort((a,b)=>b.note.updated-a.note.updated);
}

function connect(scope,callbacks) {
  const cloud=!!scope, key='eden.notes.v1.'+(scope||'local')+'.', rows=new Map();
  let cursor=0, syncing=false, timer, localOK=true, unavailable=false, error='', initialized=false;
  const notify=(s)=>callbacks.message?.(s);
  const dirty=()=>Array.from(rows.values()).filter(r=>r.dirty);
  const status=()=>callbacks.state?.({cloud,syncing,initialized,dirty:dirty().length,localOK,error,unavailable});
  function remember(row){
    rows.set(row.id,row);
    try {localStorage.setItem(key+row.id,JSON.stringify(row))}catch{localOK=false}
  }
  function read(){
    try {
      for(let i=0;i<localStorage.length;i++){
        const k=localStorage.key(i);if(!k?.startsWith(key))continue;
        const r=JSON.parse(localStorage.getItem(k));
        if(!r||!r.id||k!==key+r.id||!/^[fn]-[a-zA-Z0-9_-]{1,70}$/.test(r.id))continue;
        rows.set(r.id,r);
      }
    }catch{localOK=false}
  }
  function values(){
    const out={};
    for(const [id,r] of rows)if(r.data!==null)out[id]=r.data;
    return out;
  }
  function edit(id,data,delay=500){
    const prev=rows.get(id);
    if(bytes(data)>MAX_BYTES)throw new RangeError('笔记过大');
    const op=uuid(), row={id,data,rev:prev?.rev||0,dirty:cloud,op,ack:prev?.ack||null};
    remember(row);
    if (cloud) schedule(delay);
    status();
  }
  function seed(){
    // Identical, immutable starter notes are local examples until edited.
    // A remote edit or tombstone always takes precedence over the original.
    for (const [id,data] of Object.entries(demo())) if(!rows.has(id))
      rows.set(id,{id,data,rev:0,dirty:false,op:'example'});
  }
  function schedule(delay=0){
    if(!cloud)return;
    clearTimeout(timer);
    timer=setTimeout(()=>sync(),delay);
  }
  function reconcile(incoming){
    const old=rows.get(incoming.id);
    if(old && old.rev>=incoming.rev)return;
    let copyId=null;
    const remote={...incoming,dirty:false,ack:null};
    if(old?.dirty && old.op!==incoming.op) {
      // A user kept writing while the previous save was in flight.
      if(old.ack===incoming.op){
        remember({...old,rev:incoming.rev,ack:null});
        return;
      }
      const same=JSON.stringify(old.data)===JSON.stringify(incoming.data);
      if(!same && old.data!==null) {
        copyId=old.id.slice(0,2)+uuid();
        const data=old.id.startsWith('n-')
          ? {...old.data,title:(old.data.title||'无标题笔记').slice(0,284)+'（冲突副本）',updated:Date.now(),trash:false,archive:false}
          : {...old.data,name:old.data.name.slice(0,70)+'（副本）'};
        edit(copyId,data);
        notify('另一台设备也修改了这条记录，已保留本机副本');
      } else if(!same) notify('另一台设备修改了这篇笔记，已取消永久删除');
    }
    remember(remote);
    if(old?.op!==incoming.op) callbacks.change?.(incoming.id,copyId);
  }
  async function request(suffix,body,keepalive=false) {
    const response=await fetch('/api/sync'+suffix,{
      method:body?'POST':'GET',mode:'same-origin',credentials:'same-origin',cache:'no-store',
      headers:{'x-notebook':'eden-v1','x-account-scope':scope,...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined,keepalive,signal:AbortSignal.timeout?.(16000)
    });
    if(response.status===401 || response.redirected || !response.headers.get('content-type')?.includes('application/json'))throw Error('login');
    if(response.status===413)throw Error('size');
    const result=await response.json();
    if(!response.ok && !(response.status===409 && result.row))throw Error(response.status===403?'blocked':'network');
    return result;
  }
  async function pull(){
    let page;
    do {
      page=await request('?after='+cursor);
      for(const row of page.rows){reconcile(row);cursor=Math.max(cursor,row.seq)}
    } while(page.more);
  }
  async function sync(){
    if(!cloud || syncing)return;
    clearTimeout(timer);
    syncing=true;status();
    try{
      if(!initialized){await pull();initialized=true}
      for(const saved of dirty()){
        const r=rows.get(saved.id);
        if(!r?.dirty)continue;
        const {id,rev,op,data}=r;
        remember({...r,ack:op});
        const res=await request('',{id,rev,op,data},bytes(data)<58000);
        reconcile(res.row);
      }
      await pull();
      unavailable=false;error='';
    }catch(e){
      unavailable=true;error=e.message;
    }finally{
      syncing=false;status();
      if(!document.hidden) schedule(unavailable?15000:dirty().length?500:9500);
    }
  }
  function start(){
    read();seed();
    initialized=!cloud;
    status();
    addEventListener('storage',e=>{
      if(cloud && e.key==='eden.signout.'+scope && e.newValue){callbacks.signedOut?.();return}
      if(!e.key?.startsWith(key)||!e.newValue)return;
      try{
        const r=JSON.parse(e.newValue),prev=rows.get(r.id);
        if(e.key!==key+r.id || !/^[fn]-[a-zA-Z0-9_-]{1,70}$/.test(r.id) || (prev?.rev??0)>r.rev)return;
        rows.set(r.id,r);
        if(prev?.op!==r.op)callbacks.change?.(r.id);
        status();
      }catch{}
    });
    if(cloud){
      sync();
      addEventListener('online',()=>schedule());
      addEventListener('focus',()=>schedule(100));
      document.addEventListener('visibilitychange',()=>{
        if(!document.hidden)schedule();
        else if(dirty().length)sync();
      });
      addEventListener('pagehide',()=>{if(dirty().length)sync()});
    }
    addEventListener('beforeunload',e=>{if(!localOK && (!cloud||dirty().length)){e.preventDefault();e.returnValue=true}});
  }
  return {start,edit,values,sync,dirty,seen:id=>rows.has(id),changed:()=>Array.from(rows.values()).some(r=>r.op!=='example'&&r.data!==null)};
}
window.EdenEngine={connect,uuid,empty,bytes,MAX_BYTES,demo,guestDrafts};
})();
