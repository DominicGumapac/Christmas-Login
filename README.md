# 🎄 Christmas Login (with 2-step verification)

A small login web app, no dependencies — only Node.js 18+ is needed.

**Flow:** username + password → **2nd factor** (a 6-digit one-time code shown on screen) → "Merry Christmas & a Happy New Year!" graffiti page with a Christmas scene and music.

**2nd factor (2FA): on-screen one-time code.** After the password, a random 6-digit code appears in a green card with a 5-minute countdown. Type it into the box to continue. "New code" gives a fresh one. Everything runs from the files in this repo and the host — no email, no other website, nothing to configure.

Limits kept: 5 wrong code tries, and a 15-minute lockout after 8 wrong passwords.

(Advanced, optional: the server can instead email the code via secure-2fa.com, SMTP or Brevo — see the comments in `server.js`. It is off unless you set those variables.)

## Run it

```bash
cd christmas-login
node server.js
```

Open <http://localhost:3000>.

## Music

Music starts automatically after the email code is accepted (there is no player). Only a mute button and Sign out are shown.

- Put your own `.mp3/.ogg/.wav/.m4a` files in `music/` — they play in order, repeating. Use music you have the rights to.
- Or set `MUSIC=` in `.env` to one file name, or a built-in title (Jingle Bells, We Wish You a Merry Christmas, Deck the Halls, Silent Night).
- With no files and no `MUSIC`, the built-in Jingle Bells plays.
- If a page is reloaded, the browser may need one click before it allows sound.

## Changing the credentials

Set `APP_USERNAME` / `APP_PASSWORD` in `.env`.

## Security notes

- Password and codes are held only as salted hashes in server memory; codes expire (5 min), allow 5 tries, and resends are rate-limited. Repeated bad logins from one IP are locked out for 15 minutes.
- The welcome page and music are only served to a signed-in session (HttpOnly, SameSite=Strict cookie).
- When hosting for real, put it behind HTTPS and set `COOKIE_SECURE=1` (and `TRUST_PROXY=1` behind a proxy). Sessions are stored in memory, so restarting the server signs everyone out.
- Keep `.env` private — it contains your email app password.

## Put it online (GitHub + Render)

1. Create a GitHub repo and push the contents of this folder (so `server.js` is at the top level of the repo).
2. On render.com: **New → Blueprint**, pick the repo, click **Apply** — `render.yaml` sets everything up. (Or **New → Web Service** with build `echo ok`, start `node server.js`, and env vars `HOST=0.0.0.0`, `COOKIE_SECURE=1`, `TRUST_PROXY=1`.)
3. Open the `https://….onrender.com` link. The free plan sleeps after ~15 min idle, so the first load can take ~30 s.
