from urllib.parse import urlsplit


def configured_frontend_origins(primary: str, additional: str = "") -> tuple[str, ...]:
    origins: list[str] = []
    for raw_origin in (primary, *additional.split(",")):
        candidate = raw_origin.strip()
        if not candidate:
            continue

        parsed = urlsplit(candidate)
        if (
            parsed.scheme.lower() not in {"http", "https"}
            or not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.path not in {"", "/"}
            or parsed.query
            or parsed.fragment
        ):
            raise ValueError("Frontend origins must be bare HTTP(S) origins without paths or credentials.")

        scheme = parsed.scheme.lower()
        hostname = parsed.hostname.lower()
        port = parsed.port
        if scheme != "https" and hostname not in {"localhost", "127.0.0.1", "::1"}:
            raise ValueError("Non-local frontend origins must use HTTPS.")
        if port == (443 if scheme == "https" else 80):
            port = None
        host = f"[{hostname}]" if ":" in hostname else hostname
        origin = f"{scheme}://{host}{f':{port}' if port else ''}"
        if origin not in origins:
            origins.append(origin)

    if not origins:
        raise ValueError("At least one frontend origin must be configured.")
    return tuple(origins)
