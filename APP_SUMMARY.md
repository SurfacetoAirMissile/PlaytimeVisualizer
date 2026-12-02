# Playtime Visualizer — App Summary

Playtime Visualizer is a local-first, browser-based playtime visualizer with reviewed CSV imports, optional Steam Web API import, and a Python command-line tool for generating image and Markdown reports.

## Browser app

The browser app accepts one or more CSV files and can import public Steam game details through a local Node server. Uploaded CSVs and Steam imports open in a review table where titles and hours can be edited before adding them to the comparison. Image OCR is currently disabled. Steam imports support Steam Community profile URLs, SteamID64s, and vanity/custom IDs; the corrected Steam rows are downloaded as an hours-based CSV after confirmation. Imported datasets stay in the current page session by default; each dataset has an unchecked-by-default option to save it to IndexedDB in the user's browser on their device. Saved datasets return on later visits to the same site and browser.

Run `npm start` with Node.js 18 or newer. Steam imports require a `STEAM_API_KEY` environment variable on the server; the key is never sent to the browser. The static site can be hosted on GitHub Pages for CSV imports, but Steam import requires a configured same-origin backend.

## Python CLI report behavior

The app reads a CSV containing game titles and hours played, combines duplicate titles, and calculates each game's share of the recorded hours. An optional total-hours value can be supplied for each CSV; the app then shows time not represented in the CSV as unaccounted hours.

It produces bar, bubble, and pie chart images, an all-graphs overview, and a Markdown table of titles, hours, and percentages. Each dataset gets a normalized hour distribution ratio from 0 (evenly spread across titles) to 1 (all hours in one title), displayed as a position on an exponential 0–100 scale with 0.1 at the midpoint. When several CSV files are provided, bar panels are stacked vertically and pie/bubble panels are arranged in a near-square grid; the tables and positions are collected in one Markdown report. Users can choose a positive integer resolution scale, defaulting to 4x.

## Running the Python CLI

Install the dependency with `python -m pip install -r requirements.txt`, then run `python playtime_report.py` for guided prompts. For a direct run, use `--csv path/to/file.csv`; repeat `--csv` to process more than one file. Use `--total-hours` to provide an optional total for each CSV.

The CSV should have a title/game column and a playtime-hours column. Common header names are detected automatically. Use `--resolution-scale INTEGER` in command-line mode, or enter a scale in the guided prompt, to control image resolution.
