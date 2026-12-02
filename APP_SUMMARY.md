# Playtime Report — App Summary

Playtime Report is a small Python command-line tool for turning game-playtime CSV files into visual reports.

## How it works

The app reads a CSV containing game titles and hours played, combines duplicate titles, and calculates each game's share of the recorded hours. An optional total-hours value can be supplied for each CSV; the app then shows time not represented in the CSV as unaccounted hours.

It produces bar, bubble, and pie chart images, along with a Markdown table of titles, hours, and percentages. When several CSV files are provided, each file is reported separately in its own chart panel, and the tables are collected in one Markdown report.

## Running it

Install the dependency with `python -m pip install -r requirements.txt`, then run `python playtime_report.py` for guided prompts. For a direct run, use `--csv path/to/file.csv`; repeat `--csv` to process more than one file. Use `--total-hours` to provide an optional total for each CSV.

The CSV should have a title/game column and a playtime-hours column. Common header names are detected automatically.
