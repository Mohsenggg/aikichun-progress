# Roadmap Hierarchy Refactoring Analysis

**Target Deliverable:** `aikichun-progress/document/ROADMAP_REFACTORING_ANALYSIS.md`  
**Scope:** Full-stack analysis (`aikichun-progress` Angular frontend, `Aikichun` Spring Boot backend, PostgreSQL/Flyway database)  
**Status:** Analysis Only (Refined with Confirmed Product & Architecture Decisions) — No code, schema, or configuration changes applied.

---

## Executive Summary & Confirmed Architecture Decisions

This document defines the full-stack refactoring analysis to restructure the Aikichun curriculum roadmap from its current 3-layer hierarchy to a 4-layer hierarchy:

- **Current Codebase Hierarchy:** `Roadmap → Level → RoadmapStage (Stage / Step) → Task` (with `CheckDefinition`s on `Task`)
- **Confirmed Target Hierarchy:** `Roadmap → Level → Phase → Task → Subtask`

### Confirmed Mapping & Product Rules
1. **Layer Shift & Rename:**
   - **New `Level`:** Introduced as the top-level parent above `Phase`.
   - **`Phase`:** Shifted down from the existing `levels` table (`Roadmap → Level → Phase`).
   - **`Task`:** Renamed from the existing `roadmap_stages` table (currently *Stage* in DB/Coach UI and *Step* in Trainee UI).
   - **`Subtask`:** Renamed from the existing `tasks` table (leaf items under `Task`).
2. **No Subtask Reusability:** `Subtask`s are **not** reusable across multiple `Task`s. The M:N join table (`roadmap_stage_tasks`) is eliminated in favor of a direct `1:N` relationship (`subtasks.task_id → tasks.id`).
3. **Hybrid Check Definitions Ownership:**
   - **Normal (Leaf) `Task`:** When a `Task` has **no** `Subtask`s, `CheckDefinition`s belong directly to the `Task`.
   - **Container `Task`:** When a `Task` has **1 or more** `Subtask`s, `CheckDefinition`s belong to each `Subtask` (and **not** to the `Task`, which acts as a weighted container).
4. **Priority Badge:** `PriorityStage` (renamed `PriorityTask` / `priority_tasks`) belongs to **`Task`** (matching its current placement on `RoadmapStage`).
5. **UI / UX Structure:**
   - **Trainee Portal:**
     - **Page 1 (`/trainee`):** Lists `Level`s with expandable `Phase`s underneath. **Only the `Level` containing the trainee's active `Phase` is expanded by default**; all other `Level`s have their `Phase`s collapsed.
     - **Page 2 (Standalone Phase Page):** Clicking an unlocked `Phase` navigates to a standalone page displaying that `Phase`'s `Task`s and `Subtask`s.
   - **Coach / Admin Portal (2 Pages):**
     - **Page 1:** Create/manage the `Roadmap` and its `Level`s, then click into a `Level` to open its builder.
     - **Page 2:** The existing builder screen (`RoadmapBuilderComponent`), scoped to the selected `Level`, displaying all `Phase`s of that `Level` along with their `Task`s and `Subtask`s.
6. **Locking Granularity (`PROGRESSIVE` mode):** Sequential locking at the **`Phase` level** — a trainee cannot access/view the next `Phase` in a `Level` (or the next `Level`) until the current `Phase` is 100% completed.
7. **Legacy Module (`aiki-backend`):** Out of scope — keep `aiki-backend` untouched; the refactored `Aikichun` module will be merged later.

---

## 1. Current Architecture and Hierarchy

### 1.1 Current Data & Domain Hierarchy

```
Roadmap (roadmaps)
  └── Level (levels)                          [1:N, ordered by position, weighted]
        └── RoadmapStage (roadmap_stages)     [1:N, ordered by position, weighted, optional PriorityStage]
              └── RoadmapStageTask            [M:N join table with position & is_main]
                    └── Task (tasks)          [reusable library entity, weighted, active flag]
                          └── TaskCheckAssignment → CheckDefinition
                                └── TraineeTaskCheckProgress (per trainee × task × check)
```

### 1.2 Current Database Schema (`V5__domain_and_subscription_schema.sql`)

Defined in `Aikichun/src/main/resources/db/migration/V5__domain_and_subscription_schema.sql` using PostgreSQL `BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY` (implicit identity sequences):

| Table | Key Columns | Relationships & Constraints |
| :--- | :--- | :--- |
| `roadmaps` | `id`, `name`, `description`, `is_active`, `access_mode` (`OPEN` \| `PROGRESSIVE`) | `chk_roadmaps_access_mode` |
| `levels` | `id`, `roadmap_id`, `name`, `description`, `position`, `link`, `weight` (`10.00`) | FK `roadmap_id → roadmaps(id) ON DELETE CASCADE`, `idx_levels_roadmap_id` |
| `priority_stages` | `id`, `name`, `color`, `description` | Reusable classification tag |
| `roadmap_stages` | `id`, `level_id`, `priority_stage_id`, `code`, `name`, `link`, `weight` (`10.00`), `position` | FK `level_id → levels(id) ON DELETE CASCADE`, FK `priority_stage_id → priority_stages(id) ON DELETE SET NULL` |
| `tasks` | `id`, `code`, `title`, `description`, `link`, `weight` (`10.00`), `active` | Reusable task library |
| `roadmap_stage_tasks` | `id`, `stage_id`, `task_id`, `position`, `is_main` | FK `stage_id → roadmap_stages(id) ON DELETE CASCADE`, FK `task_id → tasks(id) ON DELETE CASCADE`, `uq_stage_task (stage_id, task_id)` |
| `check_definitions` | `id`, `name`, `description` | Reusable evaluation criteria |
| `task_check_assignments` | `id`, `task_id`, `check_definition_id` | `uq_task_check_assignment (task_id, check_definition_id)` |
| `trainee_task_check_progress` | `id`, `trainee_id`, `task_id`, `check_definition_id`, `completed`, `completed_at` | `uq_trainee_task_check (trainee_id, task_id, check_definition_id)` |
| `trainee_task_progress` | `id`, `trainee_id`, `task_id`, `knowledge`, `practice`, `pressure`, `application`, `status` | Legacy 4-competency table (`uq_trainee_task`), superseded in UI by check-based progress |

### 1.3 Current Backend Architecture (`Aikichun`)

- **Entities (`com.aikichun.domain.*`):** `Roadmap`, `Level`, `RoadmapStage`, `RoadmapStageTask`, `PriorityStage`, `AccessMode`, `Task`, `CheckDefinition`, `TaskCheckAssignment`, `TraineeTaskProgress`, `TraineeTaskCheckProgress`, `TaskProgressStatus`.
- **Controllers:**
  - `CoachRoadmapController` (`/api/v1/coach`): `/roadmap`, `/levels/**`, `/priority-stages/**`, `/stages/**`, `/stages/{stageId}/tasks/**`
  - `CoachTaskController` (`/api/v1/coach/tasks`): CRUD + deactivate for `Task`
  - `CoachCheckDefinitionController` (`/api/v1/coach/check-definitions`): CRUD for `CheckDefinition`
  - `TraineeRoadmapController` (`/api/v1/trainee/{traineeId}/roadmap`): hierarchy + progress summary
  - `TraineeProgressController` (`/api/v1/trainee/{traineeId}/tasks/{taskId}`): `/progress`, `/competency`, `/checks/{checkDefinitionId}`
- **Progress Rollup (`DynamicProgressEngine`, `TraineeProgressService`, `RoadmapService`):**
  - `Task %` = `completedChecks / totalChecks * 100` (zero-check tasks yield `0%` and are excluded from the parent stage denominator).
  - `Stage %` = weighted average of active tasks with `totalChecks > 0` using `task.weight`.
  - `Level %` = weighted average of stages using `stage.weight`.
  - `Roadmap %` = weighted average of levels using `level.weight`.
  - **Locking:** `RoadmapService.getTraineeRoadmapHierarchy` locks `TraineeLevelResponse` when `accessMode == PROGRESSIVE` based on the first level with `progressPercentage < 100`.

### 1.4 Current Frontend Architecture (`aikichun-progress`)

- **Coach Builder (`RoadmapBuilderComponent` + `TaskFormDialogComponent`):** Single page at `/coach/roadmap` managing `Level` → `Stage` → `Task`, plus `PriorityStage` and `CheckDefinition` side panels. Live weight percentages computed via `levelWeightPercent`, `stageWeightPercent`, `taskWeightPercent`.
- **Trainee Portal:**
  - `TraineeHomeComponent` (`/trainee`): displays `Level` cards with `ProgressRingComponent`, task counts, and lock badge.
  - `LevelDetailComponent` (`/trainee/level/:levelId`): displays selected `Level` and renders `stages` via `<app-step-card>`.
  - `StepCardComponent` (`app-step-card`): renders `TraineeStage` as a "Step" accordion; `isSimplified` collapses 1-task unnamed stages directly to `<app-task-row>`.
  - `TaskRowComponent` & `TaskDetailSheetComponent`: check-definition toggles with optimistic local recalculation in `TraineeRoadmapService.recalculateHierarchy()`.

---

## 2. Target Architecture and Hierarchy

### 2.1 Target 4-Layer Hierarchy

```
Roadmap (roadmaps)
  └── Level (levels)                          [NEW parent layer: 1:N, ordered, weighted]
        └── Phase (phases)                    [Shifted from old levels: 1:N, ordered, weighted, Phase-level lock]
              └── Task (tasks)                [Renamed from roadmap_stages: 1:N, ordered, weighted, PriorityTask]
                    ├── [Leaf Mode: 0 subtasks] → TaskCheckAssignment → CheckDefinition
                    └── [Container Mode: ≥1 subtasks]
                          └── Subtask (subtasks)  [1:N owned by Task, ordered, weighted, is_main, active]
                                └── SubtaskCheckAssignment → CheckDefinition
```

### 2.2 Exact Entity Mapping

| Old Layer | Old Table / Class | Target Layer | Target Table / Class | Notes |
| :--- | :--- | :--- | :--- | :--- |
| *(None)* | *(New)* | **Level** | `levels` / `Level` | New top-level container under `Roadmap` |
| **Level** | `levels` / `Level` | **Phase** | `phases` / `Phase` | Old `levels` shifted down under new `Level` |
| **Stage / Step** | `roadmap_stages` / `RoadmapStage` | **Task** | `tasks` / `Task` | Holds `priority_id` (`PriorityTask`), `code`, `name`, `weight`, `position` |
| **PriorityStage** | `priority_stages` / `PriorityStage` | **PriorityTask** | `priority_tasks` / `PriorityTask` | Attached to `Task` |
| **Task** | `tasks` + `roadmap_stage_tasks` | **Subtask** | `subtasks` / `Subtask` | Direct `1:N` FK `task_id → tasks(id)`; no M:N join table |

---

## 3. Complete Impact Analysis

### 3.1 Database Impact (`Aikichun`)

1. **New `levels` Table & Shifted `phases` Table:**
   - Existing `levels` is renamed to `phases` (`ALTER TABLE levels RENAME TO phases`), dropping/replacing `roadmap_id` with `level_id BIGINT NOT NULL REFERENCES levels(id) ON DELETE CASCADE` (after seeding a default `Level` per `Roadmap`).
   - New `levels` table is created with `id`, `roadmap_id` (`REFERENCES roadmaps(id) ON DELETE CASCADE`), `name`, `description`, `position`, `link`, `weight NUMERIC(8,2) DEFAULT 10.00`, `created_at`, `updated_at`.
2. **New `tasks` (from `roadmap_stages`) & `subtasks` (from old `tasks`):**
   - Rename `priority_stages` → `priority_tasks`.
   - Rename `roadmap_stages` → `tasks` (replacing `level_id` with `phase_id REFERENCES phases(id) ON DELETE CASCADE`, and `priority_stage_id` with `priority_id REFERENCES priority_tasks(id) ON DELETE SET NULL`). Add `active BOOLEAN NOT NULL DEFAULT TRUE` if tasks can be deactivated.
   - Rename old `tasks` → `subtasks`, adding `task_id BIGINT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE`, `position INTEGER NOT NULL`, and `is_main BOOLEAN NOT NULL DEFAULT FALSE`.
   - Drop `roadmap_stage_tasks` after migrating `position` and `is_main` into `subtasks`.
3. **Hybrid Check Assignments & Progress Tables:**
   - **Check Assignments (`check_assignments` or `task_check_assignments` + `subtask_check_assignments`):**
     - Recommended: Single table `check_assignments` with nullable `task_id` (`REFERENCES tasks(id) ON DELETE CASCADE`) and nullable `subtask_id` (`REFERENCES subtasks(id) ON DELETE CASCADE`), enforced by:
       - `CHECK ((task_id IS NOT NULL AND subtask_id IS NULL) OR (task_id IS NULL AND subtask_id IS NOT NULL))`
       - Partial unique indexes: `uq_check_assign_task (task_id, check_definition_id) WHERE task_id IS NOT NULL` and `uq_check_assign_subtask (subtask_id, check_definition_id) WHERE subtask_id IS NOT NULL`.
   - **Trainee Check Progress (`trainee_check_progress`):**
     - Same dual-nullable pattern (`trainee_id`, `task_id NULLABLE`, `subtask_id NULLABLE`, `check_definition_id`, `completed`, `completed_at`) with XOR `CHECK` constraint and partial unique indexes so **existing `trainee_task_check_progress` rows migrate 1:1 to `subtask_id` without losing any history**.
   - **Legacy `trainee_task_progress`:** Update FK to reference `subtasks(id)` (or `subtask_id`) so legacy 4-competency rows remain valid.
4. **Sequences:** PostgreSQL `GENERATED ALWAYS AS IDENTITY` sequences automatically follow `ALTER TABLE ... RENAME TO ...`; any new `levels` / `subtasks` rows cloned during migration will advance the identity sequence normally.

### 3.2 Backend Impact (`Aikichun`)

1. **Domain Entities & Repositories:**
   - `Roadmap` → `@OneToMany List<Level> levels`
   - `Level` → `@ManyToOne Roadmap`, `@OneToMany List<Phase> phases`
   - `Phase` → `@ManyToOne Level`, `@OneToMany List<Task> tasks`
   - `Task` → `@ManyToOne Phase`, `@ManyToOne PriorityTask`, `@OneToMany List<Subtask> subtasks`
   - `Subtask` → `@ManyToOne Task`, `position`, `isMain`, `weight`, `active`, `code`, `title`, `description`, `link`
   - `CheckAssignment` & `TraineeCheckProgress` → support either `Task` (leaf mode) or `Subtask` (container mode).
2. **Controllers & Endpoints:**
   - `CoachRoadmapController` (`/api/v1/coach`):
     - `/roadmap` (GET summary/hierarchy, PUT)
     - `/levels/**` (CRUD, reorder, weight; `GET /levels/{levelId}` returning full `Phase → Task → Subtask` tree for the Coach Level Builder page)
     - `/phases/**` (CRUD, reorder, weight, move across levels)
     - `/priority-tasks/**` (CRUD; optionally keep `/priority-stages/**` alias during Step 1)
     - `/tasks/**` (CRUD, reorder, weight, move across phases, check assignments when leaf)
     - `/subtasks/**` (CRUD under `/tasks/{taskId}/subtasks`, reorder, move across tasks, set/remove `isMain`, check assignments)
   - `TraineeRoadmapController` (`/api/v1/trainee/{traineeId}/roadmap`):
     - `GET /api/v1/trainee/{traineeId}/roadmap` → returns `Level → Phase` overview (or full hierarchy) with `isLocked` at **`Phase`** level and `activePhaseId` / `activeLevelId` hint for auto-expanding the active `Level`.
     - `GET /api/v1/trainee/{traineeId}/phases/{phaseId}` (or derived from hierarchy) → standalone `Phase` detail with `Task → Subtask` and check progress.
   - `TraineeProgressController` (`/api/v1/trainee/{traineeId}`):
     - `PUT /tasks/{taskId}/checks/{checkDefinitionId}` (for leaf `Task`s)
     - `PUT /subtasks/{subtaskId}/checks/{checkDefinitionId}` (for `Subtask`s under container `Task`s)
3. **Progress Engine (`DynamicProgressEngine` & `TraineeProgressService`):**
   - **Leaf `Task` (`subtasks.isEmpty()`):** `Task %` = `completedTaskChecks / totalTaskChecks * 100`. Excluded from `Phase` denominator if `totalTaskChecks == 0`.
   - **Container `Task` (`!subtasks.isEmpty()`):**
     - `Subtask %` = `completedSubtaskChecks / totalSubtaskChecks * 100` (excluded from `Task` denominator if `totalSubtaskChecks == 0`).
     - `Task %` = weighted average of active `Subtask`s with `totalChecks > 0`.
   - **`Phase %`:** weighted average of `Task`s (that have progressable checks or subtasks with checks).
   - **`Level %`:** weighted average of `Phase`s.
   - **`Roadmap %`:** weighted average of `Level`s.
   - **Sequential `Phase` Locking (`AccessMode.PROGRESSIVE`):**
     - Iterate `Level`s ordered by `position ASC`, and within each `Level` iterate `Phase`s ordered by `position ASC`.
     - All `Phase`s up to and including the **first `Phase` with `progressPercentage < 100`** are `isLocked = false`; every subsequent `Phase` is `isLocked = true`.
     - A `Level` is `isLocked = true` if all of its `Phase`s are locked (or it has 0 unlocked phases).

### 3.3 Frontend Impact (`aikichun-progress`)

1. **Routing (`app.routes.ts`):**
   - **Coach (2 Pages):**
     - `/coach/roadmap` → New `RoadmapLevelsComponent` (create/edit/reorder `Roadmap` & `Level`s, click a `Level` to open its builder).
     - `/coach/roadmap/level/:levelId` → Refactored `RoadmapBuilderComponent` (displays all `Phase`s of the selected `Level`, their `Task`s, and `Subtask`s).
   - **Trainee (2 Pages):**
     - `/trainee` → Refactored `TraineeHomeComponent` (displays `Level` cards with expandable `Phase`s; auto-expands **only** the `Level` containing the active `Phase`, collapsing all others).
     - `/trainee/phase/:phaseId` (or `/trainee/level/:levelId/phase/:phaseId`) → Refactored `PhaseDetailComponent` (replaces `LevelDetailComponent`; standalone page for a single `Phase` showing its `Task`s and `Subtask`s).
2. **Models & Services:**
   - `roadmap.models.ts` & `trainee.models.ts`: Update interfaces to `Level`, `Phase`, `Task`, `Subtask`, `PriorityTask`, `EditTarget`, `DialogMode`.
   - `RoadmapService`: Split into level-management + level-scoped builder loading; add `Phase`, `Task`, and `Subtask` CRUD/reorder/move/weight methods.
   - `TraineeRoadmapService`: Update `recalculateHierarchy()`, `applyLocalCheckToggle()`, and `reconcileServerProgress()` to support **both** leaf `Task` check toggles and container `Subtask` check toggles across the 4-layer tree.
3. **Components:**
   - `StepCardComponent` → refactored to `TaskCardComponent`:
     - If `task.subtasks.length === 0` (Leaf Mode): renders check pills directly on the `Task` card (similar to current `isSimplified` / `TaskRowComponent`).
     - If `task.subtasks.length > 0` (Container Mode): renders expandable accordion of `SubtaskRowComponent`s, each with its own check pills and `isMain` star.
   - `TaskFormDialogComponent`: supports creating/editing a `Task` (with checks if leaf mode, or disabling/hiding task-level checks when subtasks exist) and creating/editing a `Subtask` (with checks; **no** "Add Existing" tab since subtasks are not reusable).

---

## 4. Affected Files, Classes, Components, and Database Objects

### 4.1 Database (`Aikichun/src/main/resources/db/migration/`)
- Baseline reference: `V5__domain_and_subscription_schema.sql` (new migrations `V6__...` and `V7__...` to be added; `V5` untouched).
- Affected tables: `roadmaps`, `levels`, `priority_stages` → `priority_tasks`, `roadmap_stages` → `tasks`, `roadmap_stage_tasks` (dropped), `tasks` → `subtasks`, `task_check_assignments` → `check_assignments`, `trainee_task_check_progress` → `trainee_check_progress`, `trainee_task_progress`.

### 4.2 Backend (`Aikichun/src/main/java/com/aikichun/`)
- **Entities:** `Roadmap`, `Level`, `Phase` (from `Level`), `Task` (from `RoadmapStage`), `Subtask` (from `Task`), `PriorityTask` (from `PriorityStage`), `CheckAssignment`, `TraineeCheckProgress`, `TraineeTaskProgress` (remove `RoadmapStageTask`).
- **Repositories:** `RoadmapRepository`, `LevelRepository`, `PhaseRepository`, `TaskRepository`, `SubtaskRepository`, `PriorityTaskRepository`, `CheckAssignmentRepository`, `TraineeCheckProgressRepository`.
- **Services:** `RoadmapService`, `LevelService`, `PhaseService`, `TaskService`, `SubtaskService`, `PriorityTaskService`, `TraineeProgressService`, `DynamicProgressEngine`.
- **Controllers:** `CoachRoadmapController`, `CoachTaskController`, `CoachCheckDefinitionController`, `TraineeRoadmapController`, `TraineeProgressController`.
- **Config & Tests:** `DataInitializer.seedDefaultRoadmap()`, `DynamicProgressEngineTest`, `ProgressAndRoadmapBusinessRulesTest`, `TraineeRoadmapHierarchyServiceTest`, `TaskServiceTest`, `SecurityAuthorizationIntegrationTest`.
- **Untouched:** `aiki-backend/` (explicitly excluded).

### 4.3 Frontend (`aikichun-progress/src/app/`)
- **Routing:** `app.routes.ts`
- **Models:** `features/roadmap/models/roadmap.models.ts`, `features/roadmap/models/trainee.models.ts`
- **Services:** `roadmap.service.ts`, `trainee-roadmap.service.ts`, `task.service.ts`, `check-definition.service.ts`
- **Coach:** `RoadmapLevelsComponent` (new), `RoadmapBuilderComponent` (`.ts/.html/.css`), `TaskFormDialogComponent` (`.ts/.html/.css`)
- **Trainee:** `TraineeHomeComponent` (`.ts/.html/.css`), `PhaseDetailComponent` (replaces `LevelDetailComponent`), `TaskCardComponent` (replaces `StepCardComponent`), `SubtaskRowComponent` (replaces `TaskRowComponent`), `TaskDetailSheetComponent`, `PriorityChipComponent`, `ProgressRingComponent`
- **Shared:** `features/home/home.component.ts/.html`

---

## 5. Business Logic and Validation Changes

1. **Container vs. Leaf `Task` Mutual Exclusivity:**
   - **Adding a `Subtask` to a `Task` that has direct `CheckAssignment`s / `TraineeCheckProgress`:** Must be guarded—either reject with `409 Conflict` / `BusinessRuleException` instructing the coach to remove task-level checks first, or require explicit confirmation to clear/migrate task-level checks.
   - **Assigning `CheckDefinition`s to a `Task` that has ≥ 1 `Subtask`s:** Must be rejected (`BusinessRuleException`: *"Checks cannot be assigned to a container Task that has subtasks; assign checks to its subtasks instead."*).
2. **4-Level Weighted Progress & Zero-Check Exclusion:**
   - All layers (`Level`, `Phase`, `Task`, `Subtask`) enforce `weight > 0`.
   - Zero-check leaf `Task`s and zero-check `Subtask`s are excluded from their parent's denominator.
   - A container `Task` whose `Subtask`s all have 0 checks yields `0%` and is excluded from the `Phase` denominator.
3. **`isMain` Flag:**
   - Enforced unique per `Task` (at most one `Subtask` with `isMain = true` per `Task`), reset when a `Subtask` is moved to another `Task`.
4. **Sequential `Phase` Locking (`AccessMode.PROGRESSIVE`):**
   - `Phase`s unlock strictly in `(level.position ASC, phase.position ASC)` order. A trainee cannot open `/trainee/phase/:phaseId` for a locked `Phase` (backend should also guard or flag `isLocked = true` on `GET /phases/{phaseId}`).
5. **Deletion Guards:**
   - Deleting a `Subtask` or leaf `Task` with existing `trainee_check_progress` must return `409 Conflict` (prompting deactivation instead).

---

## 6. Data Migration Strategy

Execute via Flyway (`V6` and `V7`) with zero progress loss:

1. **Handle Non-Reusable `Subtask`s Pre-Check:**
   - Query `roadmap_stage_tasks` for any `task_id` appearing in more than 1 `stage_id`. If duplicates exist, clone the `tasks` row (and its `task_check_assignments` + `trainee_task_check_progress`) so every placement has a unique 1:1 `Subtask` row.
2. **Shift & Rename Tables (Step 1):**
   - `tasks` → `subtasks` (add `task_id`, `position`, `is_main`; populate from `roadmap_stage_tasks`; drop `roadmap_stage_tasks`).
   - `priority_stages` → `priority_tasks`.
   - `roadmap_stages` → `tasks` (rename `priority_stage_id` → `priority_id`, `level_id` → `phase_id`).
   - `levels` → `phases`.
   - Migrate `task_check_assignments` → `check_assignments` (`subtask_id = old task_id`) and `trainee_task_check_progress` → `trainee_check_progress` (`subtask_id = old task_id`).
3. **Introduce New `levels` Layer (Step 2):**
   - Create new `levels` table (`roadmap_id`, `name`, `description`, `position`, `link`, `weight`).
   - Insert one default `Level` per existing `Roadmap` (e.g., `"Level 1 — Core Curriculum"`, `position = 1`, `weight = 10.00`).
   - Add `level_id` to `phases`, backfill with the roadmap's default `Level.id`, and set `NOT NULL` + FK `ON DELETE CASCADE`.
4. **Post-Migration Verification:**
   - Assert `COUNT(subtasks) >= old COUNT(tasks)`, `COUNT(trainee_check_progress) >= old COUNT(trainee_task_check_progress)`, `0` orphaned `phases` (`level_id IS NULL`), and before/after `overallProgressPercentage` parity for existing trainees.

---

## 7. Risks and Regression Considerations

- **M:N to 1:N Subtask Migration Risk:** If any existing `Task` in production is shared across two `RoadmapStage`s, failing to clone it before dropping `roadmap_stage_tasks` will cause data loss or constraint violations.
- **Leaf ↔ Container Transition Risk:** Coaches adding a first `Subtask` to an existing leaf `Task` that already has trainee check progress could orphan or invalidate progress if not guarded by explicit validation.
- **Progress Calculation Parity:** `TraineeRoadmapService.recalculateHierarchy()` (frontend) and `TraineeProgressService.calculateRoadmapProgress()` (backend) must both implement the exact same leaf-vs-container `Task` branching and 4-level rounding.
- **CDK Drag & Drop Scoping:** In the Coach Level Builder, `cdkDropListConnectedTo` must isolate `phase-tasks-*` lists from `task-subtasks-*` lists so `Task`s cannot be dropped into `Subtask` containers or vice versa.
- **Phase-Level Locking Edge Case:** If a coach inserts a new `Phase` at `position = 1` before an already-completed `Phase`, sequential locking will re-lock the previously completed `Phase` until the new `Phase` is completed—this should be documented as expected `PROGRESSIVE` behavior.

---

## 8. Proposed Two-Step Implementation Strategy

### Step 1: Rename & Restructure Existing 3 Layers (`Phase → Task → Subtask`) + Hybrid Check Ownership
**Goal:** Align the existing 3-layer schema, backend, and UI to `Phase → Task → Subtask`, eliminate `Subtask` reusability, implement hybrid `Task`/`Subtask` check ownership, and split the Trainee/Coach UX patterns.
- **Database (Flyway `V6`):** Rename `levels → phases`, `roadmap_stages → tasks`, `priority_stages → priority_tasks`, old `tasks → subtasks` (with `1:N` `task_id`, `position`, `is_main`), drop `roadmap_stage_tasks`, and create `check_assignments` + `trainee_check_progress` supporting `task_id XOR subtask_id`.
- **Backend (`Aikichun`):** Refactor entities, repositories, services, DTOs, and controllers to `Phase → Task → Subtask`; implement leaf vs. container `Task` check validation and progress calculation; update `DataInitializer` and all unit/integration tests.
- **Frontend (`aikichun-progress`):** Update models, services, `RoadmapBuilderComponent` (`Phase → Task → Subtask`), `TaskFormDialogComponent` (leaf vs. container check handling, no "Add Existing"), `PhaseDetailComponent`, `TaskCardComponent`, and `SubtaskRowComponent`.
- **Verification:** Full Maven test suite + Angular typecheck/build + E2E check of leaf `Task` checks, container `Subtask` checks, and progress rollup.

### Step 2: Introduce the New `Level` Parent Layer (`Level → Phase → Task → Subtask`) & Two-Page Navigation
**Goal:** Add the top-level `Level` layer above `Phase`, migrate existing `Phase`s under a default `Level`, implement sequential `Phase`-level locking, and deliver the 2-page Coach and Trainee flows.
- **Database (Flyway `V7`):** Create new `levels` table, seed default `Level` per `Roadmap`, add `phases.level_id` FK, backfill, and set `NOT NULL`.
- **Backend (`Aikichun`):** Add `Level` entity/repository/service/endpoints; update `RoadmapService` and `TraineeProgressService` for 4-level weighted rollup and sequential `Phase` locking (`isLocked` per `Phase` + active `Level`/`Phase` indicators).
- **Frontend (`aikichun-progress`):**
  - **Coach:** Add `RoadmapLevelsComponent` at `/coach/roadmap` and scope `RoadmapBuilderComponent` to `/coach/roadmap/level/:levelId`.
  - **Trainee:** Update `TraineeHomeComponent` (`/trainee`) to show `Level`s with expandable `Phase`s (auto-expanding only the active `Level`, collapsing others) and route to standalone `PhaseDetailComponent` (`/trainee/phase/:phaseId`).
- **Verification:** Flyway migration test on seeded data, 4-level progress parity check, `PROGRESSIVE` phase locking verification, and full Coach + Trainee E2E walkthrough.

---

## 9. Testing and Verification Recommendations

- **Backend (`Aikichun/src/test/java/com/aikichun/`):**
  - Update `DynamicProgressEngineTest`, `ProgressAndRoadmapBusinessRulesTest`, `TraineeRoadmapHierarchyServiceTest`, and `TaskServiceTest` to test:
    - Leaf `Task` check progress vs. container `Task` subtask progress.
    - Validation blocking check assignment on container `Task`s and subtask creation on leaf `Task`s with active progress.
    - 4-level weighted rollup (`Level → Phase → Task → Subtask`) with 0-check exclusion.
    - Sequential `Phase` locking in `PROGRESSIVE` mode (including cross-`Level` boundaries).
  - Run `SecurityAuthorizationIntegrationTest` for all new/renamed endpoints.
- **Database Migration:** Run Flyway `V6` and `V7` on a copy of existing data; verify row counts, XOR constraints on `check_assignments`/`trainee_check_progress`, and pre/post-migration progress parity.
- **Frontend (`aikichun-progress`):**
  - Run `npx tsc -p tsconfig.app.json --noEmit` and `npm run build` after each step.
  - Verify Coach 2-page flow (`/coach/roadmap` → `/coach/roadmap/level/:levelId`), Trainee auto-expand behavior (active `Level` expanded, others collapsed), standalone `Phase` detail page, and `INACTIVE` subscription read-only state.

---

## 10. Remaining Implementation Assumptions

1. **Leaf-to-Container Transition Behavior:** Assumed that adding a `Subtask` to a leaf `Task` that already has `CheckAssignment`s or `TraineeCheckProgress` will be blocked with a `409 Conflict` / `BusinessRuleException` (requiring the coach to remove task-level checks first) rather than silently deleting trainee progress.
2. **Existing Data Migration for Single-Task Stages:** Existing `RoadmapStage`s with `1` `RoadmapStageTask` will be migrated as container `Task`s with `1` `Subtask` (preserving 100% of existing `trainee_task_check_progress` links uniformly), while newly created `Task`s start in leaf mode until subtasks are added.
3. **Active `Level` Determination for Auto-Expand:** Assumed the "active `Phase`" is the first unlocked `Phase` with `progressPercentage < 100` (or the last `Phase` if all are 100% completed).
