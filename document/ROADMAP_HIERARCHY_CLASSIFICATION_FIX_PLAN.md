# Roadmap Hierarchy & Entity Classification Fix Plan

**Target File:** `aikichun-progress/document/ROADMAP_HIERARCHY_CLASSIFICATION_FIX_PLAN.md`  
**Related Documents:** `ROADMAP_REFACTORING_ANALYSIS.md`, `ROADMAP_STEP_1_IMPLEMENTATION_PLAN.md`  
**Scope:** Fix Step 1 (`Roadmap → Phase → Task → Subtask`) hierarchy classification, legacy wrapper data normalization, and counting consistency.  
**Status:** Analysis & Planning Only — No source code, migrations, or database objects have been modified.

---

## 1. Executive Summary & Target Invariants

### 1.1 Confirmed Hierarchy Invariants
1. **Direct children of a `Phase` are ALWAYS `Task`s.** Every row in `tasks` represents exactly one `Task`, regardless of whether it has `0`, `1`, or `N` `Subtasks`.
2. **Nested children beneath a `Task` are ALWAYS `Subtasks`.** A `Subtask` can never replace, hide, or masquerade as its parent `Task`.
3. **Child count NEVER determines hierarchy level or entity type.** A `Task` with `0` subtasks, a `Task` with `1` subtask, and a `Task` with `N` subtasks are all first-class `Task`s with a required non-blank `name`.
4. **Hybrid Check Ownership (behavior, not entity identity):**
   - A `Task` with `0` subtasks (`hasSubtasks = false`) owns `CheckDefinition`s directly (`check_assignments.task_id`).
   - A `Task` with `≥ 1` subtasks (`hasSubtasks = true`) delegates `CheckDefinition`s to its `Subtasks` (`check_assignments.subtask_id`) and aggregates their weighted progress.
   - `hasSubtasks` determines **where checks attach**, never whether the parent is a `Task` or whether a `Subtask` is promoted to the `Phase` level.

### 1.2 Summary of the Defect Observed
In the current post-Step-1 application (verified directly against `aikichun_db` and the full codebase):
- **80 of 88 `tasks` (90.9%)** in `aikichun_db` are hollow, unnamed wrapper rows (`tasks.name = ''`) each wrapping **1 `Subtask`** that holds the real task title, description, check assignments, and trainee progress.
- **0 of 88 `tasks`** currently hold direct `check_assignments` or `trainee_check_progress`.
- Both the Coach Builder (`RoadmapBuilderComponent.isSimplifiedTask`) and Trainee Portal (`TaskCardComponent.isSimplified`) check `subtasks.length === 1 && !task.name?.trim()` to **hide the `Task` layer and render the child `Subtask` directly under the `Phase`** — exposing Subtask controls (`MAIN` star, `"Edit Subtask"`, `"Delete Subtask"`, `"Edit Parent Task"`, `/subtasks/{id}/checks/{checkId}`) for 80 standalone Tasks, while rendering only the 8 multi-child rows (`subtasks.length >= 2`) as `Task` headers with nested `Subtasks`.
- Additionally, `1` multi-child Task (`task_id = 2`, `code = 'FND-K'`, `2` subtasks) has a blank `tasks.name`, causing Coach Builder to render `"Unnamed Task"` and Trainee Portal (`TaskCardComponent.displayName`) to substitute `subtasks[0].title` as the Task name.
- Finally, summary counters (`totalTasksCount` / `phaseWorkItemsCount`) mix `Task`s and `Subtask`s by counting a Task as `1` when it has `0` subtasks and `N` when it has `N` subtasks (`100` instead of `88` Tasks), violating the rule that each direct child of a `Phase` represents one `Task`.

---

## 2. Root Cause Analysis (Verified Against Codebase & `aikichun_db`)

### 2.1 Database Evidence (`aikichun_db` Snapshot Audit)

Direct inspection of `aikichun_db` after Flyway `V6` shows:

| Pattern in `tasks` | Count | `tasks.name` | `subtasks` per `Task` | Check Owner (`check_assignments`) | Current UI Rendering |
| :--- | ---: | :--- | :---: | :--- | :--- |
| Legacy standalone items (`FND-T03`, `STR-O-P1-T01`, ..., `FND-EX`) | **80** | `''` (blank) | `1` | `subtask_id` (0 on `task_id`) | **Hidden `Task` — renders as a `Subtask` directly under `Phase`!** |
| Named branched technique groups (`FND-T01`, `STR-O-P1-T05`, `STR-B-P1-T08`, etc.) | **7** | Non-blank | `2`, `3`, or `5` | `subtask_id` | Renders as `Task` container + `Subtasks` |
| Unnamed multi-subtask group (`task_id = 2`, `code = 'FND-K'`) | **1** | `''` (blank) | `2` (`FND-T00`, `FND-K`) | `subtask_id` | Renders as `"Unnamed Task"` (Coach) / `subtasks[0].title` (Trainee) |
| Direct 0-subtask `Task`s | **0** | — | `0` | — | *(None exist in migrated DB)* |
| **Total** | **88** | **81 blank / 7 named** | **100 subtasks** | **376 on `subtask_id`, 0 on `task_id`** | **90.9% of Phase children misclassified as Subtasks** |

Key field audit across all **80** legacy unnamed 1-subtask rows in `aikichun_db`:
- `t.code = s.code` on all 80 rows.
- `t.weight = s.weight` on all 80 rows (`0` weight mismatches).
- `s.is_main = false` on all 80 rows.
- `s.active = true` on all 80 rows.
- `max(length(s.title)) = 115` chars (`0` rows exceed 150 chars; widening `tasks.name` to `VARCHAR(255)` guarantees safety on any other DB too).
- `1` row in `trainee_check_progress` (`id = 12`, `subtask_id = 23`, `parent_task_id = 20` / `FND-EX`, `completed = true`) belongs to one of these 80 rows; the other `18` rows belong to multi-subtask containers (`task_id` `2`, `3`, `4`, `7`).

### 2.2 The Three Interlocking Root Causes

#### Root Cause 1 — `V6` Preserved Legacy `V5` Hollow-Wrapper Workaround Rows Instead of Normalizing Them to Direct `Task`s
In the old `V5` schema (`Level → RoadmapStage → Task`), checks could only attach to old `tasks`. To represent a standalone technique, seed data (`striker-roadmap-seed.sql`) wrapped each standalone item in an unnamed `roadmap_stages` row (`name = ''`) with 1 child row in old `tasks`.  
`V6__restructure_phase_task_subtask.sql` performed a uniform table rename (`roadmap_stages → tasks`, `old tasks → subtasks`) without collapsing those 80 legacy unnamed 1-child wrappers into direct `tasks` rows — leaving 80 real `Task`s buried inside `subtasks` under 80 blank `tasks` shells.

#### Root Cause 2 — Child-Count-Based UI Masquerading (`isSimplifiedTask` / `isSimplified`)
To visually hide the old unnamed `roadmap_stages` wrappers, Step 1 carried over two child-count shortcuts:
- `RoadmapBuilderComponent.isSimplifiedTask(task)` (`!task.name?.trim() && task.subtasks.length === 1`): skips rendering the `Task` row entirely (`@if (!isSimplifiedTask(task))`) and renders the `Subtask` row directly inside the `Phase` — complete with `MAIN`/`★` button, `"Edit Subtask"`, `"Delete Subtask"`, `"+ Add Subtask"`, `"Edit Parent Task"`, and `"Delete Parent Task"`.
- `TaskCardComponent.isSimplified` (`!task.name?.trim() && task.subtasks.length === 1`): skips the `Task` card and renders `<app-subtask-row>` directly under the `Phase`, routing check toggles to `PUT /subtasks/{subtaskId}/checks/{id}` and detail sheet to `{ kind: 'subtask' }`.

This directly violates the hierarchy invariant: whether an item renders as a `Task` or a `Subtask` is determined by `subtasks.length === 1 && !name`, causing single-item Tasks to appear as Subtasks and multi-child items to appear as Tasks.

#### Root Cause 3 — Nullable `tasks.name`, Confusing `isContainer` Semantics, and Mixed Task/Subtask Counters
1. **Nullable `tasks.name`:** `V6` kept `tasks.name` nullable (`VARCHAR(150)`), and `TaskService.updateTask` only enforced non-blank `name` when `!isContainer` (`TaskService.java:135-140`), allowing nameless `Task`s (e.g., `task_id = 2`) to persist and forcing UI fallbacks (`"Unnamed Task"` / `subtasks[0].title`).
2. **`isContainer` entity-type framing & 0-subtask Coach UI clutter:** Labeling the boolean `isContainer` across backend DTOs and frontend models frames a `Task` as switching entity types ("Leaf" vs "Container") based on child count, and `RoadmapBuilderComponent` renders an unnecessary `.stage-tasks` child drop box beneath 0-subtask `Task`s that already hold direct checks.
3. **Mixed hierarchy counting (`totalTasksCount` / `phaseWorkItemsCount`):** `RoadmapProgressCalculator`, `TraineeRoadmapService.recalculateHierarchy()`, `TraineeHomeComponent`, and `PhaseDetailComponent` count `1` for a 0-subtask `Task` and `N` for an `N`-subtask `Task` (yielding `100` instead of `88`), ignoring `TraineePhaseResponse.tasksCount` (`88`) and mixing two hierarchy layers in `"Tasks"` counters.

---

## 3. Complete Inventory of Affected Objects & Files

### 3.1 Database Objects (`Aikichun/src/main/resources/db/migration/`)
- **New Migration to Create:** `V7__normalize_legacy_task_hierarchy.sql` *(do NOT modify already-applied `V6__restructure_phase_task_subtask.sql`)*.
- **Affected Tables:**
  - `tasks` (`name` widened to `VARCHAR(255)`, backfilled from collapsed 1-subtask wrappers & fallback for unnamed multi-subtask tasks, `SET NOT NULL`, `CHECK (length(trim(name)) > 0)`).
  - `subtasks` (80 redundant single-child wrapper rows removed after repointing all child references).
  - `check_assignments` (repointed from `subtask_id` → `task_id` for collapsed wrappers).
  - `trainee_check_progress` (repointed from `subtask_id` → `task_id` for collapsed wrappers).
  - `trainee_task_progress` (add nullable `task_id` + XOR check so any legacy 4-competency rows on collapsed wrappers are preserved with zero loss).

### 3.2 Backend (`Aikichun/src/main/java/com/aikichun/`)

| File | Method / Field | Current Issue | Required Change |
| :--- | :--- | :--- | :--- |
| `domain/roadmap/entity/Task.java` | `name` (`@Column`) | `length = 150`, nullable | Update to `@Column(name = "name", nullable = false, length = 255)` matching `V7`. |
| `domain/progress/entity/TraineeTaskProgress.java` | `task` / `subtask` | Only `subtask_id NOT NULL` | Support nullable `task` XOR `subtask` (matching `V7` and `TraineeCheckProgress`) so legacy rows survive collapsing if present on any DB. |
| `domain/roadmap/dto/TaskRequest.java` | `name` | `@Size(max = 150)`, no `@NotBlank` | `@NotBlank(message = "Task name is required")`, `@Size(max = 255)`. |
| `domain/roadmap/dto/TaskResponse.java` | `isContainer` | Frames `Task` as separate entity type | Rename to `hasSubtasks` (`@JsonProperty("hasSubtasks")`) — explicitly describes child presence for check-ownership rules only. |
| `domain/roadmap/dto/TraineeTaskResponse.java` | `isContainer` | Same as above | Rename to `hasSubtasks` (`@JsonProperty("hasSubtasks")`). |
| `domain/roadmap/service/TaskService.java` | `createTask`, `updateTask`, `toHydratedResponse` | Only enforces non-blank `name` when `!isContainer` (`L135-140`) | Enforce non-blank `name` unconditionally for **every** `Task` (`0`, `1`, or `N` subtasks); use `hasSubtasks` consistently. |
| `domain/roadmap/service/RoadmapService.java` | `getCoachRoadmapHierarchy` | Sets `isContainer` (`L121`) | Pass `hasSubtasks = !allSubtasks.isEmpty()`. |
| `domain/progress/engine/RoadmapProgressCalculator.java` | `computeHierarchy` (`L94-240`) | Uses `isContainer`; counts `totalTasksCount` as mixed leaf-tasks + subtasks (`100` instead of `88`) | Use `hasSubtasks`; count `totalTasksCount`, `completedTasksCount`, `inProgressTasksCount` strictly at the **`Task` layer** (1 per active `Task`, regardless of subtask count). Optionally expose `totalSubtasksCount` / `completedSubtasksCount` as separate explicit fields if needed. |
| `domain/progress/service/TraineeProgressService.java` | `toggleTaskCheckProgress`, `getTaskProgress` | Error message mentions `"container Task"` | Clarify message to `"Checks cannot be toggled directly on a Task that has subtasks; toggle checks on its subtasks instead."` |
| `domain/roadmap/service/TaskAndSubtaskServiceTest.java`, `ProgressAndRoadmapBusinessRulesTest.java`, `TraineeRoadmapHierarchyServiceTest.java`, `Step1DatabaseIntegrationTest.java` | Assertions | Assert `isContainer` & mixed `totalTasksCount` | Update to `hasSubtasks`, true Task-level counts, non-blank `Task.name` on all tasks, and add explicit tests for `0`, `1`, and `N` subtasks. |

### 3.3 Frontend (`aikichun-progress/src/app/features/roadmap/`)

| File | Method / Block | Current Issue | Required Change |
| :--- | :--- | :--- | :--- |
| `models/roadmap.models.ts` | `Task.isContainer`, `Task.name` | `name?: string \| null`, `isContainer: boolean` | `name: string`, `hasSubtasks: boolean`. |
| `models/trainee.models.ts` | `TraineeTask.isContainer`, `TraineeTask.name` | `name?: string \| null`, `isContainer: boolean` | `name: string`, `hasSubtasks: boolean`. |
| `services/roadmap.service.ts` | `isContainer` references (`L85, 284, 342, 441, 535, 573, 596, 603`) | Tracks `isContainer` | Rename to `hasSubtasks`; remove fallback assumptions about unnamed tasks. |
| `services/trainee-roadmap.service.ts` | `applyLocalTaskCheckToggle`, `recalculateHierarchy` (`L169, 225-295`) | Mixes Tasks and Subtasks into `totalTasksCount`/`completedTasksCount`/`inProgressTasksCount` | Use `hasSubtasks`; compute `totalTasksCount`, `completedTasksCount`, `inProgressTasksCount` strictly at the **`Task` layer** (exact parity with backend `RoadmapProgressCalculator`). |
| `coach/roadmap-builder/roadmap-builder.component.ts` & `.html` | `isSimplifiedTask` (`ts:L960`, `html:L279, 284, 443, 452, 481, 493, 495, 508, 560, 581`), empty `.stage-tasks` (`html:L415-431`) | Hides `Task` row and renders `Subtask` row directly under `Phase` when `!name && subtasks.length === 1`; shows empty drop box under 0-subtask Tasks with checks | **Delete `isSimplifiedTask` completely.** Every direct child of a `Phase` ALWAYS renders its `Task` row. Render `.stage-tasks` ONLY when `task.subtasks.length > 0` OR (`task.subtasks.length === 0 && task.checks.length === 0`, i.e., empty new Task eligible to accept subtasks). Never render `Subtask` controls (`MAIN`, `"Edit Subtask"`, `"Edit Parent Task"`) at the `Task` level. |
| `coach/roadmap-builder/task-form-dialog/task-form-dialog.component.ts` & `.html` | `isEditingContainerTask`, `title` maxLength (`150`) | Uses `isContainer` terminology; maxLength `150` on Task name | Rename getter to `isEditingTaskWithSubtasks` (`task.hasSubtasks \|\| task.subtasks.length > 0`); widen Task name validator to `Validators.maxLength(255)`; keep copy clear (`"This task has subtasks — checks are managed on its subtasks"`). |
| `trainee/components/task-card/task-card.component.ts` & `.html` | `isSimplified` (`ts:L38-42`, `html:L110-119`), `displayName` (`ts:L42-50`) | Hides `Task` and renders `<app-subtask-row>` when `!name && subtasks.length === 1`; steals `subtasks[0].title` when `name` is blank | **Delete `isSimplified` completely.** Always render as a `Task`: (1) if `!task.hasSubtasks && task.subtasks.length === 0` → `Task` card with direct check pills; (2) if `task.hasSubtasks \|\| task.subtasks.length > 0` → `Task` accordion header (always displaying `task.name`) containing 1..N `<app-subtask-row>` items. |
| `trainee/pages/trainee-home/trainee-home.component.ts` & `.html` | `phaseWorkItemsCount` (`ts:L57-60`, `html:L149`) | Counts subtasks instead of `phase.tasksCount`, displaying `"22 Items"` instead of `"19 Tasks"` | Replace with `phase.tasksCount` (`{{ phase.tasksCount }} Tasks`). |
| `trainee/pages/phase-detail/phase-detail.component.ts` & `.html` | `phaseWorkItemsCount` (`ts:L46-49`, `html:L121`) | Same as above | Replace with `phase.tasksCount` (`{{ phase.tasksCount }} Tasks`). |
| `services/trainee-roadmap.service.spec.ts` | Task counter assertions | Expects mixed count (`3` instead of `2` Tasks) | Update assertions to true Task-level counts (`totalTasksCount = 2`, `completedTasksCount = 2`) and add explicit 0-subtask, 1-subtask, and 2-subtask `Task` test cases. |

---

## 4. Database Migration Design (`V7__normalize_legacy_task_hierarchy.sql`)

**Why `V7` instead of editing `V6`:** `V6` is already applied and checksummed in `flyway_schema_history`. Creating an additive, transactional `V7` preserves Flyway integrity on all existing and fresh databases without affecting Step 2's future `Level` migration (which simply becomes `V8`).

### 4.1 Exact Ordered Steps in `V7`
1. **Widen `tasks.name` to `VARCHAR(255)`:**
   - `ALTER TABLE tasks ALTER COLUMN name TYPE VARCHAR(255);`
   - Ensures every `subtasks.title` (`VARCHAR(255)`) copies cleanly with zero truncation risk.
2. **Prepare `trainee_task_progress` for lossless legacy repointing (if any legacy rows exist):**
   - `ALTER TABLE trainee_task_progress ALTER COLUMN subtask_id DROP NOT NULL;`
   - `ALTER TABLE trainee_task_progress ADD COLUMN IF NOT EXISTS task_id BIGINT REFERENCES tasks(id) ON DELETE CASCADE;`
   - Drop `uq_trainee_subtask`; add XOR check `chk_legacy_prog_owner` and partial unique indexes on `(trainee_id, task_id) WHERE task_id IS NOT NULL` and `(trainee_id, subtask_id) WHERE subtask_id IS NOT NULL`.
3. **Collapse legacy unnamed 1-subtask wrappers into direct `Task`s (`DO $$` block):**
   - Select strictly:
     ```sql
     SELECT t.id AS task_id, s.id AS subtask_id
     FROM tasks t
     JOIN subtasks s ON s.task_id = t.id
     WHERE (t.name IS NULL OR trim(t.name) = '')
       AND (SELECT count(*) FROM subtasks s2 WHERE s2.task_id = t.id) = 1
     ```
   - For each matched `(task_id, subtask_id)`:
     - Copy `s.title → t.name`, `COALESCE(NULLIF(trim(t.code), ''), NULLIF(trim(s.code), '')) → t.code`, `COALESCE(NULLIF(trim(t.description), ''), NULLIF(trim(s.description), '')) → t.description`, `COALESCE(NULLIF(trim(t.link), ''), NULLIF(trim(s.link), '')) → t.link`, `(t.active AND s.active) → t.active`.
     - Atomically repoint check assignments (preserving XOR constraint in a single `UPDATE`):
       ```sql
       UPDATE check_assignments
       SET task_id = rec.task_id, subtask_id = NULL
       WHERE subtask_id = rec.subtask_id;
       ```
     - Atomically repoint trainee check progress (zero progress loss):
       ```sql
       UPDATE trainee_check_progress
       SET task_id = rec.task_id, subtask_id = NULL
       WHERE subtask_id = rec.subtask_id;
       ```
     - Atomically repoint any legacy 4-competency rows:
       ```sql
       UPDATE trainee_task_progress
       SET task_id = rec.task_id, subtask_id = NULL
       WHERE subtask_id = rec.subtask_id;
       ```
     - Remove the now-redundant wrapper row: `DELETE FROM subtasks WHERE id = rec.subtask_id;`.
4. **Backfill any remaining blank `tasks.name` (e.g., `task_id = 2`, `code = 'FND-K'` with 2 subtasks):**
   - ```sql
     UPDATE tasks
     SET name = COALESCE(NULLIF(trim(code), ''), 'Task ' || position)
     WHERE name IS NULL OR trim(name) = '';
     ```
   - Assert `0` blank/null `tasks.name` rows remain.
5. **Enforce permanent schema invariants:**
   - `ALTER TABLE tasks ALTER COLUMN name SET NOT NULL;`
   - `ALTER TABLE tasks ADD CONSTRAINT chk_tasks_name_not_blank CHECK (length(trim(name)) > 0);`

### 4.2 Expected `aikichun_db` Before vs. After `V7`

| Metric | After `V6` (Current) | After `V7` (Fixed) | Verification Rule |
| :--- | ---: | ---: | :--- |
| `phases` | `4` | `4` | Unchanged |
| `tasks` (total) | `88` | `88` | Every Phase child remains 1 `Task` (IDs preserved!) |
| `tasks` with blank `name` | `81` | **`0`** | Guaranteed by `NOT NULL` + `chk_tasks_name_not_blank` |
| `tasks` with `0` subtasks (direct checks) | `0` | **`80`** | 80 standalone curriculum Tasks properly classified as `Task`s |
| `tasks` with `≥ 1` subtasks | `88` | **`8`** | Only genuine multi-subtask Tasks (`2`, `3`, `5` subtasks) |
| `subtasks` | `100` | **`20`** | Only true nested subtasks (`2+2+2+2+3+2+2+5 = 20`) |
| `check_assignments` total | `376` | **`376`** | Exact conservation (`296` on `task_id` + `80` on `subtask_id`) |
| `trainee_check_progress` total (`completed`) | `19` (`15`) | **`19` (`15`)** | **0 rows lost** (`1` repointed to `task_id = 20`, `18` remain on `subtask_id`) |
| Trainee `overallProgressPercentage` & all 4 `Phase %` | Baseline | **Exact match (`0.00%` delta)** | Verified before and after `V7` |

> **Note on `task_id = 2` (`FND-K`):** `V7` gives `task_id = 2` the non-blank name `'FND-K'` while preserving both of its subtasks (`FND-T00` and `FND-K`) and all 4 `completed = false` progress rows. If the coach prefers `FND-T00` and `FND-K` as two separate standalone Tasks in Phase 1 (matching the original Striker spreadsheet), that is a routine Coach Builder edit and does not require ad-hoc hardcoded SQL in `V7`.

---

## 5. Progress Calculation & Validation Impact

### 5.1 Weighted Progress Mathematical Equivalence (Zero Drift)
- **For any collapsed standalone `Task` (`t.weight = w`, `s.weight = w`, `c / m` checks):**
  - Before `V7`: `taskFraction = (w * (c / m)) / w = c / m` → Phase earned points `= t.weight * (c / m)`.
  - After `V7`: `taskFraction = c / m` → Phase earned points `= t.weight * (c / m)`.
  - **Zero change** to `Task %`, `Phase %`, `overallProgressPercentage`, `totalCurriculumWeight`, `earnedWeightedPoints`, or `PROGRESSIVE` locking!
- **For any `Task` with `1` or `N` `Subtasks`:**
  - `Subtask %` = `completedChecks / totalChecks` (zero-check subtasks excluded from parent `Task` denominator).
  - `Task %` = weighted average of active checkable `Subtasks` (`0.00%` if none have checks or none are active).
  - `Phase %` = weighted average of all active `Task`s (each `Task` weighted by `task.weight`, regardless of `0`, `1`, or `N` subtasks).
  - `Roadmap %` = weighted average of all `Phase`s.

### 5.2 True Task-Level Summary Counters (Resolving Level Mixing)
Update `RoadmapProgressCalculator` and `TraineeRoadmapService.recalculateHierarchy()` so `totalTasksCount`, `completedTasksCount`, and `inProgressTasksCount` count **active `Task`s** (`1` per active `Task`, whether it has `0`, `1`, or `N` subtasks):
- `totalTasksCount`: count of active `Task`s across all `Phase`s (`88` in `aikichun_db`).
- For each active `Task`:
  - **0 subtasks (`!hasSubtasks`):**
    - `COMPLETED` iff `totalChecks > 0 && completedChecks == totalChecks`.
    - `IN_PROGRESS` iff `totalChecks > 0 && completedChecks > 0 && completedChecks < totalChecks`.
  - **≥ 1 subtasks (`hasSubtasks`):**
    - `COMPLETED` iff `totalSubtaskWeightWithChecks > 0 && taskProgressPercentage == 100.00` (all active checkable subtasks are 100% completed).
    - `IN_PROGRESS` iff `taskProgressPercentage > 0.00 && taskProgressPercentage < 100.00`.
- `TraineePhaseResponse.tasksCount` = count of active `Task`s in that `Phase`, rendered directly in `TraineeHomeComponent` and `PhaseDetailComponent` as `"{{ phase.tasksCount }} Tasks"`.
- *(If granular subtask counts are ever needed on dashboards, add separate explicit fields `totalSubtasksCount` / `completedSubtasksCount` rather than folding subtasks into `totalTasksCount`.)*

### 5.3 Validation Rules Tightening
1. **`Task.name` always required:** Both `createTask` and `updateTask` reject null/blank `name` regardless of subtask count (`@NotBlank` on `TaskRequest` + service validation + `NOT NULL` + `chk_tasks_name_not_blank` in DB).
2. **Check Ownership Exclusivity preserved:**
   - Assigning checks to a `Task` with `subtaskRepository.existsByTaskId(taskId) == true` → `422 BusinessRuleException`.
   - Adding/moving a `Subtask` onto a `Task` with existing `check_assignments` or `completed = true` `trainee_check_progress` → `409 ConflictException` (stale `completed = false` rows purged under `PESSIMISTIC_WRITE` lock when checks are empty).
   - Toggling a check directly on `/tasks/{taskId}/checks/{id}` when `subtaskRepository.existsByTaskId(taskId) == true` → `422 BusinessRuleException`.
3. **Entity-Type Invariance on Subtask Deletion:** Deleting the last `Subtask` of a `Task` leaves the `Task` intact as a `Task` with `0` subtasks (`hasSubtasks = false`), keeping its `name`, `code`, `weight`, `priority`, and `position`.

---

## 6. Ordered Implementation Stages & Acceptance Criteria

```
[Stage 1] Flyway V7 Migration (test on fresh DB + pg_dump clone of aikichun_db)
    Gate: 80 unnamed 1-subtask wrappers collapsed cleanly; 0 blank tasks.name;
          376 check_assignments & 19 trainee_check_progress preserved;
          0.00% pre/post weighted progress delta; ddl-auto=validate passes.
    │
    ▼
[Stage 2] Backend Entities, DTOs, Services & Progress Counter Alignment
    Gate: Task.name NOT NULL (255); isContainer -> hasSubtasks;
          TaskService enforces non-blank name unconditionally;
          RoadmapProgressCalculator counts true active Tasks.
    │
    ▼
[Stage 3] Backend Unit & Real-PostgreSQL Integration Tests (`mvnw test`)
    Gate: All tests pass including 0-, 1-, and N-subtask Task classification tests,
          blank-name rejection tests, and V7 parity check on aikichun_db.
    │
    ▼
[Stage 4] Frontend Models, Services, Coach Builder & Trainee Portal Cleanup
    Gate: Remove isSimplifiedTask, isSimplified, and phaseWorkItemsCount;
          rename isContainer -> hasSubtasks; align recalculateHierarchy() counters;
          hide empty drop box on 0-subtask Tasks that have checks;
          `tsc --noEmit`, `npm run build`, and `trainee-roadmap.service.spec.ts` pass.
    │
    ▼
[Stage 5] Full-Stack Verification on Migrated `aikichun_db`
    Gate: Coach Builder shows 88 Tasks (80 crisp single-row Tasks + 8 Tasks with 20 nested Subtasks);
          Trainee Portal renders 80 direct Task cards + 8 expandable Task accordions;
          1-subtask named Task renders as Task -> 1 Subtask (never collapsed).
```

### Concrete Acceptance Criteria
1. **No child-count classification anywhere:** Zero occurrences of `isSimplified`, `isSimplifiedTask`, or `phaseWorkItemsCount` remain in the codebase; a `Task` with `1` `Subtask` renders as a `Task` containing `1` nested `Subtask` in both Coach and Trainee UIs.
2. **Schema & Data Integrity:** `V7` runs transactionally on fresh and populated PostgreSQL DBs; `tasks.name` is `NOT NULL` with `chk_tasks_name_not_blank`; `0` trainee check progress rows are lost; pre/post `overallProgressPercentage` and per-Phase percentages match `0.00%` delta.
3. **Consistent Hierarchy Representation:** All 80 standalone curriculum items in `aikichun_db` exist directly in `tasks` (`hasSubtasks = false`) with their checks on `check_assignments.task_id`, and only genuine nested items (`20` rows across `8` Tasks) exist in `subtasks`.
4. **Progress & Counter Parity:** Backend `RoadmapProgressCalculator` and frontend `TraineeRoadmapService.recalculateHierarchy()` produce identical `Task %`, `Phase %`, `overallProgressPercentage`, `tasksCount`, `totalTasksCount`, `completedTasksCount`, and `inProgressTasksCount` (counting `1` per active `Task`).
5. **Step 2 Isolation Preserved:** No `Level` parent layer, 2-page Coach split, or `aiki-backend/` changes are introduced.

---

## 7. Regression Risks & Test Scenarios

### 7.1 Regression Risks & Mitigations
| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| Updating `check_assignments` / `trainee_check_progress` triggers XOR `CHECK` or partial unique index violation | `V7` migration fails | Set `task_id = rec.task_id, subtask_id = NULL` in a single atomic `UPDATE`; assert target `task_id` has 0 pre-existing task-level rows before repointing. |
| Legacy `trainee_task_progress` rows cascade-deleted when removing collapsed `subtasks` row | Legacy 4-competency data loss | Extend `trainee_task_progress` in `V7` to support nullable `task_id XOR subtask_id` and repoint before `DELETE FROM subtasks`. |
| Truncation when copying `subtasks.title` (`VARCHAR(255)`) into `tasks.name` (`VARCHAR(150)`) | `V7` fails on long titles | Widen `tasks.name` to `VARCHAR(255)` at the very start of `V7`. |
| Existing unit tests (`ProgressAndRoadmapBusinessRulesTest`) asserting `totalTasksCount = 3` for 1 Task with 3 Subtasks | Test expectations change | Update unit tests explicitly to assert true Task-level counts (`totalTasksCount = 1`, `inProgressTasksCount = 1`) and document the intentional fix. |
| Dragging a `Subtask` into a newly created empty `Task` (`0` subtasks, `0` checks) | Coach cannot build containers via drag-and-drop | Keep the `task-subtasks-{{task.id}}` CDK drop zone active on 0-subtask `Task`s that have `0` checks, while omitting it on 0-subtask `Task`s that already hold direct checks. |

### 7.2 Mandatory Regression Test Scenarios
1. **DB Migration (`V7` on `pg_dump` clone of `aikichun_db` + synthetic edge cases):**
   - Verify exact `0.00%` delta on `overallProgressPercentage` and all 4 `Phase` percentages before vs. after `V7`.
   - Verify `trainee_check_progress.id = 12` (`FND-EX`) moves from `subtask_id = 23` to `task_id = 20` with `completed = true` and `completed_at` intact.
   - Verify a **named** `Task` with `1` `Subtask` is **NOT** collapsed by `V7` (remains `Task → 1 Subtask`).
   - Verify a `Task` with `2+` `Subtasks` and blank `name` (`task_id = 2`) receives a non-blank fallback name and keeps all subtasks intact.
   - Verify `INSERT INTO tasks (..., name) VALUES (..., '')` is rejected by `chk_tasks_name_not_blank`.
2. **Backend Unit & Integration Tests (`mvn test`):**
   - `Task` with `0` subtasks: `hasSubtasks = false`, checks toggled via `PUT /tasks/{id}/checks/{chkId}`, counts as `1` Task.
   - `Task` with `1` subtask: `hasSubtasks = true`, direct task check toggle rejected (`422`), subtask check toggled via `PUT /subtasks/{id}/checks/{chkId}`, counts as `1` Task (completed when the 1 subtask reaches `100%`).
   - `Task` with `3` subtasks (including 1 zero-check subtask): `hasSubtasks = true`, counts as `1` Task (`IN_PROGRESS` at `35%`, `COMPLETED` when all checkable subtasks reach `100%`).
   - Deleting the last `Subtask` of a 1-subtask `Task` (with no progress): `Task` survives with its `name` intact and `hasSubtasks = false`, and can now accept direct checks.
   - Updating any `Task` (whether `0`, `1`, or `N` subtasks) with blank `name` fails validation (`400` / `422`).
3. **Frontend Unit & Build Verification (`tsc`, `ng build`, Karma):**
   - `TraineeRoadmapService` spec verifies exact parity for `0`-subtask, `1`-subtask, and `N`-subtask `Task`s, true Task-level `totalTasksCount` / `completedTasksCount` / `inProgressTasksCount`, and live `PROGRESSIVE` Phase unlock.
   - Visual verification on `aikichun_db`:
     - Coach Builder displays all 80 standalone items as clean `Task` rows (no `Subtask` controls, no `"Edit Parent Task"`, no empty child drop box) and all 8 multi-subtask items as `Task` rows with nested `Subtasks`.
     - Creating a new `Task` + adding `1` `Subtask` renders `Task` → `1` `Subtask` in both Coach Builder and Trainee Portal (never collapsing or hiding the `Task`).
     - Trainee Home & Phase Detail display true `Task` counts (`19`, `30`, `13`, `26` = `88 Tasks`).
