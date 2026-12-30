#!/usr/bin/env python3
"""Build the bundled scheduled-airport index from an OurAirports CSV snapshot."""

import csv
import json
import sys
from collections import defaultdict
from pathlib import Path


def number(value):
    try:
        return float(value) if value else None
    except ValueError:
        return None


def main(source):
    source = Path(source)
    runways = defaultdict(list)
    with (source / "runways.csv").open(newline="", encoding="utf-8") as file:
        for row in csv.DictReader(file):
            if row["closed"] != "0":
                continue
            le = [number(row["le_latitude_deg"]), number(row["le_longitude_deg"])]
            he = [number(row["he_latitude_deg"]), number(row["he_longitude_deg"])]
            if None in le or None in he:
                continue
            runways[row["airport_ref"]].append(
                {
                    "ident": row["le_ident"] or "",
                    "opposite": row["he_ident"] or "",
                    "lengthFt": number(row["length_ft"]),
                    "widthFt": number(row["width_ft"]),
                    "surface": row["surface"] or "",
                    "lighted": row["lighted"] == "1",
                    "le": le,
                    "he": he,
                    "headingTrue": number(row["le_heading_degT"]),
                }
            )

    airports = []
    with (source / "airports.csv").open(newline="", encoding="utf-8") as file:
        for row in csv.DictReader(file):
            if (
                row["type"] not in {"large_airport", "medium_airport", "small_airport"}
                or row["scheduled_service"] != "yes"
                or not row["icao_code"]
                or not runways.get(row["id"])
            ):
                continue
            airports.append(
                {
                    "icao": row["icao_code"],
                    "iata": row["iata_code"] or "",
                    "ident": row["ident"],
                    "name": row["name"],
                    "municipality": row["municipality"] or "",
                    "country": row["iso_country"],
                    "region": row["iso_region"],
                    "continent": row["continent"],
                    "type": row["type"].replace("_airport", ""),
                    "lat": number(row["latitude_deg"]),
                    "lon": number(row["longitude_deg"]),
                    "elevationFt": number(row["elevation_ft"]),
                    "runways": sorted(
                        runways[row["id"]],
                        key=lambda runway: runway["lengthFt"] or 0,
                        reverse=True,
                    ),
                }
            )
    airports.sort(key=lambda airport: (airport["continent"], airport["icao"]))
    output = Path(__file__).resolve().parents[1] / "assets/world/airports.json"
    output.write_text(
        json.dumps(
            {
                "source": "OurAirports scheduled-service airports with active runway ends",
                "count": len(airports),
                "airports": airports,
            },
            separators=(",", ":"),
            ensure_ascii=False,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"Wrote {len(airports)} airports to {output}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: build-airports.py PATH_TO_OURAIRPORTS_CSV_DIRECTORY")
    main(sys.argv[1])
