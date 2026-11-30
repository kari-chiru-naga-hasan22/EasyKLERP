from api.scrapers.exams import (
    _collect_answer_scripts,
    is_safe_booklet_url,
    natural_sort_key,
    parse_answer_scripts_table,
    parse_booklet_page,
    sanitize_klerp_url,
)


def test_sanitize_klerp_url():
    # Preserves encrypted binary tokens without double unquoting corruption
    url = "/index.php?r=studentinfo%2Fstudentendexamresult%2Fview_my_booklet&amp;id=%B0pa%1F%7Fd%DA"
    cleaned = sanitize_klerp_url(url)
    assert "&amp;" not in cleaned
    assert "%B0pa%1F%7Fd%DA" in cleaned
    assert is_safe_booklet_url(cleaned) is True

    # Re-encodes raw unprintable control characters safely
    raw_with_ctrl = "/index.php?r=test&id=\xb0pa\x1f\x7fd"
    sanitized = sanitize_klerp_url(raw_with_ctrl)
    assert "\x1f" not in sanitized
    assert "\xb0" not in sanitized
    assert "%1F" in sanitized
    assert "%B0" in sanitized
    assert is_safe_booklet_url(sanitized) is True

    # Critical: unquoted '#' in query string must be preserved as '%23' so httpx does not truncate as fragment
    token_with_hash = "/index.php?r=studentinfo/view_my_booklet&id=abc#123!xyz"
    hash_sanitized = sanitize_klerp_url(token_with_hash)
    assert "#" not in hash_sanitized
    assert "%23123!xyz" in hash_sanitized
    assert is_safe_booklet_url(hash_sanitized) is True


def test_is_safe_booklet_url():
    # Valid KLERP URLs
    assert is_safe_booklet_url("/index.php?r=studentinfo/studentendexamresult/view_my_booklet&id=abc") is True
    assert is_safe_booklet_url("https://newerp.kluniversity.in/index.php?r=test") is True
    assert is_safe_booklet_url("https://kluniversity.in/exams/script.pdf") is True

    # Malicious or SSRF URLs
    assert is_safe_booklet_url("https://evil.com/steal-cookie") is False
    assert is_safe_booklet_url("http://169.254.169.254/latest/meta-data/") is False
    assert is_safe_booklet_url("http://localhost:8000/api/secret") is False
    assert is_safe_booklet_url("https://attacker.kluniversity.in.evil.org") is False
    assert is_safe_booklet_url("") is False
    assert is_safe_booklet_url(None) is False


def test_natural_sort_key():
    questions = ["10.A", "2.B", "1.A", "1.B", "2.A"]
    sorted_q = sorted(questions, key=natural_sort_key)
    assert sorted_q == ["1.A", "1.B", "2.A", "2.B", "10.A"]


def test_parse_booklet_page_scorecard_and_klerp_minus_two_rule():
    sample_html = """
    <div class="programs-offered-info-form">
      <h4 class="redflag">SEM-EXAM2 : -24EC2229F-WIRELESS SENSOR NETWORKS</h4>
      <div class="card">
        <div class="mb-0 pb-0">Student Name :  <span class="fs-5">KARI CHIRU NAGA HASAN</span></div>
        <div id="marktable">
          <table class="table table-bordered">
            <thead>
              <tr>
                <th>Question No's</th>
                <th>Max. Marks</th>
                <th>Obtained Marks</th>
                <th>Remarks Marks</th>
                <th>Evaluator Name</th>
                <th>Evaluator Uniid</th>
              </tr>
            </thead>
            <tbody>
              <tr><td>2.A</td><td>4</td><td>4</td><td>Good derivation</td><td>Dr. Ramesh</td><td>9627</td></tr>
              <tr><td>1.B</td><td>2</td><td>2</td><td></td><td>Dr. Ramesh</td><td>9627</td></tr>
              <tr><td>1.A</td><td>2</td><td>2</td><td></td><td>Dr. Ramesh</td><td>9627</td></tr>
              <tr><td>3.A</td><td>6</td><td>-2</td><td>Student opted for Q4</td><td>Dr. Ramesh</td><td>9627</td></tr>
              <tr><td>4.A</td><td>6</td><td>5</td><td>Well written</td><td>Dr. Ramesh</td><td>9627</td></tr>
              <tr><td>5.A</td><td>6</td><td>AB</td><td>Absent</td><td>Dr. Maloji</td><td>841</td></tr>
              <tr><td>10.A</td><td>6</td><td>6</td><td>Complete answer</td><td>Dr. Maloji</td><td>841</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
    <script>
      var url ="index.php?r=studentinfo/studentendexamresult/download_script_frompath&id=sample_token_pdf";
    </script>
    """

    data = parse_booklet_page(sample_html)

    # Header details
    assert "24EC2229F" in data["title"]
    assert "WIRELESS SENSOR NETWORKS" in data["title"]
    assert data["student_name"] == "KARI CHIRU NAGA HASAN"
    assert data["pdf_url"] == "index.php?r=studentinfo/studentendexamresult/download_script_frompath&id=sample_token_pdf"

    # Natural sorting verification
    q_order = [q["question_no"] for q in data["questions"]]
    assert q_order == ["1.A", "1.B", "2.A", "3.A", "4.A", "5.A", "10.A"]

    # KLERP -2 Rule check on Q3.A
    q3a = next(q for q in data["questions"] if q["question_no"] == "3.A")
    assert q3a["not_attempted"] is True
    assert q3a["obtained_marks"] is None
    assert q3a["remarks"] == "Student opted for Q4"

    # Check on Q5.A (AB)
    q5a = next(q for q in data["questions"] if q["question_no"] == "5.A")
    assert q5a["not_attempted"] is True
    assert q5a["obtained_marks"] is None

    # Attempted question check on Q4.A
    q4a = next(q for q in data["questions"] if q["question_no"] == "4.A")
    assert q4a["not_attempted"] is False
    assert q4a["obtained_marks"] == 5
    assert q4a["evaluator_name"] == "Dr. Ramesh"
    assert q4a["evaluator_uniid"] == "9627"

    # Summary verification
    # Attempted questions: 1.A (2), 1.B (2), 2.A (4), 4.A (5), 10.A (6) -> Total: 19
    # Attempted max: 2 + 2 + 4 + 6 + 6 = 20
    # Paper max: 2 + 2 + 4 + 6 + 6 + 6 + 6 = 32
    summary = data["summary"]
    assert summary["total_obtained"] == 19
    assert summary["attempted_max"] == 20
    assert summary["paper_max"] == 32
    assert summary["attempted_count"] == 5
    assert summary["not_attempted_count"] == 2
    assert summary["remarks_count"] == 5


def test_collect_answer_scripts_extraction():
    table_html = """
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Course Code</th>
          <th>COurse Name</th>
          <th>Academic Year</th>
          <th>Semester</th>
          <th>Study Year</th>
          <th>Type</th>
          <th>Exam</th>
          <th>Eval No</th>
          <th>View Booklet</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>1</td>
          <td>24EC2229F</td>
          <td>WIRELESS SENSOR NETWORKS</td>
          <td>2026-2027</td>
          <td>Odd Sem</td>
          <td>3</td>
          <td>sem-in</td>
          <td>SEM-EXAM2</td>
          <td>1</td>
          <td>
            <a class="crudjax3" href="/index.php?r=studentinfo/view_my_booklet&id=123">Booklet</a>
            <a class="crudjax3" href="/index.php?r=studentinfo/apply_for_revaluation&id=123">Apply Revaluation</a>
          </td>
        </tr>
        <tr>
          <td>2</td>
          <td>24EDS3101A</td>
          <td>ADVANCED EMBEDDED SYSTEMS</td>
          <td>2026-2027</td>
          <td>Odd Sem</td>
          <td>3</td>
          <td>sem-in</td>
          <td>SEM-EXAM1</td>
          <td>1</td>
          <td>Pending Digitization</td>
        </tr>
      </tbody>
    </table>
    """

    rows = _collect_answer_scripts([table_html])
    assert len(rows) == 2

    # Verify dedicated parser does NOT produce duplicate columns or raw generic headers
    for r in rows:
        assert "COurse Name" not in r
        assert "View Booklet" not in r
        assert "#" not in r

    # Row 1 with booklet and reval
    r1 = rows[0]
    assert r1["course_code"] == "24EC2229F"
    assert r1["course_name"] == "WIRELESS SENSOR NETWORKS"
    assert r1["academic_year"] == "2026-2027"
    assert r1["semester"] == "Odd Sem"
    assert r1["study_year"] == "3"
    assert r1["type"] == "sem-in"
    assert r1["exam"] == "SEM-EXAM2"
    assert r1["eval_no"] == "1"
    assert r1["booklet_url"] == "/index.php?r=studentinfo/view_my_booklet&id=123"
    assert r1["revaluation_available"] is True
    assert r1["revaluation_url"] == "/index.php?r=studentinfo/apply_for_revaluation&id=123"

    # Row 2 without booklet
    r2 = rows[1]
    assert r2["course_code"] == "24EDS3101A"
    assert r2["course_name"] == "ADVANCED EMBEDDED SYSTEMS"
    assert r2["booklet_url"] is None
    assert r2["revaluation_available"] is False
    assert r2["revaluation_url"] is None
