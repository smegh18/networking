import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Linking,
  Alert,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { ProfileHeader } from './ProfileHeader';
import { SocialLinks } from './SocialLinks';
import { BusinessGallery } from './BusinessGallery';
import { TagsList } from './TagsList';
import { Section } from '../layout/Section';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { MemberPerformanceStats } from './MemberPerformanceStats';
import { MeetingSlipsModal, TimePeriod } from './MeetingSlipsModal';
import { BioSheetView } from './BioSheetView';
import { downloadBioSheetPdf } from '../../utils/bioSheetPdf';
import { colors, typography, spacing, borderRadius } from '../../theme';
import { shareToWhatsApp, openWhatsAppShare } from '../../utils/helpers';
import { buildMemberPointsSummary } from '../../utils/memberPoints';
import { useAuthStore } from '../../stores/authStore';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import type { Ask, User, Event, Meeting, Referral, VisitorInvite, Business } from '../../types';

export type ProfileTab = 'business' | 'activity' | 'bio';

type MemberActivityItem = {
  id: string;
  kind: 'attendance' | 'meeting' | 'referral_given' | 'referral_received' | 'substitute' | 'business_given' | 'business_received';
  targetId?: string;
  occurredAt: string;
  title: string;
  summary: string;
  meta?: string;
  shareText: string;
  icon: keyof typeof Ionicons.glyphMap;
  accentColor: string;
};

type MembershipTier = {
  label: 'Iron' | 'Bronze' | 'Silver' | 'Gold' | 'Platinum';
  color: string;
  cardBackground: string;
  iconBackground: string;
};

export type MemberProfileContentProps = {
  user: User;
  chapterName?: string;
  events: Event[];
  meetings: Meeting[];
  referrals: Referral[];
  asks: Ask[];
  visitorInvites: VisitorInvite[];
  businessEntries: Business[];
  defaultTab?: ProfileTab;
  /** Shown above tabs (e.g. admin status + actions) */
  headerSlot?: React.ReactNode;
  /** Replaces default edit/settings buttons on business tab */
  businessTabFooter?: React.ReactNode;
  onEditProfile?: () => void;
  onOpenSettings?: () => void;
  onManagePhotos?: () => void;
  showManagePhotosAction?: boolean;
  /** `scroll` shows business + activity sections in one page; `tabs` switches between them */
  layout?: 'tabs' | 'scroll';
  hideMemberActivity?: boolean;
};

export const MemberProfileContent: React.FC<MemberProfileContentProps> = ({
  user,
  chapterName,
  events,
  meetings,
  referrals,
  asks,
  visitorInvites,
  businessEntries,
  defaultTab = 'business',
  headerSlot,
  businessTabFooter,
  onEditProfile,
  onOpenSettings,
  onManagePhotos,
  showManagePhotosAction = false,
  layout = 'tabs',
  hideMemberActivity = false,
}) => {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const cardsStacked = width < 640;
  const isScrollLayout = layout === 'scroll';
  const authUser = useAuthStore((s) => s.user);
  const { items: allUsers } = useRealtimeCollection<User>('users', 'uid');
  const [activeTab, setActiveTab] = useState<ProfileTab>(defaultTab);
  const [selectedPeriod, setSelectedPeriod] = useState<TimePeriod>('lifetime');
  const [slipsModalVisible, setSlipsModalVisible] = useState<boolean>(false);

  const pointsSummary = useMemo(
    () =>
      buildMemberPointsSummary({
        user,
        events,
        meetings,
        referrals,
        asks,
        visitorInvites,
        business: businessEntries,
        users: allUsers,
      }),
    [asks, events, meetings, referrals, user, visitorInvites, businessEntries, allUsers],
  );

  const totalPoints = pointsSummary?.totalPoints || 0;
  const membershipTier = useMemo(() => getMembershipTier(totalPoints), [totalPoints]);

  const businessGiven = useMemo(
    () =>
      businessEntries
        .filter((b) => b.givenById === user.uid && (!b.status || b.status === 'approved'))
        .reduce((sum, b) => sum + (b.amount || 0), 0),
    [businessEntries, user.uid],
  );

  const businessReceived = useMemo(
    () =>
      businessEntries
        .filter((b) => b.givenToId === user.uid && (!b.status || b.status === 'approved'))
        .reduce((sum, b) => sum + (b.amount || 0), 0),
    [businessEntries, user.uid],
  );

  const activityItems = useMemo<MemberActivityItem[]>(() => {
    const attendanceActivities: MemberActivityItem[] = [];
    events.forEach((event) => {
      const record = event.attendanceRecords?.[user.uid];
      const detail = event.attendanceDetails?.[user.uid];

      if (record) {
        const activityMap = {
          present: {
            title: `Present at ${event.title}`,
            summary: `${(event.type || 'event').charAt(0).toUpperCase()}${(event.type || 'event').slice(1)} at ${event.location || 'the venue'}`,
            shareText: `I was marked present at ${event.title} on ${formatActivityTime(record.recordedAt)} through Brahmin Connect.`,
            icon: 'checkmark-circle-outline' as const,
            accentColor: colors.success,
          },
          late: {
            title: `Late at ${event.title}`,
            summary: `Late arrival recorded for ${event.location || 'the event venue'}`,
            shareText: `My attendance for ${event.title} was marked late on ${formatActivityTime(record.recordedAt)} through Brahmin Connect.`,
            icon: 'time-outline' as const,
            accentColor: colors.warning,
          },
          absent: {
            title: `Absent for ${event.title}`,
            summary: `Absence recorded for ${event.type || 'event'} at ${event.location || 'the venue'}`,
            shareText: `My attendance for ${event.title} was marked absent on ${formatActivityTime(record.recordedAt)} through Brahmin Connect.`,
            icon: 'close-circle-outline' as const,
            accentColor: colors.error,
          },
        } as const;

        const config = activityMap[record.status];
        attendanceActivities.push({
          id: `attendance_${event.id}_${record.status}`,
          targetId: event.id,
          kind: 'attendance',
          occurredAt: record.recordedAt,
          title: config.title,
          summary: config.summary,
          meta: formatActivityTime(record.recordedAt),
          shareText: config.shareText,
          icon: config.icon,
          accentColor: config.accentColor,
        });
        return;
      }

      if (detail?.status === 'substituted') {
        attendanceActivities.push({
          id: `attendance_${event.id}_substituted`,
          targetId: event.id,
          kind: 'substitute',
          occurredAt: detail.updatedAt,
          title: `Substitute arranged for ${event.title}`,
          summary: `${detail.substituteName || 'Substitute'} will attend in your place`,
          meta: formatActivityTime(detail.updatedAt),
          shareText: `I arranged a substitute for ${event.title} through Brahmin Connect.`,
          icon: 'swap-horizontal-outline',
          accentColor: colors.info,
        });
      } else if (!record && detail?.status === 'not_attending') {
        attendanceActivities.push({
          id: `attendance_${event.id}_declined`,
          targetId: event.id,
          kind: 'attendance',
          occurredAt: detail.updatedAt,
          title: `Absent for ${event.title}`,
          summary: `Declined invitation for ${event.type || 'event'}`,
          meta: formatActivityTime(detail.updatedAt),
          shareText: `I couldn't attend ${event.title} on ${formatActivityTime(detail.updatedAt)}.`,
          icon: 'close-circle-outline',
          accentColor: colors.error,
        });
      }
    });

    const oneToOneActivities = meetings
      .filter(
        (meeting) =>
          (meeting.type === 'one_on_one' || meeting.type === 'b2b')
          && meeting.status !== 'rejected'
          && (meeting.requesterId === user.uid || meeting.requesteeId === user.uid),
      )
      .map((meeting) => {
        const otherPerson =
          meeting.requesterId === user.uid ? meeting.requesteeName : meeting.requesterName;
        const scheduledAt = normalizeMeetingTimestamp(meeting);
        const typeLabel = 'B-2-B';
        return {
          id: `meeting_${meeting.id}`,
          targetId: meeting.id,
          kind: 'meeting' as const,
          occurredAt: scheduledAt,
          title: `${typeLabel} meeting with ${otherPerson}`,
          summary: `Status: ${formatLabel(meeting.status)} • ${meeting.scheduledTime || 'Scheduled meeting'}`,
          meta: formatActivityTime(scheduledAt),
          shareText: `I had a ${typeLabel} meeting with ${otherPerson} on ${formatActivityTime(scheduledAt)} through Brahmin Connect.`,
          icon: 'people-outline' as const,
          accentColor: colors.info,
        };
      });

    const referralActivities = referrals
      .filter((referral) => referral.giverId === user.uid || referral.receiverId === user.uid)
      .map((referral) => {
        const isGiven = referral.giverId === user.uid;
        const directionLabel = isGiven ? 'given' : 'received';
        const otherPerson = isGiven ? referral.receiverName : referral.giverName;
        const amountText = formatCurrency(referral.amount || 0);
        return {
          id: `referral_${referral.id}_${directionLabel}`,
          targetId: referral.id,
          kind: isGiven ? ('referral_given' as const) : ('referral_received' as const),
          occurredAt: referral.createdAt,
          title: `${isGiven ? 'Reference given' : 'Reference received'}${amountText ? ` • ${amountText}` : ''}`,
          summary: `${isGiven ? 'Business given to' : 'Business received from'} ${otherPerson}`,
          meta: `${formatActivityTime(referral.createdAt)}${referral.contactName ? ` • Contact: ${referral.contactName}` : ''}`,
          shareText: `I ${isGiven ? 'gave' : 'received'} a business reference ${isGiven ? 'to' : 'from'} ${otherPerson}${amountText ? ` worth ${amountText}` : ''} through Brahmin Connect.`,
          icon: isGiven ? ('arrow-up-circle-outline' as const) : ('arrow-down-circle-outline' as const),
          accentColor: isGiven ? colors.secondary : colors.accent,
        };
      });

    const businessActivities = businessEntries
      .filter(
        (b) =>
          (b.givenById === user.uid || b.givenToId === user.uid)
          && (!b.status || b.status === 'approved'),
      )
      .map((b) => {
        const isGiven = b.givenById === user.uid;
        const otherPerson = isGiven ? b.givenToName : b.givenByName;
        const amountText = formatCurrency(b.amount || 0);
        return {
          id: `business_${b.id || b.createdAt}_${isGiven ? 'given' : 'received'}`,
          targetId: b.id,
          kind: isGiven ? ('business_given' as const) : ('business_received' as const),
          occurredAt: b.date || b.createdAt,
          title: `${isGiven ? t('profile.businessGiven', 'Business Given') : t('profile.businessReceived', 'Business Received')}${amountText ? ` • ${amountText}` : ''}`,
          summary: `${isGiven ? 'Business given to' : 'Business received from'} ${otherPerson || 'member'} • ${b.name || 'Business'}`,
          meta: formatActivityTime(b.date || b.createdAt),
          shareText: `I ${isGiven ? 'gave' : 'received'} business ${isGiven ? 'to' : 'from'} ${otherPerson || 'member'}${amountText ? ` worth ${amountText}` : ''} through Brahmin Connect.`,
          icon: isGiven ? ('arrow-up-circle-outline' as const) : ('arrow-down-circle-outline' as const),
          accentColor: isGiven ? colors.success : colors.accent,
        };
      });

    return [...attendanceActivities, ...oneToOneActivities, ...referralActivities, ...businessActivities].sort(
      (a, b) => {
        const timeA = new Date(a.occurredAt).getTime();
        const timeB = new Date(b.occurredAt).getTime();
        return (isNaN(timeB) ? 0 : timeB) - (isNaN(timeA) ? 0 : timeA);
      },
    );
  }, [events, meetings, referrals, businessEntries, user.uid, t]);

  const handleActivityPress = (activity: MemberActivityItem) => {
    if (!navigation) return;
    try {
      switch (activity.kind) {
        case 'attendance':
          if (activity.targetId) {
            (navigation as any).navigate('MainTabs', {
              screen: 'DashboardTab',
              params: {
                screen: 'EventDetail',
                params: { eventId: activity.targetId },
              },
            });
          }
          break;
        case 'meeting':
          (navigation as any).navigate('MainTabs', {
            screen: 'DashboardTab',
            params: { screen: 'Interactions' },
          });
          break;
        case 'referral_given':
        case 'referral_received':
          (navigation as any).navigate('MainTabs', {
            screen: 'DashboardTab',
            params: { screen: 'ReferralStatus' },
          });
          break;
        case 'business_given':
        case 'business_received':
          (navigation as any).navigate('MainTabs', {
            screen: 'DashboardTab',
            params: { screen: 'BusinessGiven' },
          });
          break;
        default:
          break;
      }
    } catch (err) {
      console.warn('Activity press navigation error:', err);
    }
  };

  const renderActivitySections = () => {
    const pointsBreakdownSection = (
      <Section title="Points Breakdown" key="points">
        {pointsSummary && pointsSummary.breakdown.length > 0 ? (
          <Card>
            <View style={styles.pointsList}>
              {pointsSummary.breakdown.map((item) => (
                <View key={item.key} style={styles.pointsListRow}>
                  <View style={styles.pointsListText}>
                    <Text style={styles.pointsListTitle}>{item.label}</Text>
                    <Text style={styles.pointsListMeta}>
                      {item.count} x {formatSignedPoints(item.pointsPerItem)}
                    </Text>
                  </View>
                  <Text style={styles.pointsListValue}>
                    {formatSignedPoints(item.totalPoints)}
                  </Text>
                </View>
              ))}
            </View>
          </Card>
        ) : (
          <Card>
            <Text style={styles.activityEmpty}>No points awarded yet.</Text>
          </Card>
        )}
      </Section>
    );

    const businessStatsSection = (
      <Section title={t('profile.business', 'Business')} key="business-stats">
        <View style={[styles.statsCardsRow, cardsStacked && styles.statsCardsRowStacked]}>
          <Card style={styles.statsCard}>
            <View style={[styles.statsCardIcon, { backgroundColor: colors.successLight }]}>
              <Ionicons name="arrow-up-circle-outline" size={22} color={colors.success} />
            </View>
            <Text style={styles.statsCardLabel}>{t('profile.businessGiven', 'Business Given')}</Text>
            <Text style={[styles.statsCardValue, { color: colors.success }]}>
              ₹{businessGiven.toLocaleString('en-IN')}
            </Text>
          </Card>
          <Card style={styles.statsCard}>
            <View style={[styles.statsCardIcon, { backgroundColor: colors.accentFaded }]}>
              <Ionicons name="arrow-down-circle-outline" size={22} color={colors.accent} />
            </View>
            <Text style={styles.statsCardLabel}>{t('profile.businessReceived', 'Business Received')}</Text>
            <Text style={[styles.statsCardValue, { color: colors.accent }]}>
              ₹{businessReceived.toLocaleString('en-IN')}
            </Text>
          </Card>
        </View>
      </Section>
    );

    const memberActivitySection = (
      <Section title={t('profile.memberActivity', 'Member Activity')} key="activity">
        <TouchableOpacity
          style={styles.openSlipsAction}
          onPress={() => setSlipsModalVisible(true)}
          activeOpacity={0.8}
        >
          <Ionicons name="eye-outline" size={18} color="#C8102E" />
          <Text style={styles.openSlipsActionText}>View Meeting Slips Dialog</Text>
          <Ionicons name="chevron-forward" size={16} color="#C8102E" />
        </TouchableOpacity>
        {activityItems.length === 0 ? (
          <Card>
            <Text style={styles.activityEmpty}>
              {t(
                'profile.noMemberActivity',
                'No member activity yet. Your attendance, meetings, and referrals will appear here.',
              )}
            </Text>
          </Card>
        ) : (
          <View style={styles.activityList}>
            {activityItems.map((activity) => (
              <TouchableOpacity
                key={activity.id}
                activeOpacity={0.75}
                onPress={() => handleActivityPress(activity)}
              >
                <Card style={styles.activityCard}>
                  <View style={styles.activityHeader}>
                    <View
                      style={[
                        styles.activityIconWrap,
                        { backgroundColor: `${activity.accentColor}18` },
                      ]}
                    >
                      <Ionicons name={activity.icon} size={18} color={activity.accentColor} />
                    </View>
                    <View style={styles.activityTextWrap}>
                      <Text style={styles.activityTitle}>{activity.title}</Text>
                      <Text style={styles.activityMeta}>{activity.meta || '-'}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                  </View>

                  <Text style={styles.activitySummary}>{activity.summary}</Text>

                  <TouchableOpacity
                    style={styles.shareButton}
                    onPress={async (e) => {
                      e.stopPropagation();
                      await openWhatsAppShare(activity.shareText);
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="logo-whatsapp" size={16} color={colors.success} />
                    <Text style={styles.shareButtonText}>
                      {t('profile.shareOnWhatsApp', 'Share on WhatsApp')}
                    </Text>
                  </TouchableOpacity>
                </Card>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </Section>
    );

    return (
      <>
        {pointsBreakdownSection}
        {businessStatsSection}
        {memberActivitySection}
      </>
    );
  };

  const renderBusinessSections = () => (
    <>
      <Section title={t('profile.businessInfo')}>
        <Card>
          <View style={styles.infoRow}>
            <Ionicons name="briefcase-outline" size={18} color={colors.textTertiary} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Business Cluster</Text>
              <Text style={styles.infoValue}>{user.businessCategory || '-'}</Text>
            </View>
          </View>
          <View style={styles.infoRow}>
            <Ionicons name="apps-outline" size={18} color={colors.textTertiary} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Category</Text>
              {(user.services && user.services.length > 0) || user.category ? (
                <View style={styles.subCategoryChipsWrap}>
                  <View style={styles.subCategoryChip}>
                    <Text style={styles.subCategoryChipText}>
                      {user.services?.[0] || user.category}
                    </Text>
                  </View>
                </View>
              ) : (
                <Text style={styles.infoValue}>-</Text>
              )}
            </View>
          </View>
          <View style={styles.infoRow}>
            <Ionicons name="people-outline" size={18} color={colors.textTertiary} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>{t('profile.chapter', 'Chapter')}</Text>
              <Text style={styles.infoValue}>{chapterName || '-'}</Text>
            </View>
          </View>
          <View style={styles.infoRow}>
            <Ionicons name="location-outline" size={18} color={colors.textTertiary} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>{t('profile.location', 'Location')}</Text>
              <Text style={styles.infoValue}>
                {[user.location?.city, user.location?.state].filter(Boolean).join(', ') || '-'}
              </Text>
            </View>
          </View>
          <View style={styles.infoRow}>
            <Ionicons name="home-outline" size={18} color={colors.textTertiary} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>
                {t('profile.businessAddress', 'Business Address')}
              </Text>
              <Text style={styles.infoValue}>{user.businessAddress || '-'}</Text>
            </View>
          </View>
          <View style={styles.divider} />
          <Text style={styles.descriptionLabel}>{t('profile.businessDescription')}</Text>
          <Text style={styles.description}>
            {user.businessDescription || t('profile.noDescription', 'No description added yet')}
          </Text>
        </Card>
      </Section>

      {user.services && user.services.length > 0 ? (
        <Section title={t('profile.servicesOffered')}>
          <TagsList tags={user.services} />
        </Section>
      ) : null}

      {/* {user.businessTags && user.businessTags.length > 0 ? (
        <Section title={t('profile.tags')}>
          <TagsList tags={user.businessTags} />
        </Section>
      ) : null} */}

      <Section title={t('profile.socialLinks')}>
        <SocialLinks
          links={user.socialLinks}
          businessAddress={user.businessAddress}
          businessArea={user.businessArea}
          location={user.location}
        />
      </Section>

      <Section
        title={t('profile.uploads', 'Uploads')}
      >
        <View style={styles.subsectionHeader}>
          <Text style={styles.subsectionTitle}>{t('profile.businessPhotos', 'Business Photos')}</Text>
          {showManagePhotosAction && (
            <TouchableOpacity onPress={onManagePhotos} style={styles.manageAction}>
              <Text style={styles.manageActionText}>{t('profile.manage', 'Manage')}</Text>
            </TouchableOpacity>
          )}
        </View>
        <BusinessGallery photos={user.businessPhotos || []} />

        <View style={styles.divider} />

        <View style={styles.subsectionHeader}>
          <Text style={styles.subsectionTitle}>{t('profile.businessDocuments', 'Business Documents')}</Text>
          {showManagePhotosAction && (
            <TouchableOpacity onPress={onManagePhotos} style={styles.manageAction}>
              <Text style={styles.manageActionText}>{t('profile.manage', 'Manage')}</Text>
            </TouchableOpacity>
          )}
        </View>
        <BusinessGallery photos={user.gstCertificates || []} />
      </Section>
    </>
  );

  return (
    <View style={styles.root}>
      <ProfileHeader user={user} chapterName={chapterName} />

      {headerSlot ? <View style={styles.headerSlot}>{headerSlot}</View> : null}

      <View style={styles.statsSection}>
        <View style={styles.statsSectionHeader}>
          <Text style={styles.statsSectionTitle}>Membership & Activity</Text>
          <TouchableOpacity
            style={styles.eyeIconButton}
            onPress={() => setSlipsModalVisible(true)}
            activeOpacity={0.7}
            accessibilityLabel="View meeting slips"
          >
            <Ionicons name="eye-outline" size={18} color="#C8102E" />
            <Text style={styles.eyeIconButtonText}>Meeting Slips</Text>
          </TouchableOpacity>
        </View>
        <View style={[styles.statsCardsRow, cardsStacked && styles.statsCardsRowStacked]}>
          <Card
            style={StyleSheet.flatten([
              styles.statsCard,
              { backgroundColor: membershipTier.cardBackground },
            ])}
          >
            <View style={[styles.statsCardIcon, { backgroundColor: membershipTier.iconBackground }]}>
              <Ionicons name="medal-outline" size={22} color={membershipTier.color} />
            </View>
            <Text style={styles.statsCardLabel}>Membership Type</Text>
            <Text style={[styles.statsCardValue, { color: membershipTier.color }]}>
              {membershipTier.label}
            </Text>
          </Card>

          <Card style={styles.statsCard}>
            <View style={[styles.statsCardIcon, { backgroundColor: colors.primaryFaded }]}>
              <Ionicons name="star-outline" size={22} color={colors.primary} />
            </View>
            <Text style={styles.statsCardLabel}>Points</Text>
            <Text style={[styles.statsCardValue, { color: colors.primary }]}>
              {totalPoints.toLocaleString('en-IN')}
            </Text>
          </Card>
        </View>

        {/* Member Performance Stats Card (Image 1) */}
        <MemberPerformanceStats
          user={user}
          events={events}
          meetings={meetings}
          referrals={referrals}
          visitorInvites={visitorInvites}
          businessEntries={businessEntries}
          users={allUsers}
          selectedPeriod={selectedPeriod}
          onSelectPeriod={setSelectedPeriod}
          onOpenSlips={() => setSlipsModalVisible(true)}
        />
      </View>

      {!isScrollLayout ? (
        <View style={styles.tabBar}>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'business' && styles.tabActive]}
            onPress={() => setActiveTab('business')}
            activeOpacity={0.8}
          >
            <Text style={[styles.tabText, activeTab === 'business' && styles.tabTextActive]}>
              {t('profile.businessInfo', 'Business')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'activity' && styles.tabActive]}
            onPress={() => setActiveTab('activity')}
            activeOpacity={0.8}
          >
            <Text style={[styles.tabText, activeTab === 'activity' && styles.tabTextActive]}>
              {t('profile.memberActivity', 'Activity')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'bio' && styles.tabActive]}
            onPress={() => setActiveTab('bio')}
            activeOpacity={0.8}
          >
            <Text style={[styles.tabText, activeTab === 'bio' && styles.tabTextActive]}>
              {t('profile.bioSheet', 'Bio Sheet')}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {isScrollLayout ? (
        <>
          {!hideMemberActivity && renderActivitySections()}
          {renderBusinessSections()}
          <BioSheetView
            user={user}
            chapterName={chapterName}
            onEditBioSheet={onEditProfile}
            isCurrentUser={user.uid === authUser?.uid}
          />
        </>
      ) : (
        <>
          {activeTab === 'activity' && !hideMemberActivity ? renderActivitySections() : null}
          {activeTab === 'bio' ? (
            <BioSheetView
              user={user}
              chapterName={chapterName}
              onEditBioSheet={onEditProfile}
              isCurrentUser={user.uid === authUser?.uid}
            />
          ) : null}
          {activeTab === 'business' ? (
            <>
              {renderBusinessSections()}
              {businessTabFooter ?? (
                <View style={styles.actions}>
                  {onEditProfile ? (
                    <Button
                      title={t('profile.editProfile')}
                      onPress={onEditProfile}
                      icon="create-outline"
                      fullWidth
                      style={styles.editButton}
                    />
                  ) : null}
                  <Button
                    title="Download Bio Sheet (PDF)"
                    onPress={() => downloadBioSheetPdf(user, chapterName)}
                    icon="download-outline"
                    variant="outline"
                    fullWidth
                  />
                  {onOpenSettings ? (
                    <Button
                      title={t('profile.settings')}
                      onPress={onOpenSettings}
                      icon="settings-outline"
                      variant="outline"
                      fullWidth
                    />
                  ) : null}
                </View>
              )}
            </>
          ) : null}
        </>
      )}

      {isScrollLayout
        ? businessTabFooter ?? (
            <View style={styles.actions}>
              {onEditProfile ? (
                <Button
                  title={t('profile.editProfile')}
                  onPress={onEditProfile}
                  icon="create-outline"
                  fullWidth
                  style={styles.editButton}
                />
              ) : null}
              <Button
                title="Download Bio Sheet (PDF)"
                onPress={() => downloadBioSheetPdf(user, chapterName)}
                icon="download-outline"
                variant="outline"
                fullWidth
              />
              {onOpenSettings ? (
                <Button
                  title={t('profile.settings')}
                  onPress={onOpenSettings}
                  icon="settings-outline"
                  variant="outline"
                  fullWidth
                />
              ) : null}
            </View>
          )
        : null}

      <MeetingSlipsModal
        visible={slipsModalVisible}
        onClose={() => setSlipsModalVisible(false)}
        user={user}
        events={events}
        meetings={meetings}
        referrals={referrals}
        visitorInvites={visitorInvites}
        businessEntries={businessEntries}
        initialPeriod={selectedPeriod}
      />
    </View>
  );
};

function normalizeMeetingTimestamp(meeting: Meeting): string {
  if (meeting.scheduledDate) {
    const dateStr = meeting.scheduledDate.includes('T')
      ? meeting.scheduledDate.split('T')[0]
      : meeting.scheduledDate;

    if (meeting.scheduledTime) {
      const match = meeting.scheduledTime.match(/(\d+):(\d+)\s*(AM|PM)?/i);
      if (match) {
        let hours = parseInt(match[1], 10);
        const minutes = parseInt(match[2], 10);
        const ampm = match[3] ? match[3].toUpperCase() : null;
        if (ampm === 'PM' && hours < 12) hours += 12;
        if (ampm === 'AM' && hours === 12) hours = 0;
        const hh = String(hours).padStart(2, '0');
        const mm = String(minutes).padStart(2, '0');
        const dateObj = new Date(`${dateStr}T${hh}:${mm}:00`);
        if (!isNaN(dateObj.getTime())) {
          return dateObj.toISOString();
        }
      }
    }
    const dateObj = new Date(`${dateStr}T12:00:00`);
    if (!isNaN(dateObj.getTime())) {
      return dateObj.toISOString();
    }
    return meeting.scheduledDate;
  }
  if (meeting.createdAt) return meeting.createdAt;
  return new Date(0).toISOString();
}

function formatActivityTime(value: string | undefined): string {
  if (!value) return '-';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return date.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  if (value.includes('T00:00:00')) {
    return date.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }

  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatCurrency(amount: number): string {
  if (!amount) return '';
  return `Rs ${amount.toLocaleString('en-IN')}`;
}

function formatLabel(value: string): string {
  return value
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatSignedPoints(value: number): string {
  return `${value > 0 ? '+' : ''}${value}`;
}

function getMembershipTier(points: number): MembershipTier {
  if (points > 10000) {
    return {
      label: 'Platinum',
      color: '#64748B',
      cardBackground: '#F1F5F9',
      iconBackground: '#E2E8F0',
    };
  }
  if (points > 6000) {
    return {
      label: 'Gold',
      color: '#B45309',
      cardBackground: colors.secondaryFaded,
      iconBackground: colors.warningLight,
    };
  }
  if (points > 2500) {
    return {
      label: 'Silver',
      color: '#6B7280',
      cardBackground: '#F3F4F6',
      iconBackground: '#E5E7EB',
    };
  }
  if (points >= 1000) {
    return {
      label: 'Bronze',
      color: '#C2410C',
      cardBackground: '#FFF7ED',
      iconBackground: '#FFEDD5',
    };
  }
  return {
    label: 'Iron',
    color: '#1E3A5F', // dark steel blue: reads as iron, distinct from Silver's neutral grey
    cardBackground: '#E2E8F0',
    iconBackground: '#CBD5E1',
  };
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  headerSlot: {
    marginBottom: spacing.lg,
  },
  statsSection: {
    marginBottom: spacing.xl,
  },
  statsSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  statsSectionTitle: {
    ...typography.h4,
    color: colors.text,
  },
  eyeIconButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FFF0F2',
    borderWidth: 1,
    borderColor: '#FBD5DA',
  },
  eyeIconButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#C8102E',
  },
  statsCardsRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  statsCardsRowStacked: {
    flexDirection: 'column',
  },
  statsCard: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.lg,
  },
  statsCardIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  statsCardLabel: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  statsCardValue: {
    ...typography.h3,
  },
  tabBar: {
    flexDirection: 'row',
    marginBottom: spacing.xl,
    backgroundColor: colors.surfaceVariant,
    borderRadius: 14,
    padding: spacing.xs,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    borderRadius: 10,
  },
  tabActive: {
    backgroundColor: colors.primary,
  },
  tabText: {
    ...typography.bodySmallMedium,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  tabTextActive: {
    color: colors.textInverse,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  infoContent: {
    marginLeft: spacing.lg,
    flex: 1,
  },
  infoLabel: {
    ...typography.caption,
    color: colors.textTertiary,
  },
  infoValue: {
    ...typography.bodyMedium,
    color: colors.text,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderLight,
    marginBottom: spacing.md,
  },
  descriptionLabel: {
    ...typography.caption,
    color: colors.textTertiary,
    marginBottom: spacing.xs,
  },
  subsectionTitle: {
    ...typography.bodySmallMedium,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
    marginTop: spacing.md,
  },
  description: {
    ...typography.body,
    color: colors.textSecondary,
    lineHeight: 24,
  },
  actions: {
    marginBottom: spacing['4xl'],
    gap: spacing.lg,
  },
  editButton: {
    marginBottom: 0,
  },
  pointsList: {
    gap: spacing.md,
  },
  pointsListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  pointsListText: {
    flex: 1,
  },
  pointsListTitle: {
    ...typography.bodySmallMedium,
    color: colors.text,
  },
  pointsListMeta: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: 2,
  },
  pointsListValue: {
    ...typography.bodySemiBold,
    color: colors.primary,
  },
  openSlipsAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FFF0F2',
    borderWidth: 1,
    borderColor: '#FBD5DA',
    borderRadius: borderRadius.md,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: spacing.md,
  },
  openSlipsActionText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#C8102E',
  },
  activityList: {
    gap: spacing.lg,
  },
  activityCard: {
    marginBottom: spacing.lg,
  },
  activityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  activityIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  subsectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  manageAction: {
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs,
  },
  manageActionText: {
    ...typography.caption,
    color: colors.primary,
    fontWeight: '600',
  },
  activityTextWrap: {
    flex: 1,
  },
  activityTitle: {
    ...typography.bodySemiBold,
    color: colors.text,
  },
  activityMeta: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: 2,
  },
  activitySummary: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    lineHeight: 20,
    marginBottom: spacing.md,
  },
  shareButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.successLight,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  shareButtonText: {
    ...typography.captionMedium,
    color: colors.success,
  },
  activityEmpty: {
    ...typography.body,
    color: colors.textSecondary,
    lineHeight: 24,
  },
  subCategoryChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  subCategoryChip: {
    backgroundColor: colors.primaryFaded,
    borderColor: `${colors.primary}30`,
    borderWidth: 1,
    borderRadius: borderRadius.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  subCategoryChipText: {
    ...typography.captionMedium,
    color: colors.primary,
    fontSize: 12,
  },
});
