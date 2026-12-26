'use strict';
/* Add a pin. Served by the local Flask editor only; the static site never includes this file. */
(() => {
  const atlas = window.TrailAtlas;
  const form = document.getElementById('add-form');
  if (!atlas || !form) return;
  const { $, el, locations, makeMap, makePins, sheet, phone, BULGARIA } = atlas;

  const name = $('name-bg');
  const coordinates = $('coordinates');
  const category = $('category-bg');
  const token = form.elements.csrf_token.value;
  const view = makeMap({ world: true });
  const map = view?.map;
  const savedPins = makePins(view, loc => savedPins.select(loc));
  savedPins.show(locations);
  const matchLayer = map && L.layerGroup().addTo(map);
  const similarLayer = map && L.layerGroup().addTo(map);

  let matches = [];
  let chosen = null;
  let pin = null;
  // Values filled in from a match may be replaced by the next match; typed values may not.
  const filled = { name: null, category: null };

  // ------------------------------------------------------------ coordinates
  function parse(text) {
    const parts = text.split(',').map(part => part.trim());
    if (parts.length !== 2 || parts.some(part => !/^[+-]?(\d+\.?\d*|\.\d+)$/.test(part))) return null;
    const [lat, lon] = parts.map(Number);
    return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
  }
  const format = (lat, lon) => `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

  function placePin(lat, lon) {
    if (!map) return;
    if (pin) { pin.setLatLng([lat, lon]); return; }
    pin = L.marker([lat, lon], {
      pane: 'draft', draggable: true, keyboard: true, autoPan: true, title: 'New pin. Drag to move it.',
      icon: L.divIcon({ className: 'new-pin', iconSize: [40, 52], iconAnchor: [20, 50], html: '<svg viewBox="0 0 40 52" aria-hidden="true"><path d="M20 50C15 40 3 31 3 19a17 17 0 0 1 34 0c0 12-12 21-17 31Z"/><circle cx="20" cy="19" r="6.5"/></svg>' }),
    }).addTo(map);
    pin.getElement()?.setAttribute('aria-label', 'New pin. Arrow keys move it.');
    pin.on('drag dragend', () => { const at = pin.getLatLng().wrap(); write(at.lat, at.lng); });
    pin.getElement()?.addEventListener('keydown', event => {
      const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[event.key];
      if (!step) return;
      event.preventDefault(); event.stopPropagation();
      const size = event.shiftKey ? 20 : 3;
      const at = map.containerPointToLatLng(map.latLngToContainerPoint(pin.getLatLng()).add([step[0] * size, step[1] * size]));
      pin.setLatLng(at);
      write(at.lat, at.lng);
    });
  }
  function write(lat, lon) {
    coordinates.value = format(lat, lon);
    coordinates.setCustomValidity('');
    checkSimilar();
  }
  map?.on('click', event => {
    const at = event.latlng.wrap();
    placePin(at.lat, at.lng);
    write(at.lat, at.lng);
  });
  coordinates.addEventListener('input', () => {
    const at = parse(coordinates.value);
    coordinates.setCustomValidity(at || !coordinates.value.trim() ? '' : 'Use coordinates in this format: 43.41791, 24.61666.');
    if (at) {
      placePin(...at);
      view?.fit([at], { max: Math.max(14, map.getZoom()) });
    }
    checkSimilar();
  });

  // ----------------------------------------------------------------- search
  const status = (text, kind = '') => {
    $('search-status').hidden = !text;
    $('search-status').className = `notice ${kind}`;
    $('search-status').textContent = text;
  };

  $('place-search').addEventListener('submit', async event => {
    event.preventDefault();
    const query = $('place-query').value.trim();
    const button = event.target.querySelector('button');
    if (button.disabled) return;
    showMatches([]);
    if (query.length < 2) { status('Type at least two letters of the name.', 'warning'); $('place-query').focus(); return; }
    button.disabled = true;
    status('Searching OpenStreetMap…');
    try {
      const response = await fetch('/api/search', {
        method: 'POST', headers: { 'X-CSRF-Token': token },
        body: new URLSearchParams({ q: query, everywhere: $('search-everywhere').checked ? '1' : '' }),
      });
      const answer = await response.json();
      if (!response.ok) status(answer.message, 'warning');
      else if (!answer.results.length) {
        status($('search-everywhere').checked
          ? `Nothing found for “${query}”. Try a shorter name, or click the map and fill in the details below.`
          : `Nothing found for “${query}” in Bulgaria. Try a shorter name, search outside Bulgaria too, or click the map and fill in the details below.`, 'warning');
      } else { status(''); showMatches(answer.results, query); }
    } catch {
      status('The local editor did not answer. Check that app.py is still running. You can still fill in the details below.', 'warning');
    } finally { button.disabled = false; }
  });

  function showMatches(results, query) {
    matches = results;
    chosen = null;
    matchLayer?.clearLayers();
    map?.addLayer(matchLayer);
    $('match-area').hidden = !results.length;
    if (!results.length) { $('matches').replaceChildren(); return; }
    $('match-title').textContent = results.length === 1 ? '1 match. Is this it?' : `${results.length} matches. Which one is it?`;
    $('match-toggle').hidden = true;
    $('matches').replaceChildren(...results.map((match, i) => {
      const button = el('button', { type: 'button', class: 'match', 'aria-pressed': 'false', onclick: () => choose(i) },
        el('span', { class: 'number', text: i + 1 }),
        el('span', {}, el('strong', { lang: 'bg', text: match.name }), el('small', {}, `${match.type} · `, el('span', { lang: 'bg', text: match.where }))));
      return el('li', {}, button);
    }));
    if (map) {
      results.forEach((match, i) => L.marker([match.lat, match.lon], {
        keyboard: false, zIndexOffset: 5000 - i, icon: L.divIcon({ className: 'number-spot', iconSize: [0, 0], html: `<span class="number">${i + 1}</span>` }),
      }).bindTooltip(match.name, { direction: 'top', offset: [0, -16] }).on('click', () => choose(i)).addTo(matchLayer));
      view.fit(results.map(match => [match.lat, match.lon]), { max: 14, inset: 22 });
    }
    $('match-title').tabIndex = -1;
    $('match-title').focus({ preventScroll: phone.matches });
    $('match-area').scrollIntoView?.({ block: 'nearest' });
    if (phone.matches) sheet.set('half');
  }

  function note(id, ...content) { $(id).hidden = !content.length; $(id).replaceChildren(...content); }

  function choose(index) {
    const match = matches[index];
    chosen = index;
    placePin(match.lat, match.lon);
    write(match.lat, match.lon);
    if (match.bounds) view?.fit(match.bounds, { max: 16 }); else view?.fit([[match.lat, match.lon]], { max: 16 });

    if (!name.value.trim() || name.value === filled.name) {
      name.value = filled.name = match.name;
      note('name-note');
    } else if (name.value.trim() !== match.name) {
      note('name-note', 'Kept your name. ', el('button', { type: 'button', class: 'text-button', onclick() { name.value = filled.name = match.name; note('name-note'); checkSimilar(); } }, 'Use “', el('span', { lang: 'bg', text: match.name }), '”'));
    } else note('name-note');

    const suggested = [...category.options].find(option => match.category && option.dataset.en === match.category);
    if (!category.value || category.value === filled.category) {
      category.value = filled.category = suggested ? suggested.value : '';
      note('category-note', suggested ? 'Suggested from OpenStreetMap. Change it if it doesn’t fit.' : 'OpenStreetMap doesn’t say which type fits. Please choose one.');
    } else note('category-note');

    collapse(true);
    checkSimilar();
    (category.value ? form.querySelector('[type=submit]') : category).focus({ preventScroll: true });
    form.scrollIntoView?.({ block: 'start' });
  }
  function collapse(state) {
    [...$('matches').children].forEach((item, i) => {
      item.hidden = state && i !== chosen;
      item.firstChild.setAttribute('aria-pressed', String(i === chosen));
    });
    if (map) { if (state) map.removeLayer(matchLayer); else map.addLayer(matchLayer); }
    $('match-toggle').hidden = matches.length < 2;
    $('match-toggle').textContent = state ? `Show all ${matches.length}` : 'Show only my choice';
    $('match-toggle').onclick = () => {
      collapse(!state);
      if (state) view?.fit(matches.map(match => [match.lat, match.lon]), { max: 14, inset: 22 });
    };
    if (state) $('match-title').textContent = 'Your choice';
    else $('match-title').textContent = `${matches.length} matches`;
  }
  category.addEventListener('change', () => { filled.category = null; note('category-note'); });

  // --------------------------------------------------------- similar pins
  let timer = 0;
  let round = 0;
  function checkSimilar() { clearTimeout(timer); timer = setTimeout(lookUpSimilar, 300); }
  async function lookUpSimilar() {
    const mine = ++round;
    const at = parse(coordinates.value);
    if (!name.value.trim() && !at) { showSimilar([]); return; }
    try {
      const response = await fetch(`/api/similar?${new URLSearchParams({ name: name.value, coordinates: at ? at.join(',') : '' })}`);
      const found = await response.json();
      if (mine === round) showSimilar(response.ok ? found : []);
    } catch { if (mine === round) showSimilar([]); }
  }
  function showSimilar(found) {
    const box = $('similar');
    similarLayer?.clearLayers();
    box.hidden = !found.length;
    if (!found.length) { box.replaceChildren(); $('similar-jump').hidden = true; return; }
    const away = metres => (metres === null ? '' : metres < 1000 ? `${metres} m away` : `${Math.round(metres / 1000)} km away`);
    const why = loc => [loc.same_name && 'same name', away(loc.metres)].filter(Boolean).join(', ');
    const near = found.some(loc => loc.near);
    const title = near ? 'You already have a pin here' : found.length === 1 ? 'You already have a pin with this name' : 'You already have pins with this name';
    $('similar-jump').textContent = title;
    box.replaceChildren(
      el('strong', { text: title }),
      el('ul', { class: 'similar-list' }, ...found.slice(0, 5).map(loc => el('li', {}, el('button', { type: 'button', onclick() { savedPins.select(loc); view?.fit([[loc.latitude, loc.longitude]], { max: 16 }); } },
        el('span', { lang: 'bg', text: loc.name_bg.trim() }), ` (${why(loc)})`)))),
      el('p', { text: 'You can still save this one.' }));
    updateJump();
    if (map) {
      found.filter(loc => loc.near).forEach(loc => {
        const spot = [loc.latitude, loc.longitude];
        L.circleMarker(spot, { radius: 24, interactive: false, className: 'similar-ring-case' }).addTo(similarLayer);
        L.circleMarker(spot, { radius: 24, interactive: false, className: 'similar-ring' }).addTo(similarLayer);
      });
    }
  }
  // While the warning is scrolled out of sight, a short version stays above the Save button.
  function updateJump() {
    const jump = $('similar-jump');
    const outOfSight = $('similar').getBoundingClientRect().top > jump.parentElement.getBoundingClientRect().top - 40;
    jump.hidden = $('similar').hidden || !outOfSight;
  }
  $('list-scroll').addEventListener('scroll', updateJump, { passive: true });
  window.addEventListener('resize', updateJump);
  $('similar-jump').addEventListener('click', () => { $('similar').scrollIntoView({ block: 'center' }); $('similar').querySelector('button')?.focus({ preventScroll: true }); });

  name.addEventListener('input', () => { filled.name = null; note('name-note'); checkSimilar(); });

  // A second click on Save must not store the pin twice.
  form.addEventListener('submit', () => { const button = form.querySelector('[type=submit]'); setTimeout(() => { button.disabled = true; button.textContent = 'Saving…'; }); });
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

  const start = parse(coordinates.value);
  view?.fit(BULGARIA, { instant: true });
  if (start) { placePin(...start); view?.fit([start], { max: 14, instant: true }); checkSimilar(); } else $('place-query').focus();
})();
