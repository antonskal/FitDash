from __future__ import annotations

from datetime import UTC, datetime

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import deps, routes_metrics
from app.config import Settings
from app.garmin import mappers as M
from app.services.summary import previous_range, resolve_tz, summary


def ms(s: str) -> int:
    return int(datetime.fromisoformat(s).replace(tzinfo=UTC).timestamp() * 1000)


def day(date: str, **kw):
    return {"date": date, "updated_at": "x", **kw}


@pytest.fixture
def seeded(db):
    db.upsert("daily_summaries", [
        day("2026-03-01", total_steps=12000, step_goal=10000, moderate_intensity_min=20, vigorous_intensity_min=10,
            resting_hr=50, avg_stress=30, body_battery_charged=60, body_battery_drained=50),
        day("2026-03-02", total_steps=4000, step_goal=10000, moderate_intensity_min=10, vigorous_intensity_min=0,
            resting_hr=52, avg_stress=-1),
        day("2026-03-03", total_steps=0),  # watch not worn: not a data day
        # previous period
        day("2026-02-27", total_steps=8000, resting_hr=55),
    ], ["date"])
    db.upsert("sleep_sessions", [
        day("2026-03-01", total_sleep_s=8 * 3600, sleep_score=85,
            sleep_start_ts=ms("2026-02-28T23:00:00"), sleep_end_ts=ms("2026-03-01T07:00:00")),
        day("2026-03-02", total_sleep_s=6 * 3600, sleep_score=60,
            sleep_start_ts=ms("2026-03-02T01:00:00"), sleep_end_ts=ms("2026-03-02T07:00:00")),
    ], ["date"])
    base = {"start_ts": 1, "updated_at": "x"}
    db.upsert("activities", [
        {**base, "activity_id": 1, "date": "2026-03-01", "sport_category": "running", "duration_s": 1800, "distance_m": 5000,
         "calories": 400, "training_load": 80},
        {**base, "activity_id": 2, "date": "2026-03-01", "sport_category": "strength", "duration_s": 2400, "calories": 200},
        {**base, "activity_id": 3, "date": "2026-03-03", "sport_category": "running", "duration_s": 3600, "distance_m": 10000,
         "calories": 700, "training_load": 120},
    ], ["activity_id"])
    db.upsert("daily_metrics", [
        {"date": "2026-03-01", "metric": M.M_WEIGHT, "value": 80.0},
        {"date": "2026-03-03", "metric": M.M_WEIGHT, "value": 79.4},
        {"date": "2026-03-01", "metric": M.M_HRV_LAST_NIGHT, "value": 50.0},
        {"date": "2026-03-02", "metric": M.M_HRV_LAST_NIGHT, "value": 60.0},
    ], ["date", "metric"])
    return db


def test_no_watch_days_are_left_out(db):
    db.upsert("daily_summaries", [
        day("2026-04-01", total_steps=8000, moderate_intensity_min=30, vigorous_intensity_min=0),
        # Not worn, but Garmin stored zeros for intensity: must not count as a zero day.
        day("2026-04-02", moderate_intensity_min=0, vigorous_intensity_min=0),
        day("2026-04-03"),  # not worn, all empty
        day("2026-04-04", total_steps=6000, resting_hr=50, moderate_intensity_min=10, vigorous_intensity_min=0),
    ], ["date"])
    db.upsert("activities", [{"activity_id": 9, "date": "2026-04-01", "start_ts": 1, "updated_at": "x",
                              "sport_category": "running", "duration_s": 1800, "training_load": 70}], ["activity_id"])
    c = summary(db, "2026-04-01", "2026-04-04", tz="UTC")["current"]

    assert c["coverage"] == {"worn": 2, "tracked": 2, "sleep": 0}
    assert c["steps"]["avg"] == 7000
    assert c["intensity"]["perWeek"] == 140  # 40 min over 2 worn days, not 3
    assert c["training"]["activeDaysPct"] == 0.5  # 1 of 2 worn days, not 1 of 4 calendar days
    assert c["training"]["loadPerWeek"] == 245  # 70 over 2 worn days × 7


def test_previous_range_is_equal_length_and_adjacent():
    assert previous_range("2026-03-01", "2026-03-03") == ("2026-02-26", "2026-02-28")
    assert previous_range("2026-03-01", "2026-03-01") == ("2026-02-28", "2026-02-28")


def test_period_aggregates(seeded):
    out = summary(seeded, "2026-03-01", "2026-03-03", tz="UTC")
    c = out["current"]
    assert c["days"] == 3
    # 3 Mar has a row but no steps or resting HR (watch not worn); its workout still makes it a tracked day.
    assert c["coverage"] == {"worn": 2, "tracked": 3, "sleep": 2}

    t = c["training"]
    assert (t["workouts"], t["activeDays"], t["durationS"], t["distanceM"], t["load"]) == (3, 2, 7800, 15000, 200)
    assert t["bySport"][0] == {"category": "running", "count": 2, "durationS": 5400, "distanceM": 15000, "calories": 1100}

    s = c["steps"]
    assert s["days"] == 2  # the 0-step day does not count
    assert (s["total"], s["avg"], s["goalDays"], s["goalPct"]) == (16000, 8000, 1, 0.5)
    assert s["best"] == {"date": "2026-03-01", "steps": 12000}

    i = c["intensity"]
    # 30 moderate + 2×10 vigorous over the 2 days with intensity data → 50 / 2 × 7 per week
    assert (i["moderateMin"], i["vigorousMin"], i["perWeek"]) == (30, 10, 175)
    assert i["weeklyTarget"] == 150

    sl = c["sleep"]
    assert (sl["nights"], sl["avgS"], sl["avgScore"], sl["pct8h"], sl["pctUnder7h"]) == (2, 7 * 3600, 72, 0.5, 0.5)
    assert sl["bedtimeMin"] == 24 * 60  # 23:00 and 01:00 average to midnight, not noon
    assert sl["wakeMin"] == 24 * 60 + 7 * 60

    r = c["recovery"]
    assert (r["restingHr"], r["hrv"], r["stress"]) == (51.0, 55.0, 30)  # stress −1 means "no data"

    assert c["body"] == {"weightStart": 80.0, "weightEnd": 79.4, "weightDelta": -0.6, "vo2maxStart": None, "vo2maxEnd": None}


def test_previous_period_and_missing_data(seeded):
    out = summary(seeded, "2026-03-01", "2026-03-03", tz="UTC")
    p = out["previous"]
    assert (p["start"], p["end"]) == ("2026-02-26", "2026-02-28")
    assert p["steps"]["avg"] == 8000
    assert p["training"]["workouts"] == 0
    assert p["training"]["load"] is None
    assert p["sleep"]["avgS"] is None and p["sleep"]["pct8h"] is None


def test_explicit_comparison_range(seeded):
    out = summary(seeded, "2026-03-01", "2026-03-03", "2026-02-01", "2026-02-28", tz="UTC")
    assert (out["previous"]["start"], out["previous"]["days"]) == ("2026-02-01", 28)


def test_trend_buckets(seeded):
    daily = summary(seeded, "2026-03-01", "2026-03-03", tz="UTC")["trend"]
    assert daily["bucket"] == "day"
    assert [p["start"] for p in daily["points"]] == ["2026-03-01", "2026-03-02", "2026-03-03"]
    assert daily["points"][2]["steps"] is None and daily["points"][2]["workouts"] == 1
    assert [p["activeDays"] for p in daily["points"]] == [1, 0, 1]  # two workouts on 1 Mar = one active day

    weekly = summary(seeded, "2026-01-01", "2026-03-31", tz="UTC")["trend"]
    assert weekly["bucket"] == "week"
    assert weekly["points"][0]["start"] == "2025-12-29"  # Monday of the first week
    wk = next(p for p in weekly["points"] if p["start"] == "2026-02-23")  # Mon 23 Feb – Sun 1 Mar
    assert wk["steps"] == 10000  # avg of 8000 (27 Feb) and 12000 (1 Mar)
    assert (wk["workouts"], wk["activeDays"], wk["trainingS"]) == (2, 1, 4200)

    monthly = summary(seeded, "2025-01-01", "2026-03-31", tz="UTC")["trend"]
    assert monthly["bucket"] == "month" and len(monthly["points"]) == 15


def test_resolve_tz_rejects_unknown_zone():
    assert resolve_tz("Europe/Helsinki").key == "Europe/Helsinki"
    assert resolve_tz("local") is not None
    with pytest.raises(ValueError):
        resolve_tz("Mars/Olympus")


@pytest.fixture
def client(seeded):
    app = FastAPI()
    app.include_router(routes_metrics.router)
    app.dependency_overrides[deps.db] = lambda: seeded
    app.dependency_overrides[deps.settings] = lambda: Settings(default_timezone="UTC")
    return TestClient(app)


def test_summary_route(client):
    r = client.get("/api/summary", params={"start": "2026-03-01", "end": "2026-03-03"})
    assert r.status_code == 200
    body = r.json()
    assert body["current"]["training"]["workouts"] == 3
    assert body["previous"]["start"] == "2026-02-26"

    r = client.get("/api/summary", params={"start": "2026-03-01", "end": "2026-03-03", "prevStart": "2026-02-01", "prevEnd": "2026-02-28"})
    assert r.json()["previous"]["days"] == 28


@pytest.mark.parametrize("params", [
    {"start": "2026-03-01", "end": "2026-03-03", "prevStart": "2026-02-01"},
    {"start": "2026-03-01", "end": "2026-03-03", "prevStart": "2026-02-28", "prevEnd": "2026-02-01"},
    {"start": "2026-03-01", "end": "2026-03-03", "tz": "Mars/Olympus"},
])
def test_summary_route_rejects_bad_params(client, params):
    assert client.get("/api/summary", params=params).status_code == 422
