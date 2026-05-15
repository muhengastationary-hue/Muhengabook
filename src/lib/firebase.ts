import { FirebaseOptions, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

type FirebaseEnvConfig = FirebaseOptions & {
  firestoreDatabaseId?: string;
};

const envFirebaseConfig: FirebaseEnvConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  firestoreDatabaseId: import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
};

const normalizedFirebaseConfig: FirebaseEnvConfig = {
  apiKey: envFirebaseConfig.apiKey || firebaseConfig.apiKey,
  authDomain: envFirebaseConfig.authDomain || firebaseConfig.authDomain,
  projectId: envFirebaseConfig.projectId || firebaseConfig.projectId,
  storageBucket: envFirebaseConfig.storageBucket || firebaseConfig.storageBucket,
  messagingSenderId: envFirebaseConfig.messagingSenderId || firebaseConfig.messagingSenderId,
  appId: envFirebaseConfig.appId || firebaseConfig.appId,
  firestoreDatabaseId: envFirebaseConfig.firestoreDatabaseId || firebaseConfig.firestoreDatabaseId || '(default)',
};

const requiredFirebaseFields = [
  normalizedFirebaseConfig.apiKey,
  normalizedFirebaseConfig.authDomain,
  normalizedFirebaseConfig.projectId,
  normalizedFirebaseConfig.storageBucket,
  normalizedFirebaseConfig.messagingSenderId,
  normalizedFirebaseConfig.appId,
];

const isPlaceholderValue = (value?: string) => !value || value === 'PLACEHOLDER';

export const isFirebaseEnabled = requiredFirebaseFields.every(
  (value) => typeof value === 'string' && !isPlaceholderValue(value),
);

const app = isFirebaseEnabled ? initializeApp(normalizedFirebaseConfig) : null;

// Initialize Services only when the project is configured.
export const db = app ? getFirestore(app, normalizedFirebaseConfig.firestoreDatabaseId) : null;
export const auth = app ? getAuth(app) : null;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo: auth?.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
