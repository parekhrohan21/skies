# Skies

**[Open the web app](https://parekhrohan21.github.io/skies/)** or [download the Android app](https://github.com/parekhrohan21/skies/releases/latest).

A mobile-first weather app: as many lists and places as you like, each with live weather, local time and the difference from yours. No account, no server, no build step.

## Run it

    python3 -m http.server 4173 --bind 127.0.0.1 --directory weather

Open http://localhost:4173. To put it online, use any static host with HTTPS. `.github/workflows/web.yml` publishes it to GitHub Pages after each push to `main` that changes `weather/`, once Pages is set to deploy from GitHub Actions. Installing, offline use and "Use my location" need HTTPS (or localhost).

## Where data lives

Lists, settings and saved forecasts are in the browser's IndexedDB. Only a place's coordinates or your search text go to the weather, place-name and landmark services.

## Weather sources

| Country | How |
| --- | --- |
| US, Norway, Sweden, Germany (via Bright Sky), Finland, Ireland, Canada, Hong Kong | The institute's own API |
| UK, France, Netherlands, Denmark, Switzerland, Austria, Italy, Japan, China | The institute's own forecast model, via Open-Meteo |
| Everywhere else | A blend of global models, via Open-Meteo |

South Korea and Australia are wired up but their models returned no data in December 2026, so they show the global blend until the data returns. To add a country, edit `INSTITUTES` in `weather/js/sources.js`.

Open-Meteo's free service is for non-commercial use.

## Landmark backgrounds

`weather/js/landmarks.js` asks Wikipedia what's near a place, keeps recognisable sights (never tragedies, offices or stations), and ranks them by how many people read about them. The photo comes from Wikimedia Commons, is turned grey on the device and tinted by the sky, and is saved so it's fetched once. Each forecast credits its photo. Requests run one at a time and wait when Wikimedia says to. They can be turned off in Settings. The Android widgets show the same photos.

## Tests

    cd weather && node --test

## Android app

`android/build.sh` packages the `weather` folder into `Skies.apk`. It needs a JDK and the Android SDK, but not Gradle. Before each new release, raise `versionCode` in `android/AndroidManifest.xml`.

### Widgets

Four sizes: 1 × 1, 2 × 2, 3 × 1 and 3 × 2. Add them from Settings in the app, or from the phone's own widget list. The layout follows the widget's actual size, so a 1 × 1 stretched tall becomes a column of hours.

`Widgets.java` draws them from forecasts the web code hands over (`weather/js/widget-data.js`). When those are over 45 minutes old, `RefreshJob` loads `weather/widget.html` out of sight to fetch new ones; Android decides exactly when. After changing `weather/js/icons.js`, run `node android/tools/widget-icons.mjs` on a Mac to redraw the widget pictures.

The first build creates a signing key in `android/signing/`, which git ignores. Keep it private and backed up. Phones only accept an update signed with the same key.

The app's **Check for updates** button reads this repository's latest GitHub release, so tag releases like `v1.3` and attach the APK. To change the repository, edit `weather/js/update.js`.
