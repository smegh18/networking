import React, { useState } from 'react';
import { Image, Platform, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import * as ImagePicker from 'expo-image-picker';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Chip } from '../ui/Chip';
import { TextInput } from '../ui/TextInput';
import { Section } from '../layout/Section';
import { TransactionList } from './TransactionList';
import { useAuthStore } from '../../stores/authStore';
import { formatRupees, METHOD_LABELS, requestTopUp } from '../../services/firebase/wallet';
import { borderRadius, colors, spacing, typography } from '../../theme';
import type { TopUpMethod, Wallet } from '../../types';

const METHODS = Object.keys(METHOD_LABELS) as TopUpMethod[];

/** Balance, top-up form and history; shown on the Wallet screen and on the locked screen. */
export const WalletPanel: React.FC<{ wallet: Wallet | null }> = ({ wallet }) => {
  const { t } = useTranslation();
  const uid = useAuthStore((s) => s.user?.uid);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<TopUpMethod>('upi');
  const [proofUri, setProofUri] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  // Approved top-ups are already in the transactions list.
  const topUps = Object.entries(wallet?.topUps ?? {})
    .filter(([, topUp]) => topUp.status !== 'approved')
    .sort(([, a], [, b]) => b.createdAt.localeCompare(a.createdAt));

  const pickProof = async (camera: boolean) => {
    setError('');
    try {
      const permission = camera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError(t('wallet.photoPermission', 'Allow photo access in your phone settings to attach the proof.'));
        return;
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7 };
      const result = camera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (!result.canceled && result.assets?.[0]?.uri) setProofUri(result.assets[0].uri);
    } catch {
      setError(t('wallet.photoFailed', 'Could not open the photo. Try again.'));
    }
  };

  const submit = async () => {
    if (!uid || busy) return;
    const value = Number(amount);
    setSent(false);
    if (!(value > 0)) {
      setError(t('wallet.amountRequired', 'Enter the amount you paid.'));
      return;
    }
    if (method !== 'cash' && !proofUri) {
      setError(t('wallet.proofRequired', 'Attach the payment proof.'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      await requestTopUp(uid, value, method, proofUri);
      setAmount('');
      setProofUri('');
      setSent(true);
    } catch (e) {
      setError((e instanceof Error && e.message) || t('wallet.requestFailed', 'Could not send the request. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Card style={styles.balanceCard}>
        <Text style={styles.balanceLabel}>{t('wallet.balance', 'Wallet balance')}</Text>
        <Text style={[styles.balance, (wallet?.balance ?? 0) < 0 && { color: colors.error }]}>
          {formatRupees(wallet?.balance ?? 0)}
        </Text>
        {(wallet?.balance ?? 0) < 0 && !wallet?.locked ? (
          <Text style={styles.balanceLabel}>
            {t('wallet.negativeHint', 'Recharge before responding to another event, or your profile will be locked.')}
          </Text>
        ) : null}
      </Card>

      <Section title={t('wallet.recharge', 'Recharge wallet')}>
        <TextInput
          label={t('wallet.amount', 'Amount (₹)')}
          value={amount}
          onChangeText={(v) => setAmount(v.replace(/[^\d.]/g, ''))}
          keyboardType="decimal-pad"
          icon="cash-outline"
        />
        <Text style={styles.label}>{t('wallet.paidBy', 'Paid by')}</Text>
        <View style={styles.rowWrap}>
          {METHODS.map((key) => (
            <Chip
              key={key}
              label={METHOD_LABELS[key]}
              selected={method === key}
              onPress={() => {
                if (busy) return;
                setMethod(key);
                setProofUri('');
                setError('');
              }}
            />
          ))}
        </View>

        {method === 'cash' ? (
          <Text style={styles.hint}>{t('wallet.cashHint', 'Hand the cash to an admin. No proof is needed.')}</Text>
        ) : (
          <>
            <Text style={styles.hint}>
              {method === 'upi'
                ? t('wallet.upiHint', 'Attach a screenshot of the UPI payment.')
                : method === 'netbanking'
                  ? t('wallet.netbankingHint', 'Attach a screenshot of the netbanking transfer.')
                  : t('wallet.chequeHint', 'Attach a photo of the cheque.')}
            </Text>
            {proofUri ? (
              <Image
                source={{ uri: proofUri }}
                style={styles.proof}
                resizeMode="contain"
                accessibilityLabel={t('wallet.proof', 'Payment proof')}
              />
            ) : null}
            <View style={styles.rowWrap}>
              <Button
                title={proofUri ? t('wallet.changePhoto', 'Change photo') : t('wallet.choosePhoto', 'Choose photo')}
                icon="image-outline"
                variant="outline"
                size="sm"
                onPress={() => pickProof(false)}
                disabled={busy}
              />
              {method === 'cheque' && Platform.OS !== 'web' ? (
                <Button
                  title={t('wallet.takePhoto', 'Take photo')}
                  icon="camera-outline"
                  variant="outline"
                  size="sm"
                  onPress={() => pickProof(true)}
                  disabled={busy}
                />
              ) : null}
            </View>
          </>
        )}

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {sent ? (
          <Text style={styles.sent}>
            {t('wallet.requestSent', 'Sent to the admin. Your balance updates once it is approved.')}
          </Text>
        ) : null}
        <Button
          title={t('wallet.sendForApproval', 'Send for approval')}
          onPress={submit}
          loading={busy}
          disabled={busy}
          fullWidth
        />
      </Section>

      {topUps.length ? (
        <Section title={t('wallet.requests', 'Top-up requests')}>
          {topUps.map(([id, topUp]) => (
            <View key={id} style={styles.request}>
              <View style={styles.requestMain}>
                <Text style={styles.requestText}>
                  {formatRupees(topUp.amount)} · {METHOD_LABELS[topUp.method]}
                </Text>
                {topUp.reason ? <Text style={styles.requestText}>{topUp.reason}</Text> : null}
              </View>
              <Text style={[styles.requestText, topUp.status === 'rejected' && { color: colors.error }]}>
                {topUp.status === 'pending'
                  ? t('wallet.pending', 'Waiting for approval')
                  : t('wallet.rejected', 'Rejected')}
              </Text>
            </View>
          ))}
        </Section>
      ) : null}

      <Section title={t('wallet.transactions', 'Transactions')}>
        <TransactionList wallet={wallet} />
      </Section>
    </>
  );
};

const styles = StyleSheet.create({
  balanceCard: { marginBottom: spacing.xl, gap: spacing.xs },
  balanceLabel: { ...typography.bodySmall, color: colors.textSecondary },
  balance: { ...typography.h1, color: colors.text },
  label: { ...typography.bodySmall, color: colors.text, marginTop: spacing.md, marginBottom: spacing.sm },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  hint: { ...typography.bodySmall, color: colors.textSecondary, marginBottom: spacing.md },
  proof: {
    width: '100%',
    height: 220,
    borderRadius: borderRadius.md,
    backgroundColor: colors.surfaceVariant,
    marginBottom: spacing.md,
  },
  error: { ...typography.bodySmall, color: colors.error, marginBottom: spacing.md },
  sent: { ...typography.bodySmall, color: colors.text, marginBottom: spacing.md },
  request: {
    flexDirection: 'row',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  requestMain: { flex: 1, marginRight: spacing.md },
  requestText: { ...typography.bodySmall, color: colors.text },
});
