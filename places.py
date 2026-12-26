import json
import math
import re
import unicodedata
from functools import lru_cache
from pathlib import Path
CATEGORY_MAP_BG_TO_EN=dict(zip(
    ['Крепост','Пещера','Парк / Забележителност','Манастир','Връх','Скално образувание','Музей','Ждрело / Екопътека','Остров','Езеро / Язовир','Събитие','Зоопарк','Водопад','АИР','Гробница','Светилище','Кромлех','Обсерватория / Планетариум','Хижа'],
    ['Fortress','Cave','Park / Landmark','Monastery','Peak','Rock Formation','Museum','Gorge / Eco Trail','Island','Lake / Reservoir','Event','Zoo','Waterfall','AIR','Tomb','Sanctuary','Cromlech','Observatory / Planetarium','Hut']))
CATEGORIES=sorted(CATEGORY_MAP_BG_TO_EN.values())

def normalize(value):
    value=''.join(c for c in unicodedata.normalize('NFD',value.lower()) if unicodedata.category(c)!='Mn')
    return re.sub(r'^(?:град\s+|гр\.\s*|село\s+|с\.\s*)','',value.strip()).strip()

@lru_cache(maxsize=1)
def cities():
    return json.loads((Path(__file__).parent/'static/data/cities.json').read_text(encoding='utf-8'))

def find_city(query,city_id=None):
    query=normalize(query)
    if not query:return None,[]
    candidates=[c for c in cities() if query in c['keys']]
    if city_id:
        chosen=next((c for c in candidates if str(c['id'])==str(city_id)),None)
        if chosen:return chosen,[]
    if len(candidates)==1:return candidates[0],[]
    return None,candidates

def distance(lat1,lon1,lat2,lon2):
    p1,p2=map(math.radians,[lat1,lat2]); dp=p2-p1;dl=math.radians(lon2-lon1)
    a=math.sin(dp/2)**2+math.cos(p1)*math.cos(p2)*math.sin(dl/2)**2
    return 6371.0088*2*math.asin(math.sqrt(min(1,max(0,a))))

def nearby(locations,center,radius):
    out=[]
    for loc in locations:
        d=distance(center['lat'],center['lon'],loc['latitude'],loc['longitude'])
        if d<=radius:out.append(dict(loc,distance_km=round(d,2),_distance=d))
    out.sort(key=lambda x:(x['_distance'],x['name_bg']))
    for item in out:item.pop('_distance')
    return out

NEAR_METRES = 150
QUOTES = str.maketrans('', '', '"“”„«»\'’‘')

def parse_coordinates(text):
    """Accept "43.41791, 24.61666"; raise ValueError with a message for the form."""
    try:
        lat, lon = map(float, (text or '').split(','))
    except ValueError:
        raise ValueError('Use coordinates in this format: 43.41791, 24.61666.') from None
    if not all(map(math.isfinite, [lat, lon])) or not -90 <= lat <= 90 or not -180 <= lon <= 180:
        raise ValueError('Coordinates are outside the valid latitude / longitude range.')
    return lat, lon

def comparable_name(name):
    """Ignore case, quotes, spacing and a visit counter such as "(x2)"."""
    name = re.sub(r'\(\s*[xх]\s*\d+\s*\)', ' ', name.casefold().translate(QUOTES))
    return ' '.join(name.split())

def similar_pins(locations, name='', lat=None, lon=None):
    """Saved pins with the same name or within 150 m, closest first. A hint, never a block."""
    wanted, found = comparable_name(name or ''), []
    for loc in locations:
        metres = None if lat is None else distance(lat, lon, loc['latitude'], loc['longitude']) * 1000
        near, same = metres is not None and metres <= NEAR_METRES, bool(wanted) and comparable_name(loc['name_bg']) == wanted
        if near or same:
            found.append(dict(loc, near=near, same_name=same, metres=None if metres is None else round(metres)))
    return sorted(found, key=lambda x: (not x['near'], x['metres'] or 0))

def slug(category):
    """Category name -> symbol id in static/icons.svg."""
    return re.sub(r'[^a-z]+', '-', category.lower()).strip('-')

DIPLOMAS = {
    'kom_emine.png': dict(title='E3 · Kom–Emine', name='Национален поход „Ком – Емине“', year='2022', hike='E3'),
    '5planini.png': dict(title='E4 · Five Mountains', name='Национален поход „Е4“', year='2025', hike='E4'),
    'Rila_Rodopi.png': dict(title='E8 · Rila–Rhodope', name='„Е8 Рила – Родопи“', year='2026', hike='E8'),
    '100Nto.png': dict(title='100 National Tourist Sites', name='„Опознай България – 100 НТО“, златна значка'),
    '10pp.png': dict(title='Ten mountain firsts', name='„Покорител на десетте планински първенци“'),
}

def png_size(path):
    head = path.read_bytes()[:24]
    return (int.from_bytes(head[16:20]), int.from_bytes(head[20:24])) if head[:8] == b'\x89PNG\r\n\x1a\n' else (None, None)

def diploma_files(folder=Path(__file__).parent / 'static/diplomas'):
    """Certificates in display order; a file without an entry above still appears, last."""
    order = list(DIPLOMAS)
    files = [p for p in folder.glob('*') if p.suffix.lower() in {'.png', '.jpg', '.jpeg', '.gif'}]
    files.sort(key=lambda p: (order.index(p.name) if p.name in order else len(order), p.name))
    result = []
    for path in files:
        width, height = png_size(path)
        preview = folder / 'previews' / f'{path.stem}.webp'
        result.append(dict(dict(title=path.stem), **DIPLOMAS.get(path.name, {}), file=path.name, width=width, height=height,
                           preview=f'previews/{preview.name}' if preview.exists() else path.name))
    return result
