'use strict';
(()=>{
const root=document.getElementById('workspace'), {scope='',base='./',email='',login,logout}=root.dataset;
const engine=window.EdenEngine, cloud=!!scope, pref='eden.pref.1.'+(scope||'guest')+'.';
const get=(k,d='')=>{try{return localStorage.getItem(pref+k)??d}catch{return d}};
const set=(k,v)=>{try{localStorage.setItem(pref+k,v)}catch{}};
const $=(s,p=document)=>p.querySelector(s), $$=(s,p=document)=>[...p.querySelectorAll(s)];
const icon=(id,sz=19)=>'<svg width="'+sz+'" height="'+sz+'" class="icon" aria-hidden="true"><use href="#i-'+id+'"/></svg>';
const esc=(s='')=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(action,id,label,cl='',sz=19)=>'<button type="button" class="ib '+cl+'" aria-label="'+esc(label)+'" title="'+esc(label)+'" data-act="'+action+'">'+icon(id,sz)+'</button>';
const blank='无标题笔记', kinds={all:'全部笔记',star:'星标笔记',archive:'归档',trash:'回收站',none:'未分类',chat:'聊天便签'};
const tones=['蓝','紫','绿','橙','粉','青','金','灰'];
const divider='<em class="line"></em>';
const mq=matchMedia('(max-width: 760px)'), narrow=matchMedia('(max-width: 1070px)');
const directChat=new URL(location.href).searchParams.get('view')==='chat'||location.hash==='#chat';
const chatLogin=root.dataset.chatLogin||login;
let view=directChat?'chat':'all',active=get('active','n-0'), query='',sorting=get('sort','updated'), pendingRender=0;
let state={},data={},notes=[],folders=[],toastTimer=0,lastRange,composing=false,remotePending=false,tooLarge=false;
let previousFocus,toastAction,firstRun=cloud&&!get('active'),entered=false;
const store=engine.connect(scope,{
 state:s=>{state=s;renderStatus();if(s.initialized&&cloud&&!entered&&!s.unavailable){entered=true;setTimeout(afterLogin,120)}}, 
 message:msg=>toast(msg),
 signedOut:()=>{root.replaceChildren();location.replace('/')},
 change:(id,copyId)=>{
   if(id===active && copyId){active=copyId;set('active',active)}
   if(id===active||copyId)remotePending=true;
   clearTimeout(pendingRender);pendingRender=setTimeout(applyRemote,50);
 }
});
const isChat=n=>n?.chat?.kind==='conversation';
const clipUrl=s=>typeof s==='string'&&/^https:\/\/chatgpt\.com\/c\/[a-zA-Z0-9_-]{8,100}$/.test(s)?s:'';
const clipMeta=m=>m?.kind==='conversation'?{kind:'conversation',source:String(m.source||'聊天摘录').slice(0,100),date:String(m.date||'').slice(0,10),url:clipUrl(m.url)}:undefined;
let filter='all', clipStatus=null, loadingSettings=false;
function totals(n){
  if(!isChat(n))return {done:0,total:0};
  const total=(n.html.match(/\bdata-task="[01]"/g)||[]).length,done=(n.html.match(/\bdata-task="1"/g)||[]).length;
  return {done,total}
}
const percent=(done,total)=>Math.round(done/total*100);
function chatHeader(n){
  const {done,total}=totals(n),url=clipUrl(n.chat.url);
  return '<div class="clip-origin"><button class="origin-name" data-view="chat">'+icon('messages',18)+'聊天便签</button>'+
    (url?'<a href="'+esc(url)+'" rel="noopener noreferrer" target="_blank">查看原对话</a>':'')+
    '<span id="clip-meter">'+(total?'<meter value="'+done+'" max="'+total+'" aria-label="待办进度"></meter>'+done+' / '+total+' 完成':'')+'</span></div>'
}
function clipToolbar(){
  const pane=$('#clip-tools');pane.hidden=view!=='chat';
  if(view!=='chat')return;
  const buttons=['all','todo','done'].map((k,i)=>'<button data-act="clip-filter:'+k+'" aria-pressed="'+(filter===k)+'">'+['全部','待办','已完成'][i]+'</button>').join('');
  pane.innerHTML='<div class="clip-tabs">'+buttons+'</div><div class="clip-actions">'+btn('clip-info','settings','聊天整理设置','',17)+btn('clip-add','plus','摘录聊天','accent',19)+'</div>';
}
function clipLogin(){
  return '<a class="primary" href="'+esc(chatLogin)+'" target="_top" data-signin>'+icon('cloud',18)+'登录查看我的便签</a>';
}
function clipEmpty(side){
  const waiting=cloud&&!state.initialized&&!state.unavailable;
  const narrowEmpty=side&&filter!=='all';
  return '<div class="clip-empty '+(side?'aside-empty':'intro')+'">'+(side?icon('messages',30):'<div class="mini-paper"><i></i><i></i><i></i>'+icon('messages',34)+'</div>')+
    '<h2>'+(waiting?'正在同步便签…':narrowEmpty?(filter==='todo'?'没有未完成的待办':'还没有全部完成的清单'):side?'还没有聊天便签':'把聊过的事，变成便签')+'</h2>'+
    (side?(narrowEmpty?'<button class="text-button" data-act="clip-filter:all">查看全部便签</button>':'<p>从一段对话开始，记下结论和下一步。</p>'):
      '<p>按主题整理对话，随时补充想法、勾选待办。登录同一账号，手机和电脑都能接着看。</p>')+
    (!waiting&&!narrowEmpty?'<div class="clip-cta">'+(!cloud?clipLogin():'')+'<button class="'+(cloud?'primary':'secondary')+'" data-act="clip-add">'+icon('plus',18)+'摘录聊天</button></div>':'')+
    (side?'':'<button class="text-button" data-act="clip-info">了解聊天整理</button>')+'</div>';
}
function clipPreview(id,n){
  const {done,total}=totals(n),c=(id.charCodeAt(7)||0)%4;
  const text=snippet(id,n).replace(/^\d{4}\.\d{2}\.\d{2}[^\n]*\n/,'').replace(/\s+/g,' ').slice(0,160);
  return '<button data-note="'+id+'" class="note-row clip-card cc-'+c+(id===active?' selected':'')+'" '+(id===active?'aria-current="true"':'')+'>'+
    '<span class="row-top"><strong class="cut">'+esc(n.title||blank)+'</strong>'+(n.star?icon('star',16):'')+'</span>'+
    '<span class="preview">'+esc(text||'暂无内容')+'</span><span class="row-foot"><span class="clip-mark">'+icon('messages',15)+'</span>'+
    '<time>'+date(n.updated)+'</time>'+(total?'<span class="status-progress '+(done===total?'complete':'')+'">'+icon(done===total?'checkCheck':'squareCheckBig',15)+done+' / '+total+'</span>':'<span class="clip-topic cut">'+esc(n.tags.find(x=>x!=='ChatGPT')||'摘录')+'</span>')+'</span></button>'
}
async function clipRequest(mode){
  const response=await fetch('/api/clip-settings',{method:mode?'POST':'GET',cache:'no-store',credentials:'same-origin',mode:'same-origin',headers:{'x-notebook':'eden-v1','x-account-scope':scope,...(mode?{'Content-Type':'application/json'}:{})},body:mode?JSON.stringify({mode}):undefined,signal:AbortSignal.timeout?.(15000)});
  if(!response.ok||response.redirected)throw Error('settings');
  return response.json()
}
async function clipInfo(mode){
  if(loadingSettings)return;
  const show=(s,busy=false)=>{
    const example='<div class="clip-example">记到「周末计划」<br>周六去图书馆，出发前先还书。</div>';
    const help=s?.available?'<p>把想跟进的内容说给 ChatGPT，写明便签名。同名的自动便签会接着记。归档后停止追加。</p>'+example:
      '<p>粘贴选中的对话，给它一个标题。每行以「待办」或 [ ] 开头，就能生成可勾选的清单。</p>';
    const choices=[['highlights','整理重点','收录明确的决定、待办和指定摘录'],['marked','只收指定内容','仅整理你明确说要记下的内容'],['off','暂停整理','保留已有便签，不再自动新增']];
    const opts=choices.map(([key,label,desc])=>'<button class="clip-mode" data-act="clip-mode:'+key+'" aria-pressed="'+(s?.mode===key)+'" '+(busy?'disabled':'')+'><span><strong>'+label+'</strong><small>'+desc+'</small></span>'+(s?.mode===key?icon('check',20):'')+'</button>').join('');
    const status=s?.available?'<div class="clip-modes">'+opts+'</div><p class="mode-help">'+(s.checked?'最近检查于 '+date(s.checked,true)+'。':'')+'定时处理可检索的聊天，可能遗漏未收录的对话。暂停后下次检查会跳过聊天检索。</p>':
      (!cloud?'<div class="clip-cta">'+clipLogin()+'</div>':busy?'<p>正在读取整理设置…</p>':s?.failed?'<p>暂时读不到设置。检查网络后再试。</p><button class="text-button" data-act="clip-info">重试</button>':'<p>这个账号可以手动摘录和同步。登录本身不会授权读取对话。</p>');
    modal('聊天整理','<div id="chat-prefs">'+help+status+'<div class="dialog-actions"><button class="secondary" data-act="clip-add">摘录聊天</button><button class="primary" data-act="close">完成</button></div></div>',true)
  };
  if(!cloud){show(null);return}
  loadingSettings=true;show(clipStatus,true);
  try{
    clipStatus=await clipRequest(mode);
    if($('#dialog').open&&$('#chat-prefs'))show(clipStatus);
    if(clipStatus.waiting)store.sync()
  }catch{if($('#dialog').open&&$('#chat-prefs'))show({failed:true})}
  finally{loadingSettings=false}
}
function addClip(){
  if(tooLarge)return;
  modal('摘录聊天','<form id="clip-form"><label class="field">便签标题<input name="topic" placeholder="例如，周末计划" maxlength="80" autocomplete="off"></label>'+
    '<label class="field">对话内容<textarea class="copy-text" required name="excerpt" rows="6" maxlength="30000" placeholder="把想留下的内容粘贴在这里。&#10;用「待办」或 [ ] 开头可生成清单。"></textarea></label>'+
    '<label class="field">原对话链接（选填）<input name="link" type="url" placeholder="https://chatgpt.com/c/…" maxlength="150" autocomplete="off"></label>'+
    '<p class="mode-help">'+(cloud?'只保存你选中的文字，可在同一账号的其他设备查看。':'访客摘录暂存在此设备，登录后可选择导入。')+'</p><p id="clip-error" role="alert"></p>'+actions('存为便签')+'</form>',true);
  const form=$('#clip-form');
  form.onsubmit=e=>{
    e.preventDefault();
    const fields=new FormData(form),err=$('#clip-error');
    const text=fields.get('excerpt').trim(),url=fields.get('link').trim();
    if(!text){err.textContent='请粘贴需要保留的聊天内容';return}
    if(url&&!clipUrl(url)){err.textContent='请输入 chatgpt.com/c/ 开头的原对话网址，或留空';return}
    const lines=text.split(/\r?\n/);
    const title=fields.get('topic').trim()||lines[0].replace(/^[#* \-]+/,'').slice(0,36)||'聊天摘录';
    const html=lines.map(s=>{
      const task=/^(?:[-*]\s*)?(?:\[( |x|X)?\]\s*|待办[：:\s]+|☐\s*|☑\s*)(.+)$/.exec(s.trim());
      return task?'<p data-task="'+(task[1]?.toLowerCase()==='x'||s.includes('☑')?'1':'0')+'">'+esc(task[2])+'</p>':'<p>'+(esc(s)||'<br>')+'</p>'
    }).join('');
    const match=notes.find(id=>isChat(data[id])&&data[id].html===html&&data[id].title===title&&!data[id].trash&&!data[id].archive);
    const id=match||'n-'+engine.uuid();
    if(!match){
      const d=new Date(),day=[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
      const note=engine.empty({title,html,tags:['ChatGPT','摘录'],chat:{kind:'conversation',source:'手动摘录',date:day,url}});
      if(engine.bytes(note)>engine.MAX_BYTES){err.textContent='这条摘录太长，请分段保存';return}
      store.edit(id,note,100)
    }
    closeDialog();refresh();switchView('chat');openNote(id);toast(match?'这段内容已收录，已打开原便签':'已存入聊天便签');
  }
}

function exampleIds(){const starter=engine.demo();return notes.filter(id=>starter[id]&&!data[id].trash&&JSON.stringify(starter[id])===JSON.stringify(data[id]))}
function afterLogin(){
  if(firstRun&&view==='chat'&&!query&&!document.activeElement?.closest('#article')){refresh();chooseFirst();renderNav();renderList();renderEditor()}
  if(view==='chat'&&cloud)clipRequest().then(s=>{clipStatus=s;if(s.waiting)store.sync()}).catch(()=>{});
  if(firstRun&&!query&&view==='all'&&!document.activeElement?.closest('#article')){
    const id=notes.filter(k=>k.length>6&&inView(data[k],'all')).sort((a,b)=>data[b].updated-data[a].updated)[0];
    if(id)openNote(id);
  }
  firstRun=false;
  try{const wanted=Number(sessionStorage.getItem('eden.import.request'));sessionStorage.removeItem('eden.import.request');if(wanted && Date.now()-wanted<30*60*1000 && !$('#dialog').open && guestChoices().length) chooseGuest()}catch{}
}
function guestChoices(){
  return cloud ? engine.guestDrafts().filter(r=>!store.seen('n-local-'+r.op)) : []
}
function chooseGuest(){
  if(!cloud)return;
  const choices=guestChoices();
  if(!choices.length){closeDialog();toast('暂无新的访客笔记');return}
  modal('导入本机访客笔记','<form><p>选择你自己写的笔记，复制到 <b>'+esc(email)+'</b>。本机原文会保留，其他设备可在同步完成后查看所选内容。</p>'+
    '<div class="guest-list">'+choices.map((r,i)=>'<label><input type="checkbox" value="'+i+'"><span class="cut">'+esc(r.note.title||plain(r.note.html).slice(0,25)||blank)+'</span><small>'+date(r.note.updated)+'</small></label>').join('')+'</div>'+
    '<div class="dialog-actions"><button type="button" class="secondary" data-act="close">暂不导入</button><button class="primary" type="submit" disabled>导入所选</button></div></form>',true);
  const form=$('#dialog form'),submit=$('button[type="submit"]',form);
  form.onchange=()=>{const count=$('input:checked',form).length;submit.disabled=!count;submit.textContent=count?'导入 '+count+' 篇':'导入所选'};
  form.onsubmit=e=>{
    e.preventDefault();
    const chosen=$('input:checked',form).map(el=>choices[Number(el.value)]);
    if(!chosen.length)return;
    const added=[];
    for(const r of chosen){
      const id='n-local-'+r.op;
      if(store.seen(id))continue;
      let folderId='';
      if(r.folder?.name){
        folderId=folders.find(k=>data[k].name===r.folder.name);
        if(!folderId){
          folderId='f-'+engine.uuid();
          store.edit(folderId,{name:String(r.folder.name).slice(0,40),color:r.folder.color,created:Date.now()});refresh()
        }
      }
      const n={...r.note,html:clean(r.note.html),folder:folderId};
      if(engine.bytes(n)>engine.MAX_BYTES)continue;
      store.edit(id,n);
      added.push(id)
    }
    closeDialog();refresh();
    if(added.length){switchView(data[added[0]].archive?'archive':'all');openNote(added[0]);toast('已导入 '+added.length+' 篇笔记');store.sync()}
    else toast('没有可导入的新内容');
  }
}

function applyRemote(){
  if(composing){pendingRender=setTimeout(applyRemote,250);return}
  refresh();
  if(!data[active]||!inView(data[active])){chooseFirst();remotePending=true}
  renderNav();renderList();
  if(remotePending){renderEditor();remotePending=false}else renderBar();
}
function safeLink(v){
  try{const u=new URL(v);return ['http:','https:','mailto:'].includes(u.protocol)?u.href:''}catch{return ''}
}
function coverSrc(s){return s==='coast'?base+'coast.webp':/^data:image\/(jpeg|webp|png);base64,[a-zA-Z0-9+/]+=*$/.test(s)?s:''}
const goodTags=new Set('P BR DIV STRONG B EM I U S STRIKE DEL UL OL LI H1 H2 H3 BLOCKQUOTE A CODE MARK SPAN PRE HR'.split(' '));
function clean(html){
  const shell=document.createElement('template');shell.innerHTML=String(html);
  const output=document.createElement('div');
  function walk(node,parent,depth){
    if(node.nodeType===3){parent.append(document.createTextNode(node.data));return}
    if(node.nodeType!==1||depth>45||node.hasAttribute('data-tick')||['SCRIPT','STYLE','IFRAME','OBJECT','TEMPLATE','SVG','MATH'].includes(node.tagName))return;
    let target=parent;
    if(goodTags.has(node.tagName)){
      const tag=node.tagName==='SPAN'&&node.style.backgroundColor&&node.style.backgroundColor!=='transparent'?'mark':node.tagName.toLowerCase();
      if(tag!=='span' || node.style.fontWeight==='bold' || node.style.fontStyle==='italic'){
        target=document.createElement(tag==='span'?(node.style.fontWeight==='bold'?'b':'i'):tag);
        if(tag==='a'){
          const url=safeLink(node.getAttribute('href'));if(url){target.href=url;target.rel='noopener noreferrer';target.target='_blank'}
        }
        if((tag==='p'||tag==='div'||tag==='li')&&['0','1'].includes(node.dataset.task))target.dataset.task=node.dataset.task;
        parent.append(target);
      }
    }
    for(const child of node.childNodes)walk(child,target,depth+1);
  }
  for(const node of shell.content.childNodes)walk(node,output,0);
  return output.innerHTML;
}
const cache=new Map();
function plain(html){
  const box=document.createElement('template');box.innerHTML=html;
  return [...box.content.childNodes].map(x=>x.textContent).join('\n').trim()
}
function snippet(id,item){
  if(cache.get(id)?.html!==item.html)cache.set(id,{html:item.html,text:plain(item.html)});
  return cache.get(id).text;
}
const pad=n=>String(n).padStart(2,'0');
function date(ms,full=false){
  const d=new Date(ms), now=new Date(),mon=(d.getMonth()+1)+'月'+d.getDate()+'日';
  const clock=pad(d.getHours())+':'+pad(d.getMinutes());
  if(full)return d.getFullYear()+'年'+mon+'　'+clock;
  if(d.toDateString()===now.toDateString())return clock;
  now.setDate(now.getDate()-1);if(d.toDateString()===now.toDateString())return '昨天';
  return mon;
}
function refresh(){
  data=store.values();
  notes=Object.keys(data).filter(id=>id.startsWith('n-'));
  folders=Object.keys(data).filter(id=>id.startsWith('f-')).sort((a,b)=>data[a].created-data[b].created);
}
function inView(n,v=view){
  if(!n)return false;
  if(v==='trash')return n.trash;
  if(n.trash)return false;
  if(v==='archive')return n.archive;
  if(n.archive)return false;
  if(v==='chat')return isChat(n);
  if(v==='all')return true;if(v==='star')return n.star;if(v==='none')return !data[n.folder];
  return n.folder===v;
}
function matches(id){
  const n=data[id];if(!inView(n))return false;
  if(view==='chat'&&filter!=='all'){
    const {done,total}=totals(n);
    if(!total||((done===total)!==(filter==='done')))return false;
  }
  return !query || [n.title,snippet(id,n),data[n.folder]?.name||'',n.tags.join(' '),n.chat?.source||'']
    .join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase().replace(/^#/,''));
}
function results(){
  return notes.filter(matches).sort((a,b)=>{
    const n=data[a],m=data[b];
    return (+m.pin - +n.pin) || (sorting==='name'?n.title.localeCompare(m.title,'zh-Hans'):sorting==='old'?n.created-m.created:sorting==='created'?m.created-n.created:m.updated-n.updated);
  })
}
function chooseFirst(){active=results()[0]||'';set('active',active)}
function folder(id){
  return '<span class="folder-icon tone-'+(data[id]?.color??7)+'">'+icon('folder',18)+'</span><span class="cut">'+esc(data[id]?.name||kinds.none)+'</span>'
}
function init(){
  root.innerHTML='<aside id="rail"><div class="rail-top"><div class="logo"><img src="'+base+'mark.svg" alt="">Eden Notes</div>'+btn('close-nav','x','关闭菜单','mobile')+'</div>'+
    '<button class="primary add" data-act="new">'+icon('plus',21)+'新建笔记</button>'+
    '<nav id="navigation" aria-label="笔记分类"></nav><div class="scenery"></div>'+
    '<footer class="rail-bottom"><button data-act="settings">'+icon('settings',19)+'设置</button>'+btn('theme','moon','深色模式')+'</footer></aside>'+
    '<div id="shade" data-act="close-nav"></div>'+
    '<section id="collection"><header class="list-head">'+btn('nav','menu','笔记分类','mobile',22)+'<h1 class="cut" id="view-title"></h1>'+
    btn('sort','arrowDownWideNarrow','排序方式','sort',20)+btn('new','squarePen','新建笔记','mobile accent',21)+'</header>'+
    '<div class="search">'+icon('search',18)+'<input type="search" id="search" autocomplete="off" placeholder="搜索笔记" aria-label="搜索笔记" maxlength="180">'+
    '<kbd>'+(/Mac|iPhone|iPad/.test(navigator.platform)?'⌘ K':'Ctrl K')+'</kbd>'+btn('clear','x','清空搜索','clear',16)+'</div>'+
    '<div id="clip-tools" hidden></div><div id="list"></div><div id="small-login"></div></section>'+
    '<main id="note"><header id="bar"></header><div id="scroll"><div id="article"></div></div></main>'+
    '<div id="pop" hidden></div><dialog id="dialog"></dialog><div id="toast" role="status" aria-live="polite" hidden></div>'+
    '<input hidden type="file" id="pick-cover" accept="image/jpeg,image/png,image/webp"><input hidden type="file" id="pick-import" accept=".txt,.md,.json,text/plain,application/json">';
  theme(get('theme','light')); font(get('font','normal'));
  store.start();refresh();if(!matches(active)){chooseFirst()}
  renderNav();renderList();renderEditor();
  $('#search').addEventListener('input',e=>{query=e.target.value.trim();renderList();if(!matches(active)) {chooseFirst();renderEditor()}renderList()});
  $('#search').addEventListener('keydown',e=>{if(e.key==='Enter'&&results()[0])openNote(results()[0]);if(e.key==='Escape')clearSearch()});
  $('#pick-cover').onchange=importCover;$('#pick-import').onchange=importNotes;
  $('#dialog').addEventListener('click',e=>{if(e.target===$('#dialog'))closeDialog()});
  $('#dialog').addEventListener('close',()=>{document.body.classList.remove('modal-open');previousFocus?.focus?.({preventScroll:true})});
  $('#list').addEventListener('contextmenu',e=>{
    const node=e.target.closest('[data-note]');if(!node)return;e.preventDefault();selectForMenu(node.dataset.note);more(node,e);
  });
  if(mq.matches&&active&&view!=='chat')root.classList.add('on-note');
  mq.addEventListener('change',()=>{root.classList.remove('drawer','focused');if(active)root.classList.add('on-note')});
  narrow.addEventListener('change',()=>root.classList.remove('drawer','compact'));
  window.addEventListener('resize',()=>{hidePop();resizeTitle()});
  window.addEventListener('keydown',keyCommands);
  document.addEventListener('click',click);
  document.addEventListener('pointerdown',e=>{
    if(!e.target.closest('#pop'))hidePop();
    if(e.target.closest('#tools,#pop .format'))e.preventDefault();
  });
  document.addEventListener('selectionchange',trackRange);
  window.addEventListener('beforeunload',e=>{if(tooLarge){e.preventDefault();e.returnValue=true}});
  document.addEventListener('scroll',e=>{if(!e.target.closest?.('#pop'))hidePop()},true);
  window.addEventListener('pageshow',e=>{if(e.persisted&&cloud)location.reload()});
}
function theme(t){
  document.documentElement.dataset.theme=t;set('theme',t);
  const button=$('#rail [data-act="theme"]');if(!button)return;
  button.innerHTML=icon(t==='dark'?'sun':'moon',19);
  button.title=t==='dark'?'浅色模式':'深色模式';button.setAttribute('aria-label',button.title);
}
function font(v){document.documentElement.dataset.font=v;set('font',v)}
function renderNav(){
  const item=(v,i,label)=>'<div class="nav-row '+(view===v?'chosen':'')+'"><button data-view="'+v+'" '+(v===view?'aria-current="page"':'')+'>'+
    (i?icon(i,19)+'<span class="cut">'+label+'</span>':folder(v))+'<span class="count">'+notes.filter(n=>inView(data[n],v)).length+'</span></button>'+
    (v.startsWith('f-')?btn('manage:'+v,'ellipsis','管理'+data[v].name,'manage',17):'')+'</div>';
  $('#navigation').innerHTML='<div class="nav-group">'+[['all','files'],['chat','messages'],['star','star'],['archive','archive'],['trash','trash2']].map(([v,i])=>item(v,i,kinds[v])).join('')+
    '</div><div class="folder-heading">文件夹'+btn('folder-new','plus','新建文件夹','',18)+'</div><div class="nav-group folders">'+
    folders.map(f=>item(f)).join('')+(notes.some(n=>inView(data[n],'none'))?item('none','folder',kinds.none):'')+'</div>';
  $('#view-title').textContent=kinds[view]||data[view]?.name||kinds.all;
}
function renderList(){
  clipToolbar();
  $('#search').placeholder=view==='chat'?'搜索聊天便签':'搜索笔记';
  $('.search').classList.toggle('filled',!!$('#search').value);
  const r=results(),pins=r.filter(id=>data[id].pin),others=r.filter(id=>!data[id].pin);
  function row(id){
    if(isChat(data[id]))return clipPreview(id,data[id]);
    const n=data[id],f=data[n.folder],preview=snippet(id,n).replace(/\s+/g,' ').slice(0,130);
    return '<button data-note="'+id+'" class="note-row '+(id===active?'selected':'')+'" '+(id===active?'aria-current="true"':'')+'>'+
      '<span class="row-top"><strong class="cut">'+esc(n.title||blank)+'</strong>'+(n.star?icon('star',16):'')+'</span>'+
      '<span class="preview cut">'+esc(preview||'暂无内容')+'</span><span class="row-foot">'+
      '<time>'+date(n.updated)+'</time><span class="small-dot"></span><span class="folder-label tone-'+(f?.color??7)+'">'+icon('folder',14)+'<span class="cut">'+esc(f?.name||kinds.none)+'</span></span></span></button>'
  }
  const group=(name,ids,i='')=>ids.length?'<div class="list-label">'+(i?icon(i,14):'')+name+'</div>'+ids.map(row).join(''):'';
  if(view==='chat'&&!query&&!r.length){$('#list').innerHTML=clipEmpty(true);return}
  const header=view==='trash'&&r.length?'<button class="trash-empty" data-act="empty-trash">清空回收站</button>':'';
  $('#list').innerHTML=header+(r.length?group('置顶',pins,'pin')+group(query?'搜索结果':sorting==='updated'?'最近编辑':sorting==='created'?'最近创建':sorting==='old'?'最早创建':'按标题',others):
    '<div class="empty-list">'+icon(query?'search':'notebookPen',32)+'<b>'+(query?'没有找到匹配的笔记':view==='trash'?'回收站是空的':'这里还没有笔记')+'</b>'+
    '<button data-act="'+(query?'clear':'new')+'">'+(query?'清空搜索':'新建笔记')+'</button></div>');
}
function renderStatus(){
  const s=$('#sync');if(!s)return;
  let id='checkCheck',text='已存本机',tip='笔记仅保存在此浏览器',warn=false,action='settings';
  if(cloud){
    id='cloudCheck';text='已同步';tip='已保存到云端，点击立即同步';action='sync';
    if(!state.initialized||state.dirty){id='refreshCw';text=state.syncing?'同步中…':'待同步';tip='正在保存到云端'}
    if(state.unavailable){id='cloudOff';warn=true;text=state.error==='login'?'重新登录':'同步暂停';tip='点此重试，编辑暂存于本机';if(state.error==='login')action='login-again'}
  }
  if(!state.localOK && (!cloud||state.dirty)){id='circleAlert';text='未能保存';warn=true;tip='浏览器空间不足，请先导出备份';action='settings'}
  if(tooLarge){warn=true;id='circleAlert';text='内容过大';tip='请缩短笔记再保存'}
  s.innerHTML=icon(id,17)+'<span>'+text+'</span>';s.dataset.act=action;s.title=tip;s.className='save'+(warn?' warn':'');
}
function renderBar(){
  const n=data[active],focus=root.classList.contains('focused');
  const sync='<button id="sync"></button>';
  const signin='<a class="login" href="'+esc(view==='chat'?chatLogin:login)+'" target="_top" data-signin>'+icon('cloud',17)+'登录同步</a>';
  const shortChat=view==='chat'?'<button data-view="all">'+icon('files',17)+'全部笔记</button>':'<button data-view="chat">'+icon('messages',17)+'聊天便签</button>';
  $('#small-login').innerHTML=shortChat+(cloud?'<button data-act="settings">'+icon('cloudCheck',17)+'同步与设置</button>':signin);
  $('#bar').innerHTML=btn('back','chevronLeft','返回笔记列表','back',23)+
    btn('panel',root.classList.contains('compact')?'panelLeftOpen':'panelLeft','切换侧栏','panel',20)+
    (n?'<button class="move" data-act="move" '+(n.trash?'disabled':'')+'>'+folder(n.folder)+icon('chevronDown',14)+'</button>':'')+
    '<div class="right-actions">'+sync+(!cloud?signin:'')+
    (n?divider+btn('star','star',n.star?'取消星标':'添加星标',n.star?'starred':'',20)+
    btn('focus',focus?'minimize2':'maximize2',focus?'退出专注模式':'专注模式','expand',19)+
    btn('new','squarePen','新建笔记','quick-new accent',19)+btn('more','ellipsis','更多操作','',21):'')+'</div>';
  renderStatus();
}
const formats=[
  ['bold','bold','加粗'],['italic','italic','斜体'],['underline','underline','下划线'],['strikeThrough','strikethrough','删除线'],['highlight','highlighter','荧光笔'],null,
  ['insertUnorderedList','list','项目列表'],['insertOrderedList','listOrdered','编号列表'],['checklist','squareCheckBig','待办清单'],null,
  ['quote','quote','引用'],['link','link2','插入链接'],['cover','image','更换封面'],null,['undo','undo2','撤销'],['redo','redo2','重做']
];
function toolbar(){
  return '<div id="tools" role="toolbar" aria-label="文本格式"><button data-act="format" class="paragraph"><span>正文</span>'+icon('chevronDown',15)+'</button>'+divider+
    formats.map(t=>t?btn('fmt:'+t[0],t[1],t[2],'',18):divider).join('')+btn('more-formats','ellipsis','其他格式','more-fmt',19)+'</div>'
}
function renderEditor(){
  renderBar();lastRange=null;$('#scroll').scrollTop=0;
  const n=data[active],article=$('#article');
  if(!n){
    if(view==='chat'&&!query){article.innerHTML=clipEmpty(false);return}
    article.innerHTML='<div class="empty"><img src="'+base+'mark.svg" alt=""><h2>'+(query?'没有找到笔记':'写下此刻的想法')+'</h2><button class="primary" data-act="new">'+icon('plus',18)+'新建笔记</button></div>';return
  }
  const picture=coverSrc(n.cover);
  article.innerHTML=(n.trash?'<div class="notice">此笔记已移至回收站<button data-act="restore">恢复笔记</button></div>':'')+
    (isChat(n)?chatHeader(n):'')+
    (n.cover?'<div class="hero '+(picture?'':'texture '+esc(n.cover))+'">'+(picture?'<img alt="" src="'+picture+'">':'')+
      (!n.trash?'<button data-act="cover">'+icon('image',15)+'更换封面</button>':'')+'</div>':'')+
    '<textarea id="title" rows="1" maxlength="260" aria-label="笔记标题" placeholder="'+blank+'" '+(n.trash?'readonly':'')+'></textarea>'+
    '<div class="metadata"><span class="date">'+icon('calendarDays',16)+'<time>'+date(n.updated,true)+'</time></span>'+divider+
    '<button class="tags" data-act="tags" '+(n.trash?'disabled':'')+' aria-label="编辑标签">'+(n.tags.length?n.tags.map((tag,i)=>'<span class="tag tone-'+(i%2?2:0)+'"># '+esc(tag)+'</span>').join(''):icon('tag',15)+'添加标签')+'</button></div>'+
    (n.trash?'':toolbar())+'<div id="body" role="textbox" aria-label="笔记正文" aria-multiline="true" spellcheck="false" contenteditable="'+(!n.trash)+'" data-placeholder="开始写点什么…">'+clean(n.html)+'</div>'+
    '<div class="wordline"><span id="words"></span><span>'+date(n.created,true)+' 创建</span></div>';
  const title=$('#title'),body=$('#body');
  title.value=n.title;resizeTitle();requestAnimationFrame(resizeTitle);
  hydrate(body);wordcount();
  title.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();goBody(true)}});
  title.addEventListener('input',()=>{resizeTitle();saveText()});
  body.addEventListener('input',()=>{if(!composing){hydrate(body);saveText()}});
  body.addEventListener('keydown',editKeys);
  body.addEventListener('paste',e=>{e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'))});
  body.addEventListener('drop',e=>{e.preventDefault();toast('可用工具栏中的图片按钮更换封面')});
  for(const node of [title,body]){
    node.addEventListener('compositionstart',()=>{composing=true});
    node.addEventListener('compositionend',()=>{composing=false;saveText()});
  }
}
function resizeTitle(){const t=$('#title');if(t){t.style.height='auto';t.style.height=t.scrollHeight+'px'}}
function wordcount(){if($('#words'))$('#words').textContent=[...$('#body').innerText.replace(/\s/g,'')].length+' 字'}
function saveText(){
  firstRun=false;if(composing||!data[active]||data[active].trash||!$('#body'))return;
  const n={...data[active],title:$('#title').value.replace(/[\n\r]+/g,' '),html:clean($('#body').innerHTML),updated:Date.now()};
  wordcount();
  if(engine.bytes(n)>engine.MAX_BYTES){if(!tooLarge)toast('笔记过大，请删减文字或更换更小的封面');tooLarge=true;renderStatus();return}
  tooLarge=false;
  store.edit(active,n);data[active]=n;
  $('.date time').textContent=date(n.updated,true);
  if(isChat(n)){
    const {done,total}=totals(n),meter=$('#clip-meter');
    if(meter)meter.innerHTML=total?'<meter value="'+done+'" max="'+total+'" aria-label="待办进度"></meter>'+done+' / '+total+' 完成':'';
  }
  renderList();
}
function clearSearch(){query='';$('#search').value='';if(!matches(active)){chooseFirst();renderEditor()}renderList()}
function openNote(id){
  firstRun=false;if(!data[id]||tooLarge)return;
  root.classList.add('on-note');root.classList.remove('drawer');
  active=id;set('active',id);renderList();renderEditor();
}
function selectForMenu(id){if(id!==active)openNote(id)}
function switchView(v){
  firstRun=false;if(tooLarge)return;
  filter='all';view=v;query='';
  if(location.protocol==='https:'||location.protocol==='http:'){
    const url=new URL(location.href);
    if(v==='chat')url.searchParams.set('view','chat');else url.searchParams.delete('view');
    if(url.hash==='#chat')url.hash='';
    history.replaceState(history.state,'',url)
  }
  $('#search').value='';root.classList.remove('drawer','on-note','focused');chooseFirst();renderNav();renderList();renderEditor();$('#list').scrollTop=0
}
function newNote(){
  if(view==='chat'){addClip();return}
  if(tooLarge)return;
  const id='n-'+engine.uuid();
  const f=view.startsWith('f-')?view:'';
  if(!f&&view!=='star'&&view!=='none')view='all';
  store.edit(id,engine.empty({folder:f,star:view==='star'}));
  query='';$('#search').value='';refresh();renderNav();openNote(id);$('#list').scrollTop=0;$('#title').focus()
}
function changeNote(patch,msg='',undo=false){
  if(tooLarge||!data[active])return;
  const id=active,old=data[id], priorView=view;
  store.edit(id,patch===null?null:{...old,...patch},100);
  refresh();if(!matches(active)){
    chooseFirst();if(!active)root.classList.remove('on-note');
  }
  renderNav();renderList();renderEditor();
  if(msg)toast(msg,undo?()=>{store.edit(id,old);refresh();switchView(priorView);openNote(id)}:null);
}

function hydrate(area){
  for(const tick of $$('[data-tick]',area))if(!tick.parentElement.matches('[data-task]'))tick.remove();
  for(const p of $$('[data-task]',area)){
    let box=$(':scope > [data-tick]',p);
    if(!box){box=document.createElement('span');box.dataset.tick='';box.contentEditable='false';box.setAttribute('role','checkbox');box.tabIndex=0;p.prepend(box)}
    box.setAttribute('aria-checked',p.dataset.task==='1'?'true':'false');box.setAttribute('aria-label',p.textContent.trim()||'待办事项');
  }
}
function toggleTask(box){
  if(data[active]?.trash)return;
  const p=box.closest('[data-task]');if(!p)return;
  p.dataset.task=p.dataset.task==='1'?'0':'1';hydrate($('#body'));saveText()
}
function caret(target,start=false){
  if(!target)return;
  const r=document.createRange();r.selectNodeContents(target);
  if(start&&target.firstChild?.hasAttribute?.('data-tick'))r.setStartAfter(target.firstChild);
  r.collapse(start);const s=getSelection();s.removeAllRanges();s.addRange(r);
}
function goBody(start=false){
  const body=$('#body');body.focus();
  caret(start&&body.firstElementChild||body,start);trackRange();
}
function trackRange(){
  const s=getSelection(),body=$('#body');
  if(!body||!s.rangeCount||!body.contains(s.anchorNode)||!body.contains(s.focusNode))return;
  lastRange=s.getRangeAt(0).cloneRange();
  const block=currBlock();
  if(!$('#tools'))return;
  const tag=block?.tagName;
  $('#tools .paragraph span').textContent=({H1:'大标题',H2:'小标题',H3:'子标题',BLOCKQUOTE:'引用'})[tag]||'正文';
  for(const cmd of ['bold','italic','underline','strikeThrough','insertUnorderedList','insertOrderedList','checklist','quote']){
    const b=$('[data-act="fmt:'+cmd+'"]');
    b?.classList.toggle('pressed',cmd==='checklist'?!!block?.hasAttribute('data-task'):cmd==='quote'?tag==='BLOCKQUOTE':document.queryCommandState(cmd));
  }
}
function currBlock(){
  let e=getSelection()?.anchorNode;if(!e)return;
  if(e.nodeType===3)e=e.parentElement;
  const p=e.closest('p,div,h1,h2,h3,li,blockquote,pre');return p&&p.id!=='body'&&$('#body')?.contains(p)?p:null;
}
function recover(){
  const body=$('#body'),r=lastRange?.cloneRange();
  if(r&&body.contains(r.startContainer)){
    body.focus({preventScroll:true});const s=getSelection();s.removeAllRanges();s.addRange(r)
  }else goBody()
}
function editKeys(e){
  if(e.isComposing||composing)return;
  if(e.target.closest('[data-tick]')&&[' ','Enter'].includes(e.key)){e.preventDefault();toggleTask(e.target);return}
  const p=currBlock();if(!p?.hasAttribute('data-task'))return;
  if(e.key==='Enter'&&!e.shiftKey){
    e.preventDefault();
    if(e.metaKey||e.ctrlKey){toggleTask($('[data-tick]',p));return}
    if(!p.textContent.trim()){p.removeAttribute('data-task');p.innerHTML='<br>';caret(p,true)}
    else{
      const range=getSelection().getRangeAt(0);
      if(!p.contains(range.endContainer))return;
      range.deleteContents();range.setEnd(p,p.childNodes.length);
      const el=document.createElement(p.tagName==='LI'?'li':'p');el.dataset.task='0';
      el.append(range.extractContents());if(!el.textContent)el.innerHTML='<br>';
      p.after(el);hydrate($('#body'));caret(el,true);el.scrollIntoView({block:'nearest'})
    }
    saveText()
  }
  if(e.key==='Backspace'&&getSelection().isCollapsed){
    const r=getSelection().getRangeAt(0).cloneRange();r.setStart(p,0);
    if(!r.toString()){e.preventDefault();p.removeAttribute('data-task');hydrate($('#body'));caret(p,true);saveText()}
  }
}
function command(cmd,source){
  if(!data[active]||data[active].trash)return;
  if(cmd==='cover'){coverPicker();return}
  if(cmd==='link'){
    
    const selected=getSelection()?.toString()||'';
    form('插入链接','网址',selected.startsWith('https://')?selected:'',v=>{
      const url=safeLink(v);if(!url){toast('请输入完整的 http 或 https 网址');return}
      recover();
      if(getSelection().isCollapsed)document.execCommand('insertHTML',false,'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(url)+'</a>');
      else document.execCommand('createLink',false,url);
      const b=$('#body');$$('a',b).forEach(a=>{a.target='_blank';a.rel='noopener noreferrer'});
      saveText()
    },'https://…',1200);return
  }
  recover();
  document.execCommand('defaultParagraphSeparator',false,'p');
  const block=currBlock();
  if(cmd==='checklist'){
    let p=block;
    if(!p||!['P','DIV','LI'].includes(p.tagName)){
      if(!$('#body').textContent){$('#body').innerHTML='<p><br></p>';p=$('#body p');caret(p,true)}
      else{document.execCommand('formatBlock',false,'p');p=currBlock()}
    }
    if(p){
      if(p.hasAttribute('data-task'))p.removeAttribute('data-task');else p.dataset.task='0';
      hydrate($('#body'));caret(p)
    }
  }else if(cmd==='highlight'){
    const sel=getSelection();const parent=sel.anchorNode?.nodeType===3?sel.anchorNode.parentElement:sel.anchorNode;
    if(parent?.closest('mark')){
      const m=parent.closest('mark');m.replaceWith(...m.childNodes)
    }else{
      document.execCommand('hiliteColor',false,'#fff1ae')
    }
  }else if(cmd==='quote'||cmd.startsWith('block-')){
    if(block?.hasAttribute('data-task')){block.removeAttribute('data-task');hydrate($('#body'))}
    document.execCommand('formatBlock',false,cmd==='quote'?(block?.tagName==='BLOCKQUOTE'?'p':'blockquote'):cmd.slice(6))
  }else document.execCommand(cmd,false,null);
  hydrate($('#body'));trackRange();saveText();
}
function keyCommands(e){
  if(e.isComposing||composing||$('#dialog').open)return;
  const mod=e.ctrlKey||e.metaKey;
  if(mod && e.key.toLowerCase()==='k'){e.preventDefault();root.classList.remove('on-note','focused','drawer');$('#search').focus();$('#search').select()}
  if(mod && e.key.toLowerCase()==='s'){e.preventDefault();if(cloud)store.sync();else toast(state.localOK?'已保存到本机':'请先导出备份')}
  if(mod && e.key==='Enter'&&!currBlock()?.hasAttribute('data-task')){e.preventDefault();newNote()}
  if(e.key==='Escape'){
    if(!$('#pop').hidden){hidePop();return}
    if(root.classList.contains('drawer'))root.classList.remove('drawer');
    else if(root.classList.contains('focused')){root.classList.remove('focused');renderBar()}
    else if(mq.matches)root.classList.remove('on-note')
  }
}
function toast(msg,undo=null){
  const t=$('#toast');if(!t)return;
  clearTimeout(toastTimer);t.hidden=false;toastAction=undo;
  t.innerHTML='<span>'+esc(msg)+'</span>'+(undo?'<button data-act="undo-change">撤销</button>':'');
  toastTimer=setTimeout(()=>{t.hidden=true;toastAction=null},undo?6000:3500);
}
function hidePop(){$('#pop').hidden=true}
function item(act,id,label,extra=''){
  return '<button class="menu-item '+extra+'" data-act="'+esc(act)+'">'+(id?icon(id,17):'')+'<span class="cut">'+esc(label)+'</span></button>';
}
function pop(anchor,html,ev){
  const p=$('#pop');p.innerHTML=html;p.hidden=false;
  const r=anchor.getBoundingClientRect(),left=ev?ev.clientX:r.left,top=ev?ev.clientY:r.bottom+5;
  p.style.left=Math.max(8,Math.min(left,innerWidth-p.offsetWidth-10))+'px';
  p.style.top=Math.max(8,top+p.offsetHeight>innerHeight-10?(ev?innerHeight-p.offsetHeight-10:Math.min(innerHeight-p.offsetHeight-10,r.top-p.offsetHeight-5)):top)+'px';
}
function more(anchor,ev){
  const n=data[active];if(!n)return;
  let html=n.trash?item('restore','rotateCcw','恢复笔记')+item('destroy','trash2','永久删除','danger'):
    item('pin',n.pin?'pinOff':'pin',n.pin?'取消置顶':'置顶笔记')+
    item('move','folderInput','移动到文件夹')+
    item('tags','tag','编辑标签')+
    item('cover','image',n.cover?'更换封面':'添加封面')+
    item('duplicate','copyPlus','创建副本')+'<hr>'+
    item('copy','copy','复制纯文本')+
    item('download','fileDown','下载文本文件')+item('print','printer','打印 / 保存 PDF')+'<hr>'+
    item('archive',n.archive?'archiveRestore':'archive',n.archive?'取消归档':'归档笔记')+item('trash','trash2','移至回收站','danger');
  pop(anchor,html,ev)
}
function modal(title,html,wide=false){
  hidePop();
  const d=$('#dialog');if(!d.open)previousFocus=document.activeElement;
  d.className=wide?'wide':'';
  d.innerHTML='<div class="dialog-inner"><header><h2>'+esc(title)+'</h2>'+btn('close','x','关闭窗口')+'</header>'+html+'</div>';
  if(!d.open)d.showModal();document.body.classList.add('modal-open');
}
function closeDialog(){$('#dialog').close()}
function actions(label,danger=false){
  return '<div class="dialog-actions"><button type="button" class="secondary" data-act="close">取消</button><button class="primary '+(danger?'destructive':'')+'" type="submit">'+esc(label)+'</button></div>'
}
function confirmAction(title,text,action,handler,danger=false){
  modal(title,'<form><p>'+esc(text)+'</p>'+actions(action,danger)+'</form>');
  $('#dialog form').onsubmit=e=>{e.preventDefault();closeDialog();handler()}
}
function form(title,label,value,callback,placeholder='',limit=60,colors=-1){
  modal(title,'<form><label class="field">'+esc(label)+'<input id="entry" maxlength="'+limit+'" placeholder="'+esc(placeholder)+'" value="'+esc(value)+'" autocomplete="off" '+(title!=='编辑标签'?'required':'')+'></label>'+
    (colors>=0?'<div class="swatches">'+tones.map((name,i)=>'<label class="tone-'+i+'"><input type="radio" aria-label="'+name+'色" name="color" value="'+i+'" '+(colors===i?'checked':'')+'><span></span></label>').join('')+'</div>':'')+
    actions('确定')+'</form>');
  const input=$('#entry');input.focus();input.select();
  $('#dialog form').onsubmit=e=>{e.preventDefault();let v=input.value.trim();if(!v&&input.required)return;
    const col=Number($('#dialog input:checked')?.value||0);closeDialog();callback(v,col)}
}
function editFolder(id){
  const f=data[id];
  form(f?'编辑文件夹':'新建文件夹','文件夹名称',f?.name||'',(v,color)=>{
    if(folders.some(k=>k!==id&&data[k].name===v)){toast('已有同名文件夹');return}
    const key=id||'f-'+engine.uuid();
    store.edit(key,{name:v,color,created:f?.created||Date.now()});refresh();renderNav();renderList();renderBar();
    if(!id)switchView(key);
  },'例如，旅行日记',32,f?.color??folders.length%8)
}
function movePicker(){
  modal('移动到文件夹','<div class="chooser">'+[...folders,''].map(id=>
    '<button data-act="place:'+id+'">'+folder(id)+(data[active].folder===id?icon('check',17):'')+'</button>').join('')+'</div>');
}
function coverPicker(){
  modal('选择封面','<div class="covers">'+['coast','sky','dawn','garden'].map((kind,i)=>
    '<button data-act="picture:'+kind+'"><span class="texture '+kind+'">'+(i?'':'<img alt="" src="'+base+'coast.webp">')+'</span>'+['镰仓海岸','晴朗午后','落日余晖','雨后山林'][i]+'</button>').join('')+
    '</div><div class="chooser">'+item('upload-cover','upload','从设备选择图片')+(data[active].cover?item('picture:','x','移除封面'):'')+'</div>');
}
async function importCover(e){
  const f=e.target.files[0];e.target.value='';if(!f)return;
  const id=active;
  try{
    if(f.size>24000000||!['image/png','image/jpeg','image/webp'].includes(f.type))throw Error();
    const bitmap=await createImageBitmap(f);
    const c=document.createElement('canvas');c.width=Math.min(1400,bitmap.width);c.height=Math.round(c.width/3.6);
    const w=Math.min(bitmap.width,bitmap.height*3.6),h=w/3.6;
    c.getContext('2d').drawImage(bitmap,(bitmap.width-w)/2,(bitmap.height-h)/2,w,h,0,0,c.width,c.height);
    bitmap.close();let src=c.toDataURL('image/jpeg',.8);if(src.length>410000)src=c.toDataURL('image/jpeg',.56);
    if(id!==active)return;
    if(engine.bytes({...data[id],cover:src})>engine.MAX_BYTES){toast('图片太大，请选择更小的封面');return}
    changeNote({cover:src},'封面已更新')
  }catch{toast('请选择小于 24 MB 的 JPG、PNG 或 WebP 图片')}
}
function settings(){
  modal('设置','<div class="pref-block"><h3>账号与同步</h3>'+
    (cloud?'<div class="account">'+icon('cloudCheck',22)+'<strong class="cut">'+esc(email)+'</strong></div><p>同一个 ChatGPT 账号下的笔记会自动同步。断网时，修改暂存在此浏览器，恢复联网后重试。</p><div class="pref-actions"><button data-act="sync" class="secondary">立即同步</button><button class="text-button" data-act="logout">退出登录</button></div>'+(guestChoices().length?'<button class="guest-action" data-act="guest-select">'+icon('upload',16)+'导入本机访客笔记</button>':''):
    '<p>当前为访客模式，内容仅保存在此浏览器。登录后，手机和电脑可同步同一账号下的笔记。登录后可选择导入这台设备上写的访客笔记。</p><a class="primary" href="'+esc(login)+'" target="_top" data-signin>'+icon('cloud',18)+'使用 ChatGPT 登录</a>')+
    '</div><div class="pref-block"><div class="chooser">'+item('clip-info','messages','聊天便签与自动整理')+'</div></div><div class="pref-block"><h3>阅读与编辑</h3><div class="prefs"><span>正文字号</span><div class="segments">'+['small','normal','large'].map((v,i)=>'<button class="'+(document.documentElement.dataset.font===v?'selected':'')+'" data-act="font:'+v+'">'+['小','中','大'][i]+'</button>').join('')+'</div></div>'+
    '<div class="prefs">深色模式<button class="toggle" data-act="theme" role="switch" aria-label="深色模式" aria-checked="'+(document.documentElement.dataset.theme==='dark')+'"></button></div></div>'+
    '<div class="pref-block"><h3>数据备份</h3><div class="chooser">'+item('export','download','导出全部笔记（JSON）')+item('import','upload','导入备份或文本文件')+'</div></div>'+
    (exampleIds().length?'<div class="pref-block"><div class="chooser">'+item('remove-examples','archive','收起未修改的示例笔记')+'</div></div>':'')+
    '<div class="pref-block shortcut"><h3>快捷键</h3><p>搜索笔记 <kbd>Ctrl / ⌘ K</kbd></p><p>新建笔记 <kbd>Ctrl / ⌘ Enter</kbd></p></div>',true);
}
function saveFile(name,text,type){
  const url=URL.createObjectURL(new Blob([text],{type}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
}
function backup(){
  const d=new Date();
  saveFile('Eden-Notes-'+d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'.json',JSON.stringify({app:'eden-notes',version:1,items:data},null,2),'application/json')
}
async function importNotes(e){
  const f=e.target.files[0];e.target.value='';if(!f)return;
  try{
    if(f.size>15000000)throw Error();
    const text=await f.text(),add=[];
    if(!/\.json$/i.test(f.name)){
      const note=engine.empty({title:f.name.replace(/\.[^.]+$/,'').slice(0,250),html:text.split(/\r?\n/).map(t=>'<p>'+(esc(t)||'<br>')+'</p>').join('')});
      if(engine.bytes(note)>engine.MAX_BYTES)throw Error();
      add.push(['n-'+engine.uuid(),note]);
    }else{
      const pack=JSON.parse(text);if(pack.app!=='eden-notes'||pack.version!==1||!pack.items)throw Error();
      const mapping=new Map(),examples=engine.demo();
      for(const [id,f] of Object.entries(pack.items))if(id.startsWith('f-')){
        const match=folders.find(k=>data[k].name===f.name),key=match||'f-'+engine.uuid();
        mapping.set(id,key);if(!match)add.push([key,{name:String(f.name).slice(0,50),created:Date.now(),color:Number.isInteger(f.color)&&f.color>=0&&f.color<8?f.color:0}])
      }
      for(const [id,n] of Object.entries(pack.items))if(id.startsWith('n-')){
        if(JSON.stringify(data[id])===JSON.stringify(n)||JSON.stringify(examples[id])===JSON.stringify(n))continue;
        const rec=engine.empty({chat:clipMeta(n.chat),title:String(n.title).slice(0,260),html:clean(n.html),folder:mapping.get(n.folder)||'',
          star:!!n.star,pin:!!n.pin,archive:!!n.archive,trash:!!n.trash,tags:Array.isArray(n.tags)?n.tags.slice(0,15).map(t=>String(t).slice(0,35)):[],
          cover:typeof n.cover==='string'&&(coverSrc(n.cover)||['sky','dawn','garden'].includes(n.cover))?n.cover:'',
          created:Number.isSafeInteger(n.created)&&n.created>0&&n.created<8640000000000000?n.created:Date.now()});
        if(engine.bytes(rec)>engine.MAX_BYTES)throw Error();
        add.push(['n-'+engine.uuid(),rec]);
      }
    }
    if(!add.length){toast('没有需要导入的新内容');return}
    const count=add.filter(([id])=>id.startsWith('n-')).length;
    confirmAction('导入笔记','将新增 '+count+' 篇笔记和 '+(add.length-count)+' 个文件夹。现有笔记会保留。','导入',()=>{
      add.forEach(([id,n])=>store.edit(id,n));refresh();switchView('all');
      const note=add.find(([id,n])=>id.startsWith('n-')&&!n.trash&&!n.archive);if(note)openNote(note[0]);toast('已导入 '+count+' 篇笔记')
    })
  }catch{toast('导入失败，请检查文件格式或大小')}
}
function plainNote(){
  const n=data[active],body=$('#body').cloneNode(true);
  $$('[data-task]',body).forEach(p=>p.prepend(p.dataset.task==='1'?'[x] ':'[ ] '));
  $$('li',body).forEach((p,i)=>p.prepend(p.parentElement.tagName==='OL'?(i+1)+'. ':'• '));
  $$('p,h1,h2,h3,div,li,blockquote,br',body).forEach(p=>p.after('\n'));
  return (n.title||blank)+'\n\n'+body.textContent.trim()
}
async function copyText(){
  const text=plainNote();
  try{await navigator.clipboard.writeText(text);toast('笔记已复制')}
  catch{modal('复制笔记','<textarea class="copy-text" readonly></textarea>');$('.copy-text').value=text;$('.copy-text').select()}
}

function click(e){
  const el=e.target.closest('button,[data-act],[data-signin],[data-tick],a');if(!el)return;
  if(el.hasAttribute('data-signin')){
    if(!cloud&&store.changed()){
      try{sessionStorage.setItem('eden.import.request',String(Date.now()))}catch{}
    }
    return
  }
  if(el.hasAttribute('data-tick')){e.preventDefault();toggleTask(el);return}
  if(el.matches('#body a')){
    e.preventDefault();const url=safeLink(el.href);if(!url)return;
    modal('笔记链接','<p class="url">'+esc(url)+'</p><div class="dialog-actions"><button data-act="unlink" class="secondary">移除链接</button><a class="primary" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">打开链接</a></div>');
    $('[data-act="unlink"]').onclick=()=>{el.replaceWith(...el.childNodes);saveText();closeDialog()};return
  }
  if(el.dataset.view){switchView(el.dataset.view);return}
  if(el.dataset.note){openNote(el.dataset.note);return}
  if(!el.dataset.act)return;
  const [action,arg]=el.dataset.act.split(':'),n=data[active];
  hidePop();
  switch(action){
    case 'clip-add':addClip();break;
    case 'clip-filter':filter=arg;chooseFirst();renderList();renderEditor();break;
    case 'clip-info':clipInfo();break;
    case 'clip-mode':if(clipStatus?.mode!==arg)clipInfo(arg);break;
    case 'nav':root.classList.add('drawer');break;
    case 'close-nav':root.classList.remove('drawer');break;
    case 'back':root.classList.remove('on-note','focused');break;
    case 'panel':root.classList.toggle(narrow.matches?'drawer':'compact');renderBar();break;
    case 'theme':theme(document.documentElement.dataset.theme==='dark'?'light':'dark');if($('#dialog').open)settings();break;
    case 'font':font(arg);settings();resizeTitle();break;
    case 'focus':root.classList.toggle('focused');renderBar();resizeTitle();break;
    case 'clear':clearSearch();$('#search').focus();break;
    case 'new':newNote();break;
    case 'settings':settings();break;
    case 'close':closeDialog();break;
    case 'sync':if($('#dialog').open)closeDialog();store.sync().then(()=>toast(state.unavailable?'未能连接，稍后再试':state.dirty?'正在保存…':'已检查云端更新'));break;
    case 'login-again':window.open(view==='chat'?chatLogin:login,'_top');break;
    case 'guest-select':chooseGuest();break;
    case 'logout':
      if(store.dirty().length){toast('还有未同步的修改，请联网同步后再退出');store.sync();break}
      confirmAction('退出登录','云端笔记将保留。本浏览器中的当前账号缓存会被清除。','退出登录',()=>{
        try{for(const k of Object.keys(localStorage))if(k.startsWith('eden.notes.v1.'+scope+'.')||k.startsWith(pref))localStorage.removeItem(k)}catch{}
        try{localStorage.setItem('eden.signout.'+scope,String(Date.now()))}catch{}
        window.open(logout,'_top')
      });break;
    case 'sort':pop(el,['updated','created','old','name'].map((s,i)=>item('sorting:'+s,sorting===s?'check':'',['最近编辑','最近创建','最早创建','按标题排序'][i],sorting===s?'accent':'indent')).join(''));break;
    case 'sorting':sorting=arg;set('sort',sorting);renderList();break;
    case 'folder-new':editFolder();break;
    case 'manage':pop(el,item('rename:'+arg,'pencil','编辑文件夹')+item('remove-folder:'+arg,'trash2','删除文件夹','danger'));break;
    case 'rename':editFolder(arg);break;
    case 'remove-folder':confirmAction('删除文件夹','删除「'+data[arg].name+'」后，里面的笔记会移至「未分类」。','删除',()=>{
      store.edit(arg,null);refresh();if(view===arg)switchView('all');else{renderNav();renderList();renderBar()}
    },true);break;
    case 'star':if(!n.trash)changeNote({star:!n.star});else toast('请先恢复笔记');break;
    case 'more':more(el);break;
    case 'pin':changeNote({pin:!n.pin},n.pin?'已取消置顶':'笔记已置顶');break;
    case 'archive':changeNote({archive:!n.archive},n.archive?'已取消归档':'已归档',true);break;
    case 'trash':changeNote({trash:true},'已移至回收站',true);break;
    case 'restore':changeNote({trash:false,archive:false},'已恢复到全部笔记',true);break;
    case 'destroy':confirmAction('永久删除','「'+(n.title||blank)+'」将从所有同步设备永久删除，无法撤销。','永久删除',()=>changeNote(null,'已永久删除'),true);break;
    case 'empty-trash':confirmAction('清空回收站','回收站内的全部笔记会被永久删除，无法撤销。','清空',()=>{notes.filter(i=>data[i].trash).forEach(i=>store.edit(i,null));refresh();switchView('trash')},true);break;
    case 'undo-change':toastAction?.();$('#toast').hidden=true;break;
    case 'tags':form('编辑标签','多个标签用空格或逗号分隔',n.tags.join('  '),v=>changeNote({tags:[...new Set(v.split(/[\s,，#]+/g).filter(Boolean).map(x=>x.slice(0,32)))].slice(0,15)}),'例如，摄影 生活',220);break;
    case 'duplicate':{const id='n-'+engine.uuid();store.edit(id,{...n,created:Date.now(),updated:Date.now(),pin:false,archive:false,title:(n.title||blank).slice(0,246)+'（副本）'});refresh();switchView('all');openNote(id);break}
    case 'move':movePicker();break;
    case 'place':closeDialog();changeNote({folder:arg},'已移至'+(data[arg]?.name||'未分类'),true);break;
    case 'format':pop(el,['p','h1','h2','h3','blockquote'].map((v,i)=>item('fmt:block-'+v,'',['正文','大标题','小标题','子标题','引用'][i],'format')).join(''));break;
    case 'more-formats':pop(el,formats.filter(t=>t&&!['bold','italic','highlight','checklist','undo'].includes(t[0])).map(t=>item('fmt:'+t[0],t[1],t[2],'format')).join(''));break;
    case 'fmt':command(arg,el);break;
    case 'cover':coverPicker();break;
    case 'picture':closeDialog();changeNote({cover:arg},arg?'已更换封面':'已移除封面',true);break;
    case 'upload-cover':closeDialog();$('#pick-cover').click();break;
    case 'copy':copyText();break;
    case 'download':saveFile((n.title||blank).slice(0,65).replace(/[\\/:*?"<>|]/g,'-')+'.txt',plainNote(),'text/plain;charset=utf-8');break;
    case 'print':window.print();break;
    case 'remove-examples':{const ids=exampleIds();confirmAction('收起示例笔记','将 '+ids.length+' 篇未修改的示例移到回收站，已修改的笔记和文件夹会保留。','移至回收站',()=>{ for(const id of ids)store.edit(id,{...data[id],trash:true});refresh();switchView('all');toast('已收起示例笔记') });break}
    case 'export':backup();break;
    case 'import':closeDialog();$('#pick-import').click();break;
  }
}
init();
})();
