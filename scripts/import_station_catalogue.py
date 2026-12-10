#!/usr/bin/env python3
"""Build a repeatable Supabase station-catalogue migration from official feeds."""

import argparse
import csv
import json
import math
import re
import subprocess
import sys
import unicodedata
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path


NAPTAN_NS = "{http://www.naptan.org.uk/}"
NATIONAL_RAIL_NS = "{http://nationalrail.co.uk/xml/station}"
NAPTAN_STATION_TYPES = {"RLY", "TMU", "MET"}
LOCALITY_URL = "https://naptan.api.dft.gov.uk/v1/nptg/localities"
NAPTAN_XML_URL = "https://naptan.api.dft.gov.uk/v1/access-nodes?dataFormat=xml"
NATIONAL_RAIL_XML_URL = "https://internal.nationalrail.co.uk/xml/4.0/stations.xml"


def normalize(value):
    value = unicodedata.normalize("NFKD", value or "")
    value = "".join(char for char in value if not unicodedata.combining(char))
    return re.sub(r"[^a-z0-9]", "", value.lower())


def station_match_key(value):
    name = re.sub(r"\s*\([^)]*\)", "", base_station_name(value), flags=re.IGNORECASE)
    name = re.sub(r"^london\s+", "", name, flags=re.IGNORECASE)
    return normalize(name)


def base_station_name(value):
    name = (value or "").strip()
    name = re.sub(
        r"\s+(?:platform\s+)?to\s+.*$",
        "",
        name,
        flags=re.IGNORECASE,
    )
    name = re.sub(r"\s+(?:platform|entrance)$", "", name, flags=re.IGNORECASE)
    name = re.sub(
        r"\s*\((?:[^)]*(?:tram|metro|metrolink|underground|dlr|tramway)[^)]*)\)\s*$",
        "",
        name,
        flags=re.IGNORECASE,
    )
    name = re.sub(
        r"\s+(?:railway station|rail station|underground station|metro station|"
        r"tram station|tram stop|metro stop|dlr station|station|stop)$",
        "",
        name,
        flags=re.IGNORECASE,
    )
    return name.strip()


def distance_metres(first, second):
    if not first or not second:
        return math.inf
    latitude = math.radians((first[0] + second[0]) / 2)
    north = (first[0] - second[0]) * 111_132
    east = (first[1] - second[1]) * 111_320 * math.cos(latitude)
    return math.hypot(north, east)


def coordinates(element, path):
    location_path = f"{path}{NAPTAN_NS}Location/{NAPTAN_NS}Translation/"
    latitude = element.findtext(f"{location_path}{NAPTAN_NS}Latitude")
    longitude = element.findtext(f"{location_path}{NAPTAN_NS}Longitude")
    if not latitude or not longitude:
        return None
    return float(latitude), float(longitude)


def parse_national_rail(path):
    stations = []
    parents = []
    for event, element in ET.iterparse(path, events=("start", "end")):
        if event == "start":
            parents.append(element)
            continue
        if element.tag == f"{NATIONAL_RAIL_NS}Station":
            code = element.findtext(f"{NATIONAL_RAIL_NS}CrsCode")
            name = element.findtext(f"{NATIONAL_RAIL_NS}Name")
            point = (
                element.findtext(f"{NATIONAL_RAIL_NS}Latitude"),
                element.findtext(f"{NATIONAL_RAIL_NS}Longitude"),
            )
            if code and name and all(point):
                stations.append(
                    {
                        "code": code.strip().upper(),
                        "name": name.strip(),
                        "coordinates": (float(point[0]), float(point[1])),
                    }
                )
            parents[-2].remove(element)
        parents.pop()
    return stations


def parse_naptan(path):
    points = []
    areas = {}
    parents = []
    for event, element in ET.iterparse(path, events=("start", "end")):
        if event == "start":
            parents.append(element)
            continue
        if element.tag == f"{NAPTAN_NS}StopPoint":
            stop_type = element.findtext(
                f"{NAPTAN_NS}StopClassification/{NAPTAN_NS}StopType"
            )
            if element.get("Status") == "active" and stop_type in NAPTAN_STATION_TYPES:
                place = element.find(f"{NAPTAN_NS}Place")
                descriptor = element.find(f"{NAPTAN_NS}Descriptor")
                names = {}
                if descriptor is not None:
                    for field in ("CommonName", "ShortCommonName"):
                        value = descriptor.findtext(f"{NAPTAN_NS}{field}")
                        if value:
                            names[field] = value.strip()
                refs = [
                    (reference.text or "").strip()
                    for reference in element.findall(
                        f"{NAPTAN_NS}StopAreas/{NAPTAN_NS}StopAreaRef"
                    )
                    if reference.text
                ]
                points.append(
                    {
                        "type": stop_type,
                        "atco": (element.findtext(f"{NAPTAN_NS}AtcoCode") or "").strip(),
                        "naptan_code": (
                            element.findtext(f"{NAPTAN_NS}NaptanCode") or ""
                        ).strip(),
                        "name": names.get("CommonName", ""),
                        "short_name": names.get("ShortCommonName", ""),
                        "indicator": (
                            descriptor.findtext(f"{NAPTAN_NS}Indicator") or ""
                        ).strip()
                        if descriptor is not None
                        else "",
                        "locality_code": (
                            place.findtext(f"{NAPTAN_NS}NptgLocalityRef") or ""
                        ).strip()
                        if place is not None
                        else "",
                        "coordinates": coordinates(element, f"{NAPTAN_NS}Place/"),
                        "area_refs": refs,
                        "modified": element.get("ModificationDateTime", ""),
                    }
                )
            parents[-2].remove(element)
        elif element.tag == f"{NAPTAN_NS}StopArea":
            code = (element.findtext(f"{NAPTAN_NS}StopAreaCode") or "").strip()
            if code and element.get("Status") == "active":
                areas[code] = {
                    "name": (element.findtext(f"{NAPTAN_NS}Name") or "").strip(),
                    "type": (element.findtext(f"{NAPTAN_NS}StopAreaType") or "").strip(),
                    "coordinates": coordinates(element, ""),
                }
            parents[-2].remove(element)
        parents.pop()
    return points, areas


def parse_localities(path):
    localities = {}
    with Path(path).open(encoding="utf-8-sig", newline="") as source:
        for row in csv.DictReader(source):
            code = (row.get("NptgLocalityCode") or "").strip()
            if code:
                localities[code] = {
                    "locality": (row.get("LocalityName") or "").strip(),
                    "parent_locality": (row.get("ParentLocalityName") or "").strip(),
                    "modified": (row.get("ModificationDateTime") or "").strip(),
                }
    return localities


def load_frontend_stations(repository_root):
    source = (
        "import { stations } from './src/data/mockData.js';"
        "import { reportStations } from './src/lib/reportStations.js';"
        "console.log(JSON.stringify({stations, reportStations}));"
    )
    result = subprocess.run(
        ["node", "--input-type=module", "-e", source],
        cwd=repository_root,
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(result.stdout)


def infer_network(name, identifiers=()):
    text = f"{name} {' '.join(identifiers)}".lower()
    detail = re.search(
        r"\(([^()]*(?:railway|rail station|underground|tramway|metrolink|tram|metro|subway|dlr)[^()]*)\)",
        name,
        re.IGNORECASE,
    )
    if detail:
        network = detail.group(1).strip()
        lowered = network.lower()
        if "railway" in lowered or "rail station" in lowered:
            return network, "rail"
        if "tram" in lowered or "metrolink" in lowered:
            return network, "tram"
        if "underground" in lowered or "subway" in lowered:
            return network, "underground" if "underground" in lowered else "metro"
        if "metro" in lowered or "dlr" in lowered:
            return network, "light_rail" if "dlr" in lowered else "metro"
    if "3700zzsy" in text:
        return "South Yorkshire Supertram", "tram"
    if "1800zzma" in text:
        return "Manchester Metrolink", "tram"
    if "2500zzbp" in text:
        return "Blackpool Tramway", "tram"
    if "3390zzno" in text:
        return "Nottingham Express Transit", "tram"
    if "9400zzsy" in text:
        return "South Yorkshire Supertram", "tram"
    if "9400zzno" in text:
        return "Nottingham Express Transit", "tram"
    if "9400zzwm" in text:
        return "West Midlands Metro", "tram"
    if "9400zzbp" in text:
        return "Blackpool Tramway", "tram"
    if "9400zzcr" in text:
        return "London Tramlink", "tram"
    if "9400zzgl" in text:
        return "Glasgow Subway", "metro"
    if "9400zzed" in text or "9400zztwwj" in text:
        return "Edinburgh Trams", "tram"
    if "9400zztw" in text:
        return "Tyne and Wear Metro", "metro"
    if "3100zzty" in text or "9400zzty" in text:
        return "South Tynedale Railway", "rail"
    if "manchester metrolink" in text or "1800zzma" in text:
        return "Manchester Metrolink", "tram"
    if "edinburgh tram" in text or "edinburgh tramway" in text or "9400zzed" in text:
        return "Edinburgh Trams", "tram"
    if "blackpool tram" in text or "2500zzbp" in text:
        return "Blackpool Tramway", "tram"
    if "nottingham" in text and "tram" in text or "3390zzno" in text:
        return "Nottingham Express Transit", "tram"
    if "sheffield" in text and "tram" in text:
        return "South Yorkshire Supertram", "tram"
    if "west midlands metro" in text or "tram" in text and "west midlands" in text:
        return "West Midlands Metro", "tram"
    if "tramlink" in text or "croydon tram" in text:
        return "London Tramlink", "tram"
    if "dlr" in text or "4900zzdl" in text or "9400zzdl" in text:
        return "DLR", "light_rail"
    if "underground" in text or "tube" in text or "4900zzlu" in text:
        return "London Underground", "underground"
    if "tyne and wear" in text or "9400zztw" in text:
        return "Tyne and Wear Metro", "metro"
    if "glasgow subway" in text:
        return "Glasgow Subway", "metro"
    if "metro" in text or "9400zz" in text:
        return "Metro", "metro"
    if "railway" in text or "rail station" in text or "railway station" in text:
        return "Heritage railway", "rail"
    return "Urban rail", "urban_rail"


def make_record(identifier, name, code=None, coordinates_value=None):
    return {
        "id": identifier,
        "name": base_station_name(name) or name,
        "code": code,
        "latitude": coordinates_value[0] if coordinates_value else None,
        "longitude": coordinates_value[1] if coordinates_value else None,
        "locality": "",
        "parent_locality": "",
        "locality_code": "",
        "mode": "rail",
        "modes": set(),
        "network_names": set(),
        "aliases": set(),
        "source_identifiers": set(),
        "naptan_stop_area_codes": set(),
        "is_active": True,
        "source_updated_at": None,
        "external_source_id": None,
        "_area_localities": set(),
    }


def add_locality(record, locality_code, localities):
    locality = localities.get(locality_code, {})
    record["_area_localities"].add(locality_code) if locality_code else None
    if locality.get("locality") and not record["locality"]:
        record["locality"] = locality["locality"]
        record["locality_code"] = locality_code
    if locality.get("parent_locality") and not record["parent_locality"]:
        record["parent_locality"] = locality["parent_locality"]


def add_point(record, point, area_ref, areas, localities):
    if point["name"]:
        record["aliases"].add(point["name"])
    if point["short_name"]:
        record["aliases"].add(point["short_name"])
    if point["atco"]:
        record["source_identifiers"].add(f"ATCO:{point['atco']}")
    if point["naptan_code"]:
        record["source_identifiers"].add(f"NaPTAN:{point['naptan_code']}")
    if area_ref:
        record["naptan_stop_area_codes"].add(area_ref)
        record["source_identifiers"].add(f"NaPTAN-area:{area_ref}")
        record["external_source_id"] = record["external_source_id"] or f"NaPTAN-area:{area_ref}"
    if point["type"] == "RLY":
        if "National Rail" in record["network_names"]:
            record["modes"].add("rail")
        else:
            network, mode = infer_network(point["name"], [point["atco"], area_ref or ""])
            record["modes"].add(mode)
            record["network_names"].add(network)
    else:
        network, mode = infer_network(
            point["name"], [point["atco"], area_ref or ""]
        )
        record["modes"].add(mode)
        record["network_names"].add(network)
    add_locality(record, point["locality_code"], localities)
    if point["coordinates"] and record["latitude"] is None:
        record["latitude"], record["longitude"] = point["coordinates"]
    if area_ref and area_ref in areas and areas[area_ref]["name"]:
        record["aliases"].add(areas[area_ref]["name"])
    modified = point.get("modified")
    if modified and (not record["source_updated_at"] or modified > record["source_updated_at"]):
        record["source_updated_at"] = modified


def closest_rail(point, rail_stations, max_distance=100, named_distance=1000):
    point_name = station_match_key(point["name"])
    if not point["coordinates"]:
        candidates = [
            station
            for station in rail_stations
            if station_match_key(station["name"]) == point_name
        ]
        return candidates[0] if len(candidates) == 1 else None
    candidates = []
    for station in rail_stations:
        metres = distance_metres(point["coordinates"], station["coordinates"])
        same_name = point_name == station_match_key(station["name"])
        if metres <= (named_distance if same_name else max_distance):
            candidates.append((not same_name, metres, station))
    candidates.sort(key=lambda result: (result[0], result[1], result[2]["code"]))
    if not candidates:
        return None
    best = candidates[0]
    if len(candidates) > 1 and candidates[1][0] == best[0]:
        if abs(candidates[1][1] - best[1]) < 10:
            return None
    return best[2]


def source_modes(record):
    modes = sorted(record["modes"])
    if "rail" in modes:
        record["mode"] = "rail"
    elif modes:
        record["mode"] = modes[0]


def catalogue_from_sources(national_rail, points, areas, localities, frontend):
    legacy_by_code = {
        item["code"].upper(): item["canonicalId"]
        for item in frontend["reportStations"]
        if item.get("code")
    }
    map_stations = frontend["stations"]
    map_by_id = {item["id"]: item for item in map_stations}
    records = {}
    rail_by_code = {}
    report = {
        "naptan_active_station_points": dict(Counter(item["type"] for item in points)),
        "naptan_active_rail_points_without_coordinates": sum(
            item["type"] == "RLY" and not item["coordinates"] for item in points
        ),
        "rail_points_unmatched_to_nationalrail": [],
        "urban_points_without_stop_area": 0,
        "urban_points_unmatched_to_stop_area": [],
        "legacy_map_stations_without_source_match": [],
        "source_stations_without_coordinates": [],
        "merged_urban_stop_areas": 0,
    }
    for station in national_rail:
        legacy_id = legacy_by_code.get(station["code"])
        if not legacy_id:
            legacy_id = f"nationalrail-{station['code'].lower()}"
        record = make_record(
            legacy_id, station["name"], station["code"], station["coordinates"]
        )
        record["aliases"].add(station["name"])
        record["source_identifiers"].add(f"CRS:{station['code']}")
        record["modes"].add("rail")
        record["network_names"].add("National Rail")
        matching_localities = {
            point["locality_code"]
            for point in points
            if point["type"] == "RLY"
            and point["locality_code"]
            and normalize(base_station_name(point["name"])) == normalize(station["name"])
            and point["coordinates"]
            and distance_metres(point["coordinates"], station["coordinates"]) <= 300
        }
        if len(matching_localities) == 1:
            add_locality(record, next(iter(matching_localities)), localities)
        record["source_updated_at"] = "2026-12-07"
        records[legacy_id] = record
        rail_by_code[station["code"]] = record
        map_station = map_by_id.get(legacy_id)
        if map_station and distance_metres(
            station["coordinates"], (map_station["lat"], map_station["lng"])
        ) > 250:
            replacement_id = f"nationalrail-{station['code'].lower()}"
            if replacement_id in records:
                raise ValueError(f"Duplicate station ID generated: {replacement_id}")
            records.pop(legacy_id)
            record["id"] = replacement_id
            records[replacement_id] = record
            rail_by_code[station["code"]] = record

    points_by_area = defaultdict(list)
    for point in points:
        for ref in point["area_refs"]:
            points_by_area[ref].append(point)

    rail_area_to_record = {}
    rail_point_matches = {}
    for point in points:
        if point["type"] != "RLY":
            continue
        match_point = point
        match = closest_rail(match_point, national_rail)
        if match:
            record = rail_by_code[match["code"]]
            rail_point_matches[point["atco"]] = match["code"]
            add_point(
                record,
                point,
                point["area_refs"][0] if point["area_refs"] else "",
                areas,
                localities,
            )
            if point["area_refs"]:
                rail_area_to_record[point["area_refs"][0]] = record
        else:
            report["rail_points_unmatched_to_nationalrail"].append(
                {
                    "atco": point["atco"],
                    "name": point["name"],
                    "stop_area": point["area_refs"][0] if point["area_refs"] else "",
                }
            )
            area_ref = point["area_refs"][0] if point["area_refs"] else ""
            identifier = f"naptan-{area_ref.lower()}" if area_ref else f"naptan-{point['atco'].lower()}"
            if identifier not in records:
                area = areas.get(area_ref, {})
                record = make_record(
                    identifier,
                    area.get("name") or point["name"],
                    None,
                    area.get("coordinates") or point["coordinates"],
                )
                records[identifier] = record
            record = records[identifier]
            add_point(record, point, area_ref, areas, localities)
            if area_ref:
                rail_area_to_record[area_ref] = record

    urban_area_to_record = {}
    for area_ref, area_points in points_by_area.items():
        area = areas.get(area_ref)
        if area_ref in rail_area_to_record:
            record = rail_area_to_record[area_ref]
            for point in area_points:
                if point["type"] != "RLY":
                    add_point(record, point, area_ref, areas, localities)
            continue
        if not area or area["type"] != "GTMU":
            continue
        name = area["name"] or next((p["name"] for p in area_points if p["name"]), "")
        identifier = f"naptan-{area_ref.lower()}"
        record = make_record(identifier, name, None, area["coordinates"])
        record["modes"].clear()
        for point in area_points:
            add_point(record, point, area_ref, areas, localities)
        if not record["modes"]:
            network, mode = infer_network(name, [area_ref])
            record["modes"].add(mode)
            record["network_names"].add(network)
        records[identifier] = record
        urban_area_to_record[area_ref] = record

    for area_ref, area_points in points_by_area.items():
        if area_ref in rail_area_to_record or area_ref in urban_area_to_record:
            continue
        urban_points = [point for point in area_points if point["type"] in {"TMU", "MET"}]
        if not urban_points:
            continue
        area = areas.get(area_ref, {})
        name = area.get("name") or urban_points[0]["name"]
        identifier = f"naptan-{area_ref.lower()}"
        record = make_record(
            identifier,
            name,
            None,
            area.get("coordinates") or next(
                (point["coordinates"] for point in urban_points if point["coordinates"]),
                None,
            ),
        )
        record["modes"].clear()
        for point in urban_points:
            add_point(record, point, area_ref, areas, localities)
        records[identifier] = record
        urban_area_to_record[area_ref] = record

    no_ref_urban = [
        point
        for point in points
        if point["type"] in {"TMU", "MET"} and not point["area_refs"]
    ]
    report["urban_points_without_stop_area"] = len(no_ref_urban)
    unmatched_points = []

    for point in no_ref_urban:
        point_name = normalize(base_station_name(point["name"]))
        candidates = []
        if point["coordinates"]:
            for area_ref, record in urban_area_to_record.items():
                area = areas.get(area_ref, {})
                area_name = normalize(base_station_name(area.get("name", "")))
                if not point_name or not area_name or point_name != area_name:
                    continue
                metres = distance_metres(point["coordinates"], (record["latitude"], record["longitude"]))
                same_locality = point["locality_code"] in record["_area_localities"]
                if metres <= 300 and (same_locality or metres <= 200):
                    candidates.append((metres, record))
        candidates.sort(key=lambda pair: pair[0])
        target = None
        if candidates and (
            len(candidates) == 1 or candidates[1][0] - candidates[0][0] >= 25
        ):
            target = candidates[0][1]
        if target:
            add_point(target, point, "", areas, localities)
        else:
            unmatched_points.append(point)
            report["urban_points_unmatched_to_stop_area"].append(
                {"atco": point["atco"], "name": point["name"], "locality_code": point["locality_code"]}
            )

    fallback_groups = defaultdict(list)
    for point in unmatched_points:
        network, _ = infer_network(point["name"], [point["atco"]])
        fallback_groups[
            (
                normalize(base_station_name(point["name"])),
                point["locality_code"],
                network,
            )
        ].append(point)
    fallback_count = 0
    for (name_key, _, _), ungrouped in sorted(fallback_groups.items()):
        ungrouped.sort(key=lambda point: point["atco"])
        clusters = []
        for point in ungrouped:
            for cluster in clusters:
                if not point["coordinates"] or any(
                    distance_metres(point["coordinates"], member["coordinates"]) <= 150
                    for member in cluster
                    if member["coordinates"]
                ):
                    cluster.append(point)
                    break
            else:
                clusters.append([point])
        for cluster in clusters:
            name = base_station_name(cluster[0]["name"]) or cluster[0]["name"]
            points_with_coordinates = [
                point["coordinates"] for point in cluster if point["coordinates"]
            ]
            location = (
                (
                    sum(point[0] for point in points_with_coordinates) / len(points_with_coordinates),
                    sum(point[1] for point in points_with_coordinates) / len(points_with_coordinates),
                )
                if points_with_coordinates
                else None
            )
            identifier = f"naptan-point-{cluster[0]['atco'].lower()}"
            record = make_record(identifier, name, None, location)
            record["modes"].clear()
            for point in cluster:
                add_point(record, point, "", areas, localities)
            records[identifier] = record
            fallback_count += 1
    report["unreferenced_urban_fallback_groups"] = fallback_count

    for record in records.values():
        source_modes(record)

    # Keep map IDs already used for reviews, but only attach a map station to a
    # source station when both its name and coordinates identify the same stop.
    map_matches = set()
    for record in list(records.values()):
        record_name = normalize(record["name"])
        if not record_name or not record["latitude"] or not record["longitude"]:
            continue
        candidates = []
        for map_station in map_stations:
            if normalize(map_station["name"]) != record_name:
                continue
            metres = distance_metres(
                (record["latitude"], record["longitude"]),
                (map_station["lat"], map_station["lng"]),
            )
            if metres <= 250:
                candidates.append((metres, map_station))
        candidates.sort(key=lambda result: result[0])
        if candidates and (
            len(candidates) == 1 or candidates[1][0] - candidates[0][0] >= 25
        ):
            legacy_station = candidates[0][1]
            existing = records.get(legacy_station["id"])
            if existing and existing is not record:
                if distance_metres(
                    (existing["latitude"], existing["longitude"]),
                    (record["latitude"], record["longitude"]),
                ) > 250:
                    report["legacy_map_stations_without_source_match"].append(
                        legacy_station["id"]
                    )
                    continue
                for field in (
                    "aliases",
                    "source_identifiers",
                    "naptan_stop_area_codes",
                    "modes",
                    "network_names",
                    "_area_localities",
                ):
                    existing[field].update(record[field])
                existing["locality"] = existing["locality"] or record["locality"]
                existing["parent_locality"] = existing["parent_locality"] or record["parent_locality"]
                existing["external_source_id"] = existing["external_source_id"] or record["external_source_id"]
                existing["name"] = legacy_station["name"]
                records.pop(record["id"])
                target = existing
            else:
                records.pop(record["id"])
                record["id"] = legacy_station["id"]
                record["name"] = legacy_station["name"]
                records[record["id"]] = record
                target = record
            target["aliases"].add(legacy_station["name"])
            target["network_names"].update(legacy_station.get("lines") or [])
            target["source_identifiers"].add(f"Legacy-map:{legacy_station['id']}")
            map_matches.add(legacy_station["id"])

    for map_station in map_stations:
        if map_station["id"] in map_matches:
            continue
        if map_station["id"] in records:
            continue
        record = make_record(
            map_station["id"],
            map_station["name"],
            None,
            (map_station["lat"], map_station["lng"]),
        )
        record["modes"].add("urban_rail")
        record["network_names"].update(map_station.get("lines") or [])
        record["aliases"].add(map_station["name"])
        record["source_identifiers"].add(f"Legacy-map:{map_station['id']}")
        records[record["id"]] = record
        report["legacy_map_stations_without_source_match"].append(map_station["id"])

    for record in records.values():
        source_modes(record)
        if record["latitude"] is None or record["longitude"] is None:
            report["source_stations_without_coordinates"].append(
                {"id": record["id"], "name": record["name"]}
            )
        record["modes"] = sorted(record["modes"])
        record["network_names"] = sorted(record["network_names"])
        record["aliases"] = sorted(
            {alias.strip() for alias in record["aliases"] if alias and alias.strip()}
        )
        record["source_identifiers"] = sorted(record["source_identifiers"])
        record["naptan_stop_area_codes"] = sorted(record["naptan_stop_area_codes"])
        record.pop("_area_localities", None)
    report["catalogue_records"] = len(records)
    report["national_rail_source_records"] = len(national_rail)
    report["national_rail_records_with_station_area"] = len(
        {record["code"] for record in rail_by_code.values() if record["naptan_stop_area_codes"]}
    )
    report["unmatched_map_station_count"] = len(
        set(report["legacy_map_stations_without_source_match"])
    )
    report["merged_urban_stop_areas"] = sum(
        bool(record["naptan_stop_area_codes"])
        and any(mode != "rail" for mode in record["modes"])
        for record in records.values()
    )
    return sorted(records.values(), key=lambda item: (normalize(item["name"]), item["id"])), report


def sql_literal(value):
    return "'" + value.replace("'", "''") + "'"


def build_migration(records, report, output_path):
    payload = "[\n" + ",\n".join(
        "  " + json.dumps(record, ensure_ascii=False, separators=(",", ":"))
        for record in records
    ) + "\n]"
    sql = f"""-- Shared NaPTAN/National Rail catalogue generated from official source snapshots.
-- Source reconciliation counts are written to docs/station-catalogue.md.
begin;

alter table public.stations
  drop constraint if exists stations_normalized_name_key;

alter table public.stations add column if not exists locality text;
alter table public.stations add column if not exists parent_locality text;
alter table public.stations add column if not exists locality_code text;
alter table public.stations add column if not exists mode text;
alter table public.stations add column if not exists modes text[] not null default '{{}}';
alter table public.stations add column if not exists network_names text[] not null default '{{}}';
alter table public.stations add column if not exists aliases text[] not null default '{{}}';
alter table public.stations add column if not exists source_identifiers text[] not null default '{{}}';
alter table public.stations add column if not exists naptan_stop_area_codes text[] not null default '{{}}';
alter table public.stations add column if not exists is_active boolean not null default true;
alter table public.stations add column if not exists source_updated_at text;

create index if not exists stations_normalized_name_idx on public.stations (normalized_name);
create index if not exists stations_map_bounds_idx on public.stations (latitude, longitude)
  where is_active and latitude is not null and longitude is not null;
create index if not exists stations_aliases_idx on public.stations using gin (aliases);

create temporary table station_catalogue_import (
  id text primary key,
  name text not null,
  code text,
  latitude double precision,
  longitude double precision,
  locality text,
  parent_locality text,
  locality_code text,
  mode text,
  modes text[] not null,
  network_names text[] not null,
  aliases text[] not null,
  source_identifiers text[] not null,
  naptan_stop_area_codes text[] not null,
  is_active boolean not null,
  source_updated_at text,
  external_source_id text
) on commit drop;

insert into station_catalogue_import
select *
from jsonb_to_recordset({sql_literal(payload)}::jsonb) as row(
  id text, name text, code text, latitude double precision, longitude double precision,
  locality text, parent_locality text, locality_code text, mode text, modes text[],
  network_names text[], aliases text[], source_identifiers text[],
  naptan_stop_area_codes text[], is_active boolean, source_updated_at text,
  external_source_id text
);

insert into public.stations (
  id, name, code, latitude, longitude, external_source_id, locality, parent_locality,
  locality_code, mode, modes, network_names, aliases, source_identifiers,
  naptan_stop_area_codes, is_active, source_updated_at
)
select
  id, name, code, latitude, longitude, external_source_id, locality, parent_locality,
  locality_code, mode, modes, network_names, aliases, source_identifiers,
  naptan_stop_area_codes, is_active, source_updated_at
from station_catalogue_import
on conflict (id) do update set
  name = excluded.name,
  code = excluded.code,
  latitude = coalesce(excluded.latitude, public.stations.latitude),
  longitude = coalesce(excluded.longitude, public.stations.longitude),
  external_source_id = coalesce(excluded.external_source_id, public.stations.external_source_id),
  locality = coalesce(excluded.locality, public.stations.locality),
  parent_locality = coalesce(excluded.parent_locality, public.stations.parent_locality),
  locality_code = coalesce(excluded.locality_code, public.stations.locality_code),
  mode = coalesce(excluded.mode, public.stations.mode),
  modes = excluded.modes,
  network_names = excluded.network_names,
  aliases = (select array(select distinct unnest(public.stations.aliases || excluded.aliases))),
  source_identifiers = (select array(select distinct unnest(public.stations.source_identifiers || excluded.source_identifiers))),
  naptan_stop_area_codes = (select array(select distinct unnest(public.stations.naptan_stop_area_codes || excluded.naptan_stop_area_codes))),
  is_active = excluded.is_active,
  source_updated_at = coalesce(excluded.source_updated_at, public.stations.source_updated_at);

update public.stations s
set is_active = false
where cardinality(s.source_identifiers) > 0
  and not exists (select 1 from station_catalogue_import imported where imported.id = s.id);

create or replace function public.search_stations(p_query text default '', p_limit integer default 10000)
returns table (
  id text, name text, code text, latitude double precision, longitude double precision,
  locality text, parent_locality text, mode text, modes text[],
  network_names text[], aliases text[], is_active boolean
)
language sql stable security definer set search_path = public, pg_temp as $$
  with query_value as (
    select lower(regexp_replace(trim(coalesce(p_query, '')), '[^a-zA-Z0-9]+', '', 'g')) as value
  )
  select s.id, s.name, s.code, s.latitude, s.longitude, s.locality, s.parent_locality,
    s.mode, s.modes, s.network_names, s.aliases, s.is_active
  from public.stations s cross join query_value q
  where s.is_active and (
    q.value = ''
    or s.normalized_name like '%' || q.value || '%'
    or lower(coalesce(s.code, '')) like '%' || q.value || '%'
    or exists (
      select 1 from unnest(s.aliases) alias
      where lower(regexp_replace(alias, '[^a-zA-Z0-9]+', '', 'g')) like '%' || q.value || '%'
    )
    or lower(regexp_replace(coalesce(s.locality, ''), '[^a-zA-Z0-9]+', '', 'g')) like '%' || q.value || '%'
  )
  order by
    case when s.normalized_name = q.value then 0
         when lower(coalesce(s.code, '')) = q.value then 1
         when s.normalized_name like q.value || '%' then 2 else 3 end,
    s.name, s.locality nulls last, s.id
  limit least(greatest(coalesce(p_limit, 10000), 1), 10000);
$$;
revoke all on function public.search_stations(text, integer) from public;
grant execute on function public.search_stations(text, integer) to anon, authenticated;

create or replace function public.get_stations_in_bounds(
  p_min_lat double precision, p_max_lat double precision,
  p_min_lng double precision, p_max_lng double precision
)
returns table (
  id text, name text, code text, latitude double precision, longitude double precision,
  locality text, mode text, modes text[], network_names text[],
  lines jsonb
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_min_lat is null or p_max_lat is null or p_min_lng is null or p_max_lng is null
    or p_min_lat < -90 or p_max_lat > 90 or p_min_lat > p_max_lat
    or p_min_lng < -180 or p_max_lng > 180 or p_min_lng > p_max_lng then
    raise exception 'Invalid station map bounds.';
  end if;

  return query
  select s.id, s.name, s.code, s.latitude, s.longitude, s.locality, s.mode, s.modes,
    s.network_names, coalesce(line_data.lines, '[]'::jsonb)
  from public.stations s
  left join lateral (
    select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'color', l.colour)
      order by l.name) as lines
    from public.station_lines sl join public.lines l on l.id = sl.line_id
    where sl.station_id = s.id and (sl.valid_to is null or sl.valid_to >= current_date)
  ) line_data on true
  where s.is_active and s.latitude between p_min_lat and p_max_lat
    and s.longitude between p_min_lng and p_max_lng
  order by s.name, s.id;
end;
$$;
revoke all on function public.get_stations_in_bounds(double precision, double precision, double precision, double precision) from public;
grant execute on function public.get_stations_in_bounds(double precision, double precision, double precision, double precision) to anon, authenticated;

create or replace function public.get_station_report_category_summary(p_station_id text)
returns table (category text, report_count integer)
language sql stable security definer set search_path = public as $$
  select r.category, count(distinct r.id)::integer
  from public.reports r
  where r.station_id = p_station_id
    and r.status in ('ACTIVE', 'CONFIRMED') and r.expires_at > now()
  group by r.category;
$$;
revoke all on function public.get_station_report_category_summary(text) from public;
grant execute on function public.get_station_report_category_summary(text) to anon, authenticated;

create or replace function public.submit_station_report(p_guest_token uuid, p_report jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  identity_key text;
  station_row public.stations;
  submission public.station_report_icon_submissions;
  saved public.station_updates;
  canonical public.reports;
  existing_request public.reports;
  station_name text := nullif(btrim(p_report->>'station_name'), '');
  station_id text := nullif(btrim(p_report->>'station_id'), '');
  category_name text := nullif(btrim(p_report->>'category'), '');
  scope_name text := coalesce(nullif(btrim(p_report->>'scope'), ''), 'station_wide');
  requested_line text := nullif(btrim(p_report->>'line_name'), '');
  request_id uuid;
  request_id_text text := nullif(btrim(p_report->>'client_request_id'), '');
  requested_line_ids text[] := coalesce(
    array(select jsonb_array_elements_text(p_report->'affected_line_ids')),
    array[]::text[]
  );
  expires_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Sign in anonymously before submitting a report.';
  end if;
  identity_key := public.station_reporter_key(null);
  if request_id_text is not null then
    begin
      request_id := request_id_text::uuid;
    exception when invalid_text_representation then
      raise exception 'The report request ID is invalid.';
    end;
  end if;
  if station_id is null then raise exception 'Choose a canonical station.'; end if;
  select * into station_row from public.stations where id = station_id and is_active;
  if not found then raise exception 'Choose a station from the search results.'; end if;
  if station_name is not null and
    lower(regexp_replace(station_row.name, '[^a-zA-Z0-9]+', '', 'g')) <>
    lower(regexp_replace(station_name, '[^a-zA-Z0-9]+', '', 'g')) and
    not exists (
      select 1 from unnest(station_row.aliases) alias
      where lower(regexp_replace(alias, '[^a-zA-Z0-9]+', '', 'g')) =
        lower(regexp_replace(station_name, '[^a-zA-Z0-9]+', '', 'g'))
    ) then
    raise exception 'The selected station name does not match its canonical station ID.';
  end if;
  if category_name is null then raise exception 'Select an issue to report.'; end if;
  if scope_name not in ('station_wide', 'line_specific') then raise exception 'Choose a valid report scope.'; end if;
  if requested_line is not null and cardinality(requested_line_ids) = 0 then
    requested_line_ids := array[requested_line];
  end if;
  if scope_name = 'line_specific' and cardinality(requested_line_ids) = 0 then
    raise exception 'Choose at least one affected line.';
  end if;
  if scope_name = 'station_wide' then requested_line_ids := array[]::text[]; end if;
  if requested_line is not null then
    if not exists (
      select 1 from public.lines l
      join public.station_lines sl on sl.line_id = l.id and sl.station_id = station_row.id
      where l.normalized_name = lower(regexp_replace(requested_line, '[^a-zA-Z0-9]+', '', 'g'))
        and (sl.valid_to is null or sl.valid_to >= current_date)
    ) then raise exception 'That line is not mapped to this station.'; end if;
  end if;
  if scope_name = 'line_specific' and exists (
    select 1 from unnest(requested_line_ids) selected
    where not exists (
      select 1 from public.lines l
      join public.station_lines sl on sl.line_id = l.id and sl.station_id = station_row.id
      where (l.id = selected or l.normalized_name = lower(regexp_replace(selected, '[^a-zA-Z0-9]+', '', 'g')))
        and (sl.valid_to is null or sl.valid_to >= current_date)
    )
  ) then raise exception 'One or more selected lines are not mapped to this station.'; end if;

  if request_id is not null then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtext(identity_key || ':request:' || request_id::text)
    );
    select * into existing_request from public.reports
      where reporter_key = identity_key and client_request_id = request_id
      for update;
    if found then
      if existing_request.station_id <> station_row.id
        or existing_request.category <> category_name then
        raise exception 'A report request ID cannot be reused for a different station or category.';
      end if;
      select * into submission from public.station_report_icon_submissions
        where reporter_key = identity_key
          and location_key = 'station:' || station_row.id
          and category = category_name
        for update;
      if found then
        select * into saved from public.station_updates
          where id = submission.report_id;
        if found then
          return jsonb_build_object(
            'report', to_jsonb(saved),
            'station_id', station_row.id,
            'next_allowed_at', submission.next_allowed_at,
            'undone', submission.undone,
            'idempotent_replay', true
          );
        end if;
      end if;
      select * into saved from public.station_updates
        where id = existing_request.id;
      if not found then
        raise exception 'The original report is no longer available.';
      end if;
      return jsonb_build_object(
        'report', to_jsonb(saved),
        'station_id', station_row.id,
        'next_allowed_at', existing_request.created_at + interval '5 minutes',
        'undone', false,
        'idempotent_replay', true
      );
    end if;
  end if;

  insert into public.station_report_icon_submissions (reporter_key, location_key, category)
  values (identity_key, 'station:' || station_row.id, category_name)
  on conflict do nothing;
  select * into submission from public.station_report_icon_submissions
    where reporter_key = identity_key and location_key = 'station:' || station_row.id
      and category = category_name for update;
  if submission.next_allowed_at > clock_timestamp() then
    select * into saved from public.station_updates where id = submission.report_id for update;
    if not found or saved.status = 'EXPIRED' then
      raise exception 'This report has expired. Please try again later.';
    end if;
    if submission.undone then
      update public.station_updates set status = case when confirms >= 3 then 'CONFIRMED' else 'ACTIVE' end, updated_at = now()
        where id = submission.report_id returning * into saved;
      update public.reports set status = saved.status, updated_at = now()
        where id = submission.report_id;
      update public.station_report_icon_submissions set undone = false
        where reporter_key = identity_key and location_key = 'station:' || station_row.id and category = category_name;
    end if;
    return jsonb_build_object('report', to_jsonb(saved), 'station_id', station_row.id,
        'next_allowed_at', submission.next_allowed_at, 'undone', false, 'idempotent_replay', true);
  end if;

  insert into public.reports (
    station_id, reporter_key, category, label, tone, message, where_on,
    author_id, user_id, scope, expires_at, client_request_id
  )
  values (station_row.id, identity_key, category_name, p_report->>'label', p_report->>'tone',
    p_report->>'message', p_report->>'where_on', auth.uid(), auth.uid(),
    scope_name, now() + interval '24 hours', request_id)
  returning * into canonical;
  if scope_name = 'station_wide' then
    insert into public.report_lines (report_id, line_id)
    select canonical.id, sl.line_id from public.station_lines sl
    where sl.station_id = station_row.id and (sl.valid_to is null or sl.valid_to >= current_date);
  else
    insert into public.report_lines (report_id, line_id)
    select canonical.id, l.id
    from unnest(requested_line_ids) selected
    join public.lines l on l.id = selected
      or l.normalized_name = lower(regexp_replace(selected, '[^a-zA-Z0-9]+', '', 'g'));
  end if;
  insert into public.station_updates (id, station_name, kind, category, label, tone, message, where_on, author_id, author_initial)
  values (canonical.id, station_row.name, 'report', category_name, p_report->>'label', p_report->>'tone',
    p_report->>'message', p_report->>'where_on', auth.uid(),
    coalesce(nullif(upper(left(auth.jwt()->>'email', 1)), ''), 'A'))
  returning * into saved;
  expires_at := clock_timestamp() + interval '5 minutes';
  update public.station_report_icon_submissions set report_id = saved.id,
    next_allowed_at = expires_at, undone = false
    where reporter_key = identity_key and location_key = 'station:' || station_row.id and category = category_name
    returning * into submission;
  return jsonb_build_object('report', to_jsonb(saved), 'station_id', station_row.id,
    'next_allowed_at', submission.next_allowed_at, 'undone', false);
end;
$$;
revoke all on function public.submit_station_report(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.submit_station_report(uuid, jsonb) to authenticated;

create or replace function public.undo_station_report(p_guest_token uuid, p_report_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  identity_key text;
  submission public.station_report_icon_submissions;
  saved public.station_updates;
  station_id text;
begin
  if auth.uid() is null then
    raise exception 'Sign in anonymously before updating a report.';
  end if;
  identity_key := public.station_reporter_key(null);
  select * into submission from public.station_report_icon_submissions
    where reporter_key = identity_key and report_id = p_report_id for update;
  if not found then raise exception 'No report to deselect.'; end if;
  if submission.next_allowed_at <= clock_timestamp() then
    raise exception 'The 5-minute selection window has ended.';
  end if;
  select report.station_id into station_id
  from public.reports report where report.id = submission.report_id;
  if not submission.undone then
    update public.station_updates set status = 'RESOLVED', updated_at = now()
      where id = submission.report_id and status in ('ACTIVE', 'CONFIRMED');
    update public.reports set status = 'RESOLVED', updated_at = now()
      where id = submission.report_id and status in ('ACTIVE', 'CONFIRMED');
    update public.station_report_icon_submissions set undone = true
      where reporter_key = identity_key and location_key = submission.location_key and category = submission.category;
  end if;
  select * into saved from public.station_updates where id = submission.report_id;
  return jsonb_build_object(
    'report', to_jsonb(saved),
    'station_id', station_id,
    'next_allowed_at', submission.next_allowed_at,
    'undone', true
  );
end;
$$;
revoke all on function public.undo_station_report(uuid, uuid) from public;
grant execute on function public.undo_station_report(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
"""
    Path(output_path).write_text(sql, encoding="utf-8")
    return len(payload.encode("utf-8"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--naptan-xml", type=Path, required=True)
    parser.add_argument("--nationalrail-xml", type=Path, required=True)
    parser.add_argument("--localities-csv", type=Path, required=True)
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("supabase/migrations/20261210120000_import_shared_station_catalogue.sql"),
    )
    parser.add_argument(
        "--report",
        type=Path,
        default=Path("docs/station-catalogue-reconciliation.json"),
    )
    args = parser.parse_args()
    for source in (args.naptan_xml, args.nationalrail_xml, args.localities_csv):
        if not source.is_file():
            parser.error(f"Source file does not exist: {source}")
    repository_root = Path(__file__).resolve().parents[1]
    try:
        frontend = load_frontend_stations(repository_root)
    except (OSError, subprocess.CalledProcessError) as error:
        raise SystemExit(f"Could not load existing station IDs from the frontend: {error}") from error
    localities = parse_localities(args.localities_csv)
    national_rail = parse_national_rail(args.nationalrail_xml)
    points, areas = parse_naptan(args.naptan_xml)
    records, report = catalogue_from_sources(national_rail, points, areas, localities, frontend)
    payload_bytes = build_migration(records, report, args.output)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(
        f"Generated {args.output} with {len(records):,} stations "
        f"({payload_bytes:,} JSON bytes)."
    )
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
