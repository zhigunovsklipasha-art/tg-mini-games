/*
 * hub-iq.js — тонкая связка «Интеллект-Центра 07» с витриной игр.
 *
 * Сама игра про витрину ничего не знает: она не подключает hub.js. Поэтому здесь
 * мы оборачиваем две её глобальные функции — startTest() и showResult() — и
 * сообщаем хабу о начале и конце прохождения. Внутренности игры не трогаем: если
 * хаба на странице нет, обёртки просто ничего не делают.
 *
 * Результат теста — это IQ (число), он же служит «очками» для рекордов, заданий,
 * турнира и вызовов витрины.
 */
(function () {
  'use strict';

  if (!window.Hub) return;

  // Итог и ссылку «В витрину» вставляем в экран результата (section#v-res) —
  // своей вёрстки, похожей на .panel/.card из racing/neon, у игры нет.
  Hub.init('iq', { mount: '#v-res' });

  var BEST_KEY = 'iqc_best';   // лучший IQ на устройстве — хаб читает ключ при запуске

  // Стили хаба рассчитаны на тёмные игры, а у «Интеллект-Центра» бумажная тема —
  // подправляем только вставки хаба (итог и кнопку «В витрину»), чтобы читалось.
  var style = document.createElement('style');
  style.textContent =
    '.hub-result { background: #101010; border-color: #101010; color: #ccff00; box-shadow: 6px 6px 0 #101010; font-family: "IBM Plex Mono", monospace; }' +
    '.hub-back { border: 3px solid #101010; background: #ccff00; color: #101010; box-shadow: 4px 4px 0 #101010; font-family: "IBM Plex Mono", monospace; }' +
    '.hub-toast { bottom: auto; top: calc(var(--safe-top) + 80px); }';   // чтобы тост не садился на кнопку «В витрину»
  document.head.appendChild(style);

  // Начало прохождения: в турнирном режиме хаб спишет энергию и не пустит без неё.
  var startTestOrig = window.startTest;
  if (typeof startTestOrig === 'function') {
    window.startTest = function () {
      if (!Hub.onRunStart()) return;
      return startTestOrig.apply(this, arguments);
    };
  }

  // Конец прохождения: showResult уже показал IQ на экране — отдаём его хабу.
  var showResultOrig = window.showResult;
  if (typeof showResultOrig === 'function') {
    window.showResult = function () {
      showResultOrig.apply(this, arguments);
      var iq = parseInt(document.getElementById('rIQ').textContent, 10);
      if (!isFinite(iq)) return;
      try {
        if (iq > parseInt(localStorage.getItem(BEST_KEY) || '0', 10)) {
          localStorage.setItem(BEST_KEY, String(iq));
        }
      } catch (e) { /* приватный режим — играем без сохранения */ }
      Hub.onRunEnd(iq);
    };
  }
})();
