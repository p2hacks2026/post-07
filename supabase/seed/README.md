# 偽データ（シードデータ）の作成・本番反映ガイド

マップの初期表示用に偽の投稿者・ピンデータを一括で作成し、Supabase（本番・開発）へ反映するためのフォルダです。

- **データ作成担当者（DB権限不要）**: `pins.json` の編集と `images/` への画像配置のみ行います。
- **管理者（DB権限あり）**: コマンド1回で本番 Supabase へ一括反映・更新・削除を行います。

---

## 1. データ作成担当者向け手順（DB権限不要）

### フォルダ構成

```text
supabase/seed/
├── images/            # 追加したいピン画像・アイコン画像をここに置く
├── pins.json          # 投稿者とピンのデータ本体（ここを編集する）
├── pins.schema.json   # エディタ入力補完・チェック用スキーマ（編集不要）
└── README.md          # この説明書
```

### 画像の用意

1. 画像を `supabase/seed/images/` フォルダに置きます（例: `supabase/seed/images/cafe-01.jpg`）。
2. 対応形式とサイズ上限:
   - **形式**: `.jpg` / `.jpeg` / `.png` / `.webp`
     - iPhone の `.heic` や `.gif` は使えません。拡張子だけを `.jpg` に書き換えるのではなく、画像形式で書き出してください。
   - **サイズ上限**: ピン画像 **5MB以下** / アイコン画像 **2MB以下**

### 緯度・経度の調べ方（Google マップ）

1. Google マップでピンを立てたい場所を **右クリック**（スマホは長押し）します。
2. 一番上に表示される数値（例: `41.8414, 140.7666`）をクリックします（自動でコピーされます）。
3. **1つ目の数値** を `latitude`（緯度）、**2つ目の数値** を `longitude`（経度）に入力します。

### `pins.json` の書き方

VS Code などで `supabase/seed/pins.json` を開くと、入力候補やエラーが自動で表示されます。

```json
{
  "$schema": "./pins.schema.json",
  "authors": [
    {
      "key": "haruka",
      "name": "Haruka (A班)"
    }
  ],
  "pins": [
    {
      "key": "hakodate-cafe-01",
      "authorKey": "haruka",
      "image": "images/cafe-01.jpg",
      "latitude": 41.7648,
      "longitude": 140.7186,
      "caption": "元町の坂道にある落ち着いたカフェ。窓からの景色がきれい。",
      "tags": ["函館グルメ", "カフェ", "元町"],
      "isPublic": true
    }
  ]
}
```

#### 各項目のルール

- **`authors`（投稿者一覧）**
  - `key`（必須）: 半角小文字英数字・`-`・`_` のみ（1〜32文字）。あとから変えると別ユーザー扱いになるため固定してください。
  - `name`（必須）: 表示名（1〜50文字）。
  - `avatar`（任意）: アイコン画像パス（例: `"images/avatar-haruka.png"`）。省略すると頭文字アイコンになります。
- **`pins`（ピン一覧）**
  - `key`（必須）: ピンごとに重複しない固定ID（半角小文字英数字・`-`・`_`、1〜64文字）。
  - `authorKey`（必須）: `authors` に書いた投稿者の `key`。
  - `image`（必須）: `"images/ファイル名.jpg"` のように指定。
  - `latitude` / `longitude`（必須）: 緯度（-90〜90）/ 経度（-180〜180）の数値。
  - `caption`（任意）: 気づきメモ（1000文字以内）。
  - `tags`（任意）: タグの配列（最大20個、各30文字以内。先頭の `#` は付けなくてOK）。
  - `isPublic`（任意）: 省略時は `true`（「全体」マップに表示）。
  - `createdAt`（任意）: ISO 8601 日時（例: `"2026-12-10T12:00:00+09:00"`）。省略時は自動設定されます。

### 入力チェック（提出前に必ず実行）

Node.js が入っている環境であれば、Supabase の鍵なしでミスをチェックできます：

```bash
npm run seed:check
```

`✔ 検証成功` と表示されれば OK です。エラーが出た場合は表示された箇所を修正し、GitHub へ Pull Request を出すか管理者へ共有してください（PR を出すと GitHub Actions でも自動チェックされます）。

---

## 2. 管理者向け手順（Supabase 本番反映）

### 事前準備（初回のみ）

1. Supabase ダッシュボードの **Project Settings > API** から以下を取得します。
   - Project URL（`NEXT_PUBLIC_SUPABASE_URL` または `SUPABASE_URL`）
   - `service_role` キー（`SUPABASE_SERVICE_ROLE_KEY`）
2. リポジトリ直下の `.env.local` に設定します（`.env*` は `.gitignore` 対象のため Git には乗りません）。

```env
NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

> **注意**: `SUPABASE_SERVICE_ROLE_KEY` は管理者権限を持つ秘密鍵です。絶対に Git にコミットしたり、他人に共有したりしないでください。`NEXT_PUBLIC_` を付けないでください。

### 本番へ反映する

1. まずドライランで変更件数を確認します（DB/Storage は変更されません）：

   ```bash
   npm run seed:push -- --dry-run
   ```

2. 問題なければ反映を実行します：

   ```bash
   npm run seed:push
   ```

- **何度実行しても安全です（冪等）**: `key` から固定の UUID を生成しているため、同じデータが二重登録されることはなく、メモや画像の差し替えは上書き更新されます。
- 作成された偽ユーザーはログイン不可（長期間 BAN + ダミーメール）に設定され、`app_metadata.seed_managed = true` で実ユーザーと明確に区別されます。

### `pins.json` から消したピンを DB からも消す場合

```bash
npm run seed:push -- --prune --dry-run
npm run seed:push -- --prune
```

### 偽データをすべて撤去したい場合（本データが増えて不要になった時）

実ユーザーのデータには一切触れず、シードで投入した偽ユーザー・ピン・画像のみを削除します。

1. 削除対象を確認（ドライラン）：

   ```bash
   npm run seed:clean
   ```

2. 実際に削除を実行：

   ```bash
   npm run seed:clean -- --yes
   ```
