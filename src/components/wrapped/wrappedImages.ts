import type { WrappedPersonalityType } from '../../lib/wrapped';

// The eight Gemini images, made once and bundled (1200 x 900 JPEG each).
export const WRAPPED_INTRO_IMAGE = require('../../../assets/wrapped/intro.jpg');

export const PERSONALITY_IMAGES: Record<WrappedPersonalityType, number> = {
  loyalist: require('../../../assets/wrapped/loyalist.jpg'),
  explorer: require('../../../assets/wrapped/explorer.jpg'),
  pub_crawler: require('../../../assets/wrapped/pub-crawler.jpg'),
  night_owl: require('../../../assets/wrapped/night-owl.jpg'),
  weekend_warrior: require('../../../assets/wrapped/weekend-warrior.jpg'),
  party_starter: require('../../../assets/wrapped/party-starter.jpg'),
  regular: require('../../../assets/wrapped/regular.jpg'),
};

// What each picture shows, for screen readers.
export const PERSONALITY_IMAGE_LABELS: Record<WrappedPersonalityType, string> = {
  loyalist: 'One green beer bottle alone on a long bar',
  explorer: 'A table crowded with different beers',
  pub_crawler: 'A wet cobblestone street outside a pub window',
  night_owl: 'A half-full pint beside a burned-down candle',
  weekend_warrior: 'Pints raised in a packed bar',
  party_starter: 'A row of Jägerbombs and sambucas',
  regular: 'A quiet bar stool and a waiting pint in daylight',
};
