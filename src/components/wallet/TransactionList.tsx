import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatRupees, METHOD_LABELS } from '../../services/firebase/wallet';
import { colors, spacing, typography } from '../../theme';
import type { Wallet } from '../../types';

/** A wallet's ledger, newest first. Used by the member's wallet and the admin's. */
export const TransactionList: React.FC<{ wallet: Wallet | null }> = ({ wallet }) => {
  const { t } = useTranslation();
  const rows = Object.entries(wallet?.transactions ?? {}).sort(([, a], [, b]) => b.at.localeCompare(a.at));
  if (!rows.length) return <Text style={styles.meta}>{t('wallet.noTransactions', 'No transactions yet.')}</Text>;

  return (
    <View>
      {rows.map(([id, tx]) => (
        <View key={id} style={styles.row}>
          <View style={styles.main}>
            <Text style={styles.title}>
              {tx.type === 'topup'
                ? `${t('wallet.topUp', 'Top-up')} (${tx.method ? METHOD_LABELS[tx.method] : ''})`
                : tx.type === 'member_expense'
                ? t('wallet.memberExpense', 'Deducted by admin')
                : `${tx.eventTitle || t('wallet.eventFee', 'Event fee')}${tx.declined ? ` (${t('wallet.declined', 'declined')})` : ''}`}
            </Text>
            <Text style={styles.meta}>
              {new Date(tx.at).toLocaleString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })}
            </Text>
          </View>
          <View style={styles.amounts}>
            <Text style={[styles.title, { color: tx.amount > 0 ? colors.success : colors.error }]}>
              {tx.amount > 0 ? '+' : ''}
              {formatRupees(tx.amount)}
            </Text>
            <Text style={styles.meta}>
              {t('wallet.balanceAfter', 'Balance {{amount}}', { amount: formatRupees(tx.balanceAfter) })}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  main: { flex: 1, marginRight: spacing.md },
  amounts: { alignItems: 'flex-end' },
  title: { ...typography.bodySmall, fontWeight: '600', color: colors.text },
  meta: { ...typography.caption, color: colors.textSecondary },
});
