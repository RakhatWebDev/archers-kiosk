# Port progress

Lock: 2026-12-07T20:57:39Z

| Stage | Status | Commit | Checks / notes |
|---|---|---|---|
| S1 data + server | done | 0513fbf | tsc -b ok; oxlint 0 errors / 10 warnings (all pre-existing, same as baseline); vitest 10 files / 233 tests (baseline 7/46; discount.test 167); vite build ok, dist has no dev code; SQL applied and checked on a local scratch PG16 (68 checks) |
| S2 admin | in progress | | |
| S3 kiosk logic | todo | | |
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

## Open issues
- S1→S3: пока Kiosk.tsx не обновлён, карточки меню и пилюли размеров показывают прайсовую цену, а кнопка «Добавить», корзина и итог — уже со скидкой (unitPrice). S3 должен показать скидку по disc-a.
- S1→S3: undo-тост быстрого добавления ищет строку по lineKey(...) — если после окна добавлен второй (полноценовой) экземпляр, отмена уменьшит первую строку. S3: брать ключ из mergeTarget/добавленной строки.
- Владелец: db-check-раздел скидок не запускался здесь (нет ключей); запустить `npm run db:check` после применения 20261208000000_discounts.sql.
