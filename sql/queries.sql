-- AllocIQ Report Queries (10 nested / correlated SQL queries for DBMS evaluation)
-- Each block is separated by a "-- Q<n>:" header line.

-- Q1: Students whose CGPA exceeds their own branch average (correlated subquery)
SELECT s.roll_no, s.name, s.branch, s.cgpa
FROM student s
WHERE s.cgpa > (
    SELECT AVG(s2.cgpa)
    FROM student s2
    WHERE s2.branch = s.branch
)
ORDER BY s.branch, s.cgpa DESC
LIMIT 20;

-- Q2: Students with zero eligible candidate edges in ANY category (NOT EXISTS)
SELECT s.roll_no, s.name, s.branch, s.cgpa, s.backlogs
FROM student s
WHERE NOT EXISTS (
    SELECT 1
    FROM v_candidate_edges e
    WHERE e.student_id = s.student_id
)
ORDER BY s.cgpa DESC;

-- Q3: Openings whose fill rate is below the overall average fill rate (nested aggregate)
SELECT opening_id, org_name, kind, capacity, filled, fill_pct
FROM v_opening_fill_rate
WHERE fill_pct < (
    SELECT AVG(fill_pct)
    FROM v_opening_fill_rate
)
ORDER BY fill_pct ASC, capacity DESC;

-- Q4: Students who secured their #1 placement preference under MinCostMaxFlow
SELECT s.roll_no, s.name, s.branch, s.cgpa, o.org_name
FROM v_allocation_detail d
JOIN student s ON s.student_id = d.student_id
JOIN opening o ON o.opening_id = d.opening_id
WHERE d.algorithm = 'MinCostMaxFlow'
  AND d.kind = 'PLACEMENT'
  AND d.pref_rank = 1
ORDER BY s.roll_no;

-- Q5: Students holding BOTH a Placement AND an Internship (IN with nested selects)
SELECT s.roll_no, s.name, s.branch, s.cgpa
FROM student s
WHERE s.student_id IN (
    SELECT student_id
    FROM v_allocation_detail
    WHERE algorithm = 'MinCostMaxFlow' AND kind = 'PLACEMENT'
)
  AND s.student_id IN (
    SELECT student_id
    FROM v_allocation_detail
    WHERE algorithm = 'MinCostMaxFlow' AND kind = 'INTERNSHIP'
)
ORDER BY s.cgpa DESC;

-- Q6: Skills demanded by openings that still have unfilled seats (nested IN)
SELECT sk.skill_name, COUNT(DISTINCT os.opening_id) AS openings_with_vacancies
FROM opening_skill os
JOIN skill sk ON sk.skill_id = os.skill_id
WHERE os.opening_id IN (
    SELECT opening_id
    FROM v_opening_fill_rate
    WHERE filled < capacity
)
GROUP BY sk.skill_name
ORDER BY openings_with_vacancies DESC, sk.skill_name;

-- Q7: Branches whose placement rate beats the college-wide rate (subquery in HAVING)
SELECT s.branch,
       COUNT(*) AS students,
       SUM(CASE WHEN d.student_id IS NOT NULL THEN 1 ELSE 0 END) AS placed,
       ROUND(100.0 * SUM(CASE WHEN d.student_id IS NOT NULL THEN 1 ELSE 0 END) / COUNT(*), 1) AS placed_pct
FROM student s
LEFT JOIN v_allocation_detail d
       ON d.student_id = s.student_id
      AND d.algorithm = 'MinCostMaxFlow'
      AND d.kind = 'PLACEMENT'
GROUP BY s.branch
HAVING 100.0 * SUM(CASE WHEN d.student_id IS NOT NULL THEN 1 ELSE 0 END) / COUNT(*) > (
    SELECT 100.0 * COUNT(d2.student_id) / COUNT(DISTINCT s2.student_id)
    FROM student s2
    LEFT JOIN v_allocation_detail d2
           ON d2.student_id = s2.student_id
          AND d2.algorithm = 'MinCostMaxFlow'
          AND d2.kind = 'PLACEMENT'
)
ORDER BY placed_pct DESC;

-- Q8: Students placed by MinCostMaxFlow in PLACEMENT but NOT by Greedy (EXCEPT)
SELECT s.roll_no, s.name, s.branch, s.cgpa
FROM student s
WHERE s.student_id IN (
    SELECT student_id FROM v_allocation_detail WHERE algorithm = 'MinCostMaxFlow' AND kind = 'PLACEMENT'
    EXCEPT
    SELECT student_id FROM v_allocation_detail WHERE algorithm = 'Greedy' AND kind = 'PLACEMENT'
)
ORDER BY s.cgpa DESC;

-- Q9: Top 5 most competitive openings by eligible applicants per seat (join + derived table)
SELECT o.org_name,
       o.kind,
       o.capacity,
       x.applicants,
       ROUND(1.0 * x.applicants / o.capacity, 2) AS applicants_per_seat
FROM opening o
JOIN (
    SELECT opening_id, COUNT(*) AS applicants
    FROM v_candidate_edges
    GROUP BY opening_id
) x ON x.opening_id = o.opening_id
ORDER BY applicants_per_seat DESC
LIMIT 5;

-- Q10: Data-quality repair summary produced by the ETL cleaning pipeline
SELECT issue, COUNT(*) AS occurrences
FROM data_quality_log
GROUP BY issue
ORDER BY occurrences DESC, issue;
