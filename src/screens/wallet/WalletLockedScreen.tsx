import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Header } from '../../components/layout/Header';
import { Button } from '../../components/ui/Button';
import { WalletPanel } from '../../components/wallet/WalletPanel';
import { useWallet } from '../../hooks/useWallet';
import { formatRupees } from '../../services/firebase/wallet';
import { borderRadius, colors, shadows, spacing, typography } from '../../theme';

/** Replaces the whole member app while the wallet is locked; it goes away once a recharge clears the debt. */
export const WalletLockedScreen: React.FC<{ onLogout: () => void }> = ({ onLogout }) => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const [recharging, setRecharging] = useState(false);
  const pending = Object.values(wallet?.topUps ?? {}).some((topUp) => topUp.status === 'pending');

  if (recharging) {
    return (
      <ScreenWrapper uniformLayout edges={['top', 'bottom']}>
        <Header title={t('wallet.recharge', 'Recharge wallet')} onBack={() => setRecharging(false)} />
        <WalletPanel wallet={wallet} />
      </ScreenWrapper>
    );
  }

  return (
    <View style={styles.overlay}>
      <View style={styles.card}>
        <Ionicons name="lock-closed-outline" size={40} color={colors.error} />
        <Text style={styles.title}>
          {t('wallet.lockedTitle', 'Please recharge your wallet to continue using services')}
        </Text>
        <Text style={styles.body}>
          {t('wallet.lockedBalance', 'Your balance is {{balance}}.', { balance: formatRupees(wallet?.balance ?? 0) })}
          {pending ? ` ${t('wallet.lockedPending', 'Your recharge is waiting for admin approval.')}` : ''}
        </Text>
        <Button
          title={t('wallet.recharge', 'Recharge wallet')}
          icon="wallet-outline"
          onPress={() => setRecharging(true)}
          fullWidth
        />
        <Button title={t('common.logout', 'Log out')} onPress={onLogout} variant="ghost" fullWidth />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
  },
  card: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing['2xl'],
    borderRadius: borderRadius.xl,
    backgroundColor: colors.surface,
    ...shadows.lg,
  },
  title: { ...typography.h3, color: colors.text, textAlign: 'center' },
  body: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
});
