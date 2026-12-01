// Arduino（C/C++）のソースを、色付けのための部品（トークン）に分ける。
// 先頭から 1 文字ずつ読み、/* … */・//・"…"・'…'・#include などの行・数・キーワード・関数の呼び出しを見分ける。
// HTML の文字列は作らない。表示する側が textContent で入れる（ソースに < や & があっても、そのまま文字として出る）。
// DOM を使わないので Node.js からも呼べる。

// 分け方は Arduino IDE 2 の明るい配色（Light (Arduino)）の色分けに合わせる。
//   keyword  … 型・修飾子など（IDE の storage / support）
//   control  … if・for・return など（IDE の keyword.control）
//   constant … true・HIGH・OUTPUT など（IDE の constant）
const CONTROL = new Set([
  'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue', 'return', 'goto',
  'try', 'catch', 'throw',
]);
const CONSTANTS = new Set([
  'true', 'false', 'nullptr', 'NULL', 'HIGH', 'LOW', 'INPUT', 'OUTPUT', 'INPUT_PULLUP', 'LED_BUILTIN',
]);
const KEYWORDS = new Set([
  // C/C++
  'alignas', 'alignof', 'asm', 'auto', 'bool', 'char', 'class', 'const', 'constexpr', 'const_cast', 'decltype',
  'delete', 'double', 'dynamic_cast', 'enum', 'explicit', 'extern', 'final', 'float', 'friend', 'inline', 'int',
  'long', 'mutable', 'namespace', 'new', 'noexcept', 'operator', 'override', 'private', 'protected', 'public',
  'register', 'reinterpret_cast', 'short', 'signed', 'sizeof', 'static', 'static_assert', 'static_cast',
  'struct', 'template', 'this', 'typedef', 'typename', 'union', 'unsigned', 'using', 'virtual', 'void', 'volatile',
  // 決まった大きさの整数
  'int8_t', 'int16_t', 'int32_t', 'int64_t', 'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t', 'size_t',
  // Arduino
  'boolean', 'byte', 'word', 'String',
]);

const NUMBER = /^(?:0[xX][0-9a-fA-F']+|0[bB][01']+|(?:\d[\d']*(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)[uUlLfF]*/;
const IDENT = /^[A-Za-z_]\w*/;

/**
 * @param {string} code
 * @returns {{type:'plain'|'comment'|'string'|'char'|'preproc'|'number'|'keyword'|'control'|'constant'|'func', text:string}[]}
 */
export function tokenize(code) {
  const out = [];
  const push = (type, text) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.type === type && type === 'plain') last.text += text;
    else out.push({ type, text });
  };
  let i = 0;
  let lineStart = true;      // 行の先頭（空白だけが前にある）
  let afterInclude = false;  // #include の直後なら <…> を文字列として扱う

  while (i < code.length) {
    const c = code[i];
    const rest = code.slice(i, i + 2);

    if (c === '\n') {
      push('plain', c);
      i++;
      lineStart = true;
      afterInclude = false;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      let j = i;
      while (j < code.length && (code[j] === ' ' || code[j] === '\t' || code[j] === '\r')) j++;
      push('plain', code.slice(i, j));
      i = j;
      continue;
    }

    if (rest === '/*') {
      const end = code.indexOf('*/', i + 2);
      const j = end < 0 ? code.length : end + 2;
      push('comment', code.slice(i, j));
      i = j;
      continue;
    }
    if (rest === '//') {
      const end = code.indexOf('\n', i);
      const j = end < 0 ? code.length : end;
      push('comment', code.slice(i, j));
      i = j;
      continue;
    }

    if (c === '"' || c === "'" || (c === '<' && afterInclude)) {
      const close = c === '<' ? '>' : c;
      let j = i + 1;
      while (j < code.length && code[j] !== close && code[j] !== '\n') j += (code[j] === '\\' && c !== '<') ? 2 : 1;
      if (j < code.length && code[j] === close) j++;
      push(c === "'" ? 'char' : 'string', code.slice(i, j));
      i = j;
      lineStart = false;
      afterInclude = false;
      continue;
    }

    if (c === '#' && lineStart) {
      const m = /^#\s*[A-Za-z_]*/.exec(code.slice(i));
      push('preproc', m[0]);
      afterInclude = /include$/.test(m[0]);
      i += m[0].length;
      lineStart = false;
      continue;
    }
    lineStart = false;

    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(code[i + 1] || ''))) {
      const m = NUMBER.exec(code.slice(i));
      const text = m ? m[0] : c;
      push('number', text);
      i += text.length;
      continue;
    }

    const id = IDENT.exec(code.slice(i, i + 256));
    if (id) {
      const word = id[0];
      let j = i + word.length;
      while (j < code.length && (code[j] === ' ' || code[j] === '\t')) j++;
      if (CONTROL.has(word)) push('control', word);
      else if (CONSTANTS.has(word)) push('constant', word);
      else if (KEYWORDS.has(word)) push('keyword', word);
      else if (code[j] === '(') push('func', word);
      else push('plain', word);
      i += word.length;
      continue;
    }

    push('plain', c);
    i++;
  }
  return out;
}
