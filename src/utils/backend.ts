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
  storageKey: 'transformer_backend_sent_v1',
};

export function hasSubmittedToBackend(): boolean {
  try {
    return localStorage.getItem(BACKEND_CONFIG.storageKey) === '1';
  } catch {
    return false;
  }
}

export function markSubmittedToBackend(): void {
  try {
    localStorage.setItem(BACKEND_CONFIG.storageKey, '1');
  } catch {
    // ignore
  }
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
export async function submitScoreToBackend(payload: TransformerScorePayload): Promise<void> {
  if (!BACKEND_CONFIG.enabled) return;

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
    markSubmittedToBackend();
  } catch {
    // در صورت شکست واقعی شبکه، در همان جلسه دوباره تلاش نمی‌شود
  }
}
