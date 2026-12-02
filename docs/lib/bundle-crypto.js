// 限定教材の暗号化と復号。
//
// ブラウザ（open/index.html）と Node.js（tools/build.mjs）の両方から読む。
// どちらも Web Crypto（globalThis.crypto.subtle）だけを使うので、暗号化と復号が同じ処理になる。
//
// ── 方式 ───────────────────────────────────────────────────────────────
//   鍵:   PBKDF2-HMAC-SHA-256（反復 PBKDF2_ITERATIONS 回、salt 16 バイト）→ AES-256 の鍵
//   暗号: AES-256-GCM（IV 12 バイト、認証タグ 128 ビット）
//   salt と IV は暗号化のたびに新しく乱数で作る。
//
//   暗号化する中身（平文）は、見出し・プログラムの名前・説明・info・対象ボード・bin・ソース（見せるときだけ）をまとめた JSON。
//   ファイルに平文で残るのは、形式・ID・鍵の作り方（反復回数と salt）・IV だけ。
//   これらは AES-GCM の追加認証データ（AAD）に入れてあるので、1 文字でも書き換えると復号に失敗する。
//   ID も AAD に入るので、別の ID のファイルと差し替えても開けない。
//
// ── ID（URL の ?id=…）──────────────────────────────────────────────────
//   sketches/ に置いたフォルダの名前を、パスワードを鍵にしてハッシュにしたもの（deriveBundleId）。
//   フォルダ名とパスワードが同じなら毎回同じ ID になるので、作り直しても URL は変わらない。
//   URL からフォルダ名（学校名などを含むことがある）は分からない。
//   ハッシュには復号の鍵と同じ PBKDF2（同じ反復回数）を使う。速いハッシュにすると、
//   フォルダ名を言い当てた人が ID を手がかりにパスワードを速く試せてしまうため。
//
// ⚠ パスワードはこのモジュールの外へ出さない（保存しない・ログに出さない）。

import { findBoard } from './boards.js';

export const FORMAT = 'uiapduino-programs/locked-bundle';
export const VERSION = 1;
export const PBKDF2_ITERATIONS = 600000;
export const MIN_PASSWORD_LENGTH = 8;

// 受け取ったファイルの反復回数がこの範囲を外れたら開かない（極端な値で固まらせないため）
const MIN_ITERATIONS = 100000;
const MAX_ITERATIONS = 5000000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const MAX_PROGRAMS = 50;

/** 限定教材の ID。URL とファイル名に使う。 */
export const ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * 開けなかった理由。
 *   format  … このサイトの限定教材のファイルではない／URL の ID と合わない
 *   decrypt … パスワードが違う、またはデータが書き換えられている（AES-GCM では区別できない）
 *   content … 開けたが、中身が書き込める形になっていない
 */
export class BundleError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'BundleError';
    this.code = code;
  }
}

function subtle() {
  const c = globalThis.crypto;
  if (!c || !c.subtle) throw new BundleError('format', 'このブラウザでは暗号を扱えません（https で開いてください）');
  return c.subtle;
}

function randomBytes(n) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  return a;
}

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

export function bytesToBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function base64ToBytes(b64) {
  if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) throw new Error('base64 ではありません');
  const s = atob(b64);
  const a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a;
}

function bytesToBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Hex(bytes) {
  const d = new Uint8Array(await subtle().digest('SHA-256', bytes));
  return Array.from(d, b => b.toString(16).padStart(2, '0')).join('');
}

function normalizePassword(password) {
  if (typeof password !== 'string') throw new BundleError('decrypt', 'パスワードがありません');
  return password.normalize('NFC');
}

const ID_SALT_PREFIX = 'uiapduino-programs/lesson-id\u0000';

/**
 * 限定教材の ID（16 バイト → 22 文字）。フォルダ名とパスワードから決まる。
 * 管理者の PC（tools/build.mjs）だけが使う。ブラウザは URL の ID をそのまま使う。
 */
export async function deriveBundleId(folderName, password) {
  if (typeof folderName !== 'string' || folderName === '') throw new BundleError('format', 'フォルダ名がありません');
  const base = await subtle().importKey('raw', enc.encode(normalizePassword(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle().deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(ID_SALT_PREFIX + folderName.normalize('NFC')), iterations: PBKDF2_ITERATIONS },
    base,
    128,
  );
  return bytesToBase64Url(new Uint8Array(bits));
}

async function deriveKey(password, salt, iterations, usage) {
  const base = await subtle().importKey('raw', enc.encode(normalizePassword(password)), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

/** ファイルに平文で残る部分。これをそのまま AAD にする。 */
function headerAad(h) {
  return enc.encode(JSON.stringify([
    h.format, h.version, h.id,
    h.kdf.name, h.kdf.hash, h.kdf.iterations, h.kdf.salt,
    h.cipher.name, h.cipher.iv,
  ]));
}

function isNonEmptyString(v, max) {
  return typeof v === 'string' && v.trim() !== '' && v.length <= max;
}

const MAX_INFO = 50;
const MAX_SOURCES = 100;
const MAX_SOURCE_CHARS = 1000000;
/** ソースのファイル名（スケッチのフォルダからの相対パス。区切りは /） */
export const SOURCE_NAME = /^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*\.(ino|h|hpp|c|cpp)$/;

/**
 * ソース（[{name, text}]。先頭はメインの .ino）を確かめる。無いときは undefined を返す。
 */
export function checkSources(sources, at) {
  if (sources === undefined) return undefined;
  if (!Array.isArray(sources) || sources.length === 0 || sources.length > MAX_SOURCES) {
    throw new BundleError('content', `${at}.sources の形が違います`);
  }
  const names = new Set();
  const out = sources.map((s, j) => {
    if (!s || typeof s !== 'object' || typeof s.name !== 'string' || !SOURCE_NAME.test(s.name)
      || s.name.split('/').some(seg => seg === '.' || seg === '..')
      || typeof s.text !== 'string' || s.text.length > MAX_SOURCE_CHARS || names.has(s.name)) {
      throw new BundleError('content', `${at}.sources の ${j + 1} 番目の形が違います`);
    }
    names.add(s.name);
    return { name: s.name, text: s.text };
  });
  if (out[0].name.includes('/') || !out[0].name.endsWith('.ino')) {
    throw new BundleError('content', `${at}.sources の先頭がメインの .ino ではありません`);
  }
  return out;
}

/** http: か https: の URL なら、その URL（文字列）を返す。違うときは null */
export function httpUrl(v) {
  if (typeof v !== 'string' || v.length > 2000) return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * info（見出しと中身の組）を確かめる。書いた順を保つため、[見出し, 中身] の配列で持つ。
 * リンクにするときは [見出し, 出す文字, URL] の 3 つ組にする。
 * 無いときは空の配列を返す。
 */
export function checkInfo(info, at) {
  if (info === undefined) return [];
  if (!Array.isArray(info) || info.length > MAX_INFO) throw new BundleError('content', `${at}.info の形が違います`);
  return info.map((pair, j) => {
    if (!Array.isArray(pair) || (pair.length !== 2 && pair.length !== 3)
      || !isNonEmptyString(pair[0], 100) || !isNonEmptyString(pair[1], 1000)
      || (pair.length === 3 && httpUrl(pair[2]) === null)) {
      throw new BundleError('content', `${at}.info の ${j + 1} 番目の形が違います`);
    }
    return pair.length === 3 ? [pair[0], pair[1], pair[2]] : [pair[0], pair[1]];
  });
}

/**
 * 平文の中身を確かめ、書き込みに使える形にする。
 * 暗号化の前（ツール）と復号の後（ブラウザ）の両方で同じ確認をする。
 */
async function checkPayload(payload) {
  if (!payload || typeof payload !== 'object') throw new BundleError('content', '中身の形が違います');
  if (!isNonEmptyString(payload.title, 200)) throw new BundleError('content', 'title がありません');
  if (payload.subtitle !== undefined && !isNonEmptyString(payload.subtitle, 200)) throw new BundleError('content', 'subtitle の形が違います');
  if (payload.sourceOpen !== undefined && payload.sourceOpen !== true) throw new BundleError('content', 'sourceOpen の形が違います');
  const list = payload.programs;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_PROGRAMS) {
    throw new BundleError('content', `programs は 1〜${MAX_PROGRAMS} 件にしてください`);
  }
  const programs = [];
  for (const [i, p] of list.entries()) {
    const at = `programs[${i}]`;
    if (!p || typeof p !== 'object') throw new BundleError('content', `${at} の形が違います`);
    if (!isNonEmptyString(p.name, 200)) throw new BundleError('content', `${at}.name がありません`);
    if (p.description !== undefined && !isNonEmptyString(p.description, 4000)) {
      throw new BundleError('content', `${at}.description の形が違います`);
    }
    const info = checkInfo(p.info, at);
    const board = findBoard(p.board);
    if (!board) throw new BundleError('content', `${at}.board が対応していないボードです`);
    let bytes;
    try { bytes = base64ToBytes(p.bin); } catch { throw new BundleError('content', `${at}.bin を読めません`); }
    if (bytes.length === 0 || bytes.length > board.flashSize) {
      throw new BundleError('content', `${at}.bin の大きさが書き込める範囲を外れています`);
    }
    if (bytes.length !== p.size || (await sha256Hex(bytes)) !== p.sha256) {
      throw new BundleError('content', `${at}.bin の照合に失敗しました`);
    }
    const sources = checkSources(p.sources, at);
    programs.push({
      name: p.name, description: p.description, info,
      board: p.board, bytes, size: p.size, sha256: p.sha256, sources,
    });
  }
  return { title: payload.title, subtitle: payload.subtitle, sourceOpen: payload.sourceOpen === true, programs };
}

/**
 * 限定教材を暗号化する（管理者の PC で tools/build.mjs から使う）。
 * @param {{title:string, subtitle?:string, sourceOpen?:boolean, programs:{name,description?,info?,board,bytes:Uint8Array,sources?:{name,text}[]}[]}} bundle
 * @param {string} password
 * @param {string} id
 * @returns {Promise<object>} open/data/<id>.json に書く内容
 */
export async function encryptBundle(bundle, password, id, iterations = PBKDF2_ITERATIONS) {
  if (!ID_PATTERN.test(id)) throw new BundleError('format', 'ID の形が違います');
  if (normalizePassword(password).length < MIN_PASSWORD_LENGTH) {
    throw new BundleError('decrypt', `パスワードは ${MIN_PASSWORD_LENGTH} 文字以上にしてください`);
  }
  const payload = { title: bundle.title, programs: [] };
  if (bundle.subtitle) payload.subtitle = bundle.subtitle;
  if (bundle.sourceOpen) payload.sourceOpen = true;
  for (const p of bundle.programs || []) {
    const q = { name: p.name };
    if (p.description !== undefined) q.description = p.description;
    if (p.info && p.info.length) q.info = p.info;
    Object.assign(q, {
      board: p.board, size: p.bytes.length, sha256: await sha256Hex(p.bytes), bin: bytesToBase64(p.bytes),
    });
    if (p.sources) q.sources = p.sources;
    payload.programs.push(q);
  }
  await checkPayload(payload);

  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const header = {
    format: FORMAT,
    version: VERSION,
    id,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: bytesToBase64(salt) },
    cipher: { name: 'AES-GCM', iv: bytesToBase64(iv) },
  };
  const key = await deriveKey(password, salt, iterations, 'encrypt');
  const ct = new Uint8Array(await subtle().encrypt(
    { name: 'AES-GCM', iv, additionalData: headerAad(header), tagLength: 128 },
    key,
    enc.encode(JSON.stringify(payload)),
  ));
  return { ...header, ciphertext: bytesToBase64(ct) };
}

/**
 * 限定教材を復号する。正しく開けて中身の確認が全部通ったときだけ値を返し、
 * それ以外は BundleError を投げる。
 * @returns {Promise<{title:string, programs:{name,description?,info:[string,string][],board,bytes:Uint8Array,size,sha256,sources?:{name,text}[]}[]}>}
 */
export async function decryptBundle(file, password, expectedId) {
  const h = file;
  const ok = h && typeof h === 'object'
    && h.format === FORMAT && h.version === VERSION
    && typeof h.id === 'string' && h.id === expectedId
    && h.kdf && h.kdf.name === 'PBKDF2' && h.kdf.hash === 'SHA-256'
    && Number.isInteger(h.kdf.iterations)
    && h.kdf.iterations >= MIN_ITERATIONS && h.kdf.iterations <= MAX_ITERATIONS
    && h.cipher && h.cipher.name === 'AES-GCM'
    && typeof h.ciphertext === 'string';
  if (!ok) throw new BundleError('format', '限定教材のデータではないか、URL と合いません');

  let salt, iv, ct;
  try {
    salt = base64ToBytes(h.kdf.salt);
    iv = base64ToBytes(h.cipher.iv);
    ct = base64ToBytes(h.ciphertext);
  } catch {
    throw new BundleError('format', 'データが壊れています');
  }
  if (salt.length !== SALT_BYTES || iv.length !== IV_BYTES || ct.length < 16) {
    throw new BundleError('format', 'データが壊れています');
  }

  let plain;
  try {
    const key = await deriveKey(password, salt, h.kdf.iterations, 'decrypt');
    plain = new Uint8Array(await subtle().decrypt(
      { name: 'AES-GCM', iv, additionalData: headerAad(h), tagLength: 128 },
      key,
      ct,
    ));
  } catch (e) {
    if (e instanceof BundleError) throw e;
    throw new BundleError('decrypt', 'パスワードが違うか、データが書き換えられています');
  }

  let payload;
  try {
    payload = JSON.parse(dec.decode(plain));
  } catch {
    throw new BundleError('content', '中身を読めません');
  } finally {
    plain.fill(0);
  }
  return checkPayload(payload);
}
