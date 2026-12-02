#!/usr/bin/env python3
"""Create playtime chart images and Markdown reports from one or more CSV files."""

from __future__ import annotations

import argparse
import colorsys
import csv
import difflib
import functools
import json
import math
import os
import random
import re
import sys
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Iterable

from PIL import Image, ImageDraw, ImageFont


DEFAULT_RENDER_SCALE = 4
RENDER_SCALE = DEFAULT_RENDER_SCALE
GRAY = (184, 184, 184)
HOUR_DISTRIBUTION_RATIO_BASELINE = 0.1
EXPONENTIAL_SCALE_STRENGTH = 2
# Reverse the curve above the baseline so nearby higher ratios use more of the scale.
UPPER_EXPONENTIAL_SCALE_STRENGTH = -2


@dataclass(frozen=True)
class Theme:
    background: tuple[int, int, int]
    text: tuple[int, int, int]
    secondary_text: tuple[int, int, int]
    outline: tuple[int, int, int]
    divider: tuple[int, int, int]


LIGHT_THEME = Theme((255, 255, 255), (25, 25, 25), (90, 90, 90), (65, 65, 65), (210, 210, 210))
DARK_THEME = Theme((43, 45, 49), (238, 240, 243), (185, 190, 197), (155, 160, 168), (88, 92, 100))


@functools.lru_cache(maxsize=128)
def scaled_font(path: str | None, size: int, scale: int) -> ImageFont.ImageFont:
    if path:
        return ImageFont.truetype(path, size=size * scale)
    return ImageFont.load_default(size=size * scale)


class ScaledDraw:
    """Draw at the selected output resolution while keeping layout in base pixels."""

    def __init__(self, image: Image.Image, scale: int = DEFAULT_RENDER_SCALE):
        self.draw = ImageDraw.Draw(image)
        self.scale = scale

    def _scale_coords(self, coords):
        if coords and isinstance(coords[0], (tuple, list)):
            return [(point[0] * self.scale, point[1] * self.scale) for point in coords]
        return tuple(value * self.scale for value in coords)

    def _scaled_font(self, font: ImageFont.ImageFont | None) -> ImageFont.ImageFont | None:
        if font is None:
            return None
        path = getattr(font, "path", None)
        if not isinstance(path, str):
            path = None
        return scaled_font(path, getattr(font, "size", 12), self.scale)

    def text(self, xy, text, *, font=None, **kwargs):
        position = (xy[0] * self.scale, xy[1] * self.scale)
        return self.draw.text(position, text, font=self._scaled_font(font), **kwargs)

    def textbbox(self, xy, text, *, font=None, **kwargs):
        return self.draw.textbbox(xy, text, font=font, **kwargs)

    def rectangle(self, xy, **kwargs):
        if "width" in kwargs:
            kwargs["width"] *= self.scale
        return self.draw.rectangle(self._scale_coords(xy), **kwargs)

    def ellipse(self, xy, **kwargs):
        if "width" in kwargs:
            kwargs["width"] *= self.scale
        return self.draw.ellipse(self._scale_coords(xy), **kwargs)

    def pieslice(self, xy, start, end, **kwargs):
        if "width" in kwargs:
            kwargs["width"] *= self.scale
        return self.draw.pieslice(self._scale_coords(xy), start, end, **kwargs)

    def line(self, xy, **kwargs):
        if "width" in kwargs:
            kwargs["width"] *= self.scale
        return self.draw.line(self._scale_coords(xy), **kwargs)


@dataclass
class Game:
    title: str
    hours: float


def normalized_header(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.casefold())


def parse_hours(value: str, *, row_number: int | None = None) -> float:
    cleaned = value.strip().replace(",", "")
    try:
        result = float(cleaned)
    except ValueError as exc:
        where = f" on row {row_number}" if row_number is not None else ""
        raise ValueError(f"Expected a numeric playtime{where}, got {value!r}.") from exc
    if not math.isfinite(result) or result < 0:
        where = f" on row {row_number}" if row_number is not None else ""
        raise ValueError(f"Playtime{where} must be a finite, non-negative number.")
    return result


def load_games(csv_path: Path) -> list[Game]:
    try:
        with csv_path.open("r", encoding="utf-8-sig", newline="") as source:
            sample = source.read(4096)
            source.seek(0)
            try:
                dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
            except csv.Error:
                dialect = csv.excel
            rows = list(csv.reader(source, dialect))
    except OSError as exc:
        raise ValueError(f"Could not read CSV file {csv_path}: {exc}") from exc

    rows = [row for row in rows if any(cell.strip() for cell in row)]
    if not rows:
        raise ValueError("The CSV file is empty.")

    title_names = {"game", "games", "gamename", "gametitle", "title", "name", "app", "appname", "product"}
    hour_names = {
        "hours", "hour", "playtime", "playtimehours", "playtimeinhours",
        "hoursplayed", "totalhours", "totalplaytimehours",
    }
    first_row = [normalized_header(cell) for cell in rows[0]]
    title_index = next((i for i, name in enumerate(first_row) if name in title_names), None)
    hours_index = next((i for i, name in enumerate(first_row) if name in hour_names), None)

    if title_index is not None and hours_index is not None:
        data_rows = rows[1:]
        first_data_row_number = 2
    else:
        # Headerless two-column CSVs are supported when the first row is numeric in column 2.
        if len(rows[0]) >= 2:
            try:
                parse_hours(rows[0][1])
                data_rows = rows
                title_index, hours_index = 0, 1
                first_data_row_number = 1
            except ValueError:
                data_rows = rows[1:]
                title_index, hours_index = 0, 1
                first_data_row_number = 2
        else:
            raise ValueError("CSV needs a title column and a playtime-hours column.")

    totals: dict[str, Game] = {}
    for row_number, row in enumerate(data_rows, start=first_data_row_number):
        if max(title_index, hours_index) >= len(row):
            raise ValueError(f"CSV row {row_number} does not contain the expected columns.")
        title = row[title_index].strip()
        if not title:
            continue
        hours = parse_hours(row[hours_index], row_number=row_number)
        key = title.casefold()
        if key in totals:
            totals[key].hours += hours
        else:
            totals[key] = Game(title=title, hours=hours)

    games = list(totals.values())
    if not games:
        raise ValueError("No game titles with playtime were found in the CSV.")
    csv_total = sum(game.hours for game in games)
    if not math.isfinite(csv_total):
        raise ValueError("The total playtime in the CSV is too large to calculate safely.")
    if csv_total <= 0:
        raise ValueError("The total playtime in the CSV must be greater than zero.")
    return games


def format_number(value: float) -> str:
    return f"{value:,.2f}".rstrip("0").rstrip(".")


def hour_distribution_ratio(games: list[Game]) -> float:
    """Return normalized HHI: 0 is an even split and 1 is all playtime in one title."""
    positive_hours = [game.hours for game in games if game.hours > 0]
    title_count = len(positive_hours)
    if title_count <= 1:
        return 1.0
    total = sum(positive_hours)
    shares = [hours / total for hours in positive_hours]
    concentration = sum(share * share for share in shares)
    even_split_concentration = 1 / title_count
    normalized_concentration = (concentration - even_split_concentration) / (1 - even_split_concentration)
    return min(1.0, max(0.0, normalized_concentration))


def hour_distribution_ratio_scale_position(ratio: float) -> float:
    """Map the ratio to a 0–100 scale, preserving the lower curve and spreading values above 0.1."""
    bounded_ratio = min(1.0, max(0.0, ratio))

    def exponential_progress(value: float, strength: float) -> float:
        return math.expm1(strength * value) / math.expm1(strength)

    if bounded_ratio <= HOUR_DISTRIBUTION_RATIO_BASELINE:
        return 50 * exponential_progress(
            bounded_ratio / HOUR_DISTRIBUTION_RATIO_BASELINE,
            EXPONENTIAL_SCALE_STRENGTH,
        )
    return 50 + 50 * exponential_progress(
        (bounded_ratio - HOUR_DISTRIBUTION_RATIO_BASELINE) / (1 - HOUR_DISTRIBUTION_RATIO_BASELINE),
        UPPER_EXPONENTIAL_SCALE_STRENGTH,
    )


def format_hour_distribution_ratio_position(ratio: float) -> str:
    """Format the 0–100 scale position as a whole number."""
    return str(math.floor(hour_distribution_ratio_scale_position(ratio) + 0.5))


def load_font(size: int) -> ImageFont.ImageFont:
    candidates = (
        "arial.ttf",
        r"C:\Windows\Fonts\arial.ttf",
        "DejaVuSans.ttf",
    )
    for candidate in candidates:
        try:
            return ImageFont.truetype(candidate, size=size)
        except OSError:
            pass
    return ImageFont.load_default(size=size)


def make_colors(count: int) -> list[tuple[int, int, int]]:
    rng = random.SystemRandom()
    colors: list[tuple[int, int, int]] = []
    used_hues: list[float] = []
    for _ in range(count):
        hue = rng.random()
        # Avoid colours that are nearly identical when the CSV has a small number of games.
        for _attempt in range(12):
            if all(min(abs(hue - other), 1 - abs(hue - other)) > 0.035 for other in used_hues):
                break
            hue = rng.random()
        used_hues.append(hue)
        red, green, blue = colorsys.hsv_to_rgb(hue, rng.uniform(0.52, 0.78), rng.uniform(0.78, 0.96))
        colors.append((round(red * 255), round(green * 255), round(blue * 255)))
    return colors


def normalized_game_key(title: str) -> str:
    text = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode("ascii").casefold()
    roman_numerals = {"ii": "2", "iii": "3", "iv": "4", "v": "5", "vi": "6"}
    text = re.sub(r"\b(vi|iv|v|iii|ii)\b", lambda match: roman_numerals[match.group(1)], text)
    text = re.sub(r"\bi\s*$", "1", text)
    key = re.sub(r"[^a-z0-9]", "", text)
    return key or title.casefold().strip()


def shared_color_palettes(game_lists: list[list[Game]]) -> list[list[tuple[int, int, int]]]:
    """Use one color per normalized game name across every input CSV."""
    roots: list[str] = []
    aliases: dict[str, str] = {}
    keys_by_file: list[list[str]] = []
    for games in game_lists:
        file_keys = []
        for game in games:
            key = normalized_game_key(game.title)
            if key not in aliases:
                root = next(
                    (
                        known
                        for known in roots
                        if min(len(key), len(known)) >= 7
                        and abs(len(key) - len(known)) <= 1
                        and re.findall(r"\d+", key) == re.findall(r"\d+", known)
                        and difflib.SequenceMatcher(None, key, known, autojunk=False).ratio() >= 0.92
                    ),
                    None,
                )
                if root is None:
                    root = key
                    roots.append(root)
                aliases[key] = root
            file_keys.append(aliases[key])
        keys_by_file.append(file_keys)

    colours = dict(zip(roots, make_colors(len(roots))))
    return [[colours[key] for key in file_keys] for file_keys in keys_by_file]


ChartEntry = tuple[int, str, float, tuple[int, int, int]]


def chart_entries(games: list[Game], colours: list[tuple[int, int, int]], total_hours: float | None = None) -> list[ChartEntry]:
    entries = [(i, game.title, game.hours, colours[i - 1]) for i, game in enumerate(games, start=1)]
    if total_hours is not None:
        unaccounted = max(0.0, total_hours - sum(game.hours for game in games))
        if unaccounted > 0:
            entries.append((len(games) + 1, "Unaccounted", unaccounted, GRAY))
    return entries


def fitted_text(text: str, font: ImageFont.ImageFont, max_width: int) -> str:
    if font.getlength(text) <= max_width:
        return text
    while text:
        candidate = text.rstrip() + "…"
        if font.getlength(candidate) <= max_width:
            return candidate
        text = text[:-1]
    return "…"


def draw_legend(
    draw: ScaledDraw,
    entries: list[ChartEntry],
    x: int,
    y: int,
    width: int,
    *,
    columns: int = 3,
    font: ImageFont.ImageFont | None = None,
    row_height: int = 30,
    theme: Theme = LIGHT_THEME,
) -> int:
    font = font or load_font(16)
    cell_width = width // columns
    row_count = max(1, math.ceil(len(entries) / columns))
    swatch = 15
    for position, (number, title, hours, colour) in enumerate(entries):
        column, row = divmod(position, row_count)
        cell_x = x + column * cell_width
        label = f"{number:02d}. {title} — {format_number(hours)} h"
        label = fitted_text(label, font, max(1, cell_width - swatch - 16))
        top = y + row * row_height
        draw.rectangle((cell_x, top + 5, cell_x + swatch, top + 5 + swatch), fill=colour, outline=theme.outline)
        draw.text((cell_x + swatch + 8, top), label, font=font, fill=theme.text)
    return row_count * row_height


def draw_title(
    draw: ScaledDraw,
    text: str,
    width: int,
    y: int,
    font: ImageFont.ImageFont,
    theme: Theme = LIGHT_THEME,
) -> None:
    text = fitted_text(text, font, width - 100)
    bounds = draw.textbbox((0, 0), text, font=font)
    draw.text(((width - (bounds[2] - bounds[0])) // 2, y), text, font=font, fill=theme.text)


def draw_source_name(
    draw: ScaledDraw,
    source_name: str,
    width: int,
    y: int = 18,
    theme: Theme = LIGHT_THEME,
    hour_distribution_ratio: float | None = None,
) -> None:
    if hour_distribution_ratio is not None:
        position = format_hour_distribution_ratio_position(hour_distribution_ratio)
        source_name = f"{source_name} — Hour distribution ratio: {position}/100"
    font = load_font(23)
    for size in (23, 20, 18, 16, 14, 12, 10):
        font = load_font(size)
        if font.getlength(source_name) <= width - 100:
            break
    draw_title(draw, source_name, width, y, font, theme)


def draw_bar(
    draw: ScaledDraw,
    entries: list[ChartEntry],
    denominator: float,
    x: int,
    y: int,
    width: int,
    *,
    heading: str,
    theme: Theme = LIGHT_THEME,
) -> None:
    heading_font = load_font(25)
    small_font = load_font(16)
    segment_font_sizes = (14, 12, 10)
    draw.text((x, y), fitted_text(heading, heading_font, width), font=heading_font, fill=theme.text)
    bar_y = y + 40
    bar_height = 54
    cumulative = 0.0
    for number, title, hours, colour in entries:
        left = x + round(cumulative / denominator * width)
        cumulative += hours
        right = x + round(cumulative / denominator * width)
        if right > left:
            draw.rectangle((left, bar_y, right - 1, bar_y + bar_height - 1), fill=colour)
            segment_width = right - left
            red, green, blue = colour
            brightness = (red * 299 + green * 587 + blue * 114) / 1000
            ink = (25, 25, 25) if brightness > 150 else (255, 255, 255)
            label_drawn = False
            for font_size in segment_font_sizes:
                title_font = load_font(font_size)
                lines = wrapped_circle_title(title, title_font, segment_width - 8)
                if not lines or len(lines) > 2:
                    continue
                line_height = title_font.getbbox("Ag")[3] - title_font.getbbox("Ag")[1]
                total_height = len(lines) * line_height + (len(lines) - 1) * 2
                if total_height > bar_height - 8:
                    continue
                first_y = bar_y + (bar_height - total_height) / 2
                for line_index, line in enumerate(lines):
                    bounds = draw.textbbox((0, 0), line, font=title_font)
                    draw.text(
                        (left + (segment_width - (bounds[2] - bounds[0])) / 2, first_y + line_index * (line_height + 2)),
                        line,
                        font=title_font,
                        fill=ink,
                    )
                label_drawn = True
                break
            if not label_drawn and segment_width >= 34:
                marker = f"{number:02d}"
                box = draw.textbbox((0, 0), marker, font=small_font)
                marker_width = box[2] - box[0]
                draw.text((left + (segment_width - marker_width) // 2, bar_y + 18), marker, font=small_font, fill=ink)
    draw.rectangle((x, bar_y, x + width - 1, bar_y + bar_height - 1), outline=theme.outline, width=2)
    draw.text((x, bar_y + bar_height + 8), "0 h", font=small_font, fill=theme.secondary_text)
    end_label = f"{format_number(denominator)} h"
    end_box = draw.textbbox((0, 0), end_label, font=small_font)
    draw.text((x + width - (end_box[2] - end_box[0]), bar_y + bar_height + 8), end_label, font=small_font, fill=theme.secondary_text)


def render_bar_chart(
    games: list[Game],
    total_hours: float | None,
    colours: list[tuple[int, int, int]],
    source_name: str = "",
    theme: Theme = LIGHT_THEME,
    bar_scale_denominator: float | None = None,
    resolution_scale: int = DEFAULT_RENDER_SCALE,
) -> Image.Image:
    width = 1500
    left = 100
    bar_width = 1300
    csv_total = sum(game.hours for game in games)
    csv_entries = chart_entries(games, colours)
    groups = [(csv_entries, csv_total, f"CSV titles only — {format_number(csv_total)} hours")]
    if total_hours is not None:
        groups.append((chart_entries(games, colours, total_hours), total_hours, f"All hours — {format_number(total_hours)} hours"))
    scale_denominator = bar_scale_denominator or max(denominator for _entries, denominator, _heading in groups)

    legend_entries = chart_entries(games, colours, total_hours)
    legend_height = math.ceil(len(legend_entries) / 3) * 30
    height = 90 + len(groups) * 145 + 58 + legend_height + 50
    image = Image.new("RGB", (width * resolution_scale, height * resolution_scale), theme.background)
    draw = ScaledDraw(image, resolution_scale)
    if source_name:
        draw_source_name(
            draw,
            source_name,
            width,
            theme=theme,
            hour_distribution_ratio=hour_distribution_ratio(games),
        )
    draw_title(draw, "Playtime by title", width, 54, load_font(34), theme)
    y = 120
    for entries, _denominator, heading in groups:
        draw_bar(draw, entries, scale_denominator, left, y, bar_width, heading=heading, theme=theme)
        y += 145
    legend_y = y + 20
    draw.text((100, legend_y - 30), "Colour key (numbers match the bar segments)", font=load_font(19), fill=theme.text)
    draw_legend(draw, legend_entries, 100, legend_y, width - 200, columns=3, theme=theme)
    return image


@dataclass
class PackedBubble:
    entry: ChartEntry
    radius: float
    x: float = 0.0
    y: float = 0.0


def place_tangent(first: PackedBubble, second: PackedBubble, new: PackedBubble) -> None:
    """Place new tangent to two existing circles, on one side of their center line."""
    dx = second.x - first.x
    dy = second.y - first.y
    distance_squared = dx * dx + dy * dy
    if distance_squared <= 1e-12:
        new.x = first.x + first.radius + new.radius
        new.y = first.y
        return

    first_distance = first.radius + new.radius
    second_distance = second.radius + new.radius
    along = (first_distance**2 + distance_squared - second_distance**2) / (2 * distance_squared)
    height_squared = max(0.0, first_distance**2 / distance_squared - along**2)
    height = math.sqrt(height_squared)
    new.x = first.x + along * dx - height * dy
    new.y = first.y + along * dy + height * dx


def circle_overlaps(candidate: PackedBubble, placed: list[PackedBubble]) -> bool:
    for other in placed:
        minimum_distance = candidate.radius + other.radius - 1e-6
        dx = candidate.x - other.x
        dy = candidate.y - other.y
        if dx * dx + dy * dy < minimum_distance * minimum_distance:
            return True
    return False


def packing_score(candidate: PackedBubble, placed: list[PackedBubble]) -> float:
    cluster = [*placed, candidate]
    center = bubble_center_of_mass(cluster)
    # Minimize the radius around the playtime-weighted center, not a rectangular
    # bounding box. This keeps the silhouette round as additional bubbles are placed.
    return bubble_extent_from_center(cluster, center) ** 2


def pack_bubbles(entries: list[ChartEntry]) -> tuple[list[PackedBubble], tuple[float, float, float, float]]:
    """Pack area-proportional circles into a compact, round, non-overlapping cluster."""
    bubbles = [PackedBubble(entry, math.sqrt(entry[2])) for entry in entries if entry[2] > 0]
    bubbles.sort(key=lambda bubble: bubble.radius, reverse=True)
    if not bubbles:
        raise ValueError("Cannot draw a bubble chart without positive playtime.")
    bubbles[0].x = 0.0
    bubbles[0].y = 0.0
    if len(bubbles) > 1:
        bubbles[1].x = bubbles[0].radius + bubbles[1].radius
        bubbles[1].y = 0.0
    if len(bubbles) > 2:
        bubbles[2].x = 0.0
        bubbles[2].y = -(bubbles[0].radius + bubbles[2].radius)
        place_tangent(bubbles[1], bubbles[0], bubbles[2])

    for bubble_index in range(3, len(bubbles)):
        candidate = bubbles[bubble_index]
        placed = bubbles[:bubble_index]
        best_position: tuple[float, float] | None = None
        best_score = math.inf

        # Tangencies to nearby pairs create the tight, interlocking silhouette.
        pairs = []
        for i, first in enumerate(placed):
            for second in placed[i + 1:]:
                dx = second.x - first.x
                dy = second.y - first.y
                pairs.append((dx * dx + dy * dy, first, second))
        pairs.sort(key=lambda pair: pair[0])
        for _distance_squared, first, second in pairs[:120]:
            place_tangent(first, second, candidate)
            candidate_positions = [(candidate.x, candidate.y)]
            # The other intersection is the reflection of this one over the pair axis.
            dx = second.x - first.x
            dy = second.y - first.y
            distance = math.hypot(dx, dy)
            if distance > 1e-12:
                first_distance = first.radius + candidate.radius
                second_distance = second.radius + candidate.radius
                along = (first_distance**2 + distance**2 - second_distance**2) / (2 * distance)
                height = math.sqrt(max(0.0, first_distance**2 - along**2))
                base_x = first.x + along * dx / distance
                base_y = first.y + along * dy / distance
                candidate_positions.append((base_x + height * dy / distance, base_y - height * dx / distance))

            for x, y in candidate_positions:
                candidate.x, candidate.y = x, y
                if circle_overlaps(candidate, placed):
                    continue
                score = packing_score(candidate, placed)
                if score < best_score:
                    best_score = score
                    best_position = (x, y)

        if best_position is None:
            # Fallback: search around the existing cluster in expanding rings.
            center_x, center_y = bubble_center_of_mass(placed)
            step = max(candidate.radius * 0.55, 1.0)
            for ring in range(1, 200):
                search_radius = ring * step
                for angle_index in range(72):
                    angle = angle_index * (2 * math.pi / 72)
                    candidate.x = center_x + math.cos(angle) * search_radius
                    candidate.y = center_y + math.sin(angle) * search_radius
                    if circle_overlaps(candidate, placed):
                        continue
                    score = packing_score(candidate, placed)
                    if score < best_score:
                        best_score = score
                        best_position = (candidate.x, candidate.y)
                if best_position is not None:
                    break
        if best_position is None:
            raise RuntimeError("Could not find a non-overlapping position for a bubble.")
        candidate.x, candidate.y = best_position

    bounds = (
        min(bubble.x - bubble.radius for bubble in bubbles),
        min(bubble.y - bubble.radius for bubble in bubbles),
        max(bubble.x + bubble.radius for bubble in bubbles),
        max(bubble.y + bubble.radius for bubble in bubbles),
    )
    return bubbles, bounds


def bubble_center_of_mass(bubbles: list[PackedBubble]) -> tuple[float, float]:
    total_hours = sum(bubble.entry[2] for bubble in bubbles)
    return (
        sum(bubble.x * bubble.entry[2] for bubble in bubbles) / total_hours,
        sum(bubble.y * bubble.entry[2] for bubble in bubbles) / total_hours,
    )


def bubble_extent_from_center(bubbles: list[PackedBubble], center: tuple[float, float]) -> float:
    center_x, center_y = center
    return max(math.hypot(bubble.x - center_x, bubble.y - center_y) + bubble.radius for bubble in bubbles)


def shared_bubble_scale(
    reports: list[tuple[Path, list[Game], float | None, list[tuple[int, int, int]]]],
) -> float:
    """Use one area-to-pixel scale for every dataset, fitting all bubbles in the same circle."""
    largest_extent = 0.0
    for _csv_path, games, total_hours, colours in reports:
        bubbles, _bounds = pack_bubbles(chart_entries(games, colours, total_hours))
        center = bubble_center_of_mass(bubbles)
        largest_extent = max(largest_extent, bubble_extent_from_center(bubbles, center))
    return 350 / largest_extent


def wrapped_circle_title(title: str, font: ImageFont.ImageFont, max_width: float) -> list[str] | None:
    words = title.split()
    if not words:
        return None
    lines: list[str] = []
    current = ""
    for word in words:
        if font.getlength(word) > max_width:
            return None
        candidate = f"{current} {word}".strip()
        if current and font.getlength(candidate) > max_width:
            lines.append(current)
            current = word
        else:
            current = candidate
    if current:
        lines.append(current)
    return lines if len(lines) <= 3 else None


def draw_bubble_text(
    draw: ScaledDraw,
    bubble: PackedBubble,
    center_x: int,
    center_y: int,
    radius: float,
) -> None:
    number, title, _hours, colour = bubble.entry
    initial_size = min(24, max(10, round(radius * 0.19)))
    for size in range(initial_size, 8, -1):
        font = load_font(size)
        lines = wrapped_circle_title(title, font, radius * 1.42)
        if not lines:
            continue
        line_height = font.getbbox("Ag")[3] - font.getbbox("Ag")[1]
        total_height = len(lines) * line_height + (len(lines) - 1) * 2
        if total_height > radius * 1.15:
            continue
        red, green, blue = colour
        brightness = (red * 299 + green * 587 + blue * 114) / 1000
        ink = (25, 25, 25) if brightness > 150 else (255, 255, 255)
        first_y = center_y - total_height / 2
        for line_index, line in enumerate(lines):
            bounds = draw.textbbox((0, 0), line, font=font)
            draw.text(
                (center_x - (bounds[2] - bounds[0]) / 2, first_y + line_index * (line_height + 2)),
                line,
                font=font,
                fill=ink,
            )
        return

    if radius >= 14:
        font = load_font(min(16, max(10, round(radius * 0.55))))
        marker = f"{number:02d}"
        bounds = draw.textbbox((0, 0), marker, font=font)
        red, green, blue = colour
        brightness = (red * 299 + green * 587 + blue * 114) / 1000
        ink = (25, 25, 25) if brightness > 150 else (255, 255, 255)
        draw.text(
            (center_x - (bounds[2] - bounds[0]) / 2, center_y - (bounds[3] - bounds[1]) / 2),
            marker,
            font=font,
            fill=ink,
        )


def render_bubble_chart(
    games: list[Game],
    total_hours: float | None,
    colours: list[tuple[int, int, int]],
    source_name: str = "",
    theme: Theme = LIGHT_THEME,
    bubble_scale: float | None = None,
    resolution_scale: int = DEFAULT_RENDER_SCALE,
) -> Image.Image:
    width = 1500
    plot_center_x = 400
    plot_center_y = 500
    max_cluster_radius = 350
    legend_x = 890
    legend_y = 145
    entries = chart_entries(games, colours, total_hours)
    bubbles, _bounds = pack_bubbles(entries)
    center_x, center_y = bubble_center_of_mass(bubbles)
    cluster_radius = bubble_extent_from_center(bubbles, (center_x, center_y))
    if bubble_scale is None:
        bubble_scale = max_cluster_radius / cluster_radius
    legend_height = len(entries) * 30
    height = max(1000, legend_y + legend_height + 65)
    image = Image.new("RGB", (width * resolution_scale, height * resolution_scale), theme.background)
    draw = ScaledDraw(image, resolution_scale)
    if source_name:
        draw_source_name(
            draw,
            source_name,
            width,
            theme=theme,
            hour_distribution_ratio=hour_distribution_ratio(games),
        )
    draw_title(draw, "Playtime bubbles — circle area represents hours", width, 54, load_font(32), theme)
    draw.text((legend_x, 105), "Colour key (small bubbles use their numbers)", font=load_font(19), fill=theme.text)
    frame_radius = cluster_radius * bubble_scale + 4
    draw.ellipse(
        (plot_center_x - frame_radius, plot_center_y - frame_radius,
         plot_center_x + frame_radius, plot_center_y + frame_radius),
        outline=theme.divider,
        width=2,
    )
    draw.text((100, 105), "Layout centered on the playtime-weighted center of mass", font=load_font(16), fill=theme.secondary_text)

    for bubble in bubbles:
        bubble_x = round(plot_center_x + (bubble.x - center_x) * bubble_scale)
        bubble_y = round(plot_center_y + (bubble.y - center_y) * bubble_scale)
        radius = bubble.radius * bubble_scale
        bounds = (round(bubble_x - radius), round(bubble_y - radius), round(bubble_x + radius), round(bubble_y + radius))
        number, _title, _hours, colour = bubble.entry
        draw.ellipse(bounds, fill=colour, outline=theme.outline, width=2)
        draw_bubble_text(draw, bubble, bubble_x, bubble_y, radius)

    marker_radius = 7
    draw.ellipse(
        (plot_center_x - marker_radius, plot_center_y - marker_radius,
         plot_center_x + marker_radius, plot_center_y + marker_radius),
        fill=theme.background,
        outline=theme.text,
        width=2,
    )
    draw_legend(draw, entries, legend_x, legend_y + 30, width - legend_x - 80, columns=1, theme=theme)
    return image


def draw_pie_wedge_label(
    draw: ScaledDraw,
    title: str,
    colour: tuple[int, int, int],
    center_x: int,
    center_y: int,
    radius: int,
    start_angle: float,
    end_angle: float,
) -> None:
    angle_span = end_angle - start_angle
    if angle_span < 18:
        return
    distance = radius * 0.56
    midpoint = math.radians((start_angle + end_angle) / 2)
    label_x = round(center_x + math.cos(midpoint) * distance)
    label_y = round(center_y + math.sin(midpoint) * distance)
    available_width = 2 * distance * math.sin(math.radians(min(angle_span, 180)) / 2) * 0.82
    red, green, blue = colour
    brightness = (red * 299 + green * 587 + blue * 114) / 1000
    ink = (25, 25, 25) if brightness > 150 else (255, 255, 255)

    for font_size in (18, 16, 14, 12, 10):
        font = load_font(font_size)
        lines = wrapped_circle_title(title, font, available_width)
        if not lines or len(lines) > 2:
            continue
        line_height = font.getbbox("Ag")[3] - font.getbbox("Ag")[1]
        total_height = len(lines) * line_height + (len(lines) - 1) * 2
        widest = max(font.getlength(line) for line in lines)
        if total_height > radius * 0.35:
            continue
        if distance + math.hypot(widest / 2, total_height / 2) > radius * 0.94:
            continue
        first_y = label_y - total_height / 2
        for line_index, line in enumerate(lines):
            bounds = draw.textbbox((0, 0), line, font=font)
            draw.text(
                (label_x - (bounds[2] - bounds[0]) / 2, first_y + line_index * (line_height + 2)),
                line,
                font=font,
                fill=ink,
            )
        return


def draw_pie(
    draw: ScaledDraw,
    entries: list[ChartEntry],
    denominator: float,
    center_x: int,
    top: int,
    radius: int,
    heading: str,
    heading_font: ImageFont.ImageFont,
    theme: Theme = LIGHT_THEME,
) -> None:
    panel_width = radius * 2 + 80
    heading = fitted_text(heading, heading_font, panel_width)
    bounds = draw.textbbox((0, 0), heading, font=heading_font)
    draw.text((center_x - (bounds[2] - bounds[0]) // 2, top), heading, font=heading_font, fill=theme.text)
    center_y = top + 50 + radius
    box = (center_x - radius, top + 50, center_x + radius, top + 50 + radius * 2)
    start = -90.0
    for _number, title, hours, colour in entries:
        end = start + hours / denominator * 360
        if end > start:
            draw.pieslice(box, start, end, fill=colour)
            draw_pie_wedge_label(draw, title, colour, center_x, center_y, radius, start, end)
        start = end
    draw.ellipse(box, outline=theme.outline, width=2)


def render_pie_chart(
    games: list[Game],
    total_hours: float | None,
    colours: list[tuple[int, int, int]],
    source_name: str = "",
    theme: Theme = LIGHT_THEME,
    resolution_scale: int = DEFAULT_RENDER_SCALE,
) -> Image.Image:
    width = 1500
    csv_total = sum(game.hours for game in games)
    csv_entries = chart_entries(games, colours)
    groups = [(csv_entries, csv_total, f"CSV titles only — {format_number(csv_total)} h")]
    if total_hours is not None:
        groups.append((chart_entries(games, colours, total_hours), total_hours, f"All hours — {format_number(total_hours)} h"))
    legend_entries = chart_entries(games, colours, total_hours)
    legend_height = len(legend_entries) * 30
    pie_top = 145
    radius = 190
    legend_y = 145
    image_height = max(780, legend_y + legend_height + 75)
    image = Image.new("RGB", (width * resolution_scale, image_height * resolution_scale), theme.background)
    draw = ScaledDraw(image, resolution_scale)
    if source_name:
        draw_source_name(
            draw,
            source_name,
            width,
            theme=theme,
            hour_distribution_ratio=hour_distribution_ratio(games),
        )
    draw_title(draw, "Playtime share", width, 54, load_font(34), theme)
    heading_font = load_font(22)
    centers = [430] if len(groups) == 1 else [230, 630]
    for (entries, denominator, heading), center in zip(groups, centers):
        draw_pie(draw, entries, denominator, center, pie_top, radius, heading, heading_font, theme)
    legend_x = 900
    draw.text((legend_x, legend_y - 30), "Colour key", font=load_font(19), fill=theme.text)
    draw_legend(draw, legend_entries, legend_x, legend_y, width - legend_x - 80, columns=1, theme=theme)
    return image


def render_chart(games: list[Game], total_hours: float | None, theme: Theme = LIGHT_THEME) -> Image.Image:
    """Backward-compatible entry point for the bar chart renderer."""
    return render_bar_chart(games, total_hours, make_colors(len(games)), theme=theme)


def markdown_report(games: list[Game], total_hours: float | None) -> str:
    csv_total = sum(game.hours for game in games)
    ratio = hour_distribution_ratio(games)
    lines = [
        f"Hour distribution ratio position (exponential 0–100 scale): **{format_hour_distribution_ratio_position(ratio)}** "
        f"(raw normalized ratio: {ratio:.3f}; ratio 0.1 maps to 50).",
        "",
    ]
    if total_hours is None:
        lines.extend(["| Game | Hours | % of listed games |", "| --- | ---: | ---: |"])
    else:
        lines.extend(["| Game | Hours | % of listed games | % of total |", "| --- | ---: | ---: | ---: |"])
    for game in games:
        title = game.title.replace("|", "\\|").replace("\r", " ").replace("\n", " ")
        cells = [title, format_number(game.hours), f"{game.hours / csv_total * 100:.2f}%"]
        if total_hours is not None:
            cells.append(f"{game.hours / total_hours * 100:.2f}%")
        lines.append("| " + " | ".join(cells) + " |")
    return "\n".join(lines) + "\n"


def combined_markdown_report(reports: list[tuple[Path, list[Game], float | None]]) -> str:
    if len(reports) == 1:
        return markdown_report(reports[0][1], reports[0][2])
    sections = []
    for csv_path, games, total_hours in reports:
        heading = csv_path.name.replace("|", "\\|").replace("\r", " ").replace("\n", " ")
        sections.append(f"## {heading}\n\n{markdown_report(games, total_hours).rstrip()}")
    return "\n\n".join(sections) + "\n"


def clean_path(value: str | Path) -> Path:
    if isinstance(value, Path):
        return value.expanduser()
    return Path(value.strip().strip('"').strip("'")).expanduser()


def last_run_settings_path() -> Path:
    if sys.platform == "win32":
        config_root = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
    else:
        config_root = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    return config_root / "steam_stats_visualizer" / "last_run.json"


def load_last_run() -> tuple[list[Path], list[float | None], Path, bool, int] | None:
    settings_path = last_run_settings_path()
    try:
        settings = json.loads(settings_path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"Could not read saved run settings from {settings_path}: {exc}") from exc

    settings_version = settings.get("version") if isinstance(settings, dict) else None
    if type(settings_version) is not int or settings_version not in {1, 2}:
        raise ValueError(
            f"Saved run settings in {settings_path} are invalid. Run the report normally to replace them."
        )
    csv_values = settings.get("csv_paths")
    total_values = settings.get("total_hours")
    output_value = settings.get("output_dir")
    dark_mode = settings.get("dark_mode")
    resolution_scale = settings.get("resolution_scale", DEFAULT_RENDER_SCALE)
    if (
        not isinstance(csv_values, list)
        or not csv_values
        or not all(isinstance(value, str) and value for value in csv_values)
        or not isinstance(total_values, list)
        or len(total_values) != len(csv_values)
        or not isinstance(output_value, str)
        or not output_value
        or not isinstance(dark_mode, bool)
        or not isinstance(resolution_scale, int)
        or isinstance(resolution_scale, bool)
        or resolution_scale < 1
    ):
        raise ValueError(
            f"Saved run settings in {settings_path} are invalid. Run the report normally to replace them."
        )

    totals: list[float | None] = []
    for value in total_values:
        if value is None:
            totals.append(None)
        elif isinstance(value, (int, float)) and not isinstance(value, bool):
            total = parse_hours(str(value))
            if total <= 0:
                raise ValueError(f"Saved total hours in {settings_path} must be greater than zero.")
            totals.append(total)
        else:
            raise ValueError(f"Saved total hours in {settings_path} are invalid.")

    return (
        [clean_path(value) for value in csv_values],
        totals,
        clean_path(output_value),
        dark_mode,
        resolution_scale,
    )


def save_last_run(
    csv_paths: list[Path],
    total_hours_values: list[float | None],
    output_dir: Path,
    dark_mode: bool,
    resolution_scale: int = DEFAULT_RENDER_SCALE,
) -> None:
    settings_path = last_run_settings_path()
    settings = {
        "version": 2,
        "csv_paths": [str(path.resolve()) for path in csv_paths],
        "total_hours": total_hours_values,
        "output_dir": str(output_dir.resolve()),
        "dark_mode": dark_mode,
        "resolution_scale": resolution_scale,
    }
    try:
        settings_path.parent.mkdir(parents=True, exist_ok=True)
        settings_path.write_text(json.dumps(settings, indent=2) + "\n", encoding="utf-8")
    except OSError as exc:
        print(f"Warning: Could not save the previous run settings: {exc}", file=sys.stderr)


def expected_output_paths(csv_paths: list[Path], output_dir: Path) -> list[Path]:
    if len(csv_paths) == 1:
        base = f"{csv_paths[0].stem}_playtime_report"
        bubble_name = f"{csv_paths[0].stem}_playtime_bubble.jpg"
        pie_name = f"{csv_paths[0].stem}_playtime_pie.jpg"
        overview_name = f"{csv_paths[0].stem}_playtime_overview.jpg"
    else:
        base = "combined_playtime_report"
        bubble_name = "combined_playtime_bubble.jpg"
        pie_name = "combined_playtime_pie.jpg"
        overview_name = "combined_playtime_overview.jpg"
    return [
        output_dir / f"{base}.jpg",
        output_dir / bubble_name,
        output_dir / pie_name,
        output_dir / overview_name,
        output_dir / f"{base}.md",
    ]


def prompt_for_options(
    args: argparse.Namespace,
) -> tuple[list[Path], list[float | None], Path, bool, bool, int]:
    print("\nPLAYTIME REPORT\n==============\nCreate bar, bubble, and pie reports for one or more playtime CSVs.\n")
    csv_paths = [clean_path(value) for value in (args.csv or [])]
    if not csv_paths:
        print(
            "Enter CSV file paths one at a time. Press Enter on a blank line when finished, "
            "or type 'repeat' first to reuse the previous run."
        )
        while True:
            prompt = f"CSV #{len(csv_paths) + 1} path"
            if not csv_paths:
                prompt += " (or 'repeat')"
            value = input(f"{prompt}: ").strip()
            if not csv_paths and value.casefold() == "repeat":
                previous = load_last_run()
                if previous is None:
                    print("No previous successful run is saved yet.")
                    continue
                (
                    previous_paths,
                    previous_totals,
                    previous_output,
                    previous_dark_mode,
                    previous_resolution_scale,
                ) = previous
                if args.total_hours is not None:
                    if len(args.total_hours) != len(previous_paths):
                        raise ValueError("Provide one --total-hours value for each saved CSV, in the same order.")
                    previous_totals = args.total_hours
                print("Repeating the previous run's choices.")
                output_dir = clean_path(args.output_dir) if args.output_dir is not None else previous_output
                return (
                    previous_paths,
                    previous_totals,
                    output_dir,
                    args.overwrite,
                    previous_dark_mode or args.dark_mode,
                    args.resolution_scale or previous_resolution_scale,
                )
            if not value:
                if csv_paths:
                    break
                print("Please enter at least one CSV file path.")
                continue
            csv_paths.append(clean_path(value))

    supplied_totals = args.total_hours or []
    if len(supplied_totals) > len(csv_paths):
        raise ValueError("There are more --total-hours values than CSV files.")
    totals: list[float | None] = []
    for index, csv_path in enumerate(csv_paths):
        if index < len(supplied_totals):
            totals.append(supplied_totals[index])
            continue
        entered_total = input(f"Optional total hours for {csv_path.name} (Enter to skip): ").strip()
        if entered_total:
            try:
                totals.append(parse_hours(entered_total))
            except ValueError as exc:
                raise ValueError(f"Invalid total hours for {csv_path.name}: {exc}") from exc
        else:
            totals.append(None)

    dark_mode = args.dark_mode
    if not dark_mode:
        answer = input("Use dark gray background? [y/N]: ").strip().casefold()
        dark_mode = answer in {"y", "yes"}

    resolution_scale = args.resolution_scale
    while resolution_scale is None:
        value = input(f"Resolution scale (positive integer) [{DEFAULT_RENDER_SCALE}]: ").strip()
        if not value:
            resolution_scale = DEFAULT_RENDER_SCALE
            break
        try:
            resolution_scale = parse_resolution_scale(value)
        except argparse.ArgumentTypeError as exc:
            print(exc)

    default_dir = csv_paths[0].parent if all(path.parent == csv_paths[0].parent for path in csv_paths) else Path.cwd()
    output_value = args.output_dir
    if output_value is None:
        entered_output = input(f"Output folder [{default_dir}]: ").strip()
        output_value = entered_output or str(default_dir)
    output_dir = clean_path(output_value)
    return csv_paths, totals, output_dir, args.overwrite, dark_mode, resolution_scale


def parse_resolution_scale(value: str) -> int:
    try:
        scale = int(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("Resolution scale must be a positive integer.") from exc
    if scale < 1:
        raise argparse.ArgumentTypeError("Resolution scale must be a positive integer.")
    return scale


def validate_total_hours(csv_path: Path, games: list[Game], total_hours: float | None) -> float | None:
    if total_hours is None:
        return None
    csv_total = sum(game.hours for game in games)
    if not math.isfinite(total_hours) or total_hours <= 0:
        raise ValueError(f"Total hours for {csv_path.name} must be finite and greater than zero.")
    if total_hours < csv_total - max(1e-9, csv_total * 1e-12):
        raise ValueError(
            f"Total hours for {csv_path.name} ({format_number(total_hours)}) cannot be less than "
            f"its CSV sum ({format_number(csv_total)})."
        )
    return max(total_hours, csv_total)


def stitch_side_by_side(
    images: list[Image.Image],
    gutter: int = 36,
    coordinate_scale: int = RENDER_SCALE,
    theme: Theme = LIGHT_THEME,
) -> Image.Image:
    if not images:
        raise ValueError("No chart images were generated.")
    if len(images) == 1:
        return images[0]
    pixel_gutter = gutter * coordinate_scale
    width = sum(image.width for image in images) + pixel_gutter * (len(images) - 1)
    height = max(image.height for image in images)
    combined = Image.new("RGB", (width, height), theme.background)
    draw = ImageDraw.Draw(combined)
    x = 0
    for index, image in enumerate(images):
        combined.paste(image.convert("RGB"), (x, 0))
        x += image.width
        if index < len(images) - 1:
            draw.line(
                (x + pixel_gutter // 2, 20 * coordinate_scale,
                 x + pixel_gutter // 2, height - 20 * coordinate_scale),
                fill=theme.divider,
                width=2 * coordinate_scale,
            )
            x += pixel_gutter
    return combined


def stack_images(
    images: list[Image.Image],
    gutter: int = 36,
    coordinate_scale: int = RENDER_SCALE,
    theme: Theme = LIGHT_THEME,
) -> Image.Image:
    if not images:
        raise ValueError("No chart images were generated.")
    width = max(image.width for image in images)
    pixel_gutter = gutter * coordinate_scale
    height = sum(image.height for image in images) + pixel_gutter * (len(images) - 1)
    combined = Image.new("RGB", (width, height), theme.background)
    draw = ImageDraw.Draw(combined)
    y = 0
    for index, image in enumerate(images):
        x = 0
        combined.paste(image.convert("RGB"), (x, y))
        y += image.height
        if index < len(images) - 1:
            draw.line(
                (20 * coordinate_scale, y + pixel_gutter // 2, width - 20 * coordinate_scale, y + pixel_gutter // 2),
                fill=theme.divider,
                width=2 * coordinate_scale,
            )
            y += pixel_gutter
    return combined


def tile_images(
    images: list[Image.Image],
    gutter: int = 36,
    coordinate_scale: int = RENDER_SCALE,
    theme: Theme = LIGHT_THEME,
) -> Image.Image:
    """Arrange panels in the grid whose overall shape is closest to square."""
    if not images:
        raise ValueError("No chart images were generated.")
    if len(images) == 1:
        return images[0]

    cell_width = max(image.width for image in images)
    cell_height = max(image.height for image in images)
    columns = min(
        range(1, len(images) + 1),
        key=lambda count: abs(
            math.log(
                (count * cell_width)
                / (math.ceil(len(images) / count) * cell_height)
            )
        ),
    )
    rows = math.ceil(len(images) / columns)
    pixel_gutter = gutter * coordinate_scale
    width = columns * cell_width + pixel_gutter * (columns - 1)
    height = rows * cell_height + pixel_gutter * (rows - 1)
    combined = Image.new("RGB", (width, height), theme.background)

    for index, image in enumerate(images):
        row, column = divmod(index, columns)
        x = column * (cell_width + pixel_gutter) + (cell_width - image.width) // 2
        y = row * (cell_height + pixel_gutter) + (cell_height - image.height) // 2
        combined.paste(image.convert("RGB"), (x, y))

    draw = ImageDraw.Draw(combined)
    divider_width = 2 * coordinate_scale
    for column in range(1, columns):
        x = column * cell_width + (column - 1) * pixel_gutter + pixel_gutter // 2
        draw.line(
            (x, 20 * coordinate_scale, x, height - 20 * coordinate_scale),
            fill=theme.divider,
            width=divider_width,
        )
    for row in range(1, rows):
        y = row * cell_height + (row - 1) * pixel_gutter + pixel_gutter // 2
        draw.line(
            (20 * coordinate_scale, y, width - 20 * coordinate_scale, y),
            fill=theme.divider,
            width=divider_width,
        )
    return combined


def create_outputs(
    csv_paths: list[Path],
    total_hours_values: list[float | None],
    output_dir: Path,
    overwrite: bool,
    theme: Theme = LIGHT_THEME,
    on_output_written: Callable[[str, Path], None] | None = None,
    resolution_scale: int = DEFAULT_RENDER_SCALE,
) -> tuple[Path, Path, Path, Path, Path]:
    if not csv_paths:
        raise ValueError("Provide at least one CSV file.")
    if len(total_hours_values) != len(csv_paths):
        raise ValueError("Provide exactly one total-hours value (or blank) for each CSV file.")
    if not isinstance(resolution_scale, int) or isinstance(resolution_scale, bool) or resolution_scale < 1:
        raise ValueError("Resolution scale must be a positive integer.")

    loaded_reports: list[tuple[Path, list[Game], float | None]] = []
    seen_paths: set[Path] = set()
    for csv_path, requested_total in zip(csv_paths, total_hours_values):
        if not csv_path.is_file():
            raise ValueError(f"CSV file not found: {csv_path}")
        resolved_path = csv_path.resolve()
        if resolved_path in seen_paths:
            raise ValueError(f"CSV file was selected more than once: {csv_path.name}")
        seen_paths.add(resolved_path)
        games = load_games(csv_path)
        total_hours = validate_total_hours(csv_path, games, requested_total)
        loaded_reports.append((csv_path, games, total_hours))

    palettes = shared_color_palettes([games for _path, games, _total in loaded_reports])
    reports = [(*report, colours) for report, colours in zip(loaded_reports, palettes)]
    shared_bar_scale = max(
        total_hours if total_hours is not None else sum(game.hours for game in games)
        for _csv_path, games, total_hours, _colours in reports
    )
    bubble_scale = shared_bubble_scale(reports)

    output_dir.mkdir(parents=True, exist_ok=True)
    if len(reports) == 1:
        base = f"{reports[0][0].stem}_playtime_report"
        bubble_name = f"{reports[0][0].stem}_playtime_bubble.jpg"
        pie_name = f"{reports[0][0].stem}_playtime_pie.jpg"
        overview_path = output_dir / f"{reports[0][0].stem}_playtime_overview.jpg"
    else:
        base = "combined_playtime_report"
        bubble_name = "combined_playtime_bubble.jpg"
        pie_name = "combined_playtime_pie.jpg"
        overview_path = output_dir / "combined_playtime_overview.jpg"
    bar_path = output_dir / f"{base}.jpg"
    bubble_path = output_dir / bubble_name
    pie_path = output_dir / pie_name
    md_path = output_dir / f"{base}.md"
    existing = [path for path in (bar_path, bubble_path, pie_path, overview_path, md_path) if path.exists()]
    if existing and not overwrite:
        raise FileExistsError(
            "Output already exists: " + ", ".join(str(path) for path in existing)
            + ". Use --overwrite to replace it."
        )

    overview_groups: list[list[Image.Image]] = [[], [], []]

    overview_scale = max(1, (resolution_scale + 1) // 2)

    def make_overview_copies(panels: list[Image.Image]) -> list[Image.Image]:
        return [
            panel.resize(
                (
                    round(panel.width * overview_scale / resolution_scale),
                    round(panel.height * overview_scale / resolution_scale),
                ),
                Image.Resampling.LANCZOS,
            )
            for panel in panels
        ]

    bar_panels = [
        render_bar_chart(
            games, total, colours, csv_path.name, theme, shared_bar_scale, resolution_scale
        )
        for csv_path, games, total, colours in reports
    ]
    overview_groups[0] = make_overview_copies(bar_panels)
    stack_images(bar_panels, coordinate_scale=resolution_scale, theme=theme).save(
        bar_path, format="JPEG", quality=95, optimize=True
    )
    del bar_panels
    if on_output_written:
        on_output_written("Bar JPG:    ", bar_path)

    bubble_panels = [
        render_bubble_chart(
            games, total, colours, csv_path.name, theme, bubble_scale, resolution_scale
        )
        for csv_path, games, total, colours in reports
    ]
    overview_groups[1] = make_overview_copies(bubble_panels)
    tile_images(bubble_panels, coordinate_scale=resolution_scale, theme=theme).save(
        bubble_path, format="JPEG", quality=95, optimize=True
    )
    del bubble_panels
    if on_output_written:
        on_output_written("Bubble JPG: ", bubble_path)

    pie_panels = [
        render_pie_chart(games, total, colours, csv_path.name, theme, resolution_scale)
        for csv_path, games, total, colours in reports
    ]
    overview_groups[2] = make_overview_copies(pie_panels)
    tile_images(pie_panels, coordinate_scale=resolution_scale, theme=theme).save(
        pie_path, format="JPEG", quality=95, optimize=True
    )
    del pie_panels
    if on_output_written:
        on_output_written("Pie JPG:    ", pie_path)

    # Keep graph types in left-to-right columns, with each dataset group compactly arranged.
    overview_columns = [
        stack_images(overview_groups[0], gutter=18, coordinate_scale=overview_scale, theme=theme),
        tile_images(overview_groups[1], gutter=18, coordinate_scale=overview_scale, theme=theme),
        tile_images(overview_groups[2], gutter=18, coordinate_scale=overview_scale, theme=theme),
    ]
    stitch_side_by_side(
        overview_columns, gutter=18, coordinate_scale=overview_scale, theme=theme
    ).save(overview_path, format="JPEG", quality=95, optimize=True)
    if on_output_written:
        on_output_written("Overview:   ", overview_path)
    md_reports = [(csv_path, games, total) for csv_path, games, total, _colours in reports]
    md_path.write_text(combined_markdown_report(md_reports), encoding="utf-8", newline="\n")
    if on_output_written:
        on_output_written("Markdown: ", md_path)
    return bar_path, bubble_path, pie_path, overview_path, md_path


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Turn a game-playtime CSV into bar, bubble, and pie JPGs plus a Markdown table."
    )
    parser.add_argument("--csv", action="append", metavar="FILE", help="CSV input; repeat for multiple files")
    parser.add_argument(
        "--total-hours",
        action="append",
        type=parse_total_argument,
        metavar="HOURS",
        help="Optional total per CSV in matching order; repeat once per CSV, or use 'none' to skip one",
    )
    parser.add_argument("--output-dir", type=Path, help="Where to write the JPG and Markdown files")
    parser.add_argument("--overwrite", action="store_true", help="Replace existing output files")
    parser.add_argument("--dark-mode", action="store_true", help="Use a dark gray background for every chart")
    parser.add_argument(
        "--resolution-scale",
        type=parse_resolution_scale,
        metavar="INTEGER",
        help=f"Render scale as a positive integer (default: {DEFAULT_RENDER_SCALE})",
    )
    parser.add_argument("--interactive", action="store_true", help="Run the guided terminal prompts")
    parser.add_argument("--repeat", action="store_true", help="Repeat the last successful run's input choices")
    return parser


def parse_total_argument(value: str) -> float | None:
    if value.strip().casefold() in {"none", "skip", "-"}:
        return None
    try:
        return parse_hours(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(str(exc)) from exc


def main(argv: Iterable[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    interactive = args.interactive or (argv is None and len(sys.argv) == 1)

    def report_output(label: str, path: Path) -> None:
        print(f"{label}{path}")

    try:
        if args.repeat:
            if args.csv:
                parser.error("--repeat cannot be combined with --csv.")
            previous = load_last_run()
            if previous is None:
                raise ValueError("No previous successful run is saved yet. Run the report normally first.")
            (
                csv_paths,
                total_hours_values,
                saved_output_dir,
                saved_dark_mode,
                saved_resolution_scale,
            ) = previous
            if args.total_hours is not None:
                if len(args.total_hours) != len(csv_paths):
                    raise ValueError("Provide one --total-hours value for each saved CSV, in the same order.")
                total_hours_values = args.total_hours
            output_dir = args.output_dir or saved_output_dir
            overwrite = args.overwrite
            dark_mode = saved_dark_mode or args.dark_mode
            resolution_scale = args.resolution_scale or saved_resolution_scale
        elif interactive:
            (
                csv_paths,
                total_hours_values,
                output_dir,
                overwrite,
                dark_mode,
                resolution_scale,
            ) = prompt_for_options(args)
        else:
            if not args.csv:
                parser.error("--csv is required unless you use the interactive prompts or --repeat.")
            csv_paths = [clean_path(value) for value in args.csv]
            if args.total_hours is None:
                total_hours_values = [None] * len(csv_paths)
            elif len(args.total_hours) != len(csv_paths):
                raise ValueError("Provide one --total-hours value for each --csv, in the same order.")
            else:
                total_hours_values = args.total_hours
            output_dir = args.output_dir or csv_paths[0].parent
            overwrite = args.overwrite
            dark_mode = args.dark_mode
            resolution_scale = args.resolution_scale or DEFAULT_RENDER_SCALE

        if (interactive or (args.repeat and sys.stdin.isatty())) and not overwrite:
            if any(path.exists() for path in expected_output_paths(csv_paths, output_dir)):
                answer = input("One or more output files already exist. Replace them? [y/N]: ").strip().casefold()
                if answer not in {"y", "yes"}:
                    print("Cancelled; existing files were left unchanged.")
                    return 0
                overwrite = True

        create_outputs(
            csv_paths,
            total_hours_values,
            output_dir,
            overwrite,
            DARK_THEME if dark_mode else LIGHT_THEME,
            on_output_written=report_output,
            resolution_scale=resolution_scale,
        )
        save_last_run(csv_paths, total_hours_values, output_dir, dark_mode, resolution_scale)
    except (ValueError, OSError, csv.Error) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
