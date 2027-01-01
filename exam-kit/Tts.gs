/**
 * הקראה: קטעי שמע לקטעי הקריאה ולשאלות. נוצרים פעם אחת בעזרת Gemini (תפריט מבדק > יצירת הקראה),
 * נשמרים בתיקייה בדרייב ונרשמים בלשונית "הקראה". התלמידים מקבלים כל קטע רק כשלוחצים על הרמקול.
 */

var TTS_SHEET = 'הקראה';
var TTS_INDEX_MEMO_ = null;

function ttsVoice_() { return getSetting_('קול הקראה') || 'Kore'; }
function ttsModel_() { return getSetting_('דגם הקראה') || 'gemini-3.8-flash-tts'; }

function hash_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(s), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function ttsPlain_(s) {
  return String(s || '').replace(/<br\s*\/?>/gi, '. ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}
/** סדר קבוע לאפשרויות (לא הסדר שבגיליון), כדי שההקראה תתאים למה שרואים על המסך. */
function spokenOrder_(stem, opts) {
  return opts.slice().sort(function (a, b) { var x = hash_(stem + a.t), y = hash_(stem + b.t); return x < y ? -1 : x > y ? 1 : 0; });
}
function speechForParagraph_(it) { return ttsPlain_(it.html); }
function speechForQuestion_(q) {
  var t = 'שאלה ' + q.n + '. ' + ttsPlain_(q.stem);
  q.blocks.forEach(function (b) {
    if (b.k === 'mc') spokenOrder_(q.stem, b.opts).forEach(function (o, i) { t += '. תשובה ' + (i + 1) + ': ' + ttsPlain_(o.t); });
    else if (b.k === 'cloze') t += '. ' + b.parts.map(function (p) { return p.s !== undefined ? ttsPlain_(p.s) : ' (מקום להשלמה) '; }).join(' ');
    else if (b.k === 'matrix') t += '. הפריטים: ' + b.rows.map(function (r) { return ttsPlain_(r.t); }).join('. ');
  });
  return t;
}
function ttsKey_(text) { return hash_(ttsVoice_() + '|' + text); }

/** {מזהה: מזהה קובץ בדרייב} */
function ttsIndex_() {
  if (TTS_INDEX_MEMO_) return TTS_INDEX_MEMO_;
  var out = {}, sh = ss_().getSheetByName(TTS_SHEET);
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) { out[r[0]] = r[1]; });
  return (TTS_INDEX_MEMO_ = out);
}

/** מוסיף למבדק (עותק) את מזהי ההקראה, ומקבע את סדר האפשרויות בשאלות שיש להן הקראה. */
function attachAudio_(exam) {
  var idx = ttsIndex_();
  if (!Object.keys(idx).length) return exam;
  var copy = JSON.parse(JSON.stringify(exam));
  copy.units.forEach(function (u) {
    u.items.forEach(function (it) {
      if (it.t === 'p') { var k = ttsKey_(speechForParagraph_(it)); if (idx[k]) it.tts = k; }
      if (it.t === 'q') {
        var kq = ttsKey_(speechForQuestion_(it));
        if (!idx[kq]) return;
        it.tts = kq;
        it.blocks.forEach(function (b) { if (b.k === 'mc') { b.opts = spokenOrder_(it.stem, b.opts); b.fixed = true; } });
      }
    });
  });
  return copy;
}

/** נקרא מדף התלמידים. מחזיר רק קבצים שרשומים בלשונית ההקראה. */
function getAudio(id) {
  var fileId = ttsIndex_()[String(id)];
  if (!fileId) return '';
  var blob = DriveApp.getFileById(fileId).getBlob();
  return 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
}

/** כל הטקסטים של כל הנוסחים, בלי כפילויות. */
function ttsTexts_() {
  var seen = {}, out = [];
  function add(text) { if (!text) return; var k = ttsKey_(text); if (!seen[k]) { seen[k] = 1; out.push({ id: k, text: text }); } }
  versions_().forEach(function (v) {
    built_(v.id).exam.units.forEach(function (u) {
      u.items.forEach(function (it) {
        if (it.t === 'p') add(speechForParagraph_(it));
        if (it.t === 'q') add(speechForQuestion_(it));
      });
    });
  });
  return out;
}

/** PCM של 24 קילו-הרץ לקובץ WAV של 12 קילו-הרץ (חצי מהמשקל, איכות מספיקה לדיבור). */
function pcmToWav_(bytes) {
  var data = [];
  for (var i = 0; i + 3 < bytes.length; i += 4) {
    var a = (bytes[i] & 255) | (bytes[i + 1] << 8), b = (bytes[i + 2] & 255) | (bytes[i + 3] << 8);
    var m = (a + b) >> 1;
    data.push((m << 24) >> 24, (m << 16) >> 24);
  }
  var rate = 12000, head = [];
  function str(s) { for (var j = 0; j < s.length; j++) head.push(s.charCodeAt(j)); }
  function num(v, n) { for (var j = 0; j < n; j++) head.push(((v >> (8 * j)) << 24) >> 24); }
  str('RIFF'); num(36 + data.length, 4); str('WAVEfmt '); num(16, 4); num(1, 2); num(1, 2); num(rate, 4); num(rate * 2, 4); num(2, 2); num(16, 2); str('data'); num(data.length, 4);
  return head.concat(data);
}

function ttsFetch_(model, text) {
  return UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
    method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': geminiKey_() }, muteHttpExceptions: true,
    payload: JSON.stringify({
      contents: [{ parts: [{ text: 'הקריאו בעברית, בקצב נינוח וברור: ' + text }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: ttsVoice_() } } } }
    })
  });
}
function ttsModels_() {
  var r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': geminiKey_() }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return [];
  return (JSON.parse(r.getContentText()).models || []).map(function (m) { return String(m.name).replace(/^models\//, ''); })
    .filter(function (n) { return /tts/i.test(n); }).sort().reverse();
}

/** יוצר קטעים חסרים עד שנגמר הזמן או שהמכסה נגמרה. אפשר להריץ שוב: ממשיך מאותה נקודה. */
function generateSpeech_(budgetMs) {
  var ss = ss_(), sh = ss.getSheetByName(TTS_SHEET);
  if (!sh) { sh = ss.insertSheet(TTS_SHEET); sh.appendRow(['מזהה', 'קובץ בדרייב', 'טקסט']); sheetInit_(sh); }
  TTS_INDEX_MEMO_ = null;
  var idx = ttsIndex_(), todo = ttsTexts_().filter(function (x) { return !idx[x.id]; });
  var start = Date.now(), made = 0, error = '', model = ttsModel_(), triedList = false, waited = false;
  for (var i = 0; i < todo.length && Date.now() - start < budgetMs; i++) {
    var resp = ttsFetch_(model, todo[i].text), code = resp.getResponseCode();
    if ((code === 404 || code === 400) && !triedList) {
      triedList = true;
      var found = ttsModels_().filter(function (m) { return m !== model; })[0];
      if (found) { model = found; i--; continue; }
    }
    if (code === 429 && !waited) { waited = true; Utilities.sleep(25000); i--; continue; }
    if (code !== 200) { error = code === 429 ? 'quota' : 'Gemini החזיר שגיאה ' + code + ' (' + model + ')'; break; }
    waited = false;
    var part = ((((JSON.parse(resp.getContentText()).candidates || [])[0] || {}).content || {}).parts || [])[0];
    var inl = part && part.inlineData;
    if (!inl) { error = 'הדגם ' + model + ' לא החזיר שמע'; break; }
    var bytes = Utilities.base64Decode(inl.data), mime = String(inl.mimeType || ''), blob;
    if (/L16|pcm/i.test(mime)) blob = Utilities.newBlob(pcmToWav_(bytes), 'audio/wav', todo[i].id + '.wav');
    else blob = Utilities.newBlob(bytes, mime || 'audio/wav', todo[i].id);
    var file = imageFolder_().createFile(blob);
    sh.appendRow([todo[i].id, file.getId(), todo[i].text.slice(0, 300)]);
    made++;
  }
  TTS_INDEX_MEMO_ = null;
  return { made: made, left: todo.length - made, error: error };
}

function ttsRunMenu() {
  var ui = SpreadsheetApp.getUi();
  if (!geminiKey_()) { ui.alert('חסר מפתח', 'יש להדביק מפתח API בתא הצהוב בלשונית "הגדרות".', ui.ButtonSet.OK); return; }
  try {
    var r = generateSpeech_(270000);
    var msg = 'נוצרו ' + r.made + ' קטעי הקראה.';
    if (!r.left) msg += ' כל הקטעים מוכנים, וכפתורי הרמקול מופיעים במבדק.';
    else if (r.error === 'quota') msg += ' נשארו ' + r.left + '. מכסת ההקראה של המפתח נגמרה כרגע: אפשר להריץ שוב מאוחר יותר או מחר, והיצירה תמשיך מאותה נקודה.';
    else if (r.error) msg += ' נשארו ' + r.left + '. ' + r.error;
    else msg += ' נשארו ' + r.left + ': להריץ שוב.';
    ui.alert('הקראה', msg, ui.ButtonSet.OK);
  } catch (e) { ui.alert('שגיאה', String(e.message || e), ui.ButtonSet.OK); }
}
