import { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  History,
  Link2,
  PenTool,
  Plus,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  deleteDraftEnvelope,
  loadEnvelopeBundle,
  loadEnvelopePdfBytes,
  voidEnvelope,
} from '../lib/envelopeService';
import { triggerPdfDownload } from '../lib/pdfEngine';
import type { Envelope, EnvelopeBundle } from '../types/signing';
import { AuditTrailModal } from './AuditTrailModal';

interface DashboardViewProps {
  user: User;
  envelopes: Envelope[];
  loading: boolean;
  onRefresh: () => void;
  onNewEnvelope: () => void;
  onOpenDraft: (envelopeId: string) => void;
  onOpenSigningToken: (tokenId: string) => void;
}

type FilterTab = 'all' | 'action_required' | 'waiting' | 'completed' | 'draft';

export function DashboardView({
  user,
  envelopes,
  loading,
  onRefresh,
  onNewEnvelope,
  onOpenDraft,
  onOpenSigningToken,
}: DashboardViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<FilterTab>('all');
  const [auditBundle, setAuditBundle] = useState<EnvelopeBundle | null>(null);
  const [linksBundle, setLinksBundle] = useState<EnvelopeBundle | null>(null);
  const [copiedTokenId, setCopiedTokenId] = useState('');
  const [busyId, setBusyId] = useState('');
  const [actionError, setActionError] = useState('');

  const userEmail = (user.email || '').toLowerCase();

  const isActionRequired = (env: Envelope) =>
    (env.status === 'sent' || env.status === 'partially_signed') &&
    env.recipientEmails.includes(userEmail);

  const isWaiting = (env: Envelope) =>
    (env.status === 'sent' || env.status === 'partially_signed') &&
    env.ownerId === user.uid &&
    !env.recipientEmails.includes(userEmail);

  const counts = {
    actionRequired: envelopes.filter(isActionRequired).length,
    waiting: envelopes.filter(
      (e) => e.status === 'sent' || e.status === 'partially_signed',
    ).length,
    completed: envelopes.filter((e) => e.status === 'completed').length,
    drafts: envelopes.filter((e) => e.status === 'draft').length,
  };

  const filtered = envelopes.filter((env) => {
    const matchesSearch =
      !searchQuery.trim() ||
      env.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      env.recipientEmails.some((em) => em.includes(searchQuery.toLowerCase()));

    if (!matchesSearch) return false;
    if (filter === 'action_required') return isActionRequired(env);
    if (filter === 'waiting') return isWaiting(env);
    if (filter === 'completed') return env.status === 'completed';
    if (filter === 'draft') return env.status === 'draft';
    return true;
  });

  async function handleOpenAudit(envelopeId: string) {
    setBusyId(envelopeId);
    setActionError('');
    try {
      const b = await loadEnvelopeBundle(envelopeId);
      setAuditBundle(b);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load audit trail.');
    } finally {
      setBusyId('');
    }
  }

  async function handleOpenLinks(envelopeId: string) {
    setBusyId(envelopeId);
    setActionError('');
    try {
      const b = await loadEnvelopeBundle(envelopeId);
      setLinksBundle(b);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load signing links.');
    } finally {
      setBusyId('');
    }
  }

  async function handleDownloadSealed(env: Envelope) {
    setBusyId(env.id);
    setActionError('');
    try {
      const bytes = await loadEnvelopePdfBytes(env.id, 'sealed');
      triggerPdfDownload(
        bytes,
        `${env.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}-signed.pdf`,
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to download PDF.');
    } finally {
      setBusyId('');
    }
  }

  async function handleVoidOrDelete(env: Envelope) {
    setBusyId(env.id);
    setActionError('');
    try {
      if (env.status === 'draft') {
        await deleteDraftEnvelope(env.id);
      } else {
        await voidEnvelope(env.id, user);
      }
      onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyId('');
    }
  }

  function renderStatus(status: Envelope['status']) {
    if (status === 'completed') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Completed
        </span>
      );
    }
    if (status === 'sent' || status === 'partially_signed') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5" />
          {status === 'partially_signed' ? 'Partially Signed' : 'Awaiting Signature'}
        </span>
      );
    }
    if (status === 'voided') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5" />
          Voided
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 whitespace-nowrap">
        <FileText className="w-3.5 h-3.5" />
        Draft
      </span>
    );
  }

  return (
    <div className="space-y-6">
      {/* 4-Column Metric Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Action Required</div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1.5">
            {counts.actionRequired}
          </div>
          <div className="text-xs text-slate-500 mt-1">Assigned to your email</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">In Progress</div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1.5">
            {counts.waiting}
          </div>
          <div className="text-xs text-slate-500 mt-1">Waiting for signatures</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Completed PDFs</div>
          <div className="text-2xl font-semibold text-emerald-700 font-mono tabular-nums mt-1.5">
            {counts.completed}
          </div>
          <div className="text-xs text-slate-500 mt-1">Flattened & SHA-256 sealed</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Drafts</div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1.5">
            {counts.drafts}
          </div>
          <div className="text-xs text-slate-500 mt-1">In field placement</div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {(
            [
              ['all', 'All'],
              ['action_required', 'Action Required'],
              ['waiting', 'Waiting'],
              ['completed', 'Completed'],
              ['draft', 'Drafts'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === key
                  ? 'bg-white text-slate-900 border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search documents or recipients..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {actionError && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Envelopes Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-11 h-11 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <FileText className="w-5 h-5" />
            </div>
            <h2 className="text-sm font-semibold text-slate-900">
              {envelopes.length === 0 ? 'No signing envelopes yet' : 'No matching envelopes'}
            </h2>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Upload any PDF or Word (.docx) document or start from a legal template, drag signature
              fields onto the pages, and deliver protected PDFs.
            </p>
            {envelopes.length === 0 && (
              <button
                type="button"
                onClick={onNewEnvelope}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg mt-2"
              >
                <Plus className="w-4 h-4" />
                Create First Envelope
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Document</th>
                  <th className="py-3 px-4 font-medium">Recipients</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Updated</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filtered.map((env) => {
                  const isBusy = busyId === env.id;
                  return (
                    <tr key={env.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 truncate max-w-xs">
                          {env.title}
                        </div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                          {env.pageCount} page{env.pageCount > 1 ? 's' : ''} ·{' '}
                          {env.finalSealedSha256
                            ? `Sealed ${env.finalSealedSha256.slice(0, 10)}...`
                            : `ID ${env.id.slice(0, 12)}`}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-xs truncate">
                        {env.recipientEmails.join(', ') || 'None'}
                      </td>
                      <td className="py-3 px-4">{renderStatus(env.status)}</td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {env.updatedAt ? env.updatedAt.toLocaleDateString() : '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {env.status === 'draft' && env.ownerId === user.uid && (
                            <button
                              type="button"
                              onClick={() => onOpenDraft(env.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-md whitespace-nowrap"
                            >
                              <PenTool className="w-3.5 h-3.5" />
                              Edit & Place Fields
                            </button>
                          )}

                          {(env.status === 'sent' || env.status === 'partially_signed') && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleOpenLinks(env.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-md whitespace-nowrap"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                              Signing Links
                            </button>
                          )}

                          {env.status === 'completed' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDownloadSealed(env)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Protected PDF
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleOpenAudit(env.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md whitespace-nowrap"
                            title="View Audit Trail"
                          >
                            <History className="w-3.5 h-3.5" />
                            Audit
                          </button>

                          {env.ownerId === user.uid &&
                            (env.status === 'draft' ||
                              env.status === 'sent' ||
                              env.status === 'partially_signed') && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleVoidOrDelete(env)}
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                                title={env.status === 'draft' ? 'Delete Draft' : 'Void Envelope'}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Audit Modal */}
      {auditBundle && (
        <AuditTrailModal
          bundle={auditBundle}
          onClose={() => setAuditBundle(null)}
          onDownloadSealed={() => handleDownloadSealed(auditBundle.envelope)}
        />
      )}

      {/* Signing Links Modal */}
      {linksBundle && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Recipient Signing Links
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {linksBundle.envelope.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLinksBundle(null)}
                className="p-2 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-3 max-h-[60vh] overflow-y-auto">
              {linksBundle.recipients.map((rec) => {
                const url = `${window.location.origin}/?sign=${rec.tokenId}`;
                const copied = copiedTokenId === rec.tokenId;
                return (
                  <div
                    key={rec.id}
                    className="border border-slate-200 rounded-lg p-3.5 bg-slate-50 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: rec.color }}
                        />
                        <span>{rec.name}</span>
                        <span className="text-xs text-slate-500 font-normal">
                          · {rec.status === 'signed' ? 'Signed' : 'Pending'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setLinksBundle(null);
                          onOpenSigningToken(rec.tokenId);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                      >
                        {rec.status === 'signed' ? 'View' : 'Sign Now'}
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
                        {copied ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
