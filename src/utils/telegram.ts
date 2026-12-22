/**
 * ارسال امتیاز به تلگرام معلم/مسئول
 *
 * توجه: چون گیت‌هاب پیج سرور ندارد، بازی مستقیماً به Bot API تلگرام ط
 * می‌کند. به همین دلیل توکن ربات در کد عمومی سایت قرار می‌گیرد —
 * برای امنیت بهتر، بعد از پایان مسابقه ربات را با /deletebot حذف کنید.
 */

// این دو مقدار بعد از ساخت ربات پر می‌شوند.
export const TELEGRAM_BOT_TOKEN = '';
export const TELEGRAM_CHAT_ID = '';

export const isTelegramEnabled = Boolean(TELEGRAM_BOT_TOKEN && TELEGRAM_CHAT_ID);

export interface ScorePayload {
  name: string;
  grade: string; // مثلاً «18.5»
  rankTitle: string;
  completedStages: number;
  highestStreak: number;
  medals: number;
}

const toFaDigits = (s: string): string =>
  s.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

/**
 * ارسال پیام به تلگرام.
 * به‌دلیل محدودیت CORS مرورگر، نتیجه واقعی قابل خواندن نیست؛
 * پیام درهرصورت ارسال می‌شود (اگر اینترنت وصل باشد).
 */
export async function submitScoreToTelegram(payload: ScorePayload): Promise<void> {
  if (!isTelegramEnabled) return;

  const text = [
    '🎮 نتیجه جدید از بازی «شبیه‌ساز ترنسفورمر»:',
    '',
    `👤 نام بازیکن: ${payload.name}`,
    `⭐ نمره: ${toFaDigits(payload.grade)} از ۲۰`,
    `🎖 رتبه: ${payload.rankTitle}`,
    `🚀 مراحل تکمیل‌شده: ${toFaDigits(String(payload.completedStages))} از ۱۰`,
    `🔥 بالاترین کمبو: ${toFaDigits(String(payload.highestStreak))}x`,
    `🏅 مدال‌ها: ${toFaDigits(String(payload.medals))}`,
    `🕒 زمان ثبت: ${toFaDigits(new Date().toLocaleTimeString('fa-IR'))}`,
  ].join('\n');

  const body = new URLSearchParams({
    chat_id: TELEGRAM_CHAT_ID,
    text,
  });

  await fetch(
    `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    }
  );
}
