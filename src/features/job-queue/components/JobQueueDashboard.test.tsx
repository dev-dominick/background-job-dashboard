// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JobQueueDashboard } from "./JobQueueDashboard";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

class MockEventSource {
  static instances: MockEventSource[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    MockEventSource.instances.push(this);
  }
  close() {}
}
vi.stubGlobal("EventSource", MockEventSource);

function jobsResponse(jobs: unknown[] = [], stats = { pending: 0, running: 0, completed: 0, failed: 0, dead: 0 }) {
  return { ok: true, json: async () => ({ jobs, stats }) } as Response;
}

function workersResponse(workers: unknown[] = []) {
  return { ok: true, json: async () => ({ workers }) } as Response;
}

beforeEach(() => {
  fetchMock.mockReset();
  MockEventSource.instances = [];
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/workers")) return workersResponse([]);
    return jobsResponse();
  });
});

afterEach(cleanup);

describe("JobQueueDashboard", () => {
  it("renders persisted empty state and standalone worker status", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes("/workers")) {
        return workersResponse([{
          id: "worker-1",
          name: "local-worker",
          status: "idle",
          concurrency: 2,
          lastHeartbeatAt: new Date(),
          startedAt: new Date(),
          stoppedAt: null,
          activeExecutions: 0,
          completedCount: 4,
          failedCount: 1,
        }]);
      }
      return jobsResponse();
    });

    render(<JobQueueDashboard />);

    expect(await screen.findByText("No jobs. Enqueue one above.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Standalone workers" })).toBeInTheDocument();
    expect(await screen.findByText("local-worker")).toBeInTheDocument();
  });

  it("starts an SSE connection and applies live queue updates", async () => {
    render(<JobQueueDashboard />);
    await waitFor(() => expect(MockEventSource.instances.length).toBeGreaterThan(0));

    const source = MockEventSource.instances.at(-1);
    source?.onmessage?.(new MessageEvent("message", {
      data: JSON.stringify({
        jobs: [],
        stats: { pending: 0, running: 1, completed: 2, failed: 0, dead: 0 },
      }),
    }));

    await waitFor(() => expect(screen.getByText("2")).toBeInTheDocument());
  });

  it("filters job history by status and text", async () => {
    const jobs = [
      {
        id: "11111111-1111-1111-1111-111111111111",
        type: "simulate_work",
        status: "pending",
        priority: 0,
        attempts: 0,
        max_attempts: 3,
        scheduled_at: new Date(),
        started_at: null,
        completed_at: null,
        created_at: new Date(),
      },
      {
        id: "22222222-2222-2222-2222-222222222222",
        type: "send_email_mock",
        status: "completed",
        priority: 1,
        attempts: 1,
        max_attempts: 3,
        scheduled_at: new Date(),
        started_at: new Date(),
        completed_at: new Date(),
        created_at: new Date(),
      },
    ];

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes("/workers")) return workersResponse([]);
      return jobsResponse(jobs, { pending: 1, running: 0, completed: 1, failed: 0, dead: 0 });
    });

    render(<JobQueueDashboard />);
    await waitFor(() => expect(screen.getAllByText("11111111").length).toBeGreaterThan(0));

    fireEvent.change(screen.getByPlaceholderText("Search ID, type, or status"), {
      target: { value: "email" },
    });
    expect(screen.getAllByText("22222222").length).toBeGreaterThan(0);
    expect(screen.queryByText("11111111")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter by status"), { target: { value: "pending" } });
    expect(screen.getByText("No jobs match the current search or status filter.")).toBeInTheDocument();
  });
});
