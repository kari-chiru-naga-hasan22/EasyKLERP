import pytest
from api.scrapers.exams import (
    parse_consolidate_info,
    parse_semendresult_summary,
    safe_mark,
    is_safe_booklet_url,
)

SAMPLE_CONSOLIDATE_MODAL_HTML = """
<div class="student-consolidate-marks-info">
  <table class="table table-striped table-bordered detail-view">
    <tbody>
      <tr><th>Course Code</th><td>24EC2106</td></tr>
      <tr><th>Course Name</th><td>PROCESSORS AND CONTROLLERS</td></tr>
      <tr><th>Internal Marks</th><td>39</td></tr>
      <tr><th>External Marks</th><td>26</td></tr>
      <tr><th>Total Marks</th><td>65</td></tr>
      <tr><th>External Theory Marks</th><td>13</td></tr>
      <tr><th>External Theory Status</th><td>P</td></tr>
      <tr><th>External Labs Marks</th><td>13</td></tr>
      <tr><th>External Labs Status</th><td>P</td></tr>
    </tbody>
  </table>
</div>
"""

SAMPLE_PASS_ONLY_MODAL_HTML = """
<div class="student-consolidate-marks-info">
  <table class="table table-striped table-bordered detail-view">
    <tbody>
      <tr><th>Course Code</th><td>23UC0013</td></tr>
      <tr><th>Course Name</th><td>Universal Human Values</td></tr>
      <tr><th>Internal Marks</th><td>NA</td></tr>
      <tr><th>External Marks</th><td>-</td></tr>
      <tr><th>Total Marks</th><td></td></tr>
      <tr><th>External Theory Marks</th><td>0</td></tr>
      <tr><th>External Theory Status</th><td>NA</td></tr>
      <tr><th>External Labs Marks</th><td>NA</td></tr>
      <tr><th>External Labs Status</th><td>NA</td></tr>
    </tbody>
  </table>
</div>
"""

SAMPLE_SUMMARY_HTML = """
<div class="mb-2">
  <b>Registered Credits</b> <span class="badge text-bg-light">23.00</span>
  <b>Obtained Credits</b> <span class="badge text-bg-light">23.00</span>
  <b>Cumulative</b> <span class="badge text-bg-light">176.50</span>
  <b>SGPA</b> <span class="badge text-bg-light">7.67</span>
</div>
"""


def test_safe_mark():
    assert safe_mark("39") == 39
    assert safe_mark("26.5") == 26.5
    assert safe_mark("40.0") == 40
    assert safe_mark("") is None
    assert safe_mark(None) is None
    assert safe_mark("NA") is None
    assert safe_mark("N/A") is None
    assert safe_mark("-") is None
    assert safe_mark("AB") is None
    assert safe_mark("ABSENT") is None


def test_parse_consolidate_info_standard():
    marks = parse_consolidate_info(SAMPLE_CONSOLIDATE_MODAL_HTML)
    assert marks["internal_marks"] == 39
    assert marks["external_marks"] == 26
    assert marks["total_marks"] == 65
    assert marks["external_theory_marks"] == 13
    assert marks["external_theory_status"] == "P"
    assert marks["external_labs_marks"] == 13
    assert marks["external_labs_status"] == "P"


def test_parse_consolidate_info_pass_only():
    marks = parse_consolidate_info(SAMPLE_PASS_ONLY_MODAL_HTML)
    assert marks["internal_marks"] is None
    assert marks["external_marks"] is None
    assert marks["total_marks"] is None
    assert marks["external_theory_status"] == "NA"
    assert marks["external_labs_marks"] is None


def test_parse_semendresult_summary():
    summary = parse_semendresult_summary(SAMPLE_SUMMARY_HTML)
    assert summary["registered_credits"] == 23.0
    assert summary["obtained_credits"] == 23.0
    assert summary["cumulative_points"] == 176.5
    assert summary["sgpa"] == 7.67


def test_ssrf_validation_for_detail_url():
    # Valid KLERP detail URLs
    assert is_safe_booklet_url("/index.php?r=studentinfo%2Fstudentendexamresult%2Fview&id=abc") is True
    assert is_safe_booklet_url("https://newerp.kluniversity.in/index.php?r=studentinfo/view") is True

    # Malicious URLs
    assert is_safe_booklet_url("http://169.254.169.254/latest/meta-data/") is False
    assert is_safe_booklet_url("https://malicious-site.com/exploit") is False
