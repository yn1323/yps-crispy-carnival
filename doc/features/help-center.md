# ヘルプセンター

> 文書種別: feature
>
> 最終コード照合: 2026-11-26（この変更を含む）

「ヘルプ・使い方」は、シフトリを利用中の管理者とスタッフが、やりたいことからFAQと詳しい使い方を探す公開ページである。

FAQと使い方は同じMDX管理基盤へ所属するが、FAQは短い回答、使い方は操作を完了するための手順として分ける。

## 公開URL

| パス | 内容 |
|---|---|
| `/help` | 検索とやりたいこと一覧を表示する「ヘルプ・使い方」TOP |
| `/help/tasks/<task-id>` | 対象のやりたいことに属するFAQと使い方を表示するページ |
| `/help/tasks/<task-id>#<faq-id>` | 対象FAQを展開し、質問へフォーカスする共有URL |
| `/help/basics/organization-structure` | 組織、店舗、スタッフ、管理者、プランの関係と利用上限の数え方を図で確認するページ |
| `/help/basics/notifications` | メール・LINE通知の送信タイミングと、決済関連メールの宛先を確認するページ |
| `/help/scenarios/shift-management` | スタッフ追加の準備から確定通知までを、動画とStepperで順番に確認するページ |
| `/help/scenarios/shift-export` | シフト表をPDF・Excel・CSVで保存する手順を確認するページ |
| `/help/<guide-id>` | 使い方の個別ページ |

`/faq`と`/howto`は公開せず、旧URLは`/faq`を`/help`へ、`/howto`を`/help/scenarios/shift-management`へ恒久転送する。  
旧`/help#task-<task-id>`と`/help#<faq-id>`は、ブラウザ上で対応する新URLへ置き換えて互換性を保つ。
統合した旧使い方URLは、対応するシナリオまたはタスクページへ恒久転送する。

## やりたいこと

各MDXは、次のいずれか一つへ所属する。

- 店舗を設定したい
- スタッフを追加・管理したい
- シフトを募集・回収したい
- 希望シフトを提出・変更したい
- シフトを作成・確定したい
- LINE・メール通知を確認したい
- 組織・管理者・料金を管理したい
- 困りごとを解決したい

ID、表示名、説明、対象者、表示順は`helpTasks.ts`を正本とする。  
ヘルプTOPは、シフト管理の流れ、通知の送信タイミング、組織構造を確認する「基本の使い方」と、基本の流れのあとに使う機能をまとめた「もっと便利に使う」を先に表示し、その下にタスクカードを表示する。  
「もっと便利に使う」には、PDF・Excel・CSVのダウンロード記事、ポジションと休憩時間、下書きシフトの自動作成の使い方を、この順に並べる。  並べる使い方は`advancedHelp.ts`を正本とする。タスクページではタスク名を通常のページ見出しとして表示し、そのタスクに属するFAQと使い方だけを表示する。

## MDX

```text
src/components/features/HelpCenter/content/
├─ faqs/<id>.mdx
├─ guides/<id>.mdx
├─ images/<guide-id>/<filename>
└─ videos/<guide-id>/<filename>
```

FAQと使い方は、共通のfrontmatterを使う。

| 項目 | 用途 |
|---|---|
| `kind` | `faq`または`guide` |
| `title` | 質問または操作名 |
| `task` | やりたいこととの関連付け |
| `audience` | `all`、`manager`、`staff` |
| `keywords` | 利用者が検索しそうな言い換え |
| `featureIds` | 仕様変更時に影響するヘルプを探す内部ID |
| `primaryGuide` | FAQから案内する主な使い方 |
| `related` | 主従関係ではない関連FAQ・使い方 |
| `order` | 同じtask・kind内の表示順 |
| `homeFeatured` | 旧TOP掲載指定とのfrontmatter互換。現在のTOP FAQでは参照しない |

slugとhrefはMDXのファイル名とkindから生成する。
検索結果の概要、SEO description、FAQ構造化データには、本文の最初の表示段落を使う。

`_`で始まるMDXファイルは下書きである。
下書きの本文とfrontmatterは公開バンドル、検索、静的生成、sitemapへ含めない。公開ヘルプからの参照を検証するため、下書きIDの存在だけをbuild時に使う。  
公開コンテンツから下書きへの`related`と`primaryGuide`は表示しないが、公開にも下書きにも存在しない参照は入力誤りとして拒否する。

## リレーション

タスクとコンテンツの関係は、各MDXの`task`から逆引きする。  
FAQから主な使い方への導線は`primaryGuide`から生成し、リンク文言は参照先のタイトルを使う。

使い方ページでは、その使い方を`primaryGuide`に指定したFAQを自動表示する。  
その他の関連コンテンツだけを`related`へ記載し、同じ関係を両方のMDXへ重複入力しない。  
`related`は表示時に双方向の関係として解決するため、片側だけの記載でも双方から移動できる。

## 検索

FAQと使い方を一つの検索欄から検索する。  
検索対象は、タイトル、本文の最初の段落、タスク名と説明、対象者、keywords、本文の表示テキストである。

入力はNFKC正規化、小文字化、空白の統一を行い、複数語はすべてを含むコンテンツだけを表示する。  
タイトル、keywords、最初の段落、タスク、本文の順に一致を優先し、同点ではタスク順、FAQ、記事順、IDで並べる。

`featureIds`、MDXコンポーネント名、JSX props、画像ファイル名は検索対象にしない。

## 表示と画像

`/help`の初期表示では、検索欄、「基本の使い方」（シフト管理シナリオ、通知の基本ページ、組織構造）、「もっと便利に使う」（PDF・Excel・CSVのダウンロード記事と使い方2件）、タスクカードを表示する。

検索中はタスクカードを隠し、FAQと使い方を種類別のリンクとして表示する。FAQのリンク先は所属するタスクページ内の該当質問、使い方のリンク先は個別ページである。

タスクページはタスク名のページ見出し、FAQ、使い方を表示する。

FAQはアコーディオンでその場に表示し、使い方は個別ページへのリンクとして表示する。

使い方ページは、パンくず、対象者、本文、H2が3件以上ある場合の目次、関連FAQ、関連する使い方、問い合わせ導線を表示する。  
画像はMDXとコロケーションせず、`content/images/<guide-id>/`へ置く。  MDXでは`../images/<guide-id>/<filename>`の相対pathで参照し、バンドルURLへ解決する。
操作場所や状態差を文章だけで特定しにくい場合だけ画像を使い、意味のあるaltを設定する。
操作動画は`content/videos/<guide-id>/`へ置き、`HelpVideo`でブラウザ標準のcontrolsと元動画の縦横比を保って表示する。  必要な操作は動画または本文で確認できるようにする。
補助的な端末別手順は`HelpAccordion`で折りたたみ、操作の要点は検索対象になる本文にも記載する。  
本文から体験デモへつなぐ場合は`HelpDemo`を使い、試せることを書いた文の下に枠線の「デモを試す」を置く。  文の中のリンクでは目立たないためである。  デモは読んでいるヘルプを残したまま試せるよう、別タブで開く。

シフト管理シナリオはTSXで構成し、初回だけ行うスタッフ追加と、毎回行う募集、提出、調整・確定、スタッフへの通知を分けて表示する。  見出しの説明の下に、体験デモのシンプル版を開く「デモを試す」を`HelpDemo`で置く。  PCでは「シフト回収の流れ」のStepperをページ内の各説明へ移動する目次として表示し、SPでは非表示にする。4本の音声なし操作動画は同component配下へ配置し、ブラウザの標準controlsで表示する。  確定通知の例は本番のメール生成処理へ架空の固定データを渡して表示し、実ユーザーデータ、通知API、送信処理には接続しない。

PDF・Excel・CSVのダウンロード記事はTSXで構成し、「もっと便利に使う」から開く。
出力ボタンの場所を実画面の画像で示し、未保存の編集を含む画面の勤務内容の出力、Dashboardと同じスタッフ順、形式の選択と保存が始まらない場合の操作を説明する。
記事の末尾にはExcelとGoogle スプレッドシートで開いたシフト表の画像を表示する。各画像は別タブで拡大できる。

組織構造の基本ページはTSXで構成し、3枚の図を中心に、組織を起点とした店舗、スタッフ、管理者、プランの関係と複数組織の切り替えを表示する。  プラン上限表は`ORGANIZATION_PLAN_LIMITS`を参照し、利用人数が複数店舗所属や管理者兼務で重複しないこと、プランが組織単位であることを説明する。動画、認証状態、実ユーザーデータ、Convex APIには接続しない。

通知の基本ページはTSXで構成し、3枚の通知フロー図を中心に、スタッフ登録・シフト管理・管理者招待の通知タイミングと、料金・プランに関する決済関連メールの宛先を表示する。通知条件は現在の通知マトリクスを正本とし、認証状態、実ユーザーデータ、Convex APIには接続しない。

## 検証

build前に、frontmatter、kindと配置、task、feature ID、ID・タイトル・orderの重複、本文、primaryGuide、related、下書き参照を検証する。  
検索ロジックと構造化データはLogic Test、検索・FAQ展開などの操作はStorybook Behavior Test、PC・SPの代表レイアウトはVRTが担当する。

`/help`だけが全文検索用の本文テキストを読み込む。タスクページはFAQ本文と軽量metadataを読み込み、全文検索データを先読みしない。使い方ページでは対象slugのMDX本文・目次・画像・動画だけを遅延読込する。

`scripts/staticSite.ts`は組織構造と通知の基本ページ、シフト管理シナリオ、PDF・Excel・CSVのダウンロード記事、全タスクページ、公開中のguide MDXファイルから組み立てた`/help/<guide-id>`を静的生成する。
sitemapは同じ公開route一覧から生成し、ヘルプには`lastmod`を付けない。

## 関連ファイル

- `src/routes/help.tsx`、`help.index.tsx`、`help.basics.notifications.tsx`、`help.basics.organization-structure.tsx`、`help.scenarios.shift-management.tsx`、`help.scenarios.shift-export.tsx`、`help.tasks.$taskId.tsx`、`help.$slug.tsx`：URL境界
- `src/pages/help/`：ページ入口とhead
- `src/components/features/HelpCenter/helpMeta.ts`、`helpAliases.ts`、`helpNavigation.ts`：軽量metadata、関係、旧URLの解決、構造化データ
- `src/components/features/HelpCenter/helpIndexData.ts`：`/help`だけが使う全文検索・FAQ回答テキスト
- `src/components/features/HelpCenter/helpSearch.ts`：共通検索
- `src/components/features/HelpCenter/faqContent.ts`、`guideContent.ts`：本文コンポーネントと目次
- `src/components/features/HelpCenter/HelpIndex.tsx`、`HelpNotificationBasics.tsx`、`HelpOrganizationStructure.tsx`、`HelpShiftManagementScenario.tsx`、`HelpShiftExport.tsx`、`HelpTask.tsx`、`HelpGuide.tsx`：TOP、通知、組織構造、動画シナリオ、タスク、使い方詳細
- `src/components/features/HelpCenter/helpContent.test.ts`：管理形式と検索のLogic Test
- `scripts/staticSite.ts`、`scripts/sitemap.ts`：静的生成とsitemap

## API

Convex API、認証状態、実ユーザーデータ、外部通知には接続しない。  
公開済みのMDXとTSXのシナリオを静的に表示する。
