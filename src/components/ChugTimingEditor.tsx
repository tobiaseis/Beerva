import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { formatChugDuration } from '../lib/chugAttempts';
import {
  CHUG_MARKER_NUDGE_MS,
  calculateManualChugDuration,
  getChugMarkerError,
  getChugTimelinePercent,
  type ChugMarkerName,
  type ChugMarkers,
} from '../lib/chugManualTiming';
import { colors } from '../theme/colors';
import { radius, spacing } from '../theme/layout';
import { typography } from '../theme/typography';

type ChugTimingEditorProps = {
  markers: ChugMarkers;
  playheadMs: number;
  videoDurationMs: number | null;
  hasHint: boolean;
  onSetMarker: (which: ChugMarkerName) => void;
  onNudgeMarker: (which: ChugMarkerName, deltaMs: number) => void;
  onJumpToMarker: (which: ChugMarkerName) => void;
};

const NUDGE_LABEL = `${CHUG_MARKER_NUDGE_MS / 1000}s`;

const MarkerRow = ({
  which,
  label,
  timeMs,
  onSetMarker,
  onNudgeMarker,
  onJumpToMarker,
}: {
  which: ChugMarkerName;
  label: string;
  timeMs: number | null;
} & Pick<ChugTimingEditorProps, 'onSetMarker' | 'onNudgeMarker' | 'onJumpToMarker'>) => (
  <View style={styles.markerRow}>
    <TouchableOpacity
      style={styles.markerValue}
      onPress={() => onJumpToMarker(which)}
      disabled={timeMs === null}
      accessibilityRole="button"
      accessibilityLabel={timeMs === null ? `${label} not set` : `Show the ${label.toLowerCase()} in the video`}
    >
      <Text style={styles.markerLabel}>{label}</Text>
      <Text style={styles.markerTime}>{timeMs === null ? 'Not set' : formatChugDuration(timeMs)}</Text>
    </TouchableOpacity>
    <TouchableOpacity
      style={styles.nudgeButton}
      onPress={() => onNudgeMarker(which, -CHUG_MARKER_NUDGE_MS)}
      accessibilityRole="button"
      accessibilityLabel={`Move the ${label.toLowerCase()} back ${NUDGE_LABEL}`}
    >
      <Text style={styles.nudgeText}>-{NUDGE_LABEL}</Text>
    </TouchableOpacity>
    <TouchableOpacity
      style={styles.setButton}
      onPress={() => onSetMarker(which)}
      accessibilityRole="button"
      accessibilityLabel={`Set the ${label.toLowerCase()} at the current video frame`}
    >
      <Text style={styles.setText}>Set here</Text>
    </TouchableOpacity>
    <TouchableOpacity
      style={styles.nudgeButton}
      onPress={() => onNudgeMarker(which, CHUG_MARKER_NUDGE_MS)}
      accessibilityRole="button"
      accessibilityLabel={`Move the ${label.toLowerCase()} forward ${NUDGE_LABEL}`}
    >
      <Text style={styles.nudgeText}>+{NUDGE_LABEL}</Text>
    </TouchableOpacity>
  </View>
);

export const ChugTimingEditor = ({
  markers,
  playheadMs,
  videoDurationMs,
  hasHint,
  onSetMarker,
  onNudgeMarker,
  onJumpToMarker,
}: ChugTimingEditorProps) => {
  const durationMs = calculateManualChugDuration(markers.startMs, markers.endMs);
  const markerError = getChugMarkerError(markers);
  const startPercent = markers.startMs === null ? null : getChugTimelinePercent(markers.startMs, videoDurationMs);
  const endPercent = markers.endMs === null ? null : getChugTimelinePercent(markers.endMs, videoDurationMs);

  return (
    <View style={styles.container}>
      <Text style={styles.help}>
        {hasHint
          ? 'We marked where we think the chug starts and ends. Check both and move them if they are off.'
          : 'Pause where the bottle touches the lips and tap Set here for the start. Then pause where it leaves the lips and set the end.'}
      </Text>

      <View style={styles.track} accessibilityLabel="Chug timeline">
        {startPercent !== null && endPercent !== null && endPercent > startPercent ? (
          <View style={[styles.range, { left: `${startPercent}%`, width: `${endPercent - startPercent}%` }]} />
        ) : null}
        {startPercent !== null ? <View style={[styles.marker, { left: `${startPercent}%` }]} /> : null}
        {endPercent !== null ? <View style={[styles.marker, { left: `${endPercent}%` }]} /> : null}
        <View style={[styles.playhead, { left: `${getChugTimelinePercent(playheadMs, videoDurationMs)}%` }]} />
      </View>

      <MarkerRow
        which="start"
        label="Start"
        timeMs={markers.startMs}
        onSetMarker={onSetMarker}
        onNudgeMarker={onNudgeMarker}
        onJumpToMarker={onJumpToMarker}
      />
      <MarkerRow
        which="end"
        label="End"
        timeMs={markers.endMs}
        onSetMarker={onSetMarker}
        onNudgeMarker={onNudgeMarker}
        onJumpToMarker={onJumpToMarker}
      />

      {durationMs !== null ? (
        <Text style={styles.duration}>{formatChugDuration(durationMs)}</Text>
      ) : (
        <Text style={styles.markerError}>{markerError}</Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  help: {
    ...typography.caption,
    color: colors.textMuted,
  },
  track: {
    height: 28,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceRaised,
    overflow: 'hidden',
    position: 'relative',
  },
  range: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: colors.primarySoft,
  },
  marker: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 3,
    marginLeft: -1,
    backgroundColor: colors.primary,
  },
  playhead: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
    marginLeft: -1,
    backgroundColor: colors.text,
  },
  markerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  markerValue: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
  },
  markerLabel: {
    ...typography.caption,
    color: colors.textMuted,
  },
  markerTime: {
    ...typography.body,
    color: colors.text,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  nudgeButton: {
    minWidth: 56,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nudgeText: {
    ...typography.body,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  setButton: {
    minWidth: 84,
    minHeight: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setText: {
    ...typography.body,
    color: colors.primary,
    fontWeight: '800',
  },
  duration: {
    ...typography.h1,
    color: colors.text,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  markerError: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
});
