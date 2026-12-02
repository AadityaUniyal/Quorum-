from datetime import datetime
from uuid import UUID

from pydantic import AliasChoices, BaseModel, ConfigDict, Field, field_validator

from app.models.document import DocumentCategory, DocumentStatus, FieldValidationStatus


class ExtractedFieldResponse(BaseModel):
    id: UUID
    field_key: str
    extracted_value: str | None = None
    critic_score: float
    auditor_score: float
    consensus_value: str | None = None
    confidence_score: float
    is_modified: bool
    validation_status: FieldValidationStatus
    validation_notes: str | None = None
    page_number: int | None = None
    bounding_box: list[float] | None = None
    evidence_text: str | None = None
    chunk_id: str | None = None

    model_config = ConfigDict(from_attributes=True)

class DocumentCreateSchema(BaseModel):
    """Schema for creating a new document via JSON payload.

    The endpoint stores a minimal Document record without an actual file. The
    `file_path` and related storage fields are left empty because the content is
    stored directly in the `content` column.
    """

    title: str = Field(..., description="Document title")
    content: str = Field(..., description="Document textual content")

class DocumentResponse(BaseModel):
    id: UUID
    filename: str
    file_type: str
    category: DocumentCategory
    status: DocumentStatus
    ocr_text: str | None = None
    consensus_score: float | None = None
    executive_summary: str | None = None
    vendor_name: str | None = None
    total_amount: float | None = None
    uploaded_by: UUID | None = None
    created_at: datetime
    updated_at: datetime
    fields: list[ExtractedFieldResponse] = []

    model_config = ConfigDict(from_attributes=True)

class DocumentSimpleResponse(BaseModel):
    id: UUID
    filename: str
    file_type: str
    category: DocumentCategory
    status: DocumentStatus
    consensus_score: float | None = None
    created_at: datetime
    uploader_name: str | None = None

    model_config = ConfigDict(from_attributes=True)

class FieldUpdate(BaseModel):
    field_key: str
    consensus_value: str = Field(validation_alias=AliasChoices("consensus_value", "value"))

    @field_validator("consensus_value", mode="before")
    @classmethod
    def _stringify(cls, v):
        return "" if v is None else (v if isinstance(v, str) else str(v))
    confidence: float | None = None

    model_config = ConfigDict(populate_by_name=True)

class DocumentReviewSubmit(BaseModel):
    updates: list[FieldUpdate]
    deleted_field_keys: list[str] = []
