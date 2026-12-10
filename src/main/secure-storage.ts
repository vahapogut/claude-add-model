import { safeStorage } from "electron";

export function secureStorageAvailable(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false;
  if (process.platform !== "linux") return true;
  const backend = safeStorage.getSelectedStorageBackend();
  return backend !== "basic_text" && backend !== "unknown";
}

export function secureStorageUnavailableMessage(): string {
  if (!safeStorage.isEncryptionAvailable()) return "OS-protected key storage is unavailable. Enable your system keychain and restart Model Bridge.";
  if (process.platform === "linux") return "Secure key storage is unavailable. Enable GNOME Keyring, KWallet, or another Secret Service provider, then restart Model Bridge.";
  return "OS-protected key storage is unavailable. Enable your system keychain and restart Model Bridge.";
}
