import * as XLSX from 'xlsx';
import type { ColumnMapping, ParsedPdfApiResponse, ReportMode, UploadedSource } from '../types/reconciliation';

const ARABIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function arabicToEnglishDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch);
}

export function parseNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (value === null || value === undefined) return null;
  let str = arabicToEnglishDigits(String(value)).trim();
  if (!str || str === '-' || str === '--' || str.toLowerCase() === 'n/a') return null;

  const isNegativeParen = /^\(.*\)$/.test(str);
  if (isNegativeParen) {
    str = str.slice(1, -1);
  }

  str = str.replace(/[^\d.,-]/g, '');
  if (!str) return null;

  const commaCount = (str.match(/,/g) || []).length;
  const dotCount = (str.match(/\./g) || []).length;

  if (commaCount > 0 && dotCount > 0) {
    if (str.lastIndexOf(',') > str.lastIndexOf('.')) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  } else if (commaCount > 1) {
    str = str.replace(/,/g, '');
  } else if (commaCount === 1 && dotCount === 0) {
    const afterComma = str.split(',')[1] ?? '';
    str = afterComma.length === 3 ? str.replace(',', '') : str.replace(',', '.');
  }

  const parsed = Number(str);
  if (!Number.isFinite(parsed)) return null;
  return isNegativeParen ? -Math.abs(parsed) : parsed;
}

export function normalizePolicyNumber(value: unknown): { norm: string; noZeros: string } {
  const raw = arabicToEnglishDigits(String(value ?? '')).trim().toUpperCase();
  const norm = raw.replace(/[\s\-_/.\\()]+/g, '');
  const noZeros = norm.replace(/^0+/, '') || norm;
  return { norm, noZeros };
}

export function normalizeArabicName(value: unknown): string {
  return arabicToEnglishDigits(String(value ?? ''))
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCompanyName(value: unknown): string {
  return normalizeArabicName(value)
    .replace(/\b(insurance|ins|co|company|egypt|misr|for|al|el)\b/g, (m) => m)
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeDateString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' && value > 25000 && value < 70000) {
    const date = XLSX.SSF.parse_date_code(value);
    if (date) {
      const m = String(date.m).padStart(2, '0');
      const d = String(date.d).padStart(2, '0');
      return `${date.y}-${m}-${d}`;
    }
  }

  const str = arabicToEnglishDigits(String(value)).trim();
  if (!str) return '';

  const ymd = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }

  const dmy = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (dmy) {
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    const p2 = Number(dmy[2]);
    const month = p2 > 12 ? dmy[1] : dmy[2];
    const day = p2 > 12 ? dmy[2] : dmy[1];
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }

  return str.toLowerCase();
}

function detectHeaderRowIndex(matrix: unknown[][]): number {
  let bestIdx = 0;
  let bestScore = -1;

  const limit = Math.min(matrix.length, 20);
  const headerKeywords = [
    'وثيقة',
    'بوليصة',
    'عميل',
    'المؤمن',
    'شركة',
    'قسط',
    'تاريخ',
    'عمولة',
    'policy',
    'client',
    'insured',
    'company',
    'insurer',
    'carrier',
    'premium',
    'date',
    'amount',
    'name',
  ];

  for (let i = 0; i < limit; i++) {
    const row = matrix[i] || [];
    const nonEmptyCells = row.filter((c) => String(c ?? '').trim() !== '');
    if (nonEmptyCells.length < 2) continue;

    let keywordMatches = 0;
    let stringCells = 0;
    for (const cell of nonEmptyCells) {
      const text = String(cell).trim().toLowerCase();
      if (Number.isNaN(Number(arabicToEnglishDigits(text)))) {
        stringCells++;
      }
      if (headerKeywords.some((kw) => text.includes(kw))) {
        keywordMatches += 3;
      }
    }

    const score = nonEmptyCells.length + stringCells + keywordMatches;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

function matrixToHeadersAndRows(matrix: unknown[][]): {
  headers: string[];
  rows: Record<string, string | number>[];
} {
  if (matrix.length === 0) {
    return { headers: [], rows: [] };
  }

  const headerIdx = detectHeaderRowIndex(matrix);
  const rawHeaderRow = matrix[headerIdx] || [];
  const usedHeaders = new Map<string, number>();

  const headers = rawHeaderRow.map((cell, idx) => {
    let base = String(cell ?? '').trim();
    if (!base) base = `Column_${idx + 1}`;
    const count = usedHeaders.get(base) || 0;
    usedHeaders.set(base, count + 1);
    return count > 0 ? `${base} (${count + 1})` : base;
  });

  const rows: Record<string, string | number>[] = [];

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const rowCells = matrix[r] || [];
    const rowObj: Record<string, string | number> = {};
    let hasValue = false;

    headers.forEach((header, idx) => {
      const rawVal = rowCells[idx];
      if (rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== '') {
        hasValue = true;
        rowObj[header] = typeof rawVal === 'number' ? rawVal : String(rawVal).trim();
      } else {
        rowObj[header] = '';
      }
    });

    if (!hasValue) continue;

    const joined = Object.values(rowObj)
      .slice(0, 3)
      .map((v) => String(v).trim().toLowerCase())
      .join(' ');
    if (/^(total|grand total|subtotal|الإجمالي|الاجمالي|المجموع|إجمالي عام)$/i.test(joined.trim())) {
      continue;
    }

    rows.push(rowObj);
  }

  const activeHeaders = headers.filter((h) => rows.some((row) => String(row[h] ?? '').trim() !== ''));

  return {
    headers: activeHeaders.length > 0 ? activeHeaders : headers,
    rows,
  };
}

export async function parseExcelBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  requestedSheet?: string,
  existingId?: string,
  existingCompanyName?: string
): Promise<UploadedSource> {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
  const sheetNames = workbook.SheetNames;
  if (sheetNames.length === 0) {
    throw new Error(`File "${fileName}" contains no worksheets.`);
  }

  const selectedSheet =
    requestedSheet && sheetNames.includes(requestedSheet) ? requestedSheet : sheetNames[0];
  const sheet = workbook.Sheets[selectedSheet];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
  });

  const { headers, rows } = matrixToHeadersAndRows(matrix);

  return {
    id: existingId || `${fileName}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fileName,
    kind: 'excel',
    headers,
    rows,
    sheetNames,
    selectedSheet,
    rawBuffer: buffer,
    companyName: existingCompanyName,
  };
}

export async function parseExcelFile(file: File): Promise<UploadedSource> {
  const buffer = await file.arrayBuffer();
  return parseExcelBuffer(buffer, file.name);
}

export function parsePastedSpreadsheet(rawText: string, label = 'Pasted Google Sheets Data'): UploadedSource {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('No data was pasted.');
  }

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim() !== '');
  const usesTab = lines[0].includes('\t');
  const matrix: string[][] = lines.map((line) => {
    if (usesTab) {
      return line.split('\t').map((cell) => cell.trim());
    }
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  });

  const { headers, rows } = matrixToHeadersAndRows(matrix);
  if (rows.length === 0) {
    throw new Error('No valid data rows found. Make sure you copy column headers along with the rows from Google Sheets.');
  }

  return {
    id: `paste-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fileName: label,
    kind: 'paste',
    headers,
    rows,
  };
}

export function pdfResponseToSource(payload: ParsedPdfApiResponse): UploadedSource {
  const headers = [
    'Policy Number',
    'Endorsement Number',
    'Client Name',
    'Insurance Company',
    'Net Premium',
    'Gross Premium',
    'Commission',
    'Issue Date',
    'Expiry / Renewal Date',
    'Insurance Type',
    'Details',
    'Notes',
  ];

  const rows: Record<string, string | number>[] = payload.rows.map((r) => ({
    'Policy Number': r.policyNumber || '',
    'Endorsement Number': r.endorsementNumber || '',
    'Client Name': r.clientName || '',
    'Insurance Company': r.insuranceCompany || payload.companyName || '',
    'Net Premium': r.netPremium ?? '',
    'Gross Premium': r.grossPremium ?? '',
    'Commission': r.commission ?? '',
    'Issue Date': r.issueDate || '',
    'Expiry / Renewal Date': r.expiryDate || '',
    'Insurance Type': r.insuranceType || '',
    'Details': r.vehicleOrDetails || '',
    'Notes': r.notes || '',
  }));

  const activeHeaders = headers.filter((h) => rows.some((row) => String(row[h] ?? '').trim() !== ''));

  return {
    id: `pdf-${payload.fileName}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fileName: payload.fileName,
    kind: 'pdf',
    headers: activeHeaders.length > 0 ? activeHeaders : headers,
    rows,
    companyName: payload.companyName,
    statementPeriod: payload.statementPeriod,
    currency: payload.currency,
  };
}

export function autoDetectMapping(headers: string[], mode: ReportMode): ColumnMapping {
  const lowerHeaders = headers.map((h) => ({ raw: h, norm: h.trim().toLowerCase() }));

  const findBest = (patterns: string[], exclude: string[] = []): string => {
    for (const pattern of patterns) {
      const match = lowerHeaders.find(
        (h) => !exclude.includes(h.raw) && h.norm.includes(pattern)
      );
      if (match) return match.raw;
    }
    return '';
  };

  const policyNumber = findBest([
    'policy number',
    'policy no',
    'policy #',
    'policy_no',
    'policy',
    'pol no',
    'certificate',
    'رقم الوثيقة',
    'رقم البوليصة',
    'الوثيقة',
    'الوثيقه',
    'بوليصة',
    'وثيقه',
  ]);

  const clientName = findBest(
    [
      'client name',
      'insured name',
      'insured',
      'client',
      'customer',
      'holder',
      'subscriber',
      'اسم العميل',
      'المؤمن له',
      'اسم المؤمن',
      'العميل',
      'المستفيد',
      'الاسم',
      'name',
    ],
    [policyNumber]
  );

  const insuranceCompany = findBest(
    [
      'insurance company',
      'insurer',
      'carrier',
      'underwriter',
      'provider',
      'company',
      'شركة التأمين',
      'شركة التامين',
      'اسم الشركة',
      'الشركة',
      'شركة',
    ],
    [policyNumber, clientName]
  );

  const amount = findBest(
    [
      'net premium',
      'gross premium',
      'total premium',
      'premium',
      'amount',
      'net',
      'total',
      'القسط الصافي',
      'صافي القسط',
      'إجمالي القسط',
      'اجمالي القسط',
      'القسط',
      'المبلغ',
      'الصافي',
      'الإجمالي',
    ],
    [policyNumber, clientName, insuranceCompany]
  );

  const datePatterns =
    mode === 'renewals'
      ? [
          'expiry date',
          'renewal date',
          'end date',
          'due date',
          'expiry',
          'renewal',
          'تاريخ التجديد',
          'تاريخ الانتهاء',
          'تاريخ الاستحقاق',
          'الانتهاء',
          'التجديد',
          'نهاية',
          'تاريخ',
          'date',
        ]
      : [
          'issue date',
          'effective date',
          'start date',
          'inception',
          'issued',
          'تاريخ الإصدار',
          'تاريخ الاصدار',
          'تاريخ السريان',
          'الإصدار',
          'الاصدار',
          'بداية',
          'تاريخ',
          'date',
        ];

  const date = findBest(datePatterns, [policyNumber, clientName, insuranceCompany, amount]);

  const commission = findBest(
    ['commission', 'comm', 'brokerage', 'العمولة', 'عمولة', 'السمسرة'],
    [policyNumber, clientName, insuranceCompany, amount, date]
  );

  const details = findBest(
    [
      'details',
      'vehicle',
      'chassis',
      'plate',
      'insurance type',
      'lob',
      'type',
      'notes',
      'التفاصيل',
      'الشاسيه',
      'اللوحة',
      'السيارة',
      'نوع التأمين',
      'الفرع',
      'ملاحظات',
    ],
    [policyNumber, clientName, insuranceCompany, amount, date, commission]
  );

  return {
    policyNumber,
    clientName,
    insuranceCompany,
    amount,
    date,
    commission,
    details,
  };
}
