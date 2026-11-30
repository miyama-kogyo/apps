export function normalizeMorningEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(email)) {
    throw new Error('有効なメールアドレスを1件入力してください。');
  }
  return email;
}

export function createMorningSettings({db, auth, doc, getDoc, runTransaction, serverTimestamp, adminEmails}) {
  const section = document.getElementById('morningMailSection');
  const list = document.getElementById('morningMailList');
  const message = document.getElementById('morningMailMessage');
  const input = document.getElementById('morningMailEmail');
  const reference = doc(db, 'anomalyMorningPrivate', 'settings');
  let busy = false;
  let generation = 0;
  function allowed() {
    return !!auth.currentUser?.emailVerified && adminEmails.includes((auth.currentUser?.email || '').toLowerCase());
  }
  function render(data) {
    list.replaceChildren();
    const recipients = data.recipients || [];
    if (!recipients.length) list.textContent = '配信先なし（配信停止）';
    recipients.forEach(email => {
      const row = document.createElement('div');
      row.className = 'morning-mail-row';
      const label = document.createElement('span');
      label.textContent = email;
      const remove = document.createElement('button');
      remove.type = 'button'; remove.className = 'btn-small btn-delete';
      remove.textContent = '削除'; remove.setAttribute('aria-label', email + 'を配信先から削除');
      remove.addEventListener('click', () => {
        if (confirm(email + ' を配信先から削除しますか？')) change(email, false);
      });
      row.append(label, remove); list.append(row);
    });
  }
  async function load() {
    if (!allowed() || busy) return;
    const current = generation;
    busy = true; message.textContent = '読み込み中…';
    try {
      const snapshot = await getDoc(reference);
      if (current !== generation || !allowed()) return;
      if (!snapshot.exists()) throw new Error('配信設定の初期登録が完了していません。');
      render(snapshot.data()); message.textContent = '';
    } catch (error) {
      if (current === generation) message.textContent = '読み込み失敗: ' + error.message;
    } finally { busy = false; }
  }
  async function change(value, add) {
    if (!allowed() || busy) return;
    const current = generation;
    busy = true;
    section.querySelectorAll('button').forEach(button => { button.disabled = true; });
    try {
      const email = normalizeMorningEmail(value);
      const uid = auth.currentUser.uid;
      const result = await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(reference);
        if (!snapshot.exists()) throw new Error('配信設定がありません。再読み込みしてください。');
        const data = snapshot.data();
        const recipients = (data.recipients || []).map(normalizeMorningEmail);
        if (add && recipients.includes(email)) throw new Error('このメールアドレスは登録済みです。');
        const next = add ? [...recipients, email] : recipients.filter(item => item !== email);
        if (next.length > 50) throw new Error('配信先は50件までです。');
        transaction.update(reference, {recipients: next, revision: data.revision + 1, updatedBy: uid, updatedAt: serverTimestamp()});
        return {...data, recipients: next};
      });
      if (current !== generation || !allowed()) return;
      render(result);
      if (add) input.value = '';
      message.textContent = '保存しました。次回配信から反映されます。';
    } catch (error) {
      if (current === generation) message.textContent = '保存できませんでした: ' + error.message;
    } finally {
      busy = false;
      section.querySelectorAll('button').forEach(button => { button.disabled = false; });
    }
  }
  document.getElementById('morningMailAdd').addEventListener('click', () => change(input.value, true));
  document.getElementById('morningMailReload').addEventListener('click', load);
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); change(input.value, true); } });
  return {
    show() { section.hidden = !allowed(); if (allowed()) load(); },
    clear() { generation++; section.hidden = true; list.replaceChildren(); message.textContent = ''; input.value = ''; }
  };
}
