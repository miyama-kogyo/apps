function isDepartmentRoute(item) { return item && item.workflowVersion === 'department_route_v1'; }

function routeDepartmentNames(item) {
  if (!isDepartmentRoute(item)) return [item.department];
  const names = item.workflowDepartments;
  if (item.type !== 'planned' || !Array.isArray(names) || names.length < 2 || names.length > 4 ||
      names.some(name => typeof name !== 'string' || !name.trim()) || names[0] !== item.department ||
      new Set([item.planneddepartment,...names]).size !== names.length + 1 ||
      !Number.isInteger(item.workflowIndex) || item.workflowIndex < 0 || item.workflowIndex >= names.length) {
    throw new Error('部署回覧の設定が不正です。通知を保留します。');
  }
  return names;
}

function activeRouteDepartment(item) { return routeDepartmentNames(item)[isDepartmentRoute(item) ? item.workflowIndex : 0]; }

function routeResponseCurrent(item) {
  return isDepartmentRoute(item) && item.approvalStatus === 'sender_approved' && Boolean(item.workflowRequestAt) &&
    !['completed','canceled'].includes(item.switchStatus) && !['completed','canceled'].includes(item.switchState) &&
    !item.activatedAt && !item.effectiveAt && !item.isActivated && item.effectiveStatus !== 'active' && item.activationStatus !== 'activated';
}

function resolveRouteRecipient(item, departments, kind) {
  const names = routeDepartmentNames(item);
  const name = item.approvalStatus === 'draft' ? item.planneddepartment : names[item.workflowIndex];
  const response = kind === 'route_response' || (kind === 'overdue_reminder' && item.approvalStatus === 'sender_approved');
  const matches = departments.filter(d => d.name === name);
  if (matches.length !== 1) throw new Error('回覧先部署が未登録、または重複しています: ' + name);
  const master = matches[0], emails = parseDepartmentEmails(response ? master.distributionEmail : master.approverEmail);
  if (!emails.length || (!response && !master.approverName)) throw new Error('回覧先メールアドレスが未設定です: ' + name);
  if (!areDepartmentRecipientsAllowed(emails)) throw new Error('許可されていない回覧先が含まれています。');
  return {email:emails.join(','),emails:emails,name:response ? name+' 対応者' : master.approverName,department:name};
}

function routeResponseMessage(item, recipient) {
  const names = routeDepartmentNames(item), department = names[item.workflowIndex];
  return {to:recipient.email,name:'変化点管理',
    subject:('【変化点 対応依頼】'+department+' / '+(item.lineName || '-')+' / 整理No '+(item.serialNo || '-')).replace(/[\r\n]/g,' ').slice(0,180),
    body:[recipient.name+' 様','','前部署の承認が完了しました。担当部署の確認項目をチェックし、対応スタンプを登録してください。',
      '','回覧順: '+[item.planneddepartment,...names].join(' → '),'現在の対応部署: '+department,
      '実施予定日: '+(item.occurrenceDate || '未確定'),'ライン: '+(item.lineName || '-'),'整理No: '+(item.serialNo || '-'),
      '','変化点内容:',String(item.content || '').slice(0,4000),'','チェック・スタンプのリンク:',
      NOTIFIER.appUrl+'?changepointId='+encodeURIComponent(item._name.split('/').pop()),
      '','変化点管理アプリからの自動通知です。'].join('\n')};
}
