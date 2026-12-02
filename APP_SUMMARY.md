# Playtime Studio — App Summary

Playtime Studio is a static, browser-based playtime visualizer with a Python command-line tool for generating image and Markdown reports.

## Browser app

The GitHub Pages-compatible site accepts one or more CSV files in the browser, displays game tables and bar, pie, and bubble charts, and allows each uploaded dataset to have an editable display name. CSV files are parsed locally; data and names stay in memory for the current tab only and are not uploaded or persisted.

The static site is served directly from `index.html` and needs no build step. Its dataset store is isolated behind an async repository interface so a server-backed implementation can be added later.

## Python CLI report behavior

The app reads a CSV containing game titles and hours played, combines duplicate titles, and calculates each game's share of the recorded hours. An optional total-hours value can be supplied for each CSV; the app then shows time not represented in the CSV as unaccounted hours.

It produces bar, bubble, and pie chart images, an all-graphs overview, and a Markdown table of titles, hours, and percentages. Each dataset also gets a normalized playtime-similarity score from 0 (evenly spread across titles) to 1 (all hours in one title). When several CSV files are provided, bar panels are stacked vertically and pie/bubble panels are arranged in a near-square grid; the tables and scores are collected in one Markdown report. Users can choose a positive integer resolution scale, defaulting to 4x.

## Running the Python CLI

Install the dependency with `python -m pip install -r requirements.txt`, then run `python playtime_report.py` for guided prompts. For a direct run, use `--csv path/to/file.csv`; repeat `--csv` to process more than one file. Use `--total-hours` to provide an optional total for each CSV.

The CSV should have a title/game column and a playtime-hours column. Common header names are detected automatically. Use `--resolution-scale INTEGER` in command-line mode, or enter a scale in the guided prompt, to control image resolution.
