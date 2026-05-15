import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Building2, Globe, ShieldCheck, CloudUpload, Download, FileSpreadsheet, LogOut, ChevronRight, UserCog, ScrollText, Trash2, Pencil } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { db } from '../db';
import { getRestoreStatus, restoreFromCloud, scheduleSyncToCloud, subscribeRestoreStatus, syncToCloud, type RestoreStatus } from '../lib/syncService';
import { logAudit } from '../lib/audit';
import * as XLSX from 'xlsx';
import { cn } from '../lib/utils';

export const Settings: React.FC = () => {
  const { t } = useTranslation();
  const {
    business,
    businesses,
    createBusiness,
    switchBusiness,
    currentRole,
    can,
    language,
    setLanguage,
    pin,
    setPin,
    theme,
    setTheme,
    biometricEnabled,
    enableBiometric,
    disableBiometric,
    showToast,
    requestConfirm,
    requestPrompt,
  } = useApp();
  const { user, logout } = useAuth();
  const [restoreStatus, setRestoreStatus] = useState<RestoreStatus>(getRestoreStatus());
  const memberRoles = useLiveQuery(() => db.businessMemberRoles.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const auditLogs = useLiveQuery(() => db.auditLogs.where('businessId').equals(business?.id ?? -1).reverse().sortBy('createdAt').then((rows) => rows.slice(0, 12)), [business?.id]) || [];
  const profileName = business?.ownerName || user?.displayName || 'Muhenga User';
  const profileInitial = profileName.trim().charAt(0).toUpperCase() || 'M';

  useEffect(() => subscribeRestoreStatus(setRestoreStatus), []);

  const handleAddMemberRole = async () => {
    if (!business?.id || !can('roles.manage')) {
      showToast('You do not have permission to manage roles.', 'error');
      return;
    }

    const email = await requestPrompt('Member email', 'Enter member email');
    if (!email) return;
    const name = await requestPrompt('Member name', 'Enter member name');
    if (!name) return;
    const role = await requestPrompt('Role', 'admin / cashier / accountant', 'cashier');
    if (!role || !['admin', 'cashier', 'accountant'].includes(role)) {
      showToast('Role must be admin, cashier, or accountant.', 'error');
      return;
    }

    const id = await db.businessMemberRoles.add({
      businessId: business.id,
      email: email.trim().toLowerCase(),
      name: name.trim(),
      role: role as 'admin' | 'cashier' | 'accountant',
      updatedAt: Date.now(),
    });
    await logAudit({
      businessId: business.id,
      module: 'settings',
      action: 'add-role',
      entityType: 'business-role',
      entityId: Number(id),
      summary: `Added ${role} role for ${email}`,
      role: currentRole,
    });
    scheduleSyncToCloud();
    showToast('Role added successfully.', 'success');
  };

  const handleChangeRole = async (id: number, email: string) => {
    if (!business?.id || !can('roles.manage')) {
      showToast('You do not have permission to manage roles.', 'error');
      return;
    }
    const nextRole = await requestPrompt('Change role', 'admin / cashier / accountant');
    if (!nextRole || !['admin', 'cashier', 'accountant'].includes(nextRole)) {
      showToast('Role must be admin, cashier, or accountant.', 'error');
      return;
    }
    await db.businessMemberRoles.update(id, { role: nextRole as 'admin' | 'cashier' | 'accountant', updatedAt: Date.now() });
    await logAudit({
      businessId: business.id,
      module: 'settings',
      action: 'change-role',
      entityType: 'business-role',
      entityId: id,
      summary: `Changed role for ${email} to ${nextRole}`,
      role: currentRole,
    });
    scheduleSyncToCloud();
    showToast('Role updated successfully.', 'success');
  };

  const handleDeleteRole = async (id: number, email: string, role: 'admin' | 'cashier' | 'accountant') => {
    if (!business?.id || !can('roles.manage')) {
      showToast('You do not have permission to manage roles.', 'error');
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const currentUserEmail = (user?.email || '').trim().toLowerCase();
    const adminCount = memberRoles.filter((entry) => entry.role === 'admin').length;

    if (role === 'admin' && adminCount <= 1) {
      showToast('At least one admin role must remain assigned to this business.', 'error');
      return;
    }

    if (normalizedEmail === currentUserEmail && role === 'admin' && currentRole === 'admin' && adminCount <= 1) {
      showToast('You cannot remove your own last admin access.', 'error');
      return;
    }

    const confirmed = await requestConfirm('Delete role', `Remove ${role} access for ${email}?`, 'Delete');
    if (!confirmed) return;

    await db.businessMemberRoles.delete(id);
    await logAudit({
      businessId: business.id,
      module: 'settings',
      action: 'delete-role',
      entityType: 'business-role',
      entityId: id,
      summary: `Deleted ${role} role for ${email}`,
      role: currentRole,
    });
    scheduleSyncToCloud();
    showToast('Role deleted successfully.', 'success');
  };

  const handleExportData = async () => {
    if (!business?.id) return;
    const products = await db.products.where('businessId').equals(business.id).toArray();
    const sales = await db.sales.where('businessId').equals(business.id).toArray();
    
    const wb = XLSX.utils.book_new();
    
    const wsProducts = XLSX.utils.json_to_sheet(products);
    XLSX.utils.book_append_sheet(wb, wsProducts, "Inventory");
    
    const wsSales = XLSX.utils.json_to_sheet(sales.map(s => ({
      ...s,
      items: JSON.stringify(s.items)
    })));
    XLSX.utils.book_append_sheet(wb, wsSales, "Sales");
    
    XLSX.writeFile(wb, `MuhengaBook_Export_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const handleCreateBusiness = async () => {
    const name = await requestPrompt('Jina la biashara mpya?', 'Mfano: Muhenga Shop');
    if (!name) return;
    await createBusiness({
      name,
      ownerName: user?.displayName || '',
      phone: '',
      address: '',
      currency: 'TZS',
      ownerEmail: user?.email || '',
    });
    showToast(`${name} added successfully.`, 'success');
  };

  const handleDeleteBusiness = async (businessId: number, businessName: string) => {
    if (businesses.length <= 1) {
      showToast('You must keep at least one business profile.', 'error');
      return;
    }

    const confirmed = await requestConfirm(
      'Delete business',
      `Delete "${businessName}" and all its records? This cannot be undone.`,
      'Delete',
    );
    if (!confirmed) return;

    const nextBusiness = businesses.find((entry) => entry.id !== businessId);

    await db.transaction(
      'rw',
      [
        db.businesses,
        db.products,
        db.sales,
        db.saleReturns,
        db.expenses,
        db.paymentIns,
        db.heldCarts,
        db.purchases,
        db.purchaseReturns,
        db.stockMovements,
        db.businessMemberRoles,
        db.auditLogs,
        db.cashSessions,
        db.customers,
        db.suppliers,
      ],
      async () => {
        await db.products.where('businessId').equals(businessId).delete();
        await db.sales.where('businessId').equals(businessId).delete();
        await db.saleReturns.where('businessId').equals(businessId).delete();
        await db.expenses.where('businessId').equals(businessId).delete();
        await db.paymentIns.where('businessId').equals(businessId).delete();
        await db.heldCarts.where('businessId').equals(businessId).delete();
        await db.purchases.where('businessId').equals(businessId).delete();
        await db.purchaseReturns.where('businessId').equals(businessId).delete();
        await db.stockMovements.where('businessId').equals(businessId).delete();
        await db.businessMemberRoles.where('businessId').equals(businessId).delete();
        await db.auditLogs.where('businessId').equals(businessId).delete();
        await db.cashSessions.where('businessId').equals(businessId).delete();
        await db.customers.where('businessId').equals(businessId).delete();
        await db.suppliers.where('businessId').equals(businessId).delete();
        await db.businesses.delete(businessId);
      },
    );

    if (nextBusiness?.id) {
      switchBusiness(nextBusiness.id);
    }

    scheduleSyncToCloud();
    showToast(`${businessName} deleted successfully.`, 'success');
  };

  const handleEditBusiness = async (businessId: number) => {
    const targetBusiness = businesses.find((entry) => entry.id === businessId);
    if (!targetBusiness) return;

    const nextName = await requestPrompt('Business name', 'Enter business name', targetBusiness.name);
    if (!nextName) return;
    const nextPhone = await requestPrompt('Business phone', 'Enter phone number', targetBusiness.phone || '');
    if (nextPhone === null) return;
    const nextOwner = await requestPrompt('Owner / username', 'Enter owner or username', targetBusiness.ownerName || '');
    if (nextOwner === null) return;

    await db.businesses.update(businessId, {
      name: nextName.trim(),
      phone: nextPhone.trim(),
      ownerName: nextOwner.trim(),
      updatedAt: Date.now(),
    });

    if (business?.id) {
      await logAudit({
        businessId,
        module: 'settings',
        action: 'edit-business',
        entityType: 'business',
        entityId: businessId,
        summary: `Updated business ${nextName.trim()}`,
        role: currentRole,
      });
    }

    scheduleSyncToCloud();
    showToast('Business updated successfully.', 'success');
  };

  const handleUpdateBusiness = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const data = {
      name: formData.get('name') as string,
      ownerName: formData.get('ownerName') as string,
      phone: formData.get('phone') as string,
      address: formData.get('address') as string,
      currency: 'TZS',
      ownerEmail: user?.email || business?.ownerEmail || '',
      updatedAt: Date.now()
    };

    if (business) {
      await db.businesses.update(business.id!, data);
    } else {
      await db.businesses.add(data);
    }
    scheduleSyncToCloud();
    showToast(`${t('save')} successful!`, 'success');
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center space-x-4 mb-2">
        <div className="w-16 h-16 bg-primary rounded-2xl flex items-center justify-center text-white font-black text-2xl shadow-lg shadow-primary/20">
          {business?.name?.[0] || 'M'}
        </div>
        <div>
          <h2 className="text-xl font-black text-secondary tracking-tight leading-tight">{business?.name || 'MuhengaBook'}</h2>
          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-1">Stooo & Fedha Manager</p>
        </div>
      </div>

      <section className="space-y-4">
        <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] pl-1">Akaunti ya Muhenga</h3>
        <div className="card p-5 flex items-center space-x-4">
          <div className="w-12 h-12 rounded-full overflow-hidden border-2 border-slate-100 shadow-sm">
            {user?.photoURL ? (
              <img src={user.photoURL} alt={user.displayName || ''} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              <div className="w-full h-full bg-slate-100 flex items-center justify-center text-slate-600 font-black text-lg">
                {profileInitial}
              </div>
            )}
          </div>
          <div>
            <h4 className="font-black text-secondary tracking-tight">{profileName}</h4>
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{user?.email}</p>
          </div>
        </div>
        <div className="card rounded-[22px] border border-teal-100 bg-teal-50/70 p-4">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-teal-600">Current Role</p>
          <p className="mt-2 text-lg font-black text-slate-900">{currentRole}</p>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] pl-1">User Roles</h3>
          {can('roles.manage') && (
            <button onClick={handleAddMemberRole} className="text-xs font-black uppercase tracking-wider text-primary">Ongeza</button>
          )}
        </div>
        <div className="card space-y-3">
          {memberRoles.map((entry) => (
            <div key={entry.id} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-4">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-slate-100 p-2 text-slate-600">
                  <UserCog className="h-4 w-4" />
                </div>
                <div>
                  <p className="font-black text-slate-900">{entry.name}</p>
                  <p className="mt-1 text-xs text-slate-500">{entry.email}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => entry.id && handleChangeRole(entry.id, entry.email)}
                  disabled={!can('roles.manage')}
                  className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-slate-700 disabled:opacity-60"
                >
                  {entry.role}
                </button>
                {can('roles.manage') && entry.id && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteRole(entry.id!, entry.email, entry.role)}
                    className="rounded-xl p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    title="Delete role"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
          {memberRoles.length === 0 && <p className="text-sm text-slate-400">No business roles assigned yet.</p>}
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] pl-1">Biashara Zako</h3>
          <button onClick={handleCreateBusiness} className="text-xs font-black uppercase tracking-wider text-primary">Ongeza</button>
        </div>
        <div className="card space-y-3">
          {businesses.map((entry) => (
            <div
              key={entry.id}
              className={cn(
                "w-full rounded-2xl border p-4 transition-all",
                business?.id === entry.id ? "border-primary bg-teal-50" : "border-slate-200 bg-white"
              )}
            >
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => entry.id && switchBusiness(entry.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="font-black text-slate-900">{entry.name}</p>
                  <p className="mt-1 text-xs text-slate-500">{entry.phone || 'No phone yet'}</p>
                </button>
                <div className="flex items-center gap-2">
                  {business?.id === entry.id && <span className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">Active</span>}
                  {entry.id && (
                    <button
                      type="button"
                      onClick={() => void handleEditBusiness(entry.id!)}
                      className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-blue-600"
                      title="Edit business"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  )}
                  {entry.id && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteBusiness(entry.id!, entry.name)}
                      className="rounded-xl p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                      title="Delete business"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
          {businesses.length === 0 && <p className="text-sm text-slate-400">Hakuna biashara bado. Ongeza ya kwanza hapa.</p>}
        </div>
      </section>

      {/* Business Setup */}
      <section className="space-y-4">
        <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] pl-1">Maelezo ya Biashara</h3>
        <div className="card space-y-4">
          <form onSubmit={handleUpdateBusiness} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider pl-1">{t('businessName')}</label>
              <input 
                name="name" 
                defaultValue={business?.name}
                className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-primary/20 font-bold text-slate-700 transition-all" 
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider pl-1">Username</label>
              <input 
                name="ownerName" 
                defaultValue={business?.ownerName || user?.displayName || ''}
                className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-primary/20 font-bold text-slate-700 transition-all" 
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider pl-1">{t('phone')}</label>
              <input 
                name="phone" 
                defaultValue={business?.phone}
                className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-primary/20 font-bold text-slate-700 transition-all" 
              />
            </div>
            <button type="submit" className="btn-primary w-full py-4 uppercase tracking-widest text-xs">{t('save')} Profile</button>
          </form>
        </div>
      </section>

      <section className="space-y-4">
        <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] pl-1">Theme Mode</h3>
        <div className="card p-1.5 flex space-x-1.5 bg-slate-200/50">
          <button
            onClick={() => setTheme('light')}
            className={cn(
              "flex-1 py-3.5 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all",
              theme === 'light' ? "bg-white text-secondary shadow-md" : "text-slate-500"
            )}
          >
            Light
          </button>
          <button
            onClick={() => setTheme('dark')}
            className={cn(
              "flex-1 py-3.5 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all",
              theme === 'dark' ? "bg-white text-secondary shadow-md" : "text-slate-500"
            )}
          >
            Dark
          </button>
        </div>
      </section>

      {/* Language */}
      <section className="space-y-4">
        <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] pl-1">Lugha (Language)</h3>
        <div className="card p-1.5 flex space-x-1.5 bg-slate-200/50">
          <button 
            onClick={() => setLanguage('en')}
            className={cn(
              "flex-1 py-3.5 rounded-xl font-black text-[10px] uppercase tracking-widest flex items-center justify-center space-x-2 transition-all",
              language === 'en' ? "bg-white text-secondary shadow-md" : "text-slate-500"
            )}
          >
            <Globe className="w-4 h-4" />
            <span>English</span>
          </button>
          <button 
            onClick={() => setLanguage('sw')}
            className={cn(
              "flex-1 py-3.5 rounded-xl font-black text-[10px] uppercase tracking-widest flex items-center justify-center space-x-2 transition-all",
              language === 'sw' ? "bg-white text-secondary shadow-md" : "text-slate-500"
            )}
          >
            <Globe className="w-4 h-4" />
            <span>Kiswahili</span>
          </button>
        </div>
      </section>

      {/* Data Management */}
      <section className="space-y-4">
        <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] pl-1">Usimamizi wa Data</h3>
        <div
          className={cn(
            'card border p-4',
            restoreStatus.state === 'success'
              ? 'border-teal-200 bg-teal-50'
              : restoreStatus.state === 'error'
                ? 'border-rose-200 bg-rose-50'
                : restoreStatus.state === 'empty'
                  ? 'border-amber-200 bg-amber-50'
                  : 'border-slate-200 bg-white',
          )}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Cloud Restore Status</p>
              <p className="mt-2 text-sm font-bold text-slate-800">{restoreStatus.message}</p>
              <p className="mt-2 text-xs text-slate-500">
                Collections: {restoreStatus.restoredCollections} • Records refreshed: {restoreStatus.restoredRecords}
              </p>
              {restoreStatus.checkedAt && (
                <p className="mt-1 text-xs text-slate-400">
                  Last checked: {new Date(restoreStatus.checkedAt).toLocaleString()}
                </p>
              )}
            </div>
            <span
              className={cn(
                'rounded-full px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em]',
                restoreStatus.state === 'success'
                  ? 'bg-teal-100 text-teal-700'
                  : restoreStatus.state === 'error'
                    ? 'bg-rose-100 text-rose-700'
                    : restoreStatus.state === 'empty'
                      ? 'bg-amber-100 text-amber-700'
                      : restoreStatus.state === 'restoring'
                        ? 'bg-blue-100 text-blue-700'
                        : 'bg-slate-100 text-slate-600',
              )}
            >
              {restoreStatus.state}
            </span>
          </div>
        </div>
        <div className="card divide-y divide-slate-100 p-0 overflow-hidden">
          <button 
            onClick={handleExportData}
            className="w-full p-5 flex items-center justify-between hover:bg-slate-50 transition-colors group"
          >
            <div className="flex items-center space-x-4">
              <div className="p-2.5 bg-teal-50 rounded-xl text-teal-600 transition-transform group-active:scale-90">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <span className="font-bold text-slate-700 tracking-tight">{t('export')} (Excel)</span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </button>
          
          <button 
            onClick={async () => {
              if (user) {
                const btn = document.activeElement as HTMLButtonElement;
                const originalText = btn.innerText;
                btn.innerText = 'Restoring...';
                await restoreFromCloud(user.uid);
                btn.innerText = originalText;
                showToast('Cloud data restored successfully.', 'success');
              } else {
                showToast('Please login first.', 'error');
              }
            }}
            className="w-full p-5 flex items-center justify-between hover:bg-slate-50 transition-colors group"
          >
            <div className="flex items-center space-x-4">
              <div className="p-2.5 bg-amber-50 rounded-xl text-amber-600 transition-transform group-active:scale-90">
                <Download className="w-5 h-5" />
              </div>
              <span className="font-bold text-slate-700 tracking-tight">Restore from Cloud</span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </button>

          <button 
            onClick={async () => {
              if (user) {
                const btn = document.activeElement as HTMLButtonElement;
                const originalText = btn.innerText;
                btn.innerText = 'Syncing...';
                await syncToCloud(user.uid);
                btn.innerText = originalText;
                showToast('Sync complete!', 'success');
              } else {
                showToast('Please login first.', 'error');
              }
            }}
            className="w-full p-5 flex items-center justify-between hover:bg-slate-50 transition-colors group"
          >
            <div className="flex items-center space-x-4">
              <div className="p-2.5 bg-blue-50 rounded-xl text-blue-600 transition-transform group-active:scale-90">
                <CloudUpload className="w-5 h-5" />
              </div>
              <span className="font-bold text-slate-700 tracking-tight">{t('backup')} & Sync</span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </button>

          <button 
            onClick={async () => {
              if (pin) {
                const confirmed = await requestConfirm('Disable app lock', 'Turn off your 4-digit PIN lock?', 'Disable');
                if (confirmed) {
                  setPin(null);
                  showToast('PIN lock disabled.', 'success');
                }
                return;
              }

              const newPin = await requestPrompt('Set a 4-digit PIN', 'Enter 4 digits');
              if (newPin && newPin.length === 4) {
                setPin(newPin);
                showToast('PIN lock enabled.', 'success');
              } else if (newPin) {
                showToast('PIN must be exactly 4 digits.', 'error');
              }
            }}
            className="w-full p-5 flex items-center justify-between hover:bg-slate-50 transition-colors group"
          >
            <div className="flex items-center space-x-4">
              <div className="p-2.5 bg-rose-50 rounded-xl text-rose-600 transition-transform group-active:scale-90">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <span className="font-bold text-slate-700 tracking-tight">App Lock {pin ? '(Aktifu)' : '(Weka PIN)'}</span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </button>

          <button
            onClick={async () => {
              if (biometricEnabled) {
                disableBiometric();
                showToast('Biometric unlock disabled.', 'success');
                return;
              }

              const enabled = await enableBiometric();
              showToast(
                enabled
                  ? 'Biometric unlock enabled.'
                  : 'Biometric setup failed. Use HTTPS or localhost on a supported device/browser.',
                enabled ? 'success' : 'error',
              );
            }}
            className="w-full p-5 flex items-center justify-between hover:bg-slate-50 transition-colors group"
          >
            <div className="flex items-center space-x-4">
              <div className="p-2.5 bg-emerald-50 rounded-xl text-emerald-600 transition-transform group-active:scale-90">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <span className="font-bold text-slate-700 tracking-tight">Biometric Login {biometricEnabled ? '(Enabled)' : '(Enable)'}</span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </button>
        </div>
      </section>

      <section className="space-y-4">
        <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] pl-1">Audit Trail</h3>
        <div className="card space-y-3">
          {auditLogs.map((entry) => (
            <div key={entry.id} className="flex items-start justify-between rounded-2xl bg-slate-50 px-4 py-4">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-white p-2 text-slate-600 shadow-sm">
                  <ScrollText className="h-4 w-4" />
                </div>
                <div>
                  <p className="font-bold text-slate-900">{entry.summary}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {entry.userName || entry.userEmail || 'Unknown user'} • {entry.role || 'admin'}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {entry.module} / {entry.action} • {new Date(entry.createdAt).toLocaleString()}
                  </p>
                </div>
              </div>
              <span className="rounded-full bg-slate-200 px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-slate-600">
                {entry.entityType}
              </span>
            </div>
          ))}
          {auditLogs.length === 0 && <p className="text-sm text-slate-400">No audit activity yet.</p>}
        </div>
      </section>

      <button 
        onClick={logout}
        className="w-full py-6 text-rose-500 font-black uppercase tracking-[0.3em] text-[10px] flex items-center justify-center space-x-3 active:scale-95 transition-transform opacity-60 hover:opacity-100"
      >
        <LogOut className="w-4 h-4" />
        <span>Logout Muhenga</span>
      </button>

      <div className="py-6 text-center border-t border-slate-100 mt-4">
        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-[0.4em]">MuhengaBook v1.2.0</p>
      </div>
    </div>
  );
};
