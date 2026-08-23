from pydantic import BaseModel


class Message(BaseModel):
    role: str
    content: str


class ChatSession(BaseModel):
    session_id: str
    document_id: str
    messages: list[Message] = []