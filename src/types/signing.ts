export type EnvelopeStatus = 'draft' | 'sent' | 'partially_signed' | 'completed' | 'voided';
export type RecipientStatus = 'pending' | 'viewed' | 'signed' | 'declined';
export type FieldType = 'signature' | 'initials' | 'date' | 'name' | 'text' | 'checkbox';
export type AuditAction = 'created' | 'sent' | 'viewed' | 'signed' | 'sealed' | 'voided';

export interface Envelope {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  title: string;
  message: string;
  status: EnvelopeStatus;
  pageCount: number;
  sourceSha256: string;
  signedContentSha256: string;
  finalSealedSha256: string;
  recipientEmails: string[];
  sequentialSigning: boolean;
  totalChunksSource: number;
  totalChunksSealed: number;
  createdAt: Date | null;
  updatedAt: Date | null;
  completedAt: Date | null;
}

export interface Recipient {
  id: string;
  name: string;
  email: string;
  color: string;
  order: number;
  status: RecipientStatus;
  tokenId: string;
  signedByUid: string;
  signedByEmail: string;
  emailVerified: boolean;
  signerIp: string;
  userAgent: string;
  viewedAt: Date | null;
  signedAt: Date | null;
}

export interface SignatureField {
  id: string;
  recipientId: string;
  type: FieldType;
  label: string;
  pageIndex: number;
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct: number;
  required: boolean;
  value: string;
  signatureDataUrl: string;
  completedByUid: string;
  completedAt: Date | null;
}

export interface AuditEvent {
  id: string;
  action: AuditAction;
  actorName: string;
  actorEmail: string;
  actorUid: string;
  emailVerified: boolean;
  ipAddress: string;
  userAgent: string;
  details: string;
  createdAt: Date | null;
}

export interface SigningLinkRecord {
  tokenId: string;
  envelopeId: string;
  recipientId: string;
  recipientEmail: string;
  recipientName: string;
  ownerId: string;
  createdAt: Date | null;
}

export interface VerificationEntry {
  sha256: string;
  envelopeId: string;
  title: string;
  sourceSha256: string;
  signedContentSha256: string;
  signerCount: number;
  ownerId: string;
  sealedAt: Date | null;
}

export interface EnvelopeBundle {
  envelope: Envelope;
  recipients: Recipient[];
  fields: SignatureField[];
  auditEvents: AuditEvent[];
}

export interface ClientAuditContext {
  ipAddress: string;
  userAgent: string;
  serverTimestampUtc?: string;
}

export type TemplateId = 'nda' | 'consulting' | 'offer';

export const RECIPIENT_COLORS = [
  '#1D4ED8', // Cobalt
  '#059669', // Emerald
  '#D97706', // Amber
  '#7C3AED', // Violet
  '#0284C7', // Sky
  '#DB2777', // Rose
];

export const FIELD_TYPE_CONFIG: Record<
  FieldType,
  { label: string; defaultWidthPct: number; defaultHeightPct: number }
> = {
  signature: { label: 'Signature', defaultWidthPct: 24, defaultHeightPct: 6.5 },
  initials: { label: 'Initials', defaultWidthPct: 12, defaultHeightPct: 5.5 },
  date: { label: 'Date Signed', defaultWidthPct: 18, defaultHeightPct: 4.2 },
  name: { label: 'Full Name', defaultWidthPct: 22, defaultHeightPct: 4.2 },
  text: { label: 'Text Input', defaultWidthPct: 24, defaultHeightPct: 4.5 },
  checkbox: { label: 'Checkbox', defaultWidthPct: 4.2, defaultHeightPct: 3.4 },
};
