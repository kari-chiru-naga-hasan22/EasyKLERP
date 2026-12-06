from api.scrapers.cgpa import normalize_term_info, parse_cgpa_pages


def test_normalize_term_info_from_academic_year_and_sem():
    res = normalize_term_info(academic_year="2025-2026", sem_label="Odd Sem")
    assert res["term_label"] == "2025-2026 Odd Sem"
    assert res["academic_year"] == "2025-2026"
    assert res["sem_type"] == "Odd"
    assert res["term_sort_key"] == 20251

    res_summer = normalize_term_info(academic_year="2024-25", sem_label="Summer")
    assert res_summer["term_label"] == "2024-2025 Summer Term"
    assert res_summer["sem_type"] == "Summer"
    assert res_summer["term_sort_key"] == 20243


def test_normalize_term_info_from_exam_month_year():
    assert normalize_term_info(exam_month_year="DEC-2024")["term_label"] == "2024-2025 Odd Sem"
    assert normalize_term_info(exam_month_year="JAN-2025")["term_label"] == "2024-2025 Odd Sem"
    assert normalize_term_info(exam_month_year="MAY-2025")["term_label"] == "2024-2025 Even Sem"
    assert normalize_term_info(exam_month_year="JUL-2025")["term_label"] == "2024-2025 Summer Term"
    assert normalize_term_info(exam_month_year="2027-11")["term_label"] == "2027-2028 Odd Sem"


def test_parse_cgpa_pages_path_b_cross_reference_and_summaries():
    html = """
    <html><body>
      <div>CGPA: 8.75</div>
      <table>
        <thead>
          <tr>
            <th>S.No</th><th>Course Code</th><th>Course Name</th>
            <th>Grade</th><th>Grade Point</th><th>Credits</th><th>Term</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>1</td><td>22UC0021</td><td>Course One</td><td>A+</td><td>9</td><td>4</td><td>Semester</td></tr>
          <tr><td>2</td><td>23EC1202</td><td>Course Two</td><td>A</td><td>8</td><td>3</td><td>Semester</td></tr>
          <tr><td>3</td><td>23NC0001</td><td>Non-GPA Pass</td><td>P</td><td>0</td><td>0</td><td>Semester</td></tr>
          <tr><td>4</td><td>99TR0001</td><td>Transfer Course</td><td>O</td><td>10</td><td>2</td><td>Semester</td></tr>
        </tbody>
      </table>
    </body></html>
    """
    course_term_map = {
        "22UC0021": [{"term_label": "2024-2025 Odd Sem", "academic_year": "2024-2025", "sem_type": "Odd", "term_sort_key": 20241}],
        "23EC1202": [{"term_label": "2025-2026 Even Sem", "academic_year": "2025-2026", "sem_type": "Even", "term_sort_key": 20252}],
        "23NC0001": [{"term_label": "2025-2026 Even Sem", "academic_year": "2025-2026", "sem_type": "Even", "term_sort_key": 20252}],
    }
    parsed = parse_cgpa_pages([html], course_term_map=course_term_map)
    courses = {c["course_code"]: c for c in parsed["courses"]}
    assert courses["22UC0021"]["term_label"] == "2024-2025 Odd Sem"
    assert courses["23EC1202"]["term_label"] == "2025-2026 Even Sem"
    assert courses["99TR0001"]["term_label"] == "Other / Unmapped"

    summaries = parsed["semester_summaries"]
    assert [s["term_sort_key"] for s in summaries] == [0, 20241, 20252]
    even_sum = next(s for s in summaries if s["term_label"] == "2025-2026 Even Sem")
    assert even_sum["course_count"] == 2
    assert even_sum["credits"] == 3.0
    assert even_sum["sgpa"] == 8.0
