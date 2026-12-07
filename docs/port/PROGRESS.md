# Port progress

Lock: 2026-12-07T21:11:03Z

| Stage | Status | Commit | Checks / notes |
|---|---|---|---|
| S1 data + server | done | 0513fbf | tsc -b ok; oxlint 0 errors / 10 warnings (all pre-existing, same as baseline); vitest 10 files / 233 tests (baseline 7/46; discount.test 167); vite build ok, dist has no dev code; SQL applied and checked on a local scratch PG16 (68 checks) |
| S2 admin | done | 541fa60 | tsc -b ok; oxlint 0 errors / 9 warnings (baseline 10, none new); vitest 10 files / 242 tests (adminMath 15); vite build ok, dist grep for fake-db-dev-only / dev-admin / dev-kiosk / DevAdmin / ak.dev.v1 = 0 hits; headless #/dev-admin at 820×1180, 390×844 and 1440×900: all S2 acceptance steps pass, 0 console errors, 0 non-127.0.0.1 requests; #/dev-kiosk: shared fake (admin price shows on the kiosk), dev stop-list and clock, lemonade 1 110 ₸ at 21:00 and 1 390 ₸ at 22:30 |
| S3 kiosk logic | in progress | | |
| S4m moments m1–m7 | todo | | |
| S4a bow + printer + accept | todo | | |
| S4b tray, keyboard, dust, morph | todo | | |
| review (4 lenses) | todo | | |
| fix | todo | | |
| qa | todo | | |

## Decisions taken
- S1, грейс (решение 2026-12-08): процент скидки на CartLine НЕ хранится — он вычисляется как pctAt(p, l.at) по текущему правилу, ровно как сервер считает discount_pct(product, priced_at). addLine/room сливают строку только с той, у которой тот же pid/size/mods И тот же pctAt на её at; иначе новая строка со своим at (после окна — at вне окна, значит полная цена и у киоска, и на сервере). Ключ второй строки того же напитка: `<lineKey>@<at>`.
- S1: добавлен stepLine(lines, key, d, at) — «+» на строке, чья цена уже не действует, уходит в отдельную строку через addLine; «−» никогда не делит. Kiosk.tsx пока использует старый inc (S3 переключит на stepLine, а undo-тост — на реальный ключ добавленной строки).
- S1: discount.ts — правило в минутах (from/to числа, как в БД); validateRule не требует уникальности дней (как прототип), cleanRule их сортирует и убирает повторы; set_discount в SQL повторы отклоняет.
- S1: fetchMenuRows(db = supabase) принимает клиента (для фейка S2); 6-й запрос product_discounts идёт параллельно, PGRST205/42P01 → discounts: null, остальные ошибки → исключение (меню и кэш остаются старыми).
- S1: офлайн #/dev-kiosk сделан в sync.ts: на dev-сервере при этом хеше меню = seedRows с примерными скидками (холодные и лимонады −20% ежедневно 20:00–22:00, Раф −15% всегда), стоп-лист и часы — из localStorage `ak.dev.v1` = {off: [...ids], now: ISO}; outbox не отправляется. Ветка под import.meta.env.DEV, в dist её нет (grep пустой). Удобные кнопки/UI для этого — за S2/S3.
- S1: миграция проверена не только ревью: применена вместе со всеми прежними к локальному одноразовому PostgreSQL 16 (заглушки auth.jwt/uid, ролей и pg_cron) — векторы discounted/discount_pct/biz_day, валидация set_discount, admin_events, старые/новые строки place_order, mismatch и not_accepted совпали. Это не Supabase и не удалённая БД.
- S1: set_discount дополнительно отклоняет повторяющиеся id и rule не-объект (22023 invalid_input: product_ids / rule); в «always» тоже требуются from/to (столбцы not null).
- S2: стили админки — отдельный src/admin/admin.css, все правила под .adm и с префиксом a- (файл попадает в общий бандл рядом с index.css киоска, конфликтов имён .chip/.switch/.toast нет). В «Как видит гость» карточки используют классы киоска (.card-photo, .chip, .badge, .sold-out-label).
- S2: админка берёт время из serverNow() (в проде у админки clockOffset = 0, т.е. Date.now()); так dev-часы из ak.dev.v1 работают и в #/dev-admin. Статусы скидок пересчитываются каждые 15 с и при возврате на вкладку.
- S2: вкладка по умолчанию осталась «Отчёт», как было. «Журнал» — боковая панель по кнопке в шапке (доступна с любой вкладки); «Вернуть» без отмены в тосте.
- S2: подтверждение большой скидки — при pct > 50 (как в плане; в прототипе было ≥ 50). Массовая скидка: сводка (что меняется, чьи скидки заменятся, какие напитки сегодня нет) показана в панели до «Применить», отдельного вопроса «Заменить?» нет. Массовое «Сегодня нет / В наличии» — последовательные set_available без подтверждения, с «Отменить» в тосте.
- S2: «Отменить» в тосте вызывает обратные RPC; для скидки — по одной set_discount на каждое прежнее правило (напитки с одинаковым прежним правилом в одном вызове, без скидки — p_rule null).
- S2: revertPlan возвращает null и для случая «значение уже такое, к какому вернули бы» — кнопки «Вернуть» тогда нет. Правила сравниваются с сортировкой дней.
- S2: отчёт — «Не приняты на экране» считает разные order_id из kiosk_events not_accepted за [день 00:00Z, день+1 00:00Z) без тех, что есть среди заказов дня; событие без order_id считается отдельно. Ошибка чтения kiosk_events не ломает отчёт (счётчик 0). Плитки скидок/расхождений/непринятых показаны только когда canDiscount.
- S2: под полем цены строки — «→ 950 ₸» (для скринридера «со скидкой»/«сейчас со скидкой»), вино-жирным когда скидка идёт сейчас. Переключатели наличия/скидки/паузы отключены, пока идёт любой запрос; поле цены — пока сохраняется оно само.
- S2: #/dev-kiosk без правки Kiosk.tsx: src/dev/DevKiosk.tsx подписан на sync.subscribe и после каждого перечитывания (ветка DEV в sync.ts ставит SEED) сразу, до рендера, кладёт меню из общего фейка (devDb) через setMenu. Цены и скидки, изменённые в #/dev-admin, видны на киоске; стоп-лист фейка зеркалится в ak.dev.v1. DEV-панель (слева сверху): день/время Алматы, «Реальное», стоп-лист напитка; в #/dev-admin ещё «Старая БД (без таблицы скидок)».
- S2: Db = Pick<SupabaseClient,'from'|'rpc'> объявлен в src/admin/ui.tsx (прод-код не импортирует src/dev). fakeDb повторяет проверки 22023 из SQL (set_price/set_available/set_paused/set_discount) и пишет admin_events; старая БД: product_discounts → PGRST205, set_discount → PGRST202.

## Open issues
- S1→S3: пока Kiosk.tsx не обновлён, карточки меню и пилюли размеров показывают прайсовую цену, а кнопка «Добавить», корзина и итог — уже со скидкой (unitPrice). S3 должен показать скидку по disc-a.
- S1→S3: undo-тост быстрого добавления ищет строку по lineKey(...) — если после окна добавлен второй (полноценовой) экземпляр, отмена уменьшит первую строку. S3: брать ключ из mergeTarget/добавленной строки.
- Владелец: db-check-раздел скидок не запускался здесь (нет ключей); запустить `npm run db:check` после применения 20261208000000_discounts.sql.
- S2→S3/fix: в index.css остались классы старого переключателя админки (.switch, .switch-track, .switch-thumb) — админка их больше не использует; S2 не может трогать index.css, удалить при S3/fix.
- S2 (dev): пауза, поставленная в #/dev-admin, на #/dev-kiosk не видна — ветка DEV в sync.ts всегда ставит paused=false (sync.ts вне файлов S2). Цены, скидки и стоп-лист передаются.
- S2: поле времени скидки (type=time) показывает 12/24 ч по языку браузера; на iPad с русским языком будет 24 ч. В headless (en-US) видно AM/PM.
- S2: массовая скидка пишет в журнал по строке на каждый напиток (так устроен set_discount); «Вернуть» работает по одному напитку.
