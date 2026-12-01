import React, { useEffect, useRef } from 'react';
import { Platform, StyleSheet, Text } from 'react-native';
import { colors, typography } from '../../../theme';

/**
 * One-line text that shows its full value as a hover tooltip on web.
 * react-native-web drops a `title` prop, so the attribute is set on the rendered element.
 */
export function AdminTooltipText({ text }: { text: string }) {
  const ref = useRef<Text>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    (ref.current as unknown as HTMLElement | null)?.setAttribute?.('title', text);
  }, [text]);
  return (
    <Text ref={ref} style={styles.text} numberOfLines={1}>
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  text: {
    ...typography.bodySmall,
    color: colors.text,
  },
});
