import React from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { ColumnMapping, ReconciliationOptions, ReportMode } from '../types/reconciliation';

interface ColumnMappingPanelProps {
  reportMode: ReportMode;
  mineHeaders: string[];
  insurerHeaders: string[];
  mineMapping: ColumnMapping;
  insurerMapping: ColumnMapping;
  onChangeMineMapping: (next: ColumnMapping) => void;
  onChangeInsurerMapping: (next: ColumnMapping) => void;
  options: ReconciliationOptions;
  onChangeOptions: (next: ReconciliationOptions) => void;
}

interface FieldRow {
  key: keyof ColumnMapping;
  label: string;
  required?: boolean;
}

export const ColumnMappingPanel: React.FC<ColumnMappingPanelProps> = ({
  reportMode,
  mineHeaders,
  insurerHeaders,
  mineMapping,
  insurerMapping,
  onChangeMineMapping,
  onChangeInsurerMapping,
  options,
  onChangeOptions,
}) => {
  const fields: FieldRow[] = [
    { key: 'policyNumber', label: 'Policy Number', required: true },
    { key: 'clientName', label: 'Client / Insured Name' },
    { key: 'insuranceCompany', label: 'Insurance Company' },
    { key: 'amount', label: 'Premium (Net or Gross)' },
    {
      key: 'date',
      label: reportMode === 'renewals' ? 'Renewal / Expiry Date' : 'Issue Date',
    },
    { key: 'commission', label: 'Commission (Optional)' },
  ];

  const renderSelect = (
    value: string,
    headers: string[],
    onChange: (val: string) => void,
    disabled: boolean
  ) => (
    <select
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white text-slate-900 disabled:bg-slate-50 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
    >
      <option value="">— Not mapped —</option>
      {headers.map((header) => (
        <option key={header} value={header}>
          {header}
        </option>
      ))}
    </select>
  );

  return (
    <section id="mapping-section" className="bg-white border border-slate-200 rounded-xl p-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="flex items-center gap-2.5">
          <SlidersHorizontal className="w-5 h-5 text-teal-700 shrink-0" />
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Column Mapping & Matching Rules
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Columns are auto-detected from your files. Adjust any mapping or tolerance below.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
          <label className="flex items-center gap-2">
            <span>Amount Tolerance:</span>
            <select
              value={options.amountTolerance}
              onChange={(e) =>
                onChangeOptions({ ...options, amountTolerance: Number(e.target.value) })
              }
              className="border border-slate-200 rounded-md px-2 py-1 bg-white text-slate-900 tabular-nums focus:outline-none focus:border-teal-700"
            >
              <option value={0}>0 (Exact)</option>
              <option value={1}>± 1.00</option>
              <option value={5}>± 5.00</option>
              <option value={10}>± 10.00</option>
            </select>
          </label>

          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={options.ignoreLeadingZeros}
              onChange={(e) =>
                onChangeOptions({ ...options, ignoreLeadingZeros: e.target.checked })
              }
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>Ignore leading zeros in policy #</span>
          </label>

          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={options.enableClientFallback}
              onChange={(e) =>
                onChangeOptions({ ...options, enableClientFallback: e.target.checked })
              }
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>Suggest client name match</span>
          </label>
        </div>
      </div>

      <div className="mt-5 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
              <th className="pb-3 pr-4 w-1/4">Target Field</th>
              <th className="pb-3 px-4 w-3/8">My Records Column</th>
              <th className="pb-3 pl-4 w-3/8">Insurer Files Column</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {fields.map((field) => (
              <tr key={field.key}>
                <td className="py-3 pr-4 text-sm font-medium text-slate-800 whitespace-nowrap">
                  {field.label}
                  {field.required && <span className="text-red-600 ml-1">*</span>}
                </td>
                <td className="py-3 px-4">
                  {renderSelect(
                    mineMapping[field.key],
                    mineHeaders,
                    (val) => onChangeMineMapping({ ...mineMapping, [field.key]: val }),
                    mineHeaders.length === 0
                  )}
                </td>
                <td className="py-3 pl-4">
                  {renderSelect(
                    insurerMapping[field.key],
                    insurerHeaders,
                    (val) => onChangeInsurerMapping({ ...insurerMapping, [field.key]: val }),
                    insurerHeaders.length === 0
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
