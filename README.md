# Skies

**[Open the web app](https://parekhrohan21.github.io/skies/)** or [download the Android app](https://github.com/parekhrohan21/skies/releases/latest).

A mobile-first weather app: as many lists and places as you like, each with live weather, local time and the difference from yours. No account, no server, no build step.

## Run it

    python3 -m http.server 4173 --bind 127.0.0.1 --directory weather

Open http://localhost:4173. To put it online, use any static host with HTTPS. This repository publishes to GitHub Pages with `.github/workflows/web.yml`. Installing, offline use and "Use my location" need HTTPS (or localhost).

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

## Designs

Settings switches between two looks, for the app and its widgets. Glass is in `weather/css/app.css`. Material is in `weather/css/material.css`, which only restyles the same markup, with a palette that `materialColors` in `weather/js/sky.js` makes from the sky. Check both when changing the interface.

## Landmark backgrounds

`weather/js/landmarks.js` asks Wikipedia what's near a place, keeps recognisable sights (never tragedies, offices or stations), and ranks them by how many people read about them. The photo comes from Wikimedia Commons, is turned grey on the device and tinted by the sky, and is saved so it's fetched once. Each forecast credits its photo. Requests run one at a time and wait when Wikimedia says to. They can be turned off in Settings. The Android widgets show the same photos.

## Tests

    cd weather && node --test

## Releasing

The web app and the APK are the same code, and are always released together with the same version number.

1. Raise `VERSION` in `weather/js/version.js`, then commit everything on `main`.
2. Write the release notes in a file and run `./release.sh notes.md`.

It runs the tests, builds the APK, publishes the web app, checks that the new version is live, and then releases the APK. Pushing without changing `VERSION` publishes neither. It needs the signing key and the GitHub CLI, so run it on the computer that has the key.

## Android app

`android/build.sh` packages the `weather` folder into `Skies.apk`. It needs a JDK and the Android SDK, but not Gradle.

### Widgets

Four sizes: 1 × 1, 2 × 2, 3 × 1 and 3 × 2. Add them from Settings in the app, or from the phone's own widget list. The layout follows the widget's actual size, so a 1 × 1 stretched tall becomes a column of hours.

`Widgets.java` draws them from forecasts the web code hands over (`weather/js/widget-data.js`). When those are over 45 minutes old, `RefreshJob` loads `weather/widget.html` out of sight to fetch new ones; Android decides exactly when. After changing `weather/js/icons.js`, run `node android/tools/widget-icons.mjs` on a Mac to redraw the widget pictures.

The first build creates a signing key in `android/signing/`, which git ignores. Keep it private and backed up. Phones only accept an update signed with the same key.

The app's **Check for updates** button reads this repository's latest GitHub release, which `release.sh` creates. To change the repository, edit `weather/js/update.js`.
