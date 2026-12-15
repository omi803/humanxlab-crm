from datetime import date, datetime
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator
from .security import password_problem


def _strong(v: str) -> str:
    msg = password_problem(v)
    if msg:
        raise ValueError(msg)
    return v

Role = Literal["admin", "manager", "sales", "project_lead", "support", "finance", "staff", "viewer"]
Status = Literal["active", "pending", "disabled"]
STAGES = ["New Enquiry", "Consultation", "Quotation", "Negotiation", "Won", "Lost"]


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------- auth / users ----------
class LoginIn(BaseModel):
    email: str
    password: str


class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(max_length=128)
    phone: Optional[str] = None
    _pw = field_validator("password")(_strong)


class UserCreate(RegisterIn):
    role: Role = "staff"
    status: Status = "active"


class UserUpdate(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    role: Optional[Role] = None
    status: Optional[Status] = None


class ProfileUpdate(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(max_length=128)
    _pw = field_validator("new_password")(_strong)


class PasswordReset(BaseModel):
    new_password: str = Field(max_length=128)
    _pw = field_validator("new_password")(_strong)


class ForgotIn(BaseModel):
    email: str


class ResetIn(BaseModel):
    token: str
    new_password: str = Field(max_length=128)
    _pw = field_validator("new_password")(_strong)


class UserOut(Out):
    id: int
    name: str
    email: str
    phone: Optional[str] = None
    role: str
    status: str
    created_at: datetime
    last_login: Optional[datetime] = None
    must_change_password: bool = False
    account_locked: bool = False
    reset_requested_at: Optional[datetime] = None


class TokenOut(BaseModel):
    token: str
    user: UserOut


# ---------- business records ----------
class Stamp(Out):
    id: int
    created_by: Optional[int] = None
    created_at: datetime
    updated_at: datetime


class ClientIn(BaseModel):
    organisation: str = Field(min_length=1, max_length=190)
    industry: Optional[str] = None
    contact_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None
    services: Optional[str] = None
    status: Literal["Active", "Prospect", "Inactive"] = "Active"
    notes: Optional[str] = None
    owner_id: Optional[int] = None


class ClientOut(ClientIn, Stamp):
    pass


class EnquiryIn(BaseModel):
    title: str = Field(min_length=1, max_length=190)
    client_id: Optional[int] = None
    source: Optional[str] = None
    service: Optional[str] = None
    value: Optional[float] = None
    stage: Literal["New Enquiry", "Consultation", "Quotation", "Negotiation", "Won", "Lost"] = "New Enquiry"
    assigned_to: Optional[int] = None
    notes: Optional[str] = None


class EnquiryOut(EnquiryIn, Stamp):
    pass


class QuotationIn(BaseModel):
    reference: Optional[str] = None
    client_id: Optional[int] = None
    enquiry_id: Optional[int] = None
    services: Optional[str] = None
    amount: Optional[float] = None
    status: Literal["Draft", "Pending approval", "Sent", "Accepted", "Rejected"] = "Draft"
    valid_until: Optional[date] = None
    attachment_name: Optional[str] = None
    attachment_url: Optional[str] = None
    notes: Optional[str] = None
    assigned_to: Optional[int] = None


class QuotationOut(QuotationIn, Stamp):
    reference: str


class Milestone(BaseModel):
    title: str
    due: Optional[str] = None
    done: bool = False


class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=190)
    client_id: Optional[int] = None
    requirements: Optional[str] = None
    status: Literal["Planning", "In progress", "On hold", "Completed", "Cancelled"] = "Planning"
    progress: int = Field(0, ge=0, le=100)
    start_date: Optional[date] = None
    due_date: Optional[date] = None
    assigned_to: Optional[int] = None
    milestones: Optional[list[Milestone]] = None


class ProjectOut(ProjectIn, Stamp):
    pass


class ActivityIn(BaseModel):
    type: Literal["Meeting", "Call", "Email", "Follow-up", "Note"] = "Follow-up"
    subject: str = Field(min_length=1, max_length=190)
    client_id: Optional[int] = None
    project_id: Optional[int] = None
    due_date: Optional[date] = None
    status: Literal["Open", "Done"] = "Open"
    assigned_to: Optional[int] = None
    notes: Optional[str] = None


class ActivityOut(ActivityIn, Stamp):
    pass


class TicketIn(BaseModel):
    title: str = Field(min_length=1, max_length=190)
    client_id: Optional[int] = None
    project_id: Optional[int] = None
    priority: Literal["Low", "Medium", "High", "Urgent"] = "Medium"
    status: Literal["Open", "In progress", "Resolved", "Closed"] = "Open"
    assigned_to: Optional[int] = None
    description: Optional[str] = None
    resolution: Optional[str] = None


class TicketOut(TicketIn, Stamp):
    pass
