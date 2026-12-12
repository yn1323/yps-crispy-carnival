# 開発サーバーなしで画面を撮る

Storybookの開発サーバーが起動していないときに、実際の部品で描いた画面を画像にする手順である。
見た目の案を見本で示す場合と、変更した箇所を目視確認する場合に使う。
開発サーバーは新しく起動しない。

## 手順

1. 対象の部品と同じディレクトリに、一時的なStory（例: `tmpShot.stories.tsx`）を置く。既存のStoryがある場合は、その`args`やdecoratorを読み込んで使う。
2. `play`の中で、`vitest/browser`の`page.screenshot({ path })`を呼ぶ。
3. `pnpm vitest run --project=ui <一時的なStoryのパス>`で実行する。
4. 撮り終えたら一時的なStoryを削除し、`git status`に残っていないことを確かめる。

## 保存先

- `path`には、リポジトリの`log/<作業名>-<日付>/`を絶対パスで指定する。
- 相対パスは一時的なStoryのあるディレクトリから解決されるため、`src/`の中に画像ができる。
- リポジトリの外のフォルダは「Access denied」になる。

## 案を見比べる画像を撮る場合

- PCとスマートフォンは、`page.viewport`で幅を変えて別々に撮る。
- `page.screenshot`は等倍で写る。細部まで見せる画像が要る場合は、`commands.writeFile`で描いたDOMと`document.styleSheets`のCSSを1枚のHTMLへ書き出し、別のPlaywrightで`deviceScaleFactor`を上げて撮る。
- 案を切り替えるために本体へ一時的な分岐を足した場合は、撮り終えたら元に戻す。差分をpatchとして残しておくと、選ばれた案の実装に使える。

## 注意

- vitestの`ui`プロジェクトの全体実行と同時に走らせない。
