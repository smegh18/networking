import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import { feeDue, isShortFor } from '../../hooks/useWallet';
import { formatRupees } from '../../services/firebase/wallet';
import { borderRadius, colors, spacing, typography } from '../../theme';
import type { Event, Wallet } from '../../types';

/** States what answering the event costs, and asks for a recharge when the balance is insufficient. */
export const EventFeeNotice: React.FC<{ event: Event; wallet: Wallet | null; onRecharge: () => void }> = ({
  event,
  wallet,
  onRecharge,
}) => {
  const { t } = useTranslation();
  const balance = wallet?.balance ?? 0;
  const due = feeDue(event, wallet);
  const short = isShortFor(event, wallet);
  if (!event.feeAmount && !short) return null;

  const fee = formatRupees(event.feeAmount ?? 0);
  // Answering a different event while in debt is what locks the profile.
  const willLock = balance < 0 && !wallet?.transactions?.[`fee_${event.id}`];

  let message: string;
  if (willLock) {
    message = t('wallet.willLock', 'Your balance is {{balance}}. Responding to this event before recharging will lock your profile.', {
      balance: formatRupees(balance),
    });
  } else if (short && !due) {
    message = t('wallet.inDebt', 'Your balance is {{balance}}. Recharge to attend this event.', { balance: formatRupees(balance) });
  } else if (short) {
    message = t(
      'wallet.feeShort',
      'Fee: {{fee}}, your balance: {{balance}}. Recharge to attend. If you decline, the fee is still deducted and your balance becomes {{after}}.',
      { fee, balance: formatRupees(balance), after: formatRupees(balance - due) },
    );
  } else if (!event.feeMandatory) {
    message = t('wallet.feeOptional', 'Fee: {{fee}} (optional). Nothing is deducted from your wallet.', { fee });
  } else if (!due) {
    message = t('wallet.feePaid', 'Fee: {{fee}}, already deducted from your wallet.', { fee });
  } else {
    message = t(
      'wallet.feeWillDeduct',
      'Fee: {{fee}}. It is deducted from your wallet whether you accept, send a substitute or decline, and is not refunded.',
      { fee },
    );
  }

  return (
    <View style={[styles.box, short && styles.boxShort]}>
      {short ? <Text style={styles.heading}>{t('wallet.insufficient', 'Insufficient balance')}</Text> : null}
      <Text style={styles.text}>{message}</Text>
      {short ? (
        <Button title={t('wallet.recharge', 'Recharge wallet')} icon="wallet-outline" size="sm" onPress={onRecharge} />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.primaryFaded,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  boxShort: {
    backgroundColor: colors.warningLight,
  },
  heading: {
    ...typography.bodySmall,
    fontWeight: '700',
    color: colors.error,
  },
  text: {
    ...typography.bodySmall,
    color: colors.text,
  },
});
