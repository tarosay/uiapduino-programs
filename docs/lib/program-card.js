// プログラム 1 本分の表示（名前・info・説明・対象ボード・書き込みボタン）。
// 公開一覧と限定教材のページで共通に使う。
// 中身はすべて textContent で入れる（データに HTML が入っていても、そのまま文字として出す）。

import { findBoard } from './boards.js';
import { createWriteControl } from './writer.js';
import { httpUrl } from './bundle-crypto.js';

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * @param {{name:string, description?:string, info?:([string,string]|[string,string,string])[], board:string}} entry 表示する内容
 *   info は .json に書いた「見出しと中身の組」を、書いた順に並べたもの。
 *   3 つ目に URL があるときは、中身の文字をその URL へのリンクにする
 * @param {{name:string, board:string, bytes:Uint8Array}|null} program 書き込むもの（まだ無いときは null）
 * @param {string} [unavailableMessage]
 */
export function createProgramCard(entry, program, unavailableMessage) {
  const card = el('article', 'program');
  card.append(el('h3', '', entry.name));

  if (Array.isArray(entry.info) && entry.info.length) {
    const info = el('dl', 'info');
    for (const [label, value, url] of entry.info) {
      const dd = el('dd');
      const href = url === undefined ? null : httpUrl(url);
      if (href) {
        // 別のタブで開く。開いた先に、このページの URL（#password= を含むことがある）を渡さない
        const a = el('a', '', value);
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        dd.append(a);
      } else {
        dd.textContent = value;
      }
      info.append(el('dt', '', label), dd);
    }
    card.append(info);
  }
  if (typeof entry.description === 'string' && entry.description.trim() !== '') {
    card.append(el('p', 'description', entry.description));
  }

  const dl = el('dl');
  const board = findBoard(entry.board);
  dl.append(el('dt', '', '対象ボード'), el('dd', '', board ? board.label : `未対応のボード（${entry.board}）`));
  card.append(dl);

  const slot = el('div', 'writer-slot');
  slot.append(createWriteControl(program, unavailableMessage));
  card.append(slot);

  /** あとから書き込むもの（検証が済んだ bin）を差し替える */
  card.setProgram = (p, message) => {
    slot.replaceChildren(createWriteControl(p, message));
  };
  return card;
}

/** 書き込みの手順（両方のページで同じものを出す） */
export function createHowTo() {
  const box = el('details', 'howto');
  box.append(el('summary', '', '書き込みの手順'));
  const ol = el('ol');
  for (const t of [
    'パソコンの Chrome か Edge で、このページを開きます。',
    'UIAPduino のボタンを押したまま、データ通信できる USB ケーブルでパソコンにつなぎ、すぐにボタンを離します（書き込みモード）。',
    '書き込みたいプログラムの「UIAPduino に書き込む」を押します。',
    '機器を選ぶ画面が出たら「32V003」を選んで「接続」を押します。',
    '「書き込みが完了しました」と出たら終わりです。UIAPduino がプログラムで動き始めます。',
  ]) ol.append(el('li', '', t));
  box.append(ol);
  return box;
}
