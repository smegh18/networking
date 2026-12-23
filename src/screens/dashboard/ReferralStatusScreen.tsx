import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Modal, ScrollView, Linking, Alert } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useTranslation } from 'react-i18next';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Header } from '../../components/layout/Header';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { useAuthStore } from '../../stores/authStore';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useMyRecords } from '../../hooks/useMemberData';
import { colors, typography, spacing, borderRadius, layout, shadows } from '../../theme';
import { REFERRAL_STATUSES } from '../../utils/constants';
import type { Ask, DashboardStackParamList, Referral, Business } from '../../types';
import { updateRecord, fetchQueryByChild } from '../../services/firebase/realtimeDb';
import { openWhatsAppShare } from '../../utils/helpers';

type Props = StackScreenProps<DashboardStackParamList, 'ReferralStatus'>;

interface ReceivedReferralGroup {
  ask: Ask | null;
  askId: string;
  isDirect?: boolean;
  referrals: Referral[];
}

const ReferralStatusScreen: React.FC<Props> = ({ navigation }) => {
  const { t } = useTranslation();
  const currentUser = useAuthStore((s) => s.user);
  const [activeTab, setActiveTab] = useState<'given' | 'received'>('given');
  const [selectedReferral, setSelectedReferral] = useState<Referral | null>(null);
  // Shown in place of the details: Alert does nothing on the web, and a second Modal breaks on iOS.
  const [dealRequired, setDealRequired] = useState(false);

  const closeReferral = () => {
    setSelectedReferral(null);
    setDealRequired(false);
  };

  const { items: allReferrals } = useMyRecords<Referral>('referrals');
  const { items: asks } = useRealtimeCollection<Ask>('asks');

  const givenReferrals = useMemo(
    () => allReferrals.filter((referral) => referral.giverId === currentUser?.uid),
    [allReferrals, currentUser?.uid],
  );

  const receivedReferrals = useMemo(
    () => allReferrals.filter((referral) => referral.receiverId === currentUser?.uid),
    [allReferrals, currentUser?.uid],
  );

  // Mark referrals as viewed when user visits the screen
  React.useEffect(() => {
    if (!currentUser?.uid) return;
    const allUserReferrals = [...givenReferrals, ...receivedReferrals];
    const unviewed = allUserReferrals.filter(
      (referral) => !referral.viewedBy?.includes(currentUser.uid)
    );
    if (unviewed.length === 0) return;

    const updates = unviewed.map((referral) => {
      const newViewedBy = [...(referral.viewedBy || []), currentUser.uid];
      return updateRecord(`referrals/${referral.id}`, { viewedBy: newViewedBy });
    });
    Promise.allSettled(updates).then(() => {});
  }, [givenReferrals, receivedReferrals, currentUser?.uid]);

  const receivedReferralGroups = useMemo<ReceivedReferralGroup[]>(() => {
    const map = new Map<string, Referral[]>();
    receivedReferrals.forEach((referral) => {
      const hasAsk = referral.askId && referral.askId.trim().length > 0;
      const key = hasAsk ? referral.askId! : 'direct';
      const current = map.get(key) ?? [];
      current.push(referral);
      map.set(key, current);
    });

    const groups: ReceivedReferralGroup[] = [];

    // Direct referrals group first (personal direct business referrals)
    const directRefs = map.get('direct');
    if (directRefs?.length) {
      groups.push({
        ask: null,
        askId: 'direct',
        isDirect: true,
        referrals: directRefs,
      });
      map.delete('direct');
    }

    // Referrals grouped by matching asks
    asks.forEach((ask) => {
      const grouped = map.get(ask.id);
      if (grouped?.length) {
        groups.push({ ask, askId: ask.id, isDirect: false, referrals: grouped });
        map.delete(ask.id);
      }
    });

    // Any referrals with askId that were closed/removed from asks collection
    map.forEach((refs, askId) => {
      if (refs.length) {
        groups.push({
          ask: null,
          askId,
          isDirect: false,
          referrals: refs,
        });
      }
    });

    return groups;
  }, [asks, receivedReferrals]);

  const formatAmount = (amount: number) => {
    if (amount >= 100000) return `Rs ${(amount / 100000).toFixed(1)}L`;
    if (amount >= 1000) return `Rs ${(amount / 1000).toFixed(0)}K`;
    return `Rs ${amount}`;
  };

  const handleCall = (phone?: string) => {
    if (!phone) return;
    const clean = phone.replace(/[^\d+]/g, '');
    Linking.openURL(`tel:${clean}`).catch(() => {
      Alert.alert(t('common.error', 'Error'), t('referrals.callFailed', 'Unable to make phone call.'));
    });
  };

  const handleWhatsApp = (referral: Referral) => {
    if (!referral.contactPhone) return;
    const inviter = [currentUser?.name || t('inviteVisitor.aMember', 'A member'), currentUser?.businessName].filter(Boolean).join(', ');
    const message = [
      `Hello ${referral.contactName || 'there'},`,
      `You have been invited by *${inviter}* to connect through Brahmin Business Connect (BBC).`,
      referral.businessDescription ? `Regarding: ${referral.businessDescription}` : '',
    ].filter(Boolean).join('\n\n');
    openWhatsAppShare(referral.contactPhone, message).catch(() => {
      Alert.alert(t('common.error', 'Error'), t('referrals.whatsappFailed', 'Unable to open WhatsApp.'));
    });
  };

  const handleCopyPhone = async (phone?: string) => {
    if (!phone) return;
    await Clipboard.setStringAsync(phone);
    Alert.alert(t('common.copied', 'Copied'), t('referrals.phoneCopied', 'Phone number copied to clipboard.'));
  };

  const handleUpdateStatus = async (referral: Referral, newStatus: Referral['status']) => {
    if (referral.status === newStatus) return;

    // Rule: Referral deal only gets completed when the same referral related business is added and accepted
    if (newStatus === 'completed') {
      let referralBusiness: Business[];
      try {
        referralBusiness = await fetchQueryByChild<Business>('business', 'referralId', referral.id);
      } catch (err) {
        console.error('Failed to read referral business:', err);
        Alert.alert(t('common.error', 'Error'), t('referrals.statusUpdateFailed', 'Failed to update status.'));
        return;
      }
      const hasAcceptedBiz = referralBusiness.some(
        (b) =>
          (b.status === 'approved' || (!b.status && b.status !== 'rejected' && b.status !== 'pending')) &&
          b.referralId === referral.id
      );
      if (!hasAcceptedBiz) {
        setDealRequired(true);
        return;
      }
    }

    try {
      await updateRecord(`referrals/${referral.id}`, { status: newStatus });
      setSelectedReferral((prev) => (prev && prev.id === referral.id ? { ...prev, status: newStatus } : prev));
    } catch (err) {
      console.error('Failed to update referral status:', err);
      Alert.alert(t('common.error', 'Error'), t('referrals.statusUpdateFailed', 'Failed to update status.'));
    }
  };

  const renderReferralCard = (item: Referral, direction: 'given' | 'received') => {
    const statusConfig = REFERRAL_STATUSES[item.status] || { label: item.status || 'Pending', color: colors.warning };
    const isDirect = !item.askId || item.askId.trim() === '';

    return (
      <TouchableOpacity
        onPress={() => setSelectedReferral(item)}
        activeOpacity={0.8}
        style={styles.referralCardTouch}
      >
        <Card style={styles.referralCard}>
          <View style={styles.referralHeader}>
            <View style={styles.referralNames}>
              <Text style={styles.personLabel}>
                {direction === 'given' ? t('referrals.to') : t('referrals.from')}
              </Text>
              <Text style={styles.personName}>
                {direction === 'given' ? item.receiverName : item.giverName}
              </Text>
            </View>

            <View style={styles.headerBadges}>
              <View style={[styles.typeBadge, isDirect ? styles.directBadge : styles.askBadge]}>
                <Ionicons
                  name={isDirect ? 'flash-outline' : 'bulb-outline'}
                  size={11}
                  color={isDirect ? '#7C3AED' : colors.primary}
                />
                <Text style={[styles.typeBadgeText, { color: isDirect ? '#7C3AED' : colors.primary }]}>
                  {isDirect ? t('referrals.directReferral', 'Direct') : t('referrals.askReferral', 'Ask')}
                </Text>
              </View>

              <View style={[styles.statusBadge, { backgroundColor: `${statusConfig.color}20` }]}>
                <View style={[styles.statusDot, { backgroundColor: statusConfig.color }]} />
                <Text style={[styles.statusText, { color: statusConfig.color }]}>
                  {statusConfig.label}
                </Text>
              </View>
            </View>
          </View>

          <Text style={styles.referralDesc} numberOfLines={2}>
            {item.businessDescription}
          </Text>

          {/* Contact Details & Quick Actions */}
          <View style={styles.contactContainer}>
            <View style={styles.contactDetails}>
              <View style={styles.contactInfoRow}>
                <Ionicons name="person-outline" size={14} color={colors.textTertiary} />
                <Text style={styles.contactName} numberOfLines={1}>{item.contactName}</Text>
              </View>
              {item.contactPhone ? (
                <View style={styles.contactInfoRow}>
                  <Ionicons name="call-outline" size={13} color={colors.textTertiary} />
                  <Text style={styles.contactPhone} numberOfLines={1}>{item.contactPhone}</Text>
                </View>
              ) : null}
            </View>

            {item.contactPhone ? (
              <View style={styles.quickActions}>
                <TouchableOpacity
                  style={[styles.quickButton, styles.quickButtonCall]}
                  onPress={(e) => {
                    e.stopPropagation();
                    handleCall(item.contactPhone);
                  }}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="call" size={14} color="#fff" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.quickButton, styles.quickButtonWhatsApp]}
                  onPress={(e) => {
                    e.stopPropagation();
                    handleWhatsApp(item);
                  }}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="logo-whatsapp" size={14} color="#fff" />
                </TouchableOpacity>
              </View>
            ) : null}
          </View>

          <View style={styles.referralFooter}>
            <View style={styles.amountContainer}>
              <Ionicons name="cash-outline" size={16} color={colors.success} />
              <Text style={styles.amountText}>{formatAmount(item.amount || 0)}</Text>
            </View>
            <View style={styles.viewDetailsRow}>
              <Text style={styles.viewDetailsText}>{t('referrals.viewDetails', 'View details')}</Text>
              <Ionicons name="chevron-forward" size={14} color={colors.primary} />
            </View>
          </View>
        </Card>
      </TouchableOpacity>
    );
  };

  const renderReceivedGroup = ({ item }: { item: ReceivedReferralGroup }) => {
    const isDirect = item.isDirect || item.askId === 'direct';
    const groupTitle = isDirect
      ? t('referrals.directReferrals', 'Direct Referrals')
      : (item.ask?.service || t('referrals.askReferrals', 'Ask Referrals'));
    const groupCategory = isDirect
      ? t('referrals.direct', 'Direct')
      : (item.ask?.category || t('referrals.general', 'General'));
    const groupDescription = isDirect
      ? t('referrals.directReferralsDesc', 'Direct business referrals received from members.')
      : (item.ask?.description || t('referrals.askDescription', 'Referrals received for your ask.'));

    return (
      <View style={styles.groupSection}>
        <Card style={styles.groupHeaderCard}>
          <View style={styles.groupHeaderRow}>
            <View style={styles.groupHeaderInfo}>
              <View style={styles.groupTitleRow}>
                <Ionicons
                  name={isDirect ? 'flash' : 'bulb-outline'}
                  size={16}
                  color={isDirect ? '#7C3AED' : colors.primary}
                  style={styles.groupHeaderIcon}
                />
                <Text style={styles.groupService}>{groupTitle}</Text>
              </View>
              <Text style={styles.groupMeta}>{groupCategory}</Text>
            </View>
            <View style={[styles.groupCountBadge, isDirect && styles.directCountBadge]}>
              <Text style={[styles.groupCountText, isDirect && styles.directCountText]}>
                {item.referrals.length}
              </Text>
            </View>
          </View>
          <Text style={styles.groupDescription} numberOfLines={2}>
            {groupDescription}
          </Text>
        </Card>

        <View style={styles.groupReferralsWrap}>
          {item.referrals.map((referral) => (
            <View key={referral.id} style={styles.groupReferralItem}>
              {renderReferralCard(referral, 'received')}
            </View>
          ))}
        </View>
      </View>
    );
  };

  return (
    <ScreenWrapper scrollable={false} padded={false}>
      <Header title={t('referrals.title')} onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined} />

      <View style={styles.actionsContainer}>
        <Button
          title={t('referrals.giveDirectReferral', 'Give Direct Referral')}
          onPress={() => {
            try {
              (navigation as any).navigate('GiveDirectReferral');
            } catch {
              (navigation as any).navigate('DashboardTab', { screen: 'GiveDirectReferral' });
            }
          }}
          icon="add-circle-outline"
          size="sm"
        />
      </View>

      <View style={styles.tabBar}>
        <TouchableOpacity style={[styles.tab, activeTab === 'given' && styles.tabActive]} onPress={() => setActiveTab('given')}>
          <Ionicons name="arrow-up-circle-outline" size={18} color={activeTab === 'given' ? colors.textInverse : colors.textSecondary} />
          <Text style={[styles.tabText, activeTab === 'given' && styles.tabTextActive]}>{t('referrals.given')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.tab, activeTab === 'received' && styles.tabActive]} onPress={() => setActiveTab('received')}>
          <Ionicons name="arrow-down-circle-outline" size={18} color={activeTab === 'received' ? colors.textInverse : colors.textSecondary} />
          <Text style={[styles.tabText, activeTab === 'received' && styles.tabTextActive]}>{t('referrals.received')}</Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'given' ? (
        <FlatList
          data={givenReferrals}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => renderReferralCard(item, 'given')}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={(
            <EmptyState icon="git-network-outline" title={t('referrals.noReferrals')} message={t('referrals.noReferralsMessage')} />
          )}
        />
      ) : (
        <FlatList
          data={receivedReferralGroups}
          keyExtractor={(item) => item.askId}
          renderItem={renderReceivedGroup}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={(
            <EmptyState icon="git-network-outline" title={t('referrals.noReferrals')} message={t('referrals.noReferralsMessage')} />
          )}
        />
      )}

      {/* Referral Details Modal */}
      {selectedReferral ? (
        <Modal
          visible={!!selectedReferral}
          animationType="fade"
          transparent
          onRequestClose={closeReferral}
        >
          <View style={styles.modalOverlay}>
            {dealRequired ? (
              <View style={[styles.modalCard, styles.dealCard]}>
                <Text style={styles.modalTitle}>{t('referrals.dealRequiredTitle', 'Add the business deal first')}</Text>
                <Text style={styles.messageText}>
                  {t('referrals.dealRequiredBody', 'A referral is completed only after its business deal is added and accepted.')}
                </Text>
                <Button
                  title={t('dashboard.addBusiness', 'Add Business')}
                  onPress={() => {
                    closeReferral();
                    navigation.navigate('AddBusiness');
                  }}
                  fullWidth
                />
                <Button title={t('common.cancel', 'Cancel')} onPress={() => setDealRequired(false)} variant="outline" fullWidth />
              </View>
            ) : (
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <View style={styles.modalTitleRow}>
                  <Text style={styles.modalTitle}>{t('referrals.details', 'Referral Details')}</Text>
                  <View style={[
                    styles.typeBadge,
                    (!selectedReferral.askId || selectedReferral.askId.trim() === '') ? styles.directBadge : styles.askBadge,
                  ]}>
                    <Ionicons
                      name={(!selectedReferral.askId || selectedReferral.askId.trim() === '') ? 'flash-outline' : 'bulb-outline'}
                      size={11}
                      color={(!selectedReferral.askId || selectedReferral.askId.trim() === '') ? '#7C3AED' : colors.primary}
                    />
                    <Text style={[
                      styles.typeBadgeText,
                      { color: (!selectedReferral.askId || selectedReferral.askId.trim() === '') ? '#7C3AED' : colors.primary },
                    ]}>
                      {(!selectedReferral.askId || selectedReferral.askId.trim() === '')
                        ? t('referrals.directReferral', 'Direct Referral')
                        : t('referrals.askReferral', 'Ask Referral')}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity onPress={() => setSelectedReferral(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Ionicons name="close-circle" size={26} color={colors.textTertiary} />
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                {/* Status Badge */}
                <View style={styles.modalStatusRow}>
                  <Text style={styles.modalSectionLabel}>{t('common.status', 'Status')}:</Text>
                  {(() => {
                    const cfg = REFERRAL_STATUSES[selectedReferral.status] || { label: selectedReferral.status || 'Pending', color: colors.warning };
                    return (
                      <View style={[styles.statusBadge, { backgroundColor: `${cfg.color}20` }]}>
                        <View style={[styles.statusDot, { backgroundColor: cfg.color }]} />
                        <Text style={[styles.statusText, { color: cfg.color }]}>{cfg.label}</Text>
                      </View>
                    );
                  })()}
                </View>

                {/* Sender / Receiver Info */}
                <View style={styles.modalDetailBox}>
                  <View style={styles.modalFieldRow}>
                    <Text style={styles.modalFieldLabel}>{t('referrals.givenBy', 'Given By')}:</Text>
                    <Text style={styles.modalFieldValue}>{selectedReferral.giverName || '-'}</Text>
                  </View>
                  <View style={styles.modalFieldRow}>
                    <Text style={styles.modalFieldLabel}>{t('referrals.givenTo', 'Given To')}:</Text>
                    <Text style={styles.modalFieldValue}>{selectedReferral.receiverName || '-'}</Text>
                  </View>
                  {selectedReferral.createdAt ? (
                    <View style={styles.modalFieldRow}>
                      <Text style={styles.modalFieldLabel}>{t('referrals.date', 'Date')}:</Text>
                      <Text style={styles.modalFieldValue}>
                        {new Date(selectedReferral.createdAt).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {/* Referred Contact Box with Action Buttons */}
                <Text style={styles.modalSectionTitle}>{t('referrals.referredContact', 'Referred Contact')}</Text>
                <View style={styles.contactModalCard}>
                  <View style={styles.contactMainInfo}>
                    <Ionicons name="person-circle-outline" size={40} color={colors.primary} />
                    <View style={styles.contactTexts}>
                      <Text style={styles.contactModalName}>{selectedReferral.contactName}</Text>
                      {selectedReferral.contactPhone ? (
                        <Text style={styles.contactModalPhone}>{selectedReferral.contactPhone}</Text>
                      ) : (
                        <Text style={styles.contactModalNoPhone}>{t('referrals.noPhoneProvided', 'No phone number provided')}</Text>
                      )}
                    </View>
                  </View>

                  {selectedReferral.contactPhone ? (
                    <View style={styles.contactModalActions}>
                      <TouchableOpacity
                        style={[styles.modalActionBtn, styles.modalCallBtn]}
                        onPress={() => handleCall(selectedReferral.contactPhone)}
                      >
                        <Ionicons name="call" size={15} color="#fff" />
                        <Text style={styles.modalActionBtnText}>{t('common.call', 'Call')}</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.modalActionBtn, styles.modalWhatsAppBtn]}
                        onPress={() => handleWhatsApp(selectedReferral)}
                      >
                        <Ionicons name="logo-whatsapp" size={15} color="#fff" />
                        <Text style={styles.modalActionBtnText}>WhatsApp</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.modalActionBtn, styles.modalCopyBtn]}
                        onPress={() => handleCopyPhone(selectedReferral.contactPhone)}
                      >
                        <Ionicons name="copy-outline" size={15} color={colors.text} />
                        <Text style={[styles.modalActionBtnText, { color: colors.text }]}>{t('common.copy', 'Copy')}</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>

                {/* Description / Message */}
                <Text style={styles.modalSectionTitle}>{t('referrals.descriptionOrMessage', 'Description / Message')}</Text>
                <View style={styles.messageBox}>
                  <Text style={styles.messageText}>
                    {selectedReferral.businessDescription || t('referrals.noDescription', 'No description provided.')}
                  </Text>
                </View>

                {/* Business Amount */}
                <View style={styles.amountBox}>
                  <Text style={styles.amountBoxLabel}>{t('referrals.businessAmount', 'Estimated / Business Value')}:</Text>
                  <Text style={styles.amountBoxValue}>{formatAmount(selectedReferral.amount || 0)}</Text>
                </View>

                {/* Status Update Options */}
                <Text style={styles.modalSectionTitle}>{t('referrals.updateStatus', 'Update Status')}</Text>
                <View style={styles.statusButtonsRow}>
                  {(['pending', 'contacted', 'completed', 'lost'] as const).map((st) => {
                    const cfg = REFERRAL_STATUSES[st];
                    const isCurrent = selectedReferral.status === st;
                    return (
                      <TouchableOpacity
                        key={st}
                        style={[
                          styles.statusChangeBtn,
                          isCurrent && { backgroundColor: cfg.color, borderColor: cfg.color },
                        ]}
                        onPress={() => handleUpdateStatus(selectedReferral, st)}
                      >
                        <Text style={[styles.statusChangeText, isCurrent && { color: '#fff', fontWeight: '700' }]}>
                          {cfg.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* View Related Ask Button if linked to an ask */}
                {selectedReferral.askId ? (
                  <TouchableOpacity
                    style={styles.viewRelatedAskBtn}
                    onPress={() => {
                      const askId = selectedReferral.askId!;
                      setSelectedReferral(null);
                      navigation.navigate('AskDetail', { askId });
                    }}
                  >
                    <Ionicons name="search-outline" size={18} color={colors.primary} />
                    <Text style={styles.viewRelatedAskBtnText}>{t('referrals.viewRelatedAsk', 'View Related Ask')}</Text>
                  </TouchableOpacity>
                ) : null}
              </ScrollView>
            </View>
            )}
          </View>
        </Modal>
      ) : null}
    </ScreenWrapper>
  );
};

export default ReferralStatusScreen;

const styles = StyleSheet.create({
  dealCard: { padding: spacing.xl, gap: spacing.md },
  actionsContainer: {
    paddingHorizontal: layout.screenPadding,
    marginBottom: spacing.md,
    alignItems: 'flex-start',
  },
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: layout.screenPadding,
    marginBottom: spacing.xl,
    backgroundColor: colors.surfaceVariant,
    borderRadius: borderRadius.md,
    padding: spacing.xs,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.sm,
  },
  tabActive: {
    backgroundColor: colors.primary,
    ...shadows.sm,
  },
  tabText: {
    ...typography.bodySmallMedium,
    color: colors.textSecondary,
  },
  tabTextActive: {
    color: colors.textInverse,
  },
  listContent: {
    paddingHorizontal: layout.screenPadding,
    paddingBottom: spacing['4xl'],
  },
  referralCard: {
    marginBottom: spacing.lg,
  },
  referralHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  referralNames: {
    flex: 1,
    marginRight: spacing.sm,
  },
  personLabel: {
    ...typography.caption,
    color: colors.textTertiary,
  },
  personName: {
    ...typography.bodySemiBold,
    color: colors.text,
    marginTop: 2,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: borderRadius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    gap: spacing.xs,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    ...typography.captionMedium,
  },
  referralDesc: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  referralFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  contactInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  contactName: {
    ...typography.caption,
    color: colors.textTertiary,
  },
  amountContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  amountText: {
    ...typography.bodySmallMedium,
    color: colors.success,
  },
  groupSection: {
    marginBottom: spacing.xl,
  },
  groupHeaderCard: {
    marginBottom: spacing.md,
  },
  groupHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  groupHeaderInfo: {
    flex: 1,
    marginRight: spacing.sm,
  },
  groupService: {
    ...typography.bodySemiBold,
    color: colors.text,
  },
  groupMeta: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: 2,
  },
  groupCountBadge: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primaryFaded,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  groupCountText: {
    ...typography.captionMedium,
    color: colors.primary,
  },
  groupDescription: {
    ...typography.bodySmall,
    color: colors.textSecondary,
  },
  groupReferralsWrap: {
    gap: spacing.md,
  },
  groupReferralItem: {
    width: '100%',
  },
  referralCardTouch: {
    width: '100%',
  },
  headerBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
  },
  directBadge: {
    backgroundColor: '#7C3AED18',
  },
  askBadge: {
    backgroundColor: `${colors.primary}15`,
  },
  typeBadgeText: {
    ...typography.captionMedium,
    fontSize: 11,
    fontWeight: '600',
  },
  contactContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceVariant,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: borderRadius.sm,
    marginBottom: spacing.md,
  },
  contactDetails: {
    flex: 1,
    gap: 2,
  },
  contactInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  contactPhone: {
    ...typography.caption,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  quickActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginLeft: spacing.sm,
  },
  quickButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickButtonCall: {
    backgroundColor: colors.primary,
  },
  quickButtonWhatsApp: {
    backgroundColor: '#25D366',
  },
  viewDetailsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  viewDetailsText: {
    ...typography.captionMedium,
    color: colors.primary,
  },
  groupTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  groupHeaderIcon: {
    marginRight: 2,
  },
  directCountBadge: {
    backgroundColor: '#7C3AED20',
  },
  directCountText: {
    color: '#7C3AED',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalCard: {
    backgroundColor: '#fff',
    borderRadius: borderRadius.xl,
    width: '100%',
    maxWidth: 480,
    maxHeight: '90%',
    padding: spacing.lg,
    ...shadows.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
    marginBottom: spacing.md,
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  modalTitle: {
    ...typography.h3,
    color: colors.text,
  },
  modalBody: {
    maxHeight: 520,
  },
  modalStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  modalSectionLabel: {
    ...typography.bodySmallMedium,
    color: colors.textSecondary,
  },
  modalSectionTitle: {
    ...typography.bodySemiBold,
    color: colors.text,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  modalDetailBox: {
    backgroundColor: colors.surfaceVariant,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  modalFieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalFieldLabel: {
    ...typography.bodySmall,
    color: colors.textTertiary,
  },
  modalFieldValue: {
    ...typography.bodySmallMedium,
    color: colors.text,
  },
  contactModalCard: {
    backgroundColor: `${colors.primary}08`,
    borderWidth: 1,
    borderColor: `${colors.primary}20`,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.xs,
  },
  contactMainInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  contactTexts: {
    flex: 1,
  },
  contactModalName: {
    ...typography.bodySemiBold,
    color: colors.text,
  },
  contactModalPhone: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    marginTop: 2,
  },
  contactModalNoPhone: {
    ...typography.caption,
    color: colors.textTertiary,
    fontStyle: 'italic',
  },
  contactModalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  modalActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.sm,
  },
  modalCallBtn: {
    backgroundColor: colors.primary,
  },
  modalWhatsAppBtn: {
    backgroundColor: '#25D366',
  },
  modalCopyBtn: {
    backgroundColor: colors.surfaceVariant,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  modalActionBtnText: {
    ...typography.captionMedium,
    color: '#fff',
    fontWeight: '600',
  },
  messageBox: {
    backgroundColor: colors.surfaceVariant,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    marginBottom: spacing.xs,
  },
  messageText: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    lineHeight: 20,
  },
  amountBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#10B98110',
    padding: spacing.md,
    borderRadius: borderRadius.md,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  amountBoxLabel: {
    ...typography.bodySmallMedium,
    color: colors.textSecondary,
  },
  amountBoxValue: {
    ...typography.bodySemiBold,
    color: colors.success,
  },
  statusButtonsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  statusChangeBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surfaceVariant,
  },
  statusChangeText: {
    ...typography.captionMedium,
    color: colors.textSecondary,
  },
  viewRelatedAskBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    backgroundColor: `${colors.primary}12`,
    borderRadius: borderRadius.md,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  viewRelatedAskBtnText: {
    ...typography.bodySmallMedium,
    color: colors.primary,
  },
});
