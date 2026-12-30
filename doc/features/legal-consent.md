# 法務同意フロー

管理ユーザーとスタッフそれぞれに、利用規約・プライバシーポリシーの同意を記録する機能。文書版と同意要求版を分け、軽微な文書更新では再同意を求めない。スタッフは未同意でもシフト関連通知を受け取れ、シフト提出などの能動操作時に同意を回収する。初回セットアップで manager として同意したユーザーは同時に manager staff としても同意済みにするため、自分のシフト提出時にスタッフ向け同意欄は表示しない。

管理ユーザー・スタッフ向けプライバシーポリシーは、管理ユーザー等による削除を除き、シフト募集、提出された希望シフト、確定シフトとこれらに関する通知履歴を対象期間の終了日から少なくとも6か月間保持することを明記する。管理ユーザー向けプライバシーポリシーでは、この期間が管理ユーザー自身の法定保存義務を代替しないことも案内する。6か月後の自動削除や自動非表示は実装せず、本文変更に合わせて文書版と同意要求版を更新する。

プライバシーポリシーは、取得する情報、利用目的、アクセス解析と操作の記録（Google アナリティクス、Microsoft Clarity）、AIへ送る情報、外部サービスと外国での取り扱い、安全管理の措置、開示などの請求の手続き、運営者の表記の場所を記載する。  利用規約は、賠償の上限（有料プランは過去12か月の利用料金の合計、支払いのない組織とスタッフは1万円。故意と重大な過失には適用しない）、禁止事項、利用の停止、準拠法と裁判所を定める。

プライバシーポリシーは、店舗、組織、アカウントの削除後に残る氏名とメールアドレスを、削除から1年で消去するか個人を識別できない形に変えると記載している。  この処理は未実装である。  現在の削除処理は氏名とメールアドレスを残す（[データ削除](data-deletion.md)）ため、公開までに実装が要る。

利用規約とプライバシーポリシーでは、同じ店舗で確定シフトを閲覧できるスタッフに、名前と確定した勤務が表示されることを案内する。スタッフ向けプライバシーポリシーでは、この画面に希望シフトのメモやメールアドレスが表示されないことも説明する。

## 関連ファイル

- `convex/legal/documents.ts` — 文書版、同意要求版、公開パス、同意判定 helper
- `convex/legal/queries.ts` / `convex/legal/mutations.ts` / `convex/legal/actions.ts` — スタッフ同意ページ、同意記録、同意依頼メール/LINE
- `convex/schema.ts` — `legalConsentTokens` / `legalConsentEvents` と `users` / `staffs` の最新同意トップレベル項目
- `src/components/features/StaffLegalConsent/` — 同意mutation・状態遷移を持つfeature root
- `src/components/features/StaffLegalConsent/ConsentView/` — スタッフ同意ページ UI
- `src/components/features/Dashboard/LegalReconsentBanner/` — 管理ユーザー再同意バナー
- `src/components/features/Terms/content/` / `src/components/features/PrivacyPolicy/content/` — 法務文書本文（audience別MDX）
- `src/components/shared/LegalDocumentPage/` — 法務文書ページの共通シェルとMDXレンダラー（`legalContent.ts`）
- `doc/manual/legal-versioning.md` — 文書更新時のバージョン更新メモ

## 画面一覧

| 画面 | 役割 |
|---|---|
| `/terms` | audienceを指定しない公開利用規約。管理ユーザー向け本文を表示する |
| `/privacy` | audienceを指定しない公開プライバシーポリシー。管理ユーザー向け本文を表示する |
| `/terms/manager` | 管理ユーザー向け利用規約 |
| `/privacy/manager` | 管理ユーザー向けプライバシーポリシー |
| `/terms/staff` | スタッフ向け利用規約 |
| `/privacy/staff` | スタッフ向けプライバシーポリシー |
| `/legal/staff/consent` | スタッフ向け同意リンクの受け口 |
| 店舗セットアップモーダル | 管理ユーザーの初回同意 |
| ダッシュボード | 管理ユーザーの再同意バナー |
| シフト提出画面 | 未同意/旧バージョン同意スタッフの提出時同意 |

## API一覧

| API | 種別 | 用途 |
|---|---|---|
| `api.legal.queries.getManagerConsentStatus` | query | 管理ユーザーの再同意要否を取得 |
| `api.legal.mutations.acceptManagerLegalConsent` | mutation | 管理ユーザーの再同意を記録 |
| `api.legal.queries.getStaffConsentPageData` | query | スタッフ同意リンクの表示データ取得 |
| `api.legal.mutations.acceptStaffLegalConsent` | mutation | スタッフ同意リンクから同意を記録 |
| `internal.legal.mutations.createStaffConsentToken` | internalMutation | 30日有効のスタッフ同意トークン発行 |
| `internal.legal.actions.sendStaffConsentEmail` | internalAction | スタッフ追加時の同意依頼メール送信 |
| `internal.legal.actions.sendStaffConsentLine` | internalAction | LINE連携後の未同意スタッフへの同意案内 |
| `api.setup.mutations.setupShopAndManager` | mutation | 管理ユーザー同意を含めた店舗初期セットアップ |
| `api.shiftSubmission.mutations.submitShiftRequests` | mutation | 未同意スタッフの提出時同意を記録 |
