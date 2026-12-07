import React, { useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { ColumnMappingPanel } from './components/ColumnMappingPanel';
import { ResultsPanel } from './components/ResultsPanel';
import { SourceUploader } from './components/SourceUploader';
import type {
  ColumnMapping,
  ReconciliationOptions,
  ReportMode,
  UploadedSource,
} from './types/reconciliation';
import { autoDetectMapping } from './utils/parsers';
import {
  buildNormalizedRecords,
  exportReconciliationWorkbook,
  reconcileRecords,
} from './utils/reconcile';

interface WorkspaceState {
  mineSources: UploadedSource[];
  insurerSources: UploadedSource[];
  mineMapping: ColumnMapping;
  insurerMapping: ColumnMapping;
  options: ReconciliationOptions;
}

const EMPTY_MAPPING: ColumnMapping = {
  policyNumber: '',
  clientName: '',
  insuranceCompany: '',
  amount: '',
  date: '',
  commission: '',
  details: '',
};

const createInitialWorkspace = (): WorkspaceState => ({
  mineSources: [],
  insurerSources: [],
  mineMapping: { ...EMPTY_MAPPING },
  insurerMapping: { ...EMPTY_MAPPING },
  options: {
    amountTolerance: 1,
    ignoreLeadingZeros: true,
    enableClientFallback: true,
  },
});

function collectHeaders(sources: UploadedSource[]): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const src of sources) {
    for (const h of src.headers) {
      if (!seen.has(h)) {
        seen.add(h);
        list.push(h);
      }
    }
  }
  return list;
}

function mergeMapping(
  current: ColumnMapping,
  headers: string[],
  mode: ReportMode
): ColumnMapping {
  const detected = autoDetectMapping(headers, mode);
  return {
    policyNumber: headers.includes(current.policyNumber)
      ? current.policyNumber
      : detected.policyNumber,
    clientName: headers.includes(current.clientName) ? current.clientName : detected.clientName,
    insuranceCompany: headers.includes(current.insuranceCompany)
      ? current.insuranceCompany
      : detected.insuranceCompany,
    amount: headers.includes(current.amount) ? current.amount : detected.amount,
    date: headers.includes(current.date) ? current.date : detected.date,
    commission: headers.includes(current.commission) ? current.commission : detected.commission,
    details: headers.includes(current.details) ? current.details : detected.details,
  };
}

export default function App() {
  const [reportMode, setReportMode] = useState<ReportMode>('issuances');
  const [workspaces, setWorkspaces] = useState<Record<ReportMode, WorkspaceState>>({
    issuances: createInitialWorkspace(),
    renewals: createInitialWorkspace(),
  });

  const active = workspaces[reportMode];

  const updateActiveWorkspace = (updater: (prev: WorkspaceState) => WorkspaceState) => {
    setWorkspaces((prev) => ({
      ...prev,
      [reportMode]: updater(prev[reportMode]),
    }));
  };

  const mineHeaders = useMemo(() => collectHeaders(active.mineSources), [active.mineSources]);
  const insurerHeaders = useMemo(
    () => collectHeaders(active.insurerSources),
    [active.insurerSources]
  );

  const handleAddMineSources = (added: UploadedSource[]) => {
    updateActiveWorkspace((prev) => {
      const nextSources = [...prev.mineSources, ...added];
      const headers = collectHeaders(nextSources);
      return {
        ...prev,
        mineSources: nextSources,
        mineMapping: mergeMapping(prev.mineMapping, headers, reportMode),
      };
    });
  };

  const handleUpdateMineSource = (updated: UploadedSource) => {
    updateActiveWorkspace((prev) => {
      const nextSources = prev.mineSources.map((s) => (s.id === updated.id ? updated : s));
      const headers = collectHeaders(nextSources);
      return {
        ...prev,
        mineSources: nextSources,
        mineMapping: mergeMapping(prev.mineMapping, headers, reportMode),
      };
    });
  };

  const handleRemoveMineSource = (id: string) => {
    updateActiveWorkspace((prev) => {
      const nextSources = prev.mineSources.filter((s) => s.id !== id);
      const headers = collectHeaders(nextSources);
      return {
        ...prev,
        mineSources: nextSources,
        mineMapping: mergeMapping(prev.mineMapping, headers, reportMode),
      };
    });
  };

  const handleAddInsurerSources = (added: UploadedSource[]) => {
    updateActiveWorkspace((prev) => {
      const nextSources = [...prev.insurerSources, ...added];
      const headers = collectHeaders(nextSources);
      return {
        ...prev,
        insurerSources: nextSources,
        insurerMapping: mergeMapping(prev.insurerMapping, headers, reportMode),
      };
    });
  };

  const handleUpdateInsurerSource = (updated: UploadedSource) => {
    updateActiveWorkspace((prev) => {
      const nextSources = prev.insurerSources.map((s) => (s.id === updated.id ? updated : s));
      const headers = collectHeaders(nextSources);
      return {
        ...prev,
        insurerSources: nextSources,
        insurerMapping: mergeMapping(prev.insurerMapping, headers, reportMode),
      };
    });
  };

  const handleRemoveInsurerSource = (id: string) => {
    updateActiveWorkspace((prev) => {
      const nextSources = prev.insurerSources.filter((s) => s.id !== id);
      const headers = collectHeaders(nextSources);
      return {
        ...prev,
        insurerSources: nextSources,
        insurerMapping: mergeMapping(prev.insurerMapping, headers, reportMode),
      };
    });
  };

  const hasBothSides = active.mineSources.length > 0 && active.insurerSources.length > 0;

  const { items, summary } = useMemo(() => {
    if (!hasBothSides) {
      return {
        items: [],
        summary: {
          totalMine: 0,
          totalInsurer: 0,
          matchedCount: 0,
          discrepancyCount: 0,
          onlyMineCount: 0,
          onlyInsurerCount: 0,
          totalMineAmount: 0,
          totalInsurerAmount: 0,
          netVariance: 0,
        },
      };
    }

    const mineRecords = buildNormalizedRecords(active.mineSources, active.mineMapping);
    const insurerRecords = buildNormalizedRecords(active.insurerSources, active.insurerMapping);
    return reconcileRecords(mineRecords, insurerRecords, active.options);
  }, [
    hasBothSides,
    active.mineSources,
    active.insurerSources,
    active.mineMapping,
    active.insurerMapping,
    active.options,
  ]);

  const issuancesCount =
    workspaces.issuances.mineSources.length + workspaces.issuances.insurerSources.length;
  const renewalsCount =
    workspaces.renewals.mineSources.length + workspaces.renewals.insurerSources.length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="bg-white border-b border-slate-200 no-print">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            PolicyMatch
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#sources-section"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Upload Sources
            </a>
            <a
              href="#mapping-section"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Column Mapping
            </a>
            <a
              href="#results-section"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Reconciliation Results
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {hasBothSides ? (
              <button
                type="button"
                onClick={() => exportReconciliationWorkbook(items, summary, reportMode)}
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export All</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => updateActiveWorkspace(() => createInitialWorkspace())}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>New Report</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="top" className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 space-y-6">
        {/* Workspace Title & Report Mode Switcher */}
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-5">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 text-balance">
              {reportMode === 'issuances'
                ? 'Issuances Reconciliation (Last Month)'
                : 'Renewals Reconciliation (Next Month)'}
            </h1>
            <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
              {reportMode === 'issuances'
                ? 'Compare your monthly issued policies against insurance company Excel and PDF statements to spot variances and missing records.'
                : 'Compare your upcoming renewals sheet against insurance company Excel and PDF renewal notices to catch premium or date mismatches.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 no-print">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setReportMode('issuances')}
                className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  reportMode === 'issuances'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Last Month Issuances{issuancesCount > 0 ? ` (${issuancesCount})` : ''}
              </button>
              <button
                type="button"
                onClick={() => setReportMode('renewals')}
                className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  reportMode === 'renewals'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Next Month Renewals{renewalsCount > 0 ? ` (${renewalsCount})` : ''}
              </button>
            </div>

            {(active.mineSources.length > 0 || active.insurerSources.length > 0) && (
              <button
                type="button"
                onClick={() => updateActiveWorkspace(() => createInitialWorkspace())}
                className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Clear Tab</span>
              </button>
            )}
          </div>
        </div>

        {/* 2-Column Data Input Workspace */}
        <div id="sources-section" className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch no-print">
          <SourceUploader
            title="1. My Records"
            subtitle={
              reportMode === 'issuances'
                ? 'Paste rows directly from your Google Sheet or upload an exported Excel/CSV file.'
                : 'Paste upcoming renewals from your Google Sheet or upload an Excel/CSV file.'
            }
            role="mine"
            reportMode={reportMode}
            sources={active.mineSources}
            onAddSources={handleAddMineSources}
            onUpdateSource={handleUpdateMineSource}
            onRemoveSource={handleRemoveMineSource}
          />

          <SourceUploader
            title="2. Insurance Company Statements"
            subtitle="Upload multiple Excel and PDF files from your insurance carriers together."
            role="insurer"
            reportMode={reportMode}
            sources={active.insurerSources}
            onAddSources={handleAddInsurerSources}
            onUpdateSource={handleUpdateInsurerSource}
            onRemoveSource={handleRemoveInsurerSource}
          />
        </div>

        {/* Column Mapping & Options */}
        {(active.mineSources.length > 0 || active.insurerSources.length > 0) && (
          <div className="no-print">
            <ColumnMappingPanel
              reportMode={reportMode}
              mineHeaders={mineHeaders}
              insurerHeaders={insurerHeaders}
              mineMapping={active.mineMapping}
              insurerMapping={active.insurerMapping}
              onChangeMineMapping={(next) =>
                updateActiveWorkspace((prev) => ({ ...prev, mineMapping: next }))
              }
              onChangeInsurerMapping={(next) =>
                updateActiveWorkspace((prev) => ({ ...prev, insurerMapping: next }))
              }
              options={active.options}
              onChangeOptions={(next) =>
                updateActiveWorkspace((prev) => ({ ...prev, options: next }))
              }
            />
          </div>
        )}

        {/* Results Dashboard & Table */}
        <ResultsPanel
          reportMode={reportMode}
          items={items}
          hasBothSides={hasBothSides}
        />
      </main>
    </div>
  );
}
