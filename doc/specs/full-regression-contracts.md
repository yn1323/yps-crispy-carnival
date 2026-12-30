# Full Regression横断契約表

> 文書種別: 検証契約（テストトレーサビリティ）
>
> コード照合日: 2026-09-01
>
> 部分照合: 2026-12-08（通知の対象集合、スタッフの取り違え、core E2Eのseedに限る。ほかの行は2026-09-01のまま）
>
> 部分照合: 2026-12-09（リリース前の結合テストで足した根拠、`E2E-ORDER-01`、`E2E-STAFFING-01`の統合、体験デモとヘルプのrouteに限る）
>
> 部分照合: 2026-12-13（`E2E-SHIFT-01`と`E2E-AUTOCREATE-01`のスタッフごとの勤務に限る）
>
> 部分照合: 2026-12-27（`SHIFT-CONFIRM-01`の変更通知と`PUBLIC-DEMO-01`のPCでのドラッグ操作に限る）
>
> 対象: シフトリ本体、公開サイト、Convex backend、通知、関連CI

この文書は、シフトリの主要な業務要件と現行機能を一つの主担当テスト層へ対応付ける検証契約である。
個別機能の現在仕様はコード・設定と`doc/features/`、業務要件は`doc/specs/organization-billing-business-flow.md`、テスト層の責務は`doc/rules/testing-strategy.md`、実環境の公開状態は`doc/manual/release-status.md`を正とする。

Full Regressionは一つのE2E suiteではない。
Logic、Frontend Unit、Behavior、VRT、Convex Function、Convex Scenario、E2E、Deployed Smokeが、それぞれ異なる失敗境界を担当し、主要契約に未分類がない状態を指す。

## 現在の判定

現在の判定は**一部成立**である。
認証・tenant、課金、Capability、主要通知、削除、全public HTTP routeは契約IDと主担当層へ分類済みであり、P0に主担当未定または根拠テスト未指定の行はない。

一方、通知種別`other`のID直接指定再送と問い合わせの同一`requestId` replayは期待契約未決である。  AIによるシフト下書きの作成は`SHIFT-AUTOCREATE-AI-01`として実装済みで、プランによる制限はない。  業務要件が有料機能とする「AIシフトたたき台作成」と同じ機能として扱うかは未決である。  プロモーションコードの事前照合は、直接呼出しを制限するserver-side rate limitがなく一部成立である。
core E2Eでは、スタッフごとの勤務を`E2E-SHIFT-01`、`E2E-ORDER-01`、`E2E-EXPORT-01`で3名分、`E2E-AUTOCREATE-01`で4名分確かめる。  管理者本人の1名だけで通すシフト導線も残っている。  同じ募集の下書きを複数の画面から保存したときの契約もない。
これらを既存実装の挙動だけから保証済みにしない。

| 状態 | 判定方法 |
|---|---|
| 実装済み | 現行契約がコードにあり、主担当層の根拠テストを特定できる |
| 一部 | 契約の主要部分は守られるが、明記した失敗境界またはCI実行条件が不足する |
| 未実装 | 契約は確定しているが、実装または主担当テストがない |
| 対象外 | Full Regressionへ含めない理由、再評価条件、代替確認を明記している |

`実装済み`はProductionへのartifact反映やproviderへの実到着を意味しない。

### 外部実行証跡の境界

| 対象 | コードとローカル検証 | 外部実行の確認状態 |
|---|---|---|
| 組織管理・課金経路 | 認証、組織境界、管理者状態、契約状態、上限、Stripe設定のFunction・Scenario Testと課金・Stripe Testで検証する | 実Convex deploymentへの反映、実Stripe API、Stripe Productionの顧客メール設定、Preview / Production、CIはいずれも未確認 |
| Deployed Smoke | HTTP / browser各1契約を`--list`で確認し、VRT baselineと合わせたgateのLogic Test 15件が成功 | 実PreviewへのSmokeは未実行。Production Smokeは対象外 |
| VRT baseline gate | 欠落、directory以外、画像0件、bootstrap条件をLogic Testで確認 | GitHub Actions上のPR比較とdevelop / main bootstrap、VRT capture / compareは未実行 |
| Analytics Dashboard CI | 専用lint、type-check、buildと、secret / URLなしのbuildが成功 | GitHub Actions上の実行とrequired check設定は未確認 |

## 更新方法

機能、public Convex function、HTTP route、通知purpose、認証方式、Capability lifecycle、主要routeを追加または変更した場合は、対応する契約行とsurface表を同じ変更で更新する。
既存E2Eを削除または統合する場合は、契約IDの主担当を先に移し、browserにしかない失敗境界を残す。

各契約には主担当層を一つだけ選ぶ。
根拠欄に複数層がある場合も、補助層は実接続、見た目、複数API後の永続状態など別の失敗境界だけを担当する。

## テスト層の現行配置

| 層 | 現行の入口 | この表で担当する境界 |
|---|---|---|
| Logic | `vitest.config.ts`の`logic` project | 純粋関数、schema、adapter、静的生成物、結果gate |
| Frontend Unit | 同じ`logic` projectの`src/**/*.test.tsx` | hook、form、route、表示分岐をDOMなしまたはjsdomで検査 |
| Behavior | `vitest.config.ts`の`ui` project | Storybook上の操作、状態遷移、Dialog、戻る・再試行 |
| VRT | `vitest.vrt.config.ts`のdesktop / mobile1 / mobile2 project | 代表状態のlayout。文言・全状態の総当たりはしない |
| Convex Function | `vitest.config.ts`の`convex(logic)` project | 単一functionの認証・tenant・入力・副作用0・冪等性 |
| Convex Scenario | `vitest.config.ts`の`convex(scenario)` project | 複数function、scheduler、provider代替をまたぐ永続状態と復旧 |
| E2E | `playwright.config.ts`と`e2e/scenarios/` | 認証・frontend・Convexを実接続し、エラー系を除くハッピーパスを機能ごとに一契約ずつ持つ。契約の一覧は`scripts/assertE2ECoreResults.mjs`を正とする |
| Deployed Smoke | `playwright.deployed.config.ts` | build済みPreviewのHTTP配信とhydrationの2契約。業務操作は重ねない |

Analytics Dashboardの専用build、VRT baseline、E2E / Deployed Smokeの結果件数はCI gateとして別に扱う。
UI test数や静的文言を契約数に数えず、上表のどの失敗境界を守るかで分類する。

## P0のSecurity Lens

| 境界 | Actor / Asset | Trust boundaryとabuse case | Server-side enforcement | 主担当 |
|---|---|---|---|---|
| 管理画面とtenant | Clerkで認証した管理者 / 組織・店舗・人物・シフト・課金状態 | URLやIDを差し替えたIDOR、removed主体による更新 | identityからuser、active membership、対象店舗と組織を毎回解決し、拒否時は副作用を作らない | Convex Function、代表E2E |
| スタッフCapability | 匿名スタッフ / 希望シフトの提出、確定シフト、法務同意、LINE連携 | tokenの用途交換、期限切れ・旧token・削除済み対象の利用、試行連打 | digestまたは保存済みtoken、scope、access kind、TTL、used/revoked、staff・shop・募集の再確認、rate limit | Convex Function、Scenario |
| 匿名HTTP | 問い合わせ・参加申請・削除依頼の利用者 / 個人情報、外部送信コスト、アカウント状態 | CORS迂回、過大body、bot、replay、列挙 | method、Origin、content type、body上限、schema、TurnstileまたはBearer session、rate limit、一般化response | HTTP Function |
| Provider Webhook | LINE、Resend、Stripe / 連携状態、配送状態、課金状態 | 偽造署名、event replay、古いeventによる巻き戻し、mode混在 | raw body署名、event ID dedupe、provider timestampまたはversion、保存済みobjectとの照合 | HTTP Function、Scenario |
| Service HTTP | 内部BIのWorker / 全tenantの集計・要望 | credential不一致、任意query、rate limit回避、過大response | service credential、固定request union、size上限、rate limit、最小DTO、安全なlog | HTTP Function |
| 通知workflow | manager、cron、worker / 宛先、本文、外部コスト | 二重enqueue、stale worker、削除後配送、誤channel、PII残留 | dedupe、lease、operation generation、送信直前再確認、retentionとredaction | Function、Scenario |
| 課金workflow | 組織管理者、Stripe / Subscription、entitlement、請求状態 | 他組織操作、request replay、test/live混在、provider成功後のlocal失敗 | 組織・権限・状態の再解決、object対応とlivemode、operationとidempotency key、recovery | Function、Scenario |
| 削除workflow | 組織管理者、本人、worker / access、PII、業務履歴 | 権限外削除、部分cleanup、削除後の再enqueue、stale lease | 受付時の論理停止、bounded job、lease回収、外部処理前再確認、保持とredactionの分離 | Function、Scenario |

## 認証、法務、利用開始

| 契約ID | 優先 | Actor / 完了 | 起点・状態遷移 | 永続化 | 下流影響 | 負の契約 | 通知 | 主担当層 | 端末 | 状態 | 根拠 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `AUTH-MANAGER-01` | P0 | 匿名利用者が管理画面へ安全にログインし、ログアウトできる | 公開認証画面 → Clerk session → 保護route。logout後は同じrouteから認証画面へ戻る | Clerk session。アプリDBを認証正本にしない | `AuthGuard`、全manager API | 未認証で保護画面を描画しない。元の遷移先以外へ権限を広げない | Clerkの認証通知は外部provider契約であり、アプリ通知に数えない | E2E | Desktop Chrome | 実装済み | `e2e/scenarios/auth-pages.test.ts`（`E2E-AUTH-01`）、`e2e/scenarios/auth-logout.test.ts`（`E2E-AUTH-02`）、`src/components/features/AuthenticatedApp/AuthGuard.test.tsx` |
| `AUTH-TENANT-01` | P0 | 管理者が利用可能な組織・店舗だけを操作する | `/dashboard?org&shop`またはapp routeの`org` → canonical所属と対象を照合 → 有効context | URL。browser storageはHome店舗のhintだけ | Dashboard、管理、人物、シフトの全manager API | 他tenant、候補外URL、removed所属、削除済み店舗を拒否し、別tenantへ暗黙fallbackしない | なし | Convex Function | Desktop ChromeをE2Eで補助 | 実装済み | `convex/organization/access.test.ts`、`convex/dashboard/queries.test.ts`、`src/components/features/AuthenticatedApp/AppOrganizationScope/`、`e2e/scenarios/tenant-switching.test.ts`（`E2E-TENANT-01`） |
| `AUTH-ACCOUNT-METHODS-01` | P1 | 認証済み本人がGoogle、メール、パスワードのログイン方法を変更する | 最新Clerk User確認 → 本人再確認 → 単一変更 → reloadで確定 | Clerk User resource | 次回ログイン。シフト連絡先・請求先には影響させない | 別Userへ副作用を送らない。single-flight。passwordやraw provider errorを保存・表示しない | Clerkによる確認コードだけ。Outbox対象外 | Frontend Unit | Desktop / Mobile | 実装済み | `src/components/features/LoginMethods/index.test.tsx`、`src/components/features/LoginMethods/useLoginMethodsController.test.tsx`、`src/components/features/LoginMethods/index.stories.tsx`、`src/pages/account-security/index.test.tsx` |
| `AUTH-ACCOUNT-EMAIL-COMPAT-01` | P2 | rolling release中の旧clientを安全に停止させる | 旧API呼出し → fail-closed stub → 変更なし | 変更なし | 旧clientだけ | Clerk、user、person、staffを更新しない | なし | Convex Function | 非該当 | 実装済み | `convex/accountEmail/actions.test.ts`、`convex/accountEmail/mutations.test.ts` |
| `LEGAL-CONSENT-01` | P0 | 管理者とスタッフが必要な法務文書へ同意する | 同意要否 → 文書表示 → 明示同意 → versionとevent保存 | managerまたはstaffの同意状態とevent | 管理画面、スタッフ提出 | 未同意、期限切れ・不整合token、他staffを拒否。二重送信しない | 未同意staffにはemail / LINE。既に同意済みなら送らない | Convex Scenario | Mobile影響あり。Behaviorで補助 | 実装済み | `convex/legal/mutations.test.ts`、`convex/legal/queries.test.ts`、`convex/_scenario/legalConsent.test.ts`、`src/components/features/StaffLegalConsent/index.test.tsx`、`src/components/features/StaffLegalConsent/ConsentView/index.stories.tsx` |
| `SETUP-ORGANIZATION-01` | P0 | 所属のない認証済み管理者が最初の1組織、1店舗を作る | `/dashboard` → 認証済み・所属0件 → 店舗、person、manager、staff、position、同意を一transactionで作成。プロモーションコード空欄なら2か月のTrial、有効なら`complimentary.pro` → `/dashboard?org&shop` | 組織、店舗、人物、所属、初期設定、Pro相当・上限50名のTrialとTrial期限、または期限なしの支払い不要Pro相当 | Dashboard、募集作成、通知、課金上限 | 再実行、既存所属、形式不正・設定不備・不一致のコード、途中状態を副作用なしで拒否し、コード値とStripe Customer、Subscription、課金operationを保存しない。事前照合public mutationにはserver-side rate limitがなく、frontendの同一tab制限は直接呼出しで回避できる | 初回LINE連携案内と7日後リマインダーを必要条件で一度だけ予約。Trial期限処理はコード空欄のTrialだけに予約 | Convex Function | Desktop Chromeをコード空欄のTrial経路で補助 | 一部 | `convex/setup/mutations.test.ts`、`convex/_scenario/managerSetup.test.ts`、`e2e/scenarios/manager-setup.test.ts`（`E2E-SETUP-01`） |
| `DASHBOARD-ONBOARDING-01` | P1 | 初回管理者が店舗登録後の4段階案内を完了する | setup済み → 募集・提出確認・スタッフ追加の案内 → dismiss | DBのdismiss状態。3/4確認だけsessionStorage | Dashboardの通常TODO表示 | 破損storageを安全に無視し、pending申請時の自動dismissと手動dismissを重複させない | 2/4は既存メールを開く案内だけ | Frontend Unit | Desktop / Mobile | 実装済み | `src/components/features/Dashboard/DashboardOnboarding/index.test.tsx`、`src/components/features/Dashboard/DashboardOnboarding/OnboardingCallout/index.stories.tsx`、`convex/dashboard/mutations.test.ts` |

## 組織、店舗、人物、権限

| 契約ID | 優先 | Actor / 完了 | 起点・状態遷移 | 永続化 | 下流影響 | 負の契約 | 通知 | 主担当層 | 端末 | 状態 | 根拠 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ORG-CONTEXT-01` | P0 | 管理者が現在の組織・店舗と利用可否を確認する | 選択店舗 → 組織・課金・権限を解決 → 最小DTO | 既存の組織・所属・課金状態を読む | Header、Dashboard、設定、書込可否 | clientの組織ID・role・capabilityを認可にしない | なし | Convex Function | Desktop / Mobile | 実装済み | `convex/dashboard/queries.test.ts`、`convex/organization/queries.test.ts`、`src/components/features/Dashboard/OperationContext/index.test.tsx` |
| `ORG-CREATE-01` | P1 | 既存管理者が別のFree組織を作る | 作成上限内 → 本人profileだけsnapshot → `active.free`組織作成 | 新組織、最初の店舗、person、manager、staff、Free枠の選択対象 | 店舗選択、組織設定、利用人数 | 別人物・既存シフトを複製せず、同一request、上限、rate limit、日次budget、参照元店舗の所属を再確認 | 初回LINE連携案内、7日後リマインダーを必要条件で予約。Trial期限処理は予約しない | Convex Scenario | Desktop / Mobile | 実装済み | `convex/setup/mutations.test.ts`、`convex/_scenario/organizationCreation.test.ts`、`src/components/features/OrganizationSettings/controllers.test.tsx`、`src/pages/dashboard/index.stories.tsx`、`src/components/features/OrganizationSettings/OrganizationCreation/OrganizationCreationDialog.stories.tsx` |
| `ORG-PROFILE-01` | P0 | 管理者が組織名と人物のシフト連絡先を更新する | 対象解決 → 同一組織・person・staff整合性確認 → 一括更新 | organization、organizationPerson、同組織のactive staff | 一覧、通知宛先、請求先とは独立 | 別組織・Clerk・`users.email`・請求先を変更しない。上限超過、利用上限評価不能、不整合1件では全体拒否 | 変更後は新しいシフト連絡先だけを後続通知に使う | Convex Function | Desktop / Mobile | 実装済み | `convex/organization/name.test.ts`、`convex/organization/mutations.test.ts`、`convex/_scenario/staffManagement.test.ts` |
| `SHOP-LIFECYCLE-01` | P0 | 管理者が店舗を追加、切替、削除する | 同一組織・上限内 → 店舗追加、または対象店舗を論理削除 → 未削除店舗を再計算 | shopの組織、`isDeleted` | 店舗filter、Dashboard、シフト操作可否 | 他組織や削除済み店舗への操作を副作用なしで拒否する。上限超過または評価不能では追加を拒否し、整理のための削除を許可する。削除済み店舗を再利用可能へ戻す操作は持たない | なし | Convex Function | Desktop ChromeをE2Eで補助 | 実装済み | `convex/organization/shopManagement.test.ts`、`convex/organization/mutations.test.ts`、`e2e/scenarios/shop-lifecycle.test.ts`（`E2E-SHOP-01`） |
| `PERSON-MEMBERSHIP-01` | P0 | 管理者が一人の人物を複数店舗のスタッフとして追加・解除する | desired-setとpreview取得 → fingerprint再確認 → 一transactionで全差分反映 | organizationPerson、店舗ごとの新規staff、request result | Staff一覧、ShiftForm、提出、通知、回答数 | 他組織、stale、件数超過、異なるintentのrequest replayを全体拒否する | 新規所属だけ必要な案内を予約。登録済み人物の追加では同意依頼を予約せず、募集中シフトの案内はLINEを受信できる人へLINE、それ以外の人へメールで届く。解除後は対象staffの新規通知を止める | Convex Function | Desktop ChromeをE2Eで補助 | 実装済み | `convex/staff/mutations.test.ts`、`convex/organization/userDetailQueries.test.ts`、`convex/_scenario/staffManagement.test.ts`、`src/components/features/ShopDetail/index.stories.tsx`、`e2e/scenarios/shop-staff-membership.test.ts`（`E2E-MEMBERSHIP-01`） |
| `STAFF-ORDER-01` | P1 | 管理者が組織共通のスタッフ表示順を変更し、各店舗へ同じ順序の部分列を反映する | 全店舗filterのeditor取得 → dragまたはkeyboard移動 → fingerprint付き保存 → 組織・店舗scopeへ投影 | order state、組織人物順、未削除店舗のstaff順、店舗のシフト表の並べ方 | スタッフ管理、Dashboard、店舗詳細、シフト表、スタッフ向けの確定シフト、日別のPDF | 他組織、重複・欠落ID、stale fingerprint、契約上限超過を副作用なしで拒否する。不整合またはbounded上限超過では部分順を返さず既存順へ戻す。シフト表の並べ方は、その店舗の管理者だけが保存できる。「固定」と日付選択は勤務や希望で行を動かさない。スタッフ向けの確定シフトは、並び順が有効でない組織で管理者を先にしない | なし | Convex Function | Desktop / Mobile。Frontend Unitで補助 | 実装済み | `convex/appOrganization/staffOrder.test.ts`、`convex/_scenario/staffOrderLifecycle.test.ts`、`src/components/features/OrganizationSettings/staffOrder.test.ts`、`src/components/features/OrganizationSettings/useStaffOrderReorder.test.tsx`、`src/domains/shift/sortStaffs.test.ts`、`convex/shiftBoard/mutations.test.ts`、`convex/shiftBoard/queries.test.ts`、`convex/shiftView/queries.test.ts`、`src/components/features/ShiftExport/daily.test.ts`、`src/components/features/Shift/ShiftForm/stories/staff-sort.stories.tsx`、`src/components/features/ShiftSetup/index.stories.tsx`、`src/components/features/ShiftExport/script.test.ts`、`e2e/scenarios/staff-order-shift-integrity.test.ts`（`E2E-ORDER-01`） |
| `PERSON-ROLE-01` | P0 | 有効管理者が人物の管理者権限だけを外す | 操作可否確認 → manager membership終了 → staff所属維持 | organizationMemberとaudit | 管理画面access、スタッフ通知 | 最後の管理者、本人性不明、他組織を拒否。上限超過または評価不能でも1名以上を残す権限解除を許可し、staff・シフト履歴を消さない | staffなら従来のstaff通知を維持 | Convex Scenario | Desktop / Mobile | 実装済み | `convex/organization/mutations.test.ts`、`convex/_scenario/organizationManagerAddition.test.ts` |
| `STAFF-REGISTRATION-01` | P0 | 匿名スタッフが店舗QRから申請し、管理者が承認または却下する | reusable登録link → 匿名の入力 → 確認コードのメール → コード照合 → pending → manager承認・正式staffまたは却下。削除済み人物との一致も特別確認なしで通常承認する | コード照合前はemail verification（確認待ち）、照合後にメール確認済みのregistration request、承認時に同じpersonをactive化して新しいstaff / legal consentを作る。旧staffと旧credentialは変更しない | Dashboard、Action Inbox、スタッフ一覧、募集通知 | 存在状態を一般化し、1店舗20件上限、bot・rate limit、他店舗承認を拒否する。安全でない人物不整合、account deletion受付済み、利用人数上限は汎用的な承認不可状態へ寄せ、旧staff、シフト提出と割当、権限、ほかの店舗所属、session、magic link、LINE token、canonical LINE linkを復元しない | 承認後の新しいstaffに必要なLINE案内・open募集。組織人物削除後は旧canonical LINE連携を使わない。対象店舗にstaff所属するactive managerへ24時間内の日次digest | Convex Scenario | Mobile影響あり。Behaviorで補助 | 実装済み | `convex/staffRegistration/httpActions.test.ts`、`convex/staffRegistration/emailVerification.test.ts`、`convex/staffRegistration/schemas.test.ts`、`convex/staffRegistration/queries.test.ts`、`convex/staffRegistration/mutations.test.ts`、`convex/staff/mutations.test.ts`、`convex/appOrganization/actionInboxQueries.test.ts`、`convex/_scenario/staffRegistration.test.ts`、`convex/_scenario/organizationPersonRemoval.test.ts`、`src/components/features/StaffRegistration/index.stories.tsx`、`src/components/features/StaffRegistration/useStaffRegistrationController.test.tsx`、`src/pages/app-actions/useActionInboxController.test.tsx` |
| `SHIFT-ELIGIBILITY-01` | P0 | 管理者が店舗ごとにスタッフをシフト対象外・復帰へ切り替える | active staff → excluded / eligible | staffの対象設定。既存draftは保持 | ShiftForm、提出link、通知対象、回答数 | 対象外では新規提出・閲覧・シフト通知を拒否。復帰時に旧credentialを復活させない | 復帰後は必要な新linkだけを発行 | Convex Scenario | Desktop / Mobile | 実装済み | `convex/staff/mutations.test.ts`、`convex/_scenario/staffShiftEligibility.test.ts`、`src/components/features/UserShopDetail/useUserShopMembershipActions.test.ts` |

## 募集、提出、シフト表、Capability

| 契約ID | 優先 | Actor / 完了 | 起点・状態遷移 | 永続化 | 下流影響 | 負の契約 | 通知 | 主担当層 | 端末 | 状態 | 根拠 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `RECRUITMENT-01` | P0 | シフト担当者が募集を作成・削除する | 店舗設定snapshot → open募集作成 → 必要な通知・reminder予約。削除でinactive | recruitment、提出方法・時間snapshot | Dashboard、提出、ShiftBoard、通知fanout | 他店舗、日付不正、上限、削除済みの再利用を拒否。削除時に未完了fanoutを停止 | 募集通知、提出催促、確定催促 | Convex Scenario | Desktop Chrome | 実装済み | `convex/recruitment/mutations.test.ts`、`convex/_scenario/shiftRequestCollection.test.ts`、`convex/_scenario/recruitmentDeletion.test.ts`、`convex/_scenario/recruitmentLifecycle.test.ts` |
| `RECRUITMENT-EDIT-01` | P0 | 管理者が未確定・開始前・締切前の募集条件を編集する | 旧条件・版の照合 → 対象日差分 → 保存 → 再提出 | 募集の版、提出状態、対象外の希望・割当削除 | 提出人数、下書き、Analytics、既存提出URL | 他店舗・期限後・確定後・古い画面を拒否。削除した希望・割当は再拡張しても復活しない | 変更ごとの通知、新版の催促。変更通知は未確定・開始前なら締切後も送信 | Convex Function | Desktop / MobileをBehaviorで補助 | 実装済み | `convex/recruitment/editing.test.ts`、`convex/_scenario/recruitmentEditing.test.ts`、`src/components/features/CreateRecruitmentForm/index.stories.tsx`、`convex/_scenario/recruitmentLifecycle.test.ts` |
| `CAP-SHIFT-SESSION-01` | P0 | 匿名staffが提出または閲覧専用sessionを取得する | magic link → raw tokenを`by_token`で一意照合 → scope付きsession → 用途別の期限・使用済み・失効判定 | raw bearer tokenを`magicLinks.token`へ保存、staff session | 提出query / mutation、確定閲覧 | submitとviewの用途交換、重複token、使用済みview token、失効token、他店舗、削除済みstaff・shop・募集を拒否。rate limit | tokenは募集・確定・再発行通知のCTAに含む。Outbox内のURLはterminal化から30日後にredactする | Convex Function | Mobile ChromeをE2Eで補助 | 実装済み | `convex/staffAuth/mutations.test.ts`、`convex/_scenario/securityBoundaries.test.ts` |
| `SHIFT-SUBMISSION-01` | P0 | staffが時間指定・日付選択・パターン選択で初回提出・再提出する | valid submit session → 入力 → 全置換保存。提出期限後は未確定・開始前の現在未提出者だけ提出可能（編集による再提出待ちを含む） | submission headerと方式別明細、firstSubmittedAt | Dashboard回答数、ShiftBoard、Analytics | 用途違いsession、他店舗、期間外、定休日、不正な勤務パターン、上限超過、利用上限評価不能を既存提出を保って拒否 | なし。募集通知は別契約 | Convex Scenario | Desktop / Mobile Chrome | 実装済み | `convex/shiftSubmission/mutations.test.ts`、`convex/shiftSubmission/queries.test.ts`、`convex/_scenario/shiftRequestCollection.test.ts`、`e2e/scenarios/first-shift-delivery.test.ts`（`E2E-SHIFT-01`）、`e2e/scenarios/release-support-staff-submit.mobile.test.ts`（`E2E-MOBILE-01`） |
| `SHIFT-SUBMISSION-RESULT-01` | P0 | 提出直後のstaffがserver事実に基づく完了状態を見る | URLの募集ID → 保存済みsubmit session・staff・shop・募集・提出record照合 → success / unavailable / retry | 新しい保存はしない | 提出完了画面 | 直接URL、無効session、提出recordなしでは成功表示しない。query失敗と対象外を混同しない | なし | Convex Function | Mobile影響あり。Frontend Unitで補助 | 実装済み | `convex/shiftSubmission/queries.test.ts`、`src/pages/staff-shift-submit-completed/index.test.tsx` |
| `SHIFT-BOARD-DRAFT-01` | P0 | シフト担当者が希望を見て割当を編集し、下書きを保存する | 募集・希望・既存割当読込 → 方式別編集 → validation → 全置換保存 → reload | shiftAssignments | 確定、通知snapshot、staff閲覧 | 他店舗staff / position（削除済みのpositionを含む）、期間外、定休日、overlap、不正時刻、終了後保存を拒否。確定時のポジションの一覧を持たない募集では、同じ店舗の削除済みpositionを受け付ける。未保存離脱を確認 | なし | Convex Scenario | Desktop / Mobile | 実装済み | `convex/shiftBoard/mutations.test.ts`、`convex/shiftBoard/validation.test.ts`、`convex/_scenario/shiftBoardConfirmation.test.ts`、`src/components/features/ShiftBoard/ShiftBoardPage/index.stories.tsx` |
| `SHIFT-SETUP-01` | P1 | 管理者が店舗のポジション、必要人数のテンプレート（時間指定は時間帯ごとの人数を帯で入れてバーで保存、ほかは人数）、スタッフのポジション別のスキル（担当外、見習い、一人前）を設定する | 設定の読込 → 編集 → 一覧の全置換保存。テンプレートは曜日と祝日に当て（同じ曜日や祝日を選んだテンプレートが複数あれば並びの先頭を当てる）、シフト表から日付へ別のテンプレートを当てる。確定時に各日の必要人数を保存する | positions、shiftDayTemplates、shiftDayTemplateOverrides、recruitmentStaffingSnapshots、nationalHolidays（運営者だけが更新）、shopsの休憩の決まり、staffsの属性 | シフト表のくわしく表示、割当の確認事項、スタッフ向け表示のポジション名 | 未認証、別組織、別店舗のposition・staff・template、上限超過、集め方に合わない必要人数、受付時間の外の人数、確定済みの募集と期間外の日への当て直しを拒否し、拒否時にDBを変えない。店舗を作ると「シフト」（既定）と「勤務」を作り、「シフト」は設定ページ、シフト表のポジションの一覧、通知、スタッフ向けの表示に出さない。ポジションを0件にする保存と、名前が「シフト」の行を拒否する。「シフト」を持たない店舗で既定のポジションを外した保存では、一覧の先頭を既定にする。ポジションを削除しても勤務は消さない。削除したポジションと同じ名前で足すと、新しく作らずに、削除したポジションを戻す。前後の空白を除いた名前が「休憩」のポジションは拒否する。確定後にテンプレートを変えても、ポジションの名前を変えても削除しても、確定済みのシフト表は変わらない | なし | Convex Function | Desktop / MobileをBehaviorで補助。設定からシフト表への接続は`E2E-STAFFING-02`、`E2E-STAFFING-04`、下書き保存と再読込、確定とスタッフ向け表示までの接続は`E2E-STAFFING-03` | 実装済み | `convex/shiftSetup/queries.test.ts`、`convex/shiftSetup/mutations.test.ts`、`convex/migrations/m051_shops_add_work_position.test.ts`、`convex/shiftSetup/dayTemplates.test.ts`、`convex/nationalHoliday/mutations.test.ts`、`convex/_scenario/confirmedStaffing.test.ts`、`convex/_scenario/confirmedPositions.test.ts`、`src/components/features/ShiftSetup/index.stories.tsx`、`src/components/shared/StaffingCountBandEditor/index.stories.tsx` |
| `SHIFT-SETUP-ASSIST-01` | P2 | 管理者が店の状況を伝えて、必要人数のテンプレートの下書きを編集中の内容へ入れる | 環境変数で有効な環境だけ → 権限確認とrate limit → 下書きを返す → 管理者が確かめて保存 | 下書きは保存しない。入力した文章も保存しない | 設定ページの編集中の表 | 無効な環境、未認証、別組織、空または長すぎる文章、連打を拒否する。実際のAIにはつながず、必要人数はランダムな値である。Productionでは有効にしない | なし | Convex Function | Desktop / MobileをBehaviorで補助 | 実装済み。実際のAIへの接続は未実装 | `convex/shiftSetup/actions.test.ts`、`convex/shiftSetup/assistDraft.test.ts`、`src/components/features/ShiftSetup/index.stories.tsx` |
| `SHIFT-BOARD-DETAIL-01` | P1 | シフト担当者が「くわしく」表示で、ポジション、休憩、人数と過不足、人ごとの合計、スキルを見ながら割り当てる | シンプル / くわしくの切替 → 入れるポジションまたは休憩を選ぶ（時間指定）、セルのメニューでポジションを選ぶ（パターン選択、日付選択） → 割当 → ポジションごとの人数と、足りない時間・多い時間・見習いだけの時間を確認 → 保存 | shiftAssignmentsの休憩。表示の選択（シンプル / くわしく）は募集ごとに記録し、切り替えたときは店舗にも保存する。最後に選んだポジションは端末のlocalStorage | スタッフ向け表示のポジション名・休憩、確定通知の時刻、PDF・Excel出力 | シンプルは従来の画面と同じにする。記録のない募集は、勤務が保存されていれば「シンプル」で開き、勤務がなければ店舗が最後に選んだ表示で開く。どちらもない未設定の店舗は、初期状態をシンプルにする。スタッフ向けの確定シフトのポジションと休憩は、「くわしく」で作ったシフトだけに出す。  確定通知にはポジション名と休憩を出さず、時刻だけを伝える。確定済みの募集と、期間が終わった募集では、表示を切り替えない。休憩が勤務の外に出る保存と別店舗のpositionを拒否する。パターン選択と日付選択は休憩を扱わず、受け取った休憩を保存しない。担当外のポジションへの割当は確認事項として知らせ、保存を止めない。休憩のない既存の確定は再通知の対象にしない。「シフト」に入っている勤務は、「くわしく」では一覧の先頭のポジションの勤務として表示して数え、保存では「シフト」のまま残す。スタッフ向けの表示と確定通知には「シフト」という名前を出さない。削除したポジションの勤務は、そのポジションのまま、「（削除済み）」を付けるか、日付選択とパターン選択のピルでは名前に打ち消し線を引いて表示し、新しい勤務の選択肢と人数に入れない。スタッフ向けの表示、通知、出力には「削除済み」を付けない | 休憩だけ、またはポジションだけを変えたスタッフは再通知の対象にせず、勤務の時刻を変えたスタッフだけを対象にする | Logic | Desktop / MobileをBehaviorで補助。休憩を入れてから確定、閲覧までの接続は`E2E-MOBILE-03`、下書きのある募集で表示を切り替えて下書きを消すまでの接続は`E2E-AUTOCREATE-01` | 実装済み | `src/domains/shift/breaks.test.ts`、`src/domains/shift/staffing.test.ts`、`src/domains/shift/workTotals.test.ts`、`src/domains/shift/assignmentWarnings.test.ts`、`src/components/features/Shift/ShiftForm/stores.test.ts`、`src/components/features/ShiftBoard/ShiftBoardPage/buildShiftData.test.ts`、`src/domains/shift/buildAssignments.test.ts`、`convex/shiftBoard/mutations.test.ts`、`src/components/features/Shift/ShiftForm/staffingPresentation.test.ts`、`convex/shiftBoard/validation.test.ts`、`convex/shiftBoard/queries.test.ts`、`convex/notification/confirmationSnapshots.test.ts`、`convex/notification/queries.test.ts`、`convex/shiftView/queries.test.ts`、`src/components/features/ShiftBoard/ShiftBoardPage/index.test.tsx`、`src/components/features/ShiftExport/script.test.ts` |
| `SHIFT-BOARD-PATTERN-01` | P1 | シフト担当者がパターン選択の日別の表で、希望と見比べながら勤務パターンへ割り当てる | 希望の輪と割り当てのピルを確認 → セルを押して割当・ポジションの変更・削除 → 点の理由と見出しの「配置/必要」、充足率を確認 → 保存 | shiftAssignments。最後に選んだポジションは端末のlocalStorage | 日付の列の確認事項の件数、確定前の確認 | 希望外・未提出・担当外の割当に橙の点を付け、割当は止めない。時間が重なる勤務パターンの両方への割当には点を付けない。休み希望で割当も連絡事項もない人は表の下にまとめ、割り当てると通常の行へ移す。充足率は足りている人数を勤務パターンの長さで重み付けし、多い分はほかの不足に足さない。不足がない日だけ、多い分も足して100%を超えて出す。スタッフ向けの確定シフトには希望の輪、点、人数を出さない | なし | Logic | Desktop / MobileをBehaviorで補助。提出から確定、閲覧までの接続は`E2E-SHIFT-03` | 実装済み | `src/domains/shift/shiftTypeCells.test.ts`、`src/domains/shift/shiftTypeAssignments.test.ts`、`src/domains/shift/staffingFulfillment.test.ts`、`src/components/features/Shift/ShiftForm/shiftTypeDailyPresentation.test.ts`、`src/components/features/Shift/ShiftForm/stores.test.ts`、`src/components/features/Shift/ShiftForm/pc/ShiftTypeDailyView/index.stories.tsx`、`src/components/features/Shift/ShiftForm/sp/ShiftTypeDailyView/index.stories.tsx`、`src/components/features/Shift/ShiftForm/stories/shift-type-pc-daily.stories.tsx`、`src/components/features/Shift/ShiftForm/stories/shift-type-sp-daily.stories.tsx` |
| `SHIFT-BOARD-DATEONLY-01` | P1 | シフト担当者が日付選択の表で、希望と見比べながら日へ割り当てる | 希望の輪と割り当てのピル、連絡事項を確認 → セルを押して割当・ポジションの変更・削除 → 点の理由と見出しの「配置/必要」、充足率を確認 → 保存 | shiftAssignments。最後に選んだポジションは端末のlocalStorage | 週の一覧と日付の列の確認事項の件数、確定前の確認 | 希望外・未提出・担当外の割当に橙の点を付け、割当は止めない。期間外の日と定休日はセルを描かず、割当を受け付けない。希望も割当も連絡事項もない人は下にまとめ、割り当てると通常の行へ移す。未提出の人はまとめない。充足率は足りている人数を必要人数で割り、多い分はほかの不足に足さない。不足が1つもないときだけ、多い分も足して100%を超えて出す。必要人数のない日は分母に入れない。連絡事項は右端の列に日付順で全文を出す。スタッフ向けの確定シフトには希望の輪、点、人数を出さない | なし | Logic | Desktop / MobileをBehaviorで補助。提出から確定、閲覧までの接続は`E2E-SHIFT-02` | 実装済み | `src/domains/shift/dateOnlyCells.test.ts`、`src/domains/shift/dateOnlyAssignments.test.ts`、`src/domains/shift/staffingFulfillment.test.ts`、`src/components/features/Shift/ShiftForm/dateOnlyPresentation.test.ts`、`src/components/features/Shift/ShiftForm/stores.test.ts`、`src/components/features/Shift/ShiftForm/pc/DateOnlyView/index.stories.tsx`、`src/components/features/Shift/ShiftForm/sp/DateOnlyDailyView/index.stories.tsx`、`src/components/features/Shift/ShiftForm/stories/date-only-pc.stories.tsx`、`src/components/features/Shift/ShiftForm/stories/date-only-sp.stories.tsx` |
| `SHIFT-BOARD-FOLD-01` | P2 | シフト担当者が日別の表で、希望のある人から先に見て割り当てる | 希望のない人のまとまりを確認 → 必要なら開いて割当 | なし（画面の表示だけ） | なし | 3つの提出方法と「シンプル」「くわしく」のどれでも、提出済みで、その日（PCの日付選択はその週）の希望も勤務も連絡事項もない人を下にまとめてたたむ。未提出の人と連絡事項のある人はたたまない。開くと通常の行として並び、割り当てると通常の行へ移る。スタッフ向けの確定シフトではたたまない | なし | Logic | Desktop / MobileをBehaviorで補助 | 実装済み | `src/domains/shift/foldedStaff.test.ts`、`src/domains/shift/shiftTypeCells.test.ts`、`src/domains/shift/dateOnlyCells.test.ts`、`src/components/features/Shift/ShiftForm/shiftTypeDailyPresentation.test.ts`、`src/components/features/Shift/ShiftForm/dateOnlyPresentation.test.ts`、`src/components/features/Shift/ShiftForm/stories/pc-daily.stories.tsx`、`src/components/features/Shift/ShiftForm/stories/sp-daily.stories.tsx`、`src/components/features/Shift/ShiftForm/stories/shift-type-pc-daily.stories.tsx`、`src/components/features/Shift/ShiftForm/stories/date-only-pc.stories.tsx` |
| `SHIFT-AUTOCREATE-01` | P1 | シフト担当者が「くわしく」表示で、希望と必要人数から募集期間の勤務を自動で作る | 担当者の操作 → 過去の確定シフトの集計を取得 → 画面の中で勤務を作る → 下書きをすべて置き換える → 担当者が保存 | 自動作成は保存しない。過去の集計は読むだけ | シフト表の下書き、人数と過不足、確認事項 | 希望のない日と時間、未提出のスタッフ、担当外のポジション、必要人数のない日、定休日へは入れない。必要人数を超えない。作った勤務に確認事項と保存の検査の指摘が出ない。作れる勤務がない場合と集計を読めない場合は下書きを変えない。集計は未認証、別組織、別店舗の募集へ返さず、削除済み・未確定・集め方の違う募集とシフト対象外のスタッフを数えない | なし | Convexの純粋処理のテスト | 集計のqueryはConvex Function、下書きへの取り込みはLogicとFrontend Unit、ダイアログはBehaviorで補助。設定した必要人数と提出済みの希望から作って下書きを再読込するまでの接続は`E2E-AUTOCREATE-01` | 実装済み | `convex/shiftBoard/autoCreate/history.test.ts`、`convex/shiftBoard/autoCreate/slotAssignments.test.ts`、`convex/shiftBoard/autoCreate/timeAssignments.test.ts`、`convex/shiftBoard/queries.test.ts`、`src/domains/shift/autoAssignments.test.ts`、`src/components/features/ShiftBoard/ShiftBoardPage/autoCreateAdapter.test.ts`、`src/components/features/ShiftBoard/ShiftBoardPage/useShiftBoardPageController.staffing.test.tsx`、`src/components/features/Shift/ShiftForm/AutoCreateDialog/index.stories.tsx` |
| `SHIFT-AUTOCREATE-AI-01` | P1 | シフト担当者が「くわしく」表示で、メモを読めるAIに、決まった手順の下書きを見直させる | 担当者の操作 → 権限と回数の確認 → サーバーが希望、必要人数、メモを読む → 決まった手順の下書きを、AIがメモを読んで見直して返す（設定によっては、AIが勤務を一から作る） → 1件ずつ検査 → 下書きをすべて置き換える → 担当者が保存 | 外部のAIの呼び出しと利用料。続けて押した回数の消費。AIを呼んだ回の記録（`aiShiftDraftUsages`）。勤務は保存しない | シフト表の下書き、人数と過不足、確認事項 | 未認証、別組織、別店舗、削除済みの店舗と募集、確定済みの募集では、AIを呼ばず回数も消費しない。AIへ氏名、メールアドレス、IDを送らない。決まりに合わない勤務は捨てる。一から作る場合は、1日ごとに分けて呼び、1回の呼び出しにはその日のデータだけを送る。AIが返した勤務が、決まった手順で作れる勤務時間の半分に満たない日は、決まった手順の勤務で埋める。そういう日が半分を超えた場合は、作れなかったものとして返し、下書きを空にしない。記録は1回の作成を1件にまとめる。下書きを見直す作り方では、捨てた分は元の下書きを残し、メモのない募集ではAIを呼ばない。回数の上限を超えた分はAIを呼ばない。AIでの作成は1つの募集につき上限の回数までで、時間がたっても戻らない。失敗した回は回数に数えず、応答の本文とメモをログに残さない（応答の本文は、開発用の環境で`DEBUG_MODE`を有効にした場合だけ書き出す）。断った原因と失敗の原因は、種類を分けてログに残す。AIがトークンを使った回だけ、組織、店舗、募集、トークン数、その回の設定を記録し、AIへ届かなかった回は記録しない。APIキーのない環境と、時間指定でない募集では使えない。1つの募集で使える回数の上限は、環境変数の`AI_SHIFT_DRAFT_RECRUITMENT_LIMIT`で決める | 外部のAI（Anthropic） | Convex Function | 指示文、データの組み立て、返った勤務の検査はConvexの純粋処理のテスト。画面の呼び出しと失敗の知らせはFrontend Unit、ダイアログはBehaviorで補助。実際のAIとの接続は自動テストの対象外 | 実装済み | `convex/shiftBoard/actions.test.ts`、`convex/shiftBoard/autoCreate/ai/aiDraft.test.ts`、`convex/shiftBoard/queries.test.ts`、`convex/_lib/config.test.ts`、`src/components/features/ShiftBoard/ShiftBoardPage/useShiftBoardPageController.staffing.test.tsx`、`src/components/features/Shift/ShiftForm/AutoCreateDialog/index.stories.tsx` |
| `SHIFT-EXPORT-DATA-01` | P0 | 管理者の画面内容とDashboard順を帳票へ渡す | ShiftBoardの現在値と順序 → テンプレート・対象・上限検証 → タブ間転送 | DB書き込みなし | 出力専用ページ | 他利用者・他組織・他店舗・不正payload・期限切れ・過大データを拒否。保存済み割当へfallbackしない | 保存・確定・通知0件 | Frontend Unit | 並び順と認可はConvex Function | 実装済み | `src/components/features/ShiftExport/transfer.test.tsx`、`convex/shiftBoard/exportOrder.test.ts` |
| `SHIFT-EXPORT-FILE-01` | P1 | 画面の勤務内容をA4横のPDFと編集可能なExcelへ出力する | 共通モデル → 全期間または15日以上で前後半分割・期間ごとにスタッフ縦改ページ → ローカルファイル | browser内のBlobのみ | 保存リンク、プレビュー | 区間ごとの2行時間・定休日・名称・Dashboard順を共通化し、状態ラベルと通知状況を含めないし、文字列をExcel数式に変換しない。分割時は日付と勤務欄を一致させ、前半の全スタッフ分から後半へ進む。Excelは期間ごとにシートを分け、長いパターン名と折り返し分の行高を保持する。日別は、勤務のある人だけを開始順に並べた1日1ページのバーにし、休憩と削除済みのスタッフを人数に数えない | なし | Logic | 分割切替と、一覧・日別の切替の即時反映をBehaviorで補助 | 実装済み | `src/components/features/ShiftExport/script.test.ts`、`src/components/features/ShiftExport/layout.test.ts`、`src/components/features/ShiftExport/daily.test.ts`、`src/components/features/ShiftExport/dailyLayout.test.ts`、`src/components/features/ShiftExport/excel.test.ts`、`src/components/features/ShiftExport/pdf.test.ts`、`src/components/features/ShiftExport/index.stories.tsx` |
| `SHIFT-EXPORT-LIFECYCLE-01` | P0 | 出力許可のある画面内容を別タブで作成・保存する | 未保存も許可・busyを停止 → タブ間転送・受領（Android・iPhone・iPadのPWAは未保存を止め、同じタブの保存領域へ置いて同じ画面で開く） → bare認証page・24時間のタブ内保持 → single-flight生成 → 保存 / 失敗再試行 | URLを再生成・scope変更・終了時に破棄 | 出力導線とfallback保存link | 認可喪失・利用者切替・期限切れ・分割設定変更で古いファイルを公開しない | なし | Frontend Unit | Desktop / MobileをBehaviorで補助 | 実装済み | `src/components/features/ShiftBoard/ShiftBoardPage/useShiftBoardPageController.export.test.tsx`、`src/components/features/ShiftExport/transfer.test.tsx`、`src/components/features/ShiftExport/useExportDownload.test.tsx`、`src/pages/shift-export/index.test.tsx`、`src/components/features/ShiftExport/index.stories.tsx` |
| `SHIFT-CONFIRM-01` | P0 | シフト担当者が保存済み割当を確定し、変更対象だけへ通知を予約する | draft → confirmed → snapshot比較 → durable fanout | recruitment status、confirmation snapshot、fanout operation | Dashboard、staff view、通知履歴、Analytics | 直前の通知と勤務時間が異なれば、以前の時間に戻しても対象者ごとに1件予約する。同じ操作の連打で重複させない。削除・終了・旧generationを拒否 | 確定通知または変更通知。view capability付き | Convex Scenario | Desktop Chrome | 実装済み | `convex/shiftBoard/mutations.test.ts`、`convex/notification/confirmationSnapshots.test.ts`、`convex/_scenario/shiftBoardConfirmation.test.ts`、`e2e/scenarios/first-shift-delivery.test.ts`、`convex/_scenario/notificationIsolation.test.ts` |
| `SHIFT-VIEW-REISSUE-01` | P0 | staffが確定シフトを閲覧し、無効linkから再発行を依頼する | view session → confirmed data表示。無効linkでcanonical募集確認 → 一般化した再発行受付 | view session、再発行Outbox、新しいview link | staff閲覧、通知履歴 | submit sessionで閲覧不可。未確定・削除済み・他店舗を拒否。メール一致を列挙せず連打をdedupe | 再発行通知。新しいview CTA | Convex Scenario | Mobile影響あり。Frontend Unitで補助 | 実装済み | `convex/shiftView/queries.test.ts`、`convex/staffAuth/queries.test.ts`、`convex/staffAuth/mutations.test.ts`、`convex/_scenario/shiftViewReissue.test.ts` |
| `CAP-LINE-LINK-01` | P0 | managerが発行した組織専用URLからstaffがLINEを組織人物へ連携する | newest-only token → OAuth state / code検証 → used → provider userとorganization person link。同じ組織の現在・今後の全staff所属で共通利用 | 72時間token、used/revoked、組織人物link generation、global friendship state | 全所属店舗の通知channel、follow状態、個別案内 | 旧・使用済み・期限切れ・別組織・削除済み・一つのLINE利用者による51組織目の連携・利用上限評価不能をprovider通信前と永続化直前に拒否。同一組織の別人物によるLINE ID奪取を拒否し、拒否時もtoken試行をrate limitする | 初回連携後とfollow復帰時はactive membershipのopen募集を必要条件で通知 | Convex Scenario | Mobile影響あり | 一部。Production切替は別証跡。LINE利用者50組織境界の直接testは未追加 | `convex/line/mutations.test.ts`、`convex/line/actions.test.ts`、`convex/_scenario/lineNotification.test.ts`、`src/components/features/LineCallback/index.test.tsx` |
| `CAP-LEGAL-01` | P0 | staffが法務同意linkを一回利用する | 30日token → page data → 同意 → used | tokenとconsent version / event | staff提出可否 | 重複token、期限切れ、他店舗、別staffで同意させない | 法務同意依頼 | Convex Function | Mobile | 実装済み | `convex/legal/mutations.test.ts`、`convex/legal/queries.test.ts` |
| `CAP-REGISTRATION-LINK-01` | P0 | managerが店舗専用の再利用可能な登録URLを取得し、必要時に再発行する | manager確認 → active link取得または作成 → 明示確認付きrotateで旧link失効と新link発行を一transaction化 → newest-only linkを公開申請で利用 | shopRegistrationLinkのactive 1件、旧linkのrevokedAt、tokenを含まないaudit | 匿名登録pageとHTTP受付。rotation前のpending申請は維持 | 他店舗、削除済み、上限超過、利用上限評価不能、旧token、active重複を拒否する。同じexpected linkのretryは新しいlinkを増やさず現在値を返し、raw secretをaudit・logへ出さない | なし | Convex Function | Mobile影響あり。Behavior / VRTで補助 | 実装済み | `convex/staffRegistration/queries.test.ts`、`convex/staffRegistration/mutations.test.ts`、`convex/staffRegistration/httpActions.test.ts`、`convex/_scenario/staffRegistration.test.ts`、`src/components/features/Dashboard/StaffManagement/StaffInvitationDialog.stories.tsx` |
| `FEATURE-REQUEST-01` | P1 | managerまたはstaff sessionが200文字以内の要望を送る | 新appは店舗が親shellで検証済みなら店舗、未解決なら組織を内部対象にする。旧manager画面とstaff sessionは現在店舗を対象にする → actor確認 → requestIdで冪等保存 → 内部BI一覧 | organizationIdまたはshopIdの一方を持つfeatureRequest | Analytics Dashboard `/requests` | clientのuser / staff IDを信用しない。新appではDialogに対象選択を置かず、任意の店舗へ暗黙fallbackしない。serverでcanonicalな組織所属、店舗と組織の一致、店舗と親組織の削除状態、有料機能のwrite policyを再確認し、他組織、削除済み店舗、removed所属、重複requestを拒否する | なし | Convex Scenario | Desktop / Mobile | 実装済み | `convex/featureRequest/mutations.test.ts`、`convex/_scenario/featureRequest.test.ts`、`src/components/features/AuthenticatedApp/AppOrganizationScope/featureRequestScope.test.ts`、`src/components/features/FeatureRequestDialog/appScope.test.ts`、`src/components/features/FeatureRequestDialog/index.stories.tsx` |

`magicLinks.token`は現行schemaでraw bearer tokenのまま保持され、`by_token` indexで照合される。
view linkは`expiresAt`と`usedAt`、submit linkは募集状態とシフト開始日のcutoffで利用可否を決め、スタッフの対象外化・所属解除・店舗削除では`revokedAt`を設定する。

通知Outbox内のcapability URLはterminal化から30日後にredactするが、`magicLinks.token`自体をdigest化、redact、pruneする処理は現行実装にない。
この残存raw credentialはsecurity debtであり、digest migrationと既存rowの移行・retention設計は今回の文書訂正に含めず、別のschema migrationとして扱う。

## 通知、配送、復旧

| 契約ID | 優先 | Actor / 完了 | 起点・状態遷移 | 永続化 | 下流影響 | 負の契約 | 通知 | 主担当層 | 端末 | 状態 | 根拠 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `NOTIFY-OUTBOX-01` | P0 | mutation / cronが通知意図を永続化し、workerが安全に配送する | enqueue → pending → processing → sent / pending retry / failed / cancelled | Outbox、delivery event、history、failure inbox | 外部email / LINE、管理画面履歴 | active dedupe重複なし。lease期限前の二重claim、stale worker完了、削除後送信を拒否。業務通知はprovider送信直前に上限状態を再判定して停止し、請求先メールアドレス変更通知は維持する | シフトリが送るbusiness通知と請求先変更通知の共通基盤 | Convex Scenario | 非該当 | 実装済み | `convex/notificationOutbox/enqueue.test.ts`、`convex/notificationOutbox/mutations.test.ts`、`convex/_scenario/notificationDelivery.test.ts` |
| `NOTIFY-FANOUT-01` | P0 | 募集・確定操作が対象staff集合へ取りこぼしなく通知を予約する | semantic operation → bounded target snapshot → batch claim → complete / recover / supersede | fanout operation、cursor、target key、Outbox | 通知履歴、capability、Dashboard | 最大50人。重複・別世代・削除・対象外を送らず、中断後も同じprovider idempotency key | 募集、確定、個別再送 | Convex Scenario | 非該当 | 実装済み | `convex/notification/fanout.test.ts`、`convex/notification/actions.test.ts`、`convex/_scenario/notificationDelivery.test.ts` |
| `NOTIFY-CHANNEL-01` | P0 | 対象staffまたはmanagerへ現在有効なchannelを一つ選ぶ | recipient再解決 → LINE利用可ならLINE、それ以外email → quota時fallback | 選択結果はOutbox payload / historyに固定 | 外部送信、履歴 | 選ばれないchannel、他店舗、削除済み、古いemailへ送らない。店舗管理通知は対象店舗のstaff所属のないmanagerへ送らない。LINE 429とquota fallbackを混同しない | businessはLINE / email。請求先変更通知はemailのみ | Convex Scenario | 非該当 | 実装済み | `convex/_lib/notification.test.ts`、`convex/_scenario/lineNotification.test.ts`、`convex/notificationOutbox/actions.test.ts` |
| `NOTIFY-HISTORY-01` | P0 | managerがstaff別の送信・配信状態だけを確認する | enqueue / provider event → safe metadata projection → pagination | notificationHistory。staff / shop削除まで | 店舗別staff設定 | 宛先、本文、token、raw errorを保存・返却しない。他店舗・削除済みstaffを拒否 | 送信待ち、送信済み、email配信済み等を区別 | Convex Scenario | Desktop / Mobile | 実装済み | `convex/notificationOutbox/history.test.ts`、`convex/_scenario/notificationHistory.test.ts`、`src/components/features/StaffNotificationHistory/useStaffNotificationHistory.test.ts` |
| `NOTIFY-FAILURE-01` | P0 | managerがDashboard対象の不達を再通知または無視する | provider / worker failure → open → retryingまたはresolved → 再失敗でopen | failure inboxとaudit metadata | Dashboard TODO、日次manager reminder | 同一店舗・actionable・openだけを操作。再通知を配送完了と表示しない。届かなかった理由は、Resendのbounceから読み取れた2種類のメール不達だけに付け、LINEの不達と送信時のエラーには付けない | failure reminder digest。再通知は元purposeへ戻す | Convex Function | Desktop / Mobile | 実装済み | `convex/notificationOutbox/failureResend.test.ts`、`convex/notificationOutbox/queries.test.ts`、`src/components/features/Dashboard/NotificationFailureRecovery/index.test.tsx`、`convex/_scenario/notificationDelivery.test.ts`、`e2e/scenarios/notification-failure-recovery.test.ts`（`E2E-NOTIFY-01`） |
| `NOTIFY-OTHER-RESEND-01` | P1 | IDを直接指定された`other`通知失敗をどう扱うか | 現在は一覧非表示だが`resendFailure`がactionable判定を再適用しない | 現行failure / Outbox | 非表示public mutationの副作用 | 許可か拒否かを仕様確定するまで新しい期待値を固定しない | `other` | 未決 | 非該当 | 対象外（仕様未決） | `doc/features/notification-failure-dashboard.md`、`doc/plans/2026-08-12_テスト充足度監査_改善計画.md` |
| `NOTIFY-RETENTION-01` | P0 | maintenanceが通知payloadと生errorを期限後にredactする | terminal + 30日 → redact。delivery eventは90日後prune | safe metadataを保持し、宛先・本文・capability・raw errorを除去 | 運用probe、個人情報保持 | pending / processingを早期redactしない。再実行で結果を変えない | なし | Convex Function | 非該当 | 実装済み | `convex/notificationOutbox/maintenance.test.ts`、`convex/notificationOutbox/redaction.test.ts`、`convex/notificationOutbox/migration.test.ts` |

### 通知purposeの分類

`accepted`、`scheduled`、`retrying`はproviderへの実到着を意味しない。
E2Eは代表CTAとのbrowser接続だけを守り、対象集合、channel、件数、dedupe、fallbackはFunctionまたはScenarioを主担当にする。

| Trigger / purpose | Channel / 対象 / CTA | 負の契約 | 契約ID | 状態と根拠 |
|---|---|---|---|---|
| 募集作成・現在募集中の個別再送 | staffへLINE優先、email fallback。提出CTA | 対象外・削除済み・提出期限後・別店舗へ0件。semantic targetでdedupe | `RECRUITMENT-01`、`NOTIFY-FANOUT-01` | 実装済み。`convex/notification/actions.test.ts`、`convex/_scenario/shiftRequestCollection.test.ts` |
| 募集条件の変更 | 対象staff全員へ編集ごとの差分を通知。提出期限は常に表示し、既存提出URLへ案内 | 確定後・開始後・削除済み・無効対象へ0件。締切後は許可し、連続編集で差分を混ぜない。再試行・fallbackでも本文を保持し、明示再通知は最新編集を使う | `RECRUITMENT-EDIT-01` | 実装済み。`convex/notification/recruitmentEditing.test.ts`、`convex/notification/templates.test.ts` |
| 提出期限前のstaff催促 | 未提出staffへLINE優先、email fallback。提出CTA | 提出済み、対象外、削除済み、提出期限条件外へ0件 | `NOTIFY-FANOUT-01` | 実装済み。`convex/notification/reminderQueries.test.ts`、`convex/_scenario/shiftRequestCollection.test.ts` |
| 確定・変更・現在確定シフトの個別再送 | 変更対象staffへLINE優先、email fallback。view CTA | 変更通知では直前と同じ勤務を重複送信しない。旧generation、対象外、削除済みへ0件 | `SHIFT-CONFIRM-01`、`NOTIFY-FANOUT-01` | 実装済み。`convex/notification/confirmationSnapshots.test.ts`、`convex/_scenario/shiftBoardConfirmation.test.ts`、`convex/_scenario/notificationIsolation.test.ts` |
| view link再発行 | 一致するstaffへemail / LINEの現行選択。新view CTA | 一致有無を一般化し、短時間連打でjobを増やさない | `SHIFT-VIEW-REISSUE-01` | 実装済み。`convex/staffAuth/mutations.test.ts`、`convex/_scenario/shiftViewReissue.test.ts` |
| LINE連携案内 | 組織で未連携のstaffのシフト連絡先email。組織共通のLINE連携CTA | 連携済みperson、削除済み・emailなし・別組織を拒否し、再送時は旧tokenを使わない | `CAP-LINE-LINK-01` | 実装済み。`convex/line/mutations.test.ts`、`convex/staff/mutations.test.ts`、`convex/staffRegistration/mutations.test.ts` |
| 法務同意依頼 | 未同意staffへLINE優先、email fallback。同意CTA | 同意済み・削除済みへ0件 | `LEGAL-CONSENT-01`、`CAP-LEGAL-01` | 実装済み。`convex/legal/mutations.test.ts`、`convex/_scenario/legalConsent.test.ts` |
| スタッフ参加申請digest | 直近24時間にpendingがある店舗にstaff所属するactive manager。LINE優先、email fallback、Dashboard CTA | 申請者PII・件数を本文へ出さず、古い申請だけまたは店舗所属managerが0人なら0件 | `STAFF-REGISTRATION-01` | 実装済み。`convex/staffRegistration/actions.test.ts`、`convex/staffRegistration/notificationQueries.test.ts` |
| 不達通知digest | 直近24時間のopen failureがある店舗にstaff所属するactive manager。LINE優先、email fallback、Dashboard CTA | 店舗所属managerが0人なら0件。digest自身の失敗をFailureInboxへ載せない | `NOTIFY-FAILURE-01` | 実装済み。`convex/notificationOutbox/failureReminderQueries.test.ts` |
| 提出期限翌日の確定催促 | 未確定募集の店舗にstaff所属するactive manager。LINE優先、email fallback、Dashboard CTA | 確定済み・削除済み・予定時刻が過去、または店舗所属managerが0人なら0件。FailureInbox抑止 | `RECRUITMENT-01` | 実装済み。`convex/shiftConfirmationReminder/queries.test.ts`、`convex/recruitment/mutations.test.ts` |
| 初回店舗登録7日後の本番募集案内 | 本人以外の対象staffがいない店舗にstaff所属するactive manager。LINE優先、email fallback、Dashboard CTA | 条件解消済み、削除済み、非active manager、または店舗所属managerが0人なら0件。FailureInbox抑止 | `SETUP-ORGANIZATION-01` | 実装済み。`convex/shopActivationReminder/actions.test.ts`、`convex/shopActivationReminder/queries.test.ts` |
| 請求先メールアドレス変更 | 全active managerの現在のシフト連絡先へemailのみ | LINEとremoved managerへ0件。同一`requestId`の再実行で追加0件。対象集合と件数を完全一致 | `BILLING-NOTIFICATION-01` | 実装済み。`convex/organizationBilling/mutations.test.ts`、`convex/organizationBilling/actions.test.ts` |
| Trial終了、契約開始・変更・解約、支払い失敗、Free移行、再契約 | シフトリから送らない。Stripeの請求書、領収書、決済関連通知へ委ねる | 組織課金のOutboxと予約jobが0件 | `BILLING-NOTIFICATION-01` | 実装済み。`convex/organizationBilling/mutations.test.ts`、`convex/organizationBilling/actions.test.ts`、`convex/organizationStripe/actions.test.ts` |
| 管理者招待・受諾完了 | 招待先email、受諾後のactive manager | 発行と再送は招待先へ各version 1件。旧version、取消済み、期限切れ、removed issuerへ0件 | `MANAGER-INVITATION-01` | 実装済み。`convex/organizationInvitation/mutations.test.ts`、`convex/notification/templates.test.ts`、`convex/_scenario/staffManagerInvitation.test.ts` |

通常業務通知は、未承認の管理者招待を除く実利用数から送信直前に利用上限状態を導出する。
上限超過または利用上限評価不能では業務通知のprovider呼び出しを開始せず、請求先メールアドレス変更通知、請求処理、署名済みWebhookは停止しない。

## 課金、削除、データ寿命

| 契約ID | 優先 | Actor / 完了 | 起点・状態遷移 | 永続化 | 下流影響 | 負の契約 | 通知 | 主担当層 | 端末 | 状態 | 根拠 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `BILLING-ENTITLEMENT-01` | P0 | 組織管理者が現在のプランと利用上限の範囲で業務操作する | 保存済みplan / lifecycle＋未承認招待を除く実利用数 → entitlement / limits / write permission。`initialPaymentPending`は支払い成功前の有料権限を持たず、`paymentTerminationPending`はFree権限へ投影する | organizationBillingStateへplan / lifecycleだけを保存。上限超過と評価不能は保存しない | 人物、店舗、管理者、Dashboard、ShiftBoard | UIの表示やclient roleを信用せず、支払い成功前と検証済み未払い後に有料権限を許可しない。上限超過または評価不能では整理・課金・終了操作だけを許可し、支払い不要Pro相当をStripeへ接続しない | 請求先変更通知は別契約 | Convex Function | Desktop / Mobile | 実装済み | `convex/organizationBilling/policy.test.ts`、`convex/organizationBilling/mutations.test.ts`、`convex/dashboard/queries.test.ts`、`convex/_scenario/organizationUsageLimitGuard.test.ts` |
| `BILLING-CHECKOUT-01` | P0 | active managerが有料プラン価格を確認し、Checkout / Portalを開始する。未完了の支払いまたはTrialの支払い方法登録を再開または明示的に終了する | action context再解決 → Price / Customer / Subscription / livemode確認 → session作成。TrialのSetup Checkoutでは検証済みのプラン、料金、税区分、請求周期と、登録時点では未請求である説明を確定ボタン付近へ表示する → プラン操作Dialogはhistory guardを登録せず、同じ課金ページを表示中なら一度だけ遷移する。ページ離脱後の遅延結果では遷移せず、課金画面の初回表示と`pageshow`復元でSessionを再照合する | billing operation、provider mapping。Trialの取消ではoperationだけを解放しTrialを維持する | 課金画面、Webhook収束 | 他組織、removed所属、対象外state、test/live混在、支払い不要Pro相当、設定不備をprovider到達前に拒否する。別Customer、Price、generation、modeのSessionを再開または取消せず、`complete` Sessionをexpireしない。導入前のretrying operationへ新しいCheckout表示payloadを混ぜない | シフトリの課金メールは0件。Stripeの決済関連通知は外部設定 | Frontend Unit / Convex Function | Desktop / Mobile | 実装済み。実provider / deployment未確認 | `convex/organizationStripe/actions.test.ts`（組織scope Actionを直接検証）、`convex/organizationStripe/config.test.ts`、`src/components/features/OrganizationSettings/controllers.test.tsx`、`src/components/features/OrganizationSettings/BillingSettings/BillingActionDialog.test.tsx`、`src/components/features/OrganizationSettings/BillingSettings/actionAdapter.test.ts`、`src/components/features/OrganizationSettings/PlanAndPaymentSection.stories.tsx` |
| `BILLING-PLAN-CHANGE-01` | P0 | active managerが有料プラン変更、期間末解約、予約取消を完了する | preview → operation → Stripe確認 → active / scheduledへ収束。StandardからProだけを即時の日割り請求とし、支払い未確認ではStandardを維持する。ProからStandardと有料プランからFreeは期間末に適用する | operation、subscription snapshot、billing state | entitlement、利用上限、Dashboard | 他組織、removed所属、対象外state、test/live混在を副作用前に拒否する。上限超過を理由に下位active planの適用を拒否せず、ローカル期限だけでprovider確認前に確定しない | 状態遷移によるシフトリの課金メールは0件 | Convex Scenario | Desktop / Mobile | 実装済み。実provider / deployment未確認 | `convex/organizationStripe/actions.test.ts`（組織scope Actionを直接検証）、`convex/_scenario/organizationPaidPlanChanges.test.ts` |
| `BILLING-PAYMENT-FAILURE-01` | P0 | Stripe Webhookとinternal workerが検証済みの支払い失敗をFreeへ安全に収束させ、active managerが理由と再契約導線を確認する | 署名済みWebhook → Event・最新Invoice・Subscription再取得 → `paymentTerminationPending`でFree権限を即時適用 → Subscription終了・Invoiceの`auto_advance: false` → provider確認 → `active.free`＋`paymentFailed`理由 | webhook receipt、operation、subscription snapshot、billing stateと変更理由 | 終了処理中からのFree entitlement、未承認招待の失効、Dashboardとプラン画面のAlert、完了後の再契約導線 | 偽造、重複、順不同、古いInvoice、別組織、test/live混在を拒否する。終了処理中に有料権限と新契約を許可せず、`customer.subscription.deleted`だけで失敗理由を設定せず、旧Subscriptionの遅延`invoice.paid`で自動復帰・理由消去しない | シフトリの課金メールは0件。Stripe顧客メールは外部設定 | Convex Scenario | Desktop / Mobile | 実装済み。Stripe Sandbox / deployment未確認 | [変更計画](../plans/2026-08-29_プラン遷移簡素化と支払い失敗対応_変更計画.md)、`convex/_scenario/organizationPaidPlanChanges.test.ts`、`convex/organizationStripe/actions.test.ts`、`convex/organizationBilling/mutations.test.ts`、`convex/dashboard/queries.test.ts` |
| `BILLING-TRIAL-CANCEL-01` | P0 | active managerがTrialの継続予約を一度だけ取り消す | cancel request → subscription / generation単位のsingle-flight → provider取消 → local収束 / recovery | 一つのbilling operationと安定idempotency key | Trial終了時の`active.free`移行、実利用から導出するFree上限状態、再契約導線 | 未認証、removed所属、他組織、対象外stateは副作用0 | シフトリの課金メールは0件 | Convex Function | Desktop / Mobile | 実装済み。実provider / deployment未確認 | `convex/organizationStripe/actions.test.ts`（組織scope Actionを直接検証） |
| `BILLING-NOTIFICATION-01` | P0 | active managerが請求先メールアドレスを変更し、全active managerへ変更通知を一度だけ予約する | `updateBillingEmailForOrganization` → 監査とStripe同期を予約 → recipient再解決 → email Outbox | organization、audit、Outbox、`requestId`由来のdedupe key | 全有効管理者が請求先変更を認識する | LINE、removed manager、古いシフト連絡先へ0件。同値更新と同一`requestId`の再実行で追加0件。Trial、契約開始・変更・解約、支払い失敗、Free移行、再契約ではOutboxと予約jobが0件 | purpose=`billing`、請求先変更emailのみ | Convex Function | 非該当 | 実装済み | `convex/organizationBilling/mutations.test.ts`、`convex/organizationBilling/actions.test.ts`、`convex/organizationStripe/actions.test.ts` |
| `MANAGER-INVITATION-01` | P0 | 有効な管理者が人物を招待し、受取人がログイン中のアカウントを確かめて管理者になる | strict issue / explicit resend → preview → login / signup → アカウントの確認と「参加する」 → token消費 → manager membership | invitation、外部人物は承認時だけperson / membership、reservation、audit | 組織access、管理者上限、通知、管理者設定 | token、接続済みaccountの一致、登録済みaccountの拒否、issuer authority、上限、tenant、期限、versionを再確認し、拒否時は副作用0 | 招待、受諾完了。招待versionと受信者ごとのdedupeで重複予約しない | Convex Scenario | Desktop ChromeをE2Eで補助 | 実装済み。実provider配送未確認 | `convex/organizationInvitation/mutations.test.ts`、`convex/organizationInvitation/acceptanceActions.test.ts`、`convex/organization/mutations.test.ts`、`convex/_scenario/staffManagerInvitation.test.ts`、`convex/_scenario/organizationManagerAddition.test.ts`、`src/components/features/ManagerSettings/controllers.test.tsx`、`src/components/features/ManagerSettings/presentation.test.ts`、`src/components/features/ManagerSettings/index.stories.tsx`、`src/components/features/ManagerInvitationAcceptance/index.test.tsx`、`src/components/features/ManagerInvitationAcceptance/index.stories.tsx` |
| `DELETE-PERSON-01` | P0 | 管理者が人物を店舗または組織から安全に外す | preview → membership / person removal → access即時停止 → bounded cleanup。再追加は手入力・QR承認とも削除履歴の特別確認なしで通常追加する | staff / personの論理状態、audit、cleanup。再追加は同じpersonをactive化して新しいstaff IDを作る | 将来割当、session、token、LINE、通知、回答数 | 店舗からの解除は過去履歴・管理者権限・組織人物・別店舗とcanonical LINE連携を維持し得る。他組織、stale previewは拒否する。active managerの組織からの人物削除は先に権限解除を要求する。組織人物削除後の再追加は旧staff、シフト提出と割当、管理者権限、ほかの店舗所属、session、magic link、LINE token、canonical LINE linkを復元せず、account deletion受付済み・安全でない不整合・利用人数上限を汎用的に拒否する | 削除後の新規通知0件。再追加後は新しいstaffに必要な通知だけを予約する | Convex Scenario | Desktop / Mobile | 実装済み | `convex/organization/personRemoval.test.ts`、`convex/organization/mutations.test.ts`、`convex/staff/mutations.test.ts`、`convex/staffRegistration/queries.test.ts`、`convex/staffRegistration/mutations.test.ts`、`convex/_scenario/organizationPersonRemoval.test.ts`、`convex/_scenario/staffRegistration.test.ts`、`convex/_scenario/securityBoundaries.test.ts` |
| `DELETE-SHOP-ORGANIZATION-01` | P0 | 管理者が店舗または組織の利用を終了する | 最新可否確認 → 親を論理削除 → cleanup job → completed / actionRequired | 親・所属の論理削除状態、job、業務識別情報は保持 | 全manager / staff API、通知、再setup | 最後の店舗、課金契約残存、他管理者、未完了jobを拒否。global userを削除しない | 未送信通知をcancelし、新規enqueue 0件 | Convex Scenario | Desktop ChromeをE2Eで補助 | 実装済み | `convex/organization/deletion.test.ts`、`convex/deletionCleanup/mutations.test.ts`、`convex/deletionCleanup/service.test.ts`、`convex/_scenario/organizationDeletion.test.ts`、`e2e/scenarios/shop-lifecycle.test.ts`、`convex/_scenario/shopDeletionIsolation.test.ts` |
| `DELETE-ACCOUNT-01` | P0 | 本人がstrict再認証後に、所属に応じた範囲でアカウント削除を依頼する | preview → HTTP受付 → 所属なしはlocal access停止、共有組織は本人離脱と通知履歴cleanup、単独管理者は組織cleanup → provider job → completed / retry / actionRequired → redaction | account deletion job、user tombstone、本人所属の終了状態またはlinked cleanup job。provider IDと共有cleanup対象は完了時redact | AuthGuard、Clerk削除、共有組織の継続利用、組織と全店舗の論理削除 | target IDとroleをclientから受けず、複数組織、stale fingerprint、代理session、issuer不一致、cross-tenant cleanup対象を副作用なしで拒否。共有通知履歴とlinked組織cleanupの完了前にproviderを呼ばず、子jobの運用retryは対象とversionを再確認し、provider対象未確認の404を成功にしない | 共有組織から退出する本人と組織削除対象の未送信通知を停止 | Convex Scenario | Desktop / Mobile | 実装済み | `convex/accountDeletion/combined.test.ts`、`convex/accountDeletion/httpActions.test.ts`、`convex/accountDeletion/lifecycle.test.ts`、`convex/_scenario/accountDeletion.test.ts`、`src/components/features/AccountDeletion/useAccountDeletionController.test.tsx`、`src/components/features/AccountDeletion/AccountDeletionSection.stories.tsx` |

組織課金メールの縮小は保存形状を変えない。
プラン機能の公開前で廃止対象メールの予約jobも存在しないため、migration、backfill、旧jobの互換no-op、queue drainを検証対象に追加しない。

## Public HTTP、公開サイト、Analytics

| 契約ID | 優先 | Actor / 完了 | 起点・状態遷移 | 永続化 | 下流影響 | 負の契約 | 通知 | 主担当層 | 端末 | 状態 | 根拠 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `HTTP-ACCOUNT-DELETION-01` | P0 | strict再認証済み本人が削除依頼をHTTPで受け付けられる | OPTIONS / POST → Origin・Bearer session・issuer・actor・payload検証 → 202 | `DELETE-ACCOUNT-01`のjob | local access停止とprovider workflow | 不許可Origin、過大body、target field、代理session、認証例外、不正なscope / fingerprintでmutation 0件 | なし | HTTP Function | 非該当 | 実装済み | `convex/accountDeletion/httpActions.test.ts` |
| `HTTP-CONTACT-01` | P0 | 匿名利用者が問い合わせを送る | OPTIONS / POST → Origin・JSON・16 KiB・schema・Turnstile・rate limit → Resend → Slack | 本文はDB保存しない。email受付が正 | 問い合わせ窓口、社内Slack | PII、Turnstile tokenをlogへ出さない。Slack失敗はemail成功を覆さない | Resend emailとSlack。Outbox対象外 | HTTP Function | Desktop / Mobile | 一部。16 KiB境界の直接testがなく、同一`requestId` replay時の外部副作用契約も未決 | `convex/contact/httpActions.test.ts`、`convex/contact/schemas.test.ts`、`src/components/features/ContactForm/submitContactRequest.test.ts` |
| `HTTP-STAFF-REGISTRATION-01` | P0 | 匿名staffが確認コードの送信・照合・再送をHTTPで行い、照合後に店舗参加申請が受け付けられる | OPTIONS / POST（start・confirm・resend） → Origin・JSON・8 KiB・schema → startはTurnstile・多層rate limit、confirm・resendは引換tokenと入口rate limit → 一般化response | startで確認待ち、confirmでpending requestを必要条件で作成し確認待ちを削除 | `STAFF-REGISTRATION-01` | 登録済み・申請済み・上限を同じresponseへ寄せる。確認コードと引換tokenはdigestだけを保存する。コードの期限、失敗5回、60秒の送信間隔、1申請5通、別店舗linkとの組み合わせ、送信失敗時の後始末、配信停止の宛先。client IP headerを無条件に信用しない | 確認コードのメール（Outboxを通さず直接送信）。承認後・digest | HTTP Function | Mobile影響あり | 実装済み | `convex/staffRegistration/httpActions.test.ts`、`convex/staffRegistration/emailVerification.test.ts`、`convex/staffRegistration/schemas.test.ts`、`convex/staffRegistration/mutations.test.ts` |
| `HTTP-LINE-WEBHOOK-01` | P0 | LINEがfollow / unfollow / message eventを反映する | POST raw body → size・event件数・署名 → event dedupe / timestamp順序 → state更新 | webhook receipt、LINE following state | channel選択、定型reply | 署名不正、101件、古いevent、replayで副作用0。PIIをreceiptへ保存しない | messageへの定型reply | HTTP Function | 非該当 | 実装済み | `convex/line/webhook.test.ts`、`convex/_lib/lineSignature.test.ts` |
| `HTTP-RESEND-WEBHOOK-01` | P0 | Resendが配送状態を履歴とFailureInboxへ反映する | POST raw body → size・Svix署名 → outbox照合 → delivery update / issue | provider event ID、history、failure inbox | 通知履歴、Dashboard不達 | 偽造、重複、古いevent、outbox不一致で状態を汚さない。body・宛先をlogへ出さない。bounceは理由2種類の値だけを保存し、受信側サーバーの文を保存もlog出力もしない | 新規通知なし | HTTP Function | 非該当 | 実装済み | `convex/notificationOutbox/resendWebhook.test.ts`、`convex/_lib/resendWebhookSignature.test.ts` |
| `HTTP-STRIPE-WEBHOOK-01` | P0 | Stripeが署名済み課金eventを一度だけ処理する | POST raw body（128 KiB以下）→ Stripe署名（header 4096文字以下）・livemode → event保存 / claim → verified state convergence | webhook event、operation、subscription snapshot | entitlement、利用上限 | 過大body・署名、偽造、event replay、別mode、object不整合、古いeventで課金状態を変更しない | シフトリの課金メールは作成しない。Stripeの決済関連通知は外部設定 | HTTP Function | 非該当 | 実装済み | `convex/organizationStripe/webhook.test.ts`、`convex/organizationStripe/processor.test.ts` |
| `HTTP-ANALYTICS-01` | P0 | 内部BI Workerが固定された分析queryと要望flag更新を呼ぶ | POST → service credential・size・schema・rate limit → internal function → bounded DTO | readと要望isDeletedだけの更新。rate limit state | Analytics Dashboard、要望一覧 | secret不一致、任意function、存在しないID、過大responseを拒否。PII・secretをlogへ出さない。要望更新は明示booleanで冪等 | なし | HTTP Function | 非該当 | 実装済み | `convex/analyticsDashboard/httpActions.test.ts`、`convex/analyticsDashboard/queries.test.ts` |
| `PUBLIC-STATIC-01` | P1 | 未ログイン利用者がTOP、機能、ヘルプ、記事、法務を閲覧する | build時prerender → canonical HTML → browser hydration | 公開contentと生成artifact | 検索、登録、問い合わせ、ヘルプ | draft、CSR shell、noindex routeをsitemapへ含めない。H1、canonical、metadata、404を生成物で検査 | なし | Logic / build検証 | Desktop / MobileをVRTで補助 | 実装済み | `scripts/staticSite.test.ts`、`scripts/sitemap.test.ts`、`src/components/features/ArticleSite/articleContent.test.ts`、公開page Story |
| `PUBLIC-DEMO-01` | P2 | 未登録利用者がシフト表の入力と確定操作を保存なしで試す。体験デモ（`/demo/simple`、`/demo/detail`）では、募集の案内、スタッフの提出、シフト表、確定、スタッフ向けの表示までを順に試す | demo開始 → 勤務時間入力・調整 → reset / 確定。体験デモは案内を読む → 希望を提出 → シフト表で勤務を入れる → 確定 → はじめからやり直す | browser内のdemo stateだけ | 機能理解 | PCで「やること」がドラッグの始点と終点を隠さない。実データ・Convex・通知を変更しない | なし | Behavior | Desktop / Mobile | 実装済み | `src/components/features/Demo/DemoShiftBoardPage/index.stories.tsx`、`src/components/features/Demo/HandsOnDemo/index.stories.tsx` |
| `ANALYTICS-PIPELINE-01` | P1 | 業務操作とcronが計測を自動開始し日別店舗数を作る | 同一transactionのflag記録 → 日次と固定期間DISTINCT → complete / retry → retention | 開始状態、店舗日別事実、周期観測、日次結果 | 日次KPIと店舗内訳 | 開始前を復元せず、初日・0・欠損を区別。重複pageを拒否し失敗日を再開。保持期限を延長しない | なし | Convex Scenario / Function | 非該当 | 実装済み | `convex/analytics/nightly.test.ts`、`convex/_scenario/analyticsNightly.test.ts` |
| `ANALYTICS-DASHBOARD-01` | P1 | 内部担当者が日次指標と現在の店舗・スタッフ・募集を調べる | Cloudflare Access → Worker BFF → `HTTP-ANALYTICS-01` | URL query、匿名集計JSONL、要望isDeleted | 内部分析と問い合わせ | 本体UI test対象外。詳細だけに必要なPIIを返し、認証切れでcache破棄。JSONLへ識別子・PII・credentialを出さない | なし | lint / type-check / build | Desktop / Mobile | 対象外（本体UI test対象外）。代替CIは`TEST-ANALYTICS-BUILD-01` | `apps/analytics-dashboard/AGENTS.md`、`doc/features/analytics-dashboard.md` |

## Browser-only契約とCI gate

| 契約ID | 守る失敗境界 | 主担当 / 実行条件 | 状態 | 根拠 |
|---|---|---|---|---|
| `E2E-AUTH-01` | 匿名で保護routeを開くと元の遷移先付きでloginへ戻る | Desktop Chrome / core E2E | 実装済み | `e2e/scenarios/auth-pages.test.ts` |
| `E2E-AUTH-02` | logout後に同じ保護routeへ再アクセスしてもsessionを再利用しない | Desktop Chrome / 専用actor | 実装済み | `e2e/scenarios/auth-logout.test.ts` |
| `E2E-SETUP-01` | Clerk認証、frontend、Convexを接続し、`/dashboard`からプロモーションコード空欄で1組織、1店舗、管理者本人、2か月のTrialを作る | Desktop Chrome / core E2E | 実装済み | `e2e/scenarios/manager-setup.test.ts` |
| `E2E-STAFF-01` | 新appの全店舗表示から対象店舗を選んでスタッフを削除し、同じメールアドレスを管理者手入力で削除履歴の特別確認なしに再追加して、reload後も新しいスタッフを表示する | Desktop Chrome / core E2E。個人情報を含むartifactは保存しない | 実装済み。Preview実行未確認 | `e2e/pages/AppStaffPage.ts`、`e2e/pages/StaffLifecyclePage.ts`、`e2e/scenarios/staff-lifecycle.test.ts` |
| `E2E-SHIFT-01` | `/shifts`の「すべて」から店舗を選んで募集し、3名のうち2名が別々の提出リンクから同じ日に異なる時刻を希望する。2人目は前週の希望を適用してから時刻を変更する。管理者は店舗名付きカードからシフト表を開き、提出した時刻を本人の行で確かめ、2人目の開始時刻だけを調整して確定する。別のセッションで閲覧リンクを開き、未提出者の空欄を含め、3名の1週間の勤務を照合する | Desktop Chrome / core E2E。開始時刻の調整には狭い画面の編集欄を使う。Dashboard固定店舗のStep省略と確認表示はStorybook Behaviorが主担当 | 実装済み。Preview実行未確認 | `e2e/pages/AppShiftsPage.ts`、`e2e/pages/StaffSubmitPage.ts`、`e2e/pages/ShiftBoardPage.ts`、`e2e/pages/ShiftFormCells.ts`、`e2e/scenarios/first-shift-delivery.test.ts`、`src/components/features/CreateRecruitmentForm/index.stories.tsx` |
| `E2E-EXPORT-01` | 3名のスタッフがいる店舗で、未保存の勤務を管理者のシフト表から別タブへ渡し、帳票とCSVの中身が、勤務を入れた本人の行と日付だけに出ることを確認する。PDF・Excelの実downloadとreloadを接続し、「CSV」を選んでCSVを実downloadする | Desktop Chrome / core E2E（`@shift-export`で対象指定可能）、通知配送抑止、trace・screenshot・video off | 2026-09-05にローカル `dev:fortunate-mallard-809` で成功。旧契約では全員非出勤として保存したシフトを検証。2026-09-08の未保存勤務・元タブ終了・復元契約は検証結果を別記する。既存Viteを使い、再起動・新規サーバー起動なし | `e2e/scenarios/shift-export.test.ts`、`e2e/pages/ShiftExportPage.ts` |
| `E2E-EXPORT-02` | 匿名の出力URL直入力を帳票へ通さず、ログインの復帰先へ保持する | Desktop Chrome / core E2E（`@shift-export`で対象指定可能） | 2026-09-05に既存のローカル開発サーバーで成功。ログイン誘導と復帰先の保持を確認 | `e2e/scenarios/shift-export.test.ts` |
| `E2E-TENANT-01` | 同じmanagerが二組織を往復し、選択店舗の表示を混ぜない | Desktop Chrome / E2E Preview | 実装済み | `e2e/scenarios/tenant-switching.test.ts` |
| `E2E-MEMBERSHIP-01` | UIから対象店舗の所属を追加・解除し、reload後も元店舗の所属を維持する | Desktop Chrome / E2E Preview | 実装済み | `e2e/scenarios/shop-staff-membership.test.ts` |
| `E2E-SHOP-01` | UIから2店舗目を追加し、`/shifts`の全店舗filterへの反映、切替、更新、削除、安全な店舗への復帰を実接続する | Desktop Chrome / E2E Preview | 実装済み。Preview実行未確認 | `e2e/scenarios/shop-lifecycle.test.ts` |
| `E2E-ORGANIZATION-01` | UIから2組織目を作成・改名し、reloadと往復切替後も組織contextを混ぜない | Desktop Chrome / E2E Preview | 実装済み。Preview実行未確認 | `e2e/scenarios/organization-lifecycle.test.ts` |
| `E2E-ORGANIZATION-02` | UIから追加組織を削除し、残存組織へ復帰してreload後も削除組織を表示しない | Desktop Chrome / E2E Preview | 実装済み。Preview実行未確認 | `e2e/scenarios/organization-lifecycle.test.ts` |
| `E2E-MANAGER-01` | 管理画面から管理者設定を開き、既存スタッフへの招待を発行し、reload後の招待中を確認して取り消し、スタッフタブへ戻る | Desktop Chrome / E2E Preview、通知配送dry-run、trace・screenshot・video off | 実装済み。Preview実行未確認 | `e2e/scenarios/manager-settings.test.ts` |
| `E2E-MANAGER-02` | 別Clerk actorが招待を受諾し、管理者権限の取得・解除後の拒否とスタッフ所属維持を確認する | Desktop Chrome / E2E Preview、通知配送dry-run、trace・screenshot・video off | 実装済み。Preview実行未確認 | `e2e/scenarios/manager-lifecycle.test.ts` |
| `E2E-NAV-01` | canonical組織scopeを保持して新appのスタッフ画面へ移動し、親ナビの現在地と実人物rowの店舗所属を表示する | Desktop Chrome / core E2E。人物情報を含むartifactは保存しない | 実装済み。Preview実行未確認 | `e2e/scenarios/app-navigation.test.ts` |
| `E2E-MOBILE-01` | Mobile Chromeでstaff提出の代表日を選び完了する | Mobile Chrome / core E2E | 実装済み | `e2e/scenarios/release-support-staff-submit.mobile.test.ts` |
| `E2E-SHIFT-02` | 店舗設定で日付選択へ変えた提出方法が、募集、匿名提出、○×シフト表での割当変更、確定、別匿名contextの閲覧まで引き継がれる | Desktop Chrome / core E2E、trace・screenshot・video off | 2026-09-24にローカルで成功。Preview実行未確認 | `e2e/scenarios/shift-submission-methods.test.ts` |
| `E2E-SHIFT-03` | 店舗設定で名前を変えた勤務パターンが、提出、パターン別シフト表での割当変更、確定、閲覧まで引き継がれる | Desktop Chrome / core E2E、trace・screenshot・video off | 2026-09-24にローカルで成功。Preview実行未確認 | `e2e/scenarios/shift-submission-methods.test.ts` |
| `E2E-SHIFT-04` | 同じ提出linkで希望の追加と取消を再提出し、置換後の希望だけがシフト表へ反映される | Desktop Chrome / core E2E。置換更新の完全性は`SHIFT-SUBMISSION-01`のFunction Testが主担当 | 2026-09-24にローカルで成功。Preview実行未確認 | `e2e/scenarios/shift-revision.test.ts` |
| `E2E-SHIFT-05` | 下書きが再読込後も残り、確定後に変えた割当を変更があるスタッフへ再通知した内容を匿名contextで閲覧できる | Desktop Chrome / core E2E。差分再通知の対象集合はScenario Testが主担当 | 2026-09-24にローカルで成功。Preview実行未確認 | `e2e/scenarios/shift-revision.test.ts` |
| `E2E-RECRUITMENT-01` | 募集の期間と提出期限の編集が提出画面へ反映され、削除した募集は一覧から消えて提出linkが削除済みの案内になる | Desktop Chrome / core E2E。編集可否の境界と変更通知はFunction・Scenario Testが主担当 | 2026-09-24にローカルで成功。Preview実行未確認 | `e2e/scenarios/recruitment-management.test.ts` |
| `E2E-EXCLUSION-01` | スタッフ店舗別設定の対象外化がシフト表と提出人数の母数から外れ、復帰で再び含まれる | Desktop Chrome / core E2E。旧linkの失効と通知対象はScenario Testが主担当 | 2026-09-24にローカルで成功。Preview実行未確認 | `e2e/scenarios/shift-exclusion.test.ts` |
| `E2E-NOTIFY-01` | 不達seedから作った未対応の通知をDashboardで再送・破棄し、再読込後のDashboardと`/actions`に表示しない。再送したスタッフの提出リンクは別の匿名contextで提出画面を開け、破棄したスタッフには提出リンクが作られない | Desktop Chrome / core E2E、trace・screenshot・video off。不達はOutboxと同じ記録mutationで作り、`force-failure`は使わない | 2026-09-24にローカルで成功。Preview実行未確認 | `e2e/scenarios/notification-failure-recovery.test.ts`、`convex/testing.test.ts` |
| `E2E-REGISTRATION-01` | 管理者が表示した参加URLが匿名の登録画面を開き、申請を承認するとスタッフ一覧に表示される | Desktop Chrome / core E2E。Turnstileと確認コードの照合を済ませた後の申請作成だけを本番と同じ申請作成処理で代替し、bot対策、rate limit、確認コードの送信と照合はFunction Testが主担当 | 2026-09-24にローカルで成功。Preview実行未確認 | `e2e/scenarios/staff-registration.test.ts`、`convex/testing.test.ts` |
| `E2E-LINE-01` | スタッフ詳細で発行した連携tokenで連携が確定し、明示解除で未連携へ戻る | Desktop Chrome / core E2E。LINE Loginとcode交換だけをprovider代替seedで置き換え、保証に含めない | 2026-09-24にローカルで成功。Preview実行未確認 | `e2e/scenarios/line-link.test.ts`、`convex/testing.test.ts` |
| `E2E-REISSUE-01` | 再発行画面で申し込んだ閲覧linkから確定シフトを開ける | Desktop Chrome / core E2E。応答の同一性と連続要求の制限はFunction Testが主担当 | 2026-09-24にローカルで成功。Preview実行未確認 | `e2e/scenarios/shift-view-reissue.test.ts` |
| `E2E-ONBOARDING-01` | 体験ガイドの4ステップが募集作成、自分宛て提出、シフト表確認、スタッフ追加で進み、閉じると再読込後も表示しない | Desktop Chrome / core E2E | 2026-09-24にローカルで成功。Preview実行未確認 | `e2e/scenarios/dashboard-onboarding.test.ts` |
| `E2E-NOTE-01` | 匿名スタッフが出勤希望の日と休みの日に添えた日付メモを提出・再表示し、管理者の日付選択シフト表のメモ欄と、別タブの出力で連絡事項も出力するプレビューまで受け渡す | Desktop Chrome / core E2E、trace・screenshot・video off。正規化・上限・権限・削除はFunction Test、PDF・Excelの実ファイルはLogic Testが主担当 | 実装済み。ローカル実行未確認（開発サーバー未起動） | `e2e/scenarios/shift-date-notes.test.ts`、`e2e/pages/StaffSubmitPage.ts`、`e2e/pages/ShiftBoardPage.ts`、`e2e/pages/ShiftExportPage.ts` |
| `E2E-STAFFING-02` | 設定ページで保存したテンプレートの必要人数が、日付選択のシフト表の日付の見出しに「配置/必要」で出て、勤務を入れた日だけ配置が増える | Desktop Chrome / core E2E。テンプレートの当て方、祝日、日ごとの指定、集め方への写し方はFunction TestとLogic Testが主担当 | 2026-11-22にローカル `dev:fortunate-mallard-809` で成功。Preview実行未確認 | `e2e/scenarios/shift-setup.test.ts`、`e2e/pages/ShiftSetupPage.ts`、`e2e/pages/ShiftBoardPage.ts` |
| `E2E-STAFFING-03` | 設定ページで足したポジションを、シフト表のセルのメニューで選んで勤務を入れ、下書き保存と再読込のあともそのポジションで表示する。確定すると、別の匿名contextで開いたスタッフ向けの確定シフトにも、そのポジションで表示する（`E2E-STAFFING-01`を2026-12-09に統合） | Desktop Chrome / core E2E、trace・screenshot・video off。確定した時点のポジションを残す扱いと、確定通知の文面はFunction TestとScenario Testが主担当 | 2026-11-23にローカル `dev:fortunate-mallard-809` で成功。Preview実行未確認 | `e2e/scenarios/shift-setup-delivery.test.ts`、`e2e/pages/ShiftSetupPage.ts`、`e2e/pages/ShiftFormCells.ts` |
| `E2E-STAFFING-04` | 設定ページでスタッフを担当外にしたポジションへ勤務を入れると、日付選択のシフト表のセルが「担当外のポジション」を確認事項として知らせる | Desktop Chrome / core E2E。スキルの保存の検証、確認事項の優先順、見習いだけの時間帯はFunction TestとLogic Testが主担当 | 2026-11-23にローカル `dev:fortunate-mallard-809` で成功。Preview実行未確認 | `e2e/scenarios/shift-setup.test.ts`、`e2e/pages/ShiftSetupPage.ts`、`e2e/pages/ShiftFormCells.ts` |
| `E2E-ORDER-01` | スタッフのページで3名を並べ替えると、シフト表がその順で開く。3名に別々の日とポジションの勤務を入れて下書きを保存し、もう一度並べ替えても、勤務は入れた本人の行に残る。確定後は別の匿名contextで開いた確定シフトと、出力のシフト表・CSVにも、新しい順で本人の勤務を表示する | Desktop Chrome / core E2E（`@shift-export`で対象指定可能）、通知配送抑止、trace・screenshot・video off。並び順の保存の検証、画面ごとの並びの決まり、帳票への変換はFunction Test、Scenario Test、Logic Testが主担当 | 2026-12-09にローカル `dev:fortunate-mallard-809` で成功。Preview実行未確認 | `e2e/scenarios/staff-order-shift-integrity.test.ts`、`e2e/pages/AppStaffPage.ts`、`e2e/pages/ShiftFormCells.ts`、`e2e/pages/ShiftExportPage.ts`、`convex/testing.ts` |
| `E2E-AUTOCREATE-01` | 4名のうち3名が希望日を提出する。設定ページでホールとキッチンの必要人数を各1名にし、2名にそれぞれ担当外のポジションを設定する。「くわしく」で勤務を自動作成した直後と下書きを保存して再読込したあとに、月〜水の担当者とポジションが希望とスキルに合い、未提出者と希望のない日に勤務がないことを確かめる。「シンプル」への切り替えを承認すると下書きが消え、「くわしく」へ戻して再読込しても勤務は戻らない | Desktop Chrome / core E2E。候補の優先順位、不足の扱い、休憩、集計の認可はConvexの純粋処理のテストとFunction Testが主担当。切り替えで消す勤務の範囲はFunction Test、確認の表示と取り消しはBehaviorが主担当 | 実装済み。Preview実行未確認 | `e2e/scenarios/shift-auto-create.test.ts`、`e2e/pages/ShiftBoardPage.ts`、`e2e/pages/ShiftFormCells.ts`、`e2e/pages/ShiftSetupPage.ts` |
| `E2E-MOBILE-02` | Mobile Chromeの日別シフト表で割り当てて確定し、再読込後も保持される | Mobile Chrome / core E2E | 2026-09-24にローカルで成功。Preview実行未確認 | `e2e/scenarios/shift-board.mobile.test.ts` |
| `E2E-MOBILE-03` | Mobile Chromeの時間指定のくわしく表示で、編集シートから勤務と休憩を入れて確定すると、別の匿名contextで開いたスタッフ向けの確定シフトに、休憩の時刻を表示する | Mobile Chrome / core E2E、trace・screenshot・video off。店舗の表示（くわしく）はseedで前提にする。休憩を入れられる位置、勤務時間からの差し引き、再通知の対象はLogic TestとFunction Testが主担当 | 2026-11-23にローカル `dev:fortunate-mallard-809` で成功。Preview実行未確認 | `e2e/scenarios/shift-board.mobile.test.ts`、`e2e/pages/ShiftBoardPage.ts`、`e2e/pages/StaffViewPage.ts` |
| `DEPLOY-SMOKE-HTTP-01` | Previewで代表公開route、slash URL、CSR shell、未知URL 404が実配信される | Deployed Smoke / Preview URL | 実装済み。実Preview未実行 | `e2e/scenarios/deployed-smoke.test.ts`、`scripts/assertDeployedSmokeResults.mjs` |
| `DEPLOY-SMOKE-BROWSER-01` | Previewの代表公開pageがhydrateし、固有landmark・CTAを表示し、`pageerror`を出さない | Deployed Smoke / Preview URL | 実装済み。実Preview未実行 | `e2e/scenarios/deployed-smoke.test.ts`、`scripts/assertDeployedSmokeResults.mjs` |
| `TEST-PUBLIC-SURFACE-01` | Public Convex functionの追加・削除時にFull Regression台帳の件数またはexport一覧を更新し忘れない | lint / `pnpm docs:check`。生成`api.d.ts`と完全一致 | 実装済み。GitHub Actions未実行 | `scripts/checkDocs.ts`、`scripts/checkDocs.test.ts`、`package.json` |
| `TEST-VRT-BASELINE-01` | PRでVRT baseline directory欠落または画像0件を成功扱いにしない | CI。base branchの明示bootstrapだけを許可 | 実装済み。GitHub Actions未実行 | `scripts/prepareRegSuitBaseline.test.ts`、`.github/workflows/vrt.yml` |
| `TEST-DEPLOY-SMOKE-01` | HTTPとbrowserの両Smokeをexactly once、skip・retryなしで検査する | CI / Playwright JSON result gate | 実装済み。GitHub Actions未実行 | `scripts/assertDeployedSmokeResults.mjs`、`scripts/assertDeployedSmokeResults.test.ts`、`package.json`、`.github/workflows/deploy.yml` |
| `TEST-ANALYTICS-BUILD-01` | 内部BI変更時に専用lint、type-check、buildを実行する | secret不要CI / path filter | 実装済み。GitHub Actions未実行 | `.github/workflows/analytics-dashboard.yml` |

VRTは代表状態の見た目を守るが、契約表で静的文言を総当たりしない。
Mobile VRTはviewport指定だけでなく`vrt-mobile1`または`vrt-mobile2` tagを持つStoryだけを対象とする。

## Route inventory

| Route群 | 現行入口 | 契約ID / 主担当 |
|---|---|---|
| 公開コンテンツ | `/`、`/features`、`/features/:featureSlug`、`/commercial-transactions`、`/help`、`/help/:slug`、`/help/basics/notifications`、`/help/basics/organization-structure`、`/help/scenarios/shift-export`、`/help/scenarios/shift-management`、`/help/tasks/:taskId`、`/articles`、`/articles/:slug`、`/articles/categories/:categorySlug`、`/demo/shiftboard`、`/demo/simple`、`/demo/detail`、`/shifts/demo-submit`（体験デモが枠の中に表示する提出画面）、`/terms*`、`/privacy*`、`/contact` | `PUBLIC-STATIC-01`、`PUBLIC-DEMO-01`、`HTTP-CONTACT-01`。build、Behavior、VRT、Deployed Smoke |
| 認証 | `/login`、`/signup`、`/forgot-password`、`/sso-callback`、`/account` | `AUTH-MANAGER-01`、`AUTH-ACCOUNT-METHODS-01`、`DELETE-ACCOUNT-01`。Frontend Unit、Behavior、Function、Scenario、E2E |
| 認証済みアプリ | `/dashboard`、`/shifts*`、`/staff*`、`/actions`、`/manage`、`/manage/organization`、`/manage/shops/:shopId`、`/manage/shops/:shopId/shift-setup`、`/manage/managers*`、`/manage/billing` | `AUTH-TENANT-01`、`ORG-CONTEXT-01`、`SHOP-LIFECYCLE-01`、`SHIFT-SETUP-01`、`PERSON-MEMBERSHIP-01`、`STAFF-ORDER-01`、`MANAGER-INVITATION-01`、`BILLING-CHECKOUT-01`、`SHIFT-BOARD-DRAFT-01`。Function、Scenario、代表E2E |
| staff / Capability | `/shifts/submit`、`/shifts/submit/completed`、`/shifts/view`、`/shifts/reissue`、`/staff/register`、`/legal/staff/consent`、`/line/callback` | `CAP-SHIFT-SESSION-01`、`SHIFT-SUBMISSION-01`、`SHIFT-VIEW-REISSUE-01`、`STAFF-REGISTRATION-01`、`CAP-LEGAL-01`、`CAP-LINE-LINK-01`。Function、Scenario、代表E2E |
| 招待 | `/manager-invite` | `MANAGER-INVITATION-01`。アカウントの確認とtoken lifecycleをFunction、Scenario、専用Preview deploymentのE2Eで検証する |
| 回復・終端 | `/account-deletion-accepted`、`/cache-reset`、未知route | `DELETE-ACCOUNT-01`、`PUBLIC-STATIC-01`。Frontend Unit、build、Deployed Smoke |
| 内部BI | `/`、`/shops*`、`/requests`（`apps/analytics-dashboard/`） | `ANALYTICS-DASHBOARD-01`。本体UI suite対象外、専用lint / type-check / build |

認証済みHomeのcanonical URLは`/dashboard`、本人用Accountのcanonical URLは`/account`である。
`/app`は`/dashboard`へreplaceし、旧`/app/shifts*`、`/app/staff*`、`/app/actions`、`/app/manage*`は対応する正規URLへreplaceする。
削除した`/app/home`、`/app/account`、旧`/settings*`、`/users/*`、`/shops/*`、`/shiftboard/*`には互換redirectを設けず、static artifactとDeployed Smokeで404を確認する。

## Public Convex surface inventory

2026-12-04時点のpublic query、mutation、actionは132個である。
同じ業務境界のAPIは一行へまとめるが、公開export名は省略しない。

| Module | Public exports | 対応契約 / 状態 |
|---|---|---|
| `accountDeletion/queries` | `getDeletionPreview` | `DELETE-ACCOUNT-01`。本人の全所属から最小previewを返す |
| `accountEmail/actions` | `syncMyPrimaryEmail` | `AUTH-ACCOUNT-EMAIL-COMPAT-01`。実装済みcompat stub |
| `accountEmail/mutations` | `preflight` | `AUTH-ACCOUNT-EMAIL-COMPAT-01`。実装済みcompat stub |
| `appOrganization/actionInboxQueries` | `getActionInbox` | `RECRUITMENT-01`、`STAFF-REGISTRATION-01`、`NOTIFY-FAILURE-01`、`MANAGER-INVITATION-01`。canonical組織と店舗filterで未解決の対応を投影する |
| `appOrganization/detailQueries` | `getUserDetail` | `PERSON-MEMBERSHIP-01`、`PERSON-ROLE-01`。canonical組織をauthority anchorに人物詳細を返す |
| `appOrganization/manageQueries` | `getManageOverview`、`listOrganizationShops`、`getBillingOverview`、`getManagerSettingsOverview`、`getManagerCandidates` | `ORG-CONTEXT-01`、`SHOP-LIFECYCLE-01`、`BILLING-ENTITLEMENT-01`、`MANAGER-INVITATION-01`。組織を明示したManage配下の表示DTOを返す |
| `appOrganization/queries` | `listMyOrganizationContexts`、`getOrganizationContext`、`listOrganizationShops`、`listOrganizationRecruitments`、`listOrganizationPastRecruitmentPreviews`、`listOrganizationPeople`、`getOrganizationPeopleSummary` | `AUTH-TENANT-01`、`ORG-CONTEXT-01`、`RECRUITMENT-01`、`PERSON-MEMBERSHIP-01`。新app shellの組織、店舗、募集、人物をbounded paginationで返す |
| `appOrganization/staffOrderMutations` | `saveOrganizationStaffOrder` | `STAFF-ORDER-01`。actor、契約状態、人物集合、fingerprintを再確認して組織共通順を保存する |
| `appOrganization/staffOrderQueries` | `getOrganizationStaffOrderEditor`、`getOrganizationStaffOrderScope` | `STAFF-ORDER-01`。完全な人物集合と全店舗または店舗部分列をboundedに返し、不整合では既存順へ戻す |
| `dashboard/mutations` | `dismissOnboarding` | `DASHBOARD-ONBOARDING-01` |
| `dashboard/queries` | `getActiveDashboardAnnouncement`、`getActiveDashboardAnnouncements`、`getActiveDashboardAnnouncementsV2`、`getCurrentUser`、`getDashboardCurrentRecruitments`、`getDashboardPastRecruitments`、`getDashboardRecruitments`、`getDashboardShop`、`getDashboardStaffOrderScope`、`getDashboardStaffs`、`getMyShops`、`hasDashboardPastRecruitments` | `AUTH-TENANT-01`、`ORG-CONTEXT-01`、`RECRUITMENT-01`、`STAFF-ORDER-01`、`BILLING-ENTITLEMENT-01`、`DELETE-ACCOUNT-01`。実利用人数へ未承認招待を含めず、招待中件数を別表示し、上限評価不能を上限超過と区別する。旧announcement APIはrolling互換 |
| `featureRequest/mutations` | `submit`、`submitForOrganization`、`submitFromStaff` | `FEATURE-REQUEST-01`。`submitForOrganization`は検証済み店舗があれば店舗対象、なければ組織対象として保存する |
| `legal/mutations` | `acceptManagerLegalConsent`、`acceptStaffLegalConsent` | `LEGAL-CONSENT-01`、`CAP-LEGAL-01` |
| `legal/queries` | `getManagerConsentStatus`、`getStaffConsentPageData` | `LEGAL-CONSENT-01`、`CAP-LEGAL-01` |
| `line/actions` | `redeemLineToken` | `CAP-LINE-LINK-01` |
| `line/mutations` | `disconnectOrganizationPersonLine`、`generateLinkToken`、`sendInvite` | `CAP-LINE-LINK-01`。組織人物の解除はcanonical組織scopeを再検証する |
| `line/queries` | `getLinkStatusByShop`、`getQuotaStatus` | `CAP-LINE-LINK-01`。実装済みだが現行利用箇所がない場合は固定拡大前にinternal化または削除を再評価 |
| `notificationOutbox/mutations` | `resendFailure`、`resendOpenFailures`、`resolveFailure`、`retryFailure` | `NOTIFY-FAILURE-01`。`resendFailure`の`other`だけ`NOTIFY-OTHER-RESEND-01` |
| `notificationOutbox/queries` | `hasOpenFailures`、`listOpenFailures`、`listStaffNotificationHistory` | `NOTIFY-FAILURE-01`、`NOTIFY-HISTORY-01` |
| `organization/mutations` | `addShopForOrganization`、`deleteOrganizationForOrganization`、`deleteShop`、`removeManagerRoleForOrganization`、`removePersonFromOrganization`、`removePersonFromShop`、`updateOrganizationNameForOrganization`、`updatePersonProfile` | `SHOP-LIFECYCLE-01`、`DELETE-SHOP-ORGANIZATION-01`、`DELETE-PERSON-01`、`PERSON-ROLE-01`、`ORG-PROFILE-01`。組織単位の更新はcanonical組織境界で認可する。店舗追加は契約状態と上限を再確認し、削除は`isDeleted: false`から`true`への一方向だけとする |
| `organization/queries` | `getSettings` | `ORG-CONTEXT-01`、`DELETE-SHOP-ORGANIZATION-01`。店舗を起点に組織設定DTOを返す |
| `organization/userDetailQueries` | `getUserDetail` | `PERSON-MEMBERSHIP-01`、`PERSON-ROLE-01` |
| `organizationBilling/mutations` | `updateBillingEmailForOrganization` | `BILLING-ENTITLEMENT-01`、`BILLING-PLAN-CHANGE-01`。認可、契約状態、上限整理・課金操作の許可、冪等性を副作用前に確認する |
| `organizationInvitation/acceptanceActions` | `accept` | `MANAGER-INVITATION-01`。tokenの状態、接続済みaccountの一致、登録済みaccountの拒否を検証する |
| `organizationInvitation/mutations` | `issueForOrganization`、`resendForOrganization`、`revokeForOrganization` | `MANAGER-INVITATION-01`。canonical組織境界を再検証し、発行・再送・取消でtoken、上限、tenantを確認する |
| `organizationInvitation/queries` | `getPreview` | `MANAGER-INVITATION-01`。token、version、期限、失効状態を検証して最小DTOを返す |
| `organizationStripe/actions` | `cancelPendingCheckoutForOrganization`、`cancelScheduledPlanChangeForOrganization`、`cancelTrialContinuationForOrganization`、`changePaidPlanNowForOrganization`、`getPlanPriceForOrganization`、`inspectPendingCheckoutForOrganization`、`openCustomerPortalForOrganization`、`previewPaidPlanChangeForOrganization`、`schedulePaidPlanChangeForOrganization`、`scheduleServiceStopAtPeriodEndForOrganization`、`startPaidCheckoutForOrganization` | `BILLING-CHECKOUT-01`、`BILLING-PLAN-CHANGE-01`、`BILLING-TRIAL-CANCEL-01`。canonical組織境界で認可、契約状態、Stripe設定、Priceを再確認し、Webhookとinternal workerの収束を維持する |
| `recruitment/mutations` | `createRecruitment`、`updateRecruitment`、`deleteRecruitment` | `RECRUITMENT-01`、`RECRUITMENT-EDIT-01` |
| `setup/mutations` | `createOrganizationForApp`、`setupShopAndManager`、`verifyPromotionCode` | `ORG-CREATE-01`、`SETUP-ORGANIZATION-01`。初回Setupと追加組織で開始条件、作成プラン、上限を分け、プロモーションコードは作成前と最終Setupで照合する |
| `shiftBoard/mutations` | `confirmRecruitment`、`saveShiftAssignments`、`setShiftStaffSortMode`、`switchShiftDetailMode` | `SHIFT-BOARD-DRAFT-01`、`SHIFT-CONFIRM-01`、`STAFF-ORDER-01` |
| `shiftBoard/actions` | `createAiDraft` | `SHIFT-AUTOCREATE-AI-01`。店舗の管理者だけが呼べる。希望、必要人数、メモは画面から受け取らず、同じ店舗scopeでサーバーが読む。返すのは勤務だけで、メモとAIの応答の本文は返さない |
| `shiftBoard/queries` | `getShiftBoardData`、`getShiftBoardShopScopeForOrganization`、`getShiftBoardDateNotes`、`getShiftBoardStaffing`、`getAutoCreateHistory`、`getShiftConfirmationBaseline`、`getShiftConfirmationUndelivered` | `SHIFT-BOARD-DRAFT-01`、`SHIFT-AUTOCREATE-01`、`SHIFT-CONFIRM-01`。新appはcanonical組織で店舗scopeを検証する。日付メモは同じ店舗scopeで有効スタッフ分だけを最小DTOで返す。自動作成の過去の集計は、同じ店舗の確定済みの募集から、シフト対象のスタッフの日数だけを返す。確定済みの募集では、シフト対象の在籍スタッフの前回通知した勤務と、前回の確定通知が届いていないスタッフのIDだけを返し、届いていない人の判定は`confirmRecruitment`と同じ関数で行う |
| `shiftSetup/actions` | `suggestShiftSetup` | `SHIFT-SETUP-ASSIST-01`。環境変数で有効な環境だけ、権限とrate limitを確かめてテンプレートの下書きを返す。設定は保存しない |
| `shiftSetup/mutations` | `savePositions`、`saveDayTemplates`、`saveBreakRule`、`saveStaffShiftProfiles`、`applyDayTemplateToDates`、`saveDayCustomRequirements` | `SHIFT-SETUP-01`。選択店舗の設定を全置換で保存し、受け取ったIDの店舗一致を再確認する。日ごとのテンプレートの当て直しとその日だけの必要人数は、未確定の募集の期間内に限る |
| `shiftSetup/queries` | `getShiftSetup` | `SHIFT-SETUP-01`。選択店舗の設定とシフト対象スタッフの属性を最小DTOで返す |
| `shiftSubmission/mutations` | `submitShiftRequests` | `SHIFT-SUBMISSION-01` |
| `shiftSubmission/queries` | `getSubmissionPageData`、`getSubmissionResult` | `SHIFT-SUBMISSION-01`、`SHIFT-SUBMISSION-RESULT-01` |
| `shiftView/queries` | `getShiftViewData` | `SHIFT-VIEW-REISSUE-01` |
| `shop/mutations` | `updateShopSettings` | `SHOP-LIFECYCLE-01`。選択店舗の設定を更新する |
| `staff/mutations` | `addOrganizationPeopleToShop`、`addStaffs`、`changeOrganizationPersonShopMemberships`、`changeOrganizationShopStaffMemberships`、`sendCurrentShiftNotification`、`sendOpenRecruitmentNotifications`、`setShiftExclusion` | `PERSON-MEMBERSHIP-01`、`DELETE-PERSON-01`、`SHIFT-ELIGIBILITY-01`、`NOTIFY-FANOUT-01`。店舗追加と複数店舗所属を含め、認証、組織境界、管理者状態、契約状態、人物上限を再確認する |
| `staff/queries` | `getNotificationResendCooldowns`、`getOrganizationShopStaffMembershipChange`、`listOrganizationPeopleAvailableForShop`、`previewOrganizationShopStaffMembershipRemovals` | `PERSON-MEMBERSHIP-01`、`DELETE-PERSON-01`、`NOTIFY-FANOUT-01` |
| `staffAuth/mutations` | `requestReissue`、`verifyToken` | `CAP-SHIFT-SESSION-01`、`SHIFT-VIEW-REISSUE-01` |
| `staffAuth/queries` | `getRecruitmentInfo` | `SHIFT-VIEW-REISSUE-01` |
| `staffRegistration/mutations` | `approveRequest`、`ensureShopRegistrationLink`、`rejectRequest`、`rotateShopRegistrationLink` | `STAFF-REGISTRATION-01`、`CAP-REGISTRATION-LINK-01` |
| `staffRegistration/queries` | `getActiveRegistrationLink`、`getPendingRequests`、`getRegistrationPageData` | `STAFF-REGISTRATION-01`、`CAP-REGISTRATION-LINK-01` |

利用箇所がないpublic functionは、テストを増やして外部形状を固定する前に削除またはinternal化を検討する。
互換APIは対応する終了条件を持つ変更でのみ削除し、この表のexport一覧も同時に更新する。

## Public HTTP surface inventory

| Method / path | Actorと認証 | 契約ID | 状態 / 根拠 |
|---|---|---|---|
| `OPTIONS /account-deletion/request` | browser / 明示Origin | `HTTP-ACCOUNT-DELETION-01` | 実装済み。`convex/accountDeletion/httpActions.test.ts` |
| `POST /account-deletion/request` | Clerk Bearer session + strict再認証 | `HTTP-ACCOUNT-DELETION-01` | 実装済み。同上 |
| `POST /line/webhook` | LINE署名 | `HTTP-LINE-WEBHOOK-01` | 実装済み。`convex/line/webhook.test.ts` |
| `OPTIONS /contact/submit` | browser / 明示Origin | `HTTP-CONTACT-01` | 実装済み。`convex/contact/httpActions.test.ts` |
| `POST /contact/submit` | 匿名 + Turnstile | `HTTP-CONTACT-01` | 一部。HTTP境界は実装済み、replay期待契約は未決 |
| `OPTIONS /staff-registration/verification/start`、`/confirm`、`/resend` | browser / 明示Origin | `HTTP-STAFF-REGISTRATION-01` | 実装済み。`convex/staffRegistration/httpActions.test.ts` |
| `POST /staff-registration/verification/start` | 匿名 + Turnstile | `HTTP-STAFF-REGISTRATION-01` | 実装済み。同上 |
| `POST /staff-registration/verification/confirm` | 匿名 + 引換token + 確認コード | `HTTP-STAFF-REGISTRATION-01` | 実装済み。同上 |
| `POST /staff-registration/verification/resend` | 匿名 + 引換token | `HTTP-STAFF-REGISTRATION-01` | 実装済み。同上 |
| `POST /resend/webhook` | Resend / Svix署名 | `HTTP-RESEND-WEBHOOK-01` | 実装済み。`convex/notificationOutbox/resendWebhook.test.ts` |
| `POST /stripe/webhook` | Stripe署名 | `HTTP-STRIPE-WEBHOOK-01` | 実装済み。`convex/organizationStripe/webhook.test.ts` |
| `POST /analytics-dashboard/query`、`POST /analytics-dashboard/mutation` | Worker service credential | `HTTP-ANALYTICS-01` | 実装済み。`convex/analyticsDashboard/httpActions.test.ts` |

## 未決事項と再評価条件

| 契約ID | 現在の扱い | 決めること | 再評価条件 |
|---|---|---|---|
| `NOTIFY-OTHER-RESEND-01` | 対象外 | Dashboard非表示の`other`をpublic mutationでも拒否するか、ID指定時だけ許可するか | 製品判断後に、拒否時副作用0または許可時scope・quotaのFunction Testを追加する |
| `HTTP-CONTACT-01`のreplay | 一部 | 同一`requestId`を一処理意図として抑止するか、ResendとSlackへ安定idempotencyを与えるか | 期待契約確定後にHTTP FunctionまたはScenarioへ外部副作用件数を追加する |
| `SETUP-ORGANIZATION-01`の事前照合 | 一部 | 認証済みpublic mutationの直接呼出しにも有効なserver-side quotaと拒否時副作用0を実装する | rate limitのFunction Testを追加し、frontendの10回・10分制限だけを安全境界にしない |
| `AI-SHIFT-DRAFT-01` | 未決 | 実装済みの`SHIFT-AUTOCREATE-AI-01`を、業務要件の有料機能「AIシフトたたき台作成」として扱うか。扱う場合は、Freeと上限超過での拒否を決める | 要件判断後に、プランごとの許可と拒否時副作用0のFunction Testを追加するか、業務要件と機能概要の「未実装」の記述を改める |
| `E2E-SHIFT-02`〜`E2E-SHIFT-05`、`E2E-STAFFING-03`、`E2E-MOBILE-02`、`E2E-MOBILE-03`のseed | 一部 | これらのシフト導線では、スタッフが管理者本人の1名だけである。勤務が本人の行に残ることは`E2E-SHIFT-01`、`E2E-AUTOCREATE-01`、`E2E-ORDER-01`、`E2E-EXPORT-01`で確かめる。変更のないスタッフへ再通知しないことは`convex/_scenario/notificationIsolation.test.ts`で確かめる。残りの導線も複数スタッフにするか | seedへスタッフを足し、`E2E-SHIFT-05`を2人で通す。契約数は増やさない |
| `SHIFT-BOARD-DRAFT-01`の同時編集 | 未決 | 同じ募集の下書きを2つの画面から保存すると、後の保存が全体を置き換える。`expectedEditVersion`は募集条件の変更だけを検知する。現状を仕様とするか、保存時に検知して再読み込みを求めるか | 製品判断後に、仕様とする場合は機能文書へ記載し、検知する場合は古い画面からの保存を拒否するFunction Testを追加する |
| 利用箇所のないpublic API | 一部 | `line.queries.getLinkStatusByShop`、`getQuotaStatus`を削除・internal化・互換維持のどれにするか | client利用箇所とrolling deploy終了条件を確認した変更で整理する |

## Full Regression完了条件

- P0契約に未分類、主担当層未定、根拠テスト未指定がない。
- 利用中のpublic Convex exportとHTTP routeが、この文書の契約IDへ対応している。
- 通知purposeごとに対象、channel、CTA、dedupe、不在条件をFunctionまたはScenarioで確認している。
- submit / view / LINE / legal / registrationのCapabilityでscope、各contractが定めるTTLまたは再利用条件、失効条件、削除後の拒否を確認している。
- 課金、通知、削除のworkflowが中断、replay、stale worker、削除競合から収束する。
- `scripts/assertE2ECoreResults.mjs`に登録したcore E2E契約とDeployed Smokeの2契約を、欠落、重複、skip、retryなしでCIが検査する。
- VRT baseline欠落をPR成功にせず、内部BI変更時に専用lint、type-check、buildを実行する。
- `対象外`には理由と再評価条件があり、理由のないskipをcoverage済みと数えない。
- Production availability、migration完了、provider実到着は、同じrevisionの運用証跡として別に確認する。

## 参考にした正本

- `doc/features/INDEX.md`と各機能文書
- `doc/rules/testing-strategy.md`
- `doc/rules/security-strategy.md`
- `doc/rules/convex-design-strategy.md`
- `src/routes/`
- `convex/http.ts`
- `convex/_generated/api.d.ts`
- `e2e/scenarios/`
- `scripts/assertE2ECoreResults.mjs`
- `vitest.config.ts`
- `vitest.vrt.config.ts`
- `playwright.config.ts`
- `playwright.deployed.config.ts`
- `.github/workflows/`
