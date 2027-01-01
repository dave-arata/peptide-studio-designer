# Show an independent worker in Compute Scheduler

A worker that runs outside the dispatcher can report to the same **Tasks**, **Queue** and **History** views as a scheduled job. Its row is marked **Monitored**. Scheduler reads local data only. It never launches, restarts, moves or cancels the worker. Use a normal Scheduler submission when these controls are needed.

## Publish a snapshot

Write one UTF-8 JSON file per run under `runs/studio-queue/tracked` in the selected Scheduler workspace. Use a stable 32-character lowercase hexadecimal identifier as the filename stem and the same value as `id`. Write a temporary file in that directory and replace the final file atomically. The limit is 2 MB. Keep credentials, private connection details and patient identifiers out of the record.

```json
{
  "version": 1,
  "id": "d7ebde9c923b47818aa295a0352a18c7",
  "name": "Conformation comparison",
  "title": "Structural analysis",
  "kind": "comparison",
  "host": "local",
  "device": "cpu",
  "updated": 1780000000,
  "state": "Running",
  "pct": 50,
  "completed": "1 of 2 structures",
  "message": "Aligning structure B",
  "steps": [
    {"label": "Structure A", "state": "Complete", "detail": "48 seconds"},
    {"label": "Structure B", "state": "Running", "detail": "Aligning"}
  ]
}
```

- Supply the registered device ID as `host`, never `auto`. The resource is `cpu` or `gpu`. Use a job name that describes the run and a general method for the task title.
- Replace `updated` with the current Unix time in seconds on each successful poll. Refresh every 30–60 seconds. After 150 seconds without a fresh update, Scheduler marks unfinished work **Offline** and retains the last reported percentage. The next update restores the reported state.
- Choose a state from Running, Waiting, Paused, Analyzing, Offline, Complete, Failed, Cancelled or Interrupted. Use a number from 0 to 100 for `pct`. Reserve 100 for completed work. Include preparation and analysis when estimating progress.
- The title, completed count, message, ETA (`eta`) and steps are optional. Up to 1,000 steps can be listed. A step has a label, state and optional detail. Use short labels and plain text.
- Keep terminal snapshots for History. A completed snapshot may include a `report` object for a supported result viewer. Only the viewer registered for that task kind should interpret it. Progress and step details work without a result viewer.
