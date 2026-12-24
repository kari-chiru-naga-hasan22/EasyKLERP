"""What the bot knows about a student. The app sends it, and the bot answers from it."""
from __future__ import annotations

from datetime import date as Day
from datetime import datetime, timezone
from typing import Annotated, Any, Optional

from pydantic import BaseModel, BeforeValidator, Field

from api.scrapers import clean_text, safe_int


def _day(value: Any) -> Optional[Day]:
    try:
        return Day.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def _moment(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        moment = value
    else:
        try:
            moment = datetime.fromisoformat(str(value or "").strip().replace("Z", "+00:00"))
        except ValueError:
            return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


# Unusable values become empty ones, so one odd entry never costs a student all alerts
Text = Annotated[str, BeforeValidator(lambda value: clean_text(value)[:160])]
Count = Annotated[int, BeforeValidator(lambda value: max(0, safe_int(value)))]
MaybeDay = Annotated[Optional[Day], BeforeValidator(_day)]
MaybeMoment = Annotated[Optional[datetime], BeforeValidator(_moment)]


class Part(BaseModel):
    ltps: Text = "L"


class Official(BaseModel):
    weighted_attended: Count = 0
    weighted_conducted: Count = 0


class Modes(BaseModel):
    official: Official = Field(default_factory=Official)


class Subject(BaseModel):
    course_code: Text = ""
    course_name: Text = ""
    components: list[Part] = Field(default_factory=list, max_length=20)
    modes: Modes = Field(default_factory=Modes)

    @property
    def name(self) -> str:
        return self.course_name or self.course_code

    @property
    def attended(self) -> int:
        return self.modes.official.weighted_attended

    @property
    def conducted(self) -> int:
        return self.modes.official.weighted_conducted


class Slot(BaseModel):
    period_start: Count = 0
    period_end: Count = 0
    periods: Count = 0
    start_time: Text = ""
    course_code: Text = ""
    course_name: Text = ""
    label: Text = ""
    room: Text = ""
    ltps: Text = ""


class Holiday(BaseModel):
    name: Text = ""
    date: MaybeDay = None
    enabled: bool = True


class ExamDays(BaseModel):
    name: Text = ""
    startDate: MaybeDay = None
    endDate: MaybeDay = None
    enabled: bool = True
    appliesTo: Text = "all"
    alongWithClasswork: bool = False


class Calendar(BaseModel):
    classworkStart: MaybeDay = None
    lastInstructionDay: MaybeDay = None
    holidays: list[Holiday] = Field(default_factory=list, max_length=120)
    exclusions: list[ExamDays] = Field(default_factory=list, max_length=60)


class Snapshot(BaseModel):
    """
    One term of one student: the counted classes, the weekly timetable and the days without classes.
    Everything else the app sends is dropped.
    """

    synced_at: MaybeMoment = None
    year_id: Text = ""
    sem_id: Text = ""
    attendance: list[Subject] = Field(default_factory=list, max_length=60)
    timetable_weekly: dict[str, Annotated[list[Slot], Field(max_length=40)]] = Field(
        default_factory=dict, max_length=7
    )
    calendar: Optional[Calendar] = None
