import React, { useState } from 'react';
import { View, Text, StyleSheet, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { colors, typography, spacing, borderRadius, layout } from '../../theme';
import { AuthStackParamList } from '../../types';
import { setPin } from '../../services/firebase/auth';
import { CodeField, useBlurOnFulfill, useClearByFocusCell, Cursor } from 'react-native-confirmation-code-field';

type Props = StackScreenProps<AuthStackParamList, 'SetupPin'>;

const PIN_LENGTH = 4;

const SetupPinScreen: React.FC<Props> = ({ navigation }) => {
  const [pin, setPinValue] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [step, setStep] = useState<'create' | 'confirm'>('create');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const ref = useBlurOnFulfill({ value: step === 'create' ? pin : confirmPin, cellCount: PIN_LENGTH });
  const [props, getCellOnLayoutHandler] = useClearByFocusCell({
    value: step === 'create' ? pin : confirmPin,
    setValue: step === 'create' ? setPinValue : setConfirmPin,
  });

  const handleNext = () => {
    if (pin.length !== PIN_LENGTH) {
      setError('Please enter a 4-digit PIN');
      return;
    }
    setError('');
    setStep('confirm');
  };

  const handleSubmit = async () => {
    if (confirmPin !== pin) {
      setError('PINs do not match. Please try again.');
      setConfirmPin('');
      setStep('create');
      setPinValue('');
      return;
    }

    setIsLoading(true);
    setError('');
    
    try {
      await setPin(pin);
      // The Cloud Function sets hasPinSetup=true in RTDB.
      // The realtime listener in AppNavigator will automatically
      // detect this and navigate to BiometricSetup/Main.
      navigation.reset({ index: 0, routes: [{ name: 'BiometricSetup' }] });
    } catch (err: any) {
      setError(err.message || 'Failed to setup PIN. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <ScreenWrapper>
      <KeyboardAvoidingView 
        style={styles.container} 
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <Card style={styles.card}>
            <View style={styles.header}>
              <Text style={styles.title}>
                {step === 'create' ? 'Setup Login PIN' : 'Confirm Login PIN'}
              </Text>
              <Text style={styles.subtitle}>
                {step === 'create' 
                  ? 'Create a 4-digit PIN for quick and secure access to your account.'
                  : 'Please re-enter your 4-digit PIN to confirm.'}
              </Text>
            </View>

            <View style={styles.inputContainer}>
              <CodeField
                ref={ref}
                {...props}
                value={step === 'create' ? pin : confirmPin}
                onChangeText={step === 'create' ? setPinValue : setConfirmPin}
                cellCount={PIN_LENGTH}
                rootStyle={styles.codeFieldRoot}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                renderCell={({ index, symbol, isFocused }) => (
                  <Text
                    key={index}
                    style={[styles.cell, isFocused && styles.focusCell]}
                    onLayout={getCellOnLayoutHandler(index)}>
                    {symbol ? '•' : (isFocused ? <Cursor /> : null)}
                  </Text>
                )}
              />
            </View>

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <View style={styles.buttonContainer}>
              {step === 'create' ? (
                <Button 
                  title="Next" 
                  onPress={handleNext} 
                  disabled={pin.length !== PIN_LENGTH}
                />
              ) : (
                <>
                  <Button 
                    title="Confirm & Setup" 
                    onPress={handleSubmit} 
                    loading={isLoading}
                    disabled={confirmPin.length !== PIN_LENGTH}
                  />
                  <Button 
                    title="Back" 
                    variant="outline"
                    onPress={() => {
                      setStep('create');
                      setConfirmPin('');
                      setError('');
                    }}
                    style={{ marginTop: spacing.md }}
                    disabled={isLoading}
                  />
                </>
              )}
            </View>
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    padding: spacing.xl,
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    padding: spacing.xl,
    borderRadius: borderRadius.xl,
  },
  header: {
    alignItems: 'center',
    marginBottom: spacing['2xl'],
  },
  title: {
    ...typography.h2,
    color: colors.text,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  subtitle: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  inputContainer: {
    marginBottom: spacing.xl,
  },
  codeFieldRoot: {
    marginTop: spacing.md,
    justifyContent: 'center',
    gap: spacing.md,
  },
  cell: {
    width: 60,
    height: 60,
    lineHeight: 56,
    fontSize: 24,
    borderWidth: 2,
    borderColor: colors.border,
    textAlign: 'center',
    borderRadius: borderRadius.md,
    color: colors.text,
    backgroundColor: colors.surface,
  },
  focusCell: {
    borderColor: colors.primary,
  },
  buttonContainer: {
    marginTop: spacing.md,
  },
  errorText: {
    ...typography.bodySmall,
    color: colors.error,
    textAlign: 'center',
    marginBottom: spacing.md,
  },
});

export default SetupPinScreen;
