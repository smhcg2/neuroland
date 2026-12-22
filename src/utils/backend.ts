/**
 * بک‌اند بازی شبیه‌ساز شبکه عصبی (کارنامه به گوگل‌شیت)
 *
 * داده‌ها به یک گوگل‌شیت ارسال می‌شوند (در Apps Script ثبت می‌شود)
 * و از همانجا قابل دانلود به صورت اکسل است.
 */

// برای فعال‌سازی ارسال واقعی، کد بک‌اند را در Apps Script بگذارید
// و آدرس Web App را در اینجا قرار دهید.
export const BACKEND_CONFIG = {
  apiUrl: 'https://script.google.com/macros/s/AKfycbxGwqJxajYOYoxVenkdlZSiehXuou2U0nTJP4TLOzvo7qKoAz31GBzXCBTVd8ydnXKT/exec',
  enabled: true,
};

// بالاترین نمرهٔ ارسالی هر بازیکن در این مرورگر نگه می‌دارد تا از ارسال
// تکراری جلوگیری شود. منبع حقیقت برای نمرهٔ بالاتر، خود بک‌اند است.
const BEST_SUBMISSION_KEY='neuroland_best_submission_v1';

export interface BestSubmission {
  name: string;
  className: string;
  score: number;
  submittedAt: string;
}

export function getBestSubmission(): BestSubmission | null {
  try {
    const raw = localStorage.getItem(BEST_SUBMISSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BestSubmission;
    if (!parsed || typeof parsed.score !== 'number' || !Number.isFinite(parsed.score)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setBestSubmission(record: BestSubmission): void {
  try {
    localStorage.setItem(BEST_SUBMISSION_KEY, JSON.stringify(record));
  } catch {
    // ignore
  }
}

/**
 * تصمیم به ارسال: نمرهٔ جدید فقط وقتی فرستاده می‌شود که بالاتر از بهترین
 * نمرهٔ همان بازیکن (نام و کلاس) باشد یا بازیکن دیگری باشد.
 */
export function shouldSubmitBestScore(
  current: { name: string; className: string; score: number },
  best: BestSubmission | null
): boolean {
  if (!best) return true;
  const samePlayer =
    best.name.trim() === current.name.trim() && best.className.trim() === current.className.trim();
  if (!samePlayer) return true;
  return current.score > best.score;
}

export interface TransformerScorePayload {
  session_id: string;
  name: string;
  className: string;
  score_out_of_20: number;
  rank_title: string;
  completed_stages: number;
  highest_streak: number;
  medals: number;
}

/**
 * ارسال نتیجه به بک‌اند.
 * به‌دلیل CORS، با mode: 'no-cors' و Content-Type ساده ارسال
 * می‌کنیم تا درخواست بدون preflight به Apps Script برسد.
 */
export async function submitScoreToBackend(payload: TransformerScorePayload): Promise<boolean> {
  if (!BACKEND_CONFIG.enabled) return false;

  const body = JSON.stringify({
    ...payload,
    app_version: 'v1.0',
    submitted_at: new Date().toISOString(),
    device_type: window.innerWidth <= 768 ? 'mobile' : 'desktop',
  });

  try {
    await fetch(BACKEND_CONFIG.apiUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body,
      keepalive: true,
    });
    return true;
  } catch {
    // در صورت شکست شبکه، false برگردان تا تلاش بعدی انجام شود
    return false;
  }
}