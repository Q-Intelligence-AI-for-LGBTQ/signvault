import { useState } from 'react';
import { FileText, Plus, Trash2, Upload, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { createDraftEnvelope } from '../lib/envelopeService';
import { convertDocxToPdf, generateTemplatePdf, getPdfPageCount } from '../lib/pdfEngine';
import type { TemplateId } from '../types/signing';

interface NewEnvelopeModalProps {
  user: User;
  initialTemplate?: TemplateId | null;
  onClose: () => void;
  onCreated: (envelopeId: string) => void;
}

const TEMPLATES: { id: TemplateId; title: string; summary: string }[] = [
  {
    id: 'nda',
    title: 'Mutual Non-Disclosure Agreement',
    summary: 'Standard 1-page bilateral NDA with confidentiality terms and execution block.',
  },
  {
    id: 'consulting',
    title: 'Independent Consulting Agreement',
    summary: 'Services scope, invoicing, IP assignment, and independent contractor terms.',
  },
  {
    id: 'offer',
    title: 'Executive Employment Offer Letter',
    summary: 'Role overview, compensation, equity vesting, and at-will acceptance.',
  },
];

export function NewEnvelopeModal({
  user,
  initialTemplate = null,
  onClose,
  onCreated,
}: NewEnvelopeModalProps) {
  const [sourceMode, setSourceMode] = useState<'upload' | 'template'>(
    initialTemplate ? 'template' : 'upload',
  );
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateId>(initialTemplate || 'nda');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [uploadedInputType, setUploadedInputType] = useState<'pdf' | 'docx' | null>(null);
  const [convertedPdfBytes, setConvertedPdfBytes] = useState<Uint8Array | null>(null);
  const [convertedPageCount, setConvertedPageCount] = useState<number>(0);
  const [convertingFile, setConvertingFile] = useState(false);

  const [title, setTitle] = useState(
    initialTemplate
      ? TEMPLATES.find((t) => t.id === initialTemplate)?.title || ''
      : '',
  );
  const [message, setMessage] = useState(
    'Please review and sign this agreement. A protected PDF with a Certificate of Completion will be generated upon completion.',
  );
  const [recipients, setRecipients] = useState<Array<{ name: string; email: string }>>([
    { name: '', email: '' },
  ]);
  const [sequentialSigning, setSequentialSigning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  async function handleFileSelect(file: File | undefined) {
    setErrorMsg('');
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
    const isDocx =
      file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      lowerName.endsWith('.docx');

    if (!isPdf && !isDocx) {
      if (lowerName.endsWith('.doc')) {
        setErrorMsg('Legacy .doc files are not supported. Please save as .docx or .pdf.');
      } else {
        setErrorMsg('Please upload a valid .pdf or .docx document.');
      }
      return;
    }

    if (file.size > 12_000_000) {
      setErrorMsg('Document file must be smaller than 12 MB.');
      return;
    }

    setConvertingFile(true);
    setUploadedFileName(file.name);
    setUploadedInputType(isDocx ? 'docx' : 'pdf');
    setConvertedPdfBytes(null);
    setConvertedPageCount(0);

    try {
      const buf = await file.arrayBuffer();
      const pdfBytes = isDocx ? await convertDocxToPdf(buf) : new Uint8Array(buf);
      const pages = await getPdfPageCount(pdfBytes);
      setConvertedPdfBytes(pdfBytes);
      setConvertedPageCount(pages);
      if (!title.trim()) {
        setTitle(file.name.replace(/\.(pdf|docx)$/i, ''));
      }
    } catch (err) {
      setUploadedFileName('');
      setUploadedInputType(null);
      setErrorMsg(
        err instanceof Error
          ? `Could not process file: ${err.message}`
          : 'Could not read or convert the selected document.',
      );
    } finally {
      setConvertingFile(false);
    }
  }

  function addRecipientRow() {
    if (recipients.length >= 10) return;
    setRecipients([...recipients, { name: '', email: '' }]);
  }

  function removeRecipientRow(idx: number) {
    if (recipients.length <= 1) return;
    setRecipients(recipients.filter((_, i) => i !== idx));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    const validRecipients = recipients.filter((r) => r.name.trim() && r.email.trim());
    if (validRecipients.length === 0) {
      setErrorMsg('Please enter at least one recipient name and email address.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    for (const r of validRecipients) {
      if (!emailRegex.test(r.email.trim())) {
        setErrorMsg(`Invalid email address: ${r.email}`);
        return;
      }
    }

    setSubmitting(true);
    try {
      let pdfBytes: Uint8Array;
      let resolvedTitle = title.trim();

      if (sourceMode === 'upload') {
        if (!convertedPdfBytes) {
          setErrorMsg('Please upload a PDF or DOCX file, or switch to a built-in template.');
          setSubmitting(false);
          return;
        }
        pdfBytes = convertedPdfBytes;
        if (!resolvedTitle) {
          resolvedTitle = uploadedFileName.replace(/\.(pdf|docx)$/i, '') || 'Untitled Document';
        }
      } else {
        const tpl = await generateTemplatePdf(selectedTemplate);
        pdfBytes = tpl.bytes;
        if (!resolvedTitle) {
          resolvedTitle = tpl.title;
        }
      }

      const envelopeId = await createDraftEnvelope({
        user,
        title: resolvedTitle,
        message,
        pdfBytes,
        recipients: validRecipients,
        sequentialSigning,
      });

      onCreated(envelopeId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create envelope.');
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Create New Signing Envelope</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload a PDF or Word (.docx) document, or start from a template. Final output is
              always delivered as a protected PDF.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-6">
          {/* Source Selector */}
          <div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit mb-4">
              <button
                type="button"
                onClick={() => setSourceMode('upload')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  sourceMode === 'upload'
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Upload PDF or DOCX
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceMode('template');
                  const t = TEMPLATES.find((item) => item.id === selectedTemplate);
                  if (t) setTitle(t.title);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  sourceMode === 'template'
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Use Legal Template
              </button>
            </div>

            {sourceMode === 'upload' ? (
              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFileSelect(e.dataTransfer.files?.[0]);
                }}
                className="flex flex-col items-center justify-center border border-dashed border-slate-300 hover:border-blue-600 bg-slate-50 rounded-lg p-6 text-center cursor-pointer transition-colors"
              >
                <Upload className="w-6 h-6 text-blue-700 mb-2" />
                <span className="text-sm font-medium text-slate-800">
                  {convertingFile
                    ? `Converting ${uploadedFileName} to PDF...`
                    : uploadedFileName || 'Drop your PDF or Word (.docx) file here or click to browse'}
                </span>
                <span className="text-xs text-slate-500 mt-1">
                  {convertedPdfBytes
                    ? `${
                        uploadedInputType === 'docx'
                          ? 'Converted DOCX to PDF · '
                          : 'PDF loaded · '
                      }${convertedPageCount} page${convertedPageCount > 1 ? 's' : ''} · Ready for field placement`
                    : 'Accepts .pdf and .docx up to 12 MB · Output delivered as protected PDF'}
                </span>
                <input
                  type="file"
                  accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="hidden"
                  onChange={(e) => handleFileSelect(e.target.files?.[0])}
                />
              </label>
            ) : (
              <div className="grid grid-cols-1 gap-2.5">
                {TEMPLATES.map((tpl) => {
                  const active = selectedTemplate === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        setSelectedTemplate(tpl.id);
                        setTitle(tpl.title);
                      }}
                      className={`text-left p-3.5 rounded-lg border transition-colors flex items-start gap-3 ${
                        active
                          ? 'border-blue-600 bg-blue-50/50'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <FileText
                        className={`w-5 h-5 shrink-0 mt-0.5 ${
                          active ? 'text-blue-700' : 'text-slate-400'
                        }`}
                      />
                      <div>
                        <div className="text-sm font-medium text-slate-900">{tpl.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{tpl.summary}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Document Details */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Document Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                maxLength={200}
                placeholder="e.g. Master Services Agreement — Acme Corp"
                className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Message for Recipients
              </label>
              <textarea
                rows={2}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={1000}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 resize-none"
              />
            </div>
          </div>

          {/* Recipients */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-700">
                Recipients ({recipients.length}/10)
              </label>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sequentialSigning}
                    onChange={(e) => setSequentialSigning(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  Enforce signing order
                </label>
                <button
                  type="button"
                  onClick={addRecipientRow}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Recipient
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {recipients.map((rec, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="w-6 text-xs font-mono tabular-nums text-slate-400 text-center shrink-0">
                    {idx + 1}.
                  </span>
                  <input
                    type="text"
                    value={rec.name}
                    onChange={(e) => {
                      const next = [...recipients];
                      next[idx] = { ...next[idx], name: e.target.value };
                      setRecipients(next);
                    }}
                    placeholder="Full Name"
                    maxLength={120}
                    className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                  <input
                    type="email"
                    value={rec.email}
                    onChange={(e) => {
                      const next = [...recipients];
                      next[idx] = { ...next[idx], email: e.target.value };
                      setRecipients(next);
                    }}
                    placeholder="Email address"
                    maxLength={200}
                    className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => removeRecipientRow(idx)}
                    disabled={recipients.length <= 1}
                    className="p-2 text-slate-400 hover:text-red-600 disabled:opacity-30"
                    aria-label="Remove recipient"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              Need to test signing immediately? Enter your own email ({user.email}) or open the
              generated signing link directly after sending.
            </p>
          </div>

          {errorMsg && (
            <div className="bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || convertingFile}
              className="px-5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {submitting ? 'Preparing Studio...' : 'Continue to Field Placement'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
