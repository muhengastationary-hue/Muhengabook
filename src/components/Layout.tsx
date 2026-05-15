import React from 'react';
import { Bell, CalendarDays, LayoutDashboard, MoreHorizontal, Package, ReceiptText, ShieldCheck, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { cn } from '../lib/utils';

interface LayoutProps {
  children: React.ReactNode;
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

export const Layout: React.FC<LayoutProps> = ({ children, activeTab, setActiveTab }) => {
  const { t } = useTranslation();
  const { business, currentRole } = useApp();
  const { user, logout } = useAuth();
  const profileName = business?.ownerName || user?.displayName || business?.name || 'Muhenga User';
  const profileInitial = profileName.trim().charAt(0).toUpperCase() || 'M';
  const activeMeta: Record<string, { title: string; subtitle: string }> = {
    dashboard: { title: 'Business Overview', subtitle: 'Track your cash, sales, and daily performance in one place.' },
    sales: { title: 'Sales & Transactions', subtitle: 'Handle quick sales, held carts, receipts, and customer payments.' },
    contacts: { title: 'Customers & Suppliers', subtitle: 'Manage balances, statements, and key party information.' },
    inventory: { title: 'Inventory Control', subtitle: 'Monitor stock levels, pricing, barcodes, and product movement.' },
    settings: { title: 'Business Tools', subtitle: 'Access purchases, reports, settings, and account controls.' },
  };
  const pageMeta = activeMeta[activeTab] || activeMeta.dashboard;
  const todayLabel = new Date().toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const tabs = [
    { id: 'dashboard', icon: LayoutDashboard, label: 'Home' },
    { id: 'sales', icon: ReceiptText, label: 'Transactions' },
    { id: 'contacts', icon: Users, label: 'Parties' },
    { id: 'inventory', icon: Package, label: t('inventory') },
    { id: 'settings', icon: MoreHorizontal, label: 'More' },
  ];

  return (
    <div className="min-h-screen pb-24 font-sans">
      <header className="sticky top-0 z-40 border-b border-white/70 bg-white/88 backdrop-blur-xl shadow-[0_8px_30px_rgba(15,23,42,0.05)]">
        <div className="mx-auto flex w-full max-w-6xl items-start justify-between gap-4 px-4 py-4 md:px-6">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-teal-50 px-3 py-1 text-[10px] font-black uppercase tracking-[0.22em] text-teal-700">
                MuhengaBook
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-slate-600">
                <ShieldCheck className="h-3.5 w-3.5" />
                {currentRole}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">
                <CalendarDays className="h-3.5 w-3.5" />
                {todayLabel}
              </span>
            </div>
            <h1 className="mt-3 text-2xl font-black tracking-tight text-secondary md:text-3xl">{pageMeta.title}</h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">{pageMeta.subtitle}</p>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <div className="hidden rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-right md:block">
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Active Business</p>
              <p className="mt-1 text-sm font-black text-slate-900">{business?.name || 'MuhengaBook'}</p>
            </div>
            <button type="button" className="rounded-2xl border border-slate-200 bg-white p-3 text-slate-600 transition hover:bg-slate-50" title="Notifications">
              <Bell className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={logout}
              title="Logout"
              className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 text-slate-600 shadow-inner"
            >
              {user?.photoURL ? (
                <img src={user.photoURL} alt={profileName} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <span className="text-sm font-black">{profileInitial}</span>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl p-4 md:p-6">
        {children}
      </main>

      <nav className="bottom-nav">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "nav-item",
              activeTab === tab.id && "active"
            )}
          >
            <tab.icon className="w-6 h-6" strokeWidth={activeTab === tab.id ? 2.5 : 2} />
            <span>{tab.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
};
