// 書き込める対象ボードの一覧。
//
// 公開プログラム（programs/index.json）と限定教材（暗号化した中身）の `board` には、
// ここにある ID だけを書ける。知らない ID のプログラムは、書き込みボタンを押せない。
//
// bootloader は、書き込みモードの基板が名乗る USB の番号。
// 書き込みでは、この番号の機器だけを選ぶ画面に出す（ほかの機器には送らない）。
//
// UIAPduino の書き込みモード（ボタンを押したまま USB をつなぎ、すぐ離す）は 1209:B803。
// rv003usb ブートローダで、tarosay/uiap-hid-web・tarosay/scratch3-uiapduino と同じ。

export const BOARDS = Object.freeze({
  'uiapduino-ch32v003': Object.freeze({
    label: 'UIAPduino（CH32V003）',
    flashSize: 16384,
    // ビルドに使う arduino-cli のボード（tools/build.mjs が使う）。.json の options は、この後ろに付ける
    fqbn: 'UIAP_HID:ch32v:CH32V003',
    bootloader: Object.freeze({ vendorId: 0x1209, productId: 0xB803 }),
  }),
});

export function findBoard(id) {
  return Object.prototype.hasOwnProperty.call(BOARDS, id) ? BOARDS[id] : null;
}
