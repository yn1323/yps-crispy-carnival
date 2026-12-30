import type { IconType } from "react-icons";
import { LuBellRing, LuCalendarRange, LuMessageCircle, LuSendHorizontal, LuSparkles, LuStore } from "react-icons/lu";
import { ORGANIZATION_PLAN_LIMITS } from "@/convex/organizationBilling/planLimits";
import heroPcImage from "@/src/assets/hero-pc.webp";
import autoCreateDraftSpImage from "@/src/assets/screens/auto-create-draft-sp.webp";
import confirmedShiftNoticeImage from "@/src/assets/screens/confirmed-shift-notice.webp";
import managerSettingsSpImage from "@/src/assets/screens/manager-settings-sp.webp";
import multiStoreRecruitmentsImage from "@/src/assets/screens/multi-store-recruitments.webp";
import organizationPeopleSpImage from "@/src/assets/screens/organization-people-sp.webp";
import recruitmentSubmissionStatusImage from "@/src/assets/screens/recruitment-submission-status.webp";
import reminderNoticeImage from "@/src/assets/screens/reminder-notice.webp";
import shiftBoardSpImage from "@/src/assets/screens/shift-board-sp.webp";
import shiftBoardWarningSpImage from "@/src/assets/screens/shift-board-warning-sp.webp";
import shiftChangeNoticeImage from "@/src/assets/screens/shift-change-notice.webp";
import shiftSetupStaffingSpImage from "@/src/assets/screens/shift-setup-staffing-sp.webp";
import staffingShortageSpImage from "@/src/assets/screens/staffing-shortage-sp.webp";
import submitTimeImage from "@/src/assets/screens/submit-time.webp";
import undeliveredNoticeInboxImage from "@/src/assets/screens/undelivered-notice-inbox.webp";
import buildScheduleImage from "./images/build-schedule-side.png";
import collectRequestsImage from "./images/collect-requests.webp";
import deadlineReminderImage from "./images/deadline-reminder.webp";
import multiStoreMapImage from "./images/multi-store-map.webp";
import shareConfirmedImage from "./images/share-confirmed.webp";
import shiftAutoCreationImage from "./images/shift-auto-creation.webp";
import { getProductFeatureHref, PRODUCT_FEATURE_SLUGS, type ProductFeatureSlug } from "./productFeatureRoutes";

// 表示の大半はスマホ（幅360px前後）で読まれる。
// 本文は1文ごとに改行して表示するため、1文を20文字前後、カードの見出しを15文字以内に収める。

export type ProductFeatureFaq = {
  q: string;
  a: string;
};

export type ProductFeatureScreen = {
  src: string;
  alt: string;
  /** phoneはスマホ画面の上部、desktopはPC画面全体を切り抜いた画像。 */
  frame: "phone" | "desktop";
};

export type ProductFeatureCapability = {
  title: string;
  body: string;
  /** 「シフトリで変わること」で説明済みの項目。機能ページの「ほかにもできること」には出さない。 */
  inChanges?: boolean;
};

/** 導入前の困りごとと、シフトリを使うと良くなることの組。 */
export type ProductFeatureChange = {
  pain: string;
  title: string;
  body?: string;
  screen: ProductFeatureScreen;
  /** PCの画面はスマホでは文字が読めないため、スマホではこの画面に替える。 */
  mobileScreen?: ProductFeatureScreen;
};

export type ProductFeatureLink = {
  href: string;
  label: string;
};

export type ProductFeature = {
  slug: ProductFeatureSlug;
  href: string;
  /** 一覧、パンくず、関連リンクで使う短い名前。 */
  name: string;
  icon: IconType;
  /** 一覧のカードで使う1文の説明。 */
  summary: string;
  metaTitle: string;
  metaDescription: string;
  /** 文節ごとに分け、スマホでも文節の途中で折り返さないようにする。 */
  heading: string[];
  lead?: string;
  illustration: { src: string; alt: string };
  /** 機能ページの「シフトリで変わること」。困りごと1つに、良くなること1つと画面1枚を組にする。 */
  changes: ProductFeatureChange[];
  /** 機能一覧のカードには、すべての見出しを並べる。 */
  capabilities: ProductFeatureCapability[];
  /** 空のときは、よくある質問の節とFAQPage構造化データを出さない。 */
  faqs: ProductFeatureFaq[];
  related: ProductFeatureSlug[];
  /** 操作手順の詳細はヘルプが所有するため、機能ページからはリンクだけを置く。 */
  helpLinks: ProductFeatureLink[];
  articleSlugs: string[];
  /** 登録なしで操作できるデモ。ある機能だけ、別タブで開くボタンを出す。 */
  demo?: ProductFeatureDemo;
};

/** 登録なしで操作できる体験デモ。 */
export type ProductFeatureDemo = {
  href: string;
  /** 「ほかにもできること」の後の枠に添える、デモで試せることの説明。 */
  lead: string;
};

/** 体験デモのシンプル版。希望を集めてから確定を送るまでを試せる。 */
const HANDS_ON_SIMPLE_DEMO: ProductFeatureDemo = {
  href: "/demo/simple",
  lead: "募集開始、シフト作成、シフト確定を体験できます。",
};

/** 体験デモのくわしく版。ポジションを分けた勤務と自動作成を試せる。 */
const HANDS_ON_DETAIL_DEMO: ProductFeatureDemo = {
  href: "/demo/detail",
  lead: "自動作成まで、そのまま操作できる",
};

const freeLimits = ORGANIZATION_PLAN_LIMITS.free;
const paidLimits = ORGANIZATION_PLAN_LIMITS.pro;

const PRODUCT_FEATURE_DEFINITIONS: Record<ProductFeatureSlug, Omit<ProductFeature, "slug" | "href">> = {
  "shift-request-collection": {
    name: "希望シフトの回収",
    icon: LuMessageCircle,
    summary: "LINE・メールから提出",
    // 画面の用語は「希望シフト」だが、検索では「シフト希望」の語順が使われるためtitleだけ合わせる。
    metaTitle: "LINEでシフト希望を回収｜スタッフはアプリ不要で提出できる",
    metaDescription:
      "シフト募集を作ると、スタッフのLINEやメールに提出リンクが届きます。スタッフはアプリのインストールや会員登録なしで、時間指定・日付選択・パターン選択から希望シフトを提出できます。",
    heading: ["LINEで", "希望シフトを集める"],
    lead: "スタッフに提出リンクが自動で届く。希望はそのままシフト表に並ぶ。",
    illustration: {
      src: collectRequestsImage,
      alt: "4人のスタッフがスマートフォンから提出した希望が、1枚のシフト表に集まるイラスト",
    },
    changes: [
      {
        pain: "希望シフトがトークで流れてしまう",
        title: "希望がシフト表に集まる",
        body: "スタッフは届いたリンクから提出。希望はそのままシフト表に表示。",
        screen: {
          src: shiftBoardSpImage,
          alt: "スマートフォンのシフト表で、スタッフごとに希望ありか希望なしかが並ぶ画面",
          frame: "phone",
        },
      },
      {
        pain: "書き方がバラバラで読みづらい",
        title: "全員同じ形で提出",
        body: "店舗に合わせて提出方法を3つ用意。時間指定・日付選択・パターン選択。",
        screen: {
          src: submitTimeImage,
          alt: "時間指定で、日付ごとに働ける開始時間と終了時間を入力する提出画面",
          frame: "phone",
        },
      },
      {
        pain: "希望シフトをExcelに書き写している",
        title: "書き写す作業がなくなる",
        body: "転記不要。調整して確定するだけ。",
        screen: {
          src: heroPcImage,
          alt: "PCのシフト表で、スタッフごとの勤務時間が横棒で並んでいる画面",
          frame: "desktop",
        },
        mobileScreen: {
          src: shiftBoardSpImage,
          alt: "スマートフォンで1日分のスタッフの勤務を割り当てる画面",
          frame: "phone",
        },
      },
    ],
    capabilities: [
      {
        title: "提出リンクがLINE・メールで届く",
        body: "募集を始めると、スタッフに提出リンクを自動で送ります。",
      },
      {
        title: "アプリ・会員登録不要",
        body: "リンクからすぐに提出",
      },
      {
        title: "3つの提出方法",
        body: "時間指定・日付選択・パターン選択。店舗ごとに設定できる。",
        inChanges: true,
      },
      {
        title: "提出後も変更できる",
        body: "提出期限までは同じリンクから再提出できます。",
      },
    ],
    faqs: [
      {
        q: "スタッフにアプリを入れてもらう必要はありますか？",
        a: "いいえ。スタッフは届いたリンクをブラウザで開き、希望シフトを提出できます。アカウント登録も不要です。",
      },
      {
        q: "お店でLINE公式アカウントを用意する必要はありますか？",
        a: "いいえ。シフトリのLINE公式アカウントからスタッフにお知らせを送ります。",
      },
      {
        q: "LINEを使っていないスタッフはどうなりますか？",
        a: "登録したメールアドレスにお知らせが届きます。通知方法はシフトリが自動で切り替えます。",
      },
      {
        q: "提出方法はあとから変えられますか？",
        a: "はい。店舗設定で変更できます。新しい提出方法は次のシフト募集から適用されます。",
      },
    ],
    related: ["submission-reminder", "shift-schedule", "shift-sharing"],
    helpLinks: [
      { href: "/help/create-shift-recruitment", label: "シフト募集を作成する" },
      { href: "/help/guide-staff-line-connection", label: "スタッフへLINE連携を案内する" },
    ],
    articleSlugs: ["line-shift-submission", "shift-request-sheet-template"],
    demo: HANDS_ON_SIMPLE_DEMO,
  },
  "submission-reminder": {
    name: "提出の自動催促",
    icon: LuBellRing,
    summary: "未提出の人に催促通知を送る",
    metaTitle: "シフト未提出の催促を自動化｜提出状況を一覧で確認",
    metaDescription:
      "希望シフトを提出していないスタッフを一覧で確認できます。提出期限の前日17時には、未提出のスタッフへ催促のお知らせがLINEやメールで自動で届きます。",
    heading: ["シフト未提出の", "催促を自動にする"],
    lead: "未提出の人を一覧で確認できる。期限の前日には催促が自動で届く。",
    illustration: {
      src: deadlineReminderImage,
      alt: "提出期限の日に印を付けたカレンダーから、スタッフのスマートフォンへお知らせが届くイラスト",
    },
    changes: [
      {
        pain: "未提出者が分からなくなる",
        title: "提出人数と未提出者を表示",
        body: "提出人数は募集ごとに表示。",
        screen: {
          src: recruitmentSubmissionStatusImage,
          alt: "ダッシュボードの募集一覧で、募集ごとの提出期限までの日数と提出人数を確認する画面",
          frame: "phone",
        },
      },
      {
        pain: "締切前の声掛けが大変",
        title: "自動で催促",
        body: "提出期限の前日17時に催促。",
        screen: {
          src: reminderNoticeImage,
          alt: "提出期限の日付と、期限が近づいていることを伝えるLINE通知",
          frame: "phone",
        },
      },
    ],
    capabilities: [
      {
        title: "未提出者が一目瞭然",
        body: "ダッシュボードとシフト表で確認できる",
        inChanges: true,
      },
      {
        title: "提出期限の前日にお知らせ",
        // 予定時刻を過ぎてから作成・変更した募集には予約しない（convex/recruitment/mutations.ts）。
        body: "未提出の人にだけ届く。17時より前に作った募集が対象。",
        inChanges: true,
      },
      {
        title: "シフトが未確定なら管理者にもお知らせ",
        body: "提出期限の翌日17時に、店舗に所属する管理者にシフトの確定を促します。",
      },
    ],
    faqs: [
      {
        q: "催促のお知らせは、提出済みのスタッフにも届きますか？",
        a: "いいえ。催促を送る時点で、まだ提出していないスタッフだけが対象です。",
      },
      {
        q: "催促を送る日時は変えられますか？",
        a: "いいえ。催促の送信時刻は提出期限の前日17時です。提出期限を変えると、新しい期限の前日17時に送ります。募集を作成・変更した時点でその時刻を迎えている場合は送りません。",
      },
      {
        q: "特定のスタッフにだけ、もう一度お知らせできますか？",
        a: "はい。「スタッフ詳細」で該当する店舗の「通知」を開くと、そのスタッフにだけ再送できます。",
      },
    ],
    related: ["shift-request-collection", "shift-schedule", "shift-sharing"],
    helpLinks: [{ href: "/help/resolve-action-inbox", label: "「要対応」ページの使い方" }],
    articleSlugs: ["line-shift-submission", "shift-build-faster"],
  },
  "shift-schedule": {
    name: "シフト表の作成",
    icon: LuCalendarRange,
    summary: "PC・スマホ両方に対応",
    metaTitle: "シフト表作成ツール｜希望シフトを見ながらPC・スマホで作れる",
    metaDescription:
      "提出された希望シフトがそのままシフト表に並び、見比べながら割り当てられます。PCでもスマホでも作成でき、休業日への割り当てなどは保存前にチェックします。PDF・Excelにも出力できます。",
    heading: ["希望シフトを見ながら", "シフト表を作る"],
    illustration: {
      src: buildScheduleImage,
      alt: "店長がノートPCとスマートフォンで同じシフト表を見ながら作業するイラスト",
    },
    changes: [
      {
        pain: "スマホの希望シフトをExcelに転記",
        title: "希望シフトと実際のシフトを見ながら調整",
        body: "スタッフごとの希望も見やすく表示。",
        screen: {
          src: heroPcImage,
          alt: "PCのシフト表で、スタッフごとの勤務時間が横棒で並んでいる画面",
          frame: "desktop",
        },
      },
      {
        pain: "PCがないとシフトを直せない",
        title: "PCでもスマホでも作れる",
        body: "スマホでは1日ずつ勤務を編集し、シフトを確定できます。",
        screen: {
          src: shiftBoardSpImage,
          alt: "スマートフォンで1日分のスタッフの勤務を割り当てる画面",
          frame: "phone",
        },
      },
      {
        pain: "休み希望を見落として勤務を入れた",
        title: "休み希望の見落としに気づける",
        body: "休みを希望した日に勤務を入れると、シフト表に注意マークが出ます。",
        screen: {
          src: shiftBoardWarningSpImage,
          alt: "スマートフォンのシフト表で、確かめたいことがあるスタッフの勤務時間の横に注意のアイコンが出ている画面",
          frame: "phone",
        },
      },
    ],
    capabilities: [
      {
        title: "希望シフトを見ながら組める",
        body: "提出された希望が下書きとして並ぶ",
        inChanges: true,
      },
      {
        title: "PCでもスマホでも作れる",
        body: "PCは表全体を、スマホは1日ずつ編集できる",
        inChanges: true,
      },
      {
        title: "下書きを保存できる",
        body: "空いた時間に編集を再開できます。",
      },
      {
        title: "PDF・Excelに出力できる",
        body: "掲示や給与計算の資料に使える",
      },
      {
        title: "ポジション設定",
        body: "ホール、キッチンなどの配置を登録可能",
      },
      {
        title: "人数が足りない時間帯を確認",
        body: "必要人数に対して何人足りないかが分かります。",
      },
    ],
    faqs: [
      {
        q: "スマホだけでシフト表を作れますか？",
        a: "はい。スマホだけでシフトを作成し、確定できます。提出方法が「時間指定」なら、「勤務時間を追加」を押して同じ日に複数の時間帯を設定できます。",
      },
      {
        q: "シフトを自動で組んでくれますか？",
        a: "はい。希望シフトと必要人数をもとに下書きを自動で作成できます。内容を調整してから確定してください。",
      },
      {
        q: "Excelで直した表を取り込めますか？",
        a: "いいえ。Excelで編集したシフト表は取り込めません。変更はシフトリのシフト表で行ってください。",
      },
    ],
    related: ["submission-reminder", "shift-sharing", "shift-request-collection"],
    helpLinks: [
      { href: "/help/scenarios/shift-management", label: "シフト募集〜作成の流れを知りたい" },
      { href: "/help/scenarios/shift-export", label: "シフトをPDF・Excel・CSVでダウンロードしたい" },
    ],
    articleSlugs: ["shift-schedule-creation-guide", "shift-build-faster"],
    demo: HANDS_ON_SIMPLE_DEMO,
  },
  "shift-auto-creation": {
    name: "シフト自動作成",
    icon: LuSparkles,
    summary: "希望から下書きを自動作成",
    metaTitle: "シフト自動作成｜希望と必要人数から下書きを作る",
    metaDescription:
      "スタッフから集めたシフトの希望をもとに、ホールやキッチンに何人必要かも考えて、シフト表を自動で作ります。「17時まで」などのスタッフのメモに合わせて、AIで直すこともできます。人が足りない時間もすぐ分かります。無料プランあり。",
    heading: ["希望シフトと必要人数をもとに", "シフトを自動で作る"],
    lead: "らくらく作成で、あとは確認するだけ",
    illustration: {
      src: shiftAutoCreationImage,
      alt: "店長がスマートフォンで自動作成を押すと、シフト表にポジションごとの色の勤務が並ぶイラスト",
    },
    changes: [
      {
        pain: "人数が多くてシフト作成が大変",
        title: "シフトを一括で作成",
        body: "スタッフの希望をもとに作る。あとは確かめて確定するだけ。",
        screen: {
          src: autoCreateDraftSpImage,
          alt: "自動で作った勤務が、ポジションの色と休憩つきでスタッフごとに並ぶ、スマートフォンのシフト表",
          frame: "phone",
        },
      },
      {
        pain: "シフト調整がパズル化している",
        title: "足りない時間帯が見える",
        body: "どのポジションで何人足りないか、時間帯ごとに確認できます。",
        screen: {
          src: staffingShortageSpImage,
          alt: "スマートフォンのシフト表で、ポジションごとの不足の人数が赤く表示された画面",
          frame: "phone",
        },
      },
      {
        pain: "勤務ポジションも考慮しないといけない",
        title: "ポジション別に必要人数を設定",
        body: "必要人数はテンプレートに登録。平日と土日などで使い分けられる。",
        screen: {
          src: shiftSetupStaffingSpImage,
          alt: "ホール、キッチン、レジごとに、時間帯の必要人数を設定する画面",
          frame: "phone",
        },
      },
    ],
    capabilities: [
      {
        title: "希望シフトから一括作成",
        body: "ポジションごとに人を割り当てる。",
        inChanges: true,
      },
      {
        title: "休憩時間設定に対応",
        body: "勤務の長さに応じて自動で休憩を設定",
      },
      {
        title: "連絡事項に合わせてAIで手直し",
        body: "「17時まで」などの連絡事項をもとに、AIで下書きを調整できます。",
      },
    ],
    faqs: [],
    related: ["shift-schedule", "shift-request-collection", "shift-sharing"],
    helpLinks: [
      { href: "/help/auto-create-shift-draft", label: "シフトの下書きを自動作成したい" },
      { href: "/help/set-positions-and-breaks", label: "ポジションと休憩時間を設定する" },
    ],
    articleSlugs: ["fair-shift-scheduling", "shift-schedule-creation-guide"],
    demo: HANDS_ON_DETAIL_DEMO,
  },
  "shift-sharing": {
    name: "確定シフト共有",
    icon: LuSendHorizontal,
    summary: "確定シフトを個別にお知らせ",
    metaTitle: "確定シフトをLINEで共有｜変更したスタッフにだけ再通知",
    metaDescription:
      "シフトを確定すると、スタッフのLINEやメールに確定シフトのお知らせが届きます。確定後に変更したときは、勤務が変わったスタッフにだけお知らせが届きます。",
    heading: ["確定シフトを", "LINEやメールで届ける"],
    lead: "各自のシフトを個別にお届け",
    illustration: {
      src: shareConfirmedImage,
      alt: "教室、電車、自宅にいる3人のスタッフが、それぞれスマートフォンで確定シフトのお知らせを見るイラスト",
    },
    changes: [
      {
        pain: "シフト表を撮ってグループに送っている",
        title: "確定すると自動で送信",
        body: "個別のLINE・メールにお届け。",
        screen: {
          src: confirmedShiftNoticeImage,
          alt: "スタッフのスマートフォンに届いた、確定シフトの勤務日と時間のお知らせ",
          frame: "phone",
        },
      },
      {
        pain: "シフト変更を伝えるのが手間",
        title: "シフトの変更をお知らせ",
        body: "「変更を通知」を押すと、勤務が変わった人や前回の通知を送れなかった人などにお知らせします。",
        screen: {
          src: shiftChangeNoticeImage,
          alt: "変更後の勤務日と勤務時間を伝えるLINE通知",
          frame: "phone",
        },
      },
      {
        pain: "スタッフにLINE・メールが届かない",
        title: "送れなかったお知らせを表示",
        screen: {
          src: undeliveredNoticeInboxImage,
          alt: "「要対応」のページに、お知らせを送れなかったスタッフの名前と「再送する」のボタンが並ぶ画面",
          frame: "phone",
        },
      },
    ],
    capabilities: [
      {
        title: "確定するとお知らせが届く",
        body: "本人の勤務日と時間が届く",
        inChanges: true,
      },
      {
        title: "スタッフごとの通知履歴",
        body: "いつ、どの方法で送ったか確認できる",
      },
    ],
    faqs: [
      {
        q: "確定シフトのお知らせには、何が書かれていますか？",
        a: "本人の勤務日と、提出方法に応じた勤務内容が載ります。「時間指定」では勤務時間、「パターン選択」では勤務パターン名と時間、「日付選択」では「出勤」と表示されます。お知らせのリンクからは全員の確定シフトを確認できます。",
      },
      {
        q: "シフトを変更したら、全員にもう一度届きますか？",
        a: "いいえ。勤務日や勤務時間などが変わった人にお知らせします。前回の送信が完了していない人や、前回の通知記録がない人も対象です。",
      },
      {
        q: "紙に印刷して掲示したい場合はどうすればよいですか？",
        a: "シフト表をPDFまたはExcelで保存してから印刷してください。",
      },
    ],
    related: ["shift-schedule", "shift-request-collection", "multi-store"],
    helpLinks: [
      { href: "/help/update-confirmed-shift", label: "確定済みのシフトを調整する" },
      { href: "/help/reissue-confirmed-shift-link", label: "確定シフトの閲覧リンクを再発行する" },
    ],
    articleSlugs: ["shiftori-line-workflow", "sudden-absence-coverage"],
    demo: HANDS_ON_SIMPLE_DEMO,
  },
  "multi-store": {
    name: "複数店舗・スタッフ管理",
    icon: LuStore,
    summary: "複数の店舗をまとめて管理し、シフト作成を分担できる",
    metaTitle: "複数店舗のシフト管理｜掛け持ちスタッフと複数の管理者に対応",
    metaDescription: `ひとつの組織で最大${paidLimits.maxShops}店舗、管理者${paidLimits.maxActiveManagers}名までシフトを管理できます。店舗を掛け持ちするスタッフも1名として登録でき、スタッフ本人が店舗専用のQRコードから参加を申請することもできます。`,
    heading: ["複数店舗とスタッフを", "まとめて管理する"],
    lead: "店舗ごとにシフトを作れる。スタッフと管理者は一か所で管理できる。",
    illustration: {
      src: multiStoreMapImage,
      alt: "3つの店舗と管理者の机が点線でつながる、地図のようなイラスト",
    },
    changes: [
      {
        pain: "店舗ごとに名簿が分かれている",
        title: "全店舗をひとつの組織で管理",
        body: "スタッフは一か所で管理できる。全店舗の募集も一覧で見られる。",
        screen: {
          src: multiStoreRecruitmentsImage,
          alt: "本店、駅前店、中央店の募集が、店舗名とともに1つの一覧に並ぶ画面",
          frame: "phone",
        },
      },
      {
        pain: "掛け持ちスタッフを何度も登録している",
        title: "掛け持ちスタッフも1名で登録",
        body: "登録済みのスタッフは別の店舗にも追加できます。同じ組織なら何店舗で働いても1名として数えます。",
        screen: {
          src: organizationPeopleSpImage,
          alt: "同じ組織に登録済みのスタッフの一覧から、店舗に追加するスタッフを選ぶ画面",
          frame: "phone",
        },
      },
      {
        pain: "シフトづくりを店長一人で抱えている",
        title: "シフト作成を分担できる",
        body: "管理者を招待して分担できる。招待した人にメールが届く。",
        screen: {
          src: managerSettingsSpImage,
          alt: "管理者の人数と、既存のスタッフや新しいユーザーを管理者として招待するボタンが並ぶ、管理者設定の画面",
          frame: "phone",
        },
      },
    ],
    capabilities: [
      {
        title: "複数店舗運営に対応",
        body: "全店舗の募集も一覧で見られる",
        inChanges: true,
      },
      {
        title: "シフト担当者を複数人設定可能",
        body: "管理者を招待して分担できる",
        inChanges: true,
      },
      {
        title: "QRコードからスタッフ登録を申請",
        body: "管理者が承認すると登録が完了します。",
      },
    ],
    faqs: [
      {
        q: "何店舗まで管理できますか？",
        a: `無料トライアルとStandard・Proプランでは${paidLimits.maxShops}店舗まで、Freeプランでは${freeLimits.maxShops}店舗まで管理できます。`,
      },
      {
        q: "店舗を掛け持ちするスタッフは、何人として数えますか？",
        a: "同じ組織なら、何店舗で働いていても1名として数えます。",
      },
      {
        q: "管理者は何人まで登録できますか？",
        a: `無料トライアルとStandard・Proプランでは${paidLimits.maxActiveManagers}名まで、Freeプランでは${freeLimits.maxActiveManagers}名まで登録できます。`,
      },
    ],
    related: ["shift-request-collection", "shift-sharing", "submission-reminder"],
    helpLinks: [
      { href: "/help/basics/organization-structure", label: "組織・店舗・スタッフの関係" },
      { href: "/help/review-staff-registration-request", label: "スタッフの参加申請を承認・却下する" },
      { href: "/help/manage-manager-invitations", label: "管理者を招待・再送・取り消す" },
    ],
    articleSlugs: ["shift-handover-rules", "free-shift-tool-selection"],
  },
};

export const PRODUCT_FEATURES: readonly ProductFeature[] = PRODUCT_FEATURE_SLUGS.map((slug) => ({
  slug,
  href: getProductFeatureHref(slug),
  ...PRODUCT_FEATURE_DEFINITIONS[slug],
}));

export function getProductFeature(slug: string): ProductFeature | undefined {
  return PRODUCT_FEATURES.find((feature) => feature.slug === slug);
}

/** 画面に表示する質問と回答から作る。JSON-LDだけの質問は持たない。 */
export function createProductFeatureFaqPageJsonLd(feature: ProductFeature): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: feature.faqs.map((faq) => ({
      "@type": "Question",
      name: faq.q,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.a,
      },
    })),
  };
}
