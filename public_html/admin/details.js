'use strict';

const reportDialog=document.getElementById('user-report-dialog');
const reportContent=document.getElementById('user-report-content');
const reportTitle=document.getElementById('user-report-title');
let reportRequest;

async function showReport(link){
 const fragment=new URL(link.href);
 fragment.searchParams.set('fragment','1');
 reportRequest?.abort();
 const request=new AbortController();
 reportRequest=request;
 const pending=document.createElement('p');
 pending.className='empty';
 pending.setAttribute('role','status');
 pending.textContent='در حال بارگذاری…';
 reportContent.replaceChildren(pending);
 if(link.dataset.userReport)reportTitle.textContent=link.dataset.userReport;
 if(!reportDialog.open)reportDialog.showModal();
 try{
  const response=await fetch(fragment,{signal:request.signal,credentials:'same-origin',redirect:'error'});
  if(!response.ok)throw new Error(String(response.status));
  const html=await response.text();
  if(reportRequest!==request||request.signal.aborted||!reportDialog.open)return;
  reportContent.innerHTML=html;
  reportContent.scrollTop=0;
 }catch(error){
  if(request.signal.aborted||reportRequest!==request)return;
  pending.textContent=error.message==='401'?'نشست مدیریت پایان یافته است.':'بارگذاری گزارش کامل نشد.';
  const fallback=document.createElement('a');
  fallback.className='button';
  fallback.href=link.href;
  fallback.textContent='باز کردن صفحهٔ گزارش';
  reportContent.append(fallback);
 }
}

if(typeof reportDialog?.showModal==='function'){
 document.addEventListener('click',event=>{
  if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  const link=event.target.closest('a[data-user-report], #user-report-dialog a[data-admin-dialog-page]');
  if(!link)return;
  event.preventDefault();
  void showReport(link);
 });
 reportDialog.addEventListener('close',()=>{
  reportRequest?.abort();
  reportContent.replaceChildren();
 });
}
