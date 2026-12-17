import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { User } from 'firebase/auth';
import {
  FileCheck2,
  Files,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  ShieldCheck,
  X,
} from 'lucide-react';
import { auth, signOutUser } from './lib/firebase';
import { listUserEnvelopes, syncUserProfile } from './lib/envelopeService';
import type { Envelope, TemplateId } from './types/signing';
import { AuthGate } from './components/AuthGate';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NewEnvelopeModal } from './components/NewEnvelopeModal';
import { PreparationStudio } from './components/PreparationStudio';
import { SigningPortal } from './components/SigningPortal';
import { TemplatesView } from './components/TemplatesView';
import { VerifyPdfView } from './components/VerifyPdfView';

type NavTab = 'envelopes' | 'templates' | 'verify';

function getInitialSignToken(): string | null {
  const params = new URLSearchParams(window.location.search);
  return params.get('sign');
}

function WorkspaceApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('envelopes');
  const [envelopes, setEnvelopes] = useState<Envelope[]>([]);
  const [loadingEnvelopes, setLoadingEnvelopes] = useState(false);

  const [showNewModal, setShowNewModal] = useState(false);
  const [templateSelection, setTemplateSelection] = useState<TemplateId | null>(null);
  const [studioEnvelopeId, setStudioEnvelopeId] = useState<string | null>(null);
  const [signToken, setSignToken] = useState<string | null>(getInitialSignToken);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        try {
          await syncUserProfile(nextUser);
        } catch {
          // Handled inside syncUserProfile
        }
      }
    });
    return unsubscribe;
  }, []);

  const refreshEnvelopes = useCallback(async () => {
    if (!user) return;
    setLoadingEnvelopes(true);
    try {
      const list = await listUserEnvelopes(user);
      setEnvelopes(list);
    } finally {
      setLoadingEnvelopes(false);
    }
  }, [user]);

  useEffect(() => {
    if (authReady && user && !studioEnvelopeId && !signToken) {
      refreshEnvelopes();
    }
  }, [authReady, user, studioEnvelopeId, signToken, refreshEnvelopes]);

  function openSigningView(tokenId: string) {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('sign', tokenId);
    window.history.replaceState({}, '', nextUrl.toString());
    setStudioEnvelopeId(null);
    setSignToken(tokenId);
  }

  function exitSigningView() {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.delete('sign');
    window.history.replaceState({}, '', nextUrl.toString());
    setSignToken(null);
    refreshEnvelopes();
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">Initializing SignVault...</div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate pendingSignToken={signToken} />;
  }

  if (signToken) {
    return <SigningPortal user={user} tokenId={signToken} onExit={exitSigningView} />;
  }

  if (studioEnvelopeId) {
    return (
      <PreparationStudio
        user={user}
        envelopeId={studioEnvelopeId}
        onBack={() => {
          setStudioEnvelopeId(null);
          refreshEnvelopes();
        }}
        onOpenSigningLink={openSigningView}
      />
    );
  }

  const navItems: { id: NavTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'envelopes', label: 'Envelopes', icon: Files },
    { id: 'templates', label: 'Templates', icon: LayoutDashboard },
    { id: 'verify', label: 'Verify PDF', icon: FileCheck2 },
  ];

  const tabTitles: Record<NavTab, string> = {
    envelopes: 'Envelopes & Signing Ledger',
    templates: 'Agreement Templates',
    verify: 'PDF Integrity Verification',
  };

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex w-64 bg-white border-r border-slate-200 flex-col justify-between shrink-0">
        <div>
          <div className="h-16 px-6 flex items-center gap-2.5 border-b border-slate-200">
            <div className="w-7 h-7 rounded-lg bg-blue-700 text-white flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <span className="text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap">
              SignVault
            </span>
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 truncate">
              {user.displayName || 'Workspace User'}
            </div>
            <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => signOutUser()}
            className="w-full inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-slate-900/40 flex">
          <div className="w-64 bg-white h-full flex flex-col justify-between p-4">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                <span className="text-lg font-bold text-slate-900 font-display">SignVault</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="mt-4 space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                        activeTab === item.id ? 'bg-blue-50 text-blue-700' : 'text-slate-600'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </button>
                  );
                })}
              </nav>
            </div>
            <button
              type="button"
              onClick={() => signOutUser()}
              className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-600"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-6 lg:px-8 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-semibold text-slate-900 truncate">
              {tabTitles[activeTab]}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setTemplateSelection(null);
              setShowNewModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            New Envelope
          </button>
        </header>

        <main className="flex-1 p-6 lg:p-8 max-w-6xl w-full mx-auto">
          {activeTab === 'envelopes' && (
            <DashboardView
              user={user}
              envelopes={envelopes}
              loading={loadingEnvelopes}
              onRefresh={refreshEnvelopes}
              onNewEnvelope={() => {
                setTemplateSelection(null);
                setShowNewModal(true);
              }}
              onOpenDraft={(id) => setStudioEnvelopeId(id)}
              onOpenSigningToken={openSigningView}
            />
          )}

          {activeTab === 'templates' && (
            <TemplatesView
              onUseTemplate={(tplId) => {
                setTemplateSelection(tplId);
                setShowNewModal(true);
              }}
            />
          )}

          {activeTab === 'verify' && <VerifyPdfView />}
        </main>
      </div>

      {showNewModal && (
        <NewEnvelopeModal
          user={user}
          initialTemplate={templateSelection}
          onClose={() => setShowNewModal(false)}
          onCreated={(newEnvelopeId) => {
            setShowNewModal(false);
            setStudioEnvelopeId(newEnvelopeId);
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
