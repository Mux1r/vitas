// 執行：npx tsx src/services/hisService.check.ts
import assert from 'node:assert/strict';
import {
  mergeHisDetailIntoPatient,
  computeClinicalDataHash,
  splitDiagnosisProblems,
  splitPanel,
  extractBriefingDiagnosis,
  applyAiDiagnosisToPatient,
  normalizeLabName,
  normalizeLabCategory,
  normalizeHisAllergies,
  getAllergyName,
  formatRenalDosing,
  formatControlledLevel,
  buildViewerSwitchTargets,
  HisPatientDetail,
  HisPinError,
  HIS_CLUSTER_URL,
  fetchHisMeta,
  isHisPinKept,
  loadHisConfig,
  loadHisPin,
  needsHisPin,
  verifyHisPin,
} from './hisService';
import { Patient } from '../types';

const basePatient: Patient = {
  id: 'p1',
  name: '王小明',
  bedNumber: '1701-1',
  age: 50,
  gender: 'Male',
  chartNumber: '123456',
  admissionDate: '2026-12-09',
  diagnosis: '舊診斷',
  status: 'Stable',
  briefing: '# 交班\n保留手動交班',
  dailyChecks: [{ id: 'c1', date: '2026-12-10', notes: [{ text: '抽血', completed: false }] }],
  medications: [
    { id: 'manual-1', name: 'Augmentin', dose: '1.2g', frequency: 'Q8H', startDate: '2026-12-09' },
    { id: 'his-med-old', name: 'OldDrug', dose: '1tab', frequency: 'QD', startDate: '2026-12-09' },
  ],
  labTests: [
    { id: 'l1', name: 'WBC', orderedDate: '2026-12-10', value: '12.5', unit: '10^3/uL', status: 'resulted', category: 'CBC/DC' },
  ],
  examinations: [
    { id: 'e1', name: 'CXR', orderedDate: '2026-12-09', status: 'resulted', finding: '手動備註', category: 'X光' },
  ],
};

const detail: HisPatientDetail = {
  chartNumber: '123456',
  diagnosis: 'Acute tonsillitis；Peritonsillar abscess',
  problems: ['Acute tonsillitis', 'Peritonsillar abscess'],
  opDate: '2026-12-11',
  opProcedure: 'Bilateral tonsillectomy',
  medications: [
    { id: 'his-med-100-ICOC', name: 'Cleocin', dose: '300 mg', frequency: 'Q8H', route: 'IV', startDate: '2026-12-10' },
  ],
  labTests: [
    { id: 'his-cbc-2026-12-10-WBC', name: 'WBC', orderedDate: '2026-12-10', value: '12.5', unit: '10^3/uL', status: 'resulted', category: 'CBC/DC' },
    { id: 'his-cbc-2026-12-10-Hb', name: 'Hb', orderedDate: '2026-12-10', value: '13.2', unit: 'g/dL', status: 'resulted', category: 'CBC/DC' },
  ],
  examinations: [
    { id: 'his-exm-1', name: 'CXR', orderedDate: '2026-12-09', status: 'resulted' },
    { id: 'his-exm-2', name: 'Neck CT', orderedDate: '2026-12-10', status: 'resulted', finding: 'Left peritonsillar abscess' },
  ],
};

const merged = mergeHisDetailIntoPatient(basePatient, detail);

assert.equal(merged.diagnosis, 'Acute tonsillitis；Peritonsillar abscess');
const split = splitDiagnosisProblems(merged.diagnosis, merged.problems);
assert.equal(split.primary, 'Acute tonsillitis');
assert.deepEqual(split.all, ['Acute tonsillitis', 'Peritonsillar abscess']);
assert.equal(merged.opDate, '2026-12-11');
assert.equal(merged.opProcedure, 'Bilateral tonsillectomy');
assert.equal(merged.briefing, '# 交班\n保留手動交班');
assert.equal(merged.dailyChecks.length, 1);

// 手動用藥保留，舊 his-med-* 替換成新的
assert.equal(merged.medications.length, 2);
assert.ok(merged.medications.some(m => m.id === 'manual-1'));
assert.ok(merged.medications.some(m => m.id === 'his-med-100-ICOC'));
assert.ok(!merged.medications.some(m => m.id === 'his-med-old'));

// 檢驗去重 + 新增
assert.equal(merged.labTests.length, 2);
assert.ok(merged.labTests.some(l => l.name === 'Hb' && l.value === '13.2'));

// 檢查保留原本的手動 finding/category，並新增 Neck CT
assert.equal(merged.examinations.length, 2);
const cxr = merged.examinations.find(e => e.name === 'CXR');
assert.equal(cxr?.finding, '手動備註');
assert.equal(cxr?.category, 'X光');
assert.ok(merged.examinations.some(e => e.name === 'Neck CT' && e.finding === 'Left peritonsillar abscess'));

// 臨床資料指紋：相同資料一致（且不受陣列順序影響），新增檢驗則改變
const h1 = computeClinicalDataHash(merged);
const h2 = computeClinicalDataHash({ ...merged, labTests: [...merged.labTests].reverse() });
assert.equal(h1, h2);
const h3 = computeClinicalDataHash({
  ...merged,
  labTests: [...merged.labTests, { id: 'l-new', name: 'CRP', orderedDate: '2026-12-11', value: '5.2', status: 'resulted' }],
});
assert.notEqual(h1, h3);

// AI 精簡診斷擷取與合併（保留原 HIS 問題清單並避免 HIS 同步覆蓋）
const sampleGmrOutput = `## 交班
- 無特殊變化

===IMPORT-JSON===
\`\`\`json
{
  "diagnosis": "Lt peritonsillar abscess",
  "status": "Stable"
}
\`\`\`
`;
assert.equal(extractBriefingDiagnosis(sampleGmrOutput), 'Lt peritonsillar abscess');
assert.equal(extractBriefingDiagnosis('## 交班\n- 無 JSON'), '');

const combinedDx = applyAiDiagnosisToPatient(
  'Hypertension；Peritonsillar abscess；DM',
  undefined,
  'Lt peritonsillar abscess'
);
assert.equal(combinedDx, 'Lt peritonsillar abscess；Hypertension；Peritonsillar abscess；DM');
assert.equal(splitDiagnosisProblems(combinedDx).primary, 'Lt peritonsillar abscess');

const mergedWithAi = mergeHisDetailIntoPatient(basePatient, detail, { aiDiagnosis: 'Lt peritonsillar abscess' });
assert.equal(mergedWithAi.diagnosis, 'Lt peritonsillar abscess；Acute tonsillitis；Peritonsillar abscess');
assert.equal(splitDiagnosisProblems(mergedWithAi.diagnosis).primary, 'Lt peritonsillar abscess');

// 檢驗名稱簡化與跨代碼合併驗證
assert.equal(normalizeLabName('C.R.P (C-reactive protein)C反應性蛋白'), 'CRP');
assert.equal(normalizeLabName('C.R.P-Nephelometry'), 'CRP');
assert.equal(normalizeLabName('hs-CRP 高敏感C反應性蛋白'), 'hs-CRP');
assert.equal(normalizeLabName('APTT 部份凝血活脢時間'), 'APTT');
assert.equal(normalizeLabName('Prothromin time凝血脢原時間'), 'PT');
assert.equal(normalizeLabName('C.P.K. 肌酸磷化脢'), 'CPK');
assert.equal(normalizeLabName('Ammonia (血氨)'), 'Ammonia');
assert.equal(normalizeLabName('Troponin I'), 'Trop I');
assert.equal(normalizeLabName('Free T4 (EIA/LIA)'), 'free T4');
assert.equal(normalizeLabName('ALB(U)/CRE(U)'), 'ALB/CRE(u)');
assert.equal(normalizeLabName('SGOT (AST)'), 'AST');
assert.equal(normalizeLabName('SGPT (ALT)'), 'ALT');
assert.equal(normalizeLabName('Creatinine 肌酐酸'), 'Cr');
assert.equal(normalizeLabCategory('Na', '生化'), '電解質');
assert.equal(normalizeLabCategory('APTT', '血液凝血'), '凝血');
assert.equal(normalizeLabCategory('ALB/CRE(u)', '生化'), '尿液');
// 舊資料存的是「生化」「其他」，也要歸到現在的分類；名稱像、其實不同的項目不能認錯
for (const [raw, name, cat, from] of [
  ['BUN 尿素氮', 'BUN', 'RFT', '生化'], ['Creatinine', 'Cr', 'RFT', '生化'], ['SGOT (AST)', 'AST', 'LFT', '生化'], ['ALP', 'ALP', 'LFT', '生化'],
  ['Glucose AC', 'Glu', '生化', '生化'], ['C.R.P', 'CRP', '發炎', '其他'], ['D-Dimer', 'D-dimer', '凝血', '其他'], ['Troponin I', 'Trop I', '心肌', '生化'],
  ['HBs Ag', 'HBsAg', '感染', '其他'], ['SCC', 'SCC', '其他', '其他'], ['Blood culture', 'Blood culture', '培養', '培養'], ['WBC', 'WBC', 'CBC/DC', 'CBC/DC'],
  ['CA 125', 'CA 125', '其他', '其他'], ['CA-19-9', 'CA 19-9', '其他', '其他'], ['CA153', 'CA 15-3', '其他', '其他'], ['Alpha-Fetoprotein', 'AFP', '其他', '其他'],
  ['TSH receptor Ab', 'TSH receptor Ab', '其他', '其他'], ['Na (U)', 'U-Na', '尿液', '生化'], ['Creatinine (U)', 'U-Cr', '尿液', '生化'], ['U-Amylase', 'U-Amylase', '尿液', '尿液'],
  ['K他命確認(尿液,中山)', 'Ketamine', '其他', '其他'], ['Creatinine(體液)', 'Cr (體液)', '其他', '其他'], ['S-GOT/AST', 'AST', 'LFT', '生化'], ['Bilirubin-direct', 'D-Bil', 'LFT', '生化'], ['Cr (體液)', 'Cr (體液)', '其他', '其他'],
  ['4小時透析液 Glucose', 'Glu (透析液 4hr)', '其他', '其他'], ['24h urine Na', '24h U-Na', '尿液', '生化'], ['BUN(尿素氮)', 'BUN', 'RFT', '生化'],
]) {
  assert.equal(normalizeLabName(raw), name, raw);
  assert.equal(normalizeLabCategory(name, from), cat, raw);
}

// 一整串的檢驗拆成一項一筆；看不準的不動
{
  const split = (value?: string, name = 'U/A') => splitPanel({ id: 'u', name, orderedDate: '2026-12-10', value, status: value ? 'resulted' : 'pending' }).map(l => `${l.name}:${l.value}`);
  const text = 'Sp.Gr.:1.015, pH:5.5, Protein:-, Glucose:-, Ketone:-, Bilirubin:-, OB:-, Nitrite:-, Leukocyte:-, RBC:0～2/HPF, WBC:0～5/HPF';
  assert.equal(split(text).join(', '), text);
  assert.deepEqual(split('Color:Brown, Consistency:Soft, OB:-, Mucus:-, Pus:-, RBC:0～2/HPF', 'Stool Routine').length, 6);
  assert.deepEqual(split('Protein:1+(30), Bacteria:few, mixed, WBC:>100/HPF'), ['Protein:1+(30)', 'Bacteria:few, mixed', 'WBC:>100/HPF']);
  assert.deepEqual(split('pH：5.5；顏色：黃\nCA125:12', 'X'), ['pH:5.5', '顏色:黃', 'CA125:12']);
  assert.deepEqual(split('RPR 1:32, TPPA 1:640(+)', 'RPR'), ['RPR:1:32', 'TPPA:1:640(+)']);
  assert.deepEqual(split('RPR:Nonreactive, TPPA:1:80', 'RPR'), ['RPR:Nonreactive', 'TPPA:1:80']);
  for (const v of ['13.2', 'normal', '1:80, 1:160', 'CA 125:12, CEA:3', 'Growth:E. coli, Growth:S. aureus', 'Note: see report', `Gram:${'x'.repeat(60)}, Growth:heavy`, 'No growth, final report: pending'])
    assert.deepEqual(split(v, 'X'), [`X:${v}`]);
  assert.equal(split().length, 1);
}

const oldLabPatient: Patient = {
  ...basePatient,
  labTests: [
    { id: 'his-bio-1', name: 'C.R.P (C-reactive protein)', orderedDate: '2026-12-10', value: '5.2', status: 'resulted', category: '生化' },
  ],
};
const mergedNormLab = mergeHisDetailIntoPatient(oldLabPatient, {
  ...detail,
  labTests: [
    { id: 'his-bio-2', name: 'CRP', rawName: 'C.R.P-Nephelometry', orderedDate: '2026-12-10', value: '5.2', referenceRange: '0-0.5', isAbnormal: true, abnormalDir: 'H', status: 'resulted', category: '生化' },
  ],
});
assert.equal(mergedNormLab.labTests.length, 1);
assert.equal(mergedNormLab.labTests[0].name, 'CRP');
assert.equal(mergedNormLab.labTests[0].abnormalDir, 'H');

// his-bridge v1.36.0 過敏史欄位（{ name } 與舊 { drug } 相容）
const normAllergies = normalizeHisAllergies([
  { name: 'Penicillin', type: '藥', date: '2025-04-10' },
  { drug: 'NSAID' },
  { name: '  ' },
]);
assert.equal(normAllergies.length, 2);
assert.equal(getAllergyName(normAllergies[0]), 'Penicillin');
assert.equal(normAllergies[0].drug, 'Penicillin');
assert.equal(getAllergyName(normAllergies[1]), 'NSAID');

// his-bridge v1.36.0 renalDosing 回傳物件（{ H1, H3 }）與字串雙相容，不應拋錯
assert.equal(formatRenalDosing({ H1: '1.00', H3: '0.50' }), 'H1: 1.00 · H3: 0.50');
assert.equal(formatRenalDosing('CrCl < 30 減半'), 'CrCl < 30 減半');
assert.equal(formatRenalDosing(undefined), '');
assert.equal(formatControlledLevel('4'), '4');
assert.equal(formatControlledLevel(2), '2');
assert.equal(formatControlledLevel(0), '');
assert.equal(formatControlledLevel(''), '');

// 合併擴充用藥欄位（code/orderType/note/days/qty/selfPay/prescriber/lastGivenAt/controlled）
const mergedRichMed = mergeHisDetailIntoPatient(basePatient, {
  ...detail,
  medications: [
    {
      id: 'his-med-200-ICOC',
      code: 'ICOC',
      name: 'Cleocin 300mg',
      dose: '300 mg',
      frequency: 'Q8H',
      route: 'IVD',
      orderType: 'prn',
      note: '稀釋於 NS 100mL',
      days: 3,
      qty: 9,
      selfPay: true,
      prescriber: '王醫師',
      lastGivenAt: '2026-12-29 22:00',
      controlled: '3',
      startDate: '2026-12-10',
    },
  ],
});
const richMed = mergedRichMed.medications.find(m => m.id === 'his-med-200-ICOC');
assert.equal(richMed?.code, 'ICOC');
assert.equal(richMed?.orderType, 'prn');
assert.equal(richMed?.note, '稀釋於 NS 100mL');
assert.equal(richMed?.controlled, '3');

// PACS + MO23 快捷切換清單建置（依日期倒序列出有 an 的檢查＋全部與各分類相簿）
const switchTargets = buildViewerSwitchTargets(
  [
    { id: 'his-exm-101', name: 'CXR', orderedDate: '2026-12-28', status: 'resulted' },
    { id: 'manual-ex-1', name: '手動筆記', orderedDate: '2026-12-29', status: 'resulted' },
    { id: 'his-exm-202', name: 'CT Neck', orderedDate: '2026-12-29', status: 'resulted' },
  ],
  [
    { recNo: 1, category: 'or', categoryLabel: '手術室', takenAt: '2026-12-29 14:20', date: '2026-12-29', uno: 'u1', thumbUrl: '/api/mo/media-file?uno=u1&w=360', imageUrl: '/api/mo/media-file?uno=u1&w=1600' },
    { recNo: 2, category: 'ward', categoryLabel: '病房拍照', takenAt: '2026-12-30 08:10', date: '2026-12-30', uno: 'u2', thumbUrl: '/api/mo/media-file?uno=u2&w=360', imageUrl: '/api/mo/media-file?uno=u2&w=1600' },
  ],
  'https://wpb005.example'
);
assert.equal(switchTargets.length, 5); // 2 PACS + 全部 + 手術室 + 病房
assert.equal(switchTargets[0].id, 'pacs:202');
assert.equal(switchTargets[1].id, 'pacs:101');
assert.equal(switchTargets[2].id, 'photo:all');
assert.equal(switchTargets[3].id, 'photo:or');
assert.equal(switchTargets[4].id, 'photo:ward');

console.log('hisService ok');

// PIN：有填就每個請求都帶；節點都要求 PIN 時要回報 PIN 問題，而不是「連不到」
{
  const fakeStorage = (store = new Map<string, string>()) => ({
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  Object.assign(globalThis, { localStorage: fakeStorage(), sessionStorage: fakeStorage() });
  const sent: (string | undefined)[] = [];
  globalThis.fetch = (async (_url: string, init: any) => {
    const pin = init?.headers?.['X-OR-PIN'];
    sent.push(pin);
    return pin === 'test-pin'
      ? new Response(JSON.stringify({ ok: true, divisions: [], doctors: [] }))
      : new Response(JSON.stringify({ ok: false, error: '需要存取密碼' }), { status: 401 });
  }) as any;
  await assert.rejects(fetchHisMeta(HIS_CLUSTER_URL), e => e instanceof HisPinError && /要填 PIN/.test(e.message));
  assert.ok(needsHisPin());
  await assert.rejects(verifyHisPin('wrong', true), e => e instanceof HisPinError && /不正確/.test(e.message));
  sent.length = 0;
  assert.equal(loadHisPin(), ''); // 錯的不記
  await verifyHisPin('test-pin', false);
  assert.ok(!isHisPinKept() && !needsHisPin()); // 沒勾記住：只在這個分頁
  assert.deepEqual((await fetchHisMeta(HIS_CLUSTER_URL)).divisions, []);
  assert.ok(sent.length > 1 && sent.every(p => p === 'test-pin'));
  // 舊版存在設定裡的 PIN 搬出來，照舊記住
  sessionStorage.removeItem('ent_his_pin');
  localStorage.setItem('ent_his_config', JSON.stringify({ pin: 'old-pin' }));
  loadHisConfig();
  assert.ok(loadHisPin() === 'old-pin' && isHisPinKept() && !localStorage.getItem('ent_his_config')!.includes('old-pin'));
}
console.log('PIN ok');
