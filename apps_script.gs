/**
 * ABC LAB Website Automation - Google Apps Script (Full Auto-Sync Edition)
 * Install: Open ABC_LAB_Website_DB Google Sheet -> Extensions -> Apps Script -> Paste & Save.
 *
 * Features:
 * 1. Auto-sync new publications from OpenAlex (Tae Hwa Hong: A5000722816 / ORCID 0000-0002-3291-4013)
 * 2. Auto-sync press/media articles from Google News RSS ("홍태화" "경희대", etc.)
 * 3. Daily auto-update trigger (03:00 KST) + email digest
 * 4. Auto-sort publications & media by date descending
 */

var OPENALEX_AUTHOR_ID = 'A5000722816';
var AUTHOR_ORCID = '0000-0002-3291-4013';
var NOTIFY_EMAIL = 'opqr9681@khu.ac.kr';

var REQUIRED_DOMAIN_TERMS = [
  '경희', '이정태', '유정목', '김두호', '융합바이오', '식물환경신소재',
  '지속가능에너지', '배터리', '이차전지', '리튬', '나트륨', '전고체',
  '칼코젠', '양극', '음극', '전극', '전해질', '대통령과학장학금',
  '연구장려금', '박사과정', 'kyung hee', 'battery', 'chalcogen',
  'lithium', 'electrode', 'electrolyte', 'solid-state'
];

var EXCLUDED_TERMS = [
  '헤럴드경제', '한국수력원자력', '한수원', '홍태화 기자', '홍태화 차장',
  'wiley online library', 'sciencedirect', 'acs publications', 'rsc publishing',
  'springerlink', 'iopscience', 'ssrn'
];

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('ABC LAB 자동화')
    .addItem('최신 논문 + 기사 지금 바로 자동 동기화', 'runAllAutoSyncInteractive')
    .addItem('최신 논문만 자동 수집 (OpenAlex)', 'syncPublicationsInteractive')
    .addItem('최신 기사만 자동 수집 (Google News)', 'syncMediaInteractive')
    .addSeparator()
    .addItem('매일 자동 업데이트 켜기 (새벽 3시)', 'setupDailyTrigger')
    .addItem('자동 업데이트 끄기', 'removeAllTriggers')
    .addToUi();
}

function normText(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9가-힣]/g, '');
}
function normDoi(d) {
  return String(d || '').toLowerCase().trim().replace(/^https?:\/\/doi\.org\//, '');
}
function formatAuthor(full) {
  var parts = String(full || '').trim().split(/\s+/);
  if (parts.length >= 2) {
    var init = parts.slice(0, -1).map(function(p) { return p ? p[0].toUpperCase() : ''; }).join('');
    return init + ' ' + parts[parts.length - 1];
  }
  return full;
}

function autoSyncPublications() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Publications');
  if (!sheet) return { added: 0, titles: [] };

  var lastRow = sheet.getLastRow();
  var existing = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, 10).getValues() : [];
  var seenTitles = {}, seenDois = {};
  for (var i = 0; i < existing.length; i++) {
    var nt = normText(existing[i][2]);
    var nd = normDoi(existing[i][6]);
    if (nt) seenTitles[nt] = true;
    if (nd) seenDois[nd] = true;
  }

  var queries = [
    'https://api.openalex.org/works?filter=authorships.author.id:' + OPENALEX_AUTHOR_ID + '&per-page=50&sort=publication_date:desc&mailto=' + encodeURIComponent(NOTIFY_EMAIL),
    'https://api.openalex.org/works?filter=authorships.author.orcid:' + AUTHOR_ORCID + '&per-page=50&sort=publication_date:desc&mailto=' + encodeURIComponent(NOTIFY_EMAIL)
  ];

  var addedTitles = [];
  for (var q = 0; q < queries.length; q++) {
    var res = UrlFetchApp.fetch(queries[q], { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) continue;
    var results = JSON.parse(res.getContentText()).results || [];
    for (var r = 0; r < results.length; r++) {
      var w = results[r];
      var title = String(w.title || '').replace(/\s+/g, ' ').trim();
      var year = w.publication_year ? String(w.publication_year) : '';
      if (!title || !year || /^(corrigendum|erratum)\b/i.test(title)) continue;
      var nt2 = normText(title);
      var nd2 = normDoi(w.doi || '');
      if ((nd2 && seenDois[nd2]) || seenTitles[nt2]) continue;

      var authors = (w.authorships || []).map(function(a) {
        var dn = (a.author && a.author.display_name) ? a.author.display_name : '';
        if (!dn) return '';
        var s = formatAuthor(dn);
        if (a.is_corresponding) s += '*';
        return s;
      }).filter(Boolean).join(', ');

      var journal = (w.primary_location && w.primary_location.source && w.primary_location.source.display_name) || 'Preprint';
      if (journal.toLowerCase() === 'ssrn electronic journal') journal = 'SSRN Preprint';
      var bib = w.biblio || {};
      var vp = [];
      if (bib.volume) vp.push(bib.issue ? (bib.volume + ' (' + bib.issue + ')') : String(bib.volume));
      if (bib.first_page) vp.push(bib.last_page && bib.last_page !== bib.first_page ? (bib.first_page + '–' + bib.last_page) : String(bib.first_page));
      var pubDate = w.publication_date || (year + '-01-01');

      sheet.insertRowAfter(1);
      sheet.getRange(2, 1, 1, 10).setValues([[year, pubDate, title, authors, journal, vp.join(', '), nd2, '', '', '']]);
      seenTitles[nt2] = true;
      if (nd2) seenDois[nd2] = true;
      addedTitles.push(title);
    }
  }
  return { added: addedTitles.length, titles: addedTitles };
}

function autoSyncMedia() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Media');
  if (!sheet) return { added: 0, titles: [] };

  var lastRow = sheet.getLastRow();
  var existing = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, 10).getValues() : [];
  var seenTitles = [], seenUrls = {}, dedupEntries = [];
  for (var i = 0; i < existing.length; i++) {
    var nt = normText(existing[i][3]);
    if (nt) seenTitles.push(nt);
    var linksStr = String(existing[i][7] || '');
    linksStr.split(' || ').forEach(function(part) {
      var u = part.split('|')[1];
      if (u) seenUrls[u.trim()] = true;
    });
    var ym = String(existing[i][1] || '').slice(0, 7);
    var kws = String(existing[i][8] || '').split(',').map(function(s) { return s.trim().toLowerCase(); }).filter(Boolean);
    if (ym && kws.length) dedupEntries.push({ ym: ym, kws: kws });
  }

  var rssQueries = [
    ['"홍태화" "경희대"', 'ko', 'KR', 'KR:ko'],
    ['"홍태화" "이정태" 배터리', 'ko', 'KR', 'KR:ko'],
    ['"홍태화" "대통령과학장학금"', 'ko', 'KR', 'KR:ko'],
    ['"Tae Hwa Hong" "Kyung Hee"', 'en-US', 'US', 'US:en']
  ];

  var addedTitles = [];
  for (var q = 0; q < rssQueries.length; q++) {
    var qs = rssQueries[q];
    var url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(qs[0]) + '&hl=' + qs[1] + '&gl=' + qs[2] + '&ceid=' + encodeURIComponent(qs[3]);
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) continue;
    var doc = XmlService.parse(res.getContentText());
    var items = doc.getRootElement().getChild('channel').getChildren('item');
    for (var k = 0; k < items.length; k++) {
      var rawTitle = (items[k].getChildText('title') || '').trim();
      var link = (items[k].getChildText('link') || '').trim();
      var desc = (items[k].getChildText('description') || '').trim();
      var pubRaw = (items[k].getChildText('pubDate') || '').trim();
      var outlet = (items[k].getChildText('source') || '').trim();
      if (!rawTitle || !link) continue;

      var title = rawTitle;
      if (outlet && title.endsWith(' - ' + outlet)) title = title.slice(0, -(outlet.length + 3)).trim();
      var comb = (rawTitle + ' ' + desc).toLowerCase();
      if (EXCLUDED_TERMS.some(function(b) { return comb.indexOf(b) !== -1; })) continue;
      if (!REQUIRED_DOMAIN_TERMS.some(function(t) { return comb.indexOf(t) !== -1; })) continue;

      var dt = pubRaw ? new Date(pubRaw) : new Date();
      if (isNaN(dt.getTime())) dt = new Date();
      var y = String(dt.getFullYear());
      var m = ('0' + (dt.getMonth() + 1)).slice(-2);
      var d = ('0' + dt.getDate()).slice(-2);
      var iso = y + '-' + m + '-' + d;
      var disp = y + '. ' + m;

      var nt = normText(title);
      var dup = seenUrls[link] || seenTitles.some(function(ex) { return ex === nt || ex.indexOf(nt) !== -1 || nt.indexOf(ex) !== -1; });
      if (!dup) {
        var tlc = title.toLowerCase();
        for (var de = 0; de < dedupEntries.length; de++) {
          if (dedupEntries[de].ym === (y + '-' + m) && dedupEntries[de].kws.some(function(kw) { return tlc.indexOf(kw) !== -1; })) {
            dup = true; break;
          }
        }
      }
      if (dup) continue;

      sheet.insertRowAfter(1);
      sheet.getRange(2, 1, 1, 10).setValues([[y, iso, disp, title, outlet || 'Google News', '', '', (outlet || 'Article') + '|' + link, '', '']]);
      seenTitles.push(nt);
      seenUrls[link] = true;
      addedTitles.push(title);
    }
  }
  return { added: addedTitles.length, titles: addedTitles };
}

function runAllAutoSync() {
  var p = autoSyncPublications();
  var m = autoSyncMedia();
  if ((p.added > 0 || m.added > 0) && NOTIFY_EMAIL) {
    MailApp.sendEmail(
      NOTIFY_EMAIL,
      '[ABC LAB] 자동 업데이트 완료 (논문 +' + p.added + ', 기사 +' + m.added + ')',
      '새 논문 (' + p.added + '):\n' + p.titles.join('\n') + '\n\n새 기사 (' + m.added + '):\n' + m.titles.join('\n')
    );
  }
  return { pub: p, media: m };
}

function runAllAutoSyncInteractive() {
  var r = runAllAutoSync();
  SpreadsheetApp.getUi().alert('동기화 완료!\n새 논문: ' + r.pub.added + '건\n새 기사: ' + r.media.added + '건');
}
function syncPublicationsInteractive() {
  var r = autoSyncPublications();
  SpreadsheetApp.getUi().alert('논문 동기화 완료! 새 논문: ' + r.added + '건');
}
function syncMediaInteractive() {
  var r = autoSyncMedia();
  SpreadsheetApp.getUi().alert('기사 동기화 완료! 새 기사: ' + r.added + '건');
}

function setupDailyTrigger() {
  removeAllTriggers();
  ScriptApp.newTrigger('runAllAutoSync').timeBased().everyDays(1).atHour(3).create();
  SpreadsheetApp.getUi().alert('매일 새벽 3시 자동 업데이트가 설정되었습니다.');
}
function removeAllTriggers() {
  ScriptApp.getProjectTriggers().forEach(function(t) { ScriptApp.deleteTrigger(t); });
}
