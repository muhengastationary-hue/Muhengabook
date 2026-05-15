/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowLeft,
  BarChart3,
  Package,
  ReceiptText,
  Settings as SettingsIcon,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Users2,
  WalletCards,
} from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Contacts } from './components/Contacts';
import { Dashboard } from './components/Dashboard';
import { Expenses } from './components/Expenses';
import { Insights } from './components/Insights';
import { Inventory } from './components/Inventory';
import { Layout } from './components/Layout';
import { Purchases } from './components/Purchases';
import { Reports } from './components/Reports';
import { Sales } from './components/Sales';
import { Settings } from './components/Settings';
import { restoreFromCloud, syncToCloud } from './lib/syncService';
import { cn } from './lib/utils';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  declare props: { children: React.ReactNode };
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Unknown application error' };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('MuhengaBook runtime error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
          <div className="w-full max-w-lg rounded-[30px] border border-rose-200 bg-white p-8 shadow-[0_24px_70px_rgba(15,23,42,0.08)]">
            <p className="text-[10px] font-black uppercase tracking-[0.24em] text-rose-600">Application Error</p>
            <h1 className="mt-3 text-3xl font-black tracking-tight text-slate-900">MuhengaBook could not open correctly.</h1>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              The app hit a startup error. Refresh the page once. If it still happens, open the browser console and share the first red error message.
            </p>
            <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-black uppercase tracking-[0.18em] text-slate-400">Error Details</p>
              <p className="mt-2 break-words text-sm text-slate-700">{this.state.message}</p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary mt-6 w-full"
            >
              Refresh App
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

const AppContent = () => {
  const INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;
  const [activeTab, setActiveTab] = useState('dashboard');
  const { isLoading, pin, biometricEnabled, authenticateBiometric, showToast, business, currentRole } = useApp();
  const { user, login, loading: authLoading, isFirebaseReady, authError } = useAuth();
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const inactivityTimerRef = useRef<number | null>(null);
  const lockEnabled = Boolean(pin || biometricEnabled);

  useEffect(() => {
    if (user) {
      void (async () => {
        await restoreFromCloud(user.uid);
        await syncToCloud(user.uid);
      })();
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;

    let disposed = false;

    const syncNow = async () => {
      if (disposed) return;
      await syncToCloud(user.uid);
    };

    const intervalId = window.setInterval(() => {
      void syncNow();
    }, 30000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void syncNow();
      }
    };

    window.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleVisibilityChange);

    return () => {
      disposed = true;
      window.clearInterval(intervalId);
      window.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleVisibilityChange);
    };
  }, [user]);

  useEffect(() => {
    setPinInput('');
    setIsAuthorized(!user || !lockEnabled);
  }, [user?.uid, lockEnabled]);

  useEffect(() => {
    if (!user || !lockEnabled || !isAuthorized) {
      if (inactivityTimerRef.current) {
        window.clearTimeout(inactivityTimerRef.current);
        inactivityTimerRef.current = null;
      }
      return;
    }

    const relock = () => {
      setPinInput('');
      setIsAuthorized(false);
      showToast('Session locked after 5 minutes of inactivity.', 'info');
    };

    const resetInactivityTimer = () => {
      if (inactivityTimerRef.current) {
        window.clearTimeout(inactivityTimerRef.current);
      }
      inactivityTimerRef.current = window.setTimeout(relock, INACTIVITY_TIMEOUT_MS);
    };

    const activityEvents: Array<keyof WindowEventMap> = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'touchstart', 'click'];
    activityEvents.forEach((eventName) => {
      window.addEventListener(eventName, resetInactivityTimer, { passive: true });
    });

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        resetInactivityTimer();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    resetInactivityTimer();

    return () => {
      if (inactivityTimerRef.current) {
        window.clearTimeout(inactivityTimerRef.current);
        inactivityTimerRef.current = null;
      }
      activityEvents.forEach((eventName) => {
        window.removeEventListener(eventName, resetInactivityTimer);
      });
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [INACTIVITY_TIMEOUT_MS, isAuthorized, lockEnabled, showToast, user]);

  if (isLoading || authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center space-y-4">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-primary border-t-transparent"></div>
          <p className="animate-pulse text-lg font-bold text-secondary">MuhengaBook...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 p-6">
        <div className="mx-auto grid min-h-[calc(100vh-3rem)] w-full max-w-6xl items-center gap-8 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="hidden rounded-[34px] border border-white/80 bg-[linear-gradient(135deg,#0f172a_0%,#111827_45%,#0f766e_100%)] p-10 text-white shadow-[0_30px_80px_rgba(15,23,42,0.18)] lg:block">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-[11px] font-black uppercase tracking-[0.24em] text-teal-100">
              <Sparkles className="h-4 w-4" />
              Professional Business Flow
            </span>
            <h1 className="mt-6 max-w-xl text-5xl font-black leading-tight tracking-tight">
              A cleaner, faster, and more reliable workspace for daily business operations.
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-slate-200">
              MuhengaBook helps shops and small businesses manage sales, stock, customers, purchases, and reports without confusion.
            </p>

            <div className="mt-10 grid gap-4 sm:grid-cols-3">
              {[
                { icon: ReceiptText, title: 'Fast POS', text: 'Quick sales, held carts, receipts, and customer payments.' },
                { icon: Package, title: 'Inventory', text: 'Track stock movement, barcode items, and restocking.' },
                { icon: BarChart3, title: 'Reports', text: 'Daily closing, cash flow, profit, and export-ready insights.' },
              ].map((item) => (
                <div key={item.title} className="rounded-[24px] border border-white/10 bg-white/8 p-5">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-teal-200">
                    <item.icon className="h-6 w-6" />
                  </div>
                  <p className="mt-4 text-lg font-black">{item.title}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-200">{item.text}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="w-full max-w-md justify-self-center space-y-8 rounded-[34px] border border-white/85 bg-white p-10 text-center shadow-[0_24px_70px_rgba(15,23,42,0.08)]">
            <div className="space-y-4">
              <div className="mx-auto flex h-24 w-24 rotate-3 transform items-center justify-center rounded-[28px] bg-teal-500 text-white shadow-2xl shadow-teal-500/35 transition-transform duration-500 hover:rotate-0">
                <ReceiptText className="h-12 w-12" />
              </div>
              <div className="space-y-2">
                <h2 className="text-4xl font-black tracking-tight text-secondary">MuhengaBook</h2>
                <p className="text-xs font-black uppercase tracking-[0.22em] text-slate-400">Professional Business Workspace</p>
              </div>
            </div>

            <div className="space-y-4 pt-2">
              <p className="text-sm font-medium leading-relaxed text-slate-500">
                Sign in to protect your data in the cloud, continue across devices, and keep daily records safe.
              </p>
              {!isFirebaseReady && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left">
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-700">Firebase setup needed</p>
                  <p className="mt-2 text-sm text-amber-800">
                    Add your Firebase web app keys to <code>.env.local</code> before trying to sign in.
                  </p>
                </div>
              )}
              {authError && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-left">
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-rose-700">Login error</p>
                  <p className="mt-2 break-words text-sm text-rose-800">{authError}</p>
                </div>
              )}
              <button
                onClick={login}
                disabled={!isFirebaseReady}
                className="flex w-full items-center justify-center space-x-3 rounded-[22px] bg-primary py-4 text-sm font-black uppercase tracking-[0.22em] text-white shadow-lg shadow-primary/30 transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24">
                  <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="currentColor" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="currentColor" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
                  <path fill="currentColor" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
                <span>{isFirebaseReady ? 'Continue with Google' : 'Firebase not configured'}</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-2 text-left">
              {[
                { icon: ShieldCheck, label: 'Secure cloud sync' },
                { icon: Users2, label: 'Customer tracking' },
                { icon: WalletCards, label: 'Daily sales flow' },
              ].map((item) => (
                <div key={item.label} className="rounded-2xl bg-slate-50 px-3 py-4">
                  <item.icon className="h-5 w-5 text-teal-600" />
                  <p className="mt-3 text-xs font-bold leading-5 text-slate-600">{item.label}</p>
                </div>
              ))}
            </div>

            <div className="pt-2">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-300">Developed by Narj</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (lockEnabled && !isAuthorized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-md space-y-8 rounded-[34px] border border-white/85 bg-white p-8 text-center shadow-[0_24px_70px_rgba(15,23,42,0.08)]">
          <div className="space-y-3">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-[24px] bg-teal-500 text-white shadow-lg shadow-teal-500/20">
              <SettingsIcon className="h-10 w-10" />
            </div>
            <h2 className="text-3xl font-black tracking-tight text-secondary">Unlock MuhengaBook</h2>
            <p className="text-sm leading-6 text-slate-500">
              {pin
                ? 'Enter your 4-digit PIN or use biometrics to continue to your business workspace.'
                : 'Use biometrics to continue to your business workspace.'}
            </p>
          </div>

          <div className="rounded-[26px] border border-slate-200 bg-slate-50 px-5 py-4 text-left">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Active Workspace</p>
            <p className="mt-2 text-lg font-black text-slate-900">{business?.name || 'MuhengaBook'}</p>
            <p className="mt-1 text-xs font-bold uppercase tracking-[0.18em] text-teal-600">{currentRole}</p>
          </div>

          {pin && (
            <>
              <div className="flex justify-center space-x-6">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className={cn(
                      'h-3 w-3 rounded-full border-2 transition-all duration-300',
                      pinInput.length > i ? 'scale-125 border-primary bg-primary' : 'border-slate-200',
                    )}
                  ></div>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-4">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 'C', 0, 'DEL'].map((val) => (
                  <button
                    key={val}
                    onClick={() => {
                      if (val === 'C') {
                        setPinInput('');
                      } else if (val === 'DEL') {
                        setPinInput(pinInput.slice(0, -1));
                      } else if (typeof val === 'number') {
                        const newPin = pinInput + val;
                        if (newPin.length <= 4) setPinInput(newPin);
                        if (newPin === pin) {
                          setPinInput('');
                          setIsAuthorized(true);
                        } else if (newPin.length === 4) {
                          showToast('PIN si sahihi. Jaribu tena.', 'error');
                          setPinInput('');
                        }
                      }
                    }}
                    className="flex h-14 items-center justify-center rounded-2xl border border-slate-200 bg-white text-xl font-black text-secondary shadow-sm transition-all active:scale-95 active:bg-slate-50"
                  >
                    {val}
                  </button>
                ))}
              </div>
            </>
          )}
          {biometricEnabled && (
            <button
              type="button"
              onClick={async () => {
                const unlocked = await authenticateBiometric();
                if (unlocked) {
                  setPinInput('');
                  setIsAuthorized(true);
                } else {
                  showToast('Biometric unlock failed on this device/browser.', 'error');
                }
              }}
              className="w-full rounded-[22px] bg-secondary px-4 py-4 text-xs font-black uppercase tracking-[0.24em] text-white"
            >
              Unlock with Biometrics
            </button>
          )}
        </div>
      </div>
    );
  }

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return <Dashboard setActiveTab={setActiveTab} />;
      case 'sales':
        return <Sales />;
      case 'expenses':
        return <Expenses />;
      case 'inventory':
        return <Inventory />;
      case 'purchases':
        return <Purchases />;
      case 'reports':
        return <Reports />;
      case 'sales-insights':
        return <Insights kind="sales" onBack={() => setActiveTab('dashboard')} />;
      case 'expense-insights':
        return <Insights kind="expenses" onBack={() => setActiveTab('dashboard')} />;
      case 'purchase-insights':
        return <Insights kind="purchase" onBack={() => setActiveTab('dashboard')} />;
      case 'contacts':
        return <Contacts />;
      case 'profile':
        return <Settings />;
      default:
        return <Dashboard setActiveTab={setActiveTab} />;
    }
  };

  const MoreLayout = () => (
    <div className="space-y-6">
      <div className="card overflow-hidden rounded-[30px] border border-slate-200 bg-[linear-gradient(135deg,#0f172a_0%,#111827_50%,#0f766e_100%)] p-6 text-white">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.24em] text-teal-100">Business Control Center</p>
            <h3 className="mt-3 text-3xl font-black tracking-tight">{business?.name || 'MuhengaBook'}</h3>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-200">
              Open reports, manage purchases, configure settings, and keep your business operations organized from one place.
            </p>
          </div>
          <span className="rounded-full bg-white/10 px-4 py-2 text-[10px] font-black uppercase tracking-[0.2em] text-teal-100">
            {currentRole}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <button
          onClick={() => setActiveTab('expenses')}
          className="card flex flex-col items-center space-y-3 border-2 border-transparent p-6 active:border-primary/20"
        >
          <div className="rounded-xl bg-rose-50 p-3 text-rose-600">
            <ArrowDownCircle className="h-8 w-8" />
          </div>
          <span className="font-bold tracking-tight text-slate-700">Expenses</span>
        </button>
        <button
          onClick={() => setActiveTab('purchases')}
          className="card flex flex-col items-center space-y-3 border-2 border-transparent p-6 active:border-primary/20"
        >
          <div className="rounded-xl bg-blue-50 p-3 text-blue-600">
            <ShoppingCart className="h-8 w-8" />
          </div>
          <span className="font-bold tracking-tight text-slate-700">Purchases</span>
        </button>
        <button
          onClick={() => setActiveTab('reports')}
          className="card flex flex-col items-center space-y-3 border-2 border-transparent p-6 active:border-primary/20"
        >
          <div className="rounded-xl bg-teal-50 p-3 text-teal-600">
            <BarChart3 className="h-8 w-8" />
          </div>
          <span className="font-bold tracking-tight text-slate-700">Reports</span>
        </button>
        <button
          onClick={() => showToast('Quotation module coming soon. Invoice generator is available in Sales history.', 'info')}
          className="card flex flex-col items-center space-y-3 border-2 border-transparent p-6 active:border-primary/20"
        >
          <div className="rounded-xl bg-slate-50 p-3 text-slate-400">
            <ReceiptText className="h-8 w-8" />
          </div>
          <span className="font-bold tracking-tight text-slate-700">Quotation</span>
        </button>
        <button
          onClick={() => setActiveTab('inventory')}
          className="card flex flex-col items-center space-y-3 border-2 border-transparent p-6 active:border-primary/20"
        >
          <div className="rounded-xl bg-teal-50 p-3 text-teal-600">
            <Package className="h-8 w-8" />
          </div>
          <span className="font-bold tracking-tight text-slate-700">Inventory</span>
        </button>
        <button
          onClick={() => setActiveTab('profile')}
          className="card flex flex-col items-center space-y-3 border-2 border-transparent p-6 active:border-primary/20"
        >
          <div className="rounded-xl bg-slate-800 p-3 text-white shadow-lg shadow-slate-900/10">
            <SettingsIcon className="h-8 w-8" />
          </div>
          <span className="font-bold tracking-tight text-slate-700">Profile</span>
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {[
          { title: 'Reports & Insights', text: 'Open profit, cash flow, and period-based exports quickly.', action: () => setActiveTab('reports') },
          { title: 'Purchases & Stock', text: 'Manage restocking, supplier balances, and purchase history.', action: () => setActiveTab('purchases') },
          { title: 'Settings & Security', text: 'Control backups, app lock, business profile, and access roles.', action: () => setActiveTab('profile') },
        ].map((item) => (
          <button
            key={item.title}
            type="button"
            onClick={item.action}
            className="card rounded-[26px] border border-slate-200 bg-white p-5 text-left transition hover:-translate-y-0.5"
          >
            <p className="text-lg font-black text-slate-900">{item.title}</p>
            <p className="mt-2 text-sm leading-6 text-slate-500">{item.text}</p>
          </button>
        ))}
      </div>
    </div>
  );

  const BackButton = () => (
    <button
      onClick={() => setActiveTab('settings')}
      className="mb-4 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 shadow-sm transition-colors hover:text-primary"
    >
      <ArrowLeft className="h-3.5 w-3.5" />
      Back to More
    </button>
  );

  const layoutTab =
    activeTab === 'profile' || activeTab === 'reports' || activeTab === 'settings' || activeTab === 'purchases'
      ? 'settings'
      : activeTab;

  return (
    <Layout activeTab={layoutTab} setActiveTab={setActiveTab}>
      {activeTab === 'contacts' ? (
        <div className="space-y-2">
          <Contacts />
        </div>
      ) : activeTab === 'purchases' ? (
        <div className="space-y-2">
          <BackButton />
          <Purchases />
        </div>
      ) : activeTab === 'reports' ? (
        <div className="space-y-2">
          <BackButton />
          <Reports />
        </div>
      ) : activeTab === 'profile' ? (
        <div className="space-y-2">
          <BackButton />
          <Settings />
        </div>
      ) : activeTab === 'settings' ? (
        <MoreLayout />
      ) : (
        renderContent()
      )}
    </Layout>
  );
};

export default function App() {
  return (
    <AppErrorBoundary>
      <AuthProvider>
        <AppProvider>
          <AppContent />
        </AppProvider>
      </AuthProvider>
    </AppErrorBoundary>
  );
}
