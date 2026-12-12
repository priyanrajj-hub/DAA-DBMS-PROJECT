-- AllocIQ Analytical & Graph SQL Views

-- Intermediate eligibility filter (CGPA, backlogs, branch) with matched skill counts.
CREATE VIEW v_edge_raw AS
SELECT p.student_id,
       p.opening_id,
       o.kind,
       p.rank AS pref_rank,
       s.cgpa,
       s.branch,
       (SELECT COUNT(*)
          FROM opening_skill os
          JOIN student_skill ss ON ss.skill_id = os.skill_id AND ss.student_id = s.student_id
         WHERE os.opening_id = o.opening_id) AS skills_matched,
       (SELECT COUNT(*)
          FROM opening_skill os
         WHERE os.opening_id = o.opening_id) AS skills_required
FROM preference p
JOIN student s ON s.student_id = p.student_id
JOIN opening o ON o.opening_id = p.opening_id
WHERE s.cgpa     >= o.min_cgpa
  AND s.backlogs <= o.max_backlogs
  AND EXISTS (
      SELECT 1
        FROM opening_branch ob
       WHERE ob.opening_id = o.opening_id
         AND ob.branch = s.branch
  );

-- Bipartite graph edges = eligible AND preferred (student, opening) pairs with >= 1 matched skill.
-- Company score (0-100) = 50 * skill coverage + 5 * CGPA.
CREATE VIEW v_candidate_edges AS
SELECT student_id,
       opening_id,
       kind,
       pref_rank,
       cgpa,
       skills_matched,
       skills_required,
       CAST(ROUND(50.0 * skills_matched / MAX(skills_required, 1) + 5.0 * cgpa) AS INTEGER) AS score
FROM v_edge_raw
WHERE skills_matched >= 1;

-- Latest algo_run per (algorithm, kind) so re-runs never duplicate rows in reporting views.
CREATE VIEW v_latest_algo_run AS
SELECT r.*
FROM algo_run r
WHERE r.run_id = (
    SELECT MAX(r2.run_id)
      FROM algo_run r2
     WHERE r2.algorithm = r.algorithm
       AND r2.kind = r.kind
);

-- Detailed allocations joined with latest runs and preference rank (LEFT JOIN preserves manual overrides).
CREATE VIEW v_allocation_detail AS
SELECT r.run_id,
       r.algorithm,
       r.kind,
       a.student_id,
       a.opening_id,
       p.rank AS pref_rank,
       a.is_manual_override,
       a.offer_status
FROM allocation a
JOIN v_latest_algo_run r ON r.run_id = a.run_id
LEFT JOIN preference p   ON p.student_id = a.student_id AND p.opening_id = a.opening_id;

-- Canonical optimal allocation (MinCostMaxFlow) with student & opening attributes.
CREATE VIEW v_final_allocation AS
SELECT s.student_id,
       s.roll_no,
       s.name,
       s.branch,
       s.cgpa,
       d.kind,
       o.opening_id,
       o.org_name,
       o.title,
       o.logo_url,
       o.brand_color,
       o.package_display,
       o.location,
       d.pref_rank,
       d.is_manual_override,
       d.offer_status
FROM v_allocation_detail d
JOIN student s ON s.student_id = d.student_id
JOIN opening o ON o.opening_id = d.opening_id
WHERE d.algorithm = 'MinCostMaxFlow';

-- Fill rate per opening under MinCostMaxFlow.
CREATE VIEW v_opening_fill_rate AS
SELECT o.opening_id,
       o.org_name,
       o.kind,
       o.title,
       o.logo_url,
       o.brand_color,
       o.package_display,
       o.location,
       o.capacity,
       COUNT(d.student_id) AS filled,
       ROUND(100.0 * COUNT(d.student_id) / o.capacity, 1) AS fill_pct
FROM opening o
LEFT JOIN v_allocation_detail d
       ON d.opening_id = o.opening_id
      AND d.algorithm = 'MinCostMaxFlow'
GROUP BY o.opening_id;

-- Students without a PLACEMENT seat under MinCostMaxFlow.
CREATE VIEW v_unplaced_students AS
SELECT s.student_id,
       s.roll_no,
       s.name,
       s.branch,
       s.cgpa,
       s.backlogs
FROM student s
WHERE NOT EXISTS (
    SELECT 1
      FROM v_allocation_detail d
     WHERE d.student_id = s.student_id
       AND d.algorithm = 'MinCostMaxFlow'
       AND d.kind = 'PLACEMENT'
);

-- Branch-wise placement breakdown under MinCostMaxFlow.
CREATE VIEW v_branch_placement AS
SELECT s.branch,
       COUNT(*) AS students,
       SUM(CASE WHEN d.student_id IS NOT NULL THEN 1 ELSE 0 END) AS placed,
       ROUND(100.0 * SUM(CASE WHEN d.student_id IS NOT NULL THEN 1 ELSE 0 END) / COUNT(*), 1) AS placed_pct
FROM student s
LEFT JOIN v_allocation_detail d
       ON d.student_id = s.student_id
      AND d.algorithm = 'MinCostMaxFlow'
      AND d.kind = 'PLACEMENT'
GROUP BY s.branch;

-- Side-by-side metrics across latest runs of all algorithms per category.
CREATE VIEW v_algo_comparison AS
SELECT run_id,
       algorithm,
       kind,
       matched,
       ROUND(avg_rank, 2) AS avg_rank,
       top_choice,
       blocking_pairs,
       ROUND(runtime_ms, 3) AS runtime_ms,
       augmentations
FROM v_latest_algo_run
ORDER BY kind, matched DESC, avg_rank;
