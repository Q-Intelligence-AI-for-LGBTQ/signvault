import { useState } from 'react';
import { ArrowRight, FileCheck2, Lock, PenTool, ShieldCheck } from 'lucide-react';
import { signInWithGoogle, signInWithMicrosoft } from '../lib/firebase';
import { VerifyPdfView } from './VerifyPdfView';

interface AuthGateProps {
  pendingSignToken?: string | null;
}

export function AuthGate({ pendingSignToken }: AuthGateProps) {
  const [signingIn, setSigningIn] = useState<'google' | 'microsoft' | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [showVerifier, setShowVerifier] = useState(false);

  async function handleSignIn(provider: 'google' | 'microsoft') {
    setSigningIn(provider);
    setErrorMsg('');
    try {
      await (provider === 'google' ? signInWithGoogle() : signInWithMicrosoft());
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : `Unable to complete ${provider === 'google' ? 'Google' : 'Microsoft'} sign-in. Please try again.`,
      );
    }
    setSigningIn(null);
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Clean 3-Zone Top Bar */}
      <header className="bg-white border-b border-slate-200 px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
        <span className="text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0">
          SignVault
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => setShowVerifier(false)}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
              !showVerifier ? 'text-slate-900 underline underline-offset-4' : ''
            }`}
          >
            Signing Workspace
          </button>
          <button
            type="button"
            onClick={() => setShowVerifier(true)}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
              showVerifier ? 'text-slate-900 underline underline-offset-4' : ''
            }`}
          >
            Verify PDF Integrity
          </button>
        </nav>
        <button
          type="button"
          onClick={() => handleSignIn('google')}
          disabled={signingIn !== null}
          className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          {signingIn ? 'Signing in...' : 'Sign In'}
        </button>
      </header>

      {showVerifier ? (
        <main className="flex-1 px-6 py-12">
          <VerifyPdfView />
        </main>
      ) : (
        <main className="flex-1 flex items-center justify-center px-6 py-12">
          <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
              {pendingSignToken && (
                <div className="bg-blue-50 border border-blue-200 rounded-lg px-4 py-3 text-xs text-blue-900">
                  A signing link is ready for your review. Sign in with your verified Google or
                  Microsoft account to access the document and record your audit-verified signature.
                </div>
              )}

              <h1 className="text-3xl sm:text-4xl font-semibold text-slate-900 tracking-tight leading-tight max-w-xl">
                Execute agreements and seal tamper-evident PDFs.
              </h1>

              <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                Upload PDF or Word (.docx) documents, drag and drop signature and form fields onto
                exact page coordinates, share verified signing links, and deliver flattened PDFs
                embedded with a SHA-256 Certificate of Completion.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => handleSignIn('google')}
                  disabled={signingIn !== null}
                  className="inline-flex items-center gap-2.5 px-5 py-3 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {signingIn === 'google' ? 'Connecting Google Account...' : 'Continue with Google'}
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleSignIn('microsoft')}
                  disabled={signingIn !== null}
                  className="inline-flex items-center gap-2.5 px-5 py-3 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {signingIn === 'microsoft'
                    ? 'Connecting Microsoft Account...'
                    : 'Continue with Microsoft'}
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowVerifier(true)}
                  className="inline-flex items-center gap-2 px-4 py-3 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <FileCheck2 className="w-4 h-4 text-blue-700" />
                  Verify a Signed PDF
                </button>
              </div>

              {errorMsg && <p className="text-xs text-red-600">{errorMsg}</p>}
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-7 flex flex-col justify-between space-y-6">
              <div className="space-y-5">
                <div className="flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                    <PenTool className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Drag-and-Drop Field Studio
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Place signatures, initials, dates, full names, text boxes, and checkboxes
                      directly onto multi-page PDFs.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Permanently Flattened Output
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Signatures and field values are burned directly into the PDF page stream so
                      completed marks cannot be moved or edited.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Audit Certificate & SHA-256 Proof
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Captures signer IP addresses, UTC timestamps, and email verification status on
                      an appended Certificate of Completion page.
                    </p>
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4 text-xs text-slate-500">
                Cloud-synced envelopes · Verified OAuth identities · Instant PDF export
              </div>
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
