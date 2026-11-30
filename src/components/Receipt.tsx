import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';

import { colors } from '../theme/colors';
import { fontFamily } from '../theme/typography';

// A bar tab printed on paper: item lines on top, totals below a rule.
// Used for "More stats" on posts, and later for the live tab and the recap.

type ReceiptProps = {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

export const Receipt = ({ children, style }: ReceiptProps) => (
  <View style={[styles.receipt, style]}>{children}</View>
);

type ReceiptHeadingProps = {
  title: string;
  trailing?: string;
  badge?: React.ReactNode;
};

// A section inside the receipt, such as one stop on a crawl.
export const ReceiptHeading = ({ title, trailing, badge }: ReceiptHeadingProps) => (
  <View style={styles.heading}>
    {badge}
    <Text style={styles.headingText} numberOfLines={1}>{title}</Text>
    {trailing ? <Text style={styles.headingTrailing}>{trailing}</Text> : null}
  </View>
);

type ReceiptLineProps = {
  text: string;
  children?: React.ReactNode;
};

// One item on the tab, such as "2 x Pilsner (50cl)", with an optional badge.
export const ReceiptLine = ({ text, children }: ReceiptLineProps) => (
  <View style={styles.line}>
    <Text style={styles.lineText}>{text}</Text>
    {children}
  </View>
);

export const ReceiptNote = ({ text }: { text: string }) => (
  <Text style={styles.note}>{text}</Text>
);

export const ReceiptRule = () => <View style={styles.rule} />;

type ReceiptRowProps = {
  label: string;
  value: string | number;
  hint?: string | null;
  // 'text' for a status in words instead of a number.
  variant?: 'number' | 'text';
};

// A total: label on the left, number on the right, numbers lined up.
export const ReceiptRow = ({ label, value, hint, variant = 'number' }: ReceiptRowProps) => (
  <View style={styles.rowWrap}>
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={variant === 'text' ? styles.rowStatus : styles.rowValue}>{value}</Text>
    </View>
    {hint ? <Text style={styles.rowHint} numberOfLines={2}>{hint}</Text> : null}
  </View>
);

const styles = StyleSheet.create({
  receipt: {
    backgroundColor: colors.paper,
    borderRadius: 6,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 6,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  headingText: {
    flex: 1,
    minWidth: 0,
    color: colors.paperInk,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 14,
    lineHeight: 19,
  },
  headingTrailing: {
    color: colors.paperMuted,
    fontFamily: fontFamily.body,
    fontSize: 13,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  lineText: {
    flex: 1,
    minWidth: 0,
    color: colors.paperInk,
    fontFamily: fontFamily.body,
    fontSize: 14,
    lineHeight: 20,
  },
  note: {
    color: colors.paperMuted,
    fontFamily: fontFamily.body,
    fontStyle: 'italic',
    fontSize: 13,
    lineHeight: 18,
  },
  rule: {
    height: 1,
    marginVertical: 4,
    backgroundColor: 'rgba(42, 33, 25, 0.22)',
  },
  rowWrap: {
    gap: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  rowLabel: {
    color: colors.paperMuted,
    fontFamily: fontFamily.bodyMedium,
    fontSize: 14,
    lineHeight: 20,
  },
  rowValue: {
    color: colors.paperInk,
    fontFamily: fontFamily.displayNumber,
    fontSize: 20,
    lineHeight: 22,
    fontVariant: ['tabular-nums'],
  },
  rowStatus: {
    flexShrink: 1,
    color: colors.paperInk,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'right',
  },
  rowHint: {
    color: colors.paperMuted,
    fontFamily: fontFamily.body,
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'right',
  },
});
