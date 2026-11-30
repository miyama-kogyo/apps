const ANOMALY_MORNING = Object.freeze({
  groups: ['1G', '3G', '4G', '5G'],
  configPath: '/anomalyMorningPrivate/settings',
  prefix: 'ANOMALY_MORNING_',
  maxRows: 30000
});

function morningDay(date) { return Utilities.formatDate(date, 'Asia/Tokyo', 'yyyy-MM-dd'); }
function morningShift(day, offset) { return new Date(Date.parse(day + 'T00:00:00Z') + offset * 86400000).toISOString().slice(0, 10); }
function morningWeekday(day) { const n = new Date(day + 'T00:00:00Z').getUTCDay(); return n > 0 && n < 6; }
function morningPreviousDay(day) { do { day = morningShift(day, -1); } while (!morningWeekday(day)); return day; }
function morningMonths(today) {
  const date = new Date(today.slice(0, 7) + '-01T00:00:00Z');
  return Array.from({length: 12}, (_, i) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 11 + i, 1)).toISOString().slice(0, 7));
}
function morningEmail(value) {
  if (typeof value !== 'string') throw Error('配信先メールアドレスの形式が不正です。');
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(email)) throw Error('配信先メールアドレスの形式が不正です。');
  return email;
}
function morningRecipients() {
  const document = firestoreRead(ANOMALY_MORNING.configPath);
  if (!document) throw Error('朝の配信先設定が未登録です。');
  const data = decodeDocument(document);
  if (!Array.isArray(data.recipients) || data.recipients.length > 50) throw Error('配信先設定が不正です。');
  return [...new Set(data.recipients.map(morningEmail))];
}

// Date and document-name cursors keep reads bounded and never emit partial totals.
function morningReadRange(collectionId, field, from, through, fields) {
  let cursor = null;
  const result = [];
  for (let page = 0; page <= ANOMALY_MORNING.maxRows / 500; page++) {
    const structuredQuery = {
      from: [{collectionId: collectionId}], select: {fields: [...new Set(fields.concat(field))].map(fieldPath => ({fieldPath: fieldPath}))},
      where: {compositeFilter: {op: 'AND', filters: [
        {fieldFilter: {field: {fieldPath: field}, op: 'GREATER_THAN_OR_EQUAL', value: {stringValue: from}}},
        {fieldFilter: {field: {fieldPath: field}, op: 'LESS_THAN_OR_EQUAL', value: {stringValue: through}}}
      ]}},
      orderBy: [{field: {fieldPath: field}, direction: 'ASCENDING'}, {field: {fieldPath: '__name__'}, direction: 'ASCENDING'}], limit: 500
    };
    if (cursor) structuredQuery.startAt = {values: cursor, before: false};
    const response = firestoreRead(':runQuery', {structuredQuery: structuredQuery});
    if (!Array.isArray(response) || response.some(row => row.error)) throw Error('集計データ取得に失敗しました。');
    const documents = response.filter(row => row.document).map(row => row.document);
    result.push(...documents.map(decodeDocument));
    if (result.length > ANOMALY_MORNING.maxRows) throw Error('集計上限超過。部分集計では送信しません。');
    if (documents.length < 500) return result;
    const last = documents[documents.length - 1];
    cursor = [last.fields[field], {referenceValue: last.name}];
  }
  throw Error('ページ取得上限を超えました。');
}
function morningNormalize(value) { return String(value || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase(); }
function morningGroup(item) { const group = morningNormalize(item.department).toUpperCase(); return ANOMALY_MORNING.groups.includes(group) ? group : ''; }
function morningStop(item) {
  const parse = value => {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''));
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  };
  const start = parse(item.occurrenceTime), end = parse(item.restartTime);
  return start === null || end === null ? null : (end - start + 1440) % 1440;
}
function morningTopics(item) {
  const hold = morningNormalize(item.traceback);
  const quality = morningNormalize([item.traceback, item.qualityResponse].join('\n'));
  const anomaly = morningNormalize(item.anomalyContent);
  const change = morningNormalize(item.changePointContent);
  const actions = morningNormalize([item.actionTaken, item.rootCauseAction].join('\n'));
  const sensor = /センサ[ー]?|sensor|光電|近接スイッチ|リミットスイッチ/;
  const changed = /交換|変更|調整|追加|移設|取付|取り付|位置修正|設定/;
  const tags = [];
  if (/保留|隔離/.test(hold) && !/保留(?:品)?(?:は)?(?:なし|無し|無|不要|0個)|隔離(?:は)?(?:なし|無し|不要)/.test(hold)) tags.push('保留品発生（記載候補）');
  if (morningStop(item) >= 120) tags.push('長時間停止（120分以上）');
  if (/(?:品質|品証|品管).{0,8}(?:判断|判定|確認)(?:依頼|待ち|中)|判定待ち|判断待ち/.test(quality)
      && !/(?:判断|判定)(?:済|完了)|保留解除|流動可|流動ok/.test(quality)) tags.push('品質判断待ち（記載候補）');
  if (/ズレ打|ずれ打/.test(anomaly) && !/(?:ズレ打|ずれ打)(?:ち)?(?:なし|無し)/.test(anomaly)) tags.push('ズレ打ち');
  if (sensor.test(change) || (sensor.test(actions) && changed.test(actions))) tags.push('センサー変化点（記載候補）');
  return tags;
}
function morningPlanned(item, today) {
  return item.type === 'planned' && morningGroup(item)
    && item.occurrenceDate === today && !['canceled', 'postponed', 'completed'].includes(item.switchStatus)
    && !['canceled', 'completed'].includes(item.switchState)
    && item.approvalStatus !== 'approved' && !item.activatedAt && !item.effectiveAt
    && item.isActivated !== true && item.effectiveStatus !== 'active' && item.activationStatus !== 'activated'
    && (!item.actualSwitchDate || item.actualSwitchDate === today);
}
function morningCollect(today, previous) {
  const months = morningMonths(today);
  const rows = morningReadRange('anomalies', 'occurrenceDate', months[0] + '-01', morningShift(today, -1), ['department', 'occurrenceDate']);
  const fields = ['department', 'lineName', 'serialNo', 'occurrenceDate', 'occurrenceTime', 'restartTime', 'anomalyContent', 'actionTaken', 'rootCauseAction', 'traceback', 'qualityResponse', 'changePointContent'];
  const daily = morningReadRange('anomalies', 'occurrenceDate', previous, previous, fields).filter(morningGroup);
  const changes = morningReadRange('changepoints', 'occurrenceDate', today, today,
    ['department', 'lineName', 'serialNo', 'occurrenceDate', 'occurrenceTime', 'type', 'content', 'switchStatus', 'switchState', 'approvalStatus', 'actualSwitchDate', 'activatedAt', 'effectiveAt', 'isActivated', 'effectiveStatus', 'activationStatus']).filter(item => morningPlanned(item, today));
  const counts = Object.fromEntries(months.map(month => [month, Object.fromEntries(ANOMALY_MORNING.groups.map(group => [group, 0]))]));
  rows.forEach(item => {
    const group = morningGroup(item), month = item.occurrenceDate.slice(0, 7);
    if (group && counts[month] && morningWeekday(item.occurrenceDate)) counts[month][group]++;
  });
  return {today: today, previous: previous, months: months, counts: counts, daily: daily, changes: changes, collectedAt: new Date().toISOString()};
}
function morningMessage(report, trial) {
  const lines = [trial ? '試験配信：異常トピックス' : '朝の異常トピックス',
    '異常対象日: ' + report.previous + ' / 本日予定: ' + report.today,
    '対象部署: ' + ANOMALY_MORNING.groups.join('・'),
    '集計時刻: ' + Utilities.formatDate(new Date(report.collectedAt), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm') + ' JST', '',
    '【基本情報】', ...ANOMALY_MORNING.groups.map(group => group + ': ' + report.daily.filter(item => morningGroup(item) === group).length + '件'),
    '', '【月別件数推移】（土日除外・発生日基準・当月は前日まで）',
    '月 / ' + ANOMALY_MORNING.groups.join(' / '),
    ...report.months.map(month => month + ' / ' + ANOMALY_MORNING.groups.map(group => report.counts[month][group]).join(' / ')),
    '', '【前日の異常トピックス】',
    '自由記述のキーワードから抽出した候補を含みます。現在の保留・判断状況は原票で確認してください。'];
  const topics = report.daily.map(item => ({item: item, tags: morningTopics(item)})).filter(row => row.tags.length);
  if (!topics.length) lines.push('該当する記載はありません。');
  topics.slice(0, 200).forEach(row => {
    const item = row.item, stop = morningStop(item);
    lines.push('', row.tags.join(' / '), morningGroup(item) + ' / ' + (item.lineName || 'ライン未入力') + ' / 整理No ' + (item.serialNo || '未入力'),
      (item.occurrenceTime || '時刻未入力') + ' / 停止時間: ' + (stop === null ? '不明' : stop + '分'),
      '異常: ' + String(item.anomalyContent || '未入力').slice(0, 1500));
    [['処置', 'actionTaken'], ['遡り・保留', 'traceback'], ['品質対応', 'qualityResponse'], ['変化点', 'changePointContent'], ['恒久対策', 'rootCauseAction']].forEach(pair => {
      if (item[pair[1]]) lines.push(pair[0] + ': ' + String(item[pair[1]]).slice(0, 1500));
    });
    lines.push('詳細: https://miyama-kogyo.github.io/apps/abnreport.html?notifyAnomalyId=' + encodeURIComponent(item._name.split('/').pop()));
  });
  if (topics.length > 200) lines.push('トピックス' + topics.length + '件中200件を掲載。残りはアプリで確認してください。');
  lines.push('', '停止時間不明: ' + report.daily.filter(item => morningStop(item) === null).length + '件（再開時刻等の未入力。長時間停止の判定対象外）',
    '停止時間は発生・再開の時分差です。翌日跨ぎは24時間以内として計算しています。', '', '【本日予定の変化点】');
  if (!report.changes.length) lines.push('本日予定の未完了案件はありません。');
  report.changes.slice(0, 200).forEach(item => lines.push('', morningGroup(item) + ' / ' + (item.lineName || 'ライン未入力') + ' / 整理No ' + (item.serialNo || '未入力'), String(item.content || '内容未入力').slice(0, 1500)));
  if (report.changes.length > 200) lines.push('変化点' + report.changes.length + '件中200件を掲載。');
  lines.push('', '変化点管理: https://miyama-kogyo.github.io/apps/changepoint.html');
  const body = lines.join('\n');
  if (body.length > 80000) throw Error('メール本文が上限を超えました。');
  return {subject: (trial ? '【試験配信】' : '') + '【異常トピックス】' + report.previous + '分 / ' + report.today + '朝', body: body, name: 'ミヤマ工業 異常トピックス'};
}

function morningSend(report, recipients, jobKey, trial) {
  const props = notifierProperties();
  if (props.getProperty(jobKey) || !recipients.length) return;
  if (MailApp.getRemainingDailyQuota() < recipients.length) throw Error('メールの残送信枠が不足しています。');
  const message = morningMessage(report, trial);
  message.to = recipients.join(',');
  const job = {state: 'sending', at: new Date().toISOString(), recipients: recipients, targetDay: report.previous};
  props.setProperty(jobKey, JSON.stringify(job));
  try {
    MailApp.sendEmail(message);
    job.state = 'sent'; props.setProperty(jobKey, JSON.stringify(job));
  } catch (error) {
    job.state = 'uncertain'; props.setProperty(jobKey, JSON.stringify(job));
    throw error;
  }
}
function enableAnomalyMorningDigest() {
  verifyNotifierOwner();
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    morningRecipients();
    const props = notifierProperties();
    if (!props.getProperty('ANOMALY_MORNING_START_DAY')) props.setProperty('ANOMALY_MORNING_START_DAY', morningShift(morningDay(new Date()), 1));
    if (!ScriptApp.getProjectTriggers().some(trigger => trigger.getHandlerFunction() === 'pollAnomalyMorningDigest')) ScriptApp.newTrigger('pollAnomalyMorningDigest').timeBased().everyMinutes(5).create();
    props.setProperty('ANOMALY_MORNING_ENABLED', 'true');
    showAnomalyMorningStatus();
  } finally { lock.releaseLock(); }
}
function disableAnomalyMorningDigest() { verifyNotifierOwner(); notifierProperties().setProperty('ANOMALY_MORNING_ENABLED', 'false'); }
function pollAnomalyMorningDigest() {
  verifyNotifierOwner();
  const props = notifierProperties(), now = new Date(), today = morningDay(now), hour = Number(Utilities.formatDate(now, 'Asia/Tokyo', 'H'));
  const jobKey = 'ANOMALY_MORNING_JOB_' + today;
  if (props.getProperty('ANOMALY_MORNING_ENABLED') !== 'true' || !props.getProperty('ANOMALY_MORNING_START_DAY') || today < props.getProperty('ANOMALY_MORNING_START_DAY') || !morningWeekday(today) || hour < 6 || hour >= 9 || props.getProperty(jobKey)) return;
  const lock = LockService.getScriptLock(); if (!lock.tryLock(1000)) return;
  try {
    if (props.getProperty(jobKey) || !morningRecipients().length) return;
    const report = morningCollect(today, morningPreviousDay(today));
    // Resolve again immediately before sending so deletions during collection take effect.
    morningSend(report, morningRecipients(), jobKey, false);
    props.deleteProperty('ANOMALY_MORNING_LAST_ERROR');
  } catch (error) {
    props.setProperty('ANOMALY_MORNING_LAST_ERROR', now.toISOString() + ': ' + error.message); throw error;
  } finally { lock.releaseLock(); }
}
function previewAnomalyMorningDigest() {
  verifyNotifierOwner();
  const today = morningDay(new Date()), report = morningCollect(today, morningPreviousDay(today));
  console.log(morningMessage(report, false).body);
}
function sendAnomalyMorningTrial20261127() {
  verifyNotifierOwner();
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const key = 'ANOMALY_MORNING_TRIAL_2026-11-27_YS';
    if (!notifierProperties().getProperty(key)) morningSend(morningCollect('2026-11-30', '2026-11-27'), ['ysugimoto@miyama-unitec.co.jp'], key, true);
    console.log(notifierProperties().getProperty(key));
  } finally { lock.releaseLock(); }
}
function showAnomalyMorningStatus() {
  verifyNotifierOwner();
  const props = notifierProperties();
  console.log(JSON.stringify({enabled: props.getProperty('ANOMALY_MORNING_ENABLED'), startDay: props.getProperty('ANOMALY_MORNING_START_DAY'), recipients: morningRecipients(), lastError: props.getProperty('ANOMALY_MORNING_LAST_ERROR'), todayJob: props.getProperty('ANOMALY_MORNING_JOB_' + morningDay(new Date())), triggers: ScriptApp.getProjectTriggers().filter(trigger => trigger.getHandlerFunction() === 'pollAnomalyMorningDigest').length}));
}
