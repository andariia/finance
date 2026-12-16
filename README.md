# Гроші — особистий фінансовий трекер (PWA)

Статичний застосунок (GitHub Pages) + база Supabase. Працює на iPhone як іконка на головному екрані.

## Налаштування
1. Supabase → SQL Editor → виконати `schema.sql`.
2. Supabase → Authentication → Users → Add user (email + пароль). Providers → Email → вимкнути «Allow new users to sign up».
3. У `config.js` вказати `SUPABASE_URL` і `SUPABASE_ANON_KEY`.
4. GitHub → Settings → Pages → Deploy from branch `main` / root.
5. iPhone: відкрити посилання в Safari → Поділитись → «На початковий екран».
