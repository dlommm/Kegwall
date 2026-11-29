#!/usr/bin/env python3
"""Unprivileged loopback SSE client for the native kiosk."""
import http.client
import json
import logging
import os
import re
import signal
import socket
import time
from pathlib import Path
from urllib.parse import urlencode

SOCKET_PATH = "/run/kegwall-backlight.sock"
STAGES = {"active", "screensaver", "off"}
LOG = logging.getLogger("native-display")


def lines(response):
    pending = bytearray()
    last = time.monotonic()
    while payload := response.read1(1024):
        pending.extend(payload)
        if time.monotonic() - last > 70:
            raise TimeoutError("Display heartbeat expired")
        while (position := pending.find(b"\n")) >= 0:
            if position > 2048:
                raise ValueError("Oversized display event")
            line = bytes(pending[:position]).rstrip(b"\r")
            del pending[:position + 1]
            if line.startswith((b": ping", b"data: ")):
                last = time.monotonic()
                yield line
        if len(pending) > 2048:
            raise ValueError("Oversized display event")


def report(port, headers, status):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
    try:
        connection.request("POST", "/api/presence/native-status", json.dumps(status),
                           {**headers, "Content-Type": "application/json"})
        if connection.getresponse().status != 204:
            LOG.warning("Server rejected native display diagnostics")
    except (OSError, http.client.HTTPException):
        LOG.warning("Could not send native display diagnostics")
    finally:
        connection.close()


def apply(channel, stage):
    channel.write(f"{stage}\n".encode())
    reply = channel.readline(1024)
    if not reply.endswith(b"\n"):
        raise ValueError("Invalid backlight response")
    return json.loads(reply)


def follow(port, config, headers):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=40)
    try:
        query = urlencode({"wall": config["wall"]})
        connection.request("GET", f"/api/presence/stream?{query}",
                           {**headers, "Accept": "text/event-stream"})
        response = connection.getresponse()
        content_type = response.getheader("Content-Type", "").lower().split(";")[0]
        if response.status != 200 or content_type != "text/event-stream":
            raise ValueError(f"Display stream rejected ({response.status})")
        with socket.socket(socket.AF_UNIX) as helper:
            helper.settimeout(5)
            helper.connect(SOCKET_PATH)
            with helper.makefile("rwb", buffering=0) as channel:
                stage = "active"
                for line in lines(response):
                    if line.startswith(b"data: "):
                        stage = json.loads(line[6:])["state"]
                        if not isinstance(stage, str) or stage not in STAGES:
                            raise ValueError("Invalid display stage")
                    status = apply(channel, stage)
                    report(port, headers, {
                        **status, "wall": config["wall"], "route": config["route"], "desired": stage,
                    })
        raise ConnectionError("Display stream closed")
    finally:
        connection.close()


def restore_on_start():
    try:
        with socket.socket(socket.AF_UNIX) as helper:
            helper.settimeout(5)
            helper.connect(SOCKET_PATH)
            with helper.makefile("rwb", buffering=0) as channel:
                apply(channel, "active")
    except (OSError, ValueError):
        LOG.warning("Could not initialize the backlight helper")


def terminate(_signum, _frame):
    raise SystemExit(0)


def main():
    logging.basicConfig(level=logging.INFO)
    for signum in (signal.SIGTERM, signal.SIGINT):
        signal.signal(signum, terminate)
    port = int(os.environ["KEGWALL_PORT"])
    credential = Path(os.environ["CREDENTIALS_DIRECTORY"]) / "native-agent"
    config = json.loads(credential.read_text())
    if not re.fullmatch(r"[a-f0-9]{64}", config["token"]):
        raise ValueError("Invalid native display credential")
    headers = {"Authorization": "Bearer " + config["token"]}
    restore_on_start()
    while True:
        try:
            follow(port, config, headers)
        except (OSError, ValueError, KeyError, http.client.HTTPException) as error:
            safe_reason = type(error).__name__
            LOG.warning("Display stream unavailable (%s). Restoring active power before reconnect.", safe_reason)
        time.sleep(5)


if __name__ == "__main__":
    main()
