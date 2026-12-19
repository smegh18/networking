import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  useWindowDimensions,
  ScrollView,
  Platform,
} from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { AdminLayout } from '../components/layout/AdminLayout';
import {
  AdminFormField,
  AdminDropdownField,
} from '../components/ui/AdminFormField';
import { AdminSearchableDropdown } from '../components/ui/AdminSearchableDropdown';
import { ADMIN_LAYOUT } from '../constants/layout';
import { colors, typography, spacing, borderRadius } from '../../theme';
import {
  getBusinessAdmin,
  updateBusinessAdmin,
} from '../services/adminFirestore';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { canAdminEditBusinessTransaction } from '../utils/adminRBAC';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useAdminUsers } from '../hooks/useAdminUsers';
import type { AdminStackParamList } from '../types/admin';
import type { Business, Chapter, User, BusinessType } from '../../types';

type Props = StackScreenProps<AdminStackParamList, 'AdminTransactionForm'>;

const TYPE_OPTIONS: Array<{ key: BusinessType; label: string }> = [
  { key: 'one_on_one', label: 'B2B' },
  { key: 'referral', label: 'Referral' },
  { key: 'ask_board', label: 'Ask Board' },
  { key: 'lead', label: 'Leads' },
];

const STATUS_OPTIONS: Array<{ key: string; label: string }> = [
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
];

const AdminTransactionFormScreen: React.FC<Props> = ({ navigation, route }) => {
  const { width } = useWindowDimensions();
  const isCompact = width < 960;
  const transactionId = route.params?.transactionId;

  const { isGlobalAdmin, user: adminUser } = useAdminAuth();
  const isSuperAdmin = canAdminEditBusinessTransaction(adminUser, isGlobalAdmin);

  const { items: allUsers } = useAdminUsers();
  const { items: allChapters } = useRealtimeCollection<Chapter>('chapters');

  const [transaction, setTransaction] = useState<Business | null>(null);
  const [amount, setAmount] = useState('');
  const [status, setStatus] = useState<Business['status']>('pending');
  const [date, setDate] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('one_on_one');
  const [givenById, setGivenById] = useState('');
  const [givenByName, setGivenByName] = useState('');
  const [givenToId, setGivenToId] = useState('');
  const [givenToName, setGivenToName] = useState('');
  const [chapterId, setChapterId] = useState('');
  const [chapterName, setChapterName] = useState('');
  const [referredByName, setReferredByName] = useState('');
  const [transactionName, setTransactionName] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (transactionId) loadTransaction(transactionId);
  }, [transactionId]);

  const loadTransaction = async (id: string) => {
    try {
      const data = await getBusinessAdmin(id);
      if (data) {
        setTransaction(data);
        setAmount(String(data.amount || 0));
        setStatus(data.status || 'pending');
        setDate(data.date || '');
        setBusinessType(data.type || 'one_on_one');
        setGivenById(data.givenById || '');
        setGivenByName(data.givenByName || '');
        setGivenToId(data.givenToId || '');
        setGivenToName(data.givenToName || '');
        setChapterId(data.chapterId || '');
        setChapterName(data.chapterName || '');
        setReferredByName(data.referredByName || '');
        setTransactionName(data.name || '');
        setMessage(data.message || '');
      }
    } catch {
      Alert.alert('Error', 'Failed to load transaction data.');
    }
  };

  const userOptions = useMemo(
    () =>
      allUsers
        .filter((u) => !!u.name)
        .map((u) => ({
          key: u.uid,
          label: `${u.name}${u.businessName ? ` (${u.businessName})` : ''}`,
        })),
    [allUsers]
  );

  const chapterOptions = useMemo(
    () =>
      allChapters.map((c) => ({
        key: c.id,
        label: c.name,
      })),
    [allChapters]
  );

  const handleSelectGivenBy = (uid: string) => {
    setGivenById(uid);
    const u = allUsers.find((user) => user.uid === uid);
    if (u) {
      setGivenByName(u.name);
      if (!chapterId && u.chapterId) {
        setChapterId(u.chapterId);
        const ch = allChapters.find((c) => c.id === u.chapterId);
        if (ch) setChapterName(ch.name);
      }
    }
  };

  const handleSelectGivenTo = (uid: string) => {
    setGivenToId(uid);
    const u = allUsers.find((user) => user.uid === uid);
    if (u) {
      setGivenToName(u.name);
    }
  };

  const handleSelectChapter = (chId: string) => {
    setChapterId(chId);
    const ch = allChapters.find((c) => c.id === chId);
    if (ch) setChapterName(ch.name);
  };

  const handleSave = async () => {
    const amountVal = parseFloat(amount);
    if (isNaN(amountVal) || amountVal < 0) {
      Alert.alert('Error', 'Please enter a valid amount.');
      return;
    }

    if (!givenByName.trim() || !givenToName.trim()) {
      Alert.alert('Error', 'Both "Given By" and "Given To" members are required.');
      return;
    }

    try {
      setSaving(true);
      const updatePayload: Partial<Business> = {
        amount: amountVal,
        status,
        date: date.trim(),
        message: message.trim(),
      };

      // Requirement 26: Only super admin can edit all criteria (member, chapter, type, etc.)
      if (isSuperAdmin) {
        updatePayload.givenById = givenById;
        updatePayload.givenByName = givenByName.trim();
        updatePayload.givenToId = givenToId;
        updatePayload.givenToName = givenToName.trim();
        updatePayload.chapterId = chapterId;
        updatePayload.chapterName = chapterName.trim();
        updatePayload.type = businessType;
        updatePayload.name = transactionName.trim() || `${givenByName} to ${givenToName}`;
        if (referredByName.trim()) {
          updatePayload.referredByName = referredByName.trim();
        }
      }

      await updateBusinessAdmin(transactionId, updatePayload);
      // Alert buttons never fire on web, so the OK callback below can't navigate there.
      if (Platform.OS === 'web') {
        window.alert('Business transaction updated successfully.');
        // A page reload or direct link leaves no history to go back to.
        if (navigation.canGoBack()) navigation.goBack();
        else navigation.navigate('AdminTransactions' as any);
        return;
      }
      Alert.alert('Success', 'Business transaction updated successfully.', [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    } catch {
      Alert.alert('Error', 'Failed to save transaction.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminLayout
      title="Edit Business Transaction"
      activeScreen="AdminTransactions"
      showBackButton
      onBack={() => navigation.goBack()}
    >
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.formCard}>
          {/* Header indicator */}
          <View style={styles.headerRow}>
            <View>
              <Text style={styles.cardTitle}>Transaction Criteria</Text>
              <Text style={styles.cardSubtitle}>
                {isSuperAdmin
                  ? 'Super Admin Mode: All transaction criteria (members, chapter, type, amount, status) are editable.'
                  : 'President Mode: Member and chapter fields are view-only. Only Super Admin can modify all criteria.'}
              </Text>
            </View>
            {isSuperAdmin ? (
              <View style={styles.superAdminBadge}>
                <Ionicons name="shield-checkmark" size={14} color="#059669" />
                <Text style={styles.superAdminBadgeText}>Super Admin Access</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.divider} />

          {/* Member & Chapter Criteria (Requirement 26) */}
          {isSuperAdmin ? (
            <View style={styles.criteriaSection}>
              <Text style={styles.sectionHeading}>Member & Chapter Criteria (Super Admin)</Text>

              <View style={[styles.row, isCompact && styles.rowCompact]}>
                <View style={styles.fieldColumn}>
                  <AdminDropdownField
                    label="Given By (Member From)"
                    value={givenById}
                    options={userOptions}
                    onSelect={handleSelectGivenBy}
                  />
                </View>
                <View style={styles.fieldColumn}>
                  <AdminDropdownField
                    label="Given To (Member To)"
                    value={givenToId}
                    options={userOptions}
                    onSelect={handleSelectGivenTo}
                  />
                </View>
              </View>

              <View style={[styles.row, isCompact && styles.rowCompact]}>
                <View style={styles.fieldColumn}>
                  <AdminDropdownField
                    label="Chapter"
                    value={chapterId}
                    options={chapterOptions}
                    onSelect={handleSelectChapter}
                  />
                </View>
                <View style={styles.fieldColumn}>
                  <AdminDropdownField
                    label="Business Type"
                    value={businessType}
                    options={TYPE_OPTIONS}
                    onSelect={(val) => setBusinessType(val as BusinessType)}
                  />
                </View>
              </View>

              <View style={[styles.row, isCompact && styles.rowCompact]}>
                <View style={styles.fieldColumn}>
                  <AdminFormField
                    label="Referred By (Optional)"
                    value={referredByName}
                    onChangeText={setReferredByName}
                    placeholder="e.g. Chinmay Trivedi"
                  />
                </View>
                <View style={styles.fieldColumn}>
                  <AdminFormField
                    label="Transaction Title / Note"
                    value={transactionName}
                    onChangeText={setTransactionName}
                    placeholder="e.g. Website Development project"
                  />
                </View>
              </View>
            </View>
          ) : (
            <View style={styles.infoSection}>
              <View style={styles.infoItem}>
                <Text style={styles.infoLabel}>From:</Text>
                <Text style={styles.infoValue}>{transaction?.givenByName || '-'}</Text>
              </View>
              <View style={styles.infoItem}>
                <Text style={styles.infoLabel}>To:</Text>
                <Text style={styles.infoValue}>{transaction?.givenToName || '-'}</Text>
              </View>
              <View style={styles.infoItem}>
                <Text style={styles.infoLabel}>Chapter:</Text>
                <Text style={styles.infoValue}>{transaction?.chapterName || '-'}</Text>
              </View>
              <View style={styles.infoItem}>
                <Text style={styles.infoLabel}>Type:</Text>
                <Text style={styles.infoValue}>
                  {TYPE_OPTIONS.find((t) => t.key === transaction?.type)?.label || transaction?.type || '-'}
                </Text>
              </View>
            </View>
          )}

          <View style={styles.divider} />

          {/* Amount, Status, Date */}
          <Text style={styles.sectionHeading}>Financials & Status</Text>

          <View style={[styles.row, isCompact && styles.rowCompact]}>
            <View style={styles.fieldColumn}>
              <AdminFormField
                label="Amount (₹)"
                value={amount}
                onChangeText={setAmount}
                keyboardType="numeric"
                placeholder="50000"
              />
            </View>
            <View style={styles.fieldColumn}>
              <AdminDropdownField
                label="Status"
                value={status || 'pending'}
                options={STATUS_OPTIONS}
                onSelect={(val) => setStatus(val as Business['status'])}
              />
            </View>
          </View>

          <View style={[styles.row, isCompact && styles.rowCompact]}>
            <View style={styles.fieldColumn}>
              <AdminFormField
                label="Date (YYYY-MM-DD)"
                value={date}
                onChangeText={setDate}
                placeholder="YYYY-MM-DD"
              />
            </View>
            <View style={styles.fieldColumn}>
              <AdminFormField
                label="Message / Notes"
                value={message}
                onChangeText={setMessage}
                placeholder="Optional notes or message"
              />
            </View>
          </View>

          {/* Action buttons */}
          <View style={styles.formActions}>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={() => navigation.goBack()}
              activeOpacity={0.7}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.saveButton, saving && styles.saveButtonDisabled]}
              onPress={handleSave}
              disabled={saving}
              activeOpacity={0.7}
            >
              <Ionicons name="checkmark-circle-outline" size={18} color={colors.textInverse} />
              <Text style={styles.saveButtonText}>
                {saving ? 'Saving...' : 'Save Changes'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </AdminLayout>
  );
};

export default AdminTransactionFormScreen;

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: spacing['2xl'],
  },
  formCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderLight,
    maxWidth: 900,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  cardTitle: {
    ...typography.h3,
    color: colors.text,
  },
  cardSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
    maxWidth: 600,
  },
  superAdminBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  superAdminBadgeText: {
    ...typography.caption,
    fontWeight: '700',
    color: '#059669',
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderLight,
    marginVertical: spacing.lg,
  },
  criteriaSection: {
    gap: spacing.sm,
  },
  sectionHeading: {
    ...typography.bodyMedium,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.sm,
  },
  infoSection: {
    backgroundColor: colors.surfaceVariant,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    gap: spacing.xs,
  },
  infoItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  infoLabel: {
    ...typography.bodySmall,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  infoValue: {
    ...typography.bodySmall,
    color: colors.text,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  rowCompact: {
    flexDirection: 'column',
  },
  fieldColumn: {
    flex: 1,
  },
  formActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.md,
    marginTop: spacing.xl,
  },
  cancelButton: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButtonText: {
    ...typography.bodySmallMedium,
    color: colors.textSecondary,
  },
  saveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
    backgroundColor: colors.primary,
  },
  saveButtonDisabled: {
    opacity: 0.6,
  },
  saveButtonText: {
    ...typography.bodySmallMedium,
    color: colors.textInverse,
    fontWeight: '700',
  },
});
