"""Đọc sự kiện hoàn tất in từ Windows, chỉ trả mã tác vụ ATINO."""

import os
import re
import subprocess
from xml.etree import ElementTree


class WindowsPrintLog:
    CHANNEL = "Microsoft-Windows-PrintService/Operational"

    @classmethod
    def completed(cls, tickets):
        """Tìm đúng tên tác vụ đã hoàn tất, bỏ qua máy in ảo ngoài PDF."""
        completed = set()
        executable = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "wevtutil.exe")
        # Windows Event Log giới hạn số biểu thức trong mỗi truy vấn.
        for offset in range(0, len(tickets), 8):
            names = [ticket for ticket in tickets[offset:offset+8]
                     if re.fullmatch(r"ATINO-PRINT-[0-9a-f]{32}", ticket)]
            if not names:
                continue
            condition = " or ".join(f"Param2='{name}'" for name in names)
            query = f"*[System[EventID=307] and UserData[DocumentPrinted[{condition}]]]"
            result = subprocess.run(
                [executable, "qe", cls.CHANNEL, "/q:" + query, "/f:xml", "/e:Events", "/uni:true"],
                capture_output=True, timeout=4, creationflags=subprocess.CREATE_NO_WINDOW,
                check=True,
            )
            if not result.stdout.strip():
                continue
            for event in ElementTree.fromstring(result.stdout):
                printed = event.find("./{*}UserData/{*}DocumentPrinted")
                if printed is None:
                    continue
                name = printed.findtext("{*}Param2") or ""
                printer = (printed.findtext("{*}Param5") or "").casefold()
                if name in names and printer and "onenote" not in printer and "xps" not in printer:
                    completed.add(name)
        return completed
