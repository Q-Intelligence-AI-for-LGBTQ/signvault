import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { PDFPage, PDFFont } from 'pdf-lib';
export { convertDocxToPdf } from './docxConverter';
import type {
  AuditEvent,
  Envelope,
  Recipient,
  SignatureField,
  TemplateId,
} from '../types/signing';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

const RAW_CHUNK_SIZE = 330_000; // ~440k base64 chars, safely under 700k Firestore rule limit

export function sanitizeWinAnsi(text: string): string {
  return (text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

export async function computeSha256(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const hashBuffer = await crypto.subtle.digest('SHA-256', copy.buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function bytesToBase64Chunks(bytes: Uint8Array): string[] {
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += RAW_CHUNK_SIZE) {
    const slice = bytes.subarray(offset, offset + RAW_CHUNK_SIZE);
    let binary = '';
    const subBlock = 0x8000;
    for (let i = 0; i < slice.length; i += subBlock) {
      const part = slice.subarray(i, i + subBlock);
      binary += String.fromCharCode(...part);
    }
    chunks.push(btoa(binary));
  }
  return chunks;
}

export function base64ChunksToBytes(chunks: string[]): Uint8Array {
  const decodedParts = chunks.map((b64) => {
    const binary = atob(b64);
    const arr = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      arr[i] = binary.charCodeAt(i);
    }
    return arr;
  });
  const totalLength = decodedParts.reduce((sum, arr) => sum + arr.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of decodedParts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

export async function loadPdfDocument(bytes: Uint8Array) {
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
  return loadingTask.promise;
}

export async function getPdfPageCount(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPageCount();
}

export function triggerPdfDownload(bytes: Uint8Array, filename: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const clean = sanitizeWinAnsi(text);
  const words = clean.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

export async function generateTemplatePdf(
  templateId: TemplateId,
): Promise<{ title: string; bytes: Uint8Array }> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const cobalt = rgb(0.114, 0.306, 0.847);
  const slate900 = rgb(0.059, 0.09, 0.165);
  const slate600 = rgb(0.278, 0.333, 0.412);
  const borderGray = rgb(0.886, 0.91, 0.941);

  const templates: Record<
    TemplateId,
    {
      title: string;
      subtitle: string;
      sections: { heading: string; body: string }[];
    }
  > = {
    nda: {
      title: 'Mutual Non-Disclosure Agreement',
      subtitle: 'CONFIDENTIALITY & PROPRIETARY INFORMATION PROTECTION',
      sections: [
        {
          heading: '1. Purpose and Scope',
          body: 'This Mutual Non-Disclosure Agreement ("Agreement") is entered into by the undersigned parties to facilitate confidential business, technical, and strategic evaluations. Each party may disclose certain non-public proprietary materials ("Confidential Information") solely for evaluating a potential commercial relationship.',
        },
        {
          heading: '2. Confidentiality Obligations',
          body: 'The receiving party shall hold all Confidential Information in strict confidence using at least the same degree of care it uses to protect its own proprietary data, and in no event less than reasonable care. Neither party shall disclose Confidential Information to third parties without prior written authorization.',
        },
        {
          heading: '3. Exclusions from Confidential Information',
          body: 'Confidential Information does not include information that becomes publicly available without breach of this Agreement, was lawfully known prior to disclosure, is independently developed without reference to disclosed materials, or is required to be disclosed by lawful court order.',
        },
        {
          heading: '4. Term and Survival',
          body: 'This Agreement remains effective for three (3) years from the date of execution. Confidentiality obligations with respect to trade secrets shall survive termination for so long as such information remains protected under applicable law.',
        },
        {
          heading: '5. Electronic Execution',
          body: 'The parties agree that this Agreement may be executed electronically and that electronic signatures flattened with cryptographic verification hashes carry full legal binding effect.',
        },
      ],
    },
    consulting: {
      title: 'Independent Consulting Services Agreement',
      subtitle: 'STATEMENT OF WORK, DELIVERABLES & INTELLECTUAL PROPERTY',
      sections: [
        {
          heading: '1. Engagement of Services',
          body: 'Client engages Consultant to perform advisory, design, and software engineering services as mutually agreed in writing. Consultant shall perform services diligently in accordance with prevailing professional industry standards.',
        },
        {
          heading: '2. Compensation and Invoicing',
          body: 'Client agrees to compensate Consultant at the agreed project milestone schedule within fifteen (15) business days of receiving an itemized invoice. Pre-approved reimbursable expenses shall be billed at actual cost.',
        },
        {
          heading: '3. Intellectual Property Assignment',
          body: 'Upon full payment of applicable fees, all custom deliverables, source code, and documentation created exclusively for Client under this engagement shall vest in Client as work made for hire.',
        },
        {
          heading: '4. Independent Contractor Status',
          body: 'Consultant acts solely as an independent contractor and not as an employee, partner, or agent of Client. Consultant retains full responsibility for applicable taxes, insurance, and statutory filings.',
        },
        {
          heading: '5. Execution & Counterparts',
          body: 'By signing below, the authorized representatives confirm acceptance of all terms set forth in this Agreement.',
        },
      ],
    },
    offer: {
      title: 'Executive Employment Offer Letter',
      subtitle: 'TERMS OF EMPLOYMENT, COMPENSATION & EQUITY GRANT',
      sections: [
        {
          heading: '1. Position and Reporting',
          body: 'We are pleased to extend this formal offer of full-time employment in a senior leadership capacity. You will report directly to the Executive Leadership Team and work collaboratively across product and engineering initiatives.',
        },
        {
          heading: '2. Base Compensation & Benefits',
          body: 'Your annualized base salary will be paid in accordance with standard semi-monthly payroll cycles, accompanied by comprehensive health coverage, retirement matching, and flexible paid time off.',
        },
        {
          heading: '3. Equity Participation',
          body: 'Subject to formal Board approval, you will be recommended to receive an incentive equity grant vesting over a four-year schedule with a standard one-year cliff from your official start date.',
        },
        {
          heading: '4. Confidentiality & At-Will Relationship',
          body: 'Employment remains at-will and is contingent upon execution of our standard proprietary inventions and confidentiality policy prior to onboarding.',
        },
      ],
    },
  };

  const tpl = templates[templateId];
  const page = pdfDoc.addPage([612, 792]);
  const margin = 54;
  let y = 738;

  // Header accent rule
  page.drawRectangle({ x: margin, y: y + 14, width: 504, height: 3, color: cobalt });
  page.drawText(tpl.title, { x: margin, y: y - 10, size: 20, font: fontBold, color: slate900 });
  y -= 28;
  page.drawText(tpl.subtitle, { x: margin, y, size: 9, font: fontBold, color: cobalt });
  y -= 22;
  page.drawLine({
    start: { x: margin, y },
    end: { x: 558, y },
    thickness: 1,
    color: borderGray,
  });
  y -= 24;

  for (const sec of tpl.sections) {
    page.drawText(sec.heading, { x: margin, y, size: 11.5, font: fontBold, color: slate900 });
    y -= 16;
    const lines = wrapText(sec.body, fontRegular, 10, 504);
    for (const line of lines) {
      page.drawText(line, { x: margin, y, size: 10, font: fontRegular, color: slate600 });
      y -= 14.5;
    }
    y -= 10;
  }

  // Signature block box at bottom of page
  const sigBoxY = 92;
  page.drawRectangle({
    x: margin,
    y: sigBoxY,
    width: 504,
    height: 116,
    borderColor: borderGray,
    borderWidth: 1,
    color: rgb(0.984, 0.99, 0.996),
  });
  page.drawText('EXECUTION & ACCEPTANCE', {
    x: margin + 16,
    y: sigBoxY + 94,
    size: 9,
    font: fontBold,
    color: cobalt,
  });
  page.drawText('Authorized Signature:', {
    x: margin + 16,
    y: sigBoxY + 66,
    size: 9,
    font: fontBold,
    color: slate600,
  });
  page.drawLine({
    start: { x: margin + 16, y: sigBoxY + 26 },
    end: { x: margin + 260, y: sigBoxY + 26 },
    thickness: 1,
    color: slate600,
  });
  page.drawText('Date Signed:', {
    x: margin + 300,
    y: sigBoxY + 66,
    size: 9,
    font: fontBold,
    color: slate600,
  });
  page.drawLine({
    start: { x: margin + 300, y: sigBoxY + 26 },
    end: { x: margin + 480, y: sigBoxY + 26 },
    thickness: 1,
    color: slate600,
  });

  const bytes = await pdfDoc.save();
  return { title: tpl.title, bytes };
}

function drawAuditHeader(
  page: PDFPage,
  fontBold: PDFFont,
  fontRegular: PDFFont,
  envelope: Envelope,
  pageNumber: number,
) {
  const cobalt = rgb(0.114, 0.306, 0.847);
  const white = rgb(1, 1, 1);
  const slate900 = rgb(0.059, 0.09, 0.165);
  const slate500 = rgb(0.392, 0.455, 0.545);

  page.drawRectangle({ x: 0, y: 726, width: 612, height: 66, color: cobalt });
  page.drawText('SIGNVAULT  |  CERTIFICATE OF COMPLETION', {
    x: 40,
    y: 758,
    size: 13,
    font: fontBold,
    color: white,
  });
  page.drawText(`Cryptographic Audit Trail & Execution Summary  (Certificate Page ${pageNumber})`, {
    x: 40,
    y: 740,
    size: 9,
    font: fontRegular,
    color: rgb(0.859, 0.918, 0.996),
  });

  page.drawText(sanitizeWinAnsi(envelope.title), {
    x: 40,
    y: 702,
    size: 14,
    font: fontBold,
    color: slate900,
  });
  page.drawText(`Envelope ID: ${sanitizeWinAnsi(envelope.id)}`, {
    x: 40,
    y: 686,
    size: 8.5,
    font: fontRegular,
    color: slate500,
  });
}

export async function sealAndFlattenPdf(params: {
  sourceBytes: Uint8Array;
  envelope: Envelope;
  fields: SignatureField[];
  recipients: Recipient[];
  auditEvents: AuditEvent[];
}): Promise<{
  finalPdfBytes: Uint8Array;
  signedContentSha256: string;
  finalSealedSha256: string;
}> {
  const { sourceBytes, envelope, fields, recipients, auditEvents } = params;
  const pdfDoc = await PDFDocument.load(sourceBytes);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);
  const pages = pdfDoc.getPages();

  const slate900 = rgb(0.059, 0.09, 0.165);
  const slate600 = rgb(0.278, 0.333, 0.412);
  const slate500 = rgb(0.392, 0.455, 0.545);
  const cobalt = rgb(0.114, 0.306, 0.847);
  const emerald = rgb(0.086, 0.639, 0.29);
  const borderGray = rgb(0.86, 0.89, 0.93);
  const softBg = rgb(0.973, 0.98, 0.988);

  // 1. Permanently embed and flatten every completed field onto the PDF pages
  for (const field of fields) {
    const page = pages[field.pageIndex];
    if (!page) continue;

    const { width: pageW, height: pageH } = page.getSize();
    const x = (field.xPct / 100) * pageW;
    const w = (field.widthPct / 100) * pageW;
    const h = (field.heightPct / 100) * pageH;
    const y = pageH - (field.yPct / 100) * pageH - h;

    if ((field.type === 'signature' || field.type === 'initials') && field.signatureDataUrl) {
      try {
        const imgBytes = dataUrlToUint8Array(field.signatureDataUrl);
        const embeddedImg = field.signatureDataUrl.startsWith('data:image/jpeg')
          ? await pdfDoc.embedJpg(imgBytes)
          : await pdfDoc.embedPng(imgBytes);
        const dims = embeddedImg.scale(1);
        const scale = Math.min((w - 4) / dims.width, (h - 4) / dims.height);
        const drawW = dims.width * scale;
        const drawH = dims.height * scale;
        const drawX = x + (w - drawW) / 2;
        const drawY = y + (h - drawH) / 2;
        page.drawImage(embeddedImg, { x: drawX, y: drawY, width: drawW, height: drawH });
      } catch {
        // Fallback text stamp if image decode fails
        page.drawText(sanitizeWinAnsi(field.value || 'Signed'), {
          x: x + 4,
          y: y + h / 2 - 4,
          size: 11,
          font: fontBold,
          color: slate900,
        });
      }
    } else if (field.type === 'checkbox') {
      const boxSize = Math.min(w, h, 16);
      const bx = x + (w - boxSize) / 2;
      const by = y + (h - boxSize) / 2;
      const checked = field.value === 'true';
      page.drawRectangle({
        x: bx,
        y: by,
        width: boxSize,
        height: boxSize,
        borderColor: checked ? cobalt : slate600,
        borderWidth: 1.2,
        color: checked ? rgb(0.937, 0.965, 1) : rgb(1, 1, 1),
      });
      if (checked) {
        page.drawLine({
          start: { x: bx + boxSize * 0.22, y: by + boxSize * 0.5 },
          end: { x: bx + boxSize * 0.44, y: by + boxSize * 0.25 },
          thickness: 1.8,
          color: cobalt,
        });
        page.drawLine({
          start: { x: bx + boxSize * 0.44, y: by + boxSize * 0.25 },
          end: { x: bx + boxSize * 0.8, y: by + boxSize * 0.76 },
          thickness: 1.8,
          color: cobalt,
        });
      }
    } else if (field.value) {
      const fontSize = Math.max(8, Math.min(11.5, h * 0.48));
      const cleanVal = sanitizeWinAnsi(field.value);
      page.drawText(cleanVal, {
        x: x + 4,
        y: y + Math.max(3, (h - fontSize) / 2 + 1),
        size: fontSize,
        font: fontRegular,
        color: slate900,
        maxWidth: Math.max(20, w - 8),
      });
    }
  }

  // 2. Compute SHA-256 across the flattened signed document pages
  const signedContentBytes = await pdfDoc.save();
  const signedContentSha256 = await computeSha256(signedContentBytes);

  // 3. Append Certificate of Completion & Audit Trail summary page(s)
  let certPageNum = 1;
  let certPage = pdfDoc.addPage([612, 792]);
  drawAuditHeader(certPage, fontBold, fontRegular, envelope, certPageNum);

  const sealedAtIso = new Date().toISOString();

  // Summary Metadata Card
  let cursorY = 668;
  certPage.drawRectangle({
    x: 40,
    y: cursorY - 98,
    width: 532,
    height: 104,
    color: softBg,
    borderColor: borderGray,
    borderWidth: 1,
  });

  const metaRows: [string, string][] = [
    ['Status', 'Completed & Cryptographically Sealed'],
    ['Originator', `${envelope.ownerName} (${envelope.ownerEmail})`],
    ['Completed At (UTC)', sealedAtIso],
    ['Source PDF SHA-256', envelope.sourceSha256],
    ['Signed Pages SHA-256', signedContentSha256],
  ];

  let metaY = cursorY - 14;
  for (const [k, v] of metaRows) {
    certPage.drawText(`${k}:`, {
      x: 52,
      y: metaY,
      size: 8.5,
      font: fontBold,
      color: slate600,
    });
    certPage.drawText(sanitizeWinAnsi(v), {
      x: 175,
      y: metaY,
      size: k.includes('SHA') ? 7.8 : 8.5,
      font: k.includes('SHA') ? fontMono : fontRegular,
      color: k === 'Status' ? emerald : slate900,
    });
    metaY -= 18;
  }

  cursorY -= 122;

  // Signer Verification Section
  certPage.drawText('SIGNER VERIFICATION & EXECUTION RECORD', {
    x: 40,
    y: cursorY,
    size: 9.5,
    font: fontBold,
    color: cobalt,
  });
  cursorY -= 14;

  for (const rec of recipients) {
    if (cursorY < 160) {
      certPageNum += 1;
      certPage = pdfDoc.addPage([612, 792]);
      drawAuditHeader(certPage, fontBold, fontRegular, envelope, certPageNum);
      cursorY = 660;
    }

    const boxH = 74;
    certPage.drawRectangle({
      x: 40,
      y: cursorY - boxH,
      width: 532,
      height: boxH,
      color: rgb(1, 1, 1),
      borderColor: borderGray,
      borderWidth: 1,
    });

    const verifiedLabel = rec.emailVerified
      ? 'Email Verified (Google OAuth)'
      : 'Email Unverified';
    const signedTime = rec.signedAt ? rec.signedAt.toISOString() : sealedAtIso;
    const viewedTime = rec.viewedAt ? rec.viewedAt.toISOString() : signedTime;

    certPage.drawText(sanitizeWinAnsi(`${rec.order}. ${rec.name} <${rec.signedByEmail || rec.email}>`), {
      x: 52,
      y: cursorY - 17,
      size: 9.5,
      font: fontBold,
      color: slate900,
    });
    certPage.drawText(verifiedLabel, {
      x: 52,
      y: cursorY - 31,
      size: 8,
      font: fontBold,
      color: rec.emailVerified ? emerald : slate600,
    });
    certPage.drawText(sanitizeWinAnsi(`IP Address: ${rec.signerIp || 'Recorded on server'}`), {
      x: 230,
      y: cursorY - 31,
      size: 8,
      font: fontMono,
      color: slate600,
    });
    certPage.drawText(sanitizeWinAnsi(`Viewed: ${viewedTime}   |   Signed: ${signedTime}`), {
      x: 52,
      y: cursorY - 46,
      size: 7.5,
      font: fontMono,
      color: slate500,
    });
    certPage.drawText(sanitizeWinAnsi(`Client: ${(rec.userAgent || 'Browser').slice(0, 72)}`), {
      x: 52,
      y: cursorY - 60,
      size: 7.2,
      font: fontRegular,
      color: slate500,
    });

    // Embed signer signature thumbnail on right side of row
    const sigField = fields.find(
      (f) => f.recipientId === rec.id && f.type === 'signature' && f.signatureDataUrl,
    );
    if (sigField?.signatureDataUrl) {
      try {
        const sBytes = dataUrlToUint8Array(sigField.signatureDataUrl);
        const sImg = sigField.signatureDataUrl.startsWith('data:image/jpeg')
          ? await pdfDoc.embedJpg(sBytes)
          : await pdfDoc.embedPng(sBytes);
        const dims = sImg.scale(1);
        const scale = Math.min(110 / dims.width, 46 / dims.height);
        certPage.drawImage(sImg, {
          x: 446,
          y: cursorY - 58,
          width: dims.width * scale,
          height: dims.height * scale,
        });
      } catch {
        // Ignore thumbnail error
      }
    }

    cursorY -= boxH + 10;
  }

  cursorY -= 8;
  if (cursorY < 150) {
    certPageNum += 1;
    certPage = pdfDoc.addPage([612, 792]);
    drawAuditHeader(certPage, fontBold, fontRegular, envelope, certPageNum);
    cursorY = 660;
  }

  // Chronological Audit Trail Section
  certPage.drawText('CHRONOLOGICAL AUDIT TRAIL', {
    x: 40,
    y: cursorY,
    size: 9.5,
    font: fontBold,
    color: cobalt,
  });
  cursorY -= 16;

  // Table header
  certPage.drawRectangle({
    x: 40,
    y: cursorY - 18,
    width: 532,
    height: 20,
    color: softBg,
    borderColor: borderGray,
    borderWidth: 1,
  });
  certPage.drawText('EVENT', { x: 48, y: cursorY - 12, size: 7.5, font: fontBold, color: slate600 });
  certPage.drawText('ACTOR & VERIFICATION', { x: 110, y: cursorY - 12, size: 7.5, font: fontBold, color: slate600 });
  certPage.drawText('IP ADDRESS', { x: 300, y: cursorY - 12, size: 7.5, font: fontBold, color: slate600 });
  certPage.drawText('TIMESTAMP (UTC)', { x: 418, y: cursorY - 12, size: 7.5, font: fontBold, color: slate600 });
  cursorY -= 22;

  for (const evt of auditEvents) {
    if (cursorY < 80) {
      certPageNum += 1;
      certPage = pdfDoc.addPage([612, 792]);
      drawAuditHeader(certPage, fontBold, fontRegular, envelope, certPageNum);
      cursorY = 660;
    }

    const ts = evt.createdAt ? evt.createdAt.toISOString() : sealedAtIso;
    const actorText = `${evt.actorEmail || evt.actorName} (${evt.emailVerified ? 'Verified' : 'Unverified'})`;

    certPage.drawText(sanitizeWinAnsi(evt.action.toUpperCase()), {
      x: 48,
      y: cursorY - 11,
      size: 7.5,
      font: fontBold,
      color: slate900,
    });
    certPage.drawText(sanitizeWinAnsi(actorText.slice(0, 38)), {
      x: 110,
      y: cursorY - 11,
      size: 7.5,
      font: fontRegular,
      color: slate600,
    });
    certPage.drawText(sanitizeWinAnsi((evt.ipAddress || 'Unknown').slice(0, 22)), {
      x: 300,
      y: cursorY - 11,
      size: 7.5,
      font: fontMono,
      color: slate600,
    });
    certPage.drawText(sanitizeWinAnsi(ts), {
      x: 418,
      y: cursorY - 11,
      size: 7.2,
      font: fontMono,
      color: slate500,
    });

    certPage.drawLine({
      start: { x: 40, y: cursorY - 18 },
      end: { x: 572, y: cursorY - 18 },
      thickness: 0.5,
      color: borderGray,
    });

    cursorY -= 20;
  }

  // Footer Integrity Notice
  certPage.drawText(
    'Protection Notice: All signatures are permanently flattened into the PDF page content. Verify authenticity anytime via SignVault Integrity Verification.',
    {
      x: 40,
      y: 34,
      size: 7.5,
      font: fontRegular,
      color: slate500,
    },
  );

  const finalPdfBytes = await pdfDoc.save();
  const finalSealedSha256 = await computeSha256(finalPdfBytes);

  return {
    finalPdfBytes,
    signedContentSha256,
    finalSealedSha256,
  };
}
