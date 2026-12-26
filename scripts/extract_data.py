#!/usr/bin/env python3
"""Extract DATA_MITRA.xlsx and KONTRAK_HARGA_SATUAN_-_KHS.xlsx into static JSON."""

from __future__ import annotations

import json
import re
import xml.etree.ElementTree as ET
import zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_SOURCE = ROOT / "Data Source"
OUT_DIR = ROOT / "public" / "data"

NS = {
    "a": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}

PAKET_META = {
    "Paket-8": "Sulawesi Utara & Gorontalo",
    "Paket-9": "Sulawesi Tengah, Sulawesi Tenggara, Sulawesi Barat & Sulawesi Selatan",
    "Paket-10": "Bali, NTB & NTT",
    "Paket-11": "Maluku & Maluku Utara",
    "Paket-12": "Papua & Papua Barat",
    "Paket-13": "Paket tambahan KHS November 2024",
}

UNIT_CANONICAL = {
    "meter": "meter",
    "mtr": "mtr",
    "m": "meter",
    "pcs": "pcs",
    "pc": "pcs",
    "piece": "pcs",
    "unit": "unit",
    "set": "set",
    "bh": "bh",
    "buah": "bh",
    "btg": "btg",
    "batang": "btg",
    "core": "core",
    "node": "node",
    "port": "port",
    "titik": "titik",
    "track": "track",
    "lumpsum": "lumpsum",
    "lumpsump": "lumpsum",
    "ls": "lumpsum",
    "m2": "m2",
    "m3": "m3",
    "lot": "lot",
    "roll": "roll",
    "box": "box",
    "pak": "pak",
    "pack": "pack",
    "pair": "pair",
    "pasang": "pasang",
    "km": "km",
    "kg": "kg",
    "tube": "tube",
    "rack": "rack",
    "slot": "slot",
    "link": "link",
    "site": "site",
    "span": "span",
    "pole": "pole",
    "tiang": "tiang",
}

PROVINCE_ALIASES = [
    (r"sulawesi\s*selatan", "Sulawesi Selatan"),
    (r"sulawesi\s*utara", "Sulawesi Utara"),
    (r"sulawesi\s*tengah", "Sulawesi Tengah"),
    (r"sulawesi\s*tenggara", "Sulawesi Tenggara"),
    (r"sulawesi\s*barat", "Sulawesi Barat"),
    (r"gorontalo", "Gorontalo"),
    (r"maluku\s*utara", "Maluku Utara"),
    (r"\bmaluku\b", "Maluku"),
    (r"papua\s*barat", "Papua Barat"),
    (r"\bpapua\b", "Papua"),
    (r"dki\s*jakarta|jakarta\s*(selatan|pusat|barat|utara|timur)", "DKI Jakarta"),
    (r"jawa\s*barat|bekasi|bandung|cirebon", "Jawa Barat"),
    (r"jawa\s*timur|surabaya|sidoarjo|lumajang", "Jawa Timur"),
    (r"jawa\s*tengah|semarang", "Jawa Tengah"),
    (r"\bbanten\b|tangerang", "Banten"),
    (r"\bbali\b|denpasar", "Bali"),
    (r"\bmakassar\b|parepare", "Sulawesi Selatan"),
    (r"\bmanado\b|minahasa", "Sulawesi Utara"),
    (r"\bpalu\b", "Sulawesi Tengah"),
    (r"\bkendari\b", "Sulawesi Tenggara"),
    (r"\bambon\b", "Maluku"),
    (r"\bternate\b", "Maluku Utara"),
    (r"\bjayapura\b", "Papua"),
]

KHS_SHEET_CONFIGS = [
    {
        "sheet": "KHS MEI26",
        "label": "KHS Mei 2026",
        "shortLabel": "Mei 2026",
        "startRow": 8,
        "matDesCol": 1,
        "jasaDesCol": 2,
        "desCol": 3,
        "uraianCol": 4,
        "satCol": 5,
        "priceStartCol": 6,
        "pakets": ["Paket-8", "Paket-9", "Paket-10", "Paket-11", "Paket-12"],
        "jenisCol": 16,
        "defaultJenis": "OSP-FO",
        "qaCol": None,
    },
    {
        "sheet": "KHS AGS25",
        "label": "KHS Agustus 2025",
        "shortLabel": "Agustus 2025",
        "startRow": 8,
        "matDesCol": 1,
        "jasaDesCol": 2,
        "desCol": 3,
        "uraianCol": 4,
        "satCol": 5,
        "priceStartCol": 6,
        "pakets": ["Paket-8", "Paket-9", "Paket-10", "Paket-11", "Paket-12"],
        "jenisCol": 16,
        "defaultJenis": "OSP-FO",
        "qaCol": None,
    },
    {
        "sheet": "KHS NOV24",
        "label": "KHS November 2024",
        "shortLabel": "November 2024",
        "startRow": 9,
        "matDesCol": 1,
        "jasaDesCol": 2,
        "desCol": 3,
        "uraianCol": 4,
        "satCol": 5,
        "priceStartCol": 6,
        "pakets": ["Paket-8", "Paket-9", "Paket-10", "Paket-11", "Paket-12", "Paket-13"],
        "jenisCol": None,
        "defaultJenis": "OSP-FO",
        "qaCol": None,
    },
    {
        "sheet": "KHS JUN23",
        "label": "KHS Juni 2023",
        "shortLabel": "Juni 2023",
        "startRow": 15,
        "matDesCol": 1,
        "jasaDesCol": 2,
        "desCol": 3,
        "uraianCol": 4,
        "satCol": 5,
        "priceStartCol": 6,
        "pakets": ["Paket-8", "Paket-9", "Paket-10", "Paket-11", "Paket-12"],
        "jenisCol": None,
        "defaultJenis": "OSP-FO",
        "qaCol": None,
    },
    {
        "sheet": "KHS NOV21",
        "label": "KHS November 2021",
        "shortLabel": "November 2021",
        "startRow": 13,
        "matDesCol": None,
        "jasaDesCol": None,
        "desCol": 1,
        "uraianCol": 2,
        "satCol": 3,
        "priceStartCol": 4,
        "pakets": ["Paket-8", "Paket-9", "Paket-10", "Paket-11", "Paket-12"],
        "jenisCol": None,
        "defaultJenis": "OSP-FO",
        "qaCol": 14,
    },
]


def col_idx(cell_ref: str) -> int:
    match = re.match(r"([A-Z]+)", cell_ref)
    if not match:
        return 0
    idx = 0
    for ch in match.group(1):
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def clean_text(val: object) -> str:
    if val is None:
        return ""
    text = str(val).replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    return text.strip()


def clean_nullable(val: object) -> str | None:
    text = clean_text(val)
    return text if text and text != "-" else None


def parse_price(val: object) -> int | None:
    if val is None:
        return None
    text = str(val).strip()
    if not text or text in {"-", "–", "N/A", "n/a", "None"}:
        return None
    # Excel numeric cells may serialize as float strings like "7140.0".
    normalized = text.replace(",", "").replace(" ", "")
    try:
        num = float(normalized)
    except ValueError:
        return None
    if num <= 0:
        return None
    return int(round(num))


def normalize_unit(val: object) -> str:
    raw = clean_text(val)
    if not raw:
        return ""
    key = raw.lower().rstrip(".")
    return UNIT_CANONICAL.get(key, raw.lower())


def parse_xlsx(path: Path) -> dict[str, list[tuple[int, list[str | None]]]]:
    result: dict[str, list[tuple[int, list[str | None]]]] = {}
    with zipfile.ZipFile(path) as zf:
        shared: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root.findall("a:si", NS):
                parts = [
                    t.text or ""
                    for t in si.iter(
                        "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t"
                    )
                ]
                shared.append("".join(parts))

        workbook = ET.fromstring(zf.read("xl/workbook.xml"))
        rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
        rel_map = {el.attrib["Id"]: el.attrib["Target"] for el in rels}

        for sheet in workbook.findall(".//a:sheets/a:sheet", NS):
            name = sheet.attrib["name"]
            rid = sheet.attrib[
                "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
            ]
            target = rel_map[rid]
            if not target.startswith("xl/"):
                target = "xl/" + target.lstrip("/")
            sheet_root = ET.fromstring(zf.read(target))
            rows: list[tuple[int, list[str | None]]] = []
            for row in sheet_root.findall(".//a:sheetData/a:row", NS):
                rdict: dict[int, str] = {}
                for cell in row.findall("a:c", NS):
                    ref = cell.attrib.get("r", "")
                    ctype = cell.attrib.get("t", "")
                    v_el = cell.find("a:v", NS)
                    is_el = cell.find("a:is", NS)
                    val: str | None = None
                    if ctype == "s" and v_el is not None and v_el.text is not None:
                        val = shared[int(v_el.text)]
                    elif ctype == "inlineStr" and is_el is not None:
                        val = "".join(
                            x.text or ""
                            for x in is_el.iter(
                                "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t"
                            )
                        )
                    elif v_el is not None and v_el.text is not None:
                        val = v_el.text
                    if val is not None:
                        rdict[col_idx(ref)] = val
                if rdict:
                    maxc = max(rdict.keys())
                    rows.append(
                        (int(row.attrib.get("r", 0)), [rdict.get(i) for i in range(maxc + 1)])
                    )
            result[name] = rows
    return result


def parse_area_and_city(address: str) -> tuple[str, str | None]:
    cleaned = re.sub(r"[.,\s]+$", "", address).strip()
    area = "Lainnya"
    for pattern, canonical in PROVINCE_ALIASES:
        if re.search(pattern, cleaned, re.IGNORECASE):
            area = canonical
            break

    city: str | None = None
    city_match = re.search(
        r"\b(Kota\s+Adm\.\s+[A-Za-z ]+|Kota\.?\s+[A-Za-z]+|Kab\.?\s+[A-Za-z ]+)\b",
        cleaned,
        re.IGNORECASE,
    )
    if city_match:
        city = re.sub(r"\s+", " ", city_match.group(1)).strip(" .,")
    else:
        for kw in [
            "Makassar",
            "Kendari",
            "Manado",
            "Palu",
            "Ambon",
            "Ternate",
            "Jayapura",
            "Gorontalo",
            "Jakarta Selatan",
            "Bekasi Selatan",
            "Tangerang",
            "Cirebon",
            "Bandung",
            "Surabaya",
        ]:
            if re.search(rf"\b{re.escape(kw)}\b", cleaned, re.IGNORECASE):
                city = kw
                break
    return area, city


def parse_year(tanggal: str, kontrak: str) -> str:
    match_tgl = re.search(r"\b(20\d{2})\b", tanggal)
    if match_tgl:
        return match_tgl.group(1)
    match_k = re.search(r"/\d{2}-(20\d{2})", kontrak)
    if match_k:
        return match_k.group(1)
    return "Lainnya"


def extract_mitra() -> dict:
    src = DATA_SOURCE / "DATA_MITRA.xlsx"
    sheets = parse_xlsx(src)
    rows = sheets["DATA MITRA"]
    records = []

    for rnum, row in rows:
        if rnum <= 2:
            continue

        def get(idx: int) -> str:
            return clean_text(row[idx]) if idx < len(row) else ""

        nama = get(0)
        if not nama:
            continue

        alamat = get(3)
        area, kota = parse_area_and_city(alamat)
        kontrak = get(4)
        tanggal_kontrak = get(5)
        tahun_kontrak = parse_year(tanggal_kontrak, kontrak)
        raw_status = get(28).upper()
        status = "Non Active" if "NON" in raw_status else "Active"

        amandemen = []
        for idx_amd, col in enumerate(range(6, 26, 2), start=1):
            nomor = get(col)
            tgl = get(col + 1)
            if nomor or tgl:
                amandemen.append({"ke": idx_amd, "nomor": nomor or "-", "tanggal": tgl or "-"})

        records.append(
            {
                "id": len(records) + 1,
                "nama": nama,
                "pimpinan": clean_nullable(get(1)),
                "jabatan": clean_nullable(get(2)),
                "alamat": alamat,
                "area": area,
                "kota": kota,
                "kontrak": kontrak,
                "tanggalKontrak": tanggal_kontrak,
                "tahunKontrak": tahun_kontrak,
                "jenisKontrak": "OSP_FO",
                "batchKontrak": f"OSP_FO - {tahun_kontrak}",
                "amandemen": amandemen,
                "klasifikasiSbujk": clean_nullable(get(26)),
                "masaAkhirSbujk": clean_nullable(get(27)),
                "status": status,
            }
        )

    areas = sorted({r["area"] for r in records})
    batches = sorted({r["batchKontrak"] for r in records})
    active_count = sum(1 for r in records if r["status"] == "Active")
    non_active_count = sum(1 for r in records if r["status"] == "Non Active")

    return {
        "meta": {
            "sourceFile": src.name,
            "sheetName": "DATA MITRA",
            "extractedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "total": len(records),
            "activeCount": active_count,
            "nonActiveCount": non_active_count,
            "areas": areas,
            "contractBatches": batches,
        },
        "items": records,
    }


def extract_khs() -> dict:
    src = DATA_SOURCE / "KONTRAK_HARGA_SATUAN_-_KHS.xlsx"
    workbook_sheets = parse_xlsx(src)
    output_sheets = []
    skipped_headers: dict[str, int] = {}

    for cfg in KHS_SHEET_CONFIGS:
        sname = cfg["sheet"]
        raw_rows = workbook_sheets.get(sname, [])
        items = []
        current_category = cfg["defaultJenis"]
        skipped = 0

        for rnum, row in raw_rows:
            if rnum < cfg["startRow"]:
                continue

            def get(col: int | None) -> str:
                if col is None or col >= len(row):
                    return ""
                return clean_text(row[col])

            designator = get(cfg["desCol"])
            uraian = get(cfg["uraianCol"])
            raw_satuan = get(cfg["satCol"])
            satuan = normalize_unit(raw_satuan)
            mat_des = clean_nullable(get(cfg["matDesCol"]))
            jasa_des = clean_nullable(get(cfg["jasaDesCol"]))
            qa = clean_nullable(get(cfg["qaCol"]))

            prices: dict[str, dict[str, int | None]] = {}
            has_any_price = False
            for p_idx, paket in enumerate(cfg["pakets"]):
                mat_col = cfg["priceStartCol"] + p_idx * 2
                jasa_col = mat_col + 1
                mat_val = parse_price(row[mat_col] if mat_col < len(row) else None)
                jasa_val = parse_price(row[jasa_col] if jasa_col < len(row) else None)
                if mat_val is not None or jasa_val is not None:
                    has_any_price = True
                prices[paket] = {"material": mat_val, "jasa": jasa_val}

            if not designator and not uraian:
                continue

            # Detect pure section headers (no unit and no numeric prices in any paket).
            if not satuan and not has_any_price:
                heading = uraian or designator
                if heading and len(heading) <= 160:
                    cleaned_heading = re.sub(r"\s+", " ", heading).strip().rstrip("-").strip()
                    cleaned_heading = cleaned_heading.replace("toi Fiber", "to Fiber")
                    if cleaned_heading.lower() == "kosong":
                        cleaned_heading = "Lainnya"
                    current_category = cleaned_heading
                skipped += 1
                continue

            jenis = get(cfg["jenisCol"]) if cfg["jenisCol"] is not None else ""
            if not jenis:
                jenis = current_category or cfg["defaultJenis"]

            items.append(
                {
                    "id": f"{sname}:{len(items) + 1}",
                    "designator": designator or mat_des or jasa_des or f"ITEM-{rnum}",
                    "designatorMaterial": mat_des,
                    "designatorJasa": jasa_des,
                    "uraian": re.sub(r"\n+", " ", uraian).strip() or designator,
                    "satuan": satuan or "-",
                    "jenis": jenis,
                    "kategori": current_category,
                    "qa": qa,
                    "prices": prices,
                }
            )

        skipped_headers[sname] = skipped
        jenis_list = sorted({it["jenis"] for it in items if it["jenis"]})
        satuan_list = sorted({it["satuan"] for it in items if it["satuan"] and it["satuan"] != "-"})
        output_sheets.append(
            {
                "id": sname,
                "label": cfg["label"],
                "shortLabel": cfg["shortLabel"],
                "pakets": cfg["pakets"],
                "total": len(items),
                "jenisList": jenis_list,
                "satuanList": satuan_list,
                "items": items,
            }
        )

    return {
        "meta": {
            "sourceFile": src.name,
            "extractedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "defaultSheet": "KHS MEI26",
            "defaultPaket": "Paket-9",
            "paketMeta": PAKET_META,
            "sheetCount": len(output_sheets),
            "skippedSectionRows": skipped_headers,
        },
        "sheets": output_sheets,
    }


PID_HEADERS = [
    "No",
    "Project ID",
    "Project ID SAP",
    "Nama Project",
    "Portofolio",
    "Nomor Kontrak",
    "Program",
    "Jenis Eksekusi",
    "PM",
    "Tanggal Mulai",
    "Tanggal Selesai",
    "Tipe Project",
    "Fase",
    "Customer",
    "Status Project",
]


def parse_excel_date(val: object) -> str:
    text = clean_text(val)
    if not text or text == "-":
        return ""
    if re.match(r"^\d{4}-\d{2}-\d{2}$", text):
        return text
    try:
        num = float(text)
        if 20000 <= num <= 80000:
            return (date(1899, 12, 30) + timedelta(days=int(round(num)))).isoformat()
    except ValueError:
        pass
    return text


def extract_pid() -> dict:
    src = DATA_SOURCE / "PID_SULBAGSEL.xlsx"
    sheets = parse_xlsx(src)
    sheet_name = next(iter(sheets.keys()))
    raw_rows = sheets[sheet_name]
    rows_out: list[list[str]] = []
    wbs_count = 0

    for rnum, row in raw_rows:
        if rnum <= 1:
            continue
        vals = [clean_text(row[c]) if c < len(row) else "" for c in range(len(PID_HEADERS))]
        if not any(vals[1:]):
            continue
        if not vals[0]:
            vals[0] = str(len(rows_out) + 1)
        vals[9] = parse_excel_date(vals[9])
        vals[10] = parse_excel_date(vals[10])
        if vals[2] and vals[2] != "-":
            wbs_count += 1
        rows_out.append(vals)

    return {
        "meta": {
            "sourceFile": src.name,
            "sheetName": sheet_name,
            "extractedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "total": len(rows_out),
            "wbsCount": wbs_count,
            "headers": PID_HEADERS,
        },
        "rows": rows_out,
    }


NAKER_CATEGORIES = [
    "Level OSM, HOREG, EVP",
    "Level GM, PMO",
    "Level MGR",
    "Tim WareHouse",
    "Tim Waspang TA",
    "Tim Waspang Mitra",
    "Staff Admin TA",
    "Staff Admin Mitra",
    "Tim Verifikator Area",
    "Tim Teknisi Lapangan",
]


def _classify_naker_category(section: str, jabatan_upper: str) -> str:
    if section == "pimpinan":
        if (
            jabatan_upper.startswith("OSM")
            or jabatan_upper.startswith("HEAD OF REGIONAL")
            or jabatan_upper.startswith("EVP AREA")
        ):
            return "Level OSM, HOREG, EVP"
        if jabatan_upper.startswith("GM ") or jabatan_upper.startswith("HEAD OF PMO"):
            return "Level GM, PMO"
        return "Level MGR"
    if section == "pengawas":
        if "WASPANG" in jabatan_upper:
            return "Tim Waspang TA"
        return "Level MGR"
    if section == "mgr":
        return "Level MGR"
    if section == "warehouse":
        return "Tim WareHouse"
    return "Level MGR"


def extract_naker() -> dict:
    src = DATA_SOURCE / "DATA_NAKER.xlsx"
    sheets = parse_xlsx(src)
    sheet_name = next(iter(sheets.keys()))
    raw_rows = sheets[sheet_name]

    section = "pimpinan"
    current_gm_start = ""
    current_gm_end = ""
    current_high_start = ""
    current_high_end = ""
    current_mgr_start = ""
    current_mgr_end = ""

    people_by_key: dict[str, dict] = {}
    role_dedupe_by_key: dict[str, set[tuple[str, str, str]]] = {}

    for rnum, row in raw_rows:
        if rnum <= 1:
            continue
        jabatan = clean_text(row[0]) if len(row) > 0 else ""
        if not jabatan:
            continue
        upper = jabatan.upper()

        # Detect section headers and skip them.
        if "JABATAN PIMPINAN" in upper:
            section = "pimpinan"
            continue
        if "JABATAN TIM PENGAWAS" in upper:
            section = "pengawas"
            continue
        if "JABATAN MGR" in upper:
            section = "mgr"
            continue
        if "JABATAN OFF GUDANG" in upper:
            section = "warehouse"
            continue

        nik = clean_text(row[1]) if len(row) > 1 else ""
        nama = clean_text(row[2]) if len(row) > 2 else ""
        if not nama:
            continue
        if nama.upper() in {"NAMA", "NAMA WASPANG", "JABATAN"}:
            continue

        raw_start = parse_excel_date(row[3]) if len(row) > 3 else ""
        raw_end = parse_excel_date(row[4]) if len(row) > 4 else ""

        start_d = raw_start
        end_d = raw_end
        if section == "pimpinan":
            if upper.startswith("GM "):
                if raw_start:
                    current_gm_start = raw_start
                    current_gm_end = raw_end
                start_d = raw_start or current_gm_start
                end_d = raw_end or current_gm_end
            elif (
                upper.startswith("OSM")
                or upper.startswith("HEAD OF REGIONAL")
                or upper.startswith("EVP AREA")
            ):
                if raw_start:
                    current_high_start = raw_start
                    current_high_end = raw_end
                start_d = raw_start or current_high_start
                end_d = raw_end or current_high_end
            elif "SHARED SERVICE" in upper:
                if raw_start:
                    current_mgr_start = raw_start
                    current_mgr_end = raw_end
                start_d = raw_start or current_mgr_start
                end_d = raw_end or current_mgr_end
            else:
                start_d = raw_start
                end_d = raw_end

        kategori = _classify_naker_category(section, upper)
        person_key = nik.strip() if nik.strip() else nama.upper()

        if person_key not in people_by_key:
            people_by_key[person_key] = {
                "id": f"naker-{len(people_by_key) + 1}",
                "nik": nik,
                "nama": nama,
                "instansi": "PT. Telkom Akses",
                "jabatanList": [],
            }
            role_dedupe_by_key[person_key] = set()

        dedupe_sig = (upper, start_d, end_d)
        if dedupe_sig in role_dedupe_by_key[person_key]:
            continue
        role_dedupe_by_key[person_key].add(dedupe_sig)

        role_idx = len(people_by_key[person_key]["jabatanList"]) + 1
        people_by_key[person_key]["jabatanList"].append(
            {
                "id": f"{people_by_key[person_key]['id']}-r{role_idx}",
                "jabatan": jabatan,
                "kategori": kategori,
                "startDate": start_d,
                "endDate": end_d,
            }
        )

    items = list(people_by_key.values())
    total_roles = 0
    for person in items:
        dated = [r for r in person["jabatanList"] if r["startDate"] or r["endDate"]]
        undated = [r for r in person["jabatanList"] if not (r["startDate"] or r["endDate"])]
        dated.sort(key=lambda r: (r["endDate"] or r["startDate"], r["startDate"]), reverse=True)
        person["jabatanList"] = dated + undated
        total_roles += len(person["jabatanList"])

    return {
        "meta": {
            "sourceFile": src.name,
            "sheetName": sheet_name,
            "extractedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "total": len(items),
            "totalRoles": total_roles,
            "categories": NAKER_CATEGORIES,
        },
        "items": items,
    }


SAP_AREA_MASTER = {
    "Makassar": {"paket": "Paket-9", "pgr": "T27", "plant": "7101"},
    "Pare-Pare": {"paket": "Paket-9", "pgr": "T27", "plant": "7107"},
    "Parepare": {"paket": "Paket-9", "pgr": "T27", "plant": "7107"},
    "Kendari": {"paket": "Paket-9", "pgr": "T27", "plant": "7115"},
    "Palu": {"paket": "Paket-9", "pgr": "T28", "plant": "7206"},
    "Gorontalo": {"paket": "Paket-8", "pgr": "T28", "plant": "7201"},
    "Manado": {"paket": "Paket-8", "pgr": "T28", "plant": "7212"},
    "Ambon": {"paket": "Paket-11", "pgr": "T29", "plant": "7301"},
    "Sorong": {"paket": "Paket-12", "pgr": "T29", "plant": "7308"},
    "Jayapura": {"paket": "Paket-12", "pgr": "T29", "plant": "7313"},
    "Ternate": {"paket": "Paket-11", "pgr": "T28", "plant": "7213"},
    "Bone": {"paket": "Paket-9", "pgr": "T27", "plant": "7101"},
}


def normalize_sap_key(designator: str) -> str:
    return clean_text(designator).rstrip("-").strip().upper()


def extract_sap() -> dict:
    sap_src = DATA_SOURCE / "DATA_SAP_&_WH.xlsx"
    wbs_src = DATA_SOURCE / "KLASIFIKASI_WBS.xlsx"

    sap_sheets = parse_xlsx(sap_src)
    wbs_sheets = parse_xlsx(wbs_src)

    sap_mapping: list[dict] = []
    for rnum, row in sap_sheets.get("SAP", []):
        if rnum < 2:
            continue
        khs_des = clean_text(row[1]) if len(row) > 1 else ""
        sap_id = clean_text(row[2]) if len(row) > 2 else ""
        if not khs_des or not sap_id or khs_des.upper() == "DESIGNATOR KHS":
            continue
        no_raw = clean_text(row[0]) if len(row) > 0 else ""
        sap_mapping.append(
            {
                "no": int(float(no_raw)) if no_raw.replace(".", "", 1).isdigit() else len(sap_mapping) + 1,
                "designatorKhs": khs_des,
                "normalizedKey": normalize_sap_key(khs_des),
                "sapId": sap_id,
            }
        )

    alista_mapping: list[dict] = []
    for rnum, row in sap_sheets.get("ALISTA", []):
        if rnum < 2:
            continue
        alista = clean_text(row[1]) if len(row) > 1 else ""
        telkom = clean_text(row[2]) if len(row) > 2 else ""
        khs_mitra = clean_text(row[3]) if len(row) > 3 else ""
        alista_lookup = clean_text(row[4]) if len(row) > 4 else ""
        satuan = normalize_unit(clean_text(row[5]) if len(row) > 5 else "")
        if (not alista and not telkom and not khs_mitra) or alista.upper() == "ALISTA":
            continue
        alista_mapping.append(
            {
                "alista": alista,
                "telkom": telkom,
                "khsMitra": khs_mitra,
                "alistaLookup": alista_lookup,
                "satuan": satuan or "-",
            }
        )

    icpp_map: dict[str, str] = {}
    non_icpp_map: dict[str, str] = {}
    branch_codes: dict[str, str] = {}

    wbs_rows = next(iter(wbs_sheets.values()), [])
    for rnum, row in wbs_rows:
        if rnum < 2:
            continue
        # Left summary table (cols A-C): WBS code, job type, ICPP/NOK ICPP label.
        code_a = clean_text(row[0]).upper() if len(row) > 0 else ""
        jenis_a = clean_text(row[1]) if len(row) > 1 else ""
        ket_a = clean_text(row[2]).upper() if len(row) > 2 else ""
        if code_a and re.match(r"^[A-Z]{2}\d{2}$", code_a):
            if ket_a == "ICPP":
                icpp_map.setdefault(code_a, jenis_a)
            elif ket_a in {"NOK ICPP", "NON ICPP"}:
                non_icpp_map.setdefault(code_a, jenis_a)

        # Canonical ICPP block (cols G-H) and NON ICPP block (cols K-L).
        icpp_code = clean_text(row[6]).upper() if len(row) > 6 else ""
        icpp_label = clean_text(row[7]) if len(row) > 7 else ""
        if icpp_code and re.match(r"^[A-Z]{2}\d{2}$", icpp_code):
            icpp_map[icpp_code] = icpp_label or icpp_map.get(icpp_code, icpp_code)

        non_code = clean_text(row[10]).upper() if len(row) > 10 else ""
        non_label = clean_text(row[11]) if len(row) > 11 else ""
        if non_code and re.match(r"^[A-Z]{2}\d{2}$", non_code):
            non_icpp_map[non_code] = non_label or non_icpp_map.get(non_code, non_code)

        # Branch code lookup (cols N-O).
        b_code = clean_text(row[13]) if len(row) > 13 else ""
        b_name = clean_text(row[14]) if len(row) > 14 else ""
        if b_code and b_name:
            branch_codes[b_code] = b_name

    return {
        "meta": {
            "sourceFiles": [sap_src.name, wbs_src.name, "pr_sap_spec.md"],
            "extractedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "sapCount": len(sap_mapping),
            "alistaCount": len(alista_mapping),
            "icppCount": len(icpp_map),
            "nonIcppCount": len(non_icpp_map),
        },
        "sapMapping": sap_mapping,
        "alistaMapping": alista_mapping,
        "wbsClassification": {
            "icpp": icpp_map,
            "nonIcpp": non_icpp_map,
            "branchCodes": branch_codes,
        },
        "areaMaster": SAP_AREA_MASTER,
    }


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    mitra_data = extract_mitra()
    khs_data = extract_khs()
    pid_data = extract_pid()
    naker_data = extract_naker()
    sap_data = extract_sap()

    mitra_path = OUT_DIR / "mitra.json"
    khs_path = OUT_DIR / "khs.json"
    pid_path = OUT_DIR / "pid.json"
    naker_path = OUT_DIR / "naker.json"
    sap_path = OUT_DIR / "sap.json"

    mitra_path.write_text(json.dumps(mitra_data, ensure_ascii=False, indent=2), encoding="utf-8")
    khs_path.write_text(json.dumps(khs_data, ensure_ascii=False), encoding="utf-8")
    pid_path.write_text(json.dumps(pid_data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    naker_path.write_text(json.dumps(naker_data, ensure_ascii=False, indent=2), encoding="utf-8")
    sap_path.write_text(json.dumps(sap_data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    print(
        f"mitra.json: {mitra_data['meta']['total']} records "
        f"(Active={mitra_data['meta']['activeCount']}, Non Active={mitra_data['meta']['nonActiveCount']}, "
        f"Areas={len(mitra_data['meta']['areas'])})"
    )
    for sh in khs_data["sheets"]:
        print(
            f"khs.json [{sh['id']}]: {sh['total']} items, "
            f"pakets={sh['pakets']}, jenis={len(sh['jenisList'])}, satuan={len(sh['satuanList'])}, "
            f"skippedSections={khs_data['meta']['skippedSectionRows'][sh['id']]}"
        )
    print(
        f"pid.json [{pid_data['meta']['sheetName']}]: {pid_data['meta']['total']} records "
        f"({pid_data['meta']['wbsCount']} WBS)"
    )
    print(
        f"naker.json [{naker_data['meta']['sheetName']}]: "
        f"{naker_data['meta']['total']} personel ({naker_data['meta']['totalRoles']} jabatan)"
    )
    print(
        f"sap.json: {sap_data['meta']['sapCount']} SAP mappings, "
        f"{sap_data['meta']['alistaCount']} ALISTA rows, "
        f"ICPP={sap_data['meta']['icppCount']}, NON_ICPP={sap_data['meta']['nonIcppCount']}"
    )


if __name__ == "__main__":
    main()
