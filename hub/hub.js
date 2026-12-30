/*
 * hub.js — общий модуль витрины игр.
 *
 * Один файл работает и в витрине (index.html в корне сайта), и внутри игр
 * (racing/, neon-dodge/). Без модулей и сборки — обычный скрипт, чтобы всё
 * открывалось даже по file://.
 *
 * Что делает:
 *   - хранит общий прогресс: энергия, кроны, задания дня, турнир дня, вызовы;
 *   - списывает энергию за турнирный заезд и начисляет кроны за результат;
 *   - разбирает ссылку-вызов (startapp или ?duel=) и показывает её в игре.
 *
 * Где лежит прогресс: Telegram CloudStorage (если приложение открыто внутри
 * Telegram) и localStorage (всегда, как запасная копия).
 */
(function () {
  'use strict';

  /* ===================== НАСТРОЙКИ БАЛАНСА =====================
   * Все числа, которые влияют на игру, собраны здесь — меняй в одном месте. */
  var CONFIG = {
    bot: 'Maybemax_clawbot',          // бот, в котором зарегистрировано приложение
    app: 'racing',                    // short_name приложения в BotFather (для прямых ссылок)
    energyMax: 10,                    // максимум энергии
    energyRegenMs: 10 * 60 * 1000,    // +1 энергия каждые 10 минут
    refillEnergy: 5,                  // сколько энергии даёт докупка
    refillCost: 25,                   // цена докупки в кронах
    recordBonus: 5,                   // кроны за новый личный рекорд
    challengeBonus: 10,               // кроны за первый вызов друзьям за день (по каждой игре)
    allQuestsBonus: 20,               // кроны, если выполнены все задания дня
    medalPrizes: [10, 25, 50],        // кроны за бронзу, серебро и золото турнира
    games: {
      racing: {
        title: 'Гонки',
        desc: 'Аркадная гонка: объезжай встречные машины и набирай рекорд.',
        path: 'racing/index.html',
        art: 'assets/icon-racing.png',
        bestKey: 'racing_best_score',
        code: 'r',
        app: 'racing',
        scored: true,                 // игра сообщает хаб о заездах: рекорды, задания, турнир, вызовы
        medals: [200, 400, 700]       // очки для бронзы, серебра и золота
      },
      neon: {
        title: 'Неоновый уклон',
        desc: 'Неоновая аркада: проведи корабль через обломки и спаси ядро «Искра».',
        path: 'neon-dodge/index.html',
        art: 'assets/icon-neon.png',
        bestKey: 'neon-dodge-best',
        code: 'n',
        app: 'racing',                // временно: «Неоновый уклон» не зарегистрирован в BotFather отдельно
        scored: true,
        medals: [400, 900, 1600]
      },
      iq: {
        title: 'Интеллект-Центр 07',
        desc: 'Тест на IQ по мотивам головоломки: матрицы, числовые ряды, аналогии, рефлекс и память.',
        path: 'iq/index.html',
        art: 'assets/icon-iq.png',
        bestKey: 'iqc_best',          // ключ пишет hub-iq.js, хаб читает его при запуске
        code: 'i',
        app: 'racing',                // отдельного приложения в BotFather нет — как у «Неонового уклона»
        scored: true,
        medals: [95, 110, 125]        // IQ для бронзы, серебра и золота
      },
      synaps: {
        title: 'Синапс',
        desc: 'Тренажёр разума: десять уровней на внимание и память — от искры до города сознания.',
        path: 'synaps/index.html',
        art: 'assets/icon-synaps.png',
        bestKey: 'synaps_best',
        code: 's',
        app: 'racing',
        scored: false,                // очков не начисляет: рекордов, заданий, турнира и вызовов у неё нет
        medals: []
      },
      puzzle: {
        title: 'Головоломки',
        desc: 'Три головоломки в одной: «Луч» — поворачивай зеркала и зажигай фонари, «Потоки» — заливай сетку, «Эхо» — повторяй мелодию пещеры.',
        path: 'puzzle/index.html',
        art: 'assets/icon-puzzle.png',
        bestKey: 'puzzle_best',       // игра не подключена к хабу и этот ключ не пишет
        code: 'p',
        app: 'racing',
        scored: false,                // без интеграции с хабом: рекордов, заданий, турнира и вызовов нет
        medals: []
      }
    },
    quests: [
      { id: 'q_racing', game: 'racing', text: 'Набери 250 очков в «Гонках»', goal: 250, reward: 15 },
      { id: 'q_neon', game: 'neon', text: 'Набери 400 очков в «Неоновом уклоне»', goal: 400, reward: 15 },
      { id: 'q_runs', game: null, text: 'Сыграй 5 заездов в любую игру', goal: 5, reward: 10 }
    ]
  };

  var MEDAL_NAMES = ['бронза', 'серебро', 'золото'];
  var MEDAL_ICONS = ['🥉', '🥈', '🥇'];
  var GAME_IDS = ['racing', 'neon', 'iq', 'synaps', 'puzzle'];

  // Игра со счётом (scored !== false) участвует в рекордах, заданиях, турнире и вызовах.
  function isScored(game) {
    return !!(CONFIG.games[game] && CONFIG.games[game].scored !== false);
  }
  var KEY = 'hub_state_v1';
  var MAX_DUELS = 12;

  var tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

  /* ===================== Утилиты ===================== */

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Целое число не меньше нуля; если не получилось — значение по умолчанию.
  function num(v, def) {
    var n = parseInt(v, 10);
    return isFinite(n) && n >= 0 ? n : def;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function fmtTime(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    var m = Math.floor(s / 60);
    s -= m * 60;
    return m + ':' + pad2(s);
  }

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function msToMidnight() {
    var d = new Date();
    var next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    return next.getTime() - d.getTime();
  }

  function safeJson(raw) {
    try { return JSON.parse(raw); } catch (e) { return null; }
  }

  /* Имя для ссылки-вызова: только латиница, цифры и подчёркивание —
     start_param в Telegram не принимает кириллицу и пробелы. */
  var TR = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e', 'ж': 'zh', 'з': 'z',
    'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r',
    'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'c', 'ч': 'ch', 'ш': 'sh', 'щ': 'sch',
    'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya'
  };

  function slugName(name) {
    var out = '';
    String(name || '').toLowerCase().split('').forEach(function (ch) {
      if (TR[ch] !== undefined) out += TR[ch];
      else if (/[a-z0-9]/.test(ch)) out += ch;
      else if (ch === ' ' || ch === '-') out += '_';
    });
    out = out.replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 12);
    return out || 'Player';
  }

  /* ===================== Состояние ===================== */

  // Карта { игра: значение } по всем играм витрины — чтобы новая игра не осталась без поля.
  function perGame(value) {
    var out = {};
    GAME_IDS.forEach(function (g) { out[g] = value(); });
    return out;
  }

  function freshState() {
    return {
      v: 1,
      updatedAt: 0,                          // когда последний раз сохраняли (для выбора свежей копии)
      energy: CONFIG.energyMax,
      energyTs: 0,                           // от какого момента идёт отсчёт до следующей энергии (0 — энергия полная)
      crowns: 0,
      best: perGame(function () { return 0; }),          // личные рекорды
      day: '',                               // дата, на которую считаются задания и турнир
      dayRuns: perGame(function () { return 0; }),       // сколько заездов сегодня
      dayBest: perGame(function () { return 0; }),       // лучший счёт за сегодня
      questsDone: {},                        // какие задания дня уже выполнены
      bonusDone: false,                      // начислен ли бонус за все задания
      tour: perGame(function () { return { best: 0, medals: 0 }; }),
      chalBonus: perGame(function () { return false; }), // начислен ли бонус за вызов сегодня
      duels: []                              // вызовы от друзей
    };
  }

  // Приводит любые данные из хранилища к правильному виду (защита от старых и битых записей).
  function normalize(raw) {
    var s = freshState();
    if (!raw || typeof raw !== 'object') return s;

    s.updatedAt = num(raw.updatedAt, 0);
    s.energy = Math.min(CONFIG.energyMax, num(raw.energy, s.energy));
    s.energyTs = num(raw.energyTs, 0);
    s.crowns = num(raw.crowns, 0);
    s.day = typeof raw.day === 'string' ? raw.day : '';

    GAME_IDS.forEach(function (g) {
      s.best[g] = num(raw.best && raw.best[g], 0);
      s.dayRuns[g] = num(raw.dayRuns && raw.dayRuns[g], 0);
      s.dayBest[g] = num(raw.dayBest && raw.dayBest[g], 0);
      s.chalBonus[g] = !!(raw.chalBonus && raw.chalBonus[g]);
      var t = raw.tour && raw.tour[g];
      s.tour[g].best = num(t && t.best, 0);
      s.tour[g].medals = Math.min(3, num(t && t.medals, 0));
    });

    CONFIG.quests.forEach(function (q) {
      if (raw.questsDone && raw.questsDone[q.id]) s.questsDone[q.id] = true;
    });
    s.bonusDone = !!raw.bonusDone;

    if (Array.isArray(raw.duels)) {
      s.duels = raw.duels.filter(isDuel).map(function (d) {
        return {
          game: d.game,
          score: num(d.score, 0),
          name: d.name,
          mine: d.mine === null || d.mine === undefined ? null : num(d.mine, 0),
          ts: num(d.ts, 0)
        };
      }).slice(0, MAX_DUELS);
    }
    return s;
  }

  function isDuel(d) {
    return !!d && !!CONFIG.games[d.game] && typeof d.name === 'string' && d.name.length > 0 && d.name.length <= 16;
  }

  function makeDuel(game, score, name) {
    return { game: game, score: num(score, 0), name: name, mine: null, ts: Date.now() };
  }

  // Код вызова для ссылки: d-<игра>-<очки>-<имя>, например d-r-78-Pavel.
  function duelCode(d) {
    return 'd-' + CONFIG.games[d.game].code + '-' + d.score + '-' + d.name;
  }

  function parseDuel(param) {
    var m = /^d-([a-z])-(\d{1,7})-([A-Za-z0-9_]{1,16})$/.exec(param || '');
    if (!m) return null;
    var game = null;
    GAME_IDS.forEach(function (g) {
      if (CONFIG.games[g].code === m[1] && isScored(g)) game = g;
    });
    return game ? makeDuel(game, parseInt(m[2], 10), m[3]) : null;
  }

  /* ===================== Хранилище ===================== */

  function loadLocal() {
    try { return safeJson(localStorage.getItem(KEY)); } catch (e) { return null; }
  }

  function saveLocal() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* приватный режим — играем без сохранения */ }
  }

  // CloudStorage работает только внутри Telegram (когда есть initData)
  // и только на клиентах не старше Bot API 6.9: на старых SDK откажет и напишет ошибку в консоль.
  function cloudOk() {
    if (!tg || !tg.initData || !tg.CloudStorage || typeof tg.CloudStorage.getItem !== 'function') return false;
    return typeof tg.isVersionAtLeast !== 'function' || tg.isVersionAtLeast('6.9');
  }

  function cloudGet(key, cb) {
    if (!cloudOk()) { cb(null); return; }
    var done = false;
    function finish(value) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      cb(value);
    }
    var timer = setTimeout(function () { finish(null); }, 2500);
    try {
      tg.CloudStorage.getItem(key, function (err, value) { finish(err ? null : (value || null)); });
    } catch (e) {
      finish(null);
    }
  }

  function cloudSet(key, value) {
    if (!cloudOk() || typeof tg.CloudStorage.setItem !== 'function') return;
    try { tg.CloudStorage.setItem(key, value, function () {}); } catch (e) { /* не критично */ }
  }

  var state = normalize(loadLocal());
  var booted = false;       // облако уже прочитано?
  var listeners = [];

  function save() {
    // Пока облако не прочитано, метку времени не трогаем: иначе свежие данные
    // из облака будут приняты за устаревшие.
    if (booted) state.updatedAt = Date.now();
    saveLocal();
    if (booted) cloudSet(KEY, JSON.stringify(state));
  }

  function notify() {
    listeners.forEach(function (fn) {
      try { fn(state); } catch (e) { console.error(e); }
    });
  }

  function ready(cb) {
    if (listeners.indexOf(cb) === -1) listeners.push(cb);
    cb(state);
  }

  // Читает облако, выбирает более свежую копию и догружает рекорды игр.
  function boot() {
    cloudGet(KEY, function (raw) {
      var cloud = raw ? normalize(safeJson(raw)) : null;
      if (cloud && cloud.updatedAt > state.updatedAt) {
        state = cloud;
        saveLocal();
      } else if (state.updatedAt > 0) {
        cloudSet(KEY, JSON.stringify(state));
      }
      booted = true;
      if (ensureDay()) save();
      syncBestFromGames();
      notify();
    });
  }

  // Рекорды игр лежат в собственных ключах — берём из них максимум.
  function syncBestFromGames() {
    GAME_IDS.forEach(function (g) {
      var key = CONFIG.games[g].bestKey;
      var local = 0;
      try { local = num(localStorage.getItem(key), 0); } catch (e) { local = 0; }
      if (local > state.best[g]) { state.best[g] = local; save(); }
      cloudGet(key, function (value) {
        var n = num(value, 0);
        if (n > state.best[g]) { state.best[g] = n; save(); notify(); }
      });
    });
  }

  /* ===================== День и энергия ===================== */

  // Задания и турнир живут один день: при смене даты всё дневное сбрасывается.
  function ensureDay() {
    var today = todayKey();
    if (state.day === today) return false;
    state.day = today;
    state.dayRuns = perGame(function () { return 0; });
    state.dayBest = perGame(function () { return 0; });
    state.questsDone = {};
    state.bonusDone = false;
    state.tour = perGame(function () { return { best: 0, medals: 0 }; });
    state.chalBonus = perGame(function () { return false; });
    return true;
  }

  // Сколько энергии сейчас, с учётом восстановления по времени.
  function energyNow() {
    var max = CONFIG.energyMax;
    if (state.energy >= max) { state.energy = max; state.energyTs = 0; return max; }
    if (!state.energyTs) { state.energyTs = Date.now(); return state.energy; }
    var gained = Math.floor((Date.now() - state.energyTs) / CONFIG.energyRegenMs);
    if (gained < 0) { state.energyTs = Date.now(); return state.energy; }   // часы переведены назад
    if (gained > 0) {
      state.energy = Math.min(max, state.energy + gained);
      state.energyTs = state.energy >= max ? 0 : state.energyTs + gained * CONFIG.energyRegenMs;
    }
    return state.energy;
  }

  function energyEtaMs() {
    if (energyNow() >= CONFIG.energyMax) return 0;
    return Math.max(0, state.energyTs + CONFIG.energyRegenMs - Date.now());
  }

  function spendEnergy() {
    if (energyNow() < 1) return false;
    state.energy -= 1;
    if (!state.energyTs) state.energyTs = Date.now();
    save();
    return true;
  }

  function buyRefill() {
    if (state.crowns < CONFIG.refillCost) return false;
    state.crowns -= CONFIG.refillCost;
    state.energy = Math.min(CONFIG.energyMax, energyNow() + CONFIG.refillEnergy);
    if (state.energy >= CONFIG.energyMax) state.energyTs = 0;
    save();
    return true;
  }

  /* ===================== Задания и турнир ===================== */

  function questValue(q) {
    if (q.game) return state.dayBest[q.game];
    var n = 0;
    GAME_IDS.forEach(function (g) { n += state.dayRuns[g]; });
    return n;
  }

  function quests() {
    return CONFIG.quests.map(function (q) {
      return {
        id: q.id,
        game: q.game,
        text: q.text,
        goal: q.goal,
        reward: q.reward,
        value: questValue(q),
        done: !!state.questsDone[q.id]
      };
    });
  }

  // Первое невыполненное задание — сначала то, что относится к текущей игре.
  function openQuest(game) {
    var list = quests().filter(function (q) { return !q.done; });
    return list.filter(function (q) { return q.game === game; })[0] || list[0] || null;
  }

  /* ===================== Игра: старт и конец заезда ===================== */

  var session = { game: null, mode: 'free', duel: null, runActive: false, prevBest: 0 };
  var banner = null;
  var result = null;

  // Рекорд, который был до начала заезда: максимум из общего и того, что игра хранит сама.
  function bestBeforeRun(game) {
    var own = 0;
    try { own = num(localStorage.getItem(CONFIG.games[game].bestKey), 0); } catch (e) { own = 0; }
    return Math.max(state.best[game] || 0, own);
  }

  // Вызывается игрой в момент старта. Возвращает false, если заезд начинать нельзя.
  function onRunStart() {
    session.prevBest = bestBeforeRun(session.game);
    if (session.mode === 'tour' && !spendEnergy()) {
      showNoEnergy();
      return false;
    }
    session.runActive = true;
    if (banner) banner.hidden = true;
    if (result) result.hidden = true;
    return true;
  }

  // Вызывается игрой, когда заезд закончился. Начисляет кроны и показывает итог.
  function onRunEnd(score) {
    var game = session.game;
    if (!game || !isScored(game)) return null;
    score = num(score, 0);
    ensureDay();

    var lines = [];
    var earned = 0;
    var firstEnd = session.runActive;     // один заезд может закончиться дважды (победа и бесконечный режим)
    session.runActive = false;

    if (firstEnd) state.dayRuns[game] += 1;
    if (score > state.dayBest[game]) state.dayBest[game] = score;

    // Рекорд сравниваем с тем, что было до заезда: к этому моменту игра уже сохранила свой.
    if (score > session.prevBest) {
      session.prevBest = score;
      earned += CONFIG.recordBonus;
      lines.push('Новый рекорд: ' + score + ' (+' + CONFIG.recordBonus + '\u00A0👑)');
    }
    if (score > state.best[game]) state.best[game] = score;

    // Задания дня.
    quests().forEach(function (q) {
      if (q.done || q.value < q.goal) return;
      state.questsDone[q.id] = true;
      earned += q.reward;
      lines.push('Задание выполнено: «' + q.text + '» (+' + q.reward + '\u00A0👑)');
    });
    if (!state.bonusDone && quests().every(function (q) { return q.done; })) {
      state.bonusDone = true;
      earned += CONFIG.allQuestsBonus;
      lines.push('Все задания дня выполнены (+' + CONFIG.allQuestsBonus + '\u00A0👑)');
    }

    // Турнир дня: засчитывается только турнирный заезд (за него списана энергия).
    if (session.mode === 'tour') {
      var t = state.tour[game];
      var need = CONFIG.games[game].medals;
      if (score > t.best) t.best = score;
      while (t.medals < need.length && t.best >= need[t.medals]) {
        earned += CONFIG.medalPrizes[t.medals];
        lines.push('Медаль турнира: ' + MEDAL_NAMES[t.medals] + ' (+' + CONFIG.medalPrizes[t.medals] + '\u00A0👑)');
        t.medals += 1;
      }
    }

    // Вызов друга.
    var d = session.duel;
    if (d && d.game === game) {
      if (d.mine === null || score > d.mine) d.mine = score;
      if (score > d.score) lines.push('Вызов от ' + d.name + ': ' + d.score + ' → ' + score + '. Победа!');
      else lines.push('Вызов от ' + d.name + ': ' + d.score + ' → ' + score + '. Не хватило ' + (d.score - score + 1) + '.');
    }

    if (!lines.length) {
      var q = openQuest(game);
      if (q) lines.push('Задание «' + q.text + '»: осталось ' + Math.max(0, q.goal - q.value) + '.');
    }

    state.crowns += earned;
    save();
    showResult(lines);
    if (earned > 0) {
      haptic('success');
      toast('+' + earned + ' 👑');
    }
    return { earned: earned, lines: lines };
  }

  /* ===================== Вызов друзьям ===================== */

  function user() {
    // Имя и фото берём только для показа — эти данные не подписаны и нигде не проверяются.
    var u = null;
    try { u = tg && tg.initDataUnsafe ? tg.initDataUnsafe.user : null; } catch (e) { u = null; }
    return {
      name: u && u.first_name ? String(u.first_name) : 'Игрок',
      photo: u && u.photo_url ? String(u.photo_url) : ''
    };
  }

  function challengeLink(game) {
    var score = state.best[game] || 0;
    var code = duelCode(makeDuel(game, score, slugName(user().name)));
    return 'https://t.me/' + CONFIG.bot + '/' + CONFIG.games[game].app + '?startapp=' + code;
  }

  function addDuel(d) {
    var code = duelCode(d);
    var found = null;
    state.duels.forEach(function (x) { if (duelCode(x) === code) found = x; });
    if (found) return found;
    state.duels.unshift(d);
    state.duels = state.duels.slice(0, MAX_DUELS);
    save();
    return d;
  }

  // Открывает окно «поделиться». Бонус даётся один раз в день за каждую игру.
  function sendChallenge(game) {
    if (!(state.best[game] > 0)) {
      return { ok: false, reason: 'Сначала сыграй: вызов отправляется вместе с твоим рекордом.' };
    }
    var url = challengeLink(game);
    var text = user().name + ' набрал ' + state.best[game] + ' очков в игре «' + CONFIG.games[game].title + '». Побьёшь?';
    share(text, url);

    ensureDay();
    var bonus = 0;
    if (!state.chalBonus[game]) {
      state.chalBonus[game] = true;
      bonus = CONFIG.challengeBonus;
      state.crowns += bonus;
      save();
    }
    return { ok: true, url: url, bonus: bonus };
  }

  function share(text, url) {
    if (tg && typeof tg.openTelegramLink === 'function') {
      tg.openTelegramLink('https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(text));
      return;
    }
    if (navigator.share) {
      try { navigator.share({ text: text, url: url }).catch(function () {}); } catch (e) { /* отменено */ }
      return;
    }
    copyText(text + ' ' + url);
    toast('Ссылка скопирована');
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try { navigator.clipboard.writeText(text).catch(function () { copyFallback(text); }); return; } catch (e) { /* ниже */ }
    }
    copyFallback(text);
  }

  function copyFallback(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* не получилось — не страшно */ }
    document.body.removeChild(ta);
  }

  /* ===================== Ссылки и переходы ===================== */

  // Telegram передаёт данные запуска в якоре адреса (#tgWebAppData=...).
  // При переходе между страницами сохраняем его, чтобы не потерять доступ к облаку.
  function launchHash() {
    var h = location.hash || '';
    return /tgWebAppData=/.test(h) ? h : '';
  }

  function link(path) {
    var h = launchHash();
    return h && path.indexOf('#') === -1 ? path + h : path;
  }

  function go(path) {
    location.replace(link(path));
  }

  // Значение startapp из Telegram (прямая ссылка) или ?duel= для обычного браузера.
  function startParam() {
    var v = '';
    try { v = (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || ''; } catch (e) { v = ''; }
    if (!v) { try { v = new URLSearchParams(location.search).get('tgWebAppStartParam') || ''; } catch (e) { v = ''; } }
    if (!v) {
      var m = /tgWebAppStartParam=([^&]+)/.exec(location.hash || '');
      if (m) { try { v = decodeURIComponent(m[1]); } catch (e) { v = m[1]; } }
    }
    if (!v) { try { v = new URLSearchParams(location.search).get('duel') || ''; } catch (e) { v = ''; } }
    return String(v).slice(0, 64);
  }

  // Витрина открывается по ссылке-вызову (startapp=d-i-120-Имя) — тогда сразу
  // отправляем игрока в нужную игру. Возвращает { game, code } или null.
  function duelStart() {
    var d = parseDuel(startParam());
    return d ? { game: d.game, code: duelCode(d) } : null;
  }

  /* ===================== Вставки внутри игры ===================== */

  // mount — куда вставлять итог заезда и ссылку «В витрину»: строка-селектор,
  // false (ничего не вставлять) или пусто — привычные .panel / .card игры.
  function installDom(mount) {
    banner = document.createElement('div');
    banner.className = 'hub-banner';
    banner.hidden = true;
    document.body.appendChild(banner);

    var panel = mount === false ? null
      : typeof mount === 'string' ? document.querySelector(mount)
      : document.querySelector('.panel, .card');
    if (!panel) return;
    var anchor = panel.querySelector('#endless') || panel.querySelector('#actionBtn') || panel.querySelector('.btn');

    result = document.createElement('div');
    result.className = 'hub-result';
    result.hidden = true;

    var back = document.createElement('a');
    back.className = 'hub-back';
    back.href = link('../index.html');
    back.textContent = 'В витрину';

    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(result, anchor.nextSibling);
      anchor.parentNode.insertBefore(back, result.nextSibling);
    } else {
      panel.appendChild(result);
      panel.appendChild(back);
    }
  }

  function updateBanner() {
    if (!banner) return;
    var text = '';
    if (session.duel) text = 'Вызов от ' + session.duel.name + ': набери больше ' + session.duel.score;
    else if (session.mode === 'tour') text = 'Турнирный заезд · стоит 1 ⚡';
    banner.textContent = text;
    banner.hidden = !text;
  }

  function showResult(lines) {
    if (!result) return;
    result.innerHTML = lines.map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('');
    result.hidden = !lines.length;
  }

  // Окно «нет энергии» для турнирного заезда.
  function showNoEnergy() {
    var m = document.getElementById('hubNoEnergy');
    if (!m) {
      m = document.createElement('div');
      m.id = 'hubNoEnergy';
      m.className = 'hub-modal';
      m.innerHTML =
        '<div class="hub-modal-card">' +
          '<div class="hub-modal-title">Нет энергии ⚡</div>' +
          '<div class="hub-modal-text" id="hubNoEnergyText"></div>' +
          '<button class="hub-modal-btn" id="hubRefill" type="button"></button>' +
          '<a class="hub-modal-link" id="hubNoEnergyBack">В витрину</a>' +
        '</div>';
      document.body.appendChild(m);
      document.getElementById('hubNoEnergyBack').href = link('../index.html');
      document.getElementById('hubRefill').addEventListener('click', function () {
        if (buyRefill()) {
          m.hidden = true;
          toast('+' + CONFIG.refillEnergy + ' ⚡');
        } else {
          toast('Не хватает крон');
          refreshNoEnergy();
        }
      });
    }
    refreshNoEnergy();
    m.hidden = false;
    haptic('error');
  }

  function refreshNoEnergy() {
    var text = document.getElementById('hubNoEnergyText');
    var btn = document.getElementById('hubRefill');
    if (!text || !btn) return;
    text.textContent = 'Турнирный заезд стоит 1 ⚡. Следующая энергия через ' + fmtTime(energyEtaMs()) + '.';
    btn.textContent = 'Докупить ' + CONFIG.refillEnergy + ' ⚡ за ' + CONFIG.refillCost + ' 👑';
    btn.disabled = state.crowns < CONFIG.refillCost;
  }

  // Игра вызывает Hub.init('racing') или Hub.init('neon') при запуске.
  // opts.mount — селектор места для итога и ссылки «В витрину» (или false).
  function init(game, opts) {
    if (!CONFIG.games[game]) return;
    session.game = game;
    session.prevBest = bestBeforeRun(game);

    var param = startParam();
    if (param === 'hub') { go('../index.html'); return; }

    var duel = parseDuel(param);
    if (duel && duel.game !== game) {
      // Ссылка-вызов ведёт в другую игру — переходим в неё.
      go('../' + CONFIG.games[duel.game].path + '?duel=' + encodeURIComponent(param));
      return;
    }
    session.duel = duel ? addDuel(duel) : null;

    var tour = false;
    try { tour = new URLSearchParams(location.search).get('tour') === '1'; } catch (e) { tour = false; }
    session.mode = tour ? 'tour' : 'free';

    installDom(opts && opts.mount);
    updateBanner();
  }

  /* ===================== Общее: Telegram, отдача, тосты ===================== */

  function initTelegram() {
    if (!tg) return;
    try {
      tg.ready();
      tg.expand();
      if (typeof tg.setHeaderColor === 'function') tg.setHeaderColor('#0b1020');
      if (typeof tg.setBackgroundColor === 'function') tg.setBackgroundColor('#0b1020');
    } catch (e) { /* вне Telegram часть методов недоступна */ }
  }

  function haptic(kind) {
    if (!tg || !tg.HapticFeedback) return;
    try {
      if (kind === 'success') tg.HapticFeedback.notificationOccurred('success');
      else if (kind === 'error') tg.HapticFeedback.notificationOccurred('error');
      else tg.HapticFeedback.selectionChanged();
    } catch (e) { /* гаптика необязательна */ }
  }

  var toastTimer = 0;

  function toast(text) {
    var el = document.getElementById('hubToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'hubToast';
      el.className = 'hub-toast';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-on'); }, 2600);
  }

  /* ===================== Экспорт ===================== */

  window.Hub = {
    CONFIG: CONFIG,
    GAME_IDS: GAME_IDS,
    MEDAL_ICONS: MEDAL_ICONS,
    initTelegram: initTelegram,
    ready: ready,
    init: init,
    onRunStart: onRunStart,
    onRunEnd: onRunEnd,
    user: user,
    energy: energyNow,
    energyEtaMs: energyEtaMs,
    crowns: function () { return state.crowns; },
    best: function (g) { return state.best[g] || 0; },
    quests: quests,
    tour: function (g) { return state.tour[g]; },
    duels: function () { return state.duels; },
    duelStart: duelStart,
    duelCode: duelCode,
    sendChallenge: sendChallenge,
    buyRefill: buyRefill,
    msToMidnight: msToMidnight,
    today: todayKey,
    refreshDay: function () { if (ensureDay()) save(); },
    link: link,
    go: go,
    esc: esc,
    fmtTime: fmtTime,
    toast: toast,
    haptic: haptic
  };

  // Если день сменился, сразу записываем сброс — чтобы в хранилище не висел вчерашний прогресс.
  if (ensureDay()) saveLocal();
  boot();
})();
