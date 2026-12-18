/**
 * NeonBytes — replace the existing Google Sheets Apps Script with this file.
 * No bot tokens or webhook secrets belong in source code.
 * Project Settings → Script Properties:
 *   TELEGRAM_BOT_TOKEN: a NEW token from BotFather
 *   DASHBOARD_URL: https://your-dashboard.example (without /api)
 *   DASHBOARD_WEBHOOK_SECRET: the server's GOOGLE_WEBHOOK_SECRET (24+ characters)
 * Optional properties: TELEGRAM_OWNER_ID, TELEGRAM_FULL_MOD_IDS, TELEGRAM_MASKED_MOD_IDS
 * Run setupNeonBytesTriggers() once from the spreadsheet-bound Apps Script editor.
 * Keep your existing Telegram web-app deployment URL, then deploy a new version
 * if you use /count. Spreadsheet timezone must be Asia/Dhaka.
 */
const NB_TIMEZONE = 'Asia/Dhaka';
const NB_QUEUE = '_NeonBytesSync';

function neonConfig_() {
  const p = PropertiesService.getScriptProperties();
  return {
    token: p.getProperty('TELEGRAM_BOT_TOKEN') || '',
    owner: p.getProperty('TELEGRAM_OWNER_ID') || '',
    fullMods: (p.getProperty('TELEGRAM_FULL_MOD_IDS') || '').split(',').map(s => s.trim()).filter(Boolean),
    maskedMods: (p.getProperty('TELEGRAM_MASKED_MOD_IDS') || '').split(',').map(s => s.trim()).filter(Boolean),
    dashboard: (p.getProperty('DASHBOARD_URL') || '').replace(/\/+$/, ''),
    secret: p.getProperty('DASHBOARD_WEBHOOK_SECRET') || ''
  };
}

function onFormSubmit(e) {
  if (!e || !e.range) throw new Error('Submit an actual Google Form to test this function.');
  // Queue first, so Telegram/network failures cannot lose the dashboard update.
  const queueRow = enqueueNeonBytes_(e.range.getSheet(), e.range.getRow());
  try { syncNeonBytesQueueRow_(queueRow); } catch (err) { console.warn('Dashboard sync queued for retry.'); }
  try { notifyTelegram_(e); } catch (err) { console.warn('Telegram delivery failed; dashboard sync remains independent.'); }
}

function notifyTelegram_(e) {
  const c = neonConfig_();
  if (!c.token) { console.warn('Set TELEGRAM_BOT_TOKEN in Script Properties.'); return; }
  const sheet = e.range.getSheet(), currentRow = e.range.getRow();
  const v = sheet.getRange(currentRow, 1, 1, 7).getDisplayValues()[0];
  const submittedAt = sheet.getRange(currentRow, 1).getValue();
  const todayStr = Utilities.formatDate(submittedAt, NB_TIMEZONE, 'dd MMM yyyy');
  const timestamps = sheet.getRange(2, 1, currentRow - 1, 1).getValues();
  const dailyCount = timestamps.filter(r => r[0] instanceof Date && Utilities.formatDate(r[0], NB_TIMEZONE, 'dd MMM yyyy') === todayStr).length;
  const mobile = String(v[4] || ''), email = String(v[5] || '');
  const maskedMobile = mobile.length > 6 ? mobile.substring(0, 3) + 'XXXXX' + mobile.slice(-3) : '***';
  const atIndex = email.indexOf('@');
  const local = atIndex > 0 ? email.substring(0, atIndex) : '';
  const maskedEmail = local ? local.charAt(0) + '......' + local.charAt(local.length - 1) + email.substring(atIndex) : '***';
  const time = Utilities.formatDate(submittedAt, NB_TIMEZONE, 'dd MMM yyyy hh:mm a');
  const message = (phone, mail) => 'From Fill Up By : ' + v[1] + '\nMobile : ' + phone + '\nEmail : ' + mail + '\nPackage : ' + v[2] + '\nType : ' + v[3] + '\nFrom : ' + v[6] + '\nTime : ' + time + '\nTotal Count : ' + dailyCount;
  const url = 'https://api.telegram.org/bot' + c.token + '/sendMessage';
  const recipients = [{ id: c.owner, full: true }].concat(c.fullMods.map(id => ({ id: id, full: true })), c.maskedMods.map(id => ({ id: id, full: false })));
  recipients.filter(r => r.id).forEach(r => { try { sendMsg(url, r.id, r.full ? message(mobile, email) : message(maskedMobile, maskedEmail)); } catch (err) { console.warn('Telegram recipient delivery failed.'); } });
}

function neonQueueSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(NB_QUEUE);
  if (!sheet) {
    sheet = ss.insertSheet(NB_QUEUE);
    sheet.appendRow(['Created at', 'Source sheet ID', 'Source row', 'Attempts', 'Status', 'Last result']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}
function enqueueNeonBytes_(sourceSheet, sourceRow) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const queue = neonQueueSheet_();
    queue.appendRow([new Date(), sourceSheet.getSheetId(), sourceRow, 0, 'pending', '']);
    return queue.getLastRow();
  } finally { lock.releaseLock(); }
}
function syncNeonBytesQueueRow_(row) {
  const c = neonConfig_(), queue = neonQueueSheet_();
  const item = queue.getRange(row, 1, 1, 6).getValues()[0];
  if (item[4] === 'synced') return;
  const attempts = Number(item[3] || 0) + 1;
  try {
    if (!/^https:\/\//.test(c.dashboard) || c.secret.length < 24) throw new Error('Set HTTPS DASHBOARD_URL and DASHBOARD_WEBHOOK_SECRET in Script Properties.');
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheets().find(s => s.getSheetId() === Number(item[1]));
    if (!sheet) throw new Error('Source sheet no longer exists.');
    const v = sheet.getRange(Number(item[2]), 1, 1, 7).getDisplayValues()[0];
    const timestamp = sheet.getRange(Number(item[2]), 1).getValue();
    if (!(timestamp instanceof Date)) throw new Error('Source timestamp is not a spreadsheet date.');
    timestamp.setMilliseconds(0);
    const payload = { timestamp: timestamp.toISOString(), name: v[1], package: v[2], priceType: v[3], phone: v[4], email: v[5], acquisition: v[6] };
    const response = UrlFetchApp.fetch(c.dashboard + '/api/webhooks/google-form', {
      method: 'post', contentType: 'application/json',
      headers: { 'X-Webhook-Secret': c.secret }, payload: JSON.stringify(payload), muteHttpExceptions: true
    });
    const code = response.getResponseCode();
    if (code < 200 || code >= 300) throw new Error('Dashboard HTTP ' + code + ': ' + response.getContentText().slice(0, 200));
    queue.getRange(row, 4, 1, 3).setValues([[attempts, 'synced', 'Delivered ' + new Date().toISOString()]]);
  } catch (err) {
    queue.getRange(row, 4, 1, 3).setValues([[attempts, 'pending', String(err.message || err).slice(0, 400)]]);
    throw err;
  }
}
function retryNeonBytesSync() {
  const lock = LockService.getScriptLock(); if (!lock.tryLock(1000)) return;
  try {
    const queue = neonQueueSheet_(); if (queue.getLastRow() < 2) return;
    const items = queue.getRange(2, 1, queue.getLastRow() - 1, 6).getValues();
    const started = Date.now(); let attempted = 0;
    for (let i = 0; i < items.length; i++) {
      if (items[i][4] === 'synced') continue;
      if (attempted++ >= 30 || Date.now() - started > 200000) break;
      try { syncNeonBytesQueueRow_(i + 2); } catch (err) { /* status and error are visible in the queue sheet */ }
    }
  } finally { lock.releaseLock(); }
}
function setupNeonBytesTriggers() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone(NB_TIMEZONE);
  neonQueueSheet_();
  ScriptApp.getProjectTriggers().forEach(t => {
    if (['onFormSubmit', 'retryNeonBytesSync'].includes(t.getHandlerFunction())) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('onFormSubmit').forSpreadsheet(ss).onFormSubmit().create();
  ScriptApp.newTrigger('retryNeonBytesSync').timeBased().everyMinutes(5).create();
  console.log('Form submit and retry triggers are ready. Submit a real test response.');
}
function dailyReport() { /* Reserved; your existing script did not send a daily report. */ }
function setupDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'dailyReport') ScriptApp.deleteTrigger(t); });
}
function doPost(e) {
  try {
    const c = neonConfig_(), update = JSON.parse(e.postData.contents);
    if (update.message && update.message.text) {
      const chatId = String(update.message.chat.id);
      if (![c.owner].concat(c.fullMods, c.maskedMods).includes(chatId)) return HtmlService.createHtmlOutput('ok');
      const text = update.message.text.trim(), url = 'https://api.telegram.org/bot' + c.token + '/sendMessage';
      if (/^\/count(?:@\w+)?(?:\s|$)/.test(text)) {
        const dateStr = text.replace(/^\/count(?:@\w+)?/, '').trim();
        if (!dateStr) sendMsg(url, chatId, 'তারিখসহ লিখুন। যেমন:\n/count 29 Jul 2026');
        else {
          const count = countForDate(dateStr);
          sendMsg(url, chatId, count === -1 ? 'তারিখটা বুঝতে পারিনি। যেমন লিখুন: /count 29 Jul 2026' : '📊 ' + dateStr + ' তারিখে মোট ফর্ম : ' + count + ' টি');
        }
      }
    }
  } catch (err) { console.warn('Telegram command could not be processed.'); }
  return HtmlService.createHtmlOutput('ok');
}
function countForDate(dateStr) {
  if (!/^\d{1,2}\s+[A-Za-z]{3}\s+\d{4}$/.test(dateStr)) return -1;
  const target = new Date(dateStr + ' 00:00:00 GMT+0600');
  if (isNaN(target.getTime())) return -1;
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets().find(s => s.getName() !== NB_QUEUE);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const targetStr = Utilities.formatDate(target, NB_TIMEZONE, 'dd MMM yyyy');
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues().filter(r => r[0] instanceof Date && Utilities.formatDate(r[0], NB_TIMEZONE, 'dd MMM yyyy') === targetStr).length;
}
function sendMsg(url, chatId, text) {
  const response = UrlFetchApp.fetch(url, { method: 'post', payload: { chat_id: chatId, text: text }, muteHttpExceptions: true });
  if (response.getResponseCode() >= 300) throw new Error('Telegram HTTP ' + response.getResponseCode());
}
function testMessage() {
  const c = neonConfig_(); if (!c.token) throw new Error('Set TELEGRAM_BOT_TOKEN in Script Properties.');
  sendMsg('https://api.telegram.org/bot' + c.token + '/sendMessage', c.owner, 'টেস্ট মেসেজ ঠিকঠাক এসেছে');
  console.log('Test message sent.');
}
function clearAllStates() {
  // Kept for compatibility. Do not delete Script Properties: they contain connection settings.
  console.log('No transient state to clear. Your configuration and durable retry queue are preserved.');
}
