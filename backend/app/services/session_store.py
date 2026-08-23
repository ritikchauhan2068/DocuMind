from app.models.session import ChatSession, Message


class SessionStore:

    def __init__(self):
        self.sessions: dict[str, ChatSession] = {}


    def create(
        self,
        session_id: str,
        document_id: str,
    ):

        session = ChatSession(
            session_id=session_id,
            document_id=document_id,
            messages=[],
        )

        self.sessions[session_id] = session

        return session


    def get(
        self,
        session_id: str,
    ):

        return self.sessions.get(
            session_id
        )


    def add_message(
        self,
        session_id: str,
        role: str,
        content: str,
    ):

        session = self.sessions.get(
            session_id
        )

        if session is None:
            return None

        session.messages.append(
            Message(
                role=role,
                content=content,
            )
        )

        return session