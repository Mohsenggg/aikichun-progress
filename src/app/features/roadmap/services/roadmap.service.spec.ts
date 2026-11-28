import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { RoadmapService } from './roadmap.service';
import { Level, Roadmap } from '../models/roadmap.models';

describe('RoadmapService (Step 2 Levels + 0-subtask Task to Container conversion)', () => {
  let service: RoadmapService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        RoadmapService
      ]
    });
    service = TestBed.inject(RoadmapService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('hydrates converted Task with preserved Main Subtask #1 and newly added Subtask #2 inside activeLevel', () => {
    const level: Level = {
      id: 1,
      roadmapId: 1,
      roadmapName: 'Curriculum',
      name: 'Level 1',
      weight: 100,
      position: 1,
      phases: [
        {
          id: 10,
          levelId: 1,
          name: 'Phase 1',
          weight: 10,
          position: 1,
          tasks: [
            {
              id: 100,
              phaseId: 10,
              code: 'T-01',
              name: 'Ukemi',
              description: 'Original desc',
              weight: 10,
              position: 1,
              active: true,
              hasSubtasks: false,
              priorityTask: null,
              checks: [{ id: 1, name: 'Form' }],
              subtasks: []
            }
          ]
        }
      ]
    };

    service.activeLevel.set(level);

    let receivedId: number | undefined;
    service.createSubtask(100, { title: 'Back Roll', weight: 5, isMain: false }).subscribe(sub => {
      receivedId = sub.id;
    });

    const postReq = httpMock.expectOne(r => r.url.endsWith('/coach/tasks/100/subtasks') && r.method === 'POST');
    postReq.flush({
      id: 202,
      taskId: 100,
      title: 'Back Roll',
      weight: 5,
      position: 2,
      isMain: false,
      active: true,
      checks: []
    });

    const hydrateReq = httpMock.expectOne(r => r.url.endsWith('/coach/tasks/100') && r.method === 'GET');
    hydrateReq.flush({
      id: 100,
      phaseId: 10,
      code: 'T-01',
      name: 'Ukemi',
      description: 'Original desc',
      weight: 10,
      position: 1,
      active: true,
      hasSubtasks: true,
      priorityTask: null,
      checks: [],
      subtasks: [
        {
          id: 201,
          taskId: 100,
          code: 'T-01',
          title: 'Ukemi',
          description: 'Original desc',
          weight: 10,
          position: 1,
          isMain: true,
          active: true,
          checks: [{ id: 1, name: 'Form' }]
        },
        {
          id: 202,
          taskId: 100,
          title: 'Back Roll',
          weight: 5,
          position: 2,
          isMain: false,
          active: true,
          checks: []
        }
      ]
    });

    expect(receivedId).toBe(202);
    const updatedTask = service.activeLevel()!.phases[0].tasks[0];
    expect(updatedTask.hasSubtasks).toBeTrue();
    expect(updatedTask.checks.length).toBe(0);
    expect(updatedTask.subtasks.length).toBe(2);
    expect(updatedTask.subtasks[0].title).toBe('Ukemi');
    expect(updatedTask.subtasks[0].isMain).toBeTrue();
    expect(updatedTask.subtasks[0].checks.length).toBe(1);
    expect(updatedTask.subtasks[1].title).toBe('Back Roll');
    expect(updatedTask.subtasks[1].isMain).toBeFalse();
  });

  it('appends directly without extra GET when Task already has subtasks', () => {
    const initial: Roadmap = {
      id: 1,
      name: 'Curriculum',
      isActive: true,
      levels: [
        {
          id: 1,
          roadmapId: 1,
          name: 'Level 1',
          weight: 100,
          position: 1,
          phases: [
            {
              id: 10,
              levelId: 1,
              name: 'Phase 1',
              weight: 10,
              position: 1,
              tasks: [
                {
                  id: 100,
                  phaseId: 10,
                  name: 'Ukemi',
                  weight: 10,
                  position: 1,
                  active: true,
                  hasSubtasks: true,
                  priorityTask: null,
                  checks: [],
                  subtasks: [
                    {
                      id: 201,
                      taskId: 100,
                      title: 'Ukemi',
                      weight: 10,
                      position: 1,
                      isMain: true,
                      active: true,
                      checks: []
                    },
                    {
                      id: 202,
                      taskId: 100,
                      title: 'Back Roll',
                      weight: 5,
                      position: 2,
                      isMain: false,
                      active: true,
                      checks: []
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    };

    service.roadmap.set(initial);

    service.createSubtask(100, { title: 'Breakfall', weight: 5, isMain: false }).subscribe();

    const postReq = httpMock.expectOne(r => r.url.endsWith('/coach/tasks/100/subtasks') && r.method === 'POST');
    postReq.flush({
      id: 203,
      taskId: 100,
      title: 'Breakfall',
      weight: 5,
      position: 3,
      isMain: false,
      active: true,
      checks: []
    });

    const updatedTask = service.roadmap()!.levels[0].phases[0].tasks[0];
    expect(updatedTask.subtasks.length).toBe(3);
    expect(updatedTask.subtasks[0].isMain).toBeTrue();
    expect(updatedTask.subtasks[2].title).toBe('Breakfall');
  });

  it('loads a single Level via loadLevel, creates Level, and deletes Level', () => {
    service.roadmap.set({
      id: 1,
      name: 'Curriculum',
      isActive: true,
      levels: []
    });

    service.createLevel({ name: 'Level 1', weight: 40 }).subscribe();
    const createReq = httpMock.expectOne(r => r.url.endsWith('/coach/levels') && r.method === 'POST');
    createReq.flush({
      id: 1,
      roadmapId: 1,
      name: 'Level 1',
      weight: 40,
      position: 1,
      phasesCount: 0,
      tasksCount: 0,
      phases: []
    });
    expect(service.roadmap()!.levels.length).toBe(1);

    service.loadLevel(1);
    const loadReq = httpMock.expectOne(r => r.url.endsWith('/coach/levels/1?includeInactive=true') && r.method === 'GET');
    loadReq.flush({
      id: 1,
      roadmapId: 1,
      roadmapName: 'Curriculum',
      name: 'Level 1',
      weight: 40,
      position: 1,
      phases: []
    });
    expect(service.activeLevel()!.id).toBe(1);

    service.deleteLevel(1).subscribe();
    const delReq = httpMock.expectOne(r => r.url.endsWith('/coach/levels/1') && r.method === 'DELETE');
    delReq.flush(null);
    expect(service.roadmap()!.levels.length).toBe(0);
    expect(service.activeLevel()).toBeNull();
  });
});
