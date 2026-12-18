# nohwai.com website files

Hosted on GitHub Pages (domain stays at GoDaddy; its DNS points at GitHub). `CNAME` tells GitHub the domain.
`index.html` is the NohWai Software home page.

## Tilt files

Upload these to nohwai.com:

| File | Goes to | Notes |
|---|---|---|
| `Tilt/` (the whole folder) | `nohwai.com/Tilt/` | The game's page and privacy policy (`nohwai.com/Tilt/privacy.html`). |
| `app-ads.txt` | `nohwai.com/app-ads.txt` | **Must be at the root of the domain**, not inside /Tilt. AdMob checks it to confirm the ads in Tilt are yours. |

Before uploading:
- `Tilt/privacy.html`: replace `CONTACT-EMAIL` (twice) with the contact email you'll also put on the Google Play listing.
- `app-ads.txt`: replace `pub-0000000000000000` with your AdMob publisher ID (AdMob → Settings → Account information).
  Leave `f08c47fec0942fa0` as it is: that's Google's fixed ID.

When the game is live on Google Play:
- `Tilt/index.html`: swap the "Coming soon" line for the Google Play link (the comment above it shows how).
- On the Play listing, set the developer website to `https://nohwai.com` and the privacy policy to `https://nohwai.com/Tilt/privacy.html`.
