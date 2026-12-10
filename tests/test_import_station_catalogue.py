import unittest

from scripts.import_station_catalogue import (
    NAPTAN_NS,
    base_station_name,
    catalogue_from_sources,
    closest_rail,
    coordinates,
    sql_literal,
    station_match_key,
)
import xml.etree.ElementTree as ET


class StationCatalogueImporterTests(unittest.TestCase):
    def test_station_name_cleaning_preserves_the_station_identity(self):
        self.assertEqual(base_station_name("Bethnal Green Rail Station"), "Bethnal Green")
        self.assertEqual(
            base_station_name("Victoria (Manchester Metrolink)"),
            "Victoria",
        )
        self.assertEqual(base_station_name("London Victoria"), "London Victoria")

    def test_namespaced_coordinate_extraction(self):
        station_point = ET.fromstring(
            '<StopPoint xmlns="http://www.naptan.org.uk/"><Place>'
            "<Location><Translation><Latitude>51.5</Latitude>"
            "<Longitude>-0.1</Longitude></Translation></Location>"
            "</Place></StopPoint>"
        )
        self.assertEqual(
            coordinates(station_point, f"{NAPTAN_NS}Place/"),
            (51.5, -0.1),
        )

    def test_rail_candidates_use_name_and_location_not_name_alone(self):
        source = [
            {"code": "AAA", "name": "Springfield", "coordinates": (51.5, -0.1)},
            {"code": "BBB", "name": "Springfield", "coordinates": (55.9, -4.3)},
        ]
        match = closest_rail(
            {
                "name": "Springfield Rail Station",
                "coordinates": (55.90001, -4.30001),
            },
            source,
        )
        self.assertEqual(match["code"], "BBB")

    def test_station_crosswalk_accepts_official_name_variants(self):
        self.assertEqual(station_match_key("London Liverpool Street Rail Station"), "liverpoolstreet")
        self.assertEqual(station_match_key("Armadale (W Lothian)"), "armadale")

    def test_sql_payload_uses_escaped_single_quoted_literal(self):
        self.assertEqual(sql_literal("O'Brien"), "'O''Brien'")

    def test_nearby_same_name_rail_and_underground_keep_distinct_ids(self):
        rail_coordinates = (51.523917, -0.059568)
        underground_coordinates = (51.527222, -0.055506)
        national_rail = [
            {
                "code": "BHG",
                "name": "Bethnal Green",
                "coordinates": rail_coordinates,
            }
        ]
        points = [
            {
                "type": "RLY",
                "atco": "9100BTHNLGR",
                "naptan_code": "",
                "name": "Bethnal Green Rail Station",
                "short_name": "",
                "indicator": "",
                "locality_code": "E0034834",
                "coordinates": rail_coordinates,
                "area_refs": ["910GBTHNLGR"],
            },
            {
                "type": "MET",
                "atco": "9400ZZLUBLG",
                "naptan_code": "",
                "name": "Bethnal Green Underground Station",
                "short_name": "",
                "indicator": "",
                "locality_code": "E0034834",
                "coordinates": underground_coordinates,
                "area_refs": ["940GZZLUBLG"],
            },
            {
                "type": "TMU",
                "atco": "4900ZZLUBLG1",
                "naptan_code": "",
                "name": "Bethnal Green",
                "short_name": "",
                "indicator": "North Entrance",
                "locality_code": "E0034834",
                "coordinates": (51.52732, -0.05527),
                "area_refs": ["940GZZLUBLG"],
            },
        ]
        areas = {
            "910GBTHNLGR": {
                "name": "Bethnal Green Rail Station",
                "type": "GRLS",
                "coordinates": rail_coordinates,
            },
            "940GZZLUBLG": {
                "name": "Bethnal Green Underground Station",
                "type": "GTMU",
                "coordinates": underground_coordinates,
            },
        }
        frontend = {
            "reportStations": [
                {
                    "canonicalId": "bethnal-green",
                    "name": "Bethnal Green",
                    "code": "BHG",
                }
            ],
            "stations": [
                {
                    "id": "bethnal-green",
                    "name": "Bethnal Green",
                    "lat": underground_coordinates[0],
                    "lng": underground_coordinates[1],
                    "lines": ["Central"],
                }
            ],
        }

        records, report = catalogue_from_sources(
            national_rail,
            points,
            areas,
            {"E0034834": {"locality": "Bethnal Green", "parent_locality": "London"}},
            frontend,
        )
        by_id = {record["id"]: record for record in records}

        self.assertEqual(set(by_id), {"nationalrail-bhg", "bethnal-green"})
        self.assertEqual(by_id["nationalrail-bhg"]["mode"], "rail")
        self.assertEqual(by_id["nationalrail-bhg"]["code"], "BHG")
        self.assertEqual(by_id["bethnal-green"]["mode"], "underground")
        self.assertEqual(by_id["bethnal-green"]["naptan_stop_area_codes"], ["940GZZLUBLG"])
        self.assertIn("ATCO:4900ZZLUBLG1", by_id["bethnal-green"]["source_identifiers"])
        self.assertEqual(report["rail_points_unmatched_to_nationalrail"], [])


if __name__ == "__main__":
    unittest.main()
