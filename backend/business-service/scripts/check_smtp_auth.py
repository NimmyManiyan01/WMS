"""Diagnose authentication without sending mail or logging credentials.

Run from business-service: python -m scripts.check_smtp_auth
"""
import smtplib
import ssl
import sys

from app.common.email_utils import normalize_smtp_password
from app.config.settings import get_settings


def main():
    settings = get_settings()
    succeeded = False
    for port, mechanism in ((587, "LOGIN"), (465, "LOGIN")):
        server = None
        try:
            if port == 465:
                server = smtplib.SMTP_SSL(settings.email_host, port, timeout=10, context=ssl.create_default_context())
            else:
                server = smtplib.SMTP(settings.email_host, port, timeout=10)
                server.ehlo()
                server.starttls(context=ssl.create_default_context())
            server.ehlo()
            print("Advertised authentication:", server.esmtp_features.get("auth", ""), flush=True)
            print(f"Port {port} {mechanism}: TLS connection ready", flush=True)
            server.user = settings.email_host_user.strip()
            server.password = normalize_smtp_password(settings.email_host_password)
            callback = server.auth_login if mechanism == "LOGIN" else server.auth_plain
            code, _ = server.auth(mechanism, callback, initial_response_ok=False)
            print(f"{mechanism}: authentication result {code}; no email sent", flush=True)
            succeeded = code == 235
        except Exception as error:
            print(f"Port {port} {mechanism}: {type(error).__name__}: {error}", flush=True)
        finally:
            if server is not None:
                server.close()
        if succeeded:
            break
    return 0 if succeeded else 1


if __name__ == "__main__":
    sys.exit(main())
