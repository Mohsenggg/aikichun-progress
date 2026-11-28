import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { RoadmapService } from '../../services/roadmap.service';
import { Level, EditTarget } from '../../models/roadmap.models';
import { AccessMode } from '../../models/trainee.models';

@Component({
  selector: 'app-roadmap-levels',
  standalone: true,
  imports: [CommonModule, FormsModule, DragDropModule],
  templateUrl: './roadmap-levels.component.html',
  styleUrl: './roadmap-levels.component.css'
})
export class RoadmapLevelsComponent implements OnInit {
  private router = inject(Router);
  roadmapService = inject(RoadmapService);

  roadmap = this.roadmapService.roadmap;
  isLoading = this.roadmapService.isLoading;
  errorMessage = this.roadmapService.error;

  // Roadmap editing
  isEditingRoadmap = signal(false);
  editRoadmapName = signal('');
  editRoadmapDescription = signal('');
  editRoadmapAccessMode = signal<AccessMode>('OPEN');
  roadmapEditError = signal<string | null>(null);
  isSavingRoadmap = signal(false);

  // New Level inline form
  isAddingLevel = signal(false);
  newLevelName = signal('');
  newLevelDescription = signal('');
  newLevelLink = signal('');
  newLevelWeight = signal<number>(10);
  newLevelError = signal<string | null>(null);
  isSavingNewLevel = signal(false);

  // Inline Edit Level
  editingTarget = signal<EditTarget>(null);
  inlineEditName = signal('');
  inlineEditDescription = signal('');
  inlineEditLink = signal('');
  inlineEditWeight = signal<number>(10);
  inlineEditError = signal<string | null>(null);

  // Quick Weight Edit
  editingWeightLevelId = signal<number | null>(null);
  inlineWeightValue = signal<string>('10');
  inlineWeightError = signal<string | null>(null);
  private isSavingWeight = false;

  ngOnInit(): void {
    this.roadmapService.loadRoadmap();
  }

  dismissError(): void {
    this.roadmapService.clearError();
  }

  levelWeightPercent(level: Level): string {
    const levels = this.roadmap()?.levels || [];
    const getWeight = (l: Level) => l.weight ?? 10;
    const total = levels.reduce((sum, l) => sum + getWeight(l), 0);
    if (!total) return '0';
    return ((getWeight(level) / total) * 100).toFixed(0);
  }

  // --- Roadmap Metadata & Access Mode ---

  startEditRoadmap(): void {
    const rm = this.roadmap();
    if (!rm) return;
    this.isEditingRoadmap.set(true);
    this.editRoadmapName.set(rm.name);
    this.editRoadmapDescription.set(rm.description || '');
    this.editRoadmapAccessMode.set(rm.accessMode ?? 'OPEN');
    this.roadmapEditError.set(null);
  }

  cancelEditRoadmap(): void {
    this.isEditingRoadmap.set(false);
    this.roadmapEditError.set(null);
  }

  saveRoadmap(): void {
    const rm = this.roadmap();
    if (!rm) return;
    const name = this.editRoadmapName().trim();
    if (!name) {
      this.roadmapEditError.set('Roadmap name is required');
      return;
    }

    this.isSavingRoadmap.set(true);
    this.roadmapService.updateRoadmap(rm.id, {
      name,
      description: this.editRoadmapDescription().trim() || null,
      isActive: rm.isActive,
      accessMode: this.editRoadmapAccessMode()
    }).subscribe({
      next: () => {
        this.isSavingRoadmap.set(false);
        this.isEditingRoadmap.set(false);
      },
      error: () => {
        this.isSavingRoadmap.set(false);
      }
    });
  }

  toggleAccessModeQuick(): void {
    const rm = this.roadmap();
    if (!rm) return;
    const nextMode: AccessMode = rm.accessMode === 'PROGRESSIVE' ? 'OPEN' : 'PROGRESSIVE';
    this.roadmapService.updateRoadmap(rm.id, {
      name: rm.name,
      description: rm.description ?? null,
      isActive: rm.isActive,
      accessMode: nextMode
    }).subscribe({ error: () => {} });
  }

  // --- Level CRUD & Navigation ---

  openLevelBuilder(level: Level): void {
    if (this.editingTarget()?.kind === 'level' && this.editingTarget()?.id === level.id) {
      return;
    }
    this.router.navigate(['/coach/roadmap/level', level.id]);
  }

  openAddLevel(): void {
    this.isAddingLevel.set(true);
    this.newLevelName.set('');
    this.newLevelDescription.set('');
    this.newLevelLink.set('');
    this.newLevelWeight.set(10);
    this.newLevelError.set(null);
  }

  cancelAddLevel(): void {
    this.isAddingLevel.set(false);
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

    this.isSavingNewLevel.set(true);
    this.roadmapService.createLevel({
      name,
      description: this.newLevelDescription().trim() || null,
      link: this.newLevelLink().trim() || null,
      weight
    }).subscribe({
      next: () => {
        this.isSavingNewLevel.set(false);
        this.cancelAddLevel();
      },
      error: () => {
        this.isSavingNewLevel.set(false);
      }
    });
  }

  startEditLevel(level: Level, event: MouseEvent): void {
    event.stopPropagation();
    this.editingTarget.set({
      kind: 'level',
      id: level.id,
      initialValue: level.name,
      initialDescription: level.description,
      initialLink: level.link,
      initialWeight: level.weight
    });
    this.inlineEditName.set(level.name);
    this.inlineEditDescription.set(level.description || '');
    this.inlineEditLink.set(level.link || '');
    this.inlineEditWeight.set(level.weight ?? 10);
    this.inlineEditError.set(null);
  }

  cancelEditLevel(): void {
    this.editingTarget.set(null);
    this.inlineEditError.set(null);
  }

  saveEditLevel(level: Level): void {
    const name = this.inlineEditName().trim();
    if (!name) {
      this.inlineEditError.set('Level name is required');
      return;
    }
    const weight = Number(this.inlineEditWeight());
    if (isNaN(weight) || weight <= 0) {
      this.inlineEditError.set('Weight must be greater than zero');
      return;
    }

    this.roadmapService.updateLevel(level.id, {
      name,
      description: this.inlineEditDescription().trim() || '',
      link: this.inlineEditLink().trim() || '',
      weight
    }).subscribe({
      next: () => this.cancelEditLevel(),
      error: () => {}
    });
  }

  deleteLevel(level: Level, event: MouseEvent): void {
    event.stopPropagation();
    if (confirm(`Delete "${level.name}" and all its phases/tasks? (Blocked if trainees have recorded progress.)`)) {
      this.roadmapService.deleteLevel(level.id).subscribe({ error: () => {} });
    }
  }

  // --- Quick Weight Edit ---

  startEditWeight(level: Level, event: MouseEvent): void {
    event.stopPropagation();
    this.editingWeightLevelId.set(level.id);
    this.inlineWeightValue.set(String(level.weight ?? 10));
    this.inlineWeightError.set(null);
  }

  cancelEditWeight(): void {
    this.editingWeightLevelId.set(null);
    this.inlineWeightError.set(null);
  }

  saveLevelWeight(level: Level): void {
    if (this.editingWeightLevelId() !== level.id || this.isSavingWeight) return;
    const raw = String(this.inlineWeightValue()).trim();
    const weight = Number(raw);
    if (!raw || isNaN(weight) || weight <= 0) {
      this.inlineWeightError.set('Weight must be > 0');
      return;
    }
    if (weight === (level.weight ?? 10)) {
      this.cancelEditWeight();
      return;
    }

    this.isSavingWeight = true;
    this.roadmapService.updateLevelWeight(level.id, weight).subscribe({
      next: () => {
        this.isSavingWeight = false;
        if (this.editingWeightLevelId() === level.id) this.cancelEditWeight();
      },
      error: (err) => {
        this.isSavingWeight = false;
        this.inlineWeightError.set(err.error?.message || err.message || 'Failed to update weight');
      }
    });
  }

  onWeightKeydown(event: KeyboardEvent, level: Level): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.saveLevelWeight(level);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.cancelEditWeight();
    }
  }

  // --- Reordering ---

  moveLevelUp(index: number, event: MouseEvent): void {
    event.stopPropagation();
    if (index <= 0) return;
    this.reorderLevelsByIndex(index, index - 1);
  }

  moveLevelDown(index: number, event: MouseEvent): void {
    event.stopPropagation();
    const rm = this.roadmap();
    if (!rm || index >= rm.levels.length - 1) return;
    this.reorderLevelsByIndex(index, index + 1);
  }

  onLevelDrop(event: CdkDragDrop<Level[]>): void {
    if (event.previousIndex === event.currentIndex) return;
    this.reorderLevelsByIndex(event.previousIndex, event.currentIndex);
  }

  private reorderLevelsByIndex(fromIndex: number, toIndex: number): void {
    const current = this.roadmap();
    if (!current) return;

    const previous = [...current.levels];
    const next = [...current.levels];
    moveItemInArray(next, fromIndex, toIndex);

    const reordered = next.map((lvl, idx) => ({ ...lvl, position: idx + 1 }));
    this.roadmapService.roadmap.set({ ...current, levels: reordered });

    this.roadmapService.reorderLevels(reordered.map(l => ({ id: l.id, position: l.position }))).subscribe({
      error: () => this.roadmapService.roadmap.set({ ...current, levels: previous })
    });
  }
}
