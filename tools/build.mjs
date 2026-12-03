#!/usr/bin/env node
//
// sketches/ に置いたフォルダを、ビルドしてサイトに載せる（管理者の PC で使う）。
//
//   node tools/build.mjs                         sketches/ にあるフォルダを全部、1 つずつ処理する
//   node tools/build.mjs <フォルダ名>            例: node tools/build.mjs example-class
//   node tools/build.mjs sketches/<フォルダ名>
//
// フォルダ名だけを付けたときは、まず sketches/ を探し、無ければ移動先（D:\work\uiapduino-sketches\）を探す。
// 移動先にあるフォルダは、動かさずにその場でビルドする（一度処理したフォルダを直して作り直すとき）。
// 移動先のフォルダは、場所で指定してもよい（例: node tools/build.mjs D:\work\uiapduino-sketches\hidgraph）。
// フォルダ名を付けないときに処理するのは、sketches/ にあるフォルダだけ。
//
// あるフォルダが止まっても、ほかのフォルダは続ける。最後に、止まったフォルダとその場所をまとめて出す。
//
// 置き方と .json の書き方は ADMIN.md を参照。処理の順番:
//
//   1. .json を読んで確かめる（ここで止まったときは、何も動かさない）
//   2. フォルダを、リポジトリの外（既定は D:\work\uiapduino-sketches\）へ移動する
//      エクスプローラーがフォルダをつかんでいて動かせないときは、そのフォルダか sketches/ を開いている
//      エクスプローラーのウィンドウを閉じて、やり直す
//      移動先に同じ名前のフォルダがあるとき:
//        ・移動先のファイルがすべて移動元にもある … 上書きする
//        ・移動先にだけあるファイルがある        … 止めて、その一覧を出す（このツールが作る URL.txt は除く）
//   3. programs の .ino を arduino-cli でビルドし、.bin が Flash に収まるかを確かめる
//      "bin" を書いたプログラムはビルドせず、用意した .bin をそのまま使う（Flash に収まるかは同じく確かめる）
//   4. type が public  … docs/programs/ に .bin を置き、トップページの一覧（index.json）に登録する
//      type が private … 暗号化して docs/open/data/<ID>.json を作り、専用 URL を移動先の URL.txt に書く
//
// コミットはしない。docs/ の変更は、確かめてからコミットする。
//
// 環境変数（ふつうは要らない）:
//   UIAPDUINO_SKETCHES_DIR … 移動先（既定: D:\work\uiapduino-sketches）
//   ARDUINO_CLI            … arduino-cli.exe の場所（既定: Arduino IDE に入っているもの）
//   UIAPDUINO_SITE_URL     … サイトのトップの URL（既定: git の origin から作る GitHub Pages の URL。非公開の専用 URL に使う）

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { findBoard } from '../docs/lib/boards.js';
import {
  encryptBundle, decryptBundle, deriveBundleId, sha256Hex, checkInfo, httpUrl, MIN_PASSWORD_LENGTH, SOURCE_NAME,
} from '../docs/lib/bundle-crypto.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sketchesDir = path.join(root, 'sketches');
const workDir = path.resolve(process.env.UIAPDUINO_SKETCHES_DIR || 'D:\\work\\uiapduino-sketches');
const programsDir = path.join(root, 'docs', 'programs');
const indexPath = path.join(programsDir, 'index.json');
const openDir = path.join(root, 'docs', 'open', 'data');
const URL_FILE = 'URL.txt';

const DEFAULT_BOARD = 'uiapduino-ch32v003';
const MAX_PROGRAMS = 50;
// sketch（.ino のフォルダ名）に使える文字。Arduino のスケッチ名に使える文字で、URL にもそのまま使える。
// 公開では .bin をサイトに <sketch>.bin で置く。非公開では .bin は暗号化の中に入る。
const SKETCH = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/;
const OPTIONS = /^[a-z0-9_]+=[A-Za-z0-9_.-]+(,[a-z0-9_]+=[A-Za-z0-9_.-]+)*$/;
const TOP_KEYS = ['type', 'password', 'title', 'subtitle', 'image', 'sourceOpen', 'programs'];
// "image"（公開のトップページの行に出す写真）に使えるファイル
const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const PROGRAM_KEYS = ['sketch', 'name', 'description', 'board', 'options', 'info', 'source', 'bin'];
// "bin"（用意した .bin のファイル名。外側のフォルダから数え、下のフォルダは / で区切る）の 1 段分
const BIN_PART = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
// "source": true のとき、暗号化の中に入れるソースの拡張子
const SOURCE_EXT = /\.(ino|h|hpp|c|cpp)$/;

let movedTo = null;   // 移動が済んだら、止まったときにどこにあるかを知らせる（フォルダごとに戻す）

/** そのフォルダの処理を止める。ほかのフォルダは続ける（main が受け止める） */
class BuildStop extends Error {}

function fail(msg) {
  throw new BuildStop(msg);
}

function isText(v, max) {
  return typeof v === 'string' && v.trim() !== '' && v.length <= max;
}

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// ── 1. 置いたフォルダと .json を確かめる ────────────────────────────

const isDir = p => fs.existsSync(p) && fs.statSync(p).isDirectory();

/**
 * 処理するフォルダを決める。
 * @returns {{src:string, inWork:boolean}} inWork が true なら、移動先にあるフォルダ（動かさずにビルドする）
 */
function resolveSource(arg) {
  if (!arg) fail('使い方: node tools/build.mjs <sketches/ に置いたフォルダ名>');
  if (workDir === root || isInside(workDir, root)) fail(`移動先 ${workDir} がリポジトリの中にあります`);
  let src;
  if (/[\\/]/.test(arg)) {
    src = path.resolve(arg);
    const parent = path.dirname(src);
    if (parent !== sketchesDir && parent !== workDir) {
      fail(`sketches/ か ${workDir} の直下のフォルダを指定してください（${src}）`);
    }
  } else {
    // sketches/ を先に探す。無ければ移動先を探す
    src = path.join(sketchesDir, arg);
    if (!isDir(src) && isDir(path.join(workDir, arg))) src = path.join(workDir, arg);
  }
  if (!isDir(src)) fail(`フォルダがありません: ${src}`);
  if (path.dirname(src) === workDir) return { src, inWork: true };
  // sketches/ がコミットされない設定になっているか（.gitignore）
  const r = spawnSync('git', ['check-ignore', '-q', src], { cwd: root });
  if (r.status !== 0) fail('sketches/ が .gitignore で除外されていません。コミットされるおそれがあるので止めました。');
  return { src, inWork: false };
}

/**
 * .json の中で、それぞれのオブジェクトのキーが書かれた順を集める。
 * JSON.parse のオブジェクトは、"2" のような数字だけのキーを先頭に並べ替えてしまうため、
 * info を「書いた順」に出すにはこれが要る。文法の確認は先に JSON.parse で済ませてある前提。
 * @returns {WeakMap<object, string[]>}
 */
function keyOrder(text, value) {
  const order = new WeakMap();
  let i = 0;
  const ws = () => { while (/\s/.test(text[i])) i++; };
  const str = () => {
    const start = i;
    i++;
    while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    i++;
    return JSON.parse(text.slice(start, i));
  };
  const walk = v => {
    ws();
    if (text[i] === '{') {
      i++;
      const keys = [];
      ws();
      if (text[i] === '}') { i++; } else {
        for (;;) {
          ws();
          const k = str();
          keys.push(k);
          ws(); i++;               // :
          walk(v[k]);
          ws();
          if (text[i++] === '}') break;   // , か }
        }
      }
      order.set(v, keys);
    } else if (text[i] === '[') {
      i++;
      ws();
      if (text[i] === ']') { i++; } else {
        for (let n = 0; ; n++) {
          walk(v[n]);
          ws();
          if (text[i++] === ']') break;
        }
      }
    } else if (text[i] === '"') {
      str();
    } else {
      while (i < text.length && !/[\s,\]}]/.test(text[i])) i++;
    }
  };
  walk(value);
  return order;
}

function readDefinition(src, folder) {
  const jsonPath = path.join(src, folder + '.json');
  if (!fs.existsSync(jsonPath)) fail(`${folder}.json がありません（フォルダと同じ名前の .json を置いてください）`);
  let def;
  try { def = JSON.parse(fs.readFileSync(jsonPath, 'utf8').replace(/^\uFEFF/, '')); }
  catch (e) { fail(`${folder}.json を読めません: ${e.message}`); }
  if (!def || typeof def !== 'object' || Array.isArray(def)) fail(`${folder}.json の形が違います`);
  const order = keyOrder(fs.readFileSync(jsonPath, 'utf8').replace(/^\uFEFF/, ''), def);

  for (const k of Object.keys(def)) {
    if (!TOP_KEYS.includes(k)) fail(`${folder}.json に知らない項目「${k}」があります（書ける項目: ${TOP_KEYS.join(', ')}）`);
  }
  if (def.type !== 'public' && def.type !== 'private') fail('type には "public"（公開）か "private"（非公開）を書いてください');
  const isPublic = def.type === 'public';

  if (isPublic) {
    if (def.password !== undefined) fail('type が "public" なのに password が書いてあります。非公開にするなら type を "private" にしてください');
  } else {
    if (typeof def.password !== 'string' || def.password.normalize('NFC').length < MIN_PASSWORD_LENGTH) {
      fail(`type が "private" のときは、password を ${MIN_PASSWORD_LENGTH} 文字以上で書いてください`);
    }
  }
  if (!isText(def.title, 200)) fail('title を書いてください');
  if (def.subtitle !== undefined && !isText(def.subtitle, 200)) fail('subtitle（見出しの下の小さな説明）は、空でない文字で書いてください');
  if (def.sourceOpen !== undefined && typeof def.sourceOpen !== 'boolean') {
    fail('sourceOpen（スケッチソースを最初から表示する）は、true か false で書いてください');
  }
  let image = null;
  if (def.image !== undefined) {
    // 写真はトップページの一覧（公開のまとまりだけが並ぶ）に出すもの
    if (!isPublic) fail('image は公開（type が "public"）のときだけ書けます。非公開のまとまりはトップページの一覧に出ないためです');
    if (typeof def.image !== 'string' || !/^[A-Za-z0-9_.-]+$/.test(def.image) || !IMAGE_EXT.test(def.image)) {
      fail('image には、フォルダの中に置いた写真のファイル名（.jpg .jpeg .png .webp。英数字と _ . - だけ）を書いてください');
    }
    const imgPath = path.join(src, def.image);
    if (!fs.existsSync(imgPath) || !fs.statSync(imgPath).isFile()) fail(`image の写真 ${def.image} がフォルダにありません`);
    if (fs.statSync(imgPath).size > MAX_IMAGE_BYTES) fail(`image の写真 ${def.image} が大きすぎます（2 MB まで）`);
    if (!/^[A-Za-z0-9_.-]+$/.test(folder)) fail('image を使うときは、フォルダ名を英数字と _ . - だけにしてください（写真をこの名前でサイトに置くため）');
    image = def.image;
  }
  if (!Array.isArray(def.programs) || def.programs.length === 0 || def.programs.length > MAX_PROGRAMS) {
    fail(`programs に 1〜${MAX_PROGRAMS} 本のプログラムを書いてください`);
  }

  const seen = new Set();
  const programs = def.programs.map((p, i) => {
    const at = `programs の ${i + 1} 本目`;
    if (!p || typeof p !== 'object' || Array.isArray(p)) fail(`${at}の形が違います`);
    for (const k of Object.keys(p)) {
      if (!PROGRAM_KEYS.includes(k)) fail(`${at}に知らない項目「${k}」があります（書ける項目: ${PROGRAM_KEYS.join(', ')}）`);
    }
    if (typeof p.sketch !== 'string' || p.sketch === '') fail(`${at}に sketch（.ino のフォルダ名）を書いてください`);
    if (!SKETCH.test(p.sketch)) {
      fail(`${at}の sketch「${p.sketch}」: 英数字と _ . - だけにしてください（先頭は英数字）`);
    }
    // 大文字と小文字だけが違う名前も同じとみなす（Windows では同じフォルダ・同じ .bin になるため）
    if (seen.has(p.sketch.toLowerCase())) fail(`sketch「${p.sketch}」が 2 回書いてあります（大文字と小文字の違いは区別しません）`);
    seen.add(p.sketch.toLowerCase());
    if (p.source !== undefined && typeof p.source !== 'boolean') fail(`${at}の source は true か false で書いてください`);

    // "bin" を書いたプログラムは、ビルドせずにその .bin を使う
    let bin = null;
    if (p.bin !== undefined) {
      if (typeof p.bin !== 'string' || !/\.bin$/i.test(p.bin) || !p.bin.split('/').every(s => BIN_PART.test(s))) {
        fail(`${at}の bin は、.json と同じフォルダから数えた .bin のファイル名で書いてください（例: "${p.sketch}.bin"。下のフォルダは / で区切る。英数字と _ . - だけ）`);
      }
      const binPath = path.join(src, ...p.bin.split('/'));
      if (!isInside(binPath, src) || !fs.existsSync(binPath) || !fs.statSync(binPath).isFile()) {
        fail(`${at}の bin に書いた ${p.bin} がフォルダにありません`);
      }
      if (p.options !== undefined) fail(`${at}: bin を書いたプログラムはビルドしないので、options は使いません。options を消してください`);
      bin = p.bin;
    }
    // .ino はビルドするとき、またはソースを見せるときに要る
    if (bin === null || p.source === true) {
      const ino = path.join(src, p.sketch, p.sketch + '.ino');
      if (!fs.existsSync(ino)) {
        fail(`${at}: ${path.join(p.sketch, p.sketch + '.ino')} がありません${bin !== null ? '（"source": true でソースを見せるには、.ino のフォルダが要ります）' : ''}`);
      }
    }

    if (!isText(p.name, 200)) fail(`${at}に name を書いてください`);
    let description;
    if (p.description !== undefined) {
      if (typeof p.description !== 'string' || p.description.length > 4000) fail(`${at}の description は文字列で書いてください`);
      if (p.description.trim() !== '') description = p.description;
    }
    const boardId = p.board === undefined ? DEFAULT_BOARD : p.board;
    const board = findBoard(boardId);
    if (!board) fail(`${at}の board「${boardId}」はこのサイトに登録されていません（docs/lib/boards.js）`);
    if (p.options !== undefined && (typeof p.options !== 'string' || !OPTIONS.test(p.options))) {
      fail(`${at}の options は arduino-cli と同じ書き方にしてください（例: "usb=nousb,opt=oslto"）`);
    }
    let info = [];
    if (p.info !== undefined) {
      if (!p.info || typeof p.info !== 'object' || Array.isArray(p.info)) fail(`${at}の info は { "見出し": "中身" } の形で書いてください`);
      const keys = order.get(p.info);
      if (new Set(keys).size !== keys.length) fail(`${at}の info に、同じ見出しが 2 回書いてあります`);
      // 中身は文字か、リンクにするときは { "text": 出す文字, "url": URL }
      const pairs = keys.map(k => {
        const v = p.info[k];
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          const extra = Object.keys(v).filter(x => x !== 'text' && x !== 'url');
          if (extra.length) fail(`${at}の info「${k}」に知らない項目「${extra[0]}」があります（書ける項目: text, url）`);
          if (!isText(v.text, 1000)) fail(`${at}の info「${k}」の text（出す文字）を書いてください`);
          if (!httpUrl(v.url)) fail(`${at}の info「${k}」の url は https:// か http:// で始まる URL にしてください`);
          return [k, v.text, v.url];
        }
        return [k, v];
      });
      try { info = checkInfo(pairs, at); }
      catch { fail(`${at}の info は、見出しも中身も空でない文字で書いてください（リンクにするときは { "text": …, "url": … }）`); }
    }
    return {
      sketch: p.sketch, name: p.name, description, info, boardId, board,
      fqbn: board.fqbn + (p.options ? ':' + p.options : ''),
      source: p.source === true,
      bin,
    };
  });
  if (def.sourceOpen === true && !programs.some(p => p.source)) {
    fail('sourceOpen が true ですが、"source": true のプログラムがありません');
  }
  return { isPublic, password: def.password, title: def.title, subtitle: def.subtitle, image, sourceOpen: def.sourceOpen === true, programs };
}

function readIndex() {
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  if (!index || index.version !== 2 || !Array.isArray(index.groups)) fail('docs/programs/index.json の形が違います');
  return index;
}

/** 公開: ほかのフォルダが同じ名前の .bin を使っていたら止める（サイトでは同じファイルになるため。大文字と小文字の違いは区別しない） */
function checkPublicNames(folder, programs) {
  const index = readIndex();
  for (const g of index.groups) {
    if (g.folder === folder) continue;
    for (const q of g.programs) {
      if (programs.some(p => p.sketch.toLowerCase() === q.sketch.toLowerCase())) {
        fail(`sketch「${q.sketch}」は、ほかのフォルダ「${g.folder}」（${g.title}）ですでに使われています。別の名前にしてください`);
      }
    }
  }
}

// ── 2. リポジトリの外へ移動する ───────────────────────────────────

function listEntries(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    out.push({ rel: path.relative(base, full), dir: e.isDirectory() });
    if (e.isDirectory()) listEntries(full, base, out);
  }
  return out;
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * src か、その上のフォルダ（sketches/）を開いているエクスプローラーのウィンドウを閉じる（Windows だけ）。
 * エクスプローラーがフォルダをつかんでいると、フォルダを移動できないため。
 * @returns {string[]} 閉じたウィンドウの場所
 */
function closeExplorerWindows(src) {
  if (process.platform !== 'win32') return [];
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$src = $env:UIAP_SRC; $parent = $env:UIAP_PARENT
foreach ($w in @((New-Object -ComObject Shell.Application).Windows())) {
  $p = $null
  try { $p = $w.Document.Folder.Self.Path } catch {}
  if (-not $p) { continue }
  if ($p -ieq $parent -or $p -ieq $src -or $p.StartsWith($src + '\\', [StringComparison]::OrdinalIgnoreCase)) {
    $w.Quit()
    $p
  }
}`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    env: { ...process.env, UIAP_SRC: src, UIAP_PARENT: path.dirname(src) },
  });
  return (r.stdout || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
}

/**
 * フォルダを動かせるか、名前を一度変えて戻して確かめる。
 * 動かせないときはエクスプローラーのウィンドウを閉じて、何度かやり直す。
 */
function ensureMovable(src) {
  const probe = src + '.moving-check';
  let closed = false;
  for (let i = 0; i < 6; i++) {
    try {
      fs.renameSync(src, probe);
      fs.renameSync(probe, src);
      return;
    } catch (e) {
      if (fs.existsSync(probe) && !fs.existsSync(src)) fs.renameSync(probe, src);
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
    }
    if (!closed) {
      closed = true;
      for (const p of closeExplorerWindows(src)) console.log(`エクスプローラーのウィンドウを閉じました: ${p}`);
    }
    sleep(500);
  }
  fail(`フォルダ ${src} を移動できません。ほかのプログラムがこのフォルダかその中のファイルを開いています（エディター、ターミナルなど）。閉じてから、もう一度実行してください。`);
}

/** 前回の URL.txt（非公開のとき、ツールが書いたもの） */
/**
 * 非公開のページ（open/）の URL を決める。fork したリポジトリでは、その fork の GitHub Pages になる。
 * UIAPDUINO_SITE_URL があればそれを使い、無ければ git の origin（github.com/<名前>/<リポジトリ>）から作る。
 */
function openPageUrl() {
  let site = process.env.UIAPDUINO_SITE_URL;
  if (site) {
    if (!/^https:\/\/[^\s?#]+$/.test(site)) fail('UIAPDUINO_SITE_URL は https:// で始まるサイトのトップの URL にしてください');
    if (!site.endsWith('/')) site += '/';
    return site + 'open/';
  }
  const r = spawnSync('git', ['remote', 'get-url', 'origin'], { cwd: root, encoding: 'utf8' });
  const origin = r.status === 0 ? r.stdout.trim() : '';
  // git@github.com:<名前>/<リポジトリ>.git ・ https://github.com/<名前>/<リポジトリ>(.git) ・ ssh://git@github.com/<名前>/<リポジトリ>.git
  const m = /^(?:git@github\.com:|(?:https|ssh):\/\/(?:[^@/]+@)?github\.com\/)([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(origin);
  if (!m) {
    fail(`git の origin から GitHub Pages の URL を決められません（origin: ${origin || 'なし'}）。`
      + '環境変数 UIAPDUINO_SITE_URL にサイトのトップの URL を書いてください（例: https://<名前>.github.io/uiapduino-programs/）');
  }
  const owner = m[1].toLowerCase();
  const repo = m[2];
  // <名前>.github.io という名前のリポジトリは、サイトのトップがそのまま https://<名前>.github.io/ になる
  const top = repo.toLowerCase() === `${owner}.github.io` ? `https://${owner}.github.io/` : `https://${owner}.github.io/${repo}/`;
  return top + 'open/';
}

function readUrl(dir) {
  const f = path.join(dir, URL_FILE);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : null;
}

function moveOut(src, folder) {
  const dest = path.join(workDir, folder);
  if (isInside(dest, root) || isInside(workDir, root)) fail(`移動先 ${workDir} がリポジトリの中にあります`);
  ensureMovable(src);
  // 前回の URL.txt。移動先から戻して作り直すときは移動元に、そのまま置き直したときは移動先にある
  let oldUrl = readUrl(src);

  if (fs.existsSync(dest)) {
    const extra = [];
    for (const e of listEntries(dest)) {
      if (e.rel === URL_FILE) continue;
      const s = path.join(src, e.rel);
      if (!fs.existsSync(s) || fs.statSync(s).isDirectory() !== e.dir) extra.push(e.rel + (e.dir ? path.sep : ''));
    }
    if (extra.length) {
      fail(`移動先 ${dest} に、移動元に無いファイルがあります。上書きすると食い違うので止めました。\n`
        + extra.map(x => '  - ' + x).join('\n'));
    }
    oldUrl = oldUrl || readUrl(dest);
    fs.cpSync(src, dest, { recursive: true, force: true });
    fs.rmSync(src, { recursive: true, force: true });
  } else {
    fs.mkdirSync(workDir, { recursive: true });
    try {
      fs.renameSync(src, dest);
    } catch (e) {
      if (e.code !== 'EXDEV') throw e;
      fs.cpSync(src, dest, { recursive: true });
      fs.rmSync(src, { recursive: true, force: true });
    }
  }
  movedTo = dest;
  return { dest, oldUrl };
}

// ── 3. ビルドする ──────────────────────────────────────────────────

function findCli() {
  const cli = process.env.ARDUINO_CLI
    || path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Arduino IDE', 'resources', 'app', 'lib', 'backend', 'resources', 'arduino-cli.exe');
  if (!fs.existsSync(cli)) fail(`arduino-cli が見つかりません: ${cli}（環境変数 ARDUINO_CLI で場所を指定できます）`);
  return cli;
}

function build(cli, dest, p) {
  // sketch.yaml があると arduino-cli が別の経路でボードを探して失敗することがあるので、
  // スケッチを一時フォルダに写し、sketch.yaml を除いてビルドする（置いたファイルには手を付けない）
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uiapduino-build-'));
  try {
    const sketchDir = path.join(tmp, 'src', p.sketch);
    const outDir = path.join(tmp, 'out');
    fs.cpSync(path.join(dest, p.sketch), sketchDir, {
      recursive: true,
      filter: s => path.basename(s) !== 'sketch.yaml',
    });
    const args = ['compile', '--fqbn', p.fqbn, '--output-dir', outDir];
    const config = path.join(os.homedir(), '.arduinoIDE', 'arduino-cli.yaml');
    if (fs.existsSync(config)) args.push('--config-file', config);
    args.push(sketchDir);

    console.log(`ビルド中: ${p.sketch}（${p.fqbn}）`);
    const r = spawnSync(cli, args, { encoding: 'utf8' });
    if (r.status !== 0) {
      process.stderr.write((r.stdout || '') + (r.stderr || ''));
      throw new Error(`${p.sketch} のビルドに失敗しました`);
    }
    const binPath = path.join(outDir, p.sketch + '.ino.bin');
    if (!fs.existsSync(binPath)) throw new Error(`${p.sketch} の .bin ができていません`);
    // arduino-cli の表示は .init の分だけ少なく出るので、大きさは .bin で判断する
    return checkBinSize(p, new Uint8Array(fs.readFileSync(binPath)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** .bin が空でなく、ボードの Flash に収まるかを確かめる */
function checkBinSize(p, bytes) {
  if (bytes.length === 0) throw new Error(`${p.sketch} の .bin が 0 バイトです`);
  if (bytes.length > p.board.flashSize) {
    throw new Error(`${p.sketch} の .bin は ${bytes.length} バイトで、${p.board.label} に書き込める ${p.board.flashSize} バイトを超えています`);
  }
  return bytes;
}

/** "bin" を書いたプログラム: ビルドせず、用意した .bin を読む */
function readBin(dest, p) {
  console.log(`用意した .bin を使います: ${p.sketch}（${p.bin}）`);
  if (p.source) console.log('  ソースからはビルドしていません。ページに出すソースと .bin が合っているかは確かめていません');
  return checkBinSize(p, new Uint8Array(fs.readFileSync(path.join(dest, ...p.bin.split('/')))));
}

/**
 * スケッチのフォルダから、ソース（.ino .h .hpp .c .cpp）を読む。下のフォルダ（src/ など）も含める。
 * 並びは Arduino IDE と同じく、メインの .ino が先頭、残りは名前順。
 * @returns {{name:string, text:string}[]} name はスケッチのフォルダからの相対パス（区切りは /）
 */
function readSources(dest, p) {
  const dir = path.join(dest, p.sketch);
  const main = p.sketch + '.ino';
  const dec = new TextDecoder('utf-8', { fatal: true });
  const files = listEntries(dir)
    .filter(e => !e.dir && SOURCE_EXT.test(e.rel))
    .map(e => e.rel.split(path.sep).join('/'));
  const rest = files.filter(n => n !== main).sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0);
  return [main, ...rest].map(name => {
    if (!SOURCE_NAME.test(name)) fail(`${p.sketch} のソース「${name}」: ファイル名は英数字と _ . - だけにしてください`);
    let text;
    try { text = dec.decode(fs.readFileSync(path.join(dir, ...name.split('/')))); }
    catch { fail(`${p.sketch} のソース「${name}」を UTF-8 として読めません`); }
    return { name, text: text.replace(/^﻿/, '') };
  });
}

// ── 4. サイトに載せる ─────────────────────────────────────────────

async function publishPublic(folder, def, built, dest) {
  const index = readIndex();
  const group = { folder, title: def.title, programs: [] };
  if (def.subtitle) group.subtitle = def.subtitle;
  // スケッチソースを最初から表示する（書いたときだけ）
  if (def.sourceOpen) group.sourceOpen = true;
  // 写真（書いたときだけ）。docs/programs/<フォルダ名>.<拡張子> に置く
  if (def.image) group.image = folder + path.extname(def.image).toLowerCase();
  const srcTexts = [];   // "source": true のプログラムのソース（docs/programs/<sketch>.src.json に書く中身）
  for (const [i, p] of def.programs.entries()) {
    const bytes = built[i];
    const entry = { sketch: p.sketch, name: p.name };
    if (p.description !== undefined) entry.description = p.description;
    if (p.info.length) entry.info = p.info;
    Object.assign(entry, {
      board: p.boardId, bin: p.sketch + '.bin', size: bytes.length, sha256: await sha256Hex(bytes),
    });
    let srcText = null;
    if (p.source) {
      // 公開なので暗号化しない。ページは記録した SHA-256 と合うときだけ出す
      srcText = JSON.stringify({ sources: readSources(dest, p) }, null, 2) + '\n';
      entry.src = p.sketch + '.src.json';
      entry.srcSha256 = await sha256Hex(new TextEncoder().encode(srcText));
    }
    srcTexts.push(srcText);
    group.programs.push(entry);
  }

  const at = index.groups.findIndex(g => g.folder === folder);
  const removed = [];
  if (at >= 0) {
    // 前回あって今回なくなった .bin・ソース・写真のファイルを消す
    const keep = new Set(group.programs.flatMap(p => [p.bin, p.src].filter(Boolean)));
    if (group.image) keep.add(group.image);
    const old = index.groups[at];
    for (const f of [old.image, ...old.programs.flatMap(q => [q.bin, q.src])]) {
      if (typeof f !== 'string' || keep.has(f) || !/^[A-Za-z0-9._-]+$/.test(f)) continue;
      fs.rmSync(path.join(programsDir, f), { force: true });
      removed.push(f);
    }
    index.groups[at] = group;
  } else {
    index.groups.push(group);
  }

  for (const [i, p] of group.programs.entries()) {
    fs.writeFileSync(path.join(programsDir, p.bin), built[i]);
    if (p.src) fs.writeFileSync(path.join(programsDir, p.src), srcTexts[i]);
  }
  if (group.image) fs.copyFileSync(path.join(dest, def.image), path.join(programsDir, group.image));
  fs.writeFileSync(indexPath, JSON.stringify(index, null, 2) + '\n');

  console.log(`${at >= 0 ? '置き換えました' : '追加しました'}: ${def.title}（トップページ）`);
  if (group.image) console.log(`  写真: docs/programs/${group.image}`);
  for (const p of group.programs) {
    console.log(`  - ${p.name}（docs/programs/${p.bin}、${p.size} バイト${p.src ? `、ソース docs/programs/${p.src}` : ''}）`);
  }
  for (const b of removed) console.log(`  削除: docs/programs/${b}`);
}

async function publishPrivate(folder, def, built, dest, oldUrl, openUrl) {
  const bundle = {
    title: def.title,
    subtitle: def.subtitle,
    sourceOpen: def.sourceOpen,
    programs: def.programs.map((p, i) => ({
      name: p.name, description: p.description, info: p.info, board: p.boardId, bytes: built[i],
      sources: p.source ? readSources(dest, p) : undefined,
    })),
  };
  console.log('暗号化しています…');
  const id = await deriveBundleId(folder, def.password);
  const out = await encryptBundle(bundle, def.password, id);
  const text = JSON.stringify(out, null, 2) + '\n';

  // 書き出す前の確認
  // 1. 同じパスワードで開けて、bin が元と 1 バイトも違わないこと
  const back = await decryptBundle(JSON.parse(text), def.password, id);
  for (const [i, p] of bundle.programs.entries()) {
    const q = back.programs[i];
    if (!q || q.name !== p.name || q.sha256 !== await sha256Hex(p.bytes)
      || JSON.stringify(q.sources) !== JSON.stringify(p.sources)) {
      fail('暗号化したものを開き直して確かめたところ、元と合いませんでした');
    }
  }
  // 2. 書き出す内容に、パスワード・フォルダ名・見出し・名前・説明・info が平文で入っていないこと
  const secrets = [def.password, folder, def.title, def.subtitle, ...def.programs.flatMap(p => [p.name, p.description, ...p.info.flat()])];
  if (secrets.some(s => typeof s === 'string' && s.length >= 4 && text.includes(s))) {
    fail('書き出す内容に平文が含まれています（書き出しを中止しました）');
  }

  fs.mkdirSync(openDir, { recursive: true });
  fs.writeFileSync(path.join(openDir, id + '.json'), text);
  const url = `${openUrl}?id=${id}`;
  fs.writeFileSync(path.join(dest, URL_FILE), url + '\n');

  console.log(`書き出しました: docs/open/data/${id}.json`);
  console.log(`${def.title}（${bundle.programs.length} 本）`);
  for (const p of bundle.programs) {
    console.log(`  - ${p.name}（${p.bytes.length} バイト${p.sources ? `、ソース ${p.sources.length} ファイル` : ''}）`);
  }
  console.log(`専用 URL: ${url}`);
  console.log(`（${path.join(dest, URL_FILE)} にも書きました）`);

  const m = oldUrl && /[?&]id=([A-Za-z0-9_-]+)/.exec(oldUrl);
  if (m && m[1] !== id && fs.existsSync(path.join(openDir, m[1] + '.json'))) {
    console.log(`注意: パスワードが変わったので、URL も変わりました。前の URL のファイル docs/open/data/${m[1]}.json が残っていて、`
      + '前のパスワードで開けるままです。要らなければ削除してください。');
  }
}

/** フォルダ 1 つ分を処理する */
async function buildOne(arg) {
  movedTo = null;
  const { src, inWork } = resolveSource(arg);
  if (inWork) movedTo = src;
  const folder = path.basename(src);
  const def = readDefinition(src, folder);
  if (def.isPublic) checkPublicNames(folder, def.programs);
  // arduino-cli は、ビルドするプログラムがあるときだけ要る
  const cli = def.programs.some(p => p.bin === null) ? findCli() : null;
  // 非公開の専用 URL は、このリポジトリ（fork なら fork）の GitHub Pages にする。決められなければ動かす前に止める
  const openUrl = def.isPublic ? null : openPageUrl();

  let dest, oldUrl;
  if (inWork) {
    // 移動先にあるフォルダは、動かさずにその場でビルドする
    dest = src;
    oldUrl = readUrl(src);
    console.log(`移動先にあるフォルダをビルドします: ${dest}`);
  } else {
    ({ dest, oldUrl } = moveOut(src, folder));
    console.log(`移動しました: ${dest}`);
  }

  const built = def.programs.map(p => p.bin !== null ? readBin(dest, p) : build(cli, dest, p));
  if (def.isPublic) await publishPublic(folder, def, built, dest);
  else await publishPrivate(folder, def, built, dest, oldUrl, openUrl);
}

/** sketches/ の直下にあるフォルダの名前（名前順） */
function listSketchFolders() {
  if (!fs.existsSync(sketchesDir)) return [];
  return fs.readdirSync(sketchesDir, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.name.startsWith('.'))
    .map(e => e.name)
    .sort((a, b) => a.localeCompare(b));
}

async function main() {
  // フォルダ名を付けなければ、sketches/ にあるフォルダを全部、1 つずつ処理する
  const args = process.argv.slice(2);
  const targets = args.length ? args : listSketchFolders();
  if (targets.length === 0) {
    console.log('sketches/ にフォルダがありません。');
    return;
  }

  const results = [];
  for (const arg of targets) {
    if (targets.length > 1) console.log(`\n=== ${arg} ===`);
    try {
      await buildOne(arg);
      results.push({ arg, ok: true });
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      console.error('エラー: ' + msg);
      const where = movedTo || path.join(sketchesDir, path.basename(arg));
      if (movedTo) console.error(`フォルダは ${movedTo} にあります。そこで直して、もう一度実行してください（sketches/ に戻さなくてもかまいません）。`);
      results.push({ arg, ok: false, msg, where });
    }
  }

  if (targets.length > 1) {
    console.log('\n=== まとめ ===');
    for (const r of results) {
      if (r.ok) console.log(`  できた:   ${r.arg}`);
      else console.log(`  止まった: ${r.arg}（${r.msg.split('\n')[0]}）\n            フォルダの場所: ${r.where}`);
    }
  }
  if (results.some(r => r.ok)) console.log('docs/ の変更を確かめてからコミットしてください。');
  if (results.some(r => !r.ok)) process.exitCode = 1;
}

main().catch(e => {
  console.error('エラー: ' + (e && e.message ? e.message : String(e)));
  process.exitCode = 1;
});
