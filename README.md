# Trail Atlas

My personal map of Bulgaria: visited places, the 100 НТО, three long hikes (E3, E4, E8) and their certificates.

- **Live site:** https://tstsvetkoff.github.io/travel_pin/ (read-only)
- **Editor:** a small Flask app that runs on your own computer. This is the only place where pins are added.

Both use the same templates, styles and data. There is no build system: Flask, Jinja, plain CSS and JavaScript, and a bundled copy of Leaflet.

## Run the editor

Needs Python 3.10 or newer.

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python app.py
```

On Windows, activate with `.venv\Scripts\activate`. Then open http://127.0.0.1:5000. The editor answers only on your own computer and has no login, so keep it that way.

`locations.db` (SQLite) is the working copy. It is created from `locations.json` on first launch, and an existing one is never overwritten. If you pull a newer `locations.json` made on another computer, back up `locations.db` and remove it, then restart to load the new file.

## Add a pin

1. Open **Add**, type a name, and press Enter or **Search**. Nothing is searched while you type.
2. You get up to 10 matches with their type and municipality, numbered on the map as well. None is chosen for you.
3. Pick one. Name and coordinates are filled in, and the type too when OpenStreetMap makes it clear. Everything stays editable, and a name you typed yourself is kept.
4. To adjust the spot, drag the pin, click the map, or focus the pin and use the arrow keys.
5. **Save pin**, then **Add another**.

You can skip the search and type coordinates such as `43.41791, 24.61666`. That also works offline.

The page warns when a saved pin has the same name or lies within 150 m, and shows it. You can still save.

Search covers Bulgaria and answers in Bulgarian. Tick **Search outside Bulgaria too** for the rest of the world.

### How the search behaves

The Flask app asks OpenStreetMap's [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) service, never the browser, and follows its rules:

- at most one request per second for the whole app, also across restarts;
- a User-Agent that names this app (set `NOMINATIM_USER_AGENT` to change it);
- answers are kept in `search_cache.db` for 90 days, and "nothing found" for one day. The file is not in Git and is safe to delete;
- an 8 second timeout, and a pause when Nominatim asks for one.

## Publish

GitHub Pages serves the **`docs/` folder of the `main` branch** (Settings → Pages → Deploy from a branch → `main`, `/docs`). There is no GitHub Actions workflow in this repository. Every save rebuilds `docs/`, and the pin is online once `docs/` is pushed to `main`.

### Automatically

Start the editor on `main` with publishing switched on:

```bash
git switch main
git pull origin main
PAGES_AUTO_PUSH=1 python app.py
```

In PowerShell, run `$env:PAGES_AUTO_PUSH="1"` first, then `python app.py`.

Each saved pin is then committed together with `docs/` and pushed. The live site updates a few minutes later. An ordinary `git push origin main` must already work on your computer.

- Only `locations.json` and `docs/` go into that commit. Other staged files stay out of it, but earlier commits on your branch are pushed too. `docs/` is built from your current templates, so unfinished design changes would go online with it.
- It never force-pushes. If something fails, the pin is still saved. Fix the cause (often `git pull origin main`), then use **Retry website sync** on the Add page. Do not add the pin again.
- `locations.db`, the editor's own database, is not in that commit. Commit it yourself when you want a backup of it on GitHub.
- `PAGES_REMOTE` (default `origin`) and `PAGES_BRANCH` (default `main`) change the target.

### By hand

Without `PAGES_AUTO_PUSH=1`, nothing is sent. When you are ready:

```bash
git add locations.json docs
git commit -m "Update travel pins"
git push origin main
```

After changing templates, styles, hikes or certificates, run `python build_static.py --output docs` first and commit those files as well.

Keep `docs/.nojekyll`; without it GitHub tries to process the files with Jekyll.

Never put a GitHub token in templates or JavaScript. The public Add page is read-only and only links to the local editor.

## Preview the public site

```bash
python build_static.py
python -m http.server 8000 --directory _site
```

Open http://127.0.0.1:8000. Opening the HTML files directly does not work, because browsers block local data files.

## Tests

```bash
python -m unittest discover -s tests
```

Frontend tests need Node.js 18 or newer, with the Python environment active:

```bash
python build_static.py
npm install
npm test
```

They use temporary databases and JSON files, never your real pins, and Nominatim is always mocked. If `python3` is not the Python with Flask, set `PYTHON` to its path.

## Change other content

| What | How |
| --- | --- |
| Hikes | `python scripts/import_gpx.py /path/to/gpx-folder` with exactly one E3, E4 and E8 file (`.gpx` or `.gpx.gz`) |
| Certificates | Put the image in `static/diplomas/`, add its title to `DIPLOMAS` in `places.py`, then `pip install pillow` and `python scripts/make_previews.py` |
| Settlements for Nearby | `python scripts/import_cities.py` |
| Relief map and elevation profiles | `pip install numpy pillow`, then `python scripts/build_relief.py` |

Then rebuild and publish as above. Colours, type and other design rules are in [DESIGN.md](DESIGN.md).

Useful addresses: `/?search=…&category=Cave&sto_nto=yes`, `/?trails=only`, `/?place=ID`, `/?hike=E4`, `/city_search?city=Плевен&km=30`.

## Data and credits

- Pins, GPS tracks and certificates are personal data of the owner. Tracks are simplified to about 12 m for display and split where the recording has gaps; dates are recording dates, not official stages.
- Place search and detailed map: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
- Settlements: [GeoNames](https://www.geonames.org/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), retrieved 4 October 2026.
- Relief and coastlines: see [static/map/ATTRIBUTION.txt](static/map/ATTRIBUTION.txt).
- Fonts: Commissioner and Ysabeau, SIL Open Font License (`static/fonts/`).
- Leaflet 1.9.4 and Leaflet.markercluster 1.5.3 (`static/vendor/`). Icons: Maki and Temaki, CC0.
