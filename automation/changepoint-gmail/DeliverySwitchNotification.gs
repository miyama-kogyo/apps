function deliverySwitchCurrent(item) {
  return Boolean(item && item.deliveryTrackingEnabled === true && item.deliverySwitchRecordedAt &&
    item.switchStatus !== 'canceled' && !item.canceledAt && item.deliverySwitch &&
    item.deliverySwitch.deliveryDate && item.deliverySwitch.deliveryBin && item.deliverySwitch.eventId);
}

function resolveDeliverySwitchRecipient(item, departments, groups) {
  const targets=item.deliveryNotificationTargets;
  if (!Array.isArray(targets) || targets.some(x=>!['工程変更','品質','物流G'].includes(x))) throw Error('切替便の通知先設定が不正です。');
  const addresses=[],names=[];
  function add(matches,name,field){
    if(matches.length!==1)throw Error('切替便の宛先マスターが未登録、または重複しています: '+name);
    const emails=parseDepartmentEmails(matches[0][field]);
    if(!emails.length)throw Error('切替便の宛先が未設定です: '+name);
    addresses.push(...emails);names.push(name);
  }
  add(departments.filter(d=>d.name===item.planneddepartment),item.planneddepartment,'notificationEmail');
  [...new Set(targets)].forEach(name=>add(name==='工程変更'?groups.filter(g=>g.name===name && g._name.split('/').pop()===name):departments.filter(d=>d.name===name),name,'distributionEmail'));
  const emails=parseDepartmentEmails(addresses.join(','));
  if(!areDepartmentRecipientsAllowed(emails))throw Error('許可されていない切替便通知先が含まれています。');
  return {email:emails.join(','),emails:emails,name:[...new Set(names)].join('・')};
}

function deliverySwitchMessage(item,recipient){
  const event=item.deliverySwitch;
  return {to:recipient.email,name:'変化点管理',
    subject:('【変化点 切替便登録】'+(item.lineName||'-')+' / 整理No '+(item.serialNo||'-')).replace(/[\r\n]/g,' ').slice(0,180),
    body:[recipient.name+' の皆様','','通常のかんばん照合がOKとなり、変化点の切替便が登録されました。',
      '納入日（明細）: '+event.deliveryDate,'納入便（明細）: '+event.deliveryBin,
      '整理No: '+(item.serialNo||'-'),'ライン: '+(item.lineName||'-'),'発信部署: '+(item.planneddepartment||'-'),
      '照合担当者: '+event.worker,'照合日時: '+Utilities.formatDate(new Date(event.matchedAt),'Asia/Tokyo','yyyy/MM/dd HH:mm')+'（日本時間）',
      '','変化点内容:',item.content||'-','','最初に登録された便を切替便として保持します。',
      '納入日・便は読み取った明細の情報です。実際の納入到着を確認した通知ではありません。','',
      '変化点情報リンク:',NOTIFIER.appUrl+'?changepointId='+encodeURIComponent(item._name.split('/').pop())+'&view=detail'].join('\n')};
}
