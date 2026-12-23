import React, { useMemo, useState } from 'react';
import { Image, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AdminDataTable } from './AdminDataTable';
import { AdminDatePickerField } from './AdminDatePickerField';
import { AdminFormField } from './AdminFormField';
import { AdminImageUpload } from './AdminImageUpload';
import { AdminModal } from './AdminModal';
import { AdminSearchableDropdown } from './AdminSearchableDropdown';
import { Button } from '../../../components/ui/Button';
import { Chip } from '../../../components/ui/Chip';
import { useAdminAuth } from '../../hooks/useAdminAuth';
import { useRealtimeCollection } from '../../../hooks/useRealtimeData';
import { createCollectionItem, updateRecord } from '../../../services/firebase/realtimeDb';
import { uploadPaymentProof } from '../../../services/firebase/storage';
import { addMemberEntry, formatRupees, METHOD_LABELS } from '../../../services/firebase/wallet';
import { formatLocalDate, isWithinTimeRange, parseLocalDate, type TimeRange } from '../../utils/timeFilter';
import { EVENT_TYPES } from '../../../utils/constants';
import { downloadExcelSpreadsheet } from '../../../utils/excelExport';
import { ADMIN_LAYOUT } from '../../constants/layout';
import { borderRadius, colors, spacing, typography } from '../../../theme';
import type { LedgerEntry, TopUpMethod } from '../../../types';

type Member = { uid: string; name: string; phone: string; chapter: string };
type EntryRow = LedgerEntry & { id: string; net: number };
type Form = {
  id: string | null;
  /** Id for a new entry that changes wallets; the same one is sent again if saving is retried. */
  newId: string;
  credited: boolean;
  type: LedgerEntry['type'];
  category: string;
  memberIds: string[];
  method: TopUpMethod;
  amount: string;
  date: string;
  proof: string;
  remarks: string;
};

const MEMBER_BALANCE = 'member_balance';
const MEMBER_EXPENSE = 'member_expense';
const isMemberCategory = (key?: string) => key === MEMBER_BALANCE || key === MEMBER_EXPENSE;
// Same keys as the financialLedger rule in scripts/build-rules.js.
const CATEGORIES: Record<LedgerEntry['type'], { key: string; label: string }[]> = {
  income: [
    { key: MEMBER_BALANCE, label: 'Member balance' },
    { key: 'sponsorship', label: 'Sponsorship' },
    { key: 'advertisement', label: 'Advertisement' },
  ],
  expense: [
    ...Object.entries(EVENT_TYPES).map(([key, { label }]) => ({ key: key as string, label: label as string })),
    { key: MEMBER_EXPENSE, label: 'Member expense' },
    { key: 'others', label: 'Others' },
  ],
};
const METHODS = Object.entries(METHOD_LABELS) as [TopUpMethod, string][];

const cell = { ...typography.bodySmall, color: colors.text };
const round = (n: number) => Math.round(n * 100) / 100;
const sum = (entries: LedgerEntry[]) => round(entries.reduce((s, e) => s + e.amount, 0));
const categoryLabel = (e: LedgerEntry) => CATEGORIES[e.type].find((c) => c.key === e.category)?.label ?? e.category;

/** All entries, oldest first, each with the net after it. */
function withNet(entries: (LedgerEntry & { id: string })[]): EntryRow[] {
  let net = 0;
  return [...entries]
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
    .map((e) => ({ ...e, net: (net = round(net + (e.type === 'income' ? e.amount : -e.amount))) }));
}

/** The admins' own account book (financialLedger/{id}). Member balance income and member expenses also change the members' wallets. */
export const AdminFinancialLedger: React.FC<{ members: Member[]; range: TimeRange; filterBar: React.ReactNode }> = ({
  members,
  range,
  filterBar,
}) => {
  const { user } = useAdminAuth();
  const { items, loading } = useRealtimeCollection<LedgerEntry & { id: string }>('financialLedger');
  const [form, setForm] = useState<Form | null>(null);
  const [deleting, setDeleting] = useState<EntryRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const nameByUid = useMemo(() => new Map(members.map((m) => [m.uid, m.name])), [members]);
  const nameOf = (uid: string) => nameByUid.get(uid) ?? 'Deleted member';
  // Newest first; `net` still counts everything before the chosen period.
  const entries = useMemo(
    () => withNet(items.filter((e) => !e.deletedAt)).filter((e) => isWithinTimeRange(e.date, range)).reverse(),
    [items, range],
  );
  const archived = useMemo(
    () => items
      .filter((e) => e.deletedAt && isWithinTimeRange(e.date, range))
      .sort((a, b) => b.deletedAt!.localeCompare(a.deletedAt!))
      .map((e) => ({ ...e, net: 0 })),
    [items, range],
  );
  const incomeTotal = sum(entries.filter((e) => e.type === 'income'));
  const expenseTotal = sum(entries.filter((e) => e.type === 'expense'));
  const net = round(incomeTotal - expenseTotal);

  const memberOptions = useMemo(
    () => members
      .map((m) => ({ key: m.uid, label: [m.name, m.phone, m.chapter].filter(Boolean).join(' · ') }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    [members],
  );

  const startEntry = (type: LedgerEntry['type'], entry?: EntryRow) => {
    const memberIds = Object.keys(entry?.memberIds ?? {});
    setError('');
    setForm({
      id: entry?.id ?? null,
      newId: `${Date.now()}${Math.random().toString(36).slice(2)}`,
      credited: !!entry?.credited,
      type,
      category: entry?.category ?? '',
      memberIds,
      method: entry?.method ?? 'upi',
      amount: entry ? String(round(entry.amount / (memberIds.length || 1))) : '',
      date: entry?.date ?? formatLocalDate(new Date()),
      proof: entry?.proofUrl ?? '',
      remarks: entry?.remarks ?? '',
    });
  };

  const run = async (action: () => Promise<unknown>, done: () => void) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
      done();
    } catch (e) {
      const { code, message } = e as { code?: string; message?: string };
      const readable = /upload/i.test(message ?? '') || /invalid-argument|failed-precondition|permission-denied/.test(code ?? '');
      setError(readable && message ? message : 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const forMembers = isMemberCategory(form?.category);
  // Already in the wallets: only date, proof and remarks can change.
  const locked = forMembers && !!form?.id;
  // For these the typed amount is per member; the entry stores the total.
  const formTotal = form ? round(round(Number(form.amount)) * (forMembers ? form.memberIds.length : 1)) : 0;

  const saveEntry = () => {
    if (!form || !user) return;
    if (!form.category) return setError('Choose a category.');
    if (forMembers && !form.memberIds.length) return setError('Select at least one member.');
    if (!(formTotal > 0)) return setError('Enter a valid amount.');
    if (!parseLocalDate(form.date)) return setError('Choose a date.');
    return run(
      async () => {
        const proofUrl = form.proof && !form.proof.startsWith('https://') ? await uploadPaymentProof(user.uid, form.proof) : form.proof;
        const remarks = form.remarks.trim().slice(0, 500);
        const now = new Date().toISOString();
        if (locked) {
          return updateRecord(`financialLedger/${form.id}`, { date: form.date, proofUrl: proofUrl || null, remarks, updatedAt: now, updatedBy: user.uid });
        }
        if (forMembers) {
          return addMemberEntry(form.type, {
            id: form.newId,
            memberIds: form.memberIds,
            amount: round(Number(form.amount)),
            method: form.method,
            date: form.date,
            remarks,
            ...(proofUrl ? { proofUrl } : {}),
          });
        }
        const entry = {
          type: form.type,
          category: form.category,
          method: form.method,
          amount: formTotal,
          date: form.date,
          proofUrl: proofUrl || null, // null clears it when an edit removes the proof
          remarks,
        };
        if (form.id) return updateRecord(`financialLedger/${form.id}`, { ...entry, updatedAt: now, updatedBy: user.uid });
        return createCollectionItem('financialLedger', { ...entry, createdAt: now, createdBy: user.uid });
      },
      () => setForm(null),
    );
  };

  // Entries as listed, then the balance sheet; summed here because the sheet is by category.
  const exportExcel = () => {
    const line = (label: string, income: number | '', expense: number | '', balance: number | '' = '') => ['', label, '', '', '', '', income, expense, balance];
    const headers = ['Date', 'Category', 'Members', 'Mode', 'Remarks', 'Proof', 'Income', 'Expense', 'Balance'];
    const byCategory = (type: LedgerEntry['type'], key: string) => sum(entries.filter((e) => e.type === type && e.category === key));
    return downloadExcelSpreadsheet<(string | number)[]>({
      sheetName: 'Income - Expense',
      title: 'Income - Expense',
      filename: `income_expense_${formatLocalDate(new Date())}`,
      columns: headers.map((header, i) => ({ header, key: header, getValue: (r) => r[i] })),
      data: [
        ...entries.map((e) => [
          parseLocalDate(e.date)?.toLocaleDateString('en-IN') ?? e.date,
          categoryLabel(e),
          Object.keys(e.memberIds ?? {}).map(nameOf).join(', '),
          METHOD_LABELS[e.method],
          e.remarks || '',
          e.proofUrl || '',
          e.type === 'income' ? e.amount : '',
          e.type === 'expense' ? e.amount : '',
          e.net,
        ]),
        line('', '', ''),
        line('BALANCE SHEET', '', ''),
        ...CATEGORIES.income.map((c) => line(c.label, byCategory('income', c.key), '')),
        ...CATEGORIES.expense.map((c) => line(c.label, '', byCategory('expense', c.key))),
        line('Total', incomeTotal, expenseTotal),
        line('Net (income − expenses)', '', '', net),
      ],
      includeSummaryRow: false,
    });
  };

  const money = (n: number, color?: string) => <Text style={[cell, color ? { color } : null]}>{formatRupees(n)}</Text>;

  const columns = [
    { key: 'date', label: 'Date', width: 110, render: (e: EntryRow) => <Text style={cell}>{parseLocalDate(e.date)?.toLocaleDateString('en-IN') ?? e.date}</Text> },
    {
      key: 'category',
      label: 'Category',
      width: 155,
      render: (e: EntryRow) => {
        const uids = Object.keys(e.memberIds ?? {});
        return (
          <View>
            <Text style={cell}>{categoryLabel(e)}</Text>
            {uids.length ? (
              <Text style={styles.sub}>
                {uids.map(nameOf).join(', ')}{uids.length > 1 ? ` (${formatRupees(round(e.amount / uids.length))} each)` : ''}
              </Text>
            ) : null}
            {e.category === MEMBER_BALANCE && !e.credited ? <Text style={[styles.sub, { color: colors.error }]}>Not added to wallet</Text> : null}
          </View>
        );
      },
    },
    { key: 'method', label: 'Mode', width: 95, render: (e: EntryRow) => <Text style={cell}>{METHOD_LABELS[e.method]}</Text> },
    { key: 'remarks', label: 'Remarks', width: 130, render: (e: EntryRow) => <Text style={cell}>{e.remarks || '—'}</Text> },
    {
      key: 'proof',
      label: 'Proof',
      width: 75,
      render: (e: EntryRow) => (e.proofUrl ? (
        <TouchableOpacity onPress={() => Linking.openURL(e.proofUrl!)} accessibilityLabel="Open proof">
          <Image source={{ uri: e.proofUrl }} style={styles.thumb} />
        </TouchableOpacity>
      ) : <Text style={cell}>None</Text>),
    },
    { key: 'income', label: 'Income', width: 95, render: (e: EntryRow) => (e.type === 'income' ? money(e.amount, colors.success) : null) },
    { key: 'expense', label: 'Expense', width: 95, render: (e: EntryRow) => (e.type === 'expense' ? money(e.amount, colors.error) : null) },
    { key: 'net', label: 'Balance', width: 100, render: (e: EntryRow) => money(e.net, e.net < 0 ? colors.error : undefined) },
    {
      key: 'actions',
      label: 'Actions',
      width: 105,
      render: (e: EntryRow) => (
        <View style={styles.actions}>
          <Button title="Edit" size="sm" variant="outline" onPress={() => startEntry(e.type, e)} />
          <Button title="Delete" size="sm" variant="danger" onPress={() => { setError(''); setDeleting(e); }} />
        </View>
      ),
    },
  ];
  const archiveColumns = [
    ...columns.filter((c) => c.key !== 'net' && c.key !== 'actions'),
    { key: 'deletedAt', label: 'Deleted on', width: 110, render: (e: EntryRow) => <Text style={cell}>{new Date(e.deletedAt!).toLocaleDateString('en-IN')}</Text> },
  ];

  const side = (type: LedgerEntry['type'], title: string, total: number, color: string) => (
    <View style={styles.side}>
      <Text style={styles.sideTitle}>{title}</Text>
      {CATEGORIES[type].map((c) => (
        <View key={c.key} style={styles.line}>
          <Text style={cell}>{c.label}</Text>
          {money(sum(entries.filter((e) => e.type === type && e.category === c.key)))}
        </View>
      ))}
      <View style={[styles.line, styles.totalLine]}>
        <Text style={styles.total}>Total {title.toLowerCase()}</Text>
        <Text style={[styles.total, { color }]}>{formatRupees(total)}</Text>
      </View>
    </View>
  );

  return (
    <>
      <View style={[styles.row, styles.buttons]}>
        <Button title="Add income" icon="add" onPress={() => startEntry('income')} />
        <Button title="Add expense" icon="remove" variant="outline" onPress={() => startEntry('expense')} />
        <Button title="Export Excel" icon="download-outline" variant="outline" disabled={!entries.length} onPress={exportExcel} />
      </View>
      {filterBar}

      <View style={styles.sheet}>
        <Text style={styles.sheetTitle}>Balance sheet</Text>
        <View style={styles.sides}>
          {side('income', 'Income', incomeTotal, colors.success)}
          {side('expense', 'Expenses', expenseTotal, colors.error)}
        </View>
        <View style={[styles.line, styles.netLine]}>
          <Text style={styles.sheetTitle}>Net (income − expenses)</Text>
          <Text style={[styles.sheetTitle, net < 0 && { color: colors.error }]}>{formatRupees(net)}</Text>
        </View>
      </View>

      <AdminDataTable columns={columns} data={entries} keyExtractor={(e) => e.id} loading={loading} emptyMessage="No income or expenses in this period" />

      <Text style={[styles.sheetTitle, styles.archiveTitle]}>Archive</Text>
      <Text style={styles.hint}>Deleted entries. They are not counted in the balance sheet.</Text>
      <AdminDataTable columns={archiveColumns} data={archived} keyExtractor={(e) => e.id} loading={loading} emptyMessage="No deleted entries in this period" />

      <AdminModal
        visible={!!form}
        title={`${form?.id ? 'Edit' : 'Add'} ${form?.type ?? ''}`}
        confirmLabel={busy ? 'Saving...' : 'Save'}
        onConfirm={saveEntry}
        onCancel={() => { if (!busy) setForm(null); }}
        maxWidth={560}
      >
        {form ? (
          <ScrollView style={styles.form} keyboardShouldPersistTaps="handled">
            {locked ? (
              <Text style={styles.hint}>
                {form.credited
                  ? `${formatRupees(formTotal)} was ${form.type === 'income' ? 'added to' : 'deducted from'} ${form.memberIds.length === 1 ? `${nameOf(form.memberIds[0])}'s wallet` : `${form.memberIds.length} members' wallets`}. The members and amount can't be changed now.`
                  : 'This older entry was not added to any wallet. To credit the members, delete it and add it again.'}
              </Text>
            ) : (
              <>
                <Text style={styles.label}>Category</Text>
                <View style={[styles.row, styles.wrap]}>
                  {CATEGORIES[form.type].filter((c) => !form.id || !isMemberCategory(c.key)).map((c) => (
                    <Chip key={c.key} label={c.label} selected={form.category === c.key} onPress={() => setForm({ ...form, category: c.key })} />
                  ))}
                </View>
                {forMembers ? (
                  <AdminSearchableDropdown
                    label="Members"
                    value=""
                    values={form.memberIds}
                    options={memberOptions}
                    placeholder="Select members"
                    onSelect={(uid) => setForm({
                      ...form,
                      memberIds: form.memberIds.includes(uid) ? form.memberIds.filter((id) => id !== uid) : [...form.memberIds, uid],
                    })}
                  />
                ) : null}
                <Text style={styles.label}>Mode of transaction</Text>
                <View style={[styles.row, styles.wrap]}>
                  {METHODS.map(([key, label]) => (
                    <Chip key={key} label={label} selected={form.method === key} onPress={() => setForm({ ...form, method: key })} />
                  ))}
                </View>
                <AdminFormField
                  label={forMembers ? 'Amount per member (₹)' : 'Amount (₹)'}
                  value={form.amount}
                  onChangeText={(v) => setForm({ ...form, amount: v.replace(/[^\d.]/g, '') })}
                  keyboardType="numeric"
                />
                {forMembers && form.memberIds.length > 1 && formTotal > 0 ? (
                  <Text style={styles.hint}>Total for {form.memberIds.length} members: {formatRupees(formTotal)}</Text>
                ) : null}
              </>
            )}
            <Text style={styles.label}>Date</Text>
            <View style={styles.field}>
              <AdminDatePickerField value={form.date} onChange={(date) => setForm({ ...form, date })} accessibilityLabel="Entry date" />
            </View>
            <AdminImageUpload
              label="Proof (optional)"
              imageSource={form.proof}
              onImageSelected={(proof) => setForm((f) => f && { ...f, proof })}
              onRemove={() => setForm({ ...form, proof: '' })}
              uploading={busy && !!form.proof && !form.proof.startsWith('https://')}
            />
            <AdminFormField label="Remarks (optional)" value={form.remarks} onChangeText={(remarks) => setForm({ ...form, remarks })} />
            {forMembers && !locked ? (
              <Text style={styles.hint}>
                {form.type === 'income'
                  ? "Saving adds this amount to each member's wallet right away and cannot be undone. Don't add a payment you already approved in Top-up requests."
                  : "Saving deducts this amount from each member's wallet right away and cannot be undone. A balance can go below zero."}
              </Text>
            ) : null}
          </ScrollView>
        ) : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </AdminModal>

      <AdminModal
        visible={!!deleting}
        title="Delete entry"
        message={deleting ? `Delete ${deleting.type} of ${formatRupees(deleting.amount)} (${categoryLabel(deleting)})? It moves to the archive and leaves the balance sheet.${deleting.credited ? ` Members' wallets will not change: they keep this ${deleting.type === 'income' ? 'credit' : 'deduction'}.` : ''}` : undefined}
        confirmLabel={busy ? 'Deleting...' : 'Delete'}
        confirmColor={colors.error}
        onConfirm={() => run(
          () => updateRecord(`financialLedger/${deleting?.id}`, { deletedAt: new Date().toISOString(), deletedBy: user?.uid }),
          () => setDeleting(null),
        )}
        onCancel={() => { if (!busy) setDeleting(null); }}
      >
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </AdminModal>
    </>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm },
  actions: { alignItems: 'flex-start', gap: spacing.xs },
  wrap: { flexWrap: 'wrap', marginBottom: spacing.lg },
  buttons: { flexWrap: 'wrap', marginBottom: ADMIN_LAYOUT.elementGap },
  sheet: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    padding: spacing.lg,
    marginBottom: ADMIN_LAYOUT.elementGap,
  },
  sheetTitle: { ...typography.h4, color: colors.text },
  archiveTitle: { marginTop: spacing['3xl'], marginBottom: spacing.xs },
  sides: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing['3xl'], rowGap: spacing.lg, marginTop: spacing.md },
  side: { flexGrow: 1, flexBasis: 280 },
  sideTitle: { ...typography.bodySmallMedium, color: colors.textSecondary, marginBottom: spacing.xs },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.sm },
  totalLine: { borderTopWidth: 1, borderTopColor: colors.border, marginTop: 'auto' },
  total: { ...typography.bodySmallMedium, color: colors.text },
  netLine: { borderTopWidth: 2, borderTopColor: colors.text, marginTop: spacing.lg, paddingTop: spacing.md, paddingBottom: 0 },
  form: { maxHeight: 480 },
  field: { marginBottom: spacing.lg },
  label: { ...typography.bodySmallMedium, color: colors.text, marginBottom: spacing.sm },
  sub: { ...typography.caption, color: colors.textSecondary },
  thumb: { width: 48, height: 48, borderRadius: borderRadius.sm, backgroundColor: colors.surfaceVariant },
  hint: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.md },
  error: { ...typography.bodySmall, color: colors.error, marginTop: spacing.md },
});
