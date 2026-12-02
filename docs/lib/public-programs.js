// 公開プログラムの一覧（programs/index.json）と bin を読む。トップページとまとまりのページで共通に使う。
//
// programs/index.json は tools/build.mjs が書く。
// sketches/ に置いたフォルダ 1 つが groups の 1 件で、folder がフォルダ名、title が見出し。

import { findBoard } from './boards.js';
import { sha256Hex, checkSources } from './bundle-crypto.js';

function isText(v) { return typeof v === 'string' && v.trim() !== ''; }

/**
 * 一覧を読み、表示できるまとまりだけを返す。読めないときは Error を投げる。
 * @param {string} base docs/ への相対パス（トップページは ''、group/ からは '../'）
 * @returns {Promise<{folder:string, title:string, programs:object[]}[]>}
 */
export async function loadGroups(base) {
  const res = await fetch(base + 'programs/index.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(String(res.status));
  const data = await res.json();
  if (!data || data.version !== 2 || !Array.isArray(data.groups)) throw new Error('format');
  return data.groups
    .filter(g => g && isText(g.folder) && isText(g.title) && Array.isArray(g.programs))
    .map(g => ({
      folder: g.folder,
      title: g.title,
      subtitle: isText(g.subtitle) ? g.subtitle : null,
      // スケッチソースを最初から表示するか
      sourceOpen: g.sourceOpen === true,
      // 写真（あるときだけ）。programs/ に置いたファイルの名前
      image: typeof g.image === 'string' && /^[A-Za-z0-9._-]+\.(jpe?g|png|webp)$/i.test(g.image) ? g.image : null,
      programs: g.programs.filter(p => p && isText(p.name)),
    }))
    .filter(g => g.programs.length > 0);
}

/**
 * 公開プログラムの bin を読み、一覧に書いた大きさ・SHA-256 と合うときだけ書き込めるものを返す。
 * 合わないときは、理由を書いた Error を投げる。
 */
export async function loadBin(base, entry) {
  const board = findBoard(entry.board);
  if (!board) throw new Error('対象ボードがこのサイトに登録されていないため、書き込めません。');
  if (typeof entry.bin !== 'string' || !/^[A-Za-z0-9._-]+\.bin$/.test(entry.bin)) {
    throw new Error('プログラムのファイル名が正しくないため、書き込めません。');
  }
  const res = await fetch(base + 'programs/' + entry.bin, { cache: 'no-cache' }).catch(() => null);
  if (!res || !res.ok) throw new Error('プログラムのファイルを読み込めませんでした。');
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length === 0 || bytes.length > board.flashSize || bytes.length !== entry.size
      || (await sha256Hex(bytes)) !== entry.sha256) {
    throw new Error('プログラムのファイルが一覧の記録と合わないため、書き込めません。');
  }
  return { name: entry.name, board: entry.board, bytes };
}

/**
 * 公開プログラムのソース（"source": true のときだけ、programs/<sketch>.src.json にある）を読む。
 * 無いとき・一覧に書いた SHA-256 と合わないとき・形が違うときは undefined を返す（ソースの欄に出さない）。
 * @returns {Promise<{name:string, text:string}[]|undefined>}
 */
export async function loadSources(base, entry) {
  if (typeof entry.src !== 'string' || !/^[A-Za-z0-9._-]+\.src\.json$/.test(entry.src)) return undefined;
  try {
    const res = await fetch(base + 'programs/' + entry.src, { cache: 'no-cache' });
    if (!res.ok) return undefined;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if ((await sha256Hex(bytes)) !== entry.srcSha256) return undefined;
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return checkSources(data && data.sources, entry.src);
  } catch {
    return undefined;
  }
}
