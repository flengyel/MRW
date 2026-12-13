"""Immutable frozen DTOs shared by assistance and investigation workflows."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .model_projection import FinalizedModelCall
    from .openai_response import PreparedOperation


@dataclass(frozen=True)
class AssistanceContext:
    """One exact visible ordinary-text selection frozen for user inspection."""

    buffer_id: str
    source_identity: str
    source_path: str | None
    source_revision: str
    saved_revision: str | None
    start: str
    end: str
    text: str
    state: str

    @property
    def reference_id(self) -> str:
        return f'{self.source_identity}#scalar-{self.start}-{self.end}'


@dataclass(frozen=True)
class PriorResponsePassage:
    """One exact deterministic passage from a completed parent response."""

    number: int
    start_byte: int
    end_byte: int
    text: str


@dataclass(frozen=True)
class InvestigationParent:
    """Validated completed parent call and its exact retained-file identity."""

    path: Path
    record_revision: str
    call: FinalizedModelCall


@dataclass(frozen=True)
class InvestigationDraft:
    """The bounded human-authored state displayed before one linked child call."""

    parent: InvestigationParent
    passages: tuple[PriorResponsePassage, ...]
    correction: str
    last_conclusion: str
    unresolved_issue: str


@dataclass(frozen=True)
class PreparedAssistance:
    """Immutable snapshot displayed before the separate Send action."""

    id: str
    project_root: str
    target: AssistanceContext | InvestigationParent
    contexts: tuple[AssistanceContext, ...]
    question: str
    operation: PreparedOperation
    preview: str
    continuation: InvestigationDraft | None = None


@dataclass(frozen=True)
class AssistanceTransmission:
    """Worker result; accepting it is a separate GUI-thread operation."""

    exchange_id: str
    raw_record: bytes | None
    error: str | None = None
