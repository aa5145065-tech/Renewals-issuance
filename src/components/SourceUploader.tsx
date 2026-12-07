import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ClipboardPaste,
  FileSpreadsheet,
  FileText,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ParsedPdfApiResponse, ReportMode, UploadedSource } from '../types/reconciliation';
import {
  parseExcelBuffer,
  parseExcelFile,
  parsePastedSpreadsheet,
  pdfResponseToSource,
} from '../utils/parsers';

interface SourceUploaderProps {
  title: string;
  subtitle: string;
  role: 'mine' | 'insurer';
  reportMode: ReportMode;
  sources: UploadedSource[];
  onAddSources: (newSources: UploadedSource[]) => void;
  onUpdateSource: (updated: UploadedSource) => void;
  onRemoveSource: (id: string) => void;
}

interface PendingFile {
  id: string;
  name: string;
  status: 'processing' | 'error';
  errorMessage?: string;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file from disk.'));
    reader.readAsDataURL(file);
  });
}

export const SourceUploader: React.FC<SourceUploaderProps> = ({
  title,
  subtitle,
  role,
  reportMode,
  sources,
  onAddSources,
  onUpdateSource,
  onRemoveSource,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [inputTab, setInputTab] = useState<'file' | 'paste'>(role === 'mine' ? 'paste' : 'file');
  const [pasteText, setPasteText] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const added: UploadedSource[] = [];

    for (const file of files) {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      const tempId = `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      if (ext === 'pdf' || file.type === 'application/pdf') {
        setPendingFiles((prev) => [
          ...prev,
          { id: tempId, name: file.name, status: 'processing' },
        ]);
        try {
          const base64Data = await fileToBase64(file);
          const response = await fetch('/api/parse-pdf', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileName: file.name,
              mimeType: file.type || 'application/pdf',
              base64Data,
              reportType: reportMode,
            }),
          });
          const data = (await response.json()) as ParsedPdfApiResponse;
          if (!response.ok) {
            throw new Error(data.error || 'Failed to extract tables from PDF.');
          }
          const source = pdfResponseToSource(data);
          added.push(source);
          setPendingFiles((prev) => prev.filter((p) => p.id !== tempId));
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to parse PDF file.';
          setPendingFiles((prev) =>
            prev.map((p) => (p.id === tempId ? { ...p, status: 'error', errorMessage: msg } : p))
          );
        }
      } else if (['xlsx', 'xls', 'csv'].includes(ext)) {
        setPendingFiles((prev) => [
          ...prev,
          { id: tempId, name: file.name, status: 'processing' },
        ]);
        try {
          const parsed = await parseExcelFile(file);
          added.push(parsed);
          setPendingFiles((prev) => prev.filter((p) => p.id !== tempId));
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to read Excel file.';
          setPendingFiles((prev) =>
            prev.map((p) => (p.id === tempId ? { ...p, status: 'error', errorMessage: msg } : p))
          );
        }
      } else {
        setPendingFiles((prev) => [
          ...prev,
          {
            id: tempId,
            name: file.name,
            status: 'error',
            errorMessage: 'Unsupported file type. Upload Excel (.xlsx, .xls, .csv) or PDF.',
          },
        ]);
      }
    }

    if (added.length > 0) {
      onAddSources(added);
    }
  };

  const handlePasteSubmit = (rawValue?: string) => {
    const content = rawValue ?? pasteText;
    setPasteError(null);
    try {
      const label =
        role === 'mine'
          ? `Pasted Sheet (${reportMode === 'issuances' ? 'Issuances' : 'Renewals'})`
          : 'Pasted Insurer Statement';
      const parsed = parsePastedSpreadsheet(content, label);
      onAddSources([parsed]);
      setPasteText('');
    } catch (err) {
      setPasteError(err instanceof Error ? err.message : 'Failed to parse pasted data.');
    }
  };

  const handleSheetChange = async (source: UploadedSource, nextSheet: string) => {
    if (!source.rawBuffer) return;
    try {
      const updated = await parseExcelBuffer(
        source.rawBuffer,
        source.fileName,
        nextSheet,
        source.id,
        source.companyName
      );
      onUpdateSource(updated);
    } catch (err) {
      console.error('Failed to switch sheet:', err);
    }
  };

  const totalRows = sources.reduce((sum, s) => sum + s.rows.length, 0);

  return (
    <section className="flex flex-col justify-between bg-white border border-slate-200 rounded-xl p-6">
      <div>
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
            <p className="text-sm text-slate-600 mt-1">{subtitle}</p>
          </div>
          {sources.length > 0 && (
            <div className="text-xs text-slate-500 tabular-nums whitespace-nowrap shrink-0 pt-1">
              {sources.length} {sources.length === 1 ? 'source' : 'sources'} · {totalRows} rows
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg mb-4 w-fit">
          {role === 'mine' ? (
            <>
              <button
                type="button"
                onClick={() => setInputTab('paste')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  inputTab === 'paste'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>Paste from Google Sheets</span>
              </button>
              <button
                type="button"
                onClick={() => setInputTab('file')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  inputTab === 'file'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Excel or PDF</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setInputTab('file')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  inputTab === 'file'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Excel & PDF Files</span>
              </button>
              <button
                type="button"
                onClick={() => setInputTab('paste')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  inputTab === 'paste'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>Paste Table</span>
              </button>
            </>
          )}
        </div>

        {inputTab === 'paste' ? (
          <div className="space-y-3">
            <textarea
              value={pasteText}
              onChange={(e) => {
                setPasteText(e.target.value);
                setPasteError(null);
              }}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData('text');
                if (pasted && pasted.includes('\t') && pasted.includes('\n')) {
                  e.preventDefault();
                  handlePasteSubmit(pasted);
                }
              }}
              rows={5}
              placeholder="Select rows with headers in Google Sheets, press Ctrl+C, and paste here (Ctrl+V) to parse immediately..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />
            {pasteError && (
              <div className="flex items-center gap-2 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{pasteError}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Processed locally in your browser; no account access required.
              </span>
              <button
                type="button"
                disabled={!pasteText.trim()}
                onClick={() => handlePasteSubmit()}
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
              >
                Load Pasted Data
              </button>
            </div>
          </div>
        ) : (
          <div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".xlsx,.xls,.csv,.pdf"
              onChange={(e) => {
                if (e.target.files) {
                  void handleFiles(e.target.files);
                  e.target.value = '';
                }
              }}
              className="hidden"
            />
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (e.dataTransfer.files) {
                  void handleFiles(e.dataTransfer.files);
                }
              }}
              className={`border border-dashed rounded-lg px-5 py-7 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-teal-700 bg-teal-50/50'
                  : 'border-slate-300 bg-slate-50/60 hover:border-slate-400 hover:bg-slate-50'
              }`}
            >
              <Upload className="w-6 h-6 text-slate-500 mx-auto mb-2.5" />
              <p className="text-sm font-medium text-slate-800">
                Drag & drop files here or click to browse
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {role === 'insurer'
                  ? 'Supports batch upload: mixed Excel (.xlsx, .xls, .csv) and PDF statements'
                  : 'Supports Excel / CSV exported from Google Sheets or PDF files'}
              </p>
            </div>
          </div>
        )}

        {pendingFiles.length > 0 && (
          <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
            {pendingFiles.map((item) => (
              <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {item.status === 'processing' ? (
                    <Loader2 className="w-4 h-4 text-teal-700 animate-spin shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-800 truncate">{item.name}</p>
                    <p
                      className={`text-xs ${
                        item.status === 'error' ? 'text-red-600' : 'text-slate-500'
                      }`}
                    >
                      {item.status === 'processing'
                        ? 'Extracting tables and policy rows...'
                        : item.errorMessage}
                    </p>
                  </div>
                </div>
                {item.status === 'error' && (
                  <button
                    type="button"
                    onClick={() =>
                      setPendingFiles((prev) => prev.filter((p) => p.id !== item.id))
                    }
                    className="text-xs text-slate-500 hover:text-slate-800 shrink-0"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {sources.length > 0 && (
        <div className="mt-5 pt-4 border-t border-slate-200 divide-y divide-slate-100">
          {sources.map((src) => (
            <div key={src.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {src.kind === 'pdf' ? (
                  <FileText className="w-4 h-4 text-slate-600 shrink-0" />
                ) : (
                  <FileSpreadsheet className="w-4 h-4 text-teal-700 shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">{src.fileName}</p>
                  <div className="flex items-center flex-wrap gap-x-2 text-xs text-slate-500 tabular-nums">
                    <span>
                      {src.kind === 'pdf' ? 'PDF' : src.kind === 'paste' ? 'Pasted' : 'Excel'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{src.rows.length} rows</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {role === 'insurer' && (
                  <input
                    type="text"
                    value={src.companyName ?? ''}
                    onChange={(e) =>
                      onUpdateSource({ ...src, companyName: e.target.value })
                    }
                    placeholder="Insurer name (optional)"
                    aria-label={`Insurer name for ${src.fileName}`}
                    className="w-36 text-xs border border-slate-200 rounded-md px-2 py-1 bg-slate-50/70 text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                  />
                )}
                {src.sheetNames && src.sheetNames.length > 1 && (
                  <select
                    aria-label="Select worksheet"
                    value={src.selectedSheet}
                    onChange={(e) => void handleSheetChange(src, e.target.value)}
                    className="text-xs border border-slate-200 rounded-md px-2 py-1 bg-white text-slate-700 focus:outline-none focus:border-teal-700"
                  >
                    {src.sheetNames.map((sheet) => (
                      <option key={sheet} value={sheet}>
                        {sheet}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => onRemoveSource(src.id)}
                  aria-label={`Remove ${src.fileName}`}
                  className="p-1.5 text-slate-400 hover:text-red-600 rounded-md transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
