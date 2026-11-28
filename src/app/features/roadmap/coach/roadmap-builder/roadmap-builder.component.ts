import { Component, OnInit, HostListener, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  CdkDrag,
  CdkDragDrop,
  DragDropModule,
  moveItemInArray,
  transferArrayItem
} from '@angular/cdk/drag-drop';
import { RoadmapService } from '../../services/roadmap.service';
import { CheckDefinitionService } from '../../services/check-definition.service';
import {
  Level,
  Phase,
  Task,
  Subtask,
  PriorityTask,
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
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  roadmapService = inject(RoadmapService);
  checkDefService = inject(CheckDefinitionService);

  // Signals
  roadmap = this.roadmapService.roadmap;
  activeLevel = this.roadmapService.activeLevel;
  priorityTasks = this.roadmapService.priorityTasks;
  isLoading = this.roadmapService.isLoading;
  errorMessage = this.roadmapService.error;
  checkDefinitions = this.checkDefService.checkDefinitions;

  otherLevels = computed<Level[]>(() => {
    const active = this.activeLevel();
    const rm = this.roadmap();
    if (!active || !rm) return [];
    return rm.levels.filter(l => l.id !== active.id);
  });

  // Move Phase Modal State
  movingPhase = signal<Phase | null>(null);
  movePhaseTargetLevelId = signal<number | null>(null);

  // Dialog & Panels
  dialogMode = signal<DialogMode>(null);
  showPriorityPanel = signal(false);
  showChecksPanel = signal(false);
  showMovementColumn = signal(false);
  openActionMenuKey = signal<string | null>(null);

  // Inline Editing
  editingTarget = signal<EditTarget>(null);
  inlineEditValue = signal('');
  inlineEditDescription = signal('');
  inlineEditLink = signal('');
  inlineEditWeight = signal<number>(10);
  inlineEditColor = signal('#88905D');
  inlineEditError = signal<string | null>(null);

  // New Phase Inline Input
  isAddingPhase = signal(false);
  newPhaseName = signal('');
  newPhaseLink = signal('');
  newPhaseWeight = signal<number>(10);
  newPhaseError = signal<string | null>(null);

  // New Priority Task Inline Input
  newPriorityName = signal('');
  newPriorityColor = signal('#88905D');
  newPriorityDesc = signal('');
  newPriorityError = signal<string | null>(null);

  // Quick Edit Phase Weight Input
  editingWeightPhaseId = signal<number | null>(null);
  inlinePhaseWeightValue = signal<string>('10');
  inlinePhaseWeightError = signal<string | null>(null);
  private isSavingPhaseWeight = false;

  // Quick Edit Task Weight Input
  editingWeightTaskId = signal<number | null>(null);
  inlineTaskWeightValue = signal<string>('10');
  inlineTaskWeightError = signal<string | null>(null);
  private isSavingTaskWeight = false;

  // Quick Edit Subtask Weight Input
  editingWeightSubtaskId = signal<number | null>(null);
  inlineSubtaskWeightValue = signal<string>('1');
  inlineSubtaskWeightError = signal<string | null>(null);
  private isSavingSubtaskWeight = false;

  // Resource Link Modal State
  resourceModalTarget = signal<{
    type: 'newPhase' | 'editPhase';
    title: string;
  } | null>(null);
  resourceModalUrl = signal<string>('');

  // Checks Panel State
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

  // Drag Drop Connected List IDs (strictly isolated between Tasks and Subtasks)
  allPhaseDropListIds = computed(() => {
    const current = this.activeLevel();
    if (!current || !current.phases) return [];
    return current.phases.map(p => 'phase-tasks-' + p.id);
  });

  allTaskDropListIds = computed(() => {
    const current = this.activeLevel();
    if (!current || !current.phases) return [];
    return current.phases
      .flatMap(p => p.tasks || [])
      .filter(t => (t.subtasks?.length ?? 0) > 0 || (t.checks?.length ?? 0) === 0)
      .map(t => 'task-subtasks-' + t.id);
  });

  /** Any Task can accept a dragged Subtask (0-subtask Tasks convert automatically on the server). */
  canDropSubtaskIntoTask(_task: Task): (drag: CdkDrag<Subtask>) => boolean {
    return () => true;
  }

  // Computed Weight Percentages
  phaseWeightPercent(phase: Phase): string {
    const phases = this.activeLevel()?.phases || [];
    const getWeight = (p: Phase) => p.weight ?? 10;
    const total = phases.reduce((s, p) => s + getWeight(p), 0);
    if (!total) return '0';
    return ((getWeight(phase) / total) * 100).toFixed(0);
  }

  taskWeightPercent(task: Task, phase: Phase): string {
    const tasks = (phase.tasks || []).filter(t => t.active);
    if (!task.active) return '0';
    const getWeight = (t: Task) => t.weight ?? 10;
    const total = tasks.reduce((s, t) => s + getWeight(t), 0);
    if (!total) return '0';
    return ((getWeight(task) / total) * 100).toFixed(0);
  }

  subtaskWeightPercent(subtask: Subtask, task: Task): string {
    const subs = (task.subtasks || []).filter(s => s.active);
    if (!subtask.active) return '0';
    const getWeight = (s: Subtask) => s.weight ?? 1;
    const total = subs.reduce((s, st) => s + getWeight(st), 0);
    if (!total) return '0';
    return ((getWeight(subtask) / total) * 100).toFixed(0);
  }

  ngOnInit(): void {
    this.route.paramMap.subscribe(params => {
      const levelId = Number(params.get('levelId'));
      if (levelId) {
        this.roadmapService.loadLevel(levelId);
      }
    });
    if (!this.roadmap()) {
      this.roadmapService.loadRoadmap();
    }
    this.roadmapService.loadPriorityTasks();
    this.checkDefService.loadAll();
  }

  goBackToLevels(): void {
    this.router.navigate(['/coach/roadmap']);
  }

  dismissError(): void {
    this.roadmapService.clearError();
  }

  // --- Phase Operations ---

  openAddPhase(): void {
    this.isAddingPhase.set(true);
    this.newPhaseName.set('');
    this.newPhaseLink.set('');
    this.newPhaseWeight.set(10);
    this.newPhaseError.set(null);
  }

  cancelAddPhase(): void {
    this.isAddingPhase.set(false);
    this.newPhaseName.set('');
    this.newPhaseLink.set('');
    this.newPhaseWeight.set(10);
    this.newPhaseError.set(null);
  }

  confirmAddPhase(): void {
    const level = this.activeLevel();
    if (!level) return;
    const name = this.newPhaseName().trim();
    if (!name) {
      this.newPhaseError.set('Phase name is required');
      return;
    }
    const weight = Number(this.newPhaseWeight());
    if (isNaN(weight) || weight <= 0) {
      this.newPhaseError.set('Weight must be greater than zero');
      return;
    }

    this.roadmapService.createPhase({
      levelId: level.id,
      name,
      link: this.newPhaseLink().trim() || null,
      weight
    }).subscribe({
      next: () => this.cancelAddPhase(),
      error: () => {}
    });
  }

  startEditPhase(phase: Phase): void {
    this.editingTarget.set({
      kind: 'phase',
      id: phase.id,
      initialValue: phase.name,
      initialLink: phase.link,
      initialWeight: phase.weight
    });
    this.inlineEditValue.set(phase.name);
    this.inlineEditLink.set(phase.link || '');
    this.inlineEditWeight.set(phase.weight ?? 10);
    this.inlineEditError.set(null);
  }

  saveEditPhase(phase: Phase): void {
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

    this.roadmapService.updatePhase(phase.id, {
      levelId: phase.levelId,
      name: val,
      description: phase.description ?? null,
      link: this.inlineEditLink().trim() || '',
      weight
    }).subscribe({
      next: () => this.cancelEdit(),
      error: () => {}
    });
  }

  openMovePhaseModal(phase: Phase): void {
    const options = this.otherLevels();
    if (!options.length) return;
    this.movingPhase.set(phase);
    this.movePhaseTargetLevelId.set(options[0].id);
  }

  closeMovePhaseModal(): void {
    this.movingPhase.set(null);
    this.movePhaseTargetLevelId.set(null);
  }

  confirmMovePhase(): void {
    const phase = this.movingPhase();
    const targetLevelId = this.movePhaseTargetLevelId();
    if (!phase || !targetLevelId) return;

    this.roadmapService.updatePhase(phase.id, {
      levelId: Number(targetLevelId),
      name: phase.name,
      description: phase.description ?? null,
      link: phase.link ?? null,
      weight: phase.weight
    }).subscribe({
      next: () => this.closeMovePhaseModal(),
      error: () => {}
    });
  }

  deletePhase(id: number): void {
    if (confirm('Are you sure you want to delete this phase and all its tasks/subtasks? (Blocked if trainees have recorded progress.)')) {
      this.roadmapService.deletePhase(id).subscribe({ error: () => {} });
    }
  }

  movePhaseUp(index: number): void {
    if (index <= 0) return;
    this.reorderPhasesByIndex(index, index - 1);
  }

  movePhaseDown(index: number): void {
    const current = this.activeLevel();
    if (!current || index >= current.phases.length - 1) return;
    this.reorderPhasesByIndex(index, index + 1);
  }

  private reorderPhasesByIndex(fromIndex: number, toIndex: number): void {
    const current = this.activeLevel();
    if (!current) return;

    const previousPhases = [...current.phases];
    const newPhases = [...current.phases];
    const [moved] = newPhases.splice(fromIndex, 1);
    newPhases.splice(toIndex, 0, moved);

    const reordered = newPhases.map((p, idx) => ({ ...p, position: idx + 1 }));
    this.roadmapService.activeLevel.set({ ...current, phases: reordered });

    this.roadmapService.reorderPhases(current.id, reordered.map(p => ({ id: p.id, position: p.position }))).subscribe({
      error: () => this.roadmapService.activeLevel.set({ ...current, phases: previousPhases })
    });
  }

  startEditPhaseWeight(phase: Phase): void {
    this.closeOtherWeightEditors('phase');
    this.editingWeightPhaseId.set(phase.id);
    this.inlinePhaseWeightValue.set(String(phase.weight ?? 10));
    this.inlinePhaseWeightError.set(null);
    this.focusWeightInput();
  }

  cancelEditPhaseWeight(): void {
    this.editingWeightPhaseId.set(null);
    this.inlinePhaseWeightValue.set('10');
    this.inlinePhaseWeightError.set(null);
  }

  onPhaseWeightInput(value: string): void {
    this.inlinePhaseWeightValue.set(value);
    if (this.inlinePhaseWeightError()) this.inlinePhaseWeightError.set(null);
  }

  savePhaseWeight(phase: Phase): void {
    if (this.editingWeightPhaseId() !== phase.id || this.isSavingPhaseWeight) return;
    const raw = String(this.inlinePhaseWeightValue()).trim();
    const weight = Number(raw);
    if (!raw || isNaN(weight) || weight <= 0) {
      this.inlinePhaseWeightError.set('Weight must be > 0');
      return;
    }
    if (weight === (phase.weight ?? 10)) {
      this.cancelEditPhaseWeight();
      return;
    }

    this.isSavingPhaseWeight = true;
    this.roadmapService.updatePhaseWeight(phase.id, weight).subscribe({
      next: () => {
        this.isSavingPhaseWeight = false;
        if (this.editingWeightPhaseId() === phase.id) this.cancelEditPhaseWeight();
      },
      error: (err) => {
        this.isSavingPhaseWeight = false;
        this.inlinePhaseWeightError.set(err.error?.message || err.message || 'Failed to update weight');
      }
    });
  }

  // --- Task Operations ---

  openAddTaskDialog(phaseId: number): void {
    this.dialogMode.set({ kind: 'createTask', phaseId });
  }

  openEditTaskDialog(task: Task): void {
    this.dialogMode.set({ kind: 'editTask', task, phaseId: task.phaseId });
  }

  toggleTaskActive(task: Task): void {
    if (task.active) {
      this.roadmapService.deactivateTask(task.id).subscribe({ error: () => {} });
    } else {
      this.roadmapService.updateTask(task.id, {
        phaseId: task.phaseId,
        priorityId: task.priorityTask?.id ?? null,
        code: task.code ?? null,
        name: task.name,
        description: task.description ?? null,
        link: task.link ?? null,
        weight: task.weight,
        active: true
      }).subscribe({ error: () => {} });
    }
  }

  deleteTask(id: number): void {
    if (confirm('Are you sure you want to delete this task? (Blocked if trainees have recorded progress — deactivate instead.)')) {
      this.roadmapService.deleteTask(id).subscribe({ error: () => {} });
    }
  }

  startEditTaskWeight(task: Task): void {
    this.closeOtherWeightEditors('task');
    this.editingWeightTaskId.set(task.id);
    this.inlineTaskWeightValue.set(String(task.weight ?? 10));
    this.inlineTaskWeightError.set(null);
    this.focusWeightInput();
  }

  cancelEditTaskWeight(): void {
    this.editingWeightTaskId.set(null);
    this.inlineTaskWeightValue.set('10');
    this.inlineTaskWeightError.set(null);
  }

  onTaskWeightInput(value: string): void {
    this.inlineTaskWeightValue.set(value);
    if (this.inlineTaskWeightError()) this.inlineTaskWeightError.set(null);
  }

  saveTaskWeight(task: Task): void {
    if (this.editingWeightTaskId() !== task.id || this.isSavingTaskWeight) return;
    const raw = String(this.inlineTaskWeightValue()).trim();
    const weight = Number(raw);
    if (!raw || isNaN(weight) || weight <= 0) {
      this.inlineTaskWeightError.set('Weight must be > 0');
      return;
    }
    if (weight === (task.weight ?? 10)) {
      this.cancelEditTaskWeight();
      return;
    }

    this.isSavingTaskWeight = true;
    this.roadmapService.updateTaskWeight(task.id, weight).subscribe({
      next: () => {
        this.isSavingTaskWeight = false;
        if (this.editingWeightTaskId() === task.id) this.cancelEditTaskWeight();
      },
      error: (err) => {
        this.isSavingTaskWeight = false;
        this.inlineTaskWeightError.set(err.error?.message || err.message || 'Failed to update weight');
      }
    });
  }

  onPriorityTaskChange(task: Task, newPriorityId: number | null): void {
    const priorityId = (newPriorityId !== null && newPriorityId !== undefined && (newPriorityId as unknown) !== '')
      ? Number(newPriorityId)
      : null;

    this.roadmapService.updateTask(task.id, {
      phaseId: task.phaseId,
      priorityId,
      code: task.code ?? null,
      name: task.name,
      description: task.description ?? null,
      link: task.link ?? null,
      weight: task.weight,
      active: task.active
    }).subscribe({ error: () => {} });
  }

  moveTaskUp(phase: Phase, index: number): void {
    if (index <= 0) return;
    this.reorderTasksByIndex(phase, index, index - 1);
  }

  moveTaskDown(phase: Phase, index: number): void {
    if (!phase.tasks || index >= phase.tasks.length - 1) return;
    this.reorderTasksByIndex(phase, index, index + 1);
  }

  private reorderTasksByIndex(phase: Phase, fromIndex: number, toIndex: number): void {
    const current = this.activeLevel();
    if (!current) return;

    const previousTasks = [...phase.tasks];
    const newTasks = [...phase.tasks];
    const [moved] = newTasks.splice(fromIndex, 1);
    newTasks.splice(toIndex, 0, moved);

    const reordered = newTasks.map((t, idx) => ({ ...t, position: idx + 1 }));
    this.roadmapService.activeLevel.set({
      ...current,
      phases: current.phases.map(p => p.id === phase.id ? { ...p, tasks: reordered } : p)
    });

    this.roadmapService.reorderTasks(reordered.map(t => ({ id: t.id, position: t.position }))).subscribe({
      error: () => {
        this.roadmapService.activeLevel.set({
          ...current,
          phases: current.phases.map(p => p.id === phase.id ? { ...p, tasks: previousTasks } : p)
        });
      }
    });
  }

  onTaskDrop(event: CdkDragDrop<Task[]>, targetPhase: Phase): void {
    const current = this.activeLevel();
    if (!current) return;

    if (event.previousContainer === event.container) {
      if (event.previousIndex === event.currentIndex) return;
      const updatedTasks = [...targetPhase.tasks];
      moveItemInArray(updatedTasks, event.previousIndex, event.currentIndex);
      const reordered = updatedTasks.map((t, idx) => ({ ...t, position: idx + 1 }));

      this.roadmapService.activeLevel.set({
        ...current,
        phases: current.phases.map(p => p.id === targetPhase.id ? { ...p, tasks: reordered } : p)
      });

      this.roadmapService.reorderTasks(reordered.map(t => ({ id: t.id, position: t.position }))).subscribe({
        error: () => this.roadmapService.loadLevel(current.id)
      });
    } else {
      const sourcePhaseId = Number(event.previousContainer.id.replace('phase-tasks-', ''));
      const sourcePhase = current.phases.find(p => p.id === sourcePhaseId);
      if (!sourcePhase) return;

      const sourceTasks = [...sourcePhase.tasks];
      const targetTasks = [...targetPhase.tasks];
      const draggedTask = sourceTasks[event.previousIndex];

      transferArrayItem(sourceTasks, targetTasks, event.previousIndex, event.currentIndex);

      const reorderedSource = sourceTasks.map((t, idx) => ({ ...t, position: idx + 1 }));
      const reorderedTarget = targetTasks.map((t, idx) => ({ ...t, phaseId: targetPhase.id, position: idx + 1 }));

      this.roadmapService.activeLevel.set({
        ...current,
        phases: current.phases.map(p => {
          if (p.id === sourcePhase.id) return { ...p, tasks: reorderedSource };
          if (p.id === targetPhase.id) return { ...p, tasks: reorderedTarget };
          return p;
        })
      });

      this.roadmapService.updateTask(draggedTask.id, {
        phaseId: targetPhase.id,
        priorityId: draggedTask.priorityTask?.id ?? null,
        code: draggedTask.code ?? null,
        name: draggedTask.name,
        description: draggedTask.description ?? null,
        link: draggedTask.link ?? null,
        weight: draggedTask.weight,
        position: event.currentIndex + 1,
        active: draggedTask.active
      }).subscribe({
        next: () => {
          if (reorderedTarget.length > 1) {
            this.roadmapService.reorderTasks(reorderedTarget.map(t => ({ id: t.id, position: t.position }))).subscribe();
          }
          if (reorderedSource.length > 0) {
            this.roadmapService.reorderTasks(reorderedSource.map(t => ({ id: t.id, position: t.position }))).subscribe();
          }
        },
        error: () => this.roadmapService.loadLevel(current.id)
      });
    }
  }

  // --- Subtask Operations ---

  openAddSubtaskDialog(task: Task): void {
    this.dialogMode.set({ kind: 'createSubtask', taskId: task.id, parentTask: task });
  }

  openEditSubtaskDialog(subtask: Subtask, taskId: number): void {
    this.dialogMode.set({ kind: 'editSubtask', subtask, taskId });
  }

  toggleSubtaskActive(subtask: Subtask): void {
    if (subtask.active) {
      this.roadmapService.deactivateSubtask(subtask.id).subscribe({ error: () => {} });
    } else {
      this.roadmapService.updateSubtask(subtask.id, {
        code: subtask.code ?? null,
        title: subtask.title,
        description: subtask.description ?? null,
        link: subtask.link ?? null,
        weight: subtask.weight,
        active: true
      }).subscribe({ error: () => {} });
    }
  }

  deleteSubtask(taskId: number, subtaskId: number): void {
    if (confirm('Are you sure you want to delete this subtask? (Blocked if trainees have recorded progress — deactivate instead.)')) {
      this.roadmapService.deleteSubtask(taskId, subtaskId).subscribe({ error: () => {} });
    }
  }

  toggleMainSubtask(taskId: number, subtask: Subtask): void {
    if (subtask.isMain) {
      this.roadmapService.removeMainSubtask(taskId).subscribe({ error: () => {} });
    } else {
      this.roadmapService.setMainSubtask(taskId, subtask.id).subscribe({ error: () => {} });
    }
  }

  moveSubtaskUp(task: Task, index: number): void {
    if (index <= 0) return;
    this.reorderSubtasksByIndex(task, index, index - 1);
  }

  moveSubtaskDown(task: Task, index: number): void {
    if (!task.subtasks || index >= task.subtasks.length - 1) return;
    this.reorderSubtasksByIndex(task, index, index + 1);
  }

  private reorderSubtasksByIndex(task: Task, fromIndex: number, toIndex: number): void {
    const current = this.activeLevel();
    if (!current) return;

    const previousSubs = [...task.subtasks];
    const newSubs = [...task.subtasks];
    const [moved] = newSubs.splice(fromIndex, 1);
    newSubs.splice(toIndex, 0, moved);

    const reordered = newSubs.map((s, idx) => ({ ...s, position: idx + 1 }));
    this.roadmapService.activeLevel.set({
      ...current,
      phases: current.phases.map(p => ({
        ...p,
        tasks: p.tasks.map(t => t.id === task.id ? { ...t, subtasks: reordered } : t)
      }))
    });

    this.roadmapService.reorderSubtasks(task.id, reordered.map(s => ({ subtaskId: s.id, position: s.position }))).subscribe({
      error: () => {
        this.roadmapService.activeLevel.set({
          ...current,
          phases: current.phases.map(p => ({
            ...p,
            tasks: p.tasks.map(t => t.id === task.id ? { ...t, subtasks: previousSubs } : t)
          }))
        });
      }
    });
  }

  startEditSubtaskWeight(subtask: Subtask): void {
    this.closeOtherWeightEditors('subtask');
    this.editingWeightSubtaskId.set(subtask.id);
    this.inlineSubtaskWeightValue.set(String(subtask.weight ?? 1));
    this.inlineSubtaskWeightError.set(null);
    this.focusWeightInput();
  }

  cancelEditSubtaskWeight(): void {
    this.editingWeightSubtaskId.set(null);
    this.inlineSubtaskWeightValue.set('1');
    this.inlineSubtaskWeightError.set(null);
  }

  onSubtaskWeightInput(value: string): void {
    this.inlineSubtaskWeightValue.set(value);
    if (this.inlineSubtaskWeightError()) this.inlineSubtaskWeightError.set(null);
  }

  saveSubtaskWeight(subtask: Subtask): void {
    if (this.editingWeightSubtaskId() !== subtask.id || this.isSavingSubtaskWeight) return;
    const raw = String(this.inlineSubtaskWeightValue()).trim();
    const weight = Number(raw);
    if (!raw || isNaN(weight) || weight <= 0) {
      this.inlineSubtaskWeightError.set('Weight must be > 0');
      return;
    }
    if (weight === (subtask.weight ?? 1)) {
      this.cancelEditSubtaskWeight();
      return;
    }

    this.isSavingSubtaskWeight = true;
    this.roadmapService.updateSubtaskWeight(subtask.id, weight).subscribe({
      next: () => {
        this.isSavingSubtaskWeight = false;
        if (this.editingWeightSubtaskId() === subtask.id) this.cancelEditSubtaskWeight();
      },
      error: (err) => {
        this.isSavingSubtaskWeight = false;
        this.inlineSubtaskWeightError.set(err.error?.message || err.message || 'Failed to update weight');
      }
    });
  }

  onSubtaskDrop(event: CdkDragDrop<Subtask[]>, targetTask: Task): void {
    const current = this.activeLevel();
    if (!current) return;

    if (event.previousContainer === event.container) {
      if (event.previousIndex === event.currentIndex) return;

      const updatedSubs = [...targetTask.subtasks];
      moveItemInArray(updatedSubs, event.previousIndex, event.currentIndex);
      const reordered = updatedSubs.map((s, idx) => ({ ...s, position: idx + 1 }));

      this.roadmapService.activeLevel.set({
        ...current,
        phases: current.phases.map(p => ({
          ...p,
          tasks: p.tasks.map(t => t.id === targetTask.id ? { ...t, subtasks: reordered } : t)
        }))
      });

      this.roadmapService.reorderSubtasks(
        targetTask.id,
        reordered.map(s => ({ subtaskId: s.id, position: s.position }))
      ).subscribe({
        error: () => this.roadmapService.loadLevel(current.id)
      });
    } else {
      const sourceTaskId = Number(event.previousContainer.id.replace('task-subtasks-', ''));
      const draggedItem = event.previousContainer.data[event.previousIndex];
      const targetWasEmpty = (targetTask.subtasks?.length ?? 0) === 0;

      const sourceSubs = [...event.previousContainer.data];
      const targetSubs = [...targetTask.subtasks];
      transferArrayItem(sourceSubs, targetSubs, event.previousIndex, event.currentIndex);

      const reorderedSource = sourceSubs.map((s, idx) => ({ ...s, position: idx + 1 }));
      const reorderedTarget = targetSubs.map((s, idx) => ({
        ...s,
        taskId: targetTask.id,
        position: idx + 1,
        isMain: s.id === draggedItem.id ? false : s.isMain
      }));

      // If target was empty, let moveSubtask hydrate the converted target (Main Subtask #1 + moved Subtask #2)
      if (!targetWasEmpty) {
        this.roadmapService.activeLevel.set({
          ...current,
          phases: current.phases.map(p => ({
            ...p,
            tasks: p.tasks.map(t => {
              if (t.id === sourceTaskId) return { ...t, hasSubtasks: reorderedSource.length > 0, subtasks: reorderedSource };
              if (t.id === targetTask.id) return { ...t, hasSubtasks: true, subtasks: reorderedTarget };
              return t;
            })
          }))
        });
      }

      this.roadmapService.moveSubtask(sourceTaskId, draggedItem.id, {
        targetTaskId: targetTask.id,
        targetPosition: targetWasEmpty ? 2 : event.currentIndex + 1
      }).subscribe({
        next: () => {
          if (!targetWasEmpty && reorderedTarget.length > 1) {
            this.roadmapService.reorderSubtasks(
              targetTask.id,
              reorderedTarget.map(s => ({ subtaskId: s.id, position: s.position }))
            ).subscribe();
          }
          if (reorderedSource.length > 0) {
            this.roadmapService.reorderSubtasks(
              sourceTaskId,
              reorderedSource.map(s => ({ subtaskId: s.id, position: s.position }))
            ).subscribe();
          }
        },
        error: () => this.roadmapService.loadLevel(current.id)
      });
    }
  }

  // --- Movement Column & Side Panels ---

  toggleMovementColumn(): void {
    this.showMovementColumn.update(v => !v);
  }

  togglePriorityPanel(): void {
    this.showChecksPanel.set(false);
    this.showPriorityPanel.update(v => !v);
  }

  closePriorityPanel(): void {
    this.showPriorityPanel.set(false);
  }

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
    if (!confirm('Delete this Check Definition? This is only allowed if it is not assigned to any tasks/subtasks and has no recorded trainee progress.')) return;
    this.isDeletingCheckId.set(id);
    this.checkDefService.delete(id).subscribe({
      next: () => this.isDeletingCheckId.set(null),
      error: (err) => {
        this.roadmapService.setError(err);
        this.isDeletingCheckId.set(null);
      }
    });
  }

  startEditPriority(p: PriorityTask): void {
    this.editingTarget.set({
      kind: 'priorityTask',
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

    this.roadmapService.updatePriorityTask(id, {
      name: val,
      color: this.inlineEditColor(),
      description: this.inlineEditDescription().trim() || null
    }).subscribe({
      next: () => this.cancelEdit(),
      error: () => {}
    });
  }

  deletePriority(id: number): void {
    if (confirm('Delete this priority tag? It will be unassigned from all associated tasks.')) {
      this.roadmapService.deletePriorityTask(id).subscribe({ error: () => {} });
    }
  }

  confirmAddPriority(): void {
    const name = this.newPriorityName().trim();
    if (!name) {
      this.newPriorityError.set('Name is required');
      return;
    }

    this.roadmapService.createPriorityTask({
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

  // --- Shared Helpers ---

  private closeOtherWeightEditors(keep: 'phase' | 'task' | 'subtask'): void {
    if (keep !== 'phase' && !this.isSavingPhaseWeight) this.cancelEditPhaseWeight();
    if (keep !== 'task' && !this.isSavingTaskWeight) this.cancelEditTaskWeight();
    if (keep !== 'subtask' && !this.isSavingSubtaskWeight) this.cancelEditSubtaskWeight();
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

  cancelEdit(): void {
    this.editingTarget.set(null);
    this.inlineEditValue.set('');
    this.inlineEditDescription.set('');
    this.inlineEditLink.set('');
    this.inlineEditWeight.set(10);
    this.inlineEditError.set(null);
    this.cancelEditPhaseWeight();
    this.cancelEditTaskWeight();
    this.cancelEditSubtaskWeight();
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

  getPriorityColor(priorityTask: PriorityTask | null | undefined): string {
    return priorityTask?.color || 'transparent';
  }

  openResourceModal(type: 'newPhase' | 'editPhase', title: string, currentUrl?: string | null): void {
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
    if (target.type === 'newPhase') {
      this.newPhaseLink.set(url);
    } else {
      this.inlineEditLink.set(url);
    }
    this.closeResourceModal();
  }

  clearResourceModal(): void {
    this.resourceModalUrl.set('');
    this.saveResourceModal();
  }

  toggleActionMenu(key: string, event: MouseEvent): void {
    event.stopPropagation();
    this.openActionMenuKey.update(current => (current === key ? null : key));
  }

  closeActionMenu(): void {
    if (this.openActionMenuKey() !== null) {
      this.openActionMenuKey.set(null);
    }
  }

  isPhaseMenuOpen(phase: Phase): boolean {
    const key = this.openActionMenuKey();
    if (!key) return false;
    if (key === 'phase-' + phase.id) return true;
    return (phase.tasks || []).some(t => this.isTaskMenuOpen(t));
  }

  isTaskMenuOpen(task: Task): boolean {
    const key = this.openActionMenuKey();
    if (!key) return false;
    if (key === 'task-' + task.id) return true;
    return (task.subtasks || []).some(s => key === 'subtask-' + s.id);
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
