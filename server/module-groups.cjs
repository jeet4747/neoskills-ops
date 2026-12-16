// Canonical module groups for the SME report.
//
// These are the FINAL names. Variants (spelling, spacing, short form, version,
// batch suffix) are mapped to the final name BEFORE any SME/number aggregation,
// so every person's numbers across variants are summed first and only then the
// SME (highest score) is chosen for the merged row.
//
// Keep this list as the single source of truth. Modules not listed here keep
// their own row (only case/whitespace normalisation is applied).

const MODULE_GROUPS = [
  { final: 'ITIL 5 Foundation', variants: [
    'ITIL', 'ITIL 5', 'ITIL5', 'ITIL V5', 'ITIL VERSION 5', 'itilv5', 'ITIL 5 Foundation',
    'ITIL5 Foundation', 'ITIL V5 Foundation', 'itilv5 foundation', 'ITIL 5 FND',
    'ITIL V5 FND', 'ITIL 5 FND 22 AUG 2026', 'ITIL 5 FND 5 Sep 2026',
  ] },
  { final: 'ITIL 5 Bridge', variants: [
    'ITIL V5 Bridge', 'ITILv5 Bridge', 'ITIL v5 bridge exam',
  ] },
  { final: 'ITIL 4 Foundation', variants: [
    'ITIL 4', 'ITIL V4', 'ITIL4 Foundation',
  ] },
  { final: 'ITIL 4 Specialist: ITAM', variants: [
    'ITIL 4 Specialist: IT Asset Management (ITAM)',
    'ITIL4 Specialist ITAM IT Asset Management', 'ITIL4 Specialist ITAM',
    'ITIL4 Specialist ITAM Asset Management', 'ITIL Specialist ITAM',
    'ITIL Specialist ITAM Asset Management', 'ITIL Specialist ITAM IT Asset Management',
    'ITIL® 4 Specialist: IT Asset Management',
  ] },
  { final: 'PMP', variants: ['PMP', 'PMP Aug 2026', 'PMP Morning Batch'] },
  { final: 'PMP Renewal', variants: ['PMP Renewal', 'PMP PDU Renewal'] },
  { final: 'PSM 1', variants: [
    'PSM 1', 'PSM1', 'Professional Scrum Master', 'Professional Scrum Master PSM',
  ] },
  { final: 'PSM AI Essentials', variants: [
    'PSM AIE', 'PSM AI', 'PSM in AIE', 'PSM Ai essential',
  ] },
  { final: 'PSPO 1', variants: ['PSPO 1', 'PSPO I'] },
  { final: 'PSPO AI Essentials', variants: ['PSPO AI', 'PSPO in AIE', 'PSPO-AIE'] },
  { final: 'AWS Cloud Practitioner', variants: [
    'AWS', 'AWS Cloud', 'Aws cloud practitioner', 'AWS Cloud Practioner',
    'AWS Certified Cloud Practitioner', 'AWS CP',
  ] },
  { final: 'AWS Cloud Practitioner + AI Practitioner', variants: [
    'AWS Cloud Practioner with AWS AI Practioner',
    'AWS Cloud Practitioner + AWS AI certification', 'AWS AI Cloud Practitioner',
  ] },
  { final: 'AWS Solutions Architect Associate', variants: [
    'AWS Certified Solution Architect Associate', 'aws sa',
    'AWS solution architect associate', 'AWS Solution Architecture Associate',
    'Aws solution architect associated', 'AWS SAA', 'AWS Associate',
    'AWS Solutions Architect', 'AWS solution architect associate Professional',
  ] },
  { final: 'AWS SysOps Administrator', variants: [
    'AWS Sys Ops Administrator', 'AWS sysops administration associate',
  ] },
  { final: 'AZ-900', variants: [
    'az 900', 'Az900', 'Az-900', 'Microsoft Azure 900',
    'Azure', 'Azure Cloud', 'MS Azure',
  ] },
  { final: 'AZ-104', variants: [
    'Azure 104', 'Az 104', 'AZ104', 'AZ-104', 'AZ-104 Azure Administrator',
    'AZ 104 Azure Administrator', 'Azure 104 Certification', 'Microsoft Azure 104',
    'Microsoft Azure AZ 104', 'Microsoft Azure Administrator Associate AZ 104',
  ] },
  { final: 'AZ-104 Renewal', variants: [
    'Az 104 renewal', 'Az104 Renewal', 'Azure 104 Renewal',
  ] },
  { final: 'AZ-305', variants: ['AZ 305', 'AZ305'] },
  { final: 'AZ-900 + 104 + 305 (combo)', variants: [
    'az 900,az 104,az305', 'Az104 & as 305', 'AZ 900, 104 .305',
  ] },
  { final: 'AI-103', variants: ['AI-103', 'AZ AI-103'] },
  { final: 'AI-900', variants: ['AI 900', 'AI900', 'Microsoft Azure AI Fundamental', 'Azure AI'] },
  { final: 'AI-901', variants: ['AI 901', 'AI901'] },
  { final: 'DP-300', variants: ['DP 300', 'Azure Database Administrator Associate DP 300'] },
  { final: 'MD-102', variants: ['MD 102', 'MD-102'] },
  { final: 'MS-102', variants: ['MS-102', 'ms 102 renewal'] },
  { final: 'SC-300', variants: ['SC - 300', 'SC 300', 'SC-300'] },
  { final: 'SC-200', variants: ['SC200', 'sc 200'] },
  { final: 'PL-300 / Power BI', variants: [
    'Power bi', 'Power BI Aug 2026', 'PL 300', 'Pl300',
  ] },
  { final: 'CompTIA Security+', variants: [
    'Comptia Sec+', 'Comptia security plus', 'CompTIA Security',
    'COMPTIA', 'Comptia +', 'Comptia Aug 2026',
  ] },
  { final: 'Claude Certified Architect – Foundations', variants: [
    'Claude Certified Architect Foundation', 'Claude Certified Architect Foundations',
    'Claude Certified Architect-Foundations', 'Claude Anthropic Foundation',
    'Anthropic Architect Foundation', 'Claude Anthropic Architect Foundation',
    'Claude Architect Associate', 'Claude certified architect',
    'CCA-F CLAUDE CERTIFIED ASSOCIATE-FOUNDATION', 'CCAR-F CLAUDE FOUNDATION',
    'Claude Certified Associate - Foundations', 'Claude Certified Associate Foundation',
    'Claude Certified Associate — Foundations (CCAO-F)',
    'Claude Certified Associate: Foundations',
    'Claude Certified Associate: Foundations (CCAO-F)',
  ] },
  { final: 'Claude Certified Developer – Foundations', variants: [
    'Claude certified developer foundation', 'Claude Certified Developer Foundations',
    'Claude Developer',
  ] },
  { final: 'ISTQB Foundation', variants: [
    'Istqb', 'Istqb FND', 'Istqb foundation', 'BCS ISTQB', 'bcs istqb foundation',
  ] },
  { final: 'PRINCE2 Foundation', variants: [
    'Prince 2', 'Prince 2 FND', 'Prince2 Foundation',
  ] },
  { final: 'ServiceNow Admin & Developer', variants: [
    'Service Now Admin & Developer', 'Service now Admin and Developer training',
  ] },
  { final: 'ServiceNow CSA', variants: [
    'Service now csa', 'CSA: Certified System Administrator', 'ServiceNow',
  ] },
  { final: 'DevOps Tools', variants: [
    'Devops', 'DevOps Tools', 'Devops Tool Training',
  ] },
  { final: 'AI for Project Managers', variants: [
    'AI for Project Manager Training and Exam', 'AI FOR PROJECT MANAGER',
    'AI in Project Management', 'AI FOR PM', 'AI For Project Managers',
  ] },
  { final: 'VMware', variants: ['VMWare', 'VMWare Exam'] },
];

// Loose key used only for matching; keeps case/spacing/dash/punctuation from
// splitting an otherwise identical variant. The canonical final name itself is
// also registered so it always maps to its own group.
function matchKey(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[\u00ae\u00a9]/g, '')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const VARIANT_TO_FINAL = new Map();
for (const group of MODULE_GROUPS) {
  for (const name of [group.final, ...group.variants]) {
    VARIANT_TO_FINAL.set(matchKey(name), group.final);
  }
}

function canonicalModule(value) {
  return VARIANT_TO_FINAL.get(matchKey(value)) || null;
}

module.exports = { MODULE_GROUPS, matchKey, canonicalModule };
