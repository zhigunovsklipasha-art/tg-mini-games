(() => {
  'use strict';

  // ============================================================
  //  Telegram Mini App
  // ============================================================

  const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

  function initTelegram() {
    if (!tg) return;
    try {
      tg.ready();
      tg.expand();
      if (typeof tg.setHeaderColor === 'function') tg.setHeaderColor('#0b1020');
      if (typeof tg.setBackgroundColor === 'function') tg.setBackgroundColor('#0b1020');
      if (typeof tg.disableVerticalSwipes === 'function') tg.disableVerticalSwipes();
    } catch (e) {
      // Вне Telegram часть методов может быть недоступна — игра продолжает работать.
    }
  }

  function haptic(type) {
    if (!tg || !tg.HapticFeedback) return;
    try {
      if (type === 'select') tg.HapticFeedback.selectionChanged();
      else if (type === 'error') tg.HapticFeedback.notificationOccurred('error');
    } catch (e) {
      // Гаптика необязательна.
    }
  }

  // ---------- Рекорд: Telegram CloudStorage с запасным localStorage ----------

  const BEST_KEY = 'racing_best_score';

  function readLocalBest() {
    try {
      const n = parseInt(localStorage.getItem(BEST_KEY) || '0', 10);
      return isFinite(n) && n > 0 ? n : 0;
    } catch (e) {
      return 0;
    }
  }

  const bestStore = {
    load(cb) {
      // CloudStorage работает только внутри Telegram (есть initData)
      if (tg && tg.initData && tg.CloudStorage && typeof tg.CloudStorage.getItem === 'function') {
        try {
          tg.CloudStorage.getItem(BEST_KEY, (err, value) => {
            if (!err && value) {
              const n = parseInt(value, 10);
              if (isFinite(n) && n > 0) {
                cb(n);
                return;
              }
            }
            cb(readLocalBest());
          });
          return;
        } catch (e) {
          // fallback ниже
        }
      }
      cb(readLocalBest());
    },
    save(value) {
      try {
        localStorage.setItem(BEST_KEY, String(value));
      } catch (e) {
        // localStorage может быть недоступен
      }
      if (tg && tg.initData && tg.CloudStorage && typeof tg.CloudStorage.setItem === 'function') {
        try {
          tg.CloudStorage.setItem(BEST_KEY, String(value), () => {});
        } catch (e) {
          // не критично
        }
      }
    }
  };

  // ============================================================
  //  Константы и состояние
  // ============================================================

  const WORLD_W = 360;
  const ROAD_W = 260;
  const ROAD_X = (WORLD_W - ROAD_W) / 2;
  const LANES = 4;
  const LANE_W = ROAD_W / LANES;
  const CAR_W = 44;
  const CAR_H = 80;

  const BASE_SPEED = 250; // мировая скорость на старте, px/с
  const MAX_SPEED = 640;
  const TRAFFIC_FACTOR = 0.55; // встречный поток движется навстречу с этой долей скорости
  const SCORE_DIVIDER = 20; // px пути на одно очко

  const PLAYER_COLOR = '#22d3ee';
  const TRAFFIC_COLORS = ['#f472b6', '#fbbf24', '#34d399', '#60a5fa', '#f87171', '#a78bfa', '#fb923c'];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const stage = document.getElementById('stage');
  const overlay = document.getElementById('overlay');
  const titleEl = document.getElementById('title');
  const msgEl = document.getElementById('msg');
  const resultEl = document.getElementById('result');
  const actionBtn = document.getElementById('actionBtn');
  const scoreEl = document.getElementById('score');
  const bestEl = document.getElementById('best');

  const state = {
    mode: 'menu', // menu | playing | over
    score: 0,
    best: 0,
    distance: 0,
    speed: BASE_SPEED,
    scroll: 0,
    spawnTimer: 0.9,
    cars: [],
    flash: 0,
    newRecord: false
  };

  const player = {
    lane: 1,
    x: 0,
    y: 0,
    w: CAR_W,
    h: CAR_H
  };

  let scale = 1;
  let viewH = 640;
  let dpr = 1;
  let lastShownScore = -1;

  function laneCenter(lane) {
    return ROAD_X + LANE_W * (lane + 0.5);
  }

  // ============================================================
  //  Размеры и адаптация под экран
  // ============================================================

  function resize() {
    const rect = stage.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);

    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    scale = cssW / WORLD_W;
    viewH = cssH / scale;

    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);

    player.y = viewH - 140;
    player.x = laneCenter(player.lane);
  }

  // ============================================================
  //  Интерфейс (оверлей)
  // ============================================================

  function showOverlay(opts) {
    titleEl.textContent = opts.title;
    msgEl.textContent = opts.msg;
    if (opts.result) {
      resultEl.textContent = opts.result;
      resultEl.classList.remove('hidden');
    } else {
      resultEl.classList.add('hidden');
    }
    actionBtn.textContent = opts.btn;
    overlay.classList.remove('hidden');
  }

  function showMenu() {
    showOverlay({
      title: 'Гонки',
      msg: 'Объезжай машины и набирай очки. Чем дальше — тем быстрее!',
      btn: 'Играть',
      result: state.best > 0 ? 'Рекорд: ' + state.best : ''
    });
  }

  function startGame() {
    // Витрина может запретить старт (например, в турнире закончилась энергия).
    if (window.Hub && !Hub.onRunStart()) return;

    state.mode = 'playing';
    state.score = 0;
    state.distance = 0;
    state.speed = BASE_SPEED;
    state.spawnTimer = 0.9;
    state.cars = [];
    state.flash = 0;
    state.newRecord = false;
    lastShownScore = -1;

    player.lane = 1;
    player.x = laneCenter(player.lane);
    player.y = viewH - 140;

    scoreEl.textContent = '0';
    bestEl.textContent = String(state.best);
    overlay.classList.add('hidden');
    haptic('select');
  }

  function gameOver() {
    state.mode = 'over';
    state.flash = 1;
    haptic('error');

    const score = Math.floor(state.score);
    if (score > state.best) {
      state.best = score;
      state.newRecord = true;
      bestEl.textContent = String(state.best);
      bestStore.save(score);
    }

    // Витрина: начисляет кроны и показывает итог заезда.
    if (window.Hub) Hub.onRunEnd(score);

    showOverlay({
      title: 'Авария!',
      msg: 'Попробуй ещё раз — в этот раз получится дальше!',
      btn: 'Ещё раз',
      result: state.newRecord
        ? 'Счёт: ' + score + ' · Новый рекорд!'
        : 'Счёт: ' + score + ' · Рекорд: ' + state.best
    });
  }

  // ============================================================
  //  Логика игры
  // ============================================================

  function moveLane(dir) {
    if (state.mode !== 'playing') return;
    const next = Math.max(0, Math.min(LANES - 1, player.lane + dir));
    if (next !== player.lane) {
      player.lane = next;
      haptic('select');
    }
  }

  function spawnCar() {
    // Свободные полосы — те, где в верхней зоне ещё нет машины.
    // Так игроку всегда остаётся проходимый ряд.
    const topZone = 300;
    const free = [];
    for (let lane = 0; lane < LANES; lane++) {
      let ok = true;
      for (const c of state.cars) {
        if (c.lane === lane && c.y < topZone) {
          ok = false;
          break;
        }
      }
      if (ok) free.push(lane);
    }
    if (free.length === 0) return;

    const lane = free[(Math.random() * free.length) | 0];
    state.cars.push({
      lane: lane,
      x: laneCenter(lane),
      y: -CAR_H - 10,
      w: CAR_W,
      h: CAR_H,
      color: TRAFFIC_COLORS[(Math.random() * TRAFFIC_COLORS.length) | 0]
    });
  }

  function update(dt) {
    if (state.mode !== 'playing') return;

    state.speed = Math.min(MAX_SPEED, BASE_SPEED + state.score * 0.18);
    state.distance += state.speed * dt;
    state.score = state.distance / SCORE_DIVIDER;
    state.scroll += state.speed * dt;

    const shown = Math.floor(state.score);
    if (shown !== lastShownScore) {
      lastShownScore = shown;
      scoreEl.textContent = String(shown);
    }

    // Плавное перемещение игрока к центру выбранной полосы
    const targetX = laneCenter(player.lane);
    player.x += (targetX - player.x) * Math.min(1, dt * 16);

    // Спавн препятствий
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      spawnCar();
      const baseInterval = Math.max(0.5, 0.95 - state.score * 0.0012);
      state.spawnTimer = baseInterval * (0.85 + Math.random() * 0.3);
    }

    // Движение потока и удаление ушедших вниз машин
    const relSpeed = state.speed * TRAFFIC_FACTOR;
    for (const car of state.cars) {
      car.y += relSpeed * dt;
    }
    state.cars = state.cars.filter((c) => c.y < viewH + CAR_H);

    // Столкновения
    const pad = 7;
    for (const car of state.cars) {
      if (
        Math.abs(car.x - player.x) < (car.w + player.w) / 2 - pad &&
        Math.abs(car.y - player.y) < (car.h + player.h) / 2 - pad
      ) {
        gameOver();
        return;
      }
    }
  }

  // ============================================================
  //  Отрисовка
  // ============================================================

  function roundRect(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, rr);
      return;
    }
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255;
    let g = (n >> 8) & 255;
    let b = n & 255;
    if (amt >= 0) {
      r += (255 - r) * amt;
      g += (255 - g) * amt;
      b += (255 - b) * amt;
    } else {
      r *= 1 + amt;
      g *= 1 + amt;
      b *= 1 + amt;
    }
    return 'rgb(' + Math.round(r) + ', ' + Math.round(g) + ', ' + Math.round(b) + ')';
  }

  function drawBackground() {
    const g = ctx.createLinearGradient(0, 0, 0, viewH);
    g.addColorStop(0, '#101a36');
    g.addColorStop(1, '#0b1020');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WORLD_W, viewH);
  }

  function drawRoad() {
    // Асфальт
    const g = ctx.createLinearGradient(ROAD_X, 0, ROAD_X + ROAD_W, 0);
    g.addColorStop(0, '#232b3d');
    g.addColorStop(0.5, '#2b3448');
    g.addColorStop(1, '#232b3d');
    ctx.fillStyle = g;
    ctx.fillRect(ROAD_X, 0, ROAD_W, viewH);

    // Бордюры (чередующиеся красно-белые сегменты)
    const curbW = 8;
    const curbP = 40;
    const cOff = state.scroll % curbP;
    for (let k = -2; k * curbP + cOff < viewH; k++) {
      const y = k * curbP + cOff;
      ctx.fillStyle = ((k % 2) + 2) % 2 === 0 ? '#e2e8f0' : '#ef4444';
      ctx.fillRect(ROAD_X - curbW, y, curbW, curbP);
      ctx.fillRect(ROAD_X + ROAD_W, y, curbW, curbP);
    }

    // Прерывистая разметка между полосами
    const dashH = 34;
    const period = dashH + 30;
    const dOff = state.scroll % period;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.75)';
    for (let l = 1; l < LANES; l++) {
      const x = ROAD_X + LANE_W * l - 2;
      for (let y = -period + dOff; y < viewH; y += period) {
        roundRect(x, y, 4, dashH, 2);
        ctx.fill();
      }
    }
  }

  function drawDecor() {
    // Деревья вдоль обочин
    const spacing = 150;
    const off = state.scroll % spacing;
    for (let side = 0; side < 2; side++) {
      const baseX = side === 0 ? 21 : WORLD_W - 21;
      for (let k = -1; k * spacing + off < viewH + 50; k++) {
        const y = k * spacing + off;
        ctx.fillStyle = '#4b3a2a';
        ctx.fillRect(baseX - 2, y - 2, 4, 14);
        ctx.fillStyle = '#1f6f4a';
        ctx.beginPath();
        ctx.arc(baseX, y - 12, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2b8a5c';
        ctx.beginPath();
        ctx.arc(baseX - 3, y - 16, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawCar(cx, cy, w, h, color, flipped) {
    ctx.save();
    ctx.translate(cx, cy);
    if (flipped) ctx.rotate(Math.PI);

    // Тень
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    roundRect(-w / 2 + 3, -h / 2 + 6, w, h, 12);
    ctx.fill();

    // Колёса
    ctx.fillStyle = '#0b0f18';
    roundRect(-w / 2 - 4, -h / 2 + 12, 8, 18, 3);
    ctx.fill();
    roundRect(w / 2 - 4, -h / 2 + 12, 8, 18, 3);
    ctx.fill();
    roundRect(-w / 2 - 4, h / 2 - 30, 8, 18, 3);
    ctx.fill();
    roundRect(w / 2 - 4, h / 2 - 30, 8, 18, 3);
    ctx.fill();

    // Кузов
    const g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    g.addColorStop(0, shade(color, -0.25));
    g.addColorStop(0.45, color);
    g.addColorStop(1, shade(color, -0.35));
    ctx.fillStyle = g;
    roundRect(-w / 2, -h / 2, w, h, 12);
    ctx.fill();

    // Блик
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    roundRect(-w / 2 + 6, -h / 2 + 6, 5, h - 12, 2);
    ctx.fill();

    // Стёкла (перед машины — сверху)
    ctx.fillStyle = 'rgba(10, 20, 40, 0.85)';
    roundRect(-w / 2 + 7, -h / 2 + 12, w - 14, 16, 5);
    ctx.fill();
    roundRect(-w / 2 + 7, h / 2 - 30, w - 14, 14, 5);
    ctx.fill();

    // Крыша
    ctx.fillStyle = shade(color, 0.12);
    roundRect(-w / 2 + 7, -h / 2 + 31, w - 14, 18, 5);
    ctx.fill();

    // Фары
    ctx.fillStyle = '#fff7cc';
    roundRect(-w / 2 + 5, -h / 2 + 2, 9, 5, 2);
    ctx.fill();
    roundRect(w / 2 - 14, -h / 2 + 2, 9, 5, 2);
    ctx.fill();

    // Стоп-сигналы
    ctx.fillStyle = '#ff4d4d';
    roundRect(-w / 2 + 5, h / 2 - 6, 9, 4, 2);
    ctx.fill();
    roundRect(w / 2 - 14, h / 2 - 6, 9, 4, 2);
    ctx.fill();

    ctx.restore();
  }

  function render() {
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);

    drawBackground();
    drawRoad();
    drawDecor();

    for (const car of state.cars) {
      drawCar(car.x, car.y, car.w, car.h, car.color, true);
    }
    drawCar(player.x, player.y, player.w, player.h, PLAYER_COLOR, false);

    // Красная вспышка при аварии
    if (state.flash > 0) {
      ctx.fillStyle = 'rgba(255, 80, 80, ' + (state.flash * 0.45).toFixed(3) + ')';
      ctx.fillRect(0, 0, WORLD_W, viewH);
    }
  }

  // ============================================================
  //  Игровой цикл
  // ============================================================

  let lastTime = 0;

  function frame(now) {
    if (!lastTime) lastTime = now;
    let dt = (now - lastTime) / 1000;
    lastTime = now;

    if (dt > 0.05) dt = 0.05;
    if (document.hidden) dt = 0;

    // В меню дорога медленно «едет» для живости фона
    if (state.mode === 'menu') {
      state.scroll += 90 * dt;
    }

    update(dt);

    if (state.flash > 0) {
      state.flash = Math.max(0, state.flash - dt * 3);
    }

    render();
    requestAnimationFrame(frame);
  }

  // ============================================================
  //  Управление
  // ============================================================

  window.addEventListener('keydown', (e) => {
    const key = e.key;
    if (key === 'ArrowLeft' || key === 'a' || key === 'A' || key === 'ф' || key === 'Ф') {
      moveLane(-1);
      e.preventDefault();
    } else if (key === 'ArrowRight' || key === 'd' || key === 'D' || key === 'в' || key === 'В') {
      moveLane(1);
      e.preventDefault();
    } else if (key === ' ' || key === 'Enter') {
      if (state.mode !== 'playing') {
        startGame();
        e.preventDefault();
      }
    }
  });

  let pointer = null;

  canvas.addEventListener('pointerdown', (e) => {
    if (state.mode !== 'playing') return;
    pointer = { id: e.pointerId, x: e.clientX };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (err) {
      // не критично
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointer || e.pointerId !== pointer.id) return;
    const step = Math.min(48, Math.max(28, canvas.clientWidth * 0.09));
    let dx = e.clientX - pointer.x;
    while (Math.abs(dx) >= step) {
      const dir = dx > 0 ? 1 : -1;
      moveLane(dir);
      pointer.x += dir * step;
      dx = e.clientX - pointer.x;
    }
  });

  function endPointer(e) {
    if (pointer && e.pointerId === pointer.id) pointer = null;
  }

  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

  actionBtn.addEventListener('click', () => {
    actionBtn.blur();
    startGame();
  });

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 100));
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(resize).observe(stage);
  }

  // ============================================================
  //  Старт
  // ============================================================

  initTelegram();
  if (window.Hub) Hub.init('racing');
  resize();
  showMenu();

  bestStore.load((value) => {
    if (value > state.best) {
      state.best = value;
      bestEl.textContent = String(value);
      if (state.mode === 'menu') showMenu();
    }
  });

  requestAnimationFrame(frame);
})();
