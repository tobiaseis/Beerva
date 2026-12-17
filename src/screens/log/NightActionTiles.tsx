import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Camera, MessageSquare, Route } from 'lucide-react-native';

import { colors } from '../../theme/colors';
import { radius } from '../../theme/layout';
import { fontFamily, typography } from '../../theme/typography';

type NightActionTilesProps = {
  photoCount: number;
  maxPhotos: number;
  savingPhoto: boolean;
  onAddPhoto: () => void;
  // A single night gets a Caption tile. A crawl gets Next bar instead: each
  // stop's caption is always open lower down.
  caption?: { open: boolean; added: boolean; onToggle: () => void } | null;
  nextBar?: { busy: boolean; stopNumber: number; onPress: () => void } | null;
};

type ActionTileProps = {
  title: string;
  detail: string;
  icon: React.ReactNode;
  onPress: () => void;
  accessibilityLabel: string;
  busy?: boolean;
  disabled?: boolean;
  expanded?: boolean;
};

const ActionTile = ({ title, detail, icon, onPress, accessibilityLabel, busy = false, disabled = false, expanded }: ActionTileProps) => (
  <TouchableOpacity
    style={[styles.tile, disabled && !busy ? styles.tileDisabled : null]}
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.74}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
    accessibilityState={{ disabled, busy, ...(expanded === undefined ? null : { expanded }) }}
  >
    <View style={styles.tileText}>
      <Text style={styles.tileName} numberOfLines={2}>{title}</Text>
      <Text style={styles.tileDetail}>{detail}</Text>
    </View>
    <View style={styles.icon}>
      {busy ? <ActivityIndicator color={colors.onPrimary} size="small" /> : icon}
    </View>
  </TouchableOpacity>
);

// The things that make a night worth posting, above the drinks: photo first,
// then Caption (a night) or Next bar (a crawl). Same size and shape as the
// drink tiles, brass-tinted so they read as a different kind of button.
export const NightActionTiles = ({ photoCount, maxPhotos, savingPhoto, onAddPhoto, caption, nextBar }: NightActionTilesProps) => {
  const photosFull = photoCount >= maxPhotos;
  const photoTitle = savingPhoto
    ? 'Saving photo...'
    : photoCount === 0
      ? 'Add a photo'
      : photosFull
        ? 'Photos full'
        : 'Add another';
  const photoDetail = photoCount === 0 ? 'Snap the night' : `${photoCount} of ${maxPhotos} photos`;

  return (
    <View style={styles.grid}>
      <ActionTile
        title={photoTitle}
        detail={photoDetail}
        icon={<Camera color={colors.onPrimary} size={18} strokeWidth={2.4} />}
        onPress={onAddPhoto}
        accessibilityLabel="Add a photo of tonight"
        busy={savingPhoto}
        disabled={savingPhoto || photosFull}
      />
      {caption ? (
        <ActionTile
          title={caption.added ? 'Caption added' : 'Caption'}
          detail={caption.open ? 'Tap to hide' : caption.added ? 'Tap to edit' : 'How was it?'}
          icon={<MessageSquare color={colors.onPrimary} size={18} strokeWidth={2.4} />}
          onPress={caption.onToggle}
          accessibilityLabel={caption.open ? 'Hide caption' : 'Write a caption'}
          expanded={caption.open}
        />
      ) : null}
      {nextBar ? (
        <ActionTile
          title="Next bar"
          detail={`Leave stop ${nextBar.stopNumber}`}
          icon={<Route color={colors.onPrimary} size={18} strokeWidth={2.4} />}
          onPress={nextBar.onPress}
          accessibilityLabel="Move to next bar"
          busy={nextBar.busy}
          disabled={nextBar.busy}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 72,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
    paddingVertical: 12,
    paddingLeft: 14,
    paddingRight: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  tileDisabled: {
    opacity: 0.6,
  },
  tileText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  tileName: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 15,
    lineHeight: 20,
  },
  tileDetail: {
    ...typography.caption,
    fontSize: 13,
    lineHeight: 17,
  },
  icon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
});
