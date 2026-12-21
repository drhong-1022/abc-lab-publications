import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const XLSX = require('C:\\Users\\홍태화\\setl-website-automation\\node_modules\\xlsx');

const ROOT = 'C:\\Users\\홍태화\\abc-lab-publications';
const DATA_DIR = path.join(ROOT, 'data');
const OUT_FILE = path.join(ROOT, 'ABC_LAB_Website_DB.xlsx');

const site = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'site.json'), 'utf8'));
const membersData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'members.json'), 'utf8'));
const pubs = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'publications.json'), 'utf8'));
const media = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'media.json'), 'utf8'));
const metrics = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'journal_metrics.json'), 'utf8'));

const selectedDois = new Set((site.selectedPublicationDois || []).map(d => d.toLowerCase().trim()));

const pubRows = pubs.map(p => ({
  Year: String(p.year || ''),
  Date: p.date || '',
  Title: p.title || '',
  Authors: p.authors || '',
  Journal: p.journal || '',
  VolumePages: p.volume_pages || '',
  DOI: p.doi || '',
  ImageURL: p.image || '',
  Selected: (p.selected || selectedDois.has(String(p.doi || '').toLowerCase().trim())) ? 'TRUE' : '',
  Hidden: p.hidden ? 'TRUE' : ''
}));

const mediaRows = media.map(m => ({
  Year: String(m.year || ''),
  Date: m.date || '',
  DisplayDate: m.display_date || '',
  Title: m.title || '',
  Outlet: m.outlet || '',
  Tag: m.tag || '',
  ImageURL: m.image || '',
  Links: (m.links || []).map(l => `${l.label || 'Article'}|${l.url}`).join(' || '),
  DedupKeywords: (m.dedup_keywords || []).join(', '),
  Hidden: m.hidden ? 'TRUE' : ''
}));

const researchRows = (site.researchTracks || []).map(tr => ({
  TrackID: tr.id || '',
  Num: tr.num || '',
  Tag: tr.tag || '',
  HomeTitle: tr.homeTitle || '',
  HomeDesc: tr.homeDesc || '',
  Title: tr.title || '',
  Detail: tr.detail || '',
  Keywords: (tr.keywords || []).join(', ')
}));

const pi = membersData.pi || {};
const memberRows = [
  {
    Category: 'PI',
    Name: pi.name || '',
    Role: pi.role || 'Principal Investigator',
    Title: pi.title || '',
    Affiliation: pi.affiliation || '',
    ResearchFocus: pi.researchFocus || '',
    Email: pi.email || '',
    ScholarURL: pi.scholarUrl || '',
    ORCID: pi.orcidUrl || '',
    PhotoURL: pi.photo || '',
    Education: (pi.education || []).join(' || '),
    Experience: (pi.experience || []).join(' || '),
    Awards: (pi.awards || []).join(' || '),
    Conferences: (pi.conferences || []).join(' || ')
  },
  ...(membersData.members || []).map(m => ({
    Category: m.category || 'Ph.D. Course',
    Name: m.name || '',
    Role: m.role || '',
    Title: m.degree || '',
    Affiliation: m.affiliation || 'Kyung Hee University',
    ResearchFocus: m.researchInterest || '',
    Email: m.email || '',
    ScholarURL: m.scholarUrl || '',
    ORCID: m.orcidUrl || '',
    PhotoURL: m.photo || '',
    Education: (m.education || []).join(' || '),
    Experience: (m.experience || []).join(' || '),
    Awards: (m.awards || []).join(' || '),
    Conferences: (m.conferences || []).join(' || ')
  }))
];

const metricRows = Object.entries(metrics).map(([journal, v]) => ({
  Journal: journal,
  IF: v.if || '',
  JCR: v.jcr || ''
}));

const c = site.contact || {};
const siteRows = [
  { Key: 'LabShort', Value: site.labShort || 'ABC LAB' },
  { Key: 'LabFull', Value: site.labFull || 'Advanced Battery Chemistry Laboratory' },
  { Key: 'Institution', Value: site.institution || 'Kyung Hee University' },
  { Key: 'Kicker', Value: site.kicker || '' },
  { Key: 'Headline', Value: site.headline || '' },
  { Key: 'WelcomeText', Value: site.welcomeText || '' },
  { Key: 'NewsTitle', Value: site.newsTitle || 'News & Openings' },
  { Key: 'NewsItems', Value: (site.newsItems || []).join(' || ') },
  { Key: 'RecruitingNote', Value: membersData.recruitingNote || '' },
  { Key: 'ScholarURL', Value: site.scholarUrl || '' },
  { Key: 'ORCID', Value: site.orcidUrl || '' },
  { Key: 'ContactHeading', Value: c.heading || 'Contact & Join Us' },
  { Key: 'RecruitingText', Value: c.recruitingText || '' },
  { Key: 'ContactEmail', Value: c.email || 'opqr9681@khu.ac.kr' },
  { Key: 'ContactAffiliation', Value: c.affiliation || '' },
  { Key: 'ContactAddress', Value: c.address || '' },
  { Key: 'MapQuery', Value: c.mapQuery || '' }
];

const wb = XLSX.utils.book_new();
const addSheet = (name, rows) => {
  const ws = XLSX.utils.json_to_sheet(rows);
  if (rows.length > 0) {
    ws['!cols'] = Object.keys(rows[0]).map(k => ({
      wch: /Title|Authors|Detail|Value|Links|Education|Awards|Conferences/i.test(k) ? 46 : /URL|DOI|Keywords|Desc/i.test(k) ? 32 : 16
    }));
  }
  XLSX.utils.book_append_sheet(wb, ws, name);
};

addSheet('Publications', pubRows);
addSheet('Media', mediaRows);
addSheet('Research', researchRows);
addSheet('Members', memberRows);
addSheet('JournalMetrics', metricRows);
addSheet('SiteInfo', siteRows);

XLSX.writeFile(wb, OUT_FILE);
console.log('Generated:', OUT_FILE);
