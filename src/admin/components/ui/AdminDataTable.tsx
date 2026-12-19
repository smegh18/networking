import React, { useState, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography, spacing, borderRadius, shadows } from '../../../theme';

interface Column<T> {
  key: string;
  label: string;
  sortable?: boolean;
  width?: number;
  render?: (item: T) => React.ReactNode;
}

interface AdminDataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  keyExtractor: (item: T) => string;
  loading?: boolean;
  emptyMessage?: string;
  pageSize?: number;
  actions?: (item: T) => React.ReactNode;
  /** When provided, rows become clickable and invoke this callback */
  onRowPress?: (item: T) => void;
  /** When false, all rows are shown and pagination is hidden */
  paginate?: boolean;
  /** Stretch table to full container width (at least column sum) */
  fullWidth?: boolean;
  /** Initial column key to sort by */
  initialSortKey?: string;
  /** Initial sort direction: true for ascending (A-Z, 0-9), false for descending (Z-A, 9-0) */
  initialSortAsc?: boolean;
}

export function AdminDataTable<T>({
  columns,
  data,
  keyExtractor,
  loading = false,
  emptyMessage = 'No data found',
  pageSize = 10,
  actions,
  onRowPress,
  paginate = true,
  fullWidth = false,
  initialSortKey,
  initialSortAsc = true,
}: AdminDataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(initialSortKey ?? null);
  const [sortAsc, setSortAsc] = useState(initialSortAsc);
  const [page, setPage] = useState(0);

  const actionsColumnWidth = fullWidth ? 180 : 120;

  const totalTableWidth = useMemo(() => {
    const colCount = columns.length + (actions ? 1 : 0);
    const sumWidths =
      columns.reduce((acc, c) => acc + (c.width ?? 150), 0) + (actions ? actionsColumnWidth : 0);
    return sumWidths + (colCount - 1) * COLUMN_GAP;
  }, [columns, actions, actionsColumnWidth]);

  const sortedData = useMemo(() => {
    if (!sortKey) return data;
    return [...data].sort((a, b) => {
      const aVal = (a as any)[sortKey] ?? '';
      const bVal = (b as any)[sortKey] ?? '';
      if (typeof aVal === 'number' || typeof bVal === 'number') {
        const numA = Number(aVal) || 0;
        const numB = Number(bVal) || 0;
        return sortAsc ? numA - numB : numB - numA;
      }
      if (typeof aVal === 'string') {
        return sortAsc ? aVal.localeCompare(String(bVal)) : String(bVal).localeCompare(aVal);
      }
      return sortAsc ? aVal - bVal : bVal - aVal;
    });
  }, [data, sortKey, sortAsc]);

  const effectivePageSize = paginate ? pageSize : Math.max(sortedData.length, 1);
  const totalPages = Math.ceil(sortedData.length / effectivePageSize);
  const currentPage = Math.min(page, Math.max(0, totalPages - 1));
  const pagedData = paginate
    ? sortedData.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
    : sortedData;

  const tableMinWidth = fullWidth
    ? ('100%' as const)
    : Math.max(totalTableWidth, 720);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
    setPage(0);
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={[styles.tableCard, { minWidth: tableMinWidth, width: fullWidth ? '100%' : undefined }]}>
          {/* Header */}
          <View style={styles.headerRow}>
            {columns.map((col) => (
              <TouchableOpacity
                key={col.key}
                style={[styles.headerCell, col.width ? { width: col.width } : { flex: 1, minWidth: 120 }]}
                onPress={() => col.sortable && handleSort(col.key)}
                disabled={!col.sortable}
                activeOpacity={col.sortable ? 0.7 : 1}
              >
                <Text style={styles.headerText}>{col.label}</Text>
                {col.sortable && sortKey === col.key && (
                  <Ionicons
                    name={sortAsc ? 'chevron-up' : 'chevron-down'}
                    size={14}
                    color={colors.primary}
                    style={{ marginLeft: 4 }}
                  />
                )}
              </TouchableOpacity>
            ))}
            {actions && (
              <View style={[styles.headerCell, { width: actionsColumnWidth }]}>
                <Text style={styles.headerText}>Actions</Text>
              </View>
            )}
          </View>

          {/* Rows */}
          {pagedData.length === 0 ? (
            <View style={styles.emptyRow}>
              <Text style={styles.emptyText}>{emptyMessage}</Text>
            </View>
          ) : (
            pagedData.map((item, index) => {
              const RowWrapper = onRowPress ? TouchableOpacity : View;
              const rowProps = onRowPress
                ? { onPress: () => onRowPress(item), activeOpacity: 0.7 }
                : {};
              return (
              <RowWrapper
                key={keyExtractor(item)}
                style={[styles.dataRow, index % 2 === 0 && styles.dataRowAlt]}
                {...rowProps}
              >
                {columns.map((col) => (
                  <View
                    key={col.key}
                    style={[styles.dataCell, col.width ? { width: col.width } : { flex: 1, minWidth: 120 }]}
                  >
                    {col.render ? (
                      col.render(item)
                    ) : (
                      <Text style={styles.cellText} numberOfLines={1}>
                        {String((item as any)[col.key] ?? '—')}
                      </Text>
                    )}
                  </View>
                ))}
                {actions && (
                  <View style={[styles.dataCell, { width: actionsColumnWidth }]}>
                    {actions(item)}
                  </View>
                )}
              </RowWrapper>
            );
            })
          )}
        </View>
      </ScrollView>

      {/* Pagination */}
      {paginate && totalPages > 1 && (
        <View style={[styles.pagination, styles.tableCard, styles.paginationCard, { width: '100%' }]}>
          <Text style={styles.pageInfo}>
            {currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, sortedData.length)} of{' '}
            {sortedData.length}
          </Text>
          <View style={styles.pageButtons}>
            <TouchableOpacity
              style={[styles.pageButton, currentPage === 0 && styles.pageButtonDisabled]}
              onPress={() => setPage(Math.max(0, currentPage - 1))}
              disabled={currentPage === 0}
            >
              <Ionicons name="chevron-back" size={18} color={currentPage === 0 ? colors.textTertiary : colors.primary} />
            </TouchableOpacity>
            <Text style={styles.pageNumber}>
              {currentPage + 1} / {totalPages}
            </Text>
            <TouchableOpacity
              style={[styles.pageButton, currentPage >= totalPages - 1 && styles.pageButtonDisabled]}
              onPress={() => setPage(Math.min(totalPages - 1, currentPage + 1))}
              disabled={currentPage >= totalPages - 1}
            >
              <Ionicons name="chevron-forward" size={18} color={currentPage >= totalPages - 1 ? colors.textTertiary : colors.primary} />
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
}

const COLUMN_GAP = 16;

const styles = StyleSheet.create({
  container: {
    width: '100%',
    minWidth: 0,
  },
  tableCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.borderLight,
    overflow: 'hidden',
    ...shadows.sm,
  },
  loadingContainer: {
    padding: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceVariant,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: COLUMN_GAP,
  },
  headerCell: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  headerText: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    fontSize: 11,
    lineHeight: 15,
    flexShrink: 1,
  },
  dataRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
    gap: COLUMN_GAP,
  },
  dataRowAlt: {
    backgroundColor: colors.background,
  },
  dataCell: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    justifyContent: 'center',
  },
  cellText: {
    ...typography.bodySmall,
    color: colors.text,
  },
  emptyRow: {
    padding: spacing['2xl'],
    alignItems: 'center',
  },
  emptyText: {
    ...typography.body,
    color: colors.textTertiary,
  },
  pagination: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  paginationCard: {
    marginTop: spacing.sm,
  },
  pageInfo: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  pageButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  pageButton: {
    width: 32,
    height: 32,
    borderRadius: borderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceVariant,
  },
  pageButtonDisabled: {
    opacity: 0.4,
  },
  pageNumber: {
    ...typography.captionMedium,
    color: colors.text,
    minWidth: 50,
    textAlign: 'center',
  },
});
