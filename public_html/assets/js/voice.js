'use strict';

const voiceMinimumMs=350;
const voiceMaximumMs=120000;
const voiceBarCount=36;
const voiceJobs=new Map();
let record=null, microphonePending=false, suppressedVoiceClick=false, playingVoice=null;

let nativeVoicePort=null,nativeVoiceId=0,nativeVoiceTask=null;
function attachNativeVoicePort(port){
 nativeVoicePort=port;
 port.onmessage=event=>nativeVoiceTask?.receive(event.data);
}
window.addEventListener('message',event=>{
 if(window.top===window&&event.isTrusted&&event.source===null&&event.data==='paya-native-voice-v1'&&event.ports.length===1){
  attachNativeVoicePort(event.ports[0]);
 }
});
function startNativeCapture(state){
 const port=nativeVoicePort,id=++nativeVoiceId;
 return new Promise((resolve,reject)=>{
  let started=false,timer;
  const recorder={mimeType:'audio/mp4',state:'recording',stop(){
   recorder.state='inactive';
   if(state.decision==='cancel'){
    port.postMessage('cancel:'+id);
    settle('AbortError');
   }else{
    port.postMessage('stop:'+id);
    timer=setTimeout(()=>settle('AbortError'),10000);
   }
  }};
  state.recorder=recorder;
  const settle=error=>{
   clearTimeout(timer);
   if(nativeVoiceTask===task)nativeVoiceTask=null;
   recorder.state='inactive';
   if(!started){reject(new DOMException('Native audio capture failed.',error));return;}
   if(record!==state||state.decision==='cancel')return;
   if(error){
    cancelRecording();
    voiceCaptureError({name:error});
   }else completeRecording(state);
  };
  const task={receive(message){
   if(typeof message!=='string')return;
   const prefix=id+':';
   if(!message.startsWith(prefix))return;
   const kindEnd=message.indexOf(':',prefix.length);
   const kind=message.slice(prefix.length,kindEnd),payload=message.slice(kindEnd+1);
   if(kind==='started'){
    clearTimeout(timer);started=true;resolve();
   }else if(kind==='error'){
    settle(payload||'NotReadableError');
   }else if(kind==='data'&&started&&state.decision&&state.decision!=='cancel'){
    try{state.chunks=[Uint8Array.from(atob(payload),char=>char.charCodeAt(0))];}
    catch{settle('NotReadableError');return;}
    settle();
   }
  }};
  nativeVoiceTask=task;
  timer=setTimeout(()=>{port.postMessage('cancel:'+id);settle('AbortError');},30000);
  port.postMessage('start:'+id);
 });
}

function voiceTime(seconds){
 const whole=Math.max(0,Math.floor(seconds||0));
 return Math.floor(whole/60)+':'+String(whole%60).padStart(2,'0');
}
function voiceKey(peer=S.peer){return S.me?.id+':'+peer;}

function initVoice(){
 const go=$('go');
 go.addEventListener('pointerdown',event=>{
  suppressedVoiceClick=false;
  if(event.button!==0||!event.isPrimary||record||sendBusy||!S.peer||S.edit||$('t').value.trim())return;
  event.preventDefault();
  suppressedVoiceClick=true;
  const gesture={id:event.pointerId,x:event.clientX,y:event.clientY};
  startRecording('held',gesture);
  if(record?.gesture===gesture)go.setPointerCapture(event.pointerId);
 });
 go.addEventListener('pointermove',event=>{
  const state=record,g=state?.gesture;
  if(!g||g.id!==event.pointerId||state.mode!=='held')return;
  const left=Math.max(0,g.x-event.clientX),up=Math.max(0,g.y-event.clientY);
  if(left>=82&&left>up){cancelRecording();return;}
  if(up>=64&&up>=left){
   state.mode='locked';
   resetVoiceDrag();
   renderRecording();
   return;
  }
  $('record-hint').style.transform='translateX('+(-Math.min(left,78))+'px)';
  $('record-lock-cue').style.transform='translateY('+(-Math.min(up,60))+'px)';
 });
 go.addEventListener('pointerup',event=>{
  const state=record;
  if(state?.gesture?.id!==event.pointerId)return;
  state.gesture=null;
  resetVoiceDrag();
  if(state.mode==='held'){
   if(!state.startedAt){cancelRecording();return;}
   if(performance.now()-state.startedAt<voiceMinimumMs){
    cancelRecording();toast('Hold the microphone a little longer.');return;
   }
   finishRecording();
  }
 });
 for(const type of ['pointercancel','lostpointercapture'])go.addEventListener(type,event=>{
  if(record?.gesture?.id!==event.pointerId)return;
  if(record.mode==='held')cancelRecording();
  else record.gesture=null;
 });
 go.addEventListener('click',event=>{
  if(suppressedVoiceClick&&event.detail>0){
   event.preventDefault();suppressedVoiceClick=false;
  }
 });
 go.addEventListener('contextmenu',event=>{if(record||(!S.edit&&!$('t').value.trim()))event.preventDefault();});
 $('record-cancel').onclick=cancelRecording;
 $('voice-retry').onclick=()=>{const job=voiceJobs.get(voiceKey());if(job)sendVoice(job);};
 $('voice-dismiss').onclick=()=>{
  const key=voiceKey(),job=voiceJobs.get(key);
  if(job&&!job.busy){voiceJobs.delete(key);renderVoiceSendStatus();}
 };
}

function resetVoiceDrag(){
 $('record-hint').style.transform='';
 $('record-lock-cue').style.transform='';
}
function voiceStatus(text){if($('record-state').textContent!==text)$('record-state').textContent=text;}

function renderRecording(){
 const state=record;
 if(!state)return;
 const active=!!state.startedAt&&!state.decision&&!state.file;
 const ready=!!state.file,held=state.mode==='held';
 $('recording').classList.toggle('is-held',held);
 $('recording').classList.toggle('is-live',active);
 $('recording').classList.toggle('is-ready',ready);
 $('record-lock-cue').hidden=!held||!active;
 $('record-lock-mark').hidden=held||!active;
 const hint=held?'‹ Slide left to cancel':'Cancel';
 if($('record-hint').textContent!==hint)$('record-hint').textContent=hint;
 voiceStatus(ready?'Voice message ready to send':!state.startedAt?'Requesting microphone':state.decision?'Finishing recording':held?'Recording. Slide up to lock or left to cancel.':'Recording locked');
 setComposerAction(held?'mic':'send',held?'Recording voice message':'Send voice message',!held&&!active&&!ready);
}

async function startRecording(mode,gesture=null){
 if(record||!S.peer||sendBusy)return;
 if(!sendingRights().media){toast(errText.group_media_restricted);return;}
 if(voiceJobs.has(voiceKey())){toast('Finish sending or discard the previous voice message first.');return;}
 if(microphonePending){toast('Waiting for microphone permission.');return;}
 if(!nativeVoicePort&&(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)){
  toast('Voice recording requires HTTPS and a browser with microphone support.');return;
 }
 const state={mode,gesture,peer:S.peer,reply:S.reply,visit:composerVisit,token:S.token,chunks:[],peaks:[]};
 record=state;
 $('record-time').textContent='0:00';
 closeEmojiPanel();hideMenu();updateComposer();
 microphonePending=true;
 try{
  if(nativeVoicePort){
   await startNativeCapture(state);
   if(record!==state||S.peer!==state.peer||S.token!==state.token)return;
  }else{
   const stream=await microphoneStream();
   if(record!==state||S.peer!==state.peer||S.token!==state.token){
    stream.getTracks().forEach(track=>track.stop());return;
   }
   state.stream=stream;
   startVoiceCapture(state);
   for(const track of stream.getAudioTracks()){
    track.addEventListener('ended',()=>{if(record===state&&!state.decision){cancelRecording();toast('The microphone disconnected.');}},{once:true});
   }
   if(state.recorder.mimeType!=='audio/wav')startVoiceMeter(state);
  }
  state.startedAt=performance.now();
  state.clock=setInterval(()=>{
   const ms=performance.now()-state.startedAt;
   const label=voiceTime(ms/1000);
   if($('record-time').textContent!==label)$('record-time').textContent=label;
   if(ms>=voiceMaximumMs)finishRecording('ready');
  },100);
  renderRecording();
 }catch(error){
  if(record===state){
   cancelRecording();
   voiceCaptureError(error);
  }
 }finally{microphonePending=false;}
}
function voiceCaptureError(error){
 if(['NotAllowedError','PermissionDeniedError','SecurityError'].includes(error?.name))toast('Allow microphone access in Android or your browser settings.');
 else if(['NotReadableError','TrackStartError','AbortError'].includes(error?.name))toast('Could not access the microphone. Check microphone access in your device settings and try again.');
 else if(['NotFoundError','DevicesNotFoundError'].includes(error?.name))toast('No microphone was found.');
 else toast('This device could not start voice recording.');
}

async function microphoneStream(){
 try{return await navigator.mediaDevices.getUserMedia({audio:true});}
 catch(error){
  if(!['NotReadableError','TrackStartError','AbortError','OverconstrainedError'].includes(error?.name))throw error;
  return navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
 }
}
function startVoiceCapture(state){
 const Recorder=window.MediaRecorder;
 if(Recorder){
  const formats=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus','audio/webm',''];
  for(const mimeType of formats){
   if(mimeType&&Recorder.isTypeSupported&&!Recorder.isTypeSupported(mimeType))continue;
   let recorder;
   try{
    recorder=new Recorder(state.stream,mimeType?{mimeType}:{});
    recorder.ondataavailable=event=>{if(event.data.size)state.chunks.push(event.data);};
    recorder.onstop=()=>completeRecording(state);
    recorder.onerror=()=>{
     if(record!==state||state.recorder!==recorder||state.decision)return;
     if(!state.chunks.length&&performance.now()-state.startedAt<800){
      recorder.ondataavailable=recorder.onstop=recorder.onerror=null;
      clearInterval(state.meter);
      if(state.audioContext&&state.audioContext.state!=='closed')state.audioContext.close().catch(()=>{});
      state.audioContext=null;
      try{
       startWavCapture(state);
       state.startedAt=performance.now();
       state.peaks=[];
       return;
      }catch{/* Fall through to the recording error. */}
     }
     cancelRecording();
     toast('Voice recording stopped unexpectedly.');
    };
    try{recorder.start(250);}catch{recorder.start();}
    state.recorder=recorder;
    return;
   }catch{
    if(recorder)recorder.ondataavailable=recorder.onstop=recorder.onerror=null;
   }
  }
 }
 startWavCapture(state);
}
function startWavCapture(state){
 const Context=window.AudioContext||window.webkitAudioContext;
 if(!Context)throw new Error('No supported voice encoder.');
 const context=new Context();
 state.audioContext=context;
 const source=context.createMediaStreamSource(state.stream);
 const processor=context.createScriptProcessor(4096,1,1),silence=context.createGain();
 const chunks=[];
 let sampleCount=0;
 silence.gain.value=0;
 processor.onaudioprocess=event=>{
  if(state.decision)return;
  const samples=event.inputBuffer.getChannelData(0),pcm=new Int16Array(samples.length);
  let energy=0;
  for(let i=0;i<samples.length;i++){
   const value=Math.max(-1,Math.min(1,samples[i]));
   pcm[i]=value*(value<0?32768:32767);
   energy+=value*value;
  }
  chunks.push(pcm);sampleCount+=pcm.length;
  state.peaks.push(Math.min(1,Math.sqrt(energy/samples.length)*4));
 };
 source.connect(processor);processor.connect(silence);silence.connect(context.destination);
 state.recorder={mimeType:'audio/wav',state:'recording',stop(){
  this.state='inactive';
  processor.onaudioprocess=null;
  source.disconnect();processor.disconnect();silence.disconnect();
  if(state.decision!=='cancel'&&sampleCount){
   const header=new DataView(new ArrayBuffer(44));
   const sampleRate=context.sampleRate;
   for(const [offset,label]of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']]){
    for(let i=0;i<label.length;i++)header.setUint8(offset+i,label.charCodeAt(i));
   }
   header.setUint32(4,36+sampleCount*2,true);
   header.setUint32(16,16,true);
   header.setUint16(20,1,true);header.setUint16(22,1,true);
   header.setUint32(24,sampleRate,true);header.setUint32(28,sampleRate*2,true);
   header.setUint16(32,2,true);header.setUint16(34,16,true);
   header.setUint32(40,sampleCount*2,true);
   state.chunks=[header.buffer,...chunks];
  }
  completeRecording(state);
 }};
 context.resume().catch(()=>{
  if(record===state){cancelRecording();toast('This device could not start voice recording.');}
 });
}
function startVoiceMeter(state){
 const Context=window.AudioContext||window.webkitAudioContext;
 if(!Context)return;
 try{
  const context=new Context();
  state.audioContext=context;
  const analyser=context.createAnalyser();
  analyser.fftSize=256;
  context.createMediaStreamSource(state.stream).connect(analyser);
  context.resume().catch(()=>{});
  const data=new Uint8Array(analyser.fftSize);
  state.meter=setInterval(()=>{
   analyser.getByteTimeDomainData(data);
   let energy=0;
   for(const sample of data)energy+=((sample-128)/128)**2;
   state.peaks.push(Math.min(1,Math.sqrt(energy/data.length)*4));
  },65);
 }catch{/* The recorder does not depend on Web Audio. */}
}
function compressedVoicePeaks(samples){
 if(!samples.length)return [];
 const peak=Math.max(.12,...samples);
 return Array.from({length:voiceBarCount},(_,i)=>{
  const start=Math.floor(i*samples.length/voiceBarCount);
  const end=Math.max(start+1,Math.ceil((i+1)*samples.length/voiceBarCount));
  return Math.round(100*Math.max(...samples.slice(start,end))/peak);
 });
}

function releaseRecordingResources(state){
 clearInterval(state.clock);clearInterval(state.meter);
 state.stream?.getTracks().forEach(track=>track.stop());
 if(state.audioContext&&state.audioContext.state!=='closed')state.audioContext.close().catch(()=>{});
}
function clearRecording(state){
 if(record!==state)return;
 record=null;resetVoiceDrag();voiceStatus('');updateComposer();
}
function cancelRecording(){
 const state=record;
 if(!state)return;
 state.decision='cancel';
 if(state.recorder?.state==='recording')state.recorder.stop();
 releaseRecordingResources(state);
 clearRecording(state);
}
function finishRecording(decision='send'){
 const state=record;
 if(!state)return;
 if(state.file){queueRecording(state);return;}
 if(!state.startedAt||state.decision)return;
 state.decision=decision;
 state.mode='locked';
 state.duration=Math.min(voiceMaximumMs,Math.round(performance.now()-state.startedAt));
 resetVoiceDrag();renderRecording();
 if(state.recorder.state==='recording')state.recorder.stop();
 else completeRecording(state);
}
function completeRecording(state){
 releaseRecordingResources(state);
 if(record!==state||state.decision==='cancel')return;
 const type=(state.recorder.mimeType||state.chunks[0]?.type||'audio/webm').split(';')[0];
 const extension=type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':type.includes('wav')?'wav':'webm';
 const file=new File(state.chunks,'voice-'+Date.now()+'.'+extension,{type});
 if(!file.size||state.duration<voiceMinimumMs){
  clearRecording(state);
  toast('The voice message was too short.');return;
 }
 state.file=file;
 state.waveform=compressedVoicePeaks(state.peaks);
 if(state.decision==='ready')renderRecording();
 else queueRecording(state);
}
function queueRecording(state){
 const nonce=[...crypto.getRandomValues(new Uint8Array(16))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
 const job={peer:state.peer,reply:state.reply,visit:state.visit,token:state.token,file:state.file,
  duration:state.duration,waveform:state.waveform,nonce,key:voiceKey(state.peer)};
 voiceJobs.set(job.key,job);
 clearRecording(state);
 sendVoice(job);
}
function renderVoiceSendStatus(){
 const job=voiceJobs.get(voiceKey());
 $('voice-send-status').hidden=!job||$('f').hidden;
 if(!job)return;
 const message=job.busy?'Sending voice message…':(job.error||'Voice message could not be sent.');
 if($('voice-send-label').textContent!==message)$('voice-send-label').textContent=message;
 $('voice-retry').hidden=$('voice-dismiss').hidden=!!job.busy;
}
async function sendVoice(job){
 if(job.busy||job.token!==S.token)return;
 job.busy=true;renderVoiceSendStatus();
 try{
  if(!sendingRights(job.peer).media)throw {error:'group_media_restricted'};
  if(job.file.size>MAX_UPLOAD_BYTES)throw {error:'upload_limit'};
  if(!job.mediaId){
   const data=new FormData();
   data.append('token',job.token);data.append('file',job.file);data.append('voice','1');
   data.append('duration_ms',String(job.duration));data.append('waveform',JSON.stringify(job.waveform));
   const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),35000);
   try{
    const response=await fetch(API+'?a=upload',{method:'POST',body:data,signal:abort.signal});
    const result=await response.json().catch(()=>({error:'server'}));
    if(!response.ok||!result.media)throw result;
    job.mediaId=result.media.id;
   }finally{clearTimeout(timeout);}
  }
  if(job.token!==S.token)return;
  const message=await call('send',{to:job.peer,text:'',media_id:job.mediaId,reply_to:job.reply,voice_key:job.nonce});
  if(job.token!==S.token)return;
  S.messages.set(message.id,message);
  voiceJobs.delete(job.key);
  if(S.peer===job.peer&&composerVisit===job.visit&&S.reply===job.reply&&!S.edit)cancelContext();
  render();
 }catch(error){
  job.error=errText[error.error]||'Voice message could not be sent.';
 }finally{
  job.busy=false;renderVoiceSendStatus();
 }
}

function pauseVoicePlayback(id){
 if(!playingVoice||(id!==undefined&&playingVoice.id!==id))return;
 playingVoice.audio.pause();
 playingVoice=null;
}
function renderVoicePlayer(media){
 const player=el('div','voice-player');
 const audio=el('audio');audio.hidden=true;audio.preload='metadata';
 const play=ib('play','Play voice message',undefined,'voice-play');
 const track=el('div','voice-track'),wave=el('div','voice-wave'),labels=el('div','voice-labels');
 const clock=el('span','voice-time'),seek=el('input','voice-seek');
 const speed=button('1×',()=>{
  const rates=[1,1.5,2],rate=rates[(rates.indexOf(audio.playbackRate)+1)%rates.length];
  audio.playbackRate=rate;speed.textContent=rate+'×';
  speed.setAttribute('aria-label','Playback speed '+rate+' times');
 },'voice-speed');
 speed.setAttribute('aria-label','Playback speed 1 time');
 seek.type='range';seek.min='0';seek.max='1000';seek.value='0';
 seek.setAttribute('aria-label','Seek voice message');
 const metadataDuration=Number(media.duration_ms)/1000||0;
 let duration=metadataDuration,loading=null,seeking=null;
 const hasWave=Array.isArray(media.waveform)&&media.waveform.length===voiceBarCount;
 const heights=hasWave?media.waveform:Array(voiceBarCount).fill(17);
 const bars=heights.map(value=>{
  const bar=el('i','voice-bar');bar.style.height=(4+Math.max(0,Math.min(100,Number(value)||0))*.25)+'px';
  wave.append(bar);return bar;
 });
 wave.setAttribute('aria-hidden','true');
 track.append(wave,seek);labels.append(clock,speed);
 const main=el('div','voice-main');main.append(track,labels);
 player.append(play,main,audio);
 function paint(){
  const time=seeking===null?(audio.currentTime||0):seeking*duration;
  const progress=duration?Math.min(1,time/duration):0;
  if(seeking===null)seek.value=String(Math.round(progress*1000));
  for(let i=0;i<bars.length;i++)bars[i].classList.toggle('played',i/bars.length<progress);
  const total=voiceTime(Math.ceil(duration));
  clock.textContent=audio.paused&&!time?total:voiceTime(time)+' / '+total;
  seek.setAttribute('aria-valuetext',voiceTime(time)+' of '+total);
 }
 async function load(){
  if(audio.hasAttribute('src'))return;
  loading??=mediaURL(media).then(url=>{
   audio.src=url;
   if(!hasWave||!duration)inspectOriginalVoice(url);
  });
  try{await loading;}finally{loading=null;}
 }
 async function inspectOriginalVoice(url){
  const Context=window.AudioContext||window.webkitAudioContext;
  if(!Context)return;
  let context;
  try{
   context=new Context();
   const bytes=await (await fetch(url)).arrayBuffer();
   const decoded=await context.decodeAudioData(bytes);
   if(!duration&&decoded.duration>0)duration=decoded.duration;
   if(!hasWave){
    const channel=decoded.getChannelData(0);
    const peaks=Array.from({length:voiceBarCount},(_,i)=>{
     const start=Math.floor(i*channel.length/voiceBarCount),end=Math.floor((i+1)*channel.length/voiceBarCount);
     let energy=0,samples=0;
     for(let j=start;j<end;j+=Math.max(1,Math.floor((end-start)/700))){energy+=channel[j]**2;samples++;}
     return samples?Math.sqrt(energy/samples):0;
    });
    const maximum=Math.max(.025,...peaks);
    bars.forEach((bar,i)=>bar.style.height=(4+25*peaks[i]/maximum)+'px');
   }
   if(seeking!==null&&duration&&audio.readyState){audio.currentTime=seeking*duration;seeking=null;}
   paint();
  }catch{/* Native playback remains available if decoding the waveform fails. */}
  finally{if(context&&context.state!=='closed')context.close().catch(()=>{});}
 }
 play.onclick=()=>act(async()=>{
  if(!audio.paused){audio.pause();return;}
  play.disabled=true;
  try{
   await load();
   if(!player.isConnected)return;
   pauseVoicePlayback();
   await audio.play();
  }finally{play.disabled=false;}
 });
 seek.oninput=()=>{seeking=Number(seek.value)/1000;paint();};
 seek.onchange=()=>act(async()=>{
  const fraction=Number(seek.value)/1000;
  await load();
  if(audio.readyState&&duration){audio.currentTime=fraction*duration;seeking=null;paint();}
 });
 audio.addEventListener('loadedmetadata',()=>{
  if(Number.isFinite(audio.duration)&&audio.duration>0)duration=audio.duration;
  if(seeking!==null&&duration){audio.currentTime=seeking*duration;seeking=null;}
  paint();
 });
 audio.addEventListener('durationchange',()=>{
  if(Number.isFinite(audio.duration)&&audio.duration>0){duration=audio.duration;paint();}
 });
 audio.addEventListener('timeupdate',paint);
 audio.addEventListener('play',()=>{
  if(playingVoice?.audio!==audio)pauseVoicePlayback();
  playingVoice={id:media.id,audio};
  play.innerHTML=icon('pause');play.setAttribute('aria-label','Pause voice message');paint();
 });
 audio.addEventListener('pause',()=>{
  if(playingVoice?.audio===audio)playingVoice=null;
  play.innerHTML=icon('play');play.setAttribute('aria-label','Play voice message');paint();
 });
 audio.addEventListener('ended',()=>{
  if(playingVoice?.audio===audio)playingVoice=null;
  audio.currentTime=0;paint();
 });
 audio.addEventListener('error',()=>{
  audio.removeAttribute('src');play.disabled=false;
  toast('Unable to play this voice message.');
 });
 paint();
 return player;
}
