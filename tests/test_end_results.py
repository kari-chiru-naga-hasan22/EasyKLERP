import pytest
from bs4 import BeautifulSoup
from api.scrapers.exams import resolve_klerp_select, parse_end_results_table

SAMPLE_SEMENDRESULT_HTML = """
<!DOCTYPE html>
<html>
<body>
  <form id="studentconsolidatemarksreport" method="post">
    <select name="DynamicModel[academicyear]" id="dynamicmodel-academicyear">
      <option value="">Select Academic Year</option>
      <option value="16">2024-2025</option>
      <option value="19">2025-2026</option>
      <option value="29">2026-2027</option>
    </select>
    <select name="DynamicModel[semester]" id="dynamicmodel-semester">
      <option value="">Select Semester</option>
      <option value="1">Odd Sem</option>
      <option value="2">Even Sem</option>
      <option value="3">Summer Term</option>
    </select>
  </form>

  <!-- Table 0: Metadata Info Card -->
  <table class="table table-borderless dtls-table">
    <tr><td>Semester</td><td>Odd Sem</td></tr>
    <tr><td>UNIID</td><td>2400040466</td></tr>
    <tr><td>NAME</td><td>Kari Chiru Naga Hasan</td></tr>
  </table>

  <!-- Table 1: Course Grades Table -->
  <table class="table table-striped table-bordered">
    <thead>
      <tr>
        <th>#</th>
        <th>University Id</th>
        <th>Student Name</th>
        <th>Reg Academic Year</th>
        <th>Reg Sem</th>
        <th>Course Code</th>
        <th>Course Name</th>
        <th>Grade</th>
        <th>Grade Point</th>
        <th>Credits</th>
        <th>Promotion</th>
        <th></th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>1</td>
        <td>2400040466</td>
        <td>KARI CHIRU NAGA HASAN</td>
        <td>2025-2026</td>
        <td>Odd Sem</td>
        <td>24EC2106</td>
        <td>PROCESSORS AND CONTROLLERS</td>
        <td>B+</td>
        <td>7</td>
        <td>4</td>
        <td>P</td>
        <td><a href="/index.php?r=studentinfo%2Fstudentendexamresult%2Fview&id=mock1">View</a></td>
      </tr>
      <tr>
        <td>2</td>
        <td>2400040466</td>
        <td>KARI CHIRU NAGA HASAN</td>
        <td>2025-2026</td>
        <td>Odd Sem</td>
        <td>24EC2105</td>
        <td>SIGNALS AND COMMUNICATION SYSTEMS</td>
        <td>A</td>
        <td>8</td>
        <td>4</td>
        <td>P</td>
        <td><a href="/index.php?r=studentinfo%2Fstudentendexamresult%2Fview&id=mock2">View</a></td>
      </tr>
    </tbody>
  </table>
</body>
</html>
"""

def test_resolve_klerp_select():
    soup = BeautifulSoup(SAMPLE_SEMENDRESULT_HTML, "html.parser")
    
    # Value match
    assert resolve_klerp_select(soup, "dynamicmodel-academicyear", "19") == "19"
    assert resolve_klerp_select(soup, "dynamicmodel-semester", "1") == "1"
    
    # Label match
    assert resolve_klerp_select(soup, "dynamicmodel-academicyear", "2025-2026") == "19"
    assert resolve_klerp_select(soup, "dynamicmodel-academicyear", "2024-2025") == "16"
    assert resolve_klerp_select(soup, "dynamicmodel-semester", "Odd Sem") == "1"
    assert resolve_klerp_select(soup, "dynamicmodel-semester", "Even Sem") == "2"
    
    # Case insensitive keyword
    assert resolve_klerp_select(soup, "dynamicmodel-semester", "odd") == "1"
    assert resolve_klerp_select(soup, "dynamicmodel-semester", "even") == "2"

def test_parse_end_results_table_filters_metadata_and_extracts_grades():
    rows = parse_end_results_table(SAMPLE_SEMENDRESULT_HTML)
    assert len(rows) == 2
    
    # Row 1
    assert rows[0]["Course Code"] == "24EC2106"
    assert rows[0]["Course Name"] == "PROCESSORS AND CONTROLLERS"
    assert rows[0]["Grade"] == "B+"
    assert rows[0]["Grade Point"] == "7"
    assert rows[0]["Credits"] == "4"
    assert rows[0]["Promotion"] == "P"
    assert rows[0]["detail_url"] == "/index.php?r=studentinfo%2Fstudentendexamresult%2Fview&id=mock1"
    
    # Row 2
    assert rows[1]["Course Code"] == "24EC2105"
    assert rows[1]["Grade"] == "A"
    assert rows[1]["Grade Point"] == "8"
