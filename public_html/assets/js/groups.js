'use strict';

const groupAdminLabels={
 change_info:'Change group info',delete_messages:'Delete messages',restrict_members:'Restrict members',
 invite_users:'Invite users',pin_messages:'Pin messages',add_admins:'Add administrators',post_messages:'Post in the channel',
};
const groupPermissionLabels={
 send_text:'Send messages',send_media:'Send media',invite_users:'Invite users',
 pin_messages:'Pin messages',change_info:'Change group info',
};
function managesInviteLinks(peer){
 const access=S.profiles[peer]?.access;
 return !!(access?.owner||access?.grants?.includes('invite_users'));
}

function manageGroup(peer){
 const group=S.profiles[peer];
 if(!group||!canManageGroup(peer))return;
 const back=()=>openProfile(peer);
 const body=panel('Manage '+group.kind,back);
 const card=makeSettingsCard();
 if(mayGroup(peer,'change_info'))card.append(infoItem('edit','Edit profile','',()=>editGroupProfile(peer)));
 card.append(infoItem('shield','Administrators','',()=>groupAdministrators(peer)));
 if(mayGroup(peer,'restrict_members'))card.append(infoItem('shield','Permissions','',()=>groupPermissions(peer)));
 if(mayGroup(peer,'invite_users'))card.append(infoItem('group','Add members','',()=>groupAddMembers(peer,()=>manageGroup(peer))));
 if(managesInviteLinks(peer))card.append(infoItem('link','Invite links','',()=>groupInviteLinks(peer,()=>manageGroup(peer))));
 body.append(card);
}

async function managedGroup(peer,title,back){
 const body=panel(title,back);
 const status=el('p','muted','Loading…');status.setAttribute('role','status');
 body.append(status);
 const state=await call('group_manage',{peer});
 if(!status.isConnected)return null;
 status.remove();
 return {body,...state,people:new Map(state.profiles.map(user=>[user.id,user]))};
}
function groupMemberRow(user,note,action){
 const row=action?button('',action,'person-row profile-member'):el('div','person-row profile-member');
 const labels=el('span','member-labels'),face=avatar(user,'s');
 face.setAttribute('aria-hidden','true');
 labels.append(el('b','',dn(user)));
 if(note)labels.append(el('small','muted',note));
 row.append(face,labels);
 return row;
}
async function groupAdministrators(peer){
 const page=await managedGroup(peer,'Administrators',()=>manageGroup(peer));
 if(!page)return;
 const {body,people,members}=page;
 const admins=makeSettingsCard('Administrators');
 for(const member of members.filter(item=>item.role!=='member')){
  const person=people.get(member.user_id);
  const edit=member.editable?()=>groupAdminEditor(peer,member,person):null;
  admins.append(groupMemberRow(person,member.role==='owner'?'Owner':'Admin',edit));
 }
 body.append(admins);
 if(!mayGroup(peer,'add_admins'))return;
 const eligible=members.filter(member=>member.role==='member'&&member.editable);
 const card=makeSettingsCard('Add administrator');
 for(const member of eligible){
  const person=people.get(member.user_id);
  card.append(groupMemberRow(person,person?.handle?'@'+person.handle:'',()=>groupAdminEditor(peer,member,person)));
 }
 if(!eligible.length)card.append(el('p','hint','There are no other members to promote.'));
 body.append(card);
}
function groupAdminEditor(peer,member,person){
 const back=()=>groupAdministrators(peer);
 const body=panel('Administrator rights',back);
 const card=makeSettingsCard(dn(person)),group=S.profiles[peer];
 const controls=Object.entries(groupAdminLabels)
  .filter(([right])=>right!=='post_messages'||group.kind==='channel')
  .map(([right,label])=>{
   const control=checkbox(label,member.rights.includes(right));
   control.input.disabled=!group.access.grants.includes(right);
   card.append(control.label);return [right,control.input];
  });
 body.append(card,button('Save',async()=>{
  await call('group_admin',{peer,user:member.user_id,rights:controls.filter(([,input])=>input.checked).map(([right])=>right)});
  await refresh();
  if(card.isConnected)await back();
 }));
 if(member.role==='admin')body.append(button('Dismiss admin',()=>confirmDialog('Dismiss administrator?','This person will return to the member role.',async()=>{
  await call('group_admin',{peer,user:member.user_id,rights:[],remove:true});await refresh();
  if(card.isConnected)await back();
 },true),'text-btn danger'));
}
async function groupPermissions(peer){
 const page=await managedGroup(peer,'Permissions',()=>manageGroup(peer));
 if(!page)return;
 const {body,people,members,banned}=page,group=S.profiles[peer];
 if(group.kind==='group'){
  const card=makeSettingsCard('Default member permissions');
  const controls=Object.entries(groupPermissionLabels).map(([right,label])=>{
   const control=checkbox(label,group.access.defaults[right]);
   card.append(control.label);return [right,control.input];
  });
  body.append(card,button('Save permissions',async()=>{
   await call('group_permissions',{peer,permissions:Object.fromEntries(controls.map(([key,input])=>[key,input.checked]))});
   await refresh();
   if(card.isConnected)toast('Group permissions saved.');
  }));
 }
 const exceptions=makeSettingsCard(group.kind==='group'?'Member exceptions':'Channel members');
 for(const member of members.filter(item=>item.role==='member')){
  const person=people.get(member.user_id);
  const note=member.send_text!=null||member.send_media!=null?'Custom permissions':'';
  exceptions.append(groupMemberRow(person,note,()=>groupMemberPermissions(peer,member,person)));
 }
 if(exceptions.children.length>1)body.append(exceptions);
 if(banned.length){
  const bans=makeSettingsCard('Banned members');
  for(const id of banned)bans.append(groupMemberRow(people.get(id),'Unban',()=>confirmDialog('Unban member?','They will be able to join again with a valid invitation.',async()=>{
   await call('group_moderate',{peer,user:id,mode:'unban'});if(bans.isConnected)await groupPermissions(peer);
  })));
  body.append(bans);
 }
}
function groupMemberPermissions(peer,member,person){
 const back=()=>groupPermissions(peer),body=panel('Member permissions',back),card=makeSettingsCard(dn(person));
 if(S.profiles[peer].kind==='group'){
  const controls=['send_text','send_media'].map(key=>{
   const select=el('select','field'),label=el('label','field-label',groupPermissionLabels[key]);
   for(const [value,title]of [['default','Use group default'],['allow','Allow'],['deny','Deny']]){
    const option=el('option','',title);option.value=value;select.append(option);
   }
   select.value=member[key]==null?'default':Number(member[key])?'allow':'deny';
   label.append(select);card.append(label);return [key,select];
  });
  body.append(card,button('Save',async()=>{
   const changes=Object.fromEntries(controls.map(([key,select])=>[key,select.value==='default'?null:select.value==='allow']));
   await call('group_moderate',{peer,user:member.user_id,mode:'restrict',...changes});await refresh();
   if(card.isConnected)await back();
  }));
 }else body.append(card);
 body.append(button('Ban member',()=>confirmDialog('Ban member?','This person will be removed and won’t be able to rejoin until unbanned.',async()=>{
  await call('group_moderate',{peer,user:member.user_id,mode:'ban'});await refresh();
  if(card.isConnected)await back();
 },true),'text-btn danger'));
}
function groupAddMembers(peer,back=()=>openProfile(peer)){
 const body=panel('Add members',back);
 if(managesInviteLinks(peer)){
  const links=makeSettingsCard();
  links.append(infoItem('link','Invite links','Copy or create a group invitation',()=>groupInviteLinks(peer,()=>groupAddMembers(peer,back))));
  body.append(links);
 }
 const members=field('Add by username');members.input.placeholder='@username';
 body.append(members.wrapper,button('Add',async()=>{
  const handle=members.input.value.trim().replace(/^@/,'');
  if(!handle)throw new Error('Enter a username.');
  const {ok,user}=await call('find',{handle});
  if(!ok)throw new Error('User @'+handle+' was not found.');
  await call('group_update',{peer,add:[user.id]});await refresh();
  if(members.wrapper.isConnected){toast('Member added.');back();}
 }));
}
function groupInviteUrl(token){
 const url=new URL(location.href);
 url.search='';url.hash='invite='+token;
 return url.href;
}
async function groupInviteLinks(peer,back){
 const body=panel('Invite links',back),status=el('p','muted','Loading…');
 status.setAttribute('role','status');body.append(status);
 const {invites}=await call('group_invites',{peer});
 if(!status.isConnected)return;
 status.remove();
 const list=makeSettingsCard();
 for(const invite of invites){
  const row=el('div','group-invite-row'),label=Number(invite.is_primary)?'Primary link':'Additional link';
  const url=groupInviteUrl(invite.token),link=el('input','field');
  link.value=url;link.readOnly=true;link.setAttribute('aria-label',label);
  const limit=Number(invite.usage_limit),expiry=Number(invite.expires_at);
  const metadata=[Number(invite.uses)+' joined'];
  if(limit)metadata.push('limit '+limit);
  if(expiry)metadata.push(expiry<=Date.now()/1000?'Expired':'Expires '+new Date(expiry*1000).toLocaleString());
  const actions=el('div','group-invite-actions');
  actions.append(button('Copy link',()=>copyText(url),'text-btn'),button('Revoke',()=>confirmDialog('Revoke invite link?','Anyone with this link will lose the ability to join with it.',async()=>{
   await call('group_invites',{peer,mode:'revoke',invite:invite.token});
   if(row.isConnected)await groupInviteLinks(peer,back);
  },true),'text-btn danger'));
  row.append(el('strong','',label),link,el('small','muted',metadata.join(' · ')),actions);list.append(row);
 }
 const options=makeSettingsCard('Create an additional link'),duration=el('select','field'),limit=field('Usage limit','0','number');
 for(const [seconds,title]of [[0,'Never'],[3600,'1 hour'],[86400,'1 day'],[604800,'1 week']]){
  const option=el('option','',title);option.value=seconds;duration.append(option);
 }
 const expiryLabel=el('label','field-label','Expires after');expiryLabel.append(duration);
 limit.input.min='0';limit.input.max='1000';limit.input.step='1';
 options.append(expiryLabel,limit.wrapper,el('p','hint','Use 0 for an unlimited number of joins.'),button('Create link',async()=>{
  if(!limit.input.reportValidity())return;
  await call('group_invites',{peer,mode:'create',duration:Number(duration.value),limit:Number(limit.input.value)});
  if(options.isConnected)await groupInviteLinks(peer,back);
 }));
 body.append(list,options);
}

let pendingGroupInvite=null;
function locationInviteToken(){return new URLSearchParams(location.hash.slice(1)).get('invite');}
function clearGroupInvite(token){
 if(locationInviteToken()!==token)return;
 history.replaceState(history.state,'',location.pathname+location.search);
}
async function openLocationInvite(){
 const token=locationInviteToken();
 if(!token||!S.ready||!S.me?.name||pendingGroupInvite===token)return;
 pendingGroupInvite=token;
 try{
  const invite=await call('group_invite_preview',{invite:token});
  if(locationInviteToken()!==token)return;
  const status=el('p','danger');status.setAttribute('role','alert');
  const kind=invite.kind==='channel'?'channel':'group';
  showDialog('Join '+kind,body=>{
   body.append(el('h3','',invite.name),el('p','muted',invite.count+' '+(invite.count===1?'member':'members')),status);
  },[{text:'Cancel',fn:()=>clearGroupInvite(token)},{text:invite.member?'Open':'Join',fn:async()=>{
   try{
    await call('group_invite_join',{invite:token});await refresh();
    clearGroupInvite(token);openChat(invite.peer);
   }catch(error){status.textContent=errText[error.error]||'Unable to open the invitation.';throw error;}
  }}]);
  dialogCleanup=()=>clearGroupInvite(token);
 }catch(error){
  if(locationInviteToken()===token){clearGroupInvite(token);report(error);}
 }finally{
  if(pendingGroupInvite===token)pendingGroupInvite=null;
 }
}
addEventListener('hashchange',()=>openLocationInvite());
