#!/usr/bin/env node
//
// 限定教材を暗号化して docs/lesson/data/<ID>.json を作る（管理者の PC で使う）。
//
//   node tools/encrypt-bundle.mjs <教材の定義.json>              … 新しい ID で作る
//   node tools/encrypt-bundle.mjs <教材の定義.json> --id <ID>    … 同じ URL のまま作り直す
//
// パスワードは、実行したあとに端末で入力する（画面に出ない・2 回入力）。
// コマンドの引数・環境変数・ファイルでは受け取らない（履歴やログに残さないため）。
//
// 教材の定義（JSON）の例は ADMIN.md を参照。定義と .bin は、このリポジトリの外に置くこと。
// リポジトリの中にあると、うっかりコミットして平文を公開してしまうので、このツールは止まる。
//
// 暗号化の方式は docs/lib/bundle-crypto.js（ブラウザの復号と同じファイル）。

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  encryptBundle, decryptBundle, newBundleId, sha256Hex,
  ID_PATTERN, MIN_PASSWORD_LENGTH,
} from '../docs/lib/bundle-crypto.js';
import { findBoard } from '../docs/lib/boards.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs', 'lesson', 'data');
const SITE_URL = 'https://tarosay.github.io/uiapduino-programs/lesson/';

function fail(msg) {
  console.error('エラー: ' + msg);
  process.exit(1);
}

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** 画面に出さずに 1 行読む。端末でなければ受け付けない。 */
function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
      reject(new Error('パスワードは端末（PowerShell など）で入力してください。パイプやリダイレクトでは受け付けません。'));
      return;
    }
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let buf = '';
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write('\n');
    };
    const onData = chunk => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') { cleanup(); resolve(buf); return; }
        if (ch === '\u0003' || ch === '\u001b') { cleanup(); reject(new Error('中止しました')); return; }
        if (ch === '\u0008' || ch === '\u007f') { buf = Array.from(buf).slice(0, -1).join(''); continue; }
        if (ch < ' ') continue;
        buf += ch;
      }
    };
    stdin.on('data', onData);
  });
}

function parseArgs(argv) {
  const args = { src: null, id: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--id') args.id = argv[++i];
    else if (a.startsWith('-')) fail(`知らないオプションです: ${a}`);
    else if (!args.src) args.src = a;
    else fail('教材の定義ファイルは 1 つだけ指定してください');
  }
  if (!args.src) fail('使い方: node tools/encrypt-bundle.mjs <教材の定義.json> [--id <ID>]');
  return args;
}

/** 教材の定義を読み、bin を読み込んだ形にする。 */
function loadSource(srcPath) {
  const src = path.resolve(srcPath);
  if (isInside(src, root)) fail('教材の定義がリポジトリの中にあります。リポジトリの外（例: D:\\work\\lessons\\...）に置いてください。');
  let def;
  try { def = JSON.parse(fs.readFileSync(src, 'utf8')); }
  catch (e) { fail(`教材の定義を読めません: ${e.message}`); }
  if (!def || !Array.isArray(def.programs) || def.programs.length === 0) fail('programs に 1 本以上書いてください');

  const base = path.dirname(src);
  const programs = def.programs.map((p, i) => {
    const at = `programs[${i}]`;
    for (const k of ['name', 'description', 'terms', 'board', 'bin']) {
      if (typeof p[k] !== 'string' || p[k].trim() === '') fail(`${at}.${k} がありません`);
    }
    const board = findBoard(p.board);
    if (!board) fail(`${at}.board「${p.board}」はこのサイトに登録されていません（docs/lib/boards.js）`);
    const binPath = path.resolve(base, p.bin);
    if (isInside(binPath, root)) fail(`${at}.bin がリポジトリの中にあります。リポジトリの外に置いてください。`);
    let bytes;
    try { bytes = new Uint8Array(fs.readFileSync(binPath)); }
    catch (e) { fail(`${at}.bin を読めません: ${e.message}`); }
    if (bytes.length === 0 || bytes.length > board.flashSize) {
      fail(`${at}.bin の大きさ ${bytes.length} バイトは、${board.label} に書き込める範囲（${board.flashSize} バイトまで）を外れています`);
    }
    return { name: p.name, description: p.description, terms: p.terms, board: p.board, bytes };
  });
  return { title: def.title, programs };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.id !== null && !ID_PATTERN.test(args.id || '')) fail('--id の形が違います');
  const bundle = loadSource(args.src);

  const id = args.id || newBundleId();
  const outPath = path.join(outDir, id + '.json');
  if (!args.id && fs.existsSync(outPath)) fail('同じ ID のファイルがあります。もう一度実行してください。');
  if (args.id && !fs.existsSync(outPath)) fail(`--id ${args.id} のファイルが docs/lesson/data にありません`);

  let password;
  try {
    password = await promptHidden(`パスワード（${MIN_PASSWORD_LENGTH} 文字以上）: `);
    if (password.length < MIN_PASSWORD_LENGTH) fail(`パスワードは ${MIN_PASSWORD_LENGTH} 文字以上にしてください`);
    const again = await promptHidden('もう一度: ');
    if (again !== password) fail('2 回の入力が一致しません');
  } catch (e) {
    fail(e.message);
  }

  const out = await encryptBundle(bundle, password, id);
  const text = JSON.stringify(out, null, 2) + '\n';

  // ── 書き出す前の確認 ─────────────────────────────────────────────
  // 1. 同じパスワードで開けて、bin が元と 1 バイトも違わないこと
  const back = await decryptBundle(JSON.parse(text), password, id);
  for (const [i, p] of bundle.programs.entries()) {
    const q = back.programs[i];
    if (!q || q.name !== p.name || q.sha256 !== await sha256Hex(p.bytes)) fail('暗号化したものを開き直して確かめたところ、元と合いませんでした');
  }
  // 2. 書き出す内容に、パスワード・名前・説明・利用条件が平文で入っていないこと
  const leaks = [password, bundle.title, ...bundle.programs.flatMap(p => [p.name, p.description, p.terms])]
    .filter(s => typeof s === 'string' && s.length >= 4 && text.includes(s));
  if (leaks.length) fail('書き出す内容に平文が含まれています（書き出しを中止しました）');
  password = null;

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(outPath, text);

  console.log(`書き出しました: docs/lesson/data/${id}.json`);
  console.log(`プログラム ${bundle.programs.length} 本`);
  for (const p of bundle.programs) console.log(`  - ${p.name}（${p.bytes.length} バイト）`);
  console.log(`専用 URL: ${SITE_URL}?id=${id}`);
  console.log('このファイルをコミットして push すると、上の URL で開けるようになります。');
}

main().catch(e => fail(e && e.message ? e.message : String(e)));
