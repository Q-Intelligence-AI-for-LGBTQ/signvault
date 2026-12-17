import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckSquare,
  Copy,
  ExternalLink,
  PenTool,
  Plus,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  Type,
  User as UserIcon,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  generateSafeId,
  loadEnvelopeBundle,
  loadEnvelopePdfBytes,
  saveEnvelopeDraft,
  sendEnvelope,
} from '../lib/envelopeService';
import { loadPdfDocument } from '../lib/pdfEngine';
import {
  FIELD_TYPE_CONFIG,
  RECIPIENT_COLORS,
  type EnvelopeBundle,
  type FieldType,
  type Recipient,
  type SignatureField,
} from '../types/signing';
import { PdfPageCanvas } from './PdfPageCanvas';

interface PreparationStudioProps {
  user: User;
  envelopeId: string;
  onBack: () => void;
  onOpenSigningLink: (tokenId: string) => void;
}

const PALETTE_ITEMS: { type: FieldType; label: string; icon: typeof PenTool }[] = [
  { type: 'signature', label: 'Signature', icon: PenTool },
  { type: 'initials', label: 'Initials', icon: Type },
  { type: 'date', label: 'Date Signed', icon: Calendar },
  { type: 'name', label: 'Full Name', icon: UserIcon },
  { type: 'text', label: 'Text Input', icon: Type },
  { type: 'checkbox', label: 'Checkbox', icon: CheckSquare },
];

export function PreparationStudio({
  user,
  envelopeId,
  onBack,
  onOpenSigningLink,
}: PreparationStudioProps) {
  const [loading, setLoading] = useState(true);
  const [bundle, setBundle] = useState<EnvelopeBundle | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sequentialSigning, setSequentialSigning] = useState(false);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [existingRecipientIds, setExistingRecipientIds] = useState<string[]>([]);
  const [fields, setFields] = useState<SignatureField[]>([]);
  const [existingFieldIds, setExistingFieldIds] = useState<string[]>([]);
  const [activeRecipientId, setActiveRecipientId] = useState<string>('');
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [statusNotice, setStatusNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [sentLinks, setSentLinks] = useState<Recipient[] | null>(null);
  const [copiedTokenId, setCopiedTokenId] = useState('');

  // Quick Add Recipient inline state
  const [newRecName, setNewRecName] = useState('');
  const [newRecEmail, setNewRecEmail] = useState('');
  const [showAddRec, setShowAddRec] = useState(false);

  // Pointer drag / resize refs
  const interactionRef = useRef<{
    mode: 'move' | 'resize';
    fieldId: string;
    startX: number;
    startY: number;
    origXPct: number;
    origYPct: number;
    origWPct: number;
    origHPct: number;
    pageWidth: number;
    pageHeight: number;
  } | null>(null);

  useEffect(() => {
    let mounted = true;
    async function init() {
      setLoading(true);
      setErrorMsg('');
      try {
        const [loadedBundle, sourceBytes] = await Promise.all([
          loadEnvelopeBundle(envelopeId),
          loadEnvelopePdfBytes(envelopeId, 'source'),
        ]);
        const docProxy = await loadPdfDocument(sourceBytes);
        if (!mounted) return;
        setBundle(loadedBundle);
        setPdfDoc(docProxy);
        setTitle(loadedBundle.envelope.title);
        setMessage(loadedBundle.envelope.message);
        setSequentialSigning(loadedBundle.envelope.sequentialSigning);
        setRecipients(loadedBundle.recipients);
        setExistingRecipientIds(loadedBundle.recipients.map((r) => r.id));
        setFields(loadedBundle.fields);
        setExistingFieldIds(loadedBundle.fields.map((f) => f.id));
        if (loadedBundle.recipients.length > 0) {
          setActiveRecipientId(loadedBundle.recipients[0].id);
        }
      } catch (err) {
        if (mounted) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load document studio.');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    init();
    return () => {
      mounted = false;
    };
  }, [envelopeId]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (!selectedFieldId) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        setFields((prev) => prev.filter((f) => f.id !== selectedFieldId));
        setSelectedFieldId(null);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedFieldId]);

  function getRecipientColor(recId: string): string {
    return recipients.find((r) => r.id === recId)?.color || RECIPIENT_COLORS[0];
  }

  function getRecipientName(recId: string): string {
    return recipients.find((r) => r.id === recId)?.name || 'Unassigned';
  }

  function createFieldAt(type: FieldType, pageIndex: number, xPct: number, yPct: number) {
    const targetRecId = activeRecipientId || recipients[0]?.id;
    if (!targetRecId) {
      setErrorMsg('Add a recipient before placing fields.');
      return;
    }
    const cfg = FIELD_TYPE_CONFIG[type];
    const clampedX = Math.max(0, Math.min(100 - cfg.defaultWidthPct, xPct));
    const clampedY = Math.max(0, Math.min(100 - cfg.defaultHeightPct, yPct));

    const newField: SignatureField = {
      id: generateSafeId('fld'),
      recipientId: targetRecId,
      type,
      label: cfg.label,
      pageIndex,
      xPct: Number(clampedX.toFixed(2)),
      yPct: Number(clampedY.toFixed(2)),
      widthPct: cfg.defaultWidthPct,
      heightPct: cfg.defaultHeightPct,
      required: true,
      value: '',
      signatureDataUrl: '',
      completedByUid: '',
      completedAt: null,
    };

    setFields((prev) => [...prev, newField]);
    setSelectedFieldId(newField.id);
    setErrorMsg('');
  }

  function handleDropOnPage(
    e: React.DragEvent<HTMLDivElement>,
    pageIndex: number,
    rect: DOMRect,
  ) {
    const fieldType = e.dataTransfer.getData('application/signvault-field') as FieldType;
    if (!fieldType || !FIELD_TYPE_CONFIG[fieldType]) return;

    const cfg = FIELD_TYPE_CONFIG[fieldType];
    const rawXPct = ((e.clientX - rect.left) / rect.width) * 100 - cfg.defaultWidthPct / 2;
    const rawYPct = ((e.clientY - rect.top) / rect.height) * 100 - cfg.defaultHeightPct / 2;
    createFieldAt(fieldType, pageIndex, rawXPct, rawYPct);
  }

  function handleFieldPointerDown(
    e: React.PointerEvent<HTMLDivElement>,
    field: SignatureField,
    mode: 'move' | 'resize',
  ) {
    e.stopPropagation();
    const overlayEl = (e.currentTarget.closest('.pdf-overlay-container') as HTMLElement) ||
      e.currentTarget.parentElement;
    if (!overlayEl) return;
    const rect = overlayEl.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelectedFieldId(field.id);

    interactionRef.current = {
      mode,
      fieldId: field.id,
      startX: e.clientX,
      startY: e.clientY,
      origXPct: field.xPct,
      origYPct: field.yPct,
      origWPct: field.widthPct,
      origHPct: field.heightPct,
      pageWidth: rect.width,
      pageHeight: rect.height,
    };
  }

  function handleFieldPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const state = interactionRef.current;
    if (!state) return;
    const dxPct = ((e.clientX - state.startX) / state.pageWidth) * 100;
    const dyPct = ((e.clientY - state.startY) / state.pageHeight) * 100;

    setFields((prev) =>
      prev.map((f) => {
        if (f.id !== state.fieldId) return f;
        if (state.mode === 'move') {
          const nextX = Math.max(0, Math.min(100 - f.widthPct, state.origXPct + dxPct));
          const nextY = Math.max(0, Math.min(100 - f.heightPct, state.origYPct + dyPct));
          return { ...f, xPct: Number(nextX.toFixed(2)), yPct: Number(nextY.toFixed(2)) };
        }
        const nextW = Math.max(4, Math.min(100 - f.xPct, state.origWPct + dxPct));
        const nextH = Math.max(3, Math.min(100 - f.yPct, state.origHPct + dyPct));
        return { ...f, widthPct: Number(nextW.toFixed(2)), heightPct: Number(nextH.toFixed(2)) };
      }),
    );
  }

  function handleFieldPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    interactionRef.current = null;
  }

  function handleAddRecipient(e: React.FormEvent) {
    e.preventDefault();
    if (!newRecName.trim() || !newRecEmail.trim()) return;
    if (recipients.length >= 10) return;

    const newRec: Recipient = {
      id: generateSafeId('rec'),
      name: newRecName.trim(),
      email: newRecEmail.trim().toLowerCase(),
      color: RECIPIENT_COLORS[recipients.length % RECIPIENT_COLORS.length],
      order: recipients.length + 1,
      status: 'pending',
      tokenId: generateSafeId('tok'),
      signedByUid: '',
      signedByEmail: '',
      emailVerified: false,
      signerIp: '',
      userAgent: '',
      viewedAt: null,
      signedAt: null,
    };

    setRecipients((prev) => [...prev, newRec]);
    setActiveRecipientId(newRec.id);
    setNewRecName('');
    setNewRecEmail('');
    setShowAddRec(false);
  }

  async function handleSaveDraft() {
    setSaving(true);
    setErrorMsg('');
    setStatusNotice('');
    try {
      await saveEnvelopeDraft({
        envelopeId,
        title,
        message,
        sequentialSigning,
        recipients,
        existingRecipientIds,
        fields,
        existingFieldIds,
      });
      setExistingRecipientIds(recipients.map((r) => r.id));
      setExistingFieldIds(fields.map((f) => f.id));
      setStatusNotice('Draft saved to cloud');
      setTimeout(() => setStatusNotice(''), 2800);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save draft.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSend() {
    setSending(true);
    setErrorMsg('');
    try {
      const sentRecipients = await sendEnvelope({
        user,
        envelopeId,
        title,
        message,
        sequentialSigning,
        recipients,
        existingRecipientIds,
        fields,
        existingFieldIds,
      });
      setExistingRecipientIds(sentRecipients.map((r) => r.id));
      setExistingFieldIds(fields.map((f) => f.id));
      setSentLinks(sentRecipients);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send envelope.');
    } finally {
      setSending(false);
    }
  }

  const selectedField = fields.find((f) => f.id === selectedFieldId) || null;
  const isDraft = bundle?.envelope.status === 'draft';

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-8">
        <div className="text-sm text-slate-600">Loading PDF preparation studio...</div>
      </div>
    );
  }

  if (!bundle || !pdfDoc) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-8 gap-4">
        <p className="text-sm text-red-600">{errorMsg || 'Document could not be loaded.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg"
        >
          Back to Envelopes
        </button>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-slate-100 overflow-hidden">
      {/* Studio Top Bar */}
      <header className="h-14 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            Envelopes
          </button>
          <span className="text-slate-300">/</span>
          <span className="text-sm font-semibold text-slate-900 truncate">{title}</span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {statusNotice && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
              <Check className="w-3.5 h-3.5" />
              {statusNotice}
            </span>
          )}
          <div className="hidden sm:flex items-center gap-1 border border-slate-200 rounded-lg px-1.5 py-1 bg-slate-50">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
              className="p-1 text-slate-600 hover:text-slate-900"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs font-mono tabular-nums text-slate-700 w-11 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.15).toFixed(2))))}
              className="p-1 text-slate-600 hover:text-slate-900"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          {isDraft && (
            <>
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save Draft'}
              </button>
              <button
                type="button"
                onClick={handleSend}
                disabled={sending}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                {sending ? 'Sending...' : 'Send for Signing'}
              </button>
            </>
          )}
        </div>
      </header>

      {errorMsg && (
        <div className="bg-red-50 border-b border-red-200 px-6 py-2 text-xs text-red-700 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* 3-Column Studio Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Sidebar: Recipients & Draggable Field Palette */}
        <aside className="w-68 bg-white border-r border-slate-200 p-4 overflow-y-auto shrink-0 space-y-6">
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-xs font-semibold text-slate-900">Assign To Recipient</h3>
              {isDraft && (
                <button
                  type="button"
                  onClick={() => setShowAddRec((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              {recipients.map((rec) => {
                const active = rec.id === activeRecipientId;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => setActiveRecipientId(rec.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg border transition-colors flex items-center gap-2.5 ${
                      active
                        ? 'border-blue-600 bg-blue-50/60'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: rec.color }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-slate-900 truncate">{rec.name}</div>
                      <div className="text-[11px] text-slate-500 truncate">{rec.email}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {showAddRec && isDraft && (
              <form onSubmit={handleAddRecipient} className="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                <input
                  type="text"
                  value={newRecName}
                  onChange={(e) => setNewRecName(e.target.value)}
                  placeholder="Recipient name"
                  required
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white"
                />
                <input
                  type="email"
                  value={newRecEmail}
                  onChange={(e) => setNewRecEmail(e.target.value)}
                  placeholder="Recipient email"
                  required
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white"
                />
                <button
                  type="submit"
                  className="w-full py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  Add Signer
                </button>
              </form>
            )}
          </div>

          <div className="border-t border-slate-200 pt-5">
            <h3 className="text-xs font-semibold text-slate-900 mb-1">Drag & Drop Fields</h3>
            <p className="text-[11px] text-slate-500 mb-3">
              Drag any field onto a PDF page, or click to add directly to page 1.
            </p>
            <div className="space-y-2">
              {PALETTE_ITEMS.map((item) => {
                const Icon = item.icon;
                const recColor = getRecipientColor(activeRecipientId);
                return (
                  <div
                    key={item.type}
                    draggable={isDraft}
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/signvault-field', item.type);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    onClick={() => {
                      if (isDraft) {
                        createFieldAt(item.type, 0, 12, 74);
                      }
                    }}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg border border-slate-200 bg-white hover:border-blue-500 hover:bg-blue-50/30 transition-colors ${
                      isDraft ? 'cursor-grab active:cursor-grabbing' : 'opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <span
                      className="w-6 h-6 rounded flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: recColor }}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <span className="text-xs font-medium text-slate-800">{item.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 text-[11px] text-slate-500 space-y-1.5">
            <div className="flex items-center gap-1.5 font-medium text-slate-700">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-700" />
              Protected PDF Output
            </div>
            <p>
              All fields flatten into the PDF stream and compile an audit certificate with IP, UTC
              timestamps, and email verification status.
            </p>
          </div>
        </aside>

        {/* Center PDF Canvas Stack */}
        <main
          className="flex-1 overflow-auto p-6 lg:p-8 space-y-8"
          onClick={() => setSelectedFieldId(null)}
        >
          {Array.from({ length: pdfDoc.numPages }, (_, pageIndex) => {
            const pageFields = fields.filter((f) => f.pageIndex === pageIndex);
            return (
              <PdfPageCanvas
                key={pageIndex}
                pdfDoc={pdfDoc}
                pageIndex={pageIndex}
                zoom={zoom}
                onDropField={isDraft ? handleDropOnPage : undefined}
              >
                <div className="pdf-overlay-container absolute inset-0">
                  {pageFields.map((field) => {
                    const color = getRecipientColor(field.recipientId);
                    const selected = field.id === selectedFieldId;
                    return (
                      <div
                        key={field.id}
                        style={{
                          left: `${field.xPct}%`,
                          top: `${field.yPct}%`,
                          width: `${field.widthPct}%`,
                          height: `${field.heightPct}%`,
                          borderColor: color,
                          backgroundColor: `${color}18`,
                        }}
                        onPointerDown={(e) => isDraft && handleFieldPointerDown(e, field, 'move')}
                        onPointerMove={handleFieldPointerMove}
                        onPointerUp={handleFieldPointerUp}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedFieldId(field.id);
                        }}
                        className={`absolute border-2 rounded flex items-center justify-center px-2 select-none transition-shadow ${
                          isDraft ? 'cursor-move' : 'cursor-default'
                        } ${selected ? 'ring-2 ring-blue-600 ring-offset-1 z-20' : 'z-10'}`}
                      >
                        <span
                          className="text-[11px] font-semibold truncate pointer-events-none"
                          style={{ color }}
                        >
                          {field.label}
                          {field.required ? ' *' : ''}
                        </span>

                        {isDraft && selected && (
                          <div
                            onPointerDown={(e) => handleFieldPointerDown(e, field, 'resize')}
                            onPointerMove={handleFieldPointerMove}
                            onPointerUp={handleFieldPointerUp}
                            className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-white border-2 border-blue-700 rounded-sm cursor-nwse-resize"
                            title="Drag to resize"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </PdfPageCanvas>
            );
          })}
        </main>

        {/* Right Inspector Panel */}
        <aside className="hidden xl:flex w-72 bg-white border-l border-slate-200 p-4 flex-col justify-between overflow-y-auto shrink-0">
          {selectedField ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900">Field Properties</h3>
                {isDraft && (
                  <button
                    type="button"
                    onClick={() => {
                      setFields((prev) => prev.filter((f) => f.id !== selectedField.id));
                      setSelectedFieldId(null);
                    }}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                    aria-label="Delete field"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Field Label</label>
                <input
                  type="text"
                  disabled={!isDraft}
                  value={selectedField.label}
                  onChange={(e) =>
                    setFields((prev) =>
                      prev.map((f) =>
                        f.id === selectedField.id ? { ...f, label: e.target.value } : f,
                      ),
                    )
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Assigned Recipient
                </label>
                <select
                  disabled={!isDraft}
                  value={selectedField.recipientId}
                  onChange={(e) =>
                    setFields((prev) =>
                      prev.map((f) =>
                        f.id === selectedField.id ? { ...f, recipientId: e.target.value } : f,
                      ),
                    )
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {recipients.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.email})
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isDraft}
                  checked={selectedField.required}
                  onChange={(e) =>
                    setFields((prev) =>
                      prev.map((f) =>
                        f.id === selectedField.id ? { ...f, required: e.target.checked } : f,
                      ),
                    )
                  }
                  className="rounded border-slate-300 text-blue-700"
                />
                Required to complete signing
              </label>

              <div className="border-t border-slate-200 pt-3 grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums text-slate-500">
                <div>Page: {selectedField.pageIndex + 1}</div>
                <div>Type: {selectedField.type}</div>
                <div>X: {selectedField.xPct}%</div>
                <div>Y: {selectedField.yPct}%</div>
                <div>W: {selectedField.widthPct}%</div>
                <div>H: {selectedField.heightPct}%</div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <h3 className="text-xs font-semibold text-slate-900">Envelope Configuration</h3>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Title</label>
                <input
                  type="text"
                  disabled={!isDraft}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Recipient Message
                </label>
                <textarea
                  rows={3}
                  disabled={!isDraft}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg resize-none"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isDraft}
                  checked={sequentialSigning}
                  onChange={(e) => setSequentialSigning(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                Enforce sequential signing order
              </label>

              <div className="border-t border-slate-200 pt-4 space-y-2">
                <div className="text-xs font-semibold text-slate-900">
                  Placed Fields ({fields.length})
                </div>
                {fields.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No fields placed yet. Drag a field from the left toolbar onto a document page.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-64 overflow-y-auto">
                    {fields.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setSelectedFieldId(f.id)}
                        className="w-full text-left px-2.5 py-1.5 rounded border border-slate-200 hover:bg-slate-50 text-xs flex items-center justify-between gap-2"
                      >
                        <span className="truncate font-medium text-slate-800">{f.label}</span>
                        <span className="text-[11px] text-slate-500 truncate">
                          P{f.pageIndex + 1} · {getRecipientName(f.recipientId)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="border-t border-slate-200 pt-4 text-[11px] text-slate-500 font-mono tabular-nums space-y-1">
            <div>Source SHA-256</div>
            <div className="truncate text-slate-700">{bundle.envelope.sourceSha256}</div>
          </div>
        </aside>
      </div>

      {/* Sent Shareable Signing Links Modal */}
      {sentLinks && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl overflow-hidden">
            <div className="px-6 py-5 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Envelope Sent — Shareable Signing Links Ready
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Share each recipient&apos;s unique signing link. Upon completion, a flattened,
                cryptographically verified PDF with an audit certificate will be generated.
              </p>
            </div>
            <div className="p-6 space-y-3 max-h-[60vh] overflow-y-auto">
              {sentLinks.map((rec) => {
                const url = `${window.location.origin}/?sign=${rec.tokenId}`;
                const copied = copiedTokenId === rec.tokenId;
                return (
                  <div
                    key={rec.id}
                    className="border border-slate-200 rounded-lg p-3.5 space-y-2 bg-slate-50"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: rec.color }}
                        />
                        <span>{rec.name}</span>
                        <span className="text-xs text-slate-500 font-normal">({rec.email})</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenSigningLink(rec.tokenId)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                      >
                        Open Signing View
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={url}
                        className="flex-1 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded text-slate-700"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(url);
                          setCopiedTokenId(rec.tokenId);
                          setTimeout(() => setCopiedTokenId(''), 2000);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded whitespace-nowrap shrink-0"
                      >
                        {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copied ? 'Copied' : 'Copy Link'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={onBack}
                className="px-5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
              >
                Done & Return to Envelopes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
