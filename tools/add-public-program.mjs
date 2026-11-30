#!/usr/bin/env node
//
// 公開プログラムを一覧（docs/programs/index.json）に追加する。同じ id があれば置き換える。
//
//   node tools/add-public-program.mjs <プログラムの定義.json>
//
// 定義（JSON）の例は ADMIN.md を参照。.bin は docs/programs/<id>.bin にコピーされ、
// 一覧には大きさと SHA-256 が記録される。ページはこの 2 つが合うときだけ書き込みボタンを押せるようにする。

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { findBoard } from '../docs/lib/boards.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const progDir = path.join(root, 'docs', 'programs');
const indexPath = path.join(progDir, 'index.json');
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

function fail(msg) {
  console.error('エラー: ' + msg);
  process.exit(1);
}

const srcArg = process.argv[2];
if (!srcArg || process.argv.length > 3) fail('使い方: node tools/add-public-program.mjs <プログラムの定義.json>');
const src = path.resolve(srcArg);

let def;
try { def = JSON.parse(fs.readFileSync(src, 'utf8')); }
catch (e) { fail(`定義を読めません: ${e.message}`); }

for (const k of ['id', 'name', 'description', 'terms', 'board', 'bin']) {
  if (typeof def[k] !== 'string' || def[k].trim() === '') fail(`${k} がありません`);
}
if (!ID_PATTERN.test(def.id)) fail('id は英小文字・数字・ハイフンで書いてください（例: led-blink）');
const board = findBoard(def.board);
if (!board) fail(`board「${def.board}」はこのサイトに登録されていません（docs/lib/boards.js）`);

const binSrc = path.resolve(path.dirname(src), def.bin);
let bytes;
try { bytes = fs.readFileSync(binSrc); }
catch (e) { fail(`.bin を読めません: ${e.message}`); }
if (bytes.length === 0 || bytes.length > board.flashSize) {
  fail(`.bin の大きさ ${bytes.length} バイトは、${board.label} に書き込める範囲（${board.flashSize} バイトまで）を外れています`);
}

const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
const binName = def.id + '.bin';
const entry = {
  id: def.id,
  name: def.name,
  description: def.description,
  terms: def.terms,
  board: def.board,
  bin: binName,
  size: bytes.length,
  sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
};

const at = index.programs.findIndex(p => p.id === def.id);
if (at >= 0) index.programs[at] = entry; else index.programs.push(entry);

fs.writeFileSync(path.join(progDir, binName), bytes);
fs.writeFileSync(indexPath, JSON.stringify(index, null, 2) + '\n');
console.log(`${at >= 0 ? '置き換えました' : '追加しました'}: ${def.name}（docs/programs/${binName}、${bytes.length} バイト）`);
