# Playtime Visualizer

https://surfacetoairmissile.github.io/PlaytimeVisualizer/
Playtime Visualizer includes a browser-based report page with CSV and image import, plus a Python command-line tool for turning Steam playtime CSVs into useful visualizations.

## Browser app

Run the local app with Node.js 18 or newer using `npm start`, then open `http://127.0.0.1:8000`. On Windows, you can instead double-click `startServer.bat` and press **R** to restart the server or **Q** to quit. You can choose or drop CSVs, or fetch a public Steam library using a profile URL, SteamID64, or custom ID. Browser CSV imports accept game title and playtime hours, plus an optional third source column; source tags appear in chart hover details and can filter the playtime comparison. Uploaded CSV and Steam rows open in a review table where titles and hours can be corrected before import. The app shows a game table, hour distribution ratio on an exponential 0–100 scale, and bar, pie, and bubble charts grouped by chart type. Each chart is labeled with the display name you choose for its data. Display names remain editable; each dataset has a **Save to browser** checkbox that starts unchecked.

Choose **Default** for the original green palette, **Black and White** for a monochrome interface, **Hyperion** for armor-yellow, graphite, and optic-red with inked edges, or **Jakobs** for walnut wood, gunmetal silver, and brass with subtle woodgrain. Your theme choice is saved in this browser.

CSV files are parsed in the browser. Confirmed imports are kept in the current page session by default and are lost if you reload or close the page. Checking **Save to browser** stores that dataset's game rows and display name in the browser's IndexedDB on this device; the original CSV is not saved or uploaded. Saved data is local to the browser and site, and is removed if you clear that site's browser data. Private browsing sessions may discard it when closed. Use **Share data** to choose datasets and create a compressed snapshot: it copies a URL when the full link is at most 2,000 characters, or a `PS1.` share string for larger snapshots. A recipient can open the URL or paste the string into **Load a shared data string**. Shared data is encoded in the link/string, not uploaded; anyone who has it can view it. It opens in a temporary shared view and does not replace the recipient's saved datasets. The current games-per-display setting is included. Image OCR is currently disabled; use a CSV file or the Steam import controls instead. Steam imports send the profile identifier to the local Node server, which uses your Steam API key to request public game details; the generated rows go through review, and the corrected CSV downloads when you confirm the import. The resulting dataset is not stored on this app's server.

### Steam import setup

1. Create a Steam Web API key at <https://steamcommunity.com/dev/apikey>.
2. Set it in the server environment (do not put it in browser code or commit it to the repository). In PowerShell:

   ```powershell
   $env:STEAM_API_KEY = "your-steam-web-api-key"
   npm start
   ```

   Without a key, CSV uploads still work and the Steam import controls stay hidden. The server binds to `127.0.0.1` by default and keeps the key server-side.
3. Paste a `steamcommunity.com/id/...` or `/profiles/...` URL, a 17-digit SteamID64, or a vanity/custom ID into the Steam import field. The account’s **Game details** privacy setting must allow public access. Review the fetched games and confirm the import to download `steam_playtime_<SteamID64>.csv` and add it to the comparison.

The app uses Steam’s `ResolveVanityURL` and `GetOwnedGames` Web API methods. GitHub Pages can host CSV uploads; without a same-origin backend configured with `STEAM_API_KEY`, Steam import stays hidden. Do not expose this local server publicly without adding appropriate hosting protections.

### Publish with GitHub Pages

1. Push the repository to GitHub.
2. In the repository, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select the branch containing the site (usually `main`) and the `/(root)` folder, then save.
4. Open the Pages URL shown in those settings. Changes to the static files publish from that branch automatically.

The static site uses relative asset paths and can be served from a GitHub project page subpath. There is no shared upload storage; accepting submissions for all visitors would require a backend or a separate authenticated publishing workflow.

## Python command-line tool

The CLI can turn a CSV of game titles and playtime hours into:

- a white-background JPG with a proportional bar chart and a compact colour key;
- a bubble-chart JPG, with circle area proportional to playtime;
- a pie-chart JPG showing playtime shares; and
- a Markdown table with each game's hours, percentage share, and hour distribution ratio position on an exponential 0–100 scale.

If an all-time total is supplied, the bar JPG includes a second bar, the pie JPG shows a second pie, and missing hours are shown in gray. The bubble JPG adds a gray bubble for missing hours. The Markdown table also includes each game's percentage of that all-time total.

Bar-segment numbers map to the compact colour key below the chart. The bubble chart packs circles together with area proportional to playtime; titles appear inside circles where they fit, and its colour key is in a column to the right. The pie chart uses the same right-hand key layout. Long key entries are shortened to fit; the Markdown table retains full titles.

Detailed graph images default to four times the base pixel dimensions. Set a different positive integer scale with `--resolution-scale`; the guided mode also prompts for it. The all-graphs overview is rendered at about half the selected scale (at least 1x) to keep the collage manageable. In combined reports, bar panels are stacked vertically, while pie and bubble panels use a near-square grid. Chart panels are narrower to reduce unused space. Bar lengths and bubble sizes use consistent scales across datasets. Bubble packing favors a round silhouette, is centered on its playtime-weighted center of mass, and has a close-fitting circular outline. Matching game titles share a colour across CSVs; punctuation, spacing, accents, common Roman-numeral suffixes, and small one-character spelling differences are normalized when matching. Colour keys are ordered top-to-bottom.

Hour distribution ratio is the normalized concentration ratio calculated from the listed titles' hours (unaccounted hours are excluded): **0** means hours are perfectly evenly spread across titles, and **1** means all listed hours belong to one title. Reports map the ratio to an exponential position from **0** to **100**: a ratio of **0** maps to 0, the **0.1 baseline** maps to 50 (the midpoint), and a ratio of **1** maps to 100. The displayed number is the position along the bar, not a percentage; hover over the browser bar to see the raw ratio. The raw ratio remains included in the Markdown report for reference.

## Python CLI requirements

- Python 3.10 or newer
- Pillow

Install the dependency with:

```text
python -m pip install -r requirements.txt
```

## Guided terminal mode

Run without arguments and follow the prompts. You can enter several CSV paths, one at a time; submit a blank path when finished. The tool then asks for an optional total for each file:

```text
python playtime_report.py
```

The default output folder is the shared CSV folder when all inputs are there, or the current folder when they are in different folders.

At the first CSV prompt, type `repeat` to reuse the inputs, totals, output folder, theme, and resolution scale from the last successful run. Those choices are also available with `python playtime_report.py --repeat`; use `--repeat --overwrite` to replace existing reports without a confirmation prompt. Pass `--resolution-scale` to override the saved scale.

## Command-line mode

```text
python playtime_report.py --csv steam_playtime_cas.csv
```

Include an all-time total to get the second bar and the `% of total` Markdown column:

```text
python playtime_report.py --csv steam_playtime_cas.csv --total-hours 20000
```

For multiple CSVs, repeat `--csv`. Repeat `--total-hours` in the same order, or use `none` for a file without a total:

```text
python playtime_report.py --csv player_a.csv --csv player_b.csv --total-hours 20000 --total-hours none
```

Multiple inputs produce a vertical stack of bar panels (`combined_playtime_report.jpg`), near-square grids of bubble and pie panels (`combined_playtime_bubble.jpg` and `combined_playtime_pie.jpg`), a single `combined_playtime_overview.jpg`, and one Markdown file with a separate titled table and hour distribution ratio position for each CSV. Each image panel is labeled with the original CSV filename (not its path). The overview places graph types left-to-right; datasets are stacked for bars and arranged in a grid for bubbles and pies.

Choose a different image resolution scale (default is `4`) with:

```text
python playtime_report.py --csv steam_playtime_cas.csv --resolution-scale 2
```

Choose a different output folder or replace existing results with:

```text
python playtime_report.py --csv steam_playtime_cas.csv --output-dir reports --overwrite
```

Use a dark gray background with:

```text
python playtime_report.py --csv steam_playtime_cas.csv --dark-mode --output-dir reports-dark
```

In guided mode, the tool asks whether to use dark mode.

Single-input output files are named `<csv-name>_playtime_report.jpg` (bar), `<csv-name>_playtime_bubble.jpg`, `<csv-name>_playtime_pie.jpg`, `<csv-name>_playtime_overview.jpg` (all three graphs), and `<csv-name>_playtime_report.md`.

The CSV should have a header row with recognizable title/game and playtime/hours columns (for example `Game,Playtime (hours)` or `game_name,playtime_hours`). A headerless two-column CSV is also accepted. Repeated game titles are combined, case-insensitively.

## JavaScript parser tests

With Node.js 18 or newer, run `npm test` from the repository root. The tests have no installed package dependencies and include Steam identifier parsing and CSV export coverage.
