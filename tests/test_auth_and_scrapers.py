from api.auth import decrypt_payload, encrypt_payload
from api.scrapers.fees import extract_payment_for_dropdown, parse_payment_option_text
from api.scrapers.hallticket import parse_hallticket_response


def test_fernet_round_trip():
    data = {"username": "2400030104", "cookies": {"PHPSESSID": "abc123"}}
    token = encrypt_payload(data)
    assert decrypt_payload(token) == data
    assert decrypt_payload("invalid-token") is None


def test_fee_option_parsing():
    assert parse_payment_option_text("Condonation Fine-500", "Exam Section") == {
        "category": "Exam Section",
        "item": "Condonation Fine",
        "price": 500,
        "raw": "Condonation Fine-500",
    }
    assert parse_payment_option_text("Photo Copy of Answer script-0", "Exam Section")["price"] == 0
    assert parse_payment_option_text("Select Payment Item", "Exam Section") is None

    html = '''
    <select id="catid-2">
      <option value="">Select Payment Item</option>
      <option value="1">Migration Fee-150</option>
      <option value="2">Revaluation Fee-1000</option>
      <option value="3">Condonation Fine-500</option>
    </select>
    '''
    items = extract_payment_for_dropdown(html, "Certificates")
    assert len(items) == 3
    assert items[1]["price"] == 1000


def test_hallticket_graceful_500():
    res = parse_hallticket_response(500, "<html>Internal Server Error</html>")
    assert res["published"] is False
    assert "not yet published" in res["message"].lower()
