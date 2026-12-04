import React from 'react';
import { StyleSheet, View } from 'react-native';

import { plural } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { PhotoPrint } from '../PhotoPrint';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, GiantWord, Head, Lead } from '../WrappedText';

// Card 13. Pubs by nights, with a photo taken at the #1 pub.
export const TopPubsCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const [first, ...rest] = wrapped.topPubs;
  return (
    <CardShell kind="topPubs">
      <Enter>
        <Lead>{wrapped.topPubs.length === 1 ? 'Your top pub' : `Your top ${wrapped.topPubs.length} pubs`}</Lead>
      </Enter>
      <Enter motion="slide" delay={150}>
        <GiantWord>{first.name}</GiantWord>
        <Body>{plural(first.nights, 'night')}</Body>
      </Enter>
      {wrapped.topPubPhotoUrl ? (
        <Enter motion="pop" delay={300} style={styles.photo}>
          <PhotoPrint source={{ uri: wrapped.topPubPhotoUrl }} width={width * 0.5} rotate={-3} label={`Your photo at ${first.name}`} />
        </Enter>
      ) : null}
      <PushDown style={{ gap: sizes.gap * 0.6 }}>
        {rest.map((pub, index) => (
          <Enter key={pub.name} motion="slide" delay={450 + index * 80} style={[styles.row, { gap: sizes.gap }]}>
            <Head style={{ width: sizes.head * 0.9 }}>{index + 2}</Head>
            <Body style={styles.name} numberOfLines={1}>{pub.name}</Body>
            <Body>{plural(pub.nights, 'night')}</Body>
          </Enter>
        ))}
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  photo: {
    alignSelf: 'flex-end',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  name: {
    flex: 1,
    minWidth: 0,
  },
});
