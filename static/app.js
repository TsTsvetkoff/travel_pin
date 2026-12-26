'use strict';
/* Trail Atlas front end, shared by the Flask app and the static site. No dependencies but Leaflet. */
(() => {
  const body = document.body;
  const assets = body.dataset.assets;
  const isStatic = body.dataset.static === 'true';
  const page = body.dataset.page;
  const $ = id => document.getElementById(id);
  const readJson = id => ($(id) ? JSON.parse($(id).textContent) : null);
  const media = query => (window.matchMedia ? window.matchMedia(query) : { matches: false, addEventListener() {} });
  const calm = media('(prefers-reduced-motion: reduce)');
  const phone = media('(max-width: 820px)');

  const locations = readJson('locations-data') || [];

  // ---------------------------------------------------------------- helpers
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.filter(child => child !== null && child !== undefined));
    return node;
  }
  const slug = category => category.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
  const cleanName = name => name.trim().replace(/^[\s"“”„«»']+/, '');
  const byName = new Intl.Collator('bg', { sensitivity: 'base', numeric: true });
  const sortByName = list => list.slice().sort((a, b) => byName.compare(cleanName(a.name_bg), cleanName(b.name_bg)));

  // Two kinds of pin only: purple for 100 НТО, blue for every other place. The icon inside is the type of place,
  // the same in the list and on the map. On the map a 100 НТО pin also carries a small star.
  const pinHtml = (loc, icon, extra = '') =>
    `<span class="pin ${loc.sto_nto ? 'pin-nto' : 'pin-other'} ${extra}" aria-hidden="true"><svg><use href="${assets}icons.svg#${icon}"/></svg></span>`;
  const mapPin = (loc, extra = '') => pinHtml(loc, slug(loc.category), extra);

  // Every place keeps its own pin. Close pins move apart; where it is crowded their edges may overlap, but not their icons.
  // [pin size, distance between centres], from roomy to crowded.
  const PIN_STEPS = [[30, 31], [30, 27], [30, 24], [28, 22.4], [26, 20.8], [24, 19.2], [22, 17.6], [20, 16], [18, 14], [16, 11.5]];
  const DOT = [10, 8.8]; // When even those are too big, pins become dots.
  const FARTHEST = 30; // Nine pins out of ten stay at least this close, in pixels, to where they belong.

  /** How far to move each of `spots` ([x, y] in pixels) so they sit `gap` apart and outside `blocks` ([x, y, radius]). */
  function spread(spots, gap, blocks = [], rounds = 110) {
    const count = spots.length;
    const left = Math.min(...spots.map(s => s[0])) - 500;
    const top = Math.min(...spots.map(s => s[1])) - 500;
    const homeX = Float64Array.from(spots, s => s[0] - left);
    const homeY = Float64Array.from(spots, s => s[1] - top);
    const x = homeX.map((v, i) => v + Math.cos(i * 2.4) / 50); // Never exactly the same spot.
    const y = homeY.map((v, i) => v + Math.sin(i * 2.4) / 50);
    const walls = blocks.map(([bx, by, radius]) => [bx - left, by - top, radius + gap / 2]);
    const next = new Int32Array(count);
    const row = 1e6;
    const near = [0, 1, row - 1, row, row + 1]; // This cell, then each neighbour once per pair.
    for (let round = 0; round < rounds; round += 1) {
      const pull = 0.07 * Math.max(0, 1 - round / (rounds * 0.75));
      const cells = new Map(); // cell → its last pin; `next` links to the others in that cell
      for (let i = 0; i < count; i += 1) {
        x[i] += (homeX[i] - x[i]) * pull;
        y[i] += (homeY[i] - y[i]) * pull;
        const key = Math.floor(y[i] / gap) * row + Math.floor(x[i] / gap);
        next[i] = cells.get(key) ?? -1;
        cells.set(key, i);
      }
      cells.forEach((first, key) => near.forEach(step => {
        const other = step ? cells.get(key + step) : first;
        if (other === undefined) return;
        for (let i = first; i >= 0; i = next[i]) {
          for (let j = step ? other : next[i]; j >= 0; j = next[j]) {
            const dx = x[j] - x[i];
            const dy = y[j] - y[i];
            const square = dx * dx + dy * dy;
            if (square >= gap * gap) continue;
            const now = Math.sqrt(square) || 0.01;
            const half = (gap - now) / now / 2;
            x[i] -= dx * half; y[i] -= dy * half;
            x[j] += dx * half; y[j] += dy * half;
          }
        }
      }));
      walls.forEach(([wx, wy, radius]) => {
        for (let i = 0; i < count; i += 1) {
          const dx = x[i] - wx;
          const dy = y[i] - wy;
          const square = dx * dx + dy * dy;
          if (square >= radius * radius) continue;
          const now = Math.sqrt(square) || 0.01;
          x[i] = wx + dx / now * radius; y[i] = wy + dy / now * radius;
        }
      });
    }
    return spots.map((_, i) => [x[i] - homeX[i], y[i] - homeY[i]]);
  }
  /** The largest pins that fit without moving most of them far: { size, moves }. */
  function arrange(spots, blocks = []) {
    const fits = ([, gap]) => { // A shorter run is enough to compare sizes.
      const far = spread(spots, gap, blocks, 45).map(m => Math.hypot(...m)).sort((a, b) => a - b);
      return !far.length || far[Math.floor(far.length * 0.9)] <= FARTHEST;
    };
    let low = 0;
    let high = PIN_STEPS.length;
    if (fits(PIN_STEPS[0])) high = 0; // Few pins, or a close view.
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (fits(PIN_STEPS[middle])) high = middle; else low = middle + 1;
    }
    const [size, gap] = PIN_STEPS[low] || DOT;
    return { size, dots: !PIN_STEPS[low], moves: spread(spots, gap, blocks) };
  }

  // -------------------------------------------------------------------- map
  const BULGARIA = [[41.23238, 22.33795], [44.23339, 28.61115]];
  const ARTWORK = [[34.5, 13], [50.5, 39]]; // Safely inside the edges of map/land.json.
  const DETAIL_ZOOM = 9; // From here on, OpenStreetMap tiles take over from the relief.
  const OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  const RANGES = [['Стара планина', 43.02, 24.62, 5], ['Рила', 42.13, 23.55, 0], ['Пирин', 41.72, 23.42, 52], ['Родопи', 41.77, 24.62, 0],
    ['Средна гора', 42.5, 24.75, -4, true], ['Странджа', 42.14, 27.33, 30], ['Дунавска равнина', 43.55, 24.85, 3]];
  const CITIES = [['София', 42.698, 23.322], ['Пловдив', 42.144, 24.749], ['Варна', 43.214, 27.914], ['Бургас', 42.505, 27.463],
    ['Русе', 43.849, 25.954], ['Плевен', 43.417, 24.617], ['Видин', 43.99, 22.872], ['Благоевград', 42.021, 23.094, true], ['Велико Търново', 43.076, 25.617, true]];

  function mapLabel(map, text, lat, lon, cls, angle, minor) {
    const label = el('div', { class: `map-label ${cls}${minor ? ' is-minor' : ''}`, lang: 'bg' });
    text.split('\n').forEach((line, i) => label.append(...(i ? [el('br'), line] : [line])));
    if (angle) label.style.transform = `translate(-50%,-50%) rotate(${angle}deg)`;
    L.marker([lat, lon], { pane: cls === 'label-city' ? 'cities' : 'labels', interactive: false, keyboard: false, icon: L.divIcon({ className: '', html: label, iconSize: [0, 0] }) }).addTo(map);
  }
  /** The space a city name takes, so that pins stay off it. */
  function cityRoom([text, lat, lon, minor]) {
    const half = text.length * 3.6 - 6;
    const steps = Math.ceil(half / 6);
    return { at: [lat, lon], circles: Array.from({ length: steps * 2 + 1 }, (_, i) => [(i - steps) * half / steps, 17, 7]), when: (overview, level) => overview && !(minor && level < 7.2) };
  }

  /** The relief overview with OpenStreetMap detail. `world` lets the editor leave Bulgaria. */
  function makeMap({ world = false, home } = {}) {
    const holder = $('map');
    if (!holder) return null;
    if (!window.L) {
      holder.append(el('p', { class: 'empty', text: 'The map could not load. The list still works.' }));
      return null;
    }
    const map = L.map(holder, {
      zoomControl: false, attributionControl: false, minZoom: 2, maxZoom: 19, zoomSnap: 0.25,
      maxBounds: world ? null : ARTWORK, maxBoundsViscosity: 0.7, worldCopyJump: world,
      zoomAnimation: !calm.matches, fadeAnimation: !calm.matches, markerZoomAnimation: !calm.matches,
    });
    [['land', 150], ['relief', 160], ['labels', 350], ['ties', 590], ['cities', 620], ['draft', 640]].forEach(([name, z]) => { map.createPane(name).style.zIndex = z; });
    // Every pin is also a row in the list, which is the version for keyboards and screen readers.
    map.getPane('markerPane').setAttribute('aria-hidden', 'true');

    const relief = L.imageOverlay(`${assets}map/relief-light.webp`, BULGARIA, { pane: 'relief' }).addTo(map);
    fetch(`${assets}map/land.json`).then(r => r.json())
      .then(land => L.geoJSON(land, { pane: 'land', interactive: false, style: { className: 'land', fillOpacity: 1 } }).addTo(map)).catch(() => {});
    RANGES.forEach(([text, lat, lon, angle, minor]) => mapLabel(map, text, lat, lon, 'label-range', angle, minor));
    CITIES.forEach(([text, lat, lon, minor]) => mapLabel(map, text, lat, lon, 'label-city', 0, minor));
    mapLabel(map, 'Черно\nморе', 42.95, 28.42, 'label-water');

    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 });
    L.control.attribution({ prefix: false, position: 'bottomright' })
      .addAttribution(`${OSM} · <a href="${assets}map/ATTRIBUTION.txt">Relief credits</a>`).addTo(map);
    const zoom = L.control.zoom({ position: 'bottomright', zoomInTitle: 'Zoom in', zoomOutTitle: 'Zoom out' }).addTo(map).getContainer();
    const homeLabel = 'Show the whole map';
    zoom.prepend(el('a', { href: '#', id: 'fit-map', role: 'button', title: homeLabel, 'aria-label': homeLabel, onclick(event) { event.preventDefault(); event.stopPropagation(); home ? home() : view.fit(BULGARIA); } }));
    $('fit-map').innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>';
    L.DomEvent.disableClickPropagation($('fit-map'));

    // Never zoom out past the edge of the artwork; the editor switches to OpenStreetMap tiles instead.
    let artworkZoom = 0;
    function limit() {
      artworkZoom = map.getBoundsZoom(ARTWORK, true);
      if (!world) map.setMinZoom(artworkZoom);
    }
    limit();
    map.on('resize', limit);

    function refresh() {
      const level = map.getZoom();
      const centre = map.getCenter();
      const outside = centre.lat < 40 || centre.lat > 45.4 || centre.lng < 20.5 || centre.lng > 30.5;
      const overview = level < DETAIL_ZOOM && !(world && (outside || level < artworkZoom));
      holder.classList.toggle('is-overview', overview);
      holder.classList.toggle('is-small', level < 7.2);
      if (overview) map.removeLayer(tiles); else map.addLayer(tiles);
      map.options.zoomSnap = level >= DETAIL_ZOOM ? 1 : 0.25; // Whole steps keep tile text sharp.
    }
    map.on('zoomend moveend', refresh);

    const sheetSize = el('div', { class: 'sheet-size', 'aria-hidden': 'true' });
    body.append(sheetSize);
    // Space covered by the header, the sheet on phones, and the hikes card.
    function padding() {
      const area = holder.getBoundingClientRect();
      const header = document.querySelector('.topbar').getBoundingClientRect();
      const hikes = $('hikes') && getComputedStyle($('hikes')).visibility === 'visible' ? $('hikes').getBoundingClientRect() : null;
      const sheet = sheetSize.offsetHeight; // Where the sheet will rest, even while it is still moving.
      const bottom = sheet ? sheet + 12 : Math.max(24, hikes && hikes.width > area.width * 0.4 ? area.bottom - hikes.top + 16 : 0);
      return { paddingTopLeft: [phone.matches ? 8 : 24, header.bottom - area.top + (phone.matches ? 10 : 24)], paddingBottomRight: [phone.matches ? 8 : 24, bottom] };
    }

    let quietUntil = 0;
    map.on('resize', () => { quietUntil = performance.now() + 500; });
    const view = {
      map,
      reserved: CITIES.map(cityRoom), // Places on the map that pins keep clear of.
      /** Move so that `bounds` sits in the visible part. `follow`: treat it as the owner's own move. */
      fit(bounds, { max = 14, inset = 0, follow = false, instant = false } = {}) {
        const target = L.latLngBounds(bounds);
        if (!target.isValid()) return;
        const pad = padding();
        for (const corner of Object.values(pad)) { corner[0] += inset; corner[1] += inset; }
        let level = map._loaded ? map.getBoundsZoom(target, false, L.point(pad.paddingTopLeft).add(pad.paddingBottomRight)) : max;
        if (Number.isFinite(level) && level >= DETAIL_ZOOM) level = Math.floor(level);
        if (!follow) quietUntil = performance.now() + 1500;
        const options = { ...pad, maxZoom: Math.min(max, level) };
        if (instant || calm.matches || !map._loaded) map.fitBounds(target, { ...options, animate: false });
        else map.flyToBounds(target, { ...options, duration: 0.7 });
      },
      /** Run `callback` after moves made by hand, not after moves this page started. */
      onHandMove(callback) {
        map.on('moveend', () => { if (performance.now() > quietUntil) callback(); });
      },
      visibleBounds() {
        const pad = padding();
        const size = map.getSize();
        const bottom = phone.matches ? size.y - pad.paddingBottomRight[1] : size.y;
        return L.latLngBounds(map.containerPointToLatLng([0, 0]), map.containerPointToLatLng([size.x, bottom]));
      },
      padding,
    };
    return view;
  }

  /** Saved places on the map, one pin each. */
  function makePins(view, onSelect) {
    if (!view) return { show() {}, select() {}, clear() {} };
    const { map } = view;
    const icon = html => L.divIcon({ className: 'pin-spot', html, iconSize: [0, 0] });
    const markers = new Map(); // place → its marker, made when first shown
    const ties = L.layerGroup().addTo(map); // From a pin that moved aside to its exact place.
    let shown = [];
    let chosen = null;
    let dots = false;
    let waiting = false;

    function layout() {
      if (!map._loaded || !shown.every(loc => markers.get(loc).getElement())) return; // Not drawn yet.
      const level = map.getZoom();
      const overview = map.getContainer().classList.contains('is-overview');
      const pixel = (lat, lon) => { const p = map.project([lat, lon], level); return [p.x, p.y]; };
      const places = shown.filter(loc => loc !== chosen?.place);
      const spots = places.map(loc => pixel(loc.latitude, loc.longitude));
      const blocks = view.reserved.filter(r => !r.when || r.when(overview, level)).flatMap(({ at, circles }) => {
        const [x, y] = pixel(...at);
        return circles.map(([dx, dy, radius]) => [x + dx, y + dy, radius]);
      });
      if (chosen) blocks.push([...pixel(chosen.place.latitude, chosen.place.longitude), 31]);
      const { size, moves, ...rest } = arrange(spots, blocks);
      dots = rest.dots;
      map.getContainer().style.setProperty('--pin-size', `${size}px`);
      map.getContainer().classList.toggle('is-dots', dots);
      ties.clearLayers();
      const lines = [];
      places.forEach((loc, i) => {
        const marker = markers.get(loc);
        const [dx, dy] = moves[i].map(Math.round);
        const style = marker.getElement().style;
        style.setProperty('--dx', `${dx}px`);
        style.setProperty('--dy', `${dy}px`);
        marker.getTooltip().options.offset = L.point(dx, dy - size / 2 - 2);
        if (!overview && Math.hypot(dx, dy) > size * 0.8) lines.push([[loc.latitude, loc.longitude], map.unproject([spots[i][0] + dx, spots[i][1] + dy], level)]);
      });
      if (lines.length) {
        const options = { pane: 'ties', interactive: false, smoothFactor: 0, noClip: true };
        L.polyline(lines, { ...options, className: 'tie' }).addTo(ties);
        L.polyline(lines.map(([spot]) => [spot, spot]), { ...options, className: 'tie-end' }).addTo(ties);
      }
    }
    map.on('zoomstart', () => ties.clearLayers());
    /** Arrange once after a run of changes, still before the next picture is drawn. */
    function arrangeSoon() {
      if (waiting) return;
      waiting = true;
      queueMicrotask(() => { waiting = false; layout(); });
    }
    map.on('zoomend reserve', arrangeSoon);

    function markerFor(loc) {
      if (!markers.has(loc)) {
        // Pins are for pointers; the list offers every place to the keyboard.
        const marker = L.marker([loc.latitude, loc.longitude], { icon: icon(mapPin(loc)), keyboard: false, riseOnHover: true, zIndexOffset: loc.sto_nto ? 500 : 0 });
        marker.bindTooltip(loc.name_bg.trim(), { direction: 'top', className: 'pin-name' }).on('click', () => {
          // A dot is too small to pick with a finger, so the first tap moves closer.
          if (dots) view.fit([[loc.latitude, loc.longitude]], { max: map.getZoom() + 2, follow: true });
          else onSelect(loc);
        });
        markers.set(loc, marker);
      }
      return markers.get(loc);
    }
    function popup(loc) {
      return el('div', {}, el('strong', { text: loc.name_bg.trim(), lang: 'bg' }), el('p', { text: loc.category + (loc.sto_nto ? ' · 100 НТО' : '') }));
    }
    function forget() {
      if (!chosen) return;
      map.removeLayer(chosen.marker);
      markers.get(chosen.place)?.getElement()?.classList.remove('is-away');
      chosen = null;
    }
    return {
      show(list) {
        const wanted = new Set(list);
        shown.filter(loc => !wanted.has(loc)).forEach(loc => map.removeLayer(markers.get(loc)));
        shown = list.slice();
        shown.forEach(loc => markerFor(loc).addTo(map));
        map.whenReady(arrangeSoon);
      },
      /** The chosen place gets a large pin on its exact spot; its neighbours make room. */
      select(loc) {
        forget();
        const place = shown.find(other => other.id === loc.id) || loc;
        markers.get(place)?.getElement()?.classList.add('is-away');
        markers.get(place)?.closeTooltip(); // The popup already says the name.
        const marker = L.marker([loc.latitude, loc.longitude], { icon: icon(mapPin(loc, 'is-selected')), keyboard: false, zIndexOffset: 9000 }).addTo(map);
        chosen = { place, marker };
        arrangeSoon();
        const pad = view.padding();
        marker.bindPopup(popup(loc), { offset: [0, -28], autoPanPaddingTopLeft: pad.paddingTopLeft, autoPanPaddingBottomRight: pad.paddingBottomRight, autoPan: false }).openPopup();
      },
      clear() { forget(); arrangeSoon(); },
    };
  }

  // ------------------------------------------------------------------- list
  /** A list of places as one keyboard stop: arrows move, Enter shows the place on the map. */
  function makeList(holder, onSelect) {
    holder.setAttribute('role', 'listbox');
    if (!holder.hasAttribute('aria-label')) holder.setAttribute('aria-label', 'Places. Use the arrow keys, then Enter to show one on the map.');
    let selected = null;
    const rows = () => [...holder.querySelectorAll('.place-card')];

    function row(loc) {
      const item = el('li', { class: 'place-card', role: 'option', 'data-id': loc.id, tabindex: '-1', 'aria-selected': String(loc.id === selected), onclick: () => onSelect(loc) });
      item.innerHTML = pinHtml(loc, slug(loc.category));
      const meta = el('span', { class: 'place-meta', text: loc.category });
      if (loc.sto_nto) meta.append(' · ', el('span', { class: 'badge', text: '100 НТО' }));
      item.append(el('span', { class: 'place-text' }, el('span', { class: 'place-name', lang: 'bg', text: loc.name_bg.trim() }), ' ', meta));
      if (loc.distance_km !== undefined) item.append(el('span', { class: 'place-distance', text: `${loc.distance_km.toFixed(1)} km` }));
      return item;
    }
    holder.addEventListener('keydown', event => {
      const all = rows();
      const at = all.indexOf(document.activeElement);
      if (at < 0) return;
      const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1, PageDown: at + 8, PageUp: at - 8 }[event.key];
      if (to !== undefined) {
        event.preventDefault();
        const next = all[Math.max(0, Math.min(all.length - 1, to))];
        all[at].tabIndex = -1; next.tabIndex = 0; next.focus();
      } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); all[at].click(); }
    });
    return {
      /** `groups`: [[heading or null, places], …] */
      show(groups) {
        holder.replaceChildren();
        groups.forEach(([heading, places], i) => {
          if (heading) holder.append(el('li', { class: 'place-group', role: 'presentation', text: heading, id: `${holder.id}-group-${i}` }));
          holder.append(...places.map(row));
        });
        const all = rows();
        const marked = all.find(r => r.getAttribute('aria-selected') === 'true');
        if (all.length) (marked || all[0]).tabIndex = 0;
        // A shorter list would otherwise stay scrolled past its last place.
        if (marked) marked.scrollIntoView?.({ block: 'center' });
        else if (holder.closest('.panel-scroll')) holder.closest('.panel-scroll').scrollTop = 0;
      },
      mark(loc, scroll) {
        selected = loc ? loc.id : null;
        rows().forEach(r => {
          const on = r.dataset.id === String(selected);
          r.setAttribute('aria-selected', String(on));
          if (loc) r.tabIndex = on ? 0 : -1;
          if (!on || !scroll) return;
          const reveal = behavior => r.scrollIntoView?.({ block: 'center', behavior });
          if (phone.matches) setTimeout(reveal, 300, 'auto'); // After the sheet has settled.
          else reveal(calm.matches ? 'auto' : 'smooth');
        });
        if (loc && !rows().some(r => r.tabIndex === 0) && rows()[0]) rows()[0].tabIndex = 0;
      },
    };
  }

  // ------------------------------------------------------------ phone sheet
  const sheet = {
    set(state) {
      body.dataset.sheet = state;
      $('sheet-toggle')?.setAttribute('aria-expanded', String(state === 'full'));
      const label = $('sheet-toggle')?.querySelector('.sr-only');
      if (label) label.textContent = state === 'full' ? 'Show more of the map' : 'Show more of the panel';
    },
  };
  function setUpSheet() {
    const handle = $('sheet-toggle');
    const panel = $('panel');
    if (!handle) return;
    let start = null;
    let dragged = false;
    handle.addEventListener('pointerdown', event => { start = { y: event.clientY, height: panel.offsetHeight, moved: false }; handle.setPointerCapture?.(event.pointerId); });
    handle.addEventListener('pointermove', event => {
      if (!start) return;
      const height = start.height + start.y - event.clientY;
      if (Math.abs(height - start.height) > 6) start.moved = true;
      if (start.moved) { panel.classList.add('is-dragging'); panel.style.height = `${Math.max(90, Math.min(innerHeight - 66, height))}px`; }
    });
    const finish = () => {
      if (!start) return;
      if (start.moved) {
        const share = panel.offsetHeight / innerHeight;
        sheet.set(share > 0.64 ? 'full' : share < 0.28 ? 'peek' : 'half');
        dragged = true; // The click that ends a drag must not toggle the sheet.
        setTimeout(() => { dragged = false; }, 60);
      }
      panel.classList.remove('is-dragging'); panel.style.height = ''; start = null;
    };
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('click', () => dragged || sheet.set(body.dataset.sheet === 'full' ? 'half' : 'full'));
  }

  // ------------------------------------------------------------------ hikes
  function period(dates) { // "2022-07-21 → 2022-08-06" -> "21 July – 6 August 2022"
    const [from, to] = dates.split('→').map(day => new Date(`${day.trim()}T12:00:00`));
    if (Number.isNaN(+from) || !to || Number.isNaN(+to)) return dates;
    const show = (day, options) => day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...options });
    return `${show(from, from.getFullYear() === to.getFullYear() ? {} : { year: 'numeric' })} – ${show(to, { year: 'numeric' })}`;
  }
  function setUpHikes(view, onReady) {
    const panel = $('hikes');
    const toggle = $('hikes-toggle');
    const open = state => { panel.classList.toggle('is-open', state); toggle.setAttribute('aria-expanded', String(state)); };
    toggle.addEventListener('click', () => open(!panel.classList.contains('is-open')));
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && panel.classList.contains('is-open')) { open(false); toggle.focus(); } });

    const profile = heights => {
      const points = heights.map((h, i) => `${i},${(28 - h / 2750 * 27).toFixed(1)}`).join(' ');
      return `<svg class="hike-profile" viewBox="0 0 95 28" preserveAspectRatio="none" aria-hidden="true"><path d="M0,28L${points}L95,28Z"/></svg>`;
    };
    Promise.all([
      fetch(`${assets}data/hikes.geojson`).then(r => { if (!r.ok) throw Error(); return r.json(); }),
      fetch(`${assets}map/profiles.json`).then(r => r.json()).catch(() => ({})),
    ]).then(([data, profiles]) => {
      const layers = {};
      $('trail-options').replaceChildren(...data.features.map(feature => {
        const { code, name, dates, recorded_days: days, description, source_points: points } = feature.properties;
        const box = el('input', { type: 'checkbox', 'aria-label': `Show ${name}` });
        box.checked = true;
        const label = el('label', { class: 'hike-toggle' }, box);
        label.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 24 10" aria-hidden="true"><path class="hike-line" d="M2 5h20"/></svg>`);
        const button = el('button', { class: 'hike-name', type: 'button' },
          el('strong', { text: name }), el('small', { text: `${days} days, ${dates.slice(0, 4)}` }));
        const card = el('div', { class: 'hike' }, label, button);
        if (profiles[code]) card.insertAdjacentHTML('beforeend', profile(profiles[code]));

        if (view) {
          const layer = L.featureGroup();
          L.geoJSON(feature, { interactive: false, style: { className: 'hike-case' } }).addTo(layer);
          const line = L.geoJSON(feature, { style: { className: 'hike-line' } }).addTo(layer);
          const segments = feature.geometry.coordinates;
          const [lon, lat] = segments[segments.length - 1].at(-1);
          const place = { E3: [-8, 10], E4: [16, -9], E8: [-10, 10] }[code] || [0, 0];
          L.marker([lat, lon], { keyboard: false, interactive: false, zIndexOffset: 2000, icon: L.divIcon({ className: '', html: `<div class="hike-flag">${code}</div>`, iconSize: [0, 0], iconAnchor: place }) }).addTo(layer);
          view.reserved.push({ at: [lat, lon], circles: [[10 - place[0], 11 - place[1], 11], [22 - place[0], 11 - place[1], 11]] });
          line.bindTooltip(name, { sticky: true });
          line.bindPopup(el('div', {}, el('strong', { text: name }), el('p', { text: `${period(dates)}, ${days} recorded days` }), el('p', { text: description }),
            el('p', { text: `${points.toLocaleString('en')} GPS points, drawn to about 12 m.` })), { maxWidth: 280 });
          layer.addTo(view.map);
          layers[code] = { layer, line, box };
          box.addEventListener('change', () => (box.checked ? layer.addTo(view.map) : view.map.removeLayer(layer)));
          button.addEventListener('click', () => show(code));
        }
        return card;
      }));
      view?.map.fire('reserve');
      function show(code) {
        const hike = layers[code];
        if (!hike) return;
        if (!hike.box.checked) { hike.box.checked = true; hike.layer.addTo(view.map); }
        if (phone.matches) { open(false); sheet.set('peek'); }
        view.fit(hike.line.getBounds(), { max: 11, inset: phone.matches ? 26 : 12 });
      }
      onReady?.({ show, bounds: () => Object.values(layers).filter(h => h.box.checked).map(h => h.line.getBounds()) });
    }).catch(() => $('trail-options').replaceChildren(el('p', { text: 'Your hikes could not load. Reload the page.' })));
  }

  // ---------------------------------------------------------------- Explore
  function explorePage() {
    const kind = () => document.querySelector('input[name=nto]:checked').value;
    const order = () => document.querySelector('input[name=order]:checked').value;
    const params = new URLSearchParams(location.search);
    const every = L => L.map(loc => [loc.latitude, loc.longitude]);
    let filtered = sortByName(locations);
    let inView = null; // null: the list is not narrowed by the map
    let hikes = null;

    const view = makeMap({ home: () => { inView = null; render(); fitAll(); } });
    const pins = makePins(view, loc => select(loc, true));
    const list = makeList($('locations-list'), loc => select(loc, false));

    function fitAll(options) {
      if (!view) return;
      if ($('trails-only').checked && hikes) { const area = L.latLngBounds([]); hikes.bounds().forEach(b => area.extend(b)); view.fit(area, options); }
      else if (filtered.length === locations.length || !filtered.length) view.fit(BULGARIA, options);
      else view.fit(every(filtered), { max: 13, ...options });
    }
    function render() {
      const only = $('trails-only').checked;
      const shown = inView || filtered;
      $('map-count').textContent = only ? 'Personal hikes' : inView ? `${shown.length} in view` : `${shown.length} ${shown.length === 1 ? 'place' : 'places'}`;
      $('show-all').hidden = !inView || only;
      $('order').hidden = only;
      $('show-all').textContent = `Show all ${filtered.length}`;
      if (only) {
        list.show([]);
        $('locations-list').append(el('li', { class: 'empty', role: 'presentation', text: 'Your places are hidden while you look at the hikes. Turn off “Hikes only” to see them again.' }));
        return;
      }
      if (!shown.length) {
        list.show([]);
        $('locations-list').append(el('li', { class: 'empty', role: 'presentation', text: inView ? 'No places in this part of the map. Move it, or show all.' : 'No places match. Try another name or type.' }));
        return;
      }
      const groups = new Map();
      const byType = order() === 'type';
      shown.forEach(loc => {
        const first = cleanName(loc.name_bg)[0].toUpperCase();
        const key = byType ? loc.category : /\d/.test(first) ? '0–9' : first;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(loc);
      });
      let entries = [...groups];
      if (byType) entries = entries.sort((a, b) => a[0].localeCompare(b[0])).map(([name, places]) => [`${name}, ${places.length}`, places]);
      list.show(entries);
    }
    function writeUrl() {
      const url = new URL(location.href);
      ['search', 'category', 'sto_nto', 'trails', 'place', 'hike'].forEach(key => url.searchParams.delete(key));
      if ($('search').value.trim()) url.searchParams.set('search', $('search').value);
      if ($('category').value) url.searchParams.set('category', $('category').value);
      if (kind()) url.searchParams.set('sto_nto', kind());
      if ($('trails-only').checked) url.searchParams.set('trails', 'only');
      history.replaceState(null, '', url);
    }
    let fitTimer = 0;
    function filter({ move = true, url = true } = {}) {
      const query = $('search').value.trim().toLocaleLowerCase('bg');
      const category = $('category').value;
      const nto = kind();
      filtered = sortByName(locations.filter(loc => (!query || loc.name_bg.toLocaleLowerCase('bg').includes(query))
        && (!category || loc.category === category) && (!nto || Boolean(loc.sto_nto) === (nto === 'yes'))));
      inView = null;
      pins.clear();
      list.mark(null);
      pins.show($('trails-only').checked ? [] : filtered);
      render();
      if (url) writeUrl();
      clearTimeout(fitTimer);
      if (move && view) fitTimer = setTimeout(fitAll, 260);
    }
    function select(loc, fromMap) {
      if ($('trails-only').checked) { $('trails-only').checked = false; filter({ move: false }); }
      if (!(inView || filtered).includes(loc)) { inView = null; render(); }
      if (phone.matches && body.dataset.sheet === 'full') sheet.set('half');
      list.mark(loc, fromMap || phone.matches);
      pins.select(loc);
      if (!fromMap && view) view.fit([[loc.latitude, loc.longitude]], { max: Math.max(12, Math.min(16, Math.round(view.map.getZoom()))) });
    }

    $('search').value = params.get('search') || '';
    $('category').value = params.get('category') || '';
    const wanted = document.querySelector(`input[name=nto][value="${params.get('sto_nto') === 'yes' ? 'yes' : params.get('sto_nto') === 'no' ? 'no' : ''}"]`);
    if (wanted) wanted.checked = true;
    $('trails-only').checked = params.get('trails') === 'only';

    $('search').addEventListener('input', () => filter());
    $('search').addEventListener('focus', () => { if (phone.matches) sheet.set('full'); });
    $('search').addEventListener('keydown', event => { if (event.key === 'Enter' && filtered.length === 1) select(filtered[0], false); });
    $('category').addEventListener('change', () => filter());
    $('trails-only').addEventListener('change', () => filter());
    document.querySelectorAll('input[name=nto]').forEach(input => input.addEventListener('change', () => filter()));
    document.querySelectorAll('input[name=order]').forEach(input => input.addEventListener('change', render));
    $('show-all').addEventListener('click', () => { inView = null; render(); fitAll(); });

    filter({ move: false, url: false });
    fitAll({ instant: true });
    view?.onHandMove(() => {
      if ($('trails-only').checked) return;
      const area = view.visibleBounds();
      const seen = filtered.filter(loc => area.contains([loc.latitude, loc.longitude]));
      inView = seen.length === filtered.length ? null : seen;
      render();
    });
    const place = locations.find(loc => String(loc.id) === params.get('place'));
    if (place) select(place, false);
    setUpHikes(view, ready => {
      hikes = ready;
      if (params.get('hike')) ready.show(params.get('hike'));
      else if ($('trails-only').checked) fitAll({ instant: true });
    });
  }

  // ----------------------------------------------------------------- Nearby
  const normalize = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim()
    .replace(/^(?:град\s+|гр\.\s*|село\s+|с\.\s*)/u, '').trim();

  function distance(from, loc) {
    const rad = Math.PI / 180;
    const dLat = (loc.latitude - from.lat) * rad;
    const dLon = (loc.longitude - from.lon) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(from.lat * rad) * Math.cos(loc.latitude * rad) * Math.sin(dLon / 2) ** 2;
    return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
  }

  function nearbyPage() {
    const form = $('city-form');
    const submit = form.querySelector('button');
    let cities = [];
    let circle = null;
    let area = null;
    const view = makeMap({ home: () => view.fit(area || BULGARIA) });
    const choose = (loc, fromMap) => {
      if (phone.matches && body.dataset.sheet === 'full') sheet.set('half');
      list.mark(loc, fromMap || phone.matches);
      pins.select(loc);
      if (!fromMap) view?.fit([[loc.latitude, loc.longitude]], { max: Math.max(12, Math.min(16, Math.round(view.map.getZoom()))) });
    };
    const pins = makePins(view, loc => { if ($('nearby-section').hidden) pins.select(loc); else choose(loc, true); });
    const list = makeList($('nearby-results'), loc => choose(loc, false));
    view?.fit(BULGARIA, { instant: true });

    function showResults(center, results, radius) {
      $('nearby-section').hidden = false;
      $('city-start').hidden = true;
      $('nearby-title').textContent = `${results.length} ${results.length === 1 ? 'place' : 'places'} near ${center.name}`;
      $('nearby-empty').hidden = results.length > 0;
      $('nearby-empty').textContent = 'No saved places within this radius. Try a larger one.';
      list.mark(null);
      list.show([[null, results]]);
      if (view) view.reserved = [...view.reserved.filter(r => !r.centre), { at: [center.lat, center.lon], circles: [[0, 0, 12]], centre: true }];
      pins.clear();
      pins.show(results);
      if (!view) return;
      if (circle) view.map.removeLayer(circle);
      const ring = L.circle([center.lat, center.lon], { radius: radius * 1000, className: 'radius', interactive: false });
      circle = L.layerGroup([ring, L.marker([center.lat, center.lon], { keyboard: false, zIndexOffset: 800, icon: L.divIcon({ className: 'centre-dot', iconSize: [18, 18] }) })
        .bindTooltip(`${center.name}, centre of the search`, { direction: 'top', offset: [0, -4] })]).addTo(view.map);
      area = ring.getBounds();
      view.fit(area, { max: 13 });
    }
    function fail(message) {
      $('city-error').hidden = false;
      $('city-error').textContent = message;
      $('nearby-section').hidden = true;
      $('city-start').hidden = false;
    }
    function search(event) {
      event?.preventDefault();
      $('city-error').hidden = true;
      $('city-choices').replaceChildren();
      const query = normalize($('city').value);
      const radius = Number($('km').value);
      if (!query || !Number.isFinite(radius) || radius < 1 || radius > 500) return fail('Enter a city and a radius from 1 to 500 km.');
      let matches = cities.filter(city => city.keys.includes(query));
      const chosen = matches.find(city => String(city.id) === $('city-id').value);
      if (chosen) matches = [chosen];
      if (!matches.length) return fail('City not found. Try its Bulgarian or Latin name, or choose a suggestion.');
      if (matches.length > 1) {
        fail('More than one settlement has this name. Choose your starting point:');
        $('city-choices').append(...matches.map(city => el('button', { type: 'button', class: 'choice', onclick() { $('city-id').value = city.id; search(); } },
          el('strong', { text: city.name }), ` ${city.region}`, el('small', { text: `${city.lat}, ${city.lon}` }))));
        return undefined;
      }
      const [center] = matches;
      $('city-id').value = center.id;
      const results = locations.map(loc => ({ ...loc, distance_km: distance(center, loc) }))
        .filter(loc => loc.distance_km <= radius).sort((a, b) => a.distance_km - b.distance_km);
      showResults(center, results, radius);
      const url = new URL(location.href);
      url.search = '';
      url.searchParams.set('city', $('city').value);
      url.searchParams.set('km', radius);
      url.searchParams.set('city_id', center.id);
      history.replaceState(null, '', url);
      return undefined;
    }

    const initial = readJson('nearby-data');
    if (initial?.center && initial.results) showResults(initial.center, initial.results, Number(initial.km));
    else pins.show(locations);

    $('city').addEventListener('input', () => {
      $('city-id').value = '';
      const query = normalize($('city').value);
      const names = query.length < 2 ? [] : cities.filter(city => city.keys.some(key => key.startsWith(query))).slice(0, 15);
      $('city-suggestions').replaceChildren(...names.map(city => el('option', { value: city.name, label: city.region })));
    });
    if (isStatic) { submit.disabled = true; form.addEventListener('submit', search); }
    fetch(`${assets}data/cities.json`).then(r => { if (!r.ok) throw Error(); return r.json(); }).then(data => {
      cities = data;
      submit.disabled = false;
      if (!isStatic) return;
      const query = new URLSearchParams(location.search);
      $('city').value = query.get('city') || '';
      $('km').value = query.get('km') || '30';
      $('city-id').value = query.get('city_id') || '';
      if (query.has('city')) search();
    }).catch(() => { if (isStatic) { submit.disabled = true; fail('City data could not load. Reload the page.'); } });
  }

  // ------------------------------------------------------------- Milestones
  function milestonesPage() {
    const dialog = $('diploma-dialog');
    document.querySelectorAll('.diploma').forEach(button => button.addEventListener('click', () => {
      $('dialog-title').textContent = button.dataset.title;
      $('dialog-image').src = button.dataset.src;
      $('dialog-image').alt = `${button.dataset.title} certificate`;
      dialog.showModal();
    }));
    $('close-dialog').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
      const box = dialog.getBoundingClientRect();
      const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (event.target === dialog && !inside) dialog.close();
    });
  }

  // -------------------------------------------------- Add: public and saved
  function addPage() {
    if ($('add-form')) return; // The editor has its own script, which only the Flask app serves.
    const view = makeMap();
    const pins = makePins(view, loc => pins.select(loc));
    pins.show(locations);
    const saved = locations.find(loc => String(loc.id) === $('saved-pin')?.dataset.id);
    view?.fit(BULGARIA, { instant: true });
    if (saved) { pins.select(saved); view?.fit([[saved.latitude, saved.longitude]], { max: 14, instant: true }); }
    $('add-another')?.focus();
  }

  sheet.set('half');
  setUpSheet();
  window.TrailAtlas = { $, el, assets, locations, makeMap, makePins, sheet, phone, BULGARIA, arrange };
  ({ index: explorePage, city: nearbyPage, hall: milestonesPage, add: addPage }[page])?.();
})();
