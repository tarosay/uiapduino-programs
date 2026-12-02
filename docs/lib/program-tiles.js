// プログラムをタイルにして並べ、その下にスケッチソースの欄を 1 つ置く。
// パスワード付きのページ（open/）と、公開のまとまりのページ（group/）で共通に使う。
//
// ソースのあるタイルを選ぶと（書き込みボタンを押したときも）、ソースの欄がそのプログラムに切り替わる。
// 最初は、ソースのある先頭のタイルを選んでおく。ソースのあるプログラムが 1 本もなければ、欄は出さない。
// ソースの欄は、最初は閉じている（options.sourceOpen が true なら開いている）。

import { createProgramCard } from './program-card.js';
import { createSourceViewer } from './source-viewer.js';

/**
 * @param {HTMLElement} box 並べる場所
 * @param {{entry:object, program?:object|null, message?:string, sources?:{name:string,text:string}[]}[]} list
 *   entry は表示する内容（createProgramCard と同じ）。program は書き込むもの（後から card.setProgram で入れてもよい）
 * @param {{sourceOpen?:boolean}} [options] sourceOpen が true なら、スケッチソースを最初から表示する
 * @returns {HTMLElement[]} タイル（list と同じ順）
 */
export function appendProgramTiles(box, list, { sourceOpen = false } = {}) {
  const tiles = document.createElement('div');
  tiles.className = 'tiles';
  box.append(tiles);

  const viewer = list.some(x => x.sources) ? createSourceViewer({ open: sourceOpen }) : null;
  const cards = [];
  const choose = (card, x) => {
    for (const c of cards) {
      c.classList.toggle('selected', c === card);
      if (c.tabIndex === 0) c.setAttribute('aria-current', String(c === card));
    }
    viewer.setProgram(x.entry.name, x.sources);
  };

  for (const x of list) {
    const card = createProgramCard(x.entry, x.program, x.message);
    cards.push(card);
    tiles.append(card);
    if (!viewer || !x.sources) continue;
    card.classList.add('selectable');
    card.tabIndex = 0;
    card.setAttribute('aria-label', x.entry.name + '（選ぶとソースを切り替えます）');
    // 書き込みボタンを押したときも、そのタイルを選ぶ
    card.addEventListener('click', () => choose(card, x));
    card.addEventListener('keydown', e => {
      if (e.target !== card || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      choose(card, x);
    });
  }
  if (viewer) {
    box.append(viewer.element);
    const first = list.findIndex(x => x.sources);
    choose(cards[first], list[first]);
  }
  return cards;
}
