// בונה את Index.html מהתבנית Index.src.html (הערכה בלי תמונות מוטמעות). הרצה: node build.js
const fs = require('fs'), path = require('path');
let html = fs.readFileSync(path.join(__dirname, 'Index.src.html'), 'utf8');
const left = (html.match(/__IMG_\w+__/g) || []);
if (left.length) console.log('אזהרה: נשארו מציני מקום של תמונות:', left.join(', '));
fs.writeFileSync(path.join(__dirname, 'Index.html'), html);
console.log('Index.html נבנה:', Math.round(html.length / 1024), 'KB');

// דף המשוב: אותו עיצוב ואותם ציורים כמו במבדק. עורכים את Result.src.html ואת Index.src.html
const cut = (from, to) => html.slice(html.indexOf(from), html.indexOf(to));
const res = fs.readFileSync(path.join(__dirname, 'Result.src.html'), 'utf8')
  .replace('/*__STYLE__*/', () => cut('<style>', '</style>') + '</style>')
  .replace('/*__DRAW__*/', () => cut('/* ---------- ציורים', '/* ---------- בניית המבדק'));
fs.writeFileSync(path.join(__dirname, 'Result.html'), res);
console.log('Result.html נבנה:', Math.round(res.length / 1024), 'KB');
