import { CheckCircle2, Clock, ShieldCheck, X } from 'lucide-react';
import type { EnvelopeBundle } from '../types/signing';

interface AuditTrailModalProps {
  bundle: EnvelopeBundle;
  onClose: () => void;
  onDownloadSealed?: () => void;
}

function formatUtc(d: Date | null): string {
  if (!d) return 'Pending';
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function AuditTrailModal({ bundle, onClose, onDownloadSealed }: AuditTrailModalProps) {
  const { envelope, recipients, auditEvents } = bundle;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Certificate of Completion & Audit Trail
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              {envelope.title} · {envelope.id}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg"
            aria-label="Close audit trail"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {/* Cryptographic Fingerprints */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <ShieldCheck className="w-4 h-4 text-blue-700" />
              Cryptographic SHA-256 Fingerprints
            </div>
            <div className="grid grid-cols-1 gap-2 text-xs">
              <div>
                <span className="text-slate-500 block">Source PDF SHA-256</span>
                <span className="font-mono text-slate-800 break-all">{envelope.sourceSha256}</span>
              </div>
              {envelope.signedContentSha256 && (
                <div>
                  <span className="text-slate-500 block">Signed Pages SHA-256 (Embedded in Certificate)</span>
                  <span className="font-mono text-slate-800 break-all">
                    {envelope.signedContentSha256}
                  </span>
                </div>
              )}
              {envelope.finalSealedSha256 && (
                <div>
                  <span className="text-slate-500 block">Final Sealed PDF SHA-256 (Verifiable Output)</span>
                  <span className="font-mono text-emerald-700 font-medium break-all">
                    {envelope.finalSealedSha256}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Signer Verification Status */}
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-3">
              Signer Verification & IP Record
            </h3>
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-200">
              {recipients.map((rec) => (
                <div key={rec.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: rec.color }}
                      />
                      <span>{rec.name}</span>
                      <span className="text-slate-400 font-normal">·</span>
                      <span className="text-xs text-slate-600 font-normal">
                        {rec.signedByEmail || rec.email}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                      <span>IP: {rec.signerIp || 'Awaiting access'}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {rec.emailVerified ? 'Email Verified (Google OAuth)' : 'Verification Pending'}
                      </span>
                    </div>
                  </div>
                  <div className="text-right text-xs font-mono tabular-nums space-y-1 shrink-0">
                    <div className="inline-flex items-center gap-1.5 font-sans font-medium">
                      {rec.status === 'signed' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Signed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700">
                          <Clock className="w-3.5 h-3.5" />
                          {rec.status === 'viewed' ? 'Viewed' : 'Pending'}
                        </span>
                      )}
                    </div>
                    <div className="text-slate-500">{formatUtc(rec.signedAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Chronological Audit Log */}
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-3">
              Chronological Event Timeline
            </h3>
            <div className="border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3 font-medium">Event</th>
                    <th className="py-2.5 px-3 font-medium">Actor & Email Status</th>
                    <th className="py-2.5 px-3 font-medium">IP Address</th>
                    <th className="py-2.5 px-3 font-medium text-right">Timestamp (UTC)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {auditEvents.map((evt) => (
                    <tr key={evt.id} className="hover:bg-slate-50/60">
                      <td className="py-2.5 px-3 font-medium text-slate-900 capitalize whitespace-nowrap">
                        {evt.action}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        <div>{evt.actorEmail || evt.actorName}</div>
                        <div className="text-slate-500">
                          {evt.emailVerified ? 'Verified Email' : 'Unverified'} · {evt.details}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {evt.ipAddress}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 text-right whitespace-nowrap">
                        {formatUtc(evt.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 bg-slate-50 border-t border-slate-200">
          {envelope.status === 'completed' && onDownloadSealed && (
            <button
              type="button"
              onClick={onDownloadSealed}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Download Sealed PDF
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
