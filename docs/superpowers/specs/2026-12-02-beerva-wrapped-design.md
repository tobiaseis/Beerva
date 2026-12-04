# Beerva Wrapped 2026 Design

## Context

Spotify Wrapped sums up a year of listening as a set of full-screen story cards that people share. Beerva has the data for the same thing: every drink is stored with its name, volume, ABV, time, pub and category (`beer`, `wine`, `drink`). On top of that there are drinking buddies, hangover scores, cheers, Pub Legend crowns and weekly streaks.

The weekly recap (`get_weekly_recap`, `WeeklyRecapScreen`) already builds a week of stats in one security definer RPC and opens from a push, the home card and the profile. Wrapped follows the same pattern for a whole year.

## Goals

- A yearly, personal "Beerva Wrapped" made of tap-through story cards, ending in a shareable 9:16 image.
- Launch on Monday 14 December 2026 and keep it live until New Year's Eve. The final update on Monday 4 January 2027 covers the whole year.
- Playful and loud like Spotify Wrapped, without looking AI-made.
- No effect on app startup time.
- Every number comes from the user's real data.

## Non-Goals

- No Wrapped for other years yet. The RPC takes a year, but only 2026 is offered.
- No viewing other people's Wrapped. People share it as an image.
- No beer styles (IPA, lager…). Top beers are by name.
- No money-spent estimate, no "first and last beer of the year", no top mates or drinking buddy cards. These were considered and dropped.
- No AI images generated per user. The 8 Gemini images are made once and built into the app.
- No weekly "your Wrapped was updated" push.

## Timing And Data Window

- **Year:** drinking days from 1 January 2026 to 31 December 2026, Europe/Copenhagen time. A drinking day runs 06:00 to 06:00 (`beerva_drinking_day`), so New Year's Eve counts until 06:00 on 1 January 2027.
- **Weekly cutoff:** Wrapped counts posted nights that started before the most recent Monday 06:00 (Copenhagen). Drinks after the cutoff wait for the next Monday. Cheers, hangover ratings and crowns are read when the Wrapped is fetched, and each device fetches at most once a week. The cutoff never goes past the end of the year (1 January 2027 06:00).
  - 14 Dec 2026: covers everything up to Monday 14 Dec 06:00.
  - 4 Jan 2027: covers the whole year. This is the final version.
- **Open from:** Monday 14 December 2026 06:00 to Monday 1 February 2027 06:00. Outside that window the screen and every entry point are hidden. Admins (`profiles.is_admin`) can open it at any time, so it can be checked before launch.
- **What counts:** the same rules as the weekly recap. Sessions with `status = 'published'`, started (`coalesce(started_at, created_at)`) inside the window. Drinks flagged `excluded_from_stats` never count. Legacy sessions with no `session_beers` count as one drink from the session row. Nights in a pub crawl count through their sessions.

## Who Gets A Wrapped

- At least **3 nights out** before the cutoff. A night is a drinking day with at least one counted session.
- Anyone with fewer sees: "Not enough nights for a Wrapped yet. Three nights out in 2026 unlocks it. It updates every Monday."

## The Cards

Cards appear in this order. A card with nothing to show is left out, and the rest close up.

| # | Card | Shows | Left out when |
| --- | --- | --- | --- |
| 1 | Intro | "Your year on Beerva", 2026, intro image | never |
| 2 | Nights out | Number of nights out | never |
| 3 | Total pints | True pints (568 ml each), litres, kegs (50 L). "112 pints. That's 1.3 kegs." | never |
| 4 | Rank | "More pints than 87% of Beerva" | below the top half, or fewer than 10 people on Beerva logged a night in 2026 |
| 5 | Top 5 beers | Beers ranked by drinks logged. #1 big, with "2026 was your Tuborg Grøn era." | no beers (fewer than 5 shows as many as there are) |
| 6 | Strongest beer | Name, ABV, date and pub | no beer with an ABV |
| 7 | Beer, wine, drinks | One split bar and the three counts, headline "81% of your drinks were beer" (the largest share) | never |
| 8 | Jägerbombs and sambucas | Both counts | both are zero |
| 9 | Peak month | Pints per month as 12 bars, the peak month big | never |
| 10 | First-beer time | Usual time for the first drink of the night on a clock face, and the middle half of nights as an arc ("Half your nights started between 20:00 and 23:00") | never |
| 11 | Biggest night | The night with the most units: date, pubs in order, units, pints, and that night's photo | never |
| 12 | Longest streak | Best run of weeks in a row with a night out, with its dates | longest run is 1 week |
| 13 | Top 5 pubs | Pubs ranked by nights, with a photo the user took at the #1 pub | no pubs |
| 14 | Pub crowns | Pubs where the user holds the Pub Legend crown | holds none |
| 15 | Hangovers | Average rating with Beerva's word for it ("5.2, Foggy"), how many mornings were rated, and the worst morning ("Sun 16 Aug. You gave it a 9, which Beerva calls Pray.") | no rated mornings |
| 16 | Most-cheered post | The post's photo, cheers and date | no post has a cheer |
| 17 | Drinker personality | The personality, its image and one line of proof | never |
| 18 | All of Beerva | Everyone's pints together, number of people, the most-drunk beer and the busiest pub | never |
| 19 | Share card | Personality, pints, nights out, top beer, top pub, and the rank line when shown. "Share your Wrapped" button | never |

### How each number is worked out

- **Pints and units:** `beerva_challenge_progress_value('true_pints' | 'alcohol_units', volume, quantity, abv)`, the same as challenges and the weekly recap.
- **Drinks:** the sum of `quantity`.
- **Drink kind:** every drink gets one kind from `beerva_drink_kind(beer_name, beverage_category)`: beer, wine, drink, RTD, Jägerbomb or sambuca. It uses the same name lists as `get_profile_stats`, so a Mojito logged without a category is a drink, not a beer.
- **Top beers:** drinks whose kind is beer, grouped by `lower(btrim(beer_name))` with repeated spaces collapsed. The most used spelling is shown. Ties go to more pints, then to the name.
- **Strongest beer:** the highest ABV among drinks whose kind is beer, which is the same rule `get_profile_stats` uses for its strongest ABV. Ties go to the earliest.
- **Jägerbombs and sambucas:** drinks whose kind is Jägerbomb or sambuca.
- **Split:** drink counts by kind. Beer is beer, wine is wine, and drinks are everything else (cocktails, RTDs, Jägerbombs, sambucas and anything logged as a drink). A missing category counts as beer unless the name is a known wine, cocktail, RTD or shot.
- **Peak month:** pints per calendar month of the drinking day. Ties go to the month with more nights, then the earlier month.
- **First-beer time:** for each night, the start of its first session. Times are measured from 06:00, so 01:00 counts as late, not early. The card shows the median, rounded to 5 minutes, and the 25th–75th percentile rounded to the hour.
- **Biggest night:** the drinking day with the most units. Ties go to the more recent night. The photo is the night's first post photo (`sessions.image_url`), or else its first kept session photo (`session_photos.expires_at is null`). With no photo, the card uses its colour-and-type version.
- **Longest streak:** consecutive drinking weeks (`beerva_drinking_week`) with at least one night, inside the window.
- **Top pubs:** distinct nights per pub (`pub_id`, falling back to `pub_name`). Ties go to more pints. The photo is the most recent post photo at the #1 pub.
- **Pub crowns:** pubs where `get_pub_legends(25)` names the user as champion when the Wrapped is built. The crown is all-time, as on the Pub Legends screen.
- **Hangovers:** one score per night: the highest `hangover_score` among that night's sessions and pub crawls. The average is rounded to one decimal, and its word comes from the hangover screen's labels for the rounded average (1 Fresh … 10 Legend). The worst morning is the highest score; ties go to the most recent. Its date is the morning after the night.
- **Most-cheered post:** sessions and pub crawls in the window, by number of cheers. Ties go to more comments, then the most recent.
- **Rank:** among everyone with at least one counted night in the window, the share with fewer pints than the user, rounded down to a whole percent. Shown at 50% or more.
- **All of Beerva:** everyone's counted drinks in the window. The busiest pub is the one with the most person-nights.

### Personalities

Each person gets the one they fit most strongly. Each type has a measure and a threshold. Strength is the measure divided by the threshold, a type counts from 1.0 upward, and the highest strength wins. Ties go to the order below. If none reaches 1.0, the person is The Regular.

| Type | Measure | Threshold | Proof line |
| --- | --- | --- | --- |
| The Loyalist | top beer's share of beer drinks | 0.50 | "Tuborg Grøn was 52% of your beers. You know what you like." |
| The Explorer | different beers (beer category) | 20 | "You tried 27 different beers." |
| The Pub Crawler | the larger of distinct pubs ÷ 15 and nights with 3+ pubs ÷ 3 | 1.0 | "23 different pubs this year." or "4 nights with 3 or more pubs." |
| The Night Owl | median first-beer time, in minutes after 06:00 | 960 (22:00) | "Your first beer usually lands at 22:40." |
| The Weekend Warrior | share of nights on a Friday or Saturday drinking day | 0.80 | "86% of your nights were Fridays and Saturdays." |
| The Party Starter | Jägerbombs plus sambucas, as a share of drinks | 0.10 | "Jägerbombs and sambucas were 14% of your drinks." |
| The Regular | none of the above reached 1.0 | none | "Out in 9 different months. Steady." |

The thresholds live in one place in the SQL. Before launch, a one-off query on production data checks how many people get each type. Thresholds get adjusted so no type covers more than about 40% of people.

## Look And Feel

The approved mockup, with 9 cards and example numbers: https://claude.ai/artifact/VvgLbrDtzMnVJhANgzUKAe

**Direction:** each card is one loud colour from the beer world, with huge numbers in Beerva's display font. Bottle-cap stickers serve as badges, and photos look like prints stuck onto the card. Playful motion.

**Palette:**

| Token | Hex | Used for |
| --- | --- | --- |
| stout | `#1E1712` | dark grounds |
| ink | `#1B130B` | text on light grounds |
| foam | `#F4EADB` | light ground, text on dark grounds, photo prints |
| lager | `#F2A93B` | gold ground, highlights (same family as the app's brass) |
| hop | `#9DCB55` | green ground |
| kriek | `#B8362A` | red ground (darkened from `#C63D2E` so foam body text passes 4.5:1) |
| jäger | `#183F31` | deep green ground |
| rosé | `#F3A6B8` | pink ground, wine |

Each card has one ground. Two cards that can end up side by side, once optional cards drop out, never share a ground; a test checks every such pair. That rule moved the biggest night card to stout and the streak card to jäger.

**Type:** Big Shoulders Display 800 and 900 for numbers and headlines (900 is new: add `BigShouldersDisplay_900Black`), Inter for text, and Righteous for the Beerva wordmark. Big numbers use tabular figures.

**Props:**
- Bottle-cap sticker: a crimped circle with a faint inner ring, rotated a little, holding one or two words or a number.
- Photo print: a foam-coloured frame with a deeper bottom edge, rotated 3–4 degrees, with a soft shadow.
- Pint fill: on the pints card, the lower part of the card fills with lager colour and a foam head.

**Motion:**
- Elements arrive by rising, popping in or sliding in with a slight overshoot (`cubic-bezier(0.34, 1.56, 0.64, 1)`, 600–800 ms, staggered 80 ms).
- One count-up per card at most (1.1 s, ease-out). Bars grow and clock hands spin.
- Only transform and opacity animate, using React Native `Animated` with the native driver. No new animation library.
- With reduced motion turned on, nothing animates, every number shows its final value, and cards wait for a tap instead of moving on by themselves.

**Rules kept from Hallmark and taste-skill:**
- Only true numbers.
- Copy: headlines of 7 words or fewer, about 80 words per card at most, no exclamation marks, no em dashes, and no filler words ("unlock", "elevate", "seamless", "journey"…).
- No purple, violet, lavender or purple-to-blue gradients, no glowing blobs, and no emoji as icons.
- Nothing smaller than 13 px, sentence case, no tracked all-caps labels, and a number never breaks from its unit.
- Text contrast at least 4.5:1 for body text and 3:1 for big type.
- Numbers are shown in big type, never counted out with rows of little icons.

**Rules dropped on purpose:** neutral palettes, single accents, "no bounce", "no jokes in labels", and the bans on stickers and bold shapes. Wrapped is meant to be loud.

## Images

- **People's own photos** on the biggest night, top pubs and most-cheered post cards, shown as prints. A card with no photo uses its colour-and-type version.
- **Eight Gemini images**, made once by the owner from the prompts in the appendix: the intro and the seven personalities. They are stored in `assets/wrapped/` as 1200 × 900 JPEGs of 200 KB or less (`intro`, `loyalist`, `explorer`, `pub-crawler`, `night-owl`, `weekend-warrior`, `party-starter`, `regular`), and shown in the print frame.
- The share image contains no user photos, only the bundled personality image and text.

## How It Works

### Database

- **`get_wrapped(target_year int)`**: security definer RPC for `auth.uid()`. It returns one JSON object with `year`, `cutoff`, `is_final`, `eligible`, `nights_out`, and one key per card. Each card's key holds that card's numbers, or `null` when the card is left out. Outside the open window it returns `null`, except for admins. It rejects any year but 2026. The work happens in `build_wrapped(viewer, year, as_of)`, which clients cannot call, so tests and the personality check can build any person's Wrapped at any date.
- **`wrapped_global_stats`**: a cache table keyed by `(year, cutoff)`. It holds the All of Beerva numbers and the sorted list of everyone's pints that the rank needs. The first `get_wrapped` call after a new cutoff fills it (`on conflict do nothing`), and every later call that week reads it. It is not readable by clients.
- **Shared helper:** `beerva_drink_kind` holds the Jägerbomb, sambuca, RTD, wine and mixed-drink name lists. `get_profile_stats` keeps its own copy for now, because rewriting that large function this close to launch is a risk. A test fails if the two sets of lists drift apart.
- **Launch push:** `queue_wrapped_launch()` runs from `pg_cron` every 15 minutes, but only acts on Monday 14 December 2026 between 18:00 and 19:30 Copenhagen time. It sends one `wrapped` notification to each eligible person with `engagement_pushes_enabled`, deduplicated through `engagement_push_log`. The copy is "Beerva Wrapped 2026 is here. See your year in pints." `send-push` links it to `/?wrapped=2026`.

### App

- **Nothing at startup.** The home card only checks the date on the device. `get_wrapped` is only called when the Wrapped screen opens.
- **Weekly device cache:** the result is saved in AsyncStorage (localStorage on web) under the user's id and the cutoff. On open, the app works out the current cutoff (the most recent Monday 06:00 Copenhagen, capped at the year end). If the saved copy has that cutoff, it shows instantly. Otherwise the intro card shows while the RPC loads, with a 15 s timeout like the weekly recap.
- **`WrappedScreen`:** a full-screen story player.
  - Tap the right two thirds to go forward and the left third to go back. Hold to pause.
  - A pause button sits at the top. Progress bars run along the top, and each card stays 7 s.
  - The hardware back button or a close button leaves the screen.
  - Each card is its own component in `src/components/wrapped/`. Pure data logic lives in `src/lib/wrapped.ts`: types, the mapper, the card list, the cutoff, and formatting.
- **Entry points, all only inside the open window:**
  - the launch push and its entry in the notifications list
  - a `wrapped` home card that can be dismissed, ranked above recap, streak and challenge
  - a "Your 2026 Wrapped" row on your own profile
  - the `/?wrapped=2026` link on web and Android
  - for admins only, at any time: a "Preview Beerva Wrapped" button in Admin Tools, so it can be checked before launch
- **Share image:**
  - The share card is drawn behind the player at 1080 × 1920 without the player's controls, then captured: with `react-native-view-shot` 4.x on Android, and with `html2canvas` 1.4.1 directly on the web. (view-shot's own web path calls `findNodeHandle`, which react-native-web 0.21 does not support.)
  - Android shares it with `expo-sharing`. Web uses `navigator.share` with the file where supported, and otherwise downloads the PNG.
  - view-shot and expo-sharing are native modules, so Android needs a new APK build before launch.

### Errors and empty states

- **No cache and the load fails:** "Your Wrapped didn't load. Check your connection and try again." with a "Try again" button.
- **A saved copy exists and the refresh fails:** keep showing the saved copy.
- **Not eligible:** the not-enough-nights screen above.
- **Share fails:** "Couldn't share the image. Try again." with the card still on screen.

## Privacy

- The rank and All of Beerva cards show totals only, never another person's name or numbers.
- Pub crowns are already public on Pub Legends. The biggest night, top pubs and most-cheered post only use the user's own posts.
- The cache table is not readable by clients.

## Testing

- **Node assertion tests** (`scripts/wrapped.test.js`, `scripts/wrappedPlayer.test.js` and `scripts/wrappedLaunch.test.js`):
  - the mapper
  - which cards show
  - the cutoff, including the year end and a daylight-saving change
  - first-beer time rounding
  - hangover words
  - number and date formatting
- **SQL check** (`scripts/sql/wrapped.check.mjs`, like `weeklyRecapNights.check.mjs`), against fixtures:
  - excluded drinks and legacy sessions
  - drinking-day rollover
  - top beer ties
  - personality picks, including The Regular
  - the rank cut-off
  - the cache being filled once per cutoff
- **Browser flow** in `scripts/qa`:
  - opening from the home card
  - tap forward and back, hold to pause, and reduced motion
  - an ineligible user
  - the share button producing a PNG

## Appendix: Gemini Prompts

Make all eight in one Gemini chat so they share a look. Download each at the highest resolution.

**Style line, added to the end of every prompt:**

> Real photograph, taken at night with a compact camera and direct flash, slightly grainy, candid and unpolished. Warm amber bar light, dark wood. No people's faces, no text, no logos, no labels on bottles or glasses. Landscape, 4:3.

1. **Intro:** A freshly poured pint of golden lager with a thick white head on a worn wooden bar counter, condensation running down the glass, a few beer mats around it, a busy bar softly blurred behind.
2. **The Loyalist:** One plain green beer bottle standing alone in the middle of a long, empty bar counter late at night, perfectly centred, the bar behind it dark and blurred.
3. **The Explorer:** A wooden table crowded with many different beer glasses and bottles of every shape and colour, from pale gold to black stout, as if someone tried one of everything. Seen from above at a slight angle.
4. **The Pub Crawler:** Looking out of a pub doorway onto a wet cobblestone street at night, glowing pub windows further down the street, a bicycle against a wall, a half-finished pint on the windowsill in the foreground.
5. **The Night Owl:** A half-full pint on a bar table beside a candle burned almost to the bottom, chairs already stacked on the other tables, deep blue night outside the window.
6. **The Weekend Warrior:** A packed bar on a Saturday night seen from behind the counter, many pint glasses raised in a toast catching the flash, motion blur, faces out of frame or out of focus.
7. **The Party Starter:** A row of shot glasses on a bar counter: dark herbal liqueur shots perched over tall glasses of energy drink, and clear shots with three coffee beans floating in each, a few already empty, coloured party lights glittering behind.
8. **The Regular:** A quiet corner of a cosy neighbourhood bar in the late afternoon, one worn wooden stool at the end of the counter, a pint waiting on a beer mat, soft daylight through the window.
