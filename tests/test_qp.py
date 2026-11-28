from bs4 import BeautifulSoup
from api.scrapers.exams import is_safe_booklet_url, natural_sort_key, parse_qp_paper_html


def test_qp_ssrf_host_validation():
    # Safe URLs
    assert is_safe_booklet_url("/index.php?r=studentinfo/studentendexamresult/viewqp&id=xyz") is True
    assert is_safe_booklet_url("https://newerp.kluniversity.in/index.php?r=viewqp") is True
    assert is_safe_booklet_url("https://kluniversity.in/assets/diagram.png") is True

    # Dangerous / SSRF URLs
    assert is_safe_booklet_url("http://169.254.169.254/latest/meta-data/") is False
    assert is_safe_booklet_url("https://attacker.site/leak") is False
    assert is_safe_booklet_url("http://localhost:8000/internal") is False
    assert is_safe_booklet_url("") is False
    assert is_safe_booklet_url(None) is False


def test_qp_question_codes_natural_sorting():
    raw_label = "1.F-1.E-1.D-1.C-1.B-1.A-2.D-2.C-2.B-2.A-10.B-10.A-3.A"
    raw_codes = [c.strip() for c in raw_label.split("-") if c.strip()]
    sorted_codes = sorted(raw_codes, key=natural_sort_key)
    assert sorted_codes == [
        "1.A",
        "1.B",
        "1.C",
        "1.D",
        "1.E",
        "1.F",
        "2.A",
        "2.B",
        "2.C",
        "2.D",
        "3.A",
        "10.A",
        "10.B",
    ]


def test_parse_qp_paper_html_sanitization_and_asset_rewriting():
    raw_html = """
    <table>
      <tr>
        <th colspan="8">
          <span><img src="/images/klulogo.png"></span>
          B.Tech - Even Sem : Semester in Exam-I<br>
          Academic Year:2025-2026<br>
          <b>24EC2210 - NETWORK PROTOCOLS AND SECURITY</b><br>
          Set No: 3
        </th>
      </tr>
      <tr>
        <td colspan="2">Time: 90min</td>
        <td colspan="4">Max.Marks: 50</td>
      </tr>
      <tr>
        <td>S.NO</td>
        <td class="qpinstr">Answer All Questions</td>
        <td>Marks</td>
        <td>CO</td>
        <td>CO BTL</td>
        <td>COI BTL</td>
      </tr>
      <tr>
        <td>1.F.</td>
        <td>
          <p>Find the class of address:</p>
          <script>alert('malicious')</script>
          <img src="/assets/circuit.png">
        </td>
        <td>2Marks</td>
        <td>CO2</td>
        <td>4</td>
        <td>2</td>
      </tr>
      <tr>
        <td>1.A.</td>
        <td><p>Identify types of networks.</p></td>
        <td>2Marks</td>
        <td>CO1</td>
        <td>3</td>
        <td>2</td>
      </tr>
      <tr>
        <td>2.A.</td>
        <td><p>Compute 2D parity stream.</p></td>
        <td>4Marks</td>
        <td>CO1</td>
        <td>3</td>
        <td>2</td>
      </tr>
    </table>
    <form action="/submit"><input type="text"><button>Submit</button></form>
    """

    res = parse_qp_paper_html(raw_html)

    # Header details
    assert res["academic_year"] == "2025-2026"
    assert res["course_code"] == "24EC2210"
    assert res["course_name"] == "NETWORK PROTOCOLS AND SECURITY"
    assert res["set_no"] == 3
    assert res["max_marks"] == 50
    assert "90min" in res["time"]
    assert res["instructions"] == "Answer All Questions"
    assert res["total_questions"] == 3

    # Natural sorting of questions: 1.A, 1.F, 2.A
    assert [q["q_no"] for q in res["questions"]] == ["1.A", "1.F", "2.A"]

    # Security: Script tag stripped
    q1f = next(q for q in res["questions"] if q["q_no"] == "1.F")
    assert "<script>" not in q1f["html_content"]
    assert "alert(" not in q1f["html_content"]

    # Image URL rewriting to authenticated proxy
    assert "/api/exams/qp/asset?url=" in q1f["html_content"]
    assert "newerp.kluniversity.in/assets/circuit.png" in q1f["html_content"]

    # Form stripped from raw_html
    assert "<form" not in res["raw_html"]
    assert "<button" not in res["raw_html"]


def test_qp_components_unassigned_vs_assigned_handling():
    # Test table parsing logic
    table_html = """
    <table>
      <thead>
        <tr>
          <th>#</th><th>Coursecode</th><th>Exam</th><th>Type</th><th>Mode</th><th>Setno</th><th>Questions</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>1</td>
          <td>24EC2210-NETWORK PROTOCOLS AND SECURITY</td>
          <td>Semester in Exam-I</td>
          <td>sem-in</td>
          <td>Summative</td>
          <td>3</td>
          <td><a href="/index.php?r=studentinfo/viewqp&id=xyz">1.B-1.A-2.A</a></td>
        </tr>
        <tr>
          <td>2</td>
          <td>24EC2210-NETWORK PROTOCOLS AND SECURITY</td>
          <td>ALM</td>
          <td>sem-in</td>
          <td>Formative</td>
          <td>-1</td>
          <td>No Set is Assigned</td>
        </tr>
      </tbody>
    </table>
    """

    soup = BeautifulSoup(table_html, "html.parser")
    rows = soup.find("tbody").find_all("tr")

    components = []
    for tr in rows:
        tds = tr.find_all("td")
        exam = tds[2].get_text().strip()
        set_no_raw = tds[5].get_text().strip()
        q_td = tds[6]
        q_link = q_td.find("a", href=True)

        is_unassigned = set_no_raw in ("-1", "", "-") or "no set" in q_td.get_text().lower() or q_link is None
        if is_unassigned:
            components.append({
                "exam": exam,
                "set_no": None,
                "assigned": False,
                "qp_url": None,
                "question_codes": [],
            })
        else:
            raw_codes = [c.strip() for c in q_link.get_text().split("-") if c.strip()]
            components.append({
                "exam": exam,
                "set_no": int(set_no_raw),
                "assigned": True,
                "qp_url": q_link["href"],
                "question_codes": sorted(raw_codes, key=natural_sort_key),
            })

    assert len(components) == 2

    # Row 1: Summative Assigned Set 3
    assert components[0]["exam"] == "Semester in Exam-I"
    assert components[0]["assigned"] is True
    assert components[0]["set_no"] == 3
    assert components[0]["qp_url"] == "/index.php?r=studentinfo/viewqp&id=xyz"
    assert components[0]["question_codes"] == ["1.A", "1.B", "2.A"]

    # Row 2: Formative Unassigned
    assert components[1]["exam"] == "ALM"
    assert components[1]["assigned"] is False
    assert components[1]["set_no"] is None
    assert components[1]["qp_url"] is None
    assert components[1]["question_codes"] == []
