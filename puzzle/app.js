/* Puzzle Hub — Хранитель Маяка. Три головоломки, без сборки. */
(function () {
  "use strict";

  // ---------- Telegram SDK ----------
  var tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
  try {
    if (tg) {
      tg.ready();
      tg.expand();
      if (tg.setHeaderColor) tg.setHeaderColor("#0b1020");
      if (tg.setBackgroundColor) tg.setBackgroundColor("#0b1020");
    }
  } catch (e) { /* вне Telegram просто работаем дальше */ }

  function haptic(kind) {
    try { if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred(kind || "light"); } catch (e) {}
  }
  function notifySuccess() {
    try { if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred("success"); } catch (e) {}
  }
  function notifyError() {
    try { if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred("error"); } catch (e) {}
  }

  // Витрина — статический хостинг без бэкенда: запрос авторизации к серверу
  // отключён, чтобы не сыпать 404 в консоль. Прогресс хранится локально
  // (localStorage, ключи puzzlehub:*) и в облаке Telegram — см. loadNum/saveNum.

  // ---------- storage ----------
  var LS = "puzzlehub:";
  function loadNum(key, fallback) {
    try {
      var v = localStorage.getItem(LS + key);
      var n = v === null ? NaN : parseInt(v, 10);
      return isNaN(n) ? fallback : n;
    } catch (e) { return fallback; }
  }
  function saveNum(key, val) {
    try { localStorage.setItem(LS + key, String(val)); } catch (e) {}
    try {
      // Как в hub.js: вне Telegram (SDK 6.0) CloudStorage недоступен и ругается в консоль.
      if (tg && tg.CloudStorage && (!tg.isVersionAtLeast || tg.isVersionAtLeast("6.9"))) {
        tg.CloudStorage.setItem(LS + key, String(val), function () {});
      }
    } catch (e) {}
  }

  var app = document.getElementById("app");

  // ---------- router ----------
  var view = "hub";
  function show(v) {
    if (view === "echo") {
      clearEchoTimers();
      echoRun.phase = "idle";
    }
    view = v;
    render();
    try { window.scrollTo(0, 0); } catch (e) {}
  }
  function render() {
    if (view === "hub") renderHub();
    else if (view === "light") renderLight();
    else if (view === "flow") renderFlow();
    else if (view === "echo") renderEcho();
  }

  // ---------- общие куски разметки ----------
  var ICONS = {
    light: '<svg viewBox="0 0 24 24" fill="none" stroke="#fcd34d" stroke-width="1.8" stroke-linecap="round"><circle cx="6" cy="18" r="2.4"/><path d="M8 16 L17 7"/><path d="M15 4 L20 9"/></svg>',
    flow: '<svg viewBox="0 0 24 24" fill="none" stroke="#67e8f9" stroke-width="1.8" stroke-linecap="round"><circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M7 6 C 12 6, 12 18, 12 18 M17 6 C 13 8, 12.5 14, 12 16.2"/></svg>',
    echo: '<svg viewBox="0 0 24 24" fill="none" stroke="#c4b5fd" stroke-width="1.8" stroke-linecap="round"><circle cx="5" cy="12" r="2"/><path d="M10 8 C 12 10, 12 14, 10 16 M14.5 6 C 18 9.5, 18 14.5, 14.5 18"/></svg>'
  };

  function gameHeader(title, subtitle, right) {
    return '' +
      '<div class="ghead">' +
        '<button class="back-btn" data-back="1">&#8592; Хаб</button>' +
        '<div class="ghead-title"><b>' + title + '</b><span>' + subtitle + '</span></div>' +
        '<div class="ghead-right">' + right + '</div>' +
      '</div>';
  }
  function bindHeader() {
    var b = app.querySelector("[data-back]");
    if (b) b.addEventListener("click", function () { haptic(); show("hub"); });
  }

  function winOverlayHTML(title, lines, nextLabel, withReplay) {
    return '' +
      '<div class="overlay"><div class="modal">' +
        '<h3>' + title + '</h3>' +
        '<div class="m-lines">' + lines.join("<br>") + '</div>' +
        '<button class="primary-btn" data-next="1">' + nextLabel + '</button>' +
        (withReplay ? '<button class="ghost-btn" data-replay="1">Пройти заново</button>' : '') +
      '</div></div>';
  }

  // ==================================================================
  // ХАБ
  // ==================================================================
  var GAMES = [
    { id: "light", title: "Луч", tag: "Логика", desc: "Поверни зеркала старой оптики и зажги фонари острова.", cls: "card-amber" },
    { id: "flow", title: "Потоки", tag: "Заливка", desc: "Соедини парные руны и верни энергию архипелагу.", cls: "card-cyan" },
    { id: "echo", title: "Эхо", tag: "Память", desc: "Повтори мелодию пещеры и верни ей голоса острова.", cls: "card-violet" }
  ];

  function renderHub() {
    var prog = {
      light: "Пройдено уровней: " + loadNum("light", 0),
      flow: "Пройдено уровней: " + loadNum("flow", 0),
      echo: "Рекорд: " + loadNum("echo", 0)
    };
    var cards = GAMES.map(function (g) {
      return '' +
        '<button class="card ' + g.cls + '" data-game="' + g.id + '">' +
          '<div class="card-ic">' + ICONS[g.id] + '</div>' +
          '<div class="card-body">' +
            '<div class="card-top"><span class="card-title">' + g.title + '</span><span class="card-tag">' + g.tag + '</span></div>' +
            '<div class="card-desc">' + g.desc + '</div>' +
            '<div class="card-prog">' + prog[g.id] + '</div>' +
          '</div>' +
        '</button>';
    }).join("");
    app.innerHTML =
      '<div class="hub-hero">' +
        '<div class="hub-kicker">Хранитель Маяка</div>' +
        '<h1>Puzzle Hub</h1>' +
        '<p>Туман съел архипелаг. Три способа вернуть его:<br>свет, энергия и память.</p>' +
      '</div>' +
      '<div class="cards">' + cards + '</div>' +
      '<div class="note">Прогресс сохраняется на устройстве и в облаке Telegram.</div>';
    Array.prototype.forEach.call(app.querySelectorAll("[data-game]"), function (btn) {
      btn.addEventListener("click", function () { haptic(); show(btn.getAttribute("data-game")); });
    });
  }

  // ==================================================================
  // ИГРА 1: ЛУЧ (зеркала и луч)
  // ==================================================================
  var DVEC = [[-1, 0], [0, 1], [1, 0], [0, -1]]; // вверх, вправо, вниз, влево
  var SL = { 0: 1, 1: 0, 2: 3, 3: 2 }; // зеркало "/"
  var BK = { 0: 3, 1: 2, 2: 1, 3: 0 }; // зеркало "\"

  var LIGHT_LEVELS = [
    {
      size: 6,
      grid: ["......", "E.../.", "......", "......", ".T../.", "......"],
      emitters: [{ r: 1, c: 0, dir: 1 }]
    },
    {
      size: 6,
      grid: ["E.../.", "......", "....T.", "......", "..T./.", "......"],
      emitters: [{ r: 0, c: 0, dir: 1 }]
    },
    {
      size: 7,
      grid: ["E..T../", ".#.....", ".../T.\\" , ".......", "E.....T", "..#....", "....#.."],
      emitters: [{ r: 0, c: 0, dir: 1 }, { r: 4, c: 0, dir: 1 }]
    }
  ];

  // Сетка первого уровня копируется сразу: без этого renderLight() при первом
  // входе в «Луч» падал на пустом grid (исправлено в копии для витрины).
  var lightState = { idx: 0, grid: LIGHT_LEVELS[0].grid.slice(), moves: 0, won: false, allDone: false };

  function traceLight(size, grid, emitters) {
    var lit = {};
    var segs = [];
    var seen = {};
    for (var e = 0; e < emitters.length; e++) {
      var em = emitters[e];
      var r = em.r, c = em.c, dir = em.dir;
      for (var step = 0; step < 400; step++) {
        var nr = r + DVEC[dir][0], nc = c + DVEC[dir][1];
        if (nr < 0 || nc < 0 || nr >= size || nc >= size) break;
        var key = nr + "," + nc + "," + dir;
        if (seen[key]) break;
        seen[key] = 1;
        var ch = grid[nr].charAt(nc);
        if (ch === "#") break;
        lit[nr * size + nc] = 1;
        segs.push({ x1: (c + 0.5) * 100, y1: (r + 0.5) * 100, x2: (nc + 0.5) * 100, y2: (nr + 0.5) * 100 });
        r = nr; c = nc;
        if (ch === "/") dir = SL[dir];
        else if (ch === "\\") dir = BK[dir];
      }
    }
    return { lit: lit, segs: segs };
  }

  function lightTargets(lv) {
    var res = [];
    for (var r = 0; r < lv.size; r++)
      for (var c = 0; c < lv.size; c++)
        if (lv.grid[r].charAt(c) === "T") res.push(r * lv.size + c);
    return res;
  }

  function lightCellHTML(lv, r, c, ch, isLit) {
    var inner;
    if (ch === "#") inner = '<div class="cell-wall"></div>';
    else if (ch === "E") {
      var em = null;
      for (var i = 0; i < lv.emitters.length; i++)
        if (lv.emitters[i].r === r && lv.emitters[i].c === c) em = lv.emitters[i];
      inner = '<div class="emitter"><i><svg viewBox="0 0 24 24" style="transform:rotate(' + (em.dir * 90) + 'deg)" fill="currentColor"><path d="M12 4 L19 18 L12 14.5 L5 18 Z"/></svg></i></div>';
    } else if (ch === "/" || ch === "\\") {
      inner = '<button class="mirror" data-r="' + r + '" data-c="' + c + '">' + (ch === "/" ? "/" : "\\") + '</button>';
    } else if (ch === "T") {
      inner = '<div class="lamp ' + (isLit ? "lit" : "") + '"></div>';
    } else {
      inner = '<div class="cell-empty"></div>';
    }
    return '<div class="cell">' + inner + '</div>';
  }

  function renderLight() {
    var lv = LIGHT_LEVELS[lightState.idx];
    var res = traceLight(lv.size, lightState.grid, lv.emitters);
    var cells = "";
    for (var r = 0; r < lv.size; r++)
      for (var c = 0; c < lv.size; c++)
        cells += lightCellHTML(lv, r, c, lightState.grid[r].charAt(c), !!res.lit[r * lv.size + c]);
    var lines = res.segs.map(function (s) {
      return '<g><line x1="' + s.x1 + '" y1="' + s.y1 + '" x2="' + s.x2 + '" y2="' + s.y2 + '" stroke="rgba(255,180,84,0.18)" stroke-width="30" stroke-linecap="round"/>' +
        '<line x1="' + s.x1 + '" y1="' + s.y1 + '" x2="' + s.x2 + '" y2="' + s.y2 + '" stroke="#ffca7a" stroke-width="10" stroke-linecap="round"/></g>';
    }).join("");

    var overlay = "";
    if (lightState.won) {
      var last = lightState.idx + 1 >= LIGHT_LEVELS.length;
      overlay = winOverlayHTML(
        "Фонари зажглись",
        ["Ходов: " + lightState.moves, last ? "Это был последний уровень" : "Остров просыпается"],
        last ? "Завершить" : "Следующий уровень",
        true
      );
    }

    app.innerHTML =
      gameHeader("Луч", "Уровень " + (lightState.idx + 1) + " из " + LIGHT_LEVELS.length, "Ходы: " + lightState.moves) +
      '<p class="hint">Тапни по зеркалу, чтобы повернуть его. Луч должен пройти через все фонари.</p>' +
      '<div class="board-wrap"><div class="board light-board" style="grid-template-columns:repeat(' + lv.size + ',1fr)">' +
        cells +
        '<svg class="beam" viewBox="0 0 ' + (lv.size * 100) + ' ' + (lv.size * 100) + '" preserveAspectRatio="none">' + lines + '</svg>' +
        overlay +
      '</div></div>' +
      (lightState.allDone ? '<div class="scene-note amber">Все уровни пройдены. Дальше подключаются дневные уровни, которые сервер собирает из сида даты.</div>' : "");

    bindHeader();
    Array.prototype.forEach.call(app.querySelectorAll(".mirror"), function (btn) {
      btn.addEventListener("click", function () {
        lightRotate(parseInt(btn.getAttribute("data-r"), 10), parseInt(btn.getAttribute("data-c"), 10));
      });
    });
    var next = app.querySelector("[data-next]");
    if (next) next.addEventListener("click", lightNext);
    var replay = app.querySelector("[data-replay]");
    if (replay) replay.addEventListener("click", function () { lightState.won = false; renderLight(); });
  }

  function lightRotate(r, c) {
    if (lightState.won) return;
    var row = lightState.grid[r];
    lightState.grid[r] = row.slice(0, c) + (row.charAt(c) === "/" ? "\\" : "/") + row.slice(c + 1);
    lightState.moves++;
    haptic();
    var lv = LIGHT_LEVELS[lightState.idx];
    var res = traceLight(lv.size, lightState.grid, lv.emitters);
    var targets = lightTargets(lv);
    var all = true;
    for (var i = 0; i < targets.length; i++) if (!res.lit[targets[i]]) { all = false; break; }
    if (all) {
      lightState.won = true;
      notifySuccess();
      var done = loadNum("light", 0);
      if (lightState.idx + 1 > done) saveNum("light", lightState.idx + 1);
    }
    renderLight();
  }

  function lightNext() {
    if (lightState.idx + 1 < LIGHT_LEVELS.length) {
      lightState.idx++;
      lightState.won = false;
      lightState.grid = LIGHT_LEVELS[lightState.idx].grid.slice();
      lightState.moves = 0;
    } else {
      lightState.won = false;
      lightState.allDone = true;
    }
    renderLight();
  }

  // ==================================================================
  // ИГРА 2: ПОТОКИ (заливка)
  // ==================================================================
  var FLOW_COLORS = ["#34d399", "#f97316", "#a78bfa", "#22d3ee", "#f472b6"];

  function serpentine(size) {
    var cells = [];
    for (var r = 0; r < size; r++)
      for (var k = 0; k < size; k++)
        cells.push(r * size + (r % 2 === 0 ? k : size - 1 - k));
    return cells;
  }

  var FLOW_LEVELS = [
    { size: 5, segments: [[0, 7, 0], [8, 16, 1], [17, 24, 2]] },
    { size: 6, segments: [[0, 8, 0], [9, 17, 1], [18, 26, 2], [27, 35, 3]] },
    { size: 6, segments: [[0, 6, 0], [7, 13, 1], [14, 20, 2], [21, 27, 3], [28, 35, 4]] }
  ];

  var flowState = null; // { cellColor: [], paths: [][] }
  var flowRun = { idx: 0, won: false, allDone: false, active: null };

  function endpointOf(level, idx) {
    for (var i = 0; i < level.segments.length; i++) {
      var s = level.segments[i];
      if (idx === s[0] || idx === s[1]) return s[2];
    }
    return null;
  }

  function makeFlowState(level) {
    var cellColor = [];
    var paths = [];
    for (var i = 0; i < level.size * level.size; i++) cellColor.push(null);
    for (var j = 0; j < level.segments.length; j++) {
      var s = level.segments[j];
      cellColor[s[0]] = s[2];
      cellColor[s[1]] = s[2];
      paths[s[2]] = [s[0]];
    }
    return { cellColor: cellColor, paths: paths };
  }

  function applyPaint(level, st, ci, idx) {
    var size = level.size;
    var cellColor = st.cellColor.slice();
    var paths = st.paths.map(function (p) { return p.slice(); });
    var path = paths[ci];
    var last = path[path.length - 1];
    if (idx === last) return st;
    function adj(a, b) {
      return Math.abs(Math.floor(a / size) - Math.floor(b / size)) + Math.abs((a % size) - (b % size)) === 1;
    }
    function segEnds(color) {
      for (var i = 0; i < level.segments.length; i++)
        if (level.segments[i][2] === color) return [level.segments[i][0], level.segments[i][1]];
      return null;
    }
    var pos = path.indexOf(idx);
    if (pos >= 0) { // откат по своему пути
      var ends = segEnds(ci);
      for (var k = pos + 1; k < path.length; k++)
        if (path[k] !== ends[0] && path[k] !== ends[1]) cellColor[path[k]] = null;
      paths[ci] = path.slice(0, pos + 1);
      return { cellColor: cellColor, paths: paths };
    }
    if (!adj(last, idx)) return st;
    var epColor = endpointOf(level, idx);
    if (epColor !== null && epColor !== ci) return st; // чужие концы трогать нельзя
    var occupant = cellColor[idx];
    if (occupant !== null && occupant !== undefined && occupant !== ci) { // стираем чужой поток
      var oends = segEnds(occupant);
      var opath = paths[occupant];
      for (var m = 0; m < opath.length; m++)
        if (opath[m] !== oends[0] && opath[m] !== oends[1]) cellColor[opath[m]] = null;
      paths[occupant] = opath.filter(function (cell) { return cell === oends[0] || cell === oends[1]; });
    }
    path.push(idx);
    cellColor[idx] = ci;
    return { cellColor: cellColor, paths: paths };
  }

  function flowCellFromEvent(e, size, board) {
    var rect = board.getBoundingClientRect();
    var c = Math.floor(((e.clientX - rect.left) / rect.width) * size);
    var r = Math.floor(((e.clientY - rect.top) / rect.height) * size);
    if (c < 0 || r < 0 || c >= size || r >= size) return null;
    return r * size + c;
  }

  function renderFlow() {
    var lv = FLOW_LEVELS[flowRun.idx];
    if (!flowState) flowState = makeFlowState(lv);
    var endpoints = {};
    for (var i = 0; i < lv.segments.length; i++) {
      endpoints[lv.segments[i][0]] = lv.segments[i][2];
      endpoints[lv.segments[i][1]] = lv.segments[i][2];
    }
    var cells = "";
    for (var j = 0; j < lv.size * lv.size; j++) {
      var ep = endpoints[j];
      cells += '<div class="cell"><div class="fcell" data-i="' + j + '">' +
        (ep !== undefined ? '<div class="fend" style="background:' + FLOW_COLORS[ep] + '"></div>' : "") +
        '</div></div>';
    }
    var overlay = "";
    if (flowRun.won) {
      var last = flowRun.idx + 1 >= FLOW_LEVELS.length;
      overlay = winOverlayHTML(
        "Остров ожил",
        [last ? "Это был последний уровень" : "Энергия вернулась к домам"],
        last ? "Завершить" : "Следующий уровень",
        true
      );
    }
    app.innerHTML =
      gameHeader("Потоки", "Уровень " + (flowRun.idx + 1) + " из " + FLOW_LEVELS.length, "Пар: " + lv.segments.length) +
      '<p class="hint">Веди пальцем от руны к её паре. Залей всю сетку, не пересекая потоки.</p>' +
      '<div class="board-wrap"><div class="board flow-board" id="flowBoard" style="grid-template-columns:repeat(' + lv.size + ',1fr)">' +
        cells + overlay +
      '</div></div>' +
      (flowRun.allDone ? '<div class="scene-note cyan">Все уровни пройдены. Дальше генератор дневных сеток на сервере.</div>' : "");

    bindHeader();
    var board = app.querySelector("#flowBoard");
    board.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      var cell = flowCellFromEvent(e, lv.size, board);
      if (cell !== null) flowStart(cell, lv);
    });
    board.addEventListener("pointermove", function (e) {
      if (flowRun.active === null) return;
      var cell = flowCellFromEvent(e, lv.size, board);
      if (cell === null) return;
      var before = JSON.stringify(flowState.paths);
      flowState = applyPaint(lv, flowState, flowRun.active, cell);
      if (JSON.stringify(flowState.paths) !== before) haptic("soft");
      paintFlowBoard();
      flowCheckWin(lv);
    });
    function endPaint() { flowRun.active = null; }
    board.addEventListener("pointerup", endPaint);
    board.addEventListener("pointercancel", endPaint);
    board.addEventListener("pointerleave", endPaint);

    var next = app.querySelector("[data-next]");
    if (next) next.addEventListener("click", flowNext);
    var replay = app.querySelector("[data-replay]");
    if (replay) replay.addEventListener("click", function () {
      flowState = makeFlowState(FLOW_LEVELS[flowRun.idx]);
      flowRun.won = false;
      renderFlow();
    });
    paintFlowBoard();
  }

  function paintFlowBoard() {
    var els = app.querySelectorAll("#flowBoard .fcell");
    Array.prototype.forEach.call(els, function (el) {
      var i = parseInt(el.getAttribute("data-i"), 10);
      var color = flowState.cellColor[i];
      el.style.backgroundColor = (color !== null && color !== undefined) ? FLOW_COLORS[color] + "cc" : "rgba(255,255,255,0.02)";
    });
  }

  function flowStart(idxCell, lv) {
    var ep = endpointOf(lv, idxCell);
    var ci = ep !== null ? ep : flowState.cellColor[idxCell];
    if (ci === null || ci === undefined) return;
    flowRun.active = ci;
    var path = flowState.paths[ci];
    if (path.indexOf(idxCell) >= 0) {
      flowState = applyPaint(lv, flowState, ci, idxCell);
      paintFlowBoard();
      flowCheckWin(lv);
      return;
    }
    if (ep !== ci) return;
    var ends = null;
    for (var i = 0; i < lv.segments.length; i++)
      if (lv.segments[i][2] === ci) { ends = [lv.segments[i][0], lv.segments[i][1]]; break; }
    var cellColor = flowState.cellColor.slice();
    for (var k = 0; k < path.length; k++)
      if (path[k] !== ends[0] && path[k] !== ends[1]) cellColor[path[k]] = null;
    var paths = flowState.paths.map(function (p) { return p.slice(); });
    paths[ci] = [idxCell];
    flowState = { cellColor: cellColor, paths: paths };
    haptic();
    paintFlowBoard();
  }

  function flowCheckWin(lv) {
    if (flowRun.won) return;
    var full = true;
    for (var i = 0; i < flowState.cellColor.length; i++)
      if (flowState.cellColor[i] === null) { full = false; break; }
    if (!full) return;
    var connected = true;
    for (var j = 0; j < lv.segments.length; j++) {
      var s = lv.segments[j];
      if (flowState.paths[s[2]].indexOf(s[1]) < 0) { connected = false; break; }
    }
    if (!connected) return;
    flowRun.won = true;
    notifySuccess();
    var done = loadNum("flow", 0);
    if (flowRun.idx + 1 > done) saveNum("flow", flowRun.idx + 1);
    renderFlow();
  }

  function flowNext() {
    if (flowRun.idx + 1 < FLOW_LEVELS.length) {
      flowRun.idx++;
      flowRun.won = false;
      flowState = makeFlowState(FLOW_LEVELS[flowRun.idx]);
    } else {
      flowRun.won = false;
      flowRun.allDone = true;
    }
    renderFlow();
  }

  // ==================================================================
  // ИГРА 3: ЭХО (память)
  // ==================================================================
  var RUNES = [
    { glyph: "\u16A0", color: "#f97316", freq: 261.6 },
    { glyph: "\u16A2", color: "#22d3ee", freq: 329.6 },
    { glyph: "\u16A6", color: "#a78bfa", freq: 392.0 },
    { glyph: "\u16A8", color: "#34d399", freq: 523.3 },
    { glyph: "\u16B1", color: "#f472b6", freq: 659.3 },
    { glyph: "\u16B2", color: "#fbbf24", freq: 784.0 }
  ];

  var echoRun = { phase: "idle", seq: [], inputIdx: 0, best: loadNum("echo", 0), timers: [], audio: null };

  function clearEchoTimers() {
    for (var i = 0; i < echoRun.timers.length; i++) clearTimeout(echoRun.timers[i]);
    echoRun.timers = [];
  }

  function echoBeep(pad) {
    try {
      if (!echoRun.audio) echoRun.audio = new (window.AudioContext || window.webkitAudioContext)();
      var ctx = echoRun.audio;
      if (ctx.state === "suspended") ctx.resume();
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = RUNES[pad].freq;
      g.gain.value = 0.08;
      o.connect(g);
      g.connect(ctx.destination);
      o.start();
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
      o.stop(ctx.currentTime + 0.36);
    } catch (e) {}
  }

  function echoFlash(pad, dur) {
    echoBeep(pad);
    var el = app.querySelector('[data-pad="' + pad + '"]');
    if (el) el.classList.add("on");
    echoRun.timers.push(setTimeout(function () {
      var el2 = app.querySelector('[data-pad="' + pad + '"]');
      if (el2) el2.classList.remove("on");
    }, dur));
  }

  function echoPlaySeq(s) {
    echoRun.phase = "show";
    renderEcho();
    var speed = Math.max(280, 540 - s.length * 16);
    for (var i = 0; i < s.length; i++) {
      (function (pad, delay) {
        echoRun.timers.push(setTimeout(function () { echoFlash(pad, speed * 0.55); }, delay));
      })(s[i], i * speed + 300);
    }
    echoRun.timers.push(setTimeout(function () {
      echoRun.phase = "input";
      echoRun.inputIdx = 0;
      renderEcho();
    }, s.length * speed + 500));
  }

  function echoStart() {
    clearEchoTimers();
    echoRun.seq = [Math.floor(Math.random() * RUNES.length)];
    echoPlaySeq(echoRun.seq);
  }

  function echoNextRound() {
    echoRun.seq = echoRun.seq.concat([Math.floor(Math.random() * RUNES.length)]);
    echoPlaySeq(echoRun.seq);
  }

  function echoTap(pad) {
    if (echoRun.phase !== "input") return;
    echoFlash(pad, 180);
    haptic();
    if (echoRun.seq[echoRun.inputIdx] === pad) {
      if (echoRun.inputIdx + 1 >= echoRun.seq.length) {
        var score = echoRun.seq.length;
        if (score > echoRun.best) {
          echoRun.best = score;
          saveNum("echo", score);
        }
        echoRun.timers.push(setTimeout(echoNextRound, 700));
      } else {
        echoRun.inputIdx++;
      }
    } else {
      echoRun.phase = "over";
      notifyError();
      renderEcho();
    }
  }

  function renderEcho() {
    var phaseCap = echoRun.phase === "idle" ? "Пещера ждёт" : echoRun.phase === "show" ? "Слушай..." : echoRun.phase === "input" ? "Повтори" : "Тишина";
    var score = Math.max(0, echoRun.seq.length - (echoRun.phase === "over" ? 0 : 1));
    var pads = RUNES.map(function (rune, i) {
      return '<button class="pad" data-pad="' + i + '" style="--pad-color:' + rune.color + '" ' +
        (echoRun.phase !== "input" ? "disabled" : "") + '>' + rune.glyph + '</button>';
    }).join("");
    var bottom = "";
    if (echoRun.phase === "idle")
      bottom = '<button class="primary-btn violet" data-act="start">Слушать эхо</button>';
    else if (echoRun.phase === "over")
      bottom = '<button class="primary-btn violet" data-act="start">Эхо смолкло. Попробовать снова</button>' +
        (score >= 30 ? '<div class="scene-note violet">Пещера впервые ответила собственной мелодией. Это финальная сцена арки.</div>' : "");

    app.innerHTML =
      gameHeader("Эхо", phaseCap, "Рекорд: " + echoRun.best) +
      '<div class="score-box"><div class="score-num">' + (echoRun.phase === "idle" ? 0 : score) + '</div><div class="score-cap">рун эха возвращено</div></div>' +
      '<div class="pads">' + pads + '</div>' +
      bottom;

    bindHeader();
    Array.prototype.forEach.call(app.querySelectorAll("[data-pad]"), function (btn) {
      btn.addEventListener("click", function () { echoTap(parseInt(btn.getAttribute("data-pad"), 10)); });
    });
    var act = app.querySelector("[data-act]");
    if (act) act.addEventListener("click", echoStart);
  }

  // ---------- старт ----------
  render();
})();
