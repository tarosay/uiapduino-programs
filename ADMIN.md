# 管理者向けの手順

プログラムを載せる・限定教材を登録するための手順です。
例に出てくる名前・ID・パスワードは、すべて架空のものです。

必要なもの: Node.js 20 以降（Web Crypto を使うため）。道具はリポジトリのルートで実行します。

---

## 共通: `.bin` を作る

配布するプログラムは、管理者の PC で `.ino` をビルドした `.bin` です。
対象ボードは今のところ `uiapduino-ch32v003`（UIAPduino（CH32V003）、Flash 16,384 バイト）だけです
（一覧は `docs/lib/boards.js`）。

- arduino-cli でビルドすると、`--output-dir` に `<スケッチ名>.ino.bin` ができます
- Flash に入る大きさの判断は、arduino-cli の表示ではなく `.bin` の大きさで行ってください
  （表示は `.init` の分だけ実際より少なく出ます）
- 書き込みは、書き込みモードの UIAPduino（USB の番号 `1209:B803`）に対して行います

---

## 公開プログラムを追加する

公開プログラムは、だれでもトップページから書き込めます。中身は暗号化されません。

### 1. 定義ファイルを書く

`.bin` と同じフォルダに、次のような JSON を置きます（例: `D:\work\public\led-blink.json`）。

```json
{
  "id": "led-blink",
  "name": "LED の点滅（例）",
  "description": "基板の LED を 1 秒ごとに点滅させます。",
  "terms": "自由に書き込んで使えます。再配布は元のリポジトリの案内に従ってください。",
  "board": "uiapduino-ch32v003",
  "bin": "led-blink.ino.bin"
}
```

| 項目 | 内容 |
|---|---|
| `id` | 英小文字・数字・ハイフン。`docs/programs/<id>.bin` のファイル名になる |
| `name` | 一覧に出る名前 |
| `description` | 説明（改行可） |
| `terms` | 利用条件（書き込み・再配布などの条件。サイト本体の MIT License とは別） |
| `board` | 対象ボードの ID（`docs/lib/boards.js` にあるもの） |
| `bin` | `.bin` のパス（定義ファイルからの相対） |

### 2. 一覧に登録する

```powershell
node tools/add-public-program.mjs D:\work\public\led-blink.json
```

`docs/programs/led-blink.bin` にコピーされ、`docs/programs/index.json` に大きさと SHA-256 が記録されます。
同じ `id` で実行すると置き換えます。ページは、ファイルの大きさと SHA-256 が記録と合うときだけ
書き込みボタンを押せるようにします。

### 3. 確認してコミットする

`docs/programs/index.json` と `docs/programs/<id>.bin` をコミットして push すると公開されます。

取り下げるときは、`docs/programs/index.json` からその項目を消し、`docs/programs/<id>.bin` を削除します。

---

## 限定教材を登録する

限定教材は、専用 URL とパスワードを受け取った人だけが開けます。
名前・説明・利用条件・対象ボード・`.bin` をまとめて、管理者の PC で暗号化します。
公開リポジトリに入るのは暗号化したファイル（`docs/lesson/data/<ID>.json`）だけです。

### ⚠ 公開リポジトリに入れてはいけないもの

- 教材の定義ファイル（名前・説明が平文で入っている）
- 元の `.ino`、平文の `.bin`
- パスワード（メモも含む）
- 依頼のメール・指示文、作品名・学校名・先生名などの内部情報

定義ファイルと `.bin` は、**リポジトリの外**（例: `D:\work\lessons\`）に置いてください。
`tools/encrypt-bundle.mjs` は、定義や `.bin` がリポジトリの中にあると止まります。

### 1. 定義ファイルを書く

例: `D:\work\lessons\example-class\bundle.json`

```json
{
  "title": "電子工作入門（例）",
  "programs": [
    {
      "name": "信号機（例）",
      "description": "赤・黄・緑の LED を順番に点けます。",
      "terms": "この授業の受講者が、自分の UIAPduino に書き込むためだけに使えます。再配布はできません。",
      "board": "uiapduino-ch32v003",
      "bin": "signal.ino.bin"
    },
    {
      "name": "メロディ（例）",
      "description": "ブザーで短い曲を鳴らします。",
      "terms": "この授業の受講者が、自分の UIAPduino に書き込むためだけに使えます。再配布はできません。",
      "board": "uiapduino-ch32v003",
      "bin": "melody.ino.bin"
    }
  ]
}
```

- `title` は省略できます（パスワードで開いたあとに見出しとして出ます）
- `programs` には 1〜50 本書けます。1 つの専用 URL で、ここに書いた全部を配れます
- 項目の意味は公開プログラムと同じです（`id` は不要）

### 2. 暗号化する

PowerShell で実行します（Git Bash の mintty ではパスワードを入力できません）。

```powershell
node tools/encrypt-bundle.mjs D:\work\lessons\example-class\bundle.json
```

パスワードを 2 回入力します。入力した文字は画面に出ません。
パスワードはコマンドの引数・環境変数・ファイルでは受け取りません（履歴やログに残さないため）。

終わると、次のように表示されます（ID は毎回ランダム）。

```
書き出しました: docs/lesson/data/Q2x9LmN4pT7vRkWa.json
プログラム 2 本
  - 信号機（例）（5124 バイト）
  - メロディ（例）（6880 バイト）
専用 URL: https://tarosay.github.io/uiapduino-programs/lesson/?id=Q2x9LmN4pT7vRkWa
```

ツールは書き出す前に、同じパスワードで開き直して `.bin` が元と一致すること、
書き出す内容にパスワード・名前・説明・利用条件が平文で入っていないことを確かめます。

### 3. コミットして配る

`docs/lesson/data/<ID>.json` だけをコミットして push します。
先生には **専用 URL** と **パスワード** を別々に伝えてください。

### 中身を差し替える（URL はそのまま）

定義ファイルや `.bin` を直して、`--id` に今の ID を付けて実行します。
salt と IV は毎回新しく作られます。パスワードも変えられます。

```powershell
node tools/encrypt-bundle.mjs D:\work\lessons\example-class\bundle.json --id Q2x9LmN4pT7vRkWa
```

### 配布をやめる

`docs/lesson/data/<ID>.json` を削除してコミットします。
ただし、公開リポジトリの履歴には暗号化したファイルが残ります。
パスワードが外に出た場合は、履歴から開けてしまうので、配布をやめるだけでは防げません。

### パスワードの決め方

暗号化したファイルは公開リポジトリに置くので、だれでも取得してパスワードを試せます。
鍵は PBKDF2-HMAC-SHA-256（60 万回）で作るので 1 回の試行は重いですが、
短い・推測しやすいパスワードは、時間をかければ当てられます。

- 8 文字以上（ツールの下限）。英字と数字を混ぜた、ランダムな 10 文字以上を勧めます
- 名前・学校名・日付・`password` のような推測しやすい語は避けます
- 教材ごとに別のパスワードにします

### 暗号の方式（参考）

`docs/lib/bundle-crypto.js`（ブラウザの復号とツールの暗号化で同じファイル）。

| 項目 | 内容 |
|---|---|
| 鍵の導出 | PBKDF2-HMAC-SHA-256、600,000 回、salt 16 バイト（暗号化のたびに乱数） |
| 暗号 | AES-256-GCM、IV 12 バイト（暗号化のたびに乱数）、認証タグ 128 ビット |
| 追加認証データ | 形式・版・ID・鍵の導出の設定・salt・IV。どれかを書き換えると開けない |
| 平文の中身 | JSON（`title`、`programs[]` の `name`・`description`・`terms`・`board`・`size`・`sha256`・`bin`（base64）） |

ブラウザは、正しく復号でき、さらに各 `.bin` の大きさと SHA-256 が中の記録と合い、
対象ボードが登録済みで Flash に収まるときだけ、書き込みボタンを出します。
パスワードと復号した内容は、ページのメモリの中だけで扱い、保存も送信もしません。

---

## 対象ボードを増やす

`docs/lib/boards.js` に 1 件足します。`bootloader` は、そのボードの書き込みモードの USB の番号です。
書き込み処理（`rv003usb_webflasher.js`）は CH32V003 の rv003usb ブートローダ用なので、
別の書き込み方式のボードは、書き込み処理も合わせて確かめてから足してください。
