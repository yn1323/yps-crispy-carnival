# AGENTS.md

このファイルは、リポジトリ全体で常に守る制約と参照先を示す。
設計原則や作業手順をここへ複製しない。

## IMPORTANT
- 必ず日本語で返答すること

## 適用範囲

- このファイルはリポジトリ全体に適用する。
- 対象ファイルに近い `AGENTS.md` がある場合は、ルートと併せて読む。
- 下位の `AGENTS.md` は、その配下に限り、ルートより具体的な指示を追加する。
- 新しいルールを追加する前に `doc/rules/agent-instructions.md` で配置先を決め、既存の正本を更新する。
- 同じ規則を複数のファイルへ書かず、正本へのリンクだけを置く。

## プロジェクト

店舗スタッフのシフト管理SaaS。
主要構成は React、Vite、TanStack Router、Chakra UI v3、Convex である。

## 言語

- Pull Requestのレビューコメントは日本語で簡潔に書く。
- レビュー結果をユーザーへ伝える場合も日本語で説明する。

## 正本と参照順

作業対象に応じて、次の正本を読む。

- 指示の配置: `doc/rules/agent-instructions.md`
- フロントエンド: `doc/rules/frontend-architecture.md` と `src/AGENTS.md`
- UI/UX: `doc/rules/ui-design.md` と `ui-architect`
- テストの層・配置: `doc/rules/testing-strategy.md` と `test-strategy`
- 検証契約: `doc/specs/full-regression-contracts.md`
- セキュリティ: `doc/rules/security-strategy.md` と `shiftori-security-review`
- Convexの横断設計: `doc/rules/convex-design-strategy.md`
- Convex実装: `convex/_generated/ai/guidelines.md` と `convex/AGENTS.md`
- 保存済みデータ形式の変更やbackfill: `convex-migration-helper`
- E2E: `e2e/AGENTS.md`
- CI/CD: `.github/AGENTS.md`
- 現行実装仕様: コードと設定、`doc/features/` と `doc/features/INDEX.md`
- 業務要件: `doc/specs/organization-billing-business-flow.md`
- 実環境状態: `doc/manual/release-status.md`
- 文書全体の入口: `doc/INDEX.md`
- 人が行う運用手順: `doc/manual/`

同じ層の近い実装を追従更新するだけなら、既存パターンを優先する。
設計方針や検証契約を新設・変更する場合は、対応する規約とSkillを使う。

## Skillの発動条件

- UI/UX、画面構造、レイアウト、状態、マイクロコピーを変更する場合は `ui-architect` を使う。
- テスト層、配置、新しい検証契約を判断する場合は `test-strategy` を使う。
- 認証、認可、IDOR、token、Capability、Webhook、外部副作用、billing、個人情報、retention、redactionに触れる相談・計画・設計・実装・レビューでは、プラン確定前に `shiftori-security-review` を使う。
- 保存済みデータの形を変える、既存documentが新schemaに合わなくなる、またはbackfillが必要な場合は `convex-migration-helper` を使う。
- 公開ページのtitle、description、canonical、OGP、JSON-LD構造化データを追加・変更する場合は `public-page-metadata` を使う。
- Web計測（GA4・GTM）のイベントやパラメータを追加・変更・削除する場合は `web-measurement-events` を使い、本番GTM containerへの反映まで行う。
- 利用者や読者が読む日本語の文章を書く、または書き直す場合は、依頼に名前がなくても仕上げに `yomiyasu` を使う。対象は、UIの説明文、ヘルプと記事の本文、公開ページの文章、`doc/`の文書、Pull Requestの本文である。
  チャットでの返答、作業報告、コード、ログ、設定値、単語だけのラベルには使わない。
  `yomiyasu`の直しがプロジェクトの文章規約と食い違う場合は、プロジェクトの規約を優先する。
  `yomiyasu`で変えたところや確認の記録は返答に含めず、仕上がった文章だけを示す。過程を並べると、使う文章が埋もれるためである。

Skillは特定作業の進め方であり、常時制約や設計原則の正本にしない。

## 変更範囲

- 近い既存実装と同じ境界に置く最小差分を基本とする。
- 依頼に関係しない監査、汎用基盤化、大規模リファクタへ広げない。
- 新しいtable、job、queue、state machine、service、helper、wrapper、registry、runner、監視基盤は、現在の問題または依頼された契約に必要な場合だけ追加する。
- 認証、認可、店舗境界、入力検証、migration、外部副作用の冪等性など、変更に直接関係する安全契約は省略しない。
- 既存のwrapper、policy、共通基盤を優先する。
- テストは変更契約を直接検証する主担当層を一つ選び、異なる失敗境界を検知する場合だけ他層を追加する。

## 調査と提案

- 設定、仕様、外部ツールの挙動について強く勧める、または否定する前に、公式ドキュメントか現在のコードで確認する。
- 調査に基づく提案では、出典と、全文を読んだ件数を示す。

## 報告

- 依頼に複数の項目がある場合は、項目ごとに対応を示す。対応しなかった項目には理由を書く。
- 画面に見える言葉とユーザーが使った言葉で書く。実装の中だけで使う名前で説明しない。
- サブエージェントに並行して任せている間の報告は、終わったもの、残っているもの、次に報告する時点を先頭に書く。
- ユーザーの返事を待つ項目には、決めてもらうこと、それが必要な理由、返事の仕方を同じ箇所に書く。番号や項目名だけで示すと、何が残っていて、なぜ必要かを聞き返される。
- 返事が必要な理由は、利用者や作業に何が起きるかで書く。「案を選んでもらう決まりがある」のような手順の都合を理由にしない。

## 作業環境とGit

- 新しいbranchやworktreeを作らず、現在のcheckoutで作業する。
- 依頼外の既存変更は残し、revert、削除、stageをしない。
- 開発環境を使う前に、このリポジトリのViteとConvexの起動状況を確認し、起動済みのものは再利用する。
- Viteが未起動なら`pnpm dev --strictPort`で起動する。起動済みの場合も、Viteが既定のポート（`http://localhost:3000`）で応答することを必ず確認する。
- 3000番ポートが競合した場合は、別のポートに切り替えずに競合を報告する。
- Convexの接続先が[ローカル環境](#各convex環境への接続)であることを確認し、未起動なら`pnpm convex`で起動する。HTTPSの既定ポート（443番）での接続と同期の完了を必ず確認する。
- Storybookは新規起動しない。
- `.env`は直接複製しない。`pnpm convex:env:setup`は`scripts/setupEnv.ts`のallowlistにある変数を、現在選択中のdeploymentへ同期する。Productionまたは別projectでは使わず、完全修飾deployment名を指定したConvex CLIまたはDashboardで設定する。
- 秘密値や個人情報をログ、文書、コミットへ含めない。

## 自動生成ファイル

次のファイルは手動で編集しない。

- `convex/_generated/`
- `src/routeTree.gen.ts`
- `pnpm-lock.yaml`

## 検証

変更範囲に応じて、`package.json` に定義された検証を実行する。

```bash
pnpm lint
pnpm type-check
pnpm test
pnpm build
```

- 局所変更では対象test projectや対象ファイルを先に実行してよい。
- `lint`のwarningも解消する。
- `pnpm lint`やブラウザを使う検証がsandboxのIPC、listen、ブラウザ起動制限で失敗した場合は、コードの失敗と区別する。
- 実装後に自己レビューを行い、不要な複雑さと重複を除く。
- コードを変更したブランチでは、Pull Requestを作成する前に、ブランチ全体の差分を `code-review` でレビューする。指摘のうち正しさに関わるものだけを直し、好みや書き方の指摘は採用しない。
- AI Agentは画面の見た目と操作の流れを確かめるためにブラウザを操作してよい。
- 必要な契約は自動テストで検証し、ブラウザでの確認で代用しない。

## 文書

- 現在の機能概要を変えた場合は、対応する `doc/features/` を更新する。
- 新しい機能文書を追加した場合は`doc/features/INDEX.md`にリンクする。
- 詳細な実装仕様はコードと設定を正とし、文書へ複製しない。
- 業務要件と現行実装が食い違う場合は、どちらかを暗黙に書き換えず、差分を「要件判断」として報告する。
- Production、migration、外部サービス設定の状態は、実環境証跡のある`doc/manual/release-status.md`だけで確認済みとする。
- `doc/plans/` は意思決定と実装計画の履歴であり、現在仕様の正本にしない。
- `doc/plans/INDEX.md` で未決提案を `Proposed`、進行中を `Active`、完了済みを `History` に分類する。
- 廃止、置換、棄却された資料と時点監査は `doc/archive/` へ移し、現行文書の正本にしない。
- plan文書には参考にしたファイルのパスを記載する。


## mdファイルのコツ

改行は2種類あります。
段落を意識した文章を書くようにしてください。
また、段落内の文章の`。`後は空白を2つ入れて改行することをおすすめします。

- 半角スペースを2つ入れる方法
```md
1行目  
2行目
```

- 段落を分ける方法
```md
1段落目

2段落目
```

<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read
`convex/_generated/ai/guidelines.md` first** for important guidelines on
how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running
`npx convex ai-files install`.

<!-- convex-ai-end -->

## 禁止事項
### 各Convex環境への接続

1. ローカル環境：https://fortunate-mallard-809.convex.cloud
  - 閲覧：許可
  - データ編集：許可
  - 環境変数編集：許可
2. 開発環境：https://knowing-chihuahua-595.convex.cloud
  - 閲覧：要確認
  - データ編集：要確認
  - 環境変数編集：許可
2. 本番環境：https://proficient-kookabura-834.convex.cloud
  - 閲覧：禁止
  - データ編集：禁止
  - 環境変数編集：禁止
