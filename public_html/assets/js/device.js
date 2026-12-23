'use strict';

let payaDevicePort=null,deviceRequestId=0,deviceBootSession=null,phoneMatches=[];
let androidEnrollment=null,androidSync=null,androidOptingOut=false;
const deviceRequests=new Map();

addEventListener('message',event=>{
 if(window.top!==window||!event.isTrusted||event.source!==null||
    event.data!=='paya-device-v1'||event.ports.length!==1)return;
 payaDevicePort?.close();
 payaDevicePort=event.ports[0];
 payaDevicePort.onmessage=event=>{
  let reply;
  try{reply=JSON.parse(event.data);}catch{return;}
  if(reply.event==='alerts-granted'){
   void Promise.resolve(androidSync).then(syncAndroidAlerts);
   return;
  }
  const pending=deviceRequests.get(reply.id);
  if(!pending)return;
  deviceRequests.delete(reply.id);
  clearTimeout(pending.timer);
  if(reply.error)pending.reject(new Error(reply.error));else pending.resolve(reply);
 };
 if(S.ready){
  if(deviceBootSession===S.token)void syncAndroidAlerts();
  else void nativeDeviceReady();
 }
 if(mobileDestination==='contacts'&&$('details-title').textContent==='Contacts')contactsPanel();
});

addEventListener('online',()=>void syncAndroidAlerts());
addEventListener('visibilitychange',()=>{
 if(!document.hidden)void syncAndroidAlerts();
});

function payaDeviceCall(action,args={}){
 if(!payaDevicePort)return Promise.reject(new Error('unavailable'));
 return new Promise((resolve,reject)=>{
  const id=++deviceRequestId;
  const timer=setTimeout(()=>{deviceRequests.delete(id);reject(new Error('unavailable'));},120000);
  deviceRequests.set(id,{timer,resolve,reject});
  payaDevicePort.postMessage(JSON.stringify({id,action,...args}));
 });
}

function updatePhoneContacts(){
 if($('details').hidden||$('details-title').textContent!=='Contacts')return;
 contactsPanel();
}

async function matchDeviceContacts(interactive){
 const token=S.token,account=S.me.id;
 try{
  const {phones}=await payaDeviceCall('contacts',{interactive});
  if(token!==S.token)return;
  saved(key('device-contacts',account),'allow');
  const results=new Map();
  for(let offset=0;offset<phones.length;offset+=200){
   const response=await call('match_phone_contacts',{phones:phones.slice(offset,offset+200)});
   if(token!==S.token)return;
   for(const user of response.users)results.set(Number(user.id),user);
  }
  for(const [id,user]of results)S.profiles[id]={...S.profiles[id],...user,id};
  phoneMatches=[...results.keys()];
  updatePhoneContacts();
  if(interactive&&!phoneMatches.length)toast('No PAYA accounts were found in your phone contacts.');
 }catch(error){
  if(error.message==='permission'){
   phoneMatches=[];
   updatePhoneContacts();
   if(interactive)toast('To find contacts, allow Contacts access for PAYA in Android settings.');
  }else if(interactive){
   toast('Could not look up your phone contacts. Try again.');
  }
 }
}

function confirmDeviceContacts(){
 if(!S.me)return;
 const account=S.me.id;
 showDialog('Find phone contacts',body=>body.append(el('p','muted',
  'PAYA sends phone numbers to its server to find registered contacts. Contact names are kept on your phone.')),
  [{text:'Not now',fn:()=>saved(key('device-contacts',account),'later')},
   {text:'Continue',fn:async()=>{
     saved(key('device-contacts',account),'later');
     await matchDeviceContacts(true);
   }}]);
}

async function nativeDeviceReady(){
 if(!payaDevicePort||!S.me||!S.ready||deviceBootSession===S.token)return;
 deviceBootSession=S.token;
 const account=S.me.id,session=S.token;
 void syncAndroidAlerts();
 try{
  const native=await payaDeviceCall('state',{account});
  if(S.token!==session)return;
  const preference=saved(key('device-contacts',account));
  if(native.contacts&&preference==='allow')void matchDeviceContacts(false);
  else if(preference===null){
   const prompt=()=>{if(S.token===session&&saved(key('device-contacts',account))===null)confirmDeviceContacts();};
   if($('dialog').open)$('dialog').addEventListener('close',prompt,{once:true});else prompt();
  }
 }catch{}
}

function enrollAndroidAlerts(interactive=false){
 if(androidEnrollment)return androidEnrollment;
 const account=S.me.id,session=S.token;
 androidEnrollment=(async()=>{
  const {token}=await payaDeviceCall('alert-token',{interactive});
  if(S.token!==session||androidOptingOut)return false;
  await call('android_push_subscribe',{registration_token:token});
  if(S.token!==session||androidOptingOut)return false;
  await payaDeviceCall('enable-alerts',{account});
  return true;
 })().finally(()=>{androidEnrollment=null;});
 return androidEnrollment;
}

function syncAndroidAlerts(){
 if(!payaDevicePort||!S.me||!S.ready||androidOptingOut)return;
 if(androidSync)return androidSync;
 const session=S.token,account=S.me.id;
 androidSync=(async()=>{
  const native=await payaDeviceCall('state',{account});
  if(S.token!==session||androidOptingOut)return;
  if(native.account&&native.account!==account)await payaDeviceCall('disable-alerts');
  if(!native.alerts||!(native.mayEnroll??native.account===account)||S.token!==session||androidOptingOut)return;
  const config=await call('android_push_config');
  if(config.available&&S.token===session&&!androidOptingOut)await enrollAndroidAlerts();
 })().catch(()=>{}).finally(()=>{androidSync=null;});
 return androidSync;
}

const androidAlertStatus={
 credentials_missing:'Firebase service account file is missing on the host.',
 credentials_unreadable:'The host cannot read the Firebase service account file.',
 credentials_public_path:'Move the Firebase service account file outside the web root.',
 credentials_invalid:'The host needs the private Firebase service account JSON.',
 credentials_wrong_project:'The Firebase key is for a different project.',
 php_extensions:'The host needs PHP cURL and OpenSSL for Android alerts.',
 oauth_connection:'The host could not reach Google’s authorization server.',
 oauth_rejected:'Google rejected the service account credentials.',
 fcm_connection:'The host could not connect to Firebase Cloud Messaging.',
 fcm_access_denied:'Firebase refused access. Check the messaging API and service account permissions.',
 sender_mismatch:'This device registered with a different Firebase project.',
 unregistered:'Firebase expired this device registration. Enable alerts again.',
 not_registered:'This device is not registered. Enable alerts on this device.',
 fcm_quota:'Firebase’s message quota was exceeded. Try again later.',
 fcm_busy:'Firebase is temporarily unavailable. Try again later.',
 fcm_rejected:'Firebase rejected the test notification.',
 test_rate_limit:'Wait 20 seconds before sending another test.',
 accepted:'Firebase accepted the test. Check the Android notification tray.',
};

async function configureAndroidAlerts(toggle,status){
 try{
  const account=S.me.id;
  await syncAndroidAlerts();
  const [config,native]=await Promise.all([call('android_push_config'),payaDeviceCall('state',{account})]);
  let active=native.alerts&&native.account===account&&config.registered!==false;
  const test=button('Send test notification',async()=>{
   status.textContent='Sending a test to this device…';
   try{
    const result=await call('android_push_test');
    if(result.code==='unregistered'||result.code==='not_registered'){active=false;paint();}
    status.textContent=androidAlertStatus[result.code]||'Unable to check Android alerts. Try again.';
   }catch{
    status.textContent='Unable to reach the Android notification test on the server.';
   }
  },'text-btn');
  status.after(test);
  function paint(){
   toggle.textContent=active?'Disable alerts on this device':'Enable alerts on this device';
   toggle.disabled=!config.available&&!active;
   test.hidden=!active||!config.available||config.registered===undefined;
   status.textContent=!config.available?(androidAlertStatus[config.code]||'Android alerts have not been configured on this server.'):
    active?(S.settings.notifications===false?'Device registered. Turn on Message notifications above.':'This device is registered with PAYA.'):
    !native.alerts?'Allow notifications for PAYA to receive alerts.':'Register this device to receive Android alerts.';
  }
  paint();
  toggle.onclick=async()=>{
   toggle.disabled=true;
   try{
    if(active){
     androidOptingOut=true;
     await payaDeviceCall('disable-alerts',{optOut:true,account});
     active=false;
     if(androidEnrollment)await androidEnrollment.catch(()=>{});
     await call('android_push_unsubscribe');
    }else{
     androidOptingOut=false;
     active=await enrollAndroidAlerts(true);
    }
    paint();
   }catch(error){
    paint();
    status.textContent=error.message==='permission'?'Allow notifications for PAYA in Android settings.':
     error.message==='unavailable'?'The device could not register with Google Play services.':
     androidAlertStatus[error.error]||'Could not update device alerts. Try again.';
   }
  };
 }catch{
  status.textContent='Android alerts are currently unavailable.';
 }
}
