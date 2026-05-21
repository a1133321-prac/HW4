/**
 * app.js — 前端核心邏輯
 * 負責：解析輸入、產生任務佇列、控制發送間隔、更新進度條
 */

'use strict';

// ── 全域狀態 ──────────────────────────────────────────────────────────────────
const state = {
  isSending: false,
  taskQueue: [],
  completed: 0,
  succeeded: 0,
  failed: 0,
  batchNo: '',
};

// ── DOM 參考 ──────────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);

const DOM = {
  emailInput:      () => $('email-input'),
  templateList:    () => $('template-list'),
  customSubject:   () => $('custom-subject'),
  customContent:   () => $('custom-content'),
  sendMode:        () => document.querySelector('input[name="send-mode"]:checked'),
  intervalMode:    () => document.querySelector('input[name="interval-mode"]:checked'),
  fixedSec:        () => $('fixed-sec'),
  randMin:         () => $('rand-min'),
  randMax:         () => $('rand-max'),
  startBtn:        () => $('start-btn'),
  stopBtn:         () => $('stop-btn'),
  progressBar:     () => $('progress-bar'),
  progressText:    () => $('progress-text'),
  progressCount:   () => $('progress-count'),
  logContainer:    () => $('log-container'),
  statusBadge:     () => $('status-badge'),
  totalTasks:      () => $('stat-total'),
  succeedTasks:    () => $('stat-success'),
  failedTasks:     () => $('stat-failed'),
  batchNoDisplay:  () => $('batch-no-display'),
  intervalGroup:   () => ({ fixed: $('interval-fixed-group'), rand: $('interval-rand-group') }),
};

// ── 工具函式 ──────────────────────────────────────────────────────────────────

/** 產生 UUID v4 風格的批次編號 */
function generateBatchNo() {
  return 'batch-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9);
}

/** 等待指定毫秒數（Promise 包裝） */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** 計算本次延遲毫秒數 */
function calcDelayMs() {
  const mode = DOM.intervalMode().value;
  if (mode === 'fixed') {
    const sec = parseFloat(DOM.fixedSec().value) || 2;
    return sec * 1000;
  } else {
    const min = parseFloat(DOM.randMin().value) || 1;
    const max = parseFloat(DOM.randMax().value) || 5;
    const sec = min + Math.random() * (max - min);
    return sec * 1000;
  }
}

/** 解析 Textarea 中的 Email 清單（支援換行與逗號分隔） */
function parseEmails(raw) {
  return raw
    .split(/[\n,]+/)
    .map(e => e.trim().toLowerCase())
    .filter(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
}

/** 在即時日誌看板插入一筆紀錄 */
function appendLog(email, templateLabel, success, message, elapsed) {
  const container = DOM.logContainer();
  const row = document.createElement('div');
  row.className = 'log-row ' + (success ? 'log-ok' : 'log-err');
  const time = new Date().toLocaleTimeString('zh-TW', { hour12: false });
  row.innerHTML =
    `<span class="log-time">${time}</span>` +
    `<span class="log-icon">${success ? '✓' : '✗'}</span>` +
    `<span class="log-email">${email}</span>` +
    `<span class="log-tpl">${templateLabel}</span>` +
    `<span class="log-elapsed">${elapsed}ms</span>` +
    `<span class="log-msg">${message}</span>`;
  container.prepend(row);
}

/** 更新進度條與統計數字 */
function updateProgress() {
  const total = state.taskQueue.length;
  const done  = state.completed;
  const pct   = total === 0 ? 0 : Math.round((done / total) * 100);

  DOM.progressBar().style.width   = pct + '%';
  DOM.progressBar().setAttribute('aria-valuenow', pct);
  DOM.progressText().textContent  = pct + '%';
  DOM.progressCount().textContent = `${done} / ${total}`;
  DOM.totalTasks().textContent    = total;
  DOM.succeedTasks().textContent  = state.succeeded;
  DOM.failedTasks().textContent   = state.failed;
}

/** 切換按鈕與狀態標章 */
function setUIState(sending) {
  state.isSending = sending;
  DOM.startBtn().disabled = sending;
  DOM.stopBtn().disabled  = !sending;
  DOM.statusBadge().textContent  = sending ? '⚡ 傳送中' : (state.completed > 0 ? '✓ 已完成' : '待機中');
  DOM.statusBadge().className    = 'badge ' + (sending ? 'badge-sending' : (state.failed > 0 ? 'badge-warn' : 'badge-idle'));
}

// ── 模板載入 ──────────────────────────────────────────────────────────────────

async function loadTemplates() {
  try {
    const res  = await fetch('api/get_templates.php');
    const data = await res.json();
    if (!data.success) throw new Error(data.message);

    const list = DOM.templateList();
    list.innerHTML = '';
    data.templates.forEach(tpl => {
      const opt = document.createElement('option');
      opt.value       = tpl.template_id;
      opt.textContent = (tpl.is_system == 1 ? '【系統】' : '【自訂】') + tpl.mail_subject;
      opt.dataset.subject = tpl.mail_subject;
      list.appendChild(opt);
    });
  } catch (err) {
    console.error('載入模板失敗：', err);
    appendLog('系統', '-', false, '模板載入失敗：' + err.message, 0);
  }
}

// ── 核心：串行非同步任務佇列 ───────────────────────────────────────────────────

async function runQueue() {
  // 逐筆取出任務，確保串行（一筆完成才繼續下一筆）
  for (let i = 0; i < state.taskQueue.length; i++) {
    if (!state.isSending) break;  // 使用者按下停止

    const task     = state.taskQueue[i];
    const t0       = Date.now();

    let payload = {
      batch_no:   state.batchNo,
      email:      task.email,
      template_id: task.template_id,
    };
    // 若 template_id === 0，帶入自訂內容
    if (task.template_id === 0) {
      payload.custom_subject = task.custom_subject;
      payload.custom_content = task.custom_content;
    }

    let success = false;
    let message = '';
    try {
      const res  = await fetch('api/send_mail.php', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(payload),
      });
      const data = await res.json();
      success = data.success;
      message = data.message;
    } catch (err) {
      success = false;
      message = '網路錯誤：' + err.message;
    }

    const elapsed = Date.now() - t0;
    state.completed++;
    success ? state.succeeded++ : state.failed++;

    appendLog(task.email, task.label, success, message, elapsed);
    updateProgress();

    // 最後一筆不需要等待
    if (i < state.taskQueue.length - 1 && state.isSending) {
      const delay = calcDelayMs();
      // 顯示倒數提示
      DOM.statusBadge().textContent = `⏳ 等待 ${(delay / 1000).toFixed(1)}s`;
      await sleep(delay);
      DOM.statusBadge().textContent = '⚡ 傳送中';
    }
  }

  setUIState(false);
}

// ── 開始寄送 ──────────────────────────────────────────────────────────────────

function startSending() {
  // 1. 解析 Email 清單
  const emails = parseEmails(DOM.emailInput().value);
  if (emails.length === 0) {
    alert('請輸入至少一個有效的 Email 地址');
    return;
  }

  // 2. 收集選取的模板
  const selectedOpts = Array.from(DOM.templateList().selectedOptions);
  const customSubject = DOM.customSubject().value.trim();
  const customContent = DOM.customContent().value.trim();

  const templates = [];
  selectedOpts.forEach(opt => {
    templates.push({ id: parseInt(opt.value), label: opt.textContent });
  });
  // 若填寫了自訂內容，加入佇列
  if (customContent) {
    templates.push({
      id: 0,
      label: '【自訂】' + (customSubject || '(無主旨)'),
      custom_subject: customSubject,
      custom_content: customContent,
    });
  }
  if (templates.length === 0) {
    alert('請至少選取一個模板，或填寫自訂郵件內容');
    return;
  }

  // 3. 計算任務上限（≤ 5 封）
  const sendMode = DOM.sendMode().value;
  let tasks = [];

  if (sendMode === 'all') {
    // M × N 任務
    emails.forEach(email => {
      templates.forEach(tpl => {
        tasks.push({
          email,
          template_id:    tpl.id,
          label:          tpl.label,
          custom_subject: tpl.custom_subject || '',
          custom_content: tpl.custom_content || '',
        });
      });
    });
  } else {
    // 隨機：每個 email 配一個隨機模板
    emails.forEach(email => {
      const tpl = templates[Math.floor(Math.random() * templates.length)];
      tasks.push({
        email,
        template_id:    tpl.id,
        label:          tpl.label,
        custom_subject: tpl.custom_subject || '',
        custom_content: tpl.custom_content || '',
      });
    });
  }

  // 硬性上限：5 封
  const HARD_LIMIT = 5;
  if (tasks.length > HARD_LIMIT) {
    if (!confirm(`任務數量（${tasks.length} 封）超出安全上限 ${HARD_LIMIT} 封。\n系統將自動截取前 ${HARD_LIMIT} 筆任務繼續發送。\n\n確認繼續？`)) return;
    tasks = tasks.slice(0, HARD_LIMIT);
  }

  // 4. 初始化狀態
  state.taskQueue = tasks;
  state.completed = 0;
  state.succeeded = 0;
  state.failed    = 0;
  state.batchNo   = generateBatchNo();

  DOM.logContainer().innerHTML = '';
  DOM.batchNoDisplay().textContent = state.batchNo;
  updateProgress();
  setUIState(true);

  // 5. 啟動串行佇列
  runQueue();
}

// ── 停止寄送 ──────────────────────────────────────────────────────────────────

function stopSending() {
  state.isSending = false;
  DOM.statusBadge().textContent = '⚠ 已中止';
  DOM.statusBadge().className   = 'badge badge-warn';
  DOM.startBtn().disabled = false;
  DOM.stopBtn().disabled  = true;
}

// ── 頁面離開保護 ─────────────────────────────────────────────────────────────

window.addEventListener('beforeunload', e => {
  if (state.isSending) {
    e.preventDefault();
    e.returnValue = '郵件寄送尚未完成，確定要離開頁面嗎？';
  }
});

// ── 間隔模式 UI 切換 ─────────────────────────────────────────────────────────

function updateIntervalUI() {
  const mode = document.querySelector('input[name="interval-mode"]:checked').value;
  $('interval-fixed-group').style.display = mode === 'fixed' ? 'flex' : 'none';
  $('interval-rand-group').style.display  = mode === 'random' ? 'flex' : 'none';
}

// ── 初始化 ────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  loadTemplates();

  DOM.startBtn().addEventListener('click', startSending);
  DOM.stopBtn().addEventListener('click',  stopSending);

  document.querySelectorAll('input[name="interval-mode"]').forEach(r => {
    r.addEventListener('change', updateIntervalUI);
  });
  updateIntervalUI();
});
