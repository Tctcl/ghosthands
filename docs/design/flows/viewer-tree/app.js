'use strict';

(function () {
  const FLOW = window.GH_FLOW;
  const RUNS = Array.isArray(window.GH_RUNS) ? window.GH_RUNS : [];
  if (!FLOW || !FLOW.root || !RUNS.length) {
    document.body.textContent = 'No flow data was found next to this page.';
    return;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const OLD_PAGE_SENTENCE = 'The screen was read before the new page opened, so this choice was made on the old page.';

  // Tree card geometry. Positions are computed from flow.json at runtime.
  const CARD_W = 190;
  const CARD_W_DIM = 190;
  const CARD_H = 82;
  const GAP_X = 40;
  const GAP_Y = 9;
  const PAD = 10;
  const MIN_SCALE = 0.3;
  const MAX_SCALE = 2.4;
  const FIT_READABLE_THRESHOLD = 0.75;

  const LEFT_OUT_REASONS = {
    code_checks_done: 'Code already checks this, so the model is not asked.',
    switch_not_asked_for: 'The goal does not ask for this switch.',
    nothing_to_go_back_to: 'Nothing to go back to on this screen.',
    tried_before: 'Tried before in this run.'
  };

  // ---------- Small helpers ----------

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgEl(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const key of Object.keys(attrs)) node.setAttribute(key, String(attrs[key]));
    }
    return node;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function plural(count, word) {
    return count === 1 ? word : word + 's';
  }

  function capitalize(text) {
    const s = String(text == null ? '' : text);
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }

  function formatDuration(ms) {
    const n = Number(ms) || 0;
    if (Math.abs(n) >= 1000) return (n / 1000).toFixed(1) + '\u00a0s';
    return Math.round(n) + '\u00a0ms';
  }

  // Choice and action texts carry Android class names in the recording.
  // Show them plainly; keep the raw text for tooltips.
  function cleanText(raw) {
    let text = String(raw == null ? '' : raw);
    text = text.replace(/ \((?:LinearLayout|ImageButton|Switch|row)(?:, (unchecked|checked))?\)$/, function (match, state) {
      if (state === 'unchecked') return ' (off)';
      if (state === 'checked') return ' (on)';
      return '';
    });
    if (text) text = text.charAt(0).toUpperCase() + text.slice(1);
    return text;
  }

  function rawTextSpan(cls, raw) {
    const span = el('span', cls, cleanText(raw));
    span.title = String(raw == null ? '' : raw);
    return span;
  }

  function formatPct(probability) {
    const n = Number(probability);
    if (!Number.isFinite(n)) return '0';
    return String(Math.round(n * 1000) / 10);
  }

  function roundCount(run) {
    let max = 0;
    for (const ev of run.events) if (ev.round > max) max = ev.round;
    return max;
  }

  function oldPageRounds(run) {
    const found = [];
    for (const ev of run.events) {
      if (ev.node === 'read' && ev.data && ev.data.changed === false && found.indexOf(ev.round) === -1) {
        found.push(ev.round);
      }
    }
    return found;
  }

  function nodeTitle(nodeId) {
    const node = model.byId.get(nodeId);
    return node ? node.title : nodeId;
  }

  function nodePiece(nodeId) {
    const node = model.byId.get(nodeId);
    return node ? node.piece : nodeId;
  }

  // ---------- Icons (all inline SVG built with DOM calls) ----------

  function makeIcon(piece) {
    const svg = svgEl('svg', {
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true'
    });
    const add = (tag, attrs) => svg.appendChild(svgEl(tag, attrs));

    switch (piece) {
      case 'first_that_works':
        add('path', { d: 'M6 3v18' });
        add('path', { d: 'M6 11h5a5 5 0 0 0 5-5V3' });
        add('path', { d: 'M6 11h5a5 5 0 0 1 5 5v5' });
        add('circle', { cx: 6, cy: 3, r: 1.2, fill: 'currentColor', stroke: 'none' });
        add('circle', { cx: 16, cy: 3, r: 1.2, fill: 'currentColor', stroke: 'none' });
        add('circle', { cx: 16, cy: 21, r: 1.2, fill: 'currentColor', stroke: 'none' });
        break;
      case 'replay':
        add('path', { d: 'M4 12a8 8 0 1 0 2.4-5.7' });
        add('path', { d: 'M4 4v4.6h4.6' });
        add('path', { d: 'M12 8.2v4.2l2.8 1.6' });
        break;
      case 'repeat':
        add('path', { d: 'M5 10a5 5 0 0 1 5-5h8' });
        add('path', { d: 'M15 2l3 3-3 3' });
        add('path', { d: 'M19 14a5 5 0 0 1-5 5H6' });
        add('path', { d: 'M9 22l-3-3 3-3' });
        break;
      case 'read_screen':
        add('path', { d: 'M2.5 12s3.8-6 9.5-6 9.5 6 9.5 6-3.8 6-9.5 6-9.5-6-9.5-6z' });
        add('circle', { cx: 12, cy: 12, r: 2.6 });
        break;
      case 'check_done':
        add('circle', { cx: 12, cy: 12, r: 9 });
        add('path', { d: 'M8 12.4l2.8 2.8L16.2 9.6' });
        break;
      case 'list_choices':
        add('path', { d: 'M8.5 6h11M8.5 12h11M8.5 18h11' });
        add('circle', { cx: 4, cy: 6, r: 1.1, fill: 'currentColor', stroke: 'none' });
        add('circle', { cx: 4, cy: 12, r: 1.1, fill: 'currentColor', stroke: 'none' });
        add('circle', { cx: 4, cy: 18, r: 1.1, fill: 'currentColor', stroke: 'none' });
        break;
      case 'decision_model':
        add('path', { d: 'M13 2.5L4.5 13.5H11l-1 8 8.5-11H12l1-8z' });
        break;
      case 'chat_model':
        add('path', { d: 'M20 13.5a2.5 2.5 0 0 1-2.5 2.5H10l-5.5 4V6.5A2.5 2.5 0 0 1 7 4h10.5A2.5 2.5 0 0 1 20 6.5v7z' });
        add('path', { d: 'M8.5 9h7' });
        add('path', { d: 'M8.5 12.5h4.5' });
        break;
      case 'act':
        add('circle', { cx: 12, cy: 12, r: 3 });
        add('path', { d: 'M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4' });
        break;
      case 'hand_back':
        add('circle', { cx: 9, cy: 8, r: 3 });
        add('path', { d: 'M3.5 20a5.5 5.5 0 0 1 11 0' });
        add('path', { d: 'M17 9h4.5' });
        add('path', { d: 'M19.5 6.5L22 9l-2.5 2.5' });
        break;
      default:
        add('circle', { cx: 12, cy: 12, r: 7 });
        break;
    }
    return svg;
  }

  function makeLockIcon() {
    const svg = svgEl('svg', {
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.5',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true'
    });
    svg.appendChild(svgEl('rect', { x: 3, y: 7, width: 10, height: 7, rx: 2 }));
    svg.appendChild(svgEl('path', { d: 'M5.5 7V5.5a2.5 2.5 0 0 1 5 0V7' }));
    return svg;
  }

  function makePlayIcon() {
    const svg = svgEl('svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' });
    svg.appendChild(svgEl('path', { d: 'M6 4l10 6-10 6V4z', fill: 'currentColor' }));
    return svg;
  }

  function makePauseIcon() {
    const svg = svgEl('svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' });
    svg.appendChild(svgEl('rect', { x: 5, y: 4, width: 3.5, height: 12, rx: 1, fill: 'currentColor' }));
    svg.appendChild(svgEl('rect', { x: 11.5, y: 4, width: 3.5, height: 12, rx: 1, fill: 'currentColor' }));
    return svg;
  }

  // ---------- Flow model and tidy tree layout ----------

  function buildModel() {
    const nodes = [];
    const byId = new Map();

    function walk(raw, parent, depth) {
      const node = {
        id: raw.id,
        title: raw.title,
        about: raw.about,
        piece: raw.piece,
        settings: raw.settings || {},
        inRecording: raw.in_recording !== false,
        parent: parent,
        depth: depth,
        children: []
      };
      if (parent) parent.children.push(node);
      byId.set(node.id, node);
      nodes.push(node);
      for (const child of raw.children || []) walk(child, node, depth + 1);
      return node;
    }

    const root = walk(FLOW.root, null, 0);
    return { root: root, nodes: nodes, byId: byId };
  }

  function layoutModel() {
    let cursor = PAD;
    let maxDepth = 0;
    const colWidths = [];

    for (const node of model.nodes) {
      node.w = node.inRecording ? CARD_W : CARD_W_DIM;
      node.h = node.measuredH || CARD_H;
      if (node.depth > maxDepth) maxDepth = node.depth;
      if (!colWidths[node.depth] || node.w > colWidths[node.depth]) colWidths[node.depth] = node.w;
    }

    const colX = [];
    let x = PAD;
    for (let depth = 0; depth <= maxDepth; depth += 1) {
      colX[depth] = x;
      x += (colWidths[depth] || CARD_W) + GAP_X;
    }

    function place(node) {
      if (!node.children.length) {
        node.cy = cursor + node.h / 2;
        cursor += node.h + GAP_Y;
      } else {
        for (const child of node.children) place(child);
        const first = node.children[0];
        const last = node.children[node.children.length - 1];
        node.cy = (first.cy + last.cy) / 2;
      }
      const columnWidth = colWidths[node.depth] || node.w;
      node.x = colX[node.depth] + (columnWidth - node.w) / 2;
      node.y = node.cy - node.h / 2;
      node.cx = node.x + node.w / 2;
    }

    place(model.root);
    model.width = x - GAP_X + PAD;
    model.height = cursor - GAP_Y + PAD;
  }

  function edgePath(parent, child) {
    const x1 = parent.x + parent.w;
    const y1 = parent.y + parent.h / 2;
    const x2 = child.x;
    const y2 = child.y + child.h / 2;
    const dx = x2 - x1;
    return 'M ' + x1 + ' ' + y1 + ' C ' + (x1 + dx * 0.5) + ' ' + y1 + ', ' +
      (x2 - dx * 0.5) + ' ' + y2 + ', ' + x2 + ' ' + y2;
  }

  function updateEdges(path) {
    const activeParents = new Set();
    for (const node of model.nodes) {
      if (!node.parent) continue;
      const active = path.has(node.id) && node.inRecording;
      if (active) activeParents.add(node.parent.id);
      if (node.edgeEl) {
        node.edgeEl.setAttribute('d', edgePath(node.parent, node));
        node.edgeEl.classList.toggle('active', active);
      }
      if (node.portInEl) node.portInEl.classList.toggle('active', active);
    }
    for (const node of model.nodes) {
      if (!node.portOutEl) continue;
      node.portOutEl.classList.toggle('active', activeParents.has(node.id) && node.inRecording);
    }
  }

  function relayoutTree() {
    for (const node of model.nodes) {
      if (node.cardEl && node.cardEl.offsetHeight) node.measuredH = node.cardEl.offsetHeight;
    }
    layoutModel();
    worldEl.style.width = model.width + 'px';
    worldEl.style.height = model.height + 'px';
    edgesEl.setAttribute('width', String(model.width));
    edgesEl.setAttribute('height', String(model.height));
    edgesEl.setAttribute('viewBox', '0 0 ' + model.width + ' ' + model.height);
    nodesEl.style.width = model.width + 'px';
    nodesEl.style.height = model.height + 'px';
    for (const node of model.nodes) {
      if (!node.cardEl) continue;
      node.cardEl.style.left = node.x + 'px';
      node.cardEl.style.top = node.y + 'px';
      if (node.portInEl) {
        node.portInEl.setAttribute('cx', String(node.x));
        node.portInEl.setAttribute('cy', String(node.y + node.h / 2));
      }
      if (node.portOutEl) {
        node.portOutEl.setAttribute('cx', String(node.x + node.w));
        node.portOutEl.setAttribute('cy', String(node.y + node.h / 2));
      }
    }
  }

  // ---------- DOM references ----------

  const flowTitleEl = document.getElementById('flow-title');
  const runChipEl = document.getElementById('run-chip');
  const goalTopEl = document.getElementById('goal-top');
  const compareToggleEl = document.getElementById('compare-toggle');
  const themeToggleEl = document.getElementById('theme-toggle');
  const runListEl = document.getElementById('run-list');
  const legendEl = document.getElementById('legend');
  const viewReplayEl = document.getElementById('view-replay');
  const viewCompareEl = document.getElementById('view-compare');
  const treeFlowNameEl = document.getElementById('tree-flow-name');
  const zoomOutEl = document.getElementById('zoom-out');
  const zoomInEl = document.getElementById('zoom-in');
  const zoomFitEl = document.getElementById('zoom-fit');
  const zoomLevelEl = document.getElementById('zoom-level');
  const canvasAlertEl = document.getElementById('canvas-alert');
  const canvasAlertBadgeEl = document.getElementById('canvas-alert-badge');
  const canvasEl = document.getElementById('canvas');
  const worldEl = document.getElementById('world');
  const edgesEl = document.getElementById('edges');
  const nodesEl = document.getElementById('nodes');
  const alwaysOnEl = document.getElementById('always-on');
  const phonePrevColEl = document.getElementById('phone-prev-col');
  const phonePrevCapEl = document.getElementById('phone-prev-cap');
  const phonePrevImgEl = document.getElementById('phone-prev-img');
  const phoneMainCapEl = document.getElementById('phone-main-cap');
  const phoneImgEl = document.getElementById('phone-img');
  const markerLayerEl = document.getElementById('marker-layer');
  const eventDotEl = document.getElementById('event-dot');
  const eventTitleEl = document.getElementById('event-title');
  const eventSubEl = document.getElementById('event-sub');
  const eventStatusEl = document.getElementById('event-status');
  const detailsEl = document.getElementById('details');
  const compareSubEl = document.getElementById('compare-sub');
  const compareNoteEl = document.getElementById('compare-note');
  const compareGridEl = document.getElementById('compare-grid');
  const compareDiffEl = document.getElementById('compare-diff');
  const transportEl = document.getElementById('transport');
  const prevBtnEl = document.getElementById('prev-btn');
  const playBtnEl = document.getElementById('play-btn');
  const playIcoEl = document.getElementById('play-ico');
  const playLabelEl = document.getElementById('play-label');
  const nextBtnEl = document.getElementById('next-btn');
  const speedSelectEl = document.getElementById('speed-select');
  const eventCounterEl = document.getElementById('event-counter');
  const scrubberEl = document.getElementById('scrubber');

  // ---------- State ----------

  const state = {
    runIndex: 0,
    eventIndex: 0,
    theme: 'dark',
    compare: false,
    playing: false,
    speed: 1,
    viewMode: 'readable',
    view: { scale: 1, tx: 0, ty: 0 }
  };

  let playTimer = null;
  let comparePair = [];
  let runItems = [];
  let tickButtons = [];
  let hoverChoiceNumber = null;
  let pinnedChoiceNumber = null;
  let panState = null;
  let fitRaf = 0;

  const model = buildModel();

  function currentRun() {
    return RUNS[state.runIndex];
  }

  function currentEvent() {
    return currentRun().events[state.eventIndex];
  }

  // ---------- Hash, theme, run switching ----------

  function parseHash() {
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    return {
      run: params.get('run'),
      event: params.get('event'),
      compare: params.get('compare'),
      theme: params.get('theme')
    };
  }

  function hashString() {
    if (state.compare && comparePair.length === 2) {
      let hash = '#compare=' + comparePair.map(function (run) { return encodeURIComponent(run.id); }).join(',');
      if (state.theme === 'light') hash += '&theme=light';
      return hash;
    }
    const params = new URLSearchParams();
    params.set('run', currentRun().id);
    params.set('event', String(state.eventIndex));
    if (state.theme === 'light') params.set('theme', 'light');
    return '#' + params.toString();
  }

  function syncHash() {
    const next = hashString();
    if (location.hash === next) return;
    try {
      history.replaceState(null, '', next);
    } catch {
      location.hash = next;
    }
  }

  function setTheme(theme, opts) {
    state.theme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    const light = state.theme === 'light';
    themeToggleEl.textContent = light ? 'Dark theme' : 'Light theme';
    const label = light ? 'Switch to dark theme' : 'Switch to light theme';
    themeToggleEl.setAttribute('aria-label', label);
    themeToggleEl.title = label;
    if (opts && opts.sync) syncHash();
  }

  function setCompare(on, opts) {
    const next = Boolean(on);
    if (state.compare === next) return;
    pausePlayback(false);
    state.compare = next;
    viewReplayEl.hidden = next;
    transportEl.hidden = next;
    viewCompareEl.hidden = !next;
    compareToggleEl.setAttribute('aria-pressed', String(next));
    compareToggleEl.textContent = next ? 'Back to replay' : 'Compare runs';
    renderRunList();
    if (next) {
      viewCompareEl.scrollTop = 0;
    } else {
      refreshAutoViewSoon();
    }
    if (!(opts && opts.skipSync)) syncHash();
  }

  function setEvent(index, opts) {
    const options = opts || {};
    const run = currentRun();
    const next = clamp(index, 0, run.events.length - 1);
    if (!options.fromPlayback) pausePlayback(false);
    state.eventIndex = next;
    resetInspectorChoice();
    renderAll({ sync: options.sync !== false });
  }

  function stepEvent(delta) {
    setEvent(state.eventIndex + delta);
  }

  function openRun(index, opts) {
    const options = opts || {};
    const run = RUNS[index];
    if (!run) return;
    pausePlayback(false);
    if (state.compare) setCompare(false, { skipSync: true });
    state.runIndex = index;
    const requested = options.event !== undefined ? options.event : 0;
    state.eventIndex = clamp(requested, 0, run.events.length - 1);
    resetInspectorChoice();
    buildScrubber();
    renderAll({ sync: options.sync !== false });
    if (options.revealRun) revealRunItem();
    refreshAutoViewSoon();
  }

  function changeRun(delta) {
    const next = (state.runIndex + delta + RUNS.length) % RUNS.length;
    openRun(next, { event: 0, revealRun: true });
  }

  function revealRunItem() {
    const item = runItems[state.runIndex];
    if (item && item.scrollIntoView) item.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function applyFromHash() {
    const parsed = parseHash();
    const theme = parsed.theme === 'light' ? 'light' : 'dark';

    if (parsed.compare) {
      const ids = parsed.compare.split(',').map(function (id) { return id.trim(); }).filter(Boolean);
      const pair = resolveComparePair(ids);
      if (pair) {
        pausePlayback(false);
        setTheme(theme, { sync: false });
        state.runIndex = RUNS.indexOf(pair[0]);
        state.eventIndex = 0;
        resetInspectorChoice();
        buildScrubber();
        buildCompareView(pair);
        setCompare(true, { skipSync: true });
        renderAll({ sync: false });
        syncHash();
        revealRunItem();
        refreshAutoViewSoon();
        return;
      }
    }

    let runIndex = state.runIndex;
    if (parsed.run) {
      const idx = RUNS.findIndex(function (run) { return run.id === parsed.run; });
      if (idx !== -1) runIndex = idx;
    }
    const run = RUNS[runIndex];
    let eventIndex = 0;
    if (parsed.event !== null && parsed.event !== '') {
      const n = Number(parsed.event);
      if (Number.isFinite(n)) eventIndex = Math.floor(n);
    }
    eventIndex = clamp(eventIndex, 0, run.events.length - 1);

    pausePlayback(false);
    if (state.compare) setCompare(false, { skipSync: true });
    setTheme(theme, { sync: false });
    state.runIndex = runIndex;
    state.eventIndex = eventIndex;
    resetInspectorChoice();
    buildScrubber();
    renderAll({ sync: false });
    syncHash();
    revealRunItem();
    refreshAutoViewSoon();
  }

  // ---------- Tree construction ----------

  function buildTree() {
    nodesEl.replaceChildren();
    nodesEl.style.width = '';
    nodesEl.style.height = '';
    edgesEl.replaceChildren();

    for (const node of model.nodes) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'node-card' + (node.inRecording ? '' : ' not-in-recording');
      card.dataset.node = node.id;
      card.style.width = CARD_W + 'px';

      const top = el('span', 'node-top');
      const iconWrap = el('span', 'node-icon icon-' + node.piece);
      iconWrap.appendChild(makeIcon(node.piece));
      const title = el('span', 'node-title', node.title);
      title.title = node.title;
      top.append(iconWrap, title);

      const about = el('span', 'node-about', node.about);
      about.title = node.about;

      const live = el('span', 'node-live');
      if (!node.inRecording) {
        live.textContent = 'Not in this recording';
        card.disabled = true;
        card.setAttribute('aria-disabled', 'true');
        card.title = 'Not in this recording';
      } else {
        card.title = node.title + ': ' + node.about;
        card.addEventListener('click', function () {
          jumpToNode(node.id);
        });
      }

      card.append(top, about, live);
      nodesEl.appendChild(card);
      node.cardEl = card;
      node.liveEl = live;
      node.titleEl = title;
      node.edgeEl = null;
      node.portInEl = null;
      node.portOutEl = null;
    }

    // Let each card's real text decide its height (about wraps to two lines).
    for (const node of model.nodes) {
      if (node.inRecording) {
        node.liveEl.textContent = node.id === 'pick' ? 'd1-2B not sure, asking Qwen3.5-4B' : 'Not yet';
      }
      node.measuredH = node.cardEl.offsetHeight || CARD_H;
      // Keep room for the longest text, so the tree stays still during playback.
      node.cardEl.style.minHeight = node.measuredH + 'px';
      if (node.inRecording) node.liveEl.textContent = '';
    }

    layoutModel();

    worldEl.style.width = model.width + 'px';
    worldEl.style.height = model.height + 'px';
    worldEl.style.setProperty('--tree-scale', '1');
    edgesEl.setAttribute('width', String(model.width));
    edgesEl.setAttribute('height', String(model.height));
    edgesEl.setAttribute('viewBox', '0 0 ' + model.width + ' ' + model.height);
    nodesEl.style.width = model.width + 'px';
    nodesEl.style.height = model.height + 'px';

    for (const node of model.nodes) {
      node.cardEl.style.left = node.x + 'px';
      node.cardEl.style.top = node.y + 'px';
      if (node.parent) {
        const path = svgEl('path', {
          d: edgePath(node.parent, node),
          class: 'edge' + (node.inRecording ? '' : ' not-rec')
        });
        edgesEl.appendChild(path);
        node.edgeEl = path;
      }
    }
    for (const node of model.nodes) {
      if (node.parent) {
        const portIn = svgEl('circle', {
          cx: node.x,
          cy: node.y + node.h / 2,
          r: 4,
          class: 'port port-in' + (node.inRecording ? '' : ' not-rec')
        });
        edgesEl.appendChild(portIn);
        node.portInEl = portIn;
      }
      if (node.children.length) {
        const portOut = svgEl('circle', {
          cx: node.x + node.w,
          cy: node.y + node.h / 2,
          r: 4,
          class: 'port port-out' + (node.inRecording ? '' : ' not-rec')
        });
        edgesEl.appendChild(portOut);
        node.portOutEl = portOut;
      }
    }
    updateEdges(new Set());
  }

  function buildAlwaysOn() {
    alwaysOnEl.replaceChildren();
    const head = el('div', 'always-on-head');
    const lock = el('span', 'always-lock');
    lock.appendChild(makeLockIcon());
    head.append(
      lock,
      el('span', 'always-title', 'Always on'),
      el('span', 'always-note', 'Fixed base, not editable')
    );
    const chips = el('div', 'always-chips');
    for (const name of FLOW.always_on || []) {
      chips.appendChild(el('span', 'always-chip', name));
    }
    alwaysOnEl.append(head, chips);
  }

  function buildLegend() {
    legendEl.replaceChildren();
    legendEl.appendChild(el('div', 'label', 'Event colours'));
    const grid = el('div', 'legend-grid');
    for (const node of model.nodes) {
      if (node.children.length || !node.inRecording) continue;
      const item = el('div', 'legend-item');
      item.append(el('span', 'swatch piece-' + node.piece), el('span', '', node.title));
      grid.appendChild(item);
    }
    legendEl.appendChild(grid);
  }

  function buildRunList() {
    runListEl.replaceChildren();
    runItems = [];
    RUNS.forEach(function (run, idx) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'run-item';
      btn.dataset.run = run.id;

      const top = el('span', 'run-top');
      top.append(
        el('span', 'run-goal', run.task.goal),
        el('span', 'run-state', capitalize(run.result.state))
      );

      const meta = el('span', 'run-meta');
      meta.append(
        el('span', '', run.result.steps + ' ' + plural(run.result.steps, 'step')),
        el('span', '', formatDuration(run.result.took_ms)),
        el('span', '', roundCount(run) + ' ' + plural(roundCount(run), 'round'))
      );

      const idLine = el('span', 'run-id', run.id);
      const settingLine = el(
        'span',
        'run-setting',
        run.settings && run.settings.wait_for_page ? 'Waits for page' : 'Does not wait for page'
      );

      btn.append(top, meta, idLine, settingLine);

      const oldRounds = oldPageRounds(run);
      if (oldRounds.length) {
        btn.appendChild(el('span', 'run-flag', 'Old page in ' + (oldRounds.length === 1 ? 'round ' : 'rounds ') + oldRounds.join(', ')));
      }

      btn.addEventListener('click', function () {
        openRun(idx);
      });
      runListEl.appendChild(btn);
      runItems.push(btn);
    });
  }

  function buildScrubber() {
    const run = currentRun();
    scrubberEl.replaceChildren();
    tickButtons = [];

    const order = [];
    const byRound = new Map();
    run.events.forEach(function (event, index) {
      if (!byRound.has(event.round)) {
        byRound.set(event.round, []);
        order.push(event.round);
      }
      byRound.get(event.round).push({ event: event, index: index });
    });

    for (const round of order) {
      const entries = byRound.get(round);
      const roundEvents = entries.map(function (entry) { return entry.event; });
      const oldPage = roundEvents.some(function (event) {
        return event.node === 'read' && event.data && event.data.changed === false;
      });
      const seg = el('div', 'round-seg' + (oldPage ? ' old-page' : ''));
      seg.style.flexGrow = String(entries.length);
      seg.style.flexBasis = '0';

      const head = el('div', 'round-head');
      const label = el('span', 'round-label');
      label.append(el('span', 'round-word', 'Round '), el('span', '', String(round)));
      head.appendChild(label);
      if (oldPage) head.appendChild(el('span', 'round-old', 'Old page'));

      const ticks = el('div', 'round-ticks');
      entries.forEach(function (entry) {
        const event = entry.event;
        const tick = document.createElement('button');
        tick.type = 'button';
        tick.className = 'tick piece-' + nodePiece(event.node);
        tick.dataset.index = String(entry.index);
        const isOldRead = event.node === 'read' && event.data && event.data.changed === false;
        const labelText = 'Round ' + round + ', ' + nodeTitle(event.node) + ', event ' +
          (entry.index + 1) + ' of ' + run.events.length + (isOldRead ? ', old page read' : '');
        tick.setAttribute('aria-label', labelText);
        tick.title = labelText;
        tick.addEventListener('click', function () {
          setEvent(entry.index);
        });
        ticks.appendChild(tick);
        tickButtons[entry.index] = tick;
      });

      seg.append(head, ticks);
      scrubberEl.appendChild(seg);
    }
  }

  // ---------- Canvas view ----------

  function applyView() {
    const v = state.view;
    worldEl.style.transform = 'translate(' + v.tx + 'px, ' + v.ty + 'px) scale(' + v.scale + ')';
    worldEl.style.setProperty('--tree-scale', String(v.scale));
    zoomLevelEl.textContent = Math.round(v.scale * 100) + '%';
  }

  function setView(scale, tx, ty) {
    state.view = { scale: scale, tx: tx, ty: ty };
    applyView();
  }

  function canvasMetrics() {
    const rectW = canvasEl.clientWidth;
    const rectH = canvasEl.clientHeight;
    const margin = 12;
    const alwaysH = alwaysOnEl.offsetHeight || 48;
    const availW = Math.max(40, rectW - margin * 2);
    const availH = Math.max(40, rectH - margin - (alwaysH + 20) - 4);
    return { rectW: rectW, rectH: rectH, margin: margin, availW: availW, availH: availH };
  }

  function fitScaleFor(metrics) {
    return clamp(Math.min(metrics.availW / model.width, metrics.availH / model.height), MIN_SCALE, 1);
  }

  function applyFit(metrics, scale) {
    const tx = metrics.margin + (metrics.availW - model.width * scale) / 2;
    const ty = metrics.margin + Math.max(0, (metrics.availH - model.height * scale) / 2);
    setView(scale, tx, ty);
  }

  // Readable view: full-size cards, centered on the active piece on both axes.
  function applyReadable(metrics) {
    const scale = 1;
    const activeNode = model.byId.get(currentEvent().node) || model.root;
    const tx = metrics.rectW / 2 - activeNode.cx * scale;
    const ty = metrics.margin + metrics.availH / 2 - activeNode.cy * scale;
    setView(scale, tx, ty);
  }

  function applyAutoView() {
    if (state.compare) return;
    const metrics = canvasMetrics();
    if (!metrics.rectW || !metrics.rectH) return;
    const fitScale = fitScaleFor(metrics);
    if (fitScale < FIT_READABLE_THRESHOLD) applyReadable(metrics);
    else applyFit(metrics, fitScale);
  }

  function fitTree() {
    if (state.compare) return;
    const metrics = canvasMetrics();
    if (!metrics.rectW || !metrics.rectH) return;
    state.viewMode = 'fit';
    applyFit(metrics, fitScaleFor(metrics));
  }

  function readableView() {
    if (state.compare) return;
    const metrics = canvasMetrics();
    if (!metrics.rectW || !metrics.rectH) return;
    state.viewMode = 'readable';
    applyReadable(metrics);
  }

  function refreshAutoView() {
    if (state.compare || state.viewMode === 'free') return;
    if (state.viewMode === 'fit') fitTree();
    else if (state.viewMode === 'readable') readableView();
    else applyAutoView();
  }

  function refreshAutoViewSoon() {
    if (state.viewMode === 'free') return;
    requestAnimationFrame(refreshAutoView);
  }

  function zoomAt(clientX, clientY, factor) {
    const rect = canvasEl.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const cur = state.view;
    const nextScale = clamp(cur.scale * factor, MIN_SCALE, MAX_SCALE);
    if (nextScale === cur.scale) return;
    const wx = (px - cur.tx) / cur.scale;
    const wy = (py - cur.ty) / cur.scale;
    state.viewMode = 'free';
    setView(nextScale, px - wx * nextScale, py - wy * nextScale);
  }

  function zoomBy(factor) {
    const rect = canvasEl.getBoundingClientRect();
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
  }

  function scheduleFitIfNeeded() {
    if (state.viewMode === 'free' || fitRaf) return;
    fitRaf = requestAnimationFrame(function () {
      fitRaf = 0;
      refreshAutoView();
    });
  }

  // ---------- Tree state rendering ----------

  function formatLiveValue(event) {
    const d = event.data || {};
    switch (event.node) {
      case 'read': {
        const time = formatDuration(event.took_ms);
        return d.changed === false ? 'Old page · ' + time : time;
      }
      case 'done':
        return event.status === 'yes' ? 'Goal met' : 'Not met yet';
      case 'list': {
        const n = (d.choices || []).length;
        const m = (d.left_out || []).length;
        return n + ' ' + plural(n, 'choice') + ', ' + m + ' left out';
      }
      case 'pick_fast': {
        const top = Array.isArray(d.top) ? d.top : [];
        const hit = top.find(function (item) { return item.number === d.number; }) || top[0];
        const sure = hit ? formatPct(hit.probability) + '%' : '';
        if (event.status === 'picked') return sure + ' sure, picked #' + d.number;
        const needs = d.needs !== undefined && d.needs !== null ? ', needs ' + formatPct(d.needs) + '%' : '';
        return sure + ' sure' + needs;
      }
      case 'pick_careful':
        return 'picked #' + d.number;
      case 'act':
        return (d.kind || 'act') + ' · ' + formatDuration(event.took_ms);
      default:
        return '';
    }
  }

  function renderTreeState() {
    const run = currentRun();
    const index = state.eventIndex;
    const event = run.events[index];
    const round = event.round;
    const totalRounds = roundCount(run);

    const byNode = new Map();
    run.events.forEach(function (ev, i) {
      if (ev.round === round) byNode.set(ev.node, { event: ev, index: i });
    });

    const path = new Set();
    let cursor = model.byId.get(event.node);
    while (cursor) {
      path.add(cursor.id);
      cursor = cursor.parent;
    }

    const readEntry = byNode.get('read');
    const roundIsOldPage = Boolean(readEntry && readEntry.event.data && readEntry.event.data.changed === false);
    const doneEntry = byNode.get('done');
    const roundEndedEarly = Boolean(doneEntry && doneEntry.event.status === 'yes' && index >= doneEntry.index);
    const fastEntry = byNode.get('pick_fast');
    const carefulEntry = byNode.get('pick_careful');

    canvasAlertEl.hidden = !roundIsOldPage;
    if (roundIsOldPage) {
      canvasAlertBadgeEl.textContent = 'Old page · Round ' + round;
    }

    function pickGroupValue() {
      if (!fastEntry) {
        return { value: roundEndedEarly ? 'Not needed' : 'Not yet', cls: 'upcoming' };
      }
      if (index < fastEntry.index) return { value: 'Not yet', cls: 'upcoming' };
      if (index === fastEntry.index) return { value: 'Asking d1-2B', cls: '' };
      if (fastEntry.event.status === 'picked') return { value: 'd1-2B picked', cls: 'finished' };
      if (carefulEntry && index >= carefulEntry.index) {
        return { value: 'd1-2B not sure, asking Qwen3.5-4B', cls: path.has('pick') ? '' : 'finished' };
      }
      return { value: 'Asking Qwen3.5-4B', cls: path.has('pick') ? '' : 'upcoming' };
    }

    function missingLeafValue(node) {
      if (roundEndedEarly) return 'Not needed';
      if (node.id === 'pick_careful' && fastEntry && fastEntry.event.status === 'picked') {
        return index > fastEntry.index ? 'Not needed' : 'Not yet';
      }
      return 'Not yet';
    }

    for (const node of model.nodes) {
      const card = node.cardEl;
      const live = node.liveEl;
      if (!card || !live) continue;
      card.classList.remove('on-path', 'active', 'finished', 'upcoming', 'old-page');
      live.classList.remove('is-old');

      if (!node.inRecording) {
        live.textContent = 'Not in this recording';
        continue;
      }

      let value = '';
      if (node.children.length) {
        if (node.id === 'pick') {
          const stateInfo = pickGroupValue();
          value = stateInfo.value;
          if (stateInfo.cls) card.classList.add(stateInfo.cls);
          if (path.has(node.id)) card.classList.add('on-path');
        } else {
          value = node.id === 'goal' || node.id === 'small-models'
            ? 'Round ' + round + ' of ' + totalRounds
            : '';
          if (path.has(node.id)) card.classList.add('on-path');
        }
      } else {
        const entry = byNode.get(node.id);
        if (entry) {
          if (entry.index > index) {
            value = 'Not yet';
            card.classList.add('upcoming');
          } else {
            value = formatLiveValue(entry.event);
            const isOld = entry.event.node === 'read' && entry.event.data && entry.event.data.changed === false;
            if (isOld) {
              live.classList.add('is-old');
              card.classList.add('old-page');
            }
            if (entry.index === index) card.classList.add('active');
            else card.classList.add('finished');
          }
        } else {
          value = missingLeafValue(node);
          card.classList.add('upcoming');
        }
      }

      setNodeLive(live, node, value);
      card.title = node.title + ': ' + node.about + (value ? ' · ' + value : '');
    }

    relayoutTree();
    updateEdges(path);
  }

  function setNodeLive(live, node, value) {
    const modelName = node.id === 'pick' && value.indexOf('Qwen3.5-4B') !== -1 ? 'Qwen3.5-4B' : '';
    if (!modelName) {
      live.textContent = value;
      return;
    }
    const at = value.indexOf(modelName);
    const suffix = document.createElement('span');
    suffix.className = 'nowrap';
    suffix.textContent = value.slice(at);
    live.replaceChildren(document.createTextNode(value.slice(0, at)), suffix);
  }

  // ---------- Inspector ----------

  function resetInspectorChoice() {
    hoverChoiceNumber = null;
    pinnedChoiceNumber = null;
  }

  function addMarker(x, y, label, variant, run) {
    const width = (run.device && run.device.width) || 1080;
    const height = (run.device && run.device.height) || 2400;
    const marker = el('div', 'tap-marker ' + variant);
    marker.style.left = ((x / width) * 100) + '%';
    marker.style.top = ((y / height) * 100) + '%';
    marker.append(el('span', 'tap-ring'), el('span', 'tap-tag', label));
    markerLayerEl.appendChild(marker);
  }

  function updateChoiceMarker() {
    const run = currentRun();
    const event = currentEvent();
    if (!event || event.node !== 'list') return;
    const choices = (event.data && event.data.choices) || [];
    const activeNumber = hoverChoiceNumber !== null ? hoverChoiceNumber : pinnedChoiceNumber;
    markerLayerEl.replaceChildren();
    const rows = detailsEl.querySelectorAll('.choice-row');
    for (const row of rows) {
      const n = Number(row.dataset.choice);
      row.classList.toggle('is-marked', n === activeNumber);
      if (row.tagName === 'BUTTON') {
        row.setAttribute('aria-pressed', String(n === pinnedChoiceNumber));
      }
    }
    if (activeNumber === null) return;
    const choice = choices.find(function (c) { return c.number === activeNumber; });
    if (choice && Number.isFinite(choice.x) && Number.isFinite(choice.y)) {
      addMarker(choice.x, choice.y, String(choice.number), 'choice', run);
    }
  }

  function statusInfo(event) {
    if (event.node === 'read') {
      if (event.data && event.data.changed === false) return { text: 'Old page', cls: 'warn' };
      return { text: 'OK', cls: '' };
    }
    if (event.node === 'done') {
      return event.status === 'yes' ? { text: 'Goal met', cls: 'good' } : { text: 'Not met', cls: '' };
    }
    if (event.node === 'pick_fast') {
      return event.status === 'picked' ? { text: 'Sure enough', cls: 'good' } : { text: 'Not sure', cls: '' };
    }
    if (event.node === 'pick_careful') return { text: 'Picked', cls: 'good' };
    return { text: 'OK', cls: '' };
  }

  function addFacts(container, items) {
    const grid = el('div', 'facts');
    for (const item of items) {
      const fact = el('div', 'fact' + (item.cls ? ' ' + item.cls : ''));
      fact.append(el('span', 'k', item.k), el('span', 'v', item.v));
      grid.appendChild(fact);
    }
    container.appendChild(grid);
  }

  function addHeading(container, text) {
    container.appendChild(el('h3', 'detail-h', text));
  }

  function addTextList(container, texts) {
    if (!texts || !texts.length) {
      container.appendChild(el('p', 'detail-note', 'No text came back for this read.'));
      return;
    }
    const ul = el('ul', 'text-list');
    for (const text of texts) ul.appendChild(el('li', '', text));
    container.appendChild(ul);
  }

  function addLeftOut(container, leftOut) {
    addHeading(container, 'Left out (' + leftOut.length + ')');
    if (!leftOut.length) {
      container.appendChild(el('p', 'detail-note', 'Nothing was left out.'));
      return;
    }
    const box = el('div', 'left-out');
    for (const item of leftOut) {
      const row = el('div', 'left-out-row');
      row.append(
        rawTextSpan('left-out-text', item.text),
        el('span', 'left-out-why', LEFT_OUT_REASONS[item.why] || String(item.why || '').replace(/_/g, ' '))
      );
      box.appendChild(row);
    }
    container.appendChild(box);
  }

  function renderReadDetails(container, event, _run) {
    const d = event.data || {};
    addFacts(container, [
      { k: 'Reads', v: String(d.reads) + ' ' + plural(d.reads, 'read') },
      { k: 'Page', v: d.changed ? 'Got the new page' : 'Got the old page', cls: d.changed ? '' : 'warn' },
      { k: 'Took', v: formatDuration(event.took_ms) },
      { k: 'Starts', v: formatDuration(event.at_ms) }
    ]);
    addHeading(container, 'Text on screen');
    addTextList(container, d.texts);
  }

  function renderDoneDetails(container, event, run) {
    const d = event.data || {};
    const doneWhen = d.done_when || (run.task && run.task.done_when) || { text: '', checked: true };
    const met = event.status === 'yes';
    const verdict = el('div', 'verdict ' + (met ? 'yes' : 'no'));
    verdict.append(
      el('span', '', met ? 'Goal met' : 'Not met yet'),
      el('small', '', capitalize(event.status))
    );
    container.appendChild(verdict);
    container.appendChild(el(
      'p',
      'detail-lead',
      'Code checked the screen for “' + doneWhen.text + '” being ' + (doneWhen.checked ? 'on' : 'off') + '.'
    ));
    container.appendChild(el('p', 'detail-note', 'No model decides this. The goal check is code.'));
    addFacts(container, [
      { k: 'Took', v: formatDuration(event.took_ms) },
      { k: 'Starts', v: formatDuration(event.at_ms) }
    ]);
  }

  function roundChoices(run, round) {
    const listEvent = run.events.find(function (ev) { return ev.node === 'list' && ev.round === round; });
    return (listEvent && listEvent.data && listEvent.data.choices) || [];
  }

  function renderListDetails(container, event) {
    const d = event.data || {};
    const choices = Array.isArray(d.choices) ? d.choices : [];
    const leftOut = Array.isArray(d.left_out) ? d.left_out : [];
    container.appendChild(el('p', 'detail-lead', choices.length + ' ' + plural(choices.length, 'choice') + ', ' + leftOut.length + ' left out.'));
    const anyPoint = choices.some(function (c) { return Number.isFinite(c.x) && Number.isFinite(c.y); });
    if (anyPoint) {
      container.appendChild(el('p', 'detail-note', 'Hover or tap a choice to mark its point on the screen.'));
    }

    const list = el('div', 'choice-list');
    const run = currentRun();
    for (const choice of choices) {
      const hasPoint = Number.isFinite(choice.x) && Number.isFinite(choice.y);
      let row;
      if (hasPoint) {
        row = document.createElement('button');
        row.type = 'button';
        row.className = 'choice-row';
        row.setAttribute('aria-label', 'Choice ' + choice.number + ': ' + cleanText(choice.text) + '. Mark point on screen.');
        row.setAttribute('aria-pressed', 'false');
        row.title = choice.text;
        row.addEventListener('mouseenter', function () {
          hoverChoiceNumber = choice.number;
          updateChoiceMarker();
        });
        row.addEventListener('mouseleave', function () {
          hoverChoiceNumber = null;
          updateChoiceMarker();
        });
        row.addEventListener('focus', function () {
          hoverChoiceNumber = choice.number;
          updateChoiceMarker();
        });
        row.addEventListener('blur', function () {
          hoverChoiceNumber = null;
          updateChoiceMarker();
        });
        row.addEventListener('click', function () {
          pinnedChoiceNumber = pinnedChoiceNumber === choice.number ? null : choice.number;
          updateChoiceMarker();
        });
      } else {
        row = el('div', 'choice-row');
        row.title = choice.text;
      }
      row.dataset.choice = String(choice.number);
      row.append(el('span', 'choice-num', String(choice.number)), rawTextSpan('choice-text', choice.text));
      if (hasPoint) {
        const mark = el('span', 'choice-mark');
        mark.setAttribute('aria-hidden', 'true');
        row.appendChild(mark);
      }
      list.appendChild(row);
    }
    container.appendChild(list);
    addFacts(container, [
      { k: 'Took', v: formatDuration(event.took_ms) },
      { k: 'Starts', v: formatDuration(event.at_ms) }
    ]);
    addLeftOut(container, leftOut);

    // Re-apply choice pin markers for the round's phone picture.
    const runForMarker = run;
    if (pinnedChoiceNumber !== null) {
      const choice = choices.find(function (c) { return c.number === pinnedChoiceNumber; });
      if (choice && Number.isFinite(choice.x) && Number.isFinite(choice.y)) {
        addMarker(choice.x, choice.y, String(choice.number), 'choice', runForMarker);
      }
    }
  }

  function renderPickFastDetails(container, event, run) {
    const d = event.data || {};
    const top = Array.isArray(d.top) ? d.top : [];
    const needs = typeof d.needs === 'number' ? d.needs : 0.5;
    const needsPct = formatPct(needs);
    const choices = roundChoices(run, event.round);
    const choiceByNumber = new Map(choices.map(function (c) { return [c.number, c]; }));
    const topEntry = top.find(function (t) { return t.number === d.number; }) || top[0];
    const topPct = topEntry ? formatPct(topEntry.probability) : '0';
    const picked = event.status === 'picked';

    const summary = el('div', 'pick-summary' + (picked ? '' : ' unsure'));
    summary.textContent = picked
      ? 'd1-2B was sure enough: its top choice was ' + topPct + '%, at or above the ' + needsPct + '% it needs.'
      : 'd1-2B was not sure: its top choice was ' + topPct + '%, below the ' + needsPct + '% it needs.';
    container.appendChild(summary);

    addFacts(container, [
      { k: 'Model', v: d.model || nodeTitle('pick_fast') },
      { k: 'Needs', v: needsPct + '% or more' },
      { k: 'Took', v: formatDuration(event.took_ms) },
      { k: 'Answer', v: '#' + d.number }
    ]);

    const key = el('div', 'prob-key');
    key.append(
      el('span', 'prob-key-item', 'Probability by choice'),
      (function () {
        const item = el('span', 'prob-key-item');
        const sample = el('span', 'need-sample');
        item.append(sample, el('span', '', 'Needs ' + needsPct + '%'));
        return item;
      })()
    );
    container.appendChild(key);

    const rows = el('div', 'prob-rows');
    for (const entry of top) {
      const choice = choiceByNumber.get(entry.number);
      const row = el('div', 'prob-row' + (entry.number === d.number ? ' is-pick' : ''));
      if (choice) row.title = choice.text;
      const choiceCell = el('div', 'prob-choice');
      choiceCell.append(
        el('span', 'choice-num', String(entry.number)),
        choice ? rawTextSpan('choice-text', choice.text) : el('span', 'choice-text', 'Choice ' + entry.number)
      );
      const barCell = el('div', 'bar-cell');
      const track = el('div', 'bar-track');
      const fill = el('div', 'bar-fill');
      fill.style.width = clamp(Number(entry.probability) * 100, 0, 100) + '%';
      track.appendChild(fill);
      const need = el('div', 'bar-need');
      need.style.left = clamp(needs * 100, 0, 100) + '%';
      barCell.append(track, need);
      const pct = el('div', 'prob-pct', formatPct(entry.probability) + '%');
      row.append(choiceCell, barCell, pct);
      rows.appendChild(row);
    }
    container.appendChild(rows);

    const chosen = choiceByNumber.get(d.number);
    if (picked && chosen && Number.isFinite(chosen.x) && Number.isFinite(chosen.y)) {
      addMarker(chosen.x, chosen.y, '#' + d.number, 'pick', run);
    }
  }

  function renderPickCarefulDetails(container, event, run) {
    const d = event.data || {};
    const choices = roundChoices(run, event.round);
    const choice = choices.find(function (c) { return c.number === d.number; });
    const fastEvent = run.events.find(function (ev) { return ev.node === 'pick_fast' && ev.round === event.round; });
    if (fastEvent && fastEvent.status === 'unsure') {
      container.appendChild(el('p', 'detail-lead', 'Asked because d1-2B was not sure.'));
    }

    const box = el('div', 'picked-choice');
    if (choice) box.title = choice.text;
    box.append(
      el('span', 'choice-num', String(d.number)),
      choice ? rawTextSpan('choice-text', choice.text) : el('span', 'choice-text', 'Choice ' + d.number)
    );
    container.appendChild(box);

    addFacts(container, [
      { k: 'Model', v: d.model || nodeTitle('pick_careful') },
      { k: 'Chose', v: '#' + d.number },
      { k: 'Took', v: formatDuration(event.took_ms) },
      { k: 'Starts', v: formatDuration(event.at_ms) }
    ]);

    if (choice && Number.isFinite(choice.x) && Number.isFinite(choice.y)) {
      addMarker(choice.x, choice.y, '#' + d.number, 'pick', run);
    }
  }

  function renderActDetails(container, event, run) {
    const d = event.data || {};
    const action = el('div', 'action-text', cleanText(d.text));
    action.title = String(d.text == null ? '' : d.text);
    container.appendChild(action);
    const hasPoint = Number.isFinite(d.x) && Number.isFinite(d.y);
    const facts = [
      { k: 'Kind', v: d.kind || 'act' },
      { k: 'Took', v: formatDuration(event.took_ms) },
      { k: 'Starts', v: formatDuration(event.at_ms) }
    ];
    if (hasPoint) {
      facts.push({ k: 'Point', v: d.x + ', ' + d.y });
    }
    addFacts(container, facts);
    if (hasPoint) {
      const width = (run.device && run.device.width) || 1080;
      const height = (run.device && run.device.height) || 2400;
      container.appendChild(el(
        'p',
        'detail-note',
        'The point is marked on the phone in device pixels, on a ' + width + '×' + height + ' screen.'
      ));
      addMarker(d.x, d.y, d.kind || 'tap', 'act', run);
    } else {
      container.appendChild(el('p', 'detail-note', 'This action has no point on the screen.'));
    }
  }

  function renderInspector() {
    const run = currentRun();
    const index = state.eventIndex;
    const event = run.events[index];
    const roundEvents = run.events.filter(function (ev) { return ev.round === event.round; });
    const readEvent = roundEvents.find(function (ev) { return ev.node === 'read'; });
    const roundIsOldPage = Boolean(readEvent && readEvent.data && readEvent.data.changed === false);

    // Main phone picture: always the picture of the selected event's round.
    if (readEvent && readEvent.data && readEvent.data.picture) {
      const src = '../runs/' + encodeURIComponent(run.id) + '/' + encodeURIComponent(readEvent.data.picture);
      if (phoneImgEl.getAttribute('src') !== src) phoneImgEl.setAttribute('src', src);
      phoneImgEl.alt = 'Phone screen in round ' + event.round;
    }
    phoneMainCapEl.textContent = 'Round ' + event.round + ' screen' + (roundIsOldPage ? ' · old page' : '');
    phoneMainCapEl.classList.toggle('is-old', roundIsOldPage);

    // Event right after an act: show the previous round's picture small next to it.
    let showPrev = false;
    if (index > 0) {
      const prevEvent = run.events[index - 1];
      if (prevEvent && prevEvent.node === 'act') {
        const prevRead = run.events.find(function (ev) {
          return ev.node === 'read' && ev.round === prevEvent.round;
        });
        if (prevRead && prevRead.data && prevRead.data.picture) {
          const prevSrc = '../runs/' + encodeURIComponent(run.id) + '/' + encodeURIComponent(prevRead.data.picture);
          if (phonePrevImgEl.getAttribute('src') !== prevSrc) phonePrevImgEl.setAttribute('src', prevSrc);
          phonePrevImgEl.alt = 'Phone screen in round ' + prevEvent.round + ' before the action';
          phonePrevCapEl.textContent = 'Round ' + prevEvent.round + ' before';
          showPrev = true;
        }
      }
    }
    phonePrevColEl.hidden = !showPrev;

    // Event header.
    eventDotEl.className = 'event-dot piece-' + nodePiece(event.node);
    eventTitleEl.textContent = nodeTitle(event.node);
    eventSubEl.textContent = 'Round ' + event.round + ' · event ' + (index + 1) + ' of ' +
      run.events.length + ' · starts at ' + formatDuration(event.at_ms);
    const status = statusInfo(event);
    eventStatusEl.textContent = status.text;
    eventStatusEl.className = 'status-chip' + (status.cls ? ' ' + status.cls : '');

    // Details.
    resetInspectorChoice();
    markerLayerEl.replaceChildren();
    detailsEl.replaceChildren();

    if (roundIsOldPage) {
      const warning = el('div', 'old-warning');
      warning.setAttribute('role', 'note');
      warning.append(
        el('span', 'old-warning-title', 'Old page · round ' + event.round),
        el('span', '', OLD_PAGE_SENTENCE)
      );
      detailsEl.appendChild(warning);
    }

    switch (event.node) {
      case 'read':
        renderReadDetails(detailsEl, event, run);
        break;
      case 'done':
        renderDoneDetails(detailsEl, event, run);
        break;
      case 'list':
        renderListDetails(detailsEl, event);
        break;
      case 'pick_fast':
        renderPickFastDetails(detailsEl, event, run);
        break;
      case 'pick_careful':
        renderPickCarefulDetails(detailsEl, event, run);
        break;
      case 'act':
        renderActDetails(detailsEl, event, run);
        break;
      default:
        addFacts(detailsEl, [
          { k: 'Took', v: formatDuration(event.took_ms) },
          { k: 'Starts', v: formatDuration(event.at_ms) }
        ]);
        break;
    }
  }

  // ---------- Rendering: run list, header, transport ----------

  function renderRunList() {
    runItems.forEach(function (item, i) {
      const run = RUNS[i];
      const selected = !state.compare && i === state.runIndex;
      const compared = state.compare && comparePair.some(function (r) { return r.id === run.id; });
      item.classList.toggle('selected', selected);
      item.classList.toggle('compared', compared);
      if (selected) item.setAttribute('aria-current', 'true');
      else item.removeAttribute('aria-current');
    });
  }

  function renderHeader() {
    const run = currentRun();
    flowTitleEl.textContent = FLOW.title;
    treeFlowNameEl.textContent = FLOW.title;
    runChipEl.textContent = run.id;
    goalTopEl.textContent = run.task.goal;
  }

  function renderTransport() {
    const run = currentRun();
    const index = state.eventIndex;
    const event = run.events[index];
    eventCounterEl.textContent = 'Event ' + (index + 1) + ' of ' + run.events.length + ' · Round ' + event.round;

    playLabelEl.textContent = state.playing ? 'Pause' : 'Play';
    const playLabel = state.playing ? 'Pause' : 'Play';
    playBtnEl.setAttribute('aria-label', playLabel);
    playBtnEl.title = playLabel + ' (space)';
    playIcoEl.replaceChildren(state.playing ? makePauseIcon() : makePlayIcon());

    prevBtnEl.disabled = index <= 0;
    nextBtnEl.disabled = index >= run.events.length - 1;

    tickButtons.forEach(function (tick, i) {
      if (!tick) return;
      const selected = i === index;
      tick.classList.toggle('selected', selected);
      if (selected) tick.setAttribute('aria-current', 'step');
      else tick.removeAttribute('aria-current');
    });

    if (speedSelectEl.value !== String(state.speed)) speedSelectEl.value = String(state.speed);
  }

  function renderAll(opts) {
    renderHeader();
    renderRunList();
    renderTreeState();
    renderInspector();
    renderTransport();
    if (state.viewMode === 'auto') applyAutoView();
    else if (state.viewMode === 'readable') readableView();
    if (opts && opts.sync) syncHash();
  }

  // ---------- Playback ----------

  function pausePlayback(render) {
    const wasPlaying = state.playing;
    state.playing = false;
    if (playTimer) {
      clearTimeout(playTimer);
      playTimer = null;
    }
    if (wasPlaying && render !== false) renderTransport();
  }

  function scheduleNext() {
    if (playTimer) {
      clearTimeout(playTimer);
      playTimer = null;
    }
    if (!state.playing) return;
    const run = currentRun();
    const cur = run.events[state.eventIndex];
    const next = run.events[state.eventIndex + 1];
    if (!cur || !next) {
      pausePlayback();
      return;
    }
    const gap = Math.max(0, next.at_ms - cur.at_ms);
    const base = Math.min(1400, Math.max(220, gap));
    const delay = base / state.speed;
    playTimer = setTimeout(function () {
      playTimer = null;
      if (!state.playing) return;
      const activeRun = currentRun();
      if (state.eventIndex >= activeRun.events.length - 1) {
        pausePlayback();
        return;
      }
      state.eventIndex += 1;
      resetInspectorChoice();
      renderAll({ sync: true });
      if (state.eventIndex >= activeRun.events.length - 1) {
        pausePlayback();
        return;
      }
      scheduleNext();
    }, delay);
  }

  function togglePlay() {
    if (state.compare) return;
    if (state.playing) {
      pausePlayback();
      return;
    }
    const run = currentRun();
    if (state.eventIndex >= run.events.length - 1) {
      state.eventIndex = 0;
      resetInspectorChoice();
      renderAll({ sync: true });
    }
    state.playing = true;
    renderTransport();
    scheduleNext();
  }

  // ---------- Jumping from tree cards ----------

  function collectLeaves(node, out) {
    if (!node.children.length) {
      out.push(node.id);
      return;
    }
    for (const child of node.children) collectLeaves(child, out);
  }

  function findEventForNode(nodeId, run, fromIndex) {
    const node = model.byId.get(nodeId);
    if (!node) return null;
    const leaves = [];
    collectLeaves(node, leaves);
    const currentRound = run.events[fromIndex].round;
    const rounds = [];
    for (const event of run.events) {
      if (rounds.indexOf(event.round) === -1) rounds.push(event.round);
    }
    rounds.sort(function (a, b) {
      return Math.abs(a - currentRound) - Math.abs(b - currentRound) || a - b;
    });
    for (const round of rounds) {
      for (const leafId of leaves) {
        const idx = run.events.findIndex(function (ev) {
          return ev.round === round && ev.node === leafId;
        });
        if (idx !== -1) return idx;
      }
    }
    return null;
  }

  function jumpToNode(nodeId) {
    const run = currentRun();
    const idx = findEventForNode(nodeId, run, state.eventIndex);
    if (idx === null) return;
    pausePlayback(false);
    setEvent(idx);
  }

  // ---------- Compare view ----------

  function groupEventsByRound(run) {
    const map = {};
    for (const event of run.events) {
      if (!map[event.round]) map[event.round] = [];
      map[event.round].push(event);
    }
    return map;
  }

  function computeMetrics(run) {
    let readMs = 0;
    let modelMs = 0;
    let actMs = 0;
    const wasted = [];
    const seenActs = new Set();

    for (const event of run.events) {
      if (event.node === 'read') readMs += event.took_ms;
      else if (event.node === 'pick_fast' || event.node === 'pick_careful') modelMs += event.took_ms;
      else if (event.node === 'act') actMs += event.took_ms;
    }

    for (const event of run.events) {
      if (event.node !== 'act') continue;
      const roundRead = run.events.find(function (ev) {
        return ev.node === 'read' && ev.round === event.round;
      });
      const reasons = [];
      if (roundRead && roundRead.data && roundRead.data.changed === false) {
        reasons.push('chosen on the old page');
      }
      if (seenActs.has(event.data.text)) reasons.push('repeated an earlier action');
      if (reasons.length) {
        wasted.push({
          round: event.round,
          text: event.data.text,
          reason: reasons.join('; ')
        });
      }
      seenActs.add(event.data.text);
    }

    const total = run.result.took_ms;
    const otherMs = Math.max(0, total - readMs - modelMs - actMs);
    return {
      readMs: readMs,
      modelMs: modelMs,
      actMs: actMs,
      otherMs: otherMs,
      total: total,
      wasted: wasted,
      rounds: roundCount(run)
    };
  }

  function findComparePair() {
    const groups = new Map();
    for (const run of RUNS) {
      const key = (run.task && run.task.goal) || '';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(run);
    }
    for (const group of groups.values()) {
      if (group.length >= 2) {
        const pair = group.slice(0, 2);
        pair.sort(function (a, b) {
          return Number(Boolean(b.settings && b.settings.wait_for_page)) -
            Number(Boolean(a.settings && a.settings.wait_for_page));
        });
        return pair;
      }
    }
    return [];
  }

  function resolveComparePair(ids) {
    if (!Array.isArray(ids) || ids.length !== 2) return null;
    const a = RUNS.find(function (run) { return run.id === ids[0].trim(); });
    const b = RUNS.find(function (run) { return run.id === ids[1].trim(); });
    if (!a || !b || a === b) return null;
    const goalA = (a.task && a.task.goal) || '';
    const goalB = (b.task && b.task.goal) || '';
    if (goalA !== goalB) return null;
    return [a, b];
  }

  function describeEventDifference(a, b, x, y) {
    if (x.node !== y.node) return null;
    if (x.node === 'read' && x.data.changed !== y.data.changed) {
      return {
        text: a.id + (x.data.changed ? ' got the new page' : ' got the old page') + ', while ' +
          b.id + (y.data.changed ? ' got the new page' : ' got the old page') + '.'
      };
    }
    if (x.node === 'done' && x.status !== y.status) {
      if (x.status === 'yes') return { text: 'the goal was met in ' + a.id + ', but not yet in ' + b.id + '.' };
      if (y.status === 'yes') return { text: 'the goal was met in ' + b.id + ', but not yet in ' + a.id + '.' };
      return { text: 'the goal check gave different answers in ' + a.id + ' and ' + b.id + '.' };
    }
    if (x.node === 'list') {
      const ax = (x.data.choices || []).length;
      const ay = (y.data.choices || []).length;
      const al = (x.data.left_out || []).length;
      const bl = (y.data.left_out || []).length;
      if (ax !== ay || al !== bl) {
        return {
          text: a.id + ' listed ' + ax + ' choices with ' + al + ' left out; ' + b.id + ' listed ' +
            ay + ' choices with ' + bl + ' left out.'
        };
      }
    }
    if (x.node === 'pick_fast' && (x.status !== y.status || x.data.number !== y.data.number)) {
      const sureX = x.status === 'picked' ? 'sure' : 'not sure';
      const sureY = y.status === 'picked' ? 'sure' : 'not sure';
      return {
        text: a.id + ': d1-2B was ' + sureX + ' and answered #' + x.data.number + '; ' +
          b.id + ': d1-2B was ' + sureY + ' and answered #' + y.data.number + '.'
      };
    }
    if (x.node === 'pick_careful' && x.data.number !== y.data.number) {
      return { text: a.id + ' chose #' + x.data.number + '; ' + b.id + ' chose #' + y.data.number + '.' };
    }
    if (x.node === 'act' && (x.data.text !== y.data.text || x.data.kind !== y.data.kind)) {
      return {
        text: a.id + ' did “' + cleanText(x.data.text) + '”, while ' + b.id + ' did “' + cleanText(y.data.text) + '”.',
        title: x.data.text + '\n' + y.data.text
      };
    }
    return null;
  }

  function firstDifference(a, b) {
    const roundsA = groupEventsByRound(a);
    const roundsB = groupEventsByRound(b);
    const keys = Object.keys(roundsA).concat(Object.keys(roundsB)).map(Number);
    const maxRound = keys.length ? Math.max.apply(null, keys) : 0;

    for (let round = 1; round <= maxRound; round += 1) {
      const ea = roundsA[round] || [];
      const eb = roundsB[round] || [];
      if (!ea.length || !eb.length) {
        const only = ea.length ? a.id : b.id;
        return { round: round, text: 'Round ' + round + ': only ' + only + ' ran this round.' };
      }
      const seqA = ea.map(function (e) { return e.node; }).join(',');
      const seqB = eb.map(function (e) { return e.node; }).join(',');
      if (seqA !== seqB) {
        return {
          round: round,
          text: 'Round ' + round + ': the runs took different pieces. ' + a.id + ' ran ' +
            ea.map(function (e) { return nodeTitle(e.node); }).join(', ') + '; ' + b.id + ' ran ' +
            eb.map(function (e) { return nodeTitle(e.node); }).join(', ') + '.'
        };
      }
      for (let i = 0; i < ea.length; i += 1) {
        const detail = describeEventDifference(a, b, ea[i], eb[i]);
        if (detail) {
          const result = {
            round: round,
            text: 'Round ' + round + ', ' + nodeTitle(ea[i].node) + ': ' + detail.text
          };
          if (detail.title) result.title = detail.title;
          const actA = ea.find(function (e) { return e.node === 'act'; });
          const actB = eb.find(function (e) { return e.node === 'act'; });
          if (ea[i].node !== 'act' && actA && actB && actA.data.text !== actB.data.text) {
            result.extra = 'Later in round ' + round + ', ' + a.id + ' did “' + cleanText(actA.data.text) + '”, while ' +
              b.id + ' did “' + cleanText(actB.data.text) + '”.';
            result.extraTitle = actA.data.text + '\n' + actB.data.text;
          }
          return result;
        }
      }
    }

    const shared = Math.min(a.events.length, b.events.length);
    for (let i = 0; i < shared; i += 1) {
      const x = a.events[i];
      const y = b.events[i];
      if (x.round !== y.round || x.node !== y.node) break;
      if (x.took_ms !== y.took_ms) {
        return {
          round: x.round,
          text: 'Round ' + x.round + ', ' + nodeTitle(x.node) + ': took ' +
            formatDuration(x.took_ms) + ' in ' + a.id + ' and ' + formatDuration(y.took_ms) + ' in ' + b.id + '.'
        };
      }
    }
    return null;
  }

  function buildCompareCard(run, _index) {
    const m = computeMetrics(run);
    const card = el('article', 'compare-run');

    const top = el('div', 'compare-run-top');
    top.append(
      el('span', 'compare-run-id', run.id),
      el('span', 'chip', run.settings && run.settings.wait_for_page ? 'Waits for page' : 'Does not wait for page'),
      el('span', 'chip', 'Single run')
    );
    card.appendChild(top);
    card.appendChild(el(
      'p',
      'detail-note',
      capitalize(run.result.state) + ' · ' + run.result.steps + ' ' + plural(run.result.steps, 'step') +
        ' · ' + m.rounds + ' ' + plural(m.rounds, 'round')
    ));

    const big = el('div', 'compare-big');
    const stepsStat = el('div', 'compare-stat');
    stepsStat.append(el('span', 'k', 'Steps'), el('span', 'v', String(run.result.steps)));
    const timeStat = el('div', 'compare-stat');
    timeStat.append(el('span', 'k', 'Time'), el('span', 'v', formatDuration(run.result.took_ms)));
    big.append(stepsStat, timeStat);
    card.appendChild(big);

    const total = Math.max(1, m.total);
    const segments = [
      { name: 'Reading', ms: m.readMs, cls: 'seg-read' },
      { name: 'In models', ms: m.modelMs, cls: 'seg-model' },
      { name: 'Acting', ms: m.actMs, cls: 'seg-act' },
      { name: 'Checks and list', ms: m.otherMs, cls: 'seg-other' }
    ];

    const bar = el('div', 'time-bar');
    bar.setAttribute('aria-hidden', 'true');
    for (const seg of segments) {
      if (seg.ms <= 0) continue;
      const part = el('span', seg.cls);
      part.style.width = ((seg.ms / total) * 100) + '%';
      part.title = seg.name + ': ' + formatDuration(seg.ms);
      bar.appendChild(part);
    }
    card.appendChild(bar);

    const rows = el('dl', 'time-rows');
    for (const seg of segments) {
      if (seg.cls === 'seg-other' && seg.ms <= 0) continue;
      const row = el('div', 'time-row');
      const dt = el('dt');
      dt.append(el('span', 'time-dot ' + seg.cls), el('span', '', seg.name));
      const dd = el('dd');
      dd.appendChild(el('span', '', formatDuration(seg.ms)));
      if (seg.ms > 0) dd.appendChild(el('span', 'pct', Math.round((seg.ms / total) * 100) + '%'));
      row.append(dt, dd);
      rows.appendChild(row);
    }
    card.appendChild(rows);

    const wasted = el('div', 'wasted ' + (m.wasted.length ? 'warn' : 'ok'));
    const wh = el('div', 'wasted-head');
    wh.append(
      el('span', 'wasted-count', m.wasted.length + ' wasted ' + plural(m.wasted.length, 'step')),
      el('span', '', m.wasted.length ? 'Actions on an old page or repeated' : 'No action was wasted')
    );
    wasted.appendChild(wh);
    if (m.wasted.length) {
      const ul = el('ul', 'wasted-list');
      for (const item of m.wasted) {
        const li = el('li');
        li.append(
          el('span', '', 'Round ' + item.round + ': '),
          rawTextSpan('', item.text),
          el('span', 'wasted-reason', ' (' + item.reason + ')')
        );
        ul.appendChild(li);
      }
      wasted.appendChild(ul);
    }
    wasted.appendChild(el(
      'p',
      'wasted-note',
      'Wasted means an action chosen on an old page or repeated from an earlier round.'
    ));
    card.appendChild(wasted);

    return card;
  }

  function buildCompareView(pair) {
    const chosen = pair && pair.length === 2 ? pair : findComparePair();
    comparePair = chosen;
    compareGridEl.replaceChildren();
    compareDiffEl.replaceChildren();
    if (comparePair.length < 2) {
      compareSubEl.textContent = 'No two runs share the same goal.';
      compareNoteEl.hidden = true;
      compareDiffEl.hidden = true;
      return;
    }
    const a = comparePair[0];
    const b = comparePair[1];
    compareSubEl.textContent = 'Same goal: ' + a.task.goal;
    compareNoteEl.textContent = 'Both runs below share this goal. Each column is one recorded run (' +
      a.id + ' and ' + b.id + '), shown on its own and not averaged.';

    comparePair.forEach(function (run, i) {
      compareGridEl.appendChild(buildCompareCard(run, i));
    });

    const diff = firstDifference(a, b);
    const section = el('section', 'compare-diff');
    const head = el('div', 'diff-top');
    head.appendChild(el('span', 'diff-label', 'Where they first differ'));
    if (!diff) {
      head.appendChild(el('span', 'chip', 'Same events'));
      section.appendChild(head);
      section.appendChild(el('p', 'diff-main', 'Both runs followed the same events with the same choices and timings.'));
    } else {
      head.appendChild(el('span', 'chip', 'Round ' + diff.round));
      section.appendChild(head);
      const main = el('p', 'diff-main', diff.text);
      if (diff.title) main.title = diff.title;
      section.appendChild(main);
      if (diff.round > 1) {
        const prior = diff.round === 2
          ? 'Round 1 made the same choices in both runs; only timing and model scores differed.'
          : 'Rounds 1 to ' + (diff.round - 1) + ' made the same choices in both runs; only timing and model scores differed.';
        section.appendChild(el('p', 'diff-extra', prior));
      }
      if (diff.extra) {
        const extra = el('p', 'diff-extra', diff.extra);
        if (diff.extraTitle) extra.title = diff.extraTitle;
        section.appendChild(extra);
      }
    }
    compareDiffEl.appendChild(section);
  }

  // ---------- Keyboard and event wiring ----------

  function bindEvents() {
    themeToggleEl.addEventListener('click', function () {
      setTheme(state.theme === 'light' ? 'dark' : 'light', { sync: true });
    });

    compareToggleEl.addEventListener('click', function () {
      setCompare(!state.compare);
    });

    prevBtnEl.addEventListener('click', function () {
      stepEvent(-1);
    });
    nextBtnEl.addEventListener('click', function () {
      stepEvent(1);
    });
    playBtnEl.addEventListener('click', function () {
      togglePlay();
    });

    speedSelectEl.addEventListener('change', function () {
      const parsed = Number(speedSelectEl.value);
      state.speed = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
      if (state.playing) scheduleNext();
      renderTransport();
    });

    zoomOutEl.addEventListener('click', function () {
      zoomBy(1 / 1.2);
    });
    zoomInEl.addEventListener('click', function () {
      zoomBy(1.2);
    });
    zoomFitEl.addEventListener('click', fitTree);

    canvasEl.addEventListener('wheel', function (e) {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const factor = Math.exp(-e.deltaY * unit * 0.0015);
      zoomAt(e.clientX, e.clientY, factor);
    }, { passive: false });

    canvasEl.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest('.node-card, .always-on')) return;
      panState = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        tx: state.view.tx,
        ty: state.view.ty
      };
      state.viewMode = 'free';
      canvasEl.classList.add('is-panning');
      try {
        canvasEl.setPointerCapture(e.pointerId);
      } catch {
        // Pointer capture can fail if the pointer already ended; panning still works.
      }
    });

    canvasEl.addEventListener('pointermove', function (e) {
      if (!panState || e.pointerId !== panState.id) return;
      state.view.tx = panState.tx + (e.clientX - panState.x);
      state.view.ty = panState.ty + (e.clientY - panState.y);
      applyView();
    });

    function endPan(e) {
      if (!panState) return;
      if (e && e.pointerId !== undefined && e.pointerId !== panState.id) return;
      panState = null;
      canvasEl.classList.remove('is-panning');
    }
    canvasEl.addEventListener('pointerup', endPan);
    canvasEl.addEventListener('pointercancel', endPan);

    window.addEventListener('keydown', function (e) {
      if (e.defaultPrevented) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target;
      const tag = target && target.tagName ? target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (target && target.isContentEditable)) return;

      if (e.key === 'ArrowLeft') {
        if (state.compare) return;
        e.preventDefault();
        stepEvent(-1);
      } else if (e.key === 'ArrowRight') {
        if (state.compare) return;
        e.preventDefault();
        stepEvent(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        changeRun(-1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        changeRun(1);
      } else if (e.key === ' ' || e.key === 'Spacebar' || e.code === 'Space') {
        if (state.compare) return;
        e.preventDefault();
        togglePlay();
      }
    });

    window.addEventListener('hashchange', function () {
      applyFromHash();
    });

    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(scheduleFitIfNeeded);
      observer.observe(canvasEl);
    }
    window.addEventListener('resize', scheduleFitIfNeeded);
  }

  // ---------- Start ----------

  document.title = FLOW.title + ' · Flow viewer';
  buildTree();
  buildAlwaysOn();
  buildLegend();
  buildRunList();
  buildCompareView();
  bindEvents();
  setTheme('dark', { sync: false });
  state.viewMode = 'auto';
  applyFromHash();
  requestAnimationFrame(refreshAutoView);
})();
