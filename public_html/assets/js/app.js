'use strict';
const API=window.API_URL||'api/';
const $=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const saved=(k,v,tabOnly=false)=>{try{const storage=tabOnly?sessionStorage:localStorage;if(v===undefined)return storage.getItem(k);if(v===null)storage.removeItem(k);else storage.setItem(k,v);}catch{}return null;};
const S={token:saved('t',undefined,true)||saved('t')||'',me:null,profiles:{},messages:new Map(),states:{},contacts:[],blocked:[],reads:[],typing:[],timers:{},pins:{},settings:{},peer:null,last:0,event:0,tab:'all',archived:false,selected:new Set(),selecting:false,reply:null,edit:null,search:'',matches:[],matchIndex:0,ready:false};
let pendingSync=null,timer=null,toastTimer,ignoreClickUntil=0,searchTimer,typingAt=0,sendBusy=false;
const mediaCache=new Map(), outgoingTexts=new Map(), selectedChats=new Set();
let chatBulkBusy=false;

let textSendTail=Promise.resolve();
let composerVisit=0,returnFocusToChatRow=false;
const renderedRows=new Map();
let listSignature='', dockAvatarSignature=null, mobileDestination='chats', panelBack=null, viewedProfile=null;
let renderedPeer=null, renderedLatest=0, menuTrigger=null;
const narrowLayout=matchMedia('(max-width: 799px)');
const mobileComposer=matchMedia('(max-width: 799px), (pointer: coarse)');
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
const runningSurfaceMotion=new WeakMap();
const surfacePresets={
 page:{duration:160,distance:5,opacity:.85},
 tab:{duration:145,distance:3,opacity:.83},
 icon:{duration:125,distance:0,opacity:.62},
 notice:{duration:145,distance:4,opacity:.60},
};
function animateSurface(element,preset='tab'){
 if(!element)return;
 const previous=runningSurfaceMotion.get(element);
 if(reduceMotion.matches||typeof element.animate!=='function'){previous?.cancel();return;}
 const {duration,distance,opacity}=surfacePresets[preset];
 const style=previous?.playState==='running'?getComputedStyle(element):null;
 const from={opacity:style?.opacity||opacity,translate:style?.translate||'0 '+distance+'px'};
 previous?.cancel();
 const animation=element.animate([from,{opacity:1,translate:'0 0'}],{duration,easing:'cubic-bezier(.23,1,.32,1)'});
 runningSurfaceMotion.set(element,animation);
 animation.addEventListener('finish',()=>{
  if(runningSurfaceMotion.get(element)===animation)runningSurfaceMotion.delete(element);
 },{once:true});
}
const quickReactions=[['👍','Like'],['❤️','Love'],['😂','Laugh'],['🤣','Rolling with laughter'],['😮','Surprised'],['😢','Sad'],['🔥','Fire']];
const dn=u=>u?.name||(u?.handle?'@'+u.handle:'User');
const title=id=>id===S.me.id?'Saved Messages':dn(S.profiles[id]);
const pm=m=>m.receiver_id<0?m.receiver_id:(m.sender_id===S.me.id?m.receiver_id:m.sender_id);
const inPeer=(m,p)=>pm(m)===p;
const st=p=>S.states[p]||{};
const muted=p=>Number(st(p).muted_until||0)>Date.now()/1000;
const MAX_UPLOAD_BYTES=20*1024*1024;
const unrestrictedSending={text:true,media:true};
function mayGroup(id,right){
 const group=S.profiles[id],access=group?.access;
 return !!(group?.kind&&(access?.owner||group.owner_id===S.me?.id||access?.grants?.includes(right)||
  (['change_info','invite_users','pin_messages'].includes(right)&&access?.defaults?.[right])));
}
function canManageGroup(id){
 const group=S.profiles[id];
 return !!(group?.access?.owner||group?.access?.admin||group?.owner_id===S.me?.id);
}
function sendingRights(peer=S.peer){return S.profiles[peer]?.sending||unrestrictedSending;}
const chatClock=new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});
const chatDay=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'});
const chatTimestamp=ts=>{
 const date=new Date(ts*1000);
 return date.toDateString()===new Date().toDateString()?chatClock.format(date):chatDay.format(date);
};
const hhmm=ts=>new Date(ts*1000).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
const summary=m=>m?(m.text||({image:'Photo',video:'Video',audio:'Audio',voice:'Voice message',file:'File'}[m.media?.kind])||(m.media_removed?'Attachment removed':'Message')):'';
const errText={auth:'Your session expired. Sign in again.',blocked:'Messages cannot be sent while this user is blocked.',invite_privacy:'A user’s privacy settings do not allow this invitation.',read_only:'Only authorized channel administrators can post.',group_read_only:'Sending messages is restricted in this group.',group_media_restricted:'Sending media is restricted in this group.',group_banned:'This account is banned from the group.',invite_unavailable:'This invite link is invalid, revoked, expired or has reached its limit.',lookup_limit:'Too many phone searches. Try again in a minute.',forbidden:'You do not have permission for this action.',nouser:'User not found.',message_missing:'This message is no longer available.',voice_format:'The server could not recognize this voice recording.',avatar_invalid:'Choose a valid JPG, PNG or WebP profile photo.',media_missing:'This attachment is no longer available.',upload_limit:'Upload failed. Maximum file size is 20 MB, or the server upload limit.',owner_leave:'The owner must keep this group. Remove it from your own chat list instead.',name_required:'Enter your name.',handle_taken:'This username is already taken.',handle_invalid:'Use 5–32 characters: a-z, 0-9 and underscore, starting with a letter.',invalid:'Check the entered information.',storage:'The server could not save the file.',bad:'Incorrect phone number or password.',taken:'This phone number is already registered.'};
let toastPeer=null;
function dismissToast(){
 clearTimeout(toastTimer);
 $('toast').hidden=true;
 toastPeer=null;
}
function toast(text,peer=null){
 const notice=$('toast'),replacing=!notice.hidden&&notice.textContent!==text;
 notice.textContent=text;notice.hidden=false;toastPeer=peer;
 if(replacing)animateSurface(notice,'notice');
 clearTimeout(toastTimer);toastTimer=setTimeout(dismissToast,3500);
}
function report(e){toast(errText[e?.error]||e?.message||'Connection failed. Please try again.');}
async function call(a,d={}){
 const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),30000);
 try{const r=await fetch(API+'?a='+encodeURIComponent(a),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...d,token:S.token}),signal:abort.signal,cache:'no-store'});const j=await r.json().catch(()=>({error:'server'}));if(!r.ok)throw j;return j;}finally{clearTimeout(timeout);}
}
async function act(fn){try{return await fn();}catch(e){report(e);}}
function ib(name,label,fn,cls=''){const b=el('button','ic '+cls);b.type='button';b.innerHTML=icon(name);b.setAttribute('aria-label',label);b.title=label;if(fn)b.onclick=()=>act(fn);return b;}
function button(text,fn,cls='btn'){const b=el('button',cls,text);b.type='button';b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await fn();}catch(e){report(e);}finally{b.disabled=false;}};return b;}
function avatar(id,size=''){
 const u=typeof id==='object'?id:S.profiles[id]||{},a=el('span','av '+size);
 if(id===S.me?.id||u.saved){a.style.background='var(--acc)';a.innerHTML=icon('bookmark-solid');return a;}
 if(u.avatar){const img=el('img');img.src=u.avatar;img.alt='';a.append(img);}else if(u.kind){a.innerHTML=icon(u.kind==='channel'?'channel':'group');}else{a.textContent=dn(u).split(/\s+/).slice(0,2).map(t=>t[0]).join('').toUpperCase();}
 let hash=0;for(const c of dn(u))hash=(hash*31+c.charCodeAt(0))>>>0;a.style.background=['#c95c6b','#bd8d44','#579b72','#4c91ba','#8e72c7','#b969a0'][hash%6];return a;
}
function isRead(m){return m.receiver_id===S.me.id||S.reads.some(r=>Number(r.user_id)!==S.me.id&&Number(r.last_id)>=m.id&&(m.receiver_id<0?Number(r.peer_id)===m.receiver_id:Number(r.user_id)===m.receiver_id&&Number(r.peer_id)===S.me.id));}
function tick(m,read=isRead(m)){
 const mark=el('span','tkw'+(read?' rd':''));
 mark.setAttribute('role','img');
 mark.setAttribute('aria-label',read?'Read':'Sent');
 mark.innerHTML=icon(read?'read':'check');
 return mark;
}
function key(name,p=S.peer){return 'messenger:'+S.me.id+':'+name+':'+p;}
function draft(p){return saved(key('draft',p))||'';}
function applySettings(){const theme=S.settings.theme||'dark',light=theme==='light'||theme==='system'&&matchMedia('(prefers-color-scheme: light)').matches;document.documentElement.dataset.theme=light?'light':'dark';const chromeColor=light?'#f7f6fc':'#1c1b27';const meta=document.querySelector('meta[name=theme-color]');if(meta.content!==chromeColor)meta.content=chromeColor;document.documentElement.style.setProperty('--message-size',(S.settings.font_size||16)+'px');applyChatWallpaper();}
function applyChatWallpaper(){
 const choice=S.peer&&S.me?saved(key('wallpaper',S.peer)):null;
 $('chat').classList.toggle('no-wallpaper',choice==='plain'||(!choice&&S.settings.wallpaper===false));
}
function chatWallpaperDialog(peer){
 const chosen=saved(key('wallpaper',peer));
 const choices=[['Use app setting',null],['PAYA pattern','pattern'],['Plain background','plain']];
 showDialog('Chat background',body=>body.append(el('p','muted','Choose a background for this chat on this device.')),
  choices.map(([text,value])=>({text:(chosen===value?'✓ ':'')+text,fn:()=>{
   saved(key('wallpaper',peer),value);
   if(S.peer===peer)applyChatWallpaper();
  }})));
}

let authMode='login';
function switchAuthMode(){
 const registering=authMode==='login';
 authMode=registering?'register':'login';
 $('auth-title').textContent=registering?'Create a PAYA account':'Sign in to PAYA';
 $('auth-description').textContent=registering?'Use your phone number and a password of at least 6 characters.':'Enter your phone number and password.';
 $('login').textContent=registering?'Create account':'Sign in';
 $('reg').textContent=registering?'Back to sign in':'Create an account';
 $('p').autocomplete=registering?'new-password':'current-password';
 $('p').value='';$('err').textContent='';
 animateSurface($('auth-form'),'tab');
}
function setAuthBusy(busy){
 $('login').disabled=$('reg').disabled=busy;
 $('auth-form').setAttribute('aria-busy',String(busy));
}
function forgetAuth(){
 for(const tabOnly of [true,false])if(saved('t',undefined,tabOnly)===S.token)saved('t',null,tabOnly);
 S.token='';
}
async function auth(){
 const tabOnly=!$('auth-remember').checked;
 $('err').textContent='';setAuthBusy(true);
 try{
  const {token}=await call(authMode,{phone:$('u').value.trim(),password:$('p').value});
  S.token=token;
  saved('t',null,!tabOnly);saved('t',token,tabOnly);
  $('p').value='';
  await boot();
 }catch(e){
  if(e.error==='auth')forgetAuth();
  $('err').textContent=errText[e.error]||'Unable to connect to the server.';
 }finally{setAuthBusy(false);}
}
$('auth-form').onsubmit=e=>{e.preventDefault();if(!$('login').disabled)auth();};
$('reg').onclick=switchAuthMode;
async function logout(){if(payaDevicePort)await payaDeviceCall('disable-alerts').catch(()=>{});await act(()=>call('logout'));forgetAuth();for(const v of mediaCache.values())v.then?.(url=>URL.revokeObjectURL(url)).catch(()=>{});location.reload();}
async function boot(){
 S.me=(await call('me')).me;
 S.profiles[S.me.id]=S.me;
 await sync();
 if(!S.token)return;
 if(!S.ready)throw new Error('Unable to sync.');
 $('auth').hidden=true;$('app').hidden=false;
 delete document.documentElement.dataset.restoringSession;
 clearInterval(timer);timer=setInterval(()=>{if(!document.hidden)sync();},1500);
 if(!S.me.name)editProfile(true);else await openLocationInvite();
 const url=new URL(location.href);
 if(url.searchParams.has('account')){
  const data=Object.fromEntries(['peer','id','account'].map(key=>[key,Number(url.searchParams.get(key))]));
  for(const key of ['peer','id','account'])url.searchParams.delete(key);
  history.replaceState(history.state,'',url);
  await openNotification(data);
 }
 void nativeDeviceReady();
}
async function openNotification({peer,id,account}){
 if(account!==S.me?.id||!Number.isSafeInteger(peer)||!Number.isSafeInteger(id))return;
 await refresh();
 if(account!==S.me?.id||!S.profiles[peer])return;
 openChat(peer);
 if(S.messages.has(id)&&pm(S.messages.get(id))===peer)focusMessage(id);
}
navigator.serviceWorker?.addEventListener('message',event=>{
 if(event.data?.type==='paya-notification'&&event.data.data)void openNotification(event.data.data);
});
async function restoreSession(){
 document.documentElement.dataset.restoringSession='';
 $('session-status').textContent='Opening PAYA…';
 $('session-retry').hidden=true;
 try{await boot();}
 catch(error){
  if(error?.error==='auth'){
   forgetAuth();
   $('err').textContent=errText.auth;
   delete document.documentElement.dataset.restoringSession;
  }else{
   $('session-status').textContent='Unable to connect to PAYA.';
   $('session-retry').hidden=false;
  }
 }
}
function sync(){if(pendingSync)return pendingSync;pendingSync=syncNow().finally(()=>pendingSync=null);return pendingSync;}
async function refresh(){if(pendingSync)await pendingSync;return sync();}
async function syncNow(){
 try{let j;const fresh=[];
 do{
  const openProfileId=viewedProfile;
  const previousProfile=S.profiles[openProfileId];
  const knownAvatars=Object.fromEntries(Object.values(S.profiles).filter(u=>u.avatar).map(u=>[u.id,u.profile_version]));
  j=await call('sync',{after:S.last,event_after:S.event,known_avatars:knownAvatars,active_profile:openProfileId??S.peer});
  const activeGroups=new Set((j.users||[]).filter(u=>Number(u.id)<0).map(u=>Number(u.id)));
  for(const p of activeGroups)if(S.last&&!S.profiles[p])await loadGroupHistory(p,S.last);
  for(const id of Object.keys(S.profiles))if(Number(id)<0&&!activeGroups.has(Number(id)))delete S.profiles[id];
  for(const u of j.users||[]){
   const id=Number(u.id), previous=S.profiles[id];
   if(Number(u.profile_version)<Number(previous?.profile_version))continue;
   S.profiles[id]={...previous,...u,id};
  }
  S.me={...S.me,...S.profiles[S.me.id]};
  const openDetails=S.profiles[openProfileId];
  if(openProfileId!==null&&openProfileId===viewedProfile){
   if(openProfileId<0&&!openDetails)closePanel();
   else if(openDetails&&(
    previousProfile?.avatar!==openDetails.avatar||previousProfile?.bio!==openDetails.bio||
    openProfileId<0&&(previousProfile?.name!==openDetails.name||previousProfile?.members?.join()!==openDetails.members?.join()
     ||previousProfile?.admins?.join()!==openDetails.admins?.join()||JSON.stringify(previousProfile?.access)!==JSON.stringify(openDetails.access))
   )){
    const body=$('details-body'),top=body.scrollTop;
    const tab=body.querySelector('.shared-tabs [aria-pressed=true]')?.dataset.type;
    openProfile(openProfileId,false,tab);body.scrollTop=top;
   }
  }
  S.states=Object.fromEntries((j.states||[]).map(state=>{
   const peer=Number(state.peer_id);
   if(peer<0)state.attention_upto=Math.max(Number(state.attention_upto)||0,Number(st(peer).attention_upto)||0);
   return [peer,state];
  }));S.contacts=j.contacts||[];S.blocked=j.blocked||[];S.reads=j.reads||[];S.typing=j.typing||[];S.settings=j.settings||{};
  S.timers={};for(const t of j.timers||[]){const p=Number(t.peer_a)<0?Number(t.peer_a):(Number(t.peer_a)===S.me.id?Number(t.peer_b):Number(t.peer_a));S.timers[p]=Number(t.seconds);}
  S.pins=Object.fromEntries((j.pins||[]).map(p=>[Number(p.peer_id),Number(p.message_id)]));
  for(const m of j.m||[]){if(!Number.isSafeInteger(m.id))throw new Error('Invalid message response');if(!S.messages.has(m.id))fresh.push(m);if(m.client_key)outgoingTexts.delete(m.client_key);delete m.client_key;S.messages.set(m.id,m);S.last=Math.max(S.last,m.id);}
  for(const event of j.events||[]){const d=event.data;
   if(event.kind==='update'&&S.messages.has(d.message.id))S.messages.set(d.message.id,d.message);
   if(event.kind==='media_removed'){
    releaseMedia(d.media_id);
    for(const id of d.ids){const m=S.messages.get(id);if(m)S.messages.set(id,{...m,media:null,media_removed:true});}
   }
   if(event.kind==='delete')for(const id of d.ids){S.messages.delete(id);S.selected.delete(id);if(S.edit===id||S.reply===id)cancelContext();}
   if(event.kind==='clear')for(const [id,m]of S.messages)if(inPeer(m,d.peer)&&id<=d.upto)S.messages.delete(id);
   if(event.kind==='leave'&&!(j.users||[]).some(u=>Number(u.id)===d.peer))for(const [id,m]of S.messages)if(inPeer(m,d.peer))S.messages.delete(id);
   S.event=Math.max(S.event,Number(event.id));
  }
 }while((j.m?.length||0)>=500||(j.events?.length||0)>=500);
 // Membership removal and auto-delete must also prune already rendered data.
 for(const [id,m]of S.messages)if((m.receiver_id<0&&!(j.users||[]).some(u=>Number(u.id)===m.receiver_id))||(m.expires_at&&m.expires_at<=Date.now()/1000))S.messages.delete(id);
 if(S.peer<0&&!S.profiles[S.peer])closeChat();
 applySettings();render();
 if(S.ready)for(const m of fresh)if(S.messages.has(m.id)&&m.sender_id!==S.me.id&&(document.hidden||pm(m)!==S.peer)&&!muted(pm(m)))notify(m);
 S.ready=true;
 }catch(e){if(e.error==='auth'){clearInterval(timer);forgetAuth();$('app').hidden=true;location.reload();}else if(S.peer)$('psub').textContent='Connecting…';}
}
async function loadGroupHistory(peer,upto){
 let after=0;
 while(after<upto){
  let page;
  try{page=await call('group_history',{peer,after,upto});}
  catch(e){if(e.error==='forbidden')return;throw e;}
  for(const m of page.m)S.messages.set(m.id,m);
  if(!page.more)return;
  after=page.m.at(-1).id;
 }
}
function notify(m){
 if(S.settings.notifications===false)return;
 const peer=pm(m),mentioned=m.receiver_id<0&&!m.forwarded_from&&mentionsMe(m.text);
 const heading=mentioned?'Mention in '+title(peer):title(peer);
 toast(heading+': '+summary(m).slice(0,80),peer);
 if(S.settings.sound)try{const C=window.AudioContext||window.webkitAudioContext,c=new C(),o=c.createOscillator(),g=c.createGain();o.frequency.value=650;g.gain.value=.04;o.connect(g);g.connect(c.destination);o.start();o.stop(c.currentTime+.12);o.onended=()=>c.close();}catch{}
}
const conversationMessages=p=>[...S.messages.values()].filter(m=>inPeer(m,p)).sort((a,b)=>a.id-b.id);
function chats(){
 const map=new Map();
 for(const m of [...S.messages.values()].sort((a,b)=>a.id-b.id)){
  const p=pm(m);
  if(p<0&&!S.profiles[p])continue;
  const c=map.get(p)||{p,last:null,un:0,attention:0};
  c.last=m;
  if(m.sender_id!==S.me.id&&m.id>Number(saved(key('seen',p))||0))c.un++;
  if(mentionsOrRepliesToMe(m))c.attention++;
  map.set(p,c);
 }
 for(const [id,state]of Object.entries(S.states)){
  const p=Number(id);
  if(!Number(state.deleted)&&S.profiles[p]&&!map.has(p))map.set(p,{p,last:null,un:0});
 }
 for(const p of [S.me.id,S.peer]){
  if(p&&S.profiles[p]&&!map.has(p))map.set(p,{p,last:null,un:0});
 }
 return [...map.values()].filter(c=>!Number(st(c.p).deleted)||c.last?.id>Number(st(c.p).deleted_upto))
  .map(c=>({...c,un:Math.max(c.un,Number(st(c.p).unread)||0)}))
  .sort((a,b)=>Number(st(b.p).pinned||0)-Number(st(a.p).pinned||0)||(b.last?.ts||0)-(a.last?.ts||0));
}
function render(scrollToEnd=false){
 const all=chats();
 renderList(all);
 if(S.peer){renderHead();renderMessages(scrollToEnd);renderComposer();markSeen();}
 const unread=all.filter(chat=>chat.un).length;
 document.title=unread?'('+unread+') PAYA':'PAYA';
}
function renderList(all=chats()){
 for(const peer of selectedChats)if(!S.profiles[peer])selectedChats.delete(peer);
 renderChatBulkBar();
 const q=$('q').value.trim().toLowerCase().replace(/^@/,'');
 const list=$('list'),archived=all.filter(c=>Number(st(c.p).archived));
 const archiveLabel=S.archived?'Back to all chats':archived.slice(0,2).map(c=>title(c.p)).join(', ')+(archived.length>2?' +'+(archived.length-2):'');
 $('archive-row').hidden=(!archived.length&&!S.archived)||!!q;
 if($('archive-count').textContent!==archiveLabel)$('archive-count').textContent=archiveLabel;
 const count=all.filter(c=>c.un).length;
 for(const badge of [$('cnt'),$('mobile-unread')]){
  badge.hidden=!count;
  const label=count>99?'99+':String(count);
  if(badge.textContent!==label)badge.textContent=label;
 }
 syncProfileEntry();
 let rows=all.filter(c=>!!Number(st(c.p).archived)===S.archived).filter(c=>!q||(title(c.p)+' '+(S.profiles[c.p]?.handle||'')+' '+summary(c.last)).toLowerCase().includes(q));
 rows=rows.filter(c=>S.tab==='all'||S.tab==='unread'&&c.un||S.tab==='private'&&c.p>0||S.tab==='groups'&&S.profiles[c.p]?.kind==='group'||S.tab==='channels'&&S.profiles[c.p]?.kind==='channel');
 const signature=JSON.stringify([q,S.peer,S.tab,S.archived,rows.map(c=>[
  c.p,c.un,c.attention,st(c.p).pinned,muted(c.p),title(c.p),S.profiles[c.p]?.profile_version,!!S.profiles[c.p]?.avatar,S.profiles[c.p]?.kind,
  draft(c.p),c.last?.id,summary(c.last),c.last&&chatTimestamp(c.last.ts),c.last?.sender_id===S.me.id&&isRead(c.last),
 ])]);
 if(signature===listSignature)return;
 listSignature=signature;
 const previousScroll=list.scrollTop,previousFocus=list.contains(document.activeElement)?document.activeElement.dataset.chatKey:null;
 const content=document.createDocumentFragment();
 for(const c of rows)content.append(chatRow(c));
 if(!rows.length)content.append(el('div','none',q?'No matching chats. Search a username below.':S.archived?'No archived chats.':'No conversations here yet.'));
 if(q){const b=button('Search @'+q,()=>userSearch(q),'search-people');b.prepend(el('span','','Search people · '));content.append(b);}
 list.replaceChildren(content);
 list.scrollTop=previousScroll;
 if(previousFocus)list.querySelector('[data-chat-key="'+previousFocus+'"]')?.focus({preventScroll:true});
}
function syncProfileEntry(){
 const photo=S.me.avatar||'';
 $('photo-prompt').hidden=!!photo||S.archived||!!$('q').value.trim()||saved(key('dismiss-avatar','home'))==='1';
 if(dockAvatarSignature===photo)return;
 dockAvatarSignature=photo;
 const slot=$('dock-profile-icon');
 if(photo)slot.replaceChildren(avatar(S.me,'dock-avatar'));
 else slot.innerHTML=icon('user');
}
function chatRow(c){
 const row=el('button','row'+(c.p===S.peer?' act':'')+(c.un?' unread-row':''));
 row.type='button';row.dataset.chatKey=c.p;
 const mid=el('span','mid'),ln=el('span','ln'),n=el('span','n',title(c.p)),meta=el('span','tm');
 if(muted(c.p)){const x=el('span','mini-icon');x.innerHTML=icon('mute');n.append(x);}
 if(c.last){
  if(c.last.sender_id===S.me.id)meta.append(tick(c.last));
  meta.append(el('span','',chatTimestamp(c.last.ts)));
 }
 ln.append(n,meta);
 const bottom=el('span','ln'),d=draft(c.p);
 const preview=d?'Draft: '+d:summary(c.last)||(c.p===S.me.id?'Save messages and files here':'No messages yet');
 const excerpt=el('span','l'+(d?' draft-preview':''));
 excerpt.textContent=preview;
 excerpt.dir='auto';bottom.append(excerpt);
 if(c.un)bottom.append(el('span','badge'+(muted(c.p)?' muted-badge':''),String(c.un)));
 else if(Number(st(c.p).pinned)){const pin=el('span','mini-icon');pin.innerHTML=icon('pin');bottom.append(pin);}
 mid.append(ln,bottom);
 const face=el('span','chat-row-avatar'),badge=el('span','chat-row-check');
 badge.innerHTML='<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12l4 4L19 6" pathLength="1"/></svg>';
 face.append(avatar(c.p),badge);
 if(c.attention){
  const count=el('span','chat-attention','@');
  count.setAttribute('aria-label',groupAttentionLabel(c.attention));
  face.append(count);
 }
 row.append(face,mid);
 paintChatSelection(row);
 row.onclick=e=>{
  if(selectedChats.size&&narrowLayout.matches)toggleChatSelection(c.p);
  else if(Date.now()>ignoreClickUntil)openChat(c.p,{focusListRow:e.detail===0});
 };
 contextual(row,(x,y)=>chatMenu(c.p,x,y,row),()=>narrowLayout.matches?toggleChatSelection(c.p):chatMenu(c.p));
 return row;
}
function renderHead(){
 applyChatWallpaper();
 const p=S.peer,u=S.profiles[p]||{},name=$('pname'),subtitle=$('psub'),photo=$('pav');
 const label=title(p);
 if(name.textContent!==label)name.textContent=label;
 const avatarKey=JSON.stringify([p,u.profile_version,!!u.avatar,u.kind,dn(u)]);
 if(photo.dataset.avatarKey!==avatarKey){
  const next=avatar(p,'s');
  next.id='pav';next.dataset.avatarKey=avatarKey;photo.replaceWith(next);
 }
 const typing=S.typing.filter(t=>Number(t.peer_id)<0?Number(t.peer_id)===p:Number(t.user_id)===p&&Number(t.peer_id)===S.me.id);
 let sub=p===S.me.id?'your personal space':p<0?u.members?.length+(u.kind==='channel'?' subscribers':' members'):
  u.last_seen&&Date.now()/1000-u.last_seen<35?'online':u.last_seen?'last seen '+new Date(u.last_seen*1000).toLocaleString():
  u.handle?'@'+u.handle:'last seen recently';
 if(typing.length)sub=p<0?typing.map(t=>dn(S.profiles[t.user_id])).slice(0,2).join(', ')+' typing…':'typing…';
 if(subtitle.textContent!==sub)subtitle.textContent=sub;
 subtitle.classList.toggle('typing',!!typing.length);
}
// URLs are consumed first so a username inside a URL is never parsed separately.
const messageLinks=/(https?:\/\/[^\s<>]+)|(?<![\p{L}\p{N}\p{M}_.@%+-])@([a-z][a-z0-9_]{4,31})(?![\p{L}\p{N}\p{M}_])/giu;
const sameHandle=handle=>!!handle&&handle.toLowerCase()===S.me?.handle;
function mentionsMe(text=''){
 if(!S.me?.handle||!text.includes('@'))return false;
 for(const match of text.matchAll(messageLinks))if(sameHandle(match[2]))return true;
 return false;
}
function mentionsOrRepliesToMe(message){
 const peer=message.receiver_id;
 if(peer>=0||S.profiles[peer]?.kind!=='group'||message.sender_id===S.me.id||message.id<=(Number(st(peer).attention_upto)||0))return false;
 return S.messages.get(message.reply_to)?.sender_id===S.me.id||(!message.forwarded_from&&mentionsMe(message.text));
}
const groupAttentionLabel=count=>count+' unread '+(count===1?'mention or reply':'mentions or replies');
function renderGroupAttention(messages){
 const count=messages.filter(mentionsOrRepliesToMe).length,button=$('attention-jump');
 button.hidden=!count;
 if(!count)return;
 const text=count>99?'99+':String(count);
 if($('attention-count').textContent!==text)$('attention-count').textContent=text;
 button.setAttribute('aria-label',groupAttentionLabel(count)+'. Jump to next');
}
const attentionRequests=new Set();
$('attention-jump').onclick=()=>act(async()=>{
 const peer=S.peer,id=conversationMessages(peer).find(mentionsOrRepliesToMe)?.id;
 if(!id||attentionRequests.has(peer))return;
 focusMessage(id);
 attentionRequests.add(peer);
 try{
  const acknowledged=await call('group_attention_read',{peer,id});
  const state=S.states[peer]??={peer_id:peer};
  state.attention_upto=Math.max(Number(state.attention_upto)||0,Number(acknowledged.attention_upto)||0);
  renderList();
  if(S.peer===peer)renderGroupAttention(conversationMessages(peer));
 }finally{attentionRequests.delete(peer);}
});

let mentionProfileRequest=0,panelRevision=0;
async function openMention(handle){
 const visit=composerVisit,revision=panelRevision,request=++mentionProfileRequest;
 const {ok,user}=await call('find',{handle});
 if(visit!==composerVisit||revision!==panelRevision||request!==mentionProfileRequest||$('dialog').open)return;
 if(!ok){toast('User @'+handle+' was not found.');return;}
 S.profiles[user.id]=user;
 openProfile(user.id);
}
function linkText(text){
 const fragment=document.createDocumentFragment();
 let start=0;
 for(const match of text.matchAll(messageLinks)){
  fragment.append(text.slice(start,match.index));
  if(match[2]){
   const mention=button(match[0],()=>openMention(match[2]),'mention-link'+(sameHandle(match[2])?' mention-self':''));
   mention.setAttribute('aria-label','View profile for '+match[0]);
   fragment.append(mention);
  }else{
   const link=el('a','',match[0]);
   link.href=match[0];link.target='_blank';link.rel='noopener noreferrer';
   fragment.append(link);
  }
  start=match.index+match[0].length;
 }
 fragment.append(text.slice(start));
 return fragment;
}
const messageDay=new Intl.DateTimeFormat(undefined,{month:'long',day:'numeric',year:'numeric'});
const groupMemberColors=['blue','teal','orange','purple'];
function groupMemberColor(groupId,memberId){
 // Stable across sessions and devices, independent of names and membership order.
 let hash=2166136261;
 for(const char of groupId+':'+memberId)hash=Math.imul(hash^char.charCodeAt(0),16777619);
 return groupMemberColors[(hash^(hash>>>16))&3];
}
const messagePane=$('msgs'),messageHistory=$('message-history');
let messagePosition=null,knownScrollTop=0,positionTimer;
const messageEndDistance=()=>messagePane.scrollHeight-messagePane.scrollTop-messagePane.clientHeight;
const messageVisibleTop=()=>messagePane.getBoundingClientRect().top+parseFloat(getComputedStyle(messagePane).paddingTop);
function trackMessagePosition(){
 if(!S.peer||renderedPeer!==S.peer||Math.abs(messagePane.scrollTop-knownScrollTop)<1)return;
 knownScrollTop=messagePane.scrollTop;
 if(messageEndDistance()<=24){messagePosition={end:true};return;}
 const top=messageVisibleTop(),children=messageHistory.children;
 let low=0,high=children.length;
 while(low<high){
  const middle=(low+high)>>>1;
  if(children[middle].getBoundingClientRect().bottom<=top)low=middle+1;
  else high=middle;
 }
 while(low<children.length&&!children[low].id.startsWith('msg-'))low++;
 const anchor=children[low];
 messagePosition={end:false,top:knownScrollTop,
  id:anchor?Number(anchor.id.slice(4)):null,offset:anchor?anchor.getBoundingClientRect().top-top:0};
}
function saveMessagePosition(){
 clearTimeout(positionTimer);
 if(!S.me||!S.peer||renderedPeer!==S.peer||!messagePosition)return;
 trackMessagePosition();
 saved(key('scroll'),JSON.stringify(messagePosition));
}
function savedMessagePosition(peer){
 try{
  const position=JSON.parse(saved(key('scroll',peer)));
  if(position?.end===false&&Number.isFinite(position.top)&&Number.isFinite(position.offset))return position;
 }catch{}
 return {end:true};
}
function applyMessagePosition(){
 if(!S.peer||renderedPeer!==S.peer||!messagePosition)return;
 let target=messagePane.scrollHeight-messagePane.clientHeight;
 if(!messagePosition.end){
  const anchor=messagePosition.id?renderedRows.get(messagePosition.id)?.node:null;
  target=anchor?messagePane.scrollTop+anchor.getBoundingClientRect().top-messageVisibleTop()-messagePosition.offset:messagePosition.top;
 }
 if(Math.abs(messagePane.scrollTop-target)>.75)messagePane.scrollTop=target;
 knownScrollTop=messagePane.scrollTop;
 $('jump').hidden=messageEndDistance()<180;
}
const messageLayout=new ResizeObserver(applyMessagePosition);
messageLayout.observe(messagePane);
messageLayout.observe(messageHistory);

function renderMessages(force=false){
 const box=messageHistory,messages=conversationMessages(S.peer);
 trackMessagePosition();
 if(force||!messagePosition)messagePosition={end:true};
 const rows=[], keep=new Map(), query=S.search.toLowerCase();
 const outbox=[...outgoingTexts.values()].filter(job=>job.peer===S.peer&&job.token===S.token);
 const tail=messages.at(-1)?.id??0;
 const newTail=!force&&messagePosition.end&&renderedPeer===S.peer&&renderedLatest>0&&tail>renderedLatest&&!reduceMotion.matches;
 renderedPeer=S.peer;renderedLatest=tail;
 const groupChat=S.profiles[S.peer]?.kind==='group';
 let date='';
 S.matches=[];
 if(!messages.length&&!outbox.length)rows.push(box.querySelector('.empty')||el('div','empty','No messages here yet.'));
 for(const [index,m]of messages.entries()){
  const day=messageDay.format(m.ts*1000);
  if(day!==date){
   date=day;
   const key='day:'+day;
   const chip=renderedRows.get(key)?.node||el('div','date-chip',day);
   keep.set(key,{node:chip});rows.push(chip);
  }
  const incoming=m.sender_id!==S.me.id;
  const author=S.profiles[m.sender_id];
  const sender=m.receiver_id<0&&incoming?dn(author):'';
  const groupIncoming=groupChat&&incoming;
  const next=messages[index+1];
  const avatarAtEnd=groupIncoming&&(next?.sender_id!==m.sender_id||messageDay.format(next.ts*1000)!==day);
  const avatarKey=avatarAtEnd?JSON.stringify([author?.profile_version,!!author?.avatar,sender]):'';
  const original=S.messages.get(m.reply_to);
  const quoteColor=original&&groupIncoming?groupMemberColor(S.peer,original.sender_id):'';
  const reply=original?[dn(S.profiles[original.sender_id]),summary(original),quoteColor]:null;
  const read=m.sender_id===S.me.id&&isRead(m),matches=query&&summary(m).toLowerCase().includes(query);
  if(matches)S.matches.push(m.id);
  const mediaSignature=JSON.stringify(m.media);
  const signature=JSON.stringify([m,sender,reply,read,groupIncoming,avatarKey,!!matches,S.selecting,S.selected.has(m.id),S.me.handle]);
  let entry=renderedRows.get(m.id);
  const animate=!entry&&newTail&&m.id===tail;
  if(!entry||entry.signature!==signature)entry=renderMessageRow(m,{sender,reply,read,matches,groupIncoming,avatarAtEnd,avatarKey},entry,signature,mediaSignature);
  if(animate)entry.bubble.animate([
   {opacity:.72,transform:'translateY(5px)'},{opacity:1,transform:'translateY(0)'},
  ],{duration:150,easing:'cubic-bezier(.23,1,.32,1)'});
  keep.set(m.id,entry);rows.push(entry.node);
 }
 for(const job of outbox)rows.push(job.node);
 const wanted=new Set(rows);
 for(const child of [...box.children])if(!wanted.has(child))child.remove();
 let next=box.firstChild;
 for(const row of rows){
  if(row===next)next=next.nextSibling;
  else box.insertBefore(row,next);
 }
 renderedRows.clear();
 for(const [key,entry]of keep)renderedRows.set(key,entry);
 updateSearchCount();
 if(playingVoice&&!playingVoice.audio.isConnected)pauseVoicePlayback();
 renderPinnedMessage();
 $('chat').classList.toggle('selecting',S.selecting);
 applyMessagePosition();
 renderGroupAttention(messages);
}
const pendingPins=new Set();
function activePin(){
 const shared=S.messages.get(S.profiles[S.peer]?.shared_pin);
 return shared?{message:shared,shared:true}:{message:S.messages.get(S.pins[S.peer]),shared:false};
}
function renderPinnedMessage(){
 const {message,shared}=activePin(),banner=$('pinned-message');
 banner.hidden=banner.inert=!message;
 $('chat').classList.toggle('has-pin',!!message);
 if(!message)return;
 $('unpin-message').hidden=shared&&!mayGroup(S.peer,'pin_messages');
 const preview=summary(message).replace(/\s+/g,' ').trim();
 if($('pinned-text').textContent!==preview)$('pinned-text').textContent=preview;
 $('unpin-message').disabled=pendingPins.has(S.peer);
}
async function setMessagePin(message,remove,shared=false){
 const peer=pm(message);
 if(pendingPins.has(peer))return;
 pendingPins.add(peer);
 if(S.peer===peer)$('unpin-message').disabled=true;
 try{
  await call('pin_message',{id:message.id,remove,shared});
  await refresh();
 }finally{
  pendingPins.delete(peer);
  if(S.peer===peer)$('unpin-message').disabled=false;
 }
}
$('pinned-preview').onclick=()=>{
 const {message}=activePin();
 if(message)focusMessage(message.id);
};
$('unpin-message').onclick=()=>act(async()=>{
 const peer=S.peer,{message,shared}=activePin(),focused=document.activeElement===$('unpin-message');
 if(!message||(shared&&!mayGroup(peer,'pin_messages')))return;
 await setMessagePin(message,true,shared);
 if(focused&&S.peer===peer&&$('pinned-message').hidden&&document.activeElement===document.body)$('chat-title').focus({preventScroll:true});
});
function renderMessageRow(m,{sender,reply,read,matches,groupIncoming,avatarAtEnd,avatarKey},previous,signature,mediaSignature){
 const wrap=previous?.node||el('div');
 const bubble=previous?.bubble||el('article');
 const own=m.sender_id===S.me.id, selected=S.selected.has(m.id);
 wrap.id='msg-'+m.id;
 wrap.className='message-row'+(own?' outgoing':'')+(selected?' selected':'')+(groupIncoming?' group-incoming':'');
 bubble.className='b'+(own?' me':'')+(matches?' search-match':'');
 if(!previous){
  bubble.tabIndex=0;
  const showActions=(x,y)=>{
   if(S.selecting)return;
   const latest=S.messages.get(m.id);
   if(latest)messageMenu(latest,x,y);
  };
  bubble.onclick=event=>{
   if(Date.now()<ignoreClickUntil||event.target.closest('a,button,audio,video,input,select,textarea,[role="button"],[role="slider"]'))return;
   const touchTap=event.pointerType==='touch'||event.sourceCapabilities?.firesTouchEvents||
    (!event.pointerType&&event.detail>0&&matchMedia('(any-pointer: coarse)').matches);
   if(touchTap)showActions(event.clientX,event.clientY);
  };
  bubble.onkeydown=event=>{
   if(S.selecting&&(event.key===' '||event.key==='Enter')&&event.target===bubble){
    event.preventDefault();toggleSelect(m.id);return;
   }
   if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'){
    event.preventDefault();const bounds=bubble.getBoundingClientRect();showActions(bounds.x+20,bounds.y+20);
   }
  };
  wrap.addEventListener('click',event=>{
   if(!S.selecting)return;
   event.preventDefault();event.stopPropagation();toggleSelect(m.id);
  },true);
  contextual(bubble,showActions,()=>{if(!S.selecting)startMessageSelection(m.id);},true);
  wrap.append(bubble);
 }
 let avatarSlot=previous?.avatarSlot||null;
 if(groupIncoming){
  if(!avatarSlot){
   avatarSlot=el('span','message-sender-slot');
   wrap.insertBefore(avatarSlot,bubble);
  }
  if(previous?.avatarKey!==avatarKey){
   avatarSlot.replaceChildren();
   if(avatarAtEnd){
    const showAuthor=button('',()=>S.selecting?toggleSelect(m.id):openProfile(m.sender_id),'message-sender-avatar');
    showAuthor.setAttribute('aria-label','View profile for '+sender);
    showAuthor.append(avatar(m.sender_id,'s'));
    avatarSlot.append(showAuthor);
   }
  }
 }else if(avatarSlot){avatarSlot.remove();avatarSlot=null;}
 let check=wrap.querySelector('.select-dot');
 if(S.selecting){
  if(!check){
   check=el('button','select-dot');
   check.type='button';
   check.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m8 12 2.5 2.5 5.5-5.5" pathLength="1"/></svg>';
   wrap.prepend(check);
  }
  check.classList.toggle('checked',selected);
  check.setAttribute('aria-label',selected?'Deselect message':'Select message');
  check.setAttribute('aria-pressed',String(selected));
 }else check?.remove();

 // Keep the attachment mounted when its message text, reactions or receipt change.
 const attachment=previous?.mediaSignature===mediaSignature?previous.attachment:m.media?renderMedia(m.media):null;
 for(const child of [...bubble.children])if(child!==attachment)child.remove();
 if(attachment&&!attachment.parentNode)bubble.append(attachment);
 const intro=[];
 if(sender){
  const name=el('b','sender-name',sender);
  if(groupIncoming)name.dataset.groupColor=groupMemberColor(S.peer,m.sender_id);
  intro.push(name);
 }
 if(m.forwarded_from)intro.push(el('div','forwarded','Forwarded from '+m.forwarded_from));
 if(m.reply_to)intro.push(messageQuote(m.reply_to,reply));
 for(const node of intro)bubble.insertBefore(node,attachment);
 if(m.media_removed)bubble.append(el('div','muted attachment-removed','Attachment removed'));
 if(m.text){const text=el('div','message-text');text.dir='auto';text.append(linkText(m.text));bubble.append(text);}
 if(m.reactions?.length)bubble.append(messageReactions(m));
 const meta=el('small','');
 if(m.edited_at)meta.append(el('span','','edited'));
 meta.append(el('span','',hhmm(m.ts)));
 if(own)meta.append(tick(m,read));
 bubble.append(meta);
 return {node:wrap,bubble,attachment,mediaSignature,signature,avatarSlot,avatarKey};
}
function messageQuote(id,original){
 const quote=button('',()=>S.messages.has(id)?focusMessage(id):toast('The original message is no longer available.'),'reply-preview');
 const [sender,preview,color]=original||['Reply','Original message unavailable'];
 if(color)quote.dataset.groupColor=color;
 const text=el('span','reply-quote-text');
 text.dir='auto';text.textContent=preview.slice(0,160);
 quote.append(el('strong','reply-quote-name',sender),text);
 return quote;
}
function messageReactions(message){
 const reactions=el('div','reactions');
 const counts=new Map();
 for(const entry of message.reactions){
  const people=counts.get(entry.emoji)||[];
  people.push(entry.user_id);counts.set(entry.emoji,people);
 }
 for(const [emoji,people]of counts){
  const mine=people.includes(S.me.id);
  const standard=quickReactions.some(([value])=>value===emoji);
  const pill=button('',()=>react(message.id,standard?emoji:''),'reaction'+(mine?' mine':''));
  if(!standard&&!mine)pill.disabled=true;
  pill.setAttribute('aria-pressed',String(mine));
  pill.setAttribute('aria-label',emoji+' '+people.length+(people.length===1?' reaction':' reactions'));
  pill.append(el('span','reaction-emoji',emoji));
  if(people.length<=2&&people.every(id=>id===S.me.id||S.profiles[id])){
   const faces=el('span','reaction-avatars');faces.setAttribute('aria-hidden','true');
   for(const id of people)faces.append(avatar(id===S.me.id?S.me:id,'reaction-avatar'));
   pill.append(faces);
  }else pill.append(el('span','reaction-count',String(people.length)));
  reactions.append(pill);
 }
 return reactions;
}

function renderMedia(media){const box=el('div','attachment');
 if(media.kind==='image'){const b=button('',async()=>{const url=await mediaURL(media);showImage(url,media.name);},'photo-button');const img=el('img','photo');img.alt=media.name;img.loading='lazy';b.append(img);box.append(b);mediaURL(media).then(url=>img.src=url).catch(()=>{b.replaceChildren(el('span','','Photo unavailable. Tap to retry.'));});}
 else if(media.kind==='voice')box.append(renderVoicePlayer(media));
 else if(['audio','video'].includes(media.kind)){const node=el(media.kind==='video'?'video':'audio','media-player');node.controls=true;node.preload='none';node.setAttribute('aria-label',media.kind==='voice'?'Voice message':media.name);if(node.tagName==='VIDEO')node.playsInline=true;box.append(node);mediaURL(media).then(url=>node.src=url).catch(()=>box.append(button('Retry loading',()=>{mediaCache.delete(media.id);return mediaURL(media).then(url=>node.src=url);},'text-btn')));box.append(button(media.name+' · '+sizeText(media.size),()=>downloadMedia(media),'file-label'));}
 else{const file=button('',()=>downloadMedia(media),'file-card'),ic=el('span','file-icon');ic.innerHTML=icon('file');const name=el('span','');name.append(el('b','',media.name),el('small','',sizeText(media.size)+' · Download'));file.append(ic,name);box.append(file);}return box;
}
const sizeText=size=>size<1024?size+' B':size<1048576?(size/1024).toFixed(1)+' KB':(size/1048576).toFixed(1)+' MB';
function releaseMedia(id){
 pauseVoicePlayback(id);
 const cached=mediaCache.get(id);
 mediaCache.delete(id);
 if(cached)cached.then(url=>URL.revokeObjectURL(url)).catch(()=>{});
}
function mediaURL(media){if(mediaCache.has(media.id))return mediaCache.get(media.id);const p=fetch(API+'?a=media',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:S.token,id:media.id})}).then(async r=>{if(!r.ok)throw new Error('Unable to load attachment.');const blob=await r.blob();return URL.createObjectURL(new Blob([blob],{type:media.mime}));}).catch(e=>{if(mediaCache.get(media.id)===p)mediaCache.delete(media.id);throw e;});mediaCache.set(media.id,p);return p;}
async function downloadMedia(media){const a=el('a');a.href=await mediaURL(media);a.download=media.name;document.body.append(a);a.click();a.remove();}
function showImage(url,name){showDialog(name,body=>{const img=el('img','lightbox');img.src=url;img.alt=name;body.append(img);},[{text:'Download',fn:()=>{const a=el('a');a.href=url;a.download=name;a.click();}}]);}
function focusMessage(id){const m=$('msg-'+id);if(!m){toast('This message is no longer available.');return;}m.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});m.classList.add('highlight');setTimeout(()=>m.classList.remove('highlight'),1800);}
function markSeen(){if(document.hidden||!document.hasFocus()||!S.peer)return;const messages=conversationMessages(S.peer),last=messages.at(-1)?.id||0;if(last>Number(saved(key('seen'))||0)||Number(st(S.peer).unread)){saved(key('seen'),String(last));const p=S.peer;if(S.states[p])S.states[p].unread=0;call('read',{peer:p,upto:last}).catch(()=>{saved(key('seen',p),'0');});} }
function openChat(id,{focusListRow=false}={}){
 id=Number(id);
 if(!S.profiles[id])return;
 returnFocusToChatRow=focusListRow;
 saveMessagePosition();
 if(toastPeer===id)dismissToast();
 const alreadyOpen=!!S.peer,changed=S.peer!==id;
 if(changed)pauseVoicePlayback();
 clearChatSelection();saveDraft();composerVisit++;
 if(record)cancelRecording();
 S.peer=id;messagePosition=savedMessagePosition(id);$('chat').inert=false;
 updateChatListInteraction();
 S.selected.clear();S.selecting=false;S.reply=S.edit=null;S.search='';
 $('message-query').value='';$('searchbar').hidden=true;
 $('chat').classList.remove('searching');
 closeEmojiPanel();$('t').value=draft(id);
 $('chead').hidden=false;$('welcome').hidden=true;
 $('app').classList.add('open');
 hideMenu();render();
 if(changed&&(alreadyOpen||!narrowLayout.matches))animateSurface($('msgs'),'page');
 closePanel();
 document.title=title(id)+' · PAYA';
 if(!narrowLayout.matches)$('t').focus({preventScroll:true});
}
function closeChat(){
 saveMessagePosition();
 if(narrowLayout.matches&&S.peer)moveFocusToChatList(returnFocusToChatRow?S.peer:null);
 pauseVoicePlayback();
 saveDraft();
 const visit=++composerVisit;
 renderedRows.clear();
 if(record)cancelRecording();
 S.peer=null;renderedPeer=null;messagePosition=null;S.selecting=false;
 updateChatListInteraction();hideMentionSuggestions();
 const chat=$('chat');
 chat.inert=true;
 $('app').classList.remove('open');
 closeEmojiPanel();
 hideMenu();
 renderList();
 function clearChat(){
  if(visit!==composerVisit||S.peer)return;
  for(const id of ['chead','f','selection-bar','blocked-bar','searchbar','pinned-message','attention-jump','jump'])$(id).hidden=true;
  chat.classList.remove('has-pin');
  messageHistory.replaceChildren();$('welcome').hidden=false;
  chat.inert=false;
 }
 if(narrowLayout.matches&&!reduceMotion.matches&&typeof chat.getAnimations==='function'){
  // Keep the messages visible until the exit motion completes or is interrupted.
  Promise.allSettled(chat.getAnimations().map(animation=>animation.finished)).then(clearChat);
 }else clearChat();
}
function updateChatListInteraction(){
 const openOnMobile=!!S.peer&&narrowLayout.matches;
 $('side').inert=openOnMobile;
 $('mobile-nav').inert=openOnMobile;
}
function moveFocusToChatList(peer){
 requestAnimationFrame(()=>{
  if(S.peer||document.activeElement===$('q'))return;
  const list=$('list');
  const row=peer?list.querySelector('[data-chat-key="'+peer+'"]'):null;
  (row||list).focus({preventScroll:true});
 });
}
function saveDraft(){if(S.peer&&!S.edit)saved(key('draft'),$('t').value||null);}
function renderComposer(){
 if(!S.peer){
  hideMentionSuggestions();
  $('f').hidden=$('selection-bar').hidden=$('blocked-bar').hidden=true;
  renderVoiceSendStatus();
  return;
 }
 const group=S.profiles[S.peer],blocked=S.blocked.includes(S.peer);
 const sending=sendingRights(),readonly=!sending.text&&!sending.media;
 if(record&&(S.selecting||blocked||!sending.media))cancelRecording();
 if(S.edit&&!sending.text){S.edit=null;$('t').value=draft(S.peer);}
 $('f').hidden=S.selecting||blocked||readonly;
 $('selection-bar').hidden=!S.selecting;
 $('chead').inert=S.selecting;
 closeEmojiForSelection();
 $('blocked-bar').hidden=S.selecting||(!blocked&&!readonly);
 if(blocked)$('blocked-bar').replaceChildren(button('Unblock user',()=>setBlock(false),'text-btn'));
 else if(readonly)$('blocked-bar').textContent=group?.kind==='channel'?'Only authorized channel administrators can post.':'Sending messages is restricted in this group.';
 $('selection-count').textContent=S.selected.size+' selected';
 for(const id of ['select-copy','select-forward','select-delete'])$(id).disabled=!S.selected.size;
 updateComposer();
 renderVoiceSendStatus();
}
function updateComposer(){
 const sending=sendingRights(),input=$('t'),text=sending.text?input.value.trim():'',voiceActive=!!record;
 const showContext=!voiceActive&&!!(S.reply||S.edit),cancel=$('reply-cancel');
 cancel.hidden=cancel.disabled=!showContext;
 const replyBar=$('reply-bar');
 replyBar.hidden=!showContext;
 $('reply-reveal').inert=!showContext;
 input.disabled=!sending.text;
 input.placeholder=sending.text?'Message':'Attachments only';
 $('emoji').disabled=!sending.text;
 $('attach').disabled=!sending.media;
 const keepEditorFocused=voiceActive&&mobileComposer.matches&&document.activeElement===input;
 $('f').classList.toggle('voice-keep-keyboard',keepEditorFocused);
 $('text-composer').hidden=voiceActive&&!keepEditorFocused;
 $('recording').hidden=!voiceActive;
 $('f').classList.toggle('voice-active',voiceActive);
 $('f').classList.toggle('voice-gesture',sending.media&&!S.edit&&!text);
 if(voiceActive){
  hideMentionSuggestions();
  renderRecording();
  return;
 }
 $('record-lock-cue').hidden=true;
 setComposerAction(S.edit?'check':text?'send':'mic',S.edit?'Save edited message':text?'Send message':'Record voice message',sendBusy||(!text&&!S.edit&&!sending.media));
 $('t').style.height='auto';
 $('t').style.height=Math.min(144,$('t').scrollHeight)+'px';
 if(showContext){
  const message=S.messages.get(S.reply||S.edit);
  replyBar.dataset.groupColor=!S.edit&&message&&S.profiles[S.peer]?.kind==='group'?
   groupMemberColor(S.peer,message.sender_id):'';
  const title=S.edit?'Editing message':message?dn(S.profiles[message.sender_id]):'Reply';
  const preview=summary(message).slice(0,140);
  if($('reply-label').textContent!==title)$('reply-label').textContent=title;
  if($('reply-text').textContent!==preview)$('reply-text').textContent=preview;
 }
 updateMentionSuggestions();
}
function setComposerAction(symbol,label,disabled=false){
 const go=$('go');
 if(go.dataset.actionIcon!==symbol){
  const changing=!!go.dataset.actionIcon;
  go.dataset.actionIcon=symbol;go.innerHTML=icon(symbol);
  if(changing)animateSurface(go.firstElementChild,'icon');
 }
 go.setAttribute('aria-label',label);
 go.disabled=disabled;
}
function cancelContext(){S.reply=S.edit=null;updateComposer();}
let mentionListKey='',mentionIndex=0,mentionDismissed='';
function mentionAtCaret(){
 const input=$('t'),caret=input.selectionStart;
 if(!S.peer||$('f').hidden||record||document.activeElement!==input||caret!==input.selectionEnd)return null;
 const prefix=input.value.slice(0,caret);
 const match=prefix.match(/(?<![\p{L}\p{N}\p{M}_.@%+\/-])@([a-z0-9_]{0,32})$/iu);
 if(!match||/(?:^|\s)https?:\/\/\S*$/iu.test(prefix))return null;
 const suffix=input.value.slice(caret).match(/^[a-z0-9_]*/i)[0];
 const start=caret-match[0].length,end=caret+suffix.length;
 return {start,end,query:match[1].toLowerCase(),key:JSON.stringify([composerVisit,caret,input.value])};
}
function hideMentionSuggestions(){
 $('mention-list').hidden=true;
 $('t').removeAttribute('aria-activedescendant');
}
function selectMentionOption(index,scroll=false){
 const options=$('mention-list').children;
 mentionIndex=(index+options.length)%options.length;
 for(const [i,option]of Array.from(options).entries())option.setAttribute('aria-selected',String(i===mentionIndex));
 const active=options[mentionIndex];
 $('t').setAttribute('aria-activedescendant',active.id);
 if(scroll)active.scrollIntoView({block:'nearest'});
}
function insertMention(handle){
 const input=$('t'),token=mentionAtCaret();
 if(!token)return;
 const next=input.value[token.end]||'';
 const separates=/[\s.,!?;:،؛؟)\]}]/u.test(next);
 const value='@'+handle+(separates?'':' ');
 if(input.value.length-(token.end-token.start)+value.length>input.maxLength){
  toast('The message is too long to add this mention.');return;
 }
 input.setRangeText(value,token.start,token.end,'end');
 if(separates&&/[ \t]/.test(next))input.setSelectionRange(input.selectionEnd+1,input.selectionEnd+1);
 mentionDismissed=mentionAtCaret()?.key||'';
 input.dispatchEvent(new Event('input',{bubbles:true}));
 hideMentionSuggestions();
}
function updateMentionSuggestions(){
 const token=mentionAtCaret();
 if(!token||token.key===mentionDismissed){hideMentionSuggestions();return;}
 const candidates=S.peer<0?S.profiles[S.peer]?.members||[]:[S.peer,...S.contacts];
 const users=[...new Set(candidates)].filter(id=>id!==S.me.id).map(id=>S.profiles[id])
  .filter(user=>user?.handle&&(user.handle.startsWith(token.query)||dn(user).toLowerCase().includes(token.query)))
  .sort((a,b)=>Number(b.handle.startsWith(token.query))-Number(a.handle.startsWith(token.query))||a.handle.localeCompare(b.handle));
 if(!users.length){hideMentionSuggestions();return;}
 const list=$('mention-list'),key=JSON.stringify([token.key,users.map(user=>[user.id,user.handle,user.name,user.profile_version,!!user.avatar])]);
 if(mentionListKey!==key||list.hidden){
  const opening=list.hidden;
  const rows=users.map(user=>{
   const row=el('div','mention-option'),labels=el('span','mention-option-labels');
   row.id='mention-user-'+user.id;
   row.dataset.handle=user.handle;
   row.setAttribute('role','option');
   labels.append(el('strong','',dn(user)),el('span','','@'+user.handle));
   row.append(avatar(user.id,'s'),labels);
   row.onpointerdown=e=>e.preventDefault();
   row.onclick=()=>insertMention(user.handle);
   return row;
  });
  list.replaceChildren(...rows);
  list.scrollTop=0;list.hidden=false;
  mentionListKey=key;
  selectMentionOption(0);
  if(opening)animateSurface(list,'notice');
 }
}
function queueText(peer,text,reply){
 const key=[...crypto.getRandomValues(new Uint8Array(16))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
 const node=el('div','message-row outgoing'),bubble=el('article','b me');
 const message=el('div','message-text'),status=el('small','outgoing-status');
 message.dir='auto';message.append(linkText(text));
 const job={key,peer,text,reply,node,status,token:S.token};
 if(reply){
  const original=S.messages.get(reply);
  if(original)bubble.append(messageQuote(reply,[dn(S.profiles[original.sender_id]),summary(original)]));
 }
 bubble.append(message,status);node.append(bubble);
 outgoingTexts.set(key,job);
 sendText(job);
 renderMessages(true);
 animateSurface(bubble,'notice');
}
function sendText(job){
 job.status.textContent='Sending…';
 textSendTail=textSendTail.then(async()=>{
  if(job.token!==S.token||!outgoingTexts.has(job.key))return;
  try{
   const m=await call('send',{to:job.peer,text:job.text,reply_to:job.reply,text_key:job.key});
   if(job.token!==S.token)return;
   const pending=outgoingTexts.delete(job.key);
   if(pending||!S.messages.has(m.id))S.messages.set(m.id,m);
   renderList();
   if(S.peer===job.peer)renderMessages();
  }catch(error){
   if(job.token!==S.token||!outgoingTexts.has(job.key))return;
   const retry=button('Retry',()=>sendText(job),'text-btn');
   const dismiss=button('Dismiss',()=>{outgoingTexts.delete(job.key);if(S.peer===job.peer)renderMessages();},'text-btn');
   job.status.replaceChildren(el('span','',errText[error?.error]||'Could not send'),retry,dismiss);
  }
 });
}
async function submit(){
 if(sendBusy||!S.peer)return;
 if(record){if(record.mode!=='held')finishRecording();return;}
 const input=$('t'),initial=input.value,text=sendingRights().text?initial.trim():'',p=S.peer,visit=composerVisit,edit=S.edit;
 if(!text&&!edit){await startRecording('locked');return;}
 if(!edit){
  queueText(p,text,S.reply);
  input.value='';
  saved(key('draft',p),null);
  cancelContext();
  return;
 }
 sendBusy=true;$('go').disabled=true;
 try{
  const m=await call('edit',{id:edit,text});
  S.messages.set(m.id,m);
  const sameComposer=S.peer===p&&composerVisit===visit;
  if(sameComposer&&input.value===initial&&S.edit===edit){
   input.value=draft(p);
   cancelContext();
  }
  render();
  if(sameComposer)renderMessages(true);
 }catch(e){report(e);}finally{sendBusy=false;updateComposer();}
}
for(const id of ['go','emoji','attach','reply-cancel','record-cancel']){
 $(id).addEventListener('pointerdown',event=>{
  if(event.button===0&&event.isPrimary&&mobileComposer.matches&&document.activeElement===$('t'))event.preventDefault();
 });
}
$('f').onsubmit=e=>{e.preventDefault();submit();};$('t').oninput=()=>{updateComposer();saveDraft();if(S.peer&&Date.now()-typingAt>3000){typingAt=Date.now();call('typing',{peer:S.peer,active:!!$('t').value.trim()}).catch(()=>{});}};
$('t').onkeydown=e=>{
 if(e.isComposing)return;
 const list=$('mention-list');
 if(!list.hidden){
  if(!e.shiftKey&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
   e.preventDefault();selectMentionOption(mentionIndex+(e.key==='ArrowDown'?1:-1),true);return;
  }
  if(e.key==='Escape'){
   e.preventDefault();mentionDismissed=mentionAtCaret()?.key||'';hideMentionSuggestions();return;
  }
  if((e.key==='Enter'||e.key==='Tab')&&!e.shiftKey){
   e.preventDefault();insertMention(list.children[mentionIndex].dataset.handle);return;
  }
 }
 if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();if($('t').value.trim()||S.edit)submit();}
};
for(const event of ['focus','click','selectionchange','compositionend'])$('t').addEventListener(event,updateMentionSuggestions);
$('t').addEventListener('blur',()=>{
 hideMentionSuggestions();
 if(record)updateComposer();
});
$('t').addEventListener('beforeinput',event=>{if(record)event.preventDefault();});
$('t').addEventListener('focus',()=>{
 if($('chat').classList.contains('emoji-docked')&&!emojiReturnTimer)returnToKeyboard();
});
$('t').addEventListener('keyup',e=>{
 if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key))updateMentionSuggestions();
});
$('reply-cancel').onclick=()=>{if(S.edit){$('t').value=draft(S.peer);}cancelContext();};
$('back').onclick=closeChat;$('chat-title').onclick=()=>openProfile(S.peer);$('chat-search').onclick=()=>toggleSearch(true);
$('more').onclick=chatHeaderMenu;
function chatHeaderMenu(event){
 const peer=S.peer,profile=S.profiles[peer],trigger=event.currentTarget;
 if(!profile)return;
 if(menuTrigger===trigger){hideMenu(true);return;}
 const room=peer<0,kind=profile.kind==='channel'?'channel':'group';
 const silenced=muted(peer),items=[];
 if(peer!==S.me.id)items.push(silenced
  ?{icon:'mute',text:'Unmute',fn:()=>setState(peer,{muted_until:0})}
  :{icon:'bell',text:'Mute',tail:true,fn:()=>muteDialog(peer)},null);
 items.push({icon:'search',text:'Search',fn:()=>toggleSearch(true)});
 if(!room)items.push({icon:'image',text:'Change background',fn:()=>chatWallpaperDialog(peer)});
 if(room&&canManageGroup(peer))items.push({icon:'settings',text:'Manage '+kind,fn:()=>manageGroup(peer)});
 items.push({icon:'clean',text:room?'Clear history for me':'Clear history',fn:()=>deleteChatDialog(peer,false)});
 if(!room)items.push({icon:'trash',text:'Delete chat',danger:true,fn:()=>deleteChatDialog(peer,true)});
 else if(profile.owner_id!==S.me.id)items.push({icon:'logout',text:'Leave '+kind,danger:true,fn:()=>leaveGroupDialog(peer)});
 menuAt(items,0,0,{trigger,anchor:trigger.getBoundingClientRect(),variant:room?'room':'private'});
}

messagePane.onscroll=()=>{
 trackMessagePosition();
 $('jump').hidden=messageEndDistance()<180;
 clearTimeout(positionTimer);
 positionTimer=setTimeout(saveMessagePosition,180);
};
$('jump').onclick=()=>{messagePosition={end:true};applyMessagePosition();saveMessagePosition();};
// Completed touch gestures must not activate a tap when the finger lifts.
const chatSelectionHoldMs=450;
let suppressTouchRelease=false;
document.addEventListener('pointerdown',event=>{
 if(event.isPrimary)suppressTouchRelease=false;
},true);
document.addEventListener('click',event=>{
 if(!suppressTouchRelease||event.detail===0)return;
 suppressTouchRelease=false;
 event.preventDefault();
 event.stopImmediatePropagation();
},true);
const replySwipeDistance=56;
let replySwipe=null;
const replyCue=el('span','reply-swipe-cue');
replyCue.innerHTML=icon('reply');
replyCue.setAttribute('aria-hidden','true');
messagePane.addEventListener('pointerdown',event=>{
 if(event.pointerType!=='touch'||!event.isPrimary||!canStartReply())return;
 if(event.target.closest('audio,video,input,[role=slider]'))return;
 const row=event.target.closest('.message-row');
 const bubble=row?.querySelector(':scope > .b');
 if(!bubble)return;
 const id=Number(row.id.slice(4));
 if(!id||!S.messages.has(id))return;
 replySwipe={id,peer:S.peer,pointer:event.pointerId,bubble,x:event.clientX,y:event.clientY,
  lastX:event.clientX,lastTime:event.timeStamp,velocity:0,locked:false};
});
messagePane.addEventListener('pointermove',event=>{
 const swipe=replySwipe;
 if(swipe?.pointer!==event.pointerId)return;
 if(swipe.peer!==S.peer||!canStartReply()||!$('menu').hidden){finishReplySwipe(event,false);return;}
 const distance=swipe.x-event.clientX,vertical=Math.abs(swipe.y-event.clientY);
 if(!swipe.locked){
  if((vertical>=12&&vertical>=Math.abs(distance))||distance<=-12){replySwipe=null;return;}
  if(distance<12||distance<vertical*1.35)return;
  swipe.locked=true;
  suppressTouchRelease=true;
  messagePane.setPointerCapture(event.pointerId);
  swipe.bubble.classList.add('reply-swiping');
  replyCue.classList.add('tracking');
  swipe.bubble.parentElement.append(replyCue);
 }
 swipe.velocity=(swipe.lastX-event.clientX)/Math.max(1,event.timeStamp-swipe.lastTime);
 swipe.lastX=event.clientX;swipe.lastTime=event.timeStamp;
 const pull=Math.max(0,distance);
 const offset=pull<=replySwipeDistance?pull:replySwipeDistance+Math.min(16,(pull-replySwipeDistance)*.24);
 swipe.bubble.style.translate=(-offset)+'px 0';
 replyCue.style.opacity=String(Math.min(1,pull/replySwipeDistance));
 replyCue.classList.toggle('ready',pull>=replySwipeDistance);
});
messagePane.addEventListener('pointerup',event=>finishReplySwipe(event,true));
messagePane.addEventListener('pointercancel',event=>finishReplySwipe(event,false));
messagePane.addEventListener('lostpointercapture',event=>{
 if(event.target===messagePane)finishReplySwipe(event,false);
});
function finishReplySwipe(event,released){
 const swipe=replySwipe;
 if(swipe?.pointer!==event.pointerId)return;
 replySwipe=null;
 if(!swipe.locked)return;
 swipe.bubble.classList.remove('reply-swiping');
 swipe.bubble.style.translate='';
 replyCue.classList.remove('tracking','ready');
 replyCue.style.opacity='';
 const distance=swipe.x-event.clientX;
 const flick=distance>=32&&swipe.velocity>=.6&&event.timeStamp-swipe.lastTime<85;
 if(released&&swipe.peer===S.peer&&(distance>=replySwipeDistance||flick))replyToMessage(swipe.id);
}
function canStartReply(){
 return !!S.peer&&!S.selecting&&!record&&!$('f').hidden;
}
function replyToMessage(id){
 const message=S.messages.get(id);
 if(!message||pm(message)!==S.peer||!canStartReply())return;
 const input=$('t');
 if(S.edit)input.value=draft(S.peer);
 S.reply=id;S.edit=null;
 updateComposer();
 if(!input.disabled)input.focus({preventScroll:true});
}

function contextual(node,fn,onTouch,skipControls=false){
 let timeout,start;
 node.oncontextmenu=e=>{
  e.preventDefault();e.stopPropagation();
  const touchMenu=e.pointerType==='touch';
  if((touchMenu&&suppressTouchRelease)||(onTouch&&(touchMenu||start)))return;
  fn(e.clientX,e.clientY);
 };
 node.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='touch'||!e.isPrimary)return;
  if(skipControls&&e.target.closest('audio,video,input,[role=slider]'))return;
  start=[e.clientX,e.clientY];
  timeout=setTimeout(()=>{
   if(onTouch){suppressTouchRelease=true;onTouch();}
   else {ignoreClickUntil=Date.now()+700;fn(...start);}
  },onTouch&&narrowLayout.matches?chatSelectionHoldMs:500);
 });
 const end=()=>{clearTimeout(timeout);start=null;};
 node.addEventListener('pointermove',e=>{if(start&&Math.hypot(e.clientX-start[0],e.clientY-start[1])>10)end();});
 for(const type of ['pointerup','pointercancel','pointerleave'])node.addEventListener(type,end);
}

function hideMenu(restoreFocus=false){
 const menu=$('menu');
 if(menu.hidden)return;
 const target=menuTrigger;
 menuTrigger=null;
 menu.inert=true;
 if(target?.hasAttribute('aria-expanded'))target.setAttribute('aria-expanded','false');
 menu.hidden=$('menu-shade').hidden=true;
 if(restoreFocus&&target?.isConnected)target.focus({preventScroll:true});
}
function menuAt(entries,x,y,{trigger=document.activeElement,reactionId,anchor,variant}={}){
 closeEmojiPanel();
 const menu=$('menu');
 if(menuTrigger!==trigger&&menuTrigger?.hasAttribute('aria-expanded'))menuTrigger.setAttribute('aria-expanded','false');
 menuTrigger=trigger;
 if(variant)menu.dataset.variant=variant;else delete menu.dataset.variant;
 menu.replaceChildren();
 if(reactionId){
  const strip=el('div','quick-reactions');strip.setAttribute('role','group');strip.setAttribute('aria-label','Reactions');
  for(const [emoji,label]of quickReactions){
   const b=el('button','quick-reaction',emoji);
   b.type='button';b.setAttribute('role','menuitem');b.setAttribute('aria-label',label);
   b.onclick=()=>{hideMenu(true);act(()=>react(reactionId,emoji));};
   strip.append(b);
  }
  menu.append(strip);
 }
 for(const entry of entries){
  if(!entry){menu.append(el('hr'));continue;}
  const b=el('button','menu-item'+(entry.danger?' danger':''));
  b.type='button';b.setAttribute('role','menuitem');b.innerHTML=icon(entry.icon);
  b.append(el('span','',entry.text));
  if(entry.tail){
   const tail=el('span','menu-tail');tail.innerHTML=icon('chevron');b.append(tail);
  }
  b.onclick=()=>{hideMenu(true);act(entry.fn);};
  if(trigger===$('t'))b.onpointerdown=event=>event.preventDefault();
  menu.append(b);
 }
 const availableHeight=window.visualViewport?.height||innerHeight;
 menu.style.maxHeight=anchor?Math.max(0,availableHeight-anchor.bottom-12)+'px':'';
 if(anchor){x=anchor.right-menu.offsetWidth;y=anchor.bottom+4;}
 menu.style.left=Math.max(8,Math.min(x,innerWidth-menu.offsetWidth-8))+'px';
 const top=Math.max(8,Math.min(y,availableHeight-menu.offsetHeight-8));
 menu.style.top=top+'px';
 menu.inert=false;menu.hidden=false;$('menu-shade').hidden=false;
 if(trigger?.hasAttribute('aria-expanded'))trigger.setAttribute('aria-expanded','true');
 if(trigger!==$('t'))menu.querySelector('button')?.focus({preventScroll:true});
}
$('menu-shade').onclick=()=>{
 if(menuTrigger===$('t')){
  $('t').blur();hideMenu();
 }else hideMenu(true);
};
$('menu').onkeydown=e=>{
 if(e.key==='Escape'){
  e.preventDefault();e.stopPropagation();hideMenu(true);return;
 }
 if(e.key==='Tab'){hideMenu(true);return;}
 const items=[...$('menu').querySelectorAll(e.key==='ArrowLeft'||e.key==='ArrowRight'?'.quick-reaction':'button')];
 const index=items.indexOf(document.activeElement);
 if(index<0)return;
 const direction={ArrowDown:1,ArrowRight:1,ArrowUp:-1,ArrowLeft:-1}[e.key];
 if(!direction)return;
 e.preventDefault();items[(index+direction+items.length)%items.length].focus();
};
function chatMenu(p,x=innerWidth-240,y=70,trigger){
 const profile=S.profiles[p];
 if(!p||!profile)return;
 const own=p===S.me.id,isRoom=p<0,kind=profile.kind==='channel'?'channel':'group';
 const state=st(p),pinned=!!Number(state.pinned),archived=!!Number(state.archived);
 const entries=[];
 if(isRoom&&canManageGroup(p))entries.push({icon:'settings',text:'Manage '+kind,fn:()=>manageGroup(p)});
 if(!own)entries.push({icon:muted(p)?'bell':'mute',text:muted(p)?'Unmute':'Mute…',fn:()=>muted(p)?setState(p,{muted_until:0}):muteDialog(p)});
 if(!isRoom||mayGroup(p,'change_info'))entries.push({icon:'timer',text:'Auto-Delete',tail:true,fn:()=>timerDialog(p)});
 entries.push(
  {icon:'select',text:'Select messages',fn:()=>{if(S.peer!==p)openChat(p);S.selecting=true;renderComposer();renderMessages();}},
  {icon:'search',text:'Search messages',fn:()=>{if(S.peer!==p)openChat(p);toggleSearch(true);}},
  {icon:pinned?'unpin':'pin',text:pinned?'Unpin chat':'Pin chat',fn:()=>setState(p,{pinned:!pinned})},
  {icon:'archive',text:archived?'Unarchive':'Archive chat',fn:()=>setState(p,{archived:!archived})},
  {icon:'check',text:'Mark as unread',fn:async()=>{if(S.peer===p)closeChat();await setState(p,{unread:1});}},
  {icon:'shield',text:'Privacy & data',fn:privacyDialog},
 );
 if(!own&&!isRoom)entries.push({icon:'block',text:S.blocked.includes(p)?'Unblock user':'Block user',fn:()=>blockDialog(p)});
 entries.push(
  null,
  {icon:'trash',text:isRoom?'Clear history for me':'Clear history',danger:true,fn:()=>deleteChatDialog(p,false)},
 );
 if(!isRoom)entries.push({icon:'trash',text:'Delete chat',danger:true,fn:()=>deleteChatDialog(p,true)});
 else if(profile.owner_id!==S.me.id)entries.push({icon:'logout',text:'Leave '+kind,danger:true,fn:()=>leaveGroupDialog(p)});
 menuAt(entries,x,y,{trigger});
}
function messageMenu(m,x,y){const pinned=S.pins[pm(m)]===m.id;const entries=[{icon:'reply',text:'Reply',fn:()=>replyToMessage(m.id)},{icon:'copy',text:'Copy text',fn:()=>copyText(m.text||summary(m))},{icon:'forward',text:'Forward',fn:()=>forwardDialog([m.id])},{icon:'bookmark',text:'Save to Saved Messages',fn:async()=>{await call('forward',{ids:[m.id],to:S.me.id});await refresh();toast('Saved to Saved Messages.');}},{icon:pinned?'unpin':'pin',text:pinned?'Unpin message':'Pin message',fn:()=>setMessagePin(m,pinned)},{icon:'select',text:'Select',fn:()=>startMessageSelection(m.id)}];const peer=pm(m),sending=sendingRights(peer);if(!sending.text&&!sending.media)entries.shift();if(mayGroup(peer,'pin_messages')){const shared=S.profiles[peer].shared_pin===m.id;entries.push({icon:shared?'unpin':'pin',text:shared?'Unpin for everyone':'Pin for everyone',fn:()=>setMessagePin(m,shared,true)});}if(m.sender_id===S.me.id&&sending.text)entries.splice(1,0,{icon:'edit',text:'Edit',fn:()=>{saveDraft();S.edit=m.id;S.reply=null;$('t').value=m.text;updateComposer();$('t').focus();}});if(m.media)entries.push({icon:'download',text:'Download',fn:()=>downloadMedia(m.media)});entries.push(null,{icon:'trash',text:'Delete',danger:true,fn:()=>deleteMessagesDialog([m.id])});menuAt(entries,x,y,{reactionId:m.id});}
function paintChatSelection(row){
 const picked=selectedChats.has(Number(row.dataset.chatKey));
 row.classList.toggle('chat-picked',picked);
 if(selectedChats.size)row.setAttribute('aria-pressed',String(picked));
 else row.removeAttribute('aria-pressed');
}
function selectedChatOptions(){
 const peers=[...selectedChats],mutables=peers.filter(peer=>peer!==S.me.id);
 return {
  peers,mutables,
  removable:peers.filter(peer=>peer>0||S.profiles[peer]&&S.profiles[peer].owner_id!==S.me.id),
  allMuted:mutables.length>0&&mutables.every(muted),
  allPinned:peers.every(peer=>Number(st(peer).pinned)),
  allArchived:peers.every(peer=>Number(st(peer).archived)),
 };
}
function renderChatBulkBar(){
 const bar=$('chat-bulk-bar'),active=selectedChats.size>0&&narrowLayout.matches;
 const side=$('side'),wasActive=side.classList.contains('chat-bulk-active');
 bar.hidden=!active;
 side.classList.toggle('chat-bulk-active',active);
 if(!wasActive&&!active)return;
 for(const row of $('list').querySelectorAll('[data-chat-key]'))paintChatSelection(row);
 if(!active)return;
 const options=selectedChatOptions();
 const count=String(options.peers.length);
 if($('chat-bulk-count').textContent!==count)$('chat-bulk-count').textContent=count;
 const controls=[
  ['mute',options.allMuted?'bell':'mute',options.allMuted?'Unmute selected chats':'Mute selected chats',!options.mutables.length],
  ['pin',options.allPinned?'unpin':'pin',options.allPinned?'Unpin selected chats':'Pin selected chats',false],
  ['archive','archive',options.allArchived?'Unarchive selected chats':'Archive selected chats',false],
  ['remove','trash','Remove selected chats',!options.removable.length],
 ];
 for(const [id,glyph,label,unavailable]of controls){
  const button=$('chat-bulk-'+id);
  if(button.dataset.i!==glyph){button.dataset.i=glyph;button.innerHTML=icon(glyph);}
  button.setAttribute('aria-label',label);button.title=label;
  button.disabled=chatBulkBusy||unavailable;
 }
 $('chat-bulk-close').disabled=chatBulkBusy;
}
function toggleChatSelection(peer){
 if(chatBulkBusy||!S.profiles[peer])return;
 const first=!selectedChats.size;
 if(!selectedChats.delete(peer))selectedChats.add(peer);
 if(first)hideMenu();
 renderChatBulkBar();
 if(first)animateSurface($('chat-bulk-bar'),'icon');
}
function clearChatSelection(restoreFocus=false){
 if(!selectedChats.size)return;
 const first=selectedChats.values().next().value;
 selectedChats.clear();renderChatBulkBar();
 if(restoreFocus)($('list').querySelector('[data-chat-key="'+first+'"]')||$('mobile-menu')).focus({preventScroll:true});
}
async function runChatBulk(peers,operation){
 if(chatBulkBusy||!peers.length)return;
 chatBulkBusy=true;renderChatBulkBar();
 const failures=[];
 try{
  for(const peer of peers){
   try{await operation(peer);}
   catch(error){failures.push(peer);}
  }
  selectedChats.clear();
  for(const peer of failures)selectedChats.add(peer);
  await refresh();
  if(failures.length)toast((peers.length-failures.length)+' updated. '+failures.length+' could not be updated.');
 }finally{chatBulkBusy=false;renderChatBulkBar();}
}
const chatMutePeriods=[['For 1 hour',3600],['For 8 hours',28800],['For 2 days',172800],['Forever',2147483647]];
const muteUntil=seconds=>seconds===2147483647?seconds:Math.floor(Date.now()/1000)+seconds;
$('chat-bulk-close').onclick=()=>clearChatSelection(true);
$('chat-bulk-mute').onclick=()=>act(()=>{
 const {mutables,allMuted}=selectedChatOptions();
 const apply=until=>runChatBulk(mutables,peer=>call('chat_state',{peer,muted_until:until}));
 if(allMuted)return apply(0);
 showDialog('Mute selected chats',body=>body.append(el('p','muted','Choose how long to silence notifications.')),
  chatMutePeriods.map(([text,seconds])=>({text,fn:()=>apply(muteUntil(seconds))})));
});
$('chat-bulk-pin').onclick=()=>act(()=>{
 const {peers,allPinned}=selectedChatOptions();
 return runChatBulk(peers,peer=>call('chat_state',{peer,pinned:!allPinned}));
});
$('chat-bulk-archive').onclick=()=>act(()=>{
 const {peers,allArchived}=selectedChatOptions();
 return runChatBulk(peers,peer=>call('chat_state',{peer,archived:!allArchived}));
});
$('chat-bulk-remove').onclick=()=>{
 const {peers,removable}=selectedChatOptions();
 const groups=removable.filter(peer=>S.profiles[peer]?.kind==='group').length;
 const channels=removable.filter(peer=>S.profiles[peer]?.kind==='channel').length;
 const direct=removable.filter(peer=>peer>0).length;
 const actions=[];
 if(direct)actions.push('Delete '+direct+(direct===1?' chat':' chats')+' from your account');
 if(groups)actions.push('Leave '+groups+(groups===1?' group':' groups'));
 if(channels)actions.push('Leave '+channels+(channels===1?' channel':' channels'));
 showDialog('Remove selected chats?',body=>{
  const list=el('ul','bulk-chat-summary');
  for(const action of actions)list.append(el('li','',action));
  body.append(list);
  if(peers.length>removable.length)body.append(el('p','hint','Groups and channels you own stay in your list.'));
 },[{text:'Cancel',fn:()=>{}},{text:'Remove',danger:true,fn:()=>runChatBulk(removable,
  peer=>call(peer>0?'delete_chat':'group_leave',{peer}))}]);
};
narrowLayout.addEventListener('change',event=>{
 updateChatListInteraction();
 if(!event.matches)clearChatSelection();
});
async function setState(p,data){await call('chat_state',{peer:p,...data});await refresh();}
function muteDialog(p,onChange){showDialog('Mute notifications',body=>body.append(el('p','muted','Choose how long this chat should stay silent.')),chatMutePeriods.map(([text,value])=>({text,fn:async()=>{await setState(p,{muted_until:muteUntil(value)});onChange?.();}})));}
function timerDialog(p){showDialog('Auto-Delete messages',body=>body.append(el('p','muted','New messages will be deleted for everyone after the selected time. Existing messages keep their current expiry.')),[...[['Off',0],['24 hours',86400],['7 days',604800],['1 month',2592000]].map(([text,value])=>({text:(S.timers[p]===value?'✓ ':'')+text,fn:async()=>{await call('timer',{peer:p,seconds:value});await refresh();}}))]);}
function blockDialog(p){const blocked=S.blocked.includes(p);confirmDialog((blocked?'Unblock ':'Block ')+title(p)+'?',blocked?'Messages can be exchanged again.':'You and this user will not be able to exchange direct messages.',async()=>{await call('block',{peer:p,blocked:!blocked});await refresh();},!blocked);}
async function setBlock(blocked){await call('block',{peer:S.peer,blocked});await refresh();}
function deleteChatDialog(p,remove){let both;showDialog((remove?'Delete chat with ':'Clear history with ')+title(p)+'?',body=>{body.append(el('p','','This action permanently removes the selected history.'));if(p>0&&p!==S.me.id){both=checkbox('Also delete for '+title(p),false);body.append(both.label);}body.append(el('p','hint',remove?'New messages can create this chat again.':'The conversation stays in your list.'));},[{text:'Cancel',fn:()=>{}},{text:remove?'Delete chat':'Clear history',danger:true,fn:async()=>{await call(remove?'delete_chat':'clear_chat',{peer:p,both:!!both?.input.checked});if(remove&&S.peer===p)closeChat();await refresh();}}]);}
function deleteMessagesDialog(ids){const messages=ids.map(id=>S.messages.get(id)).filter(Boolean);if(!messages.length)return;const canBoth=messages.every(m=>m.receiver_id>0||m.sender_id===S.me.id||mayGroup(m.receiver_id,'delete_messages'));let both;showDialog('Delete '+messages.length+' message'+(messages.length===1?'':'s')+'?',body=>{body.append(el('p','','Deleted messages cannot be restored.'));if(canBoth){both=checkbox('Also delete for everyone',false);body.append(both.label);}},[{text:'Cancel',fn:()=>{}},{text:'Delete',danger:true,fn:async()=>{await call('delete_messages',{ids,both:!!both?.input.checked});S.selected.clear();S.selecting=false;await refresh();}}]);}
function startMessageSelection(id){
 if(!S.messages.has(id)||pm(S.messages.get(id))!==S.peer)return;
 hideMenu();
 S.selecting=true;
 if(!S.selected.has(id))toggleSelect(id);
}
function closeMessageSelection(){
 S.selecting=false;S.selected.clear();renderComposer();renderMessages();
}
function closeEmojiForSelection(){
 if(!S.selecting)return;
 if(!$('emoji-panel').hidden)closeEmojiPanel();
 if(document.activeElement===$('t'))$('t').blur();
}
function toggleSelect(id){
 if(S.selected.has(id))S.selected.delete(id);
 else if(S.selected.size<100)S.selected.add(id);
 else{toast('Select up to 100 messages at a time.');return;}
 if(!S.selected.size){closeMessageSelection();return;}
 renderComposer();renderMessages();
}
$('select-close').onclick=closeMessageSelection;$('select-delete').onclick=()=>deleteMessagesDialog([...S.selected]);$('select-forward').onclick=()=>forwardDialog([...S.selected]);$('select-copy').onclick=()=>act(()=>copyText([...S.selected].sort((a,b)=>a-b).map(id=>S.messages.get(id)?.text||summary(S.messages.get(id))).join('\n')));
async function copyText(text){try{await navigator.clipboard.writeText(text);}catch{const n=el('textarea');n.value=text;document.body.append(n);n.select();const ok=document.execCommand('copy');n.remove();if(!ok)throw new Error('Clipboard access is unavailable in this browser.');}toast('Copied to clipboard.');}
async function react(id,emoji){const m=await call('react',{id,emoji});S.messages.set(m.id,m);renderMessages();}
function forwardDialog(ids){ids=[...ids].sort((a,b)=>a-b);showDialog('Forward to',body=>{const q=el('input','field');q.placeholder='Search conversations';q.setAttribute('aria-label','Search forwarding recipients');const results=el('div','recipient-list');const renderRecipients=()=>{results.replaceChildren();const candidates=new Set([S.me.id,...chats().map(c=>c.p),...S.contacts]);for(const p of candidates){const u=S.profiles[p];if(!u||S.blocked.includes(p)||(!sendingRights(p).text&&!sendingRights(p).media)||!title(p).toLowerCase().includes(q.value.toLowerCase()))continue;const b=button('',async()=>{await call('forward',{to:p,ids});S.selecting=false;S.selected.clear();$('dialog').close();await refresh();toast('Forwarded.');},'person-row');b.append(avatar(p,'s'),el('b','',title(p)));results.append(b);}};q.oninput=renderRecipients;body.append(q,results);renderRecipients();});}
let dialogSerial=0,dialogCleanup=null;
function showDialog(titleText,build,actions=[]){if($('dialog').open)$('dialog').close();if(dialogCleanup){dialogCleanup();dialogCleanup=null;}const version=++dialogSerial;$('dialog-title').textContent=titleText;$('dialog-body').replaceChildren();$('dialog-actions').replaceChildren();build($('dialog-body'));for(const action of actions)$('dialog-actions').append(button(action.text,async()=>{await action.fn();if(dialogSerial===version&&$('dialog').open)$('dialog').close();},action.danger?'text-btn danger':'text-btn'));$('dialog').showModal();}
$('dialog-close').onclick=()=>$('dialog').close();$('dialog').addEventListener('close',()=>{if(!$('dialog').open&&dialogCleanup){dialogCleanup();dialogCleanup=null;}});$('dialog').onclick=e=>{if(e.target===$('dialog')){const r=$('dialog').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('dialog').close();}};
function confirmDialog(titleText,text,fn,danger=false){showDialog(titleText,body=>body.append(el('p','',text)),[{text:'Cancel',fn:()=>{}},{text:'Confirm',fn,danger}]);}
function checkbox(text,checked){const label=el('label','check-field'),input=el('input');input.type='checkbox';input.checked=checked;label.append(input,el('span','',text));return{label,input};}
function field(label,value='',type='text'){const wrapper=el('label','field-label',label),input=el('input','field');input.type=type;input.value=value;wrapper.append(input);return{wrapper,input};}
function toggleSearch(open){$('searchbar').hidden=!open;$('chat').classList.toggle('searching',open);if(open)$('message-query').focus();else{S.search='';$('message-query').value='';renderMessages();}}
function updateSearchCount(){$('search-count').textContent=S.search?(S.matches.length?(S.matchIndex%S.matches.length+1)+' / '+S.matches.length:'No results'):'';$('search-prev').disabled=$('search-next').disabled=!S.matches.length;}
function searchStep(direction){if(!S.matches.length)return;S.matchIndex=(S.matchIndex+direction+S.matches.length)%S.matches.length;focusMessage(S.matches[S.matchIndex]);updateSearchCount();}
$('message-query').oninput=()=>{S.search=$('message-query').value.trim();S.matchIndex=0;renderMessages();if(S.matches.length)focusMessage(S.matches[0]);};$('message-query').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();searchStep(e.shiftKey?-1:1);}};$('search-prev').onclick=()=>searchStep(-1);$('search-next').onclick=()=>searchStep(1);$('search-close').onclick=()=>toggleSearch(false);
$('archive-row').onclick=()=>{clearChatSelection();S.archived=!S.archived;renderList();animateSurface($('list'),'tab');};
function setChatFilter(value){
 if(S.tab===value){renderList();return;}
 clearChatSelection();S.tab=value;
 document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('on',b.dataset.tab===value));
 renderList();
 animateSurface($('list'),'tab');
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>setChatFilter(b.dataset.tab));
$('q').oninput=()=>renderList();
function moveChatFocus(event){
 const direction=event.key==='ArrowDown'?1:event.key==='ArrowUp'?-1:0;
 if(!direction||event.altKey||event.ctrlKey||event.metaKey)return;
 const results=[$('q'),...$('list').querySelectorAll('[data-chat-key],.search-people')];
 const index=results.indexOf(document.activeElement);
 if(index<0)return;
 const next=results[Math.min(results.length-1,Math.max(0,index+direction))];
 if(next!==document.activeElement){event.preventDefault();next.focus();}
}
$('q').onkeydown=e=>{
 if(e.key==='Enter'&&!e.isComposing){e.preventDefault();userSearch($('q').value);}
 else moveChatFocus(e);
};
$('list').addEventListener('keydown',moveChatFocus);
function mainMenu(e){
 const trigger=e.currentTarget;
 if(menuTrigger===trigger){hideMenu(true);return;}
 const light=document.documentElement.dataset.theme==='light';
 const items=[
  {icon:light?'moon':'sun',text:light?'Dark mode':'Light mode',fn:()=>changeSettings({theme:light?'dark':'light'})},
  null,
  {icon:'user',text:'Contacts',fn:()=>openMobileDestination('contacts')},
  {icon:'edit',text:'New chat',fn:()=>userSearch('')},
  null,
  {icon:'group',text:'New group',fn:newGroupDialog},
  {icon:'bookmark',text:'Saved Messages',fn:()=>openChat(S.me.id)},
 ];
 menuAt(items,e.clientX||12,e.clientY||58,{
  trigger,anchor:trigger===$('mobile-menu')?trigger.getBoundingClientRect():null,variant:'home',
 });
}
$('hb').onclick=mainMenu;
$('mobile-menu').onclick=mainMenu;
$('mobile-filters').onclick=()=>{
 const expanded=$('chat-filters').classList.toggle('filters-open');
 $('mobile-filters').setAttribute('aria-expanded',String(expanded));
};
$('setup-photo').onclick=()=>openMobileDestination('profile',true);
$('dismiss-photo').onclick=()=>{saved(key('dismiss-avatar','home'),'1');$('photo-prompt').hidden=true;};$('fab').onclick=e=>menuAt([{icon:'edit',text:'New message',fn:()=>userSearch('')},{icon:'group',text:'New group',fn:()=>newGroupDialog()},{icon:'channel',text:'New channel',fn:()=>newChannelDialog()}],e.clientX,e.clientY-170);
function userSearch(initial=''){
 showDialog('New message',body=>{
  const q=el('input','field'),results=el('div'),status=el('p','muted');
  q.placeholder='Phone number or @username';q.autocomplete='off';
  q.value=initial.replace(/^@/,'');
  q.setAttribute('aria-label','Find a user by phone or username');
  status.setAttribute('role','status');
  function recipient(id,label,description){
   const row=button('',()=>{$('dialog').close();openChat(id);},'person-row');
   const text=el('span');
   text.append(el('b','',label),el('small','muted',description));
   row.append(avatar(id,'s'),text);
   return row;
  }
  const self=recipient(S.me.id,'Saved Messages','Send a message to yourself');
  let version=0;
  async function lookup(){
   clearTimeout(searchTimer);
   const request=++version,value=q.value.trim();
   results.replaceChildren();
   self.hidden=!title(S.me.id).toLowerCase().includes(value.toLowerCase());
   status.textContent=value?'Searching…':'Enter a phone number or username to find someone.';
   if(!value)return;
   try{
    const {users}=await call('search_users',{query:value});
    if(request!==version||!body.contains(q))return;
    if(users.some(u=>u.id===S.me.id))self.hidden=false;
    for(const u of users){
     if(u.id===S.me.id)continue;
     S.profiles[u.id]=u;
     results.append(recipient(u.id,dn(u),u.handle?'@'+u.handle:''));
    }
    status.textContent=results.childElementCount||!self.hidden?'':'No users found.';
   }catch(e){
    if(request===version)status.textContent=errText[e.error]||'Search failed.';
   }
  }
  q.oninput=()=>{
   version++;
   clearTimeout(searchTimer);
   searchTimer=setTimeout(lookup,250);
  };
  q.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();lookup();}};
  body.append(q,self,results,status);
  lookup();q.focus();
 });
}
function newChannelDialog(){const kind='channel';const name=field('Channel name'),members=field('Member usernames, separated by commas');members.input.placeholder='@username1, @username2';showDialog('New channel',body=>{body.append(name.wrapper,members.wrapper,el('p','hint','Only you can publish. Added members can read posts.'));},[{text:'Create',fn:async()=>{if(!name.input.value.trim())throw new Error('Enter a name.');const handles=[...new Set(members.input.value.split(/[\s,،]+/).map(s=>s.replace(/^@/,'').trim()).filter(Boolean))];if(handles.length>99)throw new Error('Add up to 99 other members.');const ids=[];for(const handle of handles){const j=await call('find',{handle});if(!j.ok)throw new Error('User @'+handle+' was not found.');ids.push(j.user.id);}const j=await call('group_create',{name:name.input.value,kind,members:ids});await refresh();openChat(j.peer);}}]);}
function newGroupDialog(){
 const name=field('Group name'),search=field('','','search');
 name.input.required=true;name.input.maxLength=80;name.input.autofocus=true;
 search.input.placeholder='Search by name or @username';
 search.input.setAttribute('aria-label','Find members');
 search.input.autocomplete='off';
 const form=el('form','new-group-form'),list=el('div','group-member-list');
 form.id='new-group-form';
 list.setAttribute('role','group');list.setAttribute('aria-label','Members to add');
 const count=el('span','group-member-count'),status=el('p','group-create-status');
 count.setAttribute('role','status');status.setAttribute('role','status');
 const heading=el('div','group-member-heading');
 heading.append(el('strong','','Add members'),count);
 const recent=chats().filter(chat=>(chat.last||S.states[chat.p])&&chat.p>0&&chat.p!==S.me.id&&!S.blocked.includes(chat.p))
  .map(chat=>S.profiles[chat.p]).filter(Boolean);
 const selected=new Map(),limit=99;
 let searchDelay,searchVersion=0,submitting=false;
 const create=el('button','btn','Create group');
 create.type='submit';create.setAttribute('form',form.id);create.disabled=true;
 const cancel=button('Cancel',()=>$('dialog').close(),'text-btn');
 function updateCount(){
  count.textContent=selected.size===limit?'99 selected · limit reached':selected.size+' selected';
  for(const entry of list.querySelectorAll('input'))entry.disabled=submitting||(!entry.checked&&selected.size===limit);
 }
 function memberRow(user){
  const row=el('label','group-member-option'),input=el('input'),labels=el('span','group-member-labels');
  input.type='checkbox';input.value=user.id;input.checked=selected.has(user.id);
  const label=el('strong','',dn(user));label.dir='auto';labels.append(label);
  if(user.handle){const handle=el('span','','@'+user.handle);handle.dir='ltr';labels.append(handle);}
  const face=avatar(user,'s');face.setAttribute('aria-hidden','true');
  row.append(face,labels,input);
  input.onchange=()=>{
   if(input.checked)selected.set(user.id,user);
   else selected.delete(user.id);
   status.textContent='';updateCount();
  };
  return row;
 }
 function filterMembers(){
  clearTimeout(searchDelay);
  const version=++searchVersion,query=search.input.value.trim().toLowerCase().replace(/^@/,'');
  const candidates=new Map([...recent.map(user=>[user.id,user]),...selected]);
  const matches=[...candidates.values()].filter(user=>dn(user).toLowerCase().includes(query)||(user.handle||'').includes(query));
  const lookup=/^[a-z][a-z0-9_]{4,31}$/.test(query)&&!matches.some(user=>user.handle===query);
  list.replaceChildren(...matches.map(memberRow));
  if(!matches.length)list.append(el('p','group-member-empty',lookup?'Looking up @'+query+'…':query?'No matching users. Enter an exact @username to search outside your chats.':'People you’ve chatted with will appear here. You can also search by exact @username.'));
  updateCount();
  if(!lookup)return;
  searchDelay=setTimeout(async()=>{
   try{
    const {ok,user}=await call('find',{handle:query});
    if(version!==searchVersion||!form.isConnected||!$('dialog').open)return;
    if(ok&&user.id!==S.me.id&&!S.blocked.includes(user.id)){
     list.querySelector('.group-member-empty')?.remove();
     list.append(memberRow(user));updateCount();
    }else if(!matches.length)list.querySelector('.group-member-empty').textContent='No user found for @'+query+'.';
   }catch{
    if(version===searchVersion&&form.isConnected&&!matches.length){
     list.querySelector('.group-member-empty').textContent='Couldn’t look up that username. Try again.';
    }
   }
  },230);
 }
 name.input.oninput=()=>{create.disabled=submitting||!name.input.value.trim();status.textContent='';};
 search.input.oninput=filterMembers;
 search.input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)e.preventDefault();};
 form.onsubmit=async e=>{
  e.preventDefault();
  const groupName=name.input.value.trim();
  if(submitting||!groupName)return;
  submitting=true;create.disabled=true;updateCount();
  status.textContent='Creating group…';
  const version=dialogSerial;
  try{
   const {peer}=await call('group_create',{name:groupName,kind:'group',members:[...selected.keys()]});
   await refresh();
   if(version===dialogSerial&&$('dialog').open){$('dialog').close();openChat(peer);}
  }catch(error){
   status.textContent=error.error==='invite_privacy'?'One of the selected users doesn’t allow group invitations.':errText[error.error]||'Couldn’t create the group. Try again.';
  }finally{
   submitting=false;create.disabled=!name.input.value.trim();updateCount();
  }
 };
 form.append(name.wrapper,heading,search.wrapper,list,status);
 filterMembers();
 showDialog('New group',body=>body.append(form));
 $('dialog-actions').append(cancel,create);
}
// Profiles, shared media and settings.
function panel(titleText,back=null,animateChange=true){
 panelRevision++;
 const details=$('details');
 const animateInside=animateChange&&!details.hidden&&!details.getAnimations().some(animation=>animation.playState==='running');
 panelBack=back;viewedProfile=null;
 $('details-title').textContent=titleText;
 const body=$('details-body');
 body.replaceChildren();body.scrollTop=0;
 for(const id of ['details-edit','details-more','details-search','account-save'])$(id).hidden=true;
 $('details-search').setAttribute('aria-expanded','false');
 $('details-back').setAttribute('aria-label',back?'Back to settings':'Close panel');
 $('details').classList.remove('profile-details','own-profile','settings-home','settings-section','account-page','privacy-page');
 $('details').inert=false;
 $('details').hidden=false;
 $('app').classList.add('with-details');
 if(animateInside)animateSurface(body,'page');
 return body;
}
function updateMobileNavigation(destination){
 if(mobileDestination===destination)return;
 mobileDestination=destination;
 $('app').classList.toggle('mobile-home-panel',destination!=='chats');
 const navigation=$('mobile-nav'),destinations=[...navigation.querySelectorAll('[data-mobile-destination]')];
 for(const [index,b]of destinations.entries()){
  if(b.dataset.mobileDestination===destination){
   b.setAttribute('aria-current','page');navigation.style.setProperty('--nav-index',index);
  }else b.removeAttribute('aria-current');
 }
}
function openMobileDestination(destination,editPhoto=false){
 clearChatSelection();
 if(destination==='chats'){if(S.peer&&narrowLayout.matches)closeChat();closePanel();return;}
 if(destination===mobileDestination&&!editPhoto&&!$('details').hidden)return;
 updateMobileNavigation(destination);
 if(destination==='contacts')contactsPanel();
 else if(destination==='settings')settingsPanel();
 else if(editPhoto)editProfile();
 else openProfile(S.me.id);
}
for(const b of $('mobile-nav').querySelectorAll('[data-mobile-destination]')){
 b.onclick=()=>openMobileDestination(b.dataset.mobileDestination);
}
function closePanel(){
 panelRevision++;
 panelBack=null;viewedProfile=null;
 $('details').inert=true;
 $('details').hidden=true;
 $('app').classList.remove('with-details');
 updateMobileNavigation('chats');
}
function goBackPanel(){if(panelBack)panelBack();else closePanel();}
$('details-back').onclick=goBackPanel;
function infoItem(iconName,value,label,fn){const b=el(fn?'button':'div','info-item');if(fn){b.type='button';b.onclick=()=>act(fn);}const ic=el('span','info-icon');ic.innerHTML=icon(iconName);const text=el('span');text.append(el('span','info-value',value),el('small','muted',label));b.append(ic,text);return b;}
function profileAction(iconName,label,fn){
 const action=button('',fn,'profile-action');
 const glyph=el('span');glyph.innerHTML=icon(iconName);
 action.append(glyph,el('span','',label));
 return action;
}
function profilePresence(user){
 if(!user.last_seen)return 'Last seen recently';
 if(Date.now()/1000-user.last_seen<35)return 'Online';
 return 'Last seen '+new Date(user.last_seen*1000).toLocaleString();
}
function leaveGroupDialog(id){
 confirmDialog('Leave '+title(id)+'?','You will lose access to this conversation.',async()=>{
  await call('group_leave',{peer:id});
  if(S.peer===id)closeChat();
  if(viewedProfile===id)closePanel();
  await refresh();
 },true);
}
function openProfile(id,animateChange=true,activeTab){
 const own=id===S.me.id,isGroup=id<0,user=own?S.me:S.profiles[id]||{};
 const canEditGroup=isGroup&&mayGroup(id,'change_info');
 const kind=user.kind==='channel'?'channel':'group';
 const body=panel(own?'My Profile':isGroup?(kind==='channel'?'Channel info':'Group info'):'User Info',null,animateChange);
 viewedProfile=id;
 $('details').classList.add('profile-details');
 if(own)$('details').classList.add('own-profile');
 const headerMore=$('details-more');headerMore.hidden=false;headerMore.setAttribute('aria-label','Profile actions');
 headerMore.onclick=()=>{
  const anchor=headerMore.getBoundingClientRect();
  if(own)menuAt([
   {icon:'edit',text:'Edit profile',fn:()=>editProfile()},
   {icon:'bookmark',text:'Saved Messages',fn:()=>openChat(id)},
  ],anchor.right-240,anchor.bottom+4);
  else chatMenu(id,anchor.right-240,anchor.bottom+4);
 };
 if(own||canEditGroup){
  $('details-edit').hidden=false;
  $('details-edit').setAttribute('aria-label',own?'Edit profile':'Edit '+kind+' profile');
  $('details-edit').onclick=()=>own?editProfile():editGroupProfile(id);
 }
 const top=el('section','profile-top profile-hero');
 const face=avatar(own?S.me:id,'xl');
 if(user.avatar){
  const photo=button('',()=>showImage(user.avatar,'profile-photo.jpg'),'profile-photo');
  photo.setAttribute('aria-label','View profile photo');photo.append(face);top.append(photo);
 }else if(canEditGroup){
  const photo=button('',()=>editGroupProfile(id),'profile-photo');
  photo.setAttribute('aria-label','Set '+kind+' photo');photo.append(face);top.append(photo);
 }else top.append(face);
 const status=isGroup?user.members?.length+' '+(kind==='channel'?'subscribers':'members'):own?(user.handle?'@'+user.handle:'Your profile'):profilePresence(user);
 top.append(el('h2','',own?dn(S.me):title(id)),el('p','muted',status));
 body.append(top);

 const shortcuts=el('div','profile-actions');
 if(own){
  shortcuts.append(
   profileAction('camera',user.avatar?'Change photo':'Set photo',()=>editProfile()),
   profileAction('edit','Edit info',()=>editProfile(false,true)),
   profileAction('settings','Settings',()=>openMobileDestination('settings')),
  );
 }else{
  shortcuts.append(profileAction('chats','Message',()=>openChat(id)));
  shortcuts.append(profileAction(muted(id)?'bell':'mute',muted(id)?'Unmute':'Mute',async()=>{
   if(!muted(id)){muteDialog(id,()=>openProfile(id));return;}
   await setState(id,{muted_until:0});openProfile(id);
  }));
  if(isGroup)shortcuts.append(canManageGroup(id)?profileAction('settings','Manage',()=>manageGroup(id)):profileAction('logout','Leave',()=>leaveGroupDialog(id)));
 }
 body.append(shortcuts);

 if(!isGroup){
  const info=el('section','profile-card');
  if(own)info.append(infoItem('phone',S.me.phone,'Phone number',()=>copyText(S.me.phone)));
  if(user.bio){
   const biography=infoItem('info',user.bio,'Bio');
   biography.classList.add('personal-bio');
   biography.querySelector('.info-value').dir='auto';
   info.append(biography);
  }
  if(user.handle)info.append(infoItem('at','@'+user.handle,'Username',()=>copyText('@'+user.handle)));
  if(info.children.length)body.append(info);
  if(own){
   const savedItems=el('section','profile-card own-saved');
   savedItems.append(infoItem('bookmark','Saved Messages','Open your saved messages and files',()=>openChat(id)));
   body.append(savedItems);
  }else{
   const contact=el('section','profile-card');
   contact.append(infoItem('group',S.contacts.includes(id)?'Remove from contacts':'Add to contacts','',async()=>{
    await call('contact',{peer:id,remove:S.contacts.includes(id)});await refresh();openProfile(id);
   }));
   body.append(contact);
  }
 }else{
  if(user.bio||canEditGroup){
   const about=el('section','profile-card group-bio');
   about.append(infoItem('info',user.bio||'Add a bio','Bio',canEditGroup?()=>editGroupProfile(id):undefined));
   body.append(about);
  }
  const members=el('section','profile-card profile-members');
  if(mayGroup(id,'invite_users'))members.append(infoItem('group','Add members','',()=>groupAddMembers(id)));
  for(const memberId of user.members||[]){
   const member=S.profiles[memberId]||{},row=button('',()=>openProfile(memberId),'person-row profile-member');
   const labels=el('span','member-labels');labels.append(el('b','',dn(member)),el('small','muted',profilePresence(member)));
   row.append(avatar(member,'s'),labels);
   if(memberId===user.owner_id)row.append(el('span','member-role','Owner'));
   else if(user.admins?.includes(memberId))row.append(el('span','member-role','Admin'));
   members.append(row);
  }
  if(members.children.length)body.append(members);
 }
 sharedProfileContent(id,body,own,isGroup,activeTab);
}
function sharedProfileContent(id,body,own,isGroup,activeTab){
 const messages=conversationMessages(id).reverse();
 const media=messages.filter(m=>m.media);
 const links=messages.filter(m=>/https?:\/\//.test(m.text));
 const groups=!own&&!isGroup?Object.values(S.profiles).filter(u=>u.id<0&&u.members?.includes(id)):[];
 const types=[
  ['media','Media',media.filter(m=>['image','video'].includes(m.media.kind))],
  ['files','Files',media.filter(m=>m.media.kind==='file')],
  ['links','Links',links],
  ['audio','Audio',media.filter(m=>['voice','audio'].includes(m.media.kind))],
 ];
 if(groups.length)types.push(['groups','Groups',groups]);
 if(!types.some(([, , items])=>items.length))return;
 const section=el('section','profile-shared'),tabs=el('div','shared-tabs'),content=el('div','shared-content');
 tabs.setAttribute('aria-label','Shared content');
 function select(type,items){
  content.replaceChildren();content.classList.toggle('shared-media-grid',type==='media'&&items.length>0);
  for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(tab.dataset.type===type));
  if(!items.length){content.append(el('p','muted shared-empty','Nothing here yet.'));return;}
  for(const item of items){
   if(type==='groups'){
    const group=S.profiles[item.id];
    if(!group)continue;
    const label=el('span','',group.name);label.dir='auto';
    const link=button('',()=>openProfile(group.id),'shared-item');
    link.append(avatar(group.id,'s'),label);content.append(link);
    continue;
   }
   const jump=()=>{closePanel();if(S.peer!==id)openChat(id);focusMessage(item.id);};
   if(type==='links'){
    const link=el('article','shared-link');
    const preview=item.text.replace(/https?:\/\/[^\s<>]+/g,'').trim();
    if(preview)link.append(button(preview.slice(0,150),jump,'shared-link-title'));
    const urls=el('div','shared-link-urls');
    for(const match of item.text.matchAll(/https?:\/\/[^\s<>]+/g)){
     const a=el('a','',match[0]);a.href=match[0];a.target='_blank';a.rel='noopener noreferrer';urls.append(a);
    }
    link.append(urls,el('small','muted',chatTimestamp(item.ts)));content.append(link);
    continue;
   }
   const tile=button('',jump,'shared-item');
   const label=item.media.name||summary(item);
   if(type==='media'){
    tile.classList.add('shared-thumb');tile.setAttribute('aria-label',label);
    if(item.media.kind==='image'){
     const img=el('img');img.alt='';tile.append(img);
     mediaURL(item.media).then(url=>img.src=url).catch(()=>tile.append(el('span','','Photo unavailable')));
    }else{
     const glyph=el('span','video-thumb');glyph.innerHTML=icon('play');tile.append(glyph,el('span','',label));
    }
   }else{
    const glyph=el('span','info-icon');glyph.innerHTML=icon(type==='audio'?'play':'file');
    tile.append(glyph,el('span','',label),el('small','muted',sizeText(item.media.size)));
   }
   content.append(tile);
  }
 }
 for(const [type,label,items]of types){
  const tab=button(label,()=>{if(tab.getAttribute('aria-pressed')!=='true'){select(type,items);animateSurface(content,'tab');}},'tab');tab.dataset.type=type;tabs.append(tab);
 }
 section.append(tabs,content);body.append(section);
 const first=types.find(([type])=>type===activeTab)||types.find(([, , items])=>items.length);
 select(first[0],first[2]);
}
async function saveMyProfile(values){
 const account=S.me.id;
 const result=await call('update_profile',values);
 if(S.me?.id!==account)return false;
 S.me=result.me;S.profiles[account]=result.me;
 render();
 return true;
}
function profilePhotoEditor(profile,saveButton){
 const preview=el('div','profile-top'),photoAction=button('',()=>$('avatar-file').click(),'avatar-picker');
 const camera=el('span','avatar-camera');camera.innerHTML=icon('camera');
 let photo=profile.avatar||'',photoChanged=false,revision=0,pending=false,saving=false;
 const status=el('p','muted photo-status');status.setAttribute('role','status');
 const choose=button('',()=>$('avatar-file').click(),'text-btn photo-change-button');
 const remove=button('Remove photo',()=>{
  revision++;pending=false;photo='';photoChanged=true;status.textContent='Photo will be removed when you save.';
  paintPreview();
 },'text-btn danger');
 function paintPreview(){
  const text=photo?'Change photo':'Choose photo';
  photoAction.setAttribute('aria-label',text);
  photoAction.replaceChildren(avatar({...profile,avatar:photo},'xl'),camera);
  choose.textContent=text;
  remove.hidden=!photo;
  choose.disabled=photoAction.disabled=remove.disabled=saveButton.disabled=pending||saving;
 }
 const photoActions=el('div','photo-actions');
 photoActions.append(choose,remove);
 preview.append(photoAction,photoActions,status);
 paintPreview();
 $('avatar-file').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';
  if(!file||!preview.isConnected||saving)return;
  const current=++revision;pending=true;status.textContent='Preparing photo…';paintPreview();
  try{
   const next=await resizeAvatar(file);
   if(revision!==current||!preview.isConnected)return;
   photo=next;photoChanged=true;status.textContent='Photo ready to save.';
  }catch(error){
   if(revision===current&&preview.isConnected)status.textContent=error.message||'Unable to open the photo.';
  }finally{
   if(revision===current&&preview.isConnected){pending=false;paintPreview();}
  }
 };
 return {
  node:preview,
  changes:()=>photoChanged?{avatar:photo}:{},
  setSaving(value){saving=value;paintPreview();},
 };
}
function editProfile(forced=false,focusName=false,back=null){
 const body=panel(forced?'Set up your profile':'Edit profile',back);
 const name=field('Name',S.me.name||''),handle=field('Username',S.me.handle||''),bio=field('Bio',S.me.bio||'');
 name.input.maxLength=40;handle.input.maxLength=32;bio.input.maxLength=70;
 handle.input.autocapitalize='none';handle.input.spellcheck=false;
 const saveButton=button('Save',async()=>{
  if(!name.input.value.trim())throw new Error('Enter your name.');
  photo.setSaving(true);
  try{
   const updated=await saveMyProfile({name:name.input.value,handle:handle.input.value,bio:bio.input.value,...photo.changes()});
   if(updated&&photo.node.isConnected){if(back)back();else openProfile(S.me.id);if(forced)await openLocationInvite();}
  }finally{photo.setSaving(false);}
 },'btn profile-save');
 const photo=profilePhotoEditor(S.me,saveButton);
 body.append(photo.node,name.wrapper,handle.wrapper,el('p','hint','5–32 characters: a-z, 0-9, underscore; start with a letter.'),bio.wrapper,saveButton);
 if(focusName)name.input.focus({preventScroll:true});
}
function editGroupProfile(id){
 const group=S.profiles[id];
 if(!group||!mayGroup(id,'change_info'))return;
 const kind=group.kind==='channel'?'channel':'group';
 const body=panel('Edit '+kind+' profile',()=>openProfile(id));
 const name=field('Name',group.name),bio=el('textarea','field');
 name.input.maxLength=80;
 bio.rows=3;bio.maxLength=160;bio.value=group.bio||'';bio.dir='auto';
 const bioLabel=el('label','field-label','Bio');bioLabel.append(bio);
 const saveButton=button('Save',async()=>{
  const nextName=name.input.value.trim(),nextBio=bio.value.trim();
  if(!nextName)throw new Error('Enter a '+kind+' name.');
  const changes=photo.changes();
  if(nextName!==group.name)changes.name=nextName;
  if(nextBio!==(group.bio||''))changes.bio=nextBio;
  if(!Object.keys(changes).length){openProfile(id);return;}
  photo.setSaving(true);
  try{
   await call('group_update',{peer:id,...changes});
   await refresh();
   if(photo.node.isConnected&&S.profiles[id])openProfile(id);
  }finally{photo.setSaving(false);}
 },'btn profile-save');
 const photo=profilePhotoEditor(group,saveButton);
 body.append(photo.node,name.wrapper,bioLabel,saveButton);
}
async function resizeAvatar(file){
 if(file.size>16*1024*1024)throw new Error('Choose a photo under 16 MB.');
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();
  await new Promise((resolve,reject)=>{
   img.onload=resolve;
   img.onerror=()=>reject(new Error('Choose a valid JPG, PNG or WebP photo.'));
   img.src=url;
  });
  const side=Math.min(img.naturalWidth,img.naturalHeight);
  if(!side)throw new Error('Choose a valid image.');
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=256;
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw new Error('Unable to prepare a profile photo on this browser.');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,256,256);
  ctx.drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,0,0,256,256);
  return canvas.toDataURL('image/jpeg',.85);
 }finally{URL.revokeObjectURL(url);}
}
function contactsPanel(){
 const body=panel('Contacts');
 body.append(button('Add a contact',()=>userSearch(''),'text-btn'));
 if(payaDevicePort)body.append(button('Find phone contacts',confirmDeviceContacts,'text-btn'));
 const contacts=[...new Set([...S.contacts,...phoneMatches])].filter(id=>!S.blocked.includes(id));
 if(!contacts.length)body.append(el('p','muted','Open a user profile and choose Add to contacts.'));
 for(const id of contacts){
  const row=button('',()=>{closePanel();openChat(id);},'person-row');
  row.append(avatar(id,'s'),el('b','',title(id)));body.append(row);
 }
}
async function changeSettings(data){const j=await call('settings',data);S.settings=j.settings;applySettings();}
function settingsRow(iconName,tone,title,description,action){
 const row=button('',action,'settings-row');
 const badge=el('span','settings-icon tone-'+tone);badge.innerHTML=icon(iconName);
 const words=el('span','settings-row-text');
 words.append(el('strong','',title));
 if(description)words.append(el('small','',description));
 const arrow=el('span','settings-chevron');arrow.innerHTML=icon('chevron');
 row.append(badge,words,arrow);
 return row;
}
function settingsPanel(){
 updateMobileNavigation('settings');
 const body=panel('Settings');
 $('details').classList.add('settings-home');
 const summary=el('section','settings-account');
 const camera=el('span','settings-camera');camera.innerHTML=icon('camera');
 const portrait=button('',()=>editProfile(false,false,settingsPanel),'settings-portrait');
 portrait.setAttribute('aria-label',S.me.avatar?'Change profile photo':'Add a profile photo');
 portrait.append(avatar(S.me,'xl'),camera);
 const identity=el('p','muted');
 const identifiers=[S.me.phone,S.me.handle?'@'+S.me.handle:''].filter(Boolean);
 identifiers.forEach((value,i)=>{
  if(i)identity.append(document.createTextNode(' · '));
  identity.append(el('bdi','',value));
 });
 summary.append(portrait,el('h3','',dn(S.me)),identity);
 body.append(summary);
 const search=el('input','field');search.type='search';search.placeholder='Search settings';search.setAttribute('aria-label','Search settings');
 const searchBar=el('div','settings-search');searchBar.id='settings-search-bar';searchBar.hidden=true;searchBar.append(search);
 body.append(searchBar);
 const searchToggle=$('details-search');searchToggle.hidden=false;
 const sections=[
  ['Shortcuts',[
   ['bookmark','blue','Saved Messages','',()=>openChat(S.me.id)],
  ]],
  ['',[
   ['user','blue','Account','Phone number, username and bio',accountSettings],
   ['chats','gold','Chat Settings','Appearance, text size and wallpaper',chatSettings],
   ['shield','green','Privacy & Security','Profile visibility, invitations and blocked users',privacySettings],
   ['bell','rose','Notifications','Message alerts and sounds',notificationSettings],
   ['archive','violet','Data & Storage','Privacy information and saved drafts',storageSettings],
   ['filter','blue','Chat Filters','Unread, private chats, groups and channels',chatFilterSettings],
   ['device','teal','Devices','Manage connected sessions',()=>sessionsPanel(settingsPanel)],
  ]],
 ];
 const groups=[];
 const empty=el('p','muted settings-empty','No settings match your search.');empty.hidden=true;
 for(const [label,entries]of sections){
  const card=el('section','settings-card');
  if(label)card.append(el('h3','settings-card-title',label));
  const rows=entries.map(([glyph,tone,title,description,action])=>{
   const row=settingsRow(glyph,tone,title,description,action);
   card.append(row);
   return {row,terms:(title+' '+description).toLowerCase()};
  });
  groups.push({card,rows});body.append(card);
 }
 body.append(empty);
 function filter(){
  const query=search.value.trim().toLowerCase();
  let matches=0;
  for(const {card,rows}of groups){
   for(const {row,terms}of rows){row.hidden=!terms.includes(query);if(!row.hidden)matches++;}
   card.hidden=rows.every(({row})=>row.hidden);
  }
  empty.hidden=matches!==0;
 }
 search.oninput=filter;
 searchToggle.onclick=()=>{
  searchBar.hidden=!searchBar.hidden;
  searchToggle.setAttribute('aria-expanded',String(!searchBar.hidden));
  if(searchBar.hidden){search.value='';filter();}
  else search.focus();
 };
 const menu=$('details-more');menu.hidden=false;menu.setAttribute('aria-label','Settings actions');
 menu.onclick=()=>{
  const anchor=menu.getBoundingClientRect();
  menuAt([
   {icon:'edit',text:'Edit profile',fn:()=>editProfile(false,false,settingsPanel)},
   {icon:'logout',text:'Log out',danger:true,fn:()=>confirmDialog('Log out?','Disconnect this browser session.',logout)},
  ],anchor.right-240,anchor.bottom+4,{trigger:menu});
 };
}
function settingsPage(title,back=settingsPanel){
 const body=panel(title,back);
 $('details').classList.add('settings-section');
 const card=el('section','settings-card settings-controls');
 body.append(card);
 return card;
}
function makeSettingsCard(title=''){
 const section=el('section','settings-card');
 if(title)section.append(el('h3','settings-card-title',title));
 return section;
}
function accountSettings(draft=null){
 const body=panel('Account',()=>leaveAccount());
 $('details').classList.add('settings-section','account-page');
 const form=el('form','account-form');form.id='account-form';
 const current=()=>({name:S.me.name||'',bio:S.me.bio||'',handle:S.me.handle||''});
 let original=current();
 const initial=draft||original;
 const name=el('input','account-input'),bio=el('textarea','account-input account-bio'),handle=el('input','account-input');
 name.id='account-name';name.value=initial.name;name.maxLength=40;name.required=true;name.autocomplete='nickname';name.dir='auto';
 bio.id='account-bio';bio.value=initial.bio;bio.maxLength=70;bio.rows=2;bio.placeholder='Add a bio';bio.dir='auto';
 handle.id='account-username';handle.value=initial.handle;handle.maxLength=33;handle.dir='ltr';handle.placeholder='Choose a username';
 handle.autocapitalize='none';handle.spellcheck=false;handle.autocomplete='off';
 const nameCard=makeSettingsCard();
 const nameLabel=el('label','settings-card-title','Your name');nameLabel.htmlFor=name.id;
 nameCard.append(nameLabel,name);
 const bioCard=makeSettingsCard();
 const bioLabel=el('label','settings-card-title','Bio');bioLabel.htmlFor=bio.id;
 const bioInput=el('div','account-bio-input');
 const count=el('span','account-count');bioInput.append(bio,count);
 bio.setAttribute('aria-describedby','account-bio-count');
 count.id='account-bio-count';
 bioCard.append(bioLabel,bioInput);
 const help=el('p','account-note');
 const text=el('span','','Your bio is visible to '+privacyLabel('privacy_bio').toLowerCase()+'. ');
 const change=button('Change',()=>{
  const values=dirty()?readInputs():null;
  privacyAudience('privacy_bio',()=>accountSettings(values));
 },'account-note-link');
 help.append(text,change);
 const info=makeSettingsCard('Your Info');
 info.append(
  settingsRow('phone','green',S.me.phone,'Phone number · copy',()=>copyText(S.me.phone)),
 );
 const handleRow=el('label','account-field-row');handleRow.htmlFor=handle.id;
 const handleIcon=el('span','settings-icon tone-gold');handleIcon.innerHTML=icon('at');
 const handleText=el('span','account-handle-field');
 handleText.append(handle,el('small','','Username'));
 handleRow.append(handleIcon,handleText);info.append(handleRow);
 const shortcuts=makeSettingsCard();
 shortcuts.append(
  settingsRow('camera','blue','Profile photo',S.me.avatar?'Change or remove your photo':'Add a profile photo',()=>{
   const values=dirty()?readInputs():null;
   editProfile(false,false,()=>accountSettings(values));
  }),
  settingsRow('bookmark','violet','Saved Messages','',()=>openChat(S.me.id)),
 );
 const session=makeSettingsCard();
 const logOut=settingsRow('logout','rose','Log Out','',()=>{
  confirmDialog('Log out?','Disconnect this browser session.',logout);
 });
 logOut.classList.add('account-logout');
 session.append(logOut);
 const save=$('account-save');
 const status=el('p','account-status');status.setAttribute('role','status');
 let saving=false;
 function readInputs(){return {name:name.value.trim(),bio:bio.value.trim(),handle:handle.value.trim().replace(/^@/,'').toLowerCase()};}
 function dirty(){
  const values=readInputs();
  return Object.keys(original).some(key=>values[key]!==original[key]);
 }
 function update(){
  count.textContent=String(bio.maxLength-bio.value.length);
  save.hidden=!saving&&!dirty();
  save.disabled=saving||!name.value.trim();
 }
 function leaveAccount(){
  if(saving)return;
  if(dirty())confirmDialog('Discard changes?','The changes on this page have not been saved.',settingsPanel,true);
  else settingsPanel();
 }
 form.oninput=()=>{status.textContent='';update();};
 form.onsubmit=async event=>{
  event.preventDefault();
  if(saving||!dirty()||!name.value.trim())return;
  saving=true;update();status.textContent='Saving…';
  try{
   if(await saveMyProfile(readInputs())&&form.isConnected){
    original=current();name.value=original.name;bio.value=original.bio;handle.value=original.handle;
    status.textContent='Account details saved.';
   }
  }catch(error){if(form.isConnected)status.textContent=errText[error.error]||'Unable to save account details.';}
  finally{saving=false;if(form.isConnected)update();}
 };
 form.append(nameCard,bioCard,help,info,shortcuts,session,status);
 body.append(form);update();
}
function settingsSwitch(key,title,defaultValue){
 const control=checkbox(title,S.settings[key]??defaultValue);
 control.label.classList.add('settings-switch');
 control.input.onchange=async()=>{
  const requested=control.input.checked;
  control.input.disabled=true;
  try{
   await changeSettings({[key]:requested});
  }catch(error){control.input.checked=!requested;report(error);}
  finally{control.input.disabled=false;}
 };
 return control.label;
}
function chatSettings(){
 const card=settingsPage('Chat Settings');
 const theme=el('select','field');
 for(const [value,label]of [['dark','Dark'],['light','Light'],['system','Use system theme']]){
  const option=el('option','',label);option.value=value;theme.append(option);
 }
 theme.value=S.settings.theme||'dark';
 theme.onchange=async()=>{
  theme.disabled=true;
  try{await changeSettings({theme:theme.value});}
  catch(error){theme.value=S.settings.theme||'dark';report(error);}
  finally{theme.disabled=false;}
 };
 const themeLabel=el('label','field-label','Theme');themeLabel.append(theme);
 const font=el('input','font-range');font.type='range';font.min=13;font.max=22;font.value=S.settings.font_size||16;
 const value=el('span','settings-font-value',font.value+' px');
 const title=el('span','settings-font-label','Message text size');title.append(value);
 const fontLabel=el('label','field-label');fontLabel.append(title,font);
 function fontPreview(){value.textContent=font.value+' px';}
 font.oninput=fontPreview;
 font.onchange=async()=>{
  try{await changeSettings({font_size:Number(font.value)});}
  catch(error){font.value=S.settings.font_size||16;fontPreview();report(error);}
 };
 card.append(themeLabel,fontLabel,settingsSwitch('wallpaper','Chat wallpaper',true));
}
const privacyOptions={
 privacy_phone:{name:'Phone Number',question:'Who can see your phone number?',fixedLabel:'Only You',explanation:'Your phone number is visible to you in your account. Other PAYA users cannot see it on your profile.'},
 privacy_last_seen:{name:'Last Seen & Online',explanation:'Choose who can see your last active time or online status.'},
 privacy_avatar:{name:'Profile Photos',explanation:'Choose who can see your current profile photo.'},
 privacy_bio:{name:'Bio',explanation:'Choose who can see the bio on your profile.'},
 privacy_invites:{name:'Invites',explanation:'Choose who can add you to groups or channels. This applies to new invitations.'},
};
const audienceLabels={everyone:'Everybody',contacts:'My Contacts',nobody:'Nobody'};
const phoneDiscovery={name:'Find by Phone Number',question:'Who can find you by your phone number?',explanation:'People must enter your full number. Your number stays hidden in search and on your profile.'};
function currentAudience(key){return S.settings[key]||(key==='privacy_phone_find'?'contacts':key==='privacy_last_seen'&&S.settings.hide_online?'nobody':'everyone');}
function privacyLabel(key){return privacyOptions[key].fixedLabel||audienceLabels[currentAudience(key)];}
function privacyRow(title,value,action){
 const row=button('',action,'privacy-row');
 row.append(el('span','',title),el('span','privacy-value',value));
 return row;
}
function privacySettings(){
 const body=panel('Privacy & Security',settingsPanel);
 $('details').classList.add('settings-section','privacy-page');
 const privacy=makeSettingsCard('Privacy');
 for(const [key,option]of Object.entries(privacyOptions)){
  privacy.append(privacyRow(option.name,privacyLabel(key),()=>privacyAudience(key,privacySettings)));
 }
 const security=makeSettingsCard('Security');
 security.append(
  privacyRow('Blocked Users',String(S.blocked.length),()=>blockedPanel(privacySettings)),
  privacyRow('Devices','Active sessions',()=>sessionsPanel(privacySettings)),
 );
 body.append(privacy,el('p','account-note','Use Invites to choose who can add you to groups and channels.'),security);
}
function privacyAudience(key,back=privacySettings){
 const option=key==='privacy_phone_find'?phoneDiscovery:privacyOptions[key];
 const initial=option.fixedLabel?'nobody':currentAudience(key);
 const body=panel(option.name,back);
 $('details').classList.add('settings-section','privacy-page');
 const card=makeSettingsCard(option.question||(key==='privacy_invites'?'Who can invite you?':'Who can see this?'));
 const explanation=el('p','account-note',option.explanation);
 const choices=option.fixedLabel?{nobody:option.fixedLabel}:audienceLabels;
 for(const [value,title]of Object.entries(choices)){
  const label=el('label','privacy-row privacy-choice',title),radio=el('input');
  radio.type='radio';radio.name='audience';radio.value=value;radio.checked=value===initial;
  label.append(radio);card.append(label);
 }
 if(option.fixedLabel){
  const discovery=makeSettingsCard('Search by phone number');
  discovery.append(privacyRow(phoneDiscovery.question,audienceLabels[currentAudience('privacy_phone_find')],()=>privacyAudience('privacy_phone_find',()=>privacyAudience('privacy_phone'))));
  body.append(card,explanation,discovery);return;
 }

 const form=el('form','privacy-form');
 const save=el('button','btn privacy-save','Save');save.type='submit';save.disabled=true;
 const status=el('p','account-status');status.setAttribute('role','status');
 form.onchange=()=>{save.disabled=new FormData(form).get('audience')===initial;};
 form.onsubmit=async event=>{
  event.preventDefault();
  const audience=new FormData(form).get('audience');
  if(save.disabled||!(audience in audienceLabels))return;
  save.disabled=true;status.textContent='Saving…';
  try{await changeSettings({[key]:audience});if(form.isConnected)back();}
  catch(error){if(form.isConnected){save.disabled=false;status.textContent=errText[error.error]||'Unable to save your choice.';}}
 };
 form.append(card,explanation,save,status);body.append(form);
}
function notificationSettings(){
 const card=settingsPage('Notifications');
 card.append(settingsSwitch('notifications','Message notifications',true),
  settingsSwitch('sound','In-app notification sound',false));
 const toggle=button('Enable alerts on this device',()=>{},'text-btn');
 const status=el('p','hint','');
 status.setAttribute('role','status');
 card.append(toggle,status);
 toggle.disabled=true;
 if(payaDevicePort){
  status.textContent='Checking this device…';
  void configureAndroidAlerts(toggle,status);
  return;
 }
 if(!window.isSecureContext||!navigator.serviceWorker||!('PushManager' in window)||!('Notification' in window)){
  status.textContent='For device alerts, use a browser with Web Push. On iPhone, open PAYA from the Home Screen.';
  return;
 }
 status.textContent='Checking this device…';
 void prepareDeviceNotifications(toggle,status);
}
async function prepareDeviceNotifications(toggle,status){
 try{
  await navigator.serviceWorker.register('./notification-worker.js',{scope:'./'});
  const registration=await navigator.serviceWorker.ready;
  let subscription=await registration.pushManager.getSubscription();
  const config=await call('push_config',{endpoint:subscription?.endpoint});
  if(!config.public_key){status.textContent='Device alerts are currently unavailable on this server.';return;}
  let active=!!subscription&&!!config.active&&Notification.permission==='granted';
  const update=()=>{
   toggle.textContent=active?'Disable alerts on this device':'Enable alerts on this device';
   toggle.disabled=false;
   status.textContent=active?'This device can receive messages, mentions and reply alerts when PAYA is closed.':
    'Allow notifications to receive alerts even when PAYA is closed.';
  };
  update();
  toggle.onclick=async()=>{
   toggle.disabled=true;
   try{
    if(active){
     await call('push_unsubscribe',{endpoint:subscription.endpoint});
     active=false;
     await subscription.unsubscribe();
     subscription=null;
    }else{
     if(Notification.permission==='denied')throw new Error('denied');
     const key=config.public_key.replace(/-/g,'+').replace(/_/g,'/');
     const applicationServerKey=Uint8Array.from(atob(key),character=>character.charCodeAt(0));
     subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey});
     await call('push_subscribe',{subscription:subscription.toJSON()});
     if(S.settings.notifications===false)await changeSettings({notifications:true});
     active=true;
    }
    update();
   }catch{
    update();
    status.textContent=Notification.permission==='denied'?
     'Allow notifications for PAYA in your browser settings, then try again.':'Unable to update device alerts. Try again.';
   }
  };
 }catch{
  status.textContent='Device alerts are currently unavailable.';
 }
}
function storageSettings(){
 const card=settingsPage('Data & Storage');
 card.append(settingsRow('shield','violet','Privacy & data','How messages and files are stored',privacyDialog),
  settingsRow('trash','rose','Clear saved drafts','Remove drafts stored in this browser',()=>{
   confirmDialog('Clear all drafts?','Drafts stored by this browser for your account will be removed.',()=>{
    const prefix='messenger:'+S.me.id+':draft:';
    for(const key of Object.keys(localStorage))if(key.startsWith(prefix))localStorage.removeItem(key);
    if(!S.edit)$('t').value='';
    updateComposer();renderList();toast('Drafts cleared.');
   });
  }));
}
function chatFilterSettings(){
 const card=settingsPage('Chat Filters');
 for(const [value,glyph,label]of [['all','chats','All chats'],['unread','bell','Unread'],['private','user','Private'],['groups','group','Groups'],['channels','channel','Channels']]){
  card.append(settingsRow(glyph,'blue',label,value===S.tab?'Current filter':'',()=>{
   S.archived=false;$('q').value='';setChatFilter(value);openMobileDestination('chats');
  }));
 }
}
async function sessionsPanel(back=null){
 const body=panel('Active sessions',back);
 const list=el('section','settings-card settings-controls'),loading=el('p','muted','Loading…');
 list.append(loading);body.append(list);
 const j=await call('sessions');
 if(!list.isConnected)return;
 list.replaceChildren();
 for(const session of j.sessions){
  const row=el('div','session-row'),text=el('div');
  text.append(el('b','',session.label),el('small','muted',session.current?'This device':new Date(session.last_seen*1000).toLocaleString()));
  row.append(text);
  if(!session.current)row.append(button('Terminate',()=>confirmDialog('Terminate session?','That browser will be signed out.',async()=>{
   await call('revoke_session',{key:session.key});await sessionsPanel(back);
  },true),'text-btn danger'));
  list.append(row);
 }
}
function blockedPanel(back=null){
 const body=panel('Blocked users',back);
 if(!S.blocked.length)body.append(el('p','muted','No blocked users.'));
 for(const id of S.blocked){
  const row=el('div','person-row');
  row.append(avatar(id,'s'),el('b','',title(id)),button('Unblock',async()=>{
   await call('block',{peer:id,blocked:false});await refresh();blockedPanel(back);
  },'text-btn'));
  body.append(row);
 }
}
function privacyDialog(){showDialog('Privacy & data',body=>{for(const [heading,text]of [['Your account','Your phone number is visible in your own profile. Other users find you by username.'],['Messages & files','Messages and uploaded files are stored on this service’s server. This app does not implement end-to-end encryption. Server operators can access stored data.'],['Deletion','Delete for me hides selected history from your account. Delete for everyone removes the selected messages from the shared history. Previously downloaded copies cannot be removed. Auto-delete applies to new messages only.'],['Online status','Hide last seen in Settings to stop sharing your last active time. Typing indicators still appear when you write a message.'],['Notifications','Notifications are received while the app remains open in the browser. Browser permission is required for system notifications.'],['Browser data','Drafts and your session token are stored in this browser. Use Active sessions to disconnect another browser.']])body.append(el('h3','',heading),el('p','muted',text));});}
// Composer attachments and voice recording.
$('attach').onclick=e=>menuAt([{icon:'image',text:'Photo or video',fn:()=>chooseFile('image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm')},{icon:'file',text:'Document or audio',fn:()=>chooseFile('')}],e.clientX,e.clientY-120,{trigger:mobileComposer.matches&&document.activeElement===$('t')?$('t'):$('attach')});
function chooseFile(accept){$('upload-file').accept=accept;$('upload-file').value='';$('upload-file').click();}
$('upload-file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)attachmentDialog(f);};
function attachmentDialog(file){if(!S.peer)return;if(!sendingRights().media){toast(errText.group_media_restricted);return;}if(file.size>MAX_UPLOAD_BYTES){toast('Maximum attachment size is 20 MB.');return;}const p=S.peer,reply=S.reply,initial=$('t').value,caption=field('Caption',initial);caption.input.maxLength=4000;let url;showDialog('Send attachment',body=>{body.append(el('p','muted','To '+title(p)));if(file.type.startsWith('image/')&&!file.type.includes('svg')){url=URL.createObjectURL(file);const img=el('img','attachment-preview');img.src=url;img.alt=file.name;body.append(img);}else if(file.type.startsWith('audio/')){url=URL.createObjectURL(file);const a=el('audio','media-player');a.controls=true;a.src=url;body.append(a);}body.append(el('p','',file.name+' · '+sizeText(file.size)),caption.wrapper,el('p','hint','Maximum 20 MB per file.'));},[{text:'Cancel',fn:()=>{}},{text:'Send',fn:async()=>{const data=new FormData();data.append('token',S.token);data.append('file',file);const r=await fetch(API+'?a=upload',{method:'POST',body:data});const j=await r.json().catch(()=>({error:'upload_limit'}));if(!r.ok)throw j;const m=await call('send',{to:p,text:caption.input.value,media_id:j.media.id,reply_to:reply});S.messages.set(m.id,m);if(S.peer===p){if($('t').value===initial){$('t').value='';saved(key('draft',p),null);}cancelContext();render();renderMessages(true);}else renderList();}}]);dialogCleanup=()=>{if(url)URL.revokeObjectURL(url);};}
$('t').addEventListener('paste',e=>{const file=[...e.clipboardData.items].find(i=>i.kind==='file')?.getAsFile();if(file){e.preventDefault();attachmentDialog(file);}});
$('chat').addEventListener('dragover',e=>{if(S.peer&&e.dataTransfer.types.includes('Files')){e.preventDefault();$('chat').classList.add('dragging');}});$('chat').addEventListener('dragleave',e=>{if(!$('chat').contains(e.relatedTarget))$('chat').classList.remove('dragging');});$('chat').addEventListener('drop',e=>{e.preventDefault();$('chat').classList.remove('dragging');const f=e.dataTransfer.files[0];if(f&&S.peer)attachmentDialog(f);});
const EMOJIS={Smileys:'😀 😃 😄 😁 😆 😅 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😋 😛 😜 🤪 😎 🤓 🧐 🤔 🤗 🤭 🤫 😶 😐 😑 🙄 😏 😣 😥 😮 😯 😲 😴 🤤 😪 😵 🤯 😰 😢 😭 😤 😡 🤬 😈 💀',People:'👋 🤚 🖐 ✋ 🖖 👌 🤌 🤏 ✌ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 💪 🧠 👀 👨 👩 🧑 👶 👧 👦',Nature:'🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦋 🐝 🐢 🌵 🌲 🌳 🌴 🌱 🌿 ☘ 🍀 🌹 🌷 🌻 🌼 🌸 🌈 ☀ 🌤 🌙 ⭐ 🌟 🔥 💧',Food:'🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍈 🍒 🍑 🥭 🍍 🥑 🍆 🍅 🥕 🌽 🥐 🍞 🧀 🍳 🥞 🥓 🍔 🍟 🍕 🌮 🥪 🍝 🍜 🍣 🍩 🍪 🎂 🍰 🍫 🍿 ☕ 🫖 🍵 🧋 🥤',Travel:'🚗 🚕 🚙 🚌 🚎 🏎 🚓 🚑 🚒 🚚 🚲 🛵 🏍 🚂 🚆 🚇 ✈ 🚀 🛸 🚁 🚢 ⛵ 🚤 🗺 🗽 🗼 🏰 🏠 🏡 🏢 🏫 🏝 ⛱ 🏖 ⛰ 🏔 🌋 🏕',Objects:'⌚ 📱 💻 🖥 🖨 🖱 📷 📸 🎥 📺 📻 🎙 🎧 🎵 🎶 🎸 🎹 🥁 💡 🔦 🕯 📚 📖 📝 ✏ 🖊 📎 📌 📍 ✂ 🔒 🔑 🎁 🎈 🎉 🎊 🏆 🥇 ⚽ 🏀 🎮',Symbols:'❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 💕 💞 💓 💗 💖 💘 💝 💯 💢 💬 ✅ ❌ ❗ ❓ ⭕ ⚠ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🔶 🔷 🔺 🔻 ✔ ➕ ➖ ✖ ➗ ♾'};
let emojiReturnTimer=0,emojiAnchor=0;
function closeEmojiPanel(){
 clearTimeout(emojiReturnTimer);emojiReturnTimer=0;emojiAnchor=0;
 $('chat').style.removeProperty('--emoji-composer-anchor');
 const panel=$('emoji-panel');
 if(panel.hidden)return;
 panel.hidden=true;
 $('chat').classList.remove('emoji-docked');
 const toggle=$('emoji');
 toggle.innerHTML=icon('emoji');
 toggle.setAttribute('aria-label','Emoji');
 toggle.setAttribute('aria-expanded','false');
}
function returnToKeyboard(){
 const chat=$('chat'),input=$('t');
 const height=viewportHeight();
 const dock=$('emoji-panel').getBoundingClientRect().height;
 if(!dock||!window.visualViewport){
  closeEmojiPanel();
  input.focus({preventScroll:true});
  return;
 }
 emojiAnchor=height-dock;
 chat.style.setProperty('--emoji-composer-anchor',emojiAnchor+'px');
 clearTimeout(emojiReturnTimer);
 emojiReturnTimer=setTimeout(closeEmojiPanel,440);
 input.focus({preventScroll:true});
}
function viewportHeight(){return Math.round(window.visualViewport?.height||innerHeight);}
const emojiCategoryMarks={Smileys:'😀',People:'👋',Nature:'🐱',Food:'🍏',Travel:'🚗',Objects:'💡',Symbols:'❤️'};
function emojiPanel(){
 const panel=$('emoji-panel'),input=$('t'),toggle=$('emoji');
 if(!panel.hidden){
  if($('chat').classList.contains('emoji-docked'))returnToKeyboard();
  else closeEmojiPanel();
  return;
 }
 hideMenu();
 const docked=mobileComposer.matches;
 panel.classList.toggle('emoji-dock',docked);
 if(docked){
  const height=viewportHeight(),keyboardHeight=Math.max(innerHeight,restingViewportHeight)-height;
  const chat=$('chat');
  if(keyboardHeight>100){
   chat.style.setProperty('--emoji-keyboard-height',Math.round(keyboardHeight)+'px');
   chat.style.setProperty('--emoji-composer-anchor',height+'px');
  }
  chat.classList.add('emoji-docked');
  input.blur();
 }
 toggle.innerHTML=icon(docked?'keyboard':'emoji');
 toggle.setAttribute('aria-label',docked?'Show keyboard':'Close emoji');
 toggle.setAttribute('aria-expanded','true');
 const top=el('div','emoji-head');
 top.append(el('b','','Emoji'),ib('close','Close emoji',closeEmojiPanel));
 const tabs=el('div','emoji-tabs'),grid=el('div','emoji-grid');
 const choose=emoji=>{
  const start=input.selectionStart,end=input.selectionEnd;
  if(input.value.length-(end-start)+emoji.length>input.maxLength)return;
  input.setRangeText(emoji,start,end,'end');
  if(!docked)input.focus({preventScroll:true});
  updateComposer();saveDraft();
 };
 for(const [category,text]of Object.entries(EMOJIS)){
  const tab=button(emojiCategoryMarks[category],()=>{
   if(tab.classList.contains('on'))return;
   const switching=grid.childElementCount>0;
   grid.replaceChildren();
   tabs.querySelectorAll('button').forEach(item=>item.classList.toggle('on',item===tab));
   for(const emoji of text.split(' '))grid.append(button(emoji,()=>choose(emoji),'emoji-choice'));
   if(switching)animateSurface(grid,'tab');
  },'emoji-tab');
  tab.title=category;tab.setAttribute('aria-label',category);tabs.append(tab);
 }
 panel.replaceChildren(top,tabs,grid);
 panel.hidden=false;tabs.firstChild.click();
}
$('emoji').onclick=emojiPanel;
document.addEventListener('click',event=>{
 if(!S.peer||event.target.closest?.('#f,#emoji-panel,#menu,#menu-shade,#dialog'))return;
 closeEmojiPanel();
 if(mobileComposer.matches&&document.activeElement===$('t'))$('t').blur();
},true);
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||!S.me||$('app').hidden||$('dialog').open)return;
 if(e.key==='Escape'){
  if(record){cancelRecording();return;}
  if(!$('menu').hidden)hideMenu(true);
  else if(selectedChats.size)clearChatSelection(true);
  else if(!$('emoji-panel').hidden){closeEmojiPanel();$('emoji').focus({preventScroll:true});}
  else if(!$('details').hidden)goBackPanel();
  else if(S.selecting)$('select-close').click();
  else if(!$('searchbar').hidden)toggleSearch(false);
  else if(S.reply||S.edit)$('reply-cancel').click();
  else if(S.peer)closeChat();
  return;
 }
 if(!(e.ctrlKey||e.metaKey))return;
 const key=e.key.toLowerCase();
 if(key==='f'&&S.peer){e.preventDefault();toggleSearch(true);}
 if(key==='k'){
  e.preventDefault();hideMenu();closePanel();
  if(S.peer&&narrowLayout.matches)closeChat();
  $('q').focus();$('q').select();
 }
});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){saveMessagePosition();if(record)cancelRecording();}
 if(!document.hidden&&S.me)sync();
});
window.addEventListener('pagehide',()=>{saveMessagePosition();if(record)cancelRecording();});
window.addEventListener('beforeunload',()=>{if(S.me)saveDraft();});
matchMedia('(prefers-color-scheme: light)').addEventListener('change',()=>{if(S.me)applySettings();});
document.querySelectorAll('[data-i]').forEach(e=>e.innerHTML=icon(e.dataset.i));$('go').innerHTML=icon('mic');
initVoice();
$('session-retry').onclick=restoreSession;
if(S.token)restoreSession();
else delete document.documentElement.dataset.restoringSession;
let restingViewportHeight=viewportHeight(),viewportWidth=innerWidth;
const resizeComposerViewport=()=>{
 const height=viewportHeight();
 if(innerWidth!==viewportWidth){
  viewportWidth=innerWidth;restingViewportHeight=height;
  closeEmojiPanel();$('chat').style.removeProperty('--emoji-keyboard-height');
 }else restingViewportHeight=Math.max(height,restingViewportHeight);
 document.documentElement.style.setProperty('--app-height',height+'px');
 if(emojiReturnTimer&&height<=emojiAnchor+4)closeEmojiPanel();
};
window.visualViewport?.addEventListener('resize',resizeComposerViewport);
window.addEventListener('resize',resizeComposerViewport);
resizeComposerViewport();
