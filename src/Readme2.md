EASYFLOW

frontend React che:
- si collega al backend Netflix Conductor (senza modificarlo),
- fornisce una nuova UI moderna con Refine + Ant Design,
- permette di gestire Workflows, Tasks, Event Handlers e Queue.

Architettura generale
Frontend (React + Refine + Ant Design)
 ├── ConductorRefineModule.tsx   - entry point, router + data provider
 ├── lib/api.ts                  - wrapper Axios per chiamate REST
 ├── pages/
 │    ├── WorkFlowDefinitionEditor.tsx
 │    ├── TaskDefinitionList.tsx / TaskDefinitionEditor.tsx / TaskDefinitionDiff.tsx
 │    ├── EventHandlerList.tsx / EventHandlerEditor.tsx / EventHandlerDiff.tsx
 │    └── ...
 ├── components/                 - UI componibili (drawer, tabelle, form)
 ├── vite.config.ts              - proxy locale: /conductor → localhost:8080
 └── App.tsx                     - bootstrap React, esporta il modulo principale

