import React, { useMemo, useRef, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    FlatList,
    TouchableOpacity,
    TextInput,
    Platform,
    Alert,
    Modal,
    ScrollView,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { useAuthStore } from '../../stores/authStore';
import { useMyRecords } from '../../hooks/useMemberData';
import { updateRecord, closeAskAndReferrals, fetchQueryByChild } from '../../services/firebase/realtimeDb';
import { getUser } from '../../services/firebase/userProfile';
import { colors, typography, spacing, borderRadius, layout, shadows } from '../../theme';
import { shareToWhatsApp, openWhatsAppShare } from '../../utils/helpers';
import type { DashboardStackParamList, Business } from '../../types';

type Props = StackScreenProps<DashboardStackParamList, 'BusinessGiven'>;
type TabKey = 'given' | 'received' | 'pending';

interface WhatsAppTemplate {
    id: string;
    title: string;
    description: string;
    icon: keyof typeof Ionicons.glyphMap;
    getMessage: (item: Business, senderName: string) => string;
}

const BUSINESS_TEMPLATES: WhatsAppTemplate[] = [
    {
        id: 'tyfcb',
        title: 'Thank You Slip (TYFCB)',
        description: 'Express gratitude for closed business received',
        icon: 'heart-outline',
        getMessage: (item, senderName) =>
            `*Brahmin Business Connect - Thank You For Closed Business (TYFCB)*\n\n` +
            `Dear *${item.givenByName}*,\n\n` +
            `Thank you so much for the business of *₹${(item.amount || 0).toLocaleString('en-IN')}*!\n` +
            `• Chapter: ${item.chapterName || 'BBCN'}\n` +
            `• Category: ${item.name || 'Business Transaction'}\n` +
            (item.message ? `• Note: ${item.message}\n` : '') +
            `• Date: ${formatDate(item.date)}\n\n` +
            `Really appreciate your trust and look forward to growing our businesses together in BBCN! 🙏\n\n` +
            `Warm regards,\n*${senderName}*`,
    },
    {
        id: 'given_slip',
        title: 'Business Given Confirmation',
        description: 'Official confirmation slip for business passed',
        icon: 'receipt-outline',
        getMessage: (item, senderName) =>
            `*Brahmin Business Connect - Business Slip*\n\n` +
            `Dear *${item.givenToName}*,\n\n` +
            `I have recorded a business transaction with you on BBCN of *₹${(item.amount || 0).toLocaleString('en-IN')}*.\n` +
            `• Chapter: ${item.chapterName || 'BBCN'}\n` +
            `• Details: ${item.name || 'Business Transaction'}\n` +
            (item.message ? `• Note: ${item.message}\n` : '') +
            `• Date: ${formatDate(item.date)}\n\n` +
            `Thank you for providing top-notch quality and service!\n\n` +
            `Best regards,\n*${senderName}*`,
    },
    {
        id: 'celebration',
        title: 'Milestone Celebration Note',
        description: 'Celebrate successful deal closing with team',
        icon: 'trophy-outline',
        getMessage: (item, senderName) =>
            `🎉 *BBCN Business Success!* 🎉\n\n` +
            `Celebration of closed business worth *₹${(item.amount || 0).toLocaleString('en-IN')}* between *${item.givenByName}* and *${item.givenToName}* (${item.chapterName || 'BBCN'}).\n\n` +
            `Together We Grow! 🚀\n` +
            `- *${senderName}*`,
    },
];

function formatDate(dateStr: string): string {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatCurrency(amount: number): string {
    if (!amount) return '₹0';
    return `₹${amount.toLocaleString('en-IN')}`;
}

function formatType(type: string): string {
    if (type === 'ask_board') return 'Ask Board';
    if (type === 'one_on_one') return 'B2B';
    if (type === 'referral') return 'Referral';
    if (type === 'lead') return 'Leads';
    return type;
}

const BusinessGivenScreen: React.FC<Props> = ({ navigation }) => {
    const { t } = useTranslation();
    const currentUser = useAuthStore((s) => s.user);
    const { items: allBusiness, loading } = useMyRecords<Business>('business');

    const [searchQuery, setSearchQuery] = useState('');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [showFilters, setShowFilters] = useState(false);
    const [activeTab, setActiveTab] = useState<TabKey>('received');

    // WhatsApp share modal state (Requirement 23)
    const [whatsAppItem, setWhatsAppItem] = useState<Business | null>(null);
    const [selectedTemplateId, setSelectedTemplateId] = useState<string>('tyfcb');
    // Other party's number, loaded when the modal opens and keyed to the item it was loaded for.
    // Set once the load for that item has settled (success, null or failure); phone is '' when none.
    const [whatsAppPhone, setWhatsAppPhone] = useState<{ itemId: string; phone: string } | null>(null);
    // Always the open item's id, so a late load for an earlier item is dropped.
    const openItemIdRef = useRef<string | null>(null);
    openItemIdRef.current = whatsAppItem?.id ?? null;
    const whatsAppTargetUid = whatsAppItem ? (activeTab === 'received' ? whatsAppItem.givenById : whatsAppItem.givenToId) : '';
    const whatsAppPhoneLoading = !!whatsAppTargetUid && whatsAppPhone?.itemId !== whatsAppItem?.id;

    // Show business entries involving the current user, filtered by tab
    const userBusiness = useMemo(() => {
        if (!currentUser?.uid) return [];
        return allBusiness.filter((b) => {
            if (activeTab === 'given') {
                return (b.givenById === currentUser.uid || (b.type === 'referral' && b.referredById === currentUser.uid)) && (b.status === 'approved' || !b.status);
            }
            if (activeTab === 'received') {
                return b.givenToId === currentUser.uid && b.status !== 'rejected';
            }
            if (activeTab === 'pending') {
                // Pending approvals are shown to the giver (business received-from person) or referrer.
                return (b.givenById === currentUser.uid || (b.type === 'referral' && b.referredById === currentUser.uid)) && b.status === 'pending';
            }
            return false;
        });
    }, [allBusiness, currentUser?.uid, activeTab]);

    // Apply filters
    const filteredBusiness = useMemo(() => {
        let result = userBusiness;

        // Search by name or chapter
        if (searchQuery.trim()) {
            const q = searchQuery.trim().toLowerCase();
            result = result.filter(
                (b) =>
                    (b.name || '').toLowerCase().includes(q) ||
                    (b.chapterName || '').toLowerCase().includes(q) ||
                    (b.givenToName || '').toLowerCase().includes(q) ||
                    (b.givenByName || '').toLowerCase().includes(q) ||
                    (b.referredByName || '').toLowerCase().includes(q),
            );
        }

        // Date range filter
        if (dateFrom) {
            result = result.filter((b) => (b.date || '') >= dateFrom);
        }
        if (dateTo) {
            result = result.filter((b) => (b.date || '') <= dateTo);
        }

        // Sort by date descending
        return [...result].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    }, [userBusiness, searchQuery, dateFrom, dateTo]);

    const renderHeader = () => (
        <View style={styles.headerSection}>
            <View style={styles.titleRow}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
                    <Ionicons name="arrow-back" size={24} color={colors.text} />
                </TouchableOpacity>
                <Text style={styles.screenTitle}>Business</Text>
                <View style={styles.headerSpacer} />
            </View>

            <View style={styles.actionsRow}>
                {activeTab === 'received' ? (
                    <Button
                        title="Add Business"
                        onPress={() => navigation.navigate('AddBusiness')}
                        icon="add-circle-outline"
                        size="sm"
                    />
                ) : (
                    <View />
                )}
                <TouchableOpacity
                    style={styles.filterToggle}
                    onPress={() => setShowFilters(!showFilters)}
                >
                    <Ionicons
                        name={showFilters ? 'filter' : 'filter-outline'}
                        size={20}
                        color={showFilters ? colors.primary : colors.textSecondary}
                    />
                </TouchableOpacity>
            </View>

            {showFilters && (
                <View style={styles.filtersContainer}>
                    <View style={styles.searchRow}>
                        <Ionicons name="search-outline" size={18} color={colors.textTertiary} />
                        <TextInput
                            style={styles.searchInput}
                            placeholder="Search name, chapter..."
                            placeholderTextColor={colors.textTertiary}
                            value={searchQuery}
                            onChangeText={setSearchQuery}
                        />
                        {searchQuery ? (
                            <TouchableOpacity onPress={() => setSearchQuery('')}>
                                <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
                            </TouchableOpacity>
                        ) : null}
                    </View>
                    <View style={styles.dateFiltersRow}>
                        <View style={styles.dateField}>
                            <Text style={styles.dateLabel}>From</Text>
                            <TextInput
                                style={styles.dateInput}
                                placeholder="YYYY-MM-DD"
                                placeholderTextColor={colors.textTertiary}
                                value={dateFrom}
                                onChangeText={setDateFrom}
                            />
                        </View>
                        <View style={styles.dateField}>
                            <Text style={styles.dateLabel}>To</Text>
                            <TextInput
                                style={styles.dateInput}
                                placeholder="YYYY-MM-DD"
                                placeholderTextColor={colors.textTertiary}
                                value={dateTo}
                                onChangeText={setDateTo}
                            />
                        </View>
                        {(dateFrom || dateTo) ? (
                            <TouchableOpacity
                                style={styles.clearDates}
                                onPress={() => { setDateFrom(''); setDateTo(''); }}
                            >
                                <Ionicons name="close-circle-outline" size={18} color={colors.error} />
                            </TouchableOpacity>
                        ) : null}
                    </View>
                </View>
            )}

            {/* Tabs */}
            <View style={styles.tabContainer}>
                {(['received', 'given', 'pending'] as TabKey[]).map((tab) => {
                    const count = tab === 'pending'
                        ? allBusiness.filter((b) => (b.givenById === currentUser?.uid || (b.type === 'referral' && b.referredById === currentUser?.uid)) && b.status === 'pending').length
                        : 0;
                    return (
                        <TouchableOpacity
                            key={tab}
                            style={[styles.tabButton, activeTab === tab && styles.tabButtonActive]}
                            onPress={() => setActiveTab(tab)}
                        >
                            <Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>
                                {tab.charAt(0).toUpperCase() + tab.slice(1)}
                            </Text>
                            {count > 0 && tab === 'pending' && (
                                <View style={styles.tabBadge}>
                                    <Text style={styles.tabBadgeText}>{count}</Text>
                                </View>
                            )}
                        </TouchableOpacity>
                    );
                })}
            </View>
        </View>
    );

    const handleAction = async (item: Business, newStatus: 'approved' | 'rejected') => {
        try {
            await updateRecord(`business/${item.id}`, { status: newStatus });
            
            if (newStatus === 'approved') {
                if (item.type === 'ask_board' && item.askId) {
                    // close the ask and clean up its referrals
                    await closeAskAndReferrals(item.askId);
                }
                // When referral-related business is accepted/approved, mark referral as completed
                if (item.type === 'referral' && item.referralId) {
                    await updateRecord(`referrals/${item.referralId}`, {
                        status: 'completed',
                        amount: Number(item.amount) || 0,
                    });
                }
            } else if (newStatus === 'rejected') {
                // Only reopen the referral if no other approved business still completes it.
                if (item.type === 'referral' && item.referralId) {
                    const sameReferral = await fetchQueryByChild<Business>('business', 'referralId', item.referralId);
                    const otherApproved = sameReferral.some(
                        (b) => b.id !== item.id && b.referralId === item.referralId && b.status === 'approved',
                    );
                    if (!otherApproved) {
                        await updateRecord(`referrals/${item.referralId}`, {
                            status: 'pending',
                        });
                    }
                }
            }
        } catch (error) {
            Alert.alert('Error', 'Failed to update status');
        }
    };

    const handleOpenWhatsApp = (item: Business) => {
        // Default to TYFCB for received, given_slip for given
        setSelectedTemplateId(activeTab === 'received' ? 'tyfcb' : 'given_slip');
        setWhatsAppItem(item);
        setWhatsAppPhone(null);
        // Target contact: if activeTab is received, contact giver; if given, contact receiver
        const targetUid = activeTab === 'received' ? item.givenById : item.givenToId;
        if (!targetUid) return;
        const settle = (phone: string) => {
            if (openItemIdRef.current === item.id) setWhatsAppPhone({ itemId: item.id, phone });
        };
        getUser(targetUid)
            .then((u) => settle(u?.socialLinks?.whatsapp || u?.phone || ''))
            .catch(() => settle(''));
    };

    const handleSendWhatsAppMessage = (item: Business, templateId: string) => {
        const tmpl = BUSINESS_TEMPLATES.find((t) => t.id === templateId) || BUSINESS_TEMPLATES[0];
        const message = tmpl.getMessage(item, currentUser?.name || 'BBCN Member');

        // Not loaded (yet) or failed: empty phone, as when the member was not found.
        const targetPhone = whatsAppPhone?.itemId === item.id ? whatsAppPhone.phone : '';

        setWhatsAppItem(null);
        openWhatsAppShare(targetPhone, message);
    };

    const renderBusinessItem = ({ item }: { item: Business }) => {
        const relationship = (() => {
            if (activeTab === 'received') {
                return {
                    icon: 'arrow-down-circle-outline' as const,
                    color: colors.accent,
                    text: `Received from ${item.givenByName}`,
                };
            }
            if (activeTab === 'pending') {
                return {
                    icon: 'time-outline' as const,
                    color: colors.warning,
                    text: `Approval request from ${item.givenToName}`,
                };
            }
            return {
                icon: 'arrow-up-circle-outline' as const,
                color: colors.success,
                text: `Received by ${item.givenToName}`,
            };
        })();
        const isPending = item.status === 'pending';

        return (
            <Card style={styles.rowCard}>
                <View style={styles.rowTop}>
                    <View style={styles.rowDateWrap}>
                        <Ionicons name="calendar-outline" size={14} color={colors.textTertiary} />
                        <Text style={styles.rowDate}>{formatDate(item.date)}</Text>
                    </View>
                    <View
                        style={[
                            styles.typeBadge,
                            item.type === 'ask_board'
                                ? styles.typeBadgeAsk
                                : item.type === 'referral'
                                    ? styles.typeBadgeReferral
                                    : styles.typeBadgeOneOnOne,
                        ]}
                    >
                        <Text
                            style={[
                                styles.typeBadgeText,
                                item.type === 'ask_board'
                                    ? styles.typeBadgeTextAsk
                                    : item.type === 'referral'
                                        ? styles.typeBadgeTextReferral
                                        : styles.typeBadgeTextOneOnOne,
                            ]}
                        >
                            {formatType(item.type)}
                        </Text>
                    </View>
                </View>

                <Text style={styles.rowName}>{item.name}</Text>

                <View style={styles.rowDetails}>
                    <View style={styles.detailItem}>
                        <Ionicons name="business-outline" size={14} color={colors.textTertiary} />
                        <Text style={styles.detailText}>{item.chapterName || '-'}</Text>
                    </View>
                    <View style={styles.detailItem}>
                        <Ionicons
                            name={relationship.icon}
                            size={14}
                            color={relationship.color}
                        />
                        <Text style={styles.detailText}>
                            {relationship.text}
                        </Text>
                    </View>
                    {item.referredByName ? (
                        <View style={styles.detailItem}>
                            <Ionicons name="person-add-outline" size={14} color={colors.info} />
                            <Text style={styles.detailText}>Ref by: {item.referredByName}</Text>
                        </View>
                    ) : null}
                </View>

                {item.message ? (
                    <View style={styles.messageBox}>
                        <Ionicons name="chatbubble-ellipses-outline" size={13} color={colors.textTertiary} />
                        <Text style={styles.messageText} numberOfLines={2}>{item.message}</Text>
                    </View>
                ) : null}

                <View style={[styles.rowBottom, isPending && styles.rowBottomPending]}>
                    <View style={styles.rowBottomLeft}>
                        {isPending && (
                            <View style={styles.pendingBadge}>
                                <Ionicons name="hourglass-outline" size={14} color={colors.warning} />
                                <Text style={styles.pendingBadgeText}>Pending</Text>
                            </View>
                        )}
                        {/* Requirement 23: In business received/given, add whatsapp button with pre-templates */}
                        <TouchableOpacity
                            style={styles.whatsAppShareBtn}
                            onPress={() => handleOpenWhatsApp(item)}
                            activeOpacity={0.7}
                        >
                            <Ionicons name="logo-whatsapp" size={15} color="#FFFFFF" />
                            <Text style={styles.whatsAppBtnText}>Share Slip</Text>
                        </TouchableOpacity>
                    </View>
                    <Text style={styles.rowAmount}>{formatCurrency(item.amount)}</Text>
                </View>

                {activeTab === 'pending' && (
                    <View style={styles.actionButtonsRow}>
                        <Button
                            title="Accept"
                            onPress={() => handleAction(item, 'approved')}
                            size="sm"
                            style={styles.actionBtn}
                        />
                        <Button
                            title="Reject"
                            onPress={() => handleAction(item, 'rejected')}
                            variant="outline"
                            size="sm"
                            style={styles.actionBtn}
                        />
                    </View>
                )}
            </Card>
        );
    };

    return (
        <ScreenWrapper scrollable={false} padded={false}>
            <FlatList
                data={filteredBusiness}
                keyExtractor={(item) => item.id}
                renderItem={renderBusinessItem}
                ListHeaderComponent={renderHeader}
                contentContainerStyle={styles.listContent}
                ListEmptyComponent={
                    !loading ? (
                        <EmptyState
                            icon="briefcase-outline"
                            title="No Business Entries"
                            message={
                                activeTab === 'received'
                                    ? "Your business transactions will appear here. Tap 'Add Business' to record your first entry."
                                    : "No business entries found for this tab."
                            }
                        />
                    ) : null
                }
            />

            {/* WhatsApp Pre-Templates Modal (Requirement 23) */}
            <Modal
                visible={!!whatsAppItem}
                transparent
                animationType="fade"
                onRequestClose={() => setWhatsAppItem(null)}
            >
                <View style={styles.modalOverlay}>
                    <View style={styles.modalContent}>
                        <View style={styles.modalHeader}>
                            <View style={styles.modalHeaderLeft}>
                                <Ionicons name="logo-whatsapp" size={24} color="#25D366" />
                                <Text style={styles.modalTitle}>Share Business Slip</Text>
                            </View>
                            <TouchableOpacity
                                onPress={() => setWhatsAppItem(null)}
                                style={styles.modalCloseBtn}
                            >
                                <Ionicons name="close" size={20} color={colors.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        <Text style={styles.modalSubtitle}>
                            Select a pre-formatted template to share via WhatsApp:
                        </Text>

                        <ScrollView style={styles.templateList} showsVerticalScrollIndicator={false}>
                            {BUSINESS_TEMPLATES.map((tmpl) => {
                                const isSelected = selectedTemplateId === tmpl.id;
                                return (
                                    <TouchableOpacity
                                        key={tmpl.id}
                                        style={[styles.templateCard, isSelected && styles.templateCardSelected]}
                                        onPress={() => setSelectedTemplateId(tmpl.id)}
                                        activeOpacity={0.7}
                                    >
                                        <View style={styles.templateTopRow}>
                                            <View style={styles.templateIconWrap}>
                                                <Ionicons
                                                    name={tmpl.icon}
                                                    size={18}
                                                    color={isSelected ? colors.primary : colors.textSecondary}
                                                />
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.templateTitle, isSelected && styles.templateTitleSelected]}>
                                                    {tmpl.title}
                                                </Text>
                                                <Text style={styles.templateDesc}>{tmpl.description}</Text>
                                            </View>
                                            <Ionicons
                                                name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                                                size={20}
                                                color={isSelected ? colors.primary : colors.textTertiary}
                                            />
                                        </View>

                                        {/* Live Preview snippet */}
                                        {isSelected && whatsAppItem && (
                                            <View style={styles.previewBox}>
                                                <Text style={styles.previewText} numberOfLines={6}>
                                                    {tmpl.getMessage(whatsAppItem, currentUser?.name || 'BBCN Member')}
                                                </Text>
                                            </View>
                                        )}
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>

                        <View style={styles.modalActions}>
                            <Button
                                title="Cancel"
                                variant="outline"
                                onPress={() => setWhatsAppItem(null)}
                                style={{ flex: 1 }}
                            />
                            <Button
                                title="Send on WhatsApp"
                                icon="logo-whatsapp"
                                loading={whatsAppPhoneLoading}
                                disabled={whatsAppPhoneLoading}
                                onPress={() => {
                                    if (whatsAppItem) {
                                        handleSendWhatsAppMessage(whatsAppItem, selectedTemplateId);
                                    }
                                }}
                                style={{ flex: 2, backgroundColor: '#25D366' }}
                            />
                        </View>
                    </View>
                </View>
            </Modal>
        </ScreenWrapper>
    );
};

export default BusinessGivenScreen;

const styles = StyleSheet.create({
    headerSection: {
        paddingHorizontal: layout.screenPadding,
        paddingTop: spacing.md,
        paddingBottom: spacing.md,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: spacing.lg,
    },
    backButton: {
        marginRight: spacing.md,
        padding: spacing.xs,
    },
    screenTitle: {
        ...typography.h3,
        color: colors.text,
        flex: 1,
    },
    headerSpacer: {
        width: 36,
    },
    actionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: spacing.lg,
    },
    filterToggle: {
        width: 40,
        height: 40,
        borderRadius: 12,
        backgroundColor: colors.surfaceVariant,
        alignItems: 'center',
        justifyContent: 'center',
    },
    filtersContainer: {
        backgroundColor: colors.surface,
        borderRadius: borderRadius.md,
        borderWidth: 1,
        borderColor: colors.borderLight,
        padding: spacing.lg,
        marginBottom: spacing.lg,
        ...shadows.sm,
    },
    searchRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.surfaceVariant,
        borderRadius: borderRadius.sm,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        marginBottom: spacing.md,
        gap: spacing.sm,
    },
    searchInput: {
        flex: 1,
        ...typography.body,
        color: colors.text,
        paddingVertical: spacing.xs,
    },
    dateFiltersRow: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: spacing.md,
    },
    dateField: {
        flex: 1,
    },
    dateLabel: {
        ...typography.caption,
        color: colors.textTertiary,
        marginBottom: spacing.xs,
    },
    dateInput: {
        ...typography.bodySmall,
        color: colors.text,
        backgroundColor: colors.surfaceVariant,
        borderRadius: borderRadius.sm,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
    },
    clearDates: {
        padding: spacing.sm,
        marginBottom: spacing.xs,
    },
    listContent: {
        paddingBottom: spacing['4xl'],
    },
    rowCard: {
        position: 'relative',
        marginHorizontal: layout.screenPadding,
        marginTop: spacing.md,
    },
    rowTop: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: spacing.sm,
    },
    rowDateWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
    },
    rowDate: {
        ...typography.caption,
        color: colors.textSecondary,
    },
    typeBadge: {
        borderRadius: borderRadius.full,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
    },
    typeBadgeAsk: {
        backgroundColor: colors.accentFaded,
    },
    typeBadgeOneOnOne: {
        backgroundColor: colors.infoLight,
    },
    typeBadgeReferral: {
        backgroundColor: colors.secondaryFaded,
    },
    typeBadgeText: {
        ...typography.captionMedium,
    },
    typeBadgeTextAsk: {
        color: colors.accent,
    },
    typeBadgeTextOneOnOne: {
        color: colors.info,
    },
    typeBadgeTextReferral: {
        color: colors.secondary,
    },
    rowName: {
        ...typography.bodySemiBold,
        color: colors.text,
        marginBottom: spacing.sm,
    },
    rowDetails: {
        gap: spacing.xs,
        marginBottom: spacing.md,
    },
    detailItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
    },
    detailText: {
        ...typography.bodySmall,
        color: colors.textSecondary,
    },
    rowBottom: {
        flexDirection: 'row',
        alignItems: 'center',
        borderTopWidth: 1,
        borderTopColor: colors.borderLight,
        paddingTop: spacing.sm,
    },
    rowBottomPending: {
        justifyContent: 'space-between',
    },
    rowAmount: {
        ...typography.bodySemiBold,
        color: colors.success,
        marginLeft: 'auto',
    },
    tabContainer: {
        flexDirection: 'row',
        marginTop: spacing.sm,
        backgroundColor: colors.surfaceVariant,
        borderRadius: borderRadius.md,
        padding: 4,
    },
    tabButton: {
        flex: 1,
        paddingVertical: spacing.sm,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: borderRadius.sm,
        flexDirection: 'row',
        gap: 6,
    },
    tabButtonActive: {
        backgroundColor: colors.surface,
        ...shadows.sm,
    },
    tabText: {
        ...typography.bodySmallMedium,
        color: colors.textSecondary,
    },
    tabTextActive: {
        color: colors.primary,
        fontWeight: '600',
    },
    tabBadge: {
        backgroundColor: colors.error,
        borderRadius: 10,
        height: 20,
        minWidth: 20,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 6,
    },
    tabBadgeText: {
        ...typography.caption,
        color: colors.textInverse,
        fontWeight: 'bold',
        fontSize: 10,
    },
    actionButtonsRow: {
        flexDirection: 'row',
        gap: spacing.md,
        paddingTop: spacing.md,
        marginTop: spacing.sm,
        borderTopWidth: 1,
        borderTopColor: colors.borderLight,
    },
    actionBtn: {
        flex: 1,
    },
    pendingBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        borderRadius: borderRadius.full,
        gap: spacing.xs,
        backgroundColor: colors.warning + '15',
        marginRight: 0,
    },
    pendingBadgeText: {
        ...typography.captionMedium,
        color: colors.warning,
    },
    rowBottomLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
    },
    whatsAppShareBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: '#25D366',
        paddingHorizontal: spacing.sm + 2,
        paddingVertical: 5,
        borderRadius: borderRadius.full,
    },
    whatsAppBtnText: {
        ...typography.caption,
        color: '#FFFFFF',
        fontWeight: '700',
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: spacing.lg,
    },
    modalContent: {
        width: '100%',
        maxWidth: 520,
        backgroundColor: colors.surface,
        borderRadius: borderRadius.xl,
        padding: spacing.xl,
        maxHeight: '90%',
        ...shadows.lg,
    },
    modalHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: spacing.xs,
    },
    modalHeaderLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
    },
    modalTitle: {
        ...typography.h3,
        color: colors.text,
    },
    modalCloseBtn: {
        padding: spacing.xs,
    },
    modalSubtitle: {
        ...typography.caption,
        color: colors.textSecondary,
        marginBottom: spacing.md,
    },
    templateList: {
        maxHeight: 340,
        marginBottom: spacing.lg,
    },
    templateCard: {
        backgroundColor: colors.surfaceVariant,
        borderWidth: 1.5,
        borderColor: colors.borderLight,
        borderRadius: borderRadius.md,
        padding: spacing.md,
        marginBottom: spacing.sm,
    },
    templateCardSelected: {
        borderColor: colors.primary,
        backgroundColor: colors.primaryFaded + '20',
    },
    templateTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
    },
    templateIconWrap: {
        width: 32,
        height: 32,
        borderRadius: borderRadius.sm,
        backgroundColor: colors.surface,
        alignItems: 'center',
        justifyContent: 'center',
    },
    templateTitle: {
        ...typography.bodySmallMedium,
        fontWeight: '700',
        color: colors.text,
    },
    templateTitleSelected: {
        color: colors.primary,
    },
    templateDesc: {
        ...typography.caption,
        color: colors.textSecondary,
        marginTop: 2,
    },
    previewBox: {
        marginTop: spacing.sm,
        padding: spacing.sm,
        backgroundColor: colors.surface,
        borderRadius: borderRadius.sm,
        borderLeftWidth: 3,
        borderLeftColor: '#25D366',
    },
    previewText: {
        ...typography.caption,
        color: colors.textSecondary,
        fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
        lineHeight: 16,
    },
    modalActions: {
        flexDirection: 'row',
        gap: spacing.md,
    },
    messageBox: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: colors.surfaceVariant,
        borderRadius: borderRadius.sm,
        paddingHorizontal: spacing.sm,
        paddingVertical: 4,
        marginBottom: spacing.xs,
    },
    messageText: {
        ...typography.caption,
        color: colors.textSecondary,
        flex: 1,
        fontStyle: 'italic',
    },
});
