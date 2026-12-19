import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button } from './Button';
import { useDirectory } from '../../hooks/useMemberData';
import { useAuthStore } from '../../stores/authStore';
import { setMemberBlocked, submitReport } from '../../services/moderation';
import { borderRadius, colors, spacing, typography } from '../../theme';
import type { ContentReport } from '../../types';

interface Props extends Pick<ContentReport, 'targetType' | 'targetId' | 'targetUid' | 'targetName'> {
  onBlocked?: () => void;
}

const REASONS = ['Spam or misleading', 'Offensive or abusive', 'Harassment', 'False information', 'Something else'];
const FAILED = 'Something went wrong. Please try again.';

const ReportBlockModal: React.FC<Props & { onClose: () => void }> = ({ onClose, onBlocked, ...target }) => {
  const { items: members } = useDirectory();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState('');

  const handleReport = async (reason: string) => {
    setBusy(true);
    try {
      await submitReport({ ...target, reason }, members);
      setMessage('Thank you. An admin will review this.');
      setDone(true);
    } catch {
      setMessage(FAILED);
    } finally {
      setBusy(false);
    }
  };

  const handleBlock = async () => {
    setBusy(true);
    try {
      await setMemberBlocked(target.targetUid, target.targetName || 'Member');
      onClose();
      onBlocked?.();
    } catch {
      setBusy(false);
      setMessage(FAILED);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable style={styles.card} onPress={() => {}}>
          <Text style={styles.title}>Report {target.targetType === 'ask' ? 'this ask' : target.targetName}</Text>
          {message ? <Text style={styles.text}>{message}</Text> : null}
          {!done && REASONS.map((reason) => (
            <TouchableOpacity
              key={reason}
              style={styles.row}
              disabled={busy}
              accessibilityRole="button"
              onPress={() => handleReport(reason)}
            >
              <Text style={styles.rowText}>{reason}</Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </TouchableOpacity>
          ))}
          <Text style={styles.text}>
            Blocking hides this member and their asks from you. You can unblock them in Settings.
          </Text>
          <Button title={`Block ${target.targetName || 'member'}`} variant="danger" onPress={handleBlock} disabled={busy} fullWidth />
          <Button title={done ? 'Done' : 'Cancel'} variant="ghost" onPress={onClose} fullWidth />
        </Pressable>
      </Pressable>
    </Modal>
  );
};

/** "..." button to report an ask or a member, or block the member. Hidden on my own content. */
export const ReportBlockButton: React.FC<Props> = (props) => {
  const myUid = useAuthStore((s) => s.user?.uid);
  const [open, setOpen] = useState(false);
  if (!props.targetUid || props.targetUid === myUid) return null;
  return (
    <>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={`Report or block ${props.targetName}`}
      >
        <Ionicons name="ellipsis-horizontal" size={20} color={colors.textTertiary} />
      </TouchableOpacity>
      {open ? <ReportBlockModal {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: spacing.lg },
  card: { width: '100%', maxWidth: 420, backgroundColor: colors.surface, borderRadius: borderRadius.lg, padding: spacing.xl, gap: spacing.sm },
  title: { ...typography.h3, color: colors.text },
  text: { ...typography.bodySmall, color: colors.textSecondary, marginVertical: spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  rowText: { ...typography.body, color: colors.text },
});
