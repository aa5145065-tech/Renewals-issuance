import * as XLSX from 'xlsx';
import type {
  ColumnMapping,
  NormalizedRecord,
  ReconciliationItem,
  ReconciliationOptions,
  ReconciliationSummary,
  ReportMode,
  UploadedSource,
} from '../types/reconciliation';
import {
  normalizeArabicName,
  normalizeCompanyName,
  normalizeDateString,
  normalizePolicyNumber,
  parseNumber,
} from './parsers';

export function buildNormalizedRecords(
  sources: UploadedSource[],
  mapping: ColumnMapping
): NormalizedRecord[] {
  const records: NormalizedRecord[] = [];

  for (const source of sources) {
    source.rows.forEach((row, index) => {
      const policyRaw = mapping.policyNumber ? String(row[mapping.policyNumber] ?? '').trim() : '';
      const clientRaw = mapping.clientName ? String(row[mapping.clientName] ?? '').trim() : '';
      const mappedCompany = mapping.insuranceCompany
        ? String(row[mapping.insuranceCompany] ?? '').trim()
        : '';
      const companyRaw = mappedCompany || source.companyName?.trim() || '';
      const amountVal = mapping.amount ? parseNumber(row[mapping.amount]) : null;
      const dateRaw = mapping.date ? String(row[mapping.date] ?? '').trim() : '';
      const commissionVal = mapping.commission ? parseNumber(row[mapping.commission]) : null;
      const detailsVal = mapping.details ? String(row[mapping.details] ?? '').trim() : '';

      if (!policyRaw && !clientRaw) return;

      const { norm, noZeros } = normalizePolicyNumber(policyRaw);

      records.push({
        id: `${source.id}-r${index}`,
        sourceName: source.fileName,
        policyNumberRaw: policyRaw,
        policyNumberNorm: norm,
        policyNumberNoZeros: noZeros,
        clientNameRaw: clientRaw,
        clientNameNorm: normalizeArabicName(clientRaw),
        insuranceCompanyRaw: companyRaw,
        insuranceCompanyNorm: normalizeCompanyName(companyRaw),
        amount: amountVal,
        dateRaw,
        dateNorm: normalizeDateString(dateRaw),
        commission: commissionVal,
        details: detailsVal,
        original: row,
      });
    });
  }

  return records;
}

function resolveItemCompany(mine?: NormalizedRecord, insurer?: NormalizedRecord): string {
  return insurer?.insuranceCompanyRaw || mine?.insuranceCompanyRaw || '';
}

function evaluatePair(
  mine: NormalizedRecord,
  insurer: NormalizedRecord,
  matchMethod: ReconciliationItem['matchMethod'],
  options: ReconciliationOptions
): ReconciliationItem {
  const reasons: string[] = [];
  let amountDiff: number | null = null;
  let hasAmountMismatch = false;

  if (mine.amount !== null && insurer.amount !== null) {
    amountDiff = Number((mine.amount - insurer.amount).toFixed(2));
    if (Math.abs(amountDiff) > options.amountTolerance) {
      hasAmountMismatch = true;
      reasons.push(
        `Premium variance of ${amountDiff > 0 ? '+' : ''}${amountDiff.toLocaleString('en-US', {
          minimumFractionDigits: 0,
          maximumFractionDigits: 2,
        })}`
      );
    }
  } else if ((mine.amount === null) !== (insurer.amount === null)) {
    hasAmountMismatch = true;
    reasons.push('Premium missing on one side');
  }

  const dateDiffers =
    Boolean(mine.dateNorm && insurer.dateNorm) && mine.dateNorm !== insurer.dateNorm;
  if (dateDiffers) {
    reasons.push(`Date mismatch (${mine.dateNorm} vs ${insurer.dateNorm})`);
  }

  if (matchMethod === 'client_suggested') {
    reasons.unshift('Suggested match by client name (policy numbers differ)');
  }

  const isDiscrepancy = hasAmountMismatch || dateDiffers || matchMethod === 'client_suggested';

  return {
    id: `${mine.id}__${insurer.id}`,
    status: isDiscrepancy ? 'discrepancy' : 'matched',
    matchMethod,
    mine,
    insurer,
    insuranceCompany: resolveItemCompany(mine, insurer),
    amountDiff,
    dateDiffers,
    reasons,
  };
}

export function summarizeReconciliation(items: ReconciliationItem[]): ReconciliationSummary {
  let totalMine = 0;
  let totalInsurer = 0;
  let totalMineAmount = 0;
  let totalInsurerAmount = 0;
  let matchedCount = 0;
  let discrepancyCount = 0;
  let onlyMineCount = 0;
  let onlyInsurerCount = 0;

  for (const item of items) {
    if (item.mine) {
      totalMine++;
      totalMineAmount += item.mine.amount ?? 0;
    }
    if (item.insurer) {
      totalInsurer++;
      totalInsurerAmount += item.insurer.amount ?? 0;
    }
    if (item.status === 'matched') matchedCount++;
    else if (item.status === 'discrepancy') discrepancyCount++;
    else if (item.status === 'only_mine') onlyMineCount++;
    else if (item.status === 'only_insurer') onlyInsurerCount++;
  }

  return {
    totalMine,
    totalInsurer,
    matchedCount,
    discrepancyCount,
    onlyMineCount,
    onlyInsurerCount,
    totalMineAmount: Number(totalMineAmount.toFixed(2)),
    totalInsurerAmount: Number(totalInsurerAmount.toFixed(2)),
    netVariance: Number((totalMineAmount - totalInsurerAmount).toFixed(2)),
  };
}

export function reconcileRecords(
  mineRecords: NormalizedRecord[],
  insurerRecords: NormalizedRecord[],
  options: ReconciliationOptions
): { items: ReconciliationItem[]; summary: ReconciliationSummary } {
  const usedInsurerIds = new Set<string>();
  const usedMineIds = new Set<string>();
  const items: ReconciliationItem[] = [];

  const insurerByPolicy = new Map<string, NormalizedRecord[]>();
  const insurerByNoZeros = new Map<string, NormalizedRecord[]>();
  const insurerByClient = new Map<string, NormalizedRecord[]>();

  for (const rec of insurerRecords) {
    if (rec.policyNumberNorm) {
      const arr = insurerByPolicy.get(rec.policyNumberNorm) ?? [];
      arr.push(rec);
      insurerByPolicy.set(rec.policyNumberNorm, arr);
    }
    if (rec.policyNumberNoZeros) {
      const arr = insurerByNoZeros.get(rec.policyNumberNoZeros) ?? [];
      arr.push(rec);
      insurerByNoZeros.set(rec.policyNumberNoZeros, arr);
    }
    if (rec.clientNameNorm) {
      const arr = insurerByClient.get(rec.clientNameNorm) ?? [];
      arr.push(rec);
      insurerByClient.set(rec.clientNameNorm, arr);
    }
  }

  const pickBestCandidate = (
    mine: NormalizedRecord,
    candidates: NormalizedRecord[] | undefined
  ): NormalizedRecord | undefined => {
    if (!candidates) return undefined;
    const available = candidates.filter((c) => !usedInsurerIds.has(c.id));
    if (available.length === 0) return undefined;
    if (available.length === 1 || mine.amount === null) return available[0];

    return available.reduce((best, curr) => {
      const bestDiff =
        best.amount !== null ? Math.abs(mine.amount! - best.amount) : Number.POSITIVE_INFINITY;
      const currDiff =
        curr.amount !== null ? Math.abs(mine.amount! - curr.amount) : Number.POSITIVE_INFINITY;
      return currDiff < bestDiff ? curr : best;
    }, available[0]);
  };

  for (const mine of mineRecords) {
    if (!mine.policyNumberNorm) continue;
    const match = pickBestCandidate(mine, insurerByPolicy.get(mine.policyNumberNorm));
    if (match) {
      usedMineIds.add(mine.id);
      usedInsurerIds.add(match.id);
      items.push(evaluatePair(mine, match, 'policy_exact', options));
    }
  }

  if (options.ignoreLeadingZeros) {
    for (const mine of mineRecords) {
      if (usedMineIds.has(mine.id) || !mine.policyNumberNoZeros) continue;
      const match = pickBestCandidate(mine, insurerByNoZeros.get(mine.policyNumberNoZeros));
      if (match) {
        usedMineIds.add(mine.id);
        usedInsurerIds.add(match.id);
        items.push(evaluatePair(mine, match, 'policy_no_zeros', options));
      }
    }
  }

  if (options.enableClientFallback) {
    for (const mine of mineRecords) {
      if (usedMineIds.has(mine.id) || !mine.clientNameNorm) continue;
      const match = pickBestCandidate(mine, insurerByClient.get(mine.clientNameNorm));
      if (match) {
        usedMineIds.add(mine.id);
        usedInsurerIds.add(match.id);
        items.push(evaluatePair(mine, match, 'client_suggested', options));
      }
    }
  }

  for (const mine of mineRecords) {
    if (usedMineIds.has(mine.id)) continue;
    items.push({
      id: `only-mine-${mine.id}`,
      status: 'only_mine',
      matchMethod: 'none',
      mine,
      insuranceCompany: resolveItemCompany(mine, undefined),
      amountDiff: mine.amount,
      dateDiffers: false,
      reasons: ['Present in your records only (missing from insurer files)'],
    });
  }

  for (const insurer of insurerRecords) {
    if (usedInsurerIds.has(insurer.id)) continue;
    items.push({
      id: `only-insurer-${insurer.id}`,
      status: 'only_insurer',
      matchMethod: 'none',
      insurer,
      insuranceCompany: resolveItemCompany(undefined, insurer),
      amountDiff: insurer.amount !== null ? -insurer.amount : null,
      dateDiffers: false,
      reasons: ['Present in insurer statement only (missing from your records)'],
    });
  }

  const priority: Record<ReconciliationItem['status'], number> = {
    discrepancy: 0,
    only_mine: 1,
    only_insurer: 2,
    matched: 3,
  };
  items.sort((a, b) => priority[a.status] - priority[b.status]);

  const summary = summarizeReconciliation(items);
  return { items, summary };
}

export function exportReconciliationWorkbook(
  items: ReconciliationItem[],
  summary: ReconciliationSummary,
  mode: ReportMode,
  companyFilterLabel?: string
): void {
  const wb = XLSX.utils.book_new();
  const modeLabel = mode === 'issuances' ? 'Last Month Issuances' : 'Next Month Renewals';

  const summaryRows = [
    { Metric: 'Report Type', Value: modeLabel },
    { Metric: 'Insurance Company Filter', Value: companyFilterLabel || 'All Companies' },
    { Metric: 'Export Date', Value: new Date().toLocaleDateString('en-GB') },
    { Metric: 'Total Records (My Sheet)', Value: summary.totalMine },
    { Metric: 'Total Records (Insurer)', Value: summary.totalInsurer },
    { Metric: 'Exact Match', Value: summary.matchedCount },
    { Metric: 'Discrepancies', Value: summary.discrepancyCount },
    { Metric: 'Only in My Records', Value: summary.onlyMineCount },
    { Metric: 'Only in Insurer Records', Value: summary.onlyInsurerCount },
    { Metric: 'Total Premium (My Sheet)', Value: summary.totalMineAmount },
    { Metric: 'Total Premium (Insurer)', Value: summary.totalInsurerAmount },
    { Metric: 'Net Variance', Value: summary.netVariance },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary');

  const toRow = (item: ReconciliationItem) => ({
    Status:
      item.status === 'matched'
        ? 'Matched'
        : item.status === 'discrepancy'
          ? 'Discrepancy'
          : item.status === 'only_mine'
            ? 'Only in Mine'
            : 'Only in Insurer',
    'Insurance Company': item.insuranceCompany || '',
    'Policy No (Mine)': item.mine?.policyNumberRaw ?? '',
    'Policy No (Insurer)': item.insurer?.policyNumberRaw ?? '',
    'Client Name (Mine)': item.mine?.clientNameRaw ?? '',
    'Client Name (Insurer)': item.insurer?.clientNameRaw ?? '',
    'Premium (Mine)': item.mine?.amount ?? '',
    'Premium (Insurer)': item.insurer?.amount ?? '',
    Variance: item.amountDiff ?? '',
    'Date (Mine)': item.mine?.dateNorm || item.mine?.dateRaw || '',
    'Date (Insurer)': item.insurer?.dateNorm || item.insurer?.dateRaw || '',
    'Commission (Mine)': item.mine?.commission ?? '',
    'Commission (Insurer)': item.insurer?.commission ?? '',
    'Insurer Source File': item.insurer?.sourceName ?? '',
    Notes: item.reasons.join(' | '),
  });

  const discrepancies = items.filter((i) => i.status === 'discrepancy').map(toRow);
  const onlyMine = items.filter((i) => i.status === 'only_mine').map(toRow);
  const onlyInsurer = items.filter((i) => i.status === 'only_insurer').map(toRow);
  const matched = items.filter((i) => i.status === 'matched').map(toRow);

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(discrepancies.length ? discrepancies : [{ Note: 'No discrepancies found' }]),
    'Discrepancies'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(onlyMine.length ? onlyMine : [{ Note: 'No records missing from insurer' }]),
    'Only in Mine'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(onlyInsurer.length ? onlyInsurer : [{ Note: 'No records missing from my sheet' }]),
    'Only in Insurer'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(matched.length ? matched : [{ Note: 'No exact matches' }]),
    'Matched'
  );

  const dateSlug = new Date().toISOString().slice(0, 10);
  const companySlug = companyFilterLabel ? `_${companyFilterLabel.replace(/\s+/g, '_')}` : '';
  XLSX.writeFile(wb, `Reconciliation_${mode}${companySlug}_${dateSlug}.xlsx`);
}
