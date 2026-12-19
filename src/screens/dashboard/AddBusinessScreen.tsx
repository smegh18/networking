import React, { useMemo, useState } from 'react';
import {
    TouchableWithoutFeedback,
    Keyboard,
    View,
    Text,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    Alert,
    Platform,
    ScrollView,
} from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { useAuthStore } from '../../stores/authStore';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useDirectory, useMyRecords } from '../../hooks/useMemberData';
import { createCollectionItem, updateRecord } from '../../services/firebase/realtimeDb';
import DateTimePicker from '@react-native-community/datetimepicker';
import { colors, typography, spacing, borderRadius, layout, shadows } from '../../theme';
import { createAppNotification } from '../../utils/notifications';
import type { DashboardStackParamList, Business, BusinessType, Chapter, User, Ask, Referral, Meeting } from '../../types';

type Props = StackScreenProps<DashboardStackParamList, 'AddBusiness'>;

const BUSINESS_TYPES: { value: BusinessType; label: string }[] = [
    { value: 'ask_board', label: 'Ask Board' },
    { value: 'one_on_one', label: 'B2B' },
    { value: 'referral', label: 'Referral' },
    { value: 'lead', label: 'Leads' },
];

// Shown on the Ask Board: not closed, rejected or still awaiting approval.
const isPublishedAsk = (a: Ask) => a.status !== 'closed' && a.status !== 'rejected' && a.status !== 'pending';

function normalizeText(value: unknown): string {
    return String(value ?? '').trim();
}

function isSelectableMember(user: User | null | undefined, currentUserId?: string): boolean {
    if (!user?.uid || user.uid === currentUserId) return false;
    if (user.isActive === false || user.profileComplete === false) return false;
    return normalizeText(user.name).length > 0;
}

function isValidChapter(chapter: Chapter | null | undefined): boolean {
    return !!chapter?.id && normalizeText(chapter.name).length > 0;
}

const AddBusinessScreen: React.FC<Props> = ({ navigation }) => {
    const currentUser = useAuthStore((s) => s.user);
    const { items: chapters } = useRealtimeCollection<Chapter>('chapters');
    const { items: users } = useDirectory();
    const { items: asks } = useRealtimeCollection<Ask>('asks');
    const { items: referrals } = useMyRecords<Referral>('referrals');
    const { items: meetings } = useMyRecords<Meeting>('meetings');

    const [selectedAsk, setSelectedAsk] = useState<Ask | null>(null);
    const [showAskResults, setShowAskResults] = useState(false);


    const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
    const [amount, setAmount] = useState('');
    const [message, setMessage] = useState('');
    const [businessType, setBusinessType] = useState<BusinessType>('ask_board');
    const [showTypeDropdown, setShowTypeDropdown] = useState(false);

    // Chapter inline search
    const [chapterQuery, setChapterQuery] = useState('');
    const [selectedChapter, setSelectedChapter] = useState<Chapter | null>(null);
    const [showChapterResults, setShowChapterResults] = useState(false);

    const [userQuery, setUserQuery] = useState('');
    const [selectedUser, setSelectedUser] = useState<User | null>(null);
    const [showUserResults, setShowUserResults] = useState(false);

    // Referral state (when type === 'referral')
    const [selectedReferral, setSelectedReferral] = useState<Referral | null>(null);
    const [referredByQuery, setReferredByQuery] = useState('');
    const [selectedReferredBy, setSelectedReferredBy] = useState<User | null>(null);
    const [showReferredByResults, setShowReferredByResults] = useState(false);

    const [submitting, setSubmitting] = useState(false);
    const [showDatePicker, setShowDatePicker] = useState(false);


    const availableAsks = useMemo(() => {
        if (!selectedUser?.uid || businessType !== 'ask_board') return [];
        return asks.filter((a) => a.askerUid === selectedUser.uid && isPublishedAsk(a));
    }, [asks, selectedUser?.uid, businessType]);

    React.useEffect(() => {
        if (businessType === 'ask_board' && availableAsks.length === 1) {
            setSelectedAsk(availableAsks[0]);
        } else if (businessType !== 'ask_board' || !selectedUser) {
            setSelectedAsk(null);
        }
    }, [availableAsks, businessType, selectedUser]);

    const openDropdown = (name: 'type' | 'chapter' | 'user' | 'referredBy' | 'ask' | 'none') => {
        setShowTypeDropdown(name === 'type');
        setShowChapterResults(name === 'chapter');
        setShowUserResults(name === 'user');
        setShowReferredByResults(name === 'referredBy');
        setShowAskResults(name === 'ask');
    };

    const closeAllDropdowns = (e?: any) => {
        if (Platform.OS === 'web') {
            const target = e?.nativeEvent?.target || e?.target;
            if (target && typeof target.tagName === 'string') {
                const tag = target.tagName.toUpperCase();
                if (tag === 'INPUT' || tag === 'TEXTAREA') {
                    return;
                }
            }
        }
        
        openDropdown('none');
        Keyboard.dismiss();
    };

    const availableChapters = useMemo(
        () => chapters.filter((chapter) => isValidChapter(chapter)),
        [chapters],
    );

    // Ask Board: only members with a published ask. B2B: only members who had a B2B with me.
    const availableUsers = useMemo(() => {
        const me = currentUser?.uid;
        let allowed: Set<string> | null = null;
        if (businessType === 'ask_board') {
            allowed = new Set(asks.filter(isPublishedAsk).map((a) => a.askerUid));
        } else if (businessType === 'one_on_one') {
            allowed = new Set(
                meetings
                    .filter((m) => m.status === 'accepted' || m.status === 'completed')
                    .map((m) => (m.requesterId === me ? m.requesteeId : m.requesterId)),
            );
        }
        return users.filter((user) => isSelectableMember(user, me) && (!allowed || allowed.has(user.uid)));
    }, [users, currentUser?.uid, businessType, asks, meetings]);

    // Members who have referred the current user (only these are shown in the referral drop down)
    const referringMembers = useMemo(() => {
        if (!currentUser?.uid) return [];
        const myRefs = referrals.filter((r) => r.receiverId === currentUser.uid && r.giverId);
        const giverIds = Array.from(new Set(myRefs.map((r) => r.giverId)));
        return giverIds.map((giverId) => {
            const found = users.find((u) => u.uid === giverId);
            if (found) return found;
            const refObj = myRefs.find((r) => r.giverId === giverId);
            return {
                uid: giverId,
                name: refObj?.giverName || 'Unknown Member',
                businessName: '',
                role: 'member',
                isActive: true,
                profileComplete: true,
            } as User;
        });
    }, [referrals, currentUser?.uid, users]);

    const filteredReferringMembers = useMemo(() => {
        if (!referredByQuery.trim()) return referringMembers;
        const q = referredByQuery.trim().toLowerCase();
        return referringMembers.filter(
            (u) =>
                normalizeText(u.name).toLowerCase().includes(q) ||
                normalizeText(u.businessName).toLowerCase().includes(q),
        );
    }, [referringMembers, referredByQuery]);

    // Respective referrals received by current user (filtered by selected referrer if one is selected)
    const availableReferralContacts = useMemo(() => {
        if (!currentUser?.uid) return [];
        // Completed (business already approved) or lost referrals can't take another business entry.
        let list = referrals.filter(
            (r) => r.receiverId === currentUser.uid && r.status !== 'completed' && r.status !== 'lost',
        );
        if (selectedReferredBy?.uid) {
            list = list.filter((r) => r.giverId === selectedReferredBy.uid);
        }
        return list;
    }, [referrals, currentUser?.uid, selectedReferredBy?.uid]);

    const filteredReferralContacts = useMemo(() => {
        if (!userQuery.trim()) return availableReferralContacts;
        const q = userQuery.trim().toLowerCase();
        return availableReferralContacts.filter(
            (r) =>
                normalizeText(r.contactName).toLowerCase().includes(q) ||
                normalizeText(r.businessDescription).toLowerCase().includes(q) ||
                normalizeText(r.contactPhone).includes(q)
        );
    }, [availableReferralContacts, userQuery]);

    const filteredChapters = useMemo(() => {
        if (!chapterQuery.trim()) return availableChapters.slice(0, 10);
        const q = chapterQuery.trim().toLowerCase();
        return availableChapters
            .filter((c) => normalizeText(c.name).toLowerCase().includes(q))
            .slice(0, 10);
    }, [availableChapters, chapterQuery]);

    const filteredUsers = useMemo(() => {
        if (!userQuery.trim()) return availableUsers.slice(0, 10);
        const q = userQuery.trim().toLowerCase();
        return availableUsers
            .filter(
                (u) =>
                    normalizeText(u.name).toLowerCase().includes(q) ||
                    normalizeText(u.businessName).toLowerCase().includes(q),
            )
            .slice(0, 10);
    }, [availableUsers, userQuery]);

    const handleSelectReferredBy = (referrer: User) => {
        setSelectedReferredBy(referrer);
        setReferredByQuery(normalizeText(referrer.name));
        setShowReferredByResults(false);

        // Chapter name to be filled automatically
        if (referrer.chapterId) {
            const matchingChapter = availableChapters.find((chapter) => chapter.id === referrer.chapterId);
            if (matchingChapter) {
                setSelectedChapter(matchingChapter);
                setChapterQuery(normalizeText(matchingChapter.name));
            }
        }

        // If the selected referral is not from this referrer, reset it
        if (selectedReferral && selectedReferral.giverId !== referrer.uid) {
            setSelectedReferral(null);
            setSelectedUser(null);
            setUserQuery('');
        }
    };

    const handleSelectReferralContact = (refItem: Referral) => {
        setSelectedReferral(refItem);
        setUserQuery(normalizeText(refItem.contactName));
        setShowUserResults(false);

        setSelectedUser({
            uid: `direct_ref_${refItem.id}`,
            name: refItem.contactName,
            phone: refItem.contactPhone,
            businessName: refItem.businessDescription || 'Referral Contact',
            email: '',
            role: 'member',
            isActive: true,
            profileComplete: true,
            createdAt: refItem.createdAt,
        } as User);

        // If referrer is not selected yet, auto-select the member who referred this
        if (!selectedReferredBy && refItem.giverId) {
            const giverMember = users.find((u) => u.uid === refItem.giverId) || ({
                uid: refItem.giverId,
                name: refItem.giverName || 'Member',
                businessName: '',
                role: 'member',
                isActive: true,
                profileComplete: true,
            } as User);
            setSelectedReferredBy(giverMember);
            setReferredByQuery(normalizeText(giverMember.name));

            // Chapter name to be filled automatically
            if (giverMember.chapterId) {
                const matchingChapter = availableChapters.find((chapter) => chapter.id === giverMember.chapterId);
                if (matchingChapter) {
                    setSelectedChapter(matchingChapter);
                    setChapterQuery(normalizeText(matchingChapter.name));
                }
            }
        }

        if (refItem.amount && !amount) {
            setAmount(String(refItem.amount));
        }
    };

    const showAlert = (title: string, message: string) => {
        if (Platform.OS === 'web') {
            window.alert(`${title}: ${message}`);
        } else {
            Alert.alert(title, message);
        }
    };

    const handleSubmit = async () => {
        if (!isValidChapter(selectedChapter)) {
            showAlert('Validation', 'Please select a chapter');
            return;
        }
        if (businessType === 'referral') {
            if (!selectedReferredBy && !referredByQuery.trim()) {
                showAlert('Validation', 'Please select who referred this business');
                return;
            }
            if (!selectedReferral && !userQuery.trim()) {
                showAlert('Validation', 'Please select the referral this business was received from');
                return;
            }
        } else if (businessType === 'lead') {
            if (!userQuery.trim()) {
                showAlert('Validation', 'Please enter who you received this business from');
                return;
            }
        } else if (!isSelectableMember(selectedUser, currentUser?.uid)) {
            showAlert('Validation', 'Please select a member from the list. For anyone else, use Leads.');
            return;
        }
        const amountNum = parseFloat(amount);
        if (!amount || Number.isNaN(amountNum) || amountNum <= 0) {
            showAlert('Validation', 'Please enter a valid amount');
            return;
        }
        if (!currentUser?.uid || !normalizeText(currentUser.name)) {
            showAlert('Validation', 'Your profile is incomplete. Please refresh your account and try again.');
            return;
        }

        setSubmitting(true);
        try {
            const chapter = selectedChapter as Chapter;
            const selectedMember = selectedUser as User | null;
            const referrer = selectedReferredBy as User | null;

            const chapterId = normalizeText(chapter?.id || '');
            const chapterName = normalizeText(chapter?.name || '');
            const rawGivenById = businessType === 'lead' ? '' : normalizeText(selectedMember?.uid || '');
            const givenById = rawGivenById.startsWith('direct_ref_') ? '' : rawGivenById;
            const givenByName = businessType === 'lead'
                ? userQuery.trim()
                : normalizeText(selectedReferral?.contactName || selectedMember?.name || userQuery.trim());
            const givenToId = normalizeText(currentUser.uid);
            const givenToName = normalizeText(currentUser.name);
            const rawReferredById = normalizeText(referrer?.uid || selectedReferral?.giverId || '');
            const referredById = rawReferredById.startsWith('direct_ref_') ? '' : rawReferredById;
            const referredByName = normalizeText(referrer?.name || selectedReferral?.giverName || referredByQuery.trim());

            let computedName = '';
            if (businessType === 'ask_board') {
                if (!selectedAsk) {
                    showAlert('Validation', 'Please select an ask board detail');
                    setSubmitting(false);
                    return;
                }
                computedName = `${selectedAsk.service} - ${selectedAsk.category}`;
            } else if (businessType === 'referral') {
                computedName = selectedReferral?.contactName
                    ? `${selectedReferral.contactName} - ${selectedReferral.businessDescription || 'Referral'}`
                    : userQuery.trim() || 'Referral Business';
            } else if (businessType === 'lead') {
                computedName = userQuery.trim();
            } else {
                computedName = selectedUser?.businessName || userQuery.trim() || 'Business';
            }

            const businessEntry: Omit<Business, 'id'> = {
                date,
                name: computedName,
                chapterId,
                chapterName,
                type: businessType,
                status: (businessType === 'referral' ? !!referredById : !!givenById) ? 'pending' : 'approved',
                // Business is recorded by the receiver; approval is requested from the giver.
                givenById,
                givenByName,
                givenToId,
                givenToName,
                ...(businessType === 'referral' && referredByName
                    ? { referredById, referredByName }
                    : {}),
                ...(businessType === 'referral' && selectedReferral?.id
                    ? { referralId: selectedReferral.id }
                    : {}),
                ...(businessType === 'ask_board' && selectedAsk?.id
                    ? { askId: selectedAsk.id }
                    : {}),
                ...(message.trim() ? { message: message.trim() } : {}),
                amount: amountNum,
                createdAt: new Date().toISOString(),
            };
            await createCollectionItem('business', businessEntry as unknown as Record<string, unknown>);

            // If referral was selected, update amount (referral only completed once business is accepted)
            if (businessType === 'referral' && selectedReferral?.id) {
                try {
                    const isApprovedNow = businessEntry.status === 'approved';
                    await updateRecord(`referrals/${selectedReferral.id}`, {
                        amount: amountNum,
                        ...(isApprovedNow ? { status: 'completed' } : {}),
                    });
                } catch (e) {
                    console.warn('Failed to update referral record:', e);
                }
            }

            if (businessType === 'referral' && referredById) {
                await createAppNotification({
                    userId: referredById,
                    type: 'system',
                    title: 'Business received via your referral',
                    body: `${currentUser.name} recorded business from your referral (${computedName}).`,
                    data: { businessName: computedName },
                });
            } else if (businessType !== 'lead' && selectedMember?.uid && !selectedMember.uid.startsWith('direct_ref_')) {
                await createAppNotification({
                    userId: selectedMember.uid,
                    type: 'system',
                    title: 'New business entry',
                    body: `${currentUser.name} recorded a business entry for ${computedName}.`,
                    data: { businessName: computedName },
                });
            }
            await createAppNotification({
                userId: currentUser.uid,
                type: 'system',
                title: businessType === 'referral' ? 'Referral recorded' : 'Business recorded',
                body: businessType === 'referral'
                    ? `You recorded a referral for ${computedName}.`
                    : `You recorded a business entry for ${computedName}.`,
                data: { businessName: computedName },
            });
            navigation.navigate('BusinessGiven');
        } catch (error) {
            showAlert('Error', 'Failed to add business entry. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <ScreenWrapper uniformLayout>
            <TouchableWithoutFeedback onPress={closeAllDropdowns} accessible={false}>
                <View style={{ flex: 1 }}>
            <View style={styles.titleRow}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
                    <Ionicons name="arrow-back" size={24} color={colors.text} />
                </TouchableOpacity>
                <Text style={styles.screenTitle}>Add Business</Text>
            </View>

            <Card style={styles.formCard}>
                {/* Date */}
                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>Date</Text>
                    {Platform.OS === 'web' ? (
                        <View style={[styles.inputRow, { padding: 0 }]}>
                            <input
                                type="date"
                                value={date}
                                onChange={(e) => setDate(e.target.value)}
                                style={{
                                    flex: 1,
                                    border: 'none',
                                    outline: 'none',
                                    backgroundColor: 'transparent',
                                    fontSize: 16,
                                    color: date ? '#1A1A2E' : '#9CA3AF',
                                    fontFamily: 'inherit',
                                    padding: '12px 16px',
                                    cursor: 'pointer',
                                }}
                            />
                        </View>
                    ) : (
                        <>
                            <TouchableOpacity
                                style={styles.inputRow}
                                onPress={() => setShowDatePicker(true)}
                                activeOpacity={0.85}
                            >
                                <Text style={[styles.inputText, !date && styles.placeholderText]}>
                                    {date || 'YYYY-MM-DD'}
                                </Text>
                                <Ionicons name="calendar-outline" size={18} color={colors.textTertiary} />
                            </TouchableOpacity>
                            {showDatePicker ? (
                                <DateTimePicker
                                    value={date ? new Date(`${date}T00:00:00`) : new Date()}
                                    mode="date"
                                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                                    onChange={(_, selectedDateValue) => {
                                        setShowDatePicker(false);
                                        if (selectedDateValue) {
                                            const nextDate = selectedDateValue.toISOString().split('T')[0];
                                            setDate(nextDate);
                                        }
                                    }}
                                />
                            ) : null}
                        </>
                    )}
                </View>



                {/* Type dropdown */}
                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>Type</Text>
                    <TouchableOpacity
                        style={styles.dropdownTrigger}
                        onPress={() => {
                            if (showTypeDropdown) openDropdown('none');
                            else openDropdown('type');
                        }}
                    >
                        <Text style={styles.dropdownTriggerText}>
                            {BUSINESS_TYPES.find((bt) => bt.value === businessType)?.label || 'Select type'}
                        </Text>
                        <Ionicons
                            name={showTypeDropdown ? 'chevron-up' : 'chevron-down'}
                            size={18}
                            color={colors.textSecondary}
                        />
                    </TouchableOpacity>
                    {showTypeDropdown && (
                        <ScrollView style={styles.dropdownList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                            {BUSINESS_TYPES.map((bt) => (
                                <TouchableOpacity
                                    key={bt.value}
                                    style={[
                                        styles.dropdownItem,
                                        businessType === bt.value && styles.dropdownItemActive,
                                    ]}
                                    onPress={() => {
                                        // Clear member/referral picks on type change: a stale pick
                                        // sent the entry to the wrong approver or auto-approved it.
                                        if (bt.value !== businessType) {
                                            setSelectedUser(null);
                                            setUserQuery('');
                                            setSelectedReferral(null);
                                            setSelectedReferredBy(null);
                                            setReferredByQuery('');
                                            setShowReferredByResults(false);
                                        }
                                        setBusinessType(bt.value);
                                        setShowTypeDropdown(false);
                                    }}
                                >
                                    <Ionicons
                                        name={bt.value === 'ask_board' ? 'megaphone-outline' : bt.value === 'referral' ? 'git-network-outline' : bt.value === 'lead' ? 'trending-up-outline' : 'people-outline'}
                                        size={16}
                                        color={businessType === bt.value ? colors.primary : colors.textSecondary}
                                    />
                                    <Text
                                        style={[
                                            styles.dropdownItemTitle,
                                            businessType === bt.value && styles.dropdownItemTitleActive,
                                        ]}
                                    >
                                        {bt.label}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    )}
                </View>

                {businessType === 'referral' ? (
                    <View style={styles.fieldGroup}>
                        <Text style={styles.label}>Referred By</Text>
                        {selectedReferredBy ? (
                            <View style={styles.selectedPill}>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.selectedPillText}>{normalizeText(selectedReferredBy.name)}</Text>
                                    {selectedReferredBy.businessName ? (
                                        <Text style={styles.selectedPillSub}>{normalizeText(selectedReferredBy.businessName)}</Text>
                                    ) : null}
                                </View>
                                <TouchableOpacity onPress={() => {
                                    setSelectedReferredBy(null);
                                    setReferredByQuery('');
                                    if (selectedReferral) {
                                        setSelectedReferral(null);
                                        setSelectedUser(null);
                                        setUserQuery('');
                                    }
                                }}>
                                    <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
                                </TouchableOpacity>
                            </View>
                        ) : (
                            <>
                                <View style={styles.searchInputRow}>
                                    <Ionicons name="person-add-outline" size={16} color={colors.textTertiary} />
                                    <TextInput
                                        style={styles.searchInputField}
                                        value={referredByQuery}
                                        onChangeText={(text) => {
                                            setReferredByQuery(text);
                                            openDropdown('referredBy');
                                        }}
                                        onFocus={() => openDropdown('referredBy')}
                                        placeholder="Search member who referred you..."
                                        placeholderTextColor={colors.textTertiary}
                                    />
                                </View>
                                {showReferredByResults && (
                                    <ScrollView style={styles.dropdownList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                                        {filteredReferringMembers.length === 0 ? (
                                            <View style={{ padding: spacing.md }}>
                                                <Text style={styles.emptyDropdownText}>
                                                    {referringMembers.length === 0
                                                        ? 'No members have referred you yet.'
                                                        : 'No matching referring member found.'}
                                                </Text>
                                            </View>
                                        ) : (
                                            filteredReferringMembers.map((u) => (
                                                <TouchableOpacity
                                                    key={u.uid}
                                                    style={styles.dropdownItem}
                                                    onPress={() => handleSelectReferredBy(u)}
                                                >
                                                    <Ionicons name="person-circle-outline" size={20} color={colors.primary} />
                                                    <View style={styles.dropdownItemText}>
                                                        <Text style={styles.dropdownItemTitle}>{normalizeText(u.name)}</Text>
                                                        <Text style={styles.dropdownItemSub}>{normalizeText(u.businessName)}</Text>
                                                    </View>
                                                </TouchableOpacity>
                                            ))
                                        )}
                                    </ScrollView>
                                )}
                            </>
                        )}
                    </View>
                ) : null}

                {/* Business Received From - in referral mode, only respective referrals should come */}
                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                        {businessType === 'referral' ? 'Business Received From (Referral)' : 'Business Received From'}
                    </Text>
                    {businessType === 'referral' ? (
                        selectedReferral ? (
                            <View style={styles.selectedPill}>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.selectedPillText}>{normalizeText(selectedReferral.contactName)}</Text>
                                    <Text style={styles.selectedPillSub}>
                                        {[selectedReferral.contactPhone, selectedReferral.businessDescription].filter(Boolean).join(' • ') || 'Referral Contact'}
                                    </Text>
                                </View>
                                <TouchableOpacity onPress={() => { setSelectedReferral(null); setSelectedUser(null); setUserQuery(''); }}>
                                    <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
                                </TouchableOpacity>
                            </View>
                        ) : (
                            <>
                                <View style={styles.searchInputRow}>
                                    <Ionicons name="git-network-outline" size={16} color={colors.textTertiary} />
                                    <TextInput
                                        style={styles.searchInputField}
                                        value={userQuery}
                                        onChangeText={(text) => {
                                            setUserQuery(text);
                                            openDropdown('user');
                                        }}
                                        onFocus={() => openDropdown('user')}
                                        placeholder={selectedReferredBy ? `Select referral from ${selectedReferredBy.name}...` : 'Select or search received referral...'}
                                        placeholderTextColor={colors.textTertiary}
                                    />
                                </View>
                                {showUserResults && (
                                    <ScrollView style={styles.dropdownList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                                        {filteredReferralContacts.length === 0 ? (
                                            <View style={{ padding: spacing.md }}>
                                                <Text style={styles.emptyDropdownText}>
                                                    {selectedReferredBy
                                                        ? `No referrals received from ${selectedReferredBy.name}.`
                                                        : 'No referrals received yet.'}
                                                </Text>
                                            </View>
                                        ) : (
                                            filteredReferralContacts.map((r) => (
                                                <TouchableOpacity
                                                    key={r.id}
                                                    style={styles.dropdownItem}
                                                    onPress={() => handleSelectReferralContact(r)}
                                                >
                                                    <Ionicons name="person-outline" size={20} color={colors.primary} />
                                                    <View style={styles.dropdownItemText}>
                                                        <Text style={styles.dropdownItemTitle}>{normalizeText(r.contactName)}</Text>
                                                        <Text style={styles.dropdownItemSub}>
                                                            {[r.contactPhone, r.businessDescription, !selectedReferredBy && r.giverName ? `Ref by: ${r.giverName}` : '']
                                                                .filter(Boolean)
                                                                .join(' • ')}
                                                        </Text>
                                                    </View>
                                                </TouchableOpacity>
                                            ))
                                        )}
                                    </ScrollView>
                                )}
                            </>
                        )
                    ) : businessType === 'lead' ? (
                        <View style={styles.searchInputRow}>
                            <Ionicons name="person-outline" size={16} color={colors.textTertiary} />
                            <TextInput
                                style={styles.searchInputField}
                                value={userQuery}
                                onChangeText={setUserQuery}
                                placeholder="Name of person or company (anyone)"
                                placeholderTextColor={colors.textTertiary}
                            />
                        </View>
                    ) : (
                        selectedUser ? (
                            <View style={styles.selectedPill}>
                                <Text style={styles.selectedPillText}>{normalizeText((selectedUser as any).name)}</Text>
                                <Text style={styles.selectedPillSub}>{normalizeText(selectedUser.businessName)}</Text>
                                <TouchableOpacity onPress={() => { setSelectedUser(null); setUserQuery(''); }}>
                                    <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
                                </TouchableOpacity>
                            </View>
                        ) : (
                            <>
                                <View style={styles.searchInputRow}>
                                    <Ionicons name="person-outline" size={16} color={colors.textTertiary} />
                                    <TextInput
                                        style={styles.searchInputField}
                                        value={userQuery}
                                        onChangeText={(text) => {
                                            setUserQuery(text);
                                            openDropdown('user');
                                            if (selectedUser && text !== normalizeText((selectedUser as any).name)) {
                                                setSelectedUser(null);
                                            }
                                        }}
                                        onFocus={() => openDropdown('user')}
                                        placeholder="Search for a member..."
                                        placeholderTextColor={colors.textTertiary}
                                    />
                                </View>
                                {showUserResults && filteredUsers.length === 0 && (
                                    <View style={[styles.dropdownList, { padding: spacing.md }]}>
                                        <Text style={styles.emptyDropdownText}>
                                            {availableUsers.length === 0
                                                ? businessType === 'ask_board'
                                                    ? 'No members have a published ask right now.'
                                                    : 'You have no B2B meetings with members yet.'
                                                : 'No matching member found.'}
                                        </Text>
                                    </View>
                                )}
                                {showUserResults && filteredUsers.length > 0 && (
                                    <ScrollView style={styles.dropdownList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                                        {filteredUsers.map((u) => (
                                            <TouchableOpacity
                                                key={u.uid}
                                                style={styles.dropdownItem}
                                                onPress={() => {
                                                    setSelectedUser(u);
                                                    setUserQuery(normalizeText(u.name));
                                                    setShowUserResults(false);
                                                    if (u.chapterId) {
                                                        const matchingChapter = availableChapters.find((chapter) => chapter.id === u.chapterId);
                                                        if (matchingChapter) {
                                                            setSelectedChapter(matchingChapter);
                                                            setChapterQuery(normalizeText(matchingChapter.name));
                                                        }
                                                    }
                                                }}
                                            >
                                                <Ionicons name="person-circle-outline" size={20} color={colors.primary} />
                                                <View style={styles.dropdownItemText}>
                                                    <Text style={styles.dropdownItemTitle}>{normalizeText(u.name)}</Text>
                                                    <Text style={styles.dropdownItemSub}>{normalizeText(u.businessName)}</Text>
                                                </View>
                                            </TouchableOpacity>
                                        ))}
                                    </ScrollView>
                                )}
                            </>
                        )
                    )}
                </View>

                {businessType === 'ask_board' && selectedUser && (
                    <View style={styles.fieldGroup}>
                        <Text style={styles.label}>Ask Board Details</Text>
                        {selectedAsk && availableAsks.length > 1 ? (
                            <View style={styles.selectedPill}>
                                <Text style={styles.selectedPillText}>{selectedAsk.service}</Text>
                                <Text style={styles.selectedPillSub}>{selectedAsk.category}</Text>
                                <TouchableOpacity onPress={() => setSelectedAsk(null)}>
                                    <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
                                </TouchableOpacity>
                            </View>
                        ) : selectedAsk && availableAsks.length === 1 ? (
                            <View style={styles.selectedPill}>
                                <Text style={styles.selectedPillText}>{selectedAsk.service}</Text>
                                <Text style={styles.selectedPillSub}>{selectedAsk.category}</Text>
                            </View>
                        ) : (
                            <>
                                <TouchableOpacity
                                    style={styles.dropdownTrigger}
                                    onPress={() => {
                                        if (showAskResults) openDropdown('none');
                                        else openDropdown('ask');
                                    }}
                                >
                                    <Text style={styles.dropdownTriggerText}>
                                        Select an Ask...
                                    </Text>
                                    <Ionicons
                                        name={showAskResults ? 'chevron-up' : 'chevron-down'}
                                        size={18}
                                        color={colors.textSecondary}
                                    />
                                </TouchableOpacity>
                                {showAskResults && availableAsks.length > 0 && (
                                    <ScrollView style={styles.dropdownList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                                        {availableAsks.map((ask) => (
                                            <TouchableOpacity
                                                key={ask.id}
                                                style={styles.dropdownItem}
                                                onPress={() => {
                                                    setSelectedAsk(ask);
                                                    setShowAskResults(false);
                                                }}
                                            >
                                                <Ionicons name="megaphone-outline" size={20} color={colors.primary} />
                                                <View style={styles.dropdownItemText}>
                                                    <Text style={styles.dropdownItemTitle}>{ask.service}</Text>
                                                    <Text style={styles.dropdownItemSub}>{ask.category}</Text>
                                                </View>
                                            </TouchableOpacity>
                                        ))}
                                    </ScrollView>
                                )}
                                {showAskResults && availableAsks.length === 0 && (
                                    <View style={{ padding: 16 }}>
                                        <Text style={{ color: colors.textSecondary }}>No asks found for this member.</Text>
                                    </View>
                                )}
                            </>
                        )}
                    </View>
                )}

                {/* Chapter - inline search */}
                <View style={styles.fieldGroup}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.xs }}>
                        <Text style={styles.label}>Chapter Name</Text>
                        {selectedUser ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                <Ionicons name="lock-closed" size={12} color={colors.textTertiary} />
                                <Text style={{ ...typography.caption, color: colors.textTertiary }}>
                                    Locked (Auto-set from member)
                                </Text>
                            </View>
                        ) : null}
                    </View>
                    {selectedChapter ? (
                        <View style={[styles.selectedPill, selectedUser && { backgroundColor: colors.surfaceVariant, borderColor: colors.borderLight }]}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                                {selectedUser ? <Ionicons name="lock-closed" size={14} color={colors.textTertiary} /> : null}
                                <Text style={styles.selectedPillText}>{normalizeText(selectedChapter.name)}</Text>
                            </View>
                            {!selectedUser ? (
                                <TouchableOpacity onPress={() => { setSelectedChapter(null); setChapterQuery(''); }}>
                                    <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
                                </TouchableOpacity>
                            ) : null}
                        </View>
                    ) : (
                        <>
                            <View style={styles.searchInputRow}>
                                <Ionicons name="search-outline" size={16} color={colors.textTertiary} />
                                <TextInput
                                    style={styles.searchInputField}
                                    value={chapterQuery}
                                    onChangeText={(text) => {
                                        setChapterQuery(text);
                                        openDropdown('chapter');
                                    }}
                                    onFocus={() => openDropdown('chapter')}
                                    placeholder="Search for a chapter..."
                                    placeholderTextColor={colors.textTertiary}
                                />
                            </View>
                            {showChapterResults && filteredChapters.length > 0 && (
                                <ScrollView style={styles.dropdownList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                                    {filteredChapters.map((chapter) => (
                                        <TouchableOpacity
                                            key={chapter.id}
                                            style={styles.dropdownItem}
                                            onPress={() => {
                                                setSelectedChapter(chapter);
                                                setChapterQuery(normalizeText(chapter.name));
                                                setShowChapterResults(false);
                                            }}
                                        >
                                            <Ionicons name="business-outline" size={16} color={colors.primary} />
                                            <View style={styles.dropdownItemText}>
                                                <Text style={styles.dropdownItemTitle}>{normalizeText(chapter.name)}</Text>
                                                <Text style={styles.dropdownItemSub}>
                                                    {chapter.location?.city
                                                        ? `${chapter.location.city}, ${chapter.location.state || ''}`
                                                        : ''}
                                                </Text>
                                            </View>
                                        </TouchableOpacity>
                                    ))}
                                </ScrollView>
                            )}
                        </>
                    )}
                </View>

                {/* Amount */}
                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>Amount (₹)</Text>
                    <TextInput
                        style={styles.input}
                        value={amount}
                        onChangeText={setAmount}
                        onFocus={() => openDropdown('none')}
                        placeholder="Enter amount"
                        placeholderTextColor={colors.textTertiary}
                        keyboardType="numeric"
                    />
                </View>

                {/* Message / Notes */}
                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>Message / Notes (Optional)</Text>
                    <TextInput
                        style={[styles.input, { minHeight: 70, textAlignVertical: 'top' }]}
                        value={message}
                        onChangeText={setMessage}
                        onFocus={() => openDropdown('none')}
                        placeholder="Add an optional message or note about this business..."
                        placeholderTextColor={colors.textTertiary}
                        multiline
                        numberOfLines={3}
                    />
                </View>

                <Button
                    title={submitting ? 'Submitting...' : 'Submit Business Entry'}
                    onPress={handleSubmit}
                    loading={submitting}
                    disabled={submitting}
                    fullWidth
                    icon="checkmark-circle-outline"
                    style={styles.submitButton}
                />
            </Card>
                        </View>
            </TouchableWithoutFeedback>
        </ScreenWrapper>
    );
};

export default AddBusinessScreen;

const styles = StyleSheet.create({
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: spacing.xl,
    },
    backButton: {
        marginRight: spacing.md,
        padding: spacing.xs,
    },
    screenTitle: {
        ...typography.h3,
        color: colors.text,
    },
    formCard: {
        marginBottom: spacing['2xl'],
    },
    fieldGroup: {
        marginBottom: spacing.xl,
    },
    label: {
        ...typography.bodySmallMedium,
        color: colors.text,
        marginBottom: spacing.sm,
    },
    input: {
        ...typography.body,
        color: colors.text,
        backgroundColor: colors.surfaceVariant,
        borderRadius: borderRadius.sm,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        borderWidth: 1,
        borderColor: colors.borderLight,
    },
    inputRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: colors.surfaceVariant,
        borderRadius: borderRadius.sm,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        borderWidth: 1,
        borderColor: colors.borderLight,
    },
    inputText: {
        ...typography.body,
        color: colors.text,
        flex: 1,
    },
    placeholderText: {
        color: colors.textTertiary,
    },
    searchInputRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.surfaceVariant,
        borderRadius: borderRadius.sm,
        paddingHorizontal: spacing.md,
        gap: spacing.sm,
        borderWidth: 1,
        borderColor: colors.borderLight,
    },
    searchInputField: {
        flex: 1,
        ...typography.body,
        color: colors.text,
        paddingVertical: spacing.md,
    },
    selectedPill: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.primaryFaded,
        borderRadius: borderRadius.sm,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        gap: spacing.sm,
    },
    selectedPillText: {
        ...typography.bodyMedium,
        color: colors.primary,
        flex: 1,
    },
    selectedPillSub: {
        ...typography.caption,
        color: colors.textSecondary,
    },
    dropdownTrigger: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: colors.surfaceVariant,
        borderRadius: borderRadius.sm,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        borderWidth: 1,
        borderColor: colors.borderLight,
    },
    dropdownTriggerText: {
        ...typography.body,
        color: colors.text,
    },
    dropdownList: {
        backgroundColor: colors.surface,
        borderRadius: borderRadius.sm,
        borderWidth: 1,
        borderColor: colors.borderLight,
        marginTop: spacing.xs,
        maxHeight: 200,
        ...shadows.md,
    },
    dropdownItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        gap: spacing.md,
        borderBottomWidth: 1,
        borderBottomColor: colors.borderLight,
    },
    dropdownItemActive: {
        backgroundColor: colors.primaryFaded,
    },
    dropdownItemText: {
        flex: 1,
    },
    dropdownItemTitle: {
        ...typography.bodySmallMedium,
        color: colors.text,
    },
    dropdownItemTitleActive: {
        color: colors.primary,
    },
    dropdownItemSub: {
        ...typography.caption,
        color: colors.textTertiary,
        marginTop: 1,
    },
    emptyDropdownText: {
        ...typography.bodySmall,
        color: colors.textTertiary,
        textAlign: 'center',
    },
    submitButton: {
        marginTop: spacing.md,
    },
});
