import { FirebaseError } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  OAuthProvider,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import type { AuthCredential, UserCredential } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { app } from '../firebase.js';

type SignInProvider = 'google' | 'microsoft';

const databaseId = import.meta.env.VITE_FIREBASE_DATABASE_ID;
const microsoftTenantId =
  import.meta.env.VITE_FIREBASE_MICROSOFT_TENANT_ID?.trim() ||
  '51ca04ab-672a-4491-a110-0c69c41441fd';
let pendingCredential: AuthCredential | null = null;
let pendingCredentialProvider: SignInProvider | null = null;

export const db = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

async function signInWithProvider(providerName: SignInProvider) {
  let provider: GoogleAuthProvider | OAuthProvider;
  if (providerName === 'google') {
    provider = googleProvider;
  } else {
    const microsoftProvider = new OAuthProvider('microsoft.com');
    microsoftProvider.setCustomParameters({ tenant: microsoftTenantId });
    provider = microsoftProvider;
  }

  let result: UserCredential;
  try {
    result = await signInWithPopup(auth, provider);
  } catch (error) {
    if (
      !(error instanceof FirebaseError) ||
      error.code !== 'auth/account-exists-with-different-credential'
    ) {
      throw error;
    }

    const credential =
      providerName === 'google'
        ? GoogleAuthProvider.credentialFromError(error)
        : OAuthProvider.credentialFromError(error);
    if (!credential) {
      throw error;
    }

    pendingCredential = credential;
    pendingCredentialProvider = providerName;
    const existingProvider = providerName === 'google' ? 'Microsoft' : 'Google';
    const attemptedProvider = providerName === 'google' ? 'Google' : 'Microsoft';
    throw new Error(
      `This email already has a SignVault account. Sign in with ${existingProvider} to link ${attemptedProvider} to it.`,
    );
  }

  const credentialToLink = pendingCredential;
  const credentialProvider = pendingCredentialProvider;
  pendingCredential = null;
  pendingCredentialProvider = null;
  if (credentialToLink && credentialProvider !== providerName) {
    await linkWithCredential(result.user, credentialToLink);
  }

  return result;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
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
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function signInWithGoogle() {
  return signInWithProvider('google');
}

export async function signInWithMicrosoft() {
  return signInWithProvider('microsoft');
}

export async function signOutUser() {
  return signOut(auth);
}

testConnection();
