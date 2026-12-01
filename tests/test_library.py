from api.scrapers.library import parse_library_html, parse_nodue_html


def test_parse_library_html_active_and_empty():
    html = """
    <table>
      <thead>
        <tr>
          <th>S.No</th>
          <th>Accession No</th>
          <th>Book Title</th>
          <th>Author</th>
          <th>Issue Date</th>
          <th>Due Date</th>
          <th>Fine</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>1</td>
          <td>KLU-10482</td>
          <td>Wireless Sensor Networks</td>
          <td>A. Swami</td>
          <td>18-11-2026</td>
          <td>01-01-2020</td>
          <td>₹40</td>
        </tr>
      </tbody>
    </table>
    """
    parsed = parse_library_html(html)
    assert len(parsed["issued_books"]) == 1
    book = parsed["issued_books"][0]
    assert book["title"] == "Wireless Sensor Networks"
    assert book["accession_no"] == "KLU-10482"
    assert book["fine_inr"] == 40.0
    assert book["status"] == "Overdue"

    empty_html = """
    <table>
      <thead><tr><th>Book Title</th><th>Due Date</th></tr></thead>
      <tbody><tr><td colspan="2">No results found.</td></tr></tbody>
    </table>
    """
    empty_parsed = parse_library_html(empty_html)
    assert empty_parsed["issued_books"] == []
    assert empty_parsed["history"] == []


def test_parse_nodue_html_cleared_and_pending():
    html = """
    <table>
      <thead>
        <tr><th>Department</th><th>Status</th><th>Remarks</th><th>Dues</th></tr>
      </thead>
      <tbody>
        <tr><td>Central Library</td><td>Cleared</td><td>No dues</td><td>0</td></tr>
        <tr><td>ECE Lab</td><td>Pending</td><td>Kit pending</td><td>150</td></tr>
      </tbody>
    </table>
    """
    rows = parse_nodue_html(html)
    assert len(rows) == 2
    assert rows[0]["department"] == "Central Library"
    assert rows[0]["status"] == "Cleared"
    assert rows[0]["dues_inr"] == 0.0
    assert rows[1]["status"] == "Pending"
    assert rows[1]["dues_inr"] == 150.0
