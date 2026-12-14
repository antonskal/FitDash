"""Period aggregates for the dashboard's Period Summary row.

Everything is computed for a date range and for a comparison range, so the UI
can show a value and its change. Averages count only days that have data, and
missing data is reported as None, never as 0.
"""

from __future__ import annotations

import statistics
from collections import defaultdict
from datetime import UTC, datetime, timedelta, tzinfo
from typing import Any
from zoneinfo import ZoneInfo

from app.db import Database
from app.garmin import mappers as M
from app.util.timeutil import iso_date, parse_date

# Evening-anchored clock: times before 14:00 belong to the previous evening,
# so a 23:30 bedtime and a 00:30 bedtime average to midnight, not to noon.
_PIVOT_MIN = 14 * 60


def previous_range(start: str, end: str) -> tuple[str, str]:
    """Equal-length window immediately before [start, end]."""
    s, e = parse_date(start), parse_date(end)
    n = (e - s).days + 1
    return iso_date(s - timedelta(days=n)), iso_date(s - timedelta(days=1))


def resolve_tz(name: str | None) -> tzinfo:
    """IANA zone, or the server's local zone for None / 'local'. Raises ValueError for unknown names."""
    if not name or name == "local":
        return datetime.now().astimezone().tzinfo or UTC
    try:
        return ZoneInfo(name)
    except Exception as exc:  # ZoneInfoNotFoundError, ValueError on malformed keys
        raise ValueError(f"unknown timezone {name!r}") from exc


def _avg(values: list[float]) -> float | None:
    return sum(values) / len(values) if values else None


def _r(v: float | None, digits: int = 1) -> float | None:
    return None if v is None else round(v, digits)


def _ratio(n: int, d: int) -> float | None:
    return n / d if d else None


def _clock_min(ms: int, tz: tzinfo) -> float:
    t = datetime.fromtimestamp(ms / 1000, tz=UTC).astimezone(tz)
    m = t.hour * 60 + t.minute + t.second / 60
    return m + 1440 if m < _PIVOT_MIN else m


def _bucket_kind(days: int) -> str:
    if days <= 31:
        return "day"
    if days <= 366:
        return "week"
    return "month"


def _bucket_key(d: str, kind: str) -> str:
    if kind == "day":
        return d
    if kind == "month":
        return d[:7] + "-01"
    dt = parse_date(d)
    return iso_date(dt - timedelta(days=dt.weekday()))


def _metric_series(db: Database, metric: str, start: str, end: str) -> list[tuple[str, float]]:
    rows = db.query(
        "SELECT date, value FROM daily_metrics WHERE metric = ? AND date BETWEEN ? AND ? AND value IS NOT NULL ORDER BY date",
        (metric, start, end),
    )
    return [(r["date"], r["value"]) for r in rows]


def _load(db: Database, start: str, end: str) -> dict[str, Any]:
    daily = db.query(
        """SELECT date, total_steps, step_goal, moderate_intensity_min, vigorous_intensity_min, resting_hr, avg_stress,
                  body_battery_charged, body_battery_drained
           FROM daily_summaries WHERE date BETWEEN ? AND ? ORDER BY date""",
        (start, end),
    )
    sleep = db.query(
        """SELECT date, total_sleep_s, sleep_score, sleep_start_ts, sleep_end_ts, avg_hrv
           FROM sleep_sessions WHERE date BETWEEN ? AND ? ORDER BY date""",
        (start, end),
    )
    acts = db.query(
        """SELECT date, sport_category, duration_s, distance_m, calories, training_load, elevation_gain_m
           FROM activities WHERE date BETWEEN ? AND ? ORDER BY start_ts""",
        (start, end),
    )
    hrv = _metric_series(db, M.M_HRV_LAST_NIGHT, start, end)
    if not hrv:  # fall back to the overnight average stored with the sleep session
        hrv = [(r["date"], r["avg_hrv"]) for r in sleep if r["avg_hrv"] is not None]
    return {
        "daily": daily,
        "sleep": sleep,
        "acts": acts,
        "hrv": hrv,
        "weight": _metric_series(db, M.M_WEIGHT, start, end),
        "vo2": _metric_series(db, M.M_VO2MAX_RUN, start, end),
    }


def worn(day: dict[str, Any]) -> bool:
    """Garmin stores a row for every synced day, worn or not; a worn day has steps or a resting HR."""
    return (day["total_steps"] or 0) > 0 or day["resting_hr"] is not None


def _period(data: dict[str, Any], start: str, end: str, step_goal_default: int, weekly_target: int,
            tz: tzinfo) -> dict[str, Any]:
    days = (parse_date(end) - parse_date(start)).days + 1
    sleep, acts = data["sleep"], data["acts"]
    daily = [d for d in data["daily"] if worn(d)]  # days without the watch say nothing, even as zeros
    # Days the watch could have recorded training: worn days plus any day with a logged workout.
    tracked_days = len({d["date"] for d in daily} | {a["date"] for a in acts})

    # --- Training -----------------------------------------------------------
    by_sport: dict[str, dict[str, float]] = defaultdict(lambda: {"count": 0, "durationS": 0.0, "distanceM": 0.0, "calories": 0.0})
    for a in acts:
        s = by_sport[a["sport_category"]]
        s["count"] += 1
        s["durationS"] += a["duration_s"] or 0
        s["distanceM"] += a["distance_m"] or 0
        s["calories"] += a["calories"] or 0
    active_days = len({a["date"] for a in acts})
    loads = [a["training_load"] for a in acts if a["training_load"] is not None]
    training = {
        "workouts": len(acts),
        "activeDays": active_days,
        "activeDaysPct": _ratio(active_days, tracked_days),
        "durationS": sum(a["duration_s"] or 0 for a in acts),
        "distanceM": sum(a["distance_m"] or 0 for a in acts),
        "calories": sum(a["calories"] or 0 for a in acts),
        "elevationM": sum(a["elevation_gain_m"] or 0 for a in acts),
        "load": sum(loads) if loads else None,
        "loadPerWeek": _r(sum(loads) / tracked_days * 7, 0) if loads and tracked_days else None,
        "bySport": sorted(
            ({"category": k, **{f: round(v, 1) if isinstance(v, float) else v for f, v in s.items()}} for k, s in by_sport.items()),
            key=lambda x: (-x["durationS"], -x["count"]),
        ),
    }

    # --- Steps --------------------------------------------------------------
    step_days = [d for d in daily if (d["total_steps"] or 0) > 0]
    steps = [d["total_steps"] for d in step_days]
    goal_days = sum(1 for d in step_days if d["total_steps"] >= (d["step_goal"] or step_goal_default))
    best = max(step_days, key=lambda d: d["total_steps"], default=None)
    steps_out = {
        "days": len(step_days),
        "total": sum(steps) if steps else None,
        "avg": _r(_avg(steps), 0),
        "median": _r(statistics.median(steps), 0) if steps else None,
        "goalDays": goal_days,
        "goalPct": _ratio(goal_days, len(step_days)),
        "best": {"date": best["date"], "steps": best["total_steps"]} if best else None,
    }

    # --- Intensity minutes (normalized to a week so any range compares to the weekly target)
    int_days = [d for d in daily if d["moderate_intensity_min"] is not None or d["vigorous_intensity_min"] is not None]
    moderate = sum(d["moderate_intensity_min"] or 0 for d in int_days)
    vigorous = sum(d["vigorous_intensity_min"] or 0 for d in int_days)
    # Garmin counts vigorous minutes double toward the weekly goal.
    credited = moderate + 2 * vigorous
    per_week = credited / len(int_days) * 7 if int_days else None
    intensity = {
        "moderateMin": moderate,
        "vigorousMin": vigorous,
        "perWeek": _r(per_week, 0),
        "weeklyTarget": weekly_target,
        "targetPct": per_week / weekly_target if per_week is not None and weekly_target else None,
    }

    # --- Sleep --------------------------------------------------------------
    nights = [s for s in sleep if (s["total_sleep_s"] or 0) > 0]
    hours = [s["total_sleep_s"] / 3600 for s in nights]
    scores = [s["sleep_score"] for s in sleep if s["sleep_score"] is not None]
    timed = [s for s in nights if s["sleep_start_ts"] and s["sleep_end_ts"]]
    beds = [_clock_min(s["sleep_start_ts"], tz) for s in timed]
    # Wake = bedtime + time in bed, so a 17:00 wake after an 11:00 bedtime stays after it.
    wakes = [b + (s["sleep_end_ts"] - s["sleep_start_ts"]) / 60_000 for b, s in zip(beds, timed)]
    sleep_out = {
        "nights": len(nights),
        "avgS": _r(_avg([s["total_sleep_s"] for s in nights]), 0),
        "avgScore": _r(_avg(scores), 0),
        "pct8h": _ratio(sum(1 for h in hours if h >= 8), len(hours)),
        "pctUnder7h": _ratio(sum(1 for h in hours if h < 7), len(hours)),
        "bedtimeMin": _r(_avg(beds), 0),
        "wakeMin": _r(_avg(wakes), 0),
        "bedtimeSdMin": _r(statistics.pstdev(beds), 0) if len(beds) > 1 else None,
    }

    # --- Recovery -----------------------------------------------------------
    pick = lambda col: [d[col] for d in daily if d[col] is not None]  # noqa: E731
    recovery = {
        "restingHr": _r(_avg(pick("resting_hr"))),
        "hrv": _r(_avg([v for _, v in data["hrv"]])),
        "stress": _r(_avg([v for v in pick("avg_stress") if v >= 0]), 0),
        "bbCharged": _r(_avg(pick("body_battery_charged")), 0),
        "bbDrained": _r(_avg(pick("body_battery_drained")), 0),
    }

    # --- Body & fitness: first and last reading inside the range ------------
    w, v = data["weight"], data["vo2"]
    body = {
        "weightStart": w[0][1] if w else None,
        "weightEnd": w[-1][1] if w else None,
        "weightDelta": _r(w[-1][1] - w[0][1], 2) if len(w) > 1 else None,
        "vo2maxStart": v[0][1] if v else None,
        "vo2maxEnd": v[-1][1] if v else None,
    }

    return {
        "start": start,
        "end": end,
        "days": days,
        "coverage": {"worn": len(daily), "tracked": tracked_days, "sleep": len(nights)},
        "training": training,
        "steps": steps_out,
        "intensity": intensity,
        "sleep": sleep_out,
        "recovery": recovery,
        "body": body,
    }


def _trend(data: dict[str, Any], start: str, end: str) -> dict[str, Any]:
    """Per-day/week/month averages across the range, for sparklines."""
    days = (parse_date(end) - parse_date(start)).days + 1
    kind = _bucket_kind(days)
    acc: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    active: dict[str, set[str]] = defaultdict(set)  # bucket → dates with a workout
    for d in data["daily"]:
        b = acc[_bucket_key(d["date"], kind)]
        if (d["total_steps"] or 0) > 0:
            b["steps"].append(d["total_steps"])
        if d["resting_hr"] is not None:
            b["rhr"].append(d["resting_hr"])
    for s in data["sleep"]:
        b = acc[_bucket_key(s["date"], kind)]
        if (s["total_sleep_s"] or 0) > 0:
            b["sleepS"].append(s["total_sleep_s"])
        if s["sleep_score"] is not None:
            b["sleepScore"].append(s["sleep_score"])
    for dt, val in data["hrv"]:
        acc[_bucket_key(dt, kind)]["hrv"].append(val)
    for a in data["acts"]:
        b = acc[_bucket_key(a["date"], kind)]
        b["trainingS"].append(a["duration_s"] or 0)
        active[_bucket_key(a["date"], kind)].add(a["date"])

    # Every bucket in the range, so gaps show as None instead of vanishing.
    keys: list[str] = []
    cur, last = parse_date(start), parse_date(end)
    while cur <= last:
        k = _bucket_key(iso_date(cur), kind)
        if not keys or keys[-1] != k:
            keys.append(k)
        cur += timedelta(days=1)

    points = []
    for k in keys:
        b = acc.get(k, {})
        points.append({
            "start": k,
            "steps": _r(_avg(b.get("steps", [])), 0),
            "sleepS": _r(_avg(b.get("sleepS", [])), 0),
            "sleepScore": _r(_avg(b.get("sleepScore", [])), 0),
            "rhr": _r(_avg(b.get("rhr", []))),
            "hrv": _r(_avg(b.get("hrv", []))),
            "trainingS": round(sum(b.get("trainingS", [])), 0),
            "workouts": len(b.get("trainingS", [])),
            "activeDays": len(active.get(k, ())),
        })
    return {"bucket": kind, "points": points}


def summary(db: Database, start: str, end: str, prev_start: str | None = None, prev_end: str | None = None, *,
            step_goal_default: int = 10000, weekly_target: int = 150, tz: str | None = None) -> dict[str, Any]:
    zone = resolve_tz(tz)
    if not prev_start or not prev_end:
        prev_start, prev_end = previous_range(start, end)
    cur = _load(db, start, end)
    prev = _load(db, prev_start, prev_end)
    return {
        "current": _period(cur, start, end, step_goal_default, weekly_target, zone),
        "previous": _period(prev, prev_start, prev_end, step_goal_default, weekly_target, zone),
        "trend": _trend(cur, start, end),
    }

