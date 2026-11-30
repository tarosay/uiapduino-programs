// UIAPduino への書き込み。
//
// 公開プログラムの bin も、限定教材を復号した bin も、ここを通して書き込む。
//
// 通信は tarosay/uiap-hid-web の docs/lib/flasher/rv003usb_webflasher.js をそのまま使う
// （tarosay/scratch3-uiapduino の同梱と同じ内容。MIT。出どころと変更点はファイルの先頭）。
// 機器の探し方・キャンセルの見分け方・開いたままの機器の扱いは、
// uiap-hid-web の HID Graph（hid-graph.html の findBootloader と書き込みボタン）と同じにしてある。
//
// ・書き込みは、利用者がボタンを押したときだけ始める
// ・ページの中で同時に 1 本しか動かさない（書き込み中は全部のボタンを押せなくする）
// ・選ぶ画面には、対象ボードの書き込みモードの番号の機器だけを出す
// ・結果は「完了」「キャンセル」「失敗」を分けて出す

import rv003usb_webflasher from './flasher/rv003usb_webflasher.js';
import { findBoard } from './boards.js';
import { getEnvProblem } from './env-check.js';

// rv003usb_webflasher の step。0〜3 は準備、4 は書き込み、5 は今の中身との照合、6 は起動
const STEP_LABEL = ['準備中', '準備中', '準備中', '準備中', '書き込み中', '確かめています', '起動しています'];

let busy = false;
const controls = new Set();

function refreshAll() {
  for (const c of controls) c.refresh();
}

function setStatus(el, message, kind) {
  el.textContent = message;
  el.className = 'status' + (kind ? ' ' + kind : '');
}

/**
 * 書き込みモードの基板を探す。許可済みなら getDevices() で拾い、無ければ requestDevice() を出す。
 * requestDevice() はクリックの直後でないと SecurityError になるので、ここより前に時間のかかる await を挟まない。
 * @returns {Promise<{device?:HIDDevice, result?:'cancel'|'error', message?:string}>}
 */
async function findBootloader(filter) {
  let device = null;
  try {
    device = (await navigator.hid.getDevices()).find(d =>
      d.vendorId === filter.vendorId && d.productId === filter.productId) || null;
    if (!device) device = (await navigator.hid.requestDevice({ filters: [filter] }))[0] || null;
  } catch (e) {
    if (e && e.name === 'NotFoundError') return { result: 'cancel' };
    if (e && e.name === 'SecurityError') {
      return { result: 'error', message: '機器を選ぶ画面を表示できませんでした。もう一度ボタンを押してください。' };
    }
    console.error('[writer] device lookup failed:', e && e.name);
    return { result: 'error', message: '機器を探せませんでした。' };
  }
  // 選ぶ画面で何も選ばずに閉じたときは、空の一覧が返る
  if (!device) return { result: 'cancel' };
  // 念のため、もう一度番号を確かめる（ほかの機器には送らない）
  if (device.vendorId !== filter.vendorId || device.productId !== filter.productId) {
    return { result: 'error', message: '書き込みモードの UIAPduino ではない機器が選ばれました。' };
  }
  // rv003usb_webflasher は必ず open() を呼ぶので、開いたまま渡すと InvalidStateError になる
  if (device.opened) { try { await device.close(); } catch (_) { /* 閉じられなくても続ける */ } }
  return { device };
}

/**
 * 書き込みボタンと状態表示を作る。
 * @param {{name:string, board:string, bytes:Uint8Array}|null|undefined} program
 *   書き込むもの。null なら押せない（理由を赤で出す）、undefined なら確認中（理由を普通の色で出す）
 * @param {string} [unavailableMessage] program が null のときに出す理由
 * @returns {HTMLElement}
 */
export function createWriteControl(program, unavailableMessage) {
  const wrap = document.createElement('div');
  wrap.className = 'writer';

  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'UIAPduino に書き込む';

  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  wrap.append(button, status);

  const board = program ? findBoard(program.board) : null;
  let reason = '';
  if (!program) reason = unavailableMessage || 'このプログラムは書き込めません。';
  else if (!board) reason = '対象ボードがこのサイトに登録されていないため、書き込めません。';
  else if (!(program.bytes instanceof Uint8Array) || program.bytes.length === 0 || program.bytes.length > board.flashSize) {
    reason = 'プログラムの大きさが対象ボードに合わないため、書き込めません。';
  } else {
    const env = getEnvProblem();
    if (env) reason = env.reason + '（ページの上の注意書きをご覧ください）';
  }

  const control = {
    refresh() { button.disabled = busy || !!reason; },
  };
  controls.add(control);
  // program が undefined のときは「まだ確かめている途中」なので、赤にしない
  if (reason) setStatus(status, reason, program === undefined ? '' : 'err');
  control.refresh();

  button.addEventListener('click', async () => {
    if (busy || reason) return;
    busy = true;
    refreshAll();
    setStatus(status, '機器を探しています…');
    let device = null;
    try {
      const found = await findBootloader(board.bootloader);
      if (found.result === 'cancel') {
        setStatus(status, '機器の選択がキャンセルされました。書き込みはしていません。', 'warn');
        return;
      }
      if (found.result === 'error') {
        setStatus(status, found.message + '書き込みはしていません。', 'err');
        return;
      }
      device = found.device;
      // ⚠ 失敗しても例外は投げず null を返す。true のときだけ成功
      const ok = await rv003usb_webflasher(program.bytes, st => {
        const pct = st.size ? Math.round(st.offset / st.size * 100) : 0;
        setStatus(status, `${STEP_LABEL[st.step] ?? '処理中'} ${pct}%`);
      }, device);
      if (ok === true) {
        device = null;   // 書き込み後、基板はプログラムで動き出す（書き込みモードの機器は消える）
        setStatus(status, `書き込みが完了しました（${program.bytes.length.toLocaleString()} バイト）。UIAPduino がプログラムで動き始めます。`, 'ok');
      } else {
        setStatus(status, '書き込みに失敗しました。USB をつなぎ直し、書き込みモードにしてからもう一度押してください。', 'err');
      }
    } catch (e) {
      console.error('[writer] write failed:', e && e.name);
      setStatus(status, '書き込みに失敗しました。USB をつなぎ直し、書き込みモードにしてからもう一度押してください。', 'err');
    } finally {
      if (device && device.opened) { try { await device.close(); } catch (_) { /* 閉じられなくても続ける */ } }
      busy = false;
      refreshAll();
    }
  });

  return wrap;
}
