import type { ComponentType } from 'react';

import type { WrappedCardKind } from '../../../lib/wrapped';
import type { WrappedCardProps } from '../CardShell';
import { BeervaCard } from './BeervaCard';
import { BiggestNightCard } from './BiggestNightCard';
import { CheeredCard } from './CheeredCard';
import { CrownsCard } from './CrownsCard';
import { FirstBeerCard } from './FirstBeerCard';
import { HangoversCard } from './HangoversCard';
import { IntroCard } from './IntroCard';
import { NightsCard } from './NightsCard';
import { PeakMonthCard } from './PeakMonthCard';
import { PersonalityCard } from './PersonalityCard';
import { PintsCard } from './PintsCard';
import { RankCard } from './RankCard';
import { ShareCard } from './ShareCard';
import { ShotsCard } from './ShotsCard';
import { SplitCard } from './SplitCard';
import { StreakCard } from './StreakCard';
import { StrongestCard } from './StrongestCard';
import { TopBeersCard } from './TopBeersCard';
import { TopPubsCard } from './TopPubsCard';

// One component per card kind. A missing kind is a type error.
export const CARD_COMPONENTS: Record<WrappedCardKind, ComponentType<WrappedCardProps>> = {
  intro: IntroCard,
  nights: NightsCard,
  pints: PintsCard,
  rank: RankCard,
  topBeers: TopBeersCard,
  strongest: StrongestCard,
  split: SplitCard,
  shots: ShotsCard,
  peakMonth: PeakMonthCard,
  firstBeer: FirstBeerCard,
  biggestNight: BiggestNightCard,
  streak: StreakCard,
  topPubs: TopPubsCard,
  crowns: CrownsCard,
  hangovers: HangoversCard,
  cheered: CheeredCard,
  personality: PersonalityCard,
  beerva: BeervaCard,
  share: ShareCard,
};

export { IntroCard } from './IntroCard';
export { SHARE_ACTION_SPACE, ShareCardContent } from './ShareCard';
