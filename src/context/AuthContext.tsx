import React, { createContext, useContext, useEffect, useState } from 'react';
import { User, onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut } from 'firebase/auth';
import { auth, isFirebaseEnabled } from '../lib/firebase';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  isFirebaseReady: boolean;
  authError: string | null;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!auth || !isFirebaseEnabled) {
      setUser(null);
      setLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setUser(user);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const login = async () => {
    if (!auth || !isFirebaseEnabled) {
      setAuthError('Firebase login is not configured yet.');
      console.error('Firebase login is not configured yet.');
      return;
    }

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      setAuthError(null);
      await signInWithPopup(auth, provider);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const code =
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        typeof (error as { code?: unknown }).code === 'string'
          ? (error as { code: string }).code
          : null;

      if (code === 'auth/popup-blocked') {
        setAuthError('Popup imezuiwa na browser. Ruhusu popups kwa hii site kisha jaribu tena.');
        console.error('Login Error:', error);
        return;
      }

      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Popup imefungwa kabla login haijakamilika. Jaribu tena na ukamilishe sign-in ndani ya popup.');
        console.error('Login Error:', error);
        return;
      }

      setAuthError(code ? `${code}: ${message}` : message);
      console.error('Login Error:', error);
    }
  };

  const logout = async () => {
    if (!auth || !isFirebaseEnabled) {
      return;
    }

    try {
      await signOut(auth);
    } catch (error) {
      console.error('Logout Error:', error);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, isFirebaseReady: isFirebaseEnabled, authError }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
