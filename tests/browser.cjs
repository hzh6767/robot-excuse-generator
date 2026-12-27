// Run a throwaway copy of the real static page in Chrome. No npm dependencies.
'use strict';

const { spawnSync } = require('node:child_process');
const { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const chrome = process.env.CHROME_BIN ||
  (process.env.GITHUB_ACTIONS && process.platform === 'linux' ? 'google-chrome' : '');
if (!chrome) {
  console.log('Browser tests skipped. Set CHROME_BIN to a Chrome or Chromium executable to run them.');
  process.exit(0);
}

async function exercise() {
  const $ = (selector) => {
    const element = document.querySelector(selector);
    if (!element) throw new Error('Missing element ' + selector);
    return element;
  };
  const click = (selector) => $(selector).click();
  const enter = (selector, value, event = 'input') => {
    const el = $(selector);
    el.value = value;
    el.dispatchEvent(new Event(event, { bubbles: true }));
  };
  let passed = 0;
  const check = (ok, message) => {
    if (!ok) throw new Error('Check ' + (passed + 1) + ' failed. ' + message);
    passed++;
  };
  const draw = () => click('#generate');
  const content = () => $('#excuse').textContent;
  const status = () => $('#status').textContent;
  const info = () => $('#diagnostics').textContent;
  const rows = () => [...document.querySelectorAll('#log article')];
  const active = () => [...document.querySelectorAll('.recall[aria-current=true]')];
  const stub = writeText => Object.defineProperty(navigator, 'clipboard', {value: {writeText}, configurable: true});
  const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
  const initial = content();
  check($('#copy').disabled && $('#clear').disabled && !rows().length, 'initial state');
  enter('#task', '  ');
  draw();
  const first = content();
  const diagnostics = info();
  check(first.startsWith('关于“这件事”') && first.endsWith('。'), 'fallback and exact body text');
  check(diagnostics.includes('今天要交') && diagnostics.includes('办公室'), 'defaults');
  check(rows().length === 1 && active().length === 1 && !document.querySelector('.empty'), 'first log');
  enter('#task', '  写 <b>周报</b>  ');
  enter('#urgency', 'high', 'change');
  enter('#context', 'space', 'change');
  draw();
  const second = content();
  check(second.includes('写 <b>周报</b>') && !document.querySelector('#log b'), 'literal text');
  check(info().includes('现在就要') && info().includes('太空站'), 'diagnostics reflect choices');
  enter('#task', '未提交的草稿');
  rows()[1].querySelector('.recall').click();
  check(content() === first && info() === diagnostics && status().includes('回看'), 'original data restored');
  check(active().length === 1 && rows()[1].contains(active()[0]) && rows().length === 2, 'mark one log without adding a row');
  check($('#task').value === '未提交的草稿' && $('#context').value === 'space' && document.activeElement === $('#copy'), 'draft and focus');
  let written = '';
  stub(async text => { written = text; });
  click('#copy');
  await flush();
  check(written === first && status() === '已复制', 'copy recalled result');
  rows()[0].querySelector('button:not(.recall)').click();
  await flush();
  check(written === second && status().includes('回看') && $('#log [role=status]').textContent === '已复制', 'log copy leaves preview intact');
  stub(() => Promise.reject(new Error('denied')));
  click('#copy');
  await flush();
  check(getSelection().toString() === first && status().includes('已选中'), 'fallback and clipboard text agree');
  check(!$('#log [role=status]').textContent, 'previous copy feedback removed');
  rows()[0].querySelector('button:not(.recall)').click();
  await flush();
  check(getSelection().toString() === second && $('#log [role=status]').textContent.includes('已选中'), 'select correct history message');
  let reject;
  stub(() => new Promise((_, fail) => { reject = fail; }));
  click('#copy');
  click('#clear');
  reject(new Error('late'));
  await flush();
  check(!rows().length && $('#clear').disabled && !$('#copy').disabled && content() === first, 'clear keeps result');
  check(status().includes('回看') && document.activeElement === $('#task'), 'stale failure ignored');
  enter('#task', 'W'.repeat(80));
  for (let i = 0; i < 40; i++) draw();
  check(rows().length === 6 && active().length === 1, 'cap six entries');
  const texts = rows().map(row => row.querySelector('p').textContent);
  check(new Set(texts).size === 6 && texts[0] === content(), 'no duplicate visible logs');
  check(document.documentElement.scrollWidth <= document.documentElement.clientWidth, 'long task fits');
  let resolve;
  stub(() => new Promise(done => { resolve = done; }));
  click('#copy');
  check(typeof $('#excuse-form').reset === 'function', 'form controls preserve the native reset method');
  click('#reset-all');
  resolve();
  await flush();
  check(content() === initial && status() === '待机中' && $('#copy').disabled, 'late success ignored after reset');
  check(!rows().length && !$('#task').value && $('#clear').disabled, 'full reset');
  check($('#context').value === 'office' && $('#urgency').value === 'mid', 'restore default options');
  return passed;
}

async function report() {
  try {
    const n = await exercise();
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth + 1) {
      throw new Error('Page overflow. Width ' + root.clientWidth + ' content ' + root.scrollWidth);
    }
    if (window.firstPageError) throw new Error(window.firstPageError);
    window.parent.document.body.textContent = 'Checks passed ' + n + ' at ' + window.innerWidth;
  } catch (err) {
    window.parent.document.body.textContent = 'Check failure ' + encodeURIComponent(err.stack || err.message);
  }
}

const root = join(__dirname, '..');
const temp = mkdtempSync(join(tmpdir(), 'static-ui-'));
try {
  for (const file of ["app.js","style.css"]) {
    copyFileSync(join(root, file), join(temp, file));
  }
  const entry = join(temp, 'index.html');
  const html = readFileSync(join(root, 'index.html'), 'utf8')
    .replace('<head>', () => '<head><script>addEventListener("error", e => { window.firstPageError ||= e.message || "Script error"; });</script>')
    .replace('</body>', () => '<script>' + exercise + '\nwindow.addEventListener(\'load\', ' + report + ', { once: true });</script></body>');
  for (const width of [320,768,1280]) {
    // A desktop Chrome window may silently clamp 320px to 500px. A same-origin
    // inline frame gives the page the requested CSS viewport, even on a laptop.
    const escaped = html.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
    const frame = '<!doctype html><meta charset="utf-8"><body><iframe width="' +
      width + '" height="900" srcdoc="' + escaped + '"></iframe></body>';
    writeFileSync(entry, width < 500 ? frame : html);
    const result = spawnSync(chrome, [
      '--headless', '--window-size=' + width + ',900', '--no-first-run', '--disable-background-networking', '--disable-sync',
      '--user-data-dir=' + join(temp, 'profile-' + width), '--dump-dom', pathToFileURL(entry).href,
    ], { encoding: 'utf8', timeout: 45000, maxBuffer: 8 * 1024 * 1024 });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('Chrome exited early. ' + result.stderr.slice(-800));
    const output = result.stdout.match(/<body[^>]*>Checks passed (\d+) at (\d+)\s*<\/body>/);
    if (!output) {
      const error = result.stdout.match(/<body[^>]*>Check failure ([^<]*)<\/body>/);
      throw new Error(error ? decodeURIComponent(error[1].trim()) : 'No test result from Chrome');
    }
    if (Number(output[2]) !== width) {
      throw new Error('Expected viewport ' + width + 'px but got ' + output[2] + 'px');
    }
    console.log('Browser checks passed ' + output[1] + ' at ' + output[2] + 'px');
  }
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
