// Dedicated digest; existing notification cursors and recipients are not changed.
const UQC = Object.freeze({
  settingsPath:'/unplannedQualityPrivate/settings',
  prefix:'UQC_', batchSize:200, maxPages:25, maxPending:300
});

function uqcRecipientSettings() {
  const document=firestoreRead(UQC.settingsPath);
  if(!document)throw new Error('品管チェック通知先の設定がありません。管理者が登録してください。');
  const data=decodeDocument(document);
  if(!Array.isArray(data.recipients)||data.recipients.length>50||!Number.isInteger(data.revision)||data.revision<1)throw new Error('品管チェック通知先の形式が不正です。');
  const emails=data.recipients.map(value=>{
    if(typeof value!=='string')throw new Error('品管チェック通知先に不正な値があります。');
    const email=value.trim().toLowerCase();
    if(email.length>254||!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@miyama-unitec\.co\.jp$/.test(email))throw new Error('品管チェック通知先は社内メールアドレスのみ指定できます。');
    return email;
  });
  if(new Set(emails).size!==emails.length)throw new Error('品管チェック通知先が重複しています。');
  return {recipients:emails.join(','),count:emails.length,revision:data.revision};
}

function uqcDay(date) { return Utilities.formatDate(date,'Asia/Tokyo','yyyy-MM-dd'); }
function uqcValidDay(day) {
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
  const date=new Date(day+'T00:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===day;
}
function uqcNextBusinessDay(day) {
  if(!uqcValidDay(day))return '';
  const date=new Date(day+'T00:00:00Z');
  do {date.setUTCDate(date.getUTCDate()+1);} while([0,6].includes(date.getUTCDay()));
  return date.toISOString().slice(0,10);
}
function uqcAfterStart(item,start) {
  if(!item||item.type!=='sudden'||!uqcValidDay(item.occurrenceDate)||!Number.isFinite(Date.parse(start)))return false;
  const day=uqcDay(new Date(start));
  if(item.occurrenceDate!==day)return item.occurrenceDate>day;
  if(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(item.occurrenceTime||'')) {
    return Date.parse(item.occurrenceDate+'T'+item.occurrenceTime+'+09:00')>=Date.parse(start);
  }
  // Only the activation day needs a timestamp fallback for records without a time.
  return Number.isFinite(Date.parse(item.createdAt))&&Date.parse(item.createdAt)>=Date.parse(start);
}
function uqcIsUnchecked(item) {
  return !!item&&item.type==='sudden'&&!item.qualityCheckedAt&&!item.qualityCheckedBy&&
    item.approvalStatus!=='approved'&&!['completed','canceled'].includes(item.switchStatus)&&
    !['completed','canceled'].includes(item.switchState)&&!item.canceledAt&&!item.deletedAt&&
    item.deleted!==true&&item.isDeleted!==true&&!item.activatedAt&&!item.effectiveAt&&
    item.isActivated!==true&&item.effectiveStatus!=='active'&&item.activationStatus!=='activated';
}
function uqcOverdue(item,day,start) {
  return uqcAfterStart(item,start)&&uqcIsUnchecked(item)&&uqcNextBusinessDay(item.occurrenceDate)<day;
}
function unplannedQualityReminderOwns(item) {
  const props=notifierProperties();
  return props.getProperty('UQC_ENABLED')==='true'&&uqcAfterStart(item,props.getProperty('UQC_START_AT'));
}
function uqcQuery(start,day,cursor) {
  const query={from:[{collectionId:'changepoints'}],where:{compositeFilter:{op:'AND',filters:[
    {fieldFilter:{field:{fieldPath:'occurrenceDate'},op:'GREATER_THAN_OR_EQUAL',value:{stringValue:uqcDay(new Date(start))}}},
    {fieldFilter:{field:{fieldPath:'occurrenceDate'},op:'LESS_THAN',value:{stringValue:day}}}
  ]}},orderBy:[{field:{fieldPath:'occurrenceDate'},direction:'ASCENDING'},{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit:UQC.batchSize};
  if(cursor)query.startAt={before:false,values:[{stringValue:cursor.day},{referenceValue:cursor.name}]};
  return query;
}
function uqcCandidates(start,day) {
  const found=[];let cursor=null,scanned=0;
  for(let page=0;page<UQC.maxPages;page++) {
    const response=firestoreRead(':runQuery',{structuredQuery:uqcQuery(start,day,cursor)});
    if(!Array.isArray(response))throw new Error('品管チェック対象の取得結果が不正です。');
    const items=response.filter(r=>r.document).map(r=>decodeDocument(r.document));
    scanned+=items.length;
    for(const item of items)if(uqcOverdue(item,day,start))found.push(item);
    if(found.length>UQC.maxPending)throw new Error('未チェック案件が300件を超えています。未送信のまま管理者確認が必要です。');
    if(items.length<UQC.batchSize)return {items:found,scanned:scanned};
    const last=items[items.length-1],next={day:last.occurrenceDate,name:last._name};
    if(!next.name||JSON.stringify(next)===JSON.stringify(cursor))throw new Error('品管チェック対象の走査位置が進みません。');
    cursor=next;
  }
  throw new Error('品管チェック対象の走査上限に達しました。部分的なメールは送信していません。');
}
function uqcCurrent(documentName) {
  const prefix='projects/'+NOTIFIER.project+'/databases/(default)/documents';
  if(!documentName.startsWith(prefix+'/changepoints/'))throw new Error('不正な変化点IDです。');
  const doc=firestoreRead(documentName.slice(prefix.length));
  return doc?decodeDocument(doc):null;
}
function uqcMessage(items,day,recipients) {
  const clean=value=>String(value||'未記録').replace(/[\r\n]+/g,' ').slice(0,140);
  const lines=['計画外変化点の品管チェック期限を過ぎています。','',
    '確認日: '+day+'（日本時間）','未チェック: '+items.length+'件',
    '期限: 発生日の翌営業日中（月～金、祝日は除外しません）',
    '下記リンクから内容を確認し、品管チェックを完了してください。',''];
  items.forEach((item,index)=>{
    lines.push((index+1)+'. '+clean(item.department)+' / ライン '+clean(item.lineName)+' / 整理No. '+clean(item.serialNo),
      '発生日: '+item.occurrenceDate+' / チェック期限: '+uqcNextBusinessDay(item.occurrenceDate),
      '変化点: '+clean(item.content),
      '品管チェック: '+NOTIFIER.appUrl+'?changepointId='+encodeURIComponent(item._name.split('/').pop()),'');
  });
  lines.push('チェック完了・中止後は通知対象から外れます。',
    '期限超過の未チェック案件がある間、平日1日1回の自動通知です。',
    '送信元: '+NOTIFIER.sender);
  return {to:recipients,name:'変化点管理・品管チェック',
    subject:'【品管チェック期限超過】計画外変化点 '+items.length+'件 / '+day,body:lines.join('\n')};
}
function enableUnplannedQualityReminders() {
  verifyNotifierOwner();
  const lock=LockService.getScriptLock();if(!lock.tryLock(10000))throw new Error('他の配信処理が実行中です。');
  try {
    const props=notifierProperties(),start=props.getProperty('UQC_START_AT')||new Date().toISOString();
    const check=firestoreRead(':runQuery',{structuredQuery:{...uqcQuery(start,uqcDay(new Date(Date.now()+86400000)),null),limit:1}});
    if(!Array.isArray(check))throw new Error('Firestore読み取り確認に失敗しました。');
    if(!props.getProperty('UQC_START_AT'))props.setProperty('UQC_START_AT',start);
    uqcRecipientSettings();
    if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='pollUnplannedQualityReminders')) {
      ScriptApp.newTrigger('pollUnplannedQualityReminders').timeBased().everyMinutes(5).create();
    }
    props.setProperty('UQC_ENABLED','true');
    showUnplannedQualityReminderStatus();
  } finally {lock.releaseLock();}
}
function disableUnplannedQualityReminders() {
  verifyNotifierOwner();notifierProperties().setProperty('UQC_ENABLED','false');
}
function showUnplannedQualityReminderStatus() {
  verifyNotifierOwner();const p=notifierProperties(),settings=uqcRecipientSettings();
  console.log(JSON.stringify({version:'20261208-v2',enabled:p.getProperty('UQC_ENABLED'),start:p.getProperty('UQC_START_AT'),
    recipients:settings.recipients,recipientRevision:settings.revision,recipientSource:UQC.settingsPath,schedule:'平日09時以降、1日1回（日本時間、5分間隔で確認）',
    deadline:'発生日の翌営業日中・月～金・祝日除外なし',existingItems:'開始前の発生分は対象外',
    triggerCount:ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='pollUnplannedQualityReminders').length,
    lastRun:p.getProperty('UQC_LAST_RUN'),error:p.getProperty('UQC_LAST_ERROR'),todayJob:p.getProperty('UQC_JOB_'+uqcDay(new Date()))}));
}
function previewUnplannedQualityReminders() {
  verifyNotifierOwner();const p=notifierProperties(),day=uqcDay(new Date()),start=p.getProperty('UQC_START_AT');
  if(!Number.isFinite(Date.parse(start)))throw new Error('開始日時が未設定です。');
  const result=uqcCandidates(start,day),settings=uqcRecipientSettings();
  console.log(JSON.stringify({dryRun:true,day:day,start:start,recipients:settings.recipients,recipientRevision:settings.revision,scanned:result.scanned,
    overdue:result.items.map(x=>({id:x._name.split('/').pop(),date:x.occurrenceDate,due:uqcNextBusinessDay(x.occurrenceDate)}))}));
}
function pollUnplannedQualityReminders() {
  verifyNotifierOwner();const props=notifierProperties(),now=new Date(),day=uqcDay(now);
  if(props.getProperty('UQC_ENABLED')!=='true'||Number(Utilities.formatDate(now,'Asia/Tokyo','u'))>5||Number(Utilities.formatDate(now,'Asia/Tokyo','HH'))<9)return;
  const key='UQC_JOB_'+day,lock=LockService.getScriptLock();if(!lock.tryLock(1000))return;
  try {
    // A sending/uncertain receipt is never automatically retried, even on later days.
    if(props.getProperty(key))return;
    const state=props.getProperties();
    if(Object.keys(state).some(k=>k.startsWith('UQC_JOB_')&&['sending','uncertain'].includes(JSON.parse(state[k]).state)))throw new Error('送信結果が不明の品管通知があります。送信済みメールを確認してください。');
    const start=props.getProperty('UQC_START_AT');
    if(!Number.isFinite(Date.parse(start)))throw new Error('開始日時が未設定です。');
    if(!uqcRecipientSettings().count){props.deleteProperty('UQC_LAST_ERROR');console.log('品管チェック通知先が0件のため配信停止中です。');return;}
    const result=uqcCandidates(start,day),current=[];
    for(const candidate of result.items) {
      const item=uqcCurrent(candidate._name);
      if(uqcOverdue(item,day,start))current.push(item);
    }
    // Use the latest protected settings immediately before delivery, not a cached list.
    const settings=uqcRecipientSettings();
    if(!settings.count){props.deleteProperty('UQC_LAST_ERROR');console.log('通知先が削除されたため送信しません。');return;}
    const job={state:current.length?'sending':'empty',day:day,count:current.length,scanned:result.scanned,at:now.toISOString(),recipients:settings.recipients,recipientRevision:settings.revision};
    if(current.length) {
      if(MailApp.getRemainingDailyQuota()<settings.count)throw new Error('全配信先分のメール送信枠が不足しています。次回確認します。');
      const message=uqcMessage(current,day,settings.recipients);
      props.setProperty(key,JSON.stringify(job));
      try {MailApp.sendEmail(message);job.state='sent';props.setProperty(key,JSON.stringify(job));}
      catch(error){job.state='uncertain';job.error=String(error.message||error).slice(0,250);props.setProperty(key,JSON.stringify(job));throw error;}
    }else props.setProperty(key,JSON.stringify(job));
    props.setProperty('UQC_LAST_RUN',new Date().toISOString());props.deleteProperty('UQC_LAST_ERROR');
    const cutoff=uqcDay(new Date(now.getTime()-90*86400000));
    Object.keys(state).filter(k=>k.startsWith('UQC_JOB_')&&k.slice(8)<cutoff).forEach(k=>{if(['sent','empty'].includes(JSON.parse(state[k]).state))props.deleteProperty(k);});
    console.log(JSON.stringify({day:day,checked:result.scanned,overdue:current.length,state:job.state}));
  }catch(error){props.setProperty('UQC_LAST_ERROR',String(error.message||error).slice(0,500));throw error;}
  finally {lock.releaseLock();}
}
