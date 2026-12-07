export type ReportMode = 'issuances' | 'renewals';

export type SourceFileKind = 'excel' | 'pdf' | 'paste';

export interface UploadedSource {
  id: string;
  fileName: string;
  kind: SourceFileKind;
  headers: string[];
  rows: Record<string, string | number>[];
  sheetNames?: string[];
  selectedSheet?: string;
  rawBuffer?: ArrayBuffer;
  companyName?: string;
  statementPeriod?: string;
  currency?: string;
}

export interface ColumnMapping {
  policyNumber: string;
  clientName: string;
  insuranceCompany: string;
  amount: string;
  date: string;
  commission: string;
  details: string;
}

export interface NormalizedRecord {
  id: string;
  sourceName: string;
  policyNumberRaw: string;
  policyNumberNorm: string;
  policyNumberNoZeros: string;
  clientNameRaw: string;
  clientNameNorm: string;
  insuranceCompanyRaw: string;
  insuranceCompanyNorm: string;
  amount: number | null;
  dateRaw: string;
  dateNorm: string;
  commission: number | null;
  details: string;
  original: Record<string, string | number>;
}

export type ReconciliationStatus = 'matched' | 'discrepancy' | 'only_mine' | 'only_insurer';

export type MatchMethod = 'policy_exact' | 'policy_no_zeros' | 'client_suggested' | 'none';

export interface ReconciliationItem {
  id: string;
  status: ReconciliationStatus;
  matchMethod: MatchMethod;
  mine?: NormalizedRecord;
  insurer?: NormalizedRecord;
  insuranceCompany: string;
  amountDiff: number | null;
  dateDiffers: boolean;
  reasons: string[];
}

export interface ReconciliationSummary {
  totalMine: number;
  totalInsurer: number;
  matchedCount: number;
  discrepancyCount: number;
  onlyMineCount: number;
  onlyInsurerCount: number;
  totalMineAmount: number;
  totalInsurerAmount: number;
  netVariance: number;
}

export interface ReconciliationOptions {
  amountTolerance: number;
  ignoreLeadingZeros: boolean;
  enableClientFallback: boolean;
}

export interface ParsedPdfApiResponse {
  fileName: string;
  companyName: string;
  statementPeriod: string;
  currency: string;
  rows: Array<{
    policyNumber: string;
    endorsementNumber?: string;
    clientName: string;
    insuranceCompany?: string;
    netPremium?: number | null;
    grossPremium?: number | null;
    commission?: number | null;
    issueDate?: string;
    expiryDate?: string;
    insuranceType?: string;
    vehicleOrDetails?: string;
    notes?: string;
  }>;
  error?: string;
}
