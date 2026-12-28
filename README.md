# RankDex

A browser app for checking a Pokémon GO appraisal, comparing possible evolutions and reviewing a saved collection in Great League and Ultra League.

## Run locally

Use Node.js 22.12+ with npm. From this folder, run `npm ci` on a fresh checkout, then `npm run dev`. Open the localhost address that Vite prints. To build the static site, run `npm run build`. Use `npm run preview` to serve that build locally. Deploy the contents of `dist/` at the site root if you want to host it.

## Live scan and auto-save

1. Open RankDex in desktop Chrome or Edge on localhost or HTTPS. Use the same browser profile and address each time to keep seeing your collection.
2. Mirror the phone in a window. For iPhone and Windows, run an AirPlay receiver such as [AirServer](https://support.airserver.com/support/solutions/articles/43000535997-how-to-screen-mirror-your-ios-device-to-airserver) on your PC. On the same Wi-Fi network, open Control Center on the iPhone, choose **Screen Mirroring** and select the PC. For Android, [scrcpy](https://github.com/Genymobile/scrcpy) over USB supports a view-only window with `scrcpy --no-control --no-audio`.
3. Choose **Live scan → Share tab or window** and select the phone mirror. If you use [AirDroid Cast Web](https://webcast.airdroid.com/), open RankDex and AirDroid in the same desktop browser and select the AirDroid tab in the sharing picker. Approve sharing each session. RankDex requests video only. Keep the mirror open, in portrait orientation and large enough to read the name and CP. If automatic cropping misses, choose **Adjust crop** and drag around the phone display.
4. In Pokémon GO, choose **Appraise**. Wait for **Scan complete** before swiping to the next Pokémon on your phone. The first scan can take longer while the local text reader loads. RankDex saves after three matching readings over at least half a second, with a recognized form and a CP possible for those IVs. The result shows overall IV percentage and the best eligible IV rank for each league across the current form and its evolutions. Only the scanned Pokémon is added.
5. **Pause** suspends scanning while the window stays shared. **Stop sharing** or leave Live scan to disconnect. Review uncertain readings from **Scan history** before reloading the page. Select a saved entry for its full evolution comparison.

Two catches with identical form, CP and IVs count as one. A powered-up Pokémon with a different CP can appear as a new entry. The duplicate counter counts distinct repeated combinations. Check occasional results against the phone, especially if using nicknames. RankDex processes frames locally and keeps small previews for pending reviews in memory until resolved or reloaded. It saves only the species/form, CP and IVs to the collection. No game login or game controls are involved.

## Check a single Pokémon

1. Open Appraise in Pokémon GO. Wait until the bars finish filling and capture a full portrait screenshot with the name, CP, Attack, Defense and HP visible. A screenshot of the entire AirDroid Cast tab works too.
2. Choose **Upload screenshot**, drop the image on the app, or paste it. English text and standard Pokémon names work best. The initial example uses the supplied Alolan Marowak values. The original screenshot is not included in this project.
3. Check the form and stats. Use the pencil to correct them, or choose **Manual entry** to start from scratch. CP is optional for ranking. Enter a matching CP to estimate the level and immediate evolution CP.
4. Select **Details** on either league to compare the spread with a top spread. The settings icon changes the level cap across the app. The default is 50. Level 40 excludes XL power-ups and level 51 models Best Buddy.
5. For a Pokémon that evolves, follow **Compare evolutions** to see all listed branches. Select any IV rank for detailed stats. For an example, try Mudkip with 0/15/15 and 720 CP. Marshtomp can still fit Great League, while Swampert would already be over 1,500 CP.
6. Use **Save to collection** to keep the species, CP and IVs in this browser. In **Collection**, enable **Include evolutions** to search by evolved name or sort by each entry’s best IV rank per league. The comparison prefers the starting Pokémon in a tie. Opening a saved entry shows all its stages.

## Reading the results

- **Overall IV** is the sum of Attack, Defense and HP IVs divided by 45, expressed as a percentage. For example, 13/15/15 gives 95.6%.
- **IV rank** compares all 4,096 spreads for one form at their highest half-level at or below 1,500 or 2,500 CP. Stat product is effective Attack × effective Defense × integer HP. The best product is #1. Ties share competition rank. The displayed product percentage compares the selected spread with the best product. Percentile scales the rank from 0 at #4,096 to 100 at #1.
- **Target CP** assumes power-ups to the calculated level. The CP directly under each evolution name is its estimated CP immediately after evolving, at the original level and with the original IVs. Multiple matching half-levels produce a range. Known over-limit evolutions are excluded from the collection’s best-rank comparison. Without a matching current CP, all evolutions are considered theoretical.
- **PvPoke** is a separate, dated overall ranking of standard forms in the open leagues, independent of the Pokémon’s own IVs. A high IV rank can still belong to a weak species. Shadow bonuses don’t change the ordering of IV spreads, but Shadow forms can perform differently. The app uses standard-form overall ranks. An unranked species has no matching entry in that snapshot.
- Paths follow the cached Pokémon GO evolution feed, including regional branches and intermediate stages. Special events, costumes, gender, traded status, moves, evolution items, random outcomes, encounter IV floors, cup restrictions and release status can affect in-game availability. Check the in-game preview before spending resources. Mega transformations are excluded from the evolution paths.
- OCR can miss nicknames, regional forms, partially obscured type icons and unusual screen layouts. The scanner looks for three segmented bars and uses local Tesseract.js OCR on cropped text. No screenshot is uploaded to a server or saved. Some Pokémon illustrations are loaded by numeric ID from the PokeAPI sprites repository. The collection and level setting are specific to the browser and site origin. Clearing site data removes them.

## Verification and data updates

- `npm test` covers ranking, image recognition, live scan stability, cropping, review decisions, repeat detection and evolution eligibility.
- `npm run scan -- "path/to/appraisal.png"` runs the scanner against a local image and prints both league results.
- `npm run data` updates the cached species, multipliers, evolution paths, artwork mappings and overall ranking snapshot. This step needs internet access. Run tests and rebuild after refreshing. It is not necessary to refresh data at startup.

The data snapshot uses [PvPoke species](https://github.com/pvpoke/pvpoke/blob/master/src/data/gamemaster/pokemon.json), [CP multipliers](https://github.com/pvpoke/pvpoke/blob/master/src/js/pokemon/Pokemon.js), [Great League rankings](https://pvpoke.com/rankings/all/1500/overall/) and [Ultra League rankings](https://pvpoke.com/rankings/all/2500/overall/). See the [PvPoke MIT license](public/PvPoke-LICENSE.txt). Evolution paths use [PoGoAPI](https://pogoapi.net/documentation/) with the [Gimmighoul coin evolution](https://pokemongo.com/news/gocoin) added. Pokémon names and illustrations belong to their respective owners. Artwork and IDs come from [PokeAPI sprites](https://github.com/PokeAPI/sprites) and [PokéAPI](https://github.com/PokeAPI/pokeapi). This is an unofficial fan tool.

## Landscape artwork

The built-in image generation tool produced [public/twilight.png](public/twilight.png) with this prompt.

> Use case: stylized-concept. Asset type: wide background for a creature field guide app. Create a serene tropical coastal landscape at violet twilight, horizontal aspect ratio 1.75:1, edge to edge illustration without any frame. High-end hand-painted 2D Japanese anime background with clean cel-shaded shapes and lovely soft light. Composition is very important: the central half is mostly clear negative space, softly luminous pale lilac to peach sunset sky with gentle wispy pink clouds. A periwinkle violet upper sky with a few small glinting white stars. On the far left and right, misty lavender layers of island mountains taper to a quiet band of sparkling ocean at 70% height. Darker violet palm silhouettes only on the very edges, with the left framing palm tallest. A soft open rounded grassy clifftop in desaturated lavender across the lowest 15%, lighter in its center for a creature to stand on later. A few tiny wildflowers and tufts of grass on lower corners. Airy, calm, whimsical, subtly magical. Attractive primarily lavender purple palette, soft coral pink highlights. No sun, no moon, no characters, no animals, no structures, no symbols, no lettering, no UI.
