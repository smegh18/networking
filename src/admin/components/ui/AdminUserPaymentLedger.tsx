import React, { useMemo, useState } from 'react';
import { Image, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AdminDataTable } from './AdminDataTable';
import { AdminFormField } from './AdminFormField';
import { AdminKPICard } from './AdminKPICard';
import { AdminModal } from './AdminModal';
import { Button } from '../../../components/ui/Button';
import { useRealtimeRecord } from '../../../hooks/useRealtimeData';
import { setRecord } from '../../../services/firebase/realtimeDb';
import { formatRupees, METHOD_LABELS } from '../../../services/firebase/wallet';
import { borderRadius, colors, spacing, typography } from '../../../theme';
import type { Wallet } from '../../../types';

type Row = { id: string; at: string; kind: string; details: string; amount: number; balanceAfter: number | null; status: string; proofUrl?: string; note: string };

const cell = { ...typography.bodySmall, color: colors.text };

/** One member's wallet: totals, then every transaction plus the recharges that were not credited. */
export const AdminUserPaymentLedger: React.FC<{ uid: string }> = ({ uid }) => {
  const { value: wallet, loading } = useRealtimeRecord<Wallet | null>(`wallets/${uid}`, null);

  // walletNotes/{uid}/{key}, shared with the Wallets screen: a recharge's key is its top-up id.
  const { value: notes } = useRealtimeRecord<Record<string, string> | null>(`walletNotes/${uid}`, null);
  const [editing, setEditing] = useState<Row | null>(null);
  const [noteText, setNoteText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const { rows, transactions, recharges, recharged } = useMemo(() => {
    const ledger = Object.entries(wallet?.transactions ?? {});
    const credits = ledger.filter(([, tx]) => tx.type === 'topup');
    const all: Row[] = [
      ...ledger.map(([txId, tx]) => {
        const id = tx.type === 'topup' ? txId.replace(/^topup_/, '') : txId;
        return {
          id,
          proofUrl: wallet?.topUps?.[id]?.proofUrl,
          note: notes?.[id] || '',
          at: tx.at,
          kind: tx.type === 'topup' ? 'Recharge' : tx.type === 'member_expense' ? 'Member expense' : 'Event fee',
          details: tx.type === 'topup'
            ? tx.method ? METHOD_LABELS[tx.method] : ''
            : tx.type === 'member_expense' ? '' : `${tx.eventTitle || 'Event'}${tx.declined ? ' (declined)' : ''}`,
          amount: tx.amount,
          balanceAfter: tx.balanceAfter,
          status: tx.type === 'topup' ? 'Approved' : 'Deducted',
        };
      }),
      // Approved recharges are already in the ledger above.
      ...Object.entries(wallet?.topUps ?? {})
        .filter(([, topUp]) => topUp.status !== 'approved')
        .map(([id, topUp]) => ({
          id,
          proofUrl: topUp.proofUrl,
          note: notes?.[id] || '',
          at: topUp.createdAt,
          kind: 'Recharge',
          details: `${METHOD_LABELS[topUp.method]}${topUp.reason ? `: ${topUp.reason}` : ''}`,
          amount: topUp.amount,
          balanceAfter: null,
          status: topUp.status === 'pending' ? 'Pending' : 'Rejected',
        })),
    ];
    return {
      rows: all.sort((a, b) => b.at.localeCompare(a.at)),
      transactions: ledger.length,
      recharges: credits.length,
      recharged: credits.reduce((sum, [, tx]) => sum + tx.amount, 0),
    };
  }, [wallet, notes]);

  const saveNote = async () => {
    if (!editing || busy) return;
    setBusy(true);
    setError('');
    try {
      await setRecord(`walletNotes/${uid}/${editing.id}`, noteText.trim().slice(0, 500) || null);
      setEditing(null);
    } catch {
      setError('Could not save the note. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    { key: 'at', label: 'Date', sortable: true, width: 170, render: (r: Row) => <Text style={cell}>{new Date(r.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</Text> },
    { key: 'kind', label: 'Type', sortable: true, width: 100 },
    { key: 'details', label: 'Details', width: 190, render: (r: Row) => <Text style={cell}>{r.details}</Text> },
    {
      key: 'amount',
      label: 'Amount',
      sortable: true,
      width: 110,
      render: (r: Row) => (
        <Text style={[cell, r.balanceAfter !== null && { color: r.amount > 0 ? colors.success : colors.error }]}>
          {r.amount > 0 && r.balanceAfter !== null ? '+' : ''}{formatRupees(r.amount)}
        </Text>
      ),
    },
    { key: 'balanceAfter', label: 'Balance after', width: 125, render: (r: Row) => <Text style={cell}>{r.balanceAfter === null ? '—' : formatRupees(r.balanceAfter)}</Text> },
    { key: 'status', label: 'Status', sortable: true, width: 105 },
    {
      key: 'proof',
      label: 'Proof',
      width: 90,
      render: (r: Row) => (r.proofUrl ? (
        <TouchableOpacity onPress={() => Linking.openURL(r.proofUrl!)} accessibilityLabel="Open payment proof">
          <Image source={{ uri: r.proofUrl }} style={styles.thumb} />
        </TouchableOpacity>
      ) : <Text style={cell}>{r.kind === 'Recharge' ? 'None' : '—'}</Text>),
    },
    { key: 'note', label: 'Note', width: 140, render: (r: Row) => <Text style={cell} numberOfLines={3}>{r.note || '—'}</Text> },
    {
      key: 'actions',
      label: 'Actions',
      width: 100,
      render: (r: Row) => (
        <Button title="Edit" size="sm" variant="outline" onPress={() => { setNoteText(r.note); setError(''); setEditing(r); }} />
      ),
    },
  ];

  const balance = wallet?.balance ?? 0;
  return (
    <View style={styles.container}>
      <View style={styles.cards}>
        <AdminKPICard
          title={wallet?.locked ? 'Account balance (locked)' : 'Account balance'}
          value={formatRupees(balance)}
          icon="wallet"
          iconColor={balance < 0 ? colors.error : colors.primary}
          iconBg={balance < 0 ? colors.errorLight : colors.primaryFaded}
        />
        <AdminKPICard title="Transactions" value={transactions} icon="swap-horizontal" iconColor={colors.accent} iconBg={colors.accentFaded} />
        <AdminKPICard title="Recharges" value={recharges} icon="repeat" iconColor={colors.secondary} iconBg={colors.secondaryFaded} />
        <AdminKPICard title="Total recharge" value={formatRupees(recharged)} icon="arrow-down-circle" iconColor={colors.success} iconBg={colors.successLight} />
      </View>
      <AdminDataTable columns={columns} data={rows} keyExtractor={(r) => r.id} loading={loading} emptyMessage="No transactions or recharges yet" />
      <AdminModal
        visible={!!editing}
        title={editing ? `Note on ${formatRupees(editing.amount)} ${editing.kind.toLowerCase()}` : ''}
        confirmLabel={busy ? 'Saving...' : 'Save'}
        onConfirm={saveNote}
        onCancel={() => { if (!busy) setEditing(null); }}
      >
        <AdminFormField label="Note or description (only main admins see this)" value={noteText} onChangeText={setNoteText} multiline numberOfLines={4} />
        {error ? <Text style={[cell, { color: colors.error }]}>{error}</Text> : null}
      </AdminModal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { marginTop: spacing.md },
  thumb: { width: 48, height: 48, borderRadius: borderRadius.sm, backgroundColor: colors.surfaceVariant },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.xl },
});
