# Roadmap Refactoring — Step 2 Implementation Plan (`Level → Phase → Task → Subtask`)

**Target File:** `aikichun-progress/document/ROADMAP_STEP_2_IMPLEMENTATION_PLAN.md`  
**Related Documents:** `ROADMAP_REFACTORING_ANALYSIS.md`, `ROADMAP_STEP_1_IMPLEMENTATION_PLAN.md`, `ROADMAP_HIERARCHY_CLASSIFICATION_FIX_PLAN.md`  
**Scope:** Step 2 Only — Introduce the top-level `Level` layer above `Phase` (`Roadmap → Level → Phase → Task → Subtask`), 2-page Coach navigation, and Level-accordion Trainee navigation.  
**Status:** Analysis & Planning Blueprint — No source code, migrations, configuration, or existing documentation have been modified.

---

## 1. Current Architecture & Post-Step-1 Implementation Findings

Step 2 builds directly on the **actual post-Step-1 codebase and live `aikichun_db` schema**, which evolved past the original `ROADMAP_REFACTORING_ANALYSIS.md` in several important ways that Step 2 must account for and preserve:

### 1.1 Current Database State (`aikichun_db`, Flyway `V1`–`V7`)
- **Flyway version is `V7`** (not `V6` as assumed in the original analysis):
  - `V6__restructure_phase_task_subtask.sql`: Restructured `levels → phases`, `roadmap_stages → tasks`, `priority_stages → priority_tasks`, old `tasks → subtasks` (1:N), dropped `roadmap_stage_tasks`, and introduced hybrid `check_assignments` / `trainee_check_progress` (`task_id XOR subtask_id`).
  - `V7__normalize_legacy_task_hierarchy.sql`: Widened `tasks.name` to `VARCHAR(255)`, extended `trainee_task_progress` to `task_id XOR subtask_id`, collapsed 80 legacy unnamed single-subtask wrappers into direct `tasks`, backfilled remaining blank `tasks.name`, and enforced `tasks.name NOT NULL` + `chk_tasks_name_not_blank`.
  - Therefore, **Step 2's migration MUST be `V8__introduce_level_layer.sql`**.
- **Live data snapshot (`aikichun_db`):**
  - `roadmaps`: `1` active row (`id = 1`, `name = 'قسم الاسترايكر'`, `access_mode = 'OPEN'`).
  - `phases`: `4` rows directly under `roadmap_id = 1` (`id = 1..4`, weights `23.00`, `34.00`, `17.00`, `26.00`, sum = `100.00`).
  - `tasks`: `88` active rows (`19`, `30`, `13`, `26` per phase; `80` with `0` subtasks + `8` with `≥ 1` subtasks; `0` blank names).
  - `subtasks`: `20` rows; `check_assignments`: `376` (`296` on `task_id` + `80` on `subtask_id`); `trainee_check_progress`: `19` (`15` completed).
- **Critical PostgreSQL 18 schema finding on `phases` (discovered via `\d+ phases` and `pg_class`):**
  - Because `V6` executed `ALTER TABLE levels RENAME TO phases;`, PostgreSQL retained legacy `levels_*` object names on `phases`:
    - Primary key constraint & index: **`levels_pkey`** on `phases(id)`
    - Identity sequence: **`levels_id_seq`** attached to `phases.id`
    - Foreign key constraint: **`levels_roadmap_id_fkey`** on `phases(roadmap_id)`
    - Index: `idx_phases_roadmap_id` on `phases(roadmap_id)`
  - **Impact:** A naive `CREATE TABLE levels (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, ...)` in `V8` **will crash PostgreSQL** with `relation "levels_pkey" already exists` and `relation "levels_id_seq" already exists`. `V8` MUST rename `levels_pkey → phases_pkey`, rename `levels_id_seq → phases_id_seq`, and drop `levels_roadmap_id_fkey` **before** creating the new `levels` table.

### 1.2 Current Backend State (`Aikichun`)
- **Hierarchy entities (`com.aikichun.domain.roadmap.entity`):** `Roadmap` → `Phase` → `Task` → `Subtask` (+ `PriorityTask`, `AccessMode`).
- **Two-query `JOIN FETCH` pattern:** `PhaseRepository.findAllPhasesWithTasksInRoadmap` + `TaskRepository.findAllTasksWithSubtasksInRoadmap` avoid `MultipleBagFetchException` and N+1 queries.
- **Hierarchy classification & automatic Task→Container conversion (post-Step-1 additions to preserve):**
  - Every direct child of a `Phase` is always a named `Task` (`hasSubtasks` boolean; no `isContainer` or `isSimplified` shortcuts).
  - `SubtaskService.createSubtask` and `SubtaskService.moveSubtask` automatically convert a 0-subtask `Task` into a container by preserving the original `Task` (metadata + checks + trainee progress) as **Main Subtask #1** (`isMain = true`, `position = 1`) and creating/moving the new Subtask at `position = 2`.
  - `CoachRoadmapController` exposes `GET /api/v1/coach/tasks/{id}` (`TaskService.getTask`) for hydrating converted Tasks.
- **Single-source-of-truth progress calculation:** `RoadmapProgressCalculator.computeHierarchy()` computes scale-6 intermediate fractions and scale-2 display values, enforces `PROGRESSIVE` locking, and counts `totalTasksCount` / `completedTasksCount` / `inProgressTasksCount` strictly at the `Task` layer (`1` per active `Task`).
- **All direct `Phase → Roadmap` couplings in backend (exact audit):**
  - `Roadmap.java` (`@OneToMany List<Phase> phases`)
  - `Phase.java` (`@ManyToOne Roadmap roadmap`, `idx_phases_roadmap_id`)
  - `PhaseRepository.java` (`findByRoadmapIdOrderByPositionAsc`, `findByIdAndRoadmapId`, `findMaxPositionByRoadmapId`, `findAllPhasesWithTasksInRoadmap`)
  - `TaskRepository.java` (`existsByRoadmapIdAndCodeIgnoreCase` via `t.phase.roadmap.id`, `findAllTasksWithSubtasksInRoadmap` via `p.roadmap`)
  - `PhaseService.java` (`createPhase`, `reorderPhases`, `getActiveRoadmap`)
  - `PhaseResponse.java` & `TraineePhaseResponse.java` (`roadmapId`)
  - `TaskService.java` (`L54`, `L113`: `phase.getRoadmap()`)
  - `SubtaskService.java` (`L209-212`: `sourceTask.getPhase().getRoadmap()`, `targetTask.getPhase().getRoadmap()`)
  - `TraineeProgressService.java` (`L249`: `phases.get(0).getRoadmap()`, `L339-352`: `assertPhaseUnlockedIfProgressive`)
  - `RoadmapService.java` (`getCoachRoadmapHierarchy`, `updateRoadmap`)
  - `DataInitializer.java` (`L161`: `.roadmap(roadmap)`)

### 1.3 Current Frontend State (`aikichun-progress`)
- **Coach Portal:** Single page at `/coach/roadmap` (`RoadmapBuilderComponent`) managing `Phase → Task → Subtask` + `TaskFormDialogComponent` + Checks/Priorities drawers.
- **Trainee Portal:**
  - `/trainee` (`TraineeHomeComponent`) displays a flat grid of `Phase` cards (`phase.tasksCount`).
  - `/trainee/phase/:phaseId` (`PhaseDetailComponent`) displays one `Phase`'s `Task`s (`TaskCardComponent`) and nested `Subtask`s (`SubtaskRowComponent`, `TaskDetailSheetComponent`, `PriorityChipComponent`).
  - `/trainee/level/:levelId` currently redirects to `/trainee/phase/:levelId` (legacy Step 1 redirect).
- **Navigation & Shared:** `NavHeaderComponent` and `HomeComponent` link to `/coach/roadmap` and `/trainee`; `HomeComponent` reads `progressSummary.overallProgressPercentage`, `totalTasksCount`, `completedTasksCount`, and `roadmap.name`.
- **Untouched Out-of-Scope Module:** `aiki-backend/` remains strictly untouched.

---

## 2. Target Architecture & Relationship Changes

### 2.1 Target 4-Layer Hierarchy

```
Roadmap (roadmaps)
  └── Level (levels)                          [NEW parent layer: 1:N under Roadmap, ordered by position, weighted]
        └── Phase (phases)                    [Re-parented under Level: 1:N via level_id, Phase-level PROGRESSIVE lock]
              └── Task (tasks)                [UNCHANGED from Step 1: 1:N under Phase, PriorityTask, non-blank name]
                    ├── [0 subtasks]          → check_assignments (task_id) → CheckDefinition
                    └── [≥1 subtasks]         → Subtask (subtasks) [1:N under Task, is_main, active]
                                                → check_assignments (subtask_id) → CheckDefinition
```

### 2.2 New `Level` Entity Specification & Relationship Boundaries
- **`Roadmap` ↔ `Level` (`1:N`):**
  - `Roadmap` owns `@OneToMany(mappedBy = "roadmap", cascade = CascadeType.ALL, orphanRemoval = true) @OrderBy("position ASC") List<Level> levels`.
  - `Level` owns `@ManyToOne(fetch = FetchType.LAZY, optional = false) @JoinColumn(name = "roadmap_id", nullable = false) Roadmap roadmap`.
- **`Level` ↔ `Phase` (`1:N`):**
  - `Level` owns `@OneToMany(mappedBy = "level", cascade = CascadeType.ALL, orphanRemoval = true) @OrderBy("position ASC") List<Phase> phases`.
  - `Phase` replaces `Roadmap roadmap` (`roadmap_id`) with `@ManyToOne(fetch = FetchType.LAZY, optional = false) @JoinColumn(name = "level_id", nullable = false) Level level`.
- **`Level` columns (consistent with `Phase` & `ROADMAP_REFACTORING_ANALYSIS.md`):**
  - `id` (`BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY`)
  - `roadmap_id` (`BIGINT NOT NULL REFERENCES roadmaps(id) ON DELETE CASCADE`)
  - `name` (`VARCHAR(150) NOT NULL`, `CHECK (length(trim(name)) > 0)`)
  - `description` (`TEXT`, nullable)
  - `position` (`INTEGER NOT NULL`)
  - `link` (`VARCHAR(500)`, nullable)
  - `weight` (`NUMERIC(8,2) NOT NULL DEFAULT 10.00`, `CHECK (weight > 0)`)
  - `created_at`, `updated_at` (inherited from `BaseEntity`)
- **Unchanged layers (strictly preserved):**
  - `Phase → Task → Subtask` relationships, `PriorityTask`, `CheckDefinition`, `CheckAssignment`, `TraineeCheckProgress`, `TraineeTaskProgress`, automatic 0-subtask `Task` → Main Subtask conversion, and all `TaskCardComponent` / `SubtaskRowComponent` / `TaskDetailSheetComponent` / `TaskFormDialogComponent` mechanics remain intact without reimplementation.

---

## 3. Database Migration Strategy (`V8__introduce_level_layer.sql`)

**File to create:** `Aikichun/src/main/resources/db/migration/V8__introduce_level_layer.sql`  
*(Do NOT modify already-applied `V1`–`V7`.)*

### 3.1 Exact Ordered Steps in `V8` (Single PostgreSQL Transaction)

1. **Pre-rename legacy `levels_*` objects on `phases` (CRITICAL PostgreSQL 18 safety step):**
   ```sql
   ALTER TABLE phases RENAME CONSTRAINT levels_pkey TO phases_pkey;
   ALTER SEQUENCE IF EXISTS levels_id_seq RENAME TO phases_id_seq;
   ALTER TABLE phases DROP CONSTRAINT IF EXISTS levels_roadmap_id_fkey;
   ```
   *(Prevents `relation "levels_pkey" already exists`, `relation "levels_id_seq" already exists`, and FK name collisions when creating the new `levels` table.)*

2. **Create new `levels` table & index:**
   ```sql
   CREATE TABLE levels (
       id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
       roadmap_id BIGINT NOT NULL REFERENCES roadmaps(id) ON DELETE CASCADE,
       name VARCHAR(150) NOT NULL,
       description TEXT,
       position INTEGER NOT NULL,
       link VARCHAR(500),
       weight NUMERIC(8,2) NOT NULL DEFAULT 10.00,
       created_at TIMESTAMP NOT NULL DEFAULT NOW(),
       updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
       CONSTRAINT chk_levels_name_not_blank CHECK (length(trim(name)) > 0),
       CONSTRAINT chk_levels_weight_positive CHECK (weight > 0)
   );
   CREATE INDEX idx_levels_roadmap_id ON levels(roadmap_id);
   ```

3. **Add nullable `phases.level_id` column:**
   ```sql
   ALTER TABLE phases ADD COLUMN level_id BIGINT REFERENCES levels(id) ON DELETE CASCADE;
   ```

4. **Seed one default `Level` per existing `Roadmap` and attach its `Phase`s (`DO $$` block):**
   - For every existing `Roadmap r` that has at least one row in `phases` (or every `Roadmap` in `roadmaps` — see Section 9.3, Q1; recommended: every `Roadmap` that has `phases` so empty roadmaps don't gain phantom weights, OR every active roadmap):
     - Compute `v_level_weight = COALESCE((SELECT SUM(p.weight) FROM phases p WHERE p.roadmap_id = r.id), 10.00)`.
       - *Why:* On `aikichun_db`, the 4 phases sum to `100.00`, so seeding `Level 1` with `weight = 100.00` preserves **not only exact `overallProgressPercentage` (`0.0000%` delta), but also exact `totalCurriculumWeight` (`100.00`) and `earnedWeightedPoints`!**
     - Insert into `levels (roadmap_id, name, description, position, weight, created_at, updated_at)` with `name = 'Level 1'` (see Section 9.3, Q1 for display label confirmation), `position = 1`, `weight = v_level_weight`, `RETURNING id INTO v_level_id`.
     - Backfill `UPDATE phases SET level_id = v_level_id WHERE roadmap_id = r.id;`.
   - Assert `0` rows in `phases` have `level_id IS NULL` (`RAISE EXCEPTION` otherwise, aborting the transaction cleanly).

5. **Enforce `phases.level_id NOT NULL`, index, and remove obsolete `phases.roadmap_id`:**
   ```sql
   ALTER TABLE phases ALTER COLUMN level_id SET NOT NULL;
   CREATE INDEX idx_phases_level_id ON phases(level_id);
   DROP INDEX IF EXISTS idx_phases_roadmap_id;
   ALTER TABLE phases DROP COLUMN roadmap_id;
   ```

### 3.2 Expected `aikichun_db` Before vs. After `V8`

| Metric | After `V7` (Current) | After `V8` (Target) | Preservation Rule |
| :--- | ---: | ---: | :--- |
| `roadmaps` | `1` | `1` | Unchanged (`id = 1`) |
| `levels` | *(table does not exist)* | **`1`** | Default Level (`id = 1`, `roadmap_id = 1`, `position = 1`, `weight = 100.00`) |
| `phases` | `4` (`roadmap_id = 1`) | **`4`** (`level_id = 1`) | All 4 Phase IDs (`1..4`), names, positions, weights preserved |
| `tasks` | `88` | **`88`** | Completely untouched |
| `subtasks` | `20` | **`20`** | Completely untouched |
| `check_assignments` | `376` | **`376`** | Completely untouched |
| `trainee_check_progress` | `19` (`15` completed) | **`19` (`15` completed)** | Zero progress lost |
| Trainee `overallProgressPercentage` & all 4 `Phase %` | `4.70%` / `20.45%`, `0%`, `0%`, `0%` | **Exact match (`0.0000%` delta)** | Verified on cloned `aikichun_db` before & after `V8` |

> **Data assignment note:** `V8` assigns all existing Phases of a Roadmap to a single default `Level 1` safely without guessing custom level splits. Once Step 2 is live, coaches can create additional Levels in `/coach/roadmap` and reassign existing Phases across Levels via the Phase move/edit capability.

---

## 4. Backend Implementation Stages (`Aikichun`)

### Stage B1 — Entities & Repositories (`com.aikichun.domain.roadmap`)
1. **New Entity — `entity/Level.java`:**
   - `@Entity @Table(name = "levels", indexes = {@Index(name = "idx_levels_roadmap_id", columnList = "roadmap_id")}) extends BaseEntity`
   - Fields: `@ManyToOne(LAZY, optional=false) Roadmap roadmap`, `name` (`nullable=false, length=150`), `description` (`TEXT`), `position` (`nullable=false`), `link` (`length=500`), `weight` (`nullable=false, precision=8, scale=2`, default `10.00`), `@OneToMany(mappedBy="level", cascade=ALL, orphanRemoval=true) @OrderBy("position ASC") List<Phase> phases`.
2. **Update `entity/Roadmap.java`:**
   - Replace `@OneToMany(mappedBy = "roadmap") List<Phase> phases` with `@OneToMany(mappedBy = "roadmap", cascade = CascadeType.ALL, orphanRemoval = true) @OrderBy("position ASC") List<Level> levels`.
3. **Update `entity/Phase.java`:**
   - Replace `@Index(name = "idx_phases_roadmap_id", columnList = "roadmap_id")` with `@Index(name = "idx_phases_level_id", columnList = "level_id")`.
   - Replace `@ManyToOne Roadmap roadmap` (`roadmap_id`) with `@ManyToOne(fetch = FetchType.LAZY, optional = false) @JoinColumn(name = "level_id", nullable = false) Level level`.
4. **New Repository — `repository/LevelRepository.java`:**
   - `List<Level> findByRoadmapIdOrderByPositionAsc(Long roadmapId)`
   - `Optional<Level> findByIdAndRoadmapId(Long id, Long roadmapId)`
   - `@Query("SELECT COALESCE(MAX(l.position), 0) FROM Level l WHERE l.roadmap.id = :roadmapId") int findMaxPositionByRoadmapId(@Param("roadmapId") Long roadmapId)`
   - `@Query("SELECT DISTINCT l FROM Level l JOIN FETCH l.roadmap r LEFT JOIN FETCH l.phases p WHERE r.id = :roadmapId ORDER BY l.position ASC") List<Level> findAllLevelsWithPhasesInRoadmap(@Param("roadmapId") Long roadmapId)` *(Query 1 of 3-query fetch)*
   - `@Query("SELECT DISTINCT l FROM Level l JOIN FETCH l.roadmap r LEFT JOIN FETCH l.phases p WHERE l.id = :levelId") Optional<Level> findByIdWithPhases(@Param("levelId") Long levelId)` *(for Coach Level Builder)*
5. **Update `repository/PhaseRepository.java`:**
   - Replace `roadmapId` methods with `levelId` methods:
     - `List<Phase> findByLevelIdOrderByPositionAsc(Long levelId)`
     - `Optional<Phase> findByIdAndLevelId(Long id, Long levelId)`
     - `int findMaxPositionByLevelId(@Param("levelId") Long levelId)`
     - `@Query("SELECT p.id FROM Phase p WHERE p.level.id = :levelId") List<Long> findAllIdsByLevelId(@Param("levelId") Long levelId)`
   - Update `findAllPhasesWithTasksInRoadmap(Long roadmapId)`:
     `SELECT DISTINCT p FROM Phase p JOIN FETCH p.level l LEFT JOIN FETCH p.tasks t LEFT JOIN FETCH t.priority WHERE l.roadmap.id = :roadmapId ORDER BY p.position ASC` *(Query 2 of 3-query fetch)*
   - Add `findAllPhasesWithTasksInLevel(Long levelId)`:
     `SELECT DISTINCT p FROM Phase p LEFT JOIN FETCH p.tasks t LEFT JOIN FETCH t.priority WHERE p.level.id = :levelId ORDER BY p.position ASC` *(for Coach Level Builder)*
6. **Update `repository/TaskRepository.java` & `repository/SubtaskRepository.java`:**
   - `TaskRepository.existsByRoadmapIdAndCodeIgnoreCase`: change `t.phase.roadmap.id` → `t.phase.level.roadmap.id`.
   - `TaskRepository.findAllTasksWithSubtasksInRoadmap`: `JOIN FETCH t.phase p JOIN FETCH p.level l LEFT JOIN FETCH t.subtasks s WHERE l.roadmap.id = :roadmapId` *(Query 3 of 3-query fetch; still never filtering `s.active` in `WHERE`!)*.
   - Add `TaskRepository.findAllTasksWithSubtasksInLevel(Long levelId)` and `TaskRepository.findAllIdsByLevelId(Long levelId)`.
   - Add `SubtaskRepository.findAllIdsByLevelId(Long levelId)` (`SELECT s.id FROM Subtask s WHERE s.task.phase.level.id = :levelId`).

### Stage B2 — Services & Validation (`com.aikichun.domain.roadmap.service` & `progress`)
1. **New Service — `service/LevelService.java`:**
   - `createLevel(LevelRequest)`: validates non-blank `name` and `weight > 0`; resolves active `Roadmap`; assigns `position = max + 1` if omitted; returns `LevelResponse`.
   - `updateLevel(Long id, LevelRequest)`: updates `name`, `description`, `link`, `weight` (`> 0`), `position`.
   - `updateLevelWeight(Long id, BigDecimal weight)`: validates `weight > 0`, saves, returns `LevelResponse`.
   - `reorderLevels(List<LevelReorderRequest>)`: validates every ID belongs to active `Roadmap`, updates `position`, returns ordered `List<LevelResponse>`.
   - `deleteLevel(Long id)`: **Cascading Progress Guard** — checks `taskIds = taskRepository.findAllIdsByLevelId(id)` and `subtaskIds = subtaskRepository.findAllIdsByLevelId(id)`; if ANY row exists in `trainee_check_progress` or `trainee_task_progress` for those `taskIds` or `subtaskIds`, throws `409 ConflictException("Cannot delete level because its phases/tasks/subtasks have existing trainee progress.")`! Otherwise deletes `Level` (cascading Phases/Tasks/Subtasks).
   - `findLevelEntity(Long id)` helper.
2. **Update `service/PhaseService.java`:**
   - `createPhase(PhaseRequest)`: requires `request.getLevelId()` (`@NotNull`), looks up `Level` via `levelService.findLevelEntity(request.getLevelId())`, assigns `position = phaseRepository.findMaxPositionByLevelId(level.getId()) + 1` if omitted.
   - `updatePhase(Long id, PhaseRequest)`: updates `name`, `description`, `link`, `weight`, `position`; if `request.getLevelId()` is provided and differs from `phase.getLevel().getId()`, verifies target `Level` belongs to the **same `Roadmap`** (else `422 BusinessRuleException`), moves `phase.setLevel(targetLevel)`, and sets `position` cleanly (appending at end of target Level if no explicit position provided).
   - `reorderPhases(Long levelId, List<PhaseReorderRequest>)`: validates every Phase belongs to `levelId` (`findByIdAndLevelId`), updates positions, returns ordered `List<PhaseResponse>` for that `Level`.
   - `deletePhase(Long id)`: keep existing progress guard and add `traineeTaskProgressRepository.existsByTaskIdIn(taskIds)` (for full `V7` parity).
3. **Update `service/TaskService.java` & `service/SubtaskService.java` (minimal traversal updates):**
   - `TaskService` (`L54`, `L113`): `phase.getLevel().getRoadmap()` for roadmap-scoped `code` uniqueness check. Also verify `updateTask` cross-phase move validates `targetPhase.getLevel().getRoadmap().getId()` equals current roadmap!
   - `SubtaskService` (`L209-212`): `sourceTask.getPhase().getLevel().getRoadmap()` and `targetTask.getPhase().getLevel().getRoadmap()`.
4. **Update `service/RoadmapService.java`:**
   - `getCoachRoadmapHierarchy(boolean includeInactive)`: uses the 3-query fetch (`LevelRepository` → `PhaseRepository` → `TaskRepository`) + batch check queries; returns `RoadmapHierarchyResponse` with `List<LevelResponse> levels` (each containing `phasesCount`, `tasksCount`, and its ordered `phases`).
   - **New method `getCoachLevelHierarchy(Long levelId, boolean includeInactive)`:** scoped to a single `Level` using `LevelRepository.findByIdWithPhases` + `PhaseRepository.findAllPhasesWithTasksInLevel` + `TaskRepository.findAllTasksWithSubtasksInLevel` + batch check queries for that Level only; returns `LevelResponse` (with parent `roadmapId` / `roadmapName` context or full `LevelResponse`) for Coach Page 2!
   - `updateRoadmap(Long id, RoadmapRequest)`: unchanged business logic, returns updated `RoadmapHierarchyResponse`.
5. **Update `engine/RoadmapProgressCalculator.java` & `service/TraineeProgressService.java`:**
   - Refactor `RoadmapProgressCalculator.computeHierarchy(...)` to accept `List<Level> levels` (instead of `List<Phase>`), computing `Subtask → Task → Phase → Level → Roadmap` rollups, sequential cross-Level `Phase` locking, `Level.isLocked`, `activeLevelId`, and `activePhaseId` (exact rules in Section 7).
   - Update `TraineeProgressService.calculateRoadmapProgress` & `buildTraineeHierarchy` to use the 3-query fetch (`LevelRepository.findAllLevelsWithPhasesInRoadmap` → `PhaseRepository.findAllPhasesWithTasksInRoadmap` → `TaskRepository.findAllTasksWithSubtasksInRoadmap`).
   - Update `TraineeProgressService.assertPhaseUnlockedIfProgressive`: resolve `Roadmap` via `phase.getLevel().getRoadmap()` and locate the target `Phase` across `hierarchy.getLevels().stream().flatMap(l -> l.getPhases().stream())`.
   - **Optional single-phase read helper:** `getTraineePhaseDetail(UUID traineeId, Long phaseId)` (if dedicated `GET /trainee/{id}/phases/{phaseId}` endpoint is added — see Section 6.2).
6. **Update `config/DataInitializer.java`:**
   - Seed `Level 1` under `Roadmap`, attach `Phase 1` to `level1` instead of `roadmap`.

---

## 5. Frontend Implementation Stages (`aikichun-progress`)

### Stage F1 — Models & Services
1. **`models/roadmap.models.ts`:**
   - Add `Level`, `LevelRequest`, `LevelReorderItem` interfaces:
     - `Level`: `id`, `roadmapId`, `name`, `description?`, `position`, `link?`, `weight`, `phasesCount?`, `tasksCount?`, `phases: Phase[]`, `createdAt?`, `updatedAt?`.
   - Update `Phase`: replace `roadmapId: number` with `levelId: number`.
   - Update `PhaseRequest`: add `levelId: number`.
   - Update `Roadmap`: replace `phases: Phase[]` with `levels: Level[]`.
   - Update `EditTarget`: add `{ kind: 'level'; id: number; initialValue: string; initialDescription?: string | null; initialLink?: string | null; initialWeight?: number }`.
2. **`models/trainee.models.ts`:**
   - Add `TraineeLevel`: `id`, `roadmapId`, `name`, `description?`, `link?`, `weight`, `position`, `progressPercentage`, `percentageOfRoadmap`, `phasesCount`, `tasksCount`, `isLocked`, `phases: TraineePhase[]`.
   - Update `TraineePhase`: replace `roadmapId: number` with `levelId: number`.
   - Update `TraineeRoadmapHierarchy`: replace `phases: TraineePhase[]` with `levels: TraineeLevel[]`; add `activeLevelId?: number | null`, `activePhaseId?: number | null`.
3. **`services/roadmap.service.ts`:**
   - Add reactive signal `activeLevel = signal<Level | null>(null)` (for Coach Page 2 Level Builder) alongside `roadmap = signal<Roadmap | null>(null)` (for Coach Page 1 Levels Overview).
   - Add Level operations: `loadLevel(levelId)`, `createLevel(req)`, `updateLevel(id, req)`, `updateLevelWeight(id, weight)`, `deleteLevel(id)`, `reorderLevels(items)`.
   - Update Phase/Task/Subtask state updaters so mutations inside Coach Page 2 update `activeLevel` cleanly (and keep `roadmap` synced if loaded).
   - Update `reorderPhases(levelId, items)` to call `PUT /api/v1/coach/levels/${levelId}/phases/reorder`.
   - Preserve `createSubtask` / `moveSubtask` automatic 0-subtask Task hydration (`GET /coach/tasks/{id}`) unchanged!
4. **`services/trainee-roadmap.service.ts`:**
   - Update `applyLocalTaskCheckToggle`, `applyLocalSubtaskCheckToggle`, `reconcileTaskServerProgress`, `reconcileSubtaskServerProgress`, `findTask`, and `findSubtask` to traverse `roadmap.levels → level.phases → phase.tasks → task.subtasks`.
   - Update `recalculateHierarchy(roadmap)` to mirror backend `RoadmapProgressCalculator` identically:
     - Roll up `Subtask → Task → Phase → Level → Roadmap` using unrounded intermediate fractions (`taskFraction`, `phaseFraction`, `levelFraction`).
     - Recompute cross-Level sequential `Phase` locking + derived `Level.isLocked` + `activeLevelId` / `activePhaseId` live.
     - Keep `totalTasksCount`, `completedTasksCount`, `inProgressTasksCount` strictly at the `Task` layer (`1` per active `Task`).

### Stage F2 — Routing & Coach 2-Page Split
1. **`app.routes.ts`:**
   - `/coach/roadmap` → New `RoadmapLevelsComponent` (`roleGuard: ['admin']`).
   - `/coach/roadmap/level/:levelId` → Refactored `RoadmapBuilderComponent` (`roleGuard: ['admin']`).
   - `/trainee` → `TraineeHomeComponent`.
   - `/trainee/phase/:phaseId` → `PhaseDetailComponent`.
   - Remove or clarify `/trainee/level/:levelId` redirect (see Section 9.3, Q4).
2. **New Coach Page 1 — `coach/roadmap-levels/roadmap-levels.component.{ts,html,css}`:**
   - Displays Roadmap header with inline edit for `name`, `description`, and `accessMode` (`OPEN` / `PROGRESSIVE` toggle).
   - Displays ordered `Level` list/cards with:
     - Position badge, Level name, description preview, resource link chip, `phasesCount` & `tasksCount` summary badges.
     - Weight chip with inline quick-edit + `% of roadmap` live percentage (`levelWeightPercent`).
     - Reorder controls (move up/down + optional CDK drag-and-drop), inline edit Level, delete Level (surface backend `409` progress guard message in error banner).
     - Primary action button / click target (`Manage Phases →`) routing to `/coach/roadmap/level/:levelId`.
   - Inline `+ Add Level` creation form (name, description, optional link, weight).
3. **Refactored Coach Page 2 — `coach/roadmap-builder/roadmap-builder.component.{ts,html,css}`:**
   - Reads `:levelId` from `ActivatedRoute.paramMap` and calls `roadmapService.loadLevel(levelId)`.
   - Adds top breadcrumb / back navigation (`← Back to Levels` → `/coach/roadmap`) and displays the active `Level`'s name & description in the header.
   - Binds the workspace to `activeLevel()` instead of `roadmap()`:
     - `phases = activeLevel()?.phases`
     - `confirmAddPhase()` passes `levelId: activeLevel()!.id`
     - `reorderPhases()` passes `activeLevel()!.id`
     - `phaseWeightPercent(phase)` calculates weight % within the active `Level`
     - Optional Phase action: `"Move to Another Level"` (select target Level from `roadmap()?.levels`, calling `PUT /phases/{id}` with `levelId`).
   - Keeps ALL `Task` / `Subtask` / `TaskFormDialogComponent` / `Checks` / `Priorities` / automatic 0-subtask conversion behavior 100% intact!

### Stage F3 — Trainee 2-Page Level Accordion & Standalone Phase Page
1. **Refactored Trainee Page 1 — `trainee/pages/trainee-home/trainee-home.component.{ts,html,css}`:**
   - Keeps Global Header Card (`Overall Curriculum Mastery`, `completed / in progress / total tasks`).
   - Replaces flat `Phase` grid with a **`Level` Accordion list**:
     - State: `expandedLevelIds = signal<Set<number>>(new Set())`, initialized via `effect` / load callback to contain **only `roadmap.activeLevelId`** (collapsing all other `Level`s by default!).
     - Each `Level` header displays: `Level {{ level.position }}`, `level.name`, `ProgressRingComponent` (`level.progressPercentage`), `{{ level.phasesCount }} Phases • {{ level.tasksCount }} Tasks`, lock icon if `level.isLocked`, optional description modal / resource link button, and expand/collapse chevron.
     - Clicking a `Level` header toggles expand/collapse (`toggleLevel(level.id)`).
     - Inside an expanded `Level`: renders its `Phase` cards (reusing existing card styling: `Phase {{ phase.position }}`, `phase.name`, `ProgressRingComponent`, `{{ phase.tasksCount }} Tasks`, lock badge if `phase.isLocked`, clicking an unlocked Phase routes to `/trainee/phase/:phaseId` with `traineeId` query param).
2. **Updated Trainee Page 2 — `trainee/pages/phase-detail/phase-detail.component.{ts,html}`:**
   - Update `currentPhase` computed signal to search across `rm.levels` (`rm.levels.flatMap(l => l.phases).find(p => p.id === id)`), and add `currentLevel` computed signal (`rm.levels.find(l => l.phases.some(p => p.id === id))`).
   - Display `Level {{ level.position }} • {{ level.name }}` context badge in the Phase Hero Header and update back button text to `"Back to Roadmap"` (navigating to `/trainee` preserving `traineeId`).
   - Keep `TaskCardComponent`, `SubtaskRowComponent`, `TaskDetailSheetComponent`, `PriorityChipComponent`, and locked-phase URL guard **completely intact**.
3. **Minor Copy Update — `features/home/home.component.html`:**
   - Update Coach Roadmap Builder card description (`L73`) to mention `"levels, phases, tasks, subtasks, and check definitions"`. `HomeComponent` progress ring & task counters work automatically with zero TypeScript changes.

---

## 6. API & DTO Changes

### 6.1 Coach REST Endpoints (`/api/v1/coach/**` — `ROLE_ADMIN`)

| Action | Endpoint | Status | Request / Response Changes |
| :--- | :--- | :--- | :--- |
| Get roadmap + levels | `GET /api/v1/coach/roadmap?includeInactive=true` | **Updated** | `RoadmapHierarchyResponse` now returns `levels: LevelResponse[]` instead of top-level `phases[]`. |
| Update roadmap | `PUT /api/v1/coach/roadmap/{id}` | **Updated response** | Returns updated `RoadmapHierarchyResponse` (with `levels[]`). |
| **List levels** | `GET /api/v1/coach/levels` | **NEW** *(optional convenience)* | Returns ordered `List<LevelResponse>` (summary with `phasesCount`, `tasksCount`). |
| **Get single level builder tree** | `GET /api/v1/coach/levels/{levelId}?includeInactive=true` | **NEW** | Returns full hydrated `LevelResponse` (`phases → tasks → subtasks → checks`) for Coach Page 2. |
| **Create level** | `POST /api/v1/coach/levels` | **NEW** | Body: `LevelRequest` (`name`, `description`, `link`, `weight`, `position`). Returns `201 LevelResponse`. |
| **Update level** | `PUT /api/v1/coach/levels/{id}` | **NEW** | Body: `LevelRequest`. Returns `200 LevelResponse`. |
| **Update level weight** | `PATCH /api/v1/coach/levels/{id}/weight` | **NEW** | Body: `WeightRequest` (`weight >= 0.01`). Returns `200 LevelResponse`. |
| **Delete level** | `DELETE /api/v1/coach/levels/{id}` | **NEW** | Guarded with `409 Conflict` if any descendant task/subtask has trainee progress. Returns `204`. |
| **Reorder levels** | `PUT /api/v1/coach/levels/reorder` | **NEW** | Body: `List<LevelReorderRequest>` (`id`, `position`). Returns ordered `List<LevelResponse>`. |
| Create phase | `POST /api/v1/coach/phases` | **Updated** | `PhaseRequest` now requires `@NotNull Long levelId`. `PhaseResponse` returns `levelId` (replaces `roadmapId`). |
| Update / move phase | `PUT /api/v1/coach/phases/{id}` | **Updated** | Optional `levelId` in `PhaseRequest` allows moving a Phase to another Level in the same Roadmap. |
| Reorder phases in level | `PUT /api/v1/coach/levels/{levelId}/phases/reorder` | **Updated** | Replaces roadmap-global `PUT /phases/reorder` so ordering is explicitly scoped to a `Level`. |
| Phase weight & delete | `PATCH /phases/{id}/weight`, `DELETE /phases/{id}` | **Unchanged URL** | `PhaseResponse` returns `levelId`. |
| Tasks, Subtasks, Priorities, Checks | `/tasks/**`, `/subtasks/**`, `/priority-tasks/**`, `/check-definitions/**` | **Unchanged** | Zero breaking changes (`GET /tasks/{id}` and auto-conversion preserved). |

### 6.2 Trainee REST Endpoints (`/api/v1/trainee/{traineeId}/**`)

| Action | Endpoint | Status | Request / Response Changes |
| :--- | :--- | :--- | :--- |
| Get trainee hierarchy | `GET /api/v1/trainee/{traineeId}/roadmap` | **Updated** | `TraineeRoadmapHierarchyResponse` returns `levels: TraineeLevelResponse[]` (each containing `phases: TraineePhaseResponse[]`), plus `activeLevelId` and `activePhaseId` for auto-expanding the active Level. |
| Get progress summary | `GET /api/v1/trainee/{traineeId}/roadmap/progress` | **Unchanged shape** | `TraineeRoadmapProgressResponse` fields remain identical (`overallProgressPercentage`, `totalCurriculumWeight`, `earnedWeightedPoints`, `totalTasksCount`, `completedTasksCount`, `inProgressTasksCount`). |
| Toggle / read check progress | `PUT/GET /tasks/{taskId}/...`, `PUT/GET /subtasks/{subtaskId}/...` | **Unchanged** | Backend `assertPhaseUnlockedIfProgressive` updated internally to check cross-Level sequential Phase lock. |

### 6.3 DTO Field Summary (New & Modified)
- **New DTOs:**
  - `LevelRequest`: `@NotBlank @Size(max=150) name`, `description`, `position`, `@Size(max=500) link`, `@DecimalMin("0.01") weight` (default `10.00`).
  - `LevelReorderRequest`: `@NotNull id`, `@NotNull position`.
  - `LevelResponse`: `id`, `roadmapId`, `roadmapName`, `name`, `description`, `position`, `link`, `weight`, `phasesCount`, `tasksCount`, `phases: List<PhaseResponse>`, `createdAt`, `updatedAt`.
  - `TraineeLevelResponse`: `id`, `roadmapId`, `name`, `description`, `link`, `weight`, `position`, `progressPercentage`, `percentageOfRoadmap`, `phasesCount`, `tasksCount`, `@JsonProperty("isLocked") boolean isLocked`, `phases: List<TraineePhaseResponse>`.
- **Modified DTOs:**
  - `PhaseRequest`: add `@NotNull(message = "Level ID is required") private Long levelId;` *(required on create; on update, optional or validated when provided — note: if using a single `PhaseRequest` DTO for both create and update, frontend always sends `levelId`, matching `TaskRequest.phaseId`!)*.
  - `PhaseResponse` & `TraineePhaseResponse`: replace `roadmapId` → `levelId`.
  - `RoadmapHierarchyResponse`: replace `phases` → `levels: List<LevelResponse>`.
  - `TraineeRoadmapHierarchyResponse`: replace `phases` → `levels: List<TraineeLevelResponse>`, add `activeLevelId`, `activePhaseId`.

---

## 7. Progress Calculations & Business-Rule Impact

### 7.1 Four-Layer Canonical Weighted Rollup (Zero Rounding Drift)
All intermediate fractions use `BigDecimal` scale `6` (`RoundingMode.HALF_UP`); scale `2` rounding is applied **only** to final output fields (mirrored identically in frontend `TraineeRoadmapService.recalculateHierarchy()`):

1. **Subtask % (unchanged):** `completedChecks / totalChecks` (zero-check subtasks excluded from parent `Task` denominator).
2. **Task % (unchanged):**
   - `!hasSubtasks`: `completedChecks / totalChecks` (`0` if `totalChecks == 0`).
   - `hasSubtasks`: weighted average of active `Subtask`s with `totalChecks > 0`.
3. **Phase % (unchanged):** weighted average of all active `Task`s in that `Phase` (each active `Task` weighted by `task.weight`; `percentageOfPhase` unchanged).
4. **Level % (NEW):**
   - Iterate all `Phase`s in the `Level`:
     - `totalPhaseWeightInLevel += phase.weight`
     - `earnedPhasePointsInLevel += phase.weight * phaseFraction` *(unrounded scale-6 `phaseFraction`)*
   - `levelFraction = totalPhaseWeightInLevel > 0 ? earnedPhasePointsInLevel / totalPhaseWeightInLevel : 0`
   - `levelProgressPercentage = fractionToPercentage(levelFraction)`
5. **Roadmap % (UPDATED):**
   - Iterate all `Level`s in the `Roadmap`:
     - `totalRoadmapWeight += level.weight`
     - `earnedRoadmapPoints += level.weight * levelFraction` *(unrounded scale-6 `levelFraction`)*
   - `overallProgressPercentage = calculatePercentage(earnedRoadmapPoints, totalRoadmapWeight)`
   - `percentageOfRoadmap` per `Level` = `calculatePercentage(level.weight, totalRoadmapWeight)`

### 7.2 True Task-Level Summary Counters (Unchanged Invariant)
- `totalTasksCount`, `completedTasksCount`, `inProgressTasksCount` continue counting **strictly active `Task`s** (`1` per active `Task`, regardless of subtask count) across all `Phase`s in all `Level`s.
- `TraineeLevelResponse.tasksCount` = sum of `phase.tasksCount` within that `Level`; `TraineeLevelResponse.phasesCount` = `level.phases.size()`.

### 7.3 Sequential Cross-Level `Phase` Locking (`AccessMode.PROGRESSIVE`) & Active Level Hint
1. Flatten all `Phase`s in strict order: `Level.position ASC`, then `Phase.position ASC`.
2. In `OPEN` mode: every `Level` and every `Phase` has `isLocked = false`.
3. In `PROGRESSIVE` mode:
   - Locate `firstIncompleteIdx` = index of the first flattened `Phase` with `progressPercentage < 100.00` (or `flatPhases.size()` if all are `100.00`).
   - Every `Phase` at index `i` gets `phase.isLocked = (i > firstIncompleteIdx)`.
   - Every `Level` gets:
     - If `level.phases` is non-empty: `level.isLocked = level.phases.stream().allMatch(TraineePhaseResponse::isLocked)`.
     - If `level.phases` is empty: `level.isLocked = true` iff an incomplete `Phase` exists in an earlier `Level` (prevents unlocked empty future Levels while still working on earlier Levels).
4. **Active `Level` / `Phase` determination (both `OPEN` and `PROGRESSIVE`):**
   - `activePhase` = first unlocked `Phase` (in flattened `(level.position, phase.position)` order) with `progressPercentage < 100.00`.
   - If all `Phase`s are `100.00%` completed, fallback to the last `Phase` of the last non-empty `Level`.
   - If no `Phase`s exist in the roadmap, `activeLevelId` = first `Level`'s `id` (or `null`), `activePhaseId = null`.
   - **Frontend rule:** `TraineeHomeComponent` expands **only** `activeLevelId` on initial load and collapses all other `Level`s.

### 7.4 Check Ownership & Conversion Business Rules (Preserved)
- Hybrid check ownership (`Task` with 0 subtasks vs. `Subtask`s under `Task` with `≥ 1` subtasks) is **100% unaffected** by adding `Level`.
- Automatic 0-subtask `Task` → Main Subtask conversion in `SubtaskService.createSubtask` and `moveSubtask` is **100% unaffected** (only same-roadmap check traverses `phase.getLevel().getRoadmap()`).
- `Task.code` uniqueness remains **Roadmap-scoped** across all Levels and Phases (`t.phase.level.roadmap.id = :roadmapId`).

---

## 8. Testing & Regression Strategy

### 8.1 Database Migration Tests (`V8`)
1. **Fresh DB test (`V1`–`V8`):** Apply all 8 Flyway scripts sequentially to an empty PostgreSQL 18 DB; verify zero errors and all constraints/indexes/sequences created cleanly.
2. **Populated Clone DB test (`pg_dump` of `aikichun_db`):**
   - Capture pre-`V8` per-Phase percentages, `overallProgressPercentage`, `totalCurriculumWeight`, `earnedWeightedPoints`, and row counts across all tables.
   - Apply `V8__introduce_level_layer.sql`.
   - Verify:
     - `levels_pkey` → `phases_pkey` and `levels_id_seq` → `phases_id_seq` renamed with zero conflicts; new `levels` table has its own `levels_pkey` and `levels_id_seq` and inserts new rows cleanly!
     - `1` Level created (`weight = 100.00`), all `4` Phases linked (`0` NULL `level_id`), `phases.roadmap_id` dropped.
     - `88` tasks, `20` subtasks, `376` check assignments, `19` (`15` completed) check progress rows preserved untouched.
     - **Exact `0.0000%` delta** on every Phase and `overallProgressPercentage`, plus exact `totalCurriculumWeight` / `earnedWeightedPoints` parity.
     - `chk_levels_name_not_blank` rejects blank level names; `chk_levels_weight_positive` rejects `weight <= 0`.

### 8.2 Existing Backend Tests Requiring Updates + New Tests (`mvnw clean test`)
| Test File | Required Updates & New Coverage |
| :--- | :--- |
| `ProgressAndRoadmapBusinessRulesTest.java` | Wrap test `Phase`s inside `Level` entity; add tests for: (a) 2-Level weighted rollup (`Level 1` w=40 + `Level 2` w=60), (b) cross-Level `PROGRESSIVE` locking (completing `Level 1` Phase 2 unlocks `Level 2` Phase 1 and clears `Level 2.isLocked`), (c) `activeLevelId` / `activePhaseId` computation (including all-100% fallback), (d) empty `Level` locking & denominator behavior. |
| `TraineeRoadmapHierarchyServiceTest.java` | Update setup to `Roadmap → Level → Phase → Task → Subtask`; mock `LevelRepository.findAllLevelsWithPhasesInRoadmap`; assert `response.getLevels()`, `level.getProgressPercentage()`, `level.isLocked()`, `activeLevelId`, and `activePhaseId`. |
| `TaskAndSubtaskServiceTest.java` | Attach `Phase` to `Level` in `setUp()`; update `PhaseService` constructor injection (`LevelService`); add `LevelService` tests (CRUD, blank-name/non-positive-weight rejection, `409 Conflict` delete guard when descendant Task or Subtask has progress, Phase move across Levels within same Roadmap vs. rejection across different Roadmaps). |
| `Step1DatabaseIntegrationTest.java` *(or add `Step2LevelIntegrationTest.java`)* | Verify Hibernate `ddl-auto=validate` passes against `V8`; verify migrated `aikichun_db` has `1` Level with `4` Phases and exact summary parity; test full-stack `Level → Phase → Task → Subtask` CRUD, `GET /coach/levels/{levelId}`, Phase move between Levels, Level delete `409` guard, and cross-Level `PROGRESSIVE` unlock on real PostgreSQL. |
| `SecurityAuthorizationIntegrationTest.java` | Verify `ROLE_ADMIN` vs. `ROLE_MEMBER` access on new `/api/v1/coach/levels/**` endpoints and unchanged trainee IDOR / `INACTIVE` subscription guards. |

### 8.3 Frontend Tests & Build Verification
- Update [trainee-roadmap.service.spec.ts](file:///d:/Software/Aiki/aiki-project/aikichun-progress/src/app/features/roadmap/services/trainee-roadmap.service.spec.ts):
  - Multi-Level hierarchy (`Level 1` with 2 Phases + `Level 2` with 1 Phase): verify live 4-layer weighted recalculation (`Subtask → Task → Phase → Level → Roadmap`), cross-Level `PROGRESSIVE` unlock (`Level 2` and its Phase 1 unlock automatically when `Level 1`'s last Phase hits `100%`), and live `activeLevelId` / `activePhaseId` advancement.
- Update [roadmap.service.spec.ts](file:///d:/Software/Aiki/aiki-project/aikichun-progress/src/app/features/roadmap/services/roadmap.service.spec.ts):
  - Verify `loadLevel`, `createLevel`, `deleteLevel`, and verify 0-subtask `Task` → Main Subtask conversion still hydrates `activeLevel()` cleanly inside Coach Page 2!
- Run `npx tsc -p tsconfig.app.json --noEmit`, `npm run build` (`0` errors, `0` template warnings), and Karma specs.
- Manual/E2E walkthrough:
  - Coach: `/coach/roadmap` (create/edit/reorder/weight Levels, edit Roadmap `accessMode`) → click Level → `/coach/roadmap/level/:levelId` (create/edit/reorder Phases, Tasks, Subtasks, 0-subtask conversion, back to Levels).
  - Trainee: `/trainee` (verify ONLY `activeLevelId` starts expanded, others collapsed; toggle expand/collapse; check lock states) → click unlocked Phase → `/trainee/phase/:phaseId` (toggle direct Task & Subtask checks, verify live progress & Level unlock on return).

---

## 9. Dependencies, Risks & Unresolved Questions

### 9.1 Key Dependencies
- `V8` migration MUST pass both fresh (`V1`–`V8`) and cloned `aikichun_db` verification **before** backend `Hibernate ddl-auto=validate` starts.
- Backend DTO changes (`RoadmapHierarchyResponse.levels`, `TraineeRoadmapHierarchyResponse.levels`, `PhaseRequest.levelId`) are breaking contract changes with the frontend; **Backend and Frontend Step 2 must deploy together** (not half-deployed).
- Step 2 depends on preserving Step 1 + `V7` + Task-to-container conversion invariants completely intact.

### 9.2 Migration & Architectural Risks

| Risk | Likelihood | Impact | Mitigation |
| :--- | :---: | :---: | :--- |
| PostgreSQL 18 fails `CREATE TABLE levels` due to inherited `levels_pkey` / `levels_id_seq` / `levels_roadmap_id_fkey` on `phases` | **High** *(confirmed via `\d+ phases`)* | Migration crash | Explicitly rename `levels_pkey → phases_pkey`, `levels_id_seq → phases_id_seq`, and drop `levels_roadmap_id_fkey` before `CREATE TABLE levels`. |
| `MultipleBagFetchException` or N+1 queries across 4 nested `List` collections | Medium | Runtime 500 or severe slowdown | Enforce the 3-query `JOIN FETCH` pattern (`Level→phases`, `Phase→tasks+priority`, `Task→subtasks`) with `DISTINCT` and in-Java ordering/filtering. |
| Deleting a `Level` cascades through `phases → tasks → subtasks → trainee_check_progress`, wiping trainee history | High if unguarded | Irreversible data loss | Add explicit `LevelService.deleteLevel` guard checking `trainee_check_progress` AND `trainee_task_progress` across all descendant `taskIds` and `subtaskIds` (`409 Conflict`). |
| Frontend/Backend `PROGRESSIVE` lock or rounding drift across 4 layers | Medium | Premature unlock or `0.01%` mismatch | Mirror exact unrounded fraction rollup, flattened `(level.position, phase.position)` locking, and `activeLevelId` logic in both `RoadmapProgressCalculator` and `TraineeRoadmapService.recalculateHierarchy()`, verified by matching unit tests. |
| `roadmap-builder.component.css` budget warning (`34.32 kB` vs `30.72 kB`) grows further | Low | Build warning | Create dedicated lightweight styles for `RoadmapLevelsComponent` rather than bloating `roadmap-builder.component.css`. |

### 9.3 Unresolved Questions & Assumptions (Confirm Before Implementation)

1. **Default Migrated `Level` Name & Empty-Roadmap Behavior (`V8`):**
   - *Assumption:* Seed one default `Level` named **`"Level 1"`** (or `"Level 1 — Core Curriculum"`) per Roadmap that has existing `Phase`s, with `weight = SUM(phase.weight)` (`100.00` on `aikichun_db`) so `overallProgressPercentage`, `totalCurriculumWeight`, and `earnedWeightedPoints` remain 100% identical pre/post `V8`.
   - *Question:* Do you prefer a specific default name (e.g., `"Level 1"` vs. copying the roadmap name vs. an Arabic label for Striker), or is `"Level 1"` (easily renamed in Coach Page 1) preferred?
2. **Empty `Level` (0 Phases) Weight in `overallProgressPercentage`:**
   - *Assumption:* Consistent with how empty `Phase`s currently behave in Step 1 (`Phase 2` with 0 tasks still counts in `totalRoadmapWeight`), all `Level`s contribute their `weight` to `totalRoadmapWeight` (an empty `Level` yields `0.00%` against its weight).
   - *Question:* Should an empty `Level` (0 Phases) remain included in the Roadmap denominator (consistent with empty Phases), or be excluded until it contains at least one Phase?
3. **Does `Level` Need an `active` Soft-Deactivation Flag?**
   - *Assumption:* Matching `Phase` (and `ROADMAP_REFACTORING_ANALYSIS.md`), `Level` does **not** have an `active` flag (deactivation lives at `Task` and `Subtask`; deleting a `Level` with progress returns `409 Conflict`).
   - *Question:* Confirm `Level` should omit `active` (matching `Phase`), or should `active` be added to `Level` (and/or `Phase`)?
4. **Legacy `/trainee/level/:levelId` Redirect & Moving `Phase`s Between `Level`s:**
   - *Assumption:* Remove the Step 1 `/trainee/level/:levelId → phase/:levelId` redirect (since `levelId` now refers to the new `Level` entity and there is no standalone Trainee Level page — Levels live on `/trainee`), and support moving a `Phase` between `Level`s in the same Roadmap via `PUT /api/v1/coach/phases/{id}` (`levelId`).
   - *Question:* Confirm removing the legacy `/trainee/level/:levelId` redirect and including "Move Phase to another Level" in Coach Page 2.
5. **Coach Page 1 (`RoadmapLevelsComponent`) — Inline Roadmap Settings & Side Drawers:**
   - *Assumption:* Coach Page 1 includes Roadmap `name`/`description`/`accessMode` (`OPEN` vs. `PROGRESSIVE`) editing alongside Level management, while Checks and Priorities drawers remain in Coach Page 2 (Level Builder).
   - *Question:* Should Checks and Priorities panels also be accessible from Coach Page 1, or keep them in the Level Builder (Page 2) only?

---

## 10. Ordered Implementation Checklist & Acceptance Criteria

```
[Stage 1] Database Migration (V8__introduce_level_layer.sql)
   Gate: Fresh V1-V8 passes; pg_dump clone of aikichun_db migrates cleanly with
         0.0000% progress delta, 0 NULL level_id, renamed phases_pkey/phases_id_seq,
         and new Level insert succeeds on fresh levels_id_seq.
   │
   ▼
[Stage 2] Backend Entities, Repositories, DTOs & DataInitializer
   Gate: Level entity + LevelRepository created; Roadmap->Level->Phase wired;
         3-query JOIN FETCH implemented; Hibernate ddl-auto=validate passes on V8.
   │
   ▼
[Stage 3] Backend Services, Controllers & 4-Layer Progress Engine
   Gate: LevelService (with 409 delete guard), updated PhaseService/TaskService/
         SubtaskService, CoachRoadmapController (/levels/** + /levels/{id}/phases/reorder),
         and 4-layer RoadmapProgressCalculator (cross-Level Phase locking +
         activeLevelId/activePhaseId) implemented.
   │
   ▼
[Stage 4] Backend Unit & Real-PostgreSQL Integration Tests (`mvnw clean test`)
   Gate: All existing + new Level/4-layer/locking/migration/security tests pass
         (0 failures, 0 errors).
   │
   ▼
[Stage 5] Frontend Models, Services & Routing
   Gate: Level/TraineeLevel models added; RoadmapService supports activeLevel +
         Level CRUD; TraineeRoadmapService.recalculateHierarchy() achieves exact
         4-layer progress & cross-Level lock parity; routes updated.
   │
   ▼
[Stage 6] Coach 2-Page Portal (RoadmapLevelsComponent + Scoped RoadmapBuilderComponent)
   Gate: /coach/roadmap manages Roadmap & Levels; clicking a Level opens
         /coach/roadmap/level/:levelId scoped to that Level's Phases/Tasks/Subtasks
         with full drag-and-drop and 0-subtask Task conversion preserved.
   │
   ▼
[Stage 7] Trainee 2-Page Portal (Level-Accordion TraineeHome + PhaseDetail)
   Gate: /trainee displays Levels with collapsible Phases, auto-expanding ONLY
         activeLevelId by default; clicking unlocked Phase opens /trainee/phase/:phaseId
         with Level breadcrumb context; locked Phases blocked in UI and API.
   │
   ▼
[Stage 8] Full-Stack Verification (`mvnw clean test`, `tsc`, `ng build`, Karma, E2E)
   Gate: Backend tests 100% green on migrated aikichun_db; frontend tsc + ng build
         + roadmap Karma specs 100% green; zero regressions in Step 1 features.
```

### Concrete Stage Acceptance Criteria
1. **Stage 1 (DB):** `V8` executes in a single transaction on fresh and populated PostgreSQL 18 DBs; zero data or progress rows lost; `0.0000%` pre/post weighted progress delta; `phases_pkey`/`phases_id_seq` and `levels_pkey`/`levels_id_seq` operate independently without collision.
2. **Stage 2–4 (Backend):** `GET /api/v1/coach/roadmap`, `GET /api/v1/coach/levels/{levelId}`, `/api/v1/coach/levels/**`, and `GET /api/v1/trainee/{id}/roadmap` return exact 4-layer trees with constant query count (no `MultipleBagFetchException`, no N+1); `DELETE /levels/{id}` returns `409 Conflict` when descendant trainee progress exists; `PROGRESSIVE` locking works seamlessly across Level boundaries; full `mvnw clean test` passes.
3. **Stage 5–7 (Frontend):** Coach operates cleanly across the 2-page flow (`/coach/roadmap` → `/coach/roadmap/level/:levelId`); Trainee `/trainee` auto-expands **only** the active Level and navigates into standalone `/trainee/phase/:phaseId`; `TraineeRoadmapService.recalculateHierarchy()` matches backend `RoadmapProgressCalculator` to 2 decimal places across all 4 layers.
4. **Stage 8 (Regression):** All Step 1 capabilities — hybrid Task/Subtask checks, 0-subtask Task → Main Subtask automatic conversion, non-blank `Task.name` invariant, Task-level summary counters, `INACTIVE` subscription read-only enforcement, and trainee IDOR protection — remain 100% intact.
