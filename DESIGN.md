# Design: a relief wall map

Trail Atlas looks like the painted relief map on a Bulgarian classroom or mountain hut wall. The map fills the window, and the panel beside it is the Black Sea.

## Rules the owner set

- **Two kinds of pin only,** the round ones from the first version of the site. Purple is one of the 100 НТО, blue is any other place. The icon inside is the type of place, the same in the list and on the map. On the map a 100 НТО pin also has a small gold star, so the kinds never depend on colour alone. Both have a white ring. No black pins.
- **Every place has its own pin, and none disappears behind another.** Pins are never merged. Close pins move apart and shrink a little; where it is crowded their edges may overlap, but the icons stay readable. On a phone the whole country shows dots, with a star for the 100 НТО; they become icon pins after zooming in. In close views a thin line joins a pin that moved to its exact spot. The selected pin always sits on its exact spot. See `arrange()` in `static/app.js`.
- **No numbers on the map.** Numbers appear only on search matches in the editor.
- **All E trails are the same solid red line.** The badge at the end of each, the hikes card and the name on hover tell them apart.
- **Light theme only,** also on devices set to dark mode.

## Colour

Tokens are at the top of `static/style.css`.

| Token | Use |
| --- | --- |
| `--sea`, `--land`, `--plate` | page and panel; land outside Bulgaria; header, fields and cards |
| `--ink`, `--soft` | text; secondary text |
| `--act`, `--on-act` | buttons, links, selection, focus ring |
| `--pin`, `--nto`, `--pin-edge` | the two pins and their thin outline |
| `--gold`, `--gold-ink` | the ring around the selected pin and around similar pins |
| `--trail`, `--new` | hikes; the pin being added |

Text has at least 4.5:1 contrast and controls at least 3:1. Colour never carries meaning alone.

## Type

- **Commissioner** for everything in the interface. It has true Bulgarian letterforms, so mark Bulgarian text with `lang="bg"`.
- **Ysabeau Italic**, widely spaced, only for mountain ranges and the sea on the map.

## Layout

- From 1231 px: map, 404 px panel, hikes card at the bottom left.
- 821–1230 px: the hikes fold behind a button.
- Up to 820 px: the panel becomes a sheet with three heights (drag or tap the handle). The middle one always fits at least one place.
- Touch targets are 44 px where space allows. The page works from 360 px.

## Behaviour

- List and map mirror each other: choosing a row moves the map, choosing a pin scrolls to its row. Moving the map by hand narrows the list, and "Show all" undoes it. A rebuilt list shows the selected place, or starts at the top.
- The list is one keyboard stop with arrow keys inside. Pins are hidden from screen readers because the list has them all.
- A pin's name on hover is for a mouse only. A tap opens the popup and nothing else.
- Below zoom 9 the bundled relief is shown and works offline. From zoom 9, OpenStreetMap tiles take over.
- Motion lasts 0.2–0.7 s, only to show where something went, and is off with reduced motion.
