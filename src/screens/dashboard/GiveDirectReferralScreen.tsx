import React, { useState, useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, Platform, useWindowDimensions, ScrollView, TextInput as RNTextInput, Modal, Animated } from 'react-native';
import { useTranslation } from 'react-i18next';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { ref, get, push, set } from 'firebase/database';
import { rtdb } from '../../../firebase.config';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Header } from '../../components/layout/Header';
import { Section } from '../../components/layout/Section';
import { Button } from '../../components/ui/Button';
import { TextInput } from '../../components/ui/TextInput';
import { Avatar } from '../../components/ui/Avatar';
import { useAuthStore } from '../../stores/authStore';
import { useDropdownMaxHeight } from '../../hooks/useKeyboardHeight';
import { colors, typography, spacing, borderRadius, layout, breakpoints, shadows } from '../../theme';
import type { DashboardStackParamList, User } from '../../types';
import { normalizeText, normalizeTextLower } from '../../utils/helpers';
import { createAppNotification } from '../../utils/notifications';

type Props = StackScreenProps<DashboardStackParamList, 'GiveDirectReferral'>;
const isWeb = Platform.OS === 'web';

function SuccessModal({ visible, memberName, onDone }: { visible: boolean; memberName: string; onDone: () => void; }) {
  const { t } = useTranslation();
  const scaleAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true, tension: 80, friction: 8 }).start();
    } else {
      scaleAnim.setValue(0);
    }
  }, [visible]);

  if (!visible) return null;

  return (
    <Modal transparent animationType="fade" visible={visible}>
      <View style={modalStyles.overlay}>
        <Animated.View style={[modalStyles.card, { transform: [{ scale: scaleAnim }] }]}>
          <View style={modalStyles.iconCircle}>
            <Ionicons name="checkmark-circle" size={56} color="#10B981" />
          </View>
          <Text style={modalStyles.title}>{t('referrals.referralGivenTitle', 'Referral given!')}</Text>
          <Text style={modalStyles.message}>
            {t('referrals.referralGivenMessage', 'Your referral has been recorded for {{name}}.', { name: memberName })}
          </Text>
          <TouchableOpacity style={modalStyles.button} onPress={onDone} activeOpacity={0.8}>
            <Ionicons name="git-network-outline" size={20} color="#fff" style={{ marginRight: 8 }} />
            <Text style={modalStyles.buttonText}>{t('referrals.goToReferrals', 'Go to Referrals')}</Text>
          </TouchableOpacity>
        </Animated.View>
      </View>
    </Modal>
  );
}

const modalStyles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: spacing.xl },
  card: { backgroundColor: '#fff', borderRadius: borderRadius.xl, padding: spacing['2xl'], alignItems: 'center', width: '100%', maxWidth: 380, ...shadows.lg },
  iconCircle: { width: 88, height: 88, borderRadius: 44, backgroundColor: '#10B98115', justifyContent: 'center', alignItems: 'center', marginBottom: spacing.lg },
  title: { ...typography.h3, color: colors.text, textAlign: 'center', marginBottom: spacing.sm },
  message: { ...typography.body, color: colors.textSecondary, textAlign: 'center', marginBottom: spacing.xl, lineHeight: 22 },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: borderRadius.md, paddingVertical: spacing.md, paddingHorizontal: spacing.xl, width: '100%', minHeight: 48 },
  buttonText: { ...typography.bodyMedium, color: '#fff' },
});

const GiveDirectReferralScreen: React.FC<Props> = ({ navigation }) => {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const isWideWeb = isWeb && width > breakpoints.lg;
  const currentUser = useAuthStore((s) => s.user);

  const [members, setMembers] = useState<User[]>([]);

  // Reference contact (Outside referral - no database search)
  const [referenceName, setReferenceName] = useState('');
  const [referencePhone, setReferencePhone] = useState('');

  // Member being referred (Recipient member from app database)
  const [selectedReceiverMember, setSelectedReceiverMember] = useState<User | null>(null);
  const [receiverSearch, setReceiverSearch] = useState('');
  const [receiverDropdownOpen, setReceiverDropdownOpen] = useState(false);
  const receiverInputRef = useRef<RNTextInput>(null);

  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<{ referenceName?: string; referencePhone?: string; receiver?: string }>({});
  const dropdownMaxHeight = useDropdownMaxHeight(300);

  const [showSuccess, setShowSuccess] = useState(false);
  const [successMemberName, setSuccessMemberName] = useState('');

  useEffect(() => {
    const loadMembers = async () => {
      try {
        const snap = await get(ref(rtdb, 'users'));
        if (snap.exists()) {
          const val = snap.val();
          const list = Object.entries(val)
            .map(([key, data]) => ({ ...(data as any), uid: key } as User))
            .filter((u) => (
              u.uid !== currentUser?.uid
              && u.isActive !== false
              && u.profileComplete !== false
              && normalizeText(u.name).length > 0
            ));
          setMembers(list);
        }
      } catch (err) {
        console.error('Failed to load members:', err);
      }
    };
    loadMembers();
  }, [currentUser?.uid]);

  const filteredReceivers = useMemo(() => {
    if (!receiverSearch.trim()) return members;
    const q = normalizeTextLower(receiverSearch);
    return members.filter((m) => normalizeTextLower(m.name).includes(q) || normalizeTextLower(m.businessName).includes(q));
  }, [members, receiverSearch]);

  const handleSelectReceiver = (member: User) => {
    setSelectedReceiverMember(member);
    setReceiverSearch(normalizeText(member.name));
    setReceiverDropdownOpen(false);
    if (errors.receiver) setErrors((prev) => ({ ...prev, receiver: undefined }));
  };

  const handleClearReceiver = () => {
    setSelectedReceiverMember(null);
    setReceiverSearch('');
    setReceiverDropdownOpen(true);
    setTimeout(() => receiverInputRef.current?.focus(), 100);
  };

  const showReceiverDropdown = receiverDropdownOpen && receiverSearch.trim().length > 0 && !selectedReceiverMember;

  const validate = (): boolean => {
    const newErrors: typeof errors = {};
    if (!referenceName.trim()) {
      newErrors.referenceName = t('referrals.referenceNameRequired', 'Please enter reference name.');
    }
    if (!referencePhone.trim()) {
      newErrors.referencePhone = t('referrals.referenceMobileRequired', 'Please enter reference mobile number.');
    }
    if (!selectedReceiverMember) {
      newErrors.receiver = t('referrals.memberRequired', 'Please select a member to refer.');
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async () => {
    if (!validate()) return;
    setIsSubmitting(true);
    try {
      const finalContactName = referenceName.trim();
      const finalContactPhone = referencePhone.trim();
      const receiverName = selectedReceiverMember!.name;
      const receiverId = selectedReceiverMember!.uid;

      const referralRef = push(ref(rtdb, 'referrals'));
      await set(referralRef, {
        giverId: currentUser?.uid || '',
        giverName: currentUser?.name || '',
        receiverId,
        receiverName,
        askId: '',
        businessDescription: message.trim() || 'Direct Referral',
        contactName: finalContactName,
        contactPhone: finalContactPhone,
        status: 'pending',
        amount: 0,
        createdAt: new Date().toISOString(),
      });
      
      await createAppNotification({
        userId: currentUser?.uid || '',
        type: 'referral',
        title: t('referrals.referralGivenTitle', 'Referral given'),
        body: `${t('referrals.referralGivenMessage', 'Your referral has been recorded for')} ${receiverName}.`,
        data: { referralId: referralRef.key || '' },
      });
      if (receiverId) {
        await createAppNotification({
          userId: receiverId,
          type: 'referral',
          title: t('referrals.referralReceivedTitle', 'You received a referral'),
          body: `${currentUser?.name || 'Someone'} ${t('referrals.gaveYouReferral', 'gave you a referral')}: ${finalContactName}`,
          data: { referralId: referralRef.key || '' },
        });
      }
      setSuccessMemberName(receiverName);
      setShowSuccess(true);
    } catch (err) {
      console.error('Failed to give direct referral:', err);
      Alert.alert(t('common.error'), t('common.error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ScreenWrapper>
      <Header
        title={t('referrals.giveDirectReferral', 'Give Direct Referral')}
        onBack={() => navigation.goBack()}
      />
      <View style={[isWideWeb && styles.webFormContainer]}>
        
        {/* Reference Name - Pure text input for outside referral (No database dropdown) */}
        <Section title={t('referrals.referenceName', 'Reference Name')}>
          <TextInput
            placeholder={t('referrals.referenceNamePlaceholder', 'Enter reference name')}
            value={referenceName}
            onChangeText={(text) => {
              setReferenceName(text);
              if (errors.referenceName) setErrors((prev) => ({ ...prev, referenceName: undefined }));
            }}
            icon="person-outline"
            style={errors.referenceName ? styles.inputError : undefined}
          />
          {errors.referenceName ? <Text style={styles.errorText}>{errors.referenceName}</Text> : null}
        </Section>

        {/* Reference Mobile Number */}
        <Section title={t('referrals.referenceMobileNumber', 'Reference Mobile Number')}>
          <TextInput
            placeholder={t('referrals.referenceMobilePlaceholder', 'Enter reference mobile number')}
            value={referencePhone}
            onChangeText={(text) => {
              setReferencePhone(text);
              if (errors.referencePhone) setErrors((p) => ({ ...p, referencePhone: undefined }));
            }}
            keyboardType="phone-pad"
            icon="call-outline"
            style={errors.referencePhone ? styles.inputError : undefined}
          />
          {errors.referencePhone ? <Text style={styles.errorText}>{errors.referencePhone}</Text> : null}
        </Section>

        {/* Member Being Referred - Searchable member dropdown from app database */}
        <Section title={t('referrals.memberBeingReferred', 'Member Being Referred')}>
          <View style={[styles.searchInputContainer, receiverDropdownOpen && styles.searchInputContainerFocused, errors.receiver ? styles.inputError : null]}>
            <Ionicons name="search-outline" size={18} color={colors.textTertiary} style={styles.searchIcon} />
            <RNTextInput
              ref={receiverInputRef}
              style={styles.searchInput}
              placeholder={t('referrals.searchMemberToRefer', 'Search member to refer...')}
              placeholderTextColor={colors.textTertiary}
              value={receiverSearch}
              onChangeText={(text) => {
                setReceiverSearch(text);
                if (!selectedReceiverMember) setReceiverDropdownOpen(true);
              }}
              onFocus={() => { if (!selectedReceiverMember) setReceiverDropdownOpen(true); }}
              onBlur={() => setTimeout(() => setReceiverDropdownOpen(false), 200)}
            />
            {(selectedReceiverMember || receiverSearch.trim()) ? (
              <TouchableOpacity onPress={handleClearReceiver} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close-circle" size={20} color={colors.textTertiary} />
              </TouchableOpacity>
            ) : null}
          </View>
          {errors.receiver ? <Text style={styles.errorText}>{errors.receiver}</Text> : null}

          {selectedReceiverMember && !receiverDropdownOpen && (
            <View style={styles.selectedChip}>
              <Avatar uri={selectedReceiverMember.photoURL} name={selectedReceiverMember.name} size="xs" />
              <Text style={styles.selectedChipName}>{selectedReceiverMember.name}</Text>
              <Text style={styles.selectedChipBiz}>{selectedReceiverMember.businessName}</Text>
              <TouchableOpacity onPress={handleClearReceiver} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
          )}

          {showReceiverDropdown && (
            <ScrollView style={[styles.dropdownList, { maxHeight: dropdownMaxHeight }]} nestedScrollEnabled keyboardShouldPersistTaps="handled">
              {filteredReceivers.length === 0 ? (
                <Text style={styles.emptyText}>{t('network.noMembers', 'No members found')}</Text>
              ) : (
                filteredReceivers.map((member) => (
                  <TouchableOpacity
                    key={member.uid}
                    style={styles.dropdownItem}
                    onPress={() => handleSelectReceiver(member)}
                    activeOpacity={0.7}
                  >
                    <Avatar uri={member.photoURL} name={member.name} size="sm" />
                    <View style={styles.dropdownItemInfo}>
                      <Text style={styles.dropdownItemName}>{member.name}</Text>
                      <Text style={styles.dropdownItemBiz}>{member.businessName}</Text>
                    </View>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          )}
        </Section>

        {/* Message (Optional) */}
        <Section title={t('referrals.messageOptional', 'Message (Optional)')}>
          <TextInput
            placeholder={t('referrals.messagePlaceholder', 'Enter an optional message')}
            value={message}
            onChangeText={setMessage}
            multiline
            numberOfLines={3}
            style={{ height: 80 }}
            icon="chatbubble-ellipses-outline"
          />
        </Section>

        {/* Submit */}
        <View style={styles.submitContainer}>
          <Button
            title={t('referrals.giveReferral', 'Give Referral')}
            onPress={handleSubmit}
            loading={isSubmitting}
            fullWidth
            icon="hand-right-outline"
            style={styles.submitButton}
          />
        </View>
      </View>

      <SuccessModal
        visible={showSuccess}
        memberName={successMemberName}
        onDone={() => {
          setShowSuccess(false);
          navigation.replace('ReferralStatus');
        }}
      />
    </ScreenWrapper>
  );
};

export default GiveDirectReferralScreen;

const styles = StyleSheet.create({
  webFormContainer: { maxWidth: layout.maxContentWidth, width: '100%', alignSelf: 'center' },
  searchInputContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surfaceVariant, borderRadius: borderRadius.md, borderWidth: 1.5, borderColor: colors.border, paddingHorizontal: spacing.md, minHeight: 52 },
  searchInputContainerFocused: { borderColor: colors.primary },
  inputError: { borderColor: '#EF4444' },
  searchIcon: { marginRight: spacing.sm },
  searchInput: { flex: 1, ...typography.body, color: colors.text, minHeight: 52, paddingVertical: Platform.OS === 'ios' ? 14 : 10 },
  selectedChip: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surfaceVariant, padding: spacing.sm, borderRadius: borderRadius.md, marginTop: spacing.xs, borderWidth: 1, borderColor: colors.border },
  selectedChipName: { ...typography.bodyMedium, color: colors.text, marginLeft: spacing.sm },
  selectedChipBiz: { ...typography.caption, color: colors.textSecondary, marginLeft: spacing.xs, flex: 1 },
  dropdownList: { backgroundColor: colors.surface, borderRadius: borderRadius.md, marginTop: spacing.xs, borderWidth: 1, borderColor: colors.border, ...shadows.md },
  dropdownItem: { flexDirection: 'row', alignItems: 'center', padding: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  dropdownItemInfo: { marginLeft: spacing.md, flex: 1 },
  dropdownItemName: { ...typography.bodyMedium, color: colors.text },
  dropdownItemBiz: { ...typography.caption, color: colors.textSecondary },
  emptyText: { ...typography.bodySmall, color: colors.textTertiary, textAlign: 'center', padding: spacing.lg },
  errorText: { ...typography.caption, color: '#EF4444', marginTop: spacing.xs },
  submitContainer: { marginTop: spacing.xl, marginBottom: spacing['3xl'] },
  submitButton: { minHeight: 56 },
});
