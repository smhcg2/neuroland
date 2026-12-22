/**
 * بک‌اند نورولند — Google Apps Script
 * -------------------------------------------------
 * کارنامه‌های بازی را در شیت «نتایج» ذخیره می‌کند و اگر یک دانش‌آموز
 * دوباره بازی کرد و نمرهٔ بالاتری گرفت، ردیف قبلی‌اش را ارتقا می‌دهد.
 *
 * راه‌اندازی:
 * 1) یک گوگل‌شیت بسازد و شیت اول با نام «نتایج» داشته باشد.
 * 2) Extensions → Apps Script، این کد را جایگزین کنید و Save کنید.
 * 3) Deploy → New deployment → Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 4) آدرس ساخته‌شده را در src/utils/backend.ts (فیلد apiUrl) بگذارید.
 *
 * نکته: این کد فرض می‌کند ستون‌های شیت به همین ترتیب‌اند:
 * زمان، شناسه جلسه، نام، کلاس، نمره، رتبه، مراحل، کمبو، مدال، دستگاه.
 * اگر ترتیب فرق دارد، اعداد COL_* را اصلاح کنید.
 */

const SHEET_NAME='نتایج';

// ستون‌ها (شمارهٔ ۱-based)
const COL_TIME=1;
const COL_SESSION=2;
const COL_NAME=3;
const COL_CLASS=4;
const COL_SCORE=5;
const COL_RANK=6;
const COL_STAGES=7;
const COL_STREAK=8;
const COL_MEDALS=9;
const COL_DEVICE=10;

const HEADERS=[
  'زمان ثبت',
  'شناسه جلسه',
  'نام',
  'کلاس',
  'نمره از ۲۰',
  'رتبه',
  'مراحل تکمیل‌شده',
  'کمبو بالایی',
  'تعداد مدال',
  'نوع دستگاه',
];

function doGet() {
  return textOutput('نورولند — بک‌اند فعال است ✅');
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const payload = parsePayload_(e);
    if (!payload) return jsonOutput({ ok: false, error: 'invalid_json' });

    const name = String(payload.name || '').trim();
    const className = String(payload.className || '').trim() || 'بدون کلاس';
    if (!name) return jsonOutput({ ok: false, error: 'missing_name' });

    const score = toNumberOrNull_(payload.score_out_of_20);
    if (score === null) return jsonOutput({ ok: false, error: 'invalid_score' });

    const sheet = getOrCreateSheet_();
    const matches = findStudentRows_(sheet, name, className);
    const row = buildRow_(payload, name, className, score);

    if (matches.length > 0) {
      // اگر سابقهٔ تکراری داشتیم، ردیف با بالاترین نمره را هدف بگیر تا نمرهٔ
      // بالاتر موجود از دست نرود.
      let target = matches[0];
      let targetScore = scoreOrMinusInfinity_(sheet.getRange(target, COL_SCORE).getValue());
      let targetMedals = toNumberOrNull_(sheet.getRange(target, COL_MEDALS).getValue()) || 0;

      for (const candidate of matches) {
        const candidateScore = scoreOrMinusInfinity_(sheet.getRange(candidate, COL_SCORE).getValue());
        const candidateMedals = toNumberOrNull_(sheet.getRange(candidate, COL_MEDALS).getValue()) || 0;
        if (
          candidateScore > targetScore ||
          (candidateScore === targetScore && candidateMedals > targetMedals)
        ) {
          target = candidate;
          targetScore = candidateScore;
          targetMedals = candidateMedals;
        }
      }

      const newMedals = Number(payload.medals) || 0;
      const isBetter =
        score > targetScore || (score === targetScore && newMedals > targetMedals);

      if (!isBetter) {
        return jsonOutput({
          ok: true,
          action: 'ignored',
          score: targetScore === -Infinity ? 0 : targetScore,
        });
      }

      sheet.getRange(target, 1, 1, HEADERS.length).setValues([row]);
      return jsonOutput({ ok: true, action: 'updated', score });
    }

    sheet.appendRow(row);
    return jsonOutput({ ok: true, action: 'appended', score });
  } catch (err) {
    return jsonOutput({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

// ------------------------------------------------------------
// کمکی‌ها
// ------------------------------------------------------------

function getOrCreateSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) sheet.appendRow(HEADERS);
  return sheet;
}

function parsePayload_(e) {
  let raw = '';
  if (e && e.postData && e.postData.contents) raw = e.postData.contents;
  else if (e && e.parameter) raw = e.parameter.payload || '';
  if (!raw) return null;

  try {
    return JSON.parse(raw);
  } catch (err) {
    try {
      return JSON.parse(decodeURIComponent(raw));
    } catch (err2) {
      return null;
    }
  }
}

function buildRow_(payload, name, className, score) {
  return [
    payload.submitted_at || new Date().toISOString(),
    payload.session_id || '',
    name,
    className,
    score,
    payload.rank_title || '',
    Number(payload.completed_stages) || 0,
    Number(payload.highest_streak) || 0,
    Number(payload.medals) || 0,
    payload.device_type || '',
  ];
}

function findStudentRows_(sheet, name, className) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const values = sheet.getRange(2, COL_NAME, lastRow - 1, 2).getValues();
  const targetName = normalize_(name);
  const targetClass = normalize_(className);
  const targetNameCompact = compact_(name);
  const targetClassCompact = compact_(className);

  const rows = [];
  for (let i = 0; i < values.length; i++) {
    const rowName = normalize_(values[i][0]);
    const rowClass = normalize_(values[i][1]);
    const exact = rowName === targetName && rowClass === targetClass;
    const compact = compact_(values[i][0]) === targetNameCompact && compact_(values[i][1]) === targetClassCompact;
    if (exact || compact) rows.push(i + 2);
  }
  return rows;
}

function normalize_(value) {
  return String(value == null ? '' : value)
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '') // اعراب و تَشْدِیل
    .replace(/[\u200B-\u200D\uFEFF]/g, '') // نویسه‌های حجم صفر
    .replace(/[\u0622\u0623\u0625]/g, '\u0627') // شکل‌های الیف
    .replace(/\u0649/g, '\u06CC') // alef maqsura → ye فارسی
    .replace(/\u064A/g, '\u06CC') // ye عربی → ye فارسی
    .replace(/\u0643/g, '\u06A9') // kaf عربی → kaf فارسی
    .replace(/\u0629/g, '\u0647') // ta marbuta → he فارسی
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0)) // ارقام فارسی
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)) // ارقام عربی
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function compact_(value) {
  return normalize_(value).replace(/\s/g, '');
}

function toNumberOrNull_(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).trim().replace(',', '.');
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function scoreOrMinusInfinity_(value) {
  const n = toNumberOrNull_(value);
  return n === null ? -Infinity : n;
}

function jsonOutput(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function textOutput(text) {
  return ContentService.createTextOutput(text)
    .setMimeType(ContentService.MimeType.TEXT);
}