"""Draw the overview map: shaded relief of Bulgaria, neighbouring land, hike profiles.

Only needed when the artwork or the hikes change; the results are committed.

    pip install numpy pillow
    python scripts/build_relief.py

Sources (downloaded once into --cache, credits in static/map/ATTRIBUTION.txt):
  * Terrain Tiles on AWS Open Data, "terrarium" elevation encoding
  * Natural Earth 1:10m countries (public domain), from the world-atlas npm package
"""
import argparse
import io
import json
import math
import tarfile
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'static/map'
ZOOM = 9
X0, Y0, X1, Y1 = 287, 185, 296, 191  # tiles covering Bulgaria at ZOOM
LAND_BOX = (12.0, 34.0, 40.0, 51.0)  # west, south, east, north of the drawn neighbours
BULGARIA = '100'  # ISO 3166-1 numeric

LIGHT = dict(
    ramp=[(0, '#a8c8a4'), (120, '#bdd3a6'), (300, '#d8dda9'), (600, '#ead9a0'), (1000, '#dcb67b'),
          (1500, '#c18f5f'), (2000, '#a8755a'), (2400, '#c9ab9b'), (2800, '#fbf7f2')],
    shadow=(38, 46, 74), highlight=(255, 250, 232), shadow_strength=.80, highlight_strength=.55)
DARK = dict(
    ramp=[(0, '#1d3b38'), (120, '#24443b'), (300, '#334e3d'), (600, '#4d5a40'), (1000, '#6d6343'),
          (1500, '#8a6d4a'), (2000, '#a07f5f'), (2400, '#bda58c'), (2800, '#ece4d8')],
    shadow=(6, 14, 22), highlight=(214, 226, 214), shadow_strength=.72, highlight_strength=.30)


def fetch(url, target):
    if not target.exists():
        with urllib.request.urlopen(url, timeout=60) as response:
            target.write_bytes(response.read())
    return target


def load_elevation(cache):
    tiles = [(x, y) for x in range(X0, X1 + 1) for y in range(Y0, Y1 + 1)]
    base = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium'
    with ThreadPoolExecutor(8) as pool:
        files = list(pool.map(lambda t: fetch(f'{base}/{ZOOM}/{t[0]}/{t[1]}.png', cache / f'{ZOOM}_{t[0]}_{t[1]}.png'), tiles))
    dem = np.zeros(((Y1 - Y0 + 1) * 256, (X1 - X0 + 1) * 256), np.float32)
    for (x, y), path in zip(tiles, files):
        rgb = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
        top, left = (y - Y0) * 256, (x - X0) * 256
        dem[top:top + 256, left:left + 256] = rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
    return dem


def load_countries(cache):
    archive = fetch('https://registry.npmjs.org/world-atlas/-/world-atlas-2.0.2.tgz', cache / 'world-atlas.tgz')
    with tarfile.open(fileobj=io.BytesIO(archive.read_bytes())) as tar:
        topology = json.load(tar.extractfile('package/countries-10m.json'))
    sx, sy = topology['transform']['scale']
    tx, ty = topology['transform']['translate']
    arcs = []
    for arc in topology['arcs']:
        x = y = 0
        points = []
        for dx, dy in arc:
            x, y = x + dx, y + dy
            points.append((x * sx + tx, y * sy + ty))
        arcs.append(points)

    def ring(indexes):
        points = []
        for index in indexes:
            part = arcs[index] if index >= 0 else arcs[~index][::-1]
            points.extend(part if not points else part[1:])
        return points

    countries = {}
    for geometry in topology['objects']['countries']['geometries']:
        polygons = geometry['arcs'] if geometry['type'] == 'MultiPolygon' else [geometry['arcs']]
        key = geometry.get('id') or geometry['properties']['name']
        countries[key] = [[ring(r) for r in polygon] for polygon in polygons]
    return countries


def clip(ring, box):
    """Sutherland-Hodgman against the box, so the file holds only land that can be seen."""
    west, south, east, north = box
    edges = [(0, west, 1), (0, east, -1), (1, south, 1), (1, north, -1)]
    for axis, limit, sign in edges:
        result = []
        for i, point in enumerate(ring):
            previous = ring[i - 1]
            inside, was_inside = (point[axis] - limit) * sign >= 0, (previous[axis] - limit) * sign >= 0
            if inside != was_inside:
                t = (limit - previous[axis]) / (point[axis] - previous[axis])
                result.append(tuple(previous[k] + t * (point[k] - previous[k]) for k in (0, 1)))
            if inside:
                result.append(point)
        ring = result
        if not ring:
            break
    return ring


def simplify(ring, tolerance):
    """Douglas-Peucker; neighbours are a quiet backdrop and do not need full detail."""
    keep, stack = {0, len(ring) - 1}, [(0, len(ring) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = ring[a], ring[b]
        dx, dy = bx - ax, by - ay
        length = dx * dx + dy * dy
        worst, index = tolerance * tolerance, None
        for i in range(a + 1, b):
            x, y = ring[i]
            t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / length)) if length else 0
            d = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2
            if d > worst:
                worst, index = d, i
        if index is not None:
            keep.add(index)
            stack.extend([(a, index), (index, b)])
    return [ring[i] for i in sorted(keep)]


def pixel(lon, lat):
    size = 2 ** ZOOM * 256
    return ((lon + 180) / 360 * size - X0 * 256,
            (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * size - Y0 * 256)


def lat_lon(x, y):
    size = 2 ** ZOOM * 256
    return (math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + Y0 * 256) / size)))),
            (x + X0 * 256) / size * 360 - 180)


def smooth(values, sigma):
    radius = int(3 * sigma + 1)
    kernel = np.exp(-np.arange(-radius, radius + 1) ** 2 / (2 * sigma * sigma))
    kernel /= kernel.sum()
    for axis in (0, 1):
        values = sum(w * np.roll(values, i - radius, axis) for i, w in enumerate(kernel))
    return values.astype(np.float32)


def hillshade(dem, azimuth, altitude=42, exaggeration=3.2):
    metres = 156543.03392 * math.cos(math.radians(42.7)) / 2 ** ZOOM
    gy, gx = np.gradient(dem * exaggeration, metres)
    slope, aspect = np.arctan(np.hypot(gx, gy)), np.arctan2(gy, -gx)
    zenith, direction = math.radians(90 - altitude), math.radians(450 - azimuth)
    return np.clip(math.cos(zenith) * np.cos(slope)
                   + math.sin(zenith) * np.sin(slope) * np.cos(direction - aspect), 0, 1)


def paint(dem, mask, style):
    heights = [h for h, _ in style['ramp']]
    colours = np.array([[int(c[i:i + 2], 16) for i in (1, 3, 5)] for _, c in style['ramp']], float)
    image = np.stack([np.interp(dem, heights, colours[:, i]) for i in range(3)], -1)
    light = .62 * hillshade(dem, 315) + .23 * hillshade(dem, 270) + .15 * hillshade(dem, 0)
    flat = math.sin(math.radians(42))
    shade = np.clip((flat - light) / flat, 0, 1)[..., None] * style['shadow_strength']
    shine = np.clip((light - flat) / (1 - flat), 0, 1)[..., None] * style['highlight_strength']
    image = image * (1 - shade) + np.array(style['shadow'], float) * shade
    image = image * (1 - shine) + np.array(style['highlight'], float) * shine
    result = Image.fromarray(np.clip(image, 0, 255).astype(np.uint8)).convert('RGBA')
    result.putalpha(mask)
    return result.crop(mask.getbbox())


def profiles(dem):
    """Height above sea level at 96 evenly spaced points of every recorded hike."""
    data = json.loads((ROOT / 'static/data/hikes.geojson').read_text(encoding='utf-8'))
    result = {}
    for feature in data['features']:
        distance, previous, points = 0, None, []
        for segment in feature['geometry']['coordinates']:
            for lon, lat in segment:
                if previous:
                    distance += math.hypot((lon - previous[0]) * 81.7, (lat - previous[1]) * 111.2)
                x, y = pixel(lon, lat)
                points.append((distance, float(dem[int(y), int(x)])))
                previous = (lon, lat)
        at = np.linspace(0, distance, 96)
        result[feature['properties']['code']] = [round(h) for h in np.interp(at, *zip(*points))]
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--cache', type=Path, default=ROOT / '_site/.relief-cache')
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    dem, countries = load_elevation(args.cache), load_countries(args.cache)

    scale = 3
    large = Image.new('L', (dem.shape[1] * scale, dem.shape[0] * scale), 0)
    for polygon in countries[BULGARIA]:
        ImageDraw.Draw(large).polygon([(x * scale, y * scale) for x, y in (pixel(*p) for p in polygon[0])], fill=255)
    mask = large.resize((dem.shape[1], dem.shape[0]), Image.LANCZOS)
    soft = smooth(dem, 1.1)
    for name, style in (('light', LIGHT), ('dark', DARK)):
        paint(soft, mask, style).save(OUT / f'relief-{name}.webp', quality=78, method=6, alpha_quality=90)

    land = []
    for polygons in countries.values():
        for polygon in polygons:
            outline = [x for x, _ in polygon[0]]
            close = min(outline) < 30 and max(outline) > 21 and 40 < polygon[0][0][1] < 45.5
            rings = [clip(ring, LAND_BOX) for ring in polygon]
            rings = [simplify(ring, .003 if close else .015) for ring in rings if len(ring) > 3]
            rings = [[[round(x, 3), round(y, 3)] for x, y in ring] for ring in rings if len(ring) > 4]
            if rings:
                land.append(rings)
    (OUT / 'land.json').write_text(json.dumps(dict(type='MultiPolygon', coordinates=land), separators=(',', ':')), encoding='utf-8')
    (OUT / 'profiles.json').write_text(json.dumps(profiles(dem), separators=(',', ':')), encoding='utf-8')

    left, top, right, bottom = mask.getbbox()
    print('Relief bounds for static/app.js:', [[round(v, 5) for v in lat_lon(left, bottom)], [round(v, 5) for v in lat_lon(right, top)]])
    for path in sorted(OUT.iterdir()):
        print(f'{path.name:22}{path.stat().st_size // 1024:>6} KB')


if __name__ == '__main__':
    main()
