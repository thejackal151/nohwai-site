# nohwai.com website files

Live on GitHub Pages: repository thejackal151/nohwai-site. The domain stays at GoDaddy; its DNS has four A records for @
(185.199.108-111.153) and www as a CNAME to thejackal151.github.io. Email (Google MX records) is unchanged.
`CNAME` tells GitHub the domain. To update the site: edit files here, then `git commit` and `git push`.
HTTPS is on and enforced (Settings → Pages → Enforce HTTPS); GitHub renews the certificate itself.
`index.html` is the NohWai Software home page.

## Tilt files

Upload these to nohwai.com:

| File | Goes to | Notes |
|---|---|---|
| `Tilt/` (the whole folder) | `nohwai.com/Tilt/` | The game's page and privacy policy (`nohwai.com/Tilt/privacy.html`). |
| `app-ads.txt` | `nohwai.com/app-ads.txt` | **Must be at the root of the domain**, not inside /Tilt. AdMob checks it to confirm the ads in Tilt are yours. |

Before uploading:
- `Tilt/privacy.html`: contact is support@nohwai.com (a Google group delivering to austin@nohwai.com; outside senders allowed). Use the same address on the Google Play listing.
- `app-ads.txt`: replace `pub-0000000000000000` with your AdMob publisher ID (AdMob → Settings → Account information).
  Leave `f08c47fec0942fa0` as it is: that's Google's fixed ID.

When the game is live on Google Play:
- `Tilt/index.html`: swap the "Coming soon" line for the Google Play link (the comment above it shows how).
- On the Play listing, set the developer website to `https://nohwai.com` and the privacy policy to `https://nohwai.com/Tilt/privacy.html`.
