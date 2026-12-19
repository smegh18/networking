import React, { useMemo, useState } from 'react';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

/** Alert.alert does nothing on react-native-web, where the admin panel runs. */
const notify = (title: string, message: string) =>
  Platform.OS === 'web' ? window.alert(`${title}

${message}`) : Alert.alert(title, message);
import { Ionicons } from '@expo/vector-icons';
import { StackScreenProps } from '@react-navigation/stack';
import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminDataTable } from '../components/ui/AdminDataTable';
import { AdminDropdownField, AdminFormField, AdminMultiSelectDropdownField } from '../components/ui/AdminFormField';
import { AdminModal } from '../components/ui/AdminModal';
import { AdminStatusBadge } from '../components/ui/AdminStatusBadge';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useAdminUsers } from '../hooks/useAdminUsers';
import { SearchBar } from '../../components/ui/SearchBar';
import { setPresidentCredentials, updateUserAdmin } from '../services/adminFirestore';
import { generateRandomPassword } from '../utils/password';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { filterUsersByAdminScope } from '../utils/adminRBAC';
import { colors, spacing, typography } from '../../theme';
import {
  buildMemberPointsSummary,
  getLeadershipRoleDefaultPoints,
  LEADERSHIP_ROLE_OPTIONS,
} from '../../utils/memberPoints';
import { normalizeTextLower } from '../../utils/helpers';
import type { AccessRole, Ask, Event, LeadershipRole, Meeting, Referral, User, VisitorInvite, Business, Chapter } from '../../types';
import type { AdminStackParamList } from '../types/admin';

type Props = StackScreenProps<AdminStackParamList, 'AdminRoles'>;

type RoleRow = {
  user: User;
  totalPoints: number;
  rolePoints: number;
  leadershipRoleLabel: string;
};

const ACCESS_ROLE_OPTIONS: Array<{ key: AccessRole; label: string }> = [
  { key: 'member', label: 'Member' },
  { key: 'admin', label: 'Admin' },
  { key: 'superadmin', label: 'Super Admin' },
];

const ACCESS_ROLE_COLORS: Record<AccessRole, string> = {
  member: colors.textSecondary,
  admin: colors.primary,
  superadmin: colors.accent,
};

function getAccessRoleLabel(role: AccessRole): string {
  return ACCESS_ROLE_OPTIONS.find((option) => option.key === role)?.label || 'Member';
}

const AdminRolesScreen: React.FC<Props> = () => {
  const { items: users, loading } = useAdminUsers();
  const { items: events } = useRealtimeCollection<Event>('events');
  const { items: meetings } = useRealtimeCollection<Meeting>('meetings');
  const { items: referrals } = useRealtimeCollection<Referral>('referrals');
  const { items: asks } = useRealtimeCollection<Ask>('asks');
  const { items: visitorInvites } = useRealtimeCollection<VisitorInvite>('visitorInvites');
  const { items: business } = useRealtimeCollection<Business>('business');
  const { items: chapters } = useRealtimeCollection<Chapter>('chapters');

  const [search, setSearch] = useState('');
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [accessRole, setAccessRole] = useState<AccessRole>('member');
  
  const { user: adminUser, isGlobalAdmin } = useAdminAuth();

  const filteredUsers = useMemo(
    () => filterUsersByAdminScope(users, adminUser, isGlobalAdmin),
    [users, adminUser, isGlobalAdmin]
  );
  const [leadershipRole, setLeadershipRole] = useState<LeadershipRole>('member');
  const [leadershipRolePoints, setLeadershipRolePoints] = useState('0');
  const [leadershipRoleCity, setLeadershipRoleCity] = useState('');
  const [leadershipRoleChapterIds, setLeadershipRoleChapterIds] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  // Optional new password for a president; set through the server, which emails it.
  const [presidentPassword, setPresidentPassword] = useState('');

  const roleRows = useMemo<RoleRow[]>(() => filteredUsers.map((user) => {
    const summary = buildMemberPointsSummary({
      user,
      events,
      meetings,
      referrals,
      asks,
      visitorInvites,
      business,
    });
    return {
      user,
      totalPoints: summary.totalPoints,
      rolePoints: summary.rolePoints,
      leadershipRoleLabel: summary.roleLabel,
    };
  }), [asks, events, meetings, referrals, filteredUsers, visitorInvites, business]);

  const filteredRows = useMemo(() => {
    const query = normalizeTextLower(search);
    if (!query) return roleRows;
    return roleRows.filter(({ user, leadershipRoleLabel }) =>
      normalizeTextLower(user.name).includes(query)
      || normalizeTextLower(user.email).includes(query)
      || normalizeTextLower(leadershipRoleLabel).includes(query)
      || normalizeTextLower(user.leadershipRoleCity).includes(query),
    );
  }, [roleRows, search]);

  const openEditModal = (user: User) => {
    setEditingUser(user);
    setAccessRole((user.role as AccessRole) || 'member');
    setLeadershipRole((user.leadershipRole as LeadershipRole) || 'member');
    setLeadershipRolePoints(String(
      typeof user.leadershipRolePoints === 'number'
        ? user.leadershipRolePoints
        : getLeadershipRoleDefaultPoints(user.leadershipRole),
    ));
    setLeadershipRoleCity(user.leadershipRoleCity || '');
    setLeadershipRoleChapterIds(user.leadershipRoleChapterIds || []);
    setPresidentPassword('');
  };

  const handleLeadershipRoleChange = (nextRole: LeadershipRole) => {
    setLeadershipRole(nextRole);
    setLeadershipRolePoints(String(getLeadershipRoleDefaultPoints(nextRole)));
    if (nextRole !== 'regional_chairman') {
      setLeadershipRoleCity('');
    }
  };

  const handleSave = async () => {
    if (!editingUser) return;

    const parsedRolePoints = Number(leadershipRolePoints);
    if (!Number.isFinite(parsedRolePoints)) {
      Alert.alert('Error', 'Please enter a valid numeric value for role points.');
      return;
    }

    if (leadershipRole === 'regional_chairman' && !leadershipRoleCity.trim()) {
      Alert.alert('Error', 'Please enter the city for Regional Chairman.');
      return;
    }
    const newPassword = leadershipRole === 'president' ? presidentPassword.trim() : '';
    if (newPassword && newPassword.length < 8) {
      notify('Error', 'The president password must be at least 8 characters.');
      return;
    }

    setIsSaving(true);
    try {
      await updateUserAdmin(editingUser.uid, {
        role: accessRole,
        leadershipRole,
        leadershipRolePoints: parsedRolePoints,
        leadershipRoleCity: leadershipRole === 'regional_chairman' ? leadershipRoleCity.trim() : '',
        leadershipRoleChapterIds: leadershipRole !== 'member' ? leadershipRoleChapterIds : [],
      });
      // After the role save: the server only sets credentials for a user already saved as president.
      if (newPassword) {
        await setPresidentCredentials(editingUser.uid, newPassword);
        notify('Saved', `Role saved and password set for ${editingUser.name}. It has been emailed to ${editingUser.email || 'their email'}.`);
      }
      setEditingUser(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to update role.';
      notify('Error', message);
    } finally {
      setIsSaving(false);
    }
  };

  const columns = [
    {
      key: 'name',
      label: 'Member',
      sortable: true,
      width: 220,
      render: (item: RoleRow) => (
        <View>
          <Text style={styles.memberName}>{item.user.name}</Text>
          <Text style={styles.memberEmail}>{item.user.email}</Text>
        </View>
      ),
    },
    {
      key: 'accessRole',
      label: 'Access Role',
      width: 130,
      render: (item: RoleRow) => (
        <AdminStatusBadge
          label={getAccessRoleLabel((item.user.role as AccessRole) || 'member')}
          color={ACCESS_ROLE_COLORS[(item.user.role as AccessRole) || 'member']}
        />
      ),
    },
    {
      key: 'leadershipRoleLabel',
      label: 'Leadership Role',
      sortable: true,
      width: 190,
      render: (item: RoleRow) => <Text style={styles.cellText}>{item.leadershipRoleLabel}</Text>,
    },
    {
      key: 'leadershipRoleCity',
      label: 'City',
      width: 150,
      render: (item: RoleRow) => <Text style={styles.cellText}>{item.user.leadershipRoleCity || '—'}</Text>,
    },
    {
      key: 'rolePoints',
      label: 'Role Points',
      sortable: true,
      width: 110,
      render: (item: RoleRow) => <Text style={styles.pointsText}>{item.rolePoints}</Text>,
    },
    {
      key: 'totalPoints',
      label: 'Total Points',
      sortable: true,
      width: 120,
      render: (item: RoleRow) => <Text style={styles.pointsText}>{item.totalPoints}</Text>,
    },
  ];

  return (
    <AdminLayout title="Role Management" activeScreen="AdminRoles">
      <View style={styles.topBar}>
        <View style={styles.searchWrap}>
          <SearchBar
            value={search}
            onChangeText={setSearch}
            placeholder="Search members or roles..."
          />
        </View>
        <View style={styles.helperNote}>
          <Ionicons name="information-circle-outline" size={16} color={colors.textTertiary} />
          <Text style={styles.helperText}>Use role points to override titles that do not have a fixed score yet.</Text>
        </View>
      </View>

      <AdminDataTable
        columns={columns}
        data={filteredRows}
        keyExtractor={(item) => item.user.uid}
        loading={loading}
        emptyMessage="No members found"
        paginate={false}
        actions={(item) => (
          <TouchableOpacity onPress={() => openEditModal(item.user)} activeOpacity={0.7}>
            <Ionicons name="create-outline" size={18} color={colors.primary} />
          </TouchableOpacity>
        )}
      />

      <AdminModal
        visible={!!editingUser}
        title={editingUser ? `Update Role: ${editingUser.name}` : 'Update Role'}
        confirmLabel={isSaving ? 'Saving...' : 'Save'}
        onConfirm={handleSave}
        onCancel={() => !isSaving && setEditingUser(null)}
      >
        <View style={styles.modalBody}>
          <AdminDropdownField
            label="Access Role"
            value={accessRole}
            options={ACCESS_ROLE_OPTIONS}
            onSelect={(value) => setAccessRole(value as AccessRole)}
          />
          <AdminDropdownField
            label="Leadership Role"
            value={leadershipRole}
            options={LEADERSHIP_ROLE_OPTIONS.map((option) => ({ key: option.key, label: option.label }))}
            onSelect={(value) => handleLeadershipRoleChange(value as LeadershipRole)}
          />
          <AdminFormField
            label="Role Points"
            value={leadershipRolePoints}
            onChangeText={setLeadershipRolePoints}
            keyboardType="numeric"
          />
          {leadershipRole === 'regional_chairman' ? (
            <AdminFormField
              label="Regional City"
              value={leadershipRoleCity}
              onChangeText={setLeadershipRoleCity}
              placeholder="Enter city"
            />
          ) : null}
          {leadershipRole === 'president' ? (
            <View style={styles.passwordRow}>
              <View style={{ flex: 1 }}>
                <AdminFormField
                  label="President Password (optional, will email if set)"
                  value={presidentPassword}
                  onChangeText={setPresidentPassword}
                  placeholder="Leave empty to keep the current password"
                />
              </View>
              <TouchableOpacity
                style={styles.generateButton}
                onPress={() => setPresidentPassword(generateRandomPassword())}
                activeOpacity={0.7}
              >
                <Text style={styles.generateButtonText}>Generate Random Password</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {leadershipRole !== 'member' ? (
            <AdminMultiSelectDropdownField
              label="Assigned Chapters"
              values={leadershipRoleChapterIds}
              options={chapters.map((chapter) => ({ key: chapter.id, label: chapter.name }))}
              onChange={setLeadershipRoleChapterIds}
              placeholder="Select chapters"
              selectAllLabel="All Chapters"
            />
          ) : null}
        </View>
      </AdminModal>
    </AdminLayout>
  );
};

export default AdminRolesScreen;

const styles = StyleSheet.create({
  topBar: {
    marginBottom: spacing.lg,
    gap: spacing.md,
  },
  searchWrap: {
    width: '100%',
    maxWidth: 420,
  },
  helperNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  helperText: {
    ...typography.caption,
    color: colors.textTertiary,
  },
  memberName: {
    ...typography.bodySmallMedium,
    color: colors.text,
  },
  memberEmail: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: 2,
  },
  cellText: {
    ...typography.bodySmall,
    color: colors.text,
  },
  pointsText: {
    ...typography.bodySmallMedium,
    color: colors.primary,
  },
  modalBody: {
    gap: spacing.sm,
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  generateButton: {
    backgroundColor: colors.primaryFaded,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    marginBottom: spacing.sm,
  },
  generateButtonText: {
    ...typography.captionMedium,
    color: colors.primary,
    fontWeight: '600',
  },
});
