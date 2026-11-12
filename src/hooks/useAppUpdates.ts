import { useState, useEffect, useCallback } from 'react';
import { Alert, Platform } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  checkForAppUpdate,
  getAppUpdateInfo,
  applyAppUpdate,
  AppUpdateInfo,
} from '../services/updates';

interface UseAppUpdatesOptions {
  autoCheck?: boolean;
}

export function useAppUpdates({ autoCheck = false }: UseAppUpdatesOptions = {}) {
  const { t } = useTranslation();
  const [isChecking, setIsChecking] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo>(getAppUpdateInfo());

  // Refresh update runtime info on mount
  useEffect(() => {
    setUpdateInfo(getAppUpdateInfo());
  }, []);

  // Background auto-check on startup
  useEffect(() => {
    if (!autoCheck || Platform.OS === 'web') return;

    // Delay background check slightly to avoid competing with splash/initial data fetch
    const timer = setTimeout(async () => {
      try {
        const info = getAppUpdateInfo();
        if (!info.isEnabled) return;

        const result = await checkForAppUpdate();
        if (result.isAvailable) {
          setUpdateReady(true);
          setShowModal(true);
        }
      } catch (err) {
        // Silent failure on background check
        console.warn('[useAppUpdates] Background check failed:', err);
      }
    }, 4000);

    return () => clearTimeout(timer);
  }, [autoCheck]);

  const checkManually = useCallback(async () => {
    if (Platform.OS === 'web') {
      Alert.alert(
        t('common.info', 'Info'),
        t('settings.webNotSupported', 'Over-The-Air updates are only applicable to mobile apps.'),
      );
      return;
    }

    setIsChecking(true);
    try {
      const info = getAppUpdateInfo();
      setUpdateInfo(info);

      if (!info.isEnabled) {
        Alert.alert(
          t('settings.devModeTitle', 'Development Mode'),
          t(
            'settings.devModeMessage',
            'Over-The-Air (OTA) updates are active in standalone production builds. In development mode, changes are live-reloaded via Metro.',
          ),
        );
        return;
      }

      const result = await checkForAppUpdate();

      if (result.isAvailable) {
        setUpdateReady(true);
        setShowModal(true);
      } else if (result.error) {
        Alert.alert(
          t('common.error', 'Error'),
          t('settings.updateError', 'Unable to check for updates right now. Please check your network connection and try again.'),
        );
      } else {
        Alert.alert(
          t('settings.upToDate', 'App Up to Date'),
          t(
            'settings.upToDateMessage',
            'You are already running the latest version of Brahmin Connect.',
          ),
        );
      }
    } finally {
      setIsChecking(false);
    }
  }, [t]);

  const applyUpdateNow = useCallback(async () => {
    setShowModal(false);
    await applyAppUpdate();
  }, []);

  return {
    isChecking,
    updateReady,
    showModal,
    setShowModal,
    updateInfo,
    checkManually,
    applyUpdateNow,
  };
}
