"""Local Windows payOS settings for ATINO. No network access."""
import ctypes as c
import json
import os
import tempfile
from pathlib import Path

FILE = Path(os.environ["LOCALAPPDATA"]) / "Atino" / "payos.dat"
LABELS = {"client_id": "Client ID", "api_key": "API Key", "checksum_key": "Checksum Key"}


class Blob(c.Structure):
    _fields_ = [("size", c.c_uint32), ("data", c.c_void_p)]


def crypt(raw, decrypt=False):
    buf = c.create_string_buffer(raw)
    src = Blob(len(raw), c.addressof(buf))
    dst = Blob()
    dll = c.WinDLL("crypt32", use_last_error=True)
    func = dll.CryptUnprotectData if decrypt else dll.CryptProtectData
    if not func(c.byref(src), None, None, None, None, 1, c.byref(dst)):
        raise c.WinError(c.get_last_error())
    try:
        return c.string_at(dst.data, dst.size)
    finally:
        c.windll.kernel32.LocalFree(c.c_void_p(dst.data))


def read_credentials(path=FILE):
    return json.loads(crypt(path.read_bytes(), decrypt=True))


def save_credentials(values, path=FILE):
    if set(values) != set(LABELS) or any(len(v) < 16 or not v.isascii()
            or not v.isprintable() or " " in v for v in values.values()):
        raise ValueError
    encrypted = crypt(json.dumps(values).encode())
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        pending = Path(tmp.name)
    try:
        pending.write_bytes(encrypted)
        if read_credentials(pending) != values:
            raise OSError
        os.replace(pending, path)
    finally:
        pending.unlink(missing_ok=True)


def main():
    import tkinter as tk
    from tkinter import ttk, messagebox
    root = tk.Tk()
    root.title("ATINO  ·  Cấu hình payOS")
    root.resizable(False, False)
    box = ttk.Frame(root, padding=24)
    box.pack()
    ttk.Label(box, text="Kênh thanh toán payOS", font=("Segoe UI", 15, "bold")).pack(anchor="w")
    ttk.Label(box, text="Dán 3 giá trị từ payOS. Không nhập OTP hoặc mật khẩu ngân hàng.").pack(anchor="w", pady=(6, 10))
    fields = {}
    for key, label in LABELS.items():
        ttk.Label(box, text=label).pack(anchor="w", pady=(8, 3))
        field = ttk.Entry(box, width=54, show="●", font=("Segoe UI", 11))
        field.pack(fill="x", ipady=4)
        fields[key] = field
    ttk.Label(box, text="Lưu mã hóa trên máy theo tài khoản Windows. Chưa kết nối mạng.").pack(anchor="w", pady=16)

    def save():
        if FILE.exists() and not messagebox.askyesno("ATINO", "Thay thế cấu hình payOS đã lưu?"):
            return
        try:
            save_credentials({k: f.get().strip() for k, f in fields.items()})
        except ValueError:
            messagebox.showwarning("ATINO", "Kiểm tra lại cả 3 ô. Hãy sao chép đầy đủ từng giá trị.")
            return
        except OSError:
            messagebox.showerror("ATINO", "Không thể mã hóa hoặc lưu cấu hình trên máy.")
            return
        for field in fields.values():
            field.delete(0, "end")
        messagebox.showinfo("ATINO", "Đã lưu cấu hình. Thanh toán tự động chưa được kích hoạt.")
        root.destroy()

    ttk.Button(box, text="Lưu trên máy", command=save).pack(side="right")
    ttk.Button(box, text="Hủy", command=root.destroy).pack(side="right", padx=8)
    fields["client_id"].focus_set()
    root.mainloop()


if __name__ == "__main__":
    main()
