import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  FileWarning,
  Printer,
  Search,
  XCircle,
} from 'lucide-react';
import type {
  ReconciliationItem,
  ReconciliationStatus,
  ReportMode,
} from '../types/reconciliation';
import { arabicToEnglishDigits, normalizeCompanyName } from '../utils/parsers';
import { exportReconciliationWorkbook, summarizeReconciliation } from '../utils/reconcile';

interface ResultsPanelProps {
  reportMode: ReportMode;
  items: ReconciliationItem[];
  hasBothSides: boolean;
}

type FilterTab = 'all' | ReconciliationStatus;

function formatAmount(val: number | null | undefined): string {
  if (val === null || val === undefined) return '—';
  return val.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export const ResultsPanel: React.FC<ResultsPanelProps> = ({
  reportMode,
  items,
  hasBothSides,
}) => {
  const [statusFilter, setStatusFilter] = useState<FilterTab>('all');
  const [companyFilter, setCompanyFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Collect distinct insurance companies with counts
  const companyOptions = useMemo(() => {
    const map = new Map<string, { norm: string; label: string; count: number }>();
    let unspecifiedCount = 0;

    for (const item of items) {
      const raw = item.insuranceCompany.trim();
      const norm = normalizeCompanyName(raw);
      if (!norm) {
        unspecifiedCount++;
        continue;
      }
      const existing = map.get(norm);
      if (existing) {
        existing.count++;
      } else {
        map.set(norm, { norm, label: raw, count: 1 });
      }
    }

    const sorted = Array.from(map.values()).sort((a, b) => b.count - a.count);
    return { list: sorted, unspecifiedCount };
  }, [items]);

  const effectiveCompanyFilter = useMemo(() => {
    if (companyFilter === 'all') return 'all';
    if (companyFilter === '__unspecified__') {
      return companyOptions.unspecifiedCount > 0 ? '__unspecified__' : 'all';
    }
    return companyOptions.list.some((c) => c.norm === companyFilter) ? companyFilter : 'all';
  }, [companyFilter, companyOptions]);

  const companyFilteredItems = useMemo(() => {
    if (effectiveCompanyFilter === 'all') return items;
    if (effectiveCompanyFilter === '__unspecified__') {
      return items.filter((item) => !normalizeCompanyName(item.insuranceCompany));
    }
    return items.filter(
      (item) => normalizeCompanyName(item.insuranceCompany) === effectiveCompanyFilter
    );
  }, [items, effectiveCompanyFilter]);

  const activeSummary = useMemo(
    () => summarizeReconciliation(companyFilteredItems),
    [companyFilteredItems]
  );

  const activeCompanyLabel = useMemo(() => {
    if (effectiveCompanyFilter === 'all') return undefined;
    if (effectiveCompanyFilter === '__unspecified__') return 'Unspecified';
    return companyOptions.list.find((c) => c.norm === effectiveCompanyFilter)?.label;
  }, [effectiveCompanyFilter, companyOptions.list]);

  const filteredItems = useMemo(() => {
    const q = arabicToEnglishDigits(searchQuery).trim().toLowerCase();
    return companyFilteredItems.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;

      const haystack = [
        item.mine?.policyNumberRaw,
        item.insurer?.policyNumberRaw,
        item.mine?.clientNameRaw,
        item.insurer?.clientNameRaw,
        item.insuranceCompany,
        item.insurer?.sourceName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return arabicToEnglishDigits(haystack).includes(q);
    });
  }, [companyFilteredItems, statusFilter, searchQuery]);

  if (!hasBothSides) {
    return (
      <section
        id="results-section"
        className="bg-white border border-slate-200 rounded-xl p-10 text-center"
      >
        <p className="text-base font-medium text-slate-900">
          Waiting for both datasets to run the reconciliation
        </p>
        <p className="text-sm text-slate-500 mt-1.5 max-w-xl mx-auto">
          Paste or upload your sheet records on the left and upload the insurance company Excel/PDF
          files on the right. Discrepancies and missing policies will appear here automatically.
        </p>
      </section>
    );
  }

  const matchRate =
    activeSummary.totalMine > 0
      ? Math.round((activeSummary.matchedCount / activeSummary.totalMine) * 100)
      : 0;

  const renderStatusLabel = (status: ReconciliationStatus) => {
    switch (status) {
      case 'matched':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Matched</span>
          </span>
        );
      case 'discrepancy':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Discrepancy</span>
          </span>
        );
      case 'only_mine':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
            <XCircle className="w-3.5 h-3.5 shrink-0" />
            <span>Only in Mine</span>
          </span>
        );
      case 'only_insurer':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
            <FileWarning className="w-3.5 h-3.5 shrink-0" />
            <span>Only in Insurer</span>
          </span>
        );
    }
  };

  return (
    <section id="results-section" className="space-y-6">
      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Exact Match</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-emerald-700 font-mono tabular-nums">
              {activeSummary.matchedCount}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {matchRate}% of my records
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Amount / Date Discrepancies</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-amber-700 font-mono tabular-nums">
              {activeSummary.discrepancyCount}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              Net variance: {formatAmount(activeSummary.netVariance)}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Only in My Records</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-red-700 font-mono tabular-nums">
              {activeSummary.onlyMineCount}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              of {activeSummary.totalMine} records
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Only in Insurer Files</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-red-700 font-mono tabular-nums">
              {activeSummary.onlyInsurerCount}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              of {activeSummary.totalInsurer} records
            </span>
          </div>
        </div>
      </div>

      {/* Main Results Table Card */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col gap-4">
          <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
            {/* Status Filter Segmented Controls */}
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
              {(
                [
                  { id: 'all', label: `All (${companyFilteredItems.length})` },
                  { id: 'discrepancy', label: `Discrepancies (${activeSummary.discrepancyCount})` },
                  { id: 'only_mine', label: `Only Mine (${activeSummary.onlyMineCount})` },
                  { id: 'only_insurer', label: `Only Insurer (${activeSummary.onlyInsurerCount})` },
                  { id: 'matched', label: `Matched (${activeSummary.matchedCount})` },
                ] as Array<{ id: FilterTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Insurance Company Filter, Search & Export */}
            <div className="flex flex-wrap items-center gap-3 no-print">
              <div className="relative flex items-center">
                <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  aria-label="Filter by insurance company"
                  value={effectiveCompanyFilter}
                  onChange={(e) => setCompanyFilter(e.target.value)}
                  className="pl-9 pr-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-slate-50/70 text-slate-900 min-w-[200px] focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                >
                  <option value="all">All Insurance Companies ({items.length})</option>
                  {companyOptions.list.map((company) => (
                    <option key={company.norm} value={company.norm}>
                      {company.label} ({company.count})
                    </option>
                  ))}
                  {companyOptions.unspecifiedCount > 0 && (
                    <option value="__unspecified__">
                      Unspecified Company ({companyOptions.unspecifiedCount})
                    </option>
                  )}
                </select>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search policy # or client..."
                  className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50/70 text-slate-900 placeholder:text-slate-400 w-56 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                />
              </div>

              <button
                type="button"
                onClick={() => window.print()}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  exportReconciliationWorkbook(
                    companyFilteredItems,
                    activeSummary,
                    reportMode,
                    activeCompanyLabel
                  )
                }
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Excel</span>
              </button>
            </div>
          </div>
        </div>

        {/* Totals bar */}
        <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-slate-600 tabular-nums">
          {activeCompanyLabel && (
            <span>
              Filtered Insurer: <strong className="text-slate-900">{activeCompanyLabel}</strong>
            </span>
          )}
          <span>
            My Sheet Total:{' '}
            <strong className="text-slate-900 font-mono">
              {formatAmount(activeSummary.totalMineAmount)}
            </strong>
          </span>
          <span>
            Insurer Total:{' '}
            <strong className="text-slate-900 font-mono">
              {formatAmount(activeSummary.totalInsurerAmount)}
            </strong>
          </span>
          <span>
            Net Variance:{' '}
            <strong
              className={`font-mono ${
                Math.abs(activeSummary.netVariance) < 0.01 ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {activeSummary.netVariance > 0 ? '+' : ''}
              {formatAmount(activeSummary.netVariance)}
            </strong>
          </span>
        </div>

        {/* Data Grid */}
        {filteredItems.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No records match your current filters or search query.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/40 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 whitespace-nowrap">Insurance Co.</th>
                  <th className="py-3 px-4 whitespace-nowrap">Policy Number</th>
                  <th className="py-3 px-4 whitespace-nowrap">Client Name</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">My Premium</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Insurer Premium</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Variance</th>
                  <th className="py-3 px-4 whitespace-nowrap">Date (Mine / Insurer)</th>
                  <th className="py-3 px-4 whitespace-nowrap">Reason / Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map((item) => {
                  const isExpanded = expandedId === item.id;
                  const policyDisplay =
                    item.mine?.policyNumberRaw &&
                    item.insurer?.policyNumberRaw &&
                    item.mine.policyNumberRaw !== item.insurer.policyNumberRaw
                      ? `${item.mine.policyNumberRaw} / ${item.insurer.policyNumberRaw}`
                      : item.mine?.policyNumberRaw || item.insurer?.policyNumberRaw || '—';

                  const clientDisplay =
                    item.mine?.clientNameRaw || item.insurer?.clientNameRaw || '—';

                  const dateDisplay =
                    item.mine?.dateNorm && item.insurer?.dateNorm
                      ? item.mine.dateNorm === item.insurer.dateNorm
                        ? item.mine.dateNorm
                        : `${item.mine.dateNorm} / ${item.insurer.dateNorm}`
                      : item.mine?.dateNorm ||
                        item.mine?.dateRaw ||
                        item.insurer?.dateNorm ||
                        item.insurer?.dateRaw ||
                        '—';

                  return (
                    <React.Fragment key={item.id}>
                      <tr
                        onClick={() => setExpandedId(isExpanded ? null : item.id)}
                        className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                      >
                        <td className="py-2.5 px-4">{renderStatusLabel(item.status)}</td>
                        <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap max-w-[160px] truncate">
                          {item.insuranceCompany || '—'}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-900 tabular-nums whitespace-nowrap">
                          {policyDisplay}
                        </td>
                        <td className="py-2.5 px-4 text-slate-800 max-w-[200px] truncate">
                          {clientDisplay}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-800 tabular-nums text-right whitespace-nowrap">
                          {formatAmount(item.mine?.amount)}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-800 tabular-nums text-right whitespace-nowrap">
                          {formatAmount(item.insurer?.amount)}
                        </td>
                        <td
                          className={`py-2.5 px-4 font-mono text-xs tabular-nums text-right whitespace-nowrap font-medium ${
                            item.amountDiff === null || Math.abs(item.amountDiff) < 0.01
                              ? 'text-slate-400'
                              : 'text-amber-700'
                          }`}
                        >
                          {item.amountDiff !== null
                            ? `${item.amountDiff > 0 ? '+' : ''}${formatAmount(item.amountDiff)}`
                            : '—'}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {dateDisplay}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600">
                          {item.reasons.length > 0 ? (
                            <span>{item.reasons.join(' · ')}</span>
                          ) : (
                            <span className="text-slate-400">
                              {item.insurer?.sourceName || 'Matched'}
                            </span>
                          )}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={9} className="px-5 py-4">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
                              <div>
                                <div className="font-semibold text-slate-800 mb-2">
                                  My Record Details
                                  {item.mine ? ` (${item.mine.sourceName})` : ''}
                                </div>
                                {item.mine ? (
                                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                                    {Object.entries(item.mine.original).map(([k, v]) => (
                                      <React.Fragment key={k}>
                                        <dt className="text-slate-500 truncate">{k}</dt>
                                        <dd className="text-slate-900 font-mono tabular-nums truncate">
                                          {String(v ?? '—')}
                                        </dd>
                                      </React.Fragment>
                                    ))}
                                  </dl>
                                ) : (
                                  <p className="text-slate-500">Not present in your records</p>
                                )}
                              </div>

                              <div>
                                <div className="font-semibold text-slate-800 mb-2">
                                  Insurer Record Details
                                  {item.insurer ? ` (${item.insurer.sourceName})` : ''}
                                </div>
                                {item.insurer ? (
                                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                                    {Object.entries(item.insurer.original).map(([k, v]) => (
                                      <React.Fragment key={k}>
                                        <dt className="text-slate-500 truncate">{k}</dt>
                                        <dd className="text-slate-900 font-mono tabular-nums truncate">
                                          {String(v ?? '—')}
                                        </dd>
                                      </React.Fragment>
                                    ))}
                                  </dl>
                                ) : (
                                  <p className="text-slate-500">
                                    Not present in insurance company files
                                  </p>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
