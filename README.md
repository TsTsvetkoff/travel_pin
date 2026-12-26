# Trail Atlas

My personal map of Bulgaria: visited places, the 100 НТО, three long hikes (E3, E4, E8) and their certificates.

- **Live site:** https://tstsvetkoff.github.io/travel_pin/ (read-only)
- **Editor:** a small Flask app that runs on your own computer. This is the only place where pins are added.

Both use the same templates, styles and data. There is no build system: Flask, Jinja, plain CSS and JavaScript, and a bundled copy of Leaflet.

## Run the editor

Needs Git and Python 3.10 or newer. Do this once per computer.

Mac or Linux:

```bash
git clone https://github.com/TsTsvetkoff/travel_pin.git
cd travel_pin
mv locations.db locations.old.db
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python app.py
```

Windows PowerShell:

```powershell
git clone https://github.com/TsTsvetkoff/travel_pin.git
cd travel_pin
mv locations.db locations.old.db
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

Then open http://127.0.0.1:5000. Press **Ctrl+C** in the terminal to stop it. The editor answers only on your own computer and has no login, so keep it that way.

The `mv` line matters. `locations.db` (SQLite) is the editor's own copy of your pins, and the one on GitHub can be older than `locations.json`. Without it, the editor builds a fresh one from `locations.json` when it starts. With an old one, saving a pin would remove the newer pins from the website.

**If you added pins on another computer,** do the same here before you start the editor:

```bash
git pull --no-rebase --no-edit origin main
mv locations.db locations.old.db
```

## Add a new place, step by step

Do this on your own computer. The public Add page is read-only. If you have never run the editor there, first follow [Run the editor](#run-the-editor) once.

1. Open a terminal in the project folder and get the latest version:

   ```bash
   git switch main
   git pull origin main
   ```

2. Start the editor with publishing on:

   ```bash
   source .venv/bin/activate
   PAGES_AUTO_PUSH=1 python app.py
   ```

   In Windows PowerShell:

   ```powershell
   .venv\Scripts\activate
   $env:PAGES_AUTO_PUSH="1"
   python app.py
   ```

3. Open http://127.0.0.1:5000/add in your browser.
4. Type the name of the place, for example `Часовникова кула`, and press **Enter**.
5. Click the right match in the list. The numbers are the same on the map. This fills in the name and coordinates, and the type when it is clear.
6. Check the spot on the map. To move it, drag the red pin or click the map.
7. Check **Name** and **Type**, and tick **One of the 100 НТО** if it is one.
8. Click **Save pin**. The page should say "Saved and pushed to GitHub".
9. Click **Add another** for the next place, and repeat from step 4.
10. Wait a few minutes, then look at https://tstsvetkoff.github.io/travel_pin/. Refresh the page if the new pin is missing.
11. When you are done, press **Ctrl+C** in the terminal to stop the editor.

### If something is different

**The place is not found, or you are offline.** Skip steps 4 and 5. Type the name and the coordinates yourself, such as `43.41791, 24.61666`, and choose the type. Publishing still needs the internet.

**The place is outside Bulgaria.** Tick **Search outside Bulgaria too** before searching.

**"You already have a pin here" or "with this name".** There is a pin with the same name or within 150 m. Click it to see it. You can still save the new one.

**"Website sync failed", or Git mentions "divergent branches".** A pin you saved is safe, so do not add it again. Usually GitHub has something newer than your computer. Get it in a second terminal, in the project folder:

```bash
git pull --no-rebase --no-edit origin main
```

Then click **Retry website sync** on the Add page.

**"Automatic publishing is off".** The pin is saved on your computer only. Stop the editor with **Ctrl+C**, start it again as in step 2, open the Add page and click **Retry website sync**. Or publish [by hand](#by-hand).

**The editor does not start and mentions a missing module.** Install the packages again, with `.venv` activated:

```bash
pip install -r requirements.txt
```

**You want a backup of the editor's database on GitHub.** Publishing sends the pins, but not `locations.db` itself:

```bash
git add locations.db
git commit -m "Back up locations.db"
git push origin main
```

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
- It never force-pushes. If something fails, the pin is still saved. See [If something is different](#if-something-is-different).
- `locations.db`, the editor's own database, is not in that commit.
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
- Leaflet 1.9.4 (`static/vendor/`). Icons: Maki and Temaki, CC0.
