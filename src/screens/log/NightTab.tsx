import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Minus, Plus, Trash2 } from 'lucide-react-native';

import { Receipt, ReceiptHeading, ReceiptRow, ReceiptRule } from '../../components/Receipt';
import { getBeverageSubmissionStatusLabel } from '../../lib/beverageSubmissions';
import type { NightTotals } from '../../lib/logNight';
import { canDecrementBeerQuantity, getBeerLine, SessionBeer } from '../../lib/sessionBeers';
import { colors } from '../../theme/colors';
import { fontFamily } from '../../theme/typography';

// Danger red darkened enough to read on paper (5:1).
const PAPER_DANGER = '#A8402E';

const formatNumber = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

export const SubmissionStatusChip = ({ status }: { status?: SessionBeer['beverage_submission_status'] }) => {
  const label = getBeverageSubmissionStatusLabel(status);
  if (!label) return null;

  return (
    <View style={styles.submissionStatusChip}>
      <Text style={styles.submissionStatusText}>{label}</Text>
    </View>
  );
};

type NightTabProps = {
  title: string;
  beers: SessionBeer[];
  totals: NightTotals;
  // "1:24" on the publish summary.
  timeOut?: string | null;
  // Summary only, no quantity controls.
  readOnly?: boolean;
  emptyText?: string;
  onIncrement?: (beer: SessionBeer) => void;
  onDecrement?: (beer: SessionBeer) => void;
  onRemove?: (beer: SessionBeer) => void;
};

// Tonight's drinks as a bar tab: one line per drink with its count controls,
// then the totals. The same receipt, read-only, is the publish summary.
export const NightTab = ({
  title,
  beers,
  totals,
  timeOut,
  readOnly = false,
  emptyText = 'Nothing on the tab yet.',
  onIncrement,
  onDecrement,
  onRemove,
}: NightTabProps) => (
  <Receipt>
    <ReceiptHeading title={title} trailing={`${totals.drinks} ${totals.drinks === 1 ? 'drink' : 'drinks'}`} />
    {beers.length === 0 ? (
      <Text style={styles.empty}>{emptyText}</Text>
    ) : beers.map((beer) => (
      <View key={beer.id || `${beer.beer_name}-${beer.consumed_at}`} style={styles.line}>
        <View style={styles.lineText}>
          <Text style={styles.lineName} numberOfLines={1}>{beer.beer_name}</Text>
          <View style={styles.lineMetaRow}>
            <Text style={styles.lineMeta}>{getBeerLine(beer)}</Text>
            <SubmissionStatusChip status={beer.beverage_submission_status} />
          </View>
        </View>
        {readOnly ? null : (
          <View style={styles.beerRowActions}>
            <View style={styles.quantityControls}>
            {/* 44 px to tap; the 30 px circles match the post editor's stepper. */}
            <TouchableOpacity
              style={styles.touchTarget}
              onPress={() => onDecrement?.(beer)}
              disabled={!canDecrementBeerQuantity(beer)}
              accessibilityRole="button"
              accessibilityLabel={`Remove one ${beer.beer_name}`}
              accessibilityState={{ disabled: !canDecrementBeerQuantity(beer) }}
            >
              <View style={[styles.quantityButton, canDecrementBeerQuantity(beer) ? null : styles.quantityButtonDisabled]}>
                <Minus color={canDecrementBeerQuantity(beer) ? colors.paperInk : colors.paperMuted} size={15} />
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.touchTarget}
              onPress={() => onIncrement?.(beer)}
              accessibilityRole="button"
              accessibilityLabel={`Add one more ${beer.beer_name}`}
            >
              <View style={styles.quantityButton}>
                <Plus color={colors.paperInk} size={15} />
              </View>
            </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={styles.touchTarget}
              onPress={() => onRemove?.(beer)}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${beer.beer_name}`}
            >
              <View style={styles.removeButton}>
                <Trash2 color={PAPER_DANGER} size={16} />
              </View>
            </TouchableOpacity>
          </View>
        )}
      </View>
    ))}
    <ReceiptRule />
    <ReceiptRow label="Drinks" value={totals.drinks} />
    <ReceiptRow label="True pints" value={formatNumber(totals.truePints)} />
    <ReceiptRow label="Units" value={formatNumber(totals.units)} />
    {totals.averageAbv !== null ? (
      <ReceiptRow label="Avg ABV" value={`${formatNumber(totals.averageAbv)}%`} />
    ) : null}
    {timeOut ? <ReceiptRow label="Time out" value={timeOut} /> : null}
  </Receipt>
);

const styles = StyleSheet.create({
  empty: {
    color: colors.paperMuted,
    fontFamily: fontFamily.body,
    fontSize: 14,
    lineHeight: 20,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 2,
  },
  lineText: {
    flex: 1,
    minWidth: 0,
  },
  lineName: {
    color: colors.paperInk,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 15,
    lineHeight: 20,
  },
  lineMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  lineMeta: {
    color: colors.paperMuted,
    fontFamily: fontFamily.body,
    fontSize: 13,
    lineHeight: 18,
  },
  beerRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: -7,
  },
  // Same size and shape as the stepper in the post editor, inked for paper.
  quantityControls: {
    flexDirection: 'row',
  },
  touchTarget: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quantityButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(42, 33, 25, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(42, 33, 25, 0.35)',
  },
  quantityButtonDisabled: {
    backgroundColor: 'transparent',
    borderColor: 'rgba(42, 33, 25, 0.15)',
  },
  removeButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submissionStatusChip: {
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 1,
    backgroundColor: 'rgba(42, 33, 25, 0.1)',
  },
  submissionStatusText: {
    color: colors.paperInk,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 11,
    lineHeight: 16,
  },
});
