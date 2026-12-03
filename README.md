# UIAPduino プログラム集

使いたいプログラムを選んで、ブラウザから UIAPduino に直接書き込むためのプログラム集です。

🌐 **サイト URL**: https://tarosay.github.io/uiapduino-programs/

> **Chromebook からでも、UIAPduino にプログラムを書き込めます。**
>
> 学校で生徒が使う端末は Chromebook であることが多く、Arduino IDE から UIAPduino に書き込めません。
> このサイトは、その壁を越えるためのものです。Chromebook の Chrome でページを開き、ボタンを押すだけで、UIAPduino に書き込めます。

あらかじめコンパイルした `.bin` ファイルを WebHID で書き込むため、利用者は Arduino IDE のインストールや `.ino` ファイルのコンパイルをせずに利用できます。

## 使い方

1. パソコンの Chrome か Edge で、プログラム一覧または配布された専用 URL を開きます。パスワード付きの場合は、案内されたパスワードを入力します。
2. UIAPduino のボタンを押したまま、データ通信対応の USB ケーブルでパソコンに接続し、すぐにボタンを離します（書き込みモード）。
3. 使いたいプログラムの「UIAPduino に書き込む」ボタンを押します。機器の選択画面が表示されたら「32V003」を選びます。
4. 「書き込みが完了しました」と表示されたら終わりです。UIAPduino がプログラムで動き始めます。

書き込めるのは、WebHID が使える Chrome または Edge（Windows 11・Mac・Linux・Chromebook）と、Android 17 以降の Chrome です。
それ以外の環境（Firefox・Safari・iPhone・iPad など）で開くと、ページの上に注意書きが出て、書き込みボタンは押せなくなります。
判定はブラウザの名前ではなく、WebHID が実際に使えるかどうかで行います（名前は案内の文を変えるためだけに使います）。

書き込みはボタンを押したときだけ始まり、同時に 1 本しか動きません。
機器の選択をキャンセルしたとき・書き込みに失敗したとき・完了したときは、それぞれ別の表示になります。

## プログラムの配布方法

- **一般公開** — トップページに、見出しごとのタイルが並びます。タイルを押すと、そのまとまりのページでプログラムを選んで書き込めます。トップページの URL に `#<フォルダ名>` を付けると、そのタイルまでスクロールします。
- **パスワード付き** — 専用 URL とパスワードを受け取った人が利用できます。見出し・プログラム名・説明・対象ボード・`.bin` などをまとめて管理者の PC で暗号化し（PBKDF2-HMAC-SHA-256 と AES-256-GCM）、利用者のブラウザで復号します。公開リポジトリに置くのは暗号化済みのデータだけです。1 つの専用 URL で複数のプログラムを配れます。

管理者は、`.ino` と設定の `.json` をリポジトリの `sketches/`（コミットしないフォルダ）に置き、`tools/build.mjs` を実行します。ビルドからサイトへの登録・暗号化までを、このツールが行います。
手順は [ADMIN.md](./ADMIN.md) にあります。

## プログラムを足してもらうとき

このリポジトリを fork すると、だれでも同じツールでプログラムを載せられます。

- **公開のプログラム** … 自分でビルドして、プルリクエストで送ってください。
- **パスワード付きのプログラム** … プルリクエストでは受け付けません。fork した自分のリポジトリの GitHub Pages で配ってください。

### 準備

1. このリポジトリを fork して、手元に clone します。
2. Node.js 20 以降を入れます。ソースからビルドするときは、Arduino IDE と UIAP_HID のボードパッケージも入れます（[ADMIN.md](./ADMIN.md) の「必要なもの」）。用意した `.bin` だけを載せるときは要りません。
3. ツールは、処理したフォルダを `D:\work\uiapduino-sketches\` へ移します。ほかの場所にしたいときは、環境変数 `UIAPDUINO_SKETCHES_DIR` に書きます。
   arduino-cli が Windows の Arduino IDE の場所にないとき（Mac・Linux など）は、環境変数 `ARDUINO_CLI` に arduino-cli の場所を書きます。

### 公開のプログラムを送る

プルリクエストのブランチは、このリポジトリの `main` から作ります。自分の fork の `main` から作ると、パスワード付きのプログラムのファイルが混ざるおそれがあります。

```
git remote add upstream https://github.com/tarosay/uiapduino-programs.git
git fetch upstream
git switch -c add-<まとまりの名前> upstream/main
```

1. `sketches/` にフォルダを置き、`node tools/build.mjs <フォルダ名>` を実行します（置き方と `.json` の書き方は [ADMIN.md](./ADMIN.md)）。
2. `docs/programs/` の変更だけをコミットし、自分の fork に push して、プルリクエストを送ります。
   `docs/open/data/` のファイル（パスワード付きのプログラム）は入れないでください。

### パスワード付きのプログラムを、自分の fork で配る

1. fork したリポジトリの Settings → Pages で、`main` ブランチの `/docs` を公開します。
2. 自分の fork の `main` で、`sketches/` にフォルダを置いて `node tools/build.mjs <フォルダ名>` を実行します。
   専用 URL は、自分の fork の GitHub Pages の URL（`https://<名前>.github.io/<リポジトリ名>/open/?id=<ID>`）になります。ツールが git の `origin` から決め、移動先のフォルダの `URL.txt` に書きます。
3. `docs/open/data/<ID>.json` をコミットして、自分の fork に push します。
4. 配る相手に、専用 URL とパスワードを伝えます。

fork も公開リポジトリなので、暗号化したファイルはだれでも取り出せます。守っているのはパスワードです。パスワードは [ADMIN.md](./ADMIN.md) の「パスワードの決め方」に沿って決めてください。

## ファイルの構成

```
docs/                         ← GitHub Pages で公開する部分（main ブランチの /docs）
  index.html                  ← トップ（公開プログラムの見出しのタイル。#<フォルダ名> でそのタイルへ飛ぶ）
  group/index.html            ← 公開プログラムのまとまり 1 つ分のページ（group/?id=<フォルダ名>）
  open/index.html             ← パスワード付きのプログラムのページ（専用 URL: open/?id=<ID>）
  open/data/<ID>.json         ← 暗号化したパスワード付きのプログラム（tools/build.mjs が作る）
  programs/index.json         ← 公開プログラムの一覧（tools/build.mjs が更新する）
  programs/<sketch>.bin       ← 公開プログラム
  programs/<sketch>.src.json  ← 公開プログラムのソース（"source": true のときだけ）
  programs/<フォルダ名>.jpg など ← トップページの行に出す写真（"image" を書いたときだけ）
  style.css
  icons/                      ← ファビコン（favicon.ico）とホーム画面用の絵（apple-touch-icon.png・icon-192.png・icon-512.png）、X などでリンクしたときのカードの画像（ogp.png）
  lib/
    boards.js                 ← 対象ボードの一覧（ビルドに使うボード、書き込みモードの USB の番号など）
    bundle-crypto.js          ← パスワード付きのプログラムの暗号化・復号（ブラウザとツールで共通）
    writer.js                 ← 書き込みボタン（キャンセル・失敗・完了の区別、二重実行の防止）
    env-check.js              ← 書き込めない環境の判定と注意書き
    program-card.js           ← プログラム 1 本分の表示
    program-tiles.js          ← プログラムのタイルとスケッチソースの欄（open/ と group/ で共通）
    public-programs.js        ← 公開プログラムの一覧（programs/index.json）と bin を読む
    qrcode.js                 ← QR コードを作る（パスワードで開いたページに、そのページへのリンクを出す）
    source-viewer.js          ← スケッチソースの表示（タブ・表示／非表示・コピー・ZIP ダウンロード。選んだタイルのソースに切り替える）
    highlight.js              ← ソースの色付け（C/C++ を部品に分ける）
    zip.js                    ← ZIP を作る（圧縮しない形式）
    flasher/
      rv003usb_webflasher.js  ← rv003usb ブートローダへの書き込み（第三者のコード。MIT）
tools/
  build.mjs                   ← sketches/ に置いたフォルダをビルドして、公開の登録か暗号化をする
sketches/                     ← 管理者がプログラムを置く場所（.gitignore で除外。コミットしない）
templates/                    ← sketches/ に置くフォルダのひな型（公開用・非公開用・用意した .bin を使う公開用）
ADMIN.md                      ← 管理者向けの手順
```

書き込み処理 `docs/lib/flasher/rv003usb_webflasher.js` は、
[tarosay/uiap-hid-web](https://github.com/tarosay/uiap-hid-web) の `docs/lib/flasher/rv003usb_webflasher.js` を
そのまま複製したものです（[tarosay/scratch3-uiapduino](https://github.com/tarosay/scratch3-uiapduino) の同梱と同じ内容）。
元は [rv003usb-webflasher](https://yuukiumeta-uiap.github.io/rv003usb-webflasher/) で、出どころと変更点はファイルの先頭に書いてあります。
機器の探し方とキャンセルの見分け方は、uiap-hid-web の HID Graph と同じにしています。

## ライセンス

本サイトの表示・書き込み機能のために本プロジェクトで作成したコードには、[MIT License](./LICENSE) を適用します。

配布する UIAPduino 用プログラム（`.bin` およびその暗号化ファイル）は、サイト本体の MIT License の対象外です。パスワード付きのプログラムの利用条件は、パスワードを配る人が伝えます。第三者のコードや素材には、それぞれのライセンスが適用されます。

`docs/lib/flasher/rv003usb_webflasher.js` は第三者のコードで、ファイルの先頭に書かれた MIT License（著作権者: Wong Cho Ching、CNLohr ほか）が適用されます。
