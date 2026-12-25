"""Tells the carpenter that something is waiting. No customer details leave the system."""

import logging
import os
import time

import httpx

logger = logging.getLogger("uvicorn.error")
SUBJECTS = {
    "new": "בקשה חדשה ממתינה לכם",
    "call": "לקוח מבקש שיחה",
    "approved": "לקוח אישר הצעת מחיר",
    "change": "לקוח ביקש שינוי בהצעה",
}


def notify(event: str) -> None:
    """Runs after the reply was sent. The request is already saved and on the board if this fails."""
    key, to = os.getenv("RESEND_API_KEY"), os.getenv("WORKSHOP_EMAIL")
    if not key or not to:
        return
    message = {
        "from": os.getenv("MAIL_FROM") or "onboarding@resend.dev",
        "to": [to],
        "subject": SUBJECTS[event],
        "text": f"{SUBJECTS[event]}. הפרטים מחכים במסך הנגר.",
    }
    for wait in (2, 10, 0):
        try:
            reply = httpx.post(
                "https://api.resend.com/emails",
                json=message,
                headers={"Authorization": f"Bearer {key}"},
                timeout=10,
            )
            if reply.is_success:
                return
            problem = f"HTTP {reply.status_code}"
        except httpx.HTTPError as error:
            problem = type(error).__name__
        time.sleep(wait)
    logger.error("Email to the carpenter failed: %s", problem)
