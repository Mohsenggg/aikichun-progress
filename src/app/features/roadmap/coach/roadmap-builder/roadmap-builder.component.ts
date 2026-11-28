import { Component, OnInit, HostListener, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  CdkDragDrop,
  DragDropModule,
  moveItemInArray,
  transferArrayItem
} from '@angular/cdk/drag-drop';
import { RoadmapService } from '../../services/roadmap.service';
import { TaskService } from '../../services/task.service';
import { CheckDefinitionService } from '../../services/check-definition.service';
import {
  Roadmap,
  Level,
  RoadmapStage,
  StageTask,
  PriorityStage,
  CheckDefinition,
  CheckDefinitionRequest,
  EditTarget,
  DialogMode
} from '../../models/roadmap.models';
import { TaskFormDialogComponent } from './task-form-dialog/task-form-dialog.component';

@Component({
  selector: 'app-roadmap-builder',
  standalone: true,
  imports: [CommonModule, FormsModule, DragDropModule, TaskFormDialogComponent],
  templateUrl: './roadmap-builder.component.html',
  styleUrl: './roadmap-builder.component.css'
})
export class RoadmapBuilderComponent implements OnInit {
  roadmapService = inject(RoadmapService);
  taskService = inject(TaskService);
  checkDefService = inject(CheckDefinitionService);

  // Signals
  roadmap = this.roadmapService.roadmap;
  priorityStages = this.roadmapService.priorityStages;
  isLoading = this.roadmapService.isLoading;
  errorMessage = this.roadmapService.error;
  checkDefinitions = this.checkDefService.checkDefinitions;

  // Dialog & Panels
  dialogMode = signal<DialogMode>(null);
  showPriorityPanel = signal(false);
  showChecksPanel = signal(false);
  showMovementColumn = signal(false); // Collapsed by default
  openActionMenuKey = signal<string | null>(null);

  // Inline Editing
  editingTarget = signal<EditTarget>(null);
  inlineEditValue = signal('');
  inlineEditDescription = signal('');
  inlineEditCode = signal('');
  inlineEditLink = signal('');
  inlineEditWeight = signal<number>(10);
  inlineEditColor = signal('#88905D');
  inlineEditError = signal<string | null>(null);

  // New Level Inline Input
  isAddingLevel = signal(false);
  newLevelName = signal('');
  newLevelLink = signal('');
  newLevelWeight = signal<number>(10);
  newLevelError = signal<string | null>(null);

  // New Stage (Step) Inline Input
  addingStageLevelId = signal<number | null>(null);
  newStageCode = signal('');
  newStageName = signal('');
  newStageLink = signal('');
  newStageWeight = signal<number>(10);
  newStageError = signal<string | null>(null);

  // New Priority Stage Inline Input
  newPriorityName = signal('');
  newPriorityColor = signal('#88905D');
  newPriorityDesc = signal('');
  newPriorityError = signal<string | null>(null);

  // Quick Edit Stage Weight Input
  editingWeightStageId = signal<number | null>(null);
  inlineStageWeightValue = signal<string>('10');
  inlineStageWeightError = signal<string | null>(null);
  private isSavingStageWeight = false;

  // Quick Edit Level Weight Input
  editingWeightLevelId = signal<number | null>(null);
  inlineLevelWeightValue = signal<string>('10');
  inlineLevelWeightError = signal<string | null>(null);
  private isSavingLevelWeight = false;

  // Quick Edit Task/Step Weight Input
  editingWeightTaskId = signal<number | null>(null);
  inlineTaskWeightValue = signal<string>('1');
  inlineTaskWeightError = signal<string | null>(null);
  private isSavingTaskWeight = false;

  // ── Resource Link Popup / Modal State ────────────────────────────────────
  resourceModalTarget = signal<{
    type: 'newLevel' | 'editLevel' | 'newStage' | 'editStage';
    title: string;
  } | null>(null);
  resourceModalUrl = signal<string>('');
  // ─────────────────────────────────────────────────────────────────────────

  // ── Checks Panel State ───────────────────────────────────────────────────
  newCheckName = signal('');
  newCheckDesc = signal('');
  newCheckError = signal<string | null>(null);
  isSavingCheck = signal(false);
  editingCheckId = signal<number | null>(null);
  editCheckName = signal('');
  editCheckDesc = signal('');
  editCheckError = signal<string | null>(null);
  isUpdatingCheck = signal(false);
  isDeletingCheckId = signal<number | null>(null);
  // ─────────────────────────────────────────────────────────────────────────

  // Drag Drop Connected List IDs
  allLevelDropListIds = computed(() => {
    const current = this.roadmap();
    if (!current || !current.levels) return [];
    return current.levels.map(l => 'level-steps-' + l.id);
  });

  allStageDropListIds = computed(() => {
    const current = this.roadmap();
    if (!current || !current.levels) return [];
    return current.levels.flatMap(l => l.stages || []).map(s => 'stage-tasks-' + s.id);
  });

  // ── Computed Weight Percentages with Live Reactive Updates ───────────────
  levelWeightPercent(level: Level): string {
    const lvls = this.roadmap()?.levels || [];
    const getWeight = (l: Level) => l.weight ?? 1;
    const total = lvls.reduce((s, l) => s + getWeight(l), 0);
    if (!total) return '0';
    return (((getWeight(level)) / total) * 100).toFixed(0);
  }

  stageWeightPercent(stage: RoadmapStage, level: Level): string {
    const stages = level.stages || [];
    const getWeight = (st: RoadmapStage) => st.weight ?? 1;
    const total = stages.reduce((s, st) => s + getWeight(st), 0);
    if (!total) return '0';
    return (((getWeight(stage)) / total) * 100).toFixed(0);
  }

  taskWeightPercent(task: StageTask, stage: RoadmapStage): string {
    const tasks = stage.tasks || [];
    const getWeight = (t: StageTask) => (t.task?.weight as number) ?? 1;
    const total = tasks.reduce((s, t) => s + getWeight(t), 0);
    if (!total) return '0';
    return (((getWeight(task)) / total) * 100).toFixed(0);
  }
  // ─────────────────────────────────────────────────────────────────────────

  ngOnInit(): void {
    this.roadmapService.loadRoadmap();
    this.roadmapService.loadPriorityStages();
    this.checkDefService.loadAll();
  }

  dismissError(): void {
    this.roadmapService.clearError();
  }

  // --- Roadmap Meta Operations ---

  startEditRoadmap(): void {
    const r = this.roadmap();
    if (!r) return;
    this.editingTarget.set({
      kind: 'roadmap',
      id: r.id,
      initialName: r.name,
      initialDescription: r.description || ''
    });
    this.inlineEditValue.set(r.name);
    this.inlineEditDescription.set(r.description || '');
    this.inlineEditError.set(null);
  }

  saveEditRoadmap(): void {
    const name = this.inlineEditValue().trim();
    if (!name) {
      this.inlineEditError.set('Roadmap name is required');
      return;
    }
    const r = this.roadmap();
    if (!r) return;

    this.roadmapService.updateRoadmap(r.id, {
      name,
      description: this.inlineEditDescription().trim() || undefined
    }).subscribe({
      next: () => this.cancelEdit(),
      error: () => {}
    });
  }

  // --- Level Operations ---

  openAddLevel(): void {
    this.isAddingLevel.set(true);
    this.newLevelName.set('');
    this.newLevelLink.set('');
    this.newLevelWeight.set(10);
    this.newLevelError.set(null);
  }

  cancelAddLevel(): void {
    this.isAddingLevel.set(false);
    this.newLevelName.set('');
    this.newLevelLink.set('');
    this.newLevelWeight.set(10);
    this.newLevelError.set(null);
  }

  confirmAddLevel(): void {
    const name = this.newLevelName().trim();
    if (!name) {
      this.newLevelError.set('Level name is required');
      return;
    }
    const weight = Number(this.newLevelWeight());
    if (isNaN(weight) || weight <= 0) {
      this.newLevelError.set('Weight must be greater than zero');
      return;
    }

    const currentRoadmap = this.roadmap();
    if (!currentRoadmap) return;

    this.roadmapService.createLevel({
      name,
      roadmapId: currentRoadmap.id,
      link: this.newLevelLink().trim() || null,
      weight
    }).subscribe({
      next: () => this.cancelAddLevel(),
      error: () => {}
    });
  }

  startEditLevel(level: Level): void {
    this.editingTarget.set({
      kind: 'level',
      id: level.id,
      initialValue: level.name,
      initialLink: level.link
    });
    this.inlineEditValue.set(level.name);
    this.inlineEditLink.set(level.link || '');
    this.inlineEditWeight.set(level.weight ?? 10);
    this.inlineEditError.set(null);
  }

  saveEditLevel(level: Level): void {
    const val = this.inlineEditValue().trim();
    if (!val) {
      this.inlineEditError.set('Name is required');
      return;
    }
    const weight = Number(this.inlineEditWeight());
    if (isNaN(weight) || weight <= 0) {
      this.inlineEditError.set('Weight must be greater than zero');
      return;
    }
    const currentRoadmap = this.roadmap();
    if (!currentRoadmap) return;

    this.roadmapService.updateLevel(level.id, {
      name: val,
      roadmapId: currentRoadmap.id,
      link: this.inlineEditLink().trim() || null,
      weight
    }).subscribe({
      next: () => this.cancelEdit(),
      error: () => {}
    });
  }

  deleteLevel(id: number): void {
    if (confirm('Are you sure you want to delete this level and all its steps and tasks?')) {
      this.roadmapService.deleteLevel(id).subscribe();
    }
  }

  moveLevelUp(index: number): void {
    if (index <= 0) return;
    this.reorderLevelsByIndex(index, index - 1);
  }

  moveLevelDown(index: number): void {
    const current = this.roadmap();
    if (!current || index >= current.levels.length - 1) return;
    this.reorderLevelsByIndex(index, index + 1);
  }

  private reorderLevelsByIndex(fromIndex: number, toIndex: number): void {
    const current = this.roadmap();
    if (!current) return;

    const previousLevels = [...current.levels];
    const newLevels = [...current.levels];
    const [moved] = newLevels.splice(fromIndex, 1);
    newLevels.splice(toIndex, 0, moved);

    const reorderedWithPositions = newLevels.map((lvl, idx) => ({
      ...lvl,
      position: idx + 1
    }));

    // Optimistic update
    this.roadmapService.roadmap.set({ ...current, levels: reorderedWithPositions });

    const payload = reorderedWithPositions.map(lvl => ({
      id: lvl.id,
      position: lvl.position
    }));

    this.roadmapService.reorderLevels(payload).subscribe({
      error: () => {
        // Rollback
        this.roadmapService.roadmap.set({ ...current, levels: previousLevels });
      }
    });
  }

  startEditLevelWeight(level: Level): void {
    this.closeOtherWeightEditors('level');
    this.editingWeightLevelId.set(level.id);
    this.inlineLevelWeightValue.set(String(level.weight ?? 10));
    this.inlineLevelWeightError.set(null);
    this.focusWeightInput();
  }

  cancelEditLevelWeight(): void {
    this.editingWeightLevelId.set(null);
    this.inlineLevelWeightValue.set('10');
    this.inlineLevelWeightError.set(null);
  }

  onLevelWeightInput(value: string): void {
    this.inlineLevelWeightValue.set(value);
    if (this.inlineLevelWeightError()) {
      this.inlineLevelWeightError.set(null);
    }
  }

  saveLevelWeight(level: Level): void {
    if (this.editingWeightLevelId() !== level.id || this.isSavingLevelWeight) return;

    const raw = String(this.inlineLevelWeightValue()).trim();
    const weight = Number(raw);
    if (!raw || isNaN(weight) || weight <= 0) {
      this.inlineLevelWeightError.set('Weight must be > 0');
      return;
    }

    const currentWeight = level.weight ?? 10;
    if (weight === currentWeight) {
      this.cancelEditLevelWeight();
      return;
    }

    this.isSavingLevelWeight = true;
    this.roadmapService.updateLevelWeight(level.id, weight).subscribe({
      next: () => {
        this.isSavingLevelWeight = false;
        if (this.editingWeightLevelId() === level.id) {
          this.cancelEditLevelWeight();
        }
      },
      error: (err) => {
        this.isSavingLevelWeight = false;
        this.inlineLevelWeightError.set(err.error?.message || err.message || 'Failed to update weight');
      }
    });
  }

  // --- Step (Stage) Operations ---

  openAddStage(levelId: number): void {
    this.addingStageLevelId.set(levelId);
    this.newStageCode.set('');
    this.newStageName.set('');
    this.newStageLink.set('');
    this.newStageWeight.set(10);
    this.newStageError.set(null);
  }

  cancelAddStage(): void {
    this.addingStageLevelId.set(null);
    this.newStageCode.set('');
    this.newStageName.set('');
    this.newStageLink.set('');
    this.newStageWeight.set(10);
    this.newStageError.set(null);
  }

  confirmAddStage(levelId: number): void {
    // Step name is optional!
    const name = this.newStageName().trim() || null;
    const weight = Number(this.newStageWeight());
    if (isNaN(weight) || weight <= 0) {
      this.newStageError.set('Step weight must be greater than zero');
      return;
    }

    this.roadmapService.createStage({
      name,
      levelId,
      code: this.newStageCode().trim() || null,
      link: this.newStageLink().trim() || null,
      weight,
      priorityStageId: null
    }).subscribe({
      next: () => {
        this.cancelAddStage();
      },
      error: (err) => {
        this.newStageError.set(err.error?.message || err.message || 'Failed to create step');
      }
    });
  }

  startEditStage(stage: RoadmapStage): void {
    this.editingTarget.set({
      kind: 'stage',
      id: stage.id,
      initialName: stage.name || '',
      initialCode: stage.code,
      initialWeight: stage.weight ?? 10,
      initialLink: stage.link
    });
    this.inlineEditValue.set(stage.name || '');
    this.inlineEditCode.set(stage.code || '');
    this.inlineEditLink.set(stage.link || '');
    this.inlineEditWeight.set(stage.weight ?? 10);
    this.inlineEditError.set(null);
  }

  saveEditStage(stage: RoadmapStage): void {
    // Step name is optional!
    const val = this.inlineEditValue().trim() || null;
    const weight = Number(this.inlineEditWeight());
    if (isNaN(weight) || weight <= 0) {
      this.inlineEditError.set('Weight must be greater than zero');
      return;
    }

    this.roadmapService.updateStage(stage.id, {
      name: val,
      levelId: stage.levelId,
      code: this.inlineEditCode().trim() || null,
      link: this.inlineEditLink().trim() || null,
      weight,
      priorityStageId: stage.priorityStage?.id ?? null
    }).subscribe({
      next: () => this.cancelEdit(),
      error: (err) => {
        this.inlineEditError.set(err.error?.message || err.message || 'Failed to update step');
      }
    });
  }

  deleteStage(id: number): void {
    if (confirm('Are you sure you want to delete this step?')) {
      this.roadmapService.deleteStage(id).subscribe();
    }
  }

  startEditStageWeight(stage: RoadmapStage): void {
    this.closeOtherWeightEditors('stage');
    this.editingWeightStageId.set(stage.id);
    this.inlineStageWeightValue.set(String(stage.weight ?? 10));
    this.inlineStageWeightError.set(null);
    this.focusWeightInput();
  }

  cancelEditStageWeight(): void {
    this.editingWeightStageId.set(null);
    this.inlineStageWeightValue.set('10');
    this.inlineStageWeightError.set(null);
  }

  onStageWeightInput(value: string): void {
    this.inlineStageWeightValue.set(value);
    if (this.inlineStageWeightError()) {
      this.inlineStageWeightError.set(null);
    }
  }

  saveStageWeight(stage: RoadmapStage): void {
    if (this.editingWeightStageId() !== stage.id || this.isSavingStageWeight) return;

    const raw = String(this.inlineStageWeightValue()).trim();
    const weight = Number(raw);
    if (!raw || isNaN(weight) || weight <= 0) {
      this.inlineStageWeightError.set('Weight must be > 0');
      return;
    }

    const currentWeight = stage.weight ?? 10;
    if (weight === currentWeight) {
      this.cancelEditStageWeight();
      return;
    }

    this.isSavingStageWeight = true;
    this.roadmapService.updateStageWeight(stage.id, weight).subscribe({
      next: () => {
        this.isSavingStageWeight = false;
        if (this.editingWeightStageId() === stage.id) {
          this.cancelEditStageWeight();
        }
      },
      error: (err) => {
        this.isSavingStageWeight = false;
        this.inlineStageWeightError.set(err.error?.message || err.message || 'Failed to update weight');
      }
    });
  }

  onPriorityStageChange(stage: RoadmapStage, newPriorityId: number | null): void {
    const priorityId = (newPriorityId !== null && newPriorityId !== undefined && (newPriorityId as any) !== '')
      ? Number(newPriorityId)
      : null;

    this.roadmapService.updateStage(stage.id, {
      name: stage.name,
      levelId: stage.levelId,
      code: stage.code,
      link: stage.link,
      weight: stage.weight,
      priorityStageId: priorityId
    }).subscribe();
  }

  moveStageUp(level: Level, index: number): void {
    if (index <= 0) return;
    this.reorderStagesByIndex(level, index, index - 1);
  }

  moveStageDown(level: Level, index: number): void {
    if (!level.stages || index >= level.stages.length - 1) return;
    this.reorderStagesByIndex(level, index, index + 1);
  }

  private reorderStagesByIndex(level: Level, fromIndex: number, toIndex: number): void {
    const current = this.roadmap();
    if (!current) return;

    const previousStages = [...level.stages];
    const newStages = [...level.stages];
    const [moved] = newStages.splice(fromIndex, 1);
    newStages.splice(toIndex, 0, moved);

    const reorderedWithPositions = newStages.map((stg, idx) => ({
      ...stg,
      position: idx + 1
    }));

    const updatedLevels = current.levels.map(lvl => {
      if (lvl.id === level.id) {
        return { ...lvl, stages: reorderedWithPositions };
      }
      return lvl;
    });
    this.roadmapService.roadmap.set({ ...current, levels: updatedLevels });

    const payload = reorderedWithPositions.map(stg => ({
      id: stg.id,
      position: stg.position
    }));

    this.roadmapService.reorderStages(payload).subscribe({
      error: () => {
        const rolledBackLevels = current.levels.map(lvl => {
          if (lvl.id === level.id) {
            return { ...lvl, stages: previousStages };
          }
          return lvl;
        });
        this.roadmapService.roadmap.set({ ...current, levels: rolledBackLevels });
      }
    });
  }

  // --- Step Drag & Drop (Within Level + Cross-Level) ---

  onStepDrop(event: CdkDragDrop<RoadmapStage[]>, targetLevel: Level): void {
    const current = this.roadmap();
    if (!current) return;

    if (event.previousContainer === event.container) {
      if (event.previousIndex === event.currentIndex) return;

      const updatedStages = [...targetLevel.stages];
      moveItemInArray(updatedStages, event.previousIndex, event.currentIndex);

      const reorderedStages = updatedStages.map((stg, idx) => ({
        ...stg,
        position: idx + 1
      }));

      // Optimistic update
      const updatedLevels = current.levels.map(lvl => {
        if (lvl.id === targetLevel.id) {
          return { ...lvl, stages: reorderedStages };
        }
        return lvl;
      });
      this.roadmapService.roadmap.set({ ...current, levels: updatedLevels });

      const payload = reorderedStages.map(stg => ({
        id: stg.id,
        position: stg.position
      }));

      this.roadmapService.reorderStages(payload).subscribe({
        error: () => this.roadmapService.loadRoadmap()
      });
    } else {
      // Cross-Level Move
      const sourceLevelId = Number(event.previousContainer.id.replace('level-steps-', ''));
      const sourceLevel = current.levels.find(l => l.id === sourceLevelId);
      if (!sourceLevel) return;

      const sourceStages = [...sourceLevel.stages];
      const targetStages = [...targetLevel.stages];
      const draggedStage = sourceStages[event.previousIndex];

      transferArrayItem(
        sourceStages,
        targetStages,
        event.previousIndex,
        event.currentIndex
      );

      const reorderedSource = sourceStages.map((s, idx) => ({ ...s, position: idx + 1 }));
      const reorderedTarget = targetStages.map((s, idx) => ({
        ...s,
        levelId: targetLevel.id,
        position: idx + 1
      }));

      // Optimistic update
      const updatedLevels = current.levels.map(lvl => {
        if (lvl.id === sourceLevel.id) return { ...lvl, stages: reorderedSource };
        if (lvl.id === targetLevel.id) return { ...lvl, stages: reorderedTarget };
        return lvl;
      });
      this.roadmapService.roadmap.set({ ...current, levels: updatedLevels });

      // Update backend: update stage's levelId and position, then reorder target and source
      this.roadmapService.updateStage(draggedStage.id, {
        name: draggedStage.name,
        levelId: targetLevel.id,
        code: draggedStage.code,
        link: draggedStage.link,
        weight: draggedStage.weight,
        position: event.currentIndex + 1,
        priorityStageId: draggedStage.priorityStage?.id ?? null
      }).subscribe({
        next: () => {
          if (reorderedTarget.length > 1) {
            this.roadmapService.reorderStages(reorderedTarget.map(s => ({ id: s.id, position: s.position }))).subscribe();
          }
          if (reorderedSource.length > 0) {
            this.roadmapService.reorderStages(reorderedSource.map(s => ({ id: s.id, position: s.position }))).subscribe();
          }
        },
        error: () => this.roadmapService.loadRoadmap()
      });
    }
  }

  // --- Task Operations ---

  openAddTaskDialog(stageId: number): void {
    this.dialogMode.set({ kind: 'createTask', stageId });
  }

  openEditTaskDialog(st: StageTask, stageId: number): void {
    this.dialogMode.set({ kind: 'editTask', task: st.task, stageId });
  }

  removeTask(stageId: number, taskId: number): void {
    if (confirm('Are you sure you want to remove this task from this step?')) {
      this.roadmapService.removeTaskFromStage(stageId, taskId).subscribe();
    }
  }

  toggleMainTask(stageId: number, st: StageTask): void {
    const taskId = st.task?.id || st.taskId;
    if (!taskId) return;

    if (st.isMain) {
      this.roadmapService.removeMainTask(stageId).subscribe();
    } else {
      this.roadmapService.setMainTask(stageId, taskId).subscribe();
    }
  }

  moveTaskUp(stage: RoadmapStage, index: number): void {
    if (index <= 0) return;
    this.reorderTasksByIndex(stage, index, index - 1);
  }

  moveTaskDown(stage: RoadmapStage, index: number): void {
    if (!stage.tasks || index >= stage.tasks.length - 1) return;
    this.reorderTasksByIndex(stage, index, index + 1);
  }

  private reorderTasksByIndex(stage: RoadmapStage, fromIndex: number, toIndex: number): void {
    const current = this.roadmap();
    if (!current) return;

    const previousTasks = [...stage.tasks];
    const newTasks = [...stage.tasks];
    const [moved] = newTasks.splice(fromIndex, 1);
    newTasks.splice(toIndex, 0, moved);

    const reorderedWithPositions = newTasks.map((t, idx) => ({
      ...t,
      position: idx + 1
    }));

    const updatedLevels = current.levels.map(lvl => ({
      ...lvl,
      stages: lvl.stages.map(stg => {
        if (stg.id === stage.id) {
          return { ...stg, tasks: reorderedWithPositions };
        }
        return stg;
      })
    }));
    this.roadmapService.roadmap.set({ ...current, levels: updatedLevels });

    const payload = reorderedWithPositions.map(t => ({
      taskId: (t.task?.id || t.taskId)!,
      position: t.position
    }));

    this.roadmapService.reorderTasksInStage(stage.id, payload).subscribe({
      error: () => {
        const rolledBackLevels = current.levels.map(lvl => ({
          ...lvl,
          stages: lvl.stages.map(stg => {
            if (stg.id === stage.id) {
              return { ...stg, tasks: previousTasks };
            }
            return stg;
          })
        }));
        this.roadmapService.roadmap.set({ ...current, levels: rolledBackLevels });
      }
    });
  }

  getTaskEditKey(st: StageTask): number {
    return st.id || st.task?.id || st.taskId || 0;
  }

  private closeOtherWeightEditors(keep: 'level' | 'stage' | 'task'): void {
    if (keep !== 'level' && !this.isSavingLevelWeight) {
      this.cancelEditLevelWeight();
    }
    if (keep !== 'stage' && !this.isSavingStageWeight) {
      this.cancelEditStageWeight();
    }
    if (keep !== 'task' && !this.isSavingTaskWeight) {
      this.cancelEditTaskWeight();
    }
  }

  private focusWeightInput(): void {
    setTimeout(() => {
      const input = document.querySelector<HTMLInputElement>('.weight-quick-input');
      if (input) {
        input.focus();
        input.select();
      }
    }, 0);
  }

  onWeightKeydown(event: KeyboardEvent, onSave: () => void, onCancel: () => void): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      onSave();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    }
  }

  startEditTaskWeight(st: StageTask): void {
    const editKey = this.getTaskEditKey(st);
    if (!editKey) return;
    this.closeOtherWeightEditors('task');
    this.editingWeightTaskId.set(editKey);
    this.inlineTaskWeightValue.set(String(st.task?.weight ?? 1));
    this.inlineTaskWeightError.set(null);
    this.focusWeightInput();
  }

  cancelEditTaskWeight(): void {
    this.editingWeightTaskId.set(null);
    this.inlineTaskWeightValue.set('1');
    this.inlineTaskWeightError.set(null);
  }

  onTaskWeightInput(value: string): void {
    this.inlineTaskWeightValue.set(value);
    if (this.inlineTaskWeightError()) {
      this.inlineTaskWeightError.set(null);
    }
  }

  saveTaskWeight(stageId: number, st: StageTask): void {
    const editKey = this.getTaskEditKey(st);
    const taskId = st.task?.id || st.taskId;
    if (!editKey || !taskId || this.editingWeightTaskId() !== editKey || this.isSavingTaskWeight) return;

    const raw = String(this.inlineTaskWeightValue()).trim();
    const weight = Number(raw);
    if (!raw || isNaN(weight) || weight <= 0) {
      this.inlineTaskWeightError.set('Weight must be > 0');
      return;
    }

    const currentWeight = st.task?.weight ?? 1;
    if (weight === currentWeight) {
      this.cancelEditTaskWeight();
      return;
    }

    this.isSavingTaskWeight = true;
    this.taskService.updateTask(taskId, {
      title: st.task.title,
      description: st.task.description,
      link: st.task.link,
      weight,
      active: st.task.active,
      checkDefinitionIds: (st.task.checks || []).map(c => c.id)
    }).subscribe({
      next: (updated) => {
        this.isSavingTaskWeight = false;
        const current = this.roadmap();
        if (current) {
          const updatedLevels = current.levels.map(lvl => ({
            ...lvl,
            stages: lvl.stages.map(stage => ({
              ...stage,
              tasks: stage.tasks.map(t => {
                if ((t.task?.id || t.taskId) === taskId) {
                  return { ...t, task: { ...t.task, weight: updated.weight ?? weight } };
                }
                return t;
              })
            }))
          }));
          this.roadmapService.roadmap.set({ ...current, levels: updatedLevels });
        }
        if (this.editingWeightTaskId() === editKey) {
          this.cancelEditTaskWeight();
        }
      },
      error: (err) => {
        this.isSavingTaskWeight = false;
        this.inlineTaskWeightError.set(err.error?.message || err.message || 'Failed to update weight');
      }
    });
  }

  // --- Task Drag & Drop (Within Step + Cross-Step) ---

  onTaskDrop(event: CdkDragDrop<StageTask[]>, targetStage: RoadmapStage): void {
    const current = this.roadmap();
    if (!current) return;

    if (event.previousContainer === event.container) {
      if (event.previousIndex === event.currentIndex) return;

      const updatedTasks = [...targetStage.tasks];
      moveItemInArray(updatedTasks, event.previousIndex, event.currentIndex);

      const reorderedTasks = updatedTasks.map((t, idx) => ({
        ...t,
        position: idx + 1
      }));

      // Optimistic update
      const updatedLevels = current.levels.map(lvl => ({
        ...lvl,
        stages: lvl.stages.map(stg => {
          if (stg.id === targetStage.id) {
            return { ...stg, tasks: reorderedTasks };
          }
          return stg;
        })
      }));
      this.roadmapService.roadmap.set({ ...current, levels: updatedLevels });

      const payload = reorderedTasks.map(t => ({
        taskId: (t.task?.id || t.taskId)!,
        position: t.position
      }));

      this.roadmapService.reorderTasksInStage(targetStage.id, payload).subscribe({
        error: () => this.roadmapService.loadRoadmap()
      });
    } else {
      // Cross-Step Move
      const sourceStageId = Number(event.previousContainer.id.replace('stage-tasks-', ''));
      const draggedItem = event.previousContainer.data[event.previousIndex];
      const taskId = (draggedItem.task?.id || draggedItem.taskId)!;

      const sourceTasks = [...event.previousContainer.data];
      const targetTasks = [...targetStage.tasks];

      transferArrayItem(
        sourceTasks,
        targetTasks,
        event.previousIndex,
        event.currentIndex
      );

      const reorderedSource = sourceTasks.map((t, idx) => ({ ...t, position: idx + 1 }));
      const reorderedTarget = targetTasks.map((t, idx) => ({
        ...t,
        stageId: targetStage.id,
        position: idx + 1,
        isMain: false
      }));

      // Optimistic update
      const updatedLevels = current.levels.map(lvl => ({
        ...lvl,
        stages: lvl.stages.map(stg => {
          if (stg.id === sourceStageId) return { ...stg, tasks: reorderedSource };
          if (stg.id === targetStage.id) return { ...stg, tasks: reorderedTarget };
          return stg;
        })
      }));
      this.roadmapService.roadmap.set({ ...current, levels: updatedLevels });

      this.roadmapService.moveTaskToStage(sourceStageId, taskId, {
        targetStageId: targetStage.id,
        targetPosition: event.currentIndex + 1
      }).subscribe({
        next: () => {
          if (reorderedTarget.length > 1) {
            this.roadmapService.reorderTasksInStage(
              targetStage.id,
              reorderedTarget.map(t => ({ taskId: (t.task?.id || t.taskId)!, position: t.position }))
            ).subscribe();
          }
          if (reorderedSource.length > 0) {
            this.roadmapService.reorderTasksInStage(
              sourceStageId,
              reorderedSource.map(t => ({ taskId: (t.task?.id || t.taskId)!, position: t.position }))
            ).subscribe();
          }
        },
        error: () => this.roadmapService.loadRoadmap()
      });
    }
  }

  // --- Movement Column Toggle ---

  toggleMovementColumn(): void {
    this.showMovementColumn.update(v => !v);
  }

  // --- Priority Stages Panel Operations ---

  togglePriorityPanel(): void {
    this.showChecksPanel.set(false);
    this.showPriorityPanel.update(v => !v);
  }

  closePriorityPanel(): void {
    this.showPriorityPanel.set(false);
  }

  // --- Check Definitions Panel Operations ---

  toggleChecksPanel(): void {
    this.showPriorityPanel.set(false);
    this.showChecksPanel.update(v => !v);
  }

  closeChecksPanel(): void {
    this.showChecksPanel.set(false);
  }

  startEditCheck(check: CheckDefinition): void {
    this.editingCheckId.set(check.id);
    this.editCheckName.set(check.name);
    this.editCheckDesc.set(check.description || '');
    this.editCheckError.set(null);
  }

  cancelEditCheck(): void {
    this.editingCheckId.set(null);
  }

  saveEditCheck(): void {
    const id = this.editingCheckId();
    if (!id) return;
    const name = this.editCheckName().trim();
    if (!name) { this.editCheckError.set('Name is required'); return; }
    this.isUpdatingCheck.set(true);
    this.editCheckError.set(null);
    const desc = this.editCheckDesc().trim();
    const req: CheckDefinitionRequest = { name, description: desc ? desc : undefined };
    this.checkDefService.update(id, req).subscribe({
      next: () => { this.isUpdatingCheck.set(false); this.editingCheckId.set(null); },
      error: (err) => { this.editCheckError.set(err.error?.message || err.message || 'Failed to update'); this.isUpdatingCheck.set(false); }
    });
  }

  confirmAddCheck(): void {
    const name = this.newCheckName().trim();
    if (!name) { this.newCheckError.set('Name is required'); return; }
    this.isSavingCheck.set(true);
    this.newCheckError.set(null);
    const desc = this.newCheckDesc().trim();
    const req: CheckDefinitionRequest = { name, description: desc ? desc : undefined };
    this.checkDefService.create(req).subscribe({
      next: () => {
        this.newCheckName.set('');
        this.newCheckDesc.set('');
        this.isSavingCheck.set(false);
      },
      error: (err) => { this.newCheckError.set(err.error?.message || err.message || 'Failed to create'); this.isSavingCheck.set(false); }
    });
  }

  deleteCheck(id: number): void {
    if (!confirm('Delete this Check Definition? It will be removed from all tasks that use it.')) return;
    this.isDeletingCheckId.set(id);
    this.checkDefService.delete(id).subscribe({
      next: () => this.isDeletingCheckId.set(null),
      error: (err) => {
        this.roadmapService.setError(err);
        this.isDeletingCheckId.set(null);
      }
    });
  }

  startEditPriority(p: PriorityStage): void {
    this.editingTarget.set({
      kind: 'priorityStage',
      id: p.id,
      initialName: p.name,
      initialColor: p.color || '#88905D',
      initialDescription: p.description
    });
    this.inlineEditValue.set(p.name);
    this.inlineEditColor.set(p.color || '#88905D');
    this.inlineEditDescription.set(p.description || '');
    this.inlineEditError.set(null);
  }

  saveEditPriority(id: number): void {
    const val = this.inlineEditValue().trim();
    if (!val) {
      this.inlineEditError.set('Name is required');
      return;
    }

    this.roadmapService.updatePriorityStage(id, {
      name: val,
      color: this.inlineEditColor(),
      description: this.inlineEditDescription().trim() || null
    }).subscribe({
      next: () => this.cancelEdit(),
      error: () => {}
    });
  }

  deletePriority(id: number): void {
    if (confirm('Delete this priority tag? It will be unassigned from all associated steps.')) {
      this.roadmapService.deletePriorityStage(id).subscribe();
    }
  }

  confirmAddPriority(): void {
    const name = this.newPriorityName().trim();
    if (!name) {
      this.newPriorityError.set('Name is required');
      return;
    }

    this.roadmapService.createPriorityStage({
      name,
      color: this.newPriorityColor(),
      description: this.newPriorityDesc().trim() || null
    }).subscribe({
      next: () => {
        this.newPriorityName.set('');
        this.newPriorityColor.set('#88905D');
        this.newPriorityDesc.set('');
        this.newPriorityError.set(null);
      },
      error: () => {}
    });
  }

  // --- Inline Edit Helpers ---

  cancelEdit(): void {
    this.editingTarget.set(null);
    this.inlineEditValue.set('');
    this.inlineEditDescription.set('');
    this.inlineEditCode.set('');
    this.inlineEditLink.set('');
    this.inlineEditWeight.set(10);
    this.inlineEditError.set(null);
    this.cancelEditLevelWeight();
    this.cancelEditStageWeight();
    this.cancelEditTaskWeight();
  }

  onInlineKeydown(event: KeyboardEvent, onSave: () => void): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      onSave();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.cancelEdit();
    }
  }

  getPriorityColor(priorityStage: PriorityStage | null | undefined): string {
    return priorityStage?.color || 'transparent';
  }

  // --- Resource Modal Helpers ---

  openResourceModal(type: 'newLevel' | 'editLevel' | 'newStage' | 'editStage', title: string, currentUrl?: string | null): void {
    this.resourceModalTarget.set({ type, title });
    this.resourceModalUrl.set(currentUrl || '');
  }

  closeResourceModal(): void {
    this.resourceModalTarget.set(null);
    this.resourceModalUrl.set('');
  }

  saveResourceModal(): void {
    const target = this.resourceModalTarget();
    if (!target) return;
    const url = this.resourceModalUrl().trim();

    if (target.type === 'newLevel') {
      this.newLevelLink.set(url);
    } else if (target.type === 'editLevel') {
      this.inlineEditLink.set(url);
    } else if (target.type === 'newStage') {
      this.newStageLink.set(url);
    } else if (target.type === 'editStage') {
      this.inlineEditLink.set(url);
    }

    this.closeResourceModal();
  }

  clearResourceModal(): void {
    this.resourceModalUrl.set('');
    this.saveResourceModal();
  }

  // --- Compact Action Menu Helpers ---

  toggleActionMenu(key: string, event: MouseEvent): void {
    event.stopPropagation();
    this.openActionMenuKey.update(current => (current === key ? null : key));
  }

  closeActionMenu(): void {
    if (this.openActionMenuKey() !== null) {
      this.openActionMenuKey.set(null);
    }
  }

  /**
   * Smart Stage Display Optimization:
   * Returns true when a stage has no meaningful title (empty, null, or whitespace-only)
   * AND contains exactly one task, and is not currently being inline-edited.
   */
  isSimplifiedStage(stage: RoadmapStage): boolean {
    const hasEmptyTitle = !stage?.name || !stage.name.trim();
    const hasSingleTask = (stage?.tasks?.length ?? 0) === 1;
    const isEditingThisStage =
      this.editingTarget()?.kind === 'stage' && this.editingTarget()?.id === stage?.id;
    return hasEmptyTitle && hasSingleTask && !isEditingThisStage;
  }

  isLevelMenuOpen(level: Level): boolean {
    const key = this.openActionMenuKey();
    if (!key) return false;
    if (key === 'level-' + level.id) return true;
    return (level.stages || []).some(stage => this.isStageMenuOpen(stage));
  }

  isStageMenuOpen(stage: RoadmapStage): boolean {
    const key = this.openActionMenuKey();
    if (!key) return false;
    if (key === 'stage-' + stage.id) return true;
    return (stage.tasks || []).some(st => key === 'task-' + st.id);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.openActionMenuKey()) return;
    const target = event.target as HTMLElement | null;
    if (target && target.closest('.action-menu-container')) {
      return;
    }
    this.closeActionMenu();
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    this.closeActionMenu();
  }
}
