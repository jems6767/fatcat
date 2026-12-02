# 🐱 FAT CAT setup (about 10 minutes)

The code is done. This guide covers what only you can do: create the free accounts, paste in two keys, and put the site online.

## 1. Create the database (Supabase, free)

1. Go to **https://supabase.com** → **Start your project** → sign up.
2. Click **New project**. Name it `fatcat`, make up a database password (you won't need it again), pick the region closest to you, and click **Create**. It takes about 2 minutes to be ready.
3. In the left menu, open **SQL Editor** → **New query**. Paste the **whole** file `supabase-setup.sql` → click **Run**.
   You should see *"Success. No rows returned"*.

## 2. Turn on simple username + password login

1. In the left menu, open **Authentication** → **Sign In / Providers** (on older dashboards, **Providers**) → **Email**.
2. Turn **OFF** "Confirm email" → **Save**.
   *(Usernames are turned into made-up email addresses behind the scenes, so no email is ever sent.)*
3. Leave "Allow new users to sign up" **ON**.

## 3. Paste your keys into `config.js`

1. In Supabase, click **Connect** at the top, or open **Project Settings** → **API Keys** / **Data API**.
2. Copy the **Project URL** into `SUPABASE_URL`.
3. Copy the **anon public** key (newer dashboards call it the **publishable** key) into `SUPABASE_ANON_KEY`.
   ⚠️ Never use the **service_role** / **secret** key. It would give anyone full access.
4. Set `EMAIL_DOMAIN` to your GitHub Pages address, e.g. `"yourname.github.io"`.
5. *(Recommended)* Get a free food-search key at **https://fdc.nal.usda.gov/api-key-signup**. It's emailed to you right away. Paste it into `USDA_API_KEY`.
   `DEMO_KEY` works for testing, but it only allows about 10 searches an hour from each internet connection.
   When USDA says no (or finds nothing), the app searches **Open Food Facts** instead. That's a free food database run by volunteers; it needs no key, but its numbers are less reliable.

## 4. Try it on your computer

In this folder, run:

```powershell
python -m http.server 8000
```

Open **http://localhost:8000** → **Sign up** → create your account.

- ✅ You land on the home screen with your cat: it all works.
- ❌ You see **"Login setup problem"**: Supabase rejected the made-up email domain. Change `EMAIL_DOMAIN` in `config.js` to another domain, e.g. `"fatcat-yourname.github.io"`, and try again.
- ❌ You see **"wants email confirmation"**: step 2 wasn't saved.

## 5. Put it online (GitHub Pages, free)

1. On **https://github.com**, click **New repository**. Name it `fatcat`, make it **Public**, and click **Create**.
2. Click **uploading an existing file**. Drag in `index.html`, `style.css`, `app.js`, `api.js`, `cat.js` and `config.js`, then **Commit changes**.
3. Open **Settings** → **Pages**. Under "Source", pick **Deploy from a branch**, then branch **main** and folder **/ (root)** → **Save**.
4. After about a minute, the site is live at **https://yourname.github.io/fatcat/**. Send that link to your friends! 🎉

To update the site later, upload the changed files again.

## Things to know

- **Friends sign up themselves** with **Sign up**, then add each other by username in the 🐾 **Park** tab.
- **Everyone's first friend is @chonky**, also known as Lord Chonkington. He's a mascot account whose food log has a 4,200 kcal pizza night every day for the next 10 years, so his cat is always CHONKY. People can remove him with ✕. Re-running `supabase-setup.sql` adds him back for everyone. To log in as him, set a password with the "forgot password" recipe below (`chonky@jems6767.github.io`).
- **Someone forgot their password?** In Supabase, open **SQL Editor** and run this, changing the new password and the username:
  ```sql
  update auth.users
  set encrypted_password = extensions.crypt('their-new-password', extensions.gen_salt('bf'))
  where email = 'their_username@yourname.github.io';
  ```
  Use the same domain as `EMAIL_DOMAIN`.
- **Supabase pauses free projects** after about a week with nobody using them. If the app stops working, open the Supabase dashboard and click **Restore project**.
- **What's private:** food and exercise logs and calorie targets are visible only to their owner. Everyone signed in can see cat names, usernames, fur colors and cat sizes.

## How the cat's shape is worked out

Average **net calories** (food − exercise) over the days in the last 7 that have food logged, compared with your target:

| Cat | Average vs target |
|---|---|
| 🦴 Skinny | under 75%: eat a bit more! |
| 💪 Fit | 75–100%: the goal |
| 🐱 Normal | 100–110% (also where every new cat starts) |
| 🍔 Fat | 110–125% |
| 🐷 CHONKY | over 125% |

Today only counts once you've reached 75% of your target. That way a light breakfast doesn't make your cat skinny, but a big pizza night shows up straight away.
