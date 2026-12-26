CV — automated checks

  npm test            всё: статические проверки + браузерный smoke
  npm run test:static только статические (без браузера)
  npm run test:smoke  только реальный Chrome (запустит свой сервер)

Требования для smoke: Node.js 22+ (встроенный WebSocket) и локальный Chrome/Chromium.
Если браузер не в стандартном пути: CHROME_PATH=C:\Path\to\chrome.exe npm test

Что покрыто:
- отсутствие role=button у интерактивных элементов, нативные <button type=button>;
- аватар: Enter открывает, Escape закрывает, фокус возвращается на кнопку;
- body.style.overflow: восстанавливается точное исходное значение и !important-приоритет
  после аватара, VPN-диалога, выхода из игры и после «Ещё раз»;
- клавиатура в игре: ?, − и Escape, без двойных срабатываний;
- полный автопроход 10/10 и повторный запуск;
- мобильный viewport 390px, переключение RU/EN;
- совпадение style.css со сборкой, свежесть critical CSS, синтаксис JS, паритет RU/EN словарей.
