import React from 'react';
import { StyleSheet } from 'react-native';

import { formatCount, formatWrappedDay, plural } from '../../../lib/wrapped';
import { BottleCap } from '../BottleCap';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp } from '../motion';
import { PhotoPrint } from '../PhotoPrint';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, Head, Lead } from '../WrappedText';
import { fitGiant, wrappedColors } from '../wrappedTheme';

// Card 16. The post with the most cheers, with its photo.
export const CheeredCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const post = wrapped.mostCheered;
  const shown = Math.round(useCountUp(post?.cheers ?? 0, 400));
  if (!post) return null;
  const where = `${formatWrappedDay(post.day)}${post.pub ? ` at ${post.pub}` : ''}.`;
  return (
    <CardShell kind="cheered">
      <Enter>
        <Lead>Your most-cheered post</Lead>
      </Enter>
      {post.photoUrl ? (
        <Enter motion="pop" delay={150} style={styles.photo}>
          <PhotoPrint source={{ uri: post.photoUrl }} width={width * 0.6} rotate={-4} label={`Your photo from ${formatWrappedDay(post.day)}`} />
        </Enter>
      ) : (
        <Enter motion="pop" delay={150} style={styles.capOnly}>
          <BottleCap label="Cheers" size={width * 0.34} ground={wrappedColors.lager} ink={wrappedColors.ink} rotate={-8} />
        </Enter>
      )}
      <PushDown>
        <Enter motion="pop" delay={300}>
          <Giant style={{ fontSize: fitGiant(sizes, formatCount(post.cheers)) * 0.8 }} accessibilityLabel={plural(post.cheers, 'cheer')}>
            {formatCount(shown)}
          </Giant>
        </Enter>
        <Enter delay={400}>
          <Head>{post.cheers === 1 ? 'cheer' : 'cheers'}</Head>
        </Enter>
        <Enter delay={600}>
          <Body>{post.comments > 0 ? `${where} ${plural(post.comments, 'comment')} too.` : where}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  photo: {
    alignSelf: 'center',
  },
  capOnly: {
    alignSelf: 'flex-start',
  },
});
