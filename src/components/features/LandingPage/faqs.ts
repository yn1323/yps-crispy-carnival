import { ORGANIZATION_PLAN_LIMITS } from "@/convex/organizationBilling/planLimits";

const freeLimits = ORGANIZATION_PLAN_LIMITS.free;

export type LandingFaq = {
  q: string;
  a: string;
};

/** 回答は1行に1文で書く。表示では行ごとに改行し、構造化データには同じ文字列を使う。 */
export const landingFaqs: LandingFaq[] = [
  {
    q: "LINEでシフト管理はできますか？",
    a: `はい。
スタッフには、希望シフトの提出リンクと確定シフトがLINEで届きます。
お店でLINE公式アカウントを用意する必要はありません。`,
  },
  {
    q: "スタッフはアプリのインストールや会員登録が必要ですか？",
    a: `いいえ。
どちらも不要です。
届いたリンクから希望シフトを提出できます。`,
  },
  {
    q: "LINEを使っていないスタッフも利用できますか？",
    a: `はい。
LINEを使っていないスタッフには、メールでお知らせが届きます。`,
  },
  {
    q: "シフトリでは、どこまでシフト管理できますか？",
    a: `希望シフトの回収から、シフトの作成・確定、スタッフへの共有までできます。
勤怠管理や給与計算の機能はありません。`,
  },
  {
    q: "スマホだけでシフトを作れますか？",
    a: `はい、作成から確定までスマホでできます。
PCでも同じシフト表を開けます。`,
  },
  {
    q: "希望シフトの提出方法は選べますか？",
    a: `はい。
店舗ごとに「時間指定」「日付選択」「パターン選択」の3つから選べます。`,
  },
  {
    q: "紙・Excel・LINEでの運用から、すぐに切り替えられますか？",
    a: `はい。
スタッフを登録すれば、過去のシフトを移さずに始められます。
今の方法と並行して試すこともできます。`,
  },
  {
    q: "トライアル終了後も無料で使えますか？",
    a: `はい。
Freeプランなら、管理者を含めて${freeLimits.maxPeople}名まで無料で使えます。
店舗は${freeLimits.maxShops}店舗、管理者は${freeLimits.maxActiveManagers}名までです。
上限を超えている間は、シフト募集などの操作が制限されます。
上限内に戻すか、有料プランに変更すると再開できます。
有料プランに申し込まない限り、料金はかかりません。`,
  },
];

export function createLandingFaqPageJsonLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: landingFaqs.map((faq) => ({
      "@type": "Question",
      name: faq.q,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.a,
      },
    })),
  };
}
