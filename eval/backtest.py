"""How far last year's night sales miss this year's, on Seoul district data.

Run from data-build/raw after downloading the sales files (OA-15572) for 2023, 2024 and 2025.
Column names in the files are Korean: 상권_코드 district, 서비스_업종_코드 trade, 시간대_21~24_매출_금액 sales 21:00-24:00.
"""
import csv, json, pathlib, statistics

ROOT = pathlib.Path(__file__).resolve().parents[1]


def night_sales(year):
    cells = {}
    with open(ROOT / f"data-build/raw/sales_{year}.csv", encoding="cp949", newline="") as f:
        for r in csv.DictReader(f):
            if r["기준_년분기_코드"] == f"{year}4" and r["서비스_업종_코드"].startswith("CS1"):
                cells[r["상권_코드"], r["서비스_업종_코드"]] = float(r["시간대_21~24_매출_금액"] or 0)
    return cells


def ratios(before, after):
    return sorted(after[k] / v for k, v in before.items() if v >= 1e8 and after.get(k, 0) > 0)


y23, y24, y25 = night_sales(2023), night_sales(2024), night_sales(2025)
fit, test = ratios(y23, y24), ratios(y24, y25)
low = round(fit[len(fit) // 10], 2)
bins = [0] * 20
for r in test:
    bins[min(19, int(r * 10))] += 1
out = {
    "low": low,
    "fitCells": len(fit),
    "testCells": len(test),
    "testAtOrAbove": round(sum(r >= low for r in test) / len(test), 3),
    "medianError": round(statistics.median(abs(1 / r - 1) for r in test), 3),
    "bins": bins,
}
(ROOT / "eval/backtest.json").write_text(json.dumps(out))
print(out)
