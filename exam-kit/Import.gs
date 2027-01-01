/**
 * הדבקת שאלון שכתבה בינה מלאכותית: מקבל CSV, טקסט מופרד בטאבים או בלוק קוד,
 * מתקן שמות נפוצים של סוגים ועמודות, ושומר גיבוי כדי שאפשר יהיה לבטל.
 */

var BACKUP_SHEET = 'גיבוי שאלון';

var HEAD_ALIASES = {
  'נוסח': ['נוסח', 'גרסה', 'גירסה', 'version'], 'סוג': ['סוג', 'סוג שורה', 'סוג רכיב', 'type'], 'מספר': ['מספר', "מס'", 'מספר שאלה'],
  'טקסט': ['טקסט', 'ניסוח', 'תוכן', 'כותרת', 'שאלה'], 'פרטים': ['פרטים', 'פרטי שאלה', 'אפשרויות'], 'ניקוד': ['ניקוד', 'נקודות'],
  'תבחינים': ['תבחינים', 'מחוון', 'קריטריונים'], 'תשובה לדוגמה': ['תשובה לדוגמה', 'תשובה לדוגמא', 'תשובת מודל'], 'הסבר': ['הסבר', 'הסבר למשוב'],
  'יכולת': ['יכולת', 'מיומנות'], 'תמונה': ['תמונה']
};

/** מפרק טקסט לשורות ותאים, כולל תאים במרכאות עם ירידות שורה. */
function splitTable_(text, delim) {
  var rows = [], row = [], cell = '', q = false;
  for (var i = 0; i < text.length; i++) {
    var c = text.charAt(i);
    if (q) {
      if (c === '"') { if (text.charAt(i + 1) === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell.trim() === '') { q = true; cell = ''; }
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  row.push(cell); rows.push(row);
  return rows.filter(function (r) { return r.join('').trim() !== ''; });
}

function normalizeRow_(o) {
  var ver = s_(o['נוסח']).replace(/^נוסח\s*/, '').replace(/['׳]/g, '');
  var vmap = { 'א': 'A', 'ב': 'B', 'ג': 'C', 'מועד ב': 'C' };
  if (vmap[ver]) ver = vmap[ver];
  o['נוסח'] = ver || 'A';
  var kind = s_(o['סוג']), det = s_(o['פרטים']);
  var pre = '';
  if (/פתוח/.test(kind)) pre = 'פתוחה';
  else if (/סגור|בחירה|אמריק|רב.?ברירה/.test(kind)) pre = 'בחירה';
  else if (/השלמ|קלוז/.test(kind)) pre = 'השלמה';
  else if (/מטריצ|התאמה/.test(kind)) pre = 'מטריצה';
  if (pre || /^שאלה/.test(kind)) kind = 'שאלה';
  else if (/^(פסקה|קטע|טקסט|מידע)/.test(kind)) kind = 'פסקה';
  else if (/^(איור|תרשים|תמונה|svg)/i.test(kind)) kind = 'איור';
  else if (/^טבל/.test(kind)) kind = 'טבלה';
  else if (/^(גרף|תרשים קווי)/.test(kind)) kind = 'גרף';
  else if (/^יחידה/.test(kind)) kind = 'יחידה';
  if (kind === 'שאלה') {
    det = det.replace(/^(שאלה\s+)?פתוחה?\s*:/, 'פתוחה:').replace(/^(שאלה\s+)?(סגורה|אמריקאית|רב.?ברירה|בחירה מרובה)\s*:/, 'בחירה:')
      .replace(/^קלוז\s*:/, 'השלמה:').replace(/^התאמה\s*:/, 'מטריצה:');
    var hasType = /^(בחירה|פתוחה|טבלת מספרים|טבלת שם ותפקיד|תשובה קצרה|השלמה|מטריצה)\s*:/.test(det);
    if (!hasType) {
      if (pre === 'פתוחה' || (!pre && !det && s_(o['תבחינים']))) det = 'פתוחה: ' + (det || 'שורות=4');
      else if (pre) det = pre + ': ' + det;
      else if (det.indexOf('*') >= 0 && det.indexOf('|') >= 0) det = 'בחירה: ' + det;
    }
    o['פרטים'] = det;
  }
  o['סוג'] = kind;
  return o;
}

/** מחזיר {rows, error}. rows: לפי סדר CONTENT_HEAD. */
function parsePasted_(text) {
  var t = String(text || '').replace(/﻿/g, '');
  var fences = t.match(/```[^\n]*\n[\s\S]*?```/g);
  if (fences) t = fences.map(function (f) { return f.replace(/^```[^\n]*\n/, '').replace(/```$/, ''); }).join('\n');
  t = t.trim();
  if (!t) return { rows: [], error: 'לא הודבק טקסט.' };
  if (/^\|.*\|\s*$/m.test(t.split('\n')[0])) return { rows: [], error: 'זו טבלה מעוצבת ולא קובץ נתונים. אפשר לבקש מהבינה: "להחזיר את אותן שורות כ-CSV בתוך בלוק קוד".' };
  var delim = t.indexOf('\t') >= 0 ? '\t' : ',';
  var grid = splitTable_(t, delim);
  var find = function (h) {
    h = s_(h);
    for (var name in HEAD_ALIASES) if (HEAD_ALIASES[name].indexOf(h) >= 0) return name;
    return '';
  };
  var map = grid[0].map(find), hasHead = map.indexOf('סוג') >= 0 && map.filter(String).length >= 4;
  var body = hasHead ? grid.slice(1) : grid;
  if (!hasHead) map = CONTENT_HEAD;
  var out = [], short = 0;
  body.forEach(function (r) {
    if (r.length < 3) { short++; return; }
    var o = {};
    map.forEach(function (name, i) { if (name && r[i] !== undefined) o[name] = String(r[i]).trim(); });
    if (!s_(o['סוג'])) return;
    normalizeRow_(o);
    out.push(CONTENT_HEAD.map(function (h) { var v = o[h] == null ? '' : String(o[h]); return /^[=+]/.test(v) ? "'" + v : v; }));
  });
  if (!out.length) return { rows: [], error: 'לא זוהו שורות. כדאי לוודא שהודבק כל הבלוק, עם שורת הכותרות.' };
  return { rows: out, error: short ? short + ' שורות קצרות מדי דולגו.' : '' };
}

function contentValues_() {
  var sh = ss_().getSheetByName(CONTENT_SHEET);
  return sh.getDataRange().getValues().map(function (r) { var x = r.slice(0, CONTENT_HEAD.length); while (x.length < CONTENT_HEAD.length) x.push(''); return x; });
}
function writeContent_(sheetName, values) {
  var ss = ss_(), sh = ss.getSheetByName(sheetName);
  if (!sh) sh = ss.insertSheet(sheetName);
  sh.clearContents();
  sh.getRange(1, 1, values.length, CONTENT_HEAD.length).setValues(values);
}

/** mode: 'all' מחליף את כל השאלון, 'versions' מחליף רק את הנוסחים שהודבקו, 'append' מוסיף בסוף. */
function importContent(text, mode) {
  SpreadsheetApp.getUi(); // רק מתוך הגיליון
  var p = parsePasted_(text);
  if (!p.rows.length) return { ok: false, error: p.error };
  var cur = contentValues_(), head = cur[0], old = cur.slice(1).filter(function (r) { return r.join('') !== ''; });
  writeContent_(BACKUP_SHEET, cur);
  ss_().getSheetByName(BACKUP_SHEET).hideSheet();
  var vers = {};
  p.rows.forEach(function (r) { vers[r[0].toLowerCase()] = 1; });
  var keep = mode === 'all' ? [] : mode === 'append' ? old : old.filter(function (r) { return !vers[String(r[0]).trim().toLowerCase()]; });
  writeContent_(CONTENT_SHEET, [head].concat(keep, p.rows));
  BUILD_MEMO_ = {};
  var vals = contentValues_(), notes = [];
  Object.keys(vers).forEach(function (v) {
    var r = parseContent_(vals, v);
    r.issues.forEach(function (x) { notes.push(v.toUpperCase() + ': ' + x); });
    if (!versions_().some(function (d) { return d.id.toLowerCase() === v; })) notes.push('הנוסח ' + v.toUpperCase() + ' אינו מוגדר בלשונית "הגדרות".');
  });
  return { ok: true, count: p.rows.length, warning: p.error, issues: notes.slice(0, 30), more: Math.max(0, notes.length - 30) };
}

function undoImport() {
  SpreadsheetApp.getUi();
  var sh = ss_().getSheetByName(BACKUP_SHEET);
  if (!sh) return { ok: false, error: 'אין הדבקה לבטל.' };
  var vals = sh.getDataRange().getValues(), now = contentValues_();
  writeContent_(CONTENT_SHEET, vals);
  writeContent_(BACKUP_SHEET, now); // לחיצה נוספת מחזירה את ההדבקה
  BUILD_MEMO_ = {};
  return { ok: true };
}

function openImportDialog() {
  var html = HtmlService.createHtmlOutputFromFile('ImportDialog').setWidth(620).setHeight(600);
  SpreadsheetApp.getUi().showModalDialog(html, 'הדבקת שאלון');
}
