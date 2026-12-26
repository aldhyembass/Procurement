# PR.SAP.SPEC — Spesifikasi & SOP Generator Draft Purchase Requisition (PR) SAP

Dokumen ini adalah *Single Source of Truth* untuk mengimplementasikan generator **Draft PR SAP** berdasarkan alur kerja workbook `OSP DRAFT KTI 2026 9.0 - Anca test.xlsx` (sheet `TABLE MAPPING`, `HELPER PR`, dan `DRAFT PR SAP`) dengan aturan bisnis final yang telah disepakati.

---

## 1. Tujuan & Ringkasan Pipeline

Mengubah data penetapan BOQ per lokasi (*List of Project* / **LOP**) dari format matriks 2 dimensi menjadi daftar baris **Purchase Requisition (PR)** yang rapat (tanpa baris kosong) dan siap unggah ke SAP, lengkap dengan pemisahan porsi **Jasa** dan **Material**, pencocokan kode material SAP, serta pembentukan atribut standar SAP.

Alur pemrosesan:
1. **Extract**: Baca parameter global (`FORM PO`, `CORE`), kamus kode material (`TABLE MAPPING`), dan matriks BOQ per lokasi (`31. LAMPIRAN PENETAPAN`).
2. **Transform (`HELPER PR` logic)**: Iterasi per lokasi aktif → klasifikasi item BOQ → bentuk baris `SERVICE` → bentuk baris material sesuai mode `ICPP` / `NOK ICPP`.
3. **Load (`DRAFT PR SAP` output)**: Padatkan baris aktif, beri nomor item kelipatan 10, lengkapi atribut SAP (`Plant`, `PGR`, `PORG`, `Delivery Date`, `WBS` suffix), dan hitung `Total`.

---

## 2. SOP & Aturan Bisnis (Source of Truth)

Proses dijalankan secara berurutan **per lokasi aktif** (dari lokasi ke-1 hingga lokasi terakhir yang memiliki nama LOP). Lokasi tanpa nama LOP dilewati (*skip*).

### Tahap A — Klasifikasi Item BOQ
1. Periksa setiap item *Designator KHS* pada BOQ lokasi tersebut.
2. **Aturan Material**: Material yang memiliki **harga satuan material** (*checked* di BOQ, bernilai `> 0`) termasuk **MATERIAL**. Selain itu dikategorikan sebagai **NON-MATERIAL** (jasa/instalasi).
3. Item dengan volume (`BOQ QTY`) bernilai `<= 0` atau kosong tidak diproses menjadi baris material.

### Tahap B — Pembentukan Baris Jasa (Wajib per Lokasi Aktif)
Untuk setiap lokasi aktif, selalu buat **1 baris `SERVICE`** di urutan pertama lokasi tersebut:
- **Material (SAP ID)**: Kosong (`""`).
- **Short Text**: Nama LOP (telah dibersihkan dari spasi/tab berlebih).
- **QTY**: `1`.
- **Unit**: `"PKT"`.
- **Material Group**: `"P002"`.
- **Harga Satuan**: `SERVICE TOTAL` lokasi tersebut.
- **WBS**: `WBS_Dasar + "-01-02-01"`.

### Tahap C — Pembentukan Baris Material (Berdasarkan Status ICPP)

#### Kondisi 1: Status Proyek = `NOK ICPP` (atau selain `"ICPP"`) — Mode Paket (`MATERIAL BUNDLE`)
- Seluruh item material pada lokasi tersebut **tidak dirinci per kode barang**.
- Jika lokasi memiliki minimal 1 item `MATERIAL` dengan `BOQ QTY > 0`, buat **tepat 1 baris `MATERIAL BUNDLE`**:
  - **Material (SAP ID)**: Kosong (`""`).
  - **Short Text**: Nama LOP.
  - **QTY**: `1`.
  - **Unit**: `"PKT"`.
  - **Material Group**: `"P001"`.
  - **Harga Satuan**: `MATERIAL TOTAL` lokasi tersebut.
  - **WBS**: `WBS_Dasar + "-01-01-02"`.
- Jika tidak ada item `MATERIAL` dengan `BOQ QTY > 0`, tidak perlu membuat baris material.

#### Kondisi 2: Status Proyek = `ICPP` — Mode Rinci (`MATERIAL`) + Paket Fallback (`MATERIAL FALLBACK`)
Iterasi setiap item `MATERIAL` pada lokasi tersebut yang memiliki `BOQ QTY > 0` sesuai urutan baris BOQ, lalu lakukan pencocokan ke `TABLE MAPPING` dengan kunci yang telah dinormalisasi (`strip` spasi dan hapus tanda `"-"` di akhir jika ada):

- **Jika ditemukan di `TABLE MAPPING` (`FOUND`)** → Buat **1 baris `MATERIAL`** untuk item tersebut:
  - **Designator KHS** *(kolom bantu)*: Designator KHS asli dari BOQ.
  - **Material (SAP ID)**: Nilai `ID BARANG (SAP)` dari `TABLE MAPPING`.
  - **Short Text**: Kosong (`""`, karena SAP menarik deskripsi dari Master Material).
  - **QTY**: `BOQ QTY` item tersebut.
  - **Unit**: Kosong (`""`, karena SAP menarik UoM dari Master Material).
  - **Material Group**: `"P001"`.
  - **Harga Satuan**: `MATERIAL PRICE` item tersebut.
  - **WBS**: `WBS_Dasar + "-01-01-02"`.

- **Jika tidak ditemukan di `TABLE MAPPING` (`NOT FOUND`)** → Jangan buat baris per item. Kumpulkan seluruh item `NOT FOUND` (dengan `BOQ QTY > 0`) di lokasi tersebut, hitung total nilainya (`SUM(BOQ QTY × MATERIAL PRICE)`), lalu buat **maksimal 1 baris `MATERIAL FALLBACK`** (ditempatkan pada posisi kemunculan pertama item `NOT FOUND` di lokasi tersebut):
  - **Material (SAP ID)**: Kosong (`""`).
  - **Short Text**: Nama LOP.
  - **QTY**: `1`.
  - **Unit**: `"PKT"`.
  - **Material Group**: `"P001"`.
  - **Harga Satuan**: Total nilai seluruh item material `NOT FOUND` di lokasi tersebut.
  - **WBS**: `WBS_Dasar + "-01-01-02"`.

### Tahap D — Finalisasi & Enrichment Draft PR SAP
Rapatkan semua baris yang terbentuk (hilangkan baris kosong) dan lengkapi atribut standar SAP:
- **Item / Line**: Nomor urut kelipatan 10 (`10, 20, 30, 40, ...`).
- **Account Assignment (`A`)**: `"P"` (*Project*).
- **Item Category (`I`)**: Kosong (`""`).
- **Delivery Date**: Tanggal pengiriman proyek format teks `DD.MM.YYYY`.
- **Plant**: Lookup berdasarkan `Area` pada tabel `CORE`.
- **PGR (Purchasing Group)**: Lookup berdasarkan `Area` pada tabel `CORE`.
- **Requistioner**: Kosong (`""`, input manual).
- **PORG (Purchasing Organization)**: `"TA01"`.
- **Total**: `QTY × Harga Satuan`.

---

## 3. Kontrak Data (Input & Output Schema)

### 3.1 Input Sources (Referensi Workbook Excel)

| Sumber | Sheet | Koordinat / Range | Field / Makna | Tipe Data |
| :--- | :--- | :--- | :--- | :--- |
| Parameter Global | `FORM PO` | `E5` (dari `CORE!BI1`) | `ICPP_STATUS` (`"ICPP"` atau `"NOK ICPP"`) | String |
| Parameter Global | `FORM PO` | `D70` (dari `CORE!BI4`) | `AREA` (mis. `"Makassar"`) | String |
| Parameter Global | `FORM PO` | `D78` | `DELIVERY_DATE` (format `DD.MM.YYYY`, mis. `"10.01.2026"`) | String |
| Master Area | `CORE` | `H1:K11` | Mapping `Area` → `Paket`, `PGR`, `Plant` | Table |
| Kamus Material | `TABLE MAPPING` | `B3:C225` | `B` = `DESIGNATOR KHS`, `C` = `ID BARANG (SAP)` | Key-Value Map |
| Master Lokasi | `31. LAMPIRAN PENETAPAN` | `G6:BD6` (maks 50 kol) | `LOP` (Nama Lokasi) | String |
| Master Lokasi | `31. LAMPIRAN PENETAPAN` | `G9:BD9` | `WBS` (WBS Dasar per lokasi) | String |
| Master Lokasi | `31. LAMPIRAN PENETAPAN` | `G89:BD89` | `MATERIAL_TOTAL` per lokasi | Number |
| Master Lokasi | `31. LAMPIRAN PENETAPAN` | `G90:BD90` | `SERVICE_TOTAL` per lokasi | Number |
| Matriks BOQ | `31. LAMPIRAN PENETAPAN` | `B13:B87` (75 baris) | `DESIGNATOR` (Designator KHS) | String |
| Matriks BOQ | `31. LAMPIRAN PENETAPAN` | `E13:E87` | `MATERIAL_PRICE` (Harga Satuan Material) | Number |
| Matriks BOQ | `31. LAMPIRAN PENETAPAN` | `F13:F87` | `SERVICE_PRICE` (Harga Satuan Jasa) | Number |
| Matriks BOQ | `31. LAMPIRAN PENETAPAN` | `G13:BD87` (75 × 50) | `BOQ_QTY` (Volume per designator per lokasi) | Number |

### 3.2 Master Tabel Area (`CORE!H1:K11`)

| Area (`H`) | Paket (`I`) | PGR (`J`) | Plant (`K`) |
| :--- | :--- | :--- | :--- |
| Makassar | Paket 9 | T27 | 7101 |
| Pare-Pare | Paket 9 | T27 | 7107 |
| Kendari | Paket 9 | T27 | 7115 |
| Palu | Paket 9 | T28 | 7206 |
| Gorontalo | Paket 8 | T28 | 7201 |
| Manado | Paket 8 | T28 | 7212 |
| Ambon | Paket 11 | T29 | 7301 |
| Sorong | Paket 12 | T29 | 7308 |
| Jayapura | Paket 12 | T29 | 7313 |
| Ternate | Paket 11 | T28 | 7213 |
| Bone | Paket 9 | T27 | 7101 |

### 3.3 Output Schema (`DRAFT PR SAP`)

| Kolom Excel | Header | Field Key | Tipe | Aturan Pengisian |
| :--- | :--- | :--- | :--- | :--- |
| `A` | `HELPER RO` | `helper_row_index` | Int (opsional) | Indeks baris sumber (hanya untuk jejak audit Excel) |
| `B` | `DESIGNATOR KHS` | `designator_khs` | String | Diisi hanya jika tipe baris = `MATERIAL`; selain itu `""` |
| `D` | `Item / Line` | `item_line` | Int | `10, 20, 30, ...` (`row_number * 10`) |
| `E` | `A` | `account_assignment` | String | Konstan `"P"` |
| `F` | `I` | `item_category` | String | Kosong `""` |
| `G` | `Material` | `material_sap_id` | String | ID Barang SAP (jika `MATERIAL`); selain itu `""` |
| `H` | `Short Text` | `short_text` | String | Nama LOP (jika `SERVICE` / `MATERIAL FALLBACK` / `MATERIAL BUNDLE`); `""` jika `MATERIAL` |
| `I` | `QTY` | `qty` | Number | `1` (paket/jasa) atau `BOQ_QTY` (`MATERIAL`) |
| `J` | `Unit` | `unit` | String | `"PKT"` (paket/jasa) atau `""` (`MATERIAL`) |
| `K` | `Delivery Date` | `delivery_date` | String | Dari `FORM PO!D78` (`DD.MM.YYYY`) |
| `L` | `Material Group` | `material_group` | String | `"P002"` (`SERVICE`) atau `"P001"` (semua jenis material) |
| `M` | `Plant` | `plant` | String/Int | Lookup `AREA` di `CORE` kolom `K` |
| `N` | `PGR` | `pgr` | String | Lookup `AREA` di `CORE` kolom `J` |
| `O` | `Requistioner` | `requisitioner` | String | Kosong `""` (input manual) |
| `P` | `PORG` | `porg` | String | Konstan `"TA01"` |
| `Q` | `Harga Satuan` | `unit_price` | Number | `SERVICE_TOTAL`, `MATERIAL_PRICE`, `NOT_FOUND_TOTAL`, atau `MATERIAL_TOTAL` |
| `R` | `WBS` | `wbs` | String | `WBS_Dasar + "-01-02-01"` (`P002`) atau `WBS_Dasar + "-01-01-02"` (`P001`) |
| `S` | `Total` | `total` | Number | `qty * unit_price` |

---

## 4. Pseudocode Deterministik

```python
def normalize_designator(designator: str) -> str:
    """Bersihkan spasi/tab dan buang tanda '-' penanda material di akhir."""
    return designator.strip().rstrip("-").strip()

def clean_text(text: str) -> str:
    """Bersihkan spasi dan karakter tab berlebih pada nama LOP / WBS."""
    return " ".join(text.replace("\t", " ").split())

def generate_draft_pr_sap(
    locations: list[dict],          # [{lop, wbs, material_total, service_total, boq_items: [{designator, qty, material_price}]}]
    icpp_status: str,               # "ICPP" atau "NOK ICPP"
    area: str,                      # mis. "Makassar"
    delivery_date: str,             # format "DD.MM.YYYY"
    area_master: dict[str, dict],   # {area: {plant, pgr}}
    table_mapping: dict[str, str],  # {normalized_designator_khs: sap_material_id}
) -> list[dict]:
    if area not in area_master:
        raise ValueError(f"Area '{area}' tidak ditemukan di master CORE.")

    plant = area_master[area]["plant"]
    pgr = area_master[area]["pgr"]
    is_icpp = icpp_status.strip().upper() == "ICPP"

    # Normalisasi keys table_mapping sekali di awal
    sap_map = {normalize_designator(k): v.strip() for k, v in table_mapping.items() if k and v}

    raw_rows = []

    for loc in locations:
        lop = clean_text(loc.get("lop") or "")
        if not lop:
            continue  # Skip lokasi kosong

        wbs_base = clean_text(loc["wbs"])
        service_total = loc.get("service_total") or 0
        material_total = loc.get("material_total") or 0

        # Tahap B: Wajib 1 baris SERVICE per lokasi aktif
        raw_rows.append({
            "pr_type": "SERVICE",
            "designator_khs": "",
            "material_sap_id": "",
            "short_text": lop,
            "qty": 1,
            "unit": "PKT",
            "material_group": "P002",
            "unit_price": service_total,
            "wbs": f"{wbs_base}-01-02-01",
        })

        # Tahap A: Filter item MATERIAL (punya harga satuan material > 0 DAN qty > 0)
        material_items = [
            item for item in loc.get("boq_items", [])
            if (item.get("material_price") or 0) > 0 and (item.get("qty") or 0) > 0
        ]

        if not material_items:
            continue

        # Tahap C: Branching ICPP vs NOK ICPP
        if not is_icpp:
            # Kondisi 1: NOK ICPP -> 1 baris MATERIAL BUNDLE
            raw_rows.append({
                "pr_type": "MATERIAL BUNDLE",
                "designator_khs": "",
                "material_sap_id": "",
                "short_text": lop,
                "qty": 1,
                "unit": "PKT",
                "material_group": "P001",
                "unit_price": material_total,
                "wbs": f"{wbs_base}-01-01-02",
            })
        else:
            # Kondisi 2: ICPP -> Itemized untuk FOUND + maks 1 MATERIAL FALLBACK untuk semua NOT FOUND
            not_found_total = sum(
                item["qty"] * item["material_price"]
                for item in material_items
                if normalize_designator(item["designator"]) not in sap_map
            )
            fallback_emitted = False

            for item in material_items:
                norm_key = normalize_designator(item["designator"])
                sap_id = sap_map.get(norm_key)

                if sap_id:
                    raw_rows.append({
                        "pr_type": "MATERIAL",
                        "designator_khs": item["designator"].strip(),
                        "material_sap_id": sap_id,
                        "short_text": "",
                        "qty": item["qty"],
                        "unit": "",
                        "material_group": "P001",
                        "unit_price": item["material_price"],
                        "wbs": f"{wbs_base}-01-01-02",
                    })
                elif not fallback_emitted:
                    raw_rows.append({
                        "pr_type": "MATERIAL FALLBACK",
                        "designator_khs": "",
                        "material_sap_id": "",
                        "short_text": lop,
                        "qty": 1,
                        "unit": "PKT",
                        "material_group": "P001",
                        "unit_price": not_found_total,
                        "wbs": f"{wbs_base}-01-01-02",
                    })
                    fallback_emitted = True

    # Tahap D: Penomoran Line & Enrichment SAP
    output = []
    for idx, row in enumerate(raw_rows, start=1):
        output.append({
            "designator_khs": row["designator_khs"],
            "item_line": idx * 10,
            "account_assignment": "P",
            "item_category": "",
            "material_sap_id": row["material_sap_id"],
            "short_text": row["short_text"],
            "qty": row["qty"],
            "unit": row["unit"],
            "delivery_date": delivery_date,
            "material_group": row["material_group"],
            "plant": plant,
            "pgr": pgr,
            "requisitioner": "",
            "porg": "TA01",
            "unit_price": row["unit_price"],
            "wbs": row["wbs"],
            "total": row["qty"] * row["unit_price"],
        })

    return output
```

---

## 5. Keputusan Edge Cases & Perbaikan dari Workbook Asli (Overrides)

Implementasi kode **wajib** menerapkan 5 keputusan berikut (sebagai perbaikan dari keterbatasan formula Excel lama):

1. **Klasifikasi Material Berbasis Harga Satuan (Override Aturan Excel)**:
   - Di Excel lama, kolom `M` memakai `RIGHT(TRIM(L),1)="-"`.
   - Di sistem baru, item dikategorikan `MATERIAL` **berdasarkan `material_price > 0`** (checked di BOQ), sesuai SOP Tahap A.
2. **Perbaikan Bug Lookup Trailing `"-"` ke `TABLE MAPPING`**:
   - Di Excel lama, `VLOOKUP` mencocokkan string mentah berakhiran `"-"` (mis. `TC-02-ODC-`) ke `TABLE MAPPING` yang tidak memiliki `"-"` (mis. `TC-02-ODC`), sehingga selalu `NOT FOUND`.
   - Di sistem baru, wajib gunakan `normalize_designator()` (membuang `"-"` di akhir dan spasi) saat mencocokkan ke `TABLE MAPPING`.
3. **Sanitasi Teks Nama LOP**:
   - Sumber Excel memiliki trailing space dan tab (`"BLK107 TBG PATTIROANG "`, `"WTP095 DMT ULO TELLUSIATINGE\t"`). Wajib dibersihkan dengan `clean_text()` agar bersih untuk upload SAP.
4. **Tidak Menghasilkan Baris Kosong / Angka `0` Semu**:
   - Di Excel lama, kolom `S` (`Total`) menghasilkan `0` pada baris kosong 11–3802. Di sistem baru, output hanya berisi baris PR yang benar-benar aktif.
5. **Rekonsiliasi Total Material (`MATERIAL BUNDLE`)**:
   - Pada mode `NOK ICPP`, `unit_price` mengambil `MATERIAL_TOTAL` lokasi (`G89:BD89`). Disarankan menambahkan validasi/warning jika `MATERIAL_TOTAL != SUM(qty * material_price)` dari item material lokasi tersebut (pada data contoh workbook, selisihnya = `0` untuk keempat lokasi).

---

## 6. Golden Test Cases (Data Terverifikasi untuk Unit Test)

Parameter global untuk kedua skenario:
- `AREA` = `"Makassar"` → `Plant` = `7101`, `PGR` = `T27`, `PORG` = `"TA01"`
- `DELIVERY_DATE` = `"10.01.2026"`
- Kamus `TABLE MAPPING` relevan: `TC-02-ODC` → `RP-GM-1.25`, `AC-OF-SM-48D` → `AC-OF-SM-48D`, `PP-OF-OUT` → *(tidak ada)*.

### Test Case A — Mode `NOK ICPP` (4 Lokasi Aktif → Expected 8 Baris)

| Line | A | Material | Short Text | QTY | Unit | Mat. Grp | Harga Satuan | WBS | Total |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 10 | P | | BLK107 TBG PATTIROANG | 1 | PKT | P002 | 3599886650 | 25KT32R752-0010-01-02-01 | 3599886650 |
| 20 | P | | BLK107 TBG PATTIROANG | 1 | PKT | P001 | 622220 | 25KT32R752-0010-01-01-02 | 622220 |
| 30 | P | | BLK153 LOLISANG | 1 | PKT | P002 | 82696690 | 25KT32R752-0009-01-02-01 | 82696690 |
| 40 | P | | BLK153 LOLISANG | 1 | PKT | P001 | 622220 | 25KT32R752-0009-01-01-02 | 622220 |
| 50 | P | | WTP143 TBG WAEMPUBBU | 1 | PKT | P002 | 11484600 | 25KT32R752-0008-01-02-01 | 11484600 |
| 60 | P | | WTP143 TBG WAEMPUBBU | 1 | PKT | P001 | 12926520 | 25KT32R752-0008-01-01-02 | 12926520 |
| 70 | P | | WTP095 DMT ULO TELLUSIATINGE | 1 | PKT | P002 | 11027620 | 25KT32R752-0007-01-02-01 | 11027620 |
| 80 | P | | WTP095 DMT ULO TELLUSIATINGE | 1 | PKT | P001 | 622220 | 25KT32R752-0007-01-01-02 | 622220 |

### Test Case B — Mode `ICPP` (Lokasi `WTP143 TBG WAEMPUBBU` → Expected 4 Baris)

Input BOQ Material (`material_price > 0` & `qty > 0`):
1. `TC-02-ODC-`: `qty = 2`, `material_price = 238100` (`FOUND` → `RP-GM-1.25`)
2. `PP-OF-OUT-`: `qty = 12`, `material_price = 20860` (`NOT FOUND`)
3. `AC-OF-SM-48D-`: `qty = 500`, `material_price = 24400` (`FOUND` → `AC-OF-SM-48D`)

Expected Output:

| Line | A | Designator KHS | Material | Short Text | QTY | Unit | Mat. Grp | Harga Satuan | WBS | Total |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 10 | P | | | WTP143 TBG WAEMPUBBU | 1 | PKT | P002 | 11484600 | 25KT32R752-0008-01-02-01 | 11484600 |
| 20 | P | TC-02-ODC- | RP-GM-1.25 | | 2 | | P001 | 238100 | 25KT32R752-0008-01-01-02 | 476200 |
| 30 | P | | | WTP143 TBG WAEMPUBBU | 1 | PKT | P001 | 250320 | 25KT32R752-0008-01-01-02 | 250320 |
| 40 | P | AC-OF-SM-48D- | AC-OF-SM-48D | | 500 | | P001 | 24400 | 25KT32R752-0008-01-01-02 | 12200000 |

- **Assertion Rekonsiliasi**: `SUM(Total baris P001) = 476200 + 250320 + 12200000 = 12926520` (cocok 100% dengan `MATERIAL_TOTAL` lokasi).

---

## 7. Prompt Starter untuk Antigravity

Simpan file ini di root folder proyek sebagai `PR.SAP.SPEC.md`, lalu gunakan prompt berikut di Antigravity:

> Baca `@PR.SAP.SPEC.md` sebagai spesifikasi utama. Implementasikan modul generator `DRAFT PR SAP` sesuai SOP, Kontrak Data, Pseudocode, dan seluruh Business Rule Overrides di dalamnya. Buat unit test otomatis berdasarkan **Test Case A (`NOK ICPP`)** dan **Test Case B (`ICPP`)**, lalu jalankan test sampai semua assertion lulus 100%.
