import React, { useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Award, Beer, CalendarDays, ChevronDown, ChevronRight, ChevronUp, Flame, MapPin, Moon, PartyPopper, Repeat, Sparkles, Sunrise, Trophy, X } from 'lucide-react-native';

import { getTrophies, Stats, TopPubVisit, TrophyDefinition, TrophyKind } from '../lib/profileStats';
import { PintTimelinePoint } from '../lib/profileStatsApi';

export const renderTrophyIcon = (kind: TrophyKind, earned: boolean, iconSize = 28, colorOverride?: string) => {
  const iconColor = colorOverride || (earned ? colors.primary : colors.textMuted);

  switch (kind) {
    case 'pints':
      return <Beer color={iconColor} size={iconSize} />;
    case 'pubs':
      return <MapPin color={iconColor} size={iconSize} />;
    case 'session':
      return <Trophy color={iconColor} size={iconSize} />;
    case 'abv':
      return <Flame color={iconColor} size={iconSize} />;
    case 'late':
      return <Moon color={iconColor} size={iconSize} />;
    case 'spree':
      return <PartyPopper color={iconColor} size={iconSize} />;
    case 'streak':
      return <Repeat color={iconColor} size={iconSize} />;
    case 'variety':
      return <Sparkles color={iconColor} size={iconSize} />;
    case 'rtd':
      return <Sparkles color={iconColor} size={iconSize} />;
    case 'jager':
      return <Flame color={iconColor} size={iconSize} />;
    case 'sambuca':
      return <Flame color={iconColor} size={iconSize} />;
    case 'challenge':
      return <Trophy color={iconColor} size={iconSize} />;
    case 'morning':
      return <Sunrise color={iconColor} size={iconSize} />;
    case 'calendar':
      return <CalendarDays color={iconColor} size={iconSize} />;
    default:
      return <Award color={iconColor} size={iconSize} />;
  }
};
import { colors } from '../theme/colors';
import { radius, shadows, spacing } from '../theme/layout';
import { fontFamily, typography } from '../theme/typography';
import { Surface } from './Surface';

type ProfileStatsPanelProps = {
  stats: Stats;
  pintTimeline?: PintTimelinePoint[];
  topPubVisits?: TopPubVisit[];
  challengeAwards?: TrophyDefinition[];
};

type InsightKind = 'best-session' | 'longest-streak';

export const ProfileStatsPanel = ({ stats, pintTimeline = [], topPubVisits = [], challengeAwards = [] }: ProfileStatsPanelProps) => {
  const [pintsModalVisible, setPintsModalVisible] = useState(false);
  const [unitsModalVisible, setUnitsModalVisible] = useState(false);
  const [pubsModalVisible, setPubsModalVisible] = useState(false);
  const [insightModal, setInsightModal] = useState<InsightKind | null>(null);
  const [trophyCabinetExpanded, setTrophyCabinetExpanded] = useState(true);
  const trophies = useMemo(() => [...getTrophies(stats), ...challengeAwards], [stats, challengeAwards]);
  const earnedTrophies = useMemo(() => trophies.filter((trophy) => trophy.earned), [trophies]);
  const maxTimelinePints = useMemo(
    () => Math.max(...pintTimeline.map((point) => point.pints), 0),
    [pintTimeline]
  );
  const orderedTrophies = useMemo(() => trophies
    .map((trophy, index) => ({ trophy, index }))
    .sort((a, b) => {
      if (a.trophy.earned !== b.trophy.earned) {
        return a.trophy.earned ? -1 : 1;
      }

      return a.index - b.index;
    })
    .map(({ trophy }) => trophy), [trophies]);
  const insightDetails = insightModal === 'best-session'
    ? {
        title: 'Best session',
        value: stats.maxSessionPints,
        unit: stats.maxSessionPints === 1 ? 'true pint' : 'true pints',
        subtitle: 'Your biggest published session',
        description: 'Best Session is the most true pints you have logged in one drinking session. Beerva adds the drinks in that session and normalizes them to 568 ml true pints.',
      }
    : insightModal === 'longest-streak'
      ? {
          title: 'Nights in a row',
          value: stats.longestDayStreak,
          unit: stats.longestDayStreak === 1 ? 'night' : 'nights',
          subtitle: 'Your longest run of nights out',
          description: 'Nights in a Row is the most consecutive nights out you have ever recorded. A night runs from 06:00 to 06:00, so late-night sessions still belong to the night they started. Your streak on your profile counts weeks instead: one night out a week keeps it going.',
        }
      : null;

  const pluralize = (value: number, one: string, many: string) => (value === 1 ? one : many);

  return (
    <>
      {/* Highlights: one block of short sentences; each opens its details. */}
      <Surface padded={false} style={styles.block}>
        <Text style={styles.blockTitle}>Highlights</Text>
        <Pressable
          style={({ pressed }) => [styles.highlightLine, pressed ? styles.pressed : null]}
          onPress={() => setInsightModal('best-session')}
          accessibilityRole="button"
          accessibilityLabel="Show best session details"
        >
          <Text style={styles.highlightText}>
            Best night: <Text style={styles.highlightNumber}>{stats.maxSessionPints}</Text> {pluralize(stats.maxSessionPints, 'true pint', 'true pints')}
          </Text>
          <ChevronRight color={colors.textMuted} size={18} />
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.highlightLine, pressed ? styles.pressed : null]}
          onPress={() => setInsightModal('longest-streak')}
          accessibilityRole="button"
          accessibilityLabel="Show nights in a row details"
        >
          <Text style={styles.highlightText}>
            Longest run: <Text style={styles.highlightNumber}>{stats.longestDayStreak}</Text> {pluralize(stats.longestDayStreak, 'night in a row', 'nights in a row')}
          </Text>
          <ChevronRight color={colors.textMuted} size={18} />
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.highlightLine, pressed ? styles.pressed : null]}
          onPress={() => setPubsModalVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="Show unique pub details"
        >
          <Text style={styles.highlightText}>
            <Text style={styles.highlightNumber}>{stats.uniquePubs}</Text> different {pluralize(stats.uniquePubs, 'pub', 'pubs')} so far
          </Text>
          <ChevronRight color={colors.textMuted} size={18} />
        </Pressable>
      </Surface>

      {/* All-time totals as a ledger: label, number, details. */}
      <Surface padded={false} style={styles.block}>
        <Text style={styles.blockTitle}>All time</Text>
        <Pressable
          style={({ pressed }) => [styles.ledgerRow, pressed ? styles.pressed : null]}
          onPress={() => setPintsModalVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="Show true pint details"
        >
          <Text style={styles.ledgerLabel}>True pints</Text>
          <Text style={styles.ledgerValue}>{stats.totalPints}</Text>
          <ChevronRight color={colors.textMuted} size={18} />
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.ledgerRow, pressed ? styles.pressed : null]}
          onPress={() => setUnitsModalVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="Show alcohol unit details"
        >
          <Text style={styles.ledgerLabel}>Units</Text>
          <Text style={styles.ledgerValue}>{stats.totalUnits}</Text>
          <ChevronRight color={colors.textMuted} size={18} />
        </Pressable>
        <View style={[styles.ledgerRow, styles.ledgerRowLast]}>
          <Text style={styles.ledgerLabel}>Average ABV</Text>
          <Text style={styles.ledgerValue}>{stats.avgAbv}%</Text>
          <View style={styles.ledgerChevronSpace} />
        </View>
      </Surface>

      <View style={styles.section}>
        <Pressable
          style={styles.cabinetHeader}
          onPress={() => setTrophyCabinetExpanded((expanded) => !expanded)}
          accessibilityRole="button"
          accessibilityState={{ expanded: trophyCabinetExpanded }}
          accessibilityLabel={trophyCabinetExpanded ? 'Collapse trophy cabinet' : 'Expand trophy cabinet'}
        >
          <View style={styles.cabinetHeaderCopy}>
            <Text style={styles.sectionTitle}>Trophy cabinet</Text>
            <Text style={styles.cabinetPrizeText}>Unlock all trophies to get a secret prize!</Text>
            <Text style={styles.cabinetMeta}>{earnedTrophies.length} of {trophies.length} earned</Text>
          </View>
          <View style={styles.cabinetChevron}>
            {trophyCabinetExpanded ? (
              <ChevronUp color={colors.primary} size={20} />
            ) : (
              <ChevronDown color={colors.primary} size={20} />
            )}
          </View>
        </Pressable>

        {/* Trophies as beer mats: earned ones printed on paper, locked ones a
            blank mat with what it takes to earn them. */}
        {trophyCabinetExpanded ? (
          <View style={styles.badges}>
            {orderedTrophies.map((trophy) => (
              <View
                key={trophy.id}
                style={styles.coasterItem}
                accessible
                accessibilityLabel={`${trophy.title}, ${trophy.earned ? 'earned' : 'not earned yet'}. ${trophy.description}`}
              >
                <View style={[styles.coaster, trophy.earned ? styles.coasterEarned : styles.coasterLocked]}>
                  <View style={[styles.coasterRing, trophy.earned ? styles.coasterRingEarned : styles.coasterRingLocked]}>
                    {trophy.earned ? renderTrophyIcon(trophy.kind, true, 30, colors.paperInk) : null}
                  </View>
                </View>
                <Text
                  style={[styles.badgeText, trophy.earned ? styles.badgeTextEarned : styles.badgeTextLocked]}
                  numberOfLines={2}
                >
                  {trophy.title}
                </Text>
                <Text style={styles.badgeDescription} numberOfLines={3}>{trophy.description}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      <Modal
        visible={unitsModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setUnitsModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderCopy}>
                <Text style={styles.modalTitle}>Alcohol Units</Text>
                <Text style={styles.modalSubtitle}>{stats.totalUnits} units consumed all time</Text>
              </View>
              <Pressable
                style={styles.modalCloseButton}
                onPress={() => setUnitsModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close alcohol unit details"
              >
                <X color={colors.text} size={20} />
              </Pressable>
            </View>

            <Text style={styles.explainerText}>
              Beerva totals units from each drink's serving size, quantity, and ABV using the Danish alcohol unit standard.
            </Text>
          </View>
        </View>
      </Modal>

      <Modal
        visible={pintsModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPintsModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>True Pints</Text>
                <Text style={styles.modalSubtitle}>{stats.totalPints} logged all time</Text>
              </View>
              <Pressable
                style={styles.modalCloseButton}
                onPress={() => setPintsModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close true pints details"
              >
                <X color={colors.text} size={20} />
              </Pressable>
            </View>

            <Text style={styles.explainerText}>
              A true pint is Beerva's normalized serving size: 568 ml. A 27.5cl RTD counts as 0.5 true pints, a 50cl drink counts as 0.9, and a Jägerbomb counts only its 2cl shot.
            </Text>

            <View style={styles.graphCard}>
              <View style={styles.graphHeader}>
                <Text style={styles.graphTitle}>Pints by month</Text>
                <Text style={styles.graphMeta}>Last 12 active months</Text>
              </View>
              {pintTimeline.length > 0 ? (
                <View style={styles.graphBars}>
                  {pintTimeline.map((point) => {
                    const height = maxTimelinePints > 0
                      ? Math.max(8, Math.round((point.pints / maxTimelinePints) * 96))
                      : 8;

                    return (
                      <View key={point.key} style={styles.graphBarColumn}>
                        <Text style={styles.graphValue} numberOfLines={1}>{point.pints}</Text>
                        <View style={styles.graphBarTrack}>
                          <View style={[styles.graphBarFill, { height }]} />
                        </View>
                        <Text style={styles.graphLabel} numberOfLines={1}>{point.label}</Text>
                      </View>
                    );
                  })}
                </View>
              ) : (
                <View style={styles.graphEmpty}>
                  <Beer color={colors.textMuted} size={24} />
                  <Text style={styles.graphEmptyText}>No pint timeline yet.</Text>
                </View>
              )}
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(insightModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setInsightModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderCopy}>
                <Text style={styles.modalTitle}>{insightDetails?.title}</Text>
                <Text style={styles.modalSubtitle}>{insightDetails?.subtitle}</Text>
              </View>
              <Pressable
                style={styles.modalCloseButton}
                onPress={() => setInsightModal(null)}
                accessibilityRole="button"
                accessibilityLabel={`Close ${insightDetails?.title || 'stat'} details`}
              >
                <X color={colors.text} size={20} />
              </Pressable>
            </View>

            <View style={styles.insightValueCard}>
              <Text style={styles.insightValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                {insightDetails?.value}
              </Text>
              <Text style={styles.insightUnit} numberOfLines={1}>
                {insightDetails?.unit}
              </Text>
            </View>

            <Text style={styles.explainerText}>
              {insightDetails?.description}
            </Text>
          </View>
        </View>
      </Modal>

      <Modal
        visible={pubsModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPubsModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderCopy}>
                <Text style={styles.modalTitle}>Unique Pubs</Text>
                <Text style={styles.modalSubtitle}>{stats.uniquePubs} visited all time</Text>
              </View>
              <Pressable
                style={styles.modalCloseButton}
                onPress={() => setPubsModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close unique pub details"
              >
                <X color={colors.text} size={20} />
              </Pressable>
            </View>

            {topPubVisits.length > 0 ? (
              <View style={styles.topPubList}>
                {topPubVisits.map((pub, index) => (
                  <View key={pub.id} style={styles.topPubRow}>
                    <View style={styles.topPubRank}>
                      <Text style={styles.topPubRankText}>{index + 1}</Text>
                    </View>
                    <View style={styles.topPubCopy}>
                      <Text style={styles.topPubName} numberOfLines={1}>{pub.name}</Text>
                      <Text style={styles.topPubMeta} numberOfLines={1}>
                        {pub.visitCount === 1 ? '1 visit' : `${pub.visitCount} visits`}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <View style={styles.topPubEmpty}>
                <MapPin color={colors.textMuted} size={24} />
                <Text style={styles.graphEmptyText}>No pub visits yet.</Text>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  block: {
    marginHorizontal: 16,
    marginTop: 12,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
  },
  blockTitle: {
    ...typography.h2,
    fontSize: 22,
    lineHeight: 26,
    marginBottom: 4,
  },
  pressed: {
    opacity: 0.8,
  },
  highlightLine: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  highlightText: {
    ...typography.body,
    flex: 1,
    minWidth: 0,
  },
  highlightNumber: {
    fontFamily: fontFamily.displayNumber,
    fontSize: 24,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  ledgerRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  ledgerRowLast: {
    borderBottomWidth: 0,
  },
  ledgerLabel: {
    ...typography.body,
    color: colors.textMuted,
    flex: 1,
  },
  ledgerValue: {
    fontFamily: fontFamily.displayNumber,
    fontSize: 24,
    lineHeight: 28,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  ledgerChevronSpace: {
    width: 18,
  },
  coasterItem: {
    width: '30%',
    flexGrow: 1,
    minWidth: 96,
    alignItems: 'center',
  },
  // A beer mat: a round board with a printed inner ring.
  coaster: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  coasterEarned: {
    backgroundColor: colors.paper,
  },
  coasterLocked: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(245, 236, 224, 0.26)',
  },
  coasterRing: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coasterRingEarned: {
    borderWidth: 2,
    borderColor: colors.primaryDark,
  },
  coasterRingLocked: {
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  section: {
    padding: 16,
    gap: spacing.md,
  },
  cabinetHeader: {
    minHeight: 44,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  cabinetHeaderCopy: {
    flex: 1,
    minWidth: 0,
  },
  cabinetMeta: {
    ...typography.caption,
    color: colors.primary,
    fontWeight: '800',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  cabinetPrizeText: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: 4,
  },
  cabinetChevron: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  sectionTitle: {
    ...typography.h2,
    fontSize: 22,
    lineHeight: 26,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 10,
    rowGap: 18,
  },
  badgeText: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    textAlign: 'center',
  },
  badgeTextEarned: {
    color: colors.text,
  },
  badgeTextLocked: {
    color: colors.textMuted,
  },
  badgeDescription: {
    ...typography.caption,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 2,
    lineHeight: 16,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
    padding: 16,
  },
  modalSheet: {
    width: '100%',
    maxHeight: '86%',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.card,
    padding: 16,
    gap: spacing.md,
    ...shadows.raised,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  modalHeaderCopy: {
    flex: 1,
    minWidth: 0,
  },
  modalTitle: {
    ...typography.h3,
    fontSize: 20,
  },
  modalSubtitle: {
    ...typography.caption,
    marginTop: 3,
  },
  modalCloseButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  explainerText: {
    ...typography.body,
    color: colors.text,
    lineHeight: 22,
  },
  insightValueCard: {
    minHeight: 92,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
  },
  insightValue: {
    fontFamily: 'Righteous_400Regular',
    fontSize: 38,
    lineHeight: 44,
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
  insightUnit: {
    ...typography.caption,
    color: colors.text,
    fontWeight: '800',
    textAlign: 'center',
  },
  graphCard: {
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    padding: 14,
    gap: spacing.md,
  },
  graphHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  graphTitle: {
    ...typography.body,
    color: colors.text,
    fontWeight: '900',
  },
  graphMeta: {
    ...typography.caption,
    textAlign: 'right',
  },
  graphBars: {
    height: 154,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 7,
  },
  graphBarColumn: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 5,
  },
  graphValue: {
    color: colors.text,
    fontSize: 10,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  graphBarTrack: {
    width: '100%',
    height: 96,
    borderRadius: radius.pill,
    backgroundColor: colors.cardMuted,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  graphBarFill: {
    width: '100%',
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  graphLabel: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: '700',
  },
  graphEmpty: {
    minHeight: 130,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  graphEmptyText: {
    ...typography.bodyMuted,
    textAlign: 'center',
  },
  topPubList: {
    gap: 10,
  },
  topPubRow: {
    minHeight: 58,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  topPubRank: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  topPubRankText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  topPubCopy: {
    flex: 1,
    minWidth: 0,
  },
  topPubName: {
    ...typography.body,
    color: colors.text,
    fontWeight: '900',
  },
  topPubMeta: {
    ...typography.caption,
    marginTop: 2,
    color: colors.textMuted,
  },
  topPubEmpty: {
    minHeight: 132,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
});
