const ANOMALY_MORNING = Object.freeze({
  groups: ['1G', '3G', '4G', '5G', '品質', '金型技術'],
  colors: ['#0072B2', '#D55E00', '#009E73', '#8C4E9F', '#B58900', '#333333'],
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
function morningChangeDate(item) {
  const date = String(item.actualSwitchDate || '');
  const parsed = new Date(date + 'T00:00:00Z');
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  return item.type !== 'sudden' && valid ? date : item.occurrenceDate || '';
}
function morningChangeStatus(item) {
  if (item.switchStatus === 'canceled' || item.switchState === 'canceled') return '中止';
  if (item.approvalStatus === 'approved' || item.switchStatus === 'completed' || item.switchState === 'completed'
      || item.activatedAt || item.effectiveAt || item.isActivated === true || item.effectiveStatus === 'active' || item.activationStatus === 'activated') return '完了';
  if (item.switchStatus === 'postponed') return '延期';
  if (item.type === 'sudden') return '計画外・完了未確認';
  return '計画・完了未確認';
}
function morningCollect(today, previous) {
  const months = morningMonths(today);
  const rows = morningReadRange('anomalies', 'occurrenceDate', months[0] + '-01', morningShift(today, -1), ['department', 'occurrenceDate']);
  const fields = ['department', 'lineName', 'serialNo', 'occurrenceDate', 'occurrenceTime', 'restartTime', 'anomalyContent', 'actionTaken', 'rootCauseAction', 'traceback', 'qualityResponse', 'changePointContent'];
  const daily = morningReadRange('anomalies', 'occurrenceDate', previous, previous, fields).filter(morningGroup);
  const changeFields = ['department', 'lineName', 'serialNo', 'occurrenceDate', 'occurrenceTime', 'type', 'content', 'switchStatus', 'switchState', 'approvalStatus', 'actualSwitchDate', 'actualSwitchTime', 'activatedAt', 'effectiveAt', 'isActivated', 'effectiveStatus', 'activationStatus'];
  const changes = morningReadRange('changepoints', 'occurrenceDate', today, today, changeFields).filter(item => morningPlanned(item, today));
  const previousCandidates = morningReadRange('changepoints', 'occurrenceDate', previous, previous, changeFields)
    .concat(morningReadRange('changepoints', 'actualSwitchDate', previous, previous, changeFields));
  const previousChanges = [...new Map(previousCandidates.map(item => [item._name, item])).values()]
    .filter(item => morningGroup(item) && morningChangeDate(item) === previous)
    .sort((a, b) => String(a.department).localeCompare(String(b.department)) || String(a._name).localeCompare(String(b._name)));
  const counts = Object.fromEntries(months.map(month => [month, Object.fromEntries(ANOMALY_MORNING.groups.map(group => [group, 0]))]));
  rows.forEach(item => {
    const group = morningGroup(item), month = item.occurrenceDate.slice(0, 7);
    if (group && counts[month] && morningWeekday(item.occurrenceDate)) counts[month][group]++;
  });
  return {today: today, previous: previous, months: months, counts: counts, daily: daily, changes: changes, previousChanges: previousChanges, collectedAt: new Date().toISOString()};
}
function morningMonthlyChart(report) {
  const data = Charts.newDataTable().addColumn(Charts.ColumnType.STRING, '月');
  ANOMALY_MORNING.groups.forEach(group => data.addColumn(Charts.ColumnType.NUMBER, group));
  report.months.forEach(month => data.addRow([month.slice(2)].concat(ANOMALY_MORNING.groups.map(group => report.counts[month][group] || 0))));
  return Charts.newLineChart().setDataTable(data).setDimensions(1000, 500)
    .setColors(ANOMALY_MORNING.colors).setLegendPosition(Charts.Position.BOTTOM)
    .setOption('legend', {position: 'bottom', maxLines: 2, textStyle: {fontSize: 18}})
    .setOption('chartArea', {left: 75, top: 25, width: '88%', height: '72%'})
    .setOption('hAxis', {textStyle: {fontSize: 16}, slantedText: true, slantedTextAngle: 35})
    .setOption('vAxis', {title: '件数', minValue: 0, viewWindow: {min: 0}, format: '0', textStyle: {fontSize: 16}})
    .setOption('lineWidth', 3).setOption('pointSize', 5).setBackgroundColor('#ffffff')
    .build().getAs('image/png').setName('monthly-anomalies.png');
}
function morningEscape(value) { return String(value).replace(/[&<>"']/g, character => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[character])); }
function morningHtml(report, body) {
  const start = body.indexOf('【月別件数推移】');
  const text = value => value.split('\n').map(line => /^【/.test(line)
    ? '<h2 style="font-size:18px;margin:24px 0 10px;">' + morningEscape(line) + '</h2>'
    : '<div style="overflow-wrap:anywhere;">' + (morningEscape(line) || '<br>') + '</div>').join('');
  const head = '<tr><th style="padding:7px;border-bottom:1px solid #bbb;">月</th>' + ANOMALY_MORNING.groups.map((group, index) => '<th style="padding:7px;border-bottom:3px solid ' + ANOMALY_MORNING.colors[index] + ';">' + morningEscape(group) + '</th>').join('') + '</tr>';
  const rows = report.months.map(month => '<tr><td style="padding:7px;border-bottom:1px solid #ddd;white-space:nowrap;">' + month + '</td>' + ANOMALY_MORNING.groups.map(group => '<td style="padding:7px;text-align:right;border-bottom:1px solid #ddd;">' + (report.counts[month][group] || 0) + '</td>').join('') + '</tr>').join('');
  return '<html><body style="margin:0;background:#fff;color:#222;font:14px/1.65 Arial,sans-serif;"><div style="max-width:760px;margin:auto;padding:16px;">'
    + text(body.slice(0, start)) + '<h2 style="font-size:18px;">月別の異常件数推移</h2><p>土日除外・発生日基準。当月は前日まで。登録済みデータを集計しています。</p>'
    + '<img src="cid:monthlyAnomalies" width="760" style="display:block;width:100%;max-width:760px;height:auto;" alt="6部署別の月別異常件数推移。数値は下の表を参照。">'
    + '<table cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;font-size:12px;"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table>'
    + '</div></body></html>';
}
function morningMessage(report, trial) {
  const lines = [trial ? '試験配信：異常トピックス' : '朝の異常トピックス',
    '異常対象日: ' + report.previous + ' / 本日予定: ' + report.today,
    '対象部署: ' + ANOMALY_MORNING.groups.join('・'),
    '集計時刻: ' + Utilities.formatDate(new Date(report.collectedAt), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm') + ' JST', '',
    '【基本情報】', ...ANOMALY_MORNING.groups.map(group => group + ': ' + report.daily.filter(item => morningGroup(item) === group).length + '件'),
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
    '停止時間は発生・再開の時分差です。翌日跨ぎは24時間以内として計算しています。',
    '', '【前日の変化点】 ' + report.previous,
    '計画は対応日（未入力なら予定日）、計画外は発生日を基準に表示。状態は集計時点の登録内容です。');
  const previousChanges = report.previousChanges || [];
  if (!previousChanges.length) lines.push('対象日の変化点はありません。');
  previousChanges.slice(0, 200).forEach(item => lines.push('', morningGroup(item) + ' / ' + (item.lineName || 'ライン未入力') + ' / 整理No ' + (item.serialNo || '未入力'),
    (item.type === 'planned' ? '計画' : item.type === 'sudden' ? '計画外' : '区分未入力') + ' / 状態: ' + morningChangeStatus(item),
    '予定・発生日: ' + (item.occurrenceDate || '未入力') + (item.actualSwitchDate ? ' / 対応日: ' + item.actualSwitchDate : ''), String(item.content || '内容未入力').slice(0, 1500)));
  if (previousChanges.length > 200) lines.push('前日の変化点' + previousChanges.length + '件中200件を掲載。');
  lines.push('', '【本日予定の変化点】');
  if (!report.changes.length) lines.push('本日予定の未完了案件はありません。');
  report.changes.slice(0, 200).forEach(item => lines.push('', morningGroup(item) + ' / ' + (item.lineName || 'ライン未入力') + ' / 整理No ' + (item.serialNo || '未入力'), String(item.content || '内容未入力').slice(0, 1500)));
  if (report.changes.length > 200) lines.push('変化点' + report.changes.length + '件中200件を掲載。');
  lines.push('', '変化点管理: https://miyama-kogyo.github.io/apps/changepoint.html');
  lines.push('', '【月別件数推移】（土日除外・発生日基準・当月は前日まで）',
    '月 / ' + ANOMALY_MORNING.groups.join(' / '),
    ...report.months.map(month => month + ' / ' + ANOMALY_MORNING.groups.map(group => report.counts[month][group] || 0).join(' / ')));
  const body = lines.join('\n');
  if (body.length > 80000) throw Error('メール本文が上限を超えました。');
  return {subject: (trial ? '【試験配信】' : '') + '【異常トピックス】' + report.previous + '分 / ' + report.today + '朝', body: body,
    htmlBody: morningHtml(report, body), inlineImages: {monthlyAnomalies: morningMonthlyChart(report)}, name: 'ミヤマ工業 異常トピックス'};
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
  const message = morningMessage(report, false);
  console.log(message.body);
  console.log(JSON.stringify({chartBytes: message.inlineImages.monthlyAnomalies.getBytes().length, htmlLength: message.htmlBody.length, previousChanges: report.previousChanges.length}));
}
function previewAnomalyMorningChart() {
  verifyNotifierOwner();
  const today = morningDay(new Date()), report = morningCollect(today, morningPreviousDay(today));
  const encoded = Utilities.base64Encode(morningMonthlyChart(report).getBytes());
  for (let i = 0; i < encoded.length; i += 6000) console.log('MORNING_PNG_' + (i / 6000) + ':' + encoded.slice(i, i + 6000));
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
function sendAnomalyMorningTrial20261127V2() {
  verifyNotifierOwner();
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const key = 'ANOMALY_MORNING_TRIAL_2026-11-27_YS_V2';
    if (!notifierProperties().getProperty(key)) morningSend(morningCollect('2026-11-30', '2026-11-27'), ['ysugimoto@miyama-unitec.co.jp'], key, true);
    console.log(notifierProperties().getProperty(key));
  } finally { lock.releaseLock(); }
}
function sendAnomalyMorningTrial20261127V3() {
  verifyNotifierOwner();
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const key = 'ANOMALY_MORNING_TRIAL_2026-11-27_YS_V3';
    if (!notifierProperties().getProperty(key)) morningSend(morningCollect('2026-11-30', '2026-11-27'), ['ysugimoto@miyama-unitec.co.jp'], key, true);
    console.log(notifierProperties().getProperty(key));
  } finally { lock.releaseLock(); }
}
function showAnomalyMorningStatus() {
  verifyNotifierOwner();
  const props = notifierProperties();
  console.log(JSON.stringify({enabled: props.getProperty('ANOMALY_MORNING_ENABLED'), startDay: props.getProperty('ANOMALY_MORNING_START_DAY'), recipients: morningRecipients(), lastError: props.getProperty('ANOMALY_MORNING_LAST_ERROR'), todayJob: props.getProperty('ANOMALY_MORNING_JOB_' + morningDay(new Date())), triggers: ScriptApp.getProjectTriggers().filter(trigger => trigger.getHandlerFunction() === 'pollAnomalyMorningDigest').length}));
}
