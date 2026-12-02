# Playtime Report — App Summary

Playtime Report is a small Python command-line tool for turning game-playtime CSV files into visual reports.

## How it works

The app reads a CSV containing game titles and hours played, combines duplicate titles, and calculates each game's share of the recorded hours. An optional total-hours value can be supplied for each CSV; the app then shows time not represented in the CSV as unaccounted hours.

It produces bar, bubble, and pie chart images, an all-graphs overview, and a Markdown table of titles, hours, and percentages. Each dataset also gets a normalized playtime-similarity score from 0 (evenly spread across titles) to 1 (all hours in one title). When several CSV files are provided, bar panels are stacked vertically and pie/bubble panels are arranged in a near-square grid; the tables and scores are collected in one Markdown report. Users can choose a positive integer resolution scale, defaulting to 4x.

## Running it

Install the dependency with `python -m pip install -r requirements.txt`, then run `python playtime_report.py` for guided prompts. For a direct run, use `--csv path/to/file.csv`; repeat `--csv` to process more than one file. Use `--total-hours` to provide an optional total for each CSV.

The CSV should have a title/game column and a playtime-hours column. Common header names are detected automatically. Use `--resolution-scale INTEGER` in command-line mode, or enter a scale in the guided prompt, to control image resolution.
