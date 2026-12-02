# Playtime Report

A small terminal-driven tool that turns a CSV of game titles and playtime hours into:

- a white-background JPG with a proportional bar chart and a compact colour key;
- a bubble-chart JPG, with circle area proportional to playtime;
- a pie-chart JPG showing playtime shares; and
- a Markdown table with each game's hours and percentage share.

If an all-time total is supplied, the bar JPG includes a second bar, the pie JPG shows a second pie, and missing hours are shown in gray. The bubble JPG adds a gray bubble for missing hours. The Markdown table also includes each game's percentage of that all-time total.

Bar-segment numbers map to the compact colour key below the chart. The bubble chart packs circles together with area proportional to playtime; titles appear inside circles where they fit, and the colour key identifies every bubble. These layouts keep text readable without overlap or spill. Long key entries are shortened to fit; the Markdown table retains full titles.

Detailed graph images are rendered at four times the previous pixel dimensions. The optional all-graphs overview is 2x to keep a large collage manageable. Matching game titles share a colour across CSVs; punctuation, spacing, accents, common Roman-numeral suffixes, and small one-character spelling differences are normalized when matching. Colour keys are ordered top-to-bottom, then left-to-right.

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

Multiple inputs produce one side-by-side image per graph type (`combined_playtime_report.jpg`, `combined_playtime_bubble.jpg`, and `combined_playtime_pie.jpg`), a single `combined_playtime_overview.jpg` with all three images stacked, and one Markdown file with a separate titled table for each CSV. Each image panel is labeled with the original CSV filename (not its path).

Choose a different output folder or replace existing results with:

```text
python playtime_report.py --csv steam_playtime_cas.csv --output-dir reports --overwrite
```

Use a dark gray background with:

```text
python playtime_report.py --csv steam_playtime_cas.csv --dark-mode --output-dir reports-dark
```

In guided mode, the tool asks whether to use dark mode.

Single-input output files are named `<csv-name>_playtime_report.jpg` (bar), `<csv-name>_playtime_bubble.jpg`, `<csv-name>_playtime_pie.jpg`, and `<csv-name>_playtime_report.md`.

The CSV should have a header row with recognizable title/game and playtime/hours columns (for example `Game,Playtime (hours)` or `game_name,playtime_hours`). A headerless two-column CSV is also accepted. Repeated game titles are combined, case-insensitively.
