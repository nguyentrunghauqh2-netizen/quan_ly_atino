"""Cac ham tinh tien/nghiep vu thuần Python de test doc lap voi SQL Server.
SQL Server (view + stored procedure) moi la nguon gia tri chinh khi ban hang.
"""
from decimal import Decimal, ROUND_HALF_UP


def don_gia_sau_giam(gia_niem_yet, ty_le_giam=0):
    gia = Decimal(str(gia_niem_yet))
    phan_tram = Decimal(str(ty_le_giam))
    if gia < 0 or not (0 <= phan_tram <= 100):
        raise ValueError("Gia va ty le giam khong hop le")
    return int((gia * (Decimal(1) - phan_tram / 100)).quantize(Decimal('1'), rounding=ROUND_HALF_UP))


def thanh_tien_ban(gia, giam, so_luong):
    if not isinstance(so_luong, int) or so_luong <= 0:
        raise ValueError('So luong phai duong')
    return don_gia_sau_giam(gia, giam) * so_luong


def tien_bu_doi(gia_cu_da_tra, gia_moi, so_luong, cung_mau):
    if not isinstance(so_luong, int) or so_luong <= 0:
        raise ValueError('So luong phai duong')
    chenhlech = 0 if cung_mau else int(gia_moi) - int(gia_cu_da_tra)
    if chenhlech < 0:
        raise ValueError('Khong cho doi sang mau re hon tien da tra')
    return chenhlech * so_luong
