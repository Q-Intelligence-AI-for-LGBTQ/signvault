import { useState } from 'react';
import { CheckCircle2, FileCheck2, ShieldAlert, Upload } from 'lucide-react';
import { verifyPdfBytesAgainstLedger } from '../lib/envelopeService';
import type { VerificationEntry } from '../types/signing';

export function VerifyPdfView() {
  const [checking, setChecking] = useState(false);
  const [fileName, setFileName] = useState('');
  const [computedSha256, setComputedSha256] = useState('');
  const [verifiedEntry, setVerifiedEntry] = useState<VerificationEntry | null>(null);
  const [checkedOnce, setCheckedOnce] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setErrorMsg('');
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrorMsg('Please drop a valid .pdf document.');
      return;
    }

    setChecking(true);
    setFileName(file.name);
    setCheckedOnce(false);
    try {
      const buffer = await file.arrayBuffer();
      const result = await verifyPdfBytesAgainstLedger(new Uint8Array(buffer));
      setComputedSha256(result.sha256);
      setVerifiedEntry(result.entry);
      setCheckedOnce(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to verify PDF file.');
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
          Verify Protected PDF Integrity
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Drop any signed PDF sealed by SignVault to compute its live SHA-256 fingerprint and verify
          that zero bytes were altered after signing.
        </p>
      </div>

      <label
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          handleFile(e.dataTransfer.files?.[0]);
        }}
        className="flex flex-col items-center justify-center bg-white border border-dashed border-slate-300 hover:border-blue-600 rounded-xl p-12 text-center cursor-pointer transition-colors"
      >
        <div className="w-12 h-12 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center mb-4">
          <Upload className="w-6 h-6" />
        </div>
        <span className="text-sm font-semibold text-slate-900">
          {checking ? 'Computing SHA-256 cryptographic digest...' : 'Drop sealed PDF here or browse'}
        </span>
        <span className="text-xs text-slate-500 mt-1">
          Hashing runs locally in your browser; your document contents stay private.
        </span>
        <input
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
      </label>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {checkedOnce && !checking && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          {verifiedEntry ? (
            <>
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Verified Authentic & Unmodified
                  </h2>
                  <p className="text-sm text-slate-600 mt-0.5">
                    <span className="font-medium text-slate-800">{fileName}</span> matches the sealed
                    cryptographic record for <span className="font-medium">{verifiedEntry.title}</span>.
                  </p>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <span className="text-slate-500 block">Envelope ID</span>
                  <span className="font-mono text-slate-900">{verifiedEntry.envelopeId}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Sealed At (UTC)</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {verifiedEntry.sealedAt
                      ? verifiedEntry.sealedAt.toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
                      : 'Recorded'}
                  </span>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-slate-500 block">Computed Final PDF SHA-256</span>
                  <span className="font-mono text-emerald-700 break-all">{computedSha256}</span>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-slate-500 block">Source Document SHA-256</span>
                  <span className="font-mono text-slate-700 break-all">
                    {verifiedEntry.sourceSha256}
                  </span>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-slate-500 block">Signed Pages Content SHA-256</span>
                  <span className="font-mono text-slate-700 break-all">
                    {verifiedEntry.signedContentSha256}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <h2 className="text-base font-semibold text-slate-900">
                  No Matching Sealed Record Found
                </h2>
                <p className="text-sm text-slate-600">
                  The file <span className="font-medium text-slate-800">{fileName}</span> may have
                  been modified after sealing, or was not finalized through SignVault.
                </p>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs">
                  <span className="text-slate-500 block mb-1">Computed File SHA-256</span>
                  <span className="font-mono text-slate-800 break-all">{computedSha256}</span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {!checkedOnce && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-start gap-3">
          <FileCheck2 className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
          <div className="text-xs text-slate-600 leading-relaxed">
            Every finalized SignVault PDF embeds its original document hash and flattened signature-page
            hash onto an appended Certificate of Completion, and registers the final output hash in the
            immutable verification ledger.
          </div>
        </div>
      )}
    </div>
  );
}
