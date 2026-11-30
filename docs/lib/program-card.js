// プログラム 1 本分の表示（名前・説明・対象ボード・利用条件・書き込みボタン）。
// 公開一覧と限定教材のページで共通に使う。
// 中身はすべて textContent で入れる（データに HTML が入っていても、そのまま文字として出す）。

import { findBoard } from './boards.js';
import { createWriteControl } from './writer.js';

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * @param {{name:string, description:string, terms:string, board:string}} info 表示する内容
 * @param {{name:string, board:string, bytes:Uint8Array}|null} program 書き込むもの（まだ無いときは null）
 * @param {string} [unavailableMessage]
 */
export function createProgramCard(info, program, unavailableMessage) {
  const card = el('article', 'program');
  card.append(el('h3', '', info.name));
  card.append(el('p', 'description', info.description));

  const dl = el('dl');
  const board = findBoard(info.board);
  dl.append(el('dt', '', '対象ボード'), el('dd', '', board ? board.label : `未対応のボード（${info.board}）`));
  dl.append(el('dt', '', '利用条件'), el('dd', 'terms', info.terms));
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
