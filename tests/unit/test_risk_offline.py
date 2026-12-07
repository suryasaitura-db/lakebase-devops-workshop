"""Risk board: the endpoint degrades instead of failing (written before the code)."""
from tests.unit.test_api_offline import client


def test_risk_endpoint_never_500s_without_a_database():
    r = client.get("/api/risk")
    assert r.status_code == 200
    body = r.json()
    assert body["source"] == "synthetic" and body["available"] is False
    assert body["owners"] == [] and body["overdue"] == []
