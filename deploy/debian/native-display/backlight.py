#!/usr/bin/env python3
"""Socket-activated backlight helper. Its client can send only the three power stages."""
import json
import os
import pwd
import re
import socket
import struct
import sys
from pathlib import Path

STAGES = {"active", "screensaver", "off"}
BACKLIGHT = Path("/sys/class/backlight")
BASELINE = Path("/var/lib/kegwall-backlight/baseline.json")


def number(device, field):
    return int((device / field).read_text().strip())


def write_number(device, field, value):
    (device / field).write_text(f"{value}\n")


def select_device(root, override):
    if not root.is_dir():
        return None
    devices = [
        node for node in sorted(root.iterdir()) if all(
            (node / field).is_file() for field in ("brightness", "max_brightness", "bl_power")
        )
    ]
    if override:
        return next((node for node in devices if node.name == override), None)
    if len(devices) == 1:
        return devices[0]
    raw = [node for node in devices if (node / "type").is_file()
           and (node / "type").read_text().strip() == "raw"]
    return raw[0] if len(raw) == 1 else None


class Backlight:
    def __init__(self, device, dim, baseline=BASELINE):
        self.device = device
        self.dim = dim
        self.baseline = baseline
        self.stage = None

    def saved(self):
        try:
            data = json.loads(self.baseline.read_text())
        except FileNotFoundError:
            return None
        if data["device"] != self.device.name:
            raise ValueError("Unrestored baseline belongs to another backlight")
        return min(max(1, int(data["brightness"])), number(self.device, "max_brightness"))

    def remember(self, brightness):
        partial = self.baseline.with_suffix(".tmp")
        with partial.open("w") as output:
            json.dump({"device": self.device.name, "brightness": brightness}, output)
            output.flush()
            os.fsync(output.fileno())
        os.replace(partial, self.baseline)
        directory = os.open(self.baseline.parent, os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)

    def apply(self, stage):
        if stage not in STAGES:
            raise ValueError("Invalid display stage")
        brightness = self.saved()
        maximum = number(self.device, "max_brightness")
        if stage == "active":
            if brightness is not None:
                write_number(self.device, "brightness", brightness)
            if number(self.device, "bl_power") != 0:
                if brightness is None and number(self.device, "brightness") == 0:
                    write_number(self.device, "brightness", maximum)
                write_number(self.device, "bl_power", 0)
            self.baseline.unlink(missing_ok=True)
        elif stage != self.stage:
            if brightness is None:
                brightness = number(self.device, "brightness") or maximum
                self.remember(brightness)
            if stage == "screensaver":
                write_number(self.device, "brightness", max(1, brightness * self.dim // 100))
                write_number(self.device, "bl_power", 0)
            else:
                write_number(self.device, "bl_power", 4)
        self.stage = stage
        power = number(self.device, "bl_power")
        status = {
            "provider": "sysfs", "device": self.device.name,
            "brightness": number(self.device, "brightness"), "maxBrightness": maximum,
            "power": power,
        }
        if power != (4 if stage == "off" else 0):
            status["error"] = "Backlight power readback differs from the requested stage"
        return status


def provider(restore_saved=False):
    policy = os.environ.get("KEGWALL_BACKLIGHT_PROVIDER", "auto")
    if policy not in ("auto", "software"):
        raise ValueError("Backlight provider must be auto or software")
    if policy == "software" and not (restore_saved and BASELINE.exists()):
        return None
    override = os.environ.get("KEGWALL_BACKLIGHT_DEVICE", "")
    if restore_saved and BASELINE.exists():
        override = json.loads(BASELINE.read_text())["device"]
    if override and not re.fullmatch(r"[A-Za-z0-9_.:-]{1,100}", override):
        raise ValueError("Invalid backlight device name")
    device = select_device(BACKLIGHT, override)
    if device is None:
        return None
    dim = int(os.environ.get("KEGWALL_SCREENSAVER_BRIGHTNESS", "20"))
    if not 1 <= dim <= 100:
        raise ValueError("Brightness percentage must be between 1 and 100")
    return Backlight(device, dim)


def restore():
    backlight = provider(restore_saved=True)
    if backlight:
        backlight.apply("active")


def serve():
    restore()
    client_id = pwd.getpwnam("kegwall-display").pw_uid
    with socket.socket(fileno=3) as listener:
        while True:
            client, _ = listener.accept()
            try:
                peer = client.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i"))
                _, uid, _ = struct.unpack("3i", peer)
                if uid != client_id:
                    client.close()
                    continue
                backlight = provider()
                with client, client.makefile("rwb", buffering=0) as channel:
                    client.settimeout(76)
                    while line := channel.readline(32):
                        if line not in (b"active\n", b"screensaver\n", b"off\n"):
                            break
                        try:
                            stage = line.decode().strip()
                            status = backlight.apply(stage) if backlight else {
                                "provider": "software", "error": "No unique sysfs backlight",
                            }
                        except (OSError, ValueError, KeyError):
                            status = {"provider": "sysfs", "error": "Backlight write or readback failed"}
                        channel.write(json.dumps(status).encode() + b"\n")
            except (OSError, ValueError):
                client.close()
            finally:
                restore()


if __name__ == "__main__":
    if sys.argv[1:] == ["restore"]:
        restore()
    else:
        serve()
