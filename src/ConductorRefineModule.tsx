/*File: src/ConductorRefineModule.tsx
- Drop-in modulo per un'app Refine + Ant Design compatibile con Q01 (framework React per data management),
- Definisce il dataProvider → mappa le risorse Refine sulle API REST di Conductor,
- Configura le pagine principali (Executions, Definitions, Task Queues, Workbench),
- Gestisce i tipi (TypeScript) per Workflows, Tasks, Queue e Event Handlers,
- Integra ReactFlow per l’editor visuale dei Workflow.
E' dove il frontend viene connesso al backend Conductor.
*/

// NOTE: proxy dev -> vedi vite.config.ts ("/conductor" -> http://localhost:8080)

/* Headers e import principali
- Refine core per la gestione dei dati e routing delle risorse
- Ant Design per UI (tabelle, modali, notifiche)
- React Router v6 per la navigazione
- ReactFlow per l’editor grafico dei workflow
- notificationProvider per le notifiche globali (salvataggi, errori, ecc.)
- componenti visivi AntD usati nelle tabelle (Executions, Definitions, ecc.)
*/

import { Refine } from "@refinedev/core";
import type { IResourceItem, DataProvider, HttpError } from "@refinedev/core";
import { useTable, useSelect } from "@refinedev/antd";
import { useCallback, useEffect, useMemo, useState } from "react";

import { ThemedLayoutV2, notificationProvider } from "@refinedev/antd";
import { BrowserRouter, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import ReactFlow, {
  MiniMap,
  Controls,
  Background,
  addEdge,
  useEdgesState,
  useNodesState,
} from "reactflow";
import "reactflow/dist/style.css";
import {
  Typography, Form, Select, Input, DatePicker,
  InputNumber, Button, Tabs, Table, Tag, Space, Card, Row, Col, message, List,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { api } from "./lib/api";
import dayjs from "dayjs";

/* import delle pagine operative
- WorkflowDefinitionEditor: editor JSON + grafico ReactFlow.
- TaskDefinition*: gestione CRUD dei task (lista, editor, diff viewer).
- EventHandler*: gestione CRUD degli Event Handlers.
Ogni sezione corrisponde a una tab della UI “Definitions”
*/

import WorkFlowDefinitionEditor from "./pages/WorkFlowDefinitionEditor";
import TaskDefinitionList from "./pages/TaskDefinitionList";
import TaskDefinitionEditor from "./pages/TaskDefinitionEditor";
import TaskDefinitionDiff from "./pages/TaskDefinitionDiff";   // schermata intermedia in modalità review
import EventHandlerList from "./pages/EventHandlerList";
import EventHandlerEditor from "./pages/EventHandlerEditor";
import EventHandlerDiff from "./pages/EventHandlerDiff";      // schermata intermedia in modalità review


// ------------------------------
// ------------------------------
/* Tipi Typescript (interfacce dati)
  Definiscono i tipi di record usati nelle tabelle:
- WorkflowExecutionRow: dati di una singola esecuzione (Executions tab)
- TaskExecutionRow: dati di task eseguiti (Tasks tab)
- WorkflowDefRow: metadati dei workflow (Definitions tab)
- QueueRow: statistiche di coda (Task Queues tab)
Servono sia per tipizzare le tabelle AntD, sia per validare le risposte API.
*/

export type ExecutionStatus =
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "TIMED_OUT"
  | "TERMINATED"
  | "PAUSED";

export interface WorkflowExecutionRow {
  id: string;
  workflowId: string;
  workflowType: string;
  startTime: string;
  endTime?: string;
  status: ExecutionStatus;
}

export interface TaskExecutionRow {
  id: string;
  taskId: string;
  taskType: string;
  workflowType?: string;
  updateTime: string;
  status: string;
}

export interface WorkflowDefRow {
  id: string;
  name: string;
  description?: string;
  latestVersion: number;
  ownerEmail?: string;
  createTime?: string;
  tasks: number;        // numero di task nel workflow
}

export interface QueueRow {
  id: string;
  queueName: string;
  size: number;
  unacked: number;
  inProgress?: number;
  totalPolled?: number;
  lastPollTime?: number | string;
}

/* Funzioni che supportano Refine DataProvider per estrarre i filtri dai parametri passati da useTable().
- Esempio: se Refine applica un filtro { field: "workflowType", value: "Q01_API_TEST" },
  pickFilter(filters, "workflowType") restituisce "Q01_API_TEST"
  Traduzione Refine - query params Conductor
*/

type AnyFilter = { field?: string; operator?: string; value?: any };

/** Restituisce l'array di filtri typesafe */
const asFilters = (filters: unknown): AnyFilter[] =>
  Array.isArray(filters) ? (filters as AnyFilter[]) : [];

/** Prende il value di un filtro per campo */
const pickFilter = (filters: unknown, field: string) =>
  asFilters(filters).find((f) => f.field === field)?.value;

// Riepilogo: dipendenze fondamentali, pagine operative, tipizzazioni, filtri


/* ------------------------------
 dataProvider (mapping Refine -> Conductor/Q01)
 ------------------------------
 definisce come l'app comunica con il backend
- traduce le chiamate Refine in endpoint REST di Conductor,
- converte i risultati di Conductor nel formato atteso da Refine,
- normalizza i dati in modo coerente con le tabelle e le UI dell’app.
*/

export const q01OrchProvider: DataProvider = {
  // getList per tre "risorse logiche": executions, task-executions, metadata-workflows
  // diversa logica in base al tipo di risorsa
  //le altre funzioni (create, update... ) sono stub (vuote) perchè la gestione CRUD al momento è tramite 
  // editor dedicati (TaskDefinitionEditor, EventHandlerEditor...)
  // custom per eventuali chiamate fuori standard refine

  // Refine passa a GetList() il nome della risorsa (es. "execution"), filtri, paginazione e ordinamenti
  // il provider sceglie quale endpoint conductor chiamare in base alla risorsa

  async getList({ resource, pagination, sorters, filters, meta }) {
    const start = ((pagination?.current || 1) - 1) * (pagination?.pageSize || 15);
    const size = pagination?.pageSize || 15;

    // sort
    let sort: string | undefined;
    if (sorters && sorters[0]) {
      const s = sorters[0];
      sort = `${s.field}:${s.order === "asc" ? "ASC" : "DESC"}`;
    }

    // helper per date string 
    const toMs = (v?: any) => (v ? Date.parse(v) : undefined);

    // Recupera tutte le definizioni di workflow (GET /metadata/workflow)
    // Estrae solo i nomi unici
    // Applica un filtro testuale opzionale (q)
    // Restituisce un array { id, name }, adatto ai Select di Ant Design
    // è usato da form/dropdown per mostrare l'elenco dei workflow disponibili 

    if (resource === "metadata-workflows") {
      const { data } = await api.get("/metadata/workflow");
      const names: string[] = Array.isArray(data)
        ? [...new Set(data.map((w: any) => w?.name).filter(Boolean))]
        : [];
      // eventuale filtro testo
      const q = pickFilter(filters, "q") as string | undefined;
      const filtered = q ? names.filter((n) => n.toLowerCase().includes(q.toLowerCase())) : names;
      return { data: filtered.map((n) => ({ id: n, name: n })), total: filtered.length } as any;
    }

    // Traduce i filtri di Refine in una query compatibile con Conductor (Lucene syntax che trovi in conductor)
    // Costruisce dinamicamente un query, esempio: "workflowType = \"Q01_API_TEST\" AND status = \"COMPLETED\""
    // hiama l’endpoint /tasks/search
    // Restituisce risultati formattati per la tabella Executions

    if (resource === "executions") {
      // mappa filters -> query Conductor
      const name = pickFilter(filters, "name") as string | undefined;
      const id = pickFilter(filters, "workflowId") as string | undefined;
      const status = pickFilter(filters, "status") as ExecutionStatus | undefined;
      const startFrom = pickFilter(filters, "startFrom") as string | undefined;
      const startTo = pickFilter(filters, "startTo") as string | undefined;
      const lucene = pickFilter(filters, "lucene") as string | undefined;
      const correlationId = pickFilter(filters, "correlationId") as string | undefined;



      const clauses: string[] = [];
      if (name) clauses.push(`workflowType = "${name}"`);
      if (status) clauses.push(`status = "${status}"`);
      if (id) clauses.push(`workflowId = "${id}"`);
      if (startFrom) clauses.push(`startTime > ${toMs(startFrom)}`);
      if (startTo) clauses.push(`startTime < ${toMs(startTo)}`);
      if (correlationId) clauses.push(`correlationId = "${correlationId}"`);


      const body: any = { start, size, freeText: lucene || "", query: clauses.join(" AND ") || undefined };
      if (sort) body.sort = sort;

      const params: any = { start, size, freeText: lucene || "" };
      if (clauses.length) params.query = clauses.join(" AND ");
      if (sort) params.sort = sort;
      const { data } = await api.get("/tasks/search", { params });

      const results = (data?.results || []) as any[];
      const total = Number(data?.totalHits ?? results.length);

      const mapped: WorkflowExecutionRow[] = results.map((r: any, i: number) => ({
        id: `${start + i}-${r.workflowId}`,
        workflowId: r.workflowId,
        workflowType: r.workflowType,
        startTime: new Date(r.startTime).toISOString(),
        endTime: r.endTime ? new Date(r.endTime).toISOString() : undefined,
        status: r.status,
      }));

      return { data: mapped, total } as any;
    }

    // ricerva le esecuzioni dei singoli task
    // usa POST /task/search con filtri Refine tradotti in formato conductor
    // converte il risultato per la tabella tasks della sezione executions

    if (resource === "task-executions") {
      const taskName = pickFilter(filters, "taskName") as string | undefined;
      const taskId = pickFilter(filters, "taskId") as string | undefined;
      const tStatus = pickFilter(filters, "status") as string | undefined;
      const taskType = pickFilter(filters, "taskType") as string | undefined;
      const updateFrom = pickFilter(filters, "updateFrom") as string | undefined;
      const updateTo = pickFilter(filters, "updateTo") as string | undefined;
      const lucene = pickFilter(filters, "lucene") as string | undefined;


      const clauses: string[] = [];
      if (taskName) clauses.push(`taskType = "${taskName}"`);
      if (taskId) clauses.push(`taskId = "${taskId}"`);
      if (status) clauses.push(`status = "${status}"`);
      if (taskType) clauses.push(`taskDefName = "${taskType}"`);
      if (updateFrom) clauses.push(`updateTime > ${toMs(updateFrom)}`);
      if (updateTo) clauses.push(`updateTime < ${toMs(updateTo)}`);

      const body: any = { start, size, freeText: lucene || "", query: clauses.join(" AND ") || undefined };
      if (sort) body.sort = sort;

      const { data } = await api.post("/tasks/search", body);
      const results = (data?.results || []) as any[];
      const total = Number(data?.totalHits ?? results.length);

      const mapped: TaskExecutionRow[] = results.map((r: any, i: number) => ({
        id: `${start + i}-${r.taskId}`,
        taskId: r.taskId,
        taskType: r.taskType,
        workflowType: r.workflowType,
        updateTime: new Date(r.updateTime).toISOString(),
        status: r.status,
      }));

      return { data: mapped, total } as any;
    }

    // chiama /metadata/workflow per ottenere tutte le versioni registrate
    // raggruppa i workflow per nome, calcola il lateversion
    // applica filtri e sort locali (conductor non supporta la paginazione si questo endpoint)
    // restituisce WorkflowDefRow[] èer la tabella Definitions - Workflows

    if (resource === "workflow-definitions") {
      // Restituisce tutte le versioni: le raggruppiamo per name e calcoliamo "latestVersion"
      const { data } = await api.get("/metadata/workflow");
      const defs: any[] = Array.isArray(data) ? data : [];

      const byName = new Map<string, any[]>();
      for (const d of defs) {
        const n = d?.name ?? "unknown";
        if (!byName.has(n)) byName.set(n, []);
        byName.get(n)!.push(d);
      }

      // filtro testuale opzionale: q
      const q = (pickFilter(filters, "q") as string | undefined)?.toLowerCase();

      let rows: WorkflowDefRow[] = [...byName.entries()]
        .map(([name, versions]) => {
          const latest = versions.reduce(
            (a, b) => ((a?.version ?? 0) > (b?.version ?? 0) ? a : b),
            versions[0],
          );
          return {
            id: name,
            name,
            description: latest?.description ?? "",
            latestVersion: latest?.version ?? latest?.latestVersion ?? 1,
            ownerEmail: latest?.ownerEmail ?? latest?.ownerApp ?? "",
            createTime: latest?.createTime,
            tasks: Array.isArray(latest?.tasks) ? latest.tasks.length : 0,
          } as WorkflowDefRow;
        });

      if (q) rows = rows.filter(r => r.name.toLowerCase().includes(q));

      // sorting (primo sorter di Refine se presente)
      if (sorters && sorters[0]) {
        const s = sorters[0];
        rows.sort((a: any, b: any) => {
          const A = a[s.field as keyof WorkflowDefRow];
          const B = b[s.field as keyof WorkflowDefRow];
          if (A == null && B == null) return 0;
          if (A == null) return 1;
          if (B == null) return -1;
          return String(A).localeCompare(String(B), undefined, { numeric: true });
        });
        if (sorters[0].order === "desc") rows.reverse();
      }

      // paginazione client-side (l’endpoint non la supporta)
      const current = pagination?.current ?? 1;
      const pageSize = pagination?.pageSize ?? 15;
      const start = (current - 1) * pageSize;
      const page = rows.slice(start, start + pageSize);

      return { data: page, total: rows.length } as any;
    }

    // Chiama /queue/all/verbose per ottenere lo stato di tutte le code (dimensione, unacked, inProgress...)
    // Se l’endpoint non è supportato (es. Conductor vecchio), fa fallback su /queue/all con size 0
    // ordinamento e paginazione manuale

    if (resource === "task-queues") {
      let rows: QueueRow[] = [];

      try {
        const { data } = await api.get("/queue/all/verbose");
        const raw: any[] = Array.isArray(data) ? data : Object.values(data || {});
        rows = raw.map((q: any, idx: number) => ({
          id: q.queueName ?? String(idx),
          queueName: q.queueName ?? q.name ?? `queue-${idx}`,
          size: Number(q.size ?? q.count ?? 0),
          unacked: Number(q.unacked ?? 0),
          inProgress: Number(q.inProgress ?? 0),
          totalPolled: Number(q.totalPolled ?? q.polled ?? 0),
          lastPollTime: q.lastPollTime,
        }));
      } catch (e: any) {
        if (e?.response?.status === 404) {
          // Versioni senza /verbose  prova /queue/all e mostra le code con size 0
          const { data: names } = await api.get("/queue/all");
          const list: string[] = Array.isArray(names) ? names : Object.values(names || {});
          rows = list.map((name, i) => ({
            id: name || `queue-${i}`,
            queueName: name || `queue-${i}`,
            size: 0,
            unacked: 0,
          }));
        } else {
          throw e;
        }
      }

      // filtri/ordinamento/paginazione come già fatto...
      const qStr = (pickFilter(filters, "q") as string | undefined)?.toLowerCase();
      if (qStr) rows = rows.filter(r => r.queueName.toLowerCase().includes(qStr));

      if (sorters && sorters[0]) {
        const s = sorters[0];
        rows.sort((a: any, b: any) => {
          const A = a[s.field as keyof QueueRow];
          const B = b[s.field as keyof QueueRow];
          if (A == null && B == null) return 0;
          if (A == null) return 1;
          if (B == null) return -1;
          if (typeof A === "number" && typeof B === "number") return A - B;
          return String(A).localeCompare(String(B), undefined, { numeric: true });
        });
        if (s.order === "desc") rows.reverse();
      }

      const current = pagination?.current ?? 1;
      const pageSize = pagination?.pageSize ?? 15;
      const start = (current - 1) * pageSize;
      const page = rows.slice(start, start + pageSize);

      return { data: page, total: rows.length } as any;
    }



    // default non usato
    return { data: [], total: 0 } as any;
  },

  // Le altre API Refine (nons serv) ma le uso per compatibilità con DataProvider
  getOne: async () => ({ data: {} as any }),
  create: async () => ({ data: {} as any }),
  update: async () => ({ data: {} as any }),
  deleteOne: async () => ({ data: {} as any }),
  getApiUrl: () => "/api",

  // Metodo di escape hatch (fallback universale).
  // Permette di eseguire qualsiasi richiesta Axios direttamente dal provider, senza dover creare un file API separato

  custom: async ({ url, method, filters, payload, query, headers }) => {
    const { data } = await api.request({
      url,
      method,
      data: payload,
      params: query,
      headers,
    });
    return { data } as any;
  },
};

/* Riepilogo
  q01OrchProvider traduttore tra chiamate astratte Refine (getList, filtri, sort) e le API REST di Conductor
  che usano parametri personalizzati (query, freeText, sort)
  in questo modo tutte le tabelle (Executions, Definitions, Queue) funzionano automaticamente
  si possono aggiungere nuove risorse Conductor, basta estendere getList()
*/



// ------------------------------
// UI Components
// ------------------------------
// Definisce componenti React UI collegati a Regine
// ogni componente è una scheda (tab) nella pagina Executions
// Tabelle e filtri sono collegati al DataProvider che traduce le query in chiamate API Conductor

const StatusTag: React.FC<{ status: ExecutionStatus }> = ({ status }) => {
  const color = status === "COMPLETED" ? "green" : status === "RUNNING" ? "blue" :
    status === "FAILED" || status === "TERMINATED" || status === "TIMED_OUT" ? "red" : "default";
  return <Tag color={color}>{status}</Tag>;
};

//esecuzioni registrate
const WorkflowsTab: React.FC = () => {
  //hook refine che collega la tabella ui al dataprovider - chiama getList, ordina per data e sincronizza filtri e paginazione
  const { tableProps, setFilters, setSorter } = useTable<WorkflowExecutionRow, HttpError>({
    resource: "executions",   
    initialSorter: [{ field: "startTime", order: "desc" }],
    syncWithLocation: true,
  });

  // hook che crea le props per un Select
  // popola workflow name con tutti i workflow registrati
  const { selectProps: workflowNameSelectProps } = useSelect<{ id: string; name: string }>({
    resource: "metadata-workflows",      // il provider getList che hai già
    optionLabel: "name",
    optionValue: "name",
    onSearch: (value) => [
      { field: "q", operator: "contains", value },      // passa il filtro al provider
    ],
    debounce: 300,
  });


  const [form] = Form.useForm();
// converte i valori del form attraverso il provider in query lucene per /task/search
  const applySearch = () => {
    const v = form.getFieldsValue();
    setFilters([
      { field: "name", operator: "eq", value: v.name },
      { field: "workflowId", operator: "contains", value: v.workflowId },
      { field: "status", operator: "eq", value: v.status },
      { field: "startFrom", operator: "gte", value: v.startFrom?.toISOString?.() },
      { field: "startTo", operator: "lte", value: v.startTo?.toISOString?.() },
      { field: "lucene", operator: "contains", value: v.lucene },
    ], "replace");
  };

  const columns: ColumnsType<WorkflowExecutionRow> = useMemo(() => ([
    { title: "startTime", dataIndex: "startTime", sorter: true, render: (v: string) => dayjs(v).format("YYYY-MM-DD HH:mm:ss"), width: 220 },
    { title: "workflowId", dataIndex: "workflowId", ellipsis: true },
    { title: "workflowType", dataIndex: "workflowType", width: 220 },
    { title: "endTime", dataIndex: "endTime", sorter: true, render: (v?: string) => v ? dayjs(v).format("YYYY-MM-DD HH:mm:ss") : "-", width: 220 },
    { title: "status", dataIndex: "status", width: 140, render: (s: ExecutionStatus) => <StatusTag status={s} /> },
  ]), []);

  return ( //pagina Executions (workflowname, id, status... componente grafica card)
    <>
      <Card style={{ marginBottom: 16 }}>
        <Form form={form} layout="vertical">
          <Row gutter={[16, 8]}>
            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Workflow Name" name="name">
                <Select {...workflowNameSelectProps} allowClear placeholder="Select workflow" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Workflow ID" name="workflowId"><Input allowClear /></Form.Item>
            </Col>
            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Status" name="status">
                <Select
                  allowClear
                  options={["RUNNING", "COMPLETED", "FAILED", "TIMED_OUT", "TERMINATED", "PAUSED"]
                    .map(s => ({ label: s, value: s }))}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={12} lg={6} />

            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Start Time - From" name="startFrom">
                <DatePicker showTime style={{ width: "100%" }} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Start Time - To" name="startTo">
                <DatePicker showTime style={{ width: "100%" }} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Lookback (days)" name="lookbackDays">
                <InputNumber min={0} style={{ width: "100%" }} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Lucene-syntax Query" name="lucene">
                <Input allowClear />
              </Form.Item>
            </Col>

            <Col span={24}>
              <Space>
                <Button type="primary" onClick={applySearch}>Search</Button>
                <Button onClick={() => { form.resetFields(); applySearch(); }}>Reset</Button>
              </Space>
            </Col>
          </Row>
        </Form>
      </Card>

      <Card>
        <Table {...tableProps} columns={columns} rowKey={(r) => r.id} bordered size="middle" />
      </Card>
    </>
  );

};

// tabella che mostra le esecuzioni dei singoli task (bisogna rendere id dei task linkabili verso la pagina xdexwdxqwexfqwef)
// ordina per data descresc
const TasksTab: React.FC = () => {
  const { tableProps, setFilters } = useTable<TaskExecutionRow, HttpError>({
    resource: "task-executions",
    initialSorter: [{ field: "updateTime", order: "desc" }],
    syncWithLocation: true,
  });
  const [form] = Form.useForm();

  const applySearch = () => {
    const v = form.getFieldsValue();
    setFilters([
      { field: "taskName", operator: "eq", value: v.taskName },
      { field: "taskId", operator: "contains", value: v.taskId },
      { field: "status", operator: "eq", value: v.status },
      { field: "taskType", operator: "eq", value: v.taskType },
      { field: "updateFrom", operator: "gte", value: v.updateFrom?.toISOString?.() },
      { field: "updateTo", operator: "lte", value: v.updateTo?.toISOString?.() },
      { field: "lucene", operator: "contains", value: v.lucene },
    ], "replace");
  };

  const columns: ColumnsType<TaskExecutionRow> = useMemo(() => ([
    { title: "updateTime", dataIndex: "updateTime", render: (v: string) => dayjs(v).format("YYYY-MM-DD HH:mm:ss"), width: 220 },
    { title: "taskId", dataIndex: "taskId", ellipsis: true },
    { title: "taskType", dataIndex: "taskType", width: 220 },
    { title: "workflowType", dataIndex: "workflowType", width: 220 },
    { title: "status", dataIndex: "status", width: 140, render: (s: string) => <Tag>{s}</Tag> },
  ]), []);

  return ( //tabella executions tasks
    <>
      <Card style={{ marginBottom: 16 }}>
        <Form form={form} layout="vertical">
          <Row gutter={[16, 8]}>
            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Task Name" name="taskName"><Input allowClear /></Form.Item>
            </Col>
            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Task ID" name="taskId"><Input allowClear /></Form.Item>
            </Col>
            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Task Status" name="status"><Select allowClear /></Form.Item>
            </Col>
            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Task Type" name="taskType"><Select allowClear /></Form.Item>
            </Col>

            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Update Time - From" name="updateFrom">
                <DatePicker showTime style={{ width: "100%" }} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Update Time - To" name="updateTo">
                <DatePicker showTime style={{ width: "100%" }} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Lookback (days)" name="lookbackDays">
                <InputNumber min={0} style={{ width: "100%" }} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={12} lg={6}>
              <Form.Item label="Lucene-syntax Query" name="lucene">
                <Input allowClear />
              </Form.Item>
            </Col>

            <Col span={24}>
              <Space>
                <Button type="primary" onClick={applySearch}>Search</Button>
                <Button onClick={() => { form.resetFields(); applySearch(); }}>Reset</Button>
              </Space>
            </Col>
          </Row>
        </Form>
      </Card>

      <Card>
        <Table {...tableProps} columns={columns} rowKey={(r) => r.id} bordered size="middle" />
      </Card>
    </>
  );

};

/* riepilogo
  useTable collega la UI al DataProvider
  l'utente cambia i filtri (fare)
  refine chiama getList del provider
  il provider esegue la chiamata rest verso conductor
  si mappano i risultati e si passano a tableprops
  ant design table mostra i dati sincronizzati
*/

//Definitions.. mostra la lista delle definizioni dei workflow (non esecuzioni)
// in conductor /metadata/workflow
// ogni record è una definizione di workflow

const DefinitionsWorkflowsTab: React.FC = () => {
  // useTable -> dataProvider -> /metadata/workflow
  const { tableProps, setFilters } = useTable<WorkflowDefRow, HttpError>({
    resource: "workflow-definitions",
    initialSorter: [{ field: "createTime", order: "desc" }],  //ordina i workflow
    syncWithLocation: true,
  });
  const [form] = Form.useForm();
  const navigate = useNavigate();   
  const applySearch = () => {
    const v = form.getFieldsValue();
    setFilters([{ field: "q", operator: "contains", value: v.q }], "replace");
  };

  const columns: ColumnsType<WorkflowDefRow> = [
    { title: "Name", dataIndex: "name", width: 260 },
    { title: "Description", dataIndex: "description", ellipsis: true },
    { title: "Latest Version", dataIndex: "latestVersion", width: 140, sorter: true },
    { title: "Owner Email", dataIndex: "ownerEmail", width: 220, ellipsis: true },
    {
      title: "Created",
      dataIndex: "createTime",
      width: 200,
      sorter: true,
      render: (v?: string | number) =>
        v ? dayjs(typeof v === "number" ? v : v).format("YYYY-MM-DD HH:mm:ss") : "-",
    },
    { title: "Tasks", dataIndex: "tasks", width: 100 },
  ];

  return (
    <>
      <Card
        title="Workflow Definitions"
        extra={
          <Button
            type="primary"
            onClick={() => navigate("/definitions/new")}    //porta alla pagina /definitions/new che monta il componente workflowDefinitionEditor.tsx 
                                                            // avvia la creazione di un nuovo workflow
          >
            + New Workflow Definition
          </Button>
        }
        style={{ marginBottom: 16 }}
      >
        <Form form={form} layout="vertical" onFinish={applySearch}>
          <Row gutter={[16, 8]}>
            <Col xs={24} sm={12} md={8} lg={6}>
              <Form.Item label="Search by name" name="q">
                <Input allowClear placeholder="Type a workflow name..." />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Space>
                <Button type="primary" onClick={applySearch}>Search</Button>
                <Button onClick={() => { form.resetFields(); applySearch(); }}>Reset</Button>
              </Space>
            </Col>
          </Row>
        </Form>
      </Card>

      <Card>
        <Table {...tableProps} columns={columns} rowKey={(r) => r.id} bordered size="middle" />
      </Card>
    </>
  );
};

/* riepilogo
- utente apre la tab Definitions - Workflows
- useTable esegue getList con resource = workflow-definitions
- il provider chiama l'api, raggruppa per nome e restituisce la versione recente
- i dati popolano la tabella antd
- utente filtra per nome 
- utente clicca su new workflow definition per aprire l'editor grafico e salvare via post /metadata/workflow
*/

// tab workflows e tasks della pagina executions  
//ogni tab richiama la sua risorsa (servono a raggruppare diversi tab in una pagina)
const ExecutionsPage: React.FC = () => (
  <Tabs
    defaultActiveKey="workflows"
    items={[
      { key: "workflows", label: "Workflows", children: <WorkflowsTab /> },
      { key: "tasks", label: "Tasks", children: <TasksTab /> },
    ]}
  />
);

//pagina definitions
const DefinitionsPage: React.FC = () => (
  <Tabs
    defaultActiveKey="workflows"
    items={[
      { key: "workflows", label: "Workflows", children: <DefinitionsWorkflowsTab /> },
      { key: "tasks", label: "Tasks", children: <TaskDefinitionList /> },
      { key: "event-handlers", label: "Event Handlers", children: <EventHandlerList /> },
    ]}
  />
);

//pagina task queues ha una sola tab quindi integra direttamente logica e ui nello stesso componente
const TaskQueuesPage: React.FC = () => {
  const { tableProps, setFilters, tableQueryResult } = useTable<QueueRow, HttpError>({
    resource: "task-queues",
    initialSorter: [{ field: "size", order: "desc" }],
    syncWithLocation: true,
  });

  const [form] = Form.useForm();
  const applySearch = () => {
    const v = form.getFieldsValue();
    setFilters([{ field: "q", operator: "contains", value: v.q }], "replace");
  };

  const refresh = () => tableQueryResult?.refetch?.();

  const columns: ColumnsType<QueueRow> = [
    { title: "queueName", dataIndex: "queueName", width: 300 },
    { title: "size", dataIndex: "size", width: 120, sorter: true },
    { title: "unacked", dataIndex: "unacked", width: 120, sorter: true },
    {
      title: "inProgress", dataIndex: "inProgress", width: 140, sorter: true,
      render: (v) => v ?? "-"
    },
    {
      title: "totalPolled", dataIndex: "totalPolled", width: 140, sorter: true,
      render: (v) => v ?? "-"
    },
    {
      title: "lastPollTime", dataIndex: "lastPollTime", width: 200, sorter: true,
      render: (v?: number | string) =>
        v ? dayjs(typeof v === "number" ? v : v).format("YYYY-MM-DD HH:mm:ss") : "-"
    },
  ];

  return (
    <>
      <Card style={{ marginBottom: 16 }}>
        <Form form={form} layout="vertical" onFinish={applySearch}>
          <Row gutter={[16, 8]}>
            <Col xs={24} sm={12} md={8} lg={6}>
              <Form.Item label="Search by queue name" name="q">
                <Input allowClear placeholder="SIMPLE, HTTP, ..." />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Space>
                <Button type="primary" onClick={applySearch}>Search</Button>
                <Button onClick={() => { form.resetFields(); applySearch(); }}>Reset</Button>
                <Button onClick={refresh}>Refresh</Button>
              </Space>
            </Col>
          </Row>
        </Form>
      </Card>

      <Card>
        <Table
          {...tableProps}
          columns={columns}
          rowKey={(r) => r.id}
          bordered
          size="middle"
        />
      </Card>
    </>
  );
};

// parte operativa ò avvia manualmente un workflow su conductor da frontend EasyFlow
// il componente WorkbenchPage consente di scegliere un worfkflow definito nel sistema, impostare versione e input JSON
// avviarlo e vedere l'esecuzione in tabella

const WorkbenchPage: React.FC = () => {
  const { selectProps: workflowSelectProps } = useSelect<{ id: string; name: string }>({
    resource: "metadata-workflows",
    optionLabel: "name",
    optionValue: "name",
    debounce: 300,
  });

  const [form] = Form.useForm();
  const [runHistory, setRunHistory] = useState<{ id: string; name: string; startTime: string; status?: string }[]>([]);
  const [selectedRun, setSelectedRun] = useState<any | null>(null);
  const [executionDetails, setExecutionDetails] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);

  const newCorrelationId = () =>
    Math.random().toString(36).slice(2) + "-" + Date.now().toString(36);

  useEffect(() => {
    form.setFieldsValue({
      correlationId: newCorrelationId(),
      input: "{\n  \n}",
    });
  }, [form]);

  const onStart = async () => {
    try {
      const v = await form.validateFields();
      if (!v.name) {
        message.warning("Select a workflow name");
        return;
      }

      let body: any = {};
      if (v.input && String(v.input).trim()) {
        try {
          body = JSON.parse(v.input);
        } catch {
          message.error("JSON non valido");
          return;
        }
      }

      const params: any = {};
      if (v.version) params.version = v.version;
      if (v.correlationId) params.correlationId = v.correlationId;

      setLoading(true);
      const { data } = await api.post(`/workflow/${encodeURIComponent(v.name)}`, body, { params });
      message.success("Workflow avviato");

      const newRun = {
        id: data?.workflowId || newCorrelationId(),
        name: v.name,
        startTime: new Date().toISOString(),
        status: "RUNNING",
      };
      setRunHistory(prev => [newRun, ...prev]);
      setSelectedRun(newRun);
      form.setFieldValue("correlationId", newCorrelationId());
    } catch (e: any) {
      message.error(e?.response?.data?.message || "Errore avvio workflow");
    } finally {
      setLoading(false);
    }
  };


  // da sistemare: quando in workbench avvio start workflow, il workflow parte, i task nel worker vengono eseguiti
  // ma la get dei dettagli fallisce con 404
  // l'endpoint get non restituisce nulla se il workflow è ancora in esecuzione o se non è persistente nel db?
  // se conductor gira in locale (8080) avviato con db=memory vuol dire che p in ram e non salva su database, quindi
  //quando faccio la get ho 404 perchè la run non esiste più fuori dal processo in memoria/non si può intercettare via api?
  const fetchExecution = async (workflowId: string, retry = 0) => {
    try {
      setLoading(true);
      const { data } = await api.get(`/workflow/${workflowId}`);
      setExecutionDetails(data);
    } catch (err: any) {
      if (retry < 3) {
        // attende 2 secondi e riprova fino a 3 volte
        setTimeout(() => fetchExecution(workflowId, retry + 1), 2000);
      } else {
        message.error("Impossibile recuperare dettagli esecuzione");
      }
    } finally {
      setLoading(false);
    }
  };
  

  useEffect(() => {
    if (selectedRun?.id) fetchExecution(selectedRun.id);
  }, [selectedRun]);

  return (
    <Row gutter={16}>
      {/* SINISTRA: Run History */}
      <Col xs={24} md={6}>
        <Card title="Run History" style={{ height: "100%" }}>
          <List
            bordered
            dataSource={runHistory}
            locale={{ emptyText: "Nessuna esecuzione avviata" }}
            renderItem={(item) => (
              <List.Item
                onClick={() => setSelectedRun(item)}
                style={{
                  cursor: "pointer",
                  background: selectedRun?.id === item.id ? "#f0f5ff" : undefined,
                }}
              >
                <Space direction="vertical" size={0}>
                  <Typography.Text strong>{item.name}</Typography.Text>
                  <Typography.Text type="secondary">
                    {dayjs(item.startTime).format("HH:mm:ss")} — {item.status || "RUNNING"}
                  </Typography.Text>
                </Space>
              </List.Item>
            )}
          />
        </Card>
      </Col>

      {/* CENTRO: Form di avvio */}
      <Col xs={24} md={12}>
        <Card title="Workflow Workbench">
          <Form form={form} layout="vertical">
            <Row gutter={[16, 8]}>
              <Col span={24} md={12}>
                <Form.Item label="Workflow Name" name="name" rules={[{ required: true }]}>
                  <Select {...workflowSelectProps} allowClear placeholder="Select workflow" />
                </Form.Item>
              </Col>
              <Col span={24} md={12}>
                <Form.Item label="Version" name="version">
                  <InputNumber style={{ width: "100%" }} min={1} />
                </Form.Item>
              </Col>
              <Col span={24}>
                <Form.Item label="Correlation ID" name="correlationId">
                  <Input
                    addonAfter={
                      <Button type="link" onClick={() => form.setFieldValue("correlationId", newCorrelationId())}>
                        Regenerate
                      </Button>
                    }
                  />
                </Form.Item>
              </Col>
              <Col span={24}>
                <Form.Item label="Input (JSON)" name="input">
                  <Input.TextArea rows={8} placeholder='{"key":"value"}' />
                </Form.Item>
              </Col>
              <Col span={24}>
                <Space>
                  <Button type="primary" onClick={onStart} loading={loading}>Start Workflow</Button>
                  <Button onClick={() => form.resetFields()}>Reset</Button>
                </Space>
              </Col>
            </Row>
          </Form>
        </Card>
      </Col>

      {/* DESTRA: Execution Details */}
      <Col xs={24} md={6}>
        <Card title="Execution History" style={{ height: "100%", overflow: "auto" }}>
          {selectedRun ? (
            <>
              <Typography.Paragraph>
                <strong>ID:</strong> {selectedRun.id}
              </Typography.Paragraph>
              <Typography.Paragraph>
                <strong>Status:</strong>{" "}
                <Tag color={selectedRun.status === "COMPLETED" ? "green" : "blue"}>
                  {selectedRun.status || "RUNNING"}
                </Tag>
              </Typography.Paragraph>
              {executionDetails ? (
                <pre style={{ fontSize: 12, background: "#fafafa", padding: 8, borderRadius: 4 }}>
                  {JSON.stringify(executionDetails, null, 2)}
                </pre>
              ) : (
                <Typography.Text type="secondary">Seleziona una run per i dettagli</Typography.Text>
              )}
            </>
          ) : (
            <Typography.Text type="secondary">Nessuna run selezionata</Typography.Text>
          )}
        </Card>
      </Col>
    </Row>
  );
};



// ------------------------------
// App Refine (header con titolo pagina) + titolo nel Sider
// ------------------------------
const HeaderBar: React.FC = () => {
  const location = useLocation();
  const path = location.pathname.replace(/^\/+/, "");
  const titles: Record<string, string> = {
    "": "Executions",
    executions: "Executions",
    definitions: "Definitions",
    "task-queues": "Task Queues",
    workbench: "Workbench",
  };
  const pageTitle = titles[path] ?? "Executions";
  return (
    <div style={{ background: "#fff", padding: 16 }}>
      <Typography.Title level={2} style={{ margin: 0 }}>
        {pageTitle}
      </Typography.Title>
    </div>
  );
};

const SiderTitle: React.FC = () => (
  <div style={{ padding: 8 }}>
    <Typography.Title level={4} style={{ margin: 0 }}>EasyFlow</Typography.Title>
  </div>
);

export default function ConductorRefineModule() {
  const resources: IResourceItem[] = [
    { name: "executions", list: ExecutionsPage, meta: { label: "Executions" } },
    { name: "definitions", list: DefinitionsPage, meta: { label: "Definitions" } },
    { name: "task-queues", list: TaskQueuesPage, meta: { label: "Task Queues" } },
    { name: "workbench", list: WorkbenchPage, meta: { label: "Workbench" } },
    { name: "metadata-workflows" }, // risorsa tecnica per autocomplete
  ];

  return (
    <BrowserRouter>
      <Refine
        dataProvider={q01OrchProvider}
        notificationProvider={notificationProvider}
        resources={resources}
        options={{ syncWithLocation: true }}
      >
        <ThemedLayoutV2 Header={HeaderBar} Title={SiderTitle}>
          <Routes>
            <Route path="/" element={<ExecutionsPage />} />
            <Route path="/executions" element={<ExecutionsPage />} />
            <Route path="/definitions" element={<DefinitionsPage />} />
            <Route path="/task-queues" element={<TaskQueuesPage />} />
            <Route path="/workbench" element={<WorkbenchPage />} />
            <Route path="/definitions/new" element={<WorkFlowDefinitionEditor />} />
            <Route path="/definitions/edit/:name" element={<WorkFlowDefinitionEditor />} />
            <Route path="/definitions/tasks" element={<TaskDefinitionList />} />
            <Route path="/definitions/tasks/new" element={<TaskDefinitionEditor />} />
            <Route path="/definitions/tasks/edit/:name" element={<TaskDefinitionEditor />} />
            <Route path="/definitions/tasks/diff" element={<TaskDefinitionDiff />} />
            <Route path="/definitions/events" element={<EventHandlerList />} />
            <Route path="/definitions/events/new" element={<EventHandlerEditor />} />
            <Route path="/definitions/events/edit/:name" element={<EventHandlerEditor />} />
            <Route path="/definitions/events/review" element={<EventHandlerDiff />} />



          </Routes>
        </ThemedLayoutV2>
      </Refine>
    </BrowserRouter>
  );
}
