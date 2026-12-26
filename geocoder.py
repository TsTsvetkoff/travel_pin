"""Place search for the local editor, through OpenStreetMap's Nominatim service.

Follows https://operations.osmfoundation.org/policies/nominatim/ :
  * the Flask app makes the request, never the browser, and only on explicit submit;
  * at most one request per second for the whole app, also across restarts;
  * a User-Agent that names this app;
  * repeated searches are answered from a cache on disk (search_cache.db, not in Git);
  * after a "slow down" answer, the app stays quiet for a while.
"""
import json
import os
import sqlite3
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import closing
from pathlib import Path
from threading import Lock

URL = 'https://nominatim.openstreetmap.org/search'
USER_AGENT = 'TrailAtlas/2.0 (personal map of visited places; local editor)'
MAX_RESULTS = 10
TIMEOUT = 8
MIN_INTERVAL = 1.0
COOL_DOWN = 60
KEEP_RESULTS = 90 * 24 * 3600
KEEP_EMPTY = 24 * 3600

# OSM tag -> category, only where the meaning is clear. Anything else stays the owner's choice.
CATEGORY_FOR_TYPE = {
    'castle': 'Fortress', 'fort': 'Fortress', 'fortress': 'Fortress', 'citywalls': 'Fortress',
    'cave_entrance': 'Cave',
    'park': 'Park / Landmark', 'monument': 'Park / Landmark', 'memorial': 'Park / Landmark', 'viewpoint': 'Park / Landmark',
    'monastery': 'Monastery',
    'peak': 'Peak', 'volcano': 'Peak',
    'rock': 'Rock Formation', 'stone': 'Rock Formation', 'arch': 'Rock Formation',
    'museum': 'Museum', 'gallery': 'Museum',
    'gorge': 'Gorge / Eco Trail',
    'island': 'Island', 'islet': 'Island',
    'water': 'Lake / Reservoir', 'lake': 'Lake / Reservoir', 'reservoir': 'Lake / Reservoir', 'dam': 'Lake / Reservoir',
    'zoo': 'Zoo',
    'waterfall': 'Waterfall',
    'tomb': 'Tomb',
    'observatory': 'Observatory / Planetarium', 'planetarium': 'Observatory / Planetarium',
    'alpine_hut': 'Hut', 'wilderness_hut': 'Hut',
}
SETTLEMENT = ('city', 'town', 'village', 'hamlet')
LABELS = {
    'yes': None, 'cave_entrance': 'Cave', 'alpine_hut': 'Mountain hut', 'wilderness_hut': 'Mountain shelter',
    'place_of_worship': 'Church or temple', 'archaeological_site': 'Archaeological site', 'attraction': 'Tourist attraction',
    'administrative': 'Municipality or area', 'bus_stop': 'Bus stop', 'water': 'Lake or water',
}


class SearchError(Exception):
    """A failed search, with a message the owner can act on."""

    def __init__(self, code, message, status):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


BY_HAND = 'You can still type the coordinates or click the map.'


def tls_context():
    context = ssl.create_default_context()
    try:  # Python from python.org on macOS ships without root certificates.
        import certifi
        context.load_verify_locations(certifi.where())
    except ImportError:
        pass
    return context


class Geocoder:
    def __init__(self, cache_path, clock=time.time, sleep=time.sleep):
        self.cache_path = str(cache_path)
        self.clock, self.sleep = clock, sleep
        self.lock = Lock()

    # Cache -----------------------------------------------------------------
    def _db(self):
        Path(self.cache_path).parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(self.cache_path, timeout=5)
        conn.execute('CREATE TABLE IF NOT EXISTS searches (key TEXT PRIMARY KEY, body TEXT NOT NULL, saved REAL NOT NULL)')
        conn.execute('CREATE TABLE IF NOT EXISTS timing (name TEXT PRIMARY KEY, at REAL NOT NULL)')
        return conn

    def _cached(self, key):
        with closing(self._db()) as conn:
            row = conn.execute('SELECT body, saved FROM searches WHERE key=?', (key,)).fetchone()
        if not row:
            return None
        items = json.loads(row[0])
        age = self.clock() - row[1]
        return items if age < (KEEP_RESULTS if items else KEEP_EMPTY) else None

    def _store(self, key, items):
        with closing(self._db()) as conn, conn:
            conn.execute('INSERT OR REPLACE INTO searches VALUES (?,?,?)', (key, json.dumps(items, ensure_ascii=False), self.clock()))

    def _time(self, name):
        with closing(self._db()) as conn:
            row = conn.execute('SELECT at FROM timing WHERE name=?', (name,)).fetchone()
        return row[0] if row else 0

    def _set_time(self, name, at):
        with closing(self._db()) as conn, conn:
            conn.execute('INSERT OR REPLACE INTO timing VALUES (?,?)', (name, at))

    # Search ----------------------------------------------------------------
    def search(self, query, everywhere=False):
        query = ' '.join(str(query).split())
        if not 2 <= len(query) <= 200:
            raise SearchError('invalid', 'Type at least two letters of the name.', 400)
        key = json.dumps([query.casefold(), 'world' if everywhere else 'bg'], ensure_ascii=False)
        items, cached = self._cached(key), True
        if items is None:
            with self.lock:  # One request at a time, so the interval below holds for every thread.
                items = self._cached(key)
                if items is None:
                    items, cached = self._request(query, everywhere), False
                    self._store(key, items)
        return dict(results=[describe(i) for i in items], cached=cached)

    def _request(self, query, everywhere):
        now = self.clock()
        if now < self._time('quiet_until'):
            raise SearchError('rate_limited', f'OpenStreetMap asked for a pause. Wait a minute, then search again. {BY_HAND}', 429)
        wait = MIN_INTERVAL - (now - self._time('last_request'))
        if wait > 0:
            self.sleep(min(wait, MIN_INTERVAL))
        self._set_time('last_request', self.clock())

        params = dict(q=query, format='jsonv2', limit=MAX_RESULTS, addressdetails=1)
        params['accept-language'] = 'bg'
        if not everywhere:
            params['countrycodes'] = 'bg'
        request = urllib.request.Request(f'{URL}?{urllib.parse.urlencode(params)}', headers={
            'User-Agent': os.environ.get('NOMINATIM_USER_AGENT') or USER_AGENT, 'Accept': 'application/json'})
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT, context=tls_context()) as response:
                items = json.loads(response.read(2_000_000))
            if not isinstance(items, list):
                raise ValueError('Unexpected answer')
        except urllib.error.HTTPError as error:
            if error.code in (403, 429):
                retry = error.headers.get('Retry-After', '') if error.headers else ''
                pause = min(int(retry), 3600) if retry.isdigit() else COOL_DOWN
                self._set_time('quiet_until', self.clock() + pause)
                raise SearchError('rate_limited', f'OpenStreetMap is limiting searches right now. Wait a minute, then try again. {BY_HAND}', 429) from error
            raise SearchError('unavailable', f'OpenStreetMap search is not available right now. {BY_HAND}', 502) from error
        except (TimeoutError, urllib.error.URLError, OSError) as error:
            if isinstance(error, TimeoutError) or isinstance(getattr(error, 'reason', None), TimeoutError):
                raise SearchError('timeout', f'OpenStreetMap took too long to answer. Try again. {BY_HAND}', 504) from error
            raise SearchError('network', f'Could not reach OpenStreetMap. Check your internet connection. {BY_HAND}', 502) from error
        except ValueError as error:
            raise SearchError('unavailable', f'OpenStreetMap sent an answer this app could not read. {BY_HAND}', 502) from error
        return [{k: item.get(k) for k in ('name', 'display_name', 'lat', 'lon', 'category', 'type', 'addresstype', 'address', 'boundingbox')}
                for item in items[:MAX_RESULTS]]


def describe(item):
    """Turn one Nominatim match into what the result list needs."""
    kind, group = item.get('type') or '', item.get('category') or ''
    address = item.get('address') or {}
    full = item.get('display_name') or ''
    name = item.get('name') or full.split(',')[0].strip()
    label = LABELS.get(kind, kind.replace('_', ' ').capitalize())
    if not label:
        label = group.replace('_', ' ').capitalize() or 'Place'

    settlement = next((address[k] for k in SETTLEMENT if address.get(k)), None)
    municipality, region = address.get('state_district') or address.get('municipality'), address.get('state')
    in_bulgaria = address.get('country_code') == 'bg'
    where = [settlement] if settlement and settlement != name else []
    if municipality and municipality != settlement:
        where.append(f'община {municipality}' if in_bulgaria else municipality)
    if region and region not in (settlement, municipality):
        where.append(f'област {region}' if in_bulgaria else region)
    if address.get('country') and not in_bulgaria:
        where.append(address['country'])
    where = where or [p.strip() for p in full.split(',')[1:4]]

    lat, lon = float(item['lat']), float(item['lon'])
    bounds = None
    if item.get('boundingbox'):
        south, north, west, east = map(float, item['boundingbox'])
        bounds = [[south, west], [north, east]]
    return dict(name=name, type=label, where=', '.join(where), lat=lat, lon=lon, bounds=bounds,
                category=CATEGORY_FOR_TYPE.get(kind))
