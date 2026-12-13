"""ATINO v25 interface backed by the local ATINO SQL Server database."""

import base64
from collections import defaultdict, deque
from contextlib import closing, contextmanager
from datetime import datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit
from uuid import UUID, uuid4
from subprocess import SubprocessError
from xml.etree.ElementTree import ParseError

ROOT = Path(__file__).resolve().parent
CORE = ROOT.parent
if not (CORE / "app.py").is_file():
    CORE = Path(r"D:\QUẢN LÝ ATINO\04_Website")
sys.path[0:0] = [str(CORE), str(CORE / ".deps")]
from flask import Response, jsonify, request, send_from_directory, session
from werkzeug.security import check_password_hash, generate_password_hash
import app as core
import db
import employee_admin
from activity_log import ActivityLogDAO
from print_queue import PrintQueueDAO
from windows_print_log import WindowsPrintLog
from code_policy import CodePolicy
import web_orders

app = core.app
app.config["SESSION_COOKIE_NAME"] = "atino_online_local"
DIST = ROOT / "dist"
DATABASE = os.getenv("SQL_DATABASE", "ATINO_TIEU_LUAN_17BANG")
METHODS = {"Tiền mặt": "TIEN_MAT", "Chuyển khoản": "CHUYEN_KHOAN"}
SLOTS = {
    "SANG": ("morning", "Ca sáng", "08:30", "15:30"),
    "CHIEU": ("afternoon", "Ca chiều", "15:30", "22:30"),
    "TOI": ("evening", "Ca tối", "18:00", "23:00"),
}

VARIANTS = """
SELECT b.MACTSP,b.MASP,b.SLTON,p.TENSP,p.LOAISP,p.GIABAN,p.DVT,a.MA_CU AS MASPCU,
       CASE WHEN p.ANHTAI IS NULL THEN p.ANHSP ELSE CONCAT('/online-api/product-photo/',p.MASP,
            '?v=',CONVERT(varchar(64),HASHBYTES('SHA2_256',p.ANHTAI),2)) END AS ANHSP,m.TENMS,k.TENKC
FROM dbo.CHI_TIET_SAN_PHAM b JOIN dbo.SAN_PHAM p ON p.MASP=b.MASP
JOIN dbo.MAU_SAC m ON m.MAMS=b.MAMS JOIN dbo.KICH_CO k ON k.MAKC=b.MAKC
LEFT JOIN dbo.ATINO_MA_CU a ON a.NHOM='SP' AND a.MA_MOI=p.MASP
"""
PROMOS = """
SELECT k.MAKM,k.TENKM,k.NGAYBD,k.NGAYKT,c.MASP,c.TYLEGIAM
FROM dbo.KHUYEN_MAI k JOIN dbo.CHI_TIET_KHUYEN_MAI c ON c.MAKM=k.MAKM
"""
SHIFT_ROWS = """
SELECT c.MACA,c.NGAYLAM,c.LOAICA,c.GIOCHOT,l.MANV
FROM dbo.CA_LAM_VIEC c JOIN dbo.LAM_CA l ON l.MACA=c.MACA
"""
SALE_LINES = """
SELECT MACTHD,MAHD,MACTSP,MASP,TENSP,TENKC,SOLUONG,GIABAN,DONGIATHUCTRA,THANHTIEN,MAKM
FROM dbo.VW_NHAN_VIEN
"""
EXCHANGE_LINES = """
SELECT d.MAPDH,d.MACTHD_CU,d.MACTSP_MOI,d.SLDOI,old.MACTSP AS CU_CODE,
       old.TENSP AS CU_NAME,old.TENKC AS CU_SIZE,old.DONGIATHUCTRA AS CU_PAID,
       p.TENSP AS MOI_NAME,d.DONGIAGIAOMOI AS MOI_PRICE,k.TENKC AS MOI_SIZE
FROM dbo.CHI_TIET_DOI_HANG d
JOIN dbo.VW_NHAN_VIEN old ON old.MACTHD=d.MACTHD_CU
JOIN dbo.CHI_TIET_SAN_PHAM newv ON newv.MACTSP=d.MACTSP_MOI
JOIN dbo.SAN_PHAM p ON p.MASP=newv.MASP JOIN dbo.KICH_CO k ON k.MAKC=newv.MAKC
"""


def rows(conn, sql, *args):
    return db.rows(conn.cursor().execute(sql, *args))


def user_view(user):
    return {"code": user["manv"], "name": user["tennv"], "username": user["tendangnhap"],
            "role": "manager" if user["vaitro"] == "QUAN_LY" else "employee", "active": bool(user.get("hoatdong", True))}


def product(row):
    return {"code": row["mactsp"], "modelCode": row["masp"], "legacyModelCode": row["maspcu"], "name": row["tensp"],
            "category": row["loaisp"], "price": row["giaban"], "image": row["anhsp"] or "",
            "unit": row["dvt"], "active": True, "sizes": [row["tenkc"]],
            "labelInfo": {"color": row["tenms"]}}


def timestamp(value):
    if value is None:
        return None
    return int(datetime.fromisoformat(value + "+07:00").timestamp() * 1000)


def item(code, name, size, qty, unit, paid=None):
    return {"code": code, "name": name, "size": size, "qty": qty, "unitPrice": unit,
            "lineTotal": qty * unit, "paidTotal": qty * unit if paid is None else paid}


def sale_item(row):
    return dict(item(row["mactsp"], row["tensp"], row["tenkc"], row["soluong"],
                     row["giaban"], row["thanhtien"]), promotionId=row["makm"])


def shift_view(row):
    slot, _, start, end = SLOTS[row["loaica"]]
    return {"id": row["maca"], "employeeId": row["manv"], "date": row["ngaylam"],
            "slot": slot, "start": start, "end": end,
            "status": "completed" if row["giochot"] else "assigned"}


def catalog(conn, *, include_customer_choices=False):
    """Trả danh mục bán hàng và ca làm theo quyền của người đang đăng nhập."""
    viewer = user_view(session["user"])
    manager = viewer["role"] == "manager"
    variants = rows(conn, VARIANTS + " ORDER BY p.MASP,m.TENMS,k.TENKC,b.MACTSP")
    grouped = {}
    by_model = defaultdict(list)
    for row in variants:
        by_model[row["masp"]].append(row["mactsp"])
    promo_sql = PROMOS
    if not manager:
        promo_sql += " WHERE CONVERT(date,SYSDATETIME()) BETWEEN k.NGAYBD AND k.NGAYKT"
    for row in rows(conn, promo_sql + " ORDER BY k.MAKM,c.MASP"):
        promo = grouped.setdefault(row["makm"], {"id": row["makm"], "name": row["tenkm"],
            "startDate": row["ngaybd"], "endDate": row["ngaykt"], "active": True,
            "details": [], "targets": [], "items": []})
        promo["details"].append({"productCode": row["masp"], "percent": row["tylegiam"]})
        for code in by_model[row["masp"]]:
            promo["targets"].append({"code": code, "percent": row["tylegiam"]})
            promo["items"].append({"code": code, "percent": row["tylegiam"]})
    shift_sql, shift_params = SHIFT_ROWS, ()
    if manager:
        used = {row["makm"] for row in rows(conn, "SELECT DISTINCT MAKM FROM dbo.CHI_TIET_HOA_DON WHERE MAKM IS NOT NULL")}
        for promo in grouped.values():
            promo["locked"] = promo["id"] in used
    else:
        shift_sql += " WHERE l.MANV=?"
        shift_params = (viewer["code"],)
    if include_customer_choices:
        held={d['variant']:d['reserved'] for d in rows(conn,'SELECT * FROM dbo.WebReserved')}
        for v in variants:
            v['slton']=max(0,v['slton']-held.get(v['mactsp'],0))
    customers = customer_list(conn) if manager else []
    if not manager and include_customer_choices:
        customers = customer_choices(conn)
    return {"user": viewer, "products": [product(v) for v in variants],
            "balances": [{"code": v["mactsp"], "size": v["tenkc"], "total": v["slton"]} for v in variants],
            "promotions": list(grouped.values()), "customers": customers, "suppliers": [],
            "shifts": [shift_view(s) for s in rows(conn, shift_sql, *shift_params)],
            "openTradeShifts": [shift_view(s) for s in rows(conn,"SELECT MACA,NGAYLAM,LOAICA,GIOCHOT,NULL AS MANV FROM dbo.CA_LAM_VIEC WHERE NGAYLAM=CONVERT(date,SYSDATETIME()) AND GIOCHOT IS NULL ORDER BY LOAICA,MACA")] if manager else []}


def store_month_summary(conn):
    """Đọc doanh thu và số chiếc bán theo mã biến thể trong tháng hiện tại."""
    period = rows(conn, """
        SELECT DATEFROMPARTS(YEAR(t.now_at), MONTH(t.now_at), 1) AS first_day,
               t.now_at AS now_at
        FROM (VALUES(SYSDATETIME())) t(now_at)
    """)[0]
    start, now = period["first_day"], period["now_at"]
    revenue = rows(conn, """
        SELECT COALESCE(SUM(CONVERT(bigint,TONGTIEN)), 0) AS revenue
        FROM dbo.VW_QUAN_LY
        WHERE TRANGTHAI=N'HOAN_TAT' AND LOAIGIAODICH IN (N'BAN',N'DOI')
          AND THOIGIAN>=? AND THOIGIAN<DATEADD(month,1,CONVERT(date,?))
    """, start, start)[0]["revenue"]
    sold = rows(conn, """
        SELECT d.MACTSP, SUM(CONVERT(bigint,d.SOLUONG)) AS qty
        FROM dbo.CHI_TIET_HOA_DON d JOIN dbo.HOA_DON h ON h.MAHD=d.MAHD
        WHERE h.TRANGTHAI=N'HOAN_TAT' AND h.THOIGIANLAP>=? AND h.THOIGIANLAP<=?
        GROUP BY d.MACTSP
    """, start, now)
    online=rows(conn,"""SELECT o.code,o.fee,l.variant,l.qty,l.price FROM dbo.WebLine l JOIN dbo.WebOrder o ON o.code=l.code
        LEFT JOIN dbo.WebPayOS p ON p.code=o.code
        WHERE ISNULL(p.review,0)=0 AND COALESCE(p.received,o.paid_at) BETWEEN ? AND ?""",timestamp(start+'T00:00:00'),timestamp(now))
    totals={line["mactsp"]:line["qty"] for line in sold}
    # A single shipping charge per order, including orders with multiple variants.
    fees=sum({line["code"]:line["fee"] for line in online}.values())
    revenue+=fees
    for line in online:
        revenue+=line["qty"]*line["price"]
        totals[line["variant"]]=totals.get(line["variant"],0)+line["qty"]
    return {"period": start[:7], "revenue": revenue,
            "soldByVariant": totals,"shippingFees":fees}


def snapshot(conn):
    state = catalog(conn)
    viewer = state["user"]
    manager = viewer["role"] == "manager"
    staff_scope = "" if manager else viewer["code"]
    staff = []
    if manager:
        for person in rows(conn, "SELECT MANV,TENNV,TENDANGNHAP,VAITRO,SDT,DIACHI,HOATDONG FROM dbo.NHAN_VIEN ORDER BY MANV"):
            profile = user_view(person)
            profile.update(phone=person["sdt"] or "", address=person["diachi"] or "")
            staff.append(profile)
    else:
        staff.append({"code": viewer["code"], "name": viewer["name"]})
    names = {p["code"]: p["name"] for p in staff}
    invoice_headers = {r["mahd"]: r for r in rows(conn, """
        SELECT h.MAHD,h.SOHOADON,h.DIEUCHINHTIENMAT,h.MAKH,k.SDT AS SDTKH
        FROM dbo.HOA_DON h LEFT JOIN dbo.KHACH_HANG k ON k.MAKH=h.MAKH
        WHERE ?=N'' OR h.MANV=? OR EXISTS (
            SELECT 1 FROM dbo.PHIEU_DOI_HANG p WHERE p.MAHD=h.MAHD AND p.MANV=?
        )
    """, staff_scope, staff_scope, staff_scope)}
    void_history = {r["mahd"]: invoice_audit_view(r) for r in rows(conn, """
        SELECT MAHD,THOIDIEM,TENNGUOITHUCHIEN,LYDO FROM dbo.NHAT_KY_HOA_DON
        WHERE THAOTAC='void' AND DAAPDUNG=1 ORDER BY MANHATKY
    """)} if manager else {}
    edit_counts = ActivityLogDAO.invoice_edit_counts(conn, rows) if manager else {}
    exchange_edit_counts = ActivityLogDAO.exchange_edit_counts(conn, rows) if manager else {}
    invoice_numbers = {key: key for key in invoice_headers}
    sale_items = defaultdict(list)
    for line in rows(conn, SALE_LINES + """
        WHERE ?=N'' OR MAHD IN (SELECT MAHD FROM dbo.HOA_DON WHERE MANV=?)
    """, staff_scope, staff_scope):
        sale_items[line["mahd"]].append(sale_item(line))
    exchange_items = defaultdict(list)
    for line in rows(conn, EXCHANGE_LINES + """
        WHERE ?=N'' OR d.MAPDH IN (SELECT MAPDH FROM dbo.PHIEU_DOI_HANG WHERE MANV=?)
    """, staff_scope, staff_scope):
        exchange_items[line["mapdh"]].append(line)
    exchange_numbers = {r["mapdh"]: "PDH" + str(r["sophieudoi"]).zfill(5) for r in rows(conn, """
        SELECT MAPDH,SOPHIEUDOI FROM dbo.PHIEU_DOI_HANG WHERE ?=N'' OR MANV=?
    """, staff_scope, staff_scope)}
    documents = []
    for row in rows(conn, """
        SELECT * FROM dbo.VW_QUAN_LY WHERE ?=N'' OR MANV=? ORDER BY THOIGIAN DESC
    """, staff_scope, staff_scope):
        voided = row["loaigiaodich"] == "BAN" and row["trangthai"] == "HUY"
        if row["trangthai"] != "HOAN_TAT" and not voided:
            continue
        common = {"when": timestamp(row["thoigian"]), "employeeId": row["manv"],
                  "employeeName": names.get(row["manv"], ""), "shiftId": row["maca"],
                  "customerName": row["tenkh"] or "Khách lẻ", "customerId": "",
                  "paymentStatus": "confirmed", "total": row["tongtien"],
                  "method": next((key for key, value in METHODS.items() if value == row["pttt"]), None)}
        if row["loaigiaodich"] == "BAN":
            if manager:
                common["correctionCount"] = edit_counts.get(row["mahd"], 0)
            items = sale_items[row["mahd"]]
            if voided:
                head = invoice_headers[row["mahd"]]
                audit = void_history.get(row["mahd"], {})
                documents.append({**common, "id": invoice_numbers[row["mahd"]], "legacyId": str(invoice_headers[row["mahd"]]["sohoadon"]),
                                  "type": "sale", "paymentStatus": "voided", "total": 0, "gross": 0,
                                  "discount": 0, "items": [],
                                  **({"customerId": str(head["makh"] or ""),
                                      "customerPhone": head["sdtkh"] or ""} if manager else {}),
                                  "removedItems": [{**line, "reason": audit.get("reason", "")} for line in items],
                                  "voidInfo": {key: audit.get(key) for key in ("at", "actorName", "reason")}})
                continue
            gross = sum(line["lineTotal"] for line in items)
            adjustment = invoice_headers[row["mahd"]]["dieuchinhtienmat"] or 0
            subtotal = row["tongtien"] - adjustment
            documents.append({**common, "id": invoice_numbers[row["mahd"]], "legacyId": str(invoice_headers[row["mahd"]]["sohoadon"]), "type": "sale", "items": items,
                              "gross": gross, "discount": gross - subtotal,
                              "subtotal": subtotal, "cashAdjustment": adjustment,
                              **({"customerId": str(invoice_headers[row["mahd"]]["makh"] or ""),
                                  "customerPhone": invoice_headers[row["mahd"]]["sdtkh"] or ""} if manager else {}),
                              "cashReceived": row["tienkhachdua"],
                              "change": (row["tienkhachdua"] or row["tongtien"]) - row["tongtien"]})
            continue
        returned, replacements = [], []
        for line in exchange_items[row["mapdh"]]:
            qty = line["sldoi"]
            returned.append(item(line["cu_code"], line["cu_name"], line["cu_size"], qty, line["cu_paid"]))
            replacements.append(item(line["mactsp_moi"], line["moi_name"], line["moi_size"], qty, line["moi_price"]))
        gross = sum(line["lineTotal"] for line in replacements)
        exchange_number = row["mapdh"]
        if manager:
            common["correctionCount"] = exchange_edit_counts.get(exchange_number, 0)
        documents.append({**common, "id": exchange_number, "legacyId": exchange_numbers[row["mapdh"]], "type": "exchange",
                          "exchangeOf": invoice_numbers[row["mahd"]], "items": replacements, "returnedItems": returned,
                          "reason": row["lydodoi"], "condition": "resellable", "gross": gross,
                          "credit": sum(line["paidTotal"] for line in returned),
                          "extraPaid": row["tongtien"], "discount": 0})
    stock_docs = {}
    for row in rows(conn, """
        SELECT N'receipt' AS Loai,p.MAPN AS Ma,p.MANV,p.NGAYTAO AS NgayTao,p.THOIGIANNHAP AS Luc,
               d.MACTSP,d.SLTHUCNHAP AS SoLuong,d.SLTHEOPHIEU AS TheoPhieu,d.GHICHU,N'' AS LyDo,d.GIANIEMYET AS DonGia,
               p.SO_PHIEU_KHO_TONG AS SoPhieuKhoTong,a.MA_CU AS MaCu
        FROM dbo.PHIEU_NHAP p JOIN dbo.CHI_TIET_PHIEU_NHAP d ON d.MAPN=p.MAPN
        LEFT JOIN dbo.ATINO_MA_CU a ON a.NHOM='PN' AND a.MA_MOI=p.MAPN
        WHERE p.TRANGTHAI=N'HOAN_TAT' AND (?=N'' OR p.MANV=?)
        UNION ALL
        SELECT N'dispatch',p.MAPX,p.MANV,p.NGAYTAO,p.THOIGIANXUAT,d.MACTSP,d.SLXUAT,d.SLXUAT,d.GHICHU,p.LYDOXUAT,d.GIANIEMYET,NULL,a.MA_CU
        FROM dbo.PHIEU_XUAT p JOIN dbo.CHI_TIET_PHIEU_XUAT d ON d.MAPX=p.MAPX
        LEFT JOIN dbo.ATINO_MA_CU a ON a.NHOM='PX' AND a.MA_MOI=p.MAPX
        WHERE p.TRANGTHAI=N'HOAN_TAT' AND (?=N'' OR p.MANV=?)""",
        staff_scope, staff_scope, staff_scope, staff_scope):
        code = row["ma"]
        doc = stock_docs.setdefault((row["loai"], code), {
            "id": code, "legacyId": row["macu"], "type": row["loai"], "employeeId": row["manv"],
            "employeeName": names.get(row["manv"], ""), "when": timestamp(row["luc"]),
            "createdAt": timestamp(row["ngaytao"]), "confirmedAt": timestamp(row["luc"]),
            "supplierName": "Kho tổng", "destination": "Kho tổng", "reason": row["lydo"],
            "supplierCode": row["sophieukhotong"],
            "receiptStatus": "complete", "items": []})
        price_key = "sellingPrice" if doc["type"] == "receipt" else "unitPrice"
        doc["items"].append({"code": row["mactsp"], "qty": row["soluong"],
                             "plannedQty": row["theophieu"], price_key: row["dongia"], "note": row["ghichu"] or ""})
    variants = {v["code"]: v for v in state["products"]}
    for doc in stock_docs.values():
        if doc["type"] == "receipt" and all(line["sellingPrice"] is not None for line in doc["items"]):
            doc["retailTotal"] = sum(line["qty"] * line["sellingPrice"] for line in doc["items"])
        for line in doc["items"]:
            variant = variants[line["code"]]
            line.update(name=variant["name"], size=variant["sizes"][0])
        documents.append(doc)
    web_orders.add_sales(state,documents,conn,rows,manager)
    documents.sort(key=lambda doc: doc["when"] or 0, reverse=True)
    state.update(staff=staff, movements=documents, returns=[], stockNotes={}, shiftClosings=[],
                 storeMonth=store_month_summary(conn),
                 settings={"returnDays": 30}, audit=[])
    return state


def require_database(conn):
    return rows(conn, "SELECT DB_NAME() AS Ten, SYSDATETIME() AS BayGio")[0]


def check_database(conn):
    meta = require_database(conn)
    if meta["ten"] != DATABASE:
        raise ValueError("Cấu hình SQL Server đang trỏ sai cơ sở dữ liệu ATINO.")
    return datetime.fromisoformat(meta["baygio"])


def request_lines(data, key, minimum=1):
    lines = data.get(key)
    if not isinstance(lines, list) or not 1 <= len(lines) <= 60:
        raise ValueError("Chọn từ 1 đến 60 dòng hàng.")
    result = {}
    for row in lines:
        if not isinstance(row, dict):
            raise ValueError("Dòng hàng không hợp lệ.")
        code = core.string(row, "code", maxlen=10).upper()
        size = core.string(row, "size", maxlen=40)
        qty = core.amount(row, "qty")
        if not minimum <= qty <= 100000 or code in result:
            raise ValueError("Số lượng không hợp lệ hoặc biến thể bị trùng trong phiếu.")
        result[code] = (size, qty)
    return result


def select_variant(variants, code, size):
    row = variants.get(code)
    if row is None or row["tenkc"] != size:
        raise ValueError(f"Mã hàng hoặc kích cỡ không hợp lệ ({code}).")
    return row


def sale_promotions(conn, day):
    promos = {}
    for promo in rows(conn, PROMOS + " WHERE ? BETWEEN k.NGAYBD AND k.NGAYKT ORDER BY c.TYLEGIAM DESC,k.MAKM", day):
        promos.setdefault(promo["masp"], promo)
    return promos


def sale_price(variant, promo, *, legacy=False):
    listed = variant["giaban"]
    discount = Decimal(str(promo.get("tylegiam", 0)))
    if not discount:
        return listed
    price = Decimal(listed) * (100 - discount) / 100
    step = 1000 if legacy else 1
    return min(listed, int((price / step).quantize(Decimal(1), rounding=ROUND_HALF_UP)) * step)


def sale_totals(items, method, *, legacy=False):
    subtotal = sum(line["lineTotal"] for line in items)
    adjustment = None if legacy else 0
    if method == "TIEN_MAT" and not legacy:
        adjustment = (subtotal + 500) // 1000 * 1000 - subtotal
    return {"subtotal": subtotal, "cashAdjustment": adjustment, "total": subtotal + (adjustment or 0)}


def customer_choices(conn):
    """Trả mã, tên và số điện thoại để nhân viên chọn khách khi bán hàng."""
    return rows(conn, """
        SELECT CONVERT(varchar(20),MAKH) AS id,
               CONCAT('KH',RIGHT('000'+CONVERT(varchar(20),MAKH),3)) AS code,
               TENKH AS name,SDT AS phone
        FROM dbo.KHACH_HANG
        ORDER BY MAKH
    """)


def customer_list(conn):
    return rows(conn, """
        SELECT CONVERT(varchar(20),k.MAKH) AS id,
               CONCAT('KH',RIGHT('000'+CONVERT(varchar(20),k.MAKH),3)) AS code,
               k.TENKH AS name,k.SDT AS phone,
               COUNT(h.MAHD) AS purchases,MAX(h.THOIGIANLAP) AS lastPurchase,
               COALESCE(SUM(v.TONGTIEN),0) AS spent
        FROM dbo.KHACH_HANG k
        LEFT JOIN dbo.HOA_DON h ON h.MAKH=k.MAKH AND h.TRANGTHAI=N'HOAN_TAT'
        LEFT JOIN dbo.VW_QUAN_LY v ON v.MAHD=h.MAHD AND v.LOAIGIAODICH=N'BAN'
        GROUP BY k.MAKH,k.TENKH,k.SDT ORDER BY k.MAKH
    """)


def customer_input(conn, data):
    code = core.string(data, "customerId", required=False, maxlen=20)
    if code:
        found = rows(conn, "SELECT MAKH,TENKH,SDT FROM dbo.KHACH_HANG WHERE MAKH=TRY_CONVERT(bigint,?)", code)
        if not found:
            raise ValueError("Khách hàng vừa thay đổi. Hãy chọn lại.")
        person = found[0]
        return {"customerId": str(person["makh"]), "customerName": person["tenkh"], "customerPhone": person["sdt"]}
    name = core.string(data, "buyerName", required=False, maxlen=120)
    phone = core.string(data, "buyerPhone", required=False, maxlen=30)
    if not phone:
        raise ValueError("Chọn khách hàng hoặc nhập số điện thoại khách.")
    phone = re.sub(r"[\s.()-]", "", phone)
    if phone.startswith("+84"):
        phone = "0" + phone[3:]
    if not re.fullmatch(r"0[0-9]{9}", phone):
        raise ValueError("Số điện thoại cần đúng 10 chữ số và bắt đầu bằng 0.")
    found = rows(conn, "SELECT MAKH,TENKH FROM dbo.KHACH_HANG WHERE SDT=?", phone)
    if found:
        return {"customerId": str(found[0]["makh"]), "customerName": found[0]["tenkh"], "customerPhone": phone}
    if not name:
        raise ValueError("Chưa có khách hàng với số này. Nhập họ tên để tạo hồ sơ.")
    return {"customerId": "", "customerName": name, "customerPhone": phone}


def save_customer(conn, customer):
    if customer["customerId"] or not customer["customerPhone"]:
        return customer
    # Range locking plus the unique phone constraint serializes concurrent registrations.
    found = rows(conn, "SELECT MAKH,TENKH FROM dbo.KHACH_HANG WITH (UPDLOCK,HOLDLOCK) WHERE SDT=?",
                 customer["customerPhone"])
    if found:
        return {**customer, "customerId": str(found[0]["makh"]), "customerName": found[0]["tenkh"]}
    created = rows(conn, "INSERT dbo.KHACH_HANG(TENKH,SDT) OUTPUT inserted.MAKH VALUES(?,?)",
                   customer["customerName"], customer["customerPhone"])[0]
    return {**customer, "customerId": str(created["makh"])}


def sales_quote(conn, data):
    method = METHODS.get(data.get("method"))
    if method is None:
        raise ValueError("Chọn phương thức thanh toán.")
    day = str(check_database(conn).date())
    variants = {r["mactsp"]: r for r in rows(conn, VARIANTS)}
    promos = sale_promotions(conn, day)
    items, document = [], []
    for code, (size, qty) in request_lines(data, "lines").items():
        row = select_variant(variants, code, size)
        if qty > row["slton"]:
            raise ValueError(f"{code} chỉ còn {row['slton']} chiếc.")
        promo = promos.get(row["masp"]) or {}
        price = sale_price(row, promo)
        items.append(item(code, row["tensp"], size, qty, price))
        document.append({"mactsp": code, "soluong": qty, "makm": promo.get("makm")})
    totals = sale_totals(items, method)
    return {"items": items, **totals, "gross": totals["subtotal"], "discount": 0,
            **customer_input(conn, data)}, document


def invoice_rows(conn, code, *, exchange=None):
    code = CodePolicy.resolve(conn.cursor(), "HD", code)
    now = check_database(conn) if exchange is None else datetime.fromisoformat(exchange["head"]["thoigiandoi"])
    result = rows(conn, """
        SELECT h.MAHD,h.SOHOADON,h.THOIGIANLAP,h.MANV,n.TENNV,k.TENKH,
               v.TONGTIEN,h.DIEUCHINHTIENMAT,h.PTTT
        FROM dbo.HOA_DON h LEFT JOIN dbo.KHACH_HANG k ON k.MAKH=h.MAKH
        JOIN dbo.NHAN_VIEN n ON n.MANV=h.MANV
        JOIN dbo.VW_QUAN_LY v ON v.MAHD=h.MAHD AND v.LOAIGIAODICH=N'BAN'
        WHERE (h.SOHOADON=TRY_CONVERT(bigint,?) OR h.MAHD=?) AND h.TRANGTHAI=N'HOAN_TAT'
    """, code, code)
    if not result:
        raise ValueError("Không tìm thấy hóa đơn bán đã thanh toán.")
    head = result[0]
    code = head["mahd"]
    bought = datetime.fromisoformat(head["thoigianlap"])
    # THOIGIANLAP làm tròn tới giây, nên hóa đơn vừa ghi có thể đi trước tối đa nửa giây.
    if bought > now + timedelta(milliseconds=500) or now > bought + timedelta(days=30):
        raise ValueError("Hóa đơn đã quá hạn đổi 30 ngày.")
    sold = rows(conn, SALE_LINES + " WHERE MAHD=? ORDER BY MACTHD", code)
    returned = {r["macthd_cu"]: r["sldoi"] for r in rows(conn, """
        SELECT d.MACTHD_CU,SUM(d.SLDOI) AS SLDOI
        FROM dbo.CHI_TIET_DOI_HANG d JOIN dbo.PHIEU_DOI_HANG p ON p.MAPDH=d.MAPDH
        WHERE p.MAHD=? AND p.TRANGTHAI=N'HOAN_TAT' AND (?=N'' OR p.MAPDH<>?)
        GROUP BY d.MACTHD_CU""", code, exchange["head"]["mapdh"] if exchange else "",
        exchange["head"]["mapdh"] if exchange else "")}
    for row in sold:
        row["available"] = row["soluong"] - returned.get(row["macthd"], 0)
    return head, sold


def exchanges_quote(conn, data, *, exchange=None):
    if data.get("condition") != "resellable":
        raise ValueError("Chỉ nhận hàng đủ điều kiện bán lại.")
    code = core.string(data, "invoiceId", maxlen=10).upper()
    reason = core.string(data, "otherReason" if data.get("reason") == "other" else "reason", maxlen=400)
    head, sold = invoice_rows(conn, code, exchange=exchange)
    sold_by_code = defaultdict(list)
    for line in sold:
        sold_by_code[line["mactsp"]].append(line)
    variants = {row["mactsp"]: row for row in rows(conn, VARIANTS)}
    returns, replacements = request_lines(data, "items"), request_lines(data, "replacements")
    if sum(q for _, q in returns.values()) != sum(q for _, q in replacements.values()):
        raise ValueError("Số hàng mang đổi và số hàng thay thế phải bằng nhau.")
    old_lines, new_lines = [], []
    for sku, (size, qty) in returns.items():
        for line in sold_by_code[sku]:
            if size != line["tenkc"] or line["available"] < 1:
                continue
            take = min(qty, line["available"])
            if take:
                old_lines.append([line, take])
                qty -= take
        if qty:
            raise ValueError(f"{sku} đã vượt số lượng còn được đổi.")
    for sku, (size, qty) in replacements.items():
        row = select_variant(variants, sku, size)
        if exchange is None and row["slton"] < qty:
            raise ValueError(f"{sku} không đủ tồn cho hàng thay thế.")
        new_lines.append([row, qty])
    # Find a complete matching without expanding quantities into individual items.
    old_lines.sort(key=lambda entry: -entry[0]["dongiathuctra"])
    new_lines.sort(key=lambda entry: entry[0]["giaban"])
    prices = {}
    if exchange:
        for recorded in exchange["lines"]:
            prices.setdefault((recorded["macthd_cu"], recorded["mactsp_moi"]), recorded["moi_price"])

    def replacement_price(old, new):
        current = old["dongiathuctra"] if old["masp"] == new["masp"] else new["giaban"]
        return prices.get((old["macthd"], new["mactsp"]), current)

    options = [[j for j, (new, _) in enumerate(new_lines)
                if new["mactsp"] != old["mactsp"] and
                replacement_price(old, new) >= old["dongiathuctra"]]
               for old, _ in old_lines]
    for idx, choices in enumerate(options):
        old = old_lines[idx][0]
        choices.sort(key=lambda j: (new_lines[j][0]["masp"] != old["masp"],
                                    (old["macthd"], new_lines[j][0]["mactsp"]) not in prices,
                                    replacement_price(old, new_lines[j][0]) if exchange else new_lines[j][0]["giaban"],
                                    new_lines[j][0]["mactsp"]))
    source, sink = ("start", 0), ("end", 0)
    residual = defaultdict(dict)

    def edge(left, right, count):
        residual[left][right] = count
        residual[right][left] = 0

    for i, (_, qty) in enumerate(old_lines):
        edge(source, ("old", i), qty)
        for j in options[i]:
            edge(("old", i), ("new", j), qty)
    for j, (_, qty) in enumerate(new_lines):
        edge(("new", j), sink, qty)

    while sum(residual[source].values()):
        parent = {source: None}
        pending = deque([source])
        while pending and sink not in parent:
            previous = pending.popleft()
            for node, qty in residual[previous].items():
                if qty and node not in parent:
                    parent[node] = previous
                    pending.append(node)
        if sink not in parent:
            raise ValueError("Không thể ghép các dòng đổi. Hàng khác mẫu phải ngang giá thực trả hoặc cao hơn.")
        path = []
        node = sink
        while parent[node] is not None:
            previous = parent[node]
            path.append((previous, node))
            node = previous
        qty = min(residual[left][right] for left, right in path)
        for left, right in path:
            residual[left][right] -= qty
            residual[right][left] += qty
    matches = [(i, j, residual["new", j]["old", i]) for i, choices in enumerate(options)
               for j in choices if residual["new", j]["old", i]]
    result_old, result_new, document = [], [], []
    for i, j, qty in matches:
        old, new = old_lines[i][0], new_lines[j][0]
        paid = old["dongiathuctra"]
        price = replacement_price(old, new)
        result_old.append(item(old["mactsp"], old["tensp"], old["tenkc"], qty, paid))
        result_new.append(item(new["mactsp"], new["tensp"], new["tenkc"], qty, price))
        document.append({"macthd_cu": old["macthd"], "mactsp_moi": new["mactsp"], "sldoi": qty})
        if exchange:
            document[-1]["unitPrice"] = price
    if exchange:
        delta = defaultdict(int)
        for old in exchange["lines"]:
            delta[old["cu_code"]] -= old["sldoi"]
            delta[old["mactsp_moi"]] += old["sldoi"]
        for row in result_old:
            delta[row["code"]] += row["qty"]
        for row in result_new:
            delta[row["code"]] -= row["qty"]
        for sku, change in delta.items():
            if variants[sku]["slton"] + change < 0:
                raise ValueError(f"{sku} không đủ tồn sau khi điều chỉnh phiếu.")
    credit, charge = (sum(i["lineTotal"] for i in group) for group in (result_old, result_new))
    return {"invoiceId": head["mahd"], "credit": credit, "replacementTotal": charge,
            "extraPaid": charge - credit, "items": result_old, "replacements": result_new,
            "condition": "resellable", "reason": reason}, document


def exchange_correction_state(conn, reference, *, lock=False):
    """Đọc phiếu, các dòng hàng và ca để lập bản đối chiếu trước khi sửa."""
    check_database(conn)
    reference = CodePolicy.resolve(conn.cursor(), "PDH", reference)
    found = rows(conn, """
        SELECT MAPDH,MAHD,MACA FROM dbo.PHIEU_DOI_HANG
        WHERE (MAPDH=? OR (LEN(?)<>6 AND SOPHIEUDOI=TRY_CONVERT(bigint,?))) AND TRANGTHAI=N'HOAN_TAT'
    """, reference, reference, reference.removeprefix("PDH"))
    if not found:
        raise ValueError("Không tìm thấy phiếu đổi đã hoàn tất.")
    key = found[0]
    hint = "WITH (UPDLOCK,HOLDLOCK)" if lock else ""
    shift = None
    if key["maca"]:
        shift = rows(conn, f"""
            SELECT MACA,GIOCHOT,TIENMATTHUCTE,TIENCKTHUCTE
            FROM dbo.CA_LAM_VIEC {hint} WHERE MACA=?
        """, key["maca"])[0]
    if lock:
        rows(conn, "SELECT MAHD FROM dbo.HOA_DON WITH (UPDLOCK,HOLDLOCK) WHERE MAHD=?", key["mahd"])
    head = rows(conn, f"""
        SELECT p.MAPDH,p.MAHD,p.MACA,p.SOPHIEUDOI,p.THOIGIANDOI,p.LYDODOI,p.PTTT,h.SOHOADON,
               (SELECT MAX(a.ID) FROM atino_audit.NHAT_KY_THAO_TAC a
                WHERE a.THAOTAC='exchange_correct'
                  AND a.THAMCHIEU=p.MAPDH) AS LANMOI
        FROM dbo.PHIEU_DOI_HANG p {hint} JOIN dbo.HOA_DON h ON h.MAHD=p.MAHD WHERE p.MAPDH=?
    """, key["mapdh"])[0]
    lines = rows(conn, EXCHANGE_LINES + " WHERE d.MAPDH=? ORDER BY d.MACTDH", key["mapdh"])
    closing = None
    if shift and shift["giochot"]:
        closing = {**reconciliation_totals(conn, shift["maca"]), "closedAt": timestamp(shift["giochot"]),
                   "cashActual": shift["tienmatthucte"], "bankActual": shift["tienckthucte"]}
    revision = sha256(json.dumps([head, lines, closing], sort_keys=True).encode()).hexdigest()
    returned = [item(row["cu_code"], row["cu_name"], row["cu_size"], row["sldoi"], row["cu_paid"]) for row in lines]
    given = [item(row["mactsp_moi"], row["moi_name"], row["moi_size"], row["sldoi"], row["moi_price"]) for row in lines]
    before = {"returned": returned, "items": given, "method": head["pttt"], "closing": closing,
              "total": sum(row["lineTotal"] for row in given) - sum(row["lineTotal"] for row in returned)}
    return {"head": head, "lines": lines, "before": before, "revision": revision,
            "id": head["mapdh"], "invoiceId": head["mahd"]}


def exchange_correction_quote(conn, data, previous):
    """Tính lại tiền bù và chuẩn bị đối soát nếu giao dịch thuộc ca đã chốt."""
    reason = core.string(data, "reason", maxlen=400)
    original_reason = previous["head"]["lydodoi"]
    result, document = exchanges_quote(conn, {
        **data, "invoiceId": previous["invoiceId"], "reason": original_reason, "otherReason": original_reason,
    }, exchange=previous)
    before = previous["before"]
    total = result["extraPaid"]
    method = METHODS.get(data.get("method")) if total else None
    if total and not method:
        raise ValueError("Chọn phương thức thu tiền bù.")

    old_pairs, new_pairs = defaultdict(int), defaultdict(int)
    for row in previous["lines"]:
        old_pairs[row["macthd_cu"], row["mactsp_moi"], row["moi_price"]] += row["sldoi"]
    for row in document:
        new_pairs[row["macthd_cu"], row["mactsp_moi"], row["unitPrice"]] += row["sldoi"]
    payment_changed = (total, method) != (before["total"], before["method"])
    if old_pairs == new_pairs and not payment_changed:
        raise ValueError("Phiếu chưa có thay đổi về hàng hóa hoặc tiền bù.")

    closing = None
    if payment_changed and before["closing"]:
        closing = dict(before["closing"])
        for key, payment in (("cash", "TIEN_MAT"), ("bank", "CHUYEN_KHOAN")):
            closing[key] += (total if method == payment else 0) - (before["total"] if before["method"] == payment else 0)
    after = {"returned": result["items"], "items": result["replacements"], "method": method,
             "total": total, "closing": closing or before["closing"]}
    ticket = sha256(json.dumps([previous["revision"], document, method, total, reason, closing],
                               sort_keys=True).encode()).hexdigest()
    return {"before": before, "after": after, "reason": reason, "closing": closing, "quoteId": ticket,
            "paymentChanged": payment_changed}, document


@app.get("/online-api/exchange/<code>/correction")
@core.manager_required
def get_exchange_correction(code):
    with closing(db.connect()) as conn:
        state = exchange_correction_state(conn, code.upper())
        _, sold = invoice_rows(conn, state["invoiceId"], exchange=state)
    return jsonify(id=state["id"], invoiceId=state["invoiceId"], revision=state["revision"],
                   before=state["before"], sold=[dict(sale_item(row), available=row["available"]) for row in sold])


@app.get("/online-api/exchange/<code>/history")
@core.manager_required
def get_exchange_history(code):
    page = request.args.get("page", "1")
    if not re.fullmatch(r"[1-9][0-9]{0,3}", page):
        return core.fail("Số trang không hợp lệ.", 400)
    with closing(db.connect()) as conn:
        check_database(conn)
        reference = CodePolicy.resolve(conn.cursor(), "PDH", code.upper())
        found = rows(conn, """
            SELECT MAPDH FROM dbo.PHIEU_DOI_HANG
            WHERE (MAPDH=? OR (LEN(?)<>6 AND SOPHIEUDOI=TRY_CONVERT(bigint,?))) AND TRANGTHAI=N'HOAN_TAT'
        """, reference, reference, reference.removeprefix("PDH"))
        if not found:
            return core.fail("Không tìm thấy phiếu đổi.", 404)
        public_code = found[0]["mapdh"]
        entries, has_next = ActivityLogDAO.exchange_history(conn, rows, public_code, int(page))
    return jsonify(records=[
        {"id": row["ma_dong"], "when": timestamp(row["thoidiem"]), "employeeCode": row["manv"],
         "employeeName": row["tennguoithuchien"], "label": ActivityLogDAO.ACTIONS[row["thaotac"]],
         "reason": row["lydo"], "hasComparison": True} for row in entries
    ], hasNext=has_next)


@app.post("/online-api/exchange/<code>/correction/<action>")
@core.manager_required
def change_exchange_correction(code, action):
    if action not in {"quote", "save"}:
        return core.fail("Thao tác không hỗ trợ.", 404)
    data = core.payload()
    reference = code.upper()
    if action == "quote":
        with closing(db.connect()) as conn:
            state = exchange_correction_state(conn, reference)
            if state["revision"] != data.get("revision"):
                return core.fail("Phiếu đã thay đổi. Hãy mở lại.", 409)
            review, _ = exchange_correction_quote(conn, data, state)
        return jsonify(review)
    with write_connection() as (conn, _):
        state = exchange_correction_state(conn, reference, lock=True)
        if state["revision"] != data.get("revision"):
            return core.fail("Phiếu đã thay đổi. Hãy mở lại.", 409)
        review, document = exchange_correction_quote(conn, data, state)
        if review["quoteId"] != data.get("quoteId"):
            return core.fail("Kết quả đối chiếu đã thay đổi. Hãy tính lại trước khi lưu.", 409)
        if review["paymentChanged"] and data.get("paymentConfirmed") is not True:
            return core.fail("Xác nhận đã đối soát số tiền bù trước khi lưu.", 400)
        actual_cash, actual_bank = None, None
        if review["closing"]:
            actual_cash = core.amount(data, "shiftCashActual")
            actual_bank = core.amount(data, "shiftBankActual")
            review["after"]["closing"] = {**review["closing"], "cashActual": actual_cash, "bankActual": actual_bank}
        result = rows(conn, """
            EXEC dbo.SP_DIEU_CHINH_PHIEU_DOI @Mapdh=?,@Actor=?,@Reason=?,@Method=?,@Lines=?,@Expected=?,
                @Before=?,@After=?,@ActualCash=?,@ActualBank=?
        """, state["head"]["mapdh"], session["user"]["manv"], review["reason"], review["after"]["method"],
            json.dumps(document, ensure_ascii=False), review["after"]["total"],
            json.dumps(review["before"], ensure_ascii=False), json.dumps(review["after"], ensure_ascii=False),
            actual_cash, actual_bank)[0]
        if review["closing"] and reconciliation_totals(conn, state["head"]["maca"]) != {
                key: review["closing"][key] for key in ("cash", "bank")}:
            raise ValueError("Số liệu chốt ca không khớp. Hãy đối chiếu lại.")
    return jsonify(id=result["code"], total=result["total"])


def shift_id(conn, data):
    current = session["user"]["manv"]
    selected = core.string(data, "shiftSlot", required=False, maxlen=10)
    # Quản lý được phép bán/đổi hàng trực tiếp, không cần được phân ca.
    # Nếu giao diện cũ còn gửi một ca, vẫn kiểm tra ca đó như bình thường.
    if session["user"]["vaitro"] == "QUAN_LY" and not selected:
        return None
    found = rows(conn, """
        SELECT c.MACA FROM dbo.CA_LAM_VIEC c JOIN dbo.NHAN_VIEN n ON n.MANV=?
        WHERE c.NGAYLAM=CONVERT(date,SYSDATETIME()) AND c.GIOCHOT IS NULL
        AND (n.VAITRO=N'QUAN_LY' OR EXISTS(SELECT 1 FROM dbo.LAM_CA l WHERE l.MANV=n.MANV AND l.MACA=c.MACA))
        ORDER BY c.LOAICA,c.MACA""", current)
    if selected:
        found = [s for s in found if s["maca"] == selected]
    if len(found) != 1:
        raise ValueError("Chọn ca hôm nay đang mở và phù hợp với quyền giao dịch của bạn.")
    return found[0]["maca"]


def lock_request(conn, handle):
    result = rows(conn, """
        SET NOCOUNT ON;
        DECLARE @LockResult int;
        EXEC @LockResult=sys.sp_getapplock @Resource=?,@LockMode='Exclusive',
             @LockOwner='Transaction',@LockTimeout=5000;
        SELECT @LockResult AS Code;""", f"ATINO_ONLINE:{handle}")[0]["code"]
    if result < 0:
        raise ValueError("Giao dịch này đang được xử lý. Hãy thử lại.")


DOCUMENT_KEYS = {
    "sale": ("HOA_DON", "MAHD", "HD"), "exchange": ("PHIEU_DOI_HANG", "MAPDH", "PDH"),
    "receipt": ("PHIEU_NHAP", "MAPN", "PN"), "dispatch": ("PHIEU_XUAT", "MAPX", "PX"),
}


def next_code(cursor, prefix):
    """Cấp mã của đúng nhóm trong giao dịch đang lưu dữ liệu."""
    return CodePolicy.allocate(cursor, prefix)


def document_request(conn, data, kind):
    key = core.string(data, "requestId", maxlen=60)
    try:
        handle = UUID(key.removeprefix(kind + "-")).hex.upper()
    except ValueError as error:
        raise ValueError("Mã yêu cầu lưu không hợp lệ.") from error
    table, column, prefix = DOCUMENT_KEYS[kind]
    payload = {k: v for k, v in data.items() if k != "requestId"}
    payload["staff"] = session["user"]["manv"]
    content = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    digest = sha256(content.encode()).hexdigest().upper()
    lock_request(conn, kind + ":" + handle)
    # Legacy receipts encoded the first 24 request digits and 13 digest digits in their old key.
    found = rows(conn, f"SELECT {column} AS id,BAMYEUCAU FROM dbo.{table} WHERE KHOAYEUCAU IN (?,?)",
                 handle, handle[:24])
    if found:
        existing = found[0]
        if not existing["bamyeucau"] or not digest.startswith(existing["bamyeucau"]):
            raise ValueError("Mã yêu cầu đã dùng với nội dung khác. Hãy mở giao dịch mới.")
        if kind in ("sale","exchange"):
            existing["tongtien"] = rows(conn, """SELECT TONGTIEN FROM dbo.VW_QUAN_LY
                WHERE LOAIGIAODICH=? AND COALESCE(MAPDH,MAHD)=?""",
                "BAN" if kind=="sale" else "DOI", existing["id"])[0]["tongtien"]
        return existing["id"], existing
    cursor = conn.cursor()
    cursor.execute("EXEC sys.sp_set_session_context @key=N'ATINO_REQUEST', @value=?", handle)
    cursor.execute("EXEC sys.sp_set_session_context @key=N'ATINO_DIGEST', @value=?", digest)
    return next_code(cursor, prefix), None


def trade(data, kind, *, counter_no=None):
    sale = kind == "sale"
    total_key = "total" if sale else "extraPaid"
    expected_field = "expectedTotal" if sale else "expectedExtraPaid"
    with closing(db.connect()) as conn:
        ctl = conn.cursor()
        ctl.execute("BEGIN TRANSACTION")
        try:
            check_database(conn)
            document_id, existing = document_request(conn, data, kind)
            if existing:
                public_id = sale_number(conn, existing["id"]) if sale else exchange_number(conn, existing["id"])
                ctl.execute("COMMIT TRANSACTION")
                return {"id": public_id, total_key: existing["tongtien"], "replayed": True}
            quote, lines = (sales_quote if sale else exchanges_quote)(conn, data)
            total = quote[total_key]
            if core.amount(data, expected_field) != total:
                raise ValueError("Số tiền đã thay đổi. Vui lòng kiểm tra lại.")
            who = session["user"]["manv"]
            shift = shift_id(conn, data)
            method = METHODS.get(data.get("method"))
            cash = None
            if sale or total:
                if method == "TIEN_MAT":
                    cash = core.amount(data, "cashReceived")
                    if cash < total:
                        raise ValueError("Tiền khách đưa chưa đủ.")
                elif sale and method == "CHUYEN_KHOAN" and total:
                    counter_payos.guard(ctl,data,who,total,counter_no)
                elif method != "CHUYEN_KHOAN" or (total and data.get("transferConfirmed") is not True):
                    raise ValueError("Hãy chọn và xác nhận phương thức thanh toán.")
            if sale:
                customer = save_customer(conn, quote)
                result = rows(conn, """
                    EXEC dbo.SP_BAN_HANG @MANV=?,@MACA=?,@PTTT=?,@ChiTietJson=?,
                         @TIENKHACHDUA=?,@MaChungTuOnline=?,@LamTronCuoiHoaDon=1,@MAKH=?""",
                    who, shift, method, json.dumps(lines, ensure_ascii=False), cash, document_id,
                    int(customer["customerId"]) if customer["customerId"] else None)[0]
                actual = result["tongtien"]
            else:
                result = rows(conn, """
                    EXEC dbo.SP_DOI_HANG @MANV=?,@MACA=?,@MAHD=?,@LYDODOI=?,@ChiTietJson=?,
                         @PTTT=?,@DaKiemTra=1,@MaChungTuOnline=?""",
                    who, shift, sale_key(conn, quote["invoiceId"]), quote["reason"],
                    json.dumps(lines, ensure_ascii=False), method if total else None, document_id)[0]
                actual = result["tongtienbu"]
            if actual != total or result["machungtu"] != document_id:
                raise ValueError("SQL Server trả kết quả khác phiếu dự tính. Vui lòng kiểm tra lại.")
            if not PrintQueueDAO.enqueue(conn, document_id, who, kind):
                raise ValueError("Không thể đưa chứng từ đã hoàn tất vào hàng chờ in.")
            public_id = sale_number(conn, document_id) if sale else exchange_number(conn, document_id)
            if counter_no:
                ctl.execute("UPDATE dbo.CounterPayOS SET state='done',invoice=? WHERE order_no=? AND state='paid'",str(public_id),counter_no)
            ctl.execute("COMMIT TRANSACTION")
            return {"id": public_id, total_key: total, "replayed": False}
        except Exception:
            ctl.execute("IF XACT_STATE()<>0 ROLLBACK TRANSACTION")
            raise


@contextmanager
def write_connection():
    with closing(db.connect()) as conn:
        ctl = conn.cursor()
        ctl.execute("BEGIN TRANSACTION")
        try:
            check_database(conn)
            yield conn, ctl
            ctl.execute("COMMIT TRANSACTION")
        except Exception:
            ctl.execute("IF XACT_STATE()<>0 ROLLBACK TRANSACTION")
            raise


def record_activity(cursor, action, reference, detail=None):
    """Ghi nhật kí theo danh tính đã xác thực trong giao dịch đang xử lý."""
    ActivityLogDAO.record(cursor, session["user"], action, reference, detail)


def stock_quote(conn, data, kind, require_reason=False):
    receipt = kind == "receipt"
    if data.get("type") != kind:
        raise ValueError("Loại chứng từ không hợp lệ.")
    reason = (core.string(data, "reason", required=False, maxlen=300) or
              core.string(data, "note", required=False, maxlen=300) or "") if not receipt else ""
    if not receipt and ((require_reason and not reason) or len(reason) > 300):
        raise ValueError("Nhập lý do xuất kho, tối đa 300 ký tự.")
    variants = {row["mactsp"]: row for row in rows(conn, VARIANTS)}
    requested = request_lines(data, "lines", minimum=0 if receipt else 1)
    items, document = [], []
    for entry in data["lines"]:
        code = entry["code"].strip().upper()
        size, qty = requested[code]
        row = select_variant(variants, code, size)
        line_note = core.string(entry, "note", required=False, maxlen=350) or ""
        line = {"mactsp": code, "ghichu": line_note or None}
        view = {"code": code, "name": row["tensp"], "size": size, "qty": qty, "note": line_note}
        if receipt:
            if "unitPrice" in entry and "sellingPrice" not in entry:
                raise ValueError("Tải lại phiếu nhập để dùng giá bán niêm yết.")
            price = core.amount(entry, "sellingPrice") if "sellingPrice" in entry else row["giaban"]
            if price is None or not 1 <= price <= 1_000_000_000:
                raise ValueError("Giá bán niêm yết phải từ 1 đến 1.000.000.000 đồng.")
            planned = core.amount(entry, "plannedQty", nullable=True)
            if planned is None:
                planned = qty
            if not 1 <= planned <= 100000:
                raise ValueError("Số theo chứng từ phải lớn hơn 0.")
            line.update(sltheophieu=planned, slthucnhap=qty)
            view["plannedQty"] = planned
        else:
            price = row["giaban"]
            expected = core.amount(entry, "unitPrice", nullable=True)
            if expected is not None and expected != price:
                raise ValueError(f"Giá niêm yết của {code} đã thay đổi. Tải lại sản phẩm trước khi xuất kho.")
            if qty > row["slton"]:
                raise ValueError(f"{code} chỉ còn {row['slton']} chiếc, không đủ để xuất.")
            line["slxuat"] = qty
        line["dongia"] = view["sellingPrice" if receipt else "unitPrice"] = price
        items.append(view)
        document.append(line)
    return {"items": items, "reason": reason, "source": "Kho tổng", "destination": "Kho tổng"}, document


def stock_trade(data, kind):
    receipt = kind == "receipt"
    with write_connection() as (conn, _):
        document_id, existing = document_request(conn, data, kind)
        if existing:
            return {"id": existing["id"], "replayed": True}
        quote, document = stock_quote(conn, data, kind, require_reason=True)
        who = session["user"]["manv"]
        if receipt:
            supplier_code = core.string(data, "supplierCode", required=False, maxlen=10)
            if supplier_code:
                supplier_code = supplier_code.upper()
                reserved = ("OWB", "OWD", "OWN", "OWX")
                if supplier_code.startswith(reserved):
                    raise ValueError("Mã phiếu trùng đầu mã hệ thống dành riêng.")
                lock_request(conn, "supplier:" + supplier_code)
                found = rows(conn, """
                    SELECT TOP (1) MAPN,MANV,TRANGTHAI FROM dbo.PHIEU_NHAP WITH (UPDLOCK,HOLDLOCK)
                    WHERE SO_PHIEU_KHO_TONG=? OR (SO_PHIEU_KHO_TONG IS NULL AND MAPN=?
                      AND MAPN NOT LIKE N'PN[0-9][0-9][0-9][0-9][0-9]'
                      AND MAPN NOT LIKE N'PN[0-9][0-9][0-9][0-9][0-9][0-9][0-9]')
                       OR (SO_PHIEU_KHO_TONG IS NULL AND MAPN IN (
                         SELECT MA_MOI FROM dbo.ATINO_MA_CU WHERE NHOM='PN' AND MA_CU=?
                           AND MA_CU NOT LIKE N'PN[0-9][0-9][0-9][0-9][0-9][0-9][0-9]'))
                    ORDER BY CASE WHEN SO_PHIEU_KHO_TONG=? THEN 0 ELSE 1 END
                """, supplier_code, supplier_code, supplier_code, supplier_code)
                if found:
                    fields = "SELECT MACTSP,SLTHEOPHIEU,SLTHUCNHAP,GHICHU,GIANIEMYET AS DonGia FROM dbo.CHI_TIET_PHIEU_NHAP WHERE MAPN=?"
                    recorded = rows(conn, fields, found[0]["mapn"])
                    sort_by_code = lambda parts: sorted(parts, key=lambda item: item["mactsp"])
                    if (found[0]["trangthai"] == "HOAN_TAT" and found[0]["manv"] == who
                            and sort_by_code(document) == sort_by_code(recorded)):
                        return {"id": found[0]["mapn"], "replayed": True}
                    raise ValueError("Mã phiếu kho tổng đã tồn tại với thông tin khác.")
            result = rows(conn, "EXEC dbo.SP_NHAP_HANG @MANV=?,@ChiTietJson=?,@MAPN=?",
                          who, json.dumps(document, ensure_ascii=False), document_id)
            if supplier_code:
                conn.cursor().execute("UPDATE dbo.PHIEU_NHAP SET SO_PHIEU_KHO_TONG=? WHERE MAPN=?", supplier_code, document_id)
        else:
            result = rows(conn, """EXEC dbo.SP_XUAT_HANG @MANV=?,@LYDOXUAT=?,@ChiTietJson=?,
                                      @MaChungTuOnline=?""",
                          who, quote["reason"], json.dumps(document, ensure_ascii=False), document_id)
        if not result or result[0]["machungtu"] != document_id:
            raise ValueError("SQL Server không xác nhận được mã phiếu.")
        table, key = ("CHI_TIET_PHIEU_NHAP", "MAPN") if receipt else ("CHI_TIET_PHIEU_XUAT", "MAPX")
        priced = rows(conn, f"""
            UPDATE d SET GIANIEMYET=p.dongia OUTPUT inserted.MACTSP
            FROM dbo.{table} d JOIN OPENJSON(?)
            WITH (mactsp nvarchar(10), dongia bigint) p ON p.mactsp=d.MACTSP
            WHERE d.{key}=?""", json.dumps(document,ensure_ascii=False),document_id)
        if len(priced) != len(document):
            raise ValueError("Chưa ghi nhận đủ đơn giá cho các dòng phiếu kho.")
        return {"id": document_id, "replayed": False}


def lookup_code(conn, cursor, table, key, name_field, label, prefix):
    query = f"SELECT {key} AS Code FROM dbo.{table} WITH (UPDLOCK,HOLDLOCK) WHERE {name_field}=?"
    found = rows(conn, query, label)
    if found:
        return found[0]["code"]
    code = next_code(cursor, prefix)
    cursor.execute(f"INSERT dbo.{table}({key},{name_field}) VALUES(?,?)", code, label)
    return code


def safe_image(raw):
    if raw:
        url = urlsplit(raw)
        if url.scheme not in {"http", "https"} or not url.hostname or url.username or url.password:
            raise ValueError("Ảnh mới cần đường dẫn HTTPS hoặc HTTP hợp lệ.")
    return raw


def uploaded_photo(data):
    value = core.string(data, "uploadedPhoto", maxlen=360000)
    header, _, encoded = value.partition(",")
    if header != "data:image/webp;base64":
        raise ValueError("Định dạng ảnh sản phẩm không hợp lệ.")
    photo = base64.b64decode(encoded, validate=True)
    if (len(photo) < 20 or photo[:4] != b"RIFF" or photo[8:12] != b"WEBP"
            or photo[12:16] not in (b"VP8 ", b"VP8L", b"VP8X")
            or int.from_bytes(photo[4:8], "little") + 8 != len(photo)):
        raise ValueError("Ảnh sản phẩm bị lỗi.")
    return photo


@app.get("/online-api/product-photo/<code>")
@core.login_required
def online_product_photo(code):
    with closing(db.connect()) as conn:
        cursor = conn.cursor()
        code = CodePolicy.resolve(cursor, "SP", code)
        found = cursor.execute("SELECT ANHTAI FROM dbo.SAN_PHAM WHERE MASP=?", code).fetchone()
    if not found or not found[0]:
        return "", 404
    return Response(bytes(found[0]), mimetype="image/webp",
                    headers={"Cache-Control":"private, no-cache","X-Content-Type-Options":"nosniff"})


@app.post("/online-api/product")
@core.manager_required
def online_product():
    data = core.payload()
    code = core.string(data, "code", required=False, maxlen=10)
    model = core.string(data, "modelCode", required=False, maxlen=10)
    action = "product_update" if code or model else "product_create"
    raw_colors = data.get("colors", [data.get("color")])
    if not isinstance(raw_colors, list) or not 1 <= len(raw_colors) <= 30 or (code and len(raw_colors) != 1):
        raise ValueError("Chọn từ 1 đến 30 màu cho mẫu sản phẩm.")
    colors = [core.string({"color": value}, "color", maxlen=80) for value in raw_colors]
    if len({color.casefold() for color in colors}) != len(colors):
        raise ValueError("Màu bị trùng.")
    color = colors[0]
    raw_sizes = data.get("sizes")
    if raw_sizes is None:
        raw_sizes = [data.get("size")]
    if not isinstance(raw_sizes, list) or not 1 <= len(raw_sizes) <= 30 or (code and len(raw_sizes) != 1):
        raise ValueError("Chọn từ 1 đến 30 kích cỡ khi tạo sản phẩm.")
    sizes = [core.string({"size": raw}, "size", maxlen=40) for raw in raw_sizes]
    if len({size.casefold() for size in sizes}) != len(sizes):
        raise ValueError("Kích cỡ bị trùng.")
    with write_connection() as (conn, cursor):
        lock_request(conn, "catalog")
        if model:
            model = CodePolicy.resolve(cursor, "SP", model)
        current = []
        if code:
            current = rows(conn, """
                SELECT v.MASP,v.MAMS,v.MAKC,m.TENMS,k.TENKC
                FROM dbo.CHI_TIET_SAN_PHAM v WITH (UPDLOCK,HOLDLOCK)
                JOIN dbo.MAU_SAC m ON m.MAMS=v.MAMS JOIN dbo.KICH_CO k ON k.MAKC=v.MAKC
                WHERE v.MACTSP=?""", code)
            if not current:
                raise ValueError("Không tìm thấy biến thể cần sửa.")
            current = current[0]
            model = current["masp"]
        previous = rows(conn, """SELECT MASP,GIABAN,ANHSP,LOAISP,DVT FROM dbo.SAN_PHAM WITH (UPDLOCK,HOLDLOCK)
                                  WHERE MASP=?""", model) if model else []
        if model and not previous:
            raise ValueError("Mẫu gốc không tồn tại.")

        if not model or code or data.get("updateModelDetails") is True:
            category = core.string(data, "category", maxlen=80)
            name = core.string(data, "name", maxlen=160)
            unit = core.string(data, "unit", required=False, maxlen=30) or (previous[0]["dvt"] if previous else "Chiếc")
            price = core.amount(data, "price")
            if price % 1000 and (not previous or price != previous[0]["giaban"]):
                raise ValueError("Nhập giá bán theo nghìn đồng, ví dụ 191.000 đ.")
            image = (core.string(data, "image", required=False, maxlen=500) if "image" in data
                     else previous[0]["anhsp"] if previous else None)
            if not previous or image != previous[0]["anhsp"]:
                safe_image(image)
            if previous:
                if price != previous[0]["giaban"] and rows(conn, """
                    SELECT TOP (1) 1 AS HopLe FROM dbo.CHI_TIET_SAN_PHAM v
                    WHERE v.MASP=? AND (
                      EXISTS(SELECT 1 FROM dbo.CHI_TIET_HOA_DON d WHERE d.MACTSP=v.MACTSP)
                      OR EXISTS(SELECT 1 FROM dbo.CHI_TIET_DOI_HANG d WHERE d.MACTSP_MOI=v.MACTSP)
                    )""", model):
                    raise ValueError("Giữ giá niêm yết của mẫu đã dùng trên chứng từ để bảo toàn số tiền lịch sử.")
                cursor.execute("UPDATE dbo.SAN_PHAM SET TENSP=?,LOAISP=?,GIABAN=?,DVT=?,ANHSP=? WHERE MASP=?",
                               name, category, price, unit, image, model)
            else:
                model = next_code(cursor, "SP")
                cursor.execute("INSERT dbo.SAN_PHAM(MASP,TENSP,LOAISP,GIABAN,DVT,ANHSP) VALUES(?,?,?,?,?,?)",
                               model, name, category, price, unit, image)

        if "uploadedPhoto" in data:
            cursor.execute("UPDATE dbo.SAN_PHAM SET ANHTAI=? WHERE MASP=?", uploaded_photo(data), model)
        if current and (current["tenms"], current["tenkc"]) != (color, sizes[0]):
            if rows(conn, """
                SELECT SLTON FROM dbo.CHI_TIET_SAN_PHAM v WHERE v.MACTSP=? AND (
                  v.SLTON<>0
                  OR EXISTS(SELECT 1 FROM dbo.CHI_TIET_HOA_DON d WHERE d.MACTSP=v.MACTSP)
                  OR EXISTS(SELECT 1 FROM dbo.CHI_TIET_DOI_HANG d WHERE d.MACTSP_MOI=v.MACTSP)
                  OR EXISTS(SELECT 1 FROM dbo.CHI_TIET_PHIEU_NHAP d WHERE d.MACTSP=v.MACTSP)
                  OR EXISTS(SELECT 1 FROM dbo.CHI_TIET_PHIEU_XUAT d WHERE d.MACTSP=v.MACTSP)
                )""", code):
                raise ValueError("Biến thể đã có tồn hoặc chứng từ. Hãy tạo biến thể mới cho màu hoặc kích cỡ khác.")
        codes = []
        for color in colors:
            for size in sizes:
                if current and (current["tenms"], current["tenkc"]) == (color, size):
                    codes.append(code)
                    continue
                color_code = lookup_code(conn, cursor, "MAU_SAC", "MAMS", "TENMS", color, "MS")
                size_code = lookup_code(conn, cursor, "KICH_CO", "MAKC", "TENKC", size, "KC")
                if rows(conn, """
                    SELECT MACTSP FROM dbo.CHI_TIET_SAN_PHAM
                    WHERE MASP=? AND MAMS=? AND MAKC=? AND MACTSP<>?""",
                        model, color_code, size_code, code or ""):
                    raise ValueError("Mẫu đã có biến thể màu và kích cỡ này.")
                if code:
                    cursor.execute("UPDATE dbo.CHI_TIET_SAN_PHAM SET MAMS=?,MAKC=? WHERE MACTSP=?", color_code, size_code, code)
                    codes.append(code)
                else:
                    variant_code = next_code(cursor, "BT")
                    cursor.execute("INSERT dbo.CHI_TIET_SAN_PHAM(MACTSP,MASP,MAMS,MAKC) VALUES(?,?,?,?)",
                                   variant_code, model, color_code, size_code)
                    codes.append(variant_code)
        record_activity(cursor, action, code or model)
    return jsonify(id=codes[0], ids=codes)


def promotion_details(data):
    items = data.get("details")
    if not isinstance(items, list) or not 1 <= len(items) <= 200:
        raise ValueError("Chọn ít nhất một mẫu sản phẩm.")
    details = {}
    for row in items:
        if not isinstance(row, dict):
            raise ValueError("Dòng khuyến mãi không hợp lệ.")
        product_code = core.string(row, "productCode", maxlen=10).upper()
        raw_percent = str(row.get("percent", "")).strip()
        if not re.fullmatch(r"[0-9]{1,3}(?:\.[0-9]{1,2})?", raw_percent):
            raise ValueError("Tỷ lệ giảm cần từ 0 đến 100 với tối đa hai chữ số thập phân.")
        percent = Decimal(raw_percent)
        if not 0 <= percent <= 100 or product_code in details:
            raise ValueError("Tỷ lệ giảm ngoài khoảng 0–100 hoặc mẫu bị trùng.")
        details[product_code] = percent
    return details


@app.post("/online-api/promotion")
@core.manager_required
def online_promotion():
    data = core.payload()
    code = core.string(data, "id", required=False, maxlen=10)
    action = "promotion_update" if code else "promotion_create"
    name = core.string(data, "name", maxlen=160)
    start = str(core.date_ymd(core.string(data, "startDate", maxlen=10)))
    end = str(core.date_ymd(core.string(data, "endDate", maxlen=10)))
    if start > end:
        raise ValueError("Ngày kết thúc phải từ ngày bắt đầu trở đi.")
    details = promotion_details(data)
    with write_connection() as (conn, cursor):
        lock_request(conn, "promotion")
        if code:
            existing = rows(conn, """SELECT NGAYBD,NGAYKT FROM dbo.KHUYEN_MAI WITH (UPDLOCK,HOLDLOCK)
                                      WHERE MAKM=?""", code)
            if not existing:
                raise ValueError("Không tìm thấy chương trình khuyến mãi.")
            used = rows(conn, "SELECT TOP (1) MACTHD FROM dbo.CHI_TIET_HOA_DON WITH (UPDLOCK,HOLDLOCK) WHERE MAKM=?", code)
            if used:
                original = {row["masp"]: Decimal(str(row["tylegiam"])) for row in rows(conn, """
                    SELECT MASP,TYLEGIAM FROM dbo.CHI_TIET_KHUYEN_MAI WHERE MAKM=?""", code)}
                if original != details or (existing[0]["ngaybd"], existing[0]["ngaykt"]) != (start, end):
                    raise ValueError("Chương trình đã dùng trên hóa đơn. Hãy tạo mức giảm mới để giữ đúng số tiền cũ.")
                cursor.execute("UPDATE dbo.KHUYEN_MAI SET TENKM=? WHERE MAKM=?", name, code)
                record_activity(cursor, action, code)
                return jsonify(id=code)
            cursor.execute("UPDATE dbo.KHUYEN_MAI SET TENKM=?,NGAYBD=?,NGAYKT=? WHERE MAKM=?", name, start, end, code)
            cursor.execute("DELETE dbo.CHI_TIET_KHUYEN_MAI WHERE MAKM=?", code)
        else:
            code = next_code(cursor, "KM")
            cursor.execute("INSERT dbo.KHUYEN_MAI(MAKM,TENKM,NGAYBD,NGAYKT) VALUES(?,?,?,?)", code, name, start, end)
        for product_code, percent in details.items():
            if not rows(conn, "SELECT MASP FROM dbo.SAN_PHAM WHERE MASP=?", product_code):
                raise ValueError(f"Mẫu sản phẩm {product_code} không tồn tại.")
            cursor.execute("INSERT dbo.CHI_TIET_KHUYEN_MAI(MAKM,MASP,TYLEGIAM) VALUES(?,?,?)", code, product_code, percent)
        record_activity(cursor, action, code)
    return jsonify(id=code)


@app.delete("/online-api/promotion/<code>")
@core.manager_required
def delete_promotion(code):
    if not code.strip() or len(code) > 40:
        return core.fail("Mã chương trình không hợp lệ.", 400)
    with write_connection() as (conn, cursor):
        lock_request(conn, "promotion")
        if not rows(conn, "SELECT MAKM FROM dbo.KHUYEN_MAI WITH (XLOCK,HOLDLOCK) WHERE MAKM=?", code):
            return core.fail("Không tìm thấy chương trình khuyến mãi.", 404)
        if rows(conn, "SELECT TOP (1) MACTHD FROM dbo.CHI_TIET_HOA_DON WHERE MAKM=?", code):
            return core.fail("Khuyến mãi đã dùng trên hóa đơn và cần giữ để đối chiếu.", 409)
        cursor.execute("DELETE dbo.CHI_TIET_KHUYEN_MAI WHERE MAKM=?", code)
        cursor.execute("DELETE dbo.KHUYEN_MAI WHERE MAKM=?", code)
        record_activity(cursor, "promotion_delete", code)
    return jsonify(id=code)


def sale_key(conn, number):
    number = CodePolicy.resolve(conn.cursor(), "HD", number)
    found = rows(conn, """
        SELECT MAHD FROM dbo.HOA_DON WHERE SOHOADON=TRY_CONVERT(bigint,?) OR MAHD=?
    """, number, number)
    if not found:
        raise ValueError("Không tìm thấy hóa đơn.")
    return found[0]["mahd"]


def exchange_number(conn, code):
    return CodePolicy.resolve(conn.cursor(), "PDH", code)


def sale_number(conn, code):
    return CodePolicy.resolve(conn.cursor(), "HD", code)


def invoice_edit_reason(data):
    """Yêu cầu và chuẩn hóa lý do trước khi lưu thay đổi hóa đơn."""
    reason = core.string(data, "reason", required=False, maxlen=400)
    if not reason:
        raise ValueError("Nhập lý do sửa hóa đơn.")
    return reason


@app.post("/online-api/invoice/customer")
@core.manager_required
def invoice_customer():
    data = core.payload()
    code = core.string(data, "id", maxlen=10)
    reason = invoice_edit_reason(data)
    with write_connection() as (conn, cursor):
        key = sale_key(conn, code)
        head, original, _, access = correction_document(conn, key, lock=True)
        before = invoice_audit_state(head, original, access["closedShift"])
        customer = save_customer(conn, customer_input(conn, data))
        cursor.execute("UPDATE dbo.HOA_DON SET MAKH=TRY_CONVERT(bigint,?) WHERE MAHD=? AND TRANGTHAI=N'HOAN_TAT'",
                       customer["customerId"] or None, key)
        if cursor.rowcount != 1:
            raise ValueError("Không tìm thấy hóa đơn đã hoàn tất.")
        after = {**before, "buyer": customer["customerName"], "customerId": customer["customerId"],
                 "customerPhone": customer["customerPhone"]}
        record_invoice_change_without_trigger(conn, cursor, key, reason, before, after)
    return jsonify(id=code)


def correction_document(conn, code, *, lock=False):
    found = rows(conn, "SELECT MACA FROM dbo.HOA_DON WHERE MAHD=? AND TRANGTHAI=N'HOAN_TAT'", code)
    if not found:
        raise ValueError("Không tìm thấy hóa đơn bán đã thanh toán.")
    hint = "WITH (UPDLOCK,HOLDLOCK)" if lock else ""
    shift_code = found[0]["maca"]
    shift = None
    if shift_code is not None:
        matching_shifts = rows(conn, f"""
            SELECT MACA,GIOCHOT,TIENMATTHUCTE,TIENCKTHUCTE FROM dbo.CA_LAM_VIEC {hint} WHERE MACA=?
        """, shift_code)
        if not matching_shifts:
            raise ValueError("Không tìm thấy ca làm của hóa đơn.")
        shift = matching_shifts[0]
    heads = rows(conn, f"""
        SELECT h.THOIGIANLAP,k.TENKH,h.PTTT,h.TIENKHACHDUA,h.DIEUCHINHTIENMAT,h.MAKH,k.SDT AS SDTKH,
               (SELECT MAX(n.MANHATKY) FROM dbo.NHAT_KY_HOA_DON n WHERE n.MAHD=h.MAHD AND n.DAAPDUNG=1) AS NHATKYMOINHAT
        FROM dbo.HOA_DON h {hint} LEFT JOIN dbo.KHACH_HANG k ON k.MAKH=h.MAKH
        WHERE h.MAHD=? AND h.TRANGTHAI=N'HOAN_TAT'
          AND (h.MACA=? OR (h.MACA IS NULL AND ? IS NULL))
    """, code, shift_code, shift_code)
    if not heads:
        raise ValueError("Hóa đơn vừa thay đổi. Hãy mở lại để chỉnh sửa.")
    head = heads[0]
    lines = rows(conn, SALE_LINES + " WHERE MAHD=? ORDER BY MACTHD", code)
    linked = bool(rows(conn, "SELECT TOP (1) MAPDH FROM dbo.PHIEU_DOI_HANG WHERE MAHD=?", code))
    distinct = len({line["mactsp"] for line in lines}) == len(lines)
    note = ("Hóa đơn đã có phiếu đổi trả. Các mặt hàng được giữ theo hóa đơn gốc." if linked else
            "Các dòng trùng mã được giữ theo hóa đơn gốc." if not distinct else "")
    closed_shift = None
    if shift and shift["giochot"]:
        closed_shift = {**reconciliation_totals(conn, shift["maca"]), "closedAt": timestamp(shift["giochot"]),
                        "cashActual": shift["tienmatthucte"], "bankActual": shift["tienckthucte"]}
    revision = sha256(json.dumps([head, lines, linked, shift_code, closed_shift], sort_keys=True).encode()).hexdigest()
    return head, lines, shift, {"revision": revision, "canChangeItems": not linked and distinct,
                                "closedShift": closed_shift, "note": note}


def correction_quote(conn, data, head, original, access):
    method = METHODS.get(data.get("method"))
    if method is None:
        raise ValueError("Chọn phương thức thanh toán.")
    customer = customer_input(conn, data)
    legacy = head["dieuchinhtienmat"] is None
    detail = {}
    if data.get("lines") is None:
        items = [item(r["mactsp"], r["tensp"], r["tenkc"], r["soluong"], r["dongiathuctra"]) for r in original]
    else:
        if not access["canChangeItems"]:
            raise ValueError(access["note"])
        previous = {line["mactsp"]: line for line in original}
        variants = {row["mactsp"]: row for row in rows(conn, VARIANTS)}
        promos = sale_promotions(conn, head["thoigianlap"][:10])
        items = []
        for code, (size, qty) in request_lines(data, "lines").items():
            variant = select_variant(variants, code, size)
            old = previous.get(code)
            available = variant["slton"] + (old["soluong"] if old else 0)
            if qty > available:
                raise ValueError(f"{code} chỉ có thể ghi tối đa {available} chiếc trên hóa đơn này.")
            promo = promos.get(variant["masp"]) or {}
            price = old["dongiathuctra"] if old else sale_price(variant, promo, legacy=legacy)
            detail[code] = (qty, old["makm"] if old else promo.get("makm"), price)
            items.append(item(code, variant["tensp"], size, qty, price))
    result = {"items": items, **sale_totals(items, method, legacy=legacy),
              **customer}
    if closed := access["closedShift"]:
        old_total = sum(r["thanhtien"] for r in original) + (head["dieuchinhtienmat"] or 0)
        closing = dict(closed)
        for key, payment in (("cash", "TIEN_MAT"), ("bank", "CHUYEN_KHOAN")):
            closing[key] += (result["total"] if method == payment else 0) - (old_total if head["pttt"] == payment else 0)
        result["closing"] = closing
    return result, detail, method


def apply_line_correction(cursor, code, previous, detail):
    old = {row["mactsp"]: row for row in previous}
    deltas = []
    for product_code in sorted(old.keys() | detail.keys()):
        row = old.get(product_code)
        qty, promo, price = detail.get(product_code, (0, None, None))
        delta = (row["soluong"] if row else 0) - qty
        if delta:
            deltas.append({"code": product_code, "qty": delta})
        if row and not qty:
            cursor.execute("DELETE dbo.CHI_TIET_HOA_DON WHERE MACTHD=?", row["macthd"])
        elif row and delta:
            cursor.execute("UPDATE dbo.CHI_TIET_HOA_DON SET SOLUONG=? WHERE MACTHD=?", qty, row["macthd"])
        elif row is None:
            cursor.execute("""
                INSERT dbo.CHI_TIET_HOA_DON(MACTHD,MAHD,MACTSP,MAKM,SOLUONG,DONGIABANTHUCTE) VALUES(?,?,?,?,?,?)
            """, next_code(cursor, "CTH"), code, product_code, promo, qty, price)
    if not deltas:
        return
    cursor.execute("""
        UPDATE b SET SLTON=b.SLTON+d.qty
        FROM dbo.CHI_TIET_SAN_PHAM b JOIN OPENJSON(?)
        WITH (code nvarchar(10) '$.code',qty int '$.qty') d ON b.MACTSP=d.code
        WHERE b.SLTON+d.qty>=0
    """, json.dumps(deltas))
    if cursor.rowcount != len(deltas):
        raise ValueError("Tồn kho vừa thay đổi. Hãy kiểm tra lại số lượng.")


@app.get("/online-api/invoice/<code>/correction")
@core.manager_required
def get_invoice_correction(code):
    with closing(db.connect()) as conn:
        check_database(conn)
        key = sale_key(conn, code)
        head, original, _, access = correction_document(conn, key)
        history = rows(conn, """
            SELECT THOIDIEM,TENNGUOITHUCHIEN,LYDO FROM dbo.NHAT_KY_HOA_DON
            WHERE MAHD=? AND DAAPDUNG=1 ORDER BY MANHATKY DESC
        """, key)
        return jsonify(**access, invoice={"customerName": head["tenkh"] or "Khách lẻ",
                                        "customerId": str(head["makh"] or ""), "customerPhone": head["sdtkh"] or "",
                                        "method": next(label for label, method in METHODS.items() if method == head["pttt"]),
                                        "cashReceived": head["tienkhachdua"], "items": [sale_item(row) for row in original]},
                       history=[invoice_audit_view(entry) for entry in history])


def invoice_audit_view(row):
    return {"at": timestamp(row["thoidiem"]), "actorName": row["tennguoithuchien"], "reason": row["lydo"]}


def record_invoice_audit(conn, code, action, reason, before, after):
    user = session["user"]
    return rows(conn, """
        EXEC dbo.SP_GHI_NHAT_KY_HOA_DON @MAHD=?,@MANV=?,@TenNguoiThucHien=?,@ThoiDiem=?,
             @ThaoTac=?,@LyDo=?,@TruocJson=?,@SauJson=?
    """, code, user["manv"], user.get("tennv") or user["manv"], require_database(conn)["baygio"],
        action, reason, json.dumps(before, ensure_ascii=False), json.dumps(after, ensure_ascii=False))[0]["manhatky"]


def invoice_audit_state(head, items, closing=None):
    """Chụp trạng thái hóa đơn và các dòng hàng trước khi cập nhật."""
    return {"method": head["pttt"], "cashReceived": head["tienkhachdua"],
            "buyer": head["tenkh"], "customerId": head["makh"], "customerPhone": head["sdtkh"],
            "cashAdjustment": head["dieuchinhtienmat"],
            "total": sum(row["thanhtien"] for row in items) + (head["dieuchinhtienmat"] or 0),
            "items": [{"code": row["mactsp"], "qty": row["soluong"], "paid": row["dongiathuctra"]} for row in items],
            "closing": closing}


def corrected_invoice_state(result, method, cash, closing=None):
    """Chuyển kết quả sửa đã kiểm tra thành ảnh chụp hậu kiểm."""
    return {"method": method, "cashReceived": cash, "buyer": result["customerName"], "total": result["total"],
            "cashAdjustment": result["cashAdjustment"], "customerId": result["customerId"],
            "customerPhone": result["customerPhone"], "closing": closing,
            "items": [{"code": row["code"], "qty": row["qty"], "paid": row["unitPrice"]} for row in result["items"]]}


def record_invoice_change_without_trigger(conn, cursor, code, reason, before, after):
    """Ghi hai trạng thái sau khi cập nhật thành công mà không cần trigger chốt ca."""
    audit_id = record_invoice_audit(conn, code, "correct", reason, before, after)
    cursor.execute("UPDATE dbo.NHAT_KY_HOA_DON SET DAAPDUNG=1 WHERE MANHATKY=? AND DAAPDUNG=0", audit_id)
    if cursor.rowcount != 1:
        raise ValueError("Không ghi nhận được chi tiết chỉnh sửa hóa đơn.")


def save_closed_correction(conn, cursor, code, shift, head, original, before, result, method, cash, actual, reason):
    closing = result["closing"]
    audit_before = invoice_audit_state(head, original, before)
    audit_after = corrected_invoice_state(result, method, cash, {**closing, **actual})
    audit_id = record_invoice_audit(conn, code, "correct", reason, audit_before, audit_after)
    cursor.execute("EXEC sys.sp_set_session_context @key=N'ATINO_NHAT_KY_HOA_DON', @value=?", audit_id)
    try:
        cursor.execute("""
            UPDATE dbo.HOA_DON SET MAKH=TRY_CONVERT(bigint,?),PTTT=?,TIENKHACHDUA=?,
                                   DIEUCHINHTIENMAT=?
            WHERE MAHD=?
        """, result["customerId"] or None, method, cash, result["cashAdjustment"], code)
        if cursor.rowcount != 1:
            raise ValueError("Hóa đơn đã thay đổi. Hãy mở lại hóa đơn.")
    finally:
        cursor.execute("EXEC sys.sp_set_session_context @key=N'ATINO_NHAT_KY_HOA_DON', @value=NULL")
    cursor.execute("""
        UPDATE dbo.CA_LAM_VIEC SET TIENMATTHUCTE=?,TIENCKTHUCTE=? WHERE MACA=? AND GIOCHOT=?
    """, actual["cashActual"], actual["bankActual"], shift["maca"], shift["giochot"])
    if cursor.rowcount != 1 or reconciliation_totals(conn, shift["maca"]) != {key: closing[key] for key in ("cash", "bank")}:
        raise ValueError("Số liệu chốt ca không khớp. Hãy đối chiếu lại.")


def void_invoice_quote(head, original, access):
    if not access["canChangeItems"]:
        raise ValueError(access["note"])
    previous_total = sum(row["thanhtien"] for row in original) + (head["dieuchinhtienmat"] or 0)
    result = {"void": True, "total": 0, "previousTotal": previous_total,
              "quantity": sum(row["soluong"] for row in original)}
    if before := access["closedShift"]:
        closing = dict(before)
        key = "cash" if head["pttt"] == "TIEN_MAT" else "bank"
        closing[key] -= previous_total
        result["closing"] = closing
    return result


def save_void_invoice(conn, cursor, code, shift, head, original, access, result, data):
    reason = core.string(data, "reason", maxlen=400)
    actual = None
    if access["closedShift"]:
        actual = {"cashActual": core.amount(data, "shiftCashActual"), "bankActual": core.amount(data, "shiftBankActual")}
    before = invoice_audit_state(head, original, access["closedShift"])
    after = {"total": 0, "closing": {**result["closing"], **actual} if actual is not None else None}
    audit_id = record_invoice_audit(conn, code, "void", reason, before, after)
    cursor.execute("EXEC sys.sp_set_session_context @key=N'ATINO_NHAT_KY_HOA_DON', @value=?", audit_id)
    try:
        cursor.execute(
            "UPDATE dbo.HOA_DON SET TRANGTHAI=N'HUY' WHERE MAHD=? AND TRANGTHAI=N'HOAN_TAT'", code)
        if cursor.rowcount != 1:
            raise ValueError("Hóa đơn vừa thay đổi. Hãy mở lại để kiểm tra.")
    finally:
        cursor.execute("EXEC sys.sp_set_session_context @key=N'ATINO_NHAT_KY_HOA_DON', @value=NULL")
    if actual is not None:
        cursor.execute("""
            UPDATE dbo.CA_LAM_VIEC SET TIENMATTHUCTE=?,TIENCKTHUCTE=? WHERE MACA=? AND GIOCHOT=?
        """, actual["cashActual"], actual["bankActual"], shift["maca"], shift["giochot"])
        if cursor.rowcount != 1 or reconciliation_totals(conn, shift["maca"]) != {key: result["closing"][key] for key in ("cash", "bank")}:
            raise ValueError("Số liệu chốt ca không khớp. Hãy đối chiếu lại.")


@app.post("/online-api/invoice/<code>/correction/<action>")
@core.manager_required
def invoice_correction(code, action):
    if action not in {"quote", "save"}:
        return core.fail("Thao tác không hỗ trợ.", 404)
    data = core.payload()
    voiding = data.get("lines") == []
    if action == "quote":
        with closing(db.connect()) as conn:
            check_database(conn)
            head, original, _, access = correction_document(conn, sale_key(conn, code))
            if access["revision"] != data.get("revision"):
                return core.fail("Hóa đơn hoặc ca làm đã thay đổi. Hãy mở lại hóa đơn.", 409)
            if voiding:
                return jsonify(void_invoice_quote(head, original, access))
            if access["closedShift"]:
                invoice_edit_reason(data)
            result, _, _ = correction_quote(conn, data, head, original, access)
            return jsonify(result)
    expected = core.amount(data, "expectedTotal")
    with write_connection() as (conn, cursor):
        key = sale_key(conn, code)
        head, original, shift, access = correction_document(conn, key, lock=True)
        if access["revision"] != data.get("revision"):
            return core.fail("Hóa đơn hoặc ca làm đã thay đổi. Hãy mở lại hóa đơn.", 409)
        if voiding:
            if data.get("confirmVoid") is not True or expected != 0:
                return core.fail("Hãy kiểm tra và xác nhận hủy hóa đơn.", 400)
            result = void_invoice_quote(head, original, access)
            save_void_invoice(conn, cursor, key, shift, head, original, access, result, data)
            return jsonify(id=code, total=0, voided=True)
        reason = invoice_edit_reason(data)
        result, detail, method = correction_quote(conn, data, head, original, access)
        if expected != result["total"]:
            return core.fail("Số tiền vừa thay đổi. Hãy kiểm tra lại hóa đơn.", 409)
        cash = None
        if method == "TIEN_MAT":
            cash = core.amount(data, "cashReceived")
            if cash < expected:
                return core.fail("Tiền khách đưa chưa đủ.", 400)
        elif expected and data.get("transferConfirmed") is not True:
            return core.fail("Hãy xác nhận đã nhận đủ tiền chuyển khoản.", 400)
        actual = None
        if access["closedShift"]:
            actual = {"cashActual": core.amount(data, "shiftCashActual"), "bankActual": core.amount(data, "shiftBankActual")}
        customer = save_customer(conn, result)
        result.update({field: customer[field] for field in ("customerId", "customerName", "customerPhone")})
        if detail:
            apply_line_correction(cursor, key, original, detail)
        if actual is None:
            cursor.execute(
                "UPDATE dbo.HOA_DON SET MAKH=TRY_CONVERT(bigint,?),PTTT=?,TIENKHACHDUA=?,DIEUCHINHTIENMAT=? WHERE MAHD=?",
                result["customerId"] or None, method, cash, result["cashAdjustment"], key)
            if cursor.rowcount != 1:
                raise ValueError("Hóa đơn đã thay đổi. Hãy mở lại hóa đơn.")
            record_invoice_change_without_trigger(conn, cursor, key, reason,
                                                  invoice_audit_state(head, original),
                                                  corrected_invoice_state(result, method, cash))
        else:
            save_closed_correction(conn, cursor, key, shift, head, original, access["closedShift"],
                                   result, method, cash, actual, reason)
    return jsonify(id=code, total=expected)


@app.route("/online-api/print-queue", methods=["GET", "POST"])
@core.manager_required
def online_print_queue():
    with closing(db.connect()) as conn:
        check_database(conn)
        if request.method == "POST":
            tickets = [entry["ticket"] for entry in PrintQueueDAO.attempts(conn, rows)]
            try:
                completed = WindowsPrintLog.completed(tickets)
            except (OSError, ValueError, ParseError, SubprocessError):
                completed = set()
            for ticket in completed:
                PrintQueueDAO.complete(conn, ticket)
        result = {"documents": PrintQueueDAO.pending(conn, rows)}
        for entry in result["documents"]:
            entry["queued"] = timestamp(entry["queued"])
        if request.args.get("history") == "1":
            result["history"] = PrintQueueDAO.history(conn, rows)
            for entry in result["history"]:
                entry["queued"] = timestamp(entry["queued"])
                entry["printed"] = timestamp(entry["printed"])
        return jsonify(result)


def is_print_counter():
    """Chỉ nhận thao tác in từ trình duyệt mở Flask trên máy quầy."""
    return (request.remote_addr in ("127.0.0.1", "::1")
            and request.host in ("127.0.0.1:5001", "localhost:5001")
            and request.headers.get("Origin") == f"http://{request.host}")


@app.post("/online-api/print-queue/<code>/start")
@core.manager_required
def online_start_print(code):
    if not is_print_counter():
        return core.fail("Hãy mở ATINO trên máy tính ở quầy để in hóa đơn.", 403)
    with write_connection() as (conn, _):
        ticket = PrintQueueDAO.start_print(conn, code, "ATINO-PRINT-" + uuid4().hex)
        if not ticket:
            return core.fail("Hóa đơn không còn trong hàng chờ in.", 409)
    return jsonify(ticket=ticket)


@app.post("/online-api/invoices/<code>/print", defaults={"kind": "sale"})
@app.post("/online-api/exchanges/<code>/print", defaults={"kind": "exchange"})
@core.manager_required
def online_print_document(code, kind):
    if not is_print_counter():
        return core.fail("Hãy mở ATINO trên máy tính ở quầy để in hóa đơn.", 403)
    with closing(db.connect()) as conn:
        check_database(conn)
        state = snapshot(conn)
        document = next((doc for doc in state["movements"]
                         if doc["type"] == kind and code in (doc["id"], doc["legacyId"])), None)
        if not document or document["paymentStatus"] != "confirmed":
            return core.fail("Không tìm thấy chứng từ đã hoàn tất.", 404)
        document["lastPrintedAt"] = timestamp(require_database(conn)["baygio"])
    return jsonify(document=document)


def own_account(conn):
    result = rows(conn, """
        SELECT MANV,TENNV,TENDANGNHAP,VAITRO,SDT,DIACHI,HOATDONG FROM dbo.NHAN_VIEN WHERE MANV=?
    """, session["user"]["manv"])
    if not result:
        raise ValueError("Không tìm thấy tài khoản đang đăng nhập.")
    person = result[0]
    return {**user_view(person), "phone": person["sdt"] or "", "address": person["diachi"] or ""}


@app.get("/online-api/account")
@core.login_required
def online_account():
    with closing(db.connect()) as conn:
        check_database(conn)
        return jsonify(profile=own_account(conn))


@app.patch("/online-api/account/profile")
@core.login_required
def online_account_profile():
    data = core.payload()
    name = core.string(data, "name", maxlen=120)
    phone = core.string(data, "phone", required=False, maxlen=25)
    address = core.string(data, "address", required=False, maxlen=250)
    with write_connection() as (conn, cursor):
        cursor.execute("UPDATE dbo.NHAN_VIEN SET TENNV=?,SDT=?,DIACHI=? WHERE MANV=?",
                       name, phone, address, session["user"]["manv"])
        profile = own_account(conn)
        record_activity(cursor, "profile_update", profile["code"])
    session["user"] = {**session["user"], "tennv": profile["name"]}
    return jsonify(profile=profile)


@app.post("/online-api/account/password")
@core.login_required
def online_account_password():
    data = core.payload()
    current, new = data.get("password"), data.get("newPassword")
    if not isinstance(new, str) or not 8 <= len(new) <= 256:
        return core.fail("Mật khẩu mới cần từ 8 đến 256 ký tự.", 400)
    if not isinstance(current, str) or not 1 <= len(current) <= 256:
        return core.fail("Nhập mật khẩu hiện tại.", 400)
    who = session["user"]["manv"]
    with closing(db.connect()) as conn:
        check_database(conn)
        found = rows(conn, "SELECT MATKHAUHASH FROM dbo.NHAN_VIEN WHERE MANV=?", who)
    if not found or not check_password_hash(found[0]["matkhauhash"], current):
        return core.fail("Mật khẩu hiện tại chưa đúng.", 400)
    new_hash = generate_password_hash(new)
    with write_connection() as (_, cursor):
        cursor.execute("""
            UPDATE dbo.NHAN_VIEN SET MATKHAUHASH=? WHERE MANV=? AND MATKHAUHASH=?
        """, new_hash, who, found[0]["matkhauhash"])
        if cursor.rowcount != 1:
            return core.fail("Mật khẩu vừa thay đổi. Hãy thử lại.", 409)
        record_activity(cursor, "password_update", who)
    return jsonify(ok=True)


@app.get("/online-api/session")
def online_session():
    core.refresh_user()
    with closing(db.connect()) as conn:
        check_database(conn)
    return jsonify(database=DATABASE, user=user_view(session["user"]) if session.get("user") else None,
                   csrf_token=session.get("csrf_token"))


@app.post("/online-api/login")
def online_login():
    result = core.login()
    if isinstance(result, tuple):
        return result
    data = result.get_json()
    try:
        with write_connection() as (_, cursor):
            record_activity(cursor, "login", session["user"]["manv"])
    except Exception:
        session.clear()
        raise
    return jsonify(user=user_view(data["user"]), csrf_token=data["csrf_token"])


@core.login_required
def online_logout():
    with write_connection() as (_, cursor):
        record_activity(cursor, "logout", session["user"]["manv"])
    session.clear()
    return jsonify(ok=True)


def activity_event_view(event):
    """Chuẩn hóa thông tin chung dùng cho danh sách và cửa sổ chi tiết."""
    return {"id": event["ma_dong"], "when": timestamp(event["thoidiem"]), "employeeCode": event["manv"],
            "employeeName": event["tennguoithuchien"], "action": event["thaotac"],
            "reference": event["thamchieu"], "detail": event["chitiet"]}


def activity_document(conn, category, code):
    """Đọc các dòng hàng của chứng từ đã tạo từ mã trong nhật kí."""
    if category == "S":
        head = rows(conn, """
            SELECT h.TRANGTHAI,h.PTTT,h.DIEUCHINHTIENMAT,k.TENKH
            FROM dbo.HOA_DON h LEFT JOIN dbo.KHACH_HANG k ON k.MAKH=h.MAKH WHERE h.MAHD=?
        """, code)[0]
        items = rows(conn, SALE_LINES + " WHERE MAHD=? ORDER BY MACTHD", code)
        total = sum(row["thanhtien"] for row in items) + (head["dieuchinhtienmat"] or 0)
        return {"state": head["trangthai"], "customer": head["tenkh"], "method": head["pttt"],
                "total": 0 if head["trangthai"] == "HUY" else total,
                "items": [{"code": row["mactsp"], "name": row["tensp"], "qty": row["soluong"],
                           "unitPrice": row["dongiathuctra"]} for row in items]}
    if category == "E":
        head = rows(conn, """
            SELECT h.MAHD,e.LYDODOI
            FROM dbo.PHIEU_DOI_HANG e JOIN dbo.HOA_DON h ON h.MAHD=e.MAHD WHERE e.MAPDH=?
        """, code)[0]
        items = rows(conn, EXCHANGE_LINES + " WHERE d.MAPDH=? ORDER BY d.MACTDH", code)
        return {"original": head["mahd"], "reason": head["lydodoi"],
                "returned": [{"code": row["cu_code"], "name": row["cu_name"], "qty": row["sldoi"],
                              "unitPrice": row["cu_paid"]} for row in items],
                "items": [{"code": row["mactsp_moi"], "name": row["moi_name"], "qty": row["sldoi"],
                           "unitPrice": row["moi_price"]} for row in items]}
    if category in {"R", "D"}:
        receipt = category == "R"
        table, key, qty = ("CHI_TIET_PHIEU_NHAP", "MAPN", "SLTHUCNHAP") if receipt else (
            "CHI_TIET_PHIEU_XUAT", "MAPX", "SLXUAT")
        items = rows(conn, f"""
            SELECT d.MACTSP,p.TENSP,d.{qty} AS SOLUONG,d.GIANIEMYET
            FROM dbo.{table} d JOIN dbo.CHI_TIET_SAN_PHAM v ON v.MACTSP=d.MACTSP
            JOIN dbo.SAN_PHAM p ON p.MASP=v.MASP WHERE d.{key}=? ORDER BY d.MACTSP
        """, code)
        return {"items": [{"code": row["mactsp"], "name": row["tensp"], "qty": row["soluong"],
                           "unitPrice": row["gianiemyet"]} for row in items]}
    return None


@app.get("/online-api/activity")
@core.manager_required
def online_activity():
    filters = request.args
    query = core.string(filters, "q", required=False, maxlen=120)
    action = core.string(filters, "action", required=False, maxlen=32)
    if action and action not in ActivityLogDAO.ACTIONS:
        raise ValueError("Thao tác lọc không hợp lệ.")
    start = core.date_ymd(filters["from"]) if filters.get("from") else None
    end = core.date_ymd(filters["to"]) if filters.get("to") else None
    if start and end and start > end:
        raise ValueError("Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.")
    page_text = filters.get("page", "1")
    if not re.fullmatch(r"[1-9][0-9]{0,3}", page_text):
        raise ValueError("Số trang không hợp lệ.")
    page = int(page_text)
    size = 30
    with closing(db.connect()) as conn:
        check_database(conn)
        events = ActivityLogDAO.list_events(conn, rows, query=query, action=action,
                                            start=start, end=end, page=page, page_size=size)
    records = [activity_event_view(event) for event in events[:size]]
    actions = [{"code": code, "label": label} for code, label in ActivityLogDAO.ACTIONS.items()]
    return jsonify(records=records, actions=actions, page=page, hasNext=len(events) > size)


@app.get("/online-api/activity/<path:event_id>")
@core.manager_required
def online_activity_detail(event_id):
    if not re.fullmatch(r"[AHESRD]:[^\x00-\x1f\x7f]{1,40}", event_id):
        return core.fail("Không tìm thấy dòng nhật kí.", 404)
    with closing(db.connect()) as conn:
        check_database(conn)
        event = ActivityLogDAO.event(conn, rows, event_id)
        if not event:
            return core.fail("Không tìm thấy dòng nhật kí.", 404)
        category, code = event["ma_dong"].split(":", 1)
        comparison = ActivityLogDAO.invoice_changes(conn, rows, code) if category == "H" else None
        exchange_comparison = ActivityLogDAO.exchange_changes(conn, rows, code) if event["thaotac"] == "exchange_correct" else None
        document = activity_document(conn, category, code)
    return jsonify(event=activity_event_view(event), label=ActivityLogDAO.ACTIONS[event["thaotac"]],
                   comparison=comparison, exchangeComparison=exchange_comparison, document=document)


@app.get("/online-api/invoices/<code>/history")
@core.manager_required
def online_invoice_history(code):
    """Trả lịch sử từng lần sửa hoặc hủy cho đúng một hóa đơn bán."""
    page = request.args.get("page", "1")
    if not re.fullmatch(r"[1-9][0-9]{0,3}", page):
        return core.fail("Số trang không hợp lệ.", 400)
    with closing(db.connect()) as conn:
        check_database(conn)
        try:
            key = sale_key(conn, code)
        except ValueError:
            return core.fail("Không tìm thấy hóa đơn.", 404)
        entries, has_next = ActivityLogDAO.invoice_history(conn, rows, key, sale_number(conn, key), int(page))
    return jsonify(records=[
        {"id": row["ma_dong"], "when": timestamp(row["thoidiem"]), "employeeCode": row["manv"],
         "employeeName": row["tennguoithuchien"], "label": ActivityLogDAO.ACTIONS[row["thaotac"]],
         "reason": row["lydo"], "hasComparison": row["ma_dong"].startswith("H:")}
        for row in entries
    ], hasNext=has_next)


@app.get("/online-api/state")
@core.login_required
def online_state():
    with closing(db.connect()) as conn:
        check_database(conn)
        return jsonify(snapshot(conn))


@app.get("/online-api/catalog")
@core.login_required
def online_catalog():
    with closing(db.connect()) as conn:
        check_database(conn)
        return jsonify(catalog(conn, include_customer_choices=True))


@app.get("/online-api/invoice/<code>")
@core.login_required
def online_invoice(code):
    with closing(db.connect()) as conn:
        head, sold = invoice_rows(conn, code.upper())
        return jsonify(id=head["mahd"], type="sale", when=timestamp(head["thoigianlap"]),
                       employeeId=head["manv"], employeeName=head["tennv"],
                       customerName=head["tenkh"], total=head["tongtien"],
                       cashAdjustment=head["dieuchinhtienmat"] or 0,
                       method=next((key for key, value in METHODS.items() if value == head["pttt"]), None),
                       items=[dict(sale_item(row), available=row["available"]) for row in sold])


@app.post("/online-api/roster")
@core.manager_required
def online_roster():
    data = core.payload()
    date = str(core.date_ymd(core.string(data, "date", maxlen=10)))
    changes = data.get("changes")
    if not isinstance(changes, list) or len(changes) > 100:
        raise ValueError("Danh sách phân ca không hợp lệ.")
    with closing(db.connect()) as conn:
        cursor = conn.cursor()
        cursor.execute("BEGIN TRANSACTION")
        try:
            check_database(conn)
            for change in changes:
                if not isinstance(change, dict) or not isinstance(change.get("working"), bool):
                    raise ValueError("Phân công không hợp lệ.")
                slot = core.string(change, "slot", maxlen=15)
                kind = next((k for k, v in SLOTS.items() if v[0] == slot), None)
                if not kind:
                    raise ValueError("Loại ca không hợp lệ.")
                employee = core.string(change, "code", maxlen=10)
                found = rows(conn, """
                    SELECT MACA,GIOCHOT FROM dbo.CA_LAM_VIEC WITH (UPDLOCK,HOLDLOCK)
                    WHERE NGAYLAM=? AND LOAICA=?""", date, kind)
                if found and found[0]["giochot"]:
                    raise ValueError("Ca đã chốt. Không thể sửa phân công.")
                if not found and not change["working"]:
                    continue
                code = found[0]["maca"] if found else next_code(cursor, "CA")
                if not found:
                    cursor.execute("INSERT dbo.CA_LAM_VIEC(MACA,NGAYLAM,LOAICA) VALUES(?,?,?)", code, date, kind)
                if change["working"]:
                    cursor.execute("""INSERT dbo.LAM_CA(MANV,MACA)
                        SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM dbo.LAM_CA WHERE MANV=? AND MACA=?)""",
                        employee, code, employee, code)
                else:
                    cursor.execute("DELETE dbo.LAM_CA WHERE MANV=? AND MACA=?", employee, code)
                if cursor.rowcount == 1:
                    operation = "Phân ca" if change["working"] else "Bỏ phân ca"
                    record_activity(cursor, "shift_assign", code, f"{operation}: {employee} · {date}")
            cursor.execute("COMMIT TRANSACTION")
        except Exception:
            cursor.execute("IF XACT_STATE()<>0 ROLLBACK TRANSACTION")
            raise
    return jsonify(ok=True)


def reconciliation_shift(conn, data, *, for_update=False):
    date = str(core.date_ymd(data.get("date")))
    slot = data.get("slot")
    kind = next((kind for kind, info in SLOTS.items() if info[0] == slot), None)
    if kind is None:
        raise ValueError("Loại ca không hợp lệ.")
    hint = "WITH (UPDLOCK,HOLDLOCK)" if for_update else ""
    shift = rows(conn, f"""
        SELECT MACA,GIOCHOT,TIENMATTHUCTE,TIENCKTHUCTE
        FROM dbo.CA_LAM_VIEC {hint} WHERE NGAYLAM=? AND LOAICA=?
    """, date, kind)
    return shift[0] if shift else None


def reconciliation_totals(conn, code):
    return rows(conn, """
        SELECT COALESCE(SUM(CASE WHEN PTTT=N'TIEN_MAT' THEN TONGTIEN END),0) AS cash,
               COALESCE(SUM(CASE WHEN PTTT=N'CHUYEN_KHOAN' THEN TONGTIEN END),0) AS bank
        FROM dbo.VW_QUAN_LY WHERE MACA=? AND TRANGTHAI=N'HOAN_TAT'
    """, code)[0]


@app.get("/online-api/shift/summary")
@core.manager_required
def online_shift_summary():
    with closing(db.connect()) as conn:
        check_database(conn)
        shift = reconciliation_shift(conn, request.args)
        if shift is None:
            return core.fail("Chưa có ca làm này. Hãy phân ca trước khi đối chiếu.", 404)
        totals = reconciliation_totals(conn, shift["maca"])
        saved = None
        if shift["giochot"]:
            saved = {**totals, "closedAt": timestamp(shift["giochot"]),
                     "cashActual": shift["tienmatthucte"], "bankActual": shift["tienckthucte"]}
        return jsonify(id=shift["maca"], closing=saved, **totals)


@app.post("/online-api/shift/close")
@core.manager_required
def online_shift_close():
    data = core.payload()
    expected = {key: core.amount(data, key) for key in ("cash", "bank")}
    cash = core.amount(data, "cashActual")
    bank = core.amount(data, "bankActual")
    changed = "Số tiền trên hệ thống đã thay đổi. Vui lòng đối chiếu lại."
    with write_connection() as (conn, cursor):
        shift = reconciliation_shift(conn, data, for_update=True)
        if shift is None or shift["maca"] != data.get("id"):
            return core.fail("Ca làm đã thay đổi. Vui lòng đối chiếu lại.", 409)
        if shift["giochot"]:
            return core.fail("Ca này đã chốt. Bấm Đối chiếu để xem số tiền đã lưu.", 409)
        if reconciliation_totals(conn, shift["maca"]) != expected:
            return core.fail(changed, 409)
        result = rows(conn, """
            EXEC dbo.SP_CHOT_CA @MANVQUANLY=?,@MACA=?,@TIENMATTHUCTE=?,@TIENCKTHUCTE=?
        """, session["user"]["manv"], shift["maca"], cash, bank)[0]
        if (result["tienmatdukien"], result["tienckdukien"]) != (expected["cash"], expected["bank"]):
            raise ValueError(changed)
        record_activity(cursor, "shift_close", result["maca"])
    return jsonify(id=result["maca"], cashDifference=result["lechtienmat"],
                   bankDifference=result["lechchuyenkhoan"])


@app.get("/online-api/stock-code/<kind>")
@core.login_required
def online_stock_code(kind):
    if kind not in {"receipt", "dispatch"}:
        return core.fail("Loại phiếu không hợp lệ.", 404)
    with closing(db.connect()) as conn:
        check_database(conn)
        return jsonify(code=CodePolicy.preview(conn.cursor(), DOCUMENT_KEYS[kind][2]))


@app.post("/online-api/<kind>/<action>")
@core.login_required
def online_trade(kind, action):
    if kind not in {"sale", "exchange", "receipt", "dispatch"} or action not in {"quote", "save"}:
        return core.fail("Thao tác không hỗ trợ.", 404)
    data = core.payload()
    if kind in {"receipt", "dispatch"}:
        if action == "save":
            return jsonify(stock_trade(data, kind))
        with closing(db.connect()) as conn:
            check_database(conn)
            quote, _ = stock_quote(conn, data, kind)
            return jsonify(quote)
    if action == "save":
        return jsonify(trade(data, kind))
    with closing(db.connect()) as conn:
        quote, _ = (sales_quote if kind == "sale" else exchanges_quote)(conn, data)
        if kind == "sale" and session["user"]["vaitro"] != "QUAN_LY":
            quote.pop("customerId", None)
        return jsonify(quote)


import storefront
storefront.attach(app,DIST,online_login,core)
app.view_functions["logout"] = online_logout
employee_admin.register(app, core, write_connection, lock_request, next_code, record_activity)


def local_catalog_request():
    return (request.remote_addr in ('127.0.0.1', '::1') and request.host == '127.0.0.1:5001'
            and request.headers.get('X-Atino-Catalog') == 'viewer' and not request.headers.get('Origin'))


@app.get('/store-display/catalog')
def store_display_catalog():
    """Chỉ đọc các trường bán hàng, theo cùng cách tính giá tại quầy."""
    if not local_catalog_request():
        return '', 403
    with closing(db.connect()) as conn:
        promos = sale_promotions(conn, check_database(conn).date())
        held={d['variant']:d['reserved'] for d in rows(conn,'SELECT * FROM dbo.WebReserved')}
        models = {}
        for v in rows(conn, VARIANTS + ' ORDER BY p.MASP,m.TENMS,k.TENKC'):
            code = v['masp']
            photo = v['anhsp'] or ''
            version = photo.split('?v=')[-1] if photo.startswith('/online-api/product-photo/') else (photo if photo.startswith('https://') else '')
            model = models.setdefault(code, dict(model=code, name=v['tensp'], category=v['loaisp'],
                price=int(sale_price(v, promos.get(code, {}))), listed=int(v['giaban']),
                image=version, variants=[]))
            model['variants'].append([v['tenms'], v['tenkc'], max(0,int(v['slton'])-held.get(v['mactsp'],0))])
    return jsonify(products=list(models.values())), 200, {'Cache-Control':'no-store'}


@app.get('/online-api/shop/photo/<code>')
def store_display_photo(code):
    if not re.fullmatch(r'SP[0-9]{1,8}',code):
        return '', 404
    with closing(db.connect()) as conn:
        check_database(conn)
        row = conn.cursor().execute('SELECT ANHTAI FROM dbo.SAN_PHAM WHERE MASP=?', code).fetchone()
        if not row or not row[0]:
            return '', 404
        return Response(bytes(row[0]), mimetype='image/webp', headers={'Cache-Control':'private, no-cache','X-Content-Type-Options':'nosniff'})


@app.get('/online-api/my-print-queue')
@core.login_required
def own_print_queue():
    """Chỉ đọc trạng thái in của chứng từ do tài khoản hiện tại lập."""
    with closing(db.connect()) as conn:
        check_database(conn)
        staff = session['user']['manv']
        docs = rows(conn, """
            SELECT v.id,v.type,v.staff,v.customer,v.GUI_LUC AS queued,v.IN_LUC AS printed
            FROM dbo.VW_ATINO_CHUNG_TU_IN v
            WHERE (v.type='sale' AND EXISTS
              (SELECT 1 FROM dbo.HOA_DON h WHERE h.MAHD=v.id AND h.MANV=?))
            OR (v.type='exchange' AND EXISTS
              (SELECT 1 FROM dbo.PHIEU_DOI_HANG p WHERE p.MAPDH=v.id AND p.MANV=?))
            ORDER BY v.GUI_LUC,v.id
        """,staff,staff)
        for row in docs:
            row['queued']=timestamp(row['queued'])
            row['printed']=timestamp(row['printed']) if row['printed'] else None
        return jsonify(documents=[r for r in docs if not r['printed']],
                       history=sorted((r for r in docs if r['printed']), key=lambda r:r['printed'], reverse=True))


def online_prices(conn):
    promos=sale_promotions(conn,check_database(conn).date())
    return lambda model,price:sale_price(dict(giaban=price),promos.get(model,{}))

web_orders.attach(app,core,db,rows,online_prices,os.environ.get('ATINO_COD_KEY') or Path(r'D:\QUẢN LÝ ATINO\04_Website\.cod-key').read_text().strip())

import payos_live
import counter_payos
counter_payos.attach(app,core,db,sales_quote,shift_id,trade)
if payos_live.FILE.exists():
    payos_live.attach(app,db)

@app.before_request
def online_legacy_routes():
    """Áp dụng cùng phạm vi API cho bản cổng 5001 và bản qua Site."""
    if request.path.startswith("/api/") and request.path != "/api/logout":
        return core.fail("Đường dẫn API không có trên bản ATINO này.", 404)


@app.get("/assets/<path:filename>")
def online_assets(filename):
    return send_from_directory(DIST / "assets", filename)


if __name__ == "__main__":
    if sys.platform == "win32":
        import socket
        from werkzeug.serving import BaseWSGIServer
        # Windows SO_REUSEADDR can allow old and new servers to share this port.
        # Reserve the listener exclusively so a second launch fails safely.
        BaseWSGIServer.allow_reuse_address = False
        _server_bind = BaseWSGIServer.server_bind
        def _exclusive_server_bind(self):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            return _server_bind(self)
        BaseWSGIServer.server_bind = _exclusive_server_bind
    import online_customers
    from threading import Thread
    Thread(target=online_customers.watch, args=(write_connection,), daemon=True).start()
    if payos_live.FILE.exists():
        payos_live.threading.Thread(target=payos_live.poll,args=(db,),daemon=True).start()
    app.run(host="127.0.0.1", port=5001, debug=False)
