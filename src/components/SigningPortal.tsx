import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileCheck2,
  Lock,
  PenTool,
  ShieldCheck,
} from 'lucide-react';
import {
  loadEnvelopePdfBytes,
  recordEnvelopeViewed,
  resolveSigningLink,
  submitRecipientSignature,
} from '../lib/envelopeService';
import { loadPdfDocument, triggerPdfDownload } from '../lib/pdfEngine';
import type { EnvelopeBundle, Recipient, SignatureField } from '../types/signing';
import { AuditTrailModal } from './AuditTrailModal';
import { PdfPageCanvas } from './PdfPageCanvas';
import { SignatureModal } from './SignatureModal';

interface SigningPortalProps {
  user: User;
  tokenId: string;
  onExit: () => void;
}

export function SigningPortal({ user, tokenId, onExit }: SigningPortalProps) {
  const [loading, setLoading] = useState(true);
  const [bundle, setBundle] = useState<EnvelopeBundle | null>(null);
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [fields, setFields] = useState<SignatureField[]>([]);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [accessDeniedEmail, setAccessDeniedEmail] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Signature adoption session cache for fast multi-field signing
  const [cachedSignatureUrl, setCachedSignatureUrl] = useState('');
  const [cachedInitialsUrl, setCachedInitialsUrl] = useState('');
  const [activeModalField, setActiveModalField] = useState<SignatureField | null>(null);
  const [editingTextFieldId, setEditingTextFieldId] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [completedResult, setCompletedResult] = useState<{
    completed: boolean;
    finalPdfBytes?: Uint8Array;
    finalSealedSha256?: string;
  } | null>(null);
  const [showAuditModal, setShowAuditModal] = useState(false);

  useEffect(() => {
    let mounted = true;
    async function init() {
      setLoading(true);
      setErrorMsg('');
      setAccessDeniedEmail('');
      try {
        const res = await resolveSigningLink(tokenId, user);
        if (!mounted) return;
        if (res.accessDeniedForEmail) {
          setAccessDeniedEmail(res.accessDeniedForEmail);
          setLoading(false);
          return;
        }
        if (!res.bundle) {
          throw new Error('Envelope could not be loaded.');
        }

        const currentRec =
          res.bundle.recipients.find((r) => r.id === res.link.recipientId) ||
          res.bundle.recipients[0] ||
          null;

        const pdfKind =
          res.bundle.envelope.status === 'completed' && res.bundle.envelope.totalChunksSealed > 0
            ? 'sealed'
            : 'source';
        const pdfBytes = await loadEnvelopePdfBytes(res.bundle.envelope.id, pdfKind);
        const docProxy = await loadPdfDocument(pdfBytes);

        if (!mounted) return;
        setBundle(res.bundle);
        setRecipient(currentRec);
        setFields(res.bundle.fields);
        setPdfDoc(docProxy);

        if (
          currentRec &&
          currentRec.status === 'pending' &&
          (res.bundle.envelope.status === 'sent' ||
            res.bundle.envelope.status === 'partially_signed')
        ) {
          recordEnvelopeViewed({
            envelopeId: res.bundle.envelope.id,
            recipient: currentRec,
            user,
          }).catch(() => {});
        }
      } catch (err) {
        if (mounted) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to open signing link.');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    init();
    return () => {
      mounted = false;
    };
  }, [tokenId, user]);

  const myFields = fields.filter((f) => f.recipientId === recipient?.id);
  const isFieldFilled = (f: SignatureField) => {
    if (f.type === 'signature' || f.type === 'initials') return Boolean(f.signatureDataUrl);
    if (f.type === 'checkbox') return f.value === 'true';
    return Boolean(f.value.trim());
  };

  const requiredMyFields = myFields.filter((f) => f.required);
  const completedRequiredCount = requiredMyFields.filter(isFieldFilled).length;
  const allRequiredComplete =
    requiredMyFields.length > 0 && completedRequiredCount === requiredMyFields.length;

  // Sequential signing check
  const priorUnsigned =
    bundle?.envelope.sequentialSigning && recipient
      ? bundle.recipients.find(
          (r) => r.order < recipient.order && r.status !== 'signed',
        )
      : null;

  const isAlreadySigned = recipient?.status === 'signed';
  const isCompletedEnvelope = bundle?.envelope.status === 'completed';
  const isVoided = bundle?.envelope.status === 'voided';
  const canSignNow =
    !isAlreadySigned && !isCompletedEnvelope && !isVoided && !priorUnsigned && !completedResult;

  function applyFieldValue(fieldId: string, value: string, signatureDataUrl = '') {
    setFields((prev) =>
      prev.map((f) =>
        f.id === fieldId ? { ...f, value, signatureDataUrl } : f,
      ),
    );
  }

  function handleFieldClick(field: SignatureField) {
    if (!canSignNow || field.recipientId !== recipient?.id) return;

    if (field.type === 'signature') {
      if (cachedSignatureUrl && !field.signatureDataUrl) {
        applyFieldValue(field.id, user.displayName || recipient.name, cachedSignatureUrl);
      } else {
        setActiveModalField(field);
      }
      return;
    }

    if (field.type === 'initials') {
      if (cachedInitialsUrl && !field.signatureDataUrl) {
        applyFieldValue(field.id, recipient.name, cachedInitialsUrl);
      } else {
        setActiveModalField(field);
      }
      return;
    }

    if (field.type === 'date') {
      const today = new Date().toISOString().slice(0, 10);
      applyFieldValue(field.id, field.value || today);
      return;
    }

    if (field.type === 'name') {
      applyFieldValue(field.id, field.value || user.displayName || recipient.name);
      return;
    }

    if (field.type === 'checkbox') {
      applyFieldValue(field.id, field.value === 'true' ? 'false' : 'true');
      return;
    }

    if (field.type === 'text') {
      setEditingTextFieldId(field.id);
    }
  }

  function jumpToNextField() {
    const next =
      requiredMyFields.find((f) => !isFieldFilled(f)) ||
      myFields.find((f) => !isFieldFilled(f));
    if (!next) return;
    const el = document.getElementById(`sign-field-${next.id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function handleFinishAndSeal() {
    if (!bundle || !recipient) return;
    if (!allRequiredComplete) {
      setErrorMsg('Please complete all required fields before sealing the PDF.');
      jumpToNextField();
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      const result = await submitRecipientSignature({
        bundle,
        recipient,
        updatedFields: fields,
        user,
      });
      setCompletedResult(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to complete signing.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDownloadProtectedPdf() {
    if (!bundle) return;
    if (completedResult?.finalPdfBytes) {
      triggerPdfDownload(
        completedResult.finalPdfBytes,
        `${bundle.envelope.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}-signed.pdf`,
      );
      return;
    }
    const bytes = await loadEnvelopePdfBytes(bundle.envelope.id, 'sealed');
    triggerPdfDownload(
      bytes,
      `${bundle.envelope.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}-signed.pdf`,
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-8">
        <div className="text-sm text-slate-600">Verifying signing link & loading PDF...</div>
      </div>
    );
  }

  if (accessDeniedEmail) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 space-y-4">
          <div className="flex items-center gap-2.5 text-amber-700">
            <Lock className="w-5 h-5" />
            <h1 className="text-base font-semibold text-slate-900">Recipient Identity Mismatch</h1>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            This signing link was issued to <span className="font-medium">{accessDeniedEmail}</span>,
            but you are currently signed in as <span className="font-medium">{user.email}</span>.
          </p>
          <button
            type="button"
            onClick={onExit}
            className="w-full py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
          >
            Return to Workspace
          </button>
        </div>
      </div>
    );
  }

  if (!bundle || !pdfDoc || !recipient) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-8 gap-4">
        <p className="text-sm text-red-600">{errorMsg || 'Signing session unavailable.'}</p>
        <button
          type="button"
          onClick={onExit}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg"
        >
          Return to Workspace
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-100">
      {/* Top Signing Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 lg:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            Workspace
          </button>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-slate-900 truncate">
              {bundle.envelope.title}
            </h1>
            <p className="text-xs text-slate-500 truncate">
              From {bundle.envelope.ownerName} · Signing as {recipient.name} (
              {user.emailVerified ? 'Verified Email' : 'Unverified'})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {canSignNow && (
            <>
              <span className="hidden sm:inline text-xs font-mono tabular-nums text-slate-600">
                {completedRequiredCount}/{requiredMyFields.length} required
              </span>
              {!allRequiredComplete && (
                <button
                  type="button"
                  onClick={jumpToNextField}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Next Field
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                disabled={!allRequiredComplete || submitting}
                onClick={handleFinishAndSeal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-4 h-4" />
                {submitting ? 'Flattening & Sealing PDF...' : 'Finish & Protect PDF'}
              </button>
            </>
          )}

          {(isCompletedEnvelope || completedResult?.completed) && (
            <button
              type="button"
              onClick={handleDownloadProtectedPdf}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              Download Protected PDF
            </button>
          )}
        </div>
      </header>

      {/* Banners */}
      {errorMsg && (
        <div className="bg-red-50 border-b border-red-200 px-6 py-2.5 text-xs text-red-700 text-center">
          {errorMsg}
        </div>
      )}

      {priorUnsigned && (
        <div className="bg-amber-50 border-b border-amber-200 px-6 py-3 text-xs text-amber-800 text-center">
          Sequential signing is enabled. Waiting for {priorUnsigned.name} ({priorUnsigned.email}) to
          sign before your turn.
        </div>
      )}

      {isVoided && (
        <div className="bg-red-50 border-b border-red-200 px-6 py-3 text-xs text-red-800 text-center">
          This envelope was voided by the sender and can no longer be signed.
        </div>
      )}

      {/* Completion Confirmation Card */}
      {(completedResult || isCompletedEnvelope || isAlreadySigned) && (
        <div className="max-w-3xl w-full mx-auto mt-6 px-4">
          <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {completedResult?.completed || isCompletedEnvelope
                    ? 'Document Signed, Flattened & Protected'
                    : 'Your Signature Has Been Recorded'}
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  {completedResult?.completed || isCompletedEnvelope
                    ? 'All signatures are embedded into the PDF page stream with an attached Certificate of Completion (IP address, UTC timestamps, and email verification).'
                    : 'Your verified signature is locked. The final protected PDF will seal once remaining signers finish.'}
                </p>
                {(completedResult?.finalSealedSha256 || bundle.envelope.finalSealedSha256) && (
                  <p className="text-[11px] font-mono text-emerald-700 mt-2 break-all">
                    Final PDF SHA-256:{' '}
                    {completedResult?.finalSealedSha256 || bundle.envelope.finalSealedSha256}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowAuditModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
              >
                <FileCheck2 className="w-3.5 h-3.5" />
                Audit Trail
              </button>
              {(completedResult?.completed || isCompletedEnvelope) && (
                <button
                  type="button"
                  onClick={handleDownloadProtectedPdf}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PDF
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sender Message */}
      {bundle.envelope.message && !completedResult && !isCompletedEnvelope && (
        <div className="max-w-3xl w-full mx-auto mt-5 px-4">
          <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Note from sender: </span>
            {bundle.envelope.message}
          </div>
        </div>
      )}

      {/* Document Pages */}
      <main className="flex-1 p-6 lg:p-8 space-y-8">
        {Array.from({ length: pdfDoc.numPages }, (_, pageIndex) => {
          const pageFields = fields.filter((f) => f.pageIndex === pageIndex);
          return (
            <PdfPageCanvas key={pageIndex} pdfDoc={pdfDoc} pageIndex={pageIndex} zoom={1}>
              {!isCompletedEnvelope &&
                !completedResult?.completed &&
                pageFields.map((field) => {
                  const isMine = field.recipientId === recipient.id;
                  const filled = isFieldFilled(field);
                  const isEditingText = editingTextFieldId === field.id;

                  return (
                    <div
                      key={field.id}
                      id={`sign-field-${field.id}`}
                      onClick={() => handleFieldClick(field)}
                      style={{
                        left: `${field.xPct}%`,
                        top: `${field.yPct}%`,
                        width: `${field.widthPct}%`,
                        height: `${field.heightPct}%`,
                      }}
                      className={`absolute rounded flex items-center justify-center transition-all ${
                        isMine && canSignNow ? 'cursor-pointer' : 'cursor-default opacity-80'
                      } ${
                        filled
                          ? 'border border-emerald-500/60 bg-emerald-50/20'
                          : isMine
                            ? 'border-2 border-blue-700 bg-blue-50/70 hover:bg-blue-100/70'
                            : 'border border-slate-300 bg-slate-100/60'
                      }`}
                    >
                      {(field.type === 'signature' || field.type === 'initials') &&
                      field.signatureDataUrl ? (
                        <img
                          src={field.signatureDataUrl}
                          alt={field.label}
                          className="max-w-full max-h-full object-contain p-0.5 pointer-events-none"
                        />
                      ) : field.type === 'checkbox' ? (
                        <div
                          className={`w-4 h-4 rounded border flex items-center justify-center text-xs font-bold ${
                            field.value === 'true'
                              ? 'bg-blue-700 border-blue-700 text-white'
                              : 'bg-white border-slate-400'
                          }`}
                        >
                          {field.value === 'true' ? '✓' : ''}
                        </div>
                      ) : isEditingText ? (
                        <input
                          type="text"
                          autoFocus
                          value={field.value}
                          onChange={(e) => applyFieldValue(field.id, e.target.value)}
                          onBlur={() => setEditingTextFieldId(null)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') setEditingTextFieldId(null);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className="w-full h-full px-1.5 text-xs bg-white border border-blue-600 rounded focus:outline-none"
                        />
                      ) : field.value ? (
                        <span className="text-xs font-medium text-slate-900 truncate px-1.5">
                          {field.value}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-800 px-1.5 truncate">
                          {(field.type === 'signature' || field.type === 'initials') && (
                            <PenTool className="w-3 h-3 shrink-0" />
                          )}
                          {isMine ? field.label : 'Other Signer'}
                        </span>
                      )}
                    </div>
                  );
                })}
            </PdfPageCanvas>
          );
        })}
      </main>

      {activeModalField && (
        <SignatureModal
          mode={activeModalField.type === 'initials' ? 'initials' : 'signature'}
          defaultName={user.displayName || recipient.name}
          onClose={() => setActiveModalField(null)}
          onAdopt={(dataUrl, fallbackText) => {
            if (activeModalField.type === 'initials') {
              setCachedInitialsUrl(dataUrl);
            } else {
              setCachedSignatureUrl(dataUrl);
            }
            applyFieldValue(activeModalField.id, fallbackText, dataUrl);
            setActiveModalField(null);
          }}
        />
      )}

      {showAuditModal && (
        <AuditTrailModal
          bundle={bundle}
          onClose={() => setShowAuditModal(false)}
          onDownloadSealed={
            completedResult?.completed || isCompletedEnvelope
              ? handleDownloadProtectedPdf
              : undefined
          }
        />
      )}
    </div>
  );
}
