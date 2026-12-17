import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  base64ChunksToBytes,
  bytesToBase64Chunks,
  computeSha256,
  getPdfPageCount,
  sealAndFlattenPdf,
} from './pdfEngine';
import type {
  AuditEvent,
  ClientAuditContext,
  Envelope,
  EnvelopeBundle,
  Recipient,
  SignatureField,
  SigningLinkRecord,
  VerificationEntry,
} from '../types/signing';
import { RECIPIENT_COLORS } from '../types/signing';

export function generateSafeId(prefix = ''): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return prefix ? `${prefix}_${token}` : token;
}

function toDateOrNull(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate();
  }
  return null;
}

export async function fetchClientAuditContext(): Promise<ClientAuditContext> {
  try {
    const res = await fetch('/api/client-info', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      return {
        ipAddress: String(data.ipAddress || 'Unavailable').slice(0, 96),
        userAgent: String(data.userAgent || navigator.userAgent || 'Browser').slice(0, 380),
        serverTimestampUtc: data.serverTimestampUtc,
      };
    }
  } catch {
    // Fallback below if offline
  }
  return {
    ipAddress: 'Unavailable',
    userAgent: (navigator.userAgent || 'Browser').slice(0, 380),
  };
}

export async function syncUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    const payload = {
      uid: user.uid,
      displayName: (user.displayName || user.email?.split('@')[0] || 'User').slice(0, 120),
      email: (user.email || '').slice(0, 200),
      photoURL: (user.photoURL || '').slice(0, 1000),
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, {
        displayName: payload.displayName,
        email: payload.email,
        photoURL: payload.photoURL,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function mapEnvelope(id: string, data: Record<string, unknown>): Envelope {
  return {
    id,
    ownerId: String(data.ownerId || ''),
    ownerName: String(data.ownerName || ''),
    ownerEmail: String(data.ownerEmail || ''),
    title: String(data.title || 'Untitled Document'),
    message: String(data.message || ''),
    status: (data.status as Envelope['status']) || 'draft',
    pageCount: Number(data.pageCount || 1),
    sourceSha256: String(data.sourceSha256 || ''),
    signedContentSha256: String(data.signedContentSha256 || ''),
    finalSealedSha256: String(data.finalSealedSha256 || ''),
    recipientEmails: Array.isArray(data.recipientEmails)
      ? data.recipientEmails.map(String)
      : [],
    sequentialSigning: Boolean(data.sequentialSigning),
    totalChunksSource: Number(data.totalChunksSource || 1),
    totalChunksSealed: Number(data.totalChunksSealed || 0),
    createdAt: toDateOrNull(data.createdAt),
    updatedAt: toDateOrNull(data.updatedAt),
    completedAt: toDateOrNull(data.completedAt),
  };
}

function mapRecipient(id: string, data: Record<string, unknown>): Recipient {
  return {
    id,
    name: String(data.name || ''),
    email: String(data.email || ''),
    color: String(data.color || RECIPIENT_COLORS[0]),
    order: Number(data.order || 1),
    status: (data.status as Recipient['status']) || 'pending',
    tokenId: String(data.tokenId || ''),
    signedByUid: String(data.signedByUid || ''),
    signedByEmail: String(data.signedByEmail || ''),
    emailVerified: Boolean(data.emailVerified),
    signerIp: String(data.signerIp || ''),
    userAgent: String(data.userAgent || ''),
    viewedAt: toDateOrNull(data.viewedAt),
    signedAt: toDateOrNull(data.signedAt),
  };
}

function mapField(id: string, data: Record<string, unknown>): SignatureField {
  return {
    id,
    recipientId: String(data.recipientId || ''),
    type: (data.type as SignatureField['type']) || 'signature',
    label: String(data.label || 'Field'),
    pageIndex: Number(data.pageIndex || 0),
    xPct: Number(data.xPct || 0),
    yPct: Number(data.yPct || 0),
    widthPct: Number(data.widthPct || 20),
    heightPct: Number(data.heightPct || 5),
    required: Boolean(data.required),
    value: String(data.value || ''),
    signatureDataUrl: String(data.signatureDataUrl || ''),
    completedByUid: String(data.completedByUid || ''),
    completedAt: toDateOrNull(data.completedAt),
  };
}

function mapAuditEvent(id: string, data: Record<string, unknown>): AuditEvent {
  return {
    id,
    action: (data.action as AuditEvent['action']) || 'created',
    actorName: String(data.actorName || ''),
    actorEmail: String(data.actorEmail || ''),
    actorUid: String(data.actorUid || ''),
    emailVerified: Boolean(data.emailVerified),
    ipAddress: String(data.ipAddress || 'Unavailable'),
    userAgent: String(data.userAgent || 'Browser'),
    details: String(data.details || ''),
    createdAt: toDateOrNull(data.createdAt),
  };
}

export async function listUserEnvelopes(user: User): Promise<Envelope[]> {
  const email = user.email || '';
  const results = new Map<string, Envelope>();

  try {
    const ownedQuery = query(
      collection(db, 'envelopes'),
      where('ownerId', '==', user.uid),
      limit(50),
    );
    const ownedSnap = await getDocs(ownedQuery);
    ownedSnap.forEach((d) => {
      results.set(d.id, mapEnvelope(d.id, d.data() as Record<string, unknown>));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'envelopes (owned)');
  }

  if (email) {
    try {
      const assignedQuery = query(
        collection(db, 'envelopes'),
        where('recipientEmails', 'array-contains', email.toLowerCase()),
        limit(50),
      );
      const assignedSnap = await getDocs(assignedQuery);
      assignedSnap.forEach((d) => {
        if (!results.has(d.id)) {
          results.set(d.id, mapEnvelope(d.id, d.data() as Record<string, unknown>));
        }
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'envelopes (recipient)');
    }
  }

  return Array.from(results.values()).sort((a, b) => {
    const ta = a.updatedAt?.getTime() || 0;
    const tb = b.updatedAt?.getTime() || 0;
    return tb - ta;
  });
}

export async function loadEnvelopeBundle(envelopeId: string): Promise<EnvelopeBundle> {
  const envPath = `envelopes/${envelopeId}`;
  let envSnap;
  try {
    envSnap = await getDoc(doc(db, 'envelopes', envelopeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, envPath);
  }

  if (!envSnap.exists()) {
    throw new Error('Envelope not found or access denied.');
  }
  const envelope = mapEnvelope(envSnap.id, envSnap.data() as Record<string, unknown>);

  let recipients: Recipient[] = [];
  try {
    const recSnap = await getDocs(
      query(collection(db, 'envelopes', envelopeId, 'recipients'), orderBy('order', 'asc'), limit(20)),
    );
    recipients = recSnap.docs.map((d) => mapRecipient(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${envPath}/recipients`);
  }

  let fields: SignatureField[] = [];
  try {
    const fieldSnap = await getDocs(
      query(collection(db, 'envelopes', envelopeId, 'fields'), limit(150)),
    );
    fields = fieldSnap.docs.map((d) => mapField(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${envPath}/fields`);
  }

  let auditEvents: AuditEvent[] = [];
  try {
    const auditSnap = await getDocs(
      query(
        collection(db, 'envelopes', envelopeId, 'auditEvents'),
        orderBy('createdAt', 'asc'),
        limit(100),
      ),
    );
    auditEvents = auditSnap.docs.map((d) => mapAuditEvent(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${envPath}/auditEvents`);
  }

  return { envelope, recipients, fields, auditEvents };
}

export async function loadEnvelopePdfBytes(
  envelopeId: string,
  kind: 'source' | 'sealed',
): Promise<Uint8Array> {
  const path = `envelopes/${envelopeId}/pdfChunks`;
  try {
    const q = query(
      collection(db, 'envelopes', envelopeId, 'pdfChunks'),
      where('kind', '==', kind),
      limit(50),
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      throw new Error(`No ${kind} PDF data found for this envelope.`);
    }
    const sorted = snap.docs
      .map((d) => d.data() as { index: number; data: string })
      .sort((a, b) => a.index - b.index);
    return base64ChunksToBytes(sorted.map((c) => c.data));
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('No ')) throw error;
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createDraftEnvelope(params: {
  user: User;
  title: string;
  message: string;
  pdfBytes: Uint8Array;
  recipients: Array<{ name: string; email: string }>;
  sequentialSigning: boolean;
}): Promise<string> {
  const { user, title, message, pdfBytes, recipients, sequentialSigning } = params;

  const chunks = bytesToBase64Chunks(pdfBytes);
  if (chunks.length === 0 || chunks.length > 50) {
    throw new Error('PDF file exceeds the 15 MB cloud document limit.');
  }

  const pageCount = await getPdfPageCount(pdfBytes);
  const sourceSha256 = await computeSha256(pdfBytes);
  const envelopeId = generateSafeId('env');
  const clientCtx = await fetchClientAuditContext();

  const normalizedRecipients = recipients.slice(0, 10).map((r, idx) => ({
    id: generateSafeId('rec'),
    name: r.name.trim().slice(0, 120) || `Signer ${idx + 1}`,
    email: r.email.trim().toLowerCase().slice(0, 200),
    color: RECIPIENT_COLORS[idx % RECIPIENT_COLORS.length],
    order: idx + 1,
    status: 'pending' as const,
    tokenId: generateSafeId('tok'),
    signedByUid: '',
    signedByEmail: '',
    emailVerified: false,
    signerIp: '',
    userAgent: '',
  }));

  const recipientEmails = normalizedRecipients.map((r) => r.email).filter(Boolean);

  try {
    await setDoc(doc(db, 'envelopes', envelopeId), {
      id: envelopeId,
      ownerId: user.uid,
      ownerName: (user.displayName || user.email?.split('@')[0] || 'Sender').slice(0, 120),
      ownerEmail: (user.email || '').toLowerCase().slice(0, 200),
      title: title.trim().slice(0, 200) || 'Untitled Document',
      message: message.trim().slice(0, 1000),
      status: 'draft',
      pageCount,
      sourceSha256,
      signedContentSha256: '',
      finalSealedSha256: '',
      recipientEmails,
      sequentialSigning,
      totalChunksSource: chunks.length,
      totalChunksSealed: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `envelopes/${envelopeId}`);
  }

  try {
    const batch = writeBatch(db);
    chunks.forEach((data, index) => {
      const chunkId = `source_${index}`;
      batch.set(doc(db, 'envelopes', envelopeId, 'pdfChunks', chunkId), {
        id: chunkId,
        kind: 'source',
        index,
        data,
      });
    });

    normalizedRecipients.forEach((rec) => {
      batch.set(doc(db, 'envelopes', envelopeId, 'recipients', rec.id), rec);
    });

    const auditId = generateSafeId('evt');
    batch.set(doc(db, 'envelopes', envelopeId, 'auditEvents', auditId), {
      id: auditId,
      action: 'created',
      actorName: (user.displayName || user.email?.split('@')[0] || 'Sender').slice(0, 120),
      actorEmail: (user.email || '').toLowerCase().slice(0, 200),
      actorUid: user.uid,
      emailVerified: Boolean(user.emailVerified),
      ipAddress: clientCtx.ipAddress,
      userAgent: clientCtx.userAgent,
      details: `Created envelope (${pageCount} page${pageCount > 1 ? 's' : ''}, SHA-256 ${sourceSha256.slice(0, 12)}...)`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `envelopes/${envelopeId} subcollections`);
  }

  return envelopeId;
}

export async function saveEnvelopeDraft(params: {
  envelopeId: string;
  title: string;
  message: string;
  sequentialSigning: boolean;
  recipients: Recipient[];
  existingRecipientIds: string[];
  fields: SignatureField[];
  existingFieldIds: string[];
}): Promise<void> {
  const {
    envelopeId,
    title,
    message,
    sequentialSigning,
    recipients,
    existingRecipientIds,
    fields,
    existingFieldIds,
  } = params;

  const trimmedRecipients = recipients.slice(0, 10);
  const recipientEmails = trimmedRecipients
    .map((r) => r.email.trim().toLowerCase().slice(0, 200))
    .filter(Boolean);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'envelopes', envelopeId), {
      title: title.trim().slice(0, 200) || 'Untitled Document',
      message: message.trim().slice(0, 1000),
      sequentialSigning,
      recipientEmails,
      updatedAt: serverTimestamp(),
    });

    const nextRecIds = new Set(trimmedRecipients.map((r) => r.id));
    for (const oldId of existingRecipientIds) {
      if (!nextRecIds.has(oldId)) {
        batch.delete(doc(db, 'envelopes', envelopeId, 'recipients', oldId));
      }
    }

    const oldRecSet = new Set(existingRecipientIds);
    trimmedRecipients.forEach((rec, idx) => {
      const ref = doc(db, 'envelopes', envelopeId, 'recipients', rec.id);
      if (oldRecSet.has(rec.id)) {
        batch.update(ref, {
          name: rec.name.trim().slice(0, 120),
          email: rec.email.trim().toLowerCase().slice(0, 200),
          color: rec.color.slice(0, 20),
          order: idx + 1,
        });
      } else {
        batch.set(ref, {
          id: rec.id,
          name: rec.name.trim().slice(0, 120),
          email: rec.email.trim().toLowerCase().slice(0, 200),
          color: rec.color.slice(0, 20),
          order: idx + 1,
          status: 'pending',
          tokenId: rec.tokenId,
          signedByUid: '',
          signedByEmail: '',
          emailVerified: false,
          signerIp: '',
          userAgent: '',
        });
      }
    });

    const nextFieldIds = new Set(fields.map((f) => f.id));
    for (const oldFid of existingFieldIds) {
      if (!nextFieldIds.has(oldFid)) {
        batch.delete(doc(db, 'envelopes', envelopeId, 'fields', oldFid));
      }
    }

    const oldFieldSet = new Set(existingFieldIds);
    fields.forEach((f) => {
      const ref = doc(db, 'envelopes', envelopeId, 'fields', f.id);
      if (oldFieldSet.has(f.id)) {
        batch.update(ref, {
          recipientId: f.recipientId,
          type: f.type,
          label: f.label.slice(0, 100),
          pageIndex: f.pageIndex,
          xPct: Number(f.xPct.toFixed(2)),
          yPct: Number(f.yPct.toFixed(2)),
          widthPct: Number(f.widthPct.toFixed(2)),
          heightPct: Number(f.heightPct.toFixed(2)),
          required: f.required,
        });
      } else {
        batch.set(ref, {
          id: f.id,
          recipientId: f.recipientId,
          type: f.type,
          label: f.label.slice(0, 100),
          pageIndex: f.pageIndex,
          xPct: Number(f.xPct.toFixed(2)),
          yPct: Number(f.yPct.toFixed(2)),
          widthPct: Number(f.widthPct.toFixed(2)),
          heightPct: Number(f.heightPct.toFixed(2)),
          required: f.required,
          value: '',
          signatureDataUrl: '',
          completedByUid: '',
        });
      }
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `envelopes/${envelopeId} saveDraft`);
  }
}

export async function sendEnvelope(params: {
  user: User;
  envelopeId: string;
  title: string;
  message: string;
  sequentialSigning: boolean;
  recipients: Recipient[];
  existingRecipientIds: string[];
  fields: SignatureField[];
  existingFieldIds: string[];
}): Promise<Recipient[]> {
  const { user, envelopeId, recipients, fields } = params;
  if (recipients.length === 0) {
    throw new Error('Add at least one recipient before sending.');
  }
  if (fields.length === 0) {
    throw new Error('Place at least one field on the document before sending.');
  }

  await saveEnvelopeDraft(params);
  const clientCtx = await fetchClientAuditContext();

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'envelopes', envelopeId), {
      status: 'sent',
      updatedAt: serverTimestamp(),
    });

    for (const rec of recipients) {
      batch.set(doc(db, 'signingLinks', rec.tokenId), {
        tokenId: rec.tokenId,
        envelopeId,
        recipientId: rec.id,
        recipientEmail: rec.email.trim().toLowerCase().slice(0, 200),
        recipientName: rec.name.trim().slice(0, 120),
        ownerId: user.uid,
        createdAt: serverTimestamp(),
      });
    }

    const evtId = generateSafeId('evt');
    batch.set(doc(db, 'envelopes', envelopeId, 'auditEvents', evtId), {
      id: evtId,
      action: 'sent',
      actorName: (user.displayName || user.email?.split('@')[0] || 'Sender').slice(0, 120),
      actorEmail: (user.email || '').toLowerCase().slice(0, 200),
      actorUid: user.uid,
      emailVerified: Boolean(user.emailVerified),
      ipAddress: clientCtx.ipAddress,
      userAgent: clientCtx.userAgent,
      details: `Sent to ${recipients.length} recipient${recipients.length > 1 ? 's' : ''} (${fields.length} field${fields.length > 1 ? 's' : ''})`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return recipients;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `envelopes/${envelopeId} send`);
  }
}

export async function resolveSigningLink(
  tokenId: string,
  user: User,
): Promise<{
  link: SigningLinkRecord;
  bundle?: EnvelopeBundle;
  accessDeniedForEmail?: string;
}> {
  let linkSnap;
  try {
    linkSnap = await getDoc(doc(db, 'signingLinks', tokenId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `signingLinks/${tokenId}`);
  }

  if (!linkSnap.exists()) {
    throw new Error('This signing link is invalid or has expired.');
  }

  const d = linkSnap.data() as Record<string, unknown>;
  const link: SigningLinkRecord = {
    tokenId: String(d.tokenId || tokenId),
    envelopeId: String(d.envelopeId || ''),
    recipientId: String(d.recipientId || ''),
    recipientEmail: String(d.recipientEmail || ''),
    recipientName: String(d.recipientName || ''),
    ownerId: String(d.ownerId || ''),
    createdAt: toDateOrNull(d.createdAt),
  };

  const userEmail = (user.email || '').toLowerCase();
  if (user.uid !== link.ownerId && userEmail !== link.recipientEmail.toLowerCase()) {
    return {
      link,
      accessDeniedForEmail: link.recipientEmail,
    };
  }

  const bundle = await loadEnvelopeBundle(link.envelopeId);
  return { link, bundle };
}

export async function recordEnvelopeViewed(params: {
  envelopeId: string;
  recipient: Recipient;
  user: User;
}): Promise<void> {
  const { envelopeId, recipient, user } = params;
  if (recipient.status !== 'pending') return;

  const clientCtx = await fetchClientAuditContext();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'envelopes', envelopeId, 'recipients', recipient.id), {
      status: 'viewed',
      viewedAt: serverTimestamp(),
      signerIp: clientCtx.ipAddress,
      userAgent: clientCtx.userAgent,
    });
    const evtId = generateSafeId('evt');
    batch.set(doc(db, 'envelopes', envelopeId, 'auditEvents', evtId), {
      id: evtId,
      action: 'viewed',
      actorName: (user.displayName || recipient.name).slice(0, 120),
      actorEmail: (user.email || recipient.email).toLowerCase().slice(0, 200),
      actorUid: user.uid,
      emailVerified: Boolean(user.emailVerified),
      ipAddress: clientCtx.ipAddress,
      userAgent: clientCtx.userAgent,
      details: `Opened signing session for ${recipient.name}`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `envelopes/${envelopeId} viewed`);
  }
}

export async function submitRecipientSignature(params: {
  bundle: EnvelopeBundle;
  recipient: Recipient;
  updatedFields: SignatureField[];
  user: User;
}): Promise<{
  completed: boolean;
  finalPdfBytes?: Uint8Array;
  finalSealedSha256?: string;
}> {
  const { bundle, recipient, updatedFields, user } = params;
  const { envelope } = bundle;
  const clientCtx = await fetchClientAuditContext();
  const now = new Date();
  const actorEmail = (user.email || recipient.email).toLowerCase().slice(0, 200);
  const actorName = (user.displayName || recipient.name).slice(0, 120);

  const recipientFields = updatedFields.filter((f) => f.recipientId === recipient.id);

  // Determine whether all recipients will be signed after this submission
  const updatedRecipients = bundle.recipients.map((r) =>
    r.id === recipient.id
      ? {
          ...r,
          status: 'signed' as const,
          signedByUid: user.uid,
          signedByEmail: actorEmail,
          emailVerified: Boolean(user.emailVerified),
          signerIp: clientCtx.ipAddress,
          userAgent: clientCtx.userAgent,
          viewedAt: r.viewedAt || now,
          signedAt: now,
        }
      : r,
  );
  const allSigned = updatedRecipients.every((r) => r.status === 'signed');

  const signedEventId = generateSafeId('evt');
  const signedEventPayload = {
    id: signedEventId,
    action: 'signed' as const,
    actorName,
    actorEmail,
    actorUid: user.uid,
    emailVerified: Boolean(user.emailVerified),
    ipAddress: clientCtx.ipAddress,
    userAgent: clientCtx.userAgent,
    details: `${recipient.name} signed ${recipientFields.length} field${recipientFields.length > 1 ? 's' : ''}`,
  };

  if (!allSigned) {
    try {
      const batch = writeBatch(db);
      for (const f of recipientFields) {
        batch.update(doc(db, 'envelopes', envelope.id, 'fields', f.id), {
          value: f.value.slice(0, 500),
          signatureDataUrl: f.signatureDataUrl.slice(0, 200000),
          completedByUid: user.uid,
          completedAt: serverTimestamp(),
        });
      }
      batch.update(doc(db, 'envelopes', envelope.id, 'recipients', recipient.id), {
        status: 'signed',
        signedByUid: user.uid,
        signedByEmail: actorEmail,
        emailVerified: Boolean(user.emailVerified),
        signerIp: clientCtx.ipAddress,
        userAgent: clientCtx.userAgent,
        signedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'envelopes', envelope.id, 'auditEvents', signedEventId), {
        ...signedEventPayload,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'envelopes', envelope.id), {
        status: 'partially_signed',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return { completed: false };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `envelopes/${envelope.id} partialSign`);
    }
  }

  // Final signer -> flatten PDF, build Certificate of Completion, hash, and seal!
  const sourceBytes = await loadEnvelopePdfBytes(envelope.id, 'source');
  const sealedEventId = generateSafeId('evt');
  const fullAuditForPdf: AuditEvent[] = [
    ...bundle.auditEvents,
    { ...signedEventPayload, createdAt: now },
    {
      id: sealedEventId,
      action: 'sealed',
      actorName,
      actorEmail,
      actorUid: user.uid,
      emailVerified: Boolean(user.emailVerified),
      ipAddress: clientCtx.ipAddress,
      userAgent: clientCtx.userAgent,
      details: 'Flattened all signatures and compiled Certificate of Completion',
      createdAt: now,
    },
  ];

  const { finalPdfBytes, signedContentSha256, finalSealedSha256 } = await sealAndFlattenPdf({
    sourceBytes,
    envelope,
    fields: updatedFields,
    recipients: updatedRecipients,
    auditEvents: fullAuditForPdf,
  });

  const sealedChunks = bytesToBase64Chunks(finalPdfBytes);
  if (sealedChunks.length > 50) {
    throw new Error('Sealed PDF exceeds cloud chunk storage limit.');
  }

  try {
    const batch = writeBatch(db);
    for (const f of recipientFields) {
      batch.update(doc(db, 'envelopes', envelope.id, 'fields', f.id), {
        value: f.value.slice(0, 500),
        signatureDataUrl: f.signatureDataUrl.slice(0, 200000),
        completedByUid: user.uid,
        completedAt: serverTimestamp(),
      });
    }
    batch.update(doc(db, 'envelopes', envelope.id, 'recipients', recipient.id), {
      status: 'signed',
      signedByUid: user.uid,
      signedByEmail: actorEmail,
      emailVerified: Boolean(user.emailVerified),
      signerIp: clientCtx.ipAddress,
      userAgent: clientCtx.userAgent,
      signedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'envelopes', envelope.id, 'auditEvents', signedEventId), {
      ...signedEventPayload,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'envelopes', envelope.id, 'auditEvents', sealedEventId), {
      id: sealedEventId,
      action: 'sealed',
      actorName,
      actorEmail,
      actorUid: user.uid,
      emailVerified: Boolean(user.emailVerified),
      ipAddress: clientCtx.ipAddress,
      userAgent: clientCtx.userAgent,
      details: `Sealed PDF SHA-256 ${finalSealedSha256.slice(0, 16)}...`,
      createdAt: serverTimestamp(),
    });

    sealedChunks.forEach((data, index) => {
      const chunkId = `sealed_${index}`;
      batch.set(doc(db, 'envelopes', envelope.id, 'pdfChunks', chunkId), {
        id: chunkId,
        kind: 'sealed',
        index,
        data,
      });
    });

    batch.set(doc(db, 'verificationLedger', finalSealedSha256), {
      sha256: finalSealedSha256,
      envelopeId: envelope.id,
      title: envelope.title.slice(0, 200),
      sourceSha256: envelope.sourceSha256,
      signedContentSha256,
      signerCount: updatedRecipients.length,
      ownerId: envelope.ownerId,
      sealedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'envelopes', envelope.id), {
      status: 'completed',
      signedContentSha256,
      finalSealedSha256,
      totalChunksSealed: sealedChunks.length,
      completedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `envelopes/${envelope.id} seal`);
  }

  return { completed: true, finalPdfBytes, finalSealedSha256 };
}

export async function voidEnvelope(envelopeId: string, user: User): Promise<void> {
  const clientCtx = await fetchClientAuditContext();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'envelopes', envelopeId), {
      status: 'voided',
      updatedAt: serverTimestamp(),
    });
    const evtId = generateSafeId('evt');
    batch.set(doc(db, 'envelopes', envelopeId, 'auditEvents', evtId), {
      id: evtId,
      action: 'voided',
      actorName: (user.displayName || user.email?.split('@')[0] || 'Sender').slice(0, 120),
      actorEmail: (user.email || '').toLowerCase().slice(0, 200),
      actorUid: user.uid,
      emailVerified: Boolean(user.emailVerified),
      ipAddress: clientCtx.ipAddress,
      userAgent: clientCtx.userAgent,
      details: 'Envelope voided by sender',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `envelopes/${envelopeId}`);
  }
}

export async function deleteDraftEnvelope(envelopeId: string): Promise<void> {
  try {
    const subcols = ['recipients', 'fields', 'pdfChunks'] as const;
    for (const sub of subcols) {
      const snap = await getDocs(query(collection(db, 'envelopes', envelopeId, sub), limit(150)));
      for (const d of snap.docs) {
        await deleteDoc(d.ref);
      }
    }
    await deleteDoc(doc(db, 'envelopes', envelopeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `envelopes/${envelopeId}`);
  }
}

export async function verifyPdfBytesAgainstLedger(
  bytes: Uint8Array,
): Promise<{ sha256: string; entry: VerificationEntry | null }> {
  const sha256 = await computeSha256(bytes);
  try {
    const snap = await getDoc(doc(db, 'verificationLedger', sha256));
    if (!snap.exists()) {
      return { sha256, entry: null };
    }
    const d = snap.data() as Record<string, unknown>;
    return {
      sha256,
      entry: {
        sha256: String(d.sha256 || sha256),
        envelopeId: String(d.envelopeId || ''),
        title: String(d.title || ''),
        sourceSha256: String(d.sourceSha256 || ''),
        signedContentSha256: String(d.signedContentSha256 || ''),
        signerCount: Number(d.signerCount || 1),
        ownerId: String(d.ownerId || ''),
        sealedAt: toDateOrNull(d.sealedAt),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `verificationLedger/${sha256}`);
  }
}
