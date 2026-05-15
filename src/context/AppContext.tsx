import React, { createContext, useContext, useState, useEffect } from 'react';
import { db, Business, UserRole } from '../db';
import { useLiveQuery } from 'dexie-react-hooks';
import i18n from '../i18n';
import { scheduleSyncToCloud } from '../lib/syncService';
import { useAuth } from './AuthContext';
import { logAudit } from '../lib/audit';

type ThemeMode = 'light' | 'dark';

interface AppContextType {
  businesses: Business[];
  business: Business | null;
  currentRole: UserRole;
  setBusiness: (b: Business | null) => void;
  switchBusiness: (businessId: number) => void;
  createBusiness: (data: Omit<Business, 'id' | 'updatedAt'>) => Promise<number>;
  can: (permission: PermissionKey) => boolean;
  isLoading: boolean;
  language: string;
  setLanguage: (l: string) => void;
  pin: string | null;
  setPin: (p: string | null) => void;
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  biometricEnabled: boolean;
  enableBiometric: () => Promise<boolean>;
  disableBiometric: () => void;
  authenticateBiometric: () => Promise<boolean>;
  showToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
  requestConfirm: (title: string, message: string, confirmLabel?: string) => Promise<boolean>;
  requestPrompt: (title: string, placeholder?: string, initialValue?: string) => Promise<string | null>;
}

type PermissionKey =
  | 'inventory.manage'
  | 'purchase.manage'
  | 'sales.manage'
  | 'sales.return'
  | 'contacts.manage'
  | 'reports.view'
  | 'settings.manage'
  | 'roles.manage';

const AppContext = createContext<AppContextType | undefined>(undefined);

const ACTIVE_BUSINESS_KEY = 'muhenga_active_business_id';
const PIN_KEY = 'muhenga_pin';
const THEME_KEY = 'muhenga_theme';
const BIOMETRIC_KEY = 'muhenga_biometric_credential';

const safeStorageGet = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch (error) {
    console.warn(`Failed to read localStorage key "${key}"`, error);
    return null;
  }
};

const safeStorageSet = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch (error) {
    console.warn(`Failed to write localStorage key "${key}"`, error);
  }
};

const safeStorageRemove = (key: string) => {
  try {
    window.localStorage.removeItem(key);
  } catch (error) {
    console.warn(`Failed to remove localStorage key "${key}"`, error);
  }
};

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ConfirmDialogState {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
}

interface PromptDialogState {
  open: boolean;
  title: string;
  placeholder: string;
  value: string;
}

const toBase64Url = (buffer: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const fromBase64Url = (value: string) => {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4 || 4)) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [business, setBusiness] = useState<Business | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [language, setLanguage] = useState(i18n.language);
  const [pin, setPin] = useState<string | null>(() => safeStorageGet(PIN_KEY));
  const [theme, setThemeState] = useState<ThemeMode>(() => (safeStorageGet(THEME_KEY) as ThemeMode) || 'light');
  const [biometricEnabled, setBiometricEnabled] = useState<boolean>(() => Boolean(safeStorageGet(BIOMETRIC_KEY)));
  const [activeBusinessId, setActiveBusinessId] = useState<number | null>(() => {
    const stored = safeStorageGet(ACTIVE_BUSINESS_KEY);
    return stored ? Number(stored) : null;
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>({
    open: false,
    title: '',
    message: '',
    confirmLabel: 'Confirm',
  });
  const [promptDialog, setPromptDialog] = useState<PromptDialogState>({
    open: false,
    title: '',
    placeholder: '',
    value: '',
  });
  const confirmResolverRef = React.useRef<((value: boolean) => void) | null>(null);
  const promptResolverRef = React.useRef<((value: string | null) => void) | null>(null);

  const businessData = useLiveQuery(() => db.businesses.toArray()) || [];
  const memberRoles = useLiveQuery(() => db.businessMemberRoles.toArray()) || [];

  const currentRole =
    business && user
      ? memberRoles.find((entry) => entry.businessId === business.id && entry.userId === user.uid)?.role ||
        memberRoles.find(
          (entry) =>
            entry.businessId === business.id &&
            entry.email.trim().toLowerCase() === (user.email || '').trim().toLowerCase(),
        )?.role ||
        'admin'
      : 'admin';

  const can = (permission: PermissionKey) => {
    const permissionMap: Record<UserRole, PermissionKey[]> = {
      admin: [
        'inventory.manage',
        'purchase.manage',
        'sales.manage',
        'sales.return',
        'contacts.manage',
        'reports.view',
        'settings.manage',
        'roles.manage',
      ],
      accountant: [
        'inventory.manage',
        'purchase.manage',
        'sales.manage',
        'sales.return',
        'contacts.manage',
        'reports.view',
        'settings.manage',
      ],
      cashier: ['sales.manage', 'sales.return', 'contacts.manage', 'reports.view'],
    };

    return permissionMap[currentRole].includes(permission);
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    safeStorageSet(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    if (businessData.length > 0) {
      const nextBusiness =
        businessData.find((entry) => entry.id === activeBusinessId) ||
        businessData[0];

      setBusiness(nextBusiness);

      if (nextBusiness?.id && nextBusiness.id !== activeBusinessId) {
        setActiveBusinessId(nextBusiness.id);
        safeStorageSet(ACTIVE_BUSINESS_KEY, String(nextBusiness.id));
      }
    } else {
      setBusiness(null);
      if (activeBusinessId !== null) {
        setActiveBusinessId(null);
        safeStorageRemove(ACTIVE_BUSINESS_KEY);
      }
    }

    setIsLoading(false);
  }, [activeBusinessId, businessData]);

  useEffect(() => {
    if (!business?.id || !user?.email) return;

    const hasRole = memberRoles.some(
      (entry) =>
        entry.businessId === business.id &&
        (entry.userId === user.uid || entry.email.trim().toLowerCase() === user.email!.trim().toLowerCase()),
    );

    if (hasRole) return;

    void db.businessMemberRoles.add({
      businessId: business.id,
      userId: user.uid,
      email: user.email,
      name: user.displayName || business.ownerName || user.email,
      role: 'admin',
      updatedAt: Date.now(),
    }).then(() => {
      scheduleSyncToCloud();
    });
  }, [business, memberRoles, user]);

  const handleSetTheme = (nextTheme: ThemeMode) => {
    setThemeState(nextTheme);
  };

  const handleShowToast = (message: string, tone: ToastTone = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 2800);
  };

  const handleRequestConfirm = (title: string, message: string, confirmLabel = 'Confirm') =>
    new Promise<boolean>((resolve) => {
      confirmResolverRef.current = resolve;
      setConfirmDialog({
        open: true,
        title,
        message,
        confirmLabel,
      });
    });

  const handleRequestPrompt = (title: string, placeholder = '', initialValue = '') =>
    new Promise<string | null>((resolve) => {
      promptResolverRef.current = resolve;
      setPromptDialog({
        open: true,
        title,
        placeholder,
        value: initialValue,
      });
    });

  const handleSwitchBusiness = (businessId: number) => {
    setActiveBusinessId(businessId);
    safeStorageSet(ACTIVE_BUSINESS_KEY, String(businessId));
  };

  const handleCreateBusiness = async (data: Omit<Business, 'id' | 'updatedAt'>) => {
    const now = Date.now();
    const businessId = await db.businesses.add({
      ...data,
      updatedAt: now,
    });

    if (user?.email) {
      await db.businessMemberRoles.add({
        businessId: Number(businessId),
        userId: user.uid,
        email: user.email,
        name: user.displayName || data.ownerName || user.email,
        role: 'admin',
        updatedAt: now,
      });
    }

    await logAudit({
      businessId: Number(businessId),
      module: 'settings',
      action: 'create-business',
      entityType: 'business',
      entityId: Number(businessId),
      summary: `Created business ${data.name}`,
      role: 'admin',
    });

    scheduleSyncToCloud();

    handleSwitchBusiness(Number(businessId));
    return Number(businessId);
  };

  const handleEnableBiometric = async () => {
    if (!window.isSecureContext || !('credentials' in navigator) || typeof PublicKeyCredential === 'undefined') {
      return false;
    }

    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const userId = crypto.getRandomValues(new Uint8Array(32));
      const credential = (await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: 'MuhengaBook' },
          user: {
            id: userId,
            name: 'muhenga-user',
            displayName: 'Muhenga User',
          },
          pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
          },
          timeout: 60000,
          attestation: 'none',
        },
      })) as PublicKeyCredential | null;

      if (!credential) {
        return false;
      }

      safeStorageSet(BIOMETRIC_KEY, toBase64Url(credential.rawId));
      setBiometricEnabled(true);
      return true;
    } catch (error) {
      console.error('Enable biometric failed:', error);
      return false;
    }
  };

  const handleDisableBiometric = () => {
    safeStorageRemove(BIOMETRIC_KEY);
    setBiometricEnabled(false);
  };

  const handleAuthenticateBiometric = async () => {
    const storedCredential = safeStorageGet(BIOMETRIC_KEY);
    if (!storedCredential || !window.isSecureContext || !('credentials' in navigator)) {
      return false;
    }

    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const credential = await navigator.credentials.get({
        publicKey: {
          challenge,
          allowCredentials: [
            {
              id: fromBase64Url(storedCredential),
              type: 'public-key',
            },
          ],
          userVerification: 'required',
          timeout: 60000,
        },
      });

      return Boolean(credential);
    } catch (error) {
      console.error('Biometric auth failed:', error);
      return false;
    }
  };

  const handleSetLanguage = (l: string) => {
    i18n.changeLanguage(l);
    setLanguage(l);
  };

  const handleSetPin = (p: string | null) => {
    if (p) safeStorageSet(PIN_KEY, p);
    else safeStorageRemove(PIN_KEY);
    setPin(p);
  };

  return (
    <AppContext.Provider value={{ 
      businesses: businessData,
      business, 
      currentRole,
      setBusiness, 
      switchBusiness: handleSwitchBusiness,
      createBusiness: handleCreateBusiness,
      can,
      isLoading, 
      language, 
      setLanguage: handleSetLanguage,
      pin,
      setPin: handleSetPin,
      theme,
      setTheme: handleSetTheme,
      biometricEnabled,
      enableBiometric: handleEnableBiometric,
      disableBiometric: handleDisableBiometric,
      authenticateBiometric: handleAuthenticateBiometric,
      showToast: handleShowToast,
      requestConfirm: handleRequestConfirm,
      requestPrompt: handleRequestPrompt,
    }}>
      {children}
      <div className="pointer-events-none fixed right-4 top-4 z-[90] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-3">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`rounded-2xl border px-4 py-3 shadow-[0_16px_40px_rgba(15,23,42,0.14)] backdrop-blur ${
              toast.tone === 'success'
                ? 'border-teal-200 bg-teal-50 text-teal-800'
                : toast.tone === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-slate-200 bg-white text-slate-800'
            }`}
          >
            <p className="text-sm font-bold">{toast.message}</p>
          </div>
        ))}
      </div>

      {confirmDialog.open && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/35 px-4">
          <div className="w-full max-w-sm rounded-[28px] bg-white p-6 shadow-[0_30px_80px_rgba(15,23,42,0.22)]">
            <h3 className="text-xl font-black text-slate-900">{confirmDialog.title}</h3>
            <p className="mt-2 text-sm leading-6 text-slate-500">{confirmDialog.message}</p>
            <div className="mt-6 flex gap-3">
              <button
                type="button"
                onClick={() => {
                  setConfirmDialog((current) => ({ ...current, open: false }));
                  confirmResolverRef.current?.(false);
                  confirmResolverRef.current = null;
                }}
                className="flex-1 rounded-2xl border border-slate-200 px-4 py-3 font-bold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDialog((current) => ({ ...current, open: false }));
                  confirmResolverRef.current?.(true);
                  confirmResolverRef.current = null;
                }}
                className="flex-1 rounded-2xl bg-slate-900 px-4 py-3 font-bold text-white"
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {promptDialog.open && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/35 px-4">
          <div className="w-full max-w-sm rounded-[28px] bg-white p-6 shadow-[0_30px_80px_rgba(15,23,42,0.22)]">
            <h3 className="text-xl font-black text-slate-900">{promptDialog.title}</h3>
            <input
              value={promptDialog.value}
              onChange={(event) => setPromptDialog((current) => ({ ...current, value: event.target.value }))}
              placeholder={promptDialog.placeholder}
              className="mt-4 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 font-semibold text-slate-800"
            />
            <div className="mt-6 flex gap-3">
              <button
                type="button"
                onClick={() => {
                  setPromptDialog((current) => ({ ...current, open: false, value: '' }));
                  promptResolverRef.current?.(null);
                  promptResolverRef.current = null;
                }}
                className="flex-1 rounded-2xl border border-slate-200 px-4 py-3 font-bold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const result = promptDialog.value.trim();
                  setPromptDialog((current) => ({ ...current, open: false, value: '' }));
                  promptResolverRef.current?.(result || null);
                  promptResolverRef.current = null;
                }}
                className="flex-1 rounded-2xl bg-slate-900 px-4 py-3 font-bold text-white"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within AppProvider');
  return context;
};
