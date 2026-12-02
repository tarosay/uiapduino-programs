// スケッチのソースの表示（ファイルごとのタブ・表示／非表示・コピー・ZIP ダウンロード）。
// 表示／非表示は、ボタンのほか、タブのダブルクリックでも切り替える。
// 作りは uiap-hid-web の HID Graph の「スケッチソース」に合わせている。
// ページに 1 つだけ置き、setProgram で出すプログラムを切り替える。
// 中身はすべて textContent で入れる（ソースに < や & があっても、そのまま文字として出す）。

import { tokenize } from './highlight.js';
import { createZip } from './zip.js';

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function render(code, text) {
  const frag = document.createDocumentFragment();
  for (const t of tokenize(text)) {
    if (t.type === 'plain') frag.append(t.text);
    else frag.append(el('span', 'sk-' + t.type, t.text));
  }
  code.replaceChildren(frag);
}

/**
 * @param {{open?:boolean}} [options] open が true なら、最初からソースを表示しておく
 * @returns {{element:HTMLElement, setProgram:(name:string, sources:{name:string,text:string}[]) => void}}
 *   sources の先頭はメインの .ino
 */
export function createSourceViewer({ open = false } = {}) {
  let sources = [];
  let sketch = '';
  let active = 0;
  let visible = open;
  let tabButtons = [];

  const box = el('div', 'src');
  const heading = el('h3', '', 'スケッチソース');
  box.append(heading);
  const wrap = el('div', 'src-wrap');
  const bar = el('div', 'src-bar');
  const tabs = el('div', 'src-tabs');
  tabs.setAttribute('role', 'tablist');
  const actions = el('div', 'src-actions');
  const copyBtn = el('button', 'src-btn', 'コピー');
  const zipBtn = el('button', 'src-btn', 'ZIPダウンロード');
  const toggleBtn = el('button', 'src-btn', visible ? '非表示' : '表示');
  for (const b of [copyBtn, zipBtn, toggleBtn]) b.type = 'button';
  toggleBtn.setAttribute('aria-expanded', String(visible));
  actions.append(copyBtn, zipBtn, toggleBtn);
  bar.append(tabs, actions);

  const pre = el('pre', 'src-code');
  const code = el('code');
  pre.append(code);
  pre.hidden = !visible;
  wrap.append(bar, pre);
  box.append(wrap);

  function select(i) {
    active = i;
    tabButtons.forEach((b, j) => {
      b.classList.toggle('active', j === i);
      b.setAttribute('aria-selected', String(j === i));
    });
    if (visible) render(code, sources[i].text);
  }

  /** 出すプログラムを切り替える。開いている／閉じている状態はそのままで、タブは先頭に戻す */
  function setProgram(name, list) {
    sources = list;
    sketch = list[0].name.replace(/\.ino$/, '');
    heading.textContent = 'スケッチソース — ' + name;
    tabButtons = list.map((s, i) => {
      const b = el('button', 'src-tab', s.name);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.addEventListener('click', () => select(i));
      // タブをダブルクリックしても、表示／非表示を切り替える
      b.addEventListener('dblclick', toggle);
      return b;
    });
    tabs.replaceChildren(...tabButtons);
    tabs.scrollLeft = 0;
    pre.scrollTop = 0;
    select(0);
  }

  function toggle() {
    visible = !visible;
    if (visible) render(code, sources[active].text);
    pre.hidden = !visible;
    toggleBtn.textContent = visible ? '非表示' : '表示';
    toggleBtn.setAttribute('aria-expanded', String(visible));
  }
  toggleBtn.addEventListener('click', toggle);

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(sources[active].text);
      copyBtn.textContent = 'コピー済!';
    } catch {
      copyBtn.textContent = 'コピーできません';
    }
    setTimeout(() => { copyBtn.textContent = 'コピー'; }, 1500);
  });

  zipBtn.addEventListener('click', () => {
    const zip = createZip(sources.map(s => ({ path: sketch + '/' + s.name, data: s.text })));
    const url = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = sketch + '.zip';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });

  return { element: box, setProgram };
}
