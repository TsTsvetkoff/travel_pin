# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The owner: one person who has walked and driven across Bulgaria for years and keeps the record here. They use it two ways: at a desk, adding a place they just visited through the local Flask editor, and anywhere, opening the public site to look up or show where they have been. *(Inferred from the brief: friends and fellow hikers receive the public link and browse it, mostly on phones.)*

## Product Purpose

Trail Atlas is a personal map of visited places in Bulgaria. It answers "have I been there, what was near it, and what is still ahead" and shows three long-distance hikes as they were really walked. Success: the map is readable and useful at first glance on any screen, and adding a new place takes seconds instead of a trip through another website.

## Positioning

Every pin is a place one person has actually been, and every line is their own GPS recording, not a guidebook route.

## Operating Context

- Adding pins works only in the local Flask editor (`python app.py`), on the owner's own computer.
- The public site is static GitHub Pages output, rendered from the same Jinja templates.
- Place names are mostly Bulgarian; the interface copy is English.

## Capabilities and Constraints

- Saved places (427 at the time of the redesign, 122 of them "100 НТО" national tourist sites) in 19 categories.
- Three recorded hikes: E3 Kom–Emine, E4 Five Mountains, E8 Rila–Rhodope.
- Five certificates.
- "Nearby" finds saved places within a radius of a Bulgarian settlement, offline from bundled GeoNames data.
- Flask, Jinja, vanilla JS and vendored Leaflet. No React, no build system, no runtime CDN.
- Filter state lives in the URL (`search`, `category`, `sto_nto`, `trails`); those parameters and all page URLs are stable.
- OpenStreetMap and GeoNames attribution must stay visible.
- Nominatim is called only by the Flask app, on explicit submit, at most once a second, with a cache.

## Brand Commitments

- Name: Trail Atlas. Subtitle in use: My Bulgaria.
- "100 НТО" stays in Cyrillic; it is the official abbreviation.
- The owner rejected the previous look: cream background, serif italic headline, tiny uppercase labels, identical white cards.

## Evidence on Hand

- `locations.json`, `static/data/hikes.geojson`, `static/data/cities.json`, `static/diplomas/*.png` are real. There are no photographs of the places; do not imply there are.

## Product Principles

1. The map is the product. Nothing may push it out of the first screen.
2. Names are the content: Cyrillic must be set well and never truncated without a way to read it.
3. List and map are one thing seen two ways; acting on one always shows in the other.
4. The owner decides. Search suggests, the owner picks, edits and overrides.
5. A saved pin is never lost, whatever happens to the network, Git or the build.

## Accessibility & Inclusion

WCAG 2.2 AA contrast, full keyboard use, reduced motion, light theme only, widths from 360 px. Meaning is never carried by colour alone.
