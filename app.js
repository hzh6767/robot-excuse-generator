const TASK_FALLBACK = '这件事';
const pieces = {
  low: ['进入了低功耗模式', '正在等待合适的灵感窗口', '把优先级误判成了装饰性标签'],
  mid: ['触发了跨部门同步延迟', '在自动备份里找到了一个更旧的版本', '被日历提醒的提醒给提醒忘了'],
  high: ['启动了紧急但非常有礼貌的重试流程', '检测到时间线存在轻微的平行宇宙偏移', '为了避免造成更大影响而谨慎地没有开始']
};
const places = {
  home: '家里的 Wi-Fi 正在和微波炉协商', office: '办公室的打印机进入了哲学思考', space: '太空站的重力把截止日期推远了 4.2 厘米', cafe: '咖啡店的背景音乐把时间线混成了爵士乐'
};
const endings = ['我会在系统重新获得勇气后第一时间处理。', '目前没有数据证明这不是一个合理的决定。', '请把这次延迟视为一次免费的流程优化。'];
function pick(array) { return array[Math.floor(Math.random() * array.length)]; }
function cleanTaskValue(value) { return String(value ?? '').trim() || TASK_FALLBACK; }
function buildExcuse(cleanTask, urgency, context, recent = []) {
  const level = typeof urgency === 'string' && Object.hasOwn(pieces, urgency) ? urgency : 'mid';
  const location = typeof context === 'string' && Object.hasOwn(places, context) ? context : 'office';
  const candidates = pieces[level].flatMap(piece => endings.map(ending =>
    `关于“${cleanTask}”：我原本准备立刻完成，但${piece}，而且${places[location]}。${ending}`
  ));
  const seen = new Set(recent.slice(0, candidates.length - 1));
  return pick(candidates.filter(line => !seen.has(line)));
}
function rollConfidence() { return 61 + Math.floor(Math.random() * 36); }
function addLog(target, text, confidence, cleanTask) {
  const empty = target.querySelector('.empty');
  if (empty) empty.remove();
  const entry = document.createElement('article');
  const heading = document.createElement('strong');
  const message = document.createElement('p');
  entry.className = 'log-entry';
  heading.textContent = `${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })} · 任务：${cleanTask} · 置信度：${confidence}%`;
  message.textContent = text;
  entry.append(heading, message);
  target.prepend(entry);
  while (target.children.length > 6) target.lastElementChild.remove();
  return entry;
}

async function copyText(text, source, isCurrent) {
  try {
    await navigator.clipboard.writeText(text);
    return isCurrent() ? '已复制' : '';
  } catch {
    if (!isCurrent()) return '';
    // 在禁止剪贴板访问的页面保留选区，方便手机长按或键盘复制。
    const selection = window.getSelection?.();
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(source);
      selection.removeAllRanges();
      selection.addRange(range);
      if (selection.toString() === text) return '已选中，请手动复制';
    }
    return '请手动选择文本';
  }
}

// 浏览器直接打开 index.html 时走这段；Node 下只导出纯函数供测试使用。
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { pieces, places, endings, pick, cleanTaskValue, buildExcuse, rollConfidence, addLog, copyText, TASK_FALLBACK };
}

if (typeof document !== 'undefined' && document.querySelector('#excuse-form')) {
  const $ = (selector) => document.querySelector(selector);
  const task = $('#task');
  const excuse = $('#excuse');
  const status = $('#status');
  const diagnostics = $('#diagnostics');
  const log = $('#log');
  let latest = '';
  let copyRequest = 0;
  const initial = { text: excuse.textContent, state: status.textContent, info: diagnostics.textContent };
  let stateLabel = initial.state;

  function resetFeedback() {
    copyRequest++;
    status.textContent = stateLabel;
    for (const item of log.querySelectorAll('[role=status]')) item.textContent = '';
  }

  function display(item, recalled) {
    latest = item.text;
    stateLabel = recalled ? '已回看 · 保留原置信度' : '已生成 · 仅供甩锅';
    resetFeedback();
    excuse.textContent = latest;
    diagnostics.textContent = item.context + ' · ' + item.urgency + ' · 置信度 ' + item.confidence + '% · 证据链暂无';
    $('#copy').disabled = false;
    for (const button of log.querySelectorAll('.recall')) button.removeAttribute('aria-current');
  }

  async function copyEntry(text, source, feedback) {
    resetFeedback();
    const request = copyRequest;
    const message = await copyText(text, source, () => request === copyRequest);
    if (message && request === copyRequest) feedback.textContent = message;
  }

  $('#excuse-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const cleanTask = cleanTaskValue(task.value);
    const urgency = $('#urgency');
    const context = $('#context');
    const recent = Array.from(log.querySelectorAll('.log-entry p'), p => p.textContent);
    if (latest && !recent.includes(latest)) recent.unshift(latest);
    const item = {
      text: buildExcuse(cleanTask, urgency.value, context.value, recent),
      confidence: rollConfidence(),
      urgency: urgency.selectedOptions[0]?.textContent || '今天要交',
      context: context.selectedOptions[0]?.textContent || '办公室'
    };
    display(item, false);
    const entry = addLog(log, item.text, item.confidence, cleanTask);
    entry.querySelector('strong').append(` · ${item.urgency} · ${item.context}`);
    const recall = document.createElement('button');
    recall.type = 'button';
    recall.className = 'quiet recall';
    recall.textContent = '回看';
    recall.setAttribute('aria-label', `回看${cleanTask}的借口`);
    recall.setAttribute('aria-current', 'true');
    recall.addEventListener('click', () => {
      display(item, true);
      recall.setAttribute('aria-current', 'true');
      $('#copy').focus();
    });
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'quiet';
    button.textContent = '复制这条';
    button.setAttribute('aria-label', `复制这条借口：${cleanTask}`);
    const feedback = document.createElement('span');
    feedback.setAttribute('role', 'status');
    const message = entry.querySelector('p');
    button.addEventListener('click', () => copyEntry(message.textContent, message, feedback));
    entry.append(recall, button, feedback);
    $('#clear').disabled = false;
  });

  $('#copy').addEventListener('click', () => {
    if (latest) copyEntry(latest, excuse, status);
  });

  function clearLog() {
    resetFeedback();
    $('#clear').disabled = true;
    task.focus();
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '生成结果会出现在这里。';
    log.replaceChildren(empty);
  }

  $('#clear').addEventListener('click', clearLog);
  $('#reset-all').addEventListener('click', () => {
    $('#excuse-form').reset();
    task.value = '';
    latest = '';
    stateLabel = initial.state;
    excuse.textContent = initial.text;
    diagnostics.textContent = initial.info;
    $('#copy').disabled = true;
    clearLog();
  });
}
