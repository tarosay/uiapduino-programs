// このブラウザで UIAPduino に書き込めるかを調べ、書き込めないときの注意書きを作る。
//
// 書き込めるかどうかは、ブラウザの名前ではなく「WebHID（navigator.hid）があるか」と
// 「https で開いているか」で決める（tarosay/uiap-hid-web の各ページと同じ）。
// 名前（userAgent）は、案内の文を環境に合わせて変えるためだけに使う。

const SUPPORTED_TEXT = '書き込めるのは、Chrome または Edge（Windows 11・Mac・Linux・Chromebook）と、Android 17 以降の Chrome です。';

function detectEnv() {
  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isFirefox = /Firefox\/|FxiOS/i.test(ua);
  const isSafari = /Safari\//.test(ua) && !/Chrome\/|Chromium\/|CriOS|Edg|OPR\//.test(ua);
  return { isIOS, isAndroid, isFirefox, isSafari };
}

/**
 * 書き込めないときは理由の文を、書き込めるときは null を返す。
 * @returns {null | {reason:string, hint:string}}
 */
export function getEnvProblem() {
  if (!window.isSecureContext) {
    return {
      reason: 'このアドレスでは書き込めません。',
      hint: 'https:// で始まるアドレスで開き直してください。',
    };
  }
  if ('hid' in navigator) return null;

  const env = detectEnv();
  if (env.isIOS) {
    return {
      reason: 'iPhone・iPad では書き込めません。',
      hint: 'パソコンか Chromebook の Chrome または Edge で開いてください。',
    };
  }
  if (env.isAndroid) {
    return {
      reason: 'この Android のブラウザでは書き込めません。',
      // Chrome 158 から、Android 17 以降の Chrome で WebHID が使える
      hint: 'Android で書き込めるのは、Android 17 以降の Chrome です。Chrome を最新の版にしてください。Android 16 以前のときは、パソコンか Chromebook の Chrome または Edge で開いてください。',
    };
  }
  if (env.isFirefox) {
    return { reason: 'Firefox では書き込めません。', hint: 'Chrome か Edge で開き直してください。' };
  }
  if (env.isSafari) {
    return { reason: 'Safari では書き込めません。', hint: 'Chrome か Edge で開き直してください。' };
  }
  return {
    reason: 'このブラウザは WebHID に対応していないため、書き込めません。',
    hint: 'Chrome か Edge で開き直してください。古い版のときは、最新の版にしてください。',
  };
}

/**
 * 書き込めない環境なら、注意書きを target の先頭に入れる。
 * @param {HTMLElement} target
 */
export function showEnvWarning(target) {
  const problem = getEnvProblem();
  if (!problem) return;
  const box = document.createElement('div');
  box.className = 'env-warn';
  box.setAttribute('role', 'note');
  const title = document.createElement('strong');
  title.textContent = '⚠ ' + problem.reason;
  const hint = document.createElement('p');
  hint.textContent = problem.hint;
  const list = document.createElement('p');
  list.textContent = SUPPORTED_TEXT;
  box.append(title, hint, list);
  target.prepend(box);
}
