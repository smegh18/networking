import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Modal, ActivityIndicator, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '../../../components/ui/Button';
import { TextInput } from '../../../components/ui/TextInput';
import { colors, typography, spacing, borderRadius, shadows } from '../../../theme';

interface AdminPhoneOtpModalProps {
  visible: boolean;
  phone: string;
  loading: boolean;
  error?: string | null;
  onConfirm: (otp: string) => void;
  onCancel: () => void;
}

export const AdminPhoneOtpModal: React.FC<AdminPhoneOtpModalProps> = ({
  visible,
  phone,
  loading,
  error,
  onConfirm,
  onCancel,
}) => {
  const [otp, setOtp] = useState('');

  useEffect(() => {
    if (visible) {
      setOtp('');
    }
  }, [visible]);

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.overlay}>
        <View style={styles.container}>
          <View style={styles.header}>
            <Text style={styles.title}>Verify Phone Number</Text>
            <Ionicons name="close" size={24} color={colors.textSecondary} onPress={onCancel} style={styles.closeIcon} />
          </View>
          
          <Text style={styles.subtitle}>
            An OTP has been sent to <Text style={{ fontWeight: '600' }}>{phone}</Text>. Please enter it below to confirm this number change.
          </Text>

          <View style={styles.inputContainer}>
            <TextInput
              label="6-Digit OTP"
              value={otp}
              onChangeText={(text) => setOtp(text.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              placeholder="123456"
              maxLength={6}
              error={error || undefined}
            />
          </View>

          {loading ? (
            <ActivityIndicator size="large" color={colors.primary} style={styles.loader} />
          ) : (
            <View style={styles.actions}>
              <Button
                title="Cancel"
                variant="outline"
                onPress={onCancel}
                style={styles.actionButton}
              />
              <Button
                title="Verify OTP"
                variant="primary"
                onPress={() => onConfirm(otp)}
                disabled={otp.length !== 6}
                style={styles.actionButton}
              />
            </View>
          )}

          {Platform.OS === 'web' && (
            <View id="admin-recaptcha-container" style={styles.recaptchaContainer} />
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  container: {
    backgroundColor: colors.background,
    width: '90%',
    maxWidth: 400,
    borderRadius: borderRadius.lg,
    padding: spacing.xl,
    ...shadows.lg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  title: {
    ...typography.h3,
    color: colors.text,
  },
  closeIcon: {
    padding: spacing.xs,
    cursor: 'pointer',
  } as any,
  subtitle: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    marginBottom: spacing.xl,
    lineHeight: 22,
  },
  inputContainer: {
    marginBottom: spacing.xl,
  },
  loader: {
    marginVertical: spacing.md,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  actionButton: {
    flex: 1,
  },
  recaptchaContainer: {
    display: 'none',
  },
});
