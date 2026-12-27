CV — automated checks

  npm test            всё: static + build-check + браузерный smoke
  npm run test:static static и build-check (последний сам поднимет Chrome и сервер)
  npm run test:smoke  только браузерный smoke (свой сервер на свободном порту)
  npm run check:css / check:critical   read-only проверка артефактов

Требования для smoke: Node.js 22+ (встроенный WebSocket) и локальный Chrome/Chromium.
Если браузер не в стандартном пути: CHROME_PATH=C:\Path\to\chrome.exe npm test
Приоритет поиска Chrome: CHROME_PATH → CHROME_BIN → CHROME → стандартные пути ОС → PATH.

Что покрыто:
- отсутствие role=button у интерактивных элементов, нативные <button type=button>;
- аватар: Enter открывает, Escape закрывает, фокус возвращается на кнопку;
- body.style.overflow: восстанавливается точное исходное значение и !important-приоритет
  после аватара, VPN-диалога, выхода из игры и после «Ещё раз»;
- клавиатура в игре: ?, − и Escape, без двойных срабатываний;
- полный автопроход 10/10 и повторный запуск;
- мобильный viewport 390px, переключение RU/EN;
- игровые webp не грузятся без приближения/фокуса/клика; IO/hover/focus, Save-Data,
  slow-network и network-error сценарии, ровно один запрос каждого изображения;
- увеличенный текст блокнота/интро/подсказок RU и EN без обрезания имён багов;
- совпадение style.css со сборкой, fresh critical CSS, синтаксис JS, паритет RU/EN словарей.
- build-check: stale/actual CSS и critical, неизменность mtime/хешей, unknown args, Chrome priority.

Build-скрипты: build-critical без --url сам запускает scripts/serve.mjs на свободном порту;
--url оставлен для ручного сценария. --check ничего не пишет (ни CSS, ни index, ни stats).

EOL: build-css/build-critical нормализуют CRLF/CR к LF при чтении и сравнении;
есть тест-копия со всеми CRLF — --check PASS, обычная сборка пишет LF.
