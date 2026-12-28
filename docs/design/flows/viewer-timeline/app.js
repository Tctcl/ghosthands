/* Ghosthands flow viewer. Classic script, no modules, no fetch. */
(function () {
  'use strict';

  var FLOW = window.GH_FLOW;
  var RUNS = Array.isArray(window.GH_RUNS) ? window.GH_RUNS : [];

  var STALE_TEXT = 'The screen was read before the new page opened, so this choice was made on the old page.';
  var SPEEDS = [0.5, 1, 2, 4];
  var ZOOM_BASE = 1.5;
  var ZOOM_MAX_EXP = 6;

  var TRACKS = [
    { node: 'read', label: 'Read the screen' },
    { node: 'done', label: 'Goal met?' },
    { node: 'list', label: 'List choices' },
    { node: 'pick_fast', label: 'd1-2B' },
    { node: 'pick_careful', label: 'Qwen3.5-4B' },
    { node: 'act', label: 'Do it' }
  ];

  var NODE_TITLES = {
    read: 'Read the screen',
    done: 'Goal met?',
    list: 'List choices',
    pick_fast: 'd1-2B',
    pick_careful: 'Qwen3.5-4B',
    act: 'Do it'
  };

  var WHY_TEXT = {
    code_checks_done: 'Code checks this itself',
    switch_not_asked_for: 'A switch that was not asked for',
    nothing_to_go_back_to: 'Nothing to go back to',
    tried_before: 'Tried before in this run'
  };

  var runById = new Map();
  RUNS.forEach(function (run) { runById.set(run.id, run); });

  var appEl = byId('app');
  var runTabsEl = byId('run-tabs');
  var compareToggleBtn = byId('compare-toggle');
  var themeToggleBtn = byId('theme-toggle');
  var compareViewEl = byId('compare-view');
  var singleViewEl = byId('single-view');
  var phoneHeadEl = byId('phone-head');
  var phoneWrapEl = byId('phone-wrap');
  var phoneFootEl = byId('phone-foot');
  var decisionHeadEl = byId('decision-head');
  var decisionScrollEl = byId('decision-scroll');
  var storyEl = byId('story');
  var flowTitleEl = byId('flow-title');
  var outlineEl = byId('outline');
  var alwaysOnEl = byId('always-on');
  var laterToolsEl = byId('later-tools');
  var playBtn = byId('play-btn');
  var timeReadoutEl = byId('time-readout');
  var speedGroupEl = byId('speed-group');
  var zoomOutBtn = byId('zoom-out');
  var zoomInBtn = byId('zoom-in');
  var zoomReadoutEl = byId('zoom-readout');
  var staleLegendEl = byId('stale-legend');
  var trackLabelsEl = byId('track-labels');
  var timelineScrollEl = byId('timeline-scroll');
  var timelineInnerEl = byId('timeline-inner');
  var roundBandEl = byId('round-band');
  var rulerEl = byId('ruler');
  var filmstripEl = byId('filmstrip');
  var tracksEl = byId('tracks');
  var shadeLayerEl = byId('shade-layer');
  var playheadEl = byId('playhead');
  var playheadGripEl = byId('playhead-grip');
  var srStatusEl = byId('sr-status');

  var state = {
    runId: RUNS.length ? RUNS[0].id : '',
    eventIndex: 0,
    theme: 'dark',
    playing: false,
    speed: 1,
    zoomExp: 0,
    playTime: 0,
    compare: false,
    comparePair: []
  };

  var roundCache = new Map();
  var pxPerMs = 0.1;
  var rafId = 0;
  var playWall = 0;
  var playStartT = 0;
  var resizeTimer = 0;
  var hashTimer = 0;
  var lastHashWrite = 0;
  var pendingHash = '';
  var hashRetries = 0;

  var markersByNumber = new Map();
  var choiceItemsByNumber = new Map();
  var pickRowsByNumber = new Map();

  /* ---------- Small helpers ---------- */

  function byId(id) { return document.getElementById(id); }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function fmtMs(ms) {
    if (ms < 1000) return Math.round(ms) + ' ms';
    if (ms < 10000) return (ms / 1000).toFixed(2) + ' s';
    return (ms / 1000).toFixed(1) + ' s';
  }

  function fmtSec(ms) { return (ms / 1000).toFixed(2) + ' s'; }

  function fmtPct(p) {
    var pct = Math.round(p * 1000) / 10;
    if (Math.abs(pct - Math.round(pct)) < 1e-9) return String(Math.round(pct)) + '%';
    return pct.toFixed(1) + '%';
  }

  function fmtShare(part, total) {
    if (!total) return '0%';
    return fmtPct(part / total);
  }

  function fmtNum(n) { return String(n); }

  function capitalize(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }

  function onOff(v) { return v ? 'on' : 'off'; }

  /* Strip the Android class from choice and action text for display. */
  function cleanActionText(raw) {
    if (typeof raw !== 'string') return '';
    var s = raw.replace(/\s+/g, ' ').trim();
    s = s.replace(/\s*\(([A-Za-z]+),\s*(un)?checked\)\s*$/, function (m, cls, un) {
      return un ? ' (off)' : ' (on)';
    });
    s = s.replace(/\s*\((LinearLayout|ImageButton|row|Switch|FrameLayout|TextView|ViewGroup|RecyclerView)\)\s*$/, '');
    if (s && /^[a-z]/.test(s)) s = s.charAt(0).toUpperCase() + s.slice(1);
    return s;
  }

  function settingValueLabel(node, key, value) {
    if (key === 'wait_for_page') return 'Waits for the page: ' + onOff(value);
    if (key === 'max_steps') return 'At most ' + value + (Number(value) === 1 ? ' step' : ' steps');
    if (key === 'needs') return node.title + ' must be ' + fmtPct(Number(value)) + ' sure';
    return key.replace(/_/g, ' ') + ': ' + value;
  }

  function settingValueWord(key, value) {
    if (key === 'wait_for_page') return onOff(value);
    if (key === 'max_steps') return String(value) + (Number(value) === 1 ? ' step' : ' steps');
    if (key === 'needs') return fmtPct(Number(value));
    return String(value);
  }

  function runSettingsSummary(run) {
    var s = run.settings || {};
    var parts = [];
    if (Object.prototype.hasOwnProperty.call(s, 'wait_for_page')) parts.push('Waits for the page: ' + onOff(s.wait_for_page));
    if (Object.prototype.hasOwnProperty.call(s, 'd1_needs')) {
      var fastNode = flowNode('pick_fast');
      parts.push((fastNode ? fastNode.title : 'd1-2B') + ' must be ' + fmtPct(Number(s.d1_needs)) + ' sure');
    }
    if (Object.prototype.hasOwnProperty.call(s, 'max_steps')) parts.push('At most ' + s.max_steps + (Number(s.max_steps) === 1 ? ' step' : ' steps'));
    Object.keys(s).forEach(function (k) {
      if (k === 'wait_for_page' || k === 'd1_needs' || k === 'max_steps') return;
      parts.push(k.replace(/_/g, ' ') + ': ' + s[k]);
    });
    return parts.join(' · ');
  }

  function whyText(why) {
    if (Object.prototype.hasOwnProperty.call(WHY_TEXT, why)) return WHY_TEXT[why];
    return String(why || '').replace(/_/g, ' ');
  }

  function pictureUrl(run, picture) {
    return '../runs/' + encodeURIComponent(run.id) + '/' + encodeURIComponent(picture);
  }

  /* ---------- Flow tree helpers ---------- */

  function flowPath(id) {
    function walk(node, acc) {
      var next = acc.concat([node]);
      if (node.id === id) return next;
      var kids = Array.isArray(node.children) ? node.children : [];
      for (var i = 0; i < kids.length; i++) {
        var found = walk(kids[i], next);
        if (found) return found;
      }
      return null;
    }
    if (!FLOW || !FLOW.root) return null;
    return walk(FLOW.root, []);
  }

  function flowNode(id) {
    var path = flowPath(id);
    return path ? path[path.length - 1] : null;
  }

  /* ---------- Run and round helpers ---------- */

  function getRun() {
    return runById.get(state.runId) || RUNS[0];
  }

  function getRounds(run) {
    if (roundCache.has(run.id)) return roundCache.get(run.id);
    var rounds = [];
    var map = new Map();
    run.events.forEach(function (ev, index) {
      var r = map.get(ev.round);
      if (!r) {
        r = {
          round: ev.round,
          events: [],
          start: ev.at_ms,
          end: run.result.took_ms,
          firstIndex: index,
          read: null, readIndex: undefined,
          done: null, doneIndex: undefined,
          list: null, listIndex: undefined,
          pick_fast: null, pick_fastIndex: undefined,
          pick_careful: null, pick_carefulIndex: undefined,
          act: null, actIndex: undefined
        };
        map.set(ev.round, r);
        rounds.push(r);
      }
      r.events.push({ ev: ev, index: index });
      r[ev.node] = ev;
      r[ev.node + 'Index'] = index;
    });
    rounds.sort(function (a, b) { return a.round - b.round; });
    rounds.forEach(function (r, i) {
      r.start = r.events[0].ev.at_ms;
      r.end = i + 1 < rounds.length ? rounds[i + 1].events[0].ev.at_ms : run.result.took_ms;
      r.prev = i > 0 ? rounds[i - 1] : null;
      r.next = i + 1 < rounds.length ? rounds[i + 1] : null;
    });
    roundCache.set(run.id, rounds);
    return rounds;
  }

  function roundOf(run, roundNo) {
    var rounds = getRounds(run);
    for (var i = 0; i < rounds.length; i++) if (rounds[i].round === roundNo) return rounds[i];
    return rounds[0];
  }

  function isStaleRound(r) {
    return !!(r && r.read && r.read.data && r.read.data.changed === false);
  }

  function activeIndexAt(run, t) {
    var evs = run.events;
    var idx = 0;
    for (var i = 0; i < evs.length; i++) {
      if (evs[i].at_ms <= t + 1e-6) idx = i;
      else break;
    }
    return idx;
  }

  function eventStatus(ev) {
    if (ev.node === 'done') {
      return ev.status === 'yes'
        ? { text: 'Goal met', kind: 'ok' }
        : { text: 'Goal not met', kind: 'warn' };
    }
    if (ev.status === 'unsure') return { text: 'Unsure', kind: 'warn' };
    if (ev.status === 'picked') return { text: 'Picked', kind: 'ok' };
    return { text: 'Ok', kind: 'ok' };
  }

  function statusWord(ev) {
    if (ev.node === 'done') return ev.status === 'yes' ? 'goal met' : 'goal not met';
    if (ev.status === 'unsure') return 'unsure';
    if (ev.status === 'picked') return 'picked';
    return 'ok';
  }

  /* ---------- Theme, hash ---------- */

  function parseHash() {
    var out = {};
    var h = window.location.hash.replace(/^#/, '');
    if (!h) return out;
    h.split('&').forEach(function (pair) {
      var i = pair.indexOf('=');
      if (i < 0) return;
      var k = pair.slice(0, i);
      var v = pair.slice(i + 1);
      try { k = decodeURIComponent(k); } catch (err) { /* keep raw */ }
      try { v = decodeURIComponent(v); } catch (err) { /* keep raw */ }
      out[k] = v;
    });
    return out;
  }

  function buildHash() {
    var h;
    if (state.compare) {
      h = '#compare=' + (state.comparePair || []).map(encodeURIComponent).join(',');
    } else {
      h = '#run=' + encodeURIComponent(state.runId) + '&event=' + state.eventIndex;
    }
    if (state.theme === 'light') h += '&theme=light';
    return h;
  }

  function updateHash() {
    var h = buildHash();
    if (window.location.hash === h) { pendingHash = ''; return; }
    pendingHash = h;
    hashRetries = 0;
    if (hashTimer) return;
    var now = Date.now();
    var wait = Math.max(0, 50 - (now - lastHashWrite));
    function writePending() {
      hashTimer = 0;
      if (!pendingHash) return;
      var target = pendingHash;
      lastHashWrite = Date.now();
      try { window.history.replaceState(null, '', target); } catch (err) { /* handled below */ }
      if (window.location.hash === target) {
        pendingHash = '';
        return;
      }
      if (!pendingHash) return;
      /* browsers throttle history calls during very fast input; try again shortly */
      hashRetries += 1;
      if (hashRetries >= 4) {
        /* some file:// setups refuse replaceState; fall back to a hash change */
        try { window.location.hash = target; } catch (err) { /* retried below */ }
        if (window.location.hash === target) { pendingHash = ''; return; }
      }
      hashTimer = setTimeout(writePending, 220);
    }
    if (wait > 0) hashTimer = setTimeout(writePending, wait);
    else writePending();
  }

  function cancelPendingHash() {
    pendingHash = '';
    if (hashTimer) {
      clearTimeout(hashTimer);
      hashTimer = 0;
    }
  }

  function applyTheme(theme) {
    state.theme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    themeToggleBtn.textContent = state.theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme';
  }

  /* ---------- Run tabs ---------- */

  function renderTabs() {
    clear(runTabsEl);
    RUNS.forEach(function (run) {
      var selected = !state.compare && run.id === state.runId;
      var btn = el('button', 'run-tab' + (selected ? ' selected' : ''));
      btn.type = 'button';
      btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
      var goal = el('span', 'run-goal', run.task.goal);
      goal.title = run.task.goal;
      var meta = el('span', 'run-meta');
      meta.appendChild(el('span', 'run-id', run.id));
      var result = el('span', 'run-result');
      result.appendChild(el('span', 'state-dot'));
      result.appendChild(el('span', '', capitalize(run.result.state) + ' · ' + run.result.steps + ' steps · ' + fmtMs(run.result.took_ms)));
      meta.appendChild(result);
      btn.appendChild(goal);
      btn.appendChild(meta);
      btn.title = run.task.goal;
      btn.addEventListener('click', function () { openRun(run.id); });
      runTabsEl.appendChild(btn);
    });
  }

  /* ---------- Outline, always-on base, later tools ---------- */

  function runSettingFor(nodeId, run) {
    var s = run.settings || {};
    if (nodeId === 'read' && Object.prototype.hasOwnProperty.call(s, 'wait_for_page')) {
      return { key: 'wait_for_page', value: s.wait_for_page };
    }
    if (nodeId === 'pick_fast' && Object.prototype.hasOwnProperty.call(s, 'd1_needs')) {
      return { key: 'needs', value: s.d1_needs };
    }
    if (nodeId === 'small-models' && Object.prototype.hasOwnProperty.call(s, 'max_steps')) {
      return { key: 'max_steps', value: s.max_steps };
    }
    return null;
  }

  function appendSettings(row, node, run) {
    var settings = node.settings || {};
    var keys = Object.keys(settings);
    var rs = runSettingFor(node.id, run);
    if (rs && keys.indexOf(rs.key) < 0) keys.push(rs.key);
    keys.forEach(function (key) {
      var hasFlow = Object.prototype.hasOwnProperty.call(settings, key);
      var hasRun = !!(rs && rs.key === key);
      var val = hasRun ? rs.value : settings[key];
      var differs = hasRun && hasFlow && String(settings[key]) !== String(val);
      var span = el('span', 'ol-setting' + (differs ? ' differs' : ''), settingValueLabel(node, key, val));
      if (differs) {
        span.title = 'The flow sets this to ' + settingValueWord(key, settings[key]) + '. This run used ' + settingValueWord(key, val) + '.';
      }
      row.appendChild(span);
    });
  }

  function buildOutlineItem(node, depth, run, activeId, activeIds) {
    var li = el('li', '');
    var recorded = node.in_recording !== false;
    if (recorded) {
      var active = node.id === activeId;
      var btn = el('button', 'outline-row' + (active ? ' active' : (activeIds.has(node.id) ? ' has-active' : '')));
      btn.type = 'button';
      btn.title = node.about || node.title;
      var line = el('span', 'ol-line');
      line.appendChild(el('span', 'ol-title', node.title));
      btn.appendChild(line);
      appendSettings(btn, node, run);
      btn.setAttribute('aria-label', 'Jump to ' + node.title + (active ? ', active piece' : ''));
      if (active) btn.setAttribute('aria-current', 'true');
      btn.addEventListener('click', function () { jumpToNode(node); });
      li.appendChild(btn);
    } else {
      var row = el('div', 'outline-row dimmed');
      row.title = node.about || node.title;
      var rline = el('span', 'ol-line');
      rline.appendChild(el('span', 'ol-title', node.title));
      row.appendChild(rline);
      row.appendChild(el('span', 'ol-not', 'Not in this recording'));
      li.appendChild(row);
    }
    if (Array.isArray(node.children) && node.children.length) {
      var ul = el('ul', 'outline-children');
      node.children.forEach(function (child) {
        ul.appendChild(buildOutlineItem(child, depth + 1, run, activeId, activeIds));
      });
      li.appendChild(ul);
    }
    return li;
  }

  function renderOutline() {
    if (!FLOW || !FLOW.root) return;
    var run = getRun();
    var ev = run.events[state.eventIndex];
    var path = flowPath(ev.node) || [];
    var activeIds = new Set(path.map(function (n) { return n.id; }));
    clear(outlineEl);
    var ul = el('ul', 'outline-list');
    ul.appendChild(buildOutlineItem(FLOW.root, 0, run, ev.node, activeIds));
    outlineEl.appendChild(ul);
    var activeRow = outlineEl.querySelector('.outline-row.active');
    if (activeRow) {
      var o = outlineEl.getBoundingClientRect();
      var a = activeRow.getBoundingClientRect();
      if (a.bottom > o.bottom - 4) outlineEl.scrollTop += (a.bottom - o.bottom + 4);
      a = activeRow.getBoundingClientRect();
      if (a.top < o.top + 4) outlineEl.scrollTop -= (o.top + 4 - a.top);
    }
  }

  function jumpToNode(node) {
    var run = getRun();
    var rounds = getRounds(run);
    var curEv = run.events[state.eventIndex];
    var curRound = roundOf(run, curEv.round);
    var targets;
    if (node.id === 'goal') { manualSelect(0); return; }
    if (node.id === 'small-models') targets = ['read'];
    else if (node.id === 'pick') targets = ['pick_fast', 'pick_careful'];
    else targets = [node.id];

    var pickIdx = -1;
    var i, k, t, r;
    for (i = 0; i < targets.length; i++) {
      t = targets[i];
      if (curRound && typeof curRound[t + 'Index'] === 'number') { pickIdx = curRound[t + 'Index']; break; }
    }
    var startPos = 0;
    for (i = 0; i < rounds.length; i++) if (rounds[i].round === curRound.round) startPos = i;
    if (pickIdx < 0) {
      /* same round had no event for this piece: look later first, then back */
      for (k = startPos + 1; k < rounds.length && pickIdx < 0; k++) {
        r = rounds[k];
        for (i = 0; i < targets.length; i++) {
          t = targets[i];
          if (typeof r[t + 'Index'] === 'number') { pickIdx = r[t + 'Index']; break; }
        }
      }
      for (k = startPos - 1; k >= 0 && pickIdx < 0; k--) {
        r = rounds[k];
        for (i = 0; i < targets.length; i++) {
          t = targets[i];
          if (typeof r[t + 'Index'] === 'number') { pickIdx = r[t + 'Index']; break; }
        }
      }
    }
    if (pickIdx >= 0) manualSelect(pickIdx);
  }

  function renderAlwaysOn() {
    clear(alwaysOnEl);
    var head = el('div', 'base-head');
    head.appendChild(el('span', 'lock-tag', 'Fixed'));
    head.appendChild(el('span', 'base-title', 'Always on'));
    alwaysOnEl.appendChild(head);
    alwaysOnEl.appendChild(el('p', 'base-note', 'Under every flow. No flow can remove these.'));
    var list = el('ul', 'base-list');
    var items = Array.isArray(FLOW.always_on) ? FLOW.always_on : [];
    items.forEach(function (name) { list.appendChild(el('li', '', name)); });
    alwaysOnEl.appendChild(list);
    alwaysOnEl.appendChild(el('p', 'base-note', 'Not part of these recordings, so they did not run here.'));
  }

  function renderLaterTools() {
    clear(laterToolsEl);
    ['Edit flow', 'Swap piece', 'Breakpoint'].forEach(function (name) {
      var wrap = el('span', 'later-wrap');
      wrap.title = 'Comes later';
      var btn = el('button', 'btn', name);
      btn.type = 'button';
      btn.disabled = true;
      btn.title = 'Comes later';
      btn.setAttribute('aria-disabled', 'true');
      wrap.appendChild(btn);
      laterToolsEl.appendChild(wrap);
    });
  }

  /* ---------- Phone and decision story ---------- */

  function highlightChoice(num, on) {
    var m = markersByNumber.get(num);
    if (m) {
      m.classList.toggle('hover', on);
      if (on) {
        m.classList.remove('docked');
      } else if (!m.classList.contains('picked')) {
        m.classList.add('docked');
      }
    }
    var li = choiceItemsByNumber.get(num);
    if (li) li.classList.toggle('hover', on);
    var row = pickRowsByNumber.get(num);
    if (row) row.classList.toggle('hover', on);
  }

  function makeFrame(run, picture, extraClass, altText) {
    var frame = el('div', 'phone-frame ' + extraClass);
    var img = document.createElement('img');
    img.src = pictureUrl(run, picture);
    img.alt = altText;
    img.draggable = false;
    frame.appendChild(img);
    return frame;
  }

  function renderPhone(run, round, ev, rounds, stale) {
    clear(phoneHeadEl);
    clear(phoneWrapEl);
    clear(phoneFootEl);
    markersByNumber = new Map();

    var read = round.read;
    phoneHeadEl.appendChild(el('span', 'phone-round label', 'Round ' + round.round + ' of ' + rounds.length));
    if (read && read.data && read.data.picture) {
      phoneHeadEl.appendChild(el('span', 'phone-pic', read.data.picture));
    }
    if (stale) {
      var chip = el('span', 'chip warn', 'Old page');
      chip.title = STALE_TEXT;
      phoneHeadEl.appendChild(chip);
    }
    if (!read || !read.data || !read.data.picture) {
      phoneWrapEl.appendChild(el('p', 'phone-foot', 'No picture was recorded for this round.'));
      return;
    }

    var showPrev = ev.node === 'read' && round.prev && round.prev.read && round.prev.read.data && round.prev.read.data.picture;
    phoneWrapEl.classList.toggle('has-compare', !!showPrev);

    if (showPrev) {
      var thumbCol = el('div', 'thumb-col');
      var prevStale = isStaleRound(round.prev);
      thumbCol.appendChild(el('div', 'pic-label' + (prevStale ? ' is-stale' : ''), 'Before · round ' + round.prev.round));
      var tframe = makeFrame(
        run,
        round.prev.read.data.picture,
        'thumb-frame' + (isStaleRound(round.prev) ? ' stale' : ''),
        'Old screen picture from round ' + round.prev.round
      );
      thumbCol.appendChild(tframe);
      phoneWrapEl.appendChild(thumbCol);
    }

    var mainCol = el('div', 'main-col');
    if (showPrev) mainCol.appendChild(el('div', 'pic-label', 'Now · round ' + round.round));
    var mainClass = 'main-frame node-' + ev.node + (stale ? ' stale' : '') + (ev.node === 'list' ? ' markers-strong' : '');
    var frame = makeFrame(run, read.data.picture, mainClass, 'Screen picture for round ' + round.round + ': ' + read.data.picture);

    var choices = (round.list && Array.isArray(round.list.data.choices)) ? round.list.data.choices : [];
    var pickedNumber = (ev.node === 'pick_fast' || ev.node === 'pick_careful') ? ev.data.number : null;
    var actCoord = null;
    if (ev.node === 'act' && typeof ev.data.x === 'number' && typeof ev.data.y === 'number') actCoord = ev.data;
    var devW = run.device && run.device.width ? run.device.width : 1080;
    var devH = run.device && run.device.height ? run.device.height : 2400;

    choices.forEach(function (choice) {
      if (typeof choice.x !== 'number' || typeof choice.y !== 'number') return;
      var xp = choice.x / devW * 100;
      var yp = choice.y / devH * 100;
      var m = el('span', 'marker choice-marker', String(choice.number));
      m.style.setProperty('--mx', xp + '%');
      m.style.setProperty('--my', yp + '%');
      m.dataset.number = String(choice.number);
      m.title = choice.number + ': ' + choice.text;
      var isPicked = pickedNumber === choice.number || (actCoord && actCoord.x === choice.x && actCoord.y === choice.y);
      if (isPicked) m.classList.add('picked');
      else m.classList.add('docked');
      frame.appendChild(m);
      markersByNumber.set(choice.number, m);
    });

    if (actCoord) {
      var xp = actCoord.x / devW * 100;
      var yp = actCoord.y / devH * 100;
      var tap = el('div', 'tap-point');
      tap.style.left = xp + '%';
      tap.style.top = yp + '%';
      tap.appendChild(el('span', 'tap-ring'));
      tap.appendChild(el('span', 'tap-dot'));
      frame.appendChild(tap);
      var lab = el('span', 'tap-label', 'Tap · ' + actCoord.x + ', ' + actCoord.y);
      lab.style.left = xp + '%';
      lab.style.top = Math.min(94, Math.max(6, yp)) + '%';
      if (xp > 72) lab.classList.add('flip');
      frame.appendChild(lab);
    }

    mainCol.appendChild(frame);
    phoneWrapEl.appendChild(mainCol);

    if (stale) {
      phoneFootEl.appendChild(el('span', 'stale-foot', 'This is the old page. Round ' + round.round + ' made its choices on it.'));
    } else if (showPrev) {
      phoneFootEl.textContent = 'Before: round ' + round.prev.round + ' on the left. Now: round ' + round.round + ' on the right.';
    } else if (ev.node === 'read' && round.round === 1) {
      phoneFootEl.textContent = 'The first screen read of this run.';
    } else {
      phoneFootEl.textContent = '';
    }
  }

  function renderDecisionHead(run, ev, round, rounds, stale) {
    clear(decisionHeadEl);
    var path = flowPath(ev.node) || [];
    var crumb = el('div', 'dh-crumb');
    crumb.appendChild(el('span', 'label', 'Round ' + round.round + ' of ' + rounds.length));
    var middle = path.slice(1, -1).map(function (n) { return n.title; });
    if (middle.length) crumb.appendChild(el('span', 'dh-meta', middle.join(' › ') + ' ›'));
    crumb.appendChild(el('span', 'dh-meta', NODE_TITLES[ev.node] || ev.node));

    var titleRow = el('div', 'dh-title-row');
    var lastNode = path.length ? path[path.length - 1] : null;
    titleRow.appendChild(el('h2', 'dh-title', lastNode ? lastNode.title : (NODE_TITLES[ev.node] || ev.node)));
    titleRow.appendChild(el('span', 'dh-meta', 'event ' + (state.eventIndex + 1) + ' of ' + run.events.length + ' · at ' + fmtSec(ev.at_ms) + ' · took ' + fmtMs(ev.took_ms)));
    var chips = el('div', 'dh-chips');
    var st = eventStatus(ev);
    chips.appendChild(el('span', 'chip ' + st.kind, st.text));
    if (stale) {
      var c = el('span', 'chip warn', 'Old page');
      c.title = STALE_TEXT;
      chips.appendChild(c);
    }
    titleRow.appendChild(chips);
    decisionHeadEl.appendChild(crumb);
    decisionHeadEl.appendChild(titleRow);
    if (stale) {
      var banner = el('div', 'stale-banner');
      banner.setAttribute('role', 'note');
      banner.appendChild(el('span', 'stale-tag', 'Old page read · round ' + round.round));
      banner.appendChild(el('p', 'stale-text', STALE_TEXT));
      decisionHeadEl.appendChild(banner);
    }
  }

  function buildFastBlock(fast, choiceByNumber, current, careful, carefulName) {
    var d = fast.data;
    var block = el('div', 'pick-block' + (current ? ' is-current' : ''));
    var head = el('div', 'pick-head');
    head.appendChild(el('span', 'model-name', d.model));
    head.appendChild(el('span', 'chip ' + (fast.status === 'picked' ? 'ok' : 'warn'), fast.status === 'picked' ? 'Picked' : 'Unsure'));
    head.appendChild(el('span', 'pick-needs', 'Must be ' + fmtPct(d.needs) + ' sure to pick alone'));
    block.appendChild(head);

    var needPct = Math.max(0, Math.min(100, d.needs * 100));
    var scale = el('div', 'bar-scale');
    scale.appendChild(el('span', 'scale-end zero', '0%'));
    var needMark = el('span', 'scale-need', fmtPct(d.needs) + ' line');
    needMark.style.left = needPct + '%';
    scale.appendChild(needMark);
    scale.appendChild(el('span', 'scale-end hundred', '100%'));
    block.appendChild(scale);

    var top = Array.isArray(d.top) ? d.top : [];
    var chosenProb = null;
    top.forEach(function (item) {
      var choice = choiceByNumber.get(item.number);
      var rawText = choice ? choice.text : null;
      var text = choice ? cleanActionText(choice.text) : ('Choice ' + item.number + ' is not in the list');
      var isChosen = item.number === d.number;
      var prob = Math.max(0, Math.min(1, item.probability));
      if (isChosen) chosenProb = prob;

      var row = el('div', 'pick-row' + (isChosen ? ' chosen' : ''));
      row.dataset.number = String(item.number);
      var rowTop = el('div', 'pick-row-top');
      rowTop.appendChild(el('span', 'choice-num', String(item.number)));
      rowTop.appendChild(el('span', 'pick-text', text));
      if (isChosen) rowTop.appendChild(el('span', 'pick-chosen-tag', 'chosen'));
      rowTop.appendChild(el('span', 'pick-pct', fmtPct(prob)));
      row.appendChild(rowTop);

      var track = el('div', 'bar-track');
      var fill = el('div', 'bar-fill');
      fill.style.width = (prob * 100) + '%';
      var line = el('div', 'bar-need');
      line.style.left = needPct + '%';
      track.appendChild(fill);
      track.appendChild(line);
      row.appendChild(track);
      row.title = item.number + ': ' + (rawText || text) + ' · ' + fmtPct(prob);

      row.addEventListener('mouseenter', function () { highlightChoice(item.number, true); });
      row.addEventListener('mouseleave', function () { highlightChoice(item.number, false); });
      pickRowsByNumber.set(item.number, row);
      block.appendChild(row);
    });

    var summary = el('p', 'pick-summary');
    if (fast.status === 'unsure') {
      if (chosenProb !== null) {
        summary.textContent = d.model + ' chose ' + d.number + ' at ' + fmtPct(chosenProb) +
          ', below the ' + fmtPct(d.needs) + ' it needs to pick alone. It was unsure' +
          (careful ? ', so ' + carefulName + ' was asked.' : '.');
      } else {
        summary.textContent = d.model + ' was unsure.';
      }
    } else {
      if (chosenProb !== null) {
        summary.textContent = d.model + ' chose ' + d.number + ' at ' + fmtPct(chosenProb) +
          ', at or above the ' + fmtPct(d.needs) + ' it needs to pick alone. It picked this choice' +
          (careful ? '.' : ', so ' + carefulName + ' was not asked.');
      } else {
        summary.textContent = d.model + ' picked choice ' + d.number + '.';
      }
    }
    block.appendChild(summary);
    return block;
  }

  function buildCarefulBlock(careful, choiceByNumber, current, later, fast) {
    var d = careful.data;
    var block = el('div', 'pick-block' + (current ? ' is-current' : '') + (later ? ' is-later' : ''));
    var head = el('div', 'pick-head');
    head.appendChild(el('span', 'model-name', d.model));
    head.appendChild(el('span', 'chip ok', 'Picked'));
    if (later) head.appendChild(el('span', 'later-tag', 'Later in this round'));
    block.appendChild(head);
    var choice = choiceByNumber.get(d.number);
    var p = el('p', '');
    p.appendChild(document.createTextNode('Picked ' + d.number + ': '));
    var pickedStrong = el('strong', '', choice ? cleanActionText(choice.text) : ('choice ' + d.number + ' is not in the list'));
    if (choice) pickedStrong.title = choice.text;
    p.appendChild(pickedStrong);
    p.appendChild(document.createTextNode('.'));
    block.appendChild(p);
    var notes = [];
    if (fast && fast.status === 'unsure') notes.push('Asked because ' + (fast.data.model || 'd1-2B') + ' was unsure.');
    notes.push('The recording has no probability for this model.');
    block.appendChild(el('p', 'model-note', notes.join(' ')));
    return block;
  }

  function renderStory(run, round, ev, rounds, stale) {
    clear(storyEl);
    choiceItemsByNumber = new Map();
    pickRowsByNumber = new Map();

    var orderByNode = {};
    round.events.forEach(function (item, pos) { orderByNode[item.ev.node] = pos; });
    var selPos = orderByNode[ev.node];
    if (typeof selPos !== 'number') selPos = 0;
    var maxPos = round.events.length - 1;
    function isLaterNode(nodeName) {
      return typeof orderByNode[nodeName] === 'number' && orderByNode[nodeName] > selPos;
    }
    function afterSelected() { return selPos < maxPos; }

    var choiceByNumber = new Map();
    if (round.list && Array.isArray(round.list.data.choices)) {
      round.list.data.choices.forEach(function (c) { choiceByNumber.set(c.number, c); });
    }

    function addSection(num, title, opts) {
      opts = opts || {};
      var sec = el('section', 'section' + (opts.current ? ' is-current' : '') + (opts.later ? ' is-later' : '') + (opts.stale ? ' is-stale' : ''));
      var h = el('h3', 'section-title');
      h.appendChild(el('span', 'sec-num', String(num)));
      h.appendChild(document.createTextNode(title));
      if (opts.later) h.appendChild(el('span', 'later-tag', 'Later in this round'));
      sec.appendChild(h);
      var body = el('div', 'section-body');
      sec.appendChild(body);
      storyEl.appendChild(sec);
      return body;
    }

    /* 1. What was seen */
    var seen = addSection(1, 'What was seen', { current: ev.node === 'read' || ev.node === 'done', stale: stale });
    var read = round.read;
    if (read) {
      var rd = read.data;
      var reads = rd.reads;
      var meta = el('div', 'meta-line');
      meta.appendChild(document.createTextNode('Picture ' + rd.picture + ' · read ' + reads + (reads === 1 ? ' time' : ' times') + ' · '));
      meta.appendChild(el('strong', rd.changed ? '' : 'lantern-text', rd.changed ? 'Got the new page' : 'Still saw the old page'));
      seen.appendChild(meta);
      if (stale) {
        seen.appendChild(el('p', 'stale-inline', 'Still saw the old page. The picture and the text below are from the old page.'));
      }
      var texts = Array.isArray(rd.texts) ? rd.texts : [];
      if (texts.length === 0) {
        seen.appendChild(el('p', '', 'No text was read on this screen.'));
      } else {
        var textWrap = el('div', 'seen-texts');
        texts.forEach(function (t) { textWrap.appendChild(el('span', 'text-chip', t)); });
        seen.appendChild(textWrap);
      }
    } else {
      seen.appendChild(el('p', '', 'No read was recorded in this round.'));
    }

    if (round.done) {
      var dd = round.done.data;
      var doneYes = round.done.status === 'yes';
      var goalLater = isLaterNode('done');
      var gc = el('div', 'goal-check' + (ev.node === 'done' ? ' is-current' : '') + (goalLater ? ' is-later' : ''));
      var gtop = el('div', 'goal-check-top');
      gtop.appendChild(el('span', 'goal-check-label', 'Goal met?'));
      gtop.appendChild(el('span', 'chip ' + (doneYes ? 'ok' : 'warn'), doneYes ? 'Goal met' : 'Goal not met'));
      gtop.appendChild(el('span', 'goal-check-label', 'code check'));
      if (goalLater) gtop.appendChild(el('span', 'later-tag', 'Later in this round'));
      gc.appendChild(gtop);
      var gp = el('div', 'goal-check-text');
      gp.appendChild(document.createTextNode('Code compares the screen with done_when: "'));
      gp.appendChild(el('strong', '', dd.done_when.text));
      gp.appendChild(document.createTextNode('" needs to be ' + (dd.done_when.checked ? 'on' : 'off') + '. Result: '));
      gp.appendChild(el('strong', '', doneYes ? 'yes' : 'no'));
      gp.appendChild(document.createTextNode('.'));
      gc.appendChild(gp);
      seen.appendChild(gc);
    }

    /* 2. What could be done */
    var listLater = round.list ? isLaterNode('list') : afterSelected();
    var choicesBody = addSection(2, 'What could be done', { current: ev.node === 'list', later: listLater, stale: stale });
    if (round.list) {
      var ld = round.list.data;
      var list = el('ol', 'choices');
      var chosenByPick = (ev.node === 'pick_fast' || ev.node === 'pick_careful') ? ev.data.number : null;
      var actCoord = (ev.node === 'act' && typeof ev.data.x === 'number' && typeof ev.data.y === 'number') ? ev.data : null;
      var choices = Array.isArray(ld.choices) ? ld.choices : [];
      choices.forEach(function (c) {
        var li = el('li', 'choice');
        li.title = c.text;
        li.appendChild(el('span', 'choice-num', String(c.number)));
        var choiceText = el('span', 'choice-text', cleanActionText(c.text));
        choiceText.title = c.text;
        li.appendChild(choiceText);
        var isPick = chosenByPick === c.number;
        var isTap = actCoord && actCoord.x === c.x && actCoord.y === c.y;
        if (isPick || isTap) {
          li.classList.add('picked');
          li.appendChild(el('span', 'choice-tag', isPick ? 'chosen' : 'tapped'));
        }
        li.addEventListener('mouseenter', function () { highlightChoice(c.number, true); });
        li.addEventListener('mouseleave', function () { highlightChoice(c.number, false); });
        choiceItemsByNumber.set(c.number, li);
        list.appendChild(li);
      });
      choicesBody.appendChild(list);

      var leftOut = Array.isArray(ld.left_out) ? ld.left_out : [];
      if (leftOut.length) {
        var box = el('div', 'left-out');
        box.appendChild(el('div', 'left-out-title', 'Left out'));
        var ul = el('ul', 'left-out-list');
        leftOut.forEach(function (item) {
          var li = el('li', 'left-out-item');
          li.title = item.text;
          li.appendChild(el('span', 'reason-chip', whyText(item.why)));
          var loText = el('span', 'lo-text', cleanActionText(item.text));
          loText.title = item.text;
          li.appendChild(loText);
          ul.appendChild(li);
        });
        box.appendChild(ul);
        choicesBody.appendChild(box);
      }
    } else {
      var doneYesNoList = round.done && round.done.status === 'yes';
      choicesBody.appendChild(el('p', '', doneYesNoList
        ? 'The goal was met, so no choices were listed in this round.'
        : 'No choices were listed in this round.'));
    }

    /* 3. What each model said */
    var fast = round.pick_fast;
    var careful = round.pick_careful;
    var posFast = orderByNode['pick_fast'];
    var posCareful = orderByNode['pick_careful'];
    var firstModelPos = null;
    if (typeof posFast === 'number') firstModelPos = posFast;
    if (typeof posCareful === 'number' && (firstModelPos === null || posCareful < firstModelPos)) firstModelPos = posCareful;
    var modelsLater = firstModelPos !== null ? firstModelPos > selPos : afterSelected();
    var modelBody = addSection(3, 'What each model said', {
      current: ev.node === 'pick_fast' || ev.node === 'pick_careful',
      later: modelsLater
    });
    var fastName = fast ? fast.data.model : 'd1-2B';
    var carefulName = careful ? careful.data.model : 'Qwen3.5-4B';
    if (!fast && !careful) {
      modelBody.appendChild(el('p', '', 'No model was asked in this round.'));
    } else {
      if (fast) {
        modelBody.appendChild(buildFastBlock(fast, choiceByNumber, ev.node === 'pick_fast', careful, carefulName));
      } else {
        modelBody.appendChild(el('p', 'model-note', fastName + ' was not asked in this round.'));
      }
      if (careful) {
        var carefulLater = !modelsLater && typeof posCareful === 'number' && posCareful > selPos;
        modelBody.appendChild(buildCarefulBlock(careful, choiceByNumber, ev.node === 'pick_careful', carefulLater, fast));
      } else if (fast) {
        modelBody.appendChild(el('p', 'model-note', fast.status === 'picked'
          ? carefulName + ' was not asked: d1-2B was sure enough.'
          : carefulName + ' was not asked in this round.'));
      }
    }

    /* 4. What was done */
    var actLater = round.act ? isLaterNode('act') : afterSelected();
    var doneBody = addSection(4, 'What was done', { current: ev.node === 'act', later: actLater });
    if (round.act) {
      var ad = round.act.data;
      var ap = el('p', '');
      ap.title = ad.text;
      ap.appendChild(el('span', 'act-kind', ad.kind));
      ap.appendChild(document.createTextNode(cleanActionText(ad.text)));
      doneBody.appendChild(ap);
      if (typeof ad.x === 'number' && typeof ad.y === 'number') {
        doneBody.appendChild(el('p', 'tap-line', 'Tap point: ' + ad.x + ', ' + ad.y + ' on the ' +
          (run.device ? run.device.width : 1080) + ' × ' + (run.device ? run.device.height : 2400) + ' screen.'));
      } else {
        doneBody.appendChild(el('p', 'tap-line', 'No tap point. This ' + ad.kind + ' is not a tap.'));
      }
      if (stale) {
        doneBody.appendChild(el('p', 'stale-inline-block wasted-inline', 'Wasted: chosen on the old page.'));
      }
    } else {
      var doneYesNoAct = round.done && round.done.status === 'yes';
      doneBody.appendChild(el('p', '', doneYesNoAct
        ? 'Nothing was done. The goal was met in this round, so the run stopped.'
        : 'Nothing was done in this round.'));
    }

    /* 5. What changed */
    var nextIsStale = !!(round.next && round.next.read && round.next.read.data.changed === false);
    var lastNodeName = maxPos >= 0 ? round.events[maxPos].ev.node : null;
    var changeLater = afterSelected() || lastNodeName === 'act';
    var changeBody = addSection(5, 'What changed', { stale: nextIsStale, later: changeLater });
    if (round.next) {
      var nextRead = round.next.read;
      if (!nextRead) {
        changeBody.appendChild(el('p', '', 'No read was recorded in round ' + round.next.round + '.'));
      } else if (nextRead.data.changed === false) {
        changeBody.appendChild(el('p', '', 'Round ' + round.next.round + ' read the screen again and still saw the old page. The new page had not opened yet.'));
        changeBody.appendChild(el('p', 'stale-inline-block', 'Round ' + round.next.round + ': ' + STALE_TEXT));
      } else {
        var n = Array.isArray(nextRead.data.texts) ? nextRead.data.texts.length : 0;
        changeBody.appendChild(el('p', '', 'Round ' + round.next.round + ' read the screen again and got the new page. It read ' +
          n + ' text ' + (n === 1 ? 'line' : 'lines') + '.'));
      }
    } else {
      var lastDoneYes = round.done && round.done.status === 'yes';
      if (lastDoneYes) {
        changeBody.appendChild(el('p', '', 'The goal was met. The run stopped after ' + run.result.steps + ' steps and ' + fmtMs(run.result.took_ms) + '.'));
      } else {
        changeBody.appendChild(el('p', '', 'This is the last round of the run.'));
      }
    }
  }

  function renderStage() {
    var run = getRun();
    var ev = run.events[state.eventIndex];
    var rounds = getRounds(run);
    var round = roundOf(run, ev.round);
    var stale = isStaleRound(round);
    markersByNumber = new Map();
    choiceItemsByNumber = new Map();
    pickRowsByNumber = new Map();
    renderPhone(run, round, ev, rounds, stale);
    renderDecisionHead(run, ev, round, rounds, stale);
    decisionScrollEl.scrollTop = 0;
    renderStory(run, round, ev, rounds, stale);
    var tail = el('div', 'story-tail');
    tail.style.height = Math.max(0, decisionScrollEl.clientHeight - 24) + 'px';
    storyEl.appendChild(tail);
    revealCurrentSection();
    renderOutline();
  }

  function revealCurrentSection() {
    var cur = storyEl.querySelector('.section.is-current');
    if (!cur) return;
    var s = decisionScrollEl.getBoundingClientRect();
    var c = cur.getBoundingClientRect();
    var delta = (c.top - s.top) - 10;
    if (Math.abs(delta) > 0.5) decisionScrollEl.scrollTop = Math.max(0, decisionScrollEl.scrollTop + delta);
  }

  function announce() {
    var run = getRun();
    var ev = run.events[state.eventIndex];
    var round = roundOf(run, ev.round);
    var parts = [];
    parts.push('Event ' + (state.eventIndex + 1) + ' of ' + run.events.length);
    parts.push('round ' + ev.round);
    parts.push(NODE_TITLES[ev.node] || ev.node);
    parts.push(statusWord(ev));
    if (isStaleRound(round)) parts.push('old page read');
    srStatusEl.textContent = parts.join(', ') + '.';
  }

  /* ---------- Timeline ---------- */

  function buildTrackLabels() {
    clear(trackLabelsEl);
    var spacer = el('div', 'tl-spacer');
    spacer.appendChild(el('div', 'tl-mini band', 'Rounds'));
    spacer.appendChild(el('div', 'tl-mini ruler', 'Time'));
    spacer.appendChild(el('div', 'tl-mini strip', 'Screens'));
    trackLabelsEl.appendChild(spacer);
    TRACKS.forEach(function (t) {
      var row = el('div', 'track-label n-' + t.node);
      row.appendChild(el('span', 'dot'));
      row.appendChild(el('span', '', t.label));
      trackLabelsEl.appendChild(row);
    });
  }

  function zoomFactor() { return Math.pow(ZOOM_BASE, state.zoomExp); }

  function getFitPxPerMs() {
    var total = getRun().result.took_ms || 1;
    var w = Math.max(80, timelineScrollEl.clientWidth - 1);
    return w / total;
  }

  function renderTimeline(opts) {
    opts = opts || {};
    var run = getRun();
    var rounds = getRounds(run);
    var total = run.result.took_ms || 1;
    var roundByNo = new Map();
    rounds.forEach(function (r) { roundByNo.set(r.round, r); });

    var oldPx = pxPerMs;
    var oldScroll = timelineScrollEl.scrollLeft;
    pxPerMs = getFitPxPerMs() * zoomFactor();
    var innerW = Math.max(1, total * pxPerMs);
    timelineInnerEl.style.width = innerW + 'px';

    zoomReadoutEl.textContent = state.zoomExp === 0 ? 'Fit' : (function () {
      var z = zoomFactor();
      var s = z.toFixed(2);
      s = s.replace(/0+$/, '').replace(/\.$/, '');
      return s + '×';
    })();
    zoomInBtn.disabled = state.zoomExp >= ZOOM_MAX_EXP;
    zoomOutBtn.disabled = state.zoomExp <= 0;
    staleLegendEl.hidden = !rounds.some(isStaleRound);

    clear(roundBandEl);
    clear(rulerEl);
    clear(filmstripEl);
    clear(tracksEl);
    clear(shadeLayerEl);

    var selectedRoundNo = run.events[state.eventIndex].round;

    /* Round band */
    rounds.forEach(function (r) {
      var left = r.start * pxPerMs;
      var width = Math.max(16, (r.end - r.start) * pxPerMs);
      if (left + width > innerW) left = Math.max(0, innerW - width);
      var stale = isStaleRound(r);
      var fullLabel = 'Round ' + r.round + (stale ? ' · old page' : '');
      var compact = width < (fullLabel.length * 6.1 + 14);
      var cell = el('button', 'round-cell' + (r.firstIndex === state.eventIndex ? ' selected' : '') + (stale ? ' stale' : '') + (compact ? ' compact' : ''));
      cell.type = 'button';
      cell.appendChild(el('span', 'rc-full', fullLabel));
      cell.appendChild(el('span', 'rc-short', 'R' + r.round + (stale ? ' old' : '')));
      cell.dataset.round = String(r.round);
      cell.style.left = left + 'px';
      cell.style.width = width + 'px';
      cell.title = stale ? 'Round ' + r.round + ': ' + STALE_TEXT : 'Round ' + r.round + '. Jump to this round.';
      cell.setAttribute('aria-label', 'Round ' + r.round + (stale ? ', old page read' : '') + '. Jump to this round.');
      cell.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      cell.addEventListener('click', function (e) { e.stopPropagation(); manualSelect(r.firstIndex); });
      roundBandEl.appendChild(cell);
    });

    /* Ruler */
    var totalSec = total / 1000;
    var candidates = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 30, 60];
    var step = candidates[candidates.length - 1];
    for (var ci = 0; ci < candidates.length; ci++) {
      if (candidates[ci] * 1000 * pxPerMs >= 58) { step = candidates[ci]; break; }
    }
    var minorDiv = 5;
    var minorOk = (step * 1000 * pxPerMs / minorDiv) >= 9;
    var majorCount = Math.floor(totalSec / step + 1e-9);
    var tIdx;
    for (tIdx = 0; tIdx <= majorCount; tIdx++) {
      var tSec = tIdx * step;
      var x = tSec * 1000 * pxPerMs;
      var major = el('span', 'tick major');
      major.style.left = x + 'px';
      rulerEl.appendChild(major);
      var labelText = (Math.abs(tSec - Math.round(tSec)) < 1e-9 ? String(Math.round(tSec)) : String(Math.round(tSec * 100) / 100)) + ' s';
      var lab = el('span', 'tick-label' + (tIdx === 0 ? ' first' : '') + (x > innerW - 20 ? ' last' : ''), labelText);
      lab.style.left = x + 'px';
      rulerEl.appendChild(lab);
      if (minorOk && tIdx < majorCount) {
        for (var mj = 1; mj < minorDiv; mj++) {
          var mt = (tIdx + mj / minorDiv) * step * 1000 * pxPerMs;
          if (mt > innerW) break;
          var minor = el('span', 'tick');
          minor.style.left = mt + 'px';
          rulerEl.appendChild(minor);
        }
      }
    }

    /* Film strip */
    rounds.forEach(function (r) {
      if (!r.read || !r.read.data || !r.read.data.picture) return;
      var stale = isStaleRound(r);
      var btn = el('button', 'film-btn' + (stale ? ' stale' : '') + (r.round === selectedRoundNo ? ' selected' : ''));
      btn.type = 'button';
      btn.dataset.round = String(r.round);
      var filmLeft = r.start * pxPerMs;
      var narrow = window.matchMedia && window.matchMedia('(max-width: 960px)').matches;
      var filmW = narrow ? 18 : 23;
      if (filmLeft + filmW > innerW) filmLeft = Math.max(0, innerW - filmW);
      btn.style.left = filmLeft + 'px';
      var img = document.createElement('img');
      img.src = pictureUrl(run, r.read.data.picture);
      img.alt = '';
      img.draggable = false;
      btn.appendChild(img);
      btn.title = 'Round ' + r.round + ' · ' + r.read.data.picture + (stale ? ' · old page read' : '');
      btn.setAttribute('aria-label', 'Round ' + r.round + ' picture ' + r.read.data.picture + (stale ? ', old page' : '') + '. Jump to the read event.');
      btn.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      btn.addEventListener('click', function (e) { e.stopPropagation(); manualSelect(r.readIndex); });
      filmstripEl.appendChild(btn);
    });

    /* Tracks and blocks */
    TRACKS.forEach(function (track) {
      var row = el('div', 'track n-' + track.node);
      row.dataset.node = track.node;
      run.events.forEach(function (ev, index) {
        if (ev.node !== track.node) return;
        var r = roundByNo.get(ev.round);
        var stale = isStaleRound(r);
        var left = ev.at_ms * pxPerMs;
        var width = Math.max(10, ev.took_ms * pxPerMs);
        if (left + width > innerW) left = Math.max(0, innerW - width);
        var cls = 'blk n-' + ev.node +
          (ev.status === 'unsure' ? ' unsure' : '') +
          (stale ? ' stale' : '') +
          (index === state.eventIndex ? ' selected' : '');
        var btn = el('button', cls);
        btn.type = 'button';
        btn.style.left = left + 'px';
        btn.style.width = width + 'px';
        btn.dataset.index = String(index);
        var tip = (NODE_TITLES[ev.node] || ev.node) + ' · round ' + ev.round + ' · ' + fmtMs(ev.took_ms) +
          ' at ' + fmtSec(ev.at_ms) + ' · ' + statusWord(ev);
        if (stale && ev.node === 'act') tip += ' · Wasted: chosen on the old page';
        btn.title = tip;
        btn.setAttribute('aria-label', tip);
        if (width >= 34) btn.appendChild(el('span', 'blk-text', fmtMs(ev.took_ms)));
        btn.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
        btn.addEventListener('click', function (e) { e.stopPropagation(); manualSelect(index); });
        row.appendChild(btn);
      });
      tracksEl.appendChild(row);
    });

    /* Round separators and stale shading */
    rounds.forEach(function (r, i) {
      var stale = isStaleRound(r);
      if (i === 0 && !stale) return;
      var shade = el('div', 'round-shade' + (stale ? ' stale' : ''));
      shade.style.left = (r.start * pxPerMs) + 'px';
      if (stale) shade.style.width = Math.max(1, (r.end - r.start) * pxPerMs) + 'px';
      shadeLayerEl.appendChild(shade);
    });

    /* Restore scroll on zoom, reset on run change */
    if (opts.resetScroll) {
      timelineScrollEl.scrollLeft = 0;
    } else if (opts.keepView && oldPx > 0) {
      var viewW = timelineScrollEl.clientWidth;
      var oldPlayX = state.playTime * oldPx;
      var target;
      if (oldPlayX >= oldScroll && oldPlayX <= oldScroll + viewW && viewW > 0) {
        /* keep the playhead at the same place in the visible timeline */
        var ratio = (oldPlayX - oldScroll) / viewW;
        target = state.playTime * pxPerMs - ratio * viewW;
      } else {
        var centerT = (oldScroll + viewW / 2) / oldPx;
        target = centerT * pxPerMs - viewW / 2;
      }
      timelineScrollEl.scrollLeft = Math.max(0, target);
    }

    positionPlayhead();
    updateTimeReadout();
    updatePlayButton();
  }

  function updateTimelineSelection() {
    var idxStr = String(state.eventIndex);
    var blocks = timelineInnerEl.querySelectorAll('.blk');
    for (var i = 0; i < blocks.length; i++) {
      blocks[i].classList.toggle('selected', blocks[i].dataset.index === idxStr);
    }
    var run = getRun();
    var roundNo = String(run.events[state.eventIndex].round);
    var cells = roundBandEl.querySelectorAll('.round-cell');
    for (var j = 0; j < cells.length; j++) {
      cells[j].classList.toggle('selected', cells[j].dataset.round === roundNo);
    }
    var films = filmstripEl.querySelectorAll('.film-btn');
    for (var k = 0; k < films.length; k++) {
      films[k].classList.toggle('selected', films[k].dataset.round === roundNo);
    }
  }

  function positionPlayhead() {
    var total = getRun().result.took_ms || 1;
    var t = Math.max(0, Math.min(total, state.playTime));
    var x = t * pxPerMs;
    var innerW = timelineInnerEl.clientWidth || 0;
    if (innerW > 2 && x > innerW - 2) x = innerW - 2;
    playheadEl.style.left = Math.max(0, x) + 'px';
  }

  function updateTimeReadout() {
    var total = getRun().result.took_ms;
    var t = Math.max(0, Math.min(total, state.playTime));
    timeReadoutEl.textContent = fmtSec(t) + ' / ' + fmtSec(total);
  }

  function ensurePlayheadVisible() {
    var x = state.playTime * pxPerMs;
    var viewLeft = timelineScrollEl.scrollLeft;
    var viewW = timelineScrollEl.clientWidth;
    if (x < viewLeft + 16) {
      timelineScrollEl.scrollLeft = Math.max(0, x - 24);
    } else if (x > viewLeft + viewW - 28) {
      timelineScrollEl.scrollLeft = Math.max(0, x - viewW * 0.3);
    }
  }

  /* ---------- Selection and playback ---------- */

  function selectEvent(index, opts) {
    opts = opts || {};
    var run = getRun();
    var max = run.events.length - 1;
    var idx = Math.max(0, Math.min(max, index | 0));
    state.eventIndex = idx;
    if (opts.setTime) {
      state.playTime = run.events[idx].at_ms;
      positionPlayhead();
      updateTimeReadout();
    }
    renderStage();
    updateTimelineSelection();
    updateHash();
    announce();
  }

  function manualSelect(index) {
    pausePlay();
    selectEvent(index, { setTime: true });
  }

  function updatePlayButton() {
    playBtn.textContent = state.playing ? 'Pause' : 'Play';
    playBtn.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
  }

  function startPlay() {
    if (state.compare) return;
    var run = getRun();
    var total = run.result.took_ms;
    if (state.playTime >= total - 0.5) state.playTime = 0;
    state.playing = true;
    playStartT = state.playTime;
    playWall = performance.now();
    if (rafId) cancelAnimationFrame(rafId);
    updatePlayButton();
    rafId = requestAnimationFrame(playTick);
  }

  function playTick(now) {
    if (!state.playing) return;
    rafId = 0;
    var run = getRun();
    var total = run.result.took_ms;
    var t = Math.min(total, playStartT + (now - playWall) * state.speed);
    state.playTime = t;
    positionPlayhead();
    updateTimeReadout();
    ensurePlayheadVisible();
    var idx = activeIndexAt(run, t);
    if (idx !== state.eventIndex) selectEvent(idx, {});
    if (t >= total) {
      pausePlay();
      return;
    }
    rafId = requestAnimationFrame(playTick);
  }

  function pausePlay() {
    state.playing = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    updatePlayButton();
  }

  function togglePlay() {
    if (state.playing) pausePlay();
    else startPlay();
  }

  function setSpeed(s) {
    if (state.speed === s) return;
    if (state.playing) {
      playStartT = state.playTime;
      playWall = performance.now();
    }
    state.speed = s;
    updateSpeedButtons();
  }

  function renderSpeedButtons() {
    clear(speedGroupEl);
    SPEEDS.forEach(function (s) {
      var btn = el('button', 'seg-btn', s + 'x');
      btn.type = 'button';
      btn.dataset.speed = String(s);
      btn.setAttribute('aria-label', s + ' times speed');
      btn.setAttribute('aria-pressed', state.speed === s ? 'true' : 'false');
      btn.addEventListener('click', function () { setSpeed(s); });
      speedGroupEl.appendChild(btn);
    });
  }

  function updateSpeedButtons() {
    var btns = speedGroupEl.querySelectorAll('.seg-btn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-pressed', Number(btns[i].dataset.speed) === state.speed ? 'true' : 'false');
    }
  }

  /* ---------- Scrub ---------- */

  function scrubTo(clientX) {
    var run = getRun();
    var total = run.result.took_ms;
    var rect = timelineInnerEl.getBoundingClientRect();
    var t = (clientX - rect.left) / pxPerMs;
    t = Math.max(0, Math.min(total, t));
    state.playTime = t;
    positionPlayhead();
    updateTimeReadout();
    var idx = activeIndexAt(run, t);
    if (idx !== state.eventIndex) selectEvent(idx, {});
  }

  function startScrub(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target && e.target.closest && e.target.closest('button')) return;
    e.preventDefault();
    pausePlay();
    function onMove(ev) { scrubTo(ev.clientX); }
    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    scrubTo(e.clientX);
  }

  /* ---------- Compare ---------- */

  function computeStats(run) {
    var rounds = getRounds(run);
    var readMs = 0, fastMs = 0, carefulMs = 0, actMs = 0, listMs = 0, doneMs = 0;
    run.events.forEach(function (ev) {
      if (ev.node === 'read') readMs += ev.took_ms;
      else if (ev.node === 'pick_fast') fastMs += ev.took_ms;
      else if (ev.node === 'pick_careful') carefulMs += ev.took_ms;
      else if (ev.node === 'act') actMs += ev.took_ms;
      else if (ev.node === 'list') listMs += ev.took_ms;
      else if (ev.node === 'done') doneMs += ev.took_ms;
    });
    var modelsMs = fastMs + carefulMs;
    var total = run.result.took_ms;
    var otherMs = Math.max(0, total - (readMs + modelsMs + actMs + listMs + doneMs));
    var wasted = [];
    rounds.forEach(function (r) {
      /* an action is wasted when the round's own read still saw the old page */
      if (r.act && isStaleRound(r)) {
        wasted.push({ round: r.round, act: r.act });
      }
    });
    return {
      rounds: rounds,
      readMs: readMs,
      fastMs: fastMs,
      carefulMs: carefulMs,
      modelsMs: modelsMs,
      actMs: actMs,
      listMs: listMs,
      doneMs: doneMs,
      otherMs: otherMs,
      checksMs: listMs + doneMs + otherMs,
      wasted: wasted,
      total: total,
      steps: run.result.steps
    };
  }

  function findFirstDifference(a, sa, b, sb) {
    var maxRounds = Math.max(sa.rounds.length, sb.rounds.length);
    var sameBefore = [];
    for (var i = 0; i < maxRounds; i++) {
      var ra = sa.rounds[i];
      var rb = sb.rounds[i];
      if (!ra || !rb) {
        return { round: i + 1, sameBefore: sameBefore, missing: true, aRound: ra || null, bRound: rb || null };
      }
      var ca = ra.read ? ra.read.data.changed : null;
      var cb = rb.read ? rb.read.data.changed : null;
      var actA = ra.act ? ra.act.data.text : null;
      var actB = rb.act ? rb.act.data.text : null;
      if (ca !== cb || actA !== actB) {
        return {
          round: ra.round,
          sameBefore: sameBefore,
          missing: false,
          aRound: ra,
          bRound: rb,
          ca: ca,
          cb: cb,
          actA: actA,
          actB: actB
        };
      }
      sameBefore.push({ round: ra.round, actA: actA, actB: actB });
    }
    return null;
  }

  function timingNoteFor(a, sa, b, sb) {
    var ra = sa.rounds[0];
    var rb = sb.rounds[0];
    if (!ra || !rb || !ra.read || !rb.read) return '';
    var ta = ra.read.took_ms;
    var tb = rb.read.took_ms;
    if (ta === tb) return '';
    function readsPhrase(n) { return n + (n === 1 ? ' read' : ' reads'); }
    return 'Timing already differed in round ' + ra.round + ': reading took ' + fmtMs(ta) + ' in ' + a.id +
      ' (' + readsPhrase(ra.read.data.reads) + ') and ' + fmtMs(tb) + ' in ' + b.id +
      ' (' + readsPhrase(rb.read.data.reads) + ').';
  }

  function metricRow(label, valueText, pctText, subText) {
    var tr = el('tr', '');
    var th = el('th', '', label);
    th.scope = 'row';
    var td = el('td', '');
    td.appendChild(el('span', 'num', valueText));
    if (pctText) td.appendChild(el('span', 'cc-pct', pctText));
    if (subText) td.appendChild(el('span', 'cc-subrow', subText));
    tr.appendChild(th);
    tr.appendChild(td);
    return tr;
  }

  function buildCompareCard(run, stats) {
    var card = el('article', 'compare-card');
    var head = el('div', 'cc-head');
    head.appendChild(el('h3', 'cc-id', run.id));
    head.appendChild(el('span', 'chip ok', capitalize(run.result.state)));
    card.appendChild(head);
    card.appendChild(el('div', 'cc-result', capitalize(run.result.state) + ' in ' + run.result.steps + ' steps and ' + fmtMs(run.result.took_ms) + '.'));
    var settingsSummary = runSettingsSummary(run);
    if (settingsSummary) card.appendChild(el('div', 'cc-sub', 'Settings: ' + settingsSummary));
    card.appendChild(el('div', 'cc-sub', 'Recorded ' + run.recorded + ' on ' + run.device.name + '.'));
    card.appendChild(el('div', 'cc-single', 'One recorded run. This column is not an average.'));

    var total = stats.total || 1;
    var bar = el('div', 'stack-bar');
    bar.setAttribute('aria-hidden', 'true');
    [
      { cls: 'seg-read', ms: stats.readMs, label: 'Reading' },
      { cls: 'seg-models', ms: stats.modelsMs, label: 'In models' },
      { cls: 'seg-act', ms: stats.actMs, label: 'Acting' },
      { cls: 'seg-rest', ms: stats.checksMs, label: 'Other pieces and gaps' }
    ].forEach(function (seg) {
      if (seg.ms <= 0) return;
      var d = el('div', 'stack-seg ' + seg.cls);
      d.style.width = (seg.ms / total * 100) + '%';
      d.title = seg.label + ': ' + fmtMs(seg.ms) + ' (' + fmtShare(seg.ms, stats.total) + ')';
      bar.appendChild(d);
    });
    card.appendChild(bar);

    var legend = el('div', 'stack-legend');
    [
      ['seg-read', 'Reading'],
      ['seg-models', 'Models'],
      ['seg-act', 'Acting'],
      ['seg-rest', 'Other']
    ].forEach(function (item) {
      var s = el('span', '');
      s.appendChild(el('span', 'sq ' + item[0]));
      s.appendChild(document.createTextNode(item[1]));
      legend.appendChild(s);
    });
    card.appendChild(legend);

    var table = el('table', 'cc-table');
    var tbody = el('tbody', '');
    tbody.appendChild(metricRow('Steps', String(stats.steps)));
    tbody.appendChild(metricRow('Total time', fmtMs(stats.total)));
    tbody.appendChild(metricRow('Reading', fmtMs(stats.readMs), fmtShare(stats.readMs, stats.total)));
    tbody.appendChild(metricRow('In models', fmtMs(stats.modelsMs), fmtShare(stats.modelsMs, stats.total),
      'd1-2B ' + fmtMs(stats.fastMs) + ' · Qwen3.5-4B ' + fmtMs(stats.carefulMs)));
    tbody.appendChild(metricRow('Acting', fmtMs(stats.actMs), fmtShare(stats.actMs, stats.total)));
    tbody.appendChild(metricRow('Other pieces and gaps', fmtMs(stats.checksMs), fmtShare(stats.checksMs, stats.total)));

    var wtr = el('tr', '');
    var wth = el('th', '', 'Wasted: chosen on the old page');
    wth.scope = 'row';
    var wtd = el('td', '');
    wtd.appendChild(el('span', 'num', String(stats.wasted.length)));
    if (stats.wasted.length === 0) {
      wtd.appendChild(el('div', 'cc-wasted-none', 'No action was chosen on an old page.'));
    } else {
      var ul = el('ul', 'cc-wasted-list');
      stats.wasted.forEach(function (w) {
        var li = el('li', 'cc-wasted-item');
        li.title = 'Wasted: chosen on the old page. ' + w.act.data.text;
        li.appendChild(el('span', 'wasted-round', 'Round ' + w.round));
        li.appendChild(document.createTextNode(cleanActionText(w.act.data.text) + '. The screen was still the old page when this choice was made.'));
        ul.appendChild(li);
      });
      wtd.appendChild(ul);
    }
    wtr.appendChild(wth);
    wtr.appendChild(wtd);
    tbody.appendChild(wtr);

    table.appendChild(tbody);
    card.appendChild(table);

    var actions = el('div', 'cc-actions');
    var openBtn = el('button', 'btn', 'Open in single view');
    openBtn.type = 'button';
    openBtn.addEventListener('click', function () { openRun(run.id, 0); });
    actions.appendChild(openBtn);
    card.appendChild(actions);
    return card;
  }

  function defaultComparePair() {
    var groups = new Map();
    RUNS.forEach(function (r) {
      var goal = r.task && r.task.goal ? r.task.goal : '';
      if (!groups.has(goal)) groups.set(goal, []);
      groups.get(goal).push(r);
    });
    var pair = null;
    groups.forEach(function (list) {
      if (!pair && list.length >= 2) pair = list.slice(0, 2);
    });
    return pair;
  }

  function resolveComparePair(ids) {
    if (!Array.isArray(ids) || ids.length !== 2) return null;
    if (!runById.has(ids[0]) || !runById.has(ids[1]) || ids[0] === ids[1]) return null;
    var a = runById.get(ids[0]);
    var b = runById.get(ids[1]);
    var ga = a.task && a.task.goal ? a.task.goal : '';
    var gb = b.task && b.task.goal ? b.task.goal : '';
    if (ga !== gb) return null;
    return [a, b];
  }

  function renderCompare() {
    clear(compareViewEl);
    var pair = resolveComparePair(state.comparePair || []) || defaultComparePair();

    var head = el('div', 'compare-head');
    head.appendChild(el('h2', '', 'Compare runs with the same goal'));
    if (!pair) {
      head.appendChild(el('p', 'compare-note', 'No two runs share the same goal.'));
      compareViewEl.appendChild(head);
      return;
    }
    state.comparePair = [pair[0].id, pair[1].id];
    var a = pair[0];
    var b = pair[1];
    head.appendChild(el('p', 'compare-goal', 'Goal: ' + a.task.goal));
    head.appendChild(el('p', 'compare-note', 'Each column is one single recorded run. These numbers describe two runs, not an average. "Wasted: chosen on the old page" marks an action made in a round whose own read still saw the old page.'));
    compareViewEl.appendChild(head);

    var sa = computeStats(a);
    var sb = computeStats(b);
    var grid = el('div', 'compare-grid');
    grid.appendChild(buildCompareCard(a, sa));
    grid.appendChild(buildCompareCard(b, sb));
    compareViewEl.appendChild(grid);

    var diff = findFirstDifference(a, sa, b, sb);
    var diffCard = el('section', 'diff-card');
    diffCard.appendChild(el('h3', '', 'Where they first differ'));
    if (!diff) {
      diffCard.appendChild(el('p', 'diff-round', 'Both runs took the same steps and read the screen the same way.'));
    } else if (diff.missing) {
      diffCard.appendChild(el('p', 'diff-round', 'Round ' + diff.round + ' exists in only one of the two runs.'));
    } else {
      diffCard.appendChild(el('p', 'diff-round', 'Round ' + diff.round + ' is the first round where their choices differ.'));
      var cols = el('div', 'diff-cols');
      [
        { run: a, changed: diff.ca, act: diff.actA },
        { run: b, changed: diff.cb, act: diff.actB }
      ].forEach(function (side) {
        var col = el('div', 'diff-col');
        col.appendChild(el('span', 'diff-col-id', side.run.id));
        if (side.changed === null) {
          col.appendChild(el('p', '', 'No read was recorded in this round.'));
        } else if (side.changed) {
          col.appendChild(el('p', '', 'Got the new page.'));
        } else {
          col.appendChild(el('p', 'diff-old', 'Still saw the old page.'));
        }
        var actP = el('p', '', side.act ? 'Then: ' + cleanActionText(side.act) : 'No action followed.');
        if (side.act) actP.title = side.act;
        col.appendChild(actP);
        cols.appendChild(col);
      });
      diffCard.appendChild(cols);
      if (diff.sameBefore.length) {
        var sameText = diff.sameBefore.map(function (s) {
          return 'Round ' + s.round + ': ' + (s.actA ? cleanActionText(s.actA) : 'no action');
        }).join(' · ');
        var sameRaw = diff.sameBefore.map(function (s) {
          return 'Round ' + s.round + ': ' + (s.actA ? s.actA : 'no action');
        }).join(' · ');
        var sameP = el('p', 'diff-same');
        sameP.title = sameRaw + '.';
        sameP.appendChild(el('strong', '', 'Same before round ' + diff.round + ': '));
        sameP.appendChild(document.createTextNode(sameText + '.'));
        diffCard.appendChild(sameP);
      }
    }
    var timing = timingNoteFor(a, sa, b, sb);
    if (timing) diffCard.appendChild(el('p', 'diff-timing', timing));
    compareViewEl.appendChild(diffCard);
  }

  /* ---------- Navigation ---------- */

  function setCompareUi() {
    compareToggleBtn.setAttribute('aria-pressed', state.compare ? 'true' : 'false');
    compareToggleBtn.textContent = state.compare ? 'Close compare' : 'Compare runs';
    singleViewEl.hidden = state.compare;
    compareViewEl.hidden = !state.compare;
    appEl.classList.toggle('is-compare', state.compare);
  }

  function setCompare(on) {
    var next = !!on;
    if (state.compare === next) return;
    pausePlay();
    if (next) {
      var pair = defaultComparePair();
      if (!pair) return;
      state.comparePair = [pair[0].id, pair[1].id];
    }
    state.compare = next;
    setCompareUi();
    renderTabs();
    if (next) {
      renderCompare();
    } else {
      renderStage();
      renderTimeline({ keepView: true });
      positionPlayhead();
      updateTimeReadout();
      updatePlayButton();
    }
    updateHash();
  }

  function openRun(id, eventIdx) {
    if (!runById.has(id)) return;
    pausePlay();
    var runChanged = state.runId !== id;
    state.runId = id;
    if (state.compare) {
      state.compare = false;
      state.comparePair = [];
      setCompareUi();
    }
    var run = getRun();
    var idx = (typeof eventIdx === 'number' && Number.isFinite(eventIdx)) ? Math.floor(eventIdx) : 0;
    idx = Math.max(0, Math.min(run.events.length - 1, idx));
    state.eventIndex = idx;
    state.playTime = run.events[idx].at_ms;
    renderTabs();
    renderStage();
    renderTimeline({ resetScroll: runChanged });
    positionPlayhead();
    updateTimeReadout();
    updatePlayButton();
    updateHash();
    announce();
  }

  function stepRun(dir) {
    if (!RUNS.length) return;
    var i = 0;
    for (var k = 0; k < RUNS.length; k++) if (RUNS[k].id === state.runId) i = k;
    var next = (i + dir + RUNS.length) % RUNS.length;
    openRun(RUNS[next].id, 0);
  }

  function compareIdsFromHash(value) {
    return String(value || '').split(',').map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 0; });
  }

  function onHashChange() {
    cancelPendingHash();
    var h = parseHash();
    var theme = h.theme === 'light' ? 'light' : 'dark';
    if (theme !== state.theme) applyTheme(theme);
    if (Object.prototype.hasOwnProperty.call(h, 'compare')) {
      var pair = resolveComparePair(compareIdsFromHash(h.compare)) || defaultComparePair();
      if (pair) {
        pausePlay();
        state.compare = true;
        state.comparePair = [pair[0].id, pair[1].id];
        setCompareUi();
        renderTabs();
        renderCompare();
        updateHash();
        return;
      }
      state.compare = false;
      state.comparePair = [];
      setCompareUi();
      renderTabs();
    }
    var id = (h.run && runById.has(h.run)) ? h.run : state.runId;
    var run = runById.get(id) || getRun();
    var idx = parseInt(h.event, 10);
    if (!Number.isFinite(idx) || idx < 0 || idx >= run.events.length) idx = 0;
    if (id !== state.runId || state.compare) {
      openRun(id, idx);
    } else if (idx !== state.eventIndex) {
      pausePlay();
      selectEvent(idx, { setTime: true });
    } else {
      updateHash();
    }
  }

  /* ---------- Events ---------- */

  function onKeyDown(e) {
    if (e.defaultPrevented) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var t = e.target;
    var tag = t && t.tagName ? t.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable)) return;
    var key = e.key;
    if (key === ' ' || key === 'Spacebar') {
      e.preventDefault();
      if (!e.repeat) togglePlay();
      return;
    }
    if (key === 'ArrowLeft') {
      e.preventDefault();
      if (!state.compare) manualSelect(state.eventIndex - 1);
      return;
    }
    if (key === 'ArrowRight') {
      e.preventDefault();
      if (!state.compare) manualSelect(state.eventIndex + 1);
      return;
    }
    if (key === 'ArrowUp') {
      e.preventDefault();
      if (!state.compare) stepRun(-1);
      return;
    }
    if (key === 'ArrowDown') {
      e.preventDefault();
      if (!state.compare) stepRun(1);
      return;
    }
    if (key === 'Escape' && state.compare) {
      e.preventDefault();
      setCompare(false);
      return;
    }
    if (key === 'Home' && !state.compare) {
      e.preventDefault();
      manualSelect(0);
      return;
    }
    if (key === 'End' && !state.compare) {
      e.preventDefault();
      manualSelect(getRun().events.length - 1);
    }
  }

  function bindEvents() {
    window.addEventListener('keydown', onKeyDown);

    themeToggleBtn.addEventListener('click', function () {
      applyTheme(state.theme === 'light' ? 'dark' : 'light');
      updateHash();
    });

    compareToggleBtn.addEventListener('click', function () {
      setCompare(!state.compare);
    });

    playBtn.addEventListener('click', togglePlay);

    zoomInBtn.addEventListener('click', function () {
      if (state.zoomExp < ZOOM_MAX_EXP) {
        state.zoomExp += 1;
        renderTimeline({ keepView: true });
      }
    });
    zoomOutBtn.addEventListener('click', function () {
      if (state.zoomExp > 0) {
        state.zoomExp -= 1;
        renderTimeline({ keepView: true });
      }
    });

    rulerEl.addEventListener('pointerdown', startScrub);
    roundBandEl.addEventListener('pointerdown', startScrub);
    filmstripEl.addEventListener('pointerdown', startScrub);
    playheadGripEl.addEventListener('pointerdown', startScrub);
    tracksEl.addEventListener('pointerdown', startScrub);

    window.addEventListener('resize', function () {
      if (state.compare) return;
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        resizeTimer = 0;
        if (!state.compare) renderTimeline({ keepView: true });
      }, 80);
    });

  }

  /* ---------- Start ---------- */

  function init() {
    if (!FLOW || !FLOW.root || !RUNS.length || !RUNS[0].events) {
      appEl.textContent = 'The flow or run data could not be loaded. Check that ../data.js exists.';
      return;
    }
    if (FLOW.title) flowTitleEl.textContent = FLOW.title;
    renderAlwaysOn();
    renderLaterTools();
    renderSpeedButtons();
    buildTrackLabels();
    bindEvents();

    var h = parseHash();
    applyTheme(h.theme === 'light' ? 'light' : 'dark');
    var run = RUNS[0];
    if (h.run && runById.has(h.run)) run = runById.get(h.run);
    state.runId = run.id;
    var idx = parseInt(h.event, 10);
    if (!Number.isFinite(idx) || idx < 0 || idx >= run.events.length) idx = 0;
    state.eventIndex = idx;
    state.playTime = run.events[idx].at_ms;
    state.compare = false;
    state.comparePair = [];
    setCompareUi();
    renderTabs();
    renderStage();
    renderTimeline({ resetScroll: false });
    positionPlayhead();
    updateTimeReadout();
    updatePlayButton();
    if (Object.prototype.hasOwnProperty.call(h, 'compare')) {
      var pair = resolveComparePair(compareIdsFromHash(h.compare)) || defaultComparePair();
      if (pair) {
        state.compare = true;
        state.comparePair = [pair[0].id, pair[1].id];
        setCompareUi();
        renderTabs();
        renderCompare();
      }
    }
    updateHash();

    window.addEventListener('hashchange', onHashChange);
  }

  init();
})();
