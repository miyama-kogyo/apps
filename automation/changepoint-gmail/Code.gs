// Install with the dedicated Gmail owner. See README.md before starting triggers.
const NOTIFIER = Object.freeze({
  sender: 'miyama.firebase@gmail.com',
  project: 'abnreport-fd733',
  appUrl: 'https://miyama-kogyo.github.io/apps/changepoint.html',
  autoAllowedDomain: 'miyama-unitec.co.jp',
  batchSize: 40,
  maxJobs: 200,
  maxSendsPerRun: 10,
  passwordResetBatchSize: 20,
  passwordResetMaxJobs: 100,
  passwordResetMaxSendsPerRun: 3,
  passwordResetCooldownMinutes: 15,
  passwordResetMaxPerDay: 3,
  passwordResetMaxAgeMinutes: 30
});

function notifierProperties() { return PropertiesService.getScriptProperties(); }

function verifyNotifierOwner() {
  if (Session.getEffectiveUser().getEmail().toLowerCase() !== NOTIFIER.sender) {
    throw new Error('送信元アカウント ' + NOTIFIER.sender + ' で実行してください。');
  }
}

function firestoreRead(path, body) {
  const options = {
    method: body ? 'post' : 'get',
    headers: {Authorization: 'Bearer ' + ScriptApp.getOAuthToken()},
    muteHttpExceptions: true
  };
  if (body) { options.contentType = 'application/json'; options.payload = JSON.stringify(body); }
  const base = 'https://firestore.googleapis.com/v1/projects/' + NOTIFIER.project + '/databases/(default)/documents';
  const response = UrlFetchApp.fetch(base + path, options);
  const code = response.getResponseCode();
  if (code === 404) return null;
  if (code < 200 || code >= 300) throw new Error('Firestore読み取りエラー HTTP ' + code);
  return JSON.parse(response.getContentText());
}

function firestoreValue(value) {
  if ('mapValue' in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key,entry])=>[key,firestoreValue(entry)]));
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(firestoreValue);
  if ('stringValue' in value) return value.stringValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('nullValue' in value) return null;
  return undefined;
}

function decodeDocument(doc) {
  const item = {_name: doc.name};
  Object.keys(doc.fields || {}).forEach(key => { item[key] = firestoreValue(doc.fields[key]); });
  return item;
}

function firestoreDelete(documentName) {
  const prefix = 'projects/' + NOTIFIER.project + '/databases/(default)/documents';
  if (!documentName.startsWith(prefix + '/passwordResetRequests/')) throw new Error('不正な削除対象です。');
  const response = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/' + documentName, {
    method:'delete', headers:{Authorization:'Bearer ' + ScriptApp.getOAuthToken()}, muteHttpExceptions:true
  });
  const code = response.getResponseCode();
  if (code !== 404 && (code < 200 || code >= 300)) throw new Error('Firestore削除エラー HTTP ' + code);
}

function passwordResetDigest(value) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8);
  return digest.map(n => ('0' + ((n + 256) % 256).toString(16)).slice(-2)).join('');
}

function validPasswordResetEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  return email.length <= 254 && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@miyama-unitec\.co\.jp$/.test(email) ? email : '';
}

function enablePasswordResetNotifications() {
  verifyNotifierOwner();
  const props = notifierProperties();
  if (props.getProperty('ENABLED') !== 'true') throw new Error('既存の5分間隔通知を先に開始してください。');
  if (!props.getProperty('PASSWORD_RESET_START_AT')) props.setProperty('PASSWORD_RESET_START_AT', new Date().toISOString());
  props.setProperty('PASSWORD_RESET_ENABLED', 'true');
  console.log('パスワード再設定メールを有効にしました。既存の5分間隔トリガーを使用します。');
}

function disablePasswordResetNotifications() {
  verifyNotifierOwner();
  notifierProperties().setProperty('PASSWORD_RESET_ENABLED', 'false');
}

function passwordResetJobKey(documentName) {
  return 'reset_job_' + passwordResetDigest(documentName);
}

function collectPasswordResetRequests() {
  const props = notifierProperties();
  if (props.getProperty('PASSWORD_RESET_ENABLED') !== 'true') return;
  const start = props.getProperty('PASSWORD_RESET_START_AT');
  if (!start) throw new Error('パスワード再設定の開始日時が未設定です。');
  const state = props.getProperties();
  let count = Object.keys(state).filter(k => k.startsWith('reset_job_')).length;
  if (count >= NOTIFIER.passwordResetMaxJobs) return;
  const query = {
    from:[{collectionId:'passwordResetRequests'}],
    where:{fieldFilter:{field:{fieldPath:'requestedAt'},op:'GREATER_THAN_OR_EQUAL',value:{timestampValue:start}}},
    orderBy:[{field:{fieldPath:'requestedAt'},direction:'ASCENDING'},{field:{fieldPath:'__name__'},direction:'ASCENDING'}],
    limit:NOTIFIER.passwordResetBatchSize
  };
  const cursor = JSON.parse(props.getProperty('PASSWORD_RESET_CURSOR') || 'null');
  if (cursor) query.startAt = {before:false,values:[{timestampValue:cursor.at},{referenceValue:cursor.name}]};
  const rows = firestoreRead(':runQuery',{structuredQuery:query});
  for (const row of rows) {
    if (!row.document) continue;
    const item = decodeDocument(row.document);
    const key = passwordResetJobKey(item._name);
    if (!props.getProperty(key) && count < NOTIFIER.passwordResetMaxJobs) {
      props.setProperty(key,JSON.stringify({document:item._name,email:String(item.email || '').toLowerCase(),requestedAt:item.requestedAt,
        source:item.source,state:'pending',createdAt:new Date().toISOString()}));
      count++;
    }
    props.setProperty('PASSWORD_RESET_CURSOR',JSON.stringify({at:item.requestedAt,name:item._name}));
  }
}

function passwordResetRate(email) {
  const props = notifierProperties(), key = 'reset_rate_' + passwordResetDigest(email);
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const timestamps = JSON.parse(props.getProperty(key) || '[]').filter(value => Date.parse(value) >= cutoff);
  return {key:key,timestamps:timestamps};
}

function passwordResetRateReason(email) {
  const rate = passwordResetRate(email), now = Date.now();
  if (rate.timestamps.length >= NOTIFIER.passwordResetMaxPerDay) return '同一アドレスへの1日あたりの上限に達しました。';
  if (rate.timestamps.length && Date.parse(rate.timestamps[rate.timestamps.length - 1]) > now - NOTIFIER.passwordResetCooldownMinutes * 60000) {
    return '同一アドレスから短時間に複数回依頼されました。';
  }
  return '';
}

function recordPasswordResetSend(email) {
  const props = notifierProperties(), rate = passwordResetRate(email);
  rate.timestamps.push(new Date().toISOString());
  props.setProperty(rate.key,JSON.stringify(rate.timestamps));
}

function createPasswordResetLink(email) {
  const response = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode',{
    method:'post', headers:{Authorization:'Bearer ' + ScriptApp.getOAuthToken(),'x-goog-user-project':NOTIFIER.project}, contentType:'application/json',
    payload:JSON.stringify({requestType:'PASSWORD_RESET',email:email,targetProjectId:NOTIFIER.project,returnOobLink:true}),
    muteHttpExceptions:true
  });
  const code = response.getResponseCode(), data = JSON.parse(response.getContentText() || '{}');
  if (code < 200 || code >= 300 || !data.oobLink) {
    const detail = String(data.error && (data.error.status || data.error.message) || '').slice(0,200);
    const error = new Error('Firebase再設定リンク生成エラー HTTP ' + code + (detail ? ' / ' + detail : ''));
    error.identityCode = data.error && data.error.message || '';
    throw error;
  }
  return data.oobLink;
}

function passwordResetMessage(email, link) {
  return {to:email,name:'異常履歴入力ツール',subject:'【異常履歴入力ツール】パスワード再設定',
    body:['異常履歴入力ツールのパスワード再設定依頼を受け付けました。','','次のリンクを開いて、新しいパスワードを設定してください。',link,'',
      'このメールに心当たりがない場合は、そのまま削除してください。','このメールは ' + NOTIFIER.sender + ' から自動送信しています。'].join('\n')};
}

function finishPasswordResetJob(props, key, job, state, note) {
  job.state = state; job.finishedAt = new Date().toISOString();
  if (note) job.note = note;
  delete job.error; delete job.nextAttempt;
  props.setProperty(key,JSON.stringify(job));
  try { firestoreDelete(job.document); } catch (error) { console.error(key + ': 処理済み依頼の削除に失敗しました。'); }
}

function processPasswordResetJobs() {
  const props = notifierProperties(), state = props.getProperties();
  let remaining = MailApp.getRemainingDailyQuota(), sent = 0;
  const jobs = Object.keys(state).filter(k => k.startsWith('reset_job_')).map(key => ({key:key,job:JSON.parse(state[key])}))
    .sort((a,b) => a.job.createdAt.localeCompare(b.job.createdAt));
  for (const entry of jobs) {
    const key = entry.key, job = entry.job;
    if (job.state !== 'pending') continue;
    const email = validPasswordResetEmail(job.email);
    const age = Date.now() - Date.parse(job.requestedAt || '');
    const invalid = !email || job.source !== 'abnreport' || !Number.isFinite(age) || age < -60000 || age > NOTIFIER.passwordResetMaxAgeMinutes * 60000;
    const rateReason = email ? passwordResetRateReason(email) : '';
    if (invalid || rateReason) {
      finishPasswordResetJob(props,key,job,'skipped',invalid ? '不正または期限切れの依頼です。' : rateReason);
      continue;
    }
    if (job.nextAttempt && Date.parse(job.nextAttempt) > Date.now()) continue;
    if (remaining < 1 || sent >= NOTIFIER.passwordResetMaxSendsPerRun) break;
    try {
      const link = createPasswordResetLink(email);
      job.state = 'sending'; job.attemptedAt = new Date().toISOString();
      props.setProperty(key,JSON.stringify(job));
      MailApp.sendEmail(passwordResetMessage(email,link));
      recordPasswordResetSend(email);
      finishPasswordResetJob(props,key,job,'sent');
      remaining--; sent++;
    } catch (error) {
      if (['EMAIL_NOT_FOUND','INVALID_EMAIL','USER_DISABLED'].includes(error.identityCode)) {
        finishPasswordResetJob(props,key,job,'skipped','再設定対象外のアカウントです。');
      } else if (job.state === 'sending') {
        job.state = 'uncertain'; job.error = '送信結果不明。Gmailの送信済みを確認するまで自動再送しません。';
        props.setProperty(key,JSON.stringify(job));
      } else {
        job.error = String(error.message || error).slice(0,300);
        job.nextAttempt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
        props.setProperty(key,JSON.stringify(job));
      }
      console.error(key + ': ' + (job.error || '再設定対象外のため送信しませんでした。'));
    }
  }
}

function prunePasswordResetJobs() {
  const props = notifierProperties(), state = props.getProperties(), cutoff = Date.now() - 24 * 60 * 60 * 1000;
  Object.keys(state).filter(k => k.startsWith('reset_job_')).forEach(key => {
    const job = JSON.parse(state[key]);
    if (['sent','skipped'].includes(job.state) && Date.parse(job.finishedAt) < cutoff) props.deleteProperty(key);
  });
  Object.keys(state).filter(k => k.startsWith('reset_rate_')).forEach(key => {
    const kept = JSON.parse(state[key]).filter(value => Date.parse(value) >= cutoff);
    if (kept.length) props.setProperty(key,JSON.stringify(kept)); else props.deleteProperty(key);
  });
}

function readDepartments() {
  let token = '', result = [];
  do {
    const page = firestoreRead('/masters/department/items?pageSize=100' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    result = result.concat((page.documents || []).map(decodeDocument));
    token = page.nextPageToken || '';
  } while (token);
  return result;
}

function allowedRecipients() {
  return (notifierProperties().getProperty('ALLOWED_RECIPIENTS') || '')
    .split(/[,;\s、，；]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
}

function readDistributionGroups() {
  let token = '', result = [];
  do {
    const page = firestoreRead('/masters/changeDistribution/items?pageSize=100' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    result = result.concat((page.documents || []).map(decodeDocument));
    token = page.nextPageToken || '';
  } while (token);
  return result;
}

function automaticMasterRecipientsEnabled() {
  return notifierProperties().getProperty('AUTO_ALLOW_MASTER_RECIPIENTS') === 'true';
}

// Call only for validated addresses resolved from the current department master.
function areDepartmentRecipientsAllowed(emails) {
  const allowed = allowedRecipients();
  const automatic = automaticMasterRecipientsEnabled();
  return emails.every(email => allowed.includes(email) ||
    (automatic && email.split('@').length === 2 && email.split('@')[1] === NOTIFIER.autoAllowedDomain));
}

function enableAutomaticMasterRecipients() {
  verifyNotifierOwner();
  readDepartments();
  notifierProperties().setProperty('AUTO_ALLOW_MASTER_RECIPIENTS', 'true');
  console.log('部署マスターの社内アドレスを自動許可しました: @' + NOTIFIER.autoAllowedDomain);
}

function parseDepartmentEmails(value){
  const text = String(value || '').trim();
  if (!text) return [];
  const emails = [...new Set(text.split(/[,;\s、，；]+/).filter(Boolean).map(x => x.toLowerCase()))];
  if (!emails.length || emails.some(x => x.length > 254 || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(x))){
    throw new Error('メールアドレスに誤りがあります。複数の宛先はカンマで区切ってください。');
  }
  if (emails.length > 50 || emails.join(',').length > 6000) throw new Error('宛先は50件以内、合計6000文字以内で入力してください。');
  return emails;
}

function previewNotifierConfiguration() {
  verifyNotifierOwner();
  const departments = readDepartments().map(d => ({department:d.name,name:d.approverName || '',approvalEmail:d.approverEmail || '',notificationEmail:d.notificationEmail || '',distributionEmail:d.distributionEmail || ''}));
  console.log(JSON.stringify({sender:NOTIFIER.sender,automaticMasterRecipients:automaticMasterRecipientsEnabled(),autoAllowedDomain:NOTIFIER.autoAllowedDomain,allowedRecipients:allowedRecipients(),departments:departments}, null, 2));
  return departments;
}

function startApprovalNotifications() {
  verifyNotifierOwner();
  if (!allowedRecipients().length && !automaticMasterRecipientsEnabled()) throw new Error('ALLOWED_RECIPIENTSに確認済みの承認先を設定してください。');
  readDepartments();
  const props = notifierProperties();
  // The first start never mails old records. Resume keeps the cursor and queued jobs.
  if (!props.getProperty('START_AT')) props.setProperty('START_AT', new Date().toISOString());
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'pollApprovalNotifications').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('pollApprovalNotifications').timeBased().everyMinutes(5).create();
  props.setProperty('ENABLED', 'true');
}

function stopApprovalNotifications() {
  verifyNotifierOwner();
  notifierProperties().setProperty('ENABLED', 'false');
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'pollApprovalNotifications').forEach(t => ScriptApp.deleteTrigger(t));
}

function notificationStage(item) {
  if (item.type === 'sudden' && item.workflowKind !== 'unplanned_response_v2') return '';
  if (!(item.type === 'planned' || item.workflowManaged === true)) return '';
  if (['completed','canceled'].includes(item.switchStatus) || ['completed','canceled'].includes(item.switchState) ||
      item.activatedAt || item.effectiveAt || item.isActivated || item.effectiveStatus === 'active' || item.activationStatus === 'activated') return '';
  return ['draft','receiver_confirmed'].includes(item.approvalStatus) ? item.approvalStatus : '';
}

function notificationKey(item, kind, timestampField) {
  const source = !kind || kind === 'approval_request'
    ? item._name + '|' + item.approvalRequestedAt + '|' + item.approvalStatus
    : item._name + '|' + item[timestampField] + '|' + kind;
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, source, Utilities.Charset.UTF_8);
  return 'job_' + digest.map(n => ('0' + ((n + 256) % 256).toString(16)).slice(-2)).join('');
}

function notificationStreams() {
  return [
    {kind:'approval_request',field:'approvalRequestedAt',cursor:'CURSOR'},
    {kind:'production_date',field:'productionDateUpdatedAt',cursor:'CURSOR_PRODUCTION_DATE'},
    {kind:'receiver_approved',field:'receiverApprovedAt',cursor:'CURSOR_APPROVED'},
    {kind:'unplanned_approved',field:'senderApprovedAt',cursor:'CURSOR_UNPLANNED_APPROVED'},
    {kind:'response_approved',field:'responseApprovedAt',cursor:'CURSOR_RESPONSE_APPROVED'},
    {kind:'distribution',field:'distributionRequestedAt',cursor:'CURSOR_DISTRIBUTION'},
    {kind:'quality_result',field:'qualityEvaluationUpdatedAt',cursor:'CURSOR_QUALITY_RESULT'},
    {kind:'content_changed',field:'contentChangedAt',cursor:'CURSOR_CONTENT_CHANGED'},
    {kind:'delivery_switch',field:'deliverySwitchRecordedAt',cursor:'CURSOR_DELIVERY_SWITCH'},
    {kind:'additional_instructions',field:'additionalInstructionsRequestedAt',cursor:'CURSOR_ADDITIONAL_INSTRUCTIONS'},
    {kind:'route_response',field:'workflowRequestAt',cursor:'CURSOR_ROUTE_RESPONSE'}
  ];
}

function reminderCalendar(now) {
  return {day:Utilities.formatDate(now,'Asia/Tokyo','yyyy-MM-dd'),
    hour:Number(Utilities.formatDate(now,'Asia/Tokyo','HH')),
    weekday:Number(Utilities.formatDate(now,'Asia/Tokyo','u'))};
}

function activeReminderDay() {
  const props = notifierProperties(), calendar = reminderCalendar(new Date());
  if (props.getProperty('REMINDERS_ENABLED') !== 'true' || !props.getProperty('REMINDERS_START_DAY') ||
      calendar.day < props.getProperty('REMINDERS_START_DAY') || calendar.hour < 9 ||
      (props.getProperty('REMINDER_WEEKDAYS_ONLY') === 'true' && calendar.weekday > 5)) return '';
  return calendar.day;
}

function enableDailyOverdueReminders() {
  verifyNotifierOwner();
  const props = notifierProperties();
  if (props.getProperty('ENABLED') !== 'true') throw new Error('既存の自動配信を先に開始してください。');
  if (!allowedRecipients().length) throw new Error('送信許可リストが未設定です。');
  if (!props.getProperty('REMINDERS_START_DAY')) props.setProperty('REMINDERS_START_DAY',reminderCalendar(new Date(Date.now()+86400000)).day);
  if (!props.getProperty('REMINDER_WEEKDAYS_ONLY')) props.setProperty('REMINDER_WEEKDAYS_ONLY','true');
  props.setProperty('REMINDERS_ENABLED','true');
}

function disableDailyOverdueReminders() {
  verifyNotifierOwner();
  notifierProperties().setProperty('REMINDERS_ENABLED','false');
}

function overdueReminderStage(item, day) {
  if (typeof unplannedQualityReminderOwns === 'function' && unplannedQualityReminderOwns(item)) return '';
  if (!item || !(item.type === 'planned' || item.workflowManaged === true)) return '';
  if (item.type === 'sudden' && item.workflowKind !== 'unplanned_response_v2') return '';
  if (['completed','canceled'].includes(item.switchStatus) || ['completed','canceled'].includes(item.switchState) ||
      item.activatedAt || item.effectiveAt || item.isActivated || item.effectiveStatus === 'active' || item.activationStatus === 'activated') return '';
  const date = item.occurrenceDate;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date >= day) return '';
  const parsed = new Date(date+'T00:00:00Z');
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10) !== date) return '';
  return ['draft','sender_approved','receiver_confirmed'].includes(item.approvalStatus) || (item.workflowKind === 'unplanned_response_v2' && item.approvalStatus === 'post_check') ? item.approvalStatus : '';
}

function overdueReminderQuery(cursor) {
  const query = {
    from:[{collectionId:'changepoints'}],
    where:{fieldFilter:{field:{fieldPath:'approvalStatus'},op:'IN',value:{arrayValue:{values:['draft','sender_approved','receiver_confirmed','post_check'].map(x=>({stringValue:x}))}}}},
    orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit:NOTIFIER.batchSize
  };
  if (cursor) query.startAt = {before:false,values:[{referenceValue:cursor}]};
  return query;
}

function previewOverdueReminders() {
  verifyNotifierOwner();
  const day = reminderCalendar(new Date()).day;
  const rows = firestoreRead(':runQuery',{structuredQuery:overdueReminderQuery('')});
  const items = rows.filter(r=>r.document).map(r=>decodeDocument(r.document));
  console.log(JSON.stringify({day:day,scanned:items.length,overdue:items.filter(item=>overdueReminderStage(item,day)).map(item=>({id:item._name.split('/').pop(),stage:item.approvalStatus,date:item.occurrenceDate})),more:items.length===NOTIFIER.batchSize}));
}

function collectOverdueReminders() {
  const day = activeReminderDay();
  if (!day) return;
  const props = notifierProperties(), state = props.getProperties();
  const jobs = Object.keys(state).filter(k=>k.startsWith('job_')).map(k=>JSON.parse(state[k]));
  let count = jobs.length;
  if (count >= NOTIFIER.maxJobs) return;
  let scan = JSON.parse(props.getProperty('REMINDER_SCAN') || 'null');
  if (!scan || scan.day !== day) scan = {day:day,name:'',done:false};
  if (scan.done) return;
  const rows = firestoreRead(':runQuery',{structuredQuery:overdueReminderQuery(scan.name)}).filter(r=>r.document);
  for (const row of rows) {
    const item = decodeDocument(row.document);
    const uncertain = jobs.some(job=>job.kind==='overdue_reminder' && job.document===item._name && ['sending','uncertain'].includes(job.state));
    if (overdueReminderStage(item,day) && !uncertain) {
      const key = notificationKey({...item,reminderDay:day},'overdue_reminder','reminderDay');
      if (!props.getProperty(key)) {
        if (count >= NOTIFIER.maxJobs) return;
        props.setProperty(key,JSON.stringify({document:item._name,kind:'overdue_reminder',reminderDay:day,stage:item.approvalStatus,state:'pending',createdAt:new Date().toISOString()}));
        count++;
      }
    }
    scan.name = item._name;
    props.setProperty('REMINDER_SCAN',JSON.stringify(scan));
  }
  scan.done = rows.length < NOTIFIER.batchSize;
  props.setProperty('REMINDER_SCAN',JSON.stringify(scan));
}

function isResultNotificationCurrent(item, kind) {
  if (kind === 'additional_instructions') return additionalInstructionsCurrent(item);
  if (kind === 'delivery_switch') return deliverySwitchCurrent(item);
  if (kind === 'content_changed') return Boolean(item && item.contentChangedAt && item.contentChangedBy && item.contentChangeSummary);
  if (!item || !(item.type === 'planned' || item.workflowManaged === true)) return false;
  if (item.switchStatus === 'canceled' || item.switchState === 'canceled') return false;
  if (kind === 'route_response') return routeResponseCurrent(item);
  if (kind === 'distribution') return Boolean(item.distributionRequestedAt);
  if (kind === 'quality_result') return item.qualityEvaluationRequired === true && Boolean(item.qualityEvaluationUpdatedAt) &&
    ['pass','conditional','fail'].includes(item.qualityEvaluationVerdict) && Boolean(item.qualityEvaluationBy) &&
    (item.qualityEvaluationVerdict !== 'conditional' || Boolean(item.qualityEvaluationCondition));
  if (kind === 'production_date') return Boolean(item.occurrenceDate && item.productionDateUpdatedAt);
  if (kind === 'receiver_approved') return item.approvalStatus === 'approved';
  if (kind === 'unplanned_approved') return item.workflowKind === 'unplanned_postcheck_v1' && item.approvalStatus === 'approved' && Boolean(item.senderApprovedAt);
  if (kind === 'response_approved') return item.workflowKind === 'unplanned_response_v2' && item.approvalStatus === 'approved' && Boolean(item.responseApprovedAt);
  return false;
}

function collectApprovalRequests() {
  notificationStreams().forEach(collectNotificationStream);
}

function collectNotificationStream(stream) {
  const props = notifierProperties();
  const start = props.getProperty('START_AT');
  if (!start) throw new Error('開始日時が未設定です。');
  const state = props.getProperties();
  let count = Object.keys(state).filter(k => k.startsWith('job_')).length;
  if (count >= NOTIFIER.maxJobs) {
    console.warn('通知記録が上限のため新規取得を保留します。既存の保留通知を処理します。');
    return;
  }
  const query = {
    from: [{collectionId:'changepoints'}],
    where: {fieldFilter:{field:{fieldPath:stream.field},op:'GREATER_THAN_OR_EQUAL',value:{timestampValue:start}}},
    orderBy: [{field:{fieldPath:stream.field},direction:'ASCENDING'},{field:{fieldPath:'__name__'},direction:'ASCENDING'}],
    limit: NOTIFIER.batchSize
  };
  const cursor = JSON.parse(props.getProperty(stream.cursor) || 'null');
  if (cursor) query.startAt = {before:false,values:[{timestampValue:cursor.at},{referenceValue:cursor.name}]};
  const rows = firestoreRead(':runQuery', {structuredQuery:query});
  for (const row of rows) {
    if (!row.document) continue;
    const item = decodeDocument(row.document);
    if (stream.kind === 'approval_request' ? notificationStage(item) : isResultNotificationCurrent(item,stream.kind)) {
      const key = notificationKey(item,stream.kind,stream.field);
      if (!props.getProperty(key)) {
        if (count >= NOTIFIER.maxJobs) break;
        props.setProperty(key, JSON.stringify({document:item._name,requestedAt:item[stream.field],stage:item.approvalStatus,kind:stream.kind,timestampField:stream.field,state:'pending',createdAt:new Date().toISOString()}));
        count++;
      }
    }
    // Enqueue first, then advance. A crash cannot silently lose an unqueued request.
    props.setProperty(stream.cursor, JSON.stringify({at:item[stream.field],name:item._name}));
  }
}

function resolveRecipient(item, departments, kind) {
  if (kind === 'additional_instructions') return resolveAdditionalInstructionsRecipient(item,departments);
  if (kind === 'delivery_switch') return resolveDeliverySwitchRecipient(item,departments,item.deliveryNotificationTargets?.includes('工程変更')?readDistributionGroups():[]);
  if (kind === 'content_changed') return resolveContentChangeRecipient(item,departments);
  if (isDepartmentRoute(item) && ['approval_request','route_response','overdue_reminder'].includes(kind)) return resolveRouteRecipient(item,departments,kind);
  if (kind === 'distribution' || kind === 'quality_result') return resolveDistributionRecipient(item,departments,item.qualityEvaluationRequired === true || item.distributionGroups && item.distributionGroups.length ? readDistributionGroups() : [],kind!=='distribution');
  if (kind === 'overdue_reminder') {
    if (item.type === 'sudden') return resolveRecipient(item,departments,'approval_request');
    if (item.approvalStatus !== 'sender_approved' && item.approvalStatus !== 'post_check') return resolveRecipient(item,departments,'approval_request');
    const targetDepartment = item.workflowKind === 'unplanned_response_v2' ? item.responseDepartment || item.department : item.department;
    const matches = departments.filter(d=>d.name===targetDepartment);
    if (matches.length !== 1) throw new Error('対応者の部署が未登録、または重複しています。');
    const emails = parseDepartmentEmails(matches[0].distributionEmail);
    if (!emails.length) throw new Error('対応者の部署の展開先アドレスが未設定です: '+targetDepartment);
    if (!areDepartmentRecipientsAllowed(emails)) throw new Error('許可されていない対応者宛先が含まれています。');
    return {email:emails.join(','),emails:emails,name:targetDepartment+' 対応者',department:targetDepartment};
  }
  const resultNotification = kind && kind !== 'approval_request';
  const department = !resultNotification && item.type === 'sudden' ? '品質' : resultNotification || item.approvalStatus === 'draft' ? item.planneddepartment : item.department;
  const matches = departments.filter(d => d.name === department);
  if (matches.length !== 1) throw new Error('承認先の部署が未登録、または重複しています: ' + (department || '未設定'));
  const master = matches[0];
  const separate = resultNotification;
  const emails = parseDepartmentEmails(separate ? master.notificationEmail : master.approverEmail);
  const name = separate ? department : master.approverName;
  if (!emails.length || !name) throw new Error('部署の通知先が未設定です: ' + department);
  if (!areDepartmentRecipientsAllowed(emails)) throw new Error('許可されていない宛先が含まれています: ' + department);
  return {email:emails.join(','),emails:emails,name:name,department:department};
}

function resolveDistributionRecipient(item, departments, groups = [], includeAdditional = true) {
  if (!Array.isArray(item.distributionDepartments) || item.distributionDepartments.some(name => typeof name !== 'string' || !name.trim()) ||
      !item.planneddepartment || !item.department) throw new Error('展開先部署が不正です。');
  const names = [...new Set([item.planneddepartment,...routeDepartmentNames(item),...(includeAdditional?additionalInstructionEntries(item).map(x=>x.department):[])].concat(item.distributionDepartments))];
  const addresses = [];
  names.forEach(name => {
    const matches = departments.filter(d => d.name === name);
    if (matches.length !== 1) throw new Error('展開先部署が未登録、または重複しています: ' + name);
    const emails = parseDepartmentEmails(matches[0].distributionEmail);
    if (!emails.length) throw new Error('展開先メールアドレスが未設定です: ' + name);
    addresses.push(...emails);
  });
  const selected = item.distributionGroups === undefined ? [] : item.distributionGroups;
  if (!Array.isArray(selected) || selected.some(name => !['工程変更','初期管理','品技G','検査G'].includes(name))) throw new Error('展開先区分が不正です。');
  [...new Set(selected.concat(item.qualityEvaluationRequired === true ? ['品技G'] : []))].forEach(name => {
    const matches = groups.filter(group => group._name.split('/').pop() === name && group.name === name);
    if (matches.length !== 1) throw new Error('展開先マスターが未登録、または重複しています: ' + name);
    const emails = parseDepartmentEmails(matches[0].distributionEmail);
    if (!emails.length) throw new Error('展開先メールアドレスが未設定です: ' + name);
    addresses.push(...emails);
    names.push(name);
  });
  const emails = parseDepartmentEmails(addresses.join(','));
  if (!areDepartmentRecipientsAllowed(emails)) throw new Error('許可されていない展開先アドレスが含まれています。');
  return {email:emails.join(','),emails:emails,name:names.join('・'),department:names.join('・')};
}

function productionDateMessageLines(item) {
  if (item.occurrenceDate || item.approvalStatus === 'approved' ||
      ['completed','canceled'].includes(item.switchStatus) || ['completed','canceled'].includes(item.switchState) ||
      item.activatedAt || item.effectiveAt || item.isActivated || item.effectiveStatus === 'active' || item.activationStatus === 'activated') return [];
  return ['', '生産予定日が未定です。発生部署（' + (item.department || '-') + '）の現場管理者は、次回生産予定日を入力してください。',
    '生産予定日入力リンク:', NOTIFIER.appUrl + '?productionDateId=' + encodeURIComponent(item._name.split('/').pop())];
}

function additionalInstructionEntries(item) {
  const entries=item.additionalDepartmentInstructions;
  if(entries===undefined)return [];
  if(!Array.isArray(entries)||entries.some(x=>!x||typeof x.department!=='string'||!x.department.trim()||!Array.isArray(x.instructions)||x.instructions.length>30||x.instructions.some(line=>typeof line!=='string')))throw Error('追加部署への指示の形式が不正です。');
  return entries;
}

function additionalInstructionMessageLines(item) {
  const entries=additionalInstructionEntries(item);
  if(!entries.length)return [];
  return ['', '追加部署への指示（メール展開のみ・対応／承認スタンプ不要）',
    ...entries.flatMap(entry=>['', '【'+entry.department+'】',...(entry.instructions.length?entry.instructions.map(line=>'・'+line):['追加指示なし。上記の変化点情報をご確認ください。'])])];
}

function additionalInstructionsCurrent(item) {
  return Boolean(item && item.type==='planned' && !isDepartmentRoute(item) && item.additionalInstructionsRequestedAt && item.receiverConfirmedAt && item.receiverConfirmedBy &&
    ['receiver_confirmed','approved'].includes(item.approvalStatus) && item.switchStatus!=='canceled' && item.switchState!=='canceled' && !item.canceledAt && additionalInstructionEntries(item).length);
}

function resolveAdditionalInstructionsRecipient(item, departments) {
  const names=[...new Set(additionalInstructionEntries(item).map(x=>x.department))],addresses=[];
  if(!names.length)throw Error('追加部署が設定されていません。');
  names.forEach(name=>{
    const matches=departments.filter(x=>x.name===name);
    if(matches.length!==1)throw Error('追加部署が未登録、または重複しています: '+name);
    const emails=parseDepartmentEmails(matches[0].distributionEmail);
    if(!emails.length)throw Error('追加部署の展開先メールアドレスが未設定です: '+name);
    addresses.push(...emails);
  });
  const emails=parseDepartmentEmails(addresses.join(','));
  if(!areDepartmentRecipientsAllowed(emails))throw Error('許可されていない追加部署の宛先が含まれています。');
  return {email:emails.join(','),emails,name:names.join('・'),department:names.join('・')};
}

function additionalInstructionsMessage(item, recipient) {
  return {to:recipient.email,name:'変化点管理',
    subject:('【変化点 次工程への連絡】'+(item.department || '-')+'の対応完了 / '+(item.lineName || '-')+' / 整理No '+(item.serialNo || '-')).replace(/[\r\n]/g,' ').slice(0,180),
    body:[recipient.name+' 各位','', '前工程（'+(item.department || '-')+'）の対応者チェック・対応スタンプが完了しました。下記の指示を確認し、対応をお願いします。',
      '',
      '発信部署: '+(item.planneddepartment || '-'),'対応した部署: '+(item.department || '-'),'対応者: '+item.receiverConfirmedBy,
      'ライン: '+(item.lineName || '-'),'工程: '+(item.processName || '-'),'整理No: '+(item.serialNo || '-'),
      '実際の切替日時: '+(item.actualSwitchDate || '-')+' '+(item.actualSwitchTime || '')+'（日本時間）',
      '','変化点内容:',String(item.content || '').slice(0,4000),...additionalInstructionMessageLines(item),
      '','変化点情報リンク:',NOTIFIER.appUrl+'?changepointId='+encodeURIComponent(item._name.split('/').pop())+'&view=detail',
      '','変化点管理アプリからの自動通知です。'].join('\n')};
}

function distributionMessage(item, recipient) {
  return {
    to:recipient.email,name:'変化点管理',
    subject:('【変化点展開】' + (item.lineName || '-') + ' / 整理No ' + (item.serialNo || '-')).replace(/[\r\n]/g,' ').slice(0,180),
    body:[recipient.name + ' 各位','','変化点が登録されました。','',
      '実施予定日: ' + (item.occurrenceDate || '未確定'),'ライン: ' + (item.lineName || '-'),
      '工程: ' + (item.processName || '-'),'整理No: ' + (item.serialNo || '-'),'分類: ' + (item.category || '-'),
      '発信部署: ' + (item.planneddepartment || '-'),'発生部署: ' + (item.department || '-'),
      '作成者: ' + (item.createdBy || '-'),'','変化点内容:',String(item.content || '').slice(0,4000),'',
      '変化点情報リンク:',NOTIFIER.appUrl + '?changepointId=' + encodeURIComponent(item._name.split('/').pop()),
      ...(item.qualityEvaluationRequired === true ? ['', '品質評価：要', '品技Gの皆様：評価結果はこちらに保存してください。',
        '評価資料を添付し、○（切替可）・△（条件付き切替可）・×（切替不可）を判定してください。',
        '品質評価入力リンク:',NOTIFIER.appUrl + '?changepointId=' + encodeURIComponent(item._name.split('/').pop()) + '&qualityEvaluation=1'] : []),
      ...productionDateMessageLines(item),
      '','変化点管理アプリからの自動通知です。'].join('\n')
  };
}

function qualityResultMessage(item, recipient) {
  const labels={pass:'○ 切替可',conditional:'△ 条件付き切替可',fail:'× 切替不可'};
  return {to:recipient.email,name:'変化点管理',
    subject:('【品質評価結果】'+(item.lineName || '-')+' / 整理No '+(item.serialNo || '-')).replace(/[\r\n]/g,' ').slice(0,180),
    body:[recipient.name+' 各位','','評価結果が保存されました。','',
      '判定: '+labels[item.qualityEvaluationVerdict],
      ...(item.qualityEvaluationVerdict==='conditional'?['切替条件: '+String(item.qualityEvaluationCondition || '').slice(0,2000)]:[]),
      '評価者: '+(item.qualityEvaluationBy || '-'),'評価結果・所見:',String(item.qualityEvaluationNote || '記載なし').slice(0,4000),'',
      '実施予定日: '+(item.occurrenceDate || '未確定'),'ライン: '+(item.lineName || '-'),'工程: '+(item.processName || '-'),
      '整理No: '+(item.serialNo || '-'),'発信部署: '+(item.planneddepartment || '-'),'発生部署: '+(item.department || '-'),
      '','変化点内容:',String(item.content || '').slice(0,4000),'','変化点情報リンク:',
      NOTIFIER.appUrl+'?changepointId='+encodeURIComponent(item._name.split('/').pop())+'&qualityEvaluation=1',
      '','評価資料はリンク先の「評価エビデンス」から確認できます。','変化点管理アプリからの自動通知です。'].join('\n')};
}

function overdueReminderMessage(item, recipient) {
  const labels = {draft:'発信部署の承認待ち',sender_approved:'発生部署の対応・チェック待ち',receiver_confirmed:'発生部署の最終承認待ち',post_check:'計画外変化点の事後チェック待ち'};
  if (item.type === 'sudden') Object.keys(labels).forEach(key => labels[key]='品管チェック待ち');
  if (isDepartmentRoute(item)) {
    labels.sender_approved=activeRouteDepartment(item)+'の対応・チェック待ち';
    labels.receiver_confirmed=activeRouteDepartment(item)+'の承認待ち';
  }
  return {
    to:recipient.email,name:'変化点管理',
    subject:('【変化点 状況確認】予定日超過 / '+(item.lineName || '-')+' / 整理No '+(item.serialNo || '-')).replace(/[\r\n]/g,' ').slice(0,180),
    body:[recipient.name+' 様','','予定日を過ぎています。現在の状況を確認し、下記リンクから処理をお願いします。','',
      '現在の状態: '+labels[item.approvalStatus],'予定日: '+item.occurrenceDate,
      'ライン: '+(item.lineName || '-'),'工程: '+(item.processName || '-'),'整理No: '+(item.serialNo || '-'),
      '発信部署: '+(item.planneddepartment || '-'),'発生部署: '+(item.department || '-'),
      '','変化点内容:',String(item.content || '').slice(0,4000),'','チェック・承認画面を開く:',
      NOTIFIER.appUrl+'?changepointId='+encodeURIComponent(item._name.split('/').pop()),
      '','変化点管理アプリからの状況確認です。未完了の間は1日1回お知らせします。'].join('\n')
  };
}

function resultMessage(item, recipient, kind) {
  const labels = {production_date:'生産予定日の入力・変更',receiver_approved:'発生部署の承認完了',unplanned_approved:'計画外変化点の発信部署承認完了',response_approved:'計画外変化点の対応部署承認完了'};
  if (item.qualityCheckOnly) labels.response_approved='計画外変化点の品管チェック完了';
  if (isDepartmentRoute(item)) labels.receiver_approved='全回覧部署の承認完了';
  const actors = {production_date:item.productionDateUpdatedBy,receiver_approved:item.receiverApprovedBy,unplanned_approved:item.senderApprovedBy,response_approved:item.responseApprovedBy};
  const fields = {production_date:'productionDateUpdatedAt',receiver_approved:'receiverApprovedAt',unplanned_approved:'senderApprovedAt',response_approved:'responseApprovedAt'};
  const label = labels[kind], timestamp = item[fields[kind]];
  const message = approvalMessage(item,recipient);
  message.subject = ('【変化点通知】' + label + ' / ' + (item.lineName || '-') + ' / 整理No ' + (item.serialNo || '-')).replace(/[\r\n]/g,' ').slice(0,180);
  message.body = [recipient.name + ' 様','',label + 'が行われました。','',
    'ライン: ' + (item.lineName || '-'),'工程: ' + (item.processName || '-'),'整理No: ' + (item.serialNo || '-'),
    '生産予定日: ' + (item.occurrenceDate || '未確定'),'作成部署: ' + (item.planneddepartment || '-'),
    '発生部署: ' + (item.department || '-'),'操作した人: ' + (actors[kind] || '-'),
    '操作日時: ' + Utilities.formatDate(new Date(timestamp),'Asia/Tokyo','yyyy/MM/dd HH:mm:ss'),
    '','変化点内容:',String(item.content || '').slice(0,4000),'','変化点情報リンク:',
    NOTIFIER.appUrl + '?changepointId=' + encodeURIComponent(item._name.split('/').pop()),
    ...productionDateMessageLines(item),
    '','変化点管理アプリからの自動通知です。'].join('\n');
  return message;
}

function approvalMessage(item, recipient) {
  const stage = item.type === 'sudden' ? '品管チェック' : item.approvalStatus === 'draft' ? '発信部署承認' : isDepartmentRoute(item) ? activeRouteDepartment(item)+'の承認' : '発生部署承認';
  const id = item._name.split('/').pop();
  const who = item.type === 'sudden' ? item.createdBy || item.postCheckedBy : item.approvalStatus === 'draft' ? item.createdBy : item.receiverConfirmedBy;
  return {
    to:recipient.email,
    name:'変化点管理',
    subject:('【変化点承認依頼】' + stage + ' / ' + (item.lineName || '-') + ' / 整理No ' + (item.serialNo || '-')).replace(/[\r\n]/g,' ').slice(0,180),
    body:[recipient.name + ' 様','',stage + 'をお願いします。','',
      'ライン: ' + (item.lineName || '-'),'工程: ' + (item.processName || '-'),
      '整理No: ' + (item.serialNo || '-'),'実施予定日: ' + (item.occurrenceDate || '未確定'),
      '発信部署: ' + (item.planneddepartment || '-'),'発生部署: ' + (item.department || '-'),
      ...(item.type === 'sudden' ? ['確認部署: 品質'] : []),
      '作成・対応者: ' + (who || '-'),'','変化点内容:',String(item.content || '').slice(0,4000),
      '','承認画面:',NOTIFIER.appUrl + '?changepointId=' + encodeURIComponent(id),
      ...productionDateMessageLines(item),
      '','変化点管理アプリからの自動通知です。'].join('\n')
  };
}

function processApprovalJobs() {
  const props = notifierProperties();
  const departments = readDepartments();
  const state = props.getProperties();
  let remaining = MailApp.getRemainingDailyQuota();
  let sent = 0;
  const jobs = Object.keys(state).filter(k => k.startsWith('job_')).map(key => ({key:key,job:JSON.parse(state[key])}))
    .sort((a,b) => a.job.createdAt.localeCompare(b.job.createdAt));
  for (const entry of jobs) {
    const key = entry.key, job = entry.job;
    if (job.state !== 'pending' || (job.nextAttempt && Date.parse(job.nextAttempt) > Date.now())) continue;
    if (remaining < 1 || sent >= NOTIFIER.maxSendsPerRun) break;
    try {
      const prefix = 'projects/' + NOTIFIER.project + '/databases/(default)/documents';
      if (!job.document.startsWith(prefix + '/changepoints/')) throw new Error('不正な通知対象です。');
      const doc = firestoreRead(job.document.slice(prefix.length));
      const item = doc ? decodeDocument(doc) : null;
      const kind = job.kind || 'approval_request';
      const reminder = kind === 'overdue_reminder';
      const matches = reminder ? activeReminderDay() === job.reminderDay && overdueReminderStage(item,job.reminderDay)
        : kind === 'approval_request' ? item && notificationStage(item) === job.stage : isResultNotificationCurrent(item,kind);
      if (!matches || (!reminder && item[job.timestampField || 'approvalRequestedAt'] !== job.requestedAt)) {
        job.state = 'skipped'; job.finishedAt = new Date().toISOString();
        props.setProperty(key, JSON.stringify(job)); continue;
      }
      const recipient = resolveRecipient(item, departments, kind);
      if (recipient.emails.length > remaining) {
        job.error = '全宛先分の送信可能数が不足しています。次回以降に再確認します。';
        props.setProperty(key,JSON.stringify(job));
        continue;
      }
      const message = kind === 'approval_request' ? approvalMessage(item, recipient)
        : kind === 'additional_instructions' ? additionalInstructionsMessage(item,recipient)
        : kind === 'route_response' ? routeResponseMessage(item,recipient)
        : kind === 'content_changed' ? contentChangeMessage(item,recipient)
        : kind === 'delivery_switch' ? deliverySwitchMessage(item,recipient)
        : kind === 'distribution' ? distributionMessage(item,recipient)
        : kind === 'quality_result' ? qualityResultMessage(item,recipient)
        : reminder ? overdueReminderMessage(item,recipient) : resultMessage(item,recipient,kind);
      if (reminder) { job.stage = item.approvalStatus; job.occurrenceDate = item.occurrenceDate; }
      job.state = 'sending'; job.recipient = recipient.email;
      job.attemptedAt = new Date().toISOString();
      delete job.error;
      props.setProperty(key, JSON.stringify(job));
      // MailApp has no idempotency key. An interrupted send requires manual review.
      MailApp.sendEmail(message);
      job.state = 'sent'; job.finishedAt = new Date().toISOString();
      props.setProperty(key, JSON.stringify(job));
      remaining -= recipient.emails.length; sent++;
    } catch (error) {
      if (job.state === 'sending' || job.state === 'sent') {
        job.state = 'uncertain';
        job.error = '送信結果不明。送信済みメールを確認するまで自動再送しません。';
      } else {
        job.error = String(error.message || error).slice(0,300);
        job.nextAttempt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      }
      props.setProperty(key, JSON.stringify(job));
      console.error(key + ': ' + job.error);
    }
  }
}

function pruneNotificationJobs() {
  const props = notifierProperties(), state = props.getProperties();
  const today = reminderCalendar(new Date()).day;
  // The cursor prevents repeats after removal. Keep unresolved jobs for manual review.
  Object.keys(state).filter(k => k.startsWith('job_')).forEach(key => {
    const job = JSON.parse(state[key]);
    // Unsent reminders expire daily; the next scan rechecks the current stage and date.
    if (job.kind === 'overdue_reminder' && job.reminderDay < today && job.state === 'pending') { props.deleteProperty(key); return; }
    if (['sent','skipped'].includes(job.state) && Date.parse(job.finishedAt) < Date.now() - 86400000) props.deleteProperty(key);
  });
}

function pollApprovalNotifications() {
  verifyNotifierOwner();
  const props = notifierProperties();
  if (props.getProperty('ENABLED') !== 'true') return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    pruneNotificationJobs();
    collectApprovalRequests();
    try {
      collectOverdueReminders();
      props.deleteProperty('REMINDER_LAST_ERROR');
    } catch (error) {
      props.setProperty('REMINDER_LAST_ERROR',String(error.message || error).slice(0,500));
      console.error('状況確認の取得を保留しました: '+error.message);
    }
    processApprovalJobs();
    try {
      prunePasswordResetJobs();
      collectPasswordResetRequests();
      processPasswordResetJobs();
      props.setProperty('PASSWORD_RESET_LAST_SUCCESS_AT',new Date().toISOString());
      props.deleteProperty('PASSWORD_RESET_LAST_ERROR');
    } catch (error) {
      props.setProperty('PASSWORD_RESET_LAST_ERROR',String(error.message || error).slice(0,500));
      console.error('パスワード再設定メール処理を保留しました: ' + error.message);
    }
    props.setProperty('LAST_SUCCESS_AT', new Date().toISOString());
    props.deleteProperty('LAST_ERROR');
  } catch (error) {
    props.setProperty('LAST_ERROR', String(error.message || error).slice(0,500));
    throw error;
  } finally { lock.releaseLock(); }
}

function showNotificationStatus() {
  verifyNotifierOwner();
  const state = notifierProperties().getProperties();
  console.log(JSON.stringify({enabled:state.ENABLED,automaticMasterRecipients:automaticMasterRecipientsEnabled(),autoAllowedDomain:NOTIFIER.autoAllowedDomain,start:state.START_AT,lastRun:state.LAST_SUCCESS_AT,error:state.LAST_ERROR,
    passwordReset:{enabled:state.PASSWORD_RESET_ENABLED,start:state.PASSWORD_RESET_START_AT,lastRun:state.PASSWORD_RESET_LAST_SUCCESS_AT,error:state.PASSWORD_RESET_LAST_ERROR,
      jobs:Object.keys(state).filter(k => k.startsWith('reset_job_')).map(key => ({key:key,details:JSON.parse(state[key])}))},
    reminders:{enabled:state.REMINDERS_ENABLED,startDay:state.REMINDERS_START_DAY,hour:'09:00 Asia/Tokyo',weekdaysOnly:state.REMINDER_WEEKDAYS_ONLY,scan:state.REMINDER_SCAN,error:state.REMINDER_LAST_ERROR},
    jobs:Object.keys(state).filter(k => k.startsWith('job_')).map(key => ({key:key,details:JSON.parse(state[key])}))},null,2));
}

// After checking Sent Mail, set REVIEW_JOB_KEY and REVIEW_ACTION (sent or retry).
function resolveUncertainNotification() {
  verifyNotifierOwner();
  const props = notifierProperties(), key = props.getProperty('REVIEW_JOB_KEY'), action = props.getProperty('REVIEW_ACTION');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw new Error('送信処理中です。少し待ってください。');
  try {
    const job = JSON.parse(props.getProperty(key || '') || 'null');
    if (!key || !key.startsWith('job_') || !job || !['sending','uncertain'].includes(job.state) || !['sent','retry'].includes(action)) throw new Error('確認対象または操作が不正です。');
    job.state = action === 'sent' ? 'sent' : 'pending';
    if (action === 'sent') job.finishedAt = new Date().toISOString();
    delete job.error; delete job.nextAttempt;
    props.setProperty(key,JSON.stringify(job));
    props.deleteProperty('REVIEW_JOB_KEY'); props.deleteProperty('REVIEW_ACTION');
  } finally { lock.releaseLock(); }
}
