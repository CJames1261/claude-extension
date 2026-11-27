# Changelog

## 0.6.1
* When a stopped workflow is resumed after its instructions were edited, the old unfinished attempt of a task no longer shows next to the new one. Tasks that really run side by side under the same name still all show.

## 0.6.0
* New Claude Progress sidebar: workflows stacked top to bottom with real progress bars; click one to open it.
* The progress tab shows the workflow you picked, with "Show everything" for all of them.
* The status bar shows one item for all workflows; click it to pick one. The old side-by-side layout is the `separate` option of the new `statusBarLayout` setting.

## 0.5.0
* Workflows are named after their job instead of a run id; steps and states use plain words.
* New progress panel with real progress bars, steps, tasks and a glossary.
* Segmented progress bars and percentages in the status bar.
* A task that hits a problem no longer counts toward progress.

## 0.4.0
* Shows every workflow running in the project, one status bar item each, with the step it is on.
* Extra workflows group into a "+N more" item.

## 0.3.0
* Each VS Code window follows only the project open in it.
* New `scope` setting (`workspace` or `all`).
