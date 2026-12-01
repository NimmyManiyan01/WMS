"""Check SMTP connectivity without credentials or sending messages."""

import smtplib
import ssl


def check(port: int) -> None:
    stage = "connection and server greeting"
    server = None
    try:
        context = ssl.create_default_context()
        if port == 465:
            server = smtplib.SMTP_SSL("smtp.gmail.com", port, timeout=10, context=context)
        else:
            server = smtplib.SMTP("smtp.gmail.com", port, timeout=10)
        print(f"Port {port}: {stage}: OK", flush=True)
        stage = "EHLO"
        code, _ = server.ehlo()
        print(f"Port {port}: {stage}: {code}", flush=True)
        if port == 587:
            stage = "STARTTLS"
            server.starttls(context=context)
            print(f"Port {port}: {stage}: OK", flush=True)
            stage = "EHLO after TLS"
            code, _ = server.ehlo()
            print(f"Port {port}: {stage}: {code}", flush=True)
    except Exception as error:
        print(f"Port {port}: FAILED during {stage}: {type(error).__name__}: {error}", flush=True)
    finally:
        if server is not None:
            server.close()


if __name__ == "__main__":
    for smtp_port in (587, 465):
        check(smtp_port)
