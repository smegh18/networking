import React, { useMemo, useState } from 'react';
import { Image, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminDataTable } from '../components/ui/AdminDataTable';
import { AdminKPICard } from '../components/ui/AdminKPICard';
import { AdminFinancialLedger } from '../components/ui/AdminFinancialLedger';
import { AdminTimeFilterBar } from '../components/ui/AdminTimeFilterBar';
import { AdminFormField } from '../components/ui/AdminFormField';
import { AdminModal } from '../components/ui/AdminModal';
import { AdminTabFilter } from '../components/ui/AdminTabFilter';
import { Button } from '../../components/ui/Button';
import { TransactionList } from '../../components/wallet/TransactionList';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useAdminUsers } from '../hooks/useAdminUsers';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { formatRupees, METHOD_LABELS, reviewTopUp } from '../../services/firebase/wallet';
import { setRecord } from '../../services/firebase/realtimeDb';
import { getChapterName } from '../../utils/chapter';
import { downloadExcelSpreadsheet } from '../../utils/excelExport';
import { formatLocalDate, getTimeFilterRange, isWithinTimeRange, type TimeFilterOption } from '../utils/timeFilter';
import { ADMIN_LAYOUT } from '../constants/layout';
import { borderRadius, colors, spacing, typography } from '../../theme';
import type { Chapter, TopUp, Wallet } from '../../types';

type TopUpRow = TopUp & { id: string; uid: string; name: string; note: string };
type BalanceRow = {
  uid: string;
  name: string;
  phone: string;
  chapter: string;
  balance: number;
  /** Money in, event fees and member expenses within the chosen period; the balance is always the current one. */
  recharged: number;
  fees: number;
  expenses: number;
  status: string;
  note: string;
  wallet: Wallet | null;
};
/** walletNotes/{uid}/{key}: admin-only notes; key is a top-up id, or MEMBER_NOTE for the member. */
const MEMBER_NOTE = 'member';

const cell = { ...typography.bodySmall, color: colors.text };

const AdminWalletScreen: React.FC = () => {
  const { isGlobalAdmin } = useAdminAuth();
  const { items: wallets, loading } = useRealtimeCollection<Wallet & { uid: string }>('wallets', 'uid');
  const { items: users } = useAdminUsers();
  const { items: chapters } = useRealtimeCollection<Chapter>('chapters');
  const { items: notes } = useRealtimeCollection<Record<string, string>>('walletNotes', 'uid');
  const [tab, setTab] = useState('financial');
  const [timeFilter, setTimeFilter] = useState<TimeFilterOption>('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [noteFor, setNoteFor] = useState<{ uid: string; key: string; title: string } | null>(null);
  const [noteText, setNoteText] = useState('');
  const [search, setSearch] = useState('');
  const [review, setReview] = useState<{ row: TopUpRow; approve: boolean } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [openUid, setOpenUid] = useState<string | null>(null);

  const range = useMemo(() => getTimeFilterRange(timeFilter, customStart, customEnd), [timeFilter, customStart, customEnd]);
  const { topUps, balances } = useMemo(() => {
    const walletByUid = new Map(wallets.map((w) => [w.uid, w]));
    const userByUid = new Map(users.map((u) => [u.uid, u]));
    const notesByUid = new Map(notes.map((n) => [n.uid, n]));
    // Members without a wallet still show, at zero; a deleted member's balance stays visible.
    const uids = Array.from(new Set([...users.map((u) => u.uid), ...wallets.map((w) => w.uid)]));
    const rows: BalanceRow[] = uids.map((uid) => {
      const wallet = walletByUid.get(uid) ?? null;
      const user = userByUid.get(uid);
      const inPeriod = Object.values(wallet?.transactions ?? {}).filter((tx) => isWithinTimeRange(tx.at, range));
      const total = (type: string) => inPeriod.reduce((sum, tx) => (tx.type === type ? sum + Math.abs(tx.amount) : sum), 0);
      return {
        uid,
        name: user ? user.name || 'Unnamed' : 'Deleted member',
        phone: user?.phone || '',
        chapter: user ? getChapterName(user.chapterId, chapters) : '',
        balance: wallet?.balance ?? 0,
        recharged: total('topup'),
        fees: total('event_fee'),
        expenses: total('member_expense'),
        status: wallet?.locked ? 'Locked' : (wallet?.balance ?? 0) < 0 ? 'Negative' : 'OK',
        note: notesByUid.get(uid)?.[MEMBER_NOTE] || '',
        wallet,
      };
    });
    const requests: TopUpRow[] = rows
      .flatMap((r) => Object.entries(r.wallet?.topUps ?? {}).map(([id, topUp]) => ({
        ...topUp, id, uid: r.uid, name: r.name, note: notesByUid.get(r.uid)?.[id] || '',
      })))
      .filter((r) => isWithinTimeRange(r.createdAt, range))
      .sort((a, b) => Number(a.status !== 'pending') - Number(b.status !== 'pending') || b.createdAt.localeCompare(a.createdAt));
    return { topUps: requests, balances: rows };
  }, [wallets, users, chapters, notes, range]);

  const pending = topUps.filter((r) => r.status === 'pending').length;
  const requested = (status: TopUp['status']) => topUps.reduce((sum, r) => (r.status === status ? sum + r.amount : sum), 0);
  const query = search.trim().toLowerCase();
  const shown = query ? balances.filter((r) => r.name.toLowerCase().includes(query) || r.phone.includes(query) || r.chapter.toLowerCase().includes(query)) : balances;
  // Deleted members are left to the ledger itself, which lists only those that have entries.
  const members = useMemo(
    () => users.map((u) => ({ uid: u.uid, name: u.name || 'Unnamed', phone: u.phone || '', chapter: getChapterName(u.chapterId, chapters) })),
    [users, chapters],
  );
  const sumOf = (pick: (r: BalanceRow) => number) => shown.reduce((sum, r) => sum + pick(r), 0);
  const opened = balances.find((r) => r.uid === openUid);

  const startReview = (row: TopUpRow, approve: boolean) => {
    setReason('');
    setError('');
    setReview({ row, approve });
  };

  const confirmReview = async () => {
    if (!review || busy) return;
    setBusy(true);
    setError('');
    try {
      await reviewTopUp(review.row.uid, review.row.id, review.approve, reason);
      setReview(null);
    } catch (e) {
      setError((e instanceof Error && e.message) || 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const startNote = (uid: string, key: string, title: string, note: string) => {
    setNoteText(note);
    setError('');
    setNoteFor({ uid, key, title });
  };

  const saveNote = async () => {
    if (!noteFor || busy) return;
    setBusy(true);
    setError('');
    try {
      await setRecord(`walletNotes/${noteFor.uid}/${noteFor.key}`, noteText.trim().slice(0, 500) || null);
      setNoteFor(null);
    } catch {
      setError('Could not save the note. Try again.');
    } finally {
      setBusy(false);
    }
  };

  // Both export the rows on screen, so the time filter and member search apply.
  const exportRequests = () => downloadExcelSpreadsheet<TopUpRow>({
    sheetName: 'Top-up requests',
    title: 'Top-up requests',
    filename: `topup_requests_${formatLocalDate(new Date())}`,
    columns: [
      { header: 'Date', key: 'createdAt', getValue: (r) => new Date(r.createdAt).toLocaleDateString('en-IN') },
      { header: 'Member', key: 'name', getValue: (r) => r.name },
      { header: 'Amount', key: 'amount', getValue: (r) => r.amount },
      { header: 'Paid by', key: 'method', getValue: (r) => METHOD_LABELS[r.method] },
      { header: 'Status', key: 'status', getValue: (r) => r.status[0].toUpperCase() + r.status.slice(1) },
      { header: 'Rejection reason', key: 'reason', getValue: (r) => r.reason || '' },
      { header: 'Proof', key: 'proof', getValue: (r) => r.proofUrl || '' },
      { header: 'Note', key: 'note', getValue: (r) => r.note },
    ],
    data: topUps,
    includeSummaryRow: false, // a total would mix approved, pending and rejected money
  });

  const exportBalances = () => downloadExcelSpreadsheet<BalanceRow>({
    sheetName: 'Financial ledger',
    title: 'Financial ledger',
    filename: `financial_ledger_${formatLocalDate(new Date())}`,
    columns: [
      { header: 'Member', key: 'name', getValue: (r) => r.name },
      { header: 'Chapter', key: 'chapter', getValue: (r) => r.chapter },
      { header: 'Phone', key: 'phone', getValue: (r) => r.phone },
      { header: 'Balance', key: 'balance', getValue: (r) => r.balance, includeInTotal: true },
      { header: 'Recharged', key: 'recharged', getValue: (r) => r.recharged, includeInTotal: true },
      { header: 'Event fees', key: 'fees', getValue: (r) => r.fees, includeInTotal: true },
      { header: 'Member expenses', key: 'expenses', getValue: (r) => r.expenses, includeInTotal: true },
      { header: 'Status', key: 'status', getValue: (r) => r.status },
      { header: 'Note', key: 'note', getValue: (r) => r.note },
    ],
    data: shown,
  });

  const noteCell = (r: { note: string }) => <Text style={cell} numberOfLines={3}>{r.note || '—'}</Text>;

  const requestColumns = [
    { key: 'name', label: 'Member', sortable: true, width: 150 },
    { key: 'amount', label: 'Amount', sortable: true, width: 110, render: (r: TopUpRow) => <Text style={cell}>{formatRupees(r.amount)}</Text> },
    { key: 'method', label: 'Paid by', sortable: true, width: 120, render: (r: TopUpRow) => <Text style={cell}>{METHOD_LABELS[r.method]}</Text> },
    {
      key: 'proof',
      label: 'Proof',
      width: 90,
      render: (r: TopUpRow) => (r.proofUrl ? (
        <TouchableOpacity onPress={() => Linking.openURL(r.proofUrl!)} accessibilityLabel={`Open payment proof from ${r.name}`}>
          <Image source={{ uri: r.proofUrl }} style={styles.thumb} />
        </TouchableOpacity>
      ) : <Text style={cell}>None</Text>),
    },
    { key: 'status', label: 'Status', sortable: true, width: 130, render: (r: TopUpRow) => <Text style={cell}>{r.status === 'pending' ? 'Pending' : r.status === 'approved' ? 'Approved' : `Rejected${r.reason ? `: ${r.reason}` : ''}`}</Text> },
    { key: 'note', label: 'Note', width: 160, render: noteCell },
    { key: 'createdAt', label: 'Date', sortable: true, width: 110, render: (r: TopUpRow) => <Text style={cell}>{new Date(r.createdAt).toLocaleDateString('en-IN')}</Text> },
    {
      key: 'actions',
      label: 'Actions',
      width: 290,
      render: (r: TopUpRow) => (
        <View style={styles.actions}>
          {r.status === 'pending' ? (
            <>
              <Button title="Approve" size="sm" onPress={() => startReview(r, true)} />
              <Button title="Reject" size="sm" variant="danger" onPress={() => startReview(r, false)} />
            </>
          ) : null}
          <Button title="Edit" size="sm" variant="outline" onPress={() => startNote(r.uid, r.id, `Note on ${r.name}'s ${formatRupees(r.amount)} top-up`, r.note)} />
        </View>
      ),
    },
  ];

  const balanceColumns = [
    {
      key: 'name',
      label: 'Member',
      sortable: true,
      width: 155,
      render: (r: BalanceRow) => (
        <View>
          <Text style={cell}>{r.name}</Text>
          {r.phone ? <Text style={styles.phone}>{r.phone}</Text> : null}
        </View>
      ),
    },
    { key: 'chapter', label: 'Chapter', sortable: true, width: 135 },
    { key: 'balance', label: 'Balance', sortable: true, width: 85, render: (r: BalanceRow) => <Text style={[cell, r.balance < 0 && styles.error]}>{formatRupees(r.balance)}</Text> },
    { key: 'recharged', label: 'Recharged', sortable: true, width: 95, render: (r: BalanceRow) => <Text style={cell}>{formatRupees(r.recharged)}</Text> },
    { key: 'fees', label: 'Event fees', sortable: true, width: 95, render: (r: BalanceRow) => <Text style={cell}>{formatRupees(r.fees)}</Text> },
    { key: 'expenses', label: 'Expenses', sortable: true, width: 90, render: (r: BalanceRow) => <Text style={cell}>{formatRupees(r.expenses)}</Text> },
    { key: 'status', label: 'Status', sortable: true, width: 95, render: (r: BalanceRow) => <Text style={[cell, r.status === 'Locked' && styles.error]}>{r.status}</Text> },
    { key: 'note', label: 'Note', width: 85, render: noteCell },
    {
      key: 'actions',
      label: 'Actions',
      width: 135,
      render: (r: BalanceRow) => (
        <View style={styles.stacked}>
          <Button title="Transactions" size="sm" variant="outline" onPress={() => setOpenUid(r.uid)} />
          <Button title="Edit" size="sm" variant="outline" onPress={() => startNote(r.uid, MEMBER_NOTE, `Note on ${r.name}`, r.note)} />
        </View>
      ),
    },
  ];

  if (!isGlobalAdmin) {
    return (
      <AdminLayout title="Wallets" activeScreen="AdminWallet">
        <Text style={cell}>Only main admins can see wallets.</Text>
      </AdminLayout>
    );
  }

  const filterBar = (
    <AdminTimeFilterBar
      value={timeFilter}
      onChange={setTimeFilter}
      customStart={customStart}
      customEnd={customEnd}
      onCustomStartChange={setCustomStart}
      onCustomEndChange={setCustomEnd}
    />
  );

  return (
    <AdminLayout title="Wallets" activeScreen="AdminWallet">
      <AdminTabFilter
        tabs={[
          { key: 'financial', label: 'Income - Expense' },
          { key: 'requests', label: 'Top-up requests', count: pending },
          { key: 'balances', label: 'Financial ledger' },
        ]}
        activeKey={tab}
        onSelect={setTab}
      />
      {tab === 'financial' ? (
        <AdminFinancialLedger members={members} range={range} filterBar={filterBar} />
      ) : (
        <>
          <View style={styles.cards}>
            {tab === 'requests' ? (
              <>
                <AdminKPICard title="Top-up requests" value={topUps.length} icon="list" />
                <AdminKPICard title="Waiting for approval" value={`${pending} (${formatRupees(requested('pending'))})`} icon="hourglass" iconColor={colors.secondary} iconBg={colors.secondaryFaded} />
                <AdminKPICard title="Approved amount" value={formatRupees(requested('approved'))} icon="checkmark-circle" iconColor={colors.success} iconBg={colors.successLight} />
                <AdminKPICard title="Rejected amount" value={formatRupees(requested('rejected'))} icon="close-circle" iconColor={colors.error} iconBg={colors.errorLight} />
              </>
            ) : (
              <>
                <AdminKPICard title="Total balance" value={formatRupees(sumOf((r) => r.balance))} icon="wallet" />
                <AdminKPICard
                  title="Negative balance"
                  value={`${sumOf((r) => Number(r.balance < 0))} (${formatRupees(sumOf((r) => Math.min(r.balance, 0)))})`}
                  icon="alert-circle"
                  iconColor={colors.error}
                  iconBg={colors.errorLight}
                />
              </>
            )}
          </View>
          <Button
            title="Export Excel"
            icon="download-outline"
            variant="outline"
            disabled={!(tab === 'requests' ? topUps : shown).length}
            onPress={tab === 'requests' ? exportRequests : exportBalances}
            style={styles.export}
          />
          {filterBar}
          {tab === 'requests' ? (
            <AdminDataTable
              key="requests"
              columns={requestColumns}
              data={topUps}
              keyExtractor={(r) => `${r.uid}/${r.id}`}
              loading={loading}
              emptyMessage="No top-up requests"
            />
          ) : (
            <>
              <AdminFormField label="Find a member" value={search} onChangeText={setSearch} placeholder="Name, phone or chapter" icon="search-outline" />
              <AdminDataTable
                key="balances"
                columns={balanceColumns}
                data={shown}
                keyExtractor={(r) => r.uid}
                loading={loading}
                emptyMessage="No members found"
              />
            </>
          )}
        </>
      )}

      <AdminModal
        visible={!!review}
        title={review?.approve ? 'Approve top-up' : 'Reject top-up'}
        message={review
          ? review.approve
            ? `Add ${formatRupees(review.row.amount)} to ${review.row.name}'s wallet? This cannot be undone.`
            : `Reject ${formatRupees(review.row.amount)} from ${review.row.name}?`
          : undefined}
        confirmLabel={busy ? 'Saving...' : review?.approve ? 'Approve' : 'Reject'}
        confirmColor={review?.approve ? colors.success : colors.error}
        onConfirm={confirmReview}
        onCancel={() => { if (!busy) setReview(null); }}
      >
        {review?.row.proofUrl ? (
          <Image source={{ uri: review.row.proofUrl }} style={styles.proof} resizeMode="contain" accessibilityLabel="Payment proof" />
        ) : null}
        {review && !review.approve ? <AdminFormField label="Reason (shown to the member)" value={reason} onChangeText={setReason} /> : null}
        {error ? <Text style={[cell, styles.error]}>{error}</Text> : null}
      </AdminModal>

      <AdminModal
        visible={!!noteFor}
        title={noteFor?.title ?? ''}
        confirmLabel={busy ? 'Saving...' : 'Save'}
        onConfirm={saveNote}
        onCancel={() => { if (!busy) setNoteFor(null); }}
      >
        <AdminFormField label="Note or description (only main admins see this)" value={noteText} onChangeText={setNoteText} multiline numberOfLines={4} />
        {error ? <Text style={[cell, styles.error]}>{error}</Text> : null}
      </AdminModal>

      <AdminModal
        visible={!!opened}
        title={opened ? `${opened.name}: ${formatRupees(opened.balance)}` : ''}
        confirmLabel="Close"
        onConfirm={() => setOpenUid(null)}
        onCancel={() => setOpenUid(null)}
      >
        <ScrollView style={styles.history}>
          <TransactionList wallet={opened?.wallet ?? null} />
        </ScrollView>
      </AdminModal>
    </AdminLayout>
  );
};

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: spacing.sm },
  phone: { ...typography.caption, color: colors.textSecondary },
  stacked: { alignItems: 'flex-start', gap: spacing.xs },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: ADMIN_LAYOUT.elementGap, marginBottom: ADMIN_LAYOUT.elementGap },
  export: { alignSelf: 'flex-start', marginBottom: ADMIN_LAYOUT.elementGap },
  thumb: { width: 48, height: 48, borderRadius: borderRadius.sm, backgroundColor: colors.surfaceVariant },
  proof: { width: '100%', height: 280, marginBottom: spacing.md, backgroundColor: colors.surfaceVariant },
  history: { maxHeight: 400 },
  error: { color: colors.error, fontWeight: '600' },
});

export default AdminWalletScreen;
