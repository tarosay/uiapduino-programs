#!/usr/bin/env node
//
// sketches/ に置いたフォルダを、ビルドしてサイトに載せる（管理者の PC で使う）。
//
//   node tools/build.mjs <フォルダ名>            例: node tools/build.mjs example-class
//   node tools/build.mjs sketches/<フォルダ名>
//
// 置き方と .json の書き方は ADMIN.md を参照。処理の順番:
//
//   1. .json を読んで確かめる（ここで止まったときは、何も動かさない）
//   2. フォルダを、リポジトリの外（既定は D:\work\uiapduino-sketches\）へ移動する
//      移動先に同じ名前のフォルダがあるとき:
//        ・移動先のファイルがすべて移動元にもある … 上書きする
//        ・移動先にだけあるファイルがある        … 止めて、その一覧を出す（このツールが作る URL.txt は除く）
//   3. programs の .ino を arduino-cli でビルドし、.bin が Flash に収まるかを確かめる
//   4. type が public  … docs/programs/ に .bin を置き、トップページの一覧（index.json）に登録する
//      type が private … 暗号化して docs/lesson/data/<ID>.json を作り、専用 URL を移動先の URL.txt に書く
//
// コミットはしない。docs/ の変更は、確かめてからコミットする。
//
// 環境変数（ふつうは要らない）:
//   UIAPDUINO_SKETCHES_DIR … 移動先（既定: D:\work\uiapduino-sketches）
//   ARDUINO_CLI            … arduino-cli.exe の場所（既定: Arduino IDE に入っているもの）

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { findBoard } from '../docs/lib/boards.js';
import {
  encryptBundle, decryptBundle, deriveBundleId, sha256Hex, checkInfo, MIN_PASSWORD_LENGTH,
} from '../docs/lib/bundle-crypto.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sketchesDir = path.join(root, 'sketches');
const workDir = path.resolve(process.env.UIAPDUINO_SKETCHES_DIR || 'D:\\work\\uiapduino-sketches');
const programsDir = path.join(root, 'docs', 'programs');
const indexPath = path.join(programsDir, 'index.json');
const lessonDir = path.join(root, 'docs', 'lesson', 'data');
const LESSON_URL = 'https://tarosay.github.io/uiapduino-programs/lesson/';
const URL_FILE = 'URL.txt';

const DEFAULT_BOARD = 'uiapduino-ch32v003';
const MAX_PROGRAMS = 50;
// 公開: .bin はサイトに <sketch>.bin で置くので、URL に使える文字だけ
const PUBLIC_SKETCH = /^[a-z0-9][a-z0-9-]{0,63}$/;
// 非公開: .bin は暗号化の中に入るので、Arduino のスケッチ名として使える文字なら何でもよい
const PRIVATE_SKETCH = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/;
const OPTIONS = /^[a-z0-9_]+=[A-Za-z0-9_.-]+(,[a-z0-9_]+=[A-Za-z0-9_.-]+)*$/;
const TOP_KEYS = ['type', 'password', 'title', 'programs'];
const PROGRAM_KEYS = ['sketch', 'name', 'description', 'board', 'options', 'info'];

let movedTo = null;   // 移動が済んだら、止まったときにどこにあるかを知らせる

function fail(msg) {
  console.error('エラー: ' + msg);
  if (movedTo) console.error(`フォルダは ${movedTo} に移動済みです。直したら sketches/ に戻して、もう一度実行してください。`);
  process.exit(1);
}

function isText(v, max) {
  return typeof v === 'string' && v.trim() !== '' && v.length <= max;
}

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// ── 1. 置いたフォルダと .json を確かめる ────────────────────────────

function resolveSource(arg) {
  if (!arg) fail('使い方: node tools/build.mjs <sketches/ に置いたフォルダ名>');
  const src = /[\\/]/.test(arg) ? path.resolve(arg) : path.join(sketchesDir, arg);
  if (path.dirname(src) !== sketchesDir) fail(`sketches/ の直下のフォルダを指定してください（${src}）`);
  if (!fs.existsSync(src) || !fs.statSync(src).isDirectory()) fail(`フォルダがありません: ${src}`);
  // sketches/ がコミットされない設定になっているか（.gitignore）
  const r = spawnSync('git', ['check-ignore', '-q', src], { cwd: root });
  if (r.status !== 0) fail('sketches/ が .gitignore で除外されていません。コミットされるおそれがあるので止めました。');
  return src;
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
    if (isPublic && !PUBLIC_SKETCH.test(p.sketch)) {
      fail(`${at}の sketch「${p.sketch}」: 公開のプログラムは .bin をこの名前でサイトに置くので、英小文字・数字・ハイフンだけにしてください（例: led-blink）`);
    }
    if (!isPublic && !PRIVATE_SKETCH.test(p.sketch)) fail(`${at}の sketch「${p.sketch}」は .ino のフォルダ名として使えません`);
    if (seen.has(p.sketch)) fail(`sketch「${p.sketch}」が 2 回書いてあります`);
    seen.add(p.sketch);
    const ino = path.join(src, p.sketch, p.sketch + '.ino');
    if (!fs.existsSync(ino)) fail(`${at}: ${path.join(p.sketch, p.sketch + '.ino')} がありません`);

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
      try { info = checkInfo(keys.map(k => [k, p.info[k]]), at); }
      catch { fail(`${at}の info は、見出しも中身も空でない文字で書いてください`); }
    }
    return {
      sketch: p.sketch, name: p.name, description, info, boardId, board,
      fqbn: board.fqbn + (p.options ? ':' + p.options : ''),
    };
  });
  return { isPublic, password: def.password, title: def.title, programs };
}

function readIndex() {
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  if (!index || index.version !== 2 || !Array.isArray(index.groups)) fail('docs/programs/index.json の形が違います');
  return index;
}

/** 公開: ほかのフォルダが同じ名前の .bin を使っていたら止める（サイトでは同じファイルになるため） */
function checkPublicNames(folder, programs) {
  const index = readIndex();
  for (const g of index.groups) {
    if (g.folder === folder) continue;
    for (const q of g.programs) {
      if (programs.some(p => p.sketch === q.sketch)) {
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

function moveOut(src, folder) {
  const dest = path.join(workDir, folder);
  if (isInside(dest, root) || isInside(workDir, root)) fail(`移動先 ${workDir} がリポジトリの中にあります`);
  // 前回の URL.txt。移動先から戻して作り直すときは移動元に、そのまま置き直したときは移動先にある
  const readUrl = dir => {
    const f = path.join(dir, URL_FILE);
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : null;
  };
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
    const bytes = new Uint8Array(fs.readFileSync(binPath));
    // arduino-cli の表示は .init の分だけ少なく出るので、大きさは .bin で判断する
    if (bytes.length === 0 || bytes.length > p.board.flashSize) {
      throw new Error(`${p.sketch} の .bin は ${bytes.length} バイトで、${p.board.label} に書き込める ${p.board.flashSize} バイトを超えています`);
    }
    return bytes;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ── 4. サイトに載せる ─────────────────────────────────────────────

async function publishPublic(folder, def, built) {
  const index = readIndex();
  const group = { folder, title: def.title, programs: [] };
  for (const [i, p] of def.programs.entries()) {
    const bytes = built[i];
    const entry = { sketch: p.sketch, name: p.name };
    if (p.description !== undefined) entry.description = p.description;
    if (p.info.length) entry.info = p.info;
    Object.assign(entry, {
      board: p.boardId, bin: p.sketch + '.bin', size: bytes.length, sha256: await sha256Hex(bytes),
    });
    group.programs.push(entry);
  }

  const at = index.groups.findIndex(g => g.folder === folder);
  const removed = [];
  if (at >= 0) {
    // 前回あって今回なくなったプログラムの .bin を消す
    for (const q of index.groups[at].programs) {
      if (!group.programs.some(p => p.bin === q.bin)) {
        fs.rmSync(path.join(programsDir, q.bin), { force: true });
        removed.push(q.bin);
      }
    }
    index.groups[at] = group;
  } else {
    index.groups.push(group);
  }

  for (const [i, p] of group.programs.entries()) fs.writeFileSync(path.join(programsDir, p.bin), built[i]);
  fs.writeFileSync(indexPath, JSON.stringify(index, null, 2) + '\n');

  console.log(`${at >= 0 ? '置き換えました' : '追加しました'}: ${def.title}（トップページ）`);
  for (const p of group.programs) console.log(`  - ${p.name}（docs/programs/${p.bin}、${p.size} バイト）`);
  for (const b of removed) console.log(`  削除: docs/programs/${b}`);
}

async function publishPrivate(folder, def, built, dest, oldUrl) {
  const bundle = {
    title: def.title,
    programs: def.programs.map((p, i) => ({
      name: p.name, description: p.description, info: p.info, board: p.boardId, bytes: built[i],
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
    if (!q || q.name !== p.name || q.sha256 !== await sha256Hex(p.bytes)) fail('暗号化したものを開き直して確かめたところ、元と合いませんでした');
  }
  // 2. 書き出す内容に、パスワード・フォルダ名・見出し・名前・説明・info が平文で入っていないこと
  const secrets = [def.password, folder, def.title, ...def.programs.flatMap(p => [p.name, p.description, ...p.info.flat()])];
  if (secrets.some(s => typeof s === 'string' && s.length >= 4 && text.includes(s))) {
    fail('書き出す内容に平文が含まれています（書き出しを中止しました）');
  }

  fs.mkdirSync(lessonDir, { recursive: true });
  fs.writeFileSync(path.join(lessonDir, id + '.json'), text);
  const url = `${LESSON_URL}?id=${id}`;
  fs.writeFileSync(path.join(dest, URL_FILE), url + '\n');

  console.log(`書き出しました: docs/lesson/data/${id}.json`);
  console.log(`${def.title}（${bundle.programs.length} 本）`);
  for (const p of bundle.programs) console.log(`  - ${p.name}（${p.bytes.length} バイト）`);
  console.log(`専用 URL: ${url}`);
  console.log(`（${path.join(dest, URL_FILE)} にも書きました）`);

  const m = oldUrl && /[?&]id=([A-Za-z0-9_-]+)/.exec(oldUrl);
  if (m && m[1] !== id && fs.existsSync(path.join(lessonDir, m[1] + '.json'))) {
    console.log(`注意: パスワードが変わったので、URL も変わりました。前の URL のファイル docs/lesson/data/${m[1]}.json が残っていて、`
      + '前のパスワードで開けるままです。要らなければ削除してください。');
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1) fail('使い方: node tools/build.mjs <sketches/ に置いたフォルダ名>');
  const src = resolveSource(args[0]);
  const folder = path.basename(src);
  const def = readDefinition(src, folder);
  if (def.isPublic) checkPublicNames(folder, def.programs);
  const cli = findCli();

  const { dest, oldUrl } = moveOut(src, folder);
  console.log(`移動しました: ${dest}`);

  const built = def.programs.map(p => build(cli, dest, p));
  if (def.isPublic) await publishPublic(folder, def, built);
  else await publishPrivate(folder, def, built, dest, oldUrl);
  console.log('docs/ の変更を確かめてからコミットしてください。');
}

main().catch(e => fail(e && e.message ? e.message : String(e)));
