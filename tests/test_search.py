"""Place search and the add-a-pin flow. Nominatim is always mocked: these tests never go online."""
import io
import json
import tempfile
import unittest
import urllib.error
import urllib.parse
from email.message import Message
from pathlib import Path
from unittest.mock import patch

import db
from app import create_app
from build_static import build
from geocoder import Geocoder, SearchError

URLOPEN = 'geocoder.urllib.request.urlopen'
SAVED = [
    dict(id=1, name_bg='Часовникова кула', latitude=43.0, longitude=25.0, category='Park / Landmark', sto_nto=0),
    dict(id=2, name_bg='Пещера "Магура" (x2)', latitude=43.7281, longitude=22.5826, category='Cave', sto_nto=1),
]


def match(name, town, kind='tower', group='man_made', lat='42.1', lon='24.3'):
    return dict(name=name, display_name=f'{name}, {town}, България', lat=lat, lon=lon, category=group, type=kind,
                address=dict(town=town, state_district=town, state='Габрово', country='България', country_code='bg'),
                boundingbox=['42.0', '42.2', '24.2', '24.4'])


def answer(items):
    return io.BytesIO(json.dumps(items).encode())


def http_error(code, retry_after=None):
    headers = Message()
    if retry_after:
        headers['Retry-After'] = retry_after
    return urllib.error.HTTPError('https://nominatim.example', code, 'refused', headers, None)


class Clock:
    def __init__(self):
        self.now, self.slept = 1_000_000.0, []

    def time(self):
        return self.now

    def sleep(self, seconds):
        self.slept.append(seconds)
        self.now += seconds


class SearchTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.source = self.root / 'locations.json'
        self.source.write_text(json.dumps(SAVED), encoding='utf-8')
        self.database = str(self.root / 'locations.db')
        self.app = create_app(dict(TESTING=True, SECRET_KEY='tests', DATABASE=self.database, LOCATIONS_JSON=str(self.source),
                                   AUTO_EXPORT=False, SEARCH_CACHE=str(self.root / 'search_cache.db')))
        self.clock = Clock()
        self.app.geocoder = self.geocoder()
        self.client = self.app.test_client()

    def geocoder(self):
        return Geocoder(self.root / 'search_cache.db', clock=self.clock.time, sleep=self.clock.sleep)

    def token(self):
        self.client.get('/add')
        with self.client.session_transaction() as session:
            return session['csrf_token']

    def search(self, query='Часовникова кула', **extra):
        return self.client.post('/api/search', data=dict(q=query, **extra), headers={'X-CSRF-Token': self.token()})

    def add(self, **changes):
        fields = dict(csrf_token=self.token(), name_bg='Нов връх', coordinates='43.41791, 24.61666', category_bg='Връх')
        return self.client.post('/add', data={**fields, **changes})

    # Search results ---------------------------------------------------------
    def test_several_matches(self):
        items = [match('Часовникова кула', f'Град {i}') for i in range(12)]
        with patch(URLOPEN, return_value=answer(items)) as urlopen:
            response = self.search()
        self.assertEqual(response.status_code, 200)
        results = response.json['results']
        self.assertEqual(len(results), 10)
        self.assertEqual(results[0]['name'], 'Часовникова кула')
        self.assertEqual(results[0]['type'], 'Tower')
        self.assertEqual(results[0]['where'], 'Град 0, област Габрово')
        self.assertEqual((results[0]['lat'], results[0]['lon']), (42.1, 24.3))

        request = urlopen.call_args.args[0]
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(request.full_url).query)
        self.assertEqual((query['q'], query['limit'], query['accept-language'], query['countrycodes']), (['Часовникова кула'], ['10'], ['bg'], ['bg']))
        self.assertIn('TrailAtlas', request.get_header('User-agent'))
        self.assertGreater(urlopen.call_args.kwargs['timeout'], 0)

    def test_search_everywhere_is_opt_in(self):
        with patch(URLOPEN, side_effect=lambda *a, **k: answer([])) as urlopen:
            self.search('Олимп')
            self.search('Олимп', everywhere='1')
        urls = [call.args[0].full_url for call in urlopen.call_args_list]
        self.assertEqual(['countrycodes=bg' in url for url in urls], [True, False])

    def test_category_is_suggested_only_when_clear(self):
        items = [match('Мусала', 'Самоков', 'peak', 'natural'), match('Магура', 'Белоградчик', 'cave_entrance', 'natural'),
                 match('Нещо', 'Самоков', 'attraction', 'tourism')]
        with patch(URLOPEN, return_value=answer(items)):
            self.assertEqual([r['category'] for r in self.search().json['results']], ['Peak', 'Cave', None])

    def test_no_match(self):
        with patch(URLOPEN, return_value=answer([])):
            response = self.search('няма такова място')
        self.assertEqual((response.status_code, response.json['results']), (200, []))

    # Failures ---------------------------------------------------------------
    def test_timeout_is_explained_and_not_cached(self):
        with patch(URLOPEN, side_effect=TimeoutError('slow')):
            response = self.search()
        self.assertEqual((response.status_code, response.json['code']), (504, 'timeout'))
        self.assertIn('type the coordinates', response.json['message'])
        with patch(URLOPEN, return_value=answer([match('Часовникова кула', 'Трявна')])):
            self.assertEqual(len(self.search().json['results']), 1)

    def test_network_failure(self):
        with patch(URLOPEN, side_effect=urllib.error.URLError('offline')):
            response = self.search()
        self.assertEqual((response.status_code, response.json['code']), (502, 'network'))
        self.assertIn('internet connection', response.json['message'])

    def test_rate_limited_answer_pauses_searching(self):
        with patch(URLOPEN, side_effect=http_error(429, '120')) as urlopen:
            response = self.search()
            self.assertEqual((response.status_code, response.json['code']), (429, 'rate_limited'))
            self.clock.now += 100
            self.app.geocoder = self.geocoder()  # A restart must not end the pause early.
            self.assertEqual(self.search('друго').status_code, 429)
            self.assertEqual(urlopen.call_count, 1)
        self.clock.now += 30
        with patch(URLOPEN, return_value=answer([])):
            self.assertEqual(self.search('друго').status_code, 200)

    def test_at_most_one_request_per_second(self):
        with patch(URLOPEN, side_effect=lambda *a, **k: answer([])):
            self.search('първо')
            self.clock.now += 0.25
            self.search('второ')
            self.assertEqual(self.clock.slept, [0.75])
            self.clock.now += 5
            self.search('трето')
            self.assertEqual(self.clock.slept, [0.75])

    # Cache ------------------------------------------------------------------
    def test_cache_hit_also_after_restart(self):
        with patch(URLOPEN, side_effect=lambda *a, **k: answer([match('Часовникова кула', 'Трявна')])) as urlopen:
            self.assertFalse(self.search().json['cached'])
            self.assertTrue(self.search('  ЧАСОВНИКОВА   кула ').json['cached'])
            self.app.geocoder = self.geocoder()
            again = self.search().json
            self.assertEqual((again['cached'], len(again['results'])), (True, 1))
            self.assertEqual(urlopen.call_count, 1)
            self.clock.now += 91 * 24 * 3600
            self.assertFalse(self.search().json['cached'])

    # Safety -----------------------------------------------------------------
    def test_search_needs_token_and_two_letters(self):
        with patch(URLOPEN) as urlopen:
            self.assertEqual(self.client.post('/api/search', data=dict(q='кула')).status_code, 400)
            self.assertEqual(self.search('к').status_code, 400)
            self.assertEqual(self.client.get('/api/search?q=кула').status_code, 405)
            urlopen.assert_not_called()

    def test_public_site_has_no_editor_or_search(self):
        site = self.root / 'site'
        build(source=self.source, output=site)
        self.assertFalse((site / 'static/editor.js').exists())
        for path in [*site.rglob('*.html'), *site.glob('static/*.js')]:
            text = path.read_text(encoding='utf-8').lower()
            for word in ('nominatim', '/api/', 'csrf_token', 'github_token', 'editor.js'):
                self.assertNotIn(word, text, path)
        self.assertIn('This website is read-only', (site / 'add/index.html').read_text(encoding='utf-8'))

    # Manual entry and duplicates ---------------------------------------------
    def test_manual_entry_works_when_search_is_down(self):
        with patch(URLOPEN, side_effect=urllib.error.URLError('offline')):
            self.assertEqual(self.search().status_code, 502)
            response = self.add()
        self.assertEqual(response.status_code, 302)
        page = self.client.get(response.location).get_data(as_text=True)
        self.assertIn('Нов връх', page)
        self.assertIn('Add another', page)
        self.assertNotIn('Similar pins', page)
        pin = json.loads(self.source.read_text(encoding='utf-8'))[-1]
        self.assertEqual((pin['name_bg'], pin['latitude'], pin['longitude'], pin['category']), ('Нов връх', 43.41791, 24.61666, 'Peak'))

    def test_similar_pins(self):
        def similar(**query):
            return [(p['id'], p['same_name'], p['near']) for p in self.client.get('/api/similar', query_string=query).json]
        self.assertEqual(similar(name='ЧАСОВНИКОВА КУЛА', coordinates='41.0, 23.0'), [(1, True, False)])
        self.assertEqual(similar(name='Пещера „Магура“'), [(2, True, False)])
        self.assertEqual(similar(name='Друго', coordinates='43.00134, 25.0'), [(1, False, True)])  # 149 m
        self.assertEqual(similar(name='Друго', coordinates='43.00136, 25.0'), [])  # 151 m
        self.assertEqual(similar(name='', coordinates='nonsense'), [])

    def test_duplicate_warning_does_not_block(self):
        response = self.add(name_bg='Часовникова кула', coordinates='43.0005, 25.0')
        self.assertEqual(response.status_code, 302)
        self.assertEqual(len(db.all_locations(self.database)), 3)
        page = self.client.get(response.location).get_data(as_text=True)
        self.assertIn('Similar pins you already have', page)
        self.assertIn('56 m away', page)


if __name__ == '__main__':
    unittest.main()
