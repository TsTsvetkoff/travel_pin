# Trail Atlas for iPhone: build plan

This is the plan for turning Trail Atlas into a real iOS app. It is written for the agent that will build it, and it assumes no knowledge of earlier conversations. Facts marked *(measured)* were checked in this repository on 26 December 2026.

**In one sentence:** a native iPhone app that shows every saved place and hike without internet, and lets the owner add a place while standing at it, while the website and the local editor keep working exactly as they do now.

## Contents

1. [Rules for the agent](#1-rules-for-the-agent)
2. [Scope](#2-scope)
3. [Decisions](#3-decisions)
4. [What exists today](#4-what-exists-today)
5. [How the app is put together](#5-how-the-app-is-put-together)
6. [Phases](#6-phases)
7. [The phone-to-computer file](#7-the-phone-to-computer-file)
8. [Traps](#8-traps)
9. [Final acceptance test](#9-final-acceptance-test)
10. [Ideas for later and optimizations](#10-ideas-for-later-and-optimizations)
11. [Sources](#11-sources)
12. [Progress log](#12-progress-log)

---

## 1. Rules for the agent

1. Read this file, then `PRODUCT.md`, `DESIGN.md` and `README.md`, before writing code.
2. Do the phases in order. A phase is finished only when every line under **Done when** is true and you have checked it yourself.
3. Tick the boxes and add a line to the [progress log](#12-progress-log) in the same commit as the work.
4. **Stop and ask the owner** at every line marked 🛑. Do not guess these.
5. If something here turns out to be wrong or outdated, say so, correct this file, then continue.

**Never do these:**

- Never merge or push to `main` without the owner's approval for that specific change. Work on a branch.
- Never test with the real `locations.db` or `locations.json`. Use copies in a temporary folder.
- Never change the fields of `locations.json` or the `locations` table. The owner also edits `locations.db` directly in a database tool, and that must keep working.
- Never break the website: its URLs and filter parameters, relative paths under `/travel_pin/`, CSRF protection, input validation, "Retry website sync", or the read-only public `/add/` page.
- Never put a GitHub token, an Apple Team ID, a home address or any other private value in the repository. **It is public.** Never put a token in browser code at all.
- Never call Nominatim from the app. Only the Flask editor may use it, under the rules at the top of `geocoder.py`.
- Never download OpenStreetMap's own map tiles in advance. Their policy forbids it.
- Never add React, a web build system or a wrapper that only shows the website.

---

## 2. Scope

**Version 1 does this:**

- Map of all places on the relief map, with the same pins as the website, fully offline.
- List, search, filters by type and by 100 НТО.
- Nearby: places around a settlement, or around the phone.
- The three hikes with their recorded lines and elevation profiles.
- Certificates.
- New pins from the website appear by themselves when there is internet.
- Add a place on the spot, offline, and move it to the computer later.

**Version 1 does not do this:** accounts, a server, photos, visit dates, hike recording, push notifications, iCloud, Android, an iPad layout, App Store release. See [section 10](#10-ideas-for-later-and-optimizations).

---

## 3. Decisions

### Made by the owner. Do not reopen.

| Topic | Decision |
| --- | --- |
| Pins | Exactly two kinds: purple for the 100 НТО, blue for everything else. Round, white ring, icon of the place type inside. No black pins. |
| Crowded places | Every place keeps its own visible pin. Never merge pins. Edges may overlap a little, or pins may get small. |
| Numbers | No numbers on the map. |
| Hikes | E3, E4 and E8 are the same solid red line. |
| Theme | Light only, also when the phone is in dark mode. |
| Map | The painted relief map is the overview. |
| Language | Interface in English, place names in Bulgarian. "100 НТО" stays in Cyrillic. |
| Cost | The owner wants to use the app without paying Apple's yearly fee. |

### Defaults, until the owner says otherwise

| Topic | Default | Why |
| --- | --- | --- |
| Who it is for | Only the owner | Decides whether the paid account is ever needed |
| Website | Stays, and stays the public version | The app reads the same data |
| Master copy of the pins | `locations.db` on the computer | Nothing about the current workflow changes |
| Technology | Swift and SwiftUI, iOS 17 or later | Native map speed, location and offline use; iOS 17 has the Bulgarian text support needed here |
| Map engine | MapLibre Native 7.x | Free and open, and it can read a map file stored on the phone |
| Code location | `ios/` in this repository | One source for data, icons and rules |

### 🛑 Ask the owner before Phase 2

1. Is there a Mac that can run a current Xcode? Without one the app cannot be installed on a phone.
2. Which iPhone, and which iOS version?
3. Are the defaults above right?

---

## 4. What exists today

### Data flow

```text
locations.db  ──export──▶  locations.json  ──build_static.py──▶  docs/  ──GitHub Pages──▶  website
     ▲
     ├── Flask editor at http://127.0.0.1:5000/add
     └── the owner's database tool, followed by "Retry website sync"
```

`publishing.py` commits only `locations.json` and `docs/`. It pushes only when `PAGES_AUTO_PUSH=1`, and only when `main` is checked out.

### Files the app needs

| File | Content *(measured)* | Notes |
| --- | --- | --- |
| `locations.json` | 427 places, 122 of them 100 НТО; 81 KB, 14 KB compressed | Fields: `id`, `name_bg`, `latitude`, `longitude`, `category`, `sto_nto` |
| `static/data/hikes.geojson` | E3: 24 parts, 4,484 points. E4: 13 parts, 2,335. E8: 11 parts, 3,050 | `MultiLineString`; the gaps between parts are real |
| `static/data/cities.json` | 5,972 settlements, 1.08 MB | `keys` holds the search spellings, already normalized |
| `static/map/relief-light.webp` | 2284 × 1488 pixels, 243 KB | Web Mercator; corners below |
| `static/map/land.json` | Land shapes around Bulgaria, 153 KB | One `MultiPolygon` |
| `static/map/profiles.json` | 96 heights in metres for each hike | Keys `E3`, `E4`, `E8` |
| `static/icons.svg` | 19 type icons, plus `star` and `dot` | Symbol id = category name through `slug()` in `places.py` |
| `static/diplomas/` | 5 certificates, 18.9 MB as PNG; small previews in `previews/` | Titles are in `DIPLOMAS` in `places.py` |

Relief corners: west 22.33795, south 41.23238, east 28.61115, north 44.23339.

### Code that defines the behaviour

Port the behaviour of these functions. Where this plan and the code differ, the code is right.

| Behaviour | Source |
| --- | --- |
| How close pins move apart | `spread()` and `arrange()` in `static/app.js` |
| When pins become dots, connecting lines, room around the selected pin | `makePins()` in `static/app.js` |
| Room kept free for city names; mountain and city labels | `cityRoom()`, `RANGES`, `CITIES` in `static/app.js` |
| Distance, nearby, similar pins, name comparison, settlement search | `places.py` |
| Colours | tokens at the top of `static/style.css` |
| Bulgarian names of the types | `CATEGORY_MAP_BG_TO_EN` in `places.py` |

---

## 5. How the app is put together

```text
ios/
  project.yml              XcodeGen definition of the project
  TrailAtlas.xcodeproj     generated and committed, so the owner only needs Xcode
  TrailAtlasCore/          Swift package: data, search, distances, pin layout. No UI, no MapLibre.
  TrailAtlas/              the app: SwiftUI screens and the map
  TrailAtlasUITests/
  scripts/resources.py     prepares icons and fonts from static/
  Local.xcconfig.example   where the Team ID goes; the real Local.xcconfig is ignored by Git
```

- **No database on the phone.** 427 places fit easily in memory. Load the JSON at start.
- **Three layers of data, newest valid one wins:** a copy built into the app, the last good download, the live file.
- **Pins added on the phone** live in their own file, separate from the downloaded data, so an update can never erase them.
- **`TrailAtlasCore` has no Apple UI imports**, so its tests run quickly, also on Linux.
- **Shared test cases.** Expected results are generated from the existing Python and JavaScript code and checked by the Swift tests. This is what keeps the app and the website in agreement.

---

## 6. Phases

### Phase 0: Get ready

- [ ] 0.1 🛑 Get answers to the three questions in [section 3](#3-decisions).
- [ ] 0.2 Create a branch in a **separate worktree**, so the owner's copy stays on `main` and automatic publishing keeps working:

  ```bash
  git worktree add ../travel_pin-ios -b ios-app origin/main
  ```

- [ ] 0.3 Set up the new folder and confirm that the existing tests pass before changing anything:

  ```bash
  cd ../travel_pin-ios
  ```
  ```bash
  python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
  ```
  ```bash
  npm install
  ```
  ```bash
  python build_static.py
  ```
  ```bash
  python -m unittest discover -s tests
  ```
  ```bash
  npm test
  ```

- [ ] 0.4 On the Mac, note the versions of macOS, Xcode and Swift in the progress log.

**Done when:** the questions are answered, the tests pass, and the owner's folder is still on `main`.

### Phase 1: Prepare the data (Python, no Mac needed)

This phase is useful even if the app is never built.

- [ ] 1.1 **Never lose pins to an old database.** Check first whether this is already fixed. The problem: `locations.db` is only filled from `locations.json` when it does not exist, and `export_locations()` overwrites `locations.json`. With an old `locations.db`, saving one pin therefore removes newer pins from the website. In a test, 429 pins became 428 *(measured)*.
  - 🛑 Agree on the solution with the owner, because it must respect pins that were deleted on purpose.
  - Suggested: when `locations.json` holds ids that the database does not, refuse to export, list the names, and offer "add them" or "they were deleted".
- [ ] 1.2 **One file for the app.** Let `build()` in `build_static.py` also write `static/data/app.json` in the output folder, after the static files are copied:

  ```json
  {
    "schema": 1,
    "categories": [{"name": "Peak", "name_bg": "Връх", "icon": "peak"}],
    "locations": ["the rows of locations.json, unchanged"],
    "certificates": [{"file": "kom_emine.png", "title": "E3 · Kom–Emine", "name": "…", "year": "2022", "hike": "E3"}]
  }
  ```

  - No date or time in it. Otherwise every build looks like a change and creates an empty commit.
  - The app reads it from `https://tstsvetkoff.github.io/travel_pin/static/data/app.json`.
- [ ] 1.3 Add `scripts/make_test_cases.py` and a small Node script that write `ios/TrailAtlasCore/Tests/Fixtures/`. Use made-up places plus a frozen copy of the real ones, so the tests do not change with every new pin. Cover:
  - distance, nearby and similar pins, from `places.py`;
  - settlement search, including "Бяла", which matches three settlements;
  - `slug()` for all 19 types;
  - `arrange()` at website zoom 6.2, 7.5, 9 and 12, for all places and for only the 100 НТО.
- [ ] 1.4 Python tests: `app.json` has the same places as `locations.json`, every icon exists, and two builds in a row give identical files.

**Done when:** all old and new tests pass, `docs/` changed only by the new file, and the owner has approved the merge to `main`. 🛑

### Phase 2: The core package

- [ ] 2.1 Create `TrailAtlasCore` with the types `Place`, `Category`, `Hike`, `Settlement`, `Certificate` and `NewPin`.
- [ ] 2.2 Read `app.json`, `hikes.geojson`, `cities.json` and `profiles.json`.
- [ ] 2.3 Port distance, nearby, similar pins, name comparison and settlement search.
- [ ] 2.4 Port `spread()` and `arrange()`.
- [ ] 2.5 Test everything against the cases from step 1.3. Compare distances to within 1 m, and pin positions to within 0.5 points.
- [ ] 2.6 Add the rule from the website's tests: at every zoom, no two pins are closer than 0.6 of their size.

**Done when:** `swift test` passes, and `arrange()` for all places takes under 30 ms on the owner's iPhone in a release build.

### Phase 3: The map

- [ ] 3.1 **Try the hardest part first.** Build a throwaway screen with MapLibre, the relief image and all 427 pins, moved apart by `arrange()`, on a real iPhone. Choose one approach and write the reason in the progress log:
  - **A, preferred:** one symbol layer, with position offsets stored on each place.
  - **B, if A is not smooth or exact enough:** pins drawn in a transparent view above the map.
- [ ] 3.2 Create the project with XcodeGen: iOS 17, iPhone only, light appearance forced (`UIUserInterfaceStyle` = `Light`), MapLibre through Swift Package Manager with an exact version.
- [ ] 3.3 Prepare resources with `ios/scripts/resources.py`: one image per type icon from `icons.svg`, and the fonts. Take data files directly from `static/`; never keep a second copy by hand.
- [ ] 3.4 Layers from bottom to top: sea colour, land, relief image, hikes, connecting lines, labels, pins, selected pin.
- [ ] 3.5 Pins: two colours, white ring, thin outline, type icon, gold star on the 100 НТО. Selected pin: larger, gold ring, on its exact spot, with neighbours making room.
- [ ] 3.6 Calculate the layout again when a zoom ends, away from the main thread, and drop results that are out of date.
- [ ] 3.7 Tapping: pick the nearest pin within 22 points. When pins are dots, the first tap zooms in by two levels, as on the website.
- [ ] 3.8 Close up, show OpenStreetMap's standard tiles when there is internet, with a User-Agent that names the app, and no downloading in advance. Phase 7 replaces this.
- [ ] 3.9 Show "© OpenStreetMap contributors" on the map, and a Credits screen with everything from `static/map/ATTRIBUTION.txt` and the end of `README.md`.

**Done when:** in airplane mode the whole country and all pins appear, moving the map is smooth on the owner's iPhone, and screenshots next to the website show the same pins in the same places. 🛑 Show the owner these screenshots before going on.

### Phase 4: Everything else you can look at

- [ ] 4.1 **Main screen:** full-screen map with a native sheet in three heights. The sheet holds search, filters and the list. The map stays usable behind it.
- [ ] 4.2 **List and map are one thing:** choosing a row moves the map, choosing a pin scrolls to its row, moving the map narrows the list, "Show all" undoes it.
- [ ] 4.3 **Place details:** name, type, 100 НТО, "Open in Maps", "Copy coordinates".
- [ ] 4.4 **Nearby:** around a settlement, or "Around me". Ask for location only when that button is pressed.
- [ ] 4.5 **Hikes:** show and hide, dates, elevation profile, and jump to the hike on the map.
- [ ] 4.6 **Certificates:** previews are built in; load the full image when it is opened, then keep it.
- [ ] 4.7 **Accessibility:** VoiceOver uses the list and skips the map pins, text follows the system text size, movement respects Reduce Motion, touch areas are at least 44 × 44 points, and colour is never the only signal.
- [ ] 4.8 Every empty state and error says what happened and what to do.

**Done when:** every item in [section 2](#2-scope) except updating and adding works in airplane mode, also with the largest text size.

### Phase 5: Update by itself

- [ ] 5.1 When the app opens, ask for `app.json` and `hikes.geojson`, at most once every 15 minutes, using `ETag` and `If-None-Match`. Pull down on the list to check now.
- [ ] 5.2 Accept a download only if it can be read, `schema` is known, and every place is valid. Save it whole or not at all, and keep the last good copy.
- [ ] 5.3 If more than 20 places disappear at once, keep the old data and tell the owner. That is more likely a mistake than a wish.
- [ ] 5.4 An unknown type gets the `dot` icon instead of an error.
- [ ] 5.5 Show when the data was last updated.

**Done when:** automated tests cover no internet, a broken file, an unknown schema and a large loss of places, and a new pin on the website shows up in the app. GitHub Pages can take about 10 minutes to show a change.

### Phase 6: Add a place on the phone

- [ ] 6.1 **"I'm here" button.** Get the position, show its accuracy, and wait up to 15 seconds for 30 m or better. The owner can move the map under a fixed cross to correct it, or enter coordinates.
- [ ] 6.2 **Form:** name, type with icon, 100 НТО. Same rules as `add_location()` in `app.py`: name of 1 to 200 characters, valid coordinates, known type.
- [ ] 6.3 **Warn about similar pins** with the same name or within 150 m. Never block saving.
- [ ] 6.4 **Save first.** Write the pin to `Documents/new-pins.json` before showing success. Make the folder visible in the Files app, so pins can be rescued even when the app cannot be opened.
- [ ] 6.5 New pins appear on the map at once, marked "Not on the website yet". They can be edited and deleted.
- [ ] 6.6 **Send to computer:** the iOS share sheet with the file from [section 7](#7-the-phone-to-computer-file), for AirDrop, mail or Files.
- [ ] 6.7 **Receive on the computer:** "Import from phone" on the local `/add` page.
  - CSRF protection, the same validation as the form, and a review list before anything is saved.
  - One database transaction for all pins, then one normal export and publish.
  - Importing the same file twice adds nothing. Remember imported `uuid` values in a new table of their own, and also skip a pin with the same name within 150 m.
  - The public `/add/` page stays read-only and must not show the import.
- [ ] 6.8 When the website has the pin, hide the phone's copy. Match by the same name within 150 m, or the same type within 20 m. If nothing matches, keep it and offer "Already on the website". **Never delete an unsent pin automatically.**

**Done when:** in a throwaway copy of the project, a pin made in airplane mode reaches the website files through the import, a second import changes nothing, and closing the app at any moment loses no saved pin.

### Phase 7: Detailed map without internet

- [ ] 7.1 Make a map file of Bulgaria with the [pmtiles tool](https://docs.protomaps.com/pmtiles/cli). Sizes for the box around Bulgaria *(measured)*:

  | Greatest detail | Size |
  | --- | --- |
  | zoom 12 | 79 MB |
  | zoom 13 | 145 MB |
  | zoom 14 | 254 MB |
  | zoom 15 | 458 MB |

  Check the size first, with the date of a recent build in place of `YYYYMMDD`:

  ```bash
  pmtiles extract https://build.protomaps.com/YYYYMMDD.pmtiles bulgaria.pmtiles --bbox=22.3,41.2,28.7,44.3 --maxzoom=14 --dry-run
  ```

  Then run it without `--dry-run`. A border shape with `--region` instead of `--bbox` leaves out the neighbours and makes it smaller.
- [ ] 7.2 Compare zoom 13 and 14 around Musala and on the E3. Choose the smallest one that shows hiking paths well enough.
- [ ] 7.3 🛑 Host the file as a GitHub Release file, with the owner's approval. Never commit it: GitHub refuses files over 100 MB, and every version would stay in the history.
- [ ] 7.4 In the app: "Download detailed map", with size, progress, resume, checksum and delete. Wi-Fi only unless the owner allows mobile data. Keep it out of the iCloud backup.
- [ ] 7.5 Draw it with a style in the website's colours, with paths, huts, springs and contours if the data has them. Fonts and icons for the style must be stored in the app.
- [ ] 7.6 Stop using OpenStreetMap's tile server once the file is installed.

**Done when:** in airplane mode you can zoom from the whole country to a hiking path near Musala.

### Phase 8: Put it on the phone

- [ ] 8.1 App icon, launch screen and the name "Trail Atlas".
- [ ] 8.2 Write `ios/README.md` for the owner in simple steps: connect the phone, choose the personal team, press Run, trust the app, and **do it again every 7 days**.
- [ ] 8.3 Test on the phone that installing again keeps the new pins, and that `new-pins.json` can be opened in Files after the 7 days are over. If it cannot, tell the owner clearly to send pins before then.
- [ ] 8.4 Add `.github/workflows/ios.yml`: core tests on Linux, app build and tests on macOS, only when `ios/` or shared data changes.
- [ ] 8.5 Run the [final acceptance test](#9-final-acceptance-test).
- [ ] 8.6 🛑 Show the owner the result and ask for approval to merge.

**Limits of a free Apple account:** the app stops opening after 7 days until it is installed again from the Mac; at most 3 devices and 3 apps per device; no TestFlight, App Store, push notifications or iCloud. The paid program costs 99 USD a year. 🛑 Never sign up or pay for the owner.

---

## 7. The phone-to-computer file

Name: `trail-atlas-pins-2027-05-14.json`. Add `trail-atlas-pins-*.json` to `.gitignore`.

```json
{
  "format": "trail-atlas-pins",
  "version": 1,
  "pins": [
    {
      "uuid": "6F0E2C1A-3B7D-4E55-9C1B-2D9C7A5E8F10",
      "name_bg": "връх Мусала",
      "latitude": 42.17925,
      "longitude": 23.58531,
      "category": "Peak",
      "sto_nto": 1,
      "created_at": "2027-05-14T10:32:00Z",
      "accuracy_m": 6
    }
  ]
}
```

- `category` is the English name, as in `locations.json`. `sto_nto` is 0 or 1.
- `uuid`, `created_at` and `accuracy_m` are for the import only. They do not go into `locations.json`.
- Refuse an unknown `format` or a newer `version` with a clear message, and save nothing.
- The Flask app accepts at most 64 KB per request, enough for about 200 pins. If a file is larger, say so clearly.

---

## 8. Traps

| Trap | What to do |
| --- | --- |
| MapLibre and the website count zoom differently | MapLibre zoom = website zoom − 1. The change to detail at website zoom 9 is 8 in MapLibre, and 7.2 is 6.2. World width in points is `512 × 2^zoom` in MapLibre. |
| MapLibre multiplies `icon-offset` by `icon-size` | Divide each offset by the icon size before storing it. |
| The pin layout assumes north is up | Turn off rotating and tilting the map. |
| Map text needs font files that are normally downloaded | Draw the few mountain and city names as images with the app's font, so they work offline. |
| iOS cannot use the website's `.woff2` fonts | Take the `.ttf` files of Commissioner and Ysabeau Italic from Google Fonts, with their licences. |
| Bulgarian letters differ from Russian ones | Set the text language to Bulgarian, and check в, г, д, и, к, л, п, т and ж against the website. |
| `hikes.geojson` contains another red, `#c93636` | Ignore it. Use `--trail`, `#cc1026`. |
| `sto_nto` is the number 0 or 1, not true or false | Read it as a number. |
| 14 names start or end with a space, and 3 names occur more than once | Remove spaces only for display. Use `id`, never the name, as identity. |
| One id below 428 is missing | Ids have gaps. Never use them as positions. |
| Lines between the parts of a hike | Never connect them. The gaps are real. |
| Photos and exported files contain exact positions | Never commit them to this public repository. |
| Removing the app also removes unsent pins | Say so in the app and in `ios/README.md`. Always install over the old version with the same bundle id. |

---

## 9. Final acceptance test

On a real iPhone, not only in the simulator:

- [ ] Airplane mode, first start after installing: the map, all places, hikes and nearby work.
- [ ] The number of places matches the website.
- [ ] Two kinds of pins, no numbers, no black pins, no merged pins, all three hikes in the same red, light in dark mode.
- [ ] Search finds "мусала" and "Мусала"; nearby finds "Плевен" and "Pleven", and asks which "Бяла".
- [ ] A new website pin appears in the app.
- [ ] A new phone pin reaches the website files through the import, once.
- [ ] Turning off location access leaves a usable app with a clear message.
- [ ] VoiceOver, the largest text and Reduce Motion work.
- [ ] The website looks and works as before, and all Python and Node tests pass.
- [ ] No private value in the Git history of the branch.

---

## 10. Ideas for later and optimizations

🛑 Each of these needs the owner's approval first. The most useful are at the top of each table.

### Quick wins for the website and repository

| Idea | Gain |
| --- | --- |
| Save full certificates as WebP | 18.9 MB becomes about 1.4 MB at the same pixel size *(measured at quality 88)*. They are stored twice, in `static/` and `docs/`. |
| Stop tracking `.idea/` and `.DS_Store` | Cleaner changes. They are already in `.gitignore`. |
| Edit and delete buttons in the editor | Not needed now; the owner prefers to edit the database directly. |

Not worth doing: removing foreign spellings from `cities.json`. It saves only 3% *(measured)*.

### New features

| Idea | Notes |
| --- | --- |
| Visit date and photos | Keep them in a separate file with the place `id` as key, so `locations.json` does not change. Remove the position from photos before publishing. |
| "Which of the 100 НТО am I missing?" | The strongest reason for others to use the app. This repository only has visited places, so it needs the official list and permission to use it. |
| "I'm here" from the Lock Screen, Action button or Siri | Fastest way to add a pin. Check what the free account allows. |
| Record a hike with the screen locked | Needs background location and careful battery use. Whether the free account allows it is **not confirmed**; check Apple's capability table in Xcode first. |
| Statistics | Places per type, highest peak, share of the 100 НТО, days walked. All from existing data. |
| Send pins without a computer | Needs a small server with a login, or a GitHub token limited to this repository and stored only in the phone's Keychain. The token must never reach the repository or the website. Decide the master copy first, because the computer would no longer be the only one. |
| Release for other hikers | Needs the paid account, a privacy policy, a "start with an empty map" mode and Apple's review. |

### If the 7-day limit becomes annoying

Make the current website installable on the Home Screen, with the places stored offline. It is free, never expires and works on Android too. The owner said "not now" to this, so do not build it unasked.

---

## 11. Sources

Read in December 2026. Check them again before relying on them.

- Free account limits: [Apple, Choosing a Membership](https://developer.apple.com/support/compare-memberships/)
- What each account type may use: [Apple, Supported capabilities (iOS)](https://developer.apple.com/help/account/reference/supported-capabilities-ios/)
- Rules for App Store uploads: [Apple, Upcoming Requirements](https://developer.apple.com/news/upcoming-requirements/)
- Map engine, version 7.1.0, iOS 15.5 or later: [MapLibre Native changes](https://github.com/maplibre/maplibre-native/blob/main/platform/ios/CHANGELOG.md)
- Map files on the phone, `pmtiles://file://`: [MapLibre, PMTiles on iOS](https://github.com/maplibre/maplibre-native/blob/main/platform/ios/MapLibre.docc/PMTiles.md)
- Map data to extract from: [Protomaps, Basemap Downloads](https://docs.protomaps.com/basemaps/downloads). The sizes in Phase 7 come from its official mirror of version 4.
- No offline downloads from OpenStreetMap's servers: [Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/)
- Place search rules: [Nominatim Usage Policy](https://operations.osmfoundation.org/policies/nominatim/)

---

## 12. Progress log

| Date | Phase | What was done, what was decided, what is open |
| --- | --- | --- |
| 2026-12-26 | – | Plan written. Nothing built yet. |
