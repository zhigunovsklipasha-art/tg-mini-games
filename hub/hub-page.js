/*
 * hub-page.js — логика витрины (index.html): рисует разделы и обрабатывает нажатия.
 * Все данные берёт из общего модуля hub.js (window.Hub).
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var esc = Hub.esc;
  var tab = 'games';
  var lastEnergy = -1;
  var lastDay = Hub.today();

  function fmtLeft(ms) {
    var m = Math.max(0, Math.floor(ms / 60000));
    var h = Math.floor(m / 60);
    m -= h * 60;
    return h > 0 ? h + ' ч ' + m + ' мин' : m + ' мин';
  }

  /* ===================== Шаблоны ===================== */

  function gameCard(g) {
    var info = Hub.CONFIG.games[g];
    var scored = info.scored !== false;
    var best = Hub.best(g);
    var stat = scored
      ? `<div class="stat"><span class="stat-label">Личный рекорд</span><b class="stat-val">${best}</b></div>`
      : '';
    var challenge = !scored ? ''
      : best > 0
        ? '<button class="btn btn-ghost" type="button" data-act="challenge" data-game="' + g + '">Бросить вызов</button>'
        : '<button class="btn btn-ghost" type="button" disabled>Бросить вызов</button>';
    var note = !scored
      ? '<p class="note">Игра без очков: рекорды, задания, турнир и вызовы к ней не подключены.</p>'
      : best > 0 ? '' : '<p class="note">Вызов отправляется вместе с твоим рекордом — сначала сыграй.</p>';
    // Название игры уже нарисовано на картинке — отдельный заголовок не нужен.
    return `
      <article class="card" aria-label="${esc(info.title)}">
        <img class="game-art" src="${esc(info.art)}" alt="">
        <div class="game-body">
          <p class="card-text">${esc(info.desc)}</p>
          ${stat}
          <div class="row">
            <a class="btn btn-main" href="${esc(Hub.link(info.path))}">Играть</a>
            ${challenge}
          </div>
          ${note}
        </div>
      </article>`;
  }

  function duelRow(d) {
    var info = Hub.CONFIG.games[d.game];
    var status;
    var action;
    if (d.mine === null) {
      status = '<span class="tag tag-warn">ещё не сыграл</span>';
      action = 'Принять';
    } else if (d.mine > d.score) {
      status = '<span class="tag tag-ok">победа: ' + d.mine + '</span>';
      action = 'Ещё раз';
    } else {
      status = '<span class="tag tag-bad">не хватило ' + (d.score - d.mine + 1) + '</span>';
      action = 'Ещё раз';
    }
    var href = Hub.link(info.path + '?duel=' + encodeURIComponent(Hub.duelCode(d)));
    return `
      <div class="duel">
        <div class="duel-main">
          <b>${esc(d.name)}</b> · ${esc(info.title)} · ${d.score} очков
          <div class="duel-sub">${status}</div>
        </div>
        <a class="btn btn-small btn-ghost" href="${esc(href)}">${action}</a>
      </div>`;
  }

  function questCard(q) {
    var value = Math.min(q.value, q.goal);
    var pct = Math.round(value / q.goal * 100);
    return `
      <article class="card quest${q.done ? ' is-done' : ''}">
        <div class="quest-head">
          <h3 class="quest-text">${esc(q.text)}</h3>
          <span class="reward">${q.done ? '✓ ' : ''}+${q.reward} 👑</span>
        </div>
        <div class="bar"><i style="width: ${pct}%"></i></div>
        <div class="quest-foot">${q.done ? 'Выполнено' : value + ' из ' + q.goal}</div>
      </article>`;
  }

  function bonusCard(list) {
    var done = list.filter(function (q) { return q.done; }).length;
    var all = done === list.length;
    var pct = Math.round(done / list.length * 100);
    var bonus = Hub.CONFIG.allQuestsBonus;
    return `
      <article class="card quest${all ? ' is-done' : ''}">
        <div class="quest-head">
          <h3 class="quest-text">Все задания дня — бонус</h3>
          <span class="reward">${all ? '✓ ' : ''}+${bonus} 👑</span>
        </div>
        <div class="bar"><i style="width: ${pct}%"></i></div>
        <div class="quest-foot">${all ? 'Выполнено' : done + ' из ' + list.length}</div>
      </article>`;
  }

  function tourCard(g) {
    var info = Hub.CONFIG.games[g];
    // Игры без очков и без медалей в турнире не участвуют — карточку не рисуем.
    if (info.scored === false || !info.medals || !info.medals.length) return '';
    var t = Hub.tour(g);
    var prizes = Hub.CONFIG.medalPrizes;
    var medals = info.medals.map(function (need, i) {
      return `
        <div class="medal${t.medals > i ? ' is-on' : ''}">
          <span class="medal-ico">${Hub.MEDAL_ICONS[i]}</span>
          <span class="medal-val">${need}</span>
          <span class="medal-prize">+${prizes[i]} 👑</span>
        </div>`;
    }).join('');
    var button = Hub.energy() > 0
      ? '<a class="btn btn-main" href="' + esc(Hub.link(info.path + '?tour=1')) + '">Заезд в турнир · 1 ⚡</a>'
      : '<button class="btn btn-main" type="button" disabled>Нет энергии ⚡</button>';
    return `
      <article class="card tour">
        <h2 class="card-title">${esc(info.title)}</h2>
        <div class="stat"><span class="stat-label">Лучший результат дня</span><b class="stat-val">${t.best}</b></div>
        <div class="medals">${medals}</div>
        ${button}
      </article>`;
  }

  function energyBox() {
    var c = Hub.CONFIG;
    var full = Hub.energy() >= c.energyMax;
    return `
      <div class="card energy-box">
        <div class="energy-text">Энергия <b>${Hub.energy()} из ${c.energyMax}</b> <span id="tourEta"></span></div>
        <button class="btn btn-ghost" type="button" data-act="refill"${full ? ' disabled' : ''}>Докупить ${c.refillEnergy} ⚡ за ${c.refillCost} 👑</button>
      </div>`;
  }

  /* ===================== Отрисовка ===================== */

  function renderHeader() {
    var u = Hub.user();
    $('meName').textContent = u.name;
    var ava = $('ava');
    if (u.photo) ava.innerHTML = '<img src="' + esc(u.photo) + '" alt="">';
    else ava.textContent = u.name.slice(0, 1).toUpperCase();
  }

  // Тексты, которые меняются каждую секунду (таймеры).
  function renderLive() {
    var c = Hub.CONFIG;
    var e = Hub.energy();
    $('energyVal').textContent = e;
    $('energyMax').textContent = '/' + c.energyMax;
    $('crownsVal').textContent = Hub.crowns();
    // Сколько ждать до следующей энергии — отдельной строкой под шапкой, чтобы не обрезалось на узком экране.
    var etaLine = $('eta');
    etaLine.hidden = e >= c.energyMax;
    etaLine.textContent = '⚡ Следующая энергия через ' + Hub.fmtTime(Hub.energyEtaMs());

    var eta = $('tourEta');
    if (eta) eta.textContent = e < c.energyMax ? '· +1 через ' + Hub.fmtTime(Hub.energyEtaMs()) : '· полная';

    var timer = $('questsTimer');
    if (timer) timer.textContent = 'Новые задания через ' + fmtLeft(Hub.msToMidnight());
  }

  function renderGames() {
    var duels = Hub.duels();
    var html = '<h1 class="h1">Игры</h1>';
    if (duels.length) html += '<h2 class="h2">Вызовы</h2>' + duels.map(duelRow).join('');
    html += Hub.GAME_IDS.map(gameCard).join('');
    $('view-games').innerHTML = html;
  }

  function renderQuests() {
    var list = Hub.quests();
    $('view-quests').innerHTML =
      '<h1 class="h1">Задания дня</h1>' +
      '<p class="sub" id="questsTimer"></p>' +
      list.map(questCard).join('') +
      bonusCard(list);
  }

  function renderTour() {
    $('view-tour').innerHTML =
      '<h1 class="h1">Турнир дня</h1>' +
      '<p class="sub">Личный зачёт: сыграй турнирный заезд и набери медаль. Общей таблицы игроков пока нет — для неё нужен сервер. С друзьями соревнуйся через вызовы.</p>' +
      Hub.GAME_IDS.map(tourCard).join('') +
      energyBox();
  }

  function render() {
    renderHeader();
    renderGames();
    renderQuests();
    renderTour();
    renderLive();
  }

  /* ===================== Действия ===================== */

  function setTab(name) {
    tab = name;
    ['games', 'quests', 'tour'].forEach(function (id) {
      $('view-' + id).hidden = id !== name;
    });
    var buttons = document.querySelectorAll('.tab-btn');
    for (var i = 0; i < buttons.length; i++) {
      var on = buttons[i].getAttribute('data-tab') === name;
      buttons[i].classList.toggle('is-active', on);
      buttons[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
    $('view').scrollTop = 0;
    Hub.haptic('select');
  }

  function doChallenge(game) {
    var r = Hub.sendChallenge(game);
    if (!r.ok) { Hub.toast(r.reason); return; }
    if (r.bonus) Hub.toast('Выбери, кому отправить. +' + r.bonus + ' 👑 за первый вызов за день');
    else Hub.toast('Выбери, кому отправить вызов');
    render();
  }

  function openRefill() {
    var c = Hub.CONFIG;
    var e = Hub.energy();
    if (e >= c.energyMax) { Hub.toast('Энергия полная'); return; }
    $('refillText').textContent = 'Сейчас ' + e + ' из ' + c.energyMax + '. Восстанавливается по 1 каждые ' +
      Math.round(c.energyRegenMs / 60000) + ' минут.';
    $('refillYes').textContent = 'Докупить ' + c.refillEnergy + ' ⚡ за ' + c.refillCost + ' 👑';
    $('refillYes').disabled = Hub.crowns() < c.refillCost;
    $('refill').hidden = false;
  }

  function closeRefill() {
    $('refill').hidden = true;
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el || el.disabled) return;
    var act = el.getAttribute('data-act');
    if (act === 'tab') setTab(el.getAttribute('data-tab'));
    else if (act === 'challenge') doChallenge(el.getAttribute('data-game'));
    else if (act === 'refill') openRefill();
    else if (act === 'refill-no') closeRefill();
    else if (act === 'refill-yes') {
      if (Hub.buyRefill()) Hub.toast('+' + Hub.CONFIG.refillEnergy + ' ⚡');
      else Hub.toast('Не хватает крон');
      closeRefill();
      render();
    }
  });

  /* ===================== Запуск ===================== */

  Hub.initTelegram();

  // Витрину открыли по ссылке-вызову (startapp=d-i-120-Имя) — сразу ведём в нужную игру.
  var duelStart = Hub.duelStart();
  if (duelStart) {
    Hub.go(Hub.CONFIG.games[duelStart.game].path + '?duel=' + encodeURIComponent(duelStart.code));
    return;
  }

  Hub.ready(render);

  // Раз в секунду обновляем таймеры; когда энергии стало больше — перерисовываем всё.
  setInterval(function () {
    var e = Hub.energy();
    var d = Hub.today();
    if (e !== lastEnergy || d !== lastDay) {
      lastEnergy = e;
      lastDay = d;
      Hub.refreshDay();   // наступил новый день — задания и турнир обнуляются
      render();
    } else {
      renderLive();
    }
  }, 1000);
})();
