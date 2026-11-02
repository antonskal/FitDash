from __future__ import annotations

from datetime import date
from unittest.mock import MagicMock

from app.config import Settings
from app.sync.engine import GarminSyncEngine
from app.sync.progress import SyncBroker
from app.util.timeutil import iso_date


def test_upsert_is_idempotent(db):
    rows = [{"ts": 1, "date": "2026-01-01", "hr": 60}, {"ts": 2, "date": "2026-01-01", "hr": 62}]
    db.upsert("intraday_hr", rows, ["ts"])
    db.upsert("intraday_hr", [{"ts": 2, "date": "2026-01-01", "hr": 70}], ["ts"])
    out = db.query("SELECT ts, hr FROM intraday_hr ORDER BY ts")
    assert out == [{"ts": 1, "hr": 60}, {"ts": 2, "hr": 70}]


def test_replace_for_key_drops_orphans(db):
    db.upsert("daily_summaries", [{"date": "2026-01-01", "updated_at": "x"}], ["date"])
    db.upsert("sleep_sessions", [{"date": "2026-01-01", "updated_at": "x"}], ["date"])
    stages = [{"date": "2026-01-01", "start_ts": 1, "end_ts": 2, "stage": 0}, {"date": "2026-01-01", "start_ts": 2, "end_ts": 3, "stage": 1}]
    db.replace_for_key("sleep_stages", "date", "2026-01-01", stages, ["date", "start_ts"])
    db.replace_for_key("sleep_stages", "date", "2026-01-01", stages[:1], ["date", "start_ts"])
    assert db.query_one("SELECT COUNT(*) AS n FROM sleep_stages")["n"] == 1


def test_update_touches_only_given_columns(db):
    db.upsert("activities", [{"activity_id": 1, "date": "2026-01-01", "start_ts": 5, "name": "Run", "sport_category": "running",
                              "fit_status": "pending", "updated_at": "x"}], ["activity_id"])
    assert db.update("activities", {"activity_id": 1}, {"fit_status": "parsed", "hr_zone_low_1": 100}) == 1
    row = db.query_one("SELECT date, name, fit_status, hr_zone_low_1 FROM activities WHERE activity_id = 1")
    assert row == {"date": "2026-01-01", "name": "Run", "fit_status": "parsed", "hr_zone_low_1": 100}
    assert db.update("activities", {"activity_id": 99}, {"fit_status": "parsed"}) == 0


def _engine(db, authenticated=True, **settings_overrides):
    client = MagicMock()
    client.is_authenticated = authenticated
    settings = Settings(lookback_days=90, sync_overlap_days=1, data_dir=db.path.parent, token_dir=db.path.parent / "tok",
                        **settings_overrides)
    return GarminSyncEngine(db, client, settings, SyncBroker())


def test_enrich_activities_updates_partial_row_without_integrity_error(db):
    """Enrichment only knows a handful of columns; it must not re-insert the row."""
    eng = _engine(db, fit_download_enabled=False)
    db.upsert("activities", [{"activity_id": 7, "date": "2026-10-27", "start_ts": 1, "name": "Yoga",
                              "sport_category": "yoga", "fit_status": "pending", "updated_at": "x"}], ["activity_id"])
    eng.client.call.return_value = [{"zoneNumber": 1, "zoneLowBoundary": 100, "secsInZone": 60}]

    assert eng._enrich_activities([{"activity_id": 7}], reprocess=False) == 1

    row = db.query_one("SELECT date, name, fit_status, hr_zone_low_1 FROM activities WHERE activity_id = 7")
    assert row == {"date": "2026-10-27", "name": "Yoga", "fit_status": "skipped", "hr_zone_low_1": 100}


def test_plan_initial_when_no_watermark(db):
    eng = _engine(db)
    plan = eng.plan()
    assert plan["mode"] == "initial"
    assert plan["days"] == 90
    assert plan["endDate"] == iso_date(date.today())


def test_plan_delta_uses_watermark_with_overlap(db):
    eng = _engine(db)
    db.execute("INSERT INTO sync_metadata (metric_domain, last_synced_date, status) VALUES ('daily', ?, 'ok')",
               (iso_date(date.today()),))
    plan = eng.plan()
    assert plan["mode"] == "delta"
    assert plan["days"] == 2  # yesterday (overlap) + today


def test_plan_lookback_override(db):
    eng = _engine(db)
    assert eng.plan(lookback_days=365)["days"] == 365


def test_watermark_moves_back_to_earliest_failure(db):
    eng = _engine(db)
    start, end = date(2026, 1, 1), date(2026, 1, 10)
    assert eng._compute_watermark(start, end, [], "ok") == "2026-01-10"
    assert eng._compute_watermark(start, end, ["2026-01-05", "2026-01-08"], "ok") == "2026-01-04"
    # never regress below an existing watermark
    db.execute("INSERT INTO sync_metadata (metric_domain, last_synced_date, status) VALUES ('daily', '2026-01-07', 'ok')")
    assert eng._compute_watermark(start, end, ["2026-01-05"], "ok") == "2026-01-07"
