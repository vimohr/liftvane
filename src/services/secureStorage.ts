import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { Capacitor } from '@capacitor/core';

const PREFIX = 'liftvane_';
const OPENROUTER_KEY = 'openrouter_api_key';

let prefixApplied: Promise<void> | null = null;

function ensurePrefix(): Promise<void> {
  prefixApplied ??= SecureStorage.setKeyPrefix(PREFIX);
  return prefixApplied;
}

/**
 * True when secrets are protected by the platform (iOS Keychain / Android Keystore). The browser
 * preview falls back to localStorage, which is not secure.
 */
export const isSecureStorageAvailable = (): boolean => Capacitor.isNativePlatform();

export async function getOpenRouterKey(): Promise<string | null> {
  await ensurePrefix();
  const value = await SecureStorage.get(OPENROUTER_KEY);
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export async function setOpenRouterKey(key: string): Promise<void> {
  await ensurePrefix();
  await SecureStorage.set(OPENROUTER_KEY, key.trim());
}

export async function removeOpenRouterKey(): Promise<void> {
  await ensurePrefix();
  await SecureStorage.remove(OPENROUTER_KEY);
}
