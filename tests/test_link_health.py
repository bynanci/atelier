"""Exercise endpoint failures offline. Live museum traffic belongs in link-health.yml."""

import io
import json
import sys
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import check_links as links  # noqa: E402


class Response(io.BytesIO):
    def __init__(self, data=b"", mime="text/html", **headers):
        super().__init__(data)
        self.headers = {"Content-Type": mime, **headers}

    def getcode(self):
        return 200


class LinkHealth(unittest.TestCase):
    def setUp(self):
        pace = patch.object(links, "_pace_host")
        pace.start()
        self.addCleanup(pace.stop)
        self.work = {
            "id": "test",
            "rights": {
                "source_url": "https://www.metmuseum.org/art/collection/search/45434",
                "object_id": "JP1847",
                "status": "Public Domain (CC0)",
            },
        }
        client = patch("urllib.request.urlopen")
        self.open = client.start()
        self.addCleanup(client.stop)

    def test_chicago_has_its_own_header_and_at_most_one_request_per_second(self):
        for host in ("www.artic.edu", "api.artic.edu"):
            self.assertGreaterEqual(links._min_gap_for_host(host),1)
            self.assertEqual(links._build_headers("https://"+host)["AIC-User-Agent"], links.USER_AGENT)
        self.assertNotIn("AIC-User-Agent", links._build_headers("https://www.tate.org.uk"))

    def test_npm_does_not_depend_on_head(self):
        self.work["rights"]["source_url"] = "https://digitalarchive.npm.gov.tw/Collection/Detail/33?dep=P"
        self.open.return_value = Response()
        self.assertEqual(links.check_one(self.work, 1)["state"], "ok")
        self.assertEqual(self.open.call_args.args[0].get_method(), "GET")

    def test_head_failure_rechecked_with_get_and_404_stays_broken(self):
        error = urllib.error.HTTPError("", 555, "HEAD denied", {}, None)
        self.open.side_effect = [error, Response()]
        self.assertEqual(links.check_one(self.work, 1)["state"], "ok")
        self.assertEqual([c.args[0].get_method() for c in self.open.call_args_list], ["HEAD", "GET"])
        self.open.side_effect = urllib.error.HTTPError("", 404, "missing", {}, None)
        self.assertEqual(links.check_one(self.work, 1)["state"], "broken")

    def test_slow_page_gets_one_retry_with_a_record_of_the_timeout(self):
        self.work["rights"]["source_url"] = "https://www.tate.org.uk/art/artworks/slow"
        for first in (TimeoutError("read"), urllib.error.URLError(TimeoutError("connect"))):
            self.open.reset_mock()
            self.open.side_effect = [first, Response()]
            result = links._audit_endpoint(links.check_one, self.work, 1)
            self.assertEqual((result["state"], result["attempts"]), ("ok", 2))
            self.assertEqual(result["first_error"], str(first))
            self.assertEqual(self.open.call_count, 2)

    def test_a_second_timeout_still_fails_and_http_responses_are_final(self):
        url = "https://museum.example/manifest"
        for err, count, status in (
            (TimeoutError(), 2, "broken"),
            (urllib.error.HTTPError(url, 404, "missing", {}, None), 1, "broken"),
            (urllib.error.HTTPError(url, 429, "slow down", {}, None), 1, "warn_bot_or_gate"),
        ):
            with self.subTest(err=err):
                self.open.reset_mock()
                self.open.side_effect = err
                result = links._audit_endpoint(links.probe_iiif_endpoint, "test", "iiif_manifest", url, 1)
                self.assertEqual(result["state"], status)
                self.assertEqual(self.open.call_count, count)

    def test_search_hits_must_include_the_actual_object(self):
        self.open.side_effect = [OSError(), Response(b'{"total":1,"objectIDs":[42]}')]
        self.assertIsNone(links._verify_met_api(self.work, 1))
        self.open.side_effect = [OSError(), Response(b'{"total":2,"objectIDs":[42,45434]}')]
        self.assertEqual(links._verify_met_api(self.work, 1)["verification"], "search_id")

    def test_incorrect_accession_or_image_rights_fail(self):
        for record in (
            b'{"objectID":45434,"accessionNumber":"unrelated","isPublicDomain":true}',
            b'{"objectID":45434,"accessionNumber":"JP1847","isPublicDomain":false}',
        ):
            self.open.side_effect = [Response(), Response(record)]
            self.assertEqual(links.check_one(self.work, 1, True)["state"], "broken")

    def test_only_paginated_search_follows_the_object_request(self):
        first = json.dumps({"total": 11, "objectIDs": list(range(10))}).encode()
        self.open.side_effect = [TimeoutError(), Response(first), Response(b'{"total":11,"objectIDs":[45434]}')]
        record = links._verify_met_api(self.work, 2)
        self.assertEqual(record["verification"], "search_id")
        self.assertNotIn("met_api_public_domain", record)
        urls = [call.args[0].full_url for call in self.open.call_args_list]
        self.assertIn("/v1/objects/45434", urls[0])
        self.assertIn("/v1.1/search?q=JP1847&limit=10&offset=0", urls[1])
        self.assertIn("/v1.1/search?q=JP1847&limit=10&offset=10", urls[2])

    def test_aic_even_a_live_image_must_belong_to_the_public_work(self):
        rights = self.work["rights"]
        rights.update(
            source_url="https://www.artic.edu/artworks/16568/water-lilies",
            object_id="1933.1157",
            detail_crop_url="https://www.artic.edu/iiif/2/img-1/full/800,/0/default.jpg",
        )
        record = {
            "id": 16568,
            "main_reference_number": "1933.1157",
            "is_public_domain": True,
            "image_id": "img-1",
        }
        for change in (
            {},
            {"id": 42},
            {"main_reference_number": "123"},
            {"is_public_domain": False},
            {"image_id": "img-10"},
        ):
            with self.subTest(change=change):
                self.open.side_effect = [Response(), Response(json.dumps({"data": record | change}).encode())]
                self.assertEqual(links.check_one(self.work, 1, True)["state"], "broken" if change else "ok")
        self.open.side_effect = [Response(), OSError()]
        self.assertEqual(links.check_one(self.work, 1, True)["state"], "warn_api")

    def probe(self, data, mime="application/json", kind="iiif_manifest", cors="*", corp="cross-origin"):
        headers = {"Access-Control-Allow-Origin": cors, "Cross-Origin-Resource-Policy": corp}
        self.open.return_value = Response(data, mime, **headers)
        return links.probe_iiif_endpoint("test", kind, "https://museum.example/art", 1)

    def test_html_and_empty_manifests_cannot_pass_as_iiif(self):
        for data in (b"<html>challenge", b"{}", b'{"type":"Manifest","items":[]}'):
            self.assertEqual(self.probe(data)["state"], "broken")
        for data in (b'{"type":"Manifest","items":[{}]}', b'{"@type":"sc:Manifest","sequences":[{}]}'):
            self.assertEqual(self.probe(data)["state"], "ok")
            self.assertEqual(self.probe(data, cors="https://other.example")["state"], "warn_cors")

    def test_cross_site_embedding_and_fetch_are_distinct(self):
        args = (b"\xff\xd8\xff", "image/jpeg", "detail_crop_url")
        result = self.probe(*args, cors="")
        self.assertTrue(result["img_embed_safe"])
        self.assertFalse(result["fetch_cors_safe"])
        for policy in ("same-site", "same-origin"):
            blocked = self.probe(*args, corp=policy)
            self.assertFalse(blocked["img_embed_safe"])
            self.assertEqual(blocked["state"], "warn_corp_blocked")
        for mime in ("text/html", "image/jpeg"):
            self.assertEqual(self.probe(b"challenge", mime, "detail_crop_url")["state"], "broken")
