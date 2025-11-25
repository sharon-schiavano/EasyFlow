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

import { Refine, useGo } from "@refinedev/core";
import type { IResourceItem, DataProvider, HttpError } from "@refinedev/core";
import { useTable, useSelect } from "@refinedev/antd";
import { useMemo } from "react";
import routerBindings from "@refinedev/react-router-v6";


import { ThemedLayoutV2, notificationProvider } from "@refinedev/antd";
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import "reactflow/dist/style.css";
import {
  Typography, Form, Select, Input, DatePicker,
  InputNumber, Button, Tabs, Table, Tag, Space, Card, Row, Col,Modal,
  message,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { api } from "./lib/api";
import dayjs from "dayjs";
import { useNavigation } from "@refinedev/core";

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
import WorkflowbenchPage from "./pages/WorkflowWorkbench";
import WorkflowExecutionDetail from "./pages/WorkflowExecutionDetail";
import TaskExecutionDetail from "./pages/TaskExecutionDetail";
import React from "react";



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

  async getList({ resource, pagination, sorters, filters }) {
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
    // hiama l’endpoint /workflow/search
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

  const params: any = { 
    start, 
    size, 
    freeText: lucene || "" 
  };
  if (clauses.length) params.query = clauses.join(" AND ");
  if (sort) params.sort = sort;

  //workflow/search invece di /tasks/search
  const { data } = await api.get("/workflow/search", { params });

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
      if (tStatus) clauses.push(`status = "${tStatus}"`);
      if (taskType) clauses.push(`taskDefName = "${taskType}"`);
      if (updateFrom) clauses.push(`updateTime > ${toMs(updateFrom)}`);
      if (updateTo) clauses.push(`updateTime < ${toMs(updateTo)}`);
    
      const params: any = {
        start,
        size,
        freeText: lucene || "",
      };
      if (clauses.length) params.query = clauses.join(" AND ");
      if (sort) params.sort = sort;
    
      let data;
    
      try {
        // tenta POST (per Orkes Cloud)
        const res = await api.post("/tasks/search", {
          query: clauses.join(" AND ") || "*",
          start,
          size,
          sort: sort || "updateTime:DESC",
        });
        data = res.data;
        if (!data?.results?.length) throw new Error("empty"); // forza fallback se vuoto
      } catch (err) {
        // fallback automatico per versione locale
        const res = await api.get("/tasks/search", { params });
        data = res.data;
      }
    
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

  custom: async ({ url, method, payload, query, headers }) => {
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
// Sostituisci il componente WorkflowsTab esistente in src/ConductorRefineModule.tsx

const WorkflowsTab: React.FC = () => {
  const { show } = useNavigation();
  
  const { tableProps, setFilters, tableQueryResult } = useTable<WorkflowExecutionRow, HttpError>({
    resource: "executions",
    initialSorter: [{ field: "startTime", order: "desc" }],
    syncWithLocation: true,
  });

  const { selectProps: workflowNameSelectProps } = useSelect<{ id: string; name: string }>({
    resource: "metadata-workflows",
    optionLabel: "name",
    optionValue: "name",
    onSearch: (value) => [{ field: "q", operator: "contains", value }],
    debounce: 300,
  });

  const [form] = Form.useForm();

  const handleTerminate = (workflowId: string) => {
    Modal.confirm({
      title: "Terminate Workflow",
      content: `Are you sure you want to terminate workflow ${workflowId}?`,
      okText: "Terminate",
      okType: "danger",
      cancelText: "Cancel",
      onOk: async () => {
        try {
          await api.delete(`/workflow/${workflowId}`, {
            params: { reason: "Manually terminated via EasyFlow UI" }
          });
          message.success("Workflow terminated successfully");
          tableQueryResult?.refetch();
        } catch (err: any) {
          console.error(err);
          message.error("Failed to terminate workflow");
        }
      },
    });
  };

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
    { 
      title: "Start Time", 
      dataIndex: "startTime", 
      sorter: true, 
      render: (v: string) => dayjs(v).format("YYYY-MM-DD HH:mm:ss"), 
      width: 180 
    },
    {
      title: "Workflow ID",
      dataIndex: "workflowId",
      ellipsis: true,
      render: (id: string) => (
        <Typography.Link
          onClick={() => show("executions", id)}
          style={{ wordBreak: "break-all", cursor: "pointer" }}
        >
          {id}
        </Typography.Link>
      ),
    },
    { title: "Type", dataIndex: "workflowType", width: 200 },
    { 
      title: "End Time", 
      dataIndex: "endTime", 
      sorter: true, 
      render: (v?: string) => v ? dayjs(v).format("YYYY-MM-DD HH:mm:ss") : "-", 
      width: 180 
    },
    { 
      title: "Status", 
      dataIndex: "status", 
      width: 120, 
      render: (s: ExecutionStatus) => <StatusTag status={s} /> 
    },
    {
      title: "Actions",
      key: "actions",
      width: 120,
      // Renderizziamo SEMPRE il bottone, ma gestiamo la proprietà 'disabled'
      render: (_, record) => {
        const isTerminable = ["RUNNING", "PAUSED", "IN_PROGRESS"].includes(record.status);
        
        return (
          <Button 
            type="link" 
            danger 
            size="small"
            disabled={!isTerminable} //disabilitato se non è running
            style={{ fontWeight: "bold", padding: 0 }}
            onClick={(e) => {
              // stopPropagation per evitare che il click apra il dettaglio della riga
              e.stopPropagation();
              if (isTerminable) {
                handleTerminate(record.workflowId);
              }
            }}
          >
            TERMINATE
          </Button>
        );
      }
    }
  ]), [tableQueryResult]);

  return (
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
        <Table 
          {...tableProps} 
          columns={columns} 
          rowKey={(r) => r.id} 
          bordered 
          size="middle"
          scroll={{ x: true }} 
        />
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

  const { show } = useNavigation();
  const [form] = Form.useForm();
  const go = useGo();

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
    {
      title: "updateTime",
      dataIndex: "updateTime",
      sorter: true,
      render: (v: string) => dayjs(v).format("YYYY-MM-DD HH:mm:ss"),
      width: 220,
    },
    {
      title: "taskId",
      dataIndex: "taskId",
      width: 220,
      render: (id: string) => (
        <Typography.Link
          onClick={() => go({ to: `/executions/task/${id}` })}
          style={{ wordBreak: "break-all", cursor: "pointer" }}
        >
          {id}
        </Typography.Link>
      ),
    },
    { title: "taskType", dataIndex: "taskType", width: 220 },
    { title: "workflowType", dataIndex: "workflowType", width: 220 },
    {
      title: "status",
      dataIndex: "status",
      width: 140,
      render: (s: string) => {
        const colorMap: Record<string, string> = {
          COMPLETED: "green",
          IN_PROGRESS: "blue",
          FAILED: "red",
          TIMED_OUT: "orange",
          SCHEDULED: "geekblue",
          CANCELED: "magenta",
        };
        return (
          <Tag color={colorMap[s] || "default"} style={{ fontWeight: 500 }}>
            {s}
          </Tag>
        );
      },
    },
  ]), [show]);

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
  );};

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
  const navigate = useNavigate();
  const { tableProps, setFilters, tableQueryResult } = useTable<WorkflowDefRow, HttpError>({
    resource: "workflow-definitions",
    initialSorter: [{ field: "createTime", order: "desc" }],
    syncWithLocation: true,
  });
  
  const [form] = Form.useForm();
  const [deleteLoading, setDeleteLoading] = React.useState<string | null>(null);

  const applySearch = () => {
    const v = form.getFieldsValue();
    setFilters([{ field: "q", operator: "contains", value: v.q }], "replace");
  };

  const handleDelete = async (workflowName: string, version?: number) => {
    Modal.confirm({
      title: "Delete Workflow Definition",
      content: (
        <div>
          <p>{version 
            ? `Are you sure you want to delete "${workflowName}" version ${version}?`
            : `Are you sure you want to delete ALL versions of "${workflowName}"?`}</p>
          <p style={{ color: '#ff4d4f', fontSize: '12px', marginTop: '8px' }}>
            ⚠️ Running executions will be terminated. Completed executions will remain in history.
          </p>
        </div>
      ),
      okText: "Delete",
      okType: "danger",
      cancelText: "Cancel",
      onOk: async () => {
        setDeleteLoading(workflowName);
        try {
          // 1. Cerca tutte le esecuzioni RUNNING del workflow
          const { data: searchResults } = await api.get("/workflow/search", {
            params: {
              query: `workflowType = "${workflowName}" AND status = "RUNNING"`,
              size: 100,
              start: 0
            }
          });

          const runningExecutions = searchResults?.results || [];
          
          // 2. Termina tutte le esecuzioni in corso
          const terminatePromises = runningExecutions.map((exec: any) =>
            api.delete(`/workflow/${exec.workflowId}`, {
              params: { reason: `Workflow definition "${workflowName}" deleted` }
            }).catch((err) => {
              console.warn(`Failed to terminate execution ${exec.workflowId}:`, err);
            })
          );

          await Promise.all(terminatePromises);

          if (runningExecutions.length > 0) {
            message.info(`Terminated ${runningExecutions.length} running execution(s)`);
          }

          // 3. Cancella la definizione del workflow
          if (version) {
            await api.delete(`/metadata/workflow/${encodeURIComponent(workflowName)}/${version}`);
            message.success(`Workflow "${workflowName}" v${version} deleted successfully`);
          } else {
            const { data } = await api.get(`/metadata/workflow/${encodeURIComponent(workflowName)}`);
            if (data?.version) {
              await api.delete(`/metadata/workflow/${encodeURIComponent(workflowName)}/${data.version}`);
              message.success(`Workflow "${workflowName}" deleted successfully`);
            }
          }

          tableQueryResult?.refetch?.();
        } catch (err: any) {
          const errorMsg = err.response?.data?.message || err.message || "Failed to delete workflow";
          message.error(errorMsg);
          console.error("Delete error:", err);
        } finally {
          setDeleteLoading(null);
        }
      },
    });
  };

  const columns: ColumnsType<WorkflowDefRow> = [
    {
      title: "Name",
      dataIndex: "name",
      width: 260,
      render: (text: string, record: WorkflowDefRow) => (
        <Typography.Link
          onClick={() =>
            navigate(`/definitions/show/${encodeURIComponent(record.name)}`)
          }
        >
          {text}
        </Typography.Link>
      ),
    },
    { title: "Description", dataIndex: "description",  width: 220, ellipsis: false },
    { title: "Latest Version", dataIndex: "latestVersion", width: 50, sorter: true },
    { title: "Owner Email", dataIndex: "ownerEmail", width: 220, ellipsis: true },
    {
      title: "Created",
      dataIndex: "createTime",
      width: 200,
      sorter: true,
      render: (v?: string | number) =>
        v ? new Date(Number(v)).toLocaleString() : "-",
    },
    {
      title: "Actions",
      key: "actions",
      width: 120,
      fixed: "right",
      render: (_, record: WorkflowDefRow) => (
        <Space>
          <Button
            type="link"
            danger
            size="small"
            loading={deleteLoading === record.name}
            onClick={(e) => {
              e.stopPropagation();
              handleDelete(record.name, record.latestVersion);
            }}
          >
            Delete
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <>
      <Card
        title="Workflow Definitions"
        extra={
          <Button
            type="primary"
            onClick={() => navigate("/definitions/new")}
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
    { name: "executions", list: ExecutionsPage, show: WorkflowExecutionDetail, meta: { label: "Executions" } }, 
    { name: "definitions", list: DefinitionsPage, meta: { label: "Definitions" } },
    { name: "task-queues", list: TaskQueuesPage, meta: { label: "Task Queues" } },
    { name: "workbench", list: WorkflowbenchPage, meta: { label: "Workbench" } },
    { name: "metadata-workflows" }, // risorsa tecnica per autocomplete
  ];

  return (
    <BrowserRouter>
      <Refine
        dataProvider={q01OrchProvider}
        notificationProvider={notificationProvider}
        resources={resources}
        routerProvider={routerBindings}
        options={{ syncWithLocation: true }}
      >
        <ThemedLayoutV2 Header={HeaderBar} Title={SiderTitle}>
          <Routes>
            <Route path="/" element={<ExecutionsPage />} />
            <Route path="/executions" element={<ExecutionsPage />} />
            <Route path="/definitions" element={<DefinitionsPage />} />
            <Route path="/task-queues" element={<TaskQueuesPage />} />
            <Route path="/workbench" element={<WorkflowbenchPage />} />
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
            <Route path="/executions/:workflowId" element={<WorkflowExecutionDetail/>} />
            <Route path="/executions/show/:workflowId" element={<WorkflowExecutionDetail/>} />
            <Route path="/definitions/show/:name" element={<WorkFlowDefinitionEditor />} />
            <Route path="/executions/task/:taskId" element={<TaskExecutionDetail />} />





          </Routes>
        </ThemedLayoutV2>
      </Refine>
    </BrowserRouter>
  );
}
