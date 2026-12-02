# Playtime Report

A small terminal-driven tool that turns a CSV of game titles and playtime hours into:

- a white-background JPG with a proportional bar chart and a compact colour key;
- a bubble-chart JPG, with circle area proportional to playtime;
- a pie-chart JPG showing playtime shares; and
- a Markdown table with each game's hours, percentage share, and a playtime-similarity score.

If an all-time total is supplied, the bar JPG includes a second bar, the pie JPG shows a second pie, and missing hours are shown in gray. The bubble JPG adds a gray bubble for missing hours. The Markdown table also includes each game's percentage of that all-time total.

Bar-segment numbers map to the compact colour key below the chart. The bubble chart packs circles together with area proportional to playtime; titles appear inside circles where they fit, and its colour key is in a column to the right. The pie chart uses the same right-hand key layout. Long key entries are shortened to fit; the Markdown table retains full titles.

Detailed graph images default to four times the base pixel dimensions. Set a different positive integer scale with `--resolution-scale`; the guided mode also prompts for it. The all-graphs overview is rendered at about half the selected scale (at least 1x) to keep the collage manageable. In combined reports, bar panels are stacked vertically, while pie and bubble panels use a near-square grid. Chart panels are narrower to reduce unused space. Bar lengths and bubble sizes use consistent scales across datasets. Bubble packing favors a round silhouette, is centered on its playtime-weighted center of mass, and has a close-fitting circular outline. Matching game titles share a colour across CSVs; punctuation, spacing, accents, common Roman-numeral suffixes, and small one-character spelling differences are normalized when matching. Colour keys are ordered top-to-bottom.

The playtime-similarity score is a normalized concentration score calculated from the listed titles' hours (unaccounted hours are excluded): **0** means hours are perfectly evenly spread across titles, and **1** means all listed hours belong to one title. The score is included in each chart panel and in the Markdown report.

## Requirements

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

Multiple inputs produce a vertical stack of bar panels (`combined_playtime_report.jpg`), near-square grids of bubble and pie panels (`combined_playtime_bubble.jpg` and `combined_playtime_pie.jpg`), a single `combined_playtime_overview.jpg`, and one Markdown file with a separate titled table and score for each CSV. Each image panel is labeled with the original CSV filename (not its path). The overview places graph types left-to-right; datasets are stacked for bars and arranged in a grid for bubbles and pies.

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
