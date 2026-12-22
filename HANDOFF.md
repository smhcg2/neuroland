# راهنمای ادامه پروژه «نورولند» (شبیه‌ساز شبکه عصبی)

این فایل برای انتقال پروژه به یک چت/مدل دیگر نوشته شده. آن را کامل بخوان.

## اطلاعات کلیدی

- **مسیر پروژه (محلی):** `D:\Work\Fazaye Manfi\ai\transformer-shabake-asabi`
- **سایت زنده (GitHub Pages):** `https://smhcg2.github.io/neuroland/`
- **مخزن گیت‌هاب:** `smhcg2/neuroland` (عمومی) — شاخه `main`
- **تکنولوژی:** React 19 + Vite 8 + Tailwind v4 + Three.js + TypeScript
- **مدل:** mercury-3

## ساختار مهم

- `src/App.tsx` — منطق اصلی بازی (مراحل، امتیازها، HUD)
- `src/components/MainMenu.tsx` — منوی شروع + فرم اجباری (نام/نام خانوادگی + کلاس)
- `src/components/ShareCardModal.tsx` — کارنامه نمره ۲۰
- `src/utils/transformerLogic.ts` — منطق خالص (تست‌ها: `transformerLogic.test.ts`)
- `src/utils/backend.ts` — بک‌اند گوگل‌شیت (ارسال خودکار کارنامه)
- `src/utils/telegram.ts` — (قدیمی/غیرفعال) ارسال به تلگرام — توکن خالی است
- `vite.config.ts` — **`base: '/neuroland/'` اجباری است** (برای GitHub Pages)
- `.github/workflows/deploy.yml` — بیلد و انتشار خودکار روی push به `main`
- `_old-version-4/` — نسخه قدیمی‌تر (باگ‌آپ)

## وضعیت فعلی (تکمیل‌شده)

1. ✅ انتشار روی GitHub Pages با `base: '/neuroland/'` و وورک‌فلو deploy.yml
2. ✅ دو فیلد اجباری در شروع: «نام و نام خانوادگی» + «اسم کلاس»
3. ✅ بک‌اند گوگل‌شیت: وقتی هر ۱۰ مرحله کامل شود، خودکار کارنامه در شیت «نتایج» ثبت می‌شود
4. ✅ آدرس بک‌اند:
   `https://script.google.com/macros/s/AKfycbxGwqJxajYOYoxVenkdlZSiehXuou2U0nTJP4TLOzvo7qKoAz31GBzXCBTVd8ydnXKT/exec`

## دستورهای پرکاربرد

```bash
# اجرای محلی
npm run dev

# تست
npx tsx --test src/utils/transformerLogic.test.ts

# تایپ‌چک
npx tsc --noEmit

# بیلد
npm run build
```

## نکات مهم محیطی (Windows)

- ترمینال از bash (git-bash) استفاده می‌کند، نه PowerShell.
- `gh` باندل‌شده گاهی با خطای «Permission denied» از کار می‌افتد. اگر کار نکرد، از API گیت‌هاب با curl و توکن استفاده کنید (یا دوباره device-flow بگیرید).
- push با توکن: `git push "https://USER:TOKEN@github.com/smhcg2/neuroland.git" main`

## مسیرهای منتقل‌شده (تاریخچه)

- پروژه ابتدا در `Desktop\شبیه_ساز-شبکه-عصبی-ترنسفورمر (2)` بود؛ سپس به مسیر بالا منتقل شد. اگر چت قدیمی مسیر قبلی را می‌گوید، از مسیر بالا استفاده کنید.

## اصلاحات این ادامه (تأییدشده)

1. **تکرار گزینه در بانک distractor:** `generateLayerGraph` حالا برای هر لایه سه گزینه متمایز و غیرِ کلمهٔ درست انتخاب می‌کند (فیلتر + شفل Fisher-Yatesِ تعینی). تست جدید برای جملاتی که کلمهٔ درست در بانک حاضر است، تکرار و اشتراک را بررسی می‌کند.
2. **نشت انیمیشن و منابع:** افکت‌های موقت (متن امتیاز، انفجار، حلقه آؤرا، لرزش) شناسه لغو ثبت می‌شوند؛ در تغییر مرحله یا unmount لغو، حذف و dispose می‌شوند. پیش‌تر این loopها با آبجکت‌های منحل‌شده (disposed) ادامه می‌یافتند.
3. **ریست مرحله:** توکن `resetStageToken` (دستی یا تمام‌شدن زمان) `attemptsOnLayerRef` و قفل تپ‌دوباره را صفر می‌کند، پس جایزه «اولین تلاش» بعد از ریست دوباره قابل برداشت است.

### تأیید
- `npx tsx --test src/utils/transformerLogic.test.ts` → 8 pass / 0 fail (۳ تست جدید).
- `npx tsc --noEmit` و `npm run build` موفق.
- اسمک‌ت مرورگری: بارگذاری، شروع بازی، رفتن به مرحله ۱ (بازسازی سکانس) و نگه‌داشتن «شروع مجدد» بدون خطای کنسول.

## کارهای پیشنهادی آینده

- بهینه‌سازی باندل: خروجی ۹۰۷KB خام / ۲۴۳KB gzip؛ Vite 8 پیشنهاد code-splitting می‌دهد (اعمال نشده).
- افزودن صفحه رتبه‌بندی یا داشبورد
