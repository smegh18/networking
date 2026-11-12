import { Platform } from 'react-native';
import * as Updates from 'expo-updates';

export interface AppUpdateInfo {
  isSupported: boolean;
  isEnabled: boolean;
  updateId: string | null;
  channel: string | null;
  runtimeVersion: string | null;
  createdAt: string | null;
  isEmbeddedLaunch: boolean;
}

export interface CheckUpdateResult {
  isAvailable: boolean;
  isEnabled: boolean;
  manifest?: any;
  error?: string;
  message?: string;
}

/**
 * Returns current information about the OTA update runtime.
 */
export function getAppUpdateInfo(): AppUpdateInfo {
  const isSupported = Platform.OS !== 'web';
  if (!isSupported) {
    return {
      isSupported: false,
      isEnabled: false,
      updateId: null,
      channel: null,
      runtimeVersion: null,
      createdAt: null,
      isEmbeddedLaunch: true,
    };
  }

  return {
    isSupported: true,
    isEnabled: Updates.isEnabled,
    updateId: Updates.updateId ?? null,
    channel: Updates.channel ?? null,
    runtimeVersion: typeof Updates.runtimeVersion === 'string' ? Updates.runtimeVersion : null,
    createdAt: Updates.createdAt ? new Date(Updates.createdAt).toISOString() : null,
    isEmbeddedLaunch: Updates.isEmbeddedLaunch ?? true,
  };
}

/**
 * Checks for updates from the EAS Update server and downloads the bundle if available.
 */
export async function checkForAppUpdate(): Promise<CheckUpdateResult> {
  if (Platform.OS === 'web') {
    return {
      isAvailable: false,
      isEnabled: false,
      message: 'OTA updates are not supported on web.',
    };
  }

  if (!Updates.isEnabled) {
    return {
      isAvailable: false,
      isEnabled: false,
      message: 'OTA updates are active in standalone production builds.',
    };
  }

  try {
    const check = await Updates.checkForUpdateAsync();

    if (check.isAvailable) {
      const fetchResult = await Updates.fetchUpdateAsync();
      return {
        isAvailable: true,
        isEnabled: true,
        manifest: fetchResult.manifest ?? check.manifest,
      };
    }

    return {
      isAvailable: false,
      isEnabled: true,
      message: 'You are on the latest version.',
    };
  } catch (err: any) {
    console.warn('[Updates] Failed to check for update:', err);
    return {
      isAvailable: false,
      isEnabled: true,
      error: err?.message || 'Failed to check for updates.',
    };
  }
}

/**
 * Immediately reloads the application to apply the downloaded update.
 */
export async function applyAppUpdate(): Promise<void> {
  if (Platform.OS === 'web' || !Updates.isEnabled) {
    return;
  }
  try {
    await Updates.reloadAsync();
  } catch (err) {
    console.error('[Updates] Failed to reload app:', err);
  }
}
