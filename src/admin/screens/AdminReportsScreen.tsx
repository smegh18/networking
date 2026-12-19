import React, { useMemo } from 'react';
import { Alert, Text, View } from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminDataTable } from '../components/ui/AdminDataTable';
import { Button } from '../../components/ui/Button';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useAdminUsers } from '../hooks/useAdminUsers';
import { updateAskStatus } from '../services/adminFirestore';
import { updateRecord } from '../../services/firebase/realtimeDb';
import { colors, spacing, typography } from '../../theme';
import type { Ask, ContentReport } from '../../types';
import type { AdminStackParamList } from '../types/admin';

type Props = StackScreenProps<AdminStackParamList, 'AdminReports'>;
type Row = ContentReport & { reporterName: string; content: string; canHide: boolean };

const cell = { ...typography.bodySmall, color: colors.text };

const AdminReportsScreen: React.FC<Props> = () => {
  const { items, loading } = useRealtimeCollection<ContentReport>('reports');
  const { items: asks } = useRealtimeCollection<Ask>('asks');
  const { items: users } = useAdminUsers();

  const rows = useMemo<Row[]>(() => {
    const names = new Map(users.map((u) => [u.uid, u.name]));
    const askById = new Map(asks.map((a) => [a.id, a]));
    return [...items]
      .sort((a, b) => Number(a.status !== 'open') - Number(b.status !== 'open') || (b.createdAt || '').localeCompare(a.createdAt || ''))
      .map((r) => {
        const ask = askById.get(r.targetId);
        return {
          ...r,
          reporterName: names.get(r.reporterUid) || 'Unknown',
          content: r.targetType === 'member' ? 'Member profile' : ask ? `${ask.service}: ${ask.description}` : 'Ask removed',
          canHide: r.targetType === 'ask' && !!ask,
        };
      });
  }, [items, asks, users]);

  const run = async (action: () => Promise<void>) => {
    try {
      await action();
    } catch {
      Alert.alert('Error', 'Failed to update the report.');
    }
  };
  const resolve = (r: Row) => updateRecord(`reports/${r.id}`, { status: 'resolved', resolvedAt: new Date().toISOString() });
  const hideAsk = async (r: Row) => {
    await updateAskStatus(r.targetId, 'rejected');
    await resolve(r);
  };

  const columns = [
    { key: 'reason', label: 'Reason', width: 160 },
    { key: 'targetName', label: 'Reported Member', sortable: true, width: 160 },
    { key: 'content', label: 'Content', width: 260, render: (r: Row) => <Text style={cell} numberOfLines={3}>{r.content}</Text> },
    { key: 'reporterName', label: 'Reported By', width: 150 },
    { key: 'createdAt', label: 'Date', sortable: true, width: 110, render: (r: Row) => <Text style={cell}>{new Date(r.createdAt).toLocaleDateString('en-IN')}</Text> },
    {
      key: 'actions',
      label: 'Actions',
      width: 220,
      render: (r: Row) => (r.status === 'open' ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          {r.canHide ? <Button title="Hide ask" size="sm" variant="danger" onPress={() => run(() => hideAsk(r))} /> : null}
          <Button title="Resolve" size="sm" variant="outline" onPress={() => run(() => resolve(r))} />
        </View>
      ) : <Text style={cell}>Resolved</Text>),
    },
  ];

  return (
    <AdminLayout title="Reports" activeScreen="AdminReports">
      <AdminDataTable columns={columns} data={rows} keyExtractor={(r) => r.id} loading={loading} emptyMessage="No reports" />
    </AdminLayout>
  );
};

export default AdminReportsScreen;
