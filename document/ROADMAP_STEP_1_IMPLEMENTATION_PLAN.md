# Roadmap Refactoring — Step 1 Implementation Plan (Architect-Reviewed)

**Target File:** `aikichun-progress/document/ROADMAP_STEP_1_IMPLEMENTATION_PLAN.md`  
**Parent Architecture Direction:** `aikichun-progress/document/ROADMAP_REFACTORING_ANALYSIS.md`  
**Scope:** Step 1 Only (`Roadmap → Phase → Task → Subtask`)  
**Status:** Architecture-Reviewed Planning Blueprint — No source code, database migrations, or configuration files have been modified.

---

## 1. Step 1 Scope, Boundaries & Explicit Exclusions

### 1.1 Target Hierarchy for Step 1

```
Roadmap (roadmaps)
  └── Phase (phases)                          [Renamed from existing `levels`; 1:N under Roadmap]
        └── Task (tasks)                      [Renamed from existing `roadmap_stages`; holds `priority_id`, `description`, `active`]
              ├── [Leaf Mode: 0 subtasks]     → check_assignments (task_id) → CheckDefinition
              └── [Container Mode: ≥1 subtasks]
                    └── Subtask (subtasks)    [Renamed from existing `tasks`; 1:N owned via `task_id`, `position`, `is_main`]
                          └── check_assignments (subtask_id) → CheckDefinition
```

### 1.2 What Is IN Step 1
1. **Database restructuring (Flyway `V6`):**
   - Deduplicate/clone any existing `tasks` shared across multiple `roadmap_stages` in `roadmap_stage_tasks`, and deterministically handle orphaned `tasks` without losing trainee history.
   - Rename `levels → phases`, `priority_stages → priority_tasks`, old `tasks → subtasks`, and `roadmap_stages → tasks`.
   - Eliminate M:N `Subtask` reusability (`roadmap_stage_tasks` dropped; `subtasks` gets `task_id NOT NULL`, `position NOT NULL`, `is_main NOT NULL DEFAULT FALSE`, plus DB-level `is_main` uniqueness per `Task`).
   - Add `description TEXT` and `active BOOLEAN NOT NULL DEFAULT TRUE` to `tasks`; normalize `subtasks.weight` to `NOT NULL DEFAULT 10.00` with `weight > 0` checks.
   - Introduce hybrid check ownership in `check_assignments` and `trainee_check_progress` (`task_id XOR subtask_id`) via `CHECK` constraints and partial unique indexes, preserving 100% of existing trainee check history.
2. **Backend (`Aikichun`) refactoring:**
   - Consolidate roadmap hierarchy entities under `com.aikichun.domain.roadmap` (`Roadmap`, `Phase`, `Task`, `Subtask`, `PriorityTask`) and remove the obsolete `com.aikichun.domain.task` pool package.
   - Enforce concurrency-safe Leaf vs. Container `Task` mutual exclusivity, cascading delete guards across `Phase`/`Task`/`Subtask`/`CheckDefinition`, and `PROGRESSIVE` phase unlock enforcement on check toggles.
   - Unify weighted progress rollup into a single canonical formula (preserving existing progress percentages and eliminating rounding drift + redundant DB queries).
   - Update REST APIs, `DataInitializer`, and JUnit/MockMvc test suites.
3. **Frontend (`aikichun-progress`) refactoring:**
   - Update models, services, routing (`/trainee/phase/:phaseId` with ID-preserving redirect from `/trainee/level/:levelId`), Coach Builder (`RoadmapBuilderComponent`, `TaskFormDialogComponent`), Trainee Portal (`TraineeHomeComponent`, `PhaseDetailComponent`, `TaskCardComponent`, `SubtaskRowComponent`, `TaskDetailSheetComponent`, `PriorityChipComponent`), and `HomeComponent`.
   - Achieve exact mathematical parity between `TraineeRoadmapService.recalculateHierarchy()` (including live `isLocked` recomputation) and backend `DynamicProgressEngine`.

### 1.3 What Is Explicitly OUT of Step 1 (Deferred to Step 2)
- **No new top-level `Level` table, entity, repository, service, or endpoints.** `Roadmap` remains the direct parent of `Phase` in Step 1.
- **No Coach 2-page split** (`/coach/roadmap` Levels list → `/coach/roadmap/level/:levelId`). Step 1 keeps the single-page `RoadmapBuilderComponent` at `/coach/roadmap`.
- **No Trainee Level-accordion home** (auto-expanding active `Level` with collapsed `Phase`s). Step 1 keeps `TraineeHomeComponent` listing `Phase` cards directly, navigating to `/trainee/phase/:phaseId`.
- **No modifications to `aiki-backend/`** (per confirmed decision).

---

## 2. Architecture Review Findings & Critical Corrections

Independent line-by-line verification against `V5__domain_and_subscription_schema.sql`, `Aikichun`, and `aikichun-progress` surfaced **13 concrete bugs, contradictions, and overlooked risks** in the earlier draft that are corrected in this plan:

| # | Area | Finding in Actual Codebase / Earlier Draft | Required Architectural Correction in Step 1 |
| :--- | :--- | :--- | :--- |
| **1** | **DB Migration (`V6`)** | `V5` already created `idx_check_prog_task_id` on `trainee_task_check_progress(task_id)`. Creating `idx_check_prog_task_id` after renaming the column to `subtask_id` **will crash PostgreSQL** (`relation already exists`). Same issue for `idx_assignment_task_id` / `idx_assignment_check_id`. | Explicitly `ALTER INDEX IF EXISTS idx_check_prog_task_id RENAME TO idx_check_prog_subtask_id` (and rename `idx_assignment_*`) **before** creating the new `task_id` indexes. |
| **2** | **DB Migration (`V6`)** | Previously, Coach "Delete" on a task called `StageTaskService.removeTaskFromStage`, which deleted only the `roadmap_stage_tasks` join row — leaving orphaned `tasks` rows (potentially with `trainee_task_check_progress` or `trainee_task_progress`!) in production DBs. | `V6` must delete **zero-progress** orphans only, and attach **progress-bearing** orphans to a hidden inactive archive `Task` (`active = FALSE`) with `subtask.active = FALSE` so 0 trainee history is lost and active progress % is unaffected. |
| **3** | **DB Migration (`V6`)** | `V5` defined old `tasks.weight` as **nullable** (`NUMERIC(8,2) DEFAULT 10.00`), and `TaskCreateRequest`/`TaskUpdateRequest` lacked `@DecimalMin("0.01")`. Also `is_main` uniqueness had no DB constraint. | Normalize `NULL` / `<= 0` weights to `10.00` in `V6`, set `subtasks.weight NOT NULL`, add `CHECK (weight > 0)` constraints, deduplicate any duplicate `is_main`, and add `CREATE UNIQUE INDEX uq_subtasks_one_main_per_task ON subtasks(task_id) WHERE is_main = TRUE`. |
| **4** | **Hibernate Validation** | Both `application-dev.properties` and `application-prod.properties` enforce `spring.jpa.hibernate.ddl-auto=validate`. JPA `@UniqueConstraint` cannot represent PostgreSQL partial unique indexes (`WHERE ... IS NOT NULL`). | Omit `@UniqueConstraint` on `CheckAssignment` and `TraineeCheckProgress` entities (enforced by PostgreSQL partial indexes in `V6`); declare both `task` and `subtask` `@ManyToOne` as `optional = true` / `nullable = true`. |
| **5** | **Progress Math (CRITICAL)** | Earlier draft proposed excluding 0-check `Task`s from the `Phase` denominator. In the actual codebase (`RoadmapService.java:194-200`, `TraineeProgressService.java:228-230`, `trainee-roadmap.service.ts:191-192`, `TraineeRoadmapHierarchyServiceTest.java:229-236`), **all** `Stage`s (now `Task`s) are included in the `Level` (now `Phase`) denominator (`17.50%`, NOT `70.00%`). Excluding them breaks pre/post migration parity, breaks `percentageOfPhase`, and prematurely unlocks `PROGRESSIVE` phases. | **Preserve existing denominator semantics:** All active `Task`s belong in `Phase` denominator (0-check `Task` contributes `0` points against its weight); zero-check `Subtask`s remain excluded from their Container `Task` denominator. |
| **6** | **Progress Math (CRITICAL)** | `TraineeProgressService.java:194-196` returns `buildEmptyRoadmapProgress()` if `allTaskIds.isEmpty()`. In Step 1, a roadmap with **only Leaf `Task`s** and 0 `Subtask`s would erroneously return `0.00%`! | Collect both `activeLeafTaskIds` and `activeSubtaskIds`; guard each `IN (:ids)` query individually; never short-circuit solely because `activeSubtaskIds` is empty. |
| **7** | **Rounding & Double Query** | `RoadmapService.java:256-258` rounds `stageProgressPercentage` to 2 decimals before rolling up, while `TraineeProgressService.java:268-272` uses unrounded 6-decimal fractions — causing `0.01%` drift. Worse, `getTraineeRoadmapHierarchy` calls `calculateRoadmapProgress` at the end, re-querying and recomputing the entire DB twice. | Centralize unrounded `BigDecimal` (scale 6, `HALF_UP`) rollup in `DynamicProgressEngine`; compute `progressSummary` in the same pass inside `getTraineeRoadmapHierarchy` (zero redundant DB round-trips); mirror exact unrounded-fraction rollup in frontend `TraineeRoadmapService.recalculateHierarchy()`. |
| **8** | **Cascading Deletes** | Previously, deleting a `Level` or `RoadmapStage` left `tasks` and `trainee_task_check_progress` intact. Under Step 1's 1:N schema (`ON DELETE CASCADE`), deleting a `Phase` or `Task` will **permanently wipe descendant trainee progress**. Earlier draft missed `PhaseService.deletePhase` and `CheckDefinitionService.deleteCheckDefinition`! | Guard `PhaseService.deletePhase`, `TaskService.deleteTask`, `SubtaskService.deleteSubtask`, AND `CheckDefinitionService.deleteCheckDefinition` against `trainee_check_progress` (and `trainee_task_progress`), returning `409 Conflict` and directing coaches to deactivate (`active = false`). |
| **9** | **Container Mode & Inactive Subtasks** | Earlier draft defined Leaf Mode as `activeSubtasks.isEmpty()`. If a coach deactivates all subtasks of a Container `Task`, treating it as a Leaf would allow adding task-level checks on top of existing inactive subtasks and their history! | Define structural mode strictly as **`isContainer = subtaskRepository.existsByTaskId(taskId)`** (all subtasks, active or inactive). Progress calculation still evaluates only active subtasks (yielding `0.00%` if none are active). |
| **10** | **Leaf → Container Deadlock** | `TraineeProgressService.toggleCheckProgress` updates unchecked rows to `completed = false` instead of deleting them. A strict `existsByTaskId` check would permanently block converting a Leaf `Task` to a Container `Task` even if a trainee toggled a check on+off and the coach removed all checks. | Block Leaf → Container if `check_assignments` exist OR `existsByTaskIdAndCompletedTrue(taskId)` is `true`. If `check_assignments` is empty and only `completed = false` rows remain, purge those `completed = false` rows transactionally under a `PESSIMISTIC_WRITE` lock on `Task`. |
| **11** | **Hibernate Fetching & `LEFT JOIN` Trap** | Earlier draft claimed `RoadmapService` already used two-query `JOIN FETCH`; in reality `RoadmapService` currently uses N+1 lazy loading (only `TraineeProgressService` uses two-query fetch). Also filtering `s.active = true` in a `WHERE` clause on `LEFT JOIN FETCH t.subtasks` silently converts it to an `INNER JOIN` and drops all Leaf `Task`s! | Adopt the two-query `JOIN FETCH` pattern (`PhaseRepository` + `TaskRepository`) in **both** `RoadmapService` and `TraineeProgressService`. Never filter `subtasks.active` in a `WHERE` clause on a `LEFT JOIN FETCH`; filter active items in Java. |
| **12** | **Security & `PROGRESSIVE` Enforcement** | `TraineeProgressController` has `/tasks/{taskId}` hardcoded at class level and does NOT verify that: (a) `checkDefinitionId` is actually assigned to the target item, (b) the target item is active, or (c) the owning `Phase` is unlocked in `PROGRESSIVE` mode. Frontend `LevelDetailComponent` also allows direct URL navigation to a locked phase, and `recalculateHierarchy()` never updates `isLocked`. | Move `@RequestMapping` to `/api/v1/trainee/{traineeId}`; validate check assignment, active status, Leaf/Container match, and `PROGRESSIVE` phase unlock on the backend; add locked-phase guard in `PhaseDetailComponent` and live `isLocked` recomputation in `TraineeRoadmapService.recalculateHierarchy()`. |
| **13** | **Coach UI & Overlooked Files** | Inline Stage editing has no `description`, `active`, or `checks` fields; `StageResponse.fromEntity` currently drops `checks` on nested items; dragging a `Subtask` onto a Leaf `Task` with checks needs CDK prevention; `CheckDefinitionService`, `TraineeProgressController`, `PriorityChipComponent`, and `HomeComponent` were missing or under-specified. | Support both `Task` (Leaf/Container) and `Subtask` in `TaskFormDialogComponent`; hydrate `checks` on all Coach mutation responses; add `[cdkDropListEnterPredicate]` for subtask drops; update all overlooked files explicitly in Section 6 & 7. |

---

## 3. Stage 1 — Database Restructuring & Flyway Migration (`V6`)

**File to create:** `Aikichun/src/main/resources/db/migration/V6__restructure_phase_task_subtask.sql`  
*(Do NOT modify `V1`–`V5`.)*

### 3.1 Safety & Compatibility Rules
- **Single PostgreSQL transaction:** Flyway runs PostgreSQL DDL + DML inside one transaction; any assertion failure rolls back cleanly with zero partial state.
- **ID Preservation:** `ALTER TABLE ... RENAME TO ...` preserves every existing primary key `id` and keeps PostgreSQL `GENERATED ALWAYS AS IDENTITY` sequences attached automatically:
  - Old `levels.id` → `phases.id` (unchanged)
  - Old `roadmap_stages.id` → `tasks.id` (unchanged)
  - Old `priority_stages.id` → `priority_tasks.id` (unchanged)
  - Old `tasks.id` (first placement) → `subtasks.id` (unchanged; only 2nd+ shared placements receive new cloned IDs)
- **Legacy 0-based `position` compatibility:** `DataInitializer.java` currently seeds `position = 0`, whereas API services use 1-based positions. Do **not** add `CHECK (position > 0)` in `V6`; allow `INTEGER NOT NULL` (`>= 0`).

### 3.2 Exact Ordered Migration Steps in `V6`

#### Step 1: Pre-Migration M:N Deduplication (PL/pgSQL `DO $$` Block)
Execute **before** renaming `tasks` or dropping `roadmap_stage_tasks`:
1. Iterate over every extra placement in `roadmap_stage_tasks` where `ROW_NUMBER() OVER (PARTITION BY task_id ORDER BY stage_id ASC, id ASC) > 1` (loop row-by-row via `FOR rec IN ... LOOP` so each cloned `tasks.id` is captured deterministically via `INSERT INTO tasks (...) VALUES (...) RETURNING id INTO v_new_task_id;`).
2. For each extra placement `(rec.rst_id, rec.stage_id, rec.old_task_id)`:
   - Clone the `tasks` row (`code`, `title`, `description`, `link`, `COALESCE(NULLIF(weight, 0), 10.00)`, `active`, `created_at`, `updated_at`) into `v_new_task_id`.
   - Clone `task_check_assignments` rows (`v_new_task_id`, `check_definition_id`, timestamps).
   - Clone `trainee_task_check_progress` rows (`trainee_id`, `v_new_task_id`, `check_definition_id`, `completed`, `completed_at`, timestamps).
   - Clone `trainee_task_progress` rows (`trainee_id`, `v_new_task_id`, `knowledge`, `practice`, `pressure`, `application`, `status`, `started_at`, `completed_at`, timestamps).
   - Update `roadmap_stage_tasks SET task_id = v_new_task_id WHERE id = rec.rst_id;`.
3. Assert `0` duplicate `task_id` values remain in `roadmap_stage_tasks` (`RAISE EXCEPTION` if any remain).

#### Step 2: Rename Core Hierarchy Tables & Columns
1. **Rename `levels` → `phases`:**
   - `ALTER TABLE levels RENAME TO phases;`
   - `ALTER INDEX IF EXISTS idx_levels_roadmap_id RENAME TO idx_phases_roadmap_id;`
   - Normalize weights: `UPDATE phases SET weight = 10.00 WHERE weight IS NULL OR weight <= 0;`
   - `ALTER TABLE phases ADD CONSTRAINT chk_phases_weight_positive CHECK (weight > 0);`
2. **Rename `priority_stages` → `priority_tasks`:**
   - `ALTER TABLE priority_stages RENAME TO priority_tasks;`
3. **Rename old `tasks` → `subtasks` (freeing the `tasks` table name):**
   - `ALTER TABLE tasks RENAME TO subtasks;`
   - Normalize nullable/invalid weights: `UPDATE subtasks SET weight = 10.00 WHERE weight IS NULL OR weight <= 0;`
   - `ALTER TABLE subtasks ALTER COLUMN weight SET DEFAULT 10.00;`
   - `ALTER TABLE subtasks ALTER COLUMN weight SET NOT NULL;`
   - `ALTER TABLE subtasks ADD CONSTRAINT chk_subtasks_weight_positive CHECK (weight > 0);`
   - Add new 1:N ownership columns (nullable during backfill):
     - `ALTER TABLE subtasks ADD COLUMN task_id BIGINT;`
     - `ALTER TABLE subtasks ADD COLUMN position INTEGER;`
     - `ALTER TABLE subtasks ADD COLUMN is_main BOOLEAN NOT NULL DEFAULT FALSE;`
4. **Rename `roadmap_stages` → `tasks`:**
   - `ALTER TABLE roadmap_stages RENAME TO tasks;`
   - `ALTER TABLE tasks RENAME COLUMN level_id TO phase_id;`
   - `ALTER TABLE tasks RENAME COLUMN priority_stage_id TO priority_id;`
   - `ALTER INDEX IF EXISTS idx_stages_level_id RENAME TO idx_tasks_phase_id;`
   - `ALTER INDEX IF EXISTS idx_stages_priority_stage_id RENAME TO idx_tasks_priority_id;`
   - `ALTER TABLE tasks ADD COLUMN description TEXT;`
   - `ALTER TABLE tasks ADD COLUMN active BOOLEAN NOT NULL DEFAULT TRUE;`
   - Normalize weights: `UPDATE tasks SET weight = 10.00 WHERE weight IS NULL OR weight <= 0;`
   - `ALTER TABLE tasks ADD CONSTRAINT chk_tasks_weight_positive CHECK (weight > 0);`
   - *(PostgreSQL automatically maintains OID-bound FKs `tasks.phase_id → phases(id) ON DELETE CASCADE` and `tasks.priority_id → priority_tasks(id) ON DELETE SET NULL`. Optionally rename constraints via guarded `DO $$` block if clean names are desired.)*

#### Step 3: Backfill `subtasks`, Handle Orphans, Enforce `is_main` Uniqueness, & Drop Join Table
1. Backfill placed subtasks:
   ```sql
   UPDATE subtasks s
   SET task_id = rst.stage_id,
       position = rst.position,
       is_main = rst.is_main
   FROM roadmap_stage_tasks rst
   WHERE rst.task_id = s.id;
   ```
2. **Handle Orphaned `subtasks` (`WHERE task_id IS NULL`) inside a `DO $$` block:**
   - **Zero-progress orphans** (not referenced in `trainee_task_check_progress` AND not referenced in `trainee_task_progress`):
     - Delete their `task_check_assignments` rows and delete those orphaned `subtasks` rows.
   - **Progress-bearing orphans** (referenced in `trainee_task_check_progress` OR `trainee_task_progress`):
     - If any exist: locate the first `phases.id` in the active roadmap (or raise an explicit migration error if no `phases` exist at all).
     - Insert a single **inactive** archive container `Task` into `tasks` (`phase_id = v_phase_id`, `name = 'Archived Legacy Items'`, `active = FALSE`, `weight = 10.00`, `position = max_pos + 1`) returning `v_archive_task_id`.
     - Attach those orphaned `subtasks` to `task_id = v_archive_task_id`, assign sequential `position`, set `is_main = FALSE`, and set `active = FALSE`.
     - Result: **0 trainee progress rows lost**, **0% impact on active progress calculations**, **hidden from Trainee UI**.
3. **Deduplicate any legacy duplicate `is_main = TRUE` per `task_id`:**
   - Keep only the lowest `(position, id)` row with `is_main = TRUE` per `task_id`; set others to `FALSE`.
4. **Lock down `subtasks` constraints & drop `roadmap_stage_tasks`:**
   - Assert `0` rows in `subtasks` have `task_id IS NULL OR position IS NULL`.
   - `ALTER TABLE subtasks ALTER COLUMN task_id SET NOT NULL;`
   - `ALTER TABLE subtasks ALTER COLUMN position SET NOT NULL;`
   - `ALTER TABLE subtasks ADD CONSTRAINT fk_subtasks_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE;`
   - `CREATE INDEX idx_subtasks_task_id ON subtasks(task_id);`
   - `CREATE UNIQUE INDEX uq_subtasks_one_main_per_task ON subtasks(task_id) WHERE is_main = TRUE;`
   - `DROP TABLE roadmap_stage_tasks;`

#### Step 4: Hybrid `check_assignments` (`task_id XOR subtask_id`)
1. `ALTER TABLE task_check_assignments RENAME TO check_assignments;`
2. `ALTER TABLE check_assignments RENAME COLUMN task_id TO subtask_id;`
3. `ALTER TABLE check_assignments ALTER COLUMN subtask_id DROP NOT NULL;`
4. `ALTER TABLE check_assignments ADD COLUMN task_id BIGINT REFERENCES tasks(id) ON DELETE CASCADE;`
5. **Drop old unique constraint & rename existing `V5` indexes BEFORE creating new indexes:**
   - `ALTER TABLE check_assignments DROP CONSTRAINT IF EXISTS uq_task_check_assignment;`
   - `ALTER INDEX IF EXISTS idx_assignment_task_id RENAME TO idx_check_assign_subtask_id;`
   - `ALTER INDEX IF EXISTS idx_assignment_check_id RENAME TO idx_check_assign_check_id;`
6. **Add XOR check, partial unique indexes, and `task_id` index:**
   - `ALTER TABLE check_assignments ADD CONSTRAINT chk_check_assign_owner CHECK ((task_id IS NOT NULL AND subtask_id IS NULL) OR (task_id IS NULL AND subtask_id IS NOT NULL));`
   - `CREATE UNIQUE INDEX uq_check_assign_task ON check_assignments(task_id, check_definition_id) WHERE task_id IS NOT NULL;`
   - `CREATE UNIQUE INDEX uq_check_assign_subtask ON check_assignments(subtask_id, check_definition_id) WHERE subtask_id IS NOT NULL;`
   - `CREATE INDEX idx_check_assign_task_id ON check_assignments(task_id);`

#### Step 5: Hybrid `trainee_check_progress` (`task_id XOR subtask_id`)
1. `ALTER TABLE trainee_task_check_progress RENAME TO trainee_check_progress;`
2. `ALTER TABLE trainee_check_progress RENAME COLUMN task_id TO subtask_id;`
3. `ALTER TABLE trainee_check_progress ALTER COLUMN subtask_id DROP NOT NULL;`
4. `ALTER TABLE trainee_check_progress ADD COLUMN task_id BIGINT REFERENCES tasks(id) ON DELETE CASCADE;`
5. **Drop old unique constraint & rename existing `V5` index BEFORE creating `idx_check_prog_task_id`:**
   - `ALTER TABLE trainee_check_progress DROP CONSTRAINT IF EXISTS uq_trainee_task_check;`
   - `ALTER INDEX IF EXISTS idx_check_prog_task_id RENAME TO idx_check_prog_subtask_id;`
   - *(Keep `idx_check_prog_trainee_id` and `idx_check_prog_check_id` intact.)*
6. **Add XOR check, partial unique indexes, and `task_id` index:**
   - `ALTER TABLE trainee_check_progress ADD CONSTRAINT chk_check_prog_owner CHECK ((task_id IS NOT NULL AND subtask_id IS NULL) OR (task_id IS NULL AND subtask_id IS NOT NULL));`
   - `CREATE UNIQUE INDEX uq_trainee_task_check ON trainee_check_progress(trainee_id, task_id, check_definition_id) WHERE task_id IS NOT NULL;`
   - `CREATE UNIQUE INDEX uq_trainee_subtask_check ON trainee_check_progress(trainee_id, subtask_id, check_definition_id) WHERE subtask_id IS NOT NULL;`
   - `CREATE INDEX idx_check_prog_task_id ON trainee_check_progress(task_id);`

#### Step 6: Legacy `trainee_task_progress` Alignment
1. `ALTER TABLE trainee_task_progress RENAME COLUMN task_id TO subtask_id;`
2. `ALTER TABLE trainee_task_progress RENAME CONSTRAINT uq_trainee_task TO uq_trainee_subtask;`
3. `ALTER INDEX IF EXISTS idx_progress_task_id RENAME TO idx_progress_subtask_id;`
   *(FK `REFERENCES subtasks(id) ON DELETE CASCADE` remains valid automatically.)*

#### Step 7: Migrated `isSimplified` Stages Decision
- **Uniform Migration (Recommended):** Keep all migrated `roadmap_stage_tasks` as `subtasks` under their parent `tasks`. Existing `isSimplified` rendering (`!task.name?.trim() && task.subtasks.length === 1`) remains intact for migrated items, preserving 100% of IDs, progress history, and trainee visuals with zero transformation risk. Newly created `Task`s start in Leaf Mode (`0` subtasks, non-blank `name`, direct checks allowed).

---

## 4. Stage 2 — Backend Entities, Repositories, Services & Validation (`Aikichun`)

### 4.1 Package & Entity Restructuring

Consolidate the roadmap hierarchy cleanly under `com.aikichun.domain.roadmap` and delete the obsolete `com.aikichun.domain.task` package (eliminating cross-package circularity between `Task` and `Subtask`).

| Layer | Class & Package | Table & Key Mappings (Validated by `ddl-auto=validate`) |
| :--- | :--- | :--- |
| Roadmap | `com.aikichun.domain.roadmap.entity.Roadmap` | `roadmaps`; `@OneToMany(mappedBy = "roadmap", cascade = ALL, orphanRemoval = true) @OrderBy("position ASC") List<Phase> phases`. |
| Phase | `com.aikichun.domain.roadmap.entity.Phase` *(replaces `Level`)* | `phases`; `@ManyToOne(LAZY, optional=false) Roadmap roadmap`, `name`, `description`, `position`, `link`, `weight` (`NOT NULL`), `@OneToMany(mappedBy = "phase", cascade = ALL, orphanRemoval = true) @OrderBy("position ASC") List<Task> tasks`. |
| Priority | `com.aikichun.domain.roadmap.entity.PriorityTask` *(replaces `PriorityStage`)* | `priority_tasks`; `name`, `color`, `description`. |
| Task | `com.aikichun.domain.roadmap.entity.Task` *(replaces `RoadmapStage`)* | `tasks`; `@ManyToOne(LAZY, optional=false) Phase phase`, `@ManyToOne(LAZY) @JoinColumn(name="priority_id") PriorityTask priority`, `code`, `name` (`VARCHAR(150)`, nullable in DB for legacy migrated simplified rows), `description` (`TEXT`), `link`, `weight` (`NOT NULL`), `position` (`NOT NULL`), `active` (`NOT NULL`, default `true`), `@OneToMany(mappedBy = "task", cascade = ALL, orphanRemoval = true) @OrderBy("position ASC") List<Subtask> subtasks`. |
| Subtask | `com.aikichun.domain.roadmap.entity.Subtask` *(replaces old `Task` + `RoadmapStageTask`)* | `subtasks`; `@ManyToOne(LAZY, optional=false) Task task`, `code`, `title` (`VARCHAR(255)`, `NOT NULL`), `description` (`TEXT`), `link`, `weight` (`NOT NULL`, default `10.00`), `position` (`NOT NULL`), `isMain` (`is_main`, `NOT NULL`, default `false`), `active` (`NOT NULL`, default `true`). Delete `RoadmapStageTask.java`. |
| Check Assign | `com.aikichun.domain.check.entity.CheckAssignment` *(replaces `TaskCheckAssignment`)* | `check_assignments`; **NO JPA `@UniqueConstraint`** (enforced by PostgreSQL partial indexes); `@ManyToOne(LAZY, optional=true) @JoinColumn(name="task_id", nullable=true) Task task`, `@ManyToOne(LAZY, optional=true) @JoinColumn(name="subtask_id", nullable=true) Subtask subtask`, `@ManyToOne(LAZY, optional=false) CheckDefinition checkDefinition`. |
| Check Progress | `com.aikichun.domain.progress.entity.TraineeCheckProgress` *(replaces `TraineeTaskCheckProgress`)* | `trainee_check_progress`; **NO JPA `@UniqueConstraint`**; `traineeId`, nullable `@ManyToOne(LAZY, optional=true) Task task`, nullable `@ManyToOne(LAZY, optional=true) Subtask subtask`, `@ManyToOne(LAZY, optional=false) CheckDefinition checkDefinition`, `completed`, `completedAt`. |
| Legacy Progress | `com.aikichun.domain.progress.entity.TraineeTaskProgress` | `trainee_task_progress`; `@JoinColumn(name="subtask_id", nullable=false) Subtask subtask`; `@UniqueConstraint(name="uq_trainee_subtask", columnNames={"trainee_id", "subtask_id"})`. |

> **Naming Convention Note:** `Phase.name` and `Task.name` use `name`; `Subtask.title` uses `title` (preserving existing DB columns `tasks.name` and `subtasks.title` without extra renames). DTOs and TypeScript interfaces must reflect this consistently.

### 4.2 Repositories & Anti-N+1 / Anti-`MultipleBagFetchException` Query Strategy

Use the **two-query `JOIN FETCH` pattern** in **both** `RoadmapService` and `TraineeProgressService` (fixing the existing N+1 lazy loading in `RoadmapService`):
1. **`PhaseRepository` (replaces `LevelRepository`):**
   - `findByRoadmapIdOrderByPositionAsc(Long roadmapId)`
   - `findByIdAndRoadmapId(Long id, Long roadmapId)`
   - `findMaxPositionByRoadmapId(Long roadmapId)`
   - `findAllPhasesWithTasksInRoadmap(Long roadmapId)`:
     `SELECT DISTINCT p FROM Phase p LEFT JOIN FETCH p.tasks t LEFT JOIN FETCH t.priority WHERE p.roadmap.id = :roadmapId ORDER BY p.position ASC`
2. **`TaskRepository` (replaces `RoadmapStageRepository` + old `TaskRepository`):**
   - `findByPhaseIdOrderByPositionAsc(Long phaseId)`
   - `findMaxPositionByPhaseId(Long phaseId)`
   - `existsByRoadmapIdAndCodeIgnoreCase(Long roadmapId, String code, Long excludeTaskId)`
   - `@Lock(LockModeType.PESSIMISTIC_WRITE) @Query("SELECT t FROM Task t WHERE t.id = :id") Optional<Task> findByIdForUpdate(@Param("id") Long id)` *(serializes Leaf ↔ Container transitions)*
   - `findAllTasksWithSubtasksInRoadmap(Long roadmapId)`:
     `SELECT DISTINCT t FROM Task t JOIN FETCH t.phase p LEFT JOIN FETCH t.subtasks s WHERE p.roadmap.id = :roadmapId`
   - **CRITICAL:** Never add `AND s.active = true` or `AND t.active = true` in the `WHERE` clause of a `LEFT JOIN FETCH` query — filtering `s.active` in `WHERE` turns `LEFT JOIN` into `INNER JOIN` and **drops all Leaf `Task`s**! Filter `active` in Java after loading.
3. **`SubtaskRepository` (replaces `RoadmapStageTaskRepository`):**
   - `findByTaskIdOrderByPositionAsc(Long taskId)`
   - `findByIdAndTaskId(Long id, Long taskId)`
   - `findMaxPositionByTaskId(Long taskId)`
   - `existsByTaskId(Long taskId)` *(structural Container check — counts ALL subtasks, active and inactive)*
   - `countByTaskId(Long taskId)`
   - `findAllSubtaskIdsByTaskId(Long taskId)` / `findAllSubtaskIdsByPhaseId(Long phaseId)` *(for delete guards)*
   - `@Modifying(clearAutomatically = true, flushAutomatically = true) void resetMainSubtaskInTask(Long taskId)`
4. **`PriorityTaskRepository` (replaces `PriorityStageRepository`):** `findAllByOrderByNameAsc()`, `existsByNameIgnoreCase(String name)`.
5. **`CheckAssignmentRepository` (replaces `TaskCheckAssignmentRepository`):**
   - `findByTaskIdWithDefinition(Long taskId)`, `findByTaskIdInWithDefinition(Collection<Long> taskIds)`
   - `findBySubtaskIdWithDefinition(Long subtaskId)`, `findBySubtaskIdInWithDefinition(Collection<Long> subtaskIds)`
   - `existsByTaskId(Long taskId)`, `existsByTaskIdAndCheckDefinitionId(Long taskId, Long checkDefId)`, `existsBySubtaskIdAndCheckDefinitionId(Long subtaskId, Long checkDefId)`
   - `countByCheckDefinitionId(Long checkDefinitionId)` *(counts both Task and Subtask assignments)*
   - `deleteByTaskId(Long taskId)`, `deleteBySubtaskId(Long subtaskId)`
6. **`TraineeCheckProgressRepository` (replaces `TraineeTaskCheckProgressRepository`):**
   - `findByTraineeIdAndTaskIdAndCheckDefinitionId(...)`, `findByTraineeIdAndTaskId(...)`, `findByTraineeIdAndTaskIdInWithDefinition(...)`
   - `findByTraineeIdAndSubtaskIdAndCheckDefinitionId(...)`, `findByTraineeIdAndSubtaskId(...)`, `findByTraineeIdAndSubtaskIdInWithDefinition(...)`
   - `existsByTaskId(Long taskId)`, `existsByTaskIdAndCompletedTrue(Long taskId)`
   - `existsBySubtaskId(Long subtaskId)`, `existsBySubtaskIdIn(Collection<Long> subtaskIds)`, `existsByTaskIdIn(Collection<Long> taskIds)`
   - `existsByCheckDefinitionId(Long checkDefinitionId)`
   - `@Modifying void deleteByTaskIdAndCompletedFalse(Long taskId)` *(prevents Leaf → Container deadlock from unchecked rows)*
7. **`TraineeTaskProgressRepository`:**
   - Update `findByTraineeIdAndSubtaskId`, `existsBySubtaskId`, `existsBySubtaskIdIn(Collection<Long> subtaskIds)`.

### 4.3 Business Rules & Validation Matrix

1. **Structural Mode & Concurrency-Safe Leaf ↔ Container Guards:**
   - A `Task` is a **Container** iff `subtaskRepository.existsByTaskId(taskId)` is `true` (regardless of whether its subtasks are active or inactive). Otherwise it is a **Leaf**.
   - **Assigning checks to `Task` (`TaskService.createTask` / `updateTask`):**
     - Acquire `taskRepository.findByIdForUpdate(taskId)` on update.
     - If `checkDefinitionIds` is non-empty AND `subtaskRepository.existsByTaskId(taskId)` is `true` → throw `BusinessRuleException("Cannot assign checks to a container Task that has subtasks. Assign checks to its subtasks instead.")` (`422`).
     - If `checkDefinitionIds` is provided on a Leaf `Task`, sync `check_assignments` for `task_id = task.id` (validating every `checkDefinitionId` exists).
   - **Adding or Moving a `Subtask` into a `Task` (`SubtaskService.createSubtask` / `moveSubtask`):**
     - Acquire `taskRepository.findByIdForUpdate(targetTaskId)`.
     - If `checkAssignmentRepository.existsByTaskId(targetTaskId)` → throw `ConflictException("Remove task-level checks from this Task before adding subtasks.")` (`409`).
     - If `traineeCheckProgressRepository.existsByTaskIdAndCompletedTrue(targetTaskId)` → throw `ConflictException("Cannot add subtasks to a Task that already has completed trainee check progress.")` (`409`).
     - If `check_assignments` is empty and no `completed = true` rows exist, call `traineeCheckProgressRepository.deleteByTaskIdAndCompletedFalse(targetTaskId)` to clear any stale unchecked rows before creating/moving the subtask.
2. **Name, Code & Weight Validation:**
   - **`PhaseRequest`, `TaskRequest`, `SubtaskCreateRequest`, `SubtaskUpdateRequest`, `WeightRequest`:** all enforce `@DecimalMin(value = "0.01")` on `weight` when non-null (default `10.00` on backend if omitted).
   - **`Task.name`:** Required (`@NotBlank`) on `createTask`. On `updateTask`, require non-blank `name` whenever `subtasks.isEmpty()` (or always require non-blank `name` so edited legacy simplified tasks receive an explicit name). Legacy migrated `isSimplified` tasks with blank `name` and 1 `Subtask` continue rendering properly until edited.
   - **`Task.code`:** Preserve roadmap-scoped case-insensitive uniqueness (`TaskRepository.existsByRoadmapIdAndCodeIgnoreCase(roadmapId, code, excludeTaskId)` → `409 Conflict`).
3. **`Subtask` Ordering, `isMain`, and Cross-`Task` Move:**
   - On `createSubtask` with `isMain = true` or `setMainSubtask(taskId, subtaskId)`: call `subtaskRepository.resetMainSubtaskInTask(taskId)` first, then persist `isMain = true` (backed by DB unique index `uq_subtasks_one_main_per_task`).
   - On `moveSubtask(subtaskId, targetTaskId, targetPosition)`:
     - Verify `targetTask` exists (under `findByIdForUpdate`), belongs to the same `Roadmap`, and passes the Leaf → Container guard above.
     - Reset `subtask.setMain(false)` **only when moving to a different `Task`** (`!sourceTaskId.equals(targetTaskId)`).
     - Update `subtask.setTask(targetTask)` and `position`.
4. **Cascading Delete Protection (ALL 4 Entities):**
   - **`SubtaskService.deleteSubtask(Long id)`:** If `traineeCheckProgressRepository.existsBySubtaskId(id) || traineeTaskProgressRepository.existsBySubtaskId(id)` → throw `ConflictException("Cannot delete subtask with existing trainee progress. Deactivate the subtask instead.")` (`409`). Otherwise delete its `check_assignments` and delete `Subtask`.
   - **`TaskService.deleteTask(Long id)`:** Collect `subtaskIds = subtaskRepository.findAllSubtaskIdsByTaskId(id)`. If `traineeCheckProgressRepository.existsByTaskId(id)` OR (!`subtaskIds.isEmpty()` AND (`traineeCheckProgressRepository.existsBySubtaskIdIn(subtaskIds)` || `traineeTaskProgressRepository.existsBySubtaskIdIn(subtaskIds)`)) → throw `ConflictException("Cannot delete task with existing trainee progress. Deactivate the task instead.")` (`409`). Otherwise delete `check_assignments` and delete `Task`.
   - **`PhaseService.deletePhase(Long id)`:** Collect `taskIds` in phase and `subtaskIds` in phase. If any `task` or `subtask` in the phase has rows in `trainee_check_progress` or `trainee_task_progress` → throw `ConflictException("Cannot delete phase because its tasks/subtasks have existing trainee progress.")` (`409`). Otherwise delete `Phase`.
   - **`CheckDefinitionService.deleteCheckDefinition(Long id)`:** Block with `ConflictException` if `checkAssignmentRepository.countByCheckDefinitionId(id) > 0` (message: *"assigned to N task(s)/subtask(s)"*) **OR** `traineeCheckProgressRepository.existsByCheckDefinitionId(id)` (prevents cascade-wiping historical trainee check rows!).
5. **Trainee Check Toggle Validation (`TraineeProgressService`):**
   - **`toggleTaskCheckProgress(traineeId, taskId, checkDefId, completed, isAdmin)`:**
     - Verify `Task` exists and `task.isActive() == true` (else `BusinessRuleException`).
     - Verify `!subtaskRepository.existsByTaskId(taskId)` (if Container `Task` → `BusinessRuleException("Checks cannot be toggled directly on a container Task; toggle checks on its subtasks instead.")`).
     - Verify `checkAssignmentRepository.existsByTaskIdAndCheckDefinitionId(taskId, checkDefId)` (else `BusinessRuleException("Check Definition is not assigned to this Task.")`).
     - If `!isAdmin` and `roadmap.accessMode == AccessMode.PROGRESSIVE`: verify `task.getPhase()` is unlocked (else `BusinessRuleException("This phase is locked. Complete previous phases first.")`).
   - **`toggleSubtaskCheckProgress(traineeId, subtaskId, checkDefId, completed, isAdmin)`:**
     - Verify `Subtask` exists, `subtask.isActive() == true`, and `subtask.getTask().isActive() == true`.
     - Verify `checkAssignmentRepository.existsBySubtaskIdAndCheckDefinitionId(subtaskId, checkDefId)`.
     - If `!isAdmin` and `roadmap.accessMode == AccessMode.PROGRESSIVE`: verify `subtask.getTask().getPhase()` is unlocked.
   - **Timestamp fix (`getTaskProgress` / `getSubtaskProgress`):** Filter `startedAt` and `completedAt` to progress rows whose `checkDefinitionId` is in the **currently assigned** `check_assignments` set (prevents stale timestamps from unassigned checks).

---

## 5. Canonical Weighted Progress Formula, Rounding & Edge Cases

### 5.1 Single Source of Truth (Zero Drift Between Endpoints & Frontend)

All backend progress computations (`RoadmapService.getTraineeRoadmapHierarchy` and `TraineeProgressService.calculateRoadmapProgress`) MUST delegate to a **shared pure calculation in `DynamicProgressEngine`** (eliminating both the existing `0.01%` rounding discrepancy and the duplicate DB query in `getTraineeRoadmapHierarchy`).

Let `scale = 6, RoundingMode.HALF_UP` be used for all intermediate fractions, and `scale = 2, RoundingMode.HALF_UP` ONLY for final displayed percentages/points:

1. **Check-Owner Fraction (`Leaf Task` or `Subtask`):**
   - If `totalChecks == 0`: `fraction = 0.000000`, `progressPercentage = 0.00`, `status = NOT_STARTED`.
   - If `totalChecks > 0`:
     - `fraction = BigDecimal.valueOf(completedChecks).divide(BigDecimal.valueOf(totalChecks), 6, HALF_UP)` *(exact `BigDecimal` division — no `double` float artifacts)*.
     - `progressPercentage = fraction.multiply(100).setScale(2, HALF_UP)` (exact `0.00` when `completed == 0`, `100.00` when `completed >= total`).
     - `status`: `NOT_STARTED` (`0`), `IN_PROGRESS` (`0 < completed < total`), `COMPLETED` (`completed == total`).
2. **Task Level (Active `Task`s Only — `task.active == true`):**
   - **Leaf `Task` (`!isContainer`):**
     - `taskFraction` = Leaf `Task`'s check fraction (`0.000000` if `totalChecks == 0`).
     - `taskProgressPercentage` = `taskFraction * 100` (scale 2).
   - **Container `Task` (`isContainer`):**
     - Iterate only **active** `Subtask`s (`subtask.active == true`).
     - For each active `Subtask` **with `totalChecks > 0`** (zero-check subtasks excluded from Container `Task` denominator, preserving existing `Stage → Task` rule):
       - `totalSubtaskWeightWithChecks += subtask.weight`
       - `earnedSubtaskPoints += subtask.weight * subtaskFraction`
     - If `totalSubtaskWeightWithChecks > 0`:
       - `taskFraction = earnedSubtaskPoints.divide(totalSubtaskWeightWithChecks, 6, HALF_UP)`
     - Else: `taskFraction = 0.000000`.
     - `taskProgressPercentage = taskFraction.multiply(100).setScale(2, HALF_UP)`.
3. **Phase Level (All `Phase`s in `Roadmap`):**
   - Iterate only **active** `Task`s (`task.active == true`).
   - **All active `Task`s** (Leaf and Container, including 0-check Tasks) are included in `totalTaskWeightInPhase` *(preserves existing `Level → Stage` weighting, `TraineeRoadmapHierarchyServiceTest` = `17.50%`, `percentageOfPhase` sum = `100%`, and safe `PROGRESSIVE` locking)*:
     - `totalTaskWeightInPhase += task.weight`
     - `earnedTaskPointsInPhase += task.weight * taskFraction` *(unrounded `taskFraction`!)*
     - `percentageOfPhase` for each active `Task` = `calculatePercentage(task.weight, totalTaskWeightInPhase)`.
   - If `totalTaskWeightInPhase > 0`:
     - `phaseFraction = earnedTaskPointsInPhase.divide(totalTaskWeightInPhase, 6, HALF_UP)`
   - Else: `phaseFraction = 0.000000`.
   - `phaseProgressPercentage = phaseFraction.multiply(100).setScale(2, HALF_UP)`.
4. **Roadmap Level:**
   - All `Phase`s are included in `totalRoadmapWeight`:
     - `totalRoadmapWeight += phase.weight`
     - `earnedRoadmapPoints += phase.weight * phaseFraction`
   - `overallProgressPercentage = calculatePercentage(earnedRoadmapPoints, totalRoadmapWeight)`.
   - `totalCurriculumWeight = totalRoadmapWeight.setScale(2, HALF_UP)`.
   - `earnedWeightedPoints = earnedRoadmapPoints.setScale(2, HALF_UP)`.

### 5.2 Summary Counters & `PROGRESSIVE` Locking Semantics

- **`TraineePhaseResponse.tasksCount`:** Number of active `Task`s in that `Phase` (replaces `stepsCount`).
- **`TraineeRoadmapProgressResponse` counters (`totalTasksCount`, `completedTasksCount`, `inProgressTasksCount`):**
  - Count **progressable work items** = every active **Leaf `Task`** + every active **`Subtask`** under an active Container `Task`.
  - A unit is `completed` iff `totalChecks > 0 && completedChecks == totalChecks`; `inProgress` iff `totalChecks > 0 && completedChecks > 0 && completedChecks < totalChecks`.
  - *Why:* Guarantees 100% pre/post `V6` counter parity for existing trainees (all migrated stages are Container `Task`s with `Subtask`s) and keeps `HomeComponent` / `TraineeHomeComponent` / `ProgressAndRoadmapBusinessRulesTest` counts consistent.
- **`PROGRESSIVE` Locking (Backend & Frontend Parity):**
  - Iterate `Phase`s ordered by `position ASC`.
  - Find the first `Phase` with `progressPercentage < 100.00` (if all are `100.00`, all remain unlocked).
  - Every `Phase` at or before that index has `isLocked = false`; every subsequent `Phase` has `isLocked = true`. *(Use list order / index rather than strictly `position > maxPos` in case two legacy phases share a position.)*

### 5.3 Edge-Case Truth Table

| Scenario | `Task %` | Included in `Phase` Denominator? | `Phase %` Effect | Counted in `totalTasksCount`? |
| :--- | :--- | :--- | :--- | :--- |
| Active Leaf `Task`, 2/4 checks done | `50.00%` | Yes (`task.weight`) | Earns `0.5 * task.weight` | +1 (`inProgress` +1) |
| Active Leaf `Task`, 0 checks assigned | `0.00%` | Yes (`task.weight`) | Earns `0` (same as old empty Stage) | +1 (neither completed nor in-progress) |
| Active Container `Task`, Sub A (w=20, 1/1), Sub B (w=30, 0 checks) | `100.00%` (Sub B excluded from Task denom) | Yes (`task.weight`) | Earns `1.0 * task.weight` | +2 (`completed` +1) |
| Active Container `Task`, all subtasks have 0 checks | `0.00%` | Yes (`task.weight`) | Earns `0` | +N (0 completed) |
| Active Container `Task`, all subtasks `active = false` | `0.00%` (remains structural Container) | Yes (`task.weight`) | Earns `0` | +0 active subtasks |
| Inactive `Task` (`active = false`) | Hidden from Trainee | **No** (excluded) | Excluded from `Phase` weight & `percentageOfPhase` | +0 (subtasks also excluded) |
| Roadmap with ONLY Leaf `Task`s (0 `Subtask`s) | Leaf `Task` check % | Yes | Rolls up normally (no empty-subtask short-circuit) | Counts all active Leaf `Task`s |

---

## 6. Stage 3 — Backend DTOs, REST API Contracts & Security (`Aikichun`)

### 6.1 Coach REST Endpoints (`/api/v1/coach/**` — `ROLE_ADMIN`)

Consolidate into `CoachRoadmapController` (and optional `CoachSubtaskController` under `/api/v1/coach`, removing obsolete `CoachTaskController` pool endpoints):

| Action | Old Endpoint | Step 1 Endpoint | Request / Response Notes |
| :--- | :--- | :--- | :--- |
| Get full roadmap | `GET /roadmap` | `GET /roadmap?includeInactive=true` | Returns `phases → tasks → subtasks` with hydrated `checks` on Leaf `Task`s and `Subtask`s |
| Update roadmap | `PUT /roadmap/{id}` | `PUT /roadmap/{id}` | Unchanged (`name`, `description`, `isActive`, `accessMode`) |
| Phase CRUD & order | `/levels/**` | `POST /phases`, `PUT /phases/{id}`, `DELETE /phases/{id}`, `PUT /phases/reorder` | `DELETE` guarded with `409` if descendant trainee progress exists |
| Phase weight | `PUT /levels/{id}/weight?weight=` | `PATCH /phases/{id}/weight` *(body `{ weight }`, `@Valid WeightRequest`)* | Standardizes weight mutation across all 3 layers |
| Priority CRUD | `/priority-stages/**` | `GET/POST /priority-tasks`, `PUT/DELETE /priority-tasks/{id}` | `PriorityTaskRequest` / `PriorityTaskResponse` |
| Task CRUD & order | `/stages/**` | `POST /tasks`, `PUT /tasks/{id}`, `PATCH /tasks/{id}/weight`, `PATCH /tasks/{id}/deactivate`, `DELETE /tasks/{id}`, `PUT /tasks/reorder` | `TaskRequest` includes `phaseId`, `priorityId`, `code`, `name`, `description`, `link`, `weight`, `position`, `active`, `checkDefinitionIds`. **All mutation responses MUST hydrate `checks` and `subtasks` (with subtask `checks`)!** |
| Subtask CRUD | `POST /coach/tasks` + `POST /stages/{id}/tasks` | `POST /tasks/{taskId}/subtasks`, `PUT /subtasks/{id}`, `PATCH /subtasks/{id}/weight`, `PATCH /subtasks/{id}/deactivate`, `DELETE /subtasks/{id}` | Single atomic creation under `taskId` (removes M:N pool). `SubtaskCreateRequest`/`SubtaskUpdateRequest` validate `weight >= 0.01`. |
| Subtask order/move/main | `/stages/{id}/tasks/reorder\|move\|main` | `PUT /tasks/{taskId}/subtasks/reorder`, `PUT /subtasks/{id}/move`, `PUT /subtasks/{id}/main`, `DELETE /tasks/{taskId}/main-subtask` | `SubtaskReorderRequest` uses `{ subtaskId, position }`; `SubtaskMoveRequest` uses `{ targetTaskId, targetPosition }`. |
| Check Definitions | `/check-definitions/**` | Unchanged (`GET/POST/PUT/DELETE /check-definitions/**`) | `DELETE` guarded against both `check_assignments` and `trainee_check_progress`. Keep `assignedTaskCount` field name (or document it counts assigned tasks + subtasks). |

### 6.2 Trainee REST Endpoints (`/api/v1/trainee/{traineeId}/**` — `authenticated()`)

- **`TraineeRoadmapController` (`/api/v1/trainee/{traineeId}/roadmap`):**
  - `GET /api/v1/trainee/{traineeId}/roadmap` → `TraineeRoadmapHierarchyResponse`:
    - `phases: List<TraineePhaseResponse>` (`id`, `roadmapId`, `name`, `description`, `link`, `weight`, `position`, `progressPercentage`, `tasksCount`, `isLocked`, `tasks: List<TraineeTaskResponse>`)
    - `TraineeTaskResponse`: `id`, `phaseId`, `priorityTask`, `code`, `name`, `description`, `link`, `weight`, `position`, `progressPercentage`, `percentageOfPhase`, `isContainer` (`@JsonProperty("isContainer")`), `checks: List<CheckDefinitionResponse>` (leaf only), `progress: TraineeItemProgressResponse` (leaf only; `null` when container), `subtasks: List<TraineeSubtaskResponse>` (container only; empty list when leaf)
    - `TraineeSubtaskResponse`: `id`, `taskId`, `code`, `title`, `description`, `link`, `weight`, `position`, `isMain` (`@JsonProperty("isMain")`), `active`, `checks: List<CheckDefinitionResponse>`, `progress: TraineeItemProgressResponse`
    - `progressSummary: TraineeRoadmapProgressResponse` *(computed in the same pass — no second DB load)*
  - `GET /api/v1/trainee/{traineeId}/roadmap/progress` → `TraineeRoadmapProgressResponse`.
- **`TraineeProgressController`:**
  - **Move class-level `@RequestMapping` up to `/api/v1/trainee/{traineeId}`**!
  - `GET /tasks/{taskId}/progress` → `TraineeItemProgressResponse` (leaf `Task`)
  - `PUT /tasks/{taskId}/checks/{checkDefinitionId}` → toggles check on a **Leaf `Task`** (enforces `assertAccess(..., true)` + active subscription + `PROGRESSIVE` phase unlock + leaf-only + assigned-check validation)
  - `GET /subtasks/{subtaskId}/progress` → `TraineeItemProgressResponse` (`Subtask`)
  - `PUT /subtasks/{subtaskId}/checks/{checkDefinitionId}` → toggles check on a **`Subtask`** (same guards)
  - `PUT /subtasks/{subtaskId}/competency` → legacy 4-competency endpoint aligned to `Subtask` (preserves backward compatibility for legacy tests/table)
- **Security (`SecurityConfig.java`):** Unchanged path matchers (`/api/v1/coach/**` = `ADMIN`, `/api/v1/trainee/**` = `authenticated()`) cover all Step 1 endpoints automatically.

### 6.3 Seed Data (`DataInitializer.seedDefaultRoadmap()`)
- Update to seed `Roadmap` → `Phase` (`position = 1`) → `PriorityTask` →:
  1. One **Container `Task`** (`position = 1`) with 1 `Subtask` (`position = 1`, `isMain = true`, 2 `CheckDefinition`s assigned to `subtask_id`), AND
  2. One **Leaf `Task`** (`position = 2`, 0 subtasks, 2 `CheckDefinition`s assigned directly to `task_id`).
- This immediately exercises both Leaf and Container rendering, check toggling, and mixed-mode progress calculation on fresh databases.

---

## 7. Stage 4 — Frontend Models, Services, Components & UI (`aikichun-progress`)

### 7.1 Models & Services

1. **`features/roadmap/models/roadmap.models.ts`:**
   - Rename `PriorityStage → PriorityTask`, `Level → Phase`, `RoadmapStage → Task` (with `phaseId`, `name`, `description`, `active`, `priorityTask`, `checks: CheckDefinition[]`, `subtasks: Subtask[]`), and flatten `StageTask + old Task → Subtask` (`id`, `taskId`, `code`, `title`, `description`, `link`, `weight`, `position`, `isMain`, `active`, `checks`).
   - Add `accessMode?: AccessMode` to `Roadmap` and `RoadmapRequest`.
   - Update `EditTarget` (`'roadmap' | 'phase' | 'priorityTask' | null`) and `DialogMode` (`{ kind: 'createTask'; phaseId: number } | { kind: 'editTask'; task: Task; phaseId: number } | { kind: 'createSubtask'; taskId: number } | { kind: 'editSubtask'; subtask: Subtask; taskId: number } | null`).
2. **`features/roadmap/models/trainee.models.ts`:**
   - Rename `PriorityStageInfo → PriorityTaskInfo`, `TraineeLevel → TraineePhase` (`tasksCount`, `isLocked`, `tasks: TraineeTask[]`), `TraineeStage → TraineeTask` (`phaseId`, `description`, `isContainer`, `checks`, `progress?: TraineeItemProgress | null`, `subtasks: TraineeSubtask[]`, `percentageOfPhase`), `TraineeStageTask → TraineeSubtask` (`id`, `taskId`, `code`, `title`, `description`, `link`, `weight`, `position`, `isMain`, `active`, `checks`, `progress: TraineeItemProgress`).
   - Define discriminated union `TraineeDetailSelection = { kind: 'task'; item: TraineeTask } | { kind: 'subtask'; item: TraineeSubtask } | null`.
3. **`features/roadmap/services/roadmap.service.ts`:**
   - Migrate all endpoints to `/phases/**`, `/priority-tasks/**`, `/tasks/**`, `/tasks/{taskId}/subtasks/**`, `/subtasks/**` (including `PATCH /phases/{id}/weight`, `PATCH /tasks/{id}/weight`, `PATCH /tasks/{id}/deactivate`, `PATCH /subtasks/{id}/weight`, `PATCH /subtasks/{id}/deactivate`).
   - **Remove** the dead `toggleTaskCheck(traineeId: number, ...)` method.
   - Simplify subtask state mutations (single `subtask.id` — eliminates all `st.task?.id || st.taskId` dual-ID hacks) and ensure scalar updates preserve hydrated `checks`/`subtasks` defensively.
4. **`features/roadmap/services/subtask.service.ts`** *(refactored from `task.service.ts` — or merged cleanly into `roadmap.service.ts`)*:
   - Single atomic `createSubtask(taskId, req)` (replaces the old 2-step `createTask` + `addTaskToStage` sequence!), `updateSubtask(id, req)`, `updateSubtaskWeight(id, weight)`, `deactivateSubtask(id)`, `deleteSubtask(id)`. Remove `listTasks` pool search.
5. **`features/roadmap/services/trainee-roadmap.service.ts`:**
   - Replace `toggleCheck` with `toggleTaskCheck(traineeId, taskId, checkDefId, completed)` and `toggleSubtaskCheck(traineeId, subtaskId, checkDefId, completed)` (both with snapshot rollback and `selectedDetailItem` sync).
   - Update `recalculateHierarchy()` to mirror Section 5 **exactly**:
     - Unrounded intermediate fractions (`subtaskFraction`, `taskFraction`, `phaseFraction`), rounded to 2 decimals only for display fields.
     - All active `Task`s in `Phase` denominator; zero-check `Subtask`s excluded from Container `Task` denominator.
     - `totalTasksCount` / `completedTasksCount` / `inProgressTasksCount` counting progressable work items (active leaf `Task`s + active `Subtask`s).
     - **Recompute `isLocked` on every `Phase`** when `roadmap.accessMode === 'PROGRESSIVE'` so completing Phase 1 immediately unlocks Phase 2 without a page reload!
   - Update `activePriorityPopup` type from `PriorityStageInfo` → `PriorityTaskInfo`.

### 7.2 Coach UI (`RoadmapBuilderComponent` & `TaskFormDialogComponent`)

1. **`roadmap-builder.component.ts/.html/.css`:**
   - Rename `Level → Phase`, `Stage/Step → Task`, `StageTask/Task → Subtask`, `PriorityStage → PriorityTask` across signals, handlers, templates, ARIA labels, and action menu keys (`phase-*`, `task-*`, `subtask-*`).
   - **Task creation & editing:** Open `TaskFormDialogComponent` (`createTask` / `editTask`) so coaches can configure `name`, `code`, `description`, `link`, `weight`, `priorityTask`, `active`, AND `CheckDefinition`s (for Leaf `Task`s). Keep quick inline weight editing (`PATCH /tasks/{id}/weight`, `PATCH /subtasks/{id}/weight`) and inline `PriorityTask` selector on `Task` rows.
   - **Leaf vs. Container visual & action guards:**
     - **Leaf `Task` (`subtasks.length === 0`):** Display check count badge (`✓ N`). In action menu, `"Add Subtask"` is disabled with tooltip *"Remove task-level checks first"* if `task.checks.length > 0` (matching backend `409 Conflict`).
     - **Container `Task` (`subtasks.length > 0`):** Render `Subtask` rows with `isMain` star, weight chip, checks badge, active/inactive badge, and drag-drop handles. Task-level checks are hidden/disabled in `editTask` dialog with explanation *"Checks belong to subtasks while subtasks exist"*.
     - Add `"Deactivate"` / `"Activate"` action on both `Task` and `Subtask` menus (since physical `DELETE` is rejected with `409` when trainee progress exists).
     - Show clear inactive visual state (dimmed row + `"Inactive"` pill) when `task.active === false` or `subtask.active === false`.
   - **CDK Drag & Drop safety:**
     - Isolate drop list IDs: `phase-tasks-{{phase.id}}` (`allPhaseDropListIds`) vs. `task-subtasks-{{task.id}}` (`allTaskDropListIds`).
     - Add `[cdkDropListEnterPredicate]` on `task-subtasks-*` lists to reject dropping a `Subtask` onto a Leaf `Task` that has `checks.length > 0` (plus fallback rollback via `loadRoadmap()` if server returns `409`).
   - **Copy fix (`deleteCheck`):** Update confirmation prompt from *"It will be removed from all tasks that use it"* to reflect actual guarded behavior (*"Delete this Check Definition? This is only allowed if it is not assigned to any tasks/subtasks and has no recorded trainee progress."*).
2. **`task-form-dialog.component.ts/.html/.css`:**
   - **Remove** `"Choose Existing Task"` tab, `activeTab`, `searchQuery`, `searchResults`, `selectedExistingTaskId`, and `fetchExistingTasks`.
   - Support 4 modes cleanly: `createTask`, `editTask`, `createSubtask`, `editSubtask`:
     - For `Task` modes: fields `name` (required, max 150), `code` (max 50), `description`, `link`, `weight` (`>= 0.01`), `priorityId`, `active`, and `CheckDefinition` picker (enabled if Leaf, disabled with info banner if `editTask` and `task.subtasks.length > 0`).
     - For `Subtask` modes: fields `title` (required, max 255), `code` (max 50), `description`, `link`, `weight` (`>= 0.01`), `isMain`, `active`, and `CheckDefinition` picker (always enabled). Single atomic `createSubtask` / `updateSubtask` submit call.

### 7.3 Trainee UI, Routing & Overlooked Files

1. **`app.routes.ts`:**
   - Keep `/coach/roadmap` → `RoadmapBuilderComponent` and `/trainee` → `TraineeHomeComponent`.
   - Replace `trainee/level/:levelId` with `trainee/phase/:phaseId` → `PhaseDetailComponent`.
   - Add `{ path: 'level/:levelId', redirectTo: 'phase/:levelId', pathMatch: 'full' }` inside `/trainee` children so existing bookmarks seamlessly redirect to the exact same Phase ID (preserved by `V6`).
2. **`TraineeHomeComponent`:**
   - Render `Phase` cards (`Phase {{ phase.position }}`, `phaseItemsCount(phase)` or `{{ phase.tasksCount }} Tasks`, `"Enter Phase"`, `"Complete previous phase to unlock"`), navigating to `['/trainee/phase', phase.id]`.
3. **`PhaseDetailComponent`** *(refactored from `LevelDetailComponent`)*:
   - Read `:phaseId` route param, render `Phase` hero card, `"Back to Phases"`, and `phase.tasks` via `<app-task-card>`.
   - **Locked-phase route guard:** If `currentPhase()?.isLocked === true`, render a clear locked banner with `"Return to Phases"` button (blocking access via direct URL typing).
4. **`TaskCardComponent`** *(refactored from `StepCardComponent`)*:
   - **Leaf Mode (`!task.isContainer && task.subtasks.length === 0`):** Render directly as a checkable card (no empty accordion!) showing `task.name`, `code`, `PriorityChipComponent`, `percentageOfPhase`, description info icon (opens `TaskDetailSheetComponent` with `{ kind: 'task', item: task }`), resource link, check toggle pills wired to `toggleTaskCheck`, zero-check warning if `checks.length === 0`, and progress bar.
   - **Container Mode (`task.subtasks.length > 0`):**
     - Retain `isSimplified` shortcut (`!task.name?.trim() && task.subtasks.length === 1`) rendering `<app-subtask-row>` directly for migrated simplified stages.
     - Otherwise render expandable accordion header (`task.name`, `code`, `priorityTask`, `description`, `link`, `progressPercentage`, `percentageOfPhase`) containing `<app-subtask-row>` items sorted by `(isMain DESC, position ASC)`.
5. **`SubtaskRowComponent`** *(refactored from `TaskRowComponent`)*:
   - Render `Subtask` row with `isMain` star, `"% of task"` badge, check toggle pills wired to `toggleSubtaskCheck`, info icon opening `TaskDetailSheetComponent` with `{ kind: 'subtask', item: subtask }`, and inactive-subscription disabled state.
6. **`TaskDetailSheetComponent`:**
   - Bind to `selectedDetailItem` (`{ kind: 'task', item }` | `{ kind: 'subtask', item }`), dispatching check toggles to `toggleTaskCheck` or `toggleSubtaskCheck`.
   - Fix existing minor UX gap: add `[disabled]="isSubscriptionInactive()"` and `[class.opacity-50]="isSubscriptionInactive()"` on check toggle elements inside the detail sheet.
7. **Overlooked Files to Update:**
   - **`priority-chip.component.ts`:** Update import `PriorityStageInfo → PriorityTaskInfo`.
   - **`check-definition.service.ts`:** Verify `CheckDefinition.assignedTaskCount` mapping and copy (`"tasks / subtasks"`).
   - **`home.component.html`:** Update Coach card description (`"levels, stages..."` → `"phases, tasks, subtasks..."`). *(Keep `home.component.ts` reading `progressSummary.overallProgressPercentage`, `completedTasksCount`, `totalTasksCount` — automatically works with Section 5.2 semantics.)*
   - *(Leave unrelated file `roadmap-builder/employee.sql` untouched.)*

---

## 8. Stage 5 — Verification & Test Coverage Strategy

### 8.1 Backend Tests (`Aikichun/src/test/java/com/aikichun/`)

1. **`DynamicProgressEngineTest`:**
   - Retain all 5 legacy 4-boolean tests.
   - Add tests for `calculatePercentage(BigDecimal, BigDecimal)` (including zero/null denominators, `1/3` rounding at scale 6 vs. scale 2) and `calculateTaskProgressPercentage(int, int)` / `deriveStatus(int, int)` (0 checks, partial, complete, over-counted).
2. **`ProgressAndRoadmapBusinessRulesTest`:**
   - Migrate setup to `Phase → Task → Subtask`; verify existing 3 scenarios preserve exact assertions (`35.00%`, `41.67%`, `100.00%`, exact task counts).
   - Add new tests for:
     - Pure **Leaf `Task`** roadmap (0 `Subtask`s in DB — verifies no empty-subtask short-circuit).
     - **Mixed Leaf + Container `Task`s** in one `Phase` with non-terminating fractions (`1/3`, `2/3`) proving `RoadmapService` and `TraineeProgressService` produce **identical** percentages to `0.01%`.
     - Zero-check Leaf `Task` and empty/all-inactive Container `Task` included in `Phase` denominator (`0%` contribution) while zero-check `Subtask` is excluded from Container `Task` denominator.
     - Inactive `Task` (`active = false`) excluded from `Phase` denominator and `percentageOfPhase`.
3. **`TraineeRoadmapHierarchyServiceTest`:**
   - Migrate to `Phase → Task → Subtask`; verify `Phase 1 = 17.50%` parity, `percentageOfPhase`, `tasksCount`, `isContainer`, Leaf `Task` `progress`/`checks`, and `PROGRESSIVE` locking on `Phase`.
   - Verify `getTraineeRoadmapHierarchy` computes `progressSummary` without redundant hierarchy queries.
4. **`TaskServiceTest`, `SubtaskServiceTest`, `PhaseServiceTest` & `CheckDefinitionServiceTest`:**
   - Leaf ↔ Container mutual exclusivity: assigning checks to Container `Task` throws `BusinessRuleException` (422); adding/moving `Subtask` onto Leaf `Task` with checks or `completed = true` progress throws `ConflictException` (409); adding `Subtask` onto Leaf `Task` with empty checks and only stale `completed = false` rows cleans them up and succeeds.
   - Structural Container integrity: Container `Task` with all subtasks deactivated (`active = false`) still rejects task-level check assignment.
   - `isMain` uniqueness per `Task`; cross-task move resets `isMain = false`, same-task move preserves `isMain`.
   - Physical `DELETE` guards return `409 Conflict` when `trainee_check_progress` (or `trainee_task_progress`) exists on `Subtask`, `Task` (direct or child subtask), `Phase` (any descendant), and `CheckDefinition`.
   - Trainee check toggle rejects: Container `Task`, unassigned `CheckDefinition`, inactive `Task`/`Subtask`, and locked `Phase` in `PROGRESSIVE` mode (for `MEMBER`, allowed for `ADMIN`).
5. **`SecurityAuthorizationIntegrationTest`:**
   - Update endpoint paths to test **both** `/api/v1/trainee/{id}/tasks/{taskId}/checks/{checkId}` and `/api/v1/trainee/{id}/subtasks/{subtaskId}/checks/{checkId}` for active member (200), inactive/expired subscription (422), IDOR cross-trainee (403), and blocked JWT (401).
6. **Spring Context & Flyway `V6` Integration Test (PostgreSQL):**
   - Run `AikichunBackendApplicationTests` (`ddl-auto=validate`) on a fresh DB (`V1`–`V6` + `DataInitializer`).
   - Run `V1`–`V5` → seed realistic snapshot containing (a) a shared `Task` placed in 2 `RoadmapStage`s with `trainee_task_check_progress`, (b) an orphaned `Task` with progress and an orphaned `Task` without progress, (c) an `isSimplified` unnamed 1-task stage, (d) an empty stage, and (e) a zero-check task → record baseline trainee `overallProgressPercentage` → apply `V6` → verify:
     - `0` NULL `subtasks.task_id` or `position`, `0` invalid XOR rows, `0` duplicate `is_main = TRUE` per `task_id`.
     - `COUNT(trainee_check_progress) >= pre-V6 COUNT` (exact `+cloned_rows` delta, zero loss).
     - Post-`V6` `overallProgressPercentage` and `Phase` percentages match pre-`V6` baseline identically!

### 8.2 Frontend Verification (`aikichun-progress`)
- Run `npx tsc -p tsconfig.app.json --noEmit` and `npm run build` with zero errors/warnings.
- Run existing Karma/Jasmine unit tests (`npm test -- --watch=false`).
- Manual E2E verification checklist:
  - **Coach:** Create/edit/reorder/deactivate/delete `Phase`, Leaf `Task` (with checks), Container `Task` (with `Subtask`s), `PriorityTask`, `CheckDefinition`; verify Leaf↔Container UI guards, CDK drop predicate blocking drops onto Leaf `Task` with checks, `409` error banner on progress-bearing deletes, and weight % live updates.
  - **Trainee:** Verify `Phase` cards, `/trainee/level/:id` → `/trainee/phase/:id` bookmark redirect, `PROGRESSIVE` `Phase` locking (including live unlock upon reaching 100% and direct URL lock block), toggling checks on both Leaf `Task`s and Container `Subtask`s, `TaskDetailSheetComponent` for both kinds, zero optimistic-vs-server progress jump, reload persistence, and `INACTIVE` subscription read-only state everywhere.

---

## 9. Ordered Implementation Stages & Risk Register

### 9.1 Stage-Gated Execution Order

```
[Stage 1] Flyway V6 SQL Script
    Gate: Applies cleanly on fresh DB AND populated snapshot (shared tasks, orphans, simplified stages);
          Hibernate ddl-auto=validate passes; pre/post progress parity = 100%.
    │
    ▼
[Stage 2] Backend Entities, Repositories, DynamicProgressEngine, & Services
    Gate: Package consolidation complete; Leaf↔Container locks, delete guards, unified math implemented;
          DataInitializer updated.
    │
    ▼
[Stage 3] Backend DTOs, Controllers & Full Backend Test Suite
    Gate: `mvn test` passes 100% (unit + security + Spring context validation).
    │
    ▼
[Stage 4] Frontend Models, Services & Trainee/Coach Components + Routes
    Gate: `npx tsc -p tsconfig.app.json --noEmit` & `npm run build` pass with 0 errors.
    │
    ▼
[Stage 5] Full-Stack Integration & E2E Verification
    Gate: API smoke tests + Coach & Trainee E2E checklist + pre/post migration parity verified.
```

### 9.2 Architectural Risk Register

| Risk | Severity | Mitigation |
| :--- | :--- | :--- |
| PostgreSQL index collision in `V6` (`idx_check_prog_task_id`) | **High** | Explicitly rename existing `V5` indexes before creating new `task_id` indexes. |
| Orphaned old `tasks` (from past `removeTaskFromStage`) failing `NOT NULL` or losing history | **High** | Delete zero-progress orphans; preserve progress-bearing orphans under an inactive archive `Task` (`active = FALSE`). |
| Shared old `tasks` in `roadmap_stage_tasks` causing data loss | **High** | PL/pgSQL row-by-row cloning of `tasks`, `task_check_assignments`, `trainee_task_check_progress`, and `trainee_task_progress` before dropping join table. |
| Progress % regression on migration (0-check `Task` exclusion mistake) | **High** | Preserve existing denominator semantics (all active `Task`s in `Phase` denominator; 0-check `Subtask`s excluded from Container `Task` denominator). |
| Silent progress destruction via `ON DELETE CASCADE` on `Phase`/`Task`/`CheckDefinition` | **High** | Enforce `409 Conflict` progress guards on `Phase`, `Task`, `Subtask`, and `CheckDefinition` deletes; provide `deactivate` endpoints & UI actions. |
| Race condition creating both `check_assignments` and `subtasks` on same `Task` | **Medium** | Lock parent `Task` via `@Lock(PESSIMISTIC_WRITE)` during check assignment and subtask create/move. |
| Leaf → Container deadlock from `completed = false` rows | **Medium** | Block only on `check_assignments` or `existsByTaskIdAndCompletedTrue`; purge stale `completed = false` rows transactionally when converting. |
| `LEFT JOIN FETCH t.subtasks` + `WHERE s.active = true` dropping Leaf `Task`s | **Medium** | Filter `active` in Java after two-query `JOIN FETCH`, never in `WHERE` on a `LEFT JOIN`. |
| Frontend/Backend progress drift or stale `isLocked` state | **Medium** | Unrounded intermediate fractions in both `DynamicProgressEngine` and `TraineeRoadmapService.recalculateHierarchy()`, plus live `isLocked` recomputation. |
| Step 2 scope creep (`Level` layer leaking into Step 1) | **Medium** | Keep `Roadmap → Phase` direct FK, 1-page Coach Builder, and flat Phase-card Trainee Home strictly until Step 2. |

---

## 10. Step 1 Acceptance Criteria & Step 2 Readiness

Step 1 is **complete and ready for Step 2** when all criteria below pass:

1. **Database & Migration Integrity:**
   - `V6__restructure_phase_task_subtask.sql` runs transactionally on both fresh and populated PostgreSQL databases with zero errors, passes `spring.jpa.hibernate.ddl-auto=validate`, loses **0** trainee check progress records, preserves exact pre/post `overallProgressPercentage` and `Phase` percentages, and enforces `chk_check_assign_owner`, `chk_check_prog_owner`, `uq_subtasks_one_main_per_task`, and positive weights.
2. **Backend Correctness & Security:**
   - Full `Aikichun` Maven test suite passes, verifying Leaf `Task` checks, Container `Subtask` checks, mixed Leaf+Container phases, Leaf-only roadmaps, concurrency-safe Leaf↔Container guards, cascading delete guards on `Phase`/`Task`/`Subtask`/`CheckDefinition`, `PROGRESSIVE` phase locking on read and write, and `ADMIN`/`MEMBER`/inactive subscription authorization.
3. **Frontend Consistency & UX:**
   - `aikichun-progress` passes `npx tsc -p tsconfig.app.json --noEmit`, `npm run build`, and existing unit tests.
   - Coach Builder (`/coach/roadmap`) manages `Phase → Task → Subtask` (Leaf and Container modes, no "Choose Existing", CDK drop guard, Deactivate/Delete flows) without check hydration regressions.
   - Trainee Portal (`/trainee` → `/trainee/phase/:phaseId`, with `/trainee/level/:levelId` redirect) toggles checks on both Leaf `Task`s and Container `Subtask`s with zero optimistic-vs-server drift, live `PROGRESSIVE` unlock, locked-route guard, and `INACTIVE` read-only enforcement.
4. **Strict Step 1 Isolation:**
   - `aiki-backend/` is completely untouched.
   - No `Level` parent table/entity or 2-page Level navigation has been introduced, and `phases` has clean 1:N ownership under `roadmaps` ready for Step 2 (`V7`) to insert `levels` cleanly between `roadmaps` and `phases`.
