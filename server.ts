import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

interface ParsedPdfRow {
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
}

interface ParsedPdfPayload {
  companyName?: string;
  statementPeriod?: string;
  currency?: string;
  rows: ParsedPdfRow[];
}

const pdfResponseSchema = {
  type: Type.OBJECT,
  properties: {
    companyName: {
      type: Type.STRING,
      description: 'The insurance company / carrier name shown in the document header, if present.',
    },
    statementPeriod: {
      type: Type.STRING,
      description: 'The statement month or period mentioned in the report, if present.',
    },
    currency: {
      type: Type.STRING,
      description: 'Currency code such as EGP, SAR, USD, or AED if present.',
    },
    rows: {
      type: Type.ARRAY,
      description: 'All extracted policy rows from the tables in the PDF.',
      items: {
        type: Type.OBJECT,
        properties: {
          policyNumber: {
            type: Type.STRING,
            description: 'Policy or certificate number as shown in the table.',
          },
          endorsementNumber: {
            type: Type.STRING,
            description: 'Endorsement number if present.',
          },
          clientName: {
            type: Type.STRING,
            description: 'Client or insured name.',
          },
          insuranceCompany: {
            type: Type.STRING,
            description: 'Insurance company name for this row if specified, or document header company.',
          },
          netPremium: {
            type: Type.NUMBER,
            description: 'Net premium as a plain number without commas or currency symbols.',
          },
          grossPremium: {
            type: Type.NUMBER,
            description: 'Gross / total premium as a plain number without commas or currency symbols.',
          },
          commission: {
            type: Type.NUMBER,
            description: 'Commission amount as a plain number if present.',
          },
          issueDate: {
            type: Type.STRING,
            description: 'Issue or effective date (prefer YYYY-MM-DD format if unambiguous).',
          },
          expiryDate: {
            type: Type.STRING,
            description: 'Expiry or renewal date (prefer YYYY-MM-DD format if unambiguous).',
          },
          insuranceType: {
            type: Type.STRING,
            description: 'Line of business (Motor, Medical, Property, Life, etc.) if present.',
          },
          vehicleOrDetails: {
            type: Type.STRING,
            description: 'Additional details such as chassis number, plate number, or coverage info.',
          },
          notes: {
            type: Type.STRING,
            description: 'Any extra row remarks.',
          },
        },
        required: ['policyNumber', 'clientName'],
      },
    },
  },
  required: ['rows'],
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '35mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/parse-pdf', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'Gemini API key is not configured on the server.',
        });
        return;
      }

      const { fileName, mimeType, base64Data, reportType } = req.body as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
        reportType?: 'issuances' | 'renewals';
      };

      if (!base64Data || typeof base64Data !== 'string') {
        res.status(400).json({ error: 'Missing or invalid PDF file payload.' });
        return;
      }

      const allowedMimeTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
      const effectiveMime = mimeType && allowedMimeTypes.includes(mimeType) ? mimeType : 'application/pdf';

      const contextHint =
        reportType === 'renewals'
          ? 'This statement is an upcoming month insurance renewals notice.'
          : 'This statement is a previous month insurance issuances statement.';

      const prompt = [
        'You are an insurance operations and accounting specialist. Extract every policy row accurately from the attached insurance company statement (which may be in English, Arabic, or bilingual).',
        contextHint,
        `File name: ${fileName || 'statement.pdf'}`,
        'Rules:',
        '1. Extract all policy rows across every page without truncating or skipping.',
        '2. Exclude summary/grand-total footer rows; return only actual policy records.',
        '3. Convert Eastern Arabic numerals (٠١٢٣٤٥٦٧٨٩) to Western digits (0123456789) in policy numbers and numeric fields.',
        '4. Identify the insurance company name from the document letterhead/header if visible and include it in companyName (and row insuranceCompany if applicable).',
        '5. If only one premium column is shown without specifying net vs gross, put it in netPremium.',
        '6. Preserve exact policy numbers and client names without guessing.',
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: effectiveMime,
                data: base64Data,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: pdfResponseSchema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as ParsedPdfPayload;

      if (!parsed || !Array.isArray(parsed.rows)) {
        res.status(502).json({ error: 'Could not extract structured policy tables from the PDF.' });
        return;
      }

      res.json({
        fileName: fileName || 'statement.pdf',
        companyName: parsed.companyName || '',
        statementPeriod: parsed.statementPeriod || '',
        currency: parsed.currency || 'EGP',
        rows: parsed.rows,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unexpected error while processing PDF';
      console.error('Error parsing PDF:', err);
      res.status(500).json({
        error: `Failed to parse PDF file: ${message}`,
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
