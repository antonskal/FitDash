from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api import deps
from app.config import Settings
from app.db import Database
from app.services import calendar as calendar_svc
from app.services import metrics as svc
from app.services import summary as summary_svc
from app.util.timeutil import iso_date

router = APIRouter(prefix="/api", tags=["metrics"])


@router.get("/settings")
def settings_(settings: Settings = Depends(deps.settings), db: Database = Depends(deps.db)):
    return {
        "stepGoal": settings.default_step_goal,
        "sleepScoreHabitThreshold": settings.sleep_score_habit_threshold,
        "weeklyIntensityTargetMin": settings.weekly_intensity_target_minutes,
        "defaultTimezone": settings.default_timezone,
        "fitDownloadEnabled": settings.fit_download_enabled,
        "bounds": svc.data_bounds(db),
    }


@router.get("/overview")
def overview(date_: str | None = Query(None, alias="date"), db: Database = Depends(deps.db),
             settings: Settings = Depends(deps.settings)):
    d = deps.validate_date(date_) if date_ else iso_date(date.today())
    return svc.overview(db, d, settings.default_step_goal)


@router.get("/daily")
def daily(rng: tuple[str, str] = Depends(deps.date_range), db: Database = Depends(deps.db)):
    start, end = rng
    return {"start": start, "end": end, "days": svc.daily(db, start, end)}


@router.get("/intraday")
def intraday(rng: tuple[str, str] = Depends(deps.date_range), db: Database = Depends(deps.db)):
    start, end = rng
    return {"start": start, "end": end, **svc.intraday(db, start, end)}


@router.get("/steps/hourly")
def steps_hourly(rng: tuple[str, str] = Depends(deps.date_range), db: Database = Depends(deps.db)):
    start, end = rng
    return {"start": start, "end": end, "cells": svc.hourly_steps(db, start, end)}


@router.get("/sleep/detail")
def sleep_detail(date_: str = Query(..., alias="date"), db: Database = Depends(deps.db)):
    return svc.sleep_detail(db, deps.validate_date(date_))


@router.get("/metrics/{metric}")
def metric_history(metric: str, rng: tuple[str, str] = Depends(deps.date_range), db: Database = Depends(deps.db)):
    start, end = rng
    return {"metric": metric, "points": svc.metric_history(db, metric, start, end)}


@router.get("/calendar")
def calendar(rng: tuple[str, str] = Depends(deps.date_range), db: Database = Depends(deps.db),
             settings: Settings = Depends(deps.settings)):
    start, end = rng
    return calendar_svc.calendar(db, start, end, settings.default_step_goal)


@router.get("/summary")
def summary(
    rng: tuple[str, str] = Depends(deps.date_range),
    prev_start: str | None = Query(None, alias="prevStart", description="Comparison start (YYYY-MM-DD)"),
    prev_end: str | None = Query(None, alias="prevEnd", description="Comparison end (YYYY-MM-DD)"),
    tz: str | None = Query(None, description="IANA zone for bedtime/wake averages; defaults to the server setting"),
    db: Database = Depends(deps.db),
    settings: Settings = Depends(deps.settings),
):
    """Totals and averages for a range plus a comparison range (defaults to the equal-length window before it)."""
    start, end = rng
    if (prev_start is None) != (prev_end is None):
        raise HTTPException(status_code=422, detail="prevStart and prevEnd must be given together")
    if prev_start and prev_end:
        prev_start, prev_end = deps.validate_date(prev_start, "prevStart"), deps.validate_date(prev_end, "prevEnd")
        if prev_start > prev_end:
            raise HTTPException(status_code=422, detail="prevStart must be <= prevEnd")
    try:
        return summary_svc.summary(
            db, start, end, prev_start, prev_end,
            step_goal_default=settings.default_step_goal,
            weekly_target=settings.weekly_intensity_target_minutes,
            tz=tz or settings.default_timezone,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
