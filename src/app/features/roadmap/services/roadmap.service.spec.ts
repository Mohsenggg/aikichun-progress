import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { RoadmapService } from './roadmap.service';
import { Roadmap } from '../models/roadmap.models';

describe('RoadmapService (0-subtask Task to Container conversion)', () => {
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

  it('hydrates converted Task with preserved Main Subtask #1 and newly added Subtask #2 when adding first Subtask', () => {
    const initial: Roadmap = {
      id: 1,
      name: 'Curriculum',
      isActive: true,
      phases: [
        {
          id: 10,
          roadmapId: 1,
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

    service.roadmap.set(initial);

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
    const updatedTask = service.roadmap()!.phases[0].tasks[0];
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
      phases: [
        {
          id: 10,
          roadmapId: 1,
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

    const updatedTask = service.roadmap()!.phases[0].tasks[0];
    expect(updatedTask.subtasks.length).toBe(3);
    expect(updatedTask.subtasks[0].isMain).toBeTrue();
    expect(updatedTask.subtasks[2].title).toBe('Breakfall');
  });
});
