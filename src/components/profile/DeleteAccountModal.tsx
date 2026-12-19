import React, { useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import { deleteMyAccount } from '../../services/firebase/auth';
import { useAuthStore } from '../../stores/authStore';
import { borderRadius, colors, spacing, typography } from '../../theme';

const CONFIRM_WORD = 'DELETE';

export const DeleteAccountModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useTranslation();
  const clearAuth = useAuthStore((s) => s.clearAuth);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleDelete = async () => {
    setBusy(true);
    setError('');
    try {
      await deleteMyAccount();
      clearAuth();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete your account. Please try again.');
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => { if (!busy) onClose(); }}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Text style={styles.title}>{t('settings.deleteAccount')}</Text>
          <Text style={styles.text}>
            This permanently deletes your profile, photos, documents, asks and notifications. Business,
            meeting and referral records shared with other members stay, without your name. This cannot be undone.
          </Text>
          <Text style={styles.text}>Type {CONFIRM_WORD} to confirm.</Text>
          <TextInput
            style={styles.input}
            value={typed}
            onChangeText={setTyped}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!busy}
            accessibilityLabel={`Type ${CONFIRM_WORD} to confirm`}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Button
            title={t('settings.deleteAccount')}
            variant="danger"
            onPress={handleDelete}
            loading={busy}
            disabled={typed.trim().toUpperCase() !== CONFIRM_WORD}
            fullWidth
          />
          <Button title={t('common.cancel')} variant="ghost" onPress={onClose} disabled={busy} fullWidth />
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: spacing.lg },
  card: { width: '100%', maxWidth: 420, backgroundColor: colors.surface, borderRadius: borderRadius.lg, padding: spacing.xl, gap: spacing.md },
  title: { ...typography.h3, color: colors.text },
  text: { ...typography.bodySmall, color: colors.textSecondary },
  input: { ...typography.body, color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.md, padding: spacing.md },
  error: { ...typography.bodySmall, color: colors.error },
});
