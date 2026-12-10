import { get, set, del } from "idb-keyval";

const VAULT_CRYPTO_KEY_ID = "imageprox_vault_aes_key_v1";
const VAULT_STORAGE_KEY = "imageprox_encrypted_vault_v1";

/**
 * Generates or retrieves a non-extractable 256-bit AES-GCM CryptoKey stored in IndexedDB.
 * Because `extractable` is false, JS code cannot export raw key material.
 */
async function getOrCreateVaultKey(): Promise<CryptoKey | null> {
  if (typeof crypto === "undefined" || !crypto.subtle) return null;

  try {
    const existing = await get<CryptoKey>(VAULT_CRYPTO_KEY_ID);
    if (existing) return existing;

    const generated = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    await set(VAULT_CRYPTO_KEY_ID, generated);
    return generated;
  } catch {
    return null;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

interface EncryptedRecord {
  iv: string;
  ct: string;
}

type VaultMap = Record<string, EncryptedRecord>;

function loadVaultMap(): VaultMap {
  try {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as VaultMap;
  } catch {
    return {};
  }
}

function saveVaultMap(map: VaultMap): void {
  try {
    localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function isWebCryptoVaultSupported(): boolean {
  return typeof crypto !== "undefined" && Boolean(crypto.subtle);
}

export async function vaultSetSecret(id: string, plaintext: string): Promise<boolean> {
  const trimmed = plaintext.trim();
  if (!trimmed) {
    vaultDeleteSecret(id);
    return true;
  }

  const key = await getOrCreateVaultKey();
  if (!key) return false;

  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(trimmed);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoded
  );

  const map = loadVaultMap();
  map[id] = {
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(cipherBuf)),
  };
  saveVaultMap(map);
  return true;
}

export async function vaultGetSecret(id: string): Promise<string> {
  const map = loadVaultMap();
  const entry = map[id];
  if (!entry) return "";

  const key = await getOrCreateVaultKey();
  if (!key) return "";

  try {
    const iv = new Uint8Array(base64ToBytes(entry.iv));
    const ct = new Uint8Array(base64ToBytes(entry.ct));
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      ct
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return "";
  }
}

export function vaultHasSecret(id: string): boolean {
  const map = loadVaultMap();
  return Boolean(map[id]?.ct);
}

export function vaultDeleteSecret(id: string): void {
  const map = loadVaultMap();
  if (id in map) {
    delete map[id];
    saveVaultMap(map);
  }
}

export async function vaultClearAll(): Promise<void> {
  try {
    localStorage.removeItem(VAULT_STORAGE_KEY);
    await del(VAULT_CRYPTO_KEY_ID);
  } catch {
    // ignore
  }
}

/**
 * Purges any legacy unencrypted key storage entries if present.
 * Returns the count of legacy plaintext keys removed.
 */
export function purgeLegacyPlaintextSecrets(): number {
  const legacyKeys = [
    "imageprox_gemini_api_key",
    "imageprox_ai_keys",
    "imageprox_ai_oauth_token",
  ];
  let removed = 0;
  try {
    for (const k of legacyKeys) {
      if (localStorage.getItem(k) !== null) {
        localStorage.removeItem(k);
        removed++;
      }
    }
  } catch {
    // ignore
  }
  return removed;
}
